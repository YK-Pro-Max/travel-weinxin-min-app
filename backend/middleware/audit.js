const pool = require('../config/db');
const { getClientIp } = require('./security');

const logAttempt = async (userId, username, req, attemptType, success, failureReason = null) => {
  try {
    const ipAddress = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';

    await pool.execute(
      `INSERT INTO login_attempts
       (user_id, username, ip_address, user_agent, attempt_type, success, failure_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, username, ipAddress, userAgent.substring(0, 255), attemptType, success ? 1 : 0, (failureReason || '').toString().substring(0, 100)]
    );
  } catch (error) {
    console.error('记录登录审计日志失败:', error);
  }
};

const logLoginAttempt = async (userId, username, req, success, failureReason = null) => {
  await logAttempt(userId, username, req, 'login', success, failureReason);
};

const logRegisterAttempt = async (userId, username, req, success, failureReason = null) => {
  await logAttempt(userId, username, req, 'register', success, failureReason);
};

const logPasswordResetAttempt = async (userId, username, req, success, failureReason = null) => {
  await logAttempt(userId, username, req, 'password_reset', success, failureReason);
};

const createSession = async (userId, token, refreshToken, req, deviceInfo = '') => {
  try {
    const sessionId = require('./security').generateSessionId();
    const ipAddress = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';
    const { securityConfig } = require('./security');
    
    const expiresAt = new Date(Date.now() + securityConfig.tokenExpiryHours * 60 * 60 * 1000);
    
    await pool.execute(
      `INSERT INTO user_sessions 
       (id, user_id, token, refresh_token, ip_address, user_agent, device_info, expires_at) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [sessionId, userId, token, refreshToken, ipAddress, userAgent.substring(0, 255), deviceInfo.substring(0, 255), expiresAt]
    );
    
    return sessionId;
  } catch (error) {
    console.error('创建会话失败:', error);
    throw error;
  }
};

const revokeSession = async (token) => {
  try {
    await pool.execute(
      'UPDATE user_sessions SET revoked = 1 WHERE token = ?',
      [token]
    );
    return true;
  } catch (error) {
    console.error('撤销会话失败:', error);
    return false;
  }
};

const revokeAllUserSessions = async (userId) => {
  try {
    await pool.execute(
      'UPDATE user_sessions SET revoked = 1 WHERE user_id = ?',
      [userId]
    );
    return true;
  } catch (error) {
    console.error('撤销用户所有会话失败:', error);
    return false;
  }
};

const validateSession = async (token) => {
  try {
    const [sessions] = await pool.execute(
      `SELECT * FROM user_sessions 
       WHERE token = ? AND revoked = 0 AND expires_at > NOW()`,
      [token]
    );
    
    if (sessions.length === 0) {
      return { valid: false };
    }
    
    const session = sessions[0];
    
    await pool.execute(
      'UPDATE user_sessions SET last_activity = NOW() WHERE id = ?',
      [session.id]
    );
    
    return { valid: true, session };
  } catch (error) {
    console.error('验证会话失败:', error);
    return { valid: false, error };
  }
};

const parseDeviceInfo = (userAgent) => {
  if (!userAgent) return 'Unknown';
  
  let device = 'Unknown';
  let os = 'Unknown';
  let browser = 'Unknown';
  
  if (/MicroMessenger/i.test(userAgent)) {
    device = 'WeChat Mini Program';
  } else if (/iPhone|iPad|iPod/i.test(userAgent)) {
    device = 'iOS Device';
    os = 'iOS';
  } else if (/Android/i.test(userAgent)) {
    device = 'Android Device';
    os = 'Android';
  } else if (/Windows NT/i.test(userAgent)) {
    device = 'Windows PC';
    os = 'Windows';
  } else if (/Mac OS X/i.test(userAgent)) {
    device = 'Mac';
    os = 'macOS';
  } else if (/Linux/i.test(userAgent)) {
    device = 'Linux';
    os = 'Linux';
  }
  
  if (/Chrome/i.test(userAgent) && !/Edg/i.test(userAgent)) {
    browser = 'Chrome';
  } else if (/Safari/i.test(userAgent) && !/Chrome/i.test(userAgent)) {
    browser = 'Safari';
  } else if (/Firefox/i.test(userAgent)) {
    browser = 'Firefox';
  } else if (/Edg/i.test(userAgent)) {
    browser = 'Edge';
  }
  
  return `${device} ${os} ${browser}`.trim();
};

const updateLastLogin = async (userId, req, connection = null) => {
  try {
    const ipAddress = getClientIp(req);
    const userAgent = (req.headers['user-agent'] || '').substring(0, 255);
    const deviceInfo = parseDeviceInfo(userAgent).substring(0, 255);
    
    const query = `
      UPDATE users 
      SET last_login_at = NOW(), 
          last_login_ip = ?, 
          last_login_device = ?,
          last_login_ua = ?,
          failed_login_attempts = 0,
          lock_until = NULL
      WHERE id = ?
    `;
    const params = [ipAddress, deviceInfo, userAgent, userId];
    
    if (connection) {
      await connection.execute(query, params);
    } else {
      await pool.execute(query, params);
    }
    
    return { ipAddress, deviceInfo, userAgent };
  } catch (error) {
    console.error('更新最后登录信息失败:', error);
    throw error;
  }
};

const incrementFailedAttempts = async (userId) => {
  try {
    const { securityConfig } = require('./security');
    
    const [users] = await pool.execute(
      'SELECT failed_login_attempts FROM users WHERE id = ?',
      [userId]
    );
    
    if (users.length === 0) return;
    
    const currentAttempts = users[0].failed_login_attempts + 1;
    
    if (currentAttempts >= securityConfig.maxLoginAttempts) {
      const lockUntil = new Date(Date.now() + securityConfig.lockDurationMinutes * 60 * 1000);
      await pool.execute(
        'UPDATE users SET failed_login_attempts = ?, lock_until = ? WHERE id = ?',
        [currentAttempts, lockUntil, userId]
      );
      return { locked: true, lockUntil };
    } else {
      await pool.execute(
        'UPDATE users SET failed_login_attempts = ? WHERE id = ?',
        [currentAttempts, userId]
      );
      return { locked: false, attemptsLeft: securityConfig.maxLoginAttempts - currentAttempts };
    }
  } catch (error) {
    console.error('增加失败尝试次数失败:', error);
    return { locked: false };
  }
};

const resetFailedAttempts = async (userId) => {
  try {
    await pool.execute(
      'UPDATE users SET failed_login_attempts = 0, lock_until = NULL WHERE id = ?',
      [userId]
    );
  } catch (error) {
    console.error('重置失败尝试次数失败:', error);
  }
};

const isUserLocked = async (userId) => {
  try {
    const [users] = await pool.execute(
      'SELECT lock_until FROM users WHERE id = ?',
      [userId]
    );
    
    if (users.length === 0 || !users[0].lock_until) {
      return { locked: false };
    }
    
    const lockUntil = new Date(users[0].lock_until);
    const now = new Date();
    
    if (lockUntil > now) {
      return { locked: true, lockUntil };
    } else {
      await resetFailedAttempts(userId);
      return { locked: false };
    }
  } catch (error) {
    console.error('检查用户锁定状态失败:', error);
    return { locked: false };
  }
};

const cleanExpiredSessions = async () => {
  try {
    await pool.execute(
      'DELETE FROM user_sessions WHERE expires_at < NOW() OR revoked = 1'
    );
  } catch (error) {
    console.error('清理过期会话失败:', error);
  }
};

module.exports = {
  logAttempt,
  logLoginAttempt,
  logRegisterAttempt,
  logPasswordResetAttempt,
  createSession,
  revokeSession,
  revokeAllUserSessions,
  validateSession,
  updateLastLogin,
  parseDeviceInfo,
  incrementFailedAttempts,
  resetFailedAttempts,
  isUserLocked,
  cleanExpiredSessions
};
