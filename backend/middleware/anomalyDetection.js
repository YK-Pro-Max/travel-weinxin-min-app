/**
 * 登录异常检测中间件
 * 检测指标：异地IP、设备变更、可疑时间段登录、短时间多设备登录
 */
const pool = require('../config/db');
const { getClientIp, securityConfig } = require('./security');
const { parseDeviceInfo } = require('./audit');

/**
 * 检测登录是否异常
 * @param {number} userId - 用户ID
 * @param {object} req - Express 请求对象
 * @param {object} connection - 数据库连接（可选，事务内使用）
 * @returns {object} { isAnomaly, reasons, riskLevel }
 */
const detectLoginAnomaly = async (userId, req, connection = null) => {
  const db = connection || pool;
  const reasons = [];
  let riskLevel = 'low'; // low | medium | high

  try {
    const currentIp = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';
    const currentDevice = parseDeviceInfo(userAgent);
    const currentHour = new Date().getHours();
    const config = securityConfig.anomalyDetection || {};

    // 1. 检查最近1小时的不同设备登录数量
    const [deviceRows] = await db.execute(
      `SELECT COUNT(DISTINCT device_info) as deviceCount
       FROM user_sessions
       WHERE user_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)`,
      [userId]
    );
    if (deviceRows[0].deviceCount >= (config.maxDevicesPerHour || 5)) {
      reasons.push('短时间内多设备登录');
      riskLevel = 'high';
    }

    // 2. 检查IP是否与最近使用的IP不同
    const [lastLoginRows] = await db.execute(
      `SELECT last_login_ip, last_login_device FROM users WHERE id = ?`,
      [userId]
    );
    if (lastLoginRows.length > 0 && lastLoginRows[0].last_login_ip) {
      const lastIp = lastLoginRows[0].last_login_ip;
      // 简化的IP段比较（比较前两段）
      const currentIpPrefix = currentIp ? currentIp.split('.').slice(0, 2).join('.') : '';
      const lastIpPrefix = lastIp.split('.').slice(0, 2).join('.');
      if (currentIpPrefix !== lastIpPrefix && currentIp !== '127.0.0.1' && lastIp !== '127.0.0.1') {
        reasons.push('登录IP地址发生变化');
        if (riskLevel === 'low') riskLevel = 'medium';
      }
    }

    // 3. 检查设备是否变更
    if (lastLoginRows.length > 0 && lastLoginRows[0].last_login_device) {
      const lastDevice = lastLoginRows[0].last_login_device;
      if (lastDevice && currentDevice && lastDevice !== currentDevice) {
        // 提取设备类型进行比较
        const lastDeviceType = lastDevice.split(' ')[0];
        const currentDeviceType = currentDevice.split(' ')[0];
        if (lastDeviceType !== currentDeviceType) {
          reasons.push('登录设备类型发生变化');
          if (riskLevel === 'low') riskLevel = 'medium';
        }
      }
    }

    // 4. 检查可疑时间段登录（凌晨0-5点）
    const suspiciousStart = config.suspiciousTimeStart || 0;
    const suspiciousEnd = config.suspiciousTimeEnd || 5;
    if (currentHour >= suspiciousStart && currentHour < suspiciousEnd) {
      reasons.push('非正常时段登录');
      if (riskLevel === 'low') riskLevel = 'medium';
    }

    // 5. 检查今天不同IP地理位置数量（简化：比较IP前两段）
    const [locationRows] = await db.execute(
      `SELECT COUNT(DISTINCT SUBSTRING_INDEX(ip_address, '.', 2)) as locationCount
       FROM login_attempts
       WHERE user_id = ? AND success = 1 AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)`,
      [userId]
    );
    if (locationRows[0].locationCount >= (config.maxLocationsPerDay || 3)) {
      reasons.push('短时间内多地登录');
      if (riskLevel === 'low') riskLevel = 'medium';
      else riskLevel = 'high';
    }

    // 记录异常事件到日志
    if (reasons.length > 0) {
      try {
        await db.execute(
          `INSERT INTO security_events (user_id, event_type, risk_level, details, ip_address, user_agent)
           VALUES (?, 'login_anomaly', ?, ?, ?, ?)`,
          [userId, riskLevel, JSON.stringify(reasons), currentIp, userAgent.substring(0, 255)]
        );
      } catch (logError) {
        console.error('记录安全事件失败:', logError.message);
      }
    }

    return {
      isAnomaly: reasons.length > 0,
      reasons,
      riskLevel
    };
  } catch (error) {
    console.error('异常检测失败:', error);
    return { isAnomaly: false, reasons: [], riskLevel: 'low' };
  }
};

/**
 * 检查最近登录失败频率（暴力破解检测）
 * @param {string} identifier - 用户名/邮箱/手机号
 * @param {object} req
 * @returns {object}
 */
const detectBruteForce = async (identifier, req) => {
  try {
    const ip = getClientIp(req);
    const fiveMinutes = new Date(Date.now() - 5 * 60 * 1000);

    // 同一账号的失败尝试
    const [accountRows] = await pool.execute(
      `SELECT COUNT(*) as count FROM login_attempts
       WHERE username = ? AND success = 0 AND attempt_type = 'login'
       AND created_at > ?`,
      [identifier, fiveMinutes]
    );

    // 同一IP的失败尝试
    const [ipRows] = await pool.execute(
      `SELECT COUNT(*) as count FROM login_attempts
       WHERE ip_address = ? AND success = 0 AND attempt_type = 'login'
       AND created_at > ?`,
      [ip, fiveMinutes]
    );

    const accountFailures = accountRows[0].count;
    const ipFailures = ipRows[0].count;

    return {
      isBruteForce: accountFailures >= 5 || ipFailures >= 10,
      accountFailures,
      ipFailures,
      riskLevel: accountFailures >= 10 || ipFailures >= 20 ? 'high' : 'medium'
    };
  } catch (error) {
    console.error('暴力破解检测失败:', error);
    return { isBruteForce: false, accountFailures: 0, ipFailures: 0, riskLevel: 'low' };
  }
};

/**
 * 创建安全事件表（如果不存在）
 */
const createSecurityEventsTable = async () => {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS security_events (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT,
        event_type VARCHAR(50) NOT NULL,
        risk_level VARCHAR(20) NOT NULL DEFAULT 'low',
        details TEXT,
        ip_address VARCHAR(45),
        user_agent VARCHAR(255),
        resolved TINYINT(1) DEFAULT 0,
        resolved_by INT,
        resolved_at TIMESTAMP NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_user_id (user_id),
        INDEX idx_event_type (event_type),
        INDEX idx_risk_level (risk_level),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    console.log('[Anomaly] security_events 表已就绪');
  } catch (error) {
    console.error('[Anomaly] 创建 security_events 表失败:', error.message);
  }
};

// 初始化时创建表
createSecurityEventsTable();

module.exports = {
  detectLoginAnomaly,
  detectBruteForce
};