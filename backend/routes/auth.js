const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const pool = require('../config/db');
const { userAuth } = require('../middleware/auth');
const {
  validateUsername,
  validatePassword,
  validateEmail,
  generateToken,
  securityConfig,
  loginRateLimiter,
  xssSanitize
} = require('../middleware/security');
const {
  logAttempt,
  createSession,
  revokeSession,
  revokeAllUserSessions,
  updateLastLogin,
  parseDeviceInfo
} = require('../middleware/audit');
const { detectLoginAnomaly, detectBruteForce } = require('../middleware/anomalyDetection');

const router = express.Router();

// ==================== 工具函数 ====================

const BCRYPT_ROUNDS = 12;

// 强制检查 JWT_SECRET 环境变量（生产环境必须有）
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.error('[CRITICAL] JWT_SECRET 环境变量未设置！生产环境不允许使用默认密钥。');
  process.exit(1);
}
const ACTUAL_JWT_SECRET = JWT_SECRET || 'default_jwt_secret_key_change_me';
if (!JWT_SECRET) {
  console.warn('[WARNING] JWT_SECRET 环境变量未设置，使用默认密钥，生产环境严禁此行为！');
}

const generateAuthTokens = async (user, req) => {
  const token = jwt.sign(
    {
      userId: user.id,
      phone: user.phone,
      email: user.email,
      nickname: user.nickname
    },
    ACTUAL_JWT_SECRET,
    { expiresIn: `${securityConfig.tokenExpiryHours}h` }
  );

  const refreshToken = generateToken(64);
  const deviceInfo = parseDeviceInfo(req.headers['user-agent'] || '');
  await createSession(user.id, token, refreshToken, req, deviceInfo);

  return { token, refreshToken };
};

/**
 * 登录成功后统一处理：异常检测 + 响应构建
 */
const handleLoginSuccess = async (user, req, res, connection) => {
  // 执行登录异常检测
  let anomalyInfo = { isAnomaly: false, reasons: [], riskLevel: 'low' };
  try {
    anomalyInfo = await detectLoginAnomaly(user.id, req, connection);
    if (anomalyInfo.isAnomaly) {
      console.warn(`[Security] 用户 ${user.id} (${user.nickname || user.phone || 'unknown'}) 登录异常:`, anomalyInfo.reasons);
    }
  } catch (err) {
    console.error('[Security] 异常检测失败:', err.message);
  }

  await updateLastLogin(user.id, req, connection);

  const { token, refreshToken } = await generateAuthTokens(user, req);

  const responseData = {
    token,
    refreshToken,
    expiresIn: securityConfig.tokenExpiryHours * 3600,
    user: buildUserResponse(user)
  };

  // 如有异常，附带警告信息
  if (anomalyInfo.isAnomaly && anomalyInfo.riskLevel !== 'low') {
    responseData.securityWarning = {
      riskLevel: anomalyInfo.riskLevel,
      reasons: anomalyInfo.reasons
    };
  }

  return responseData;
};

const buildUserResponse = (user) => ({
  id: user.id,
  nickname: user.nickname,
  avatar: user.avatar,
  phone: user.phone,
  email: user.email,
  emailVerified: !!user.email_verified,
  gender: user.gender,
  mbti: user.mbti,
  university: user.university,
  points: user.points,
  status: user.status,
  lastLoginAt: user.last_login_at,
  lastLoginIp: user.last_login_ip,
  lastLoginDevice: user.last_login_device,
  createdAt: user.created_at
});

const generateActivationToken = () => crypto.randomBytes(32).toString('hex');

const hashPassword = async (password) => {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
};

const comparePassword = async (plainPassword, hashedPassword) => {
  if (!hashedPassword) return false;
  try {
    return await bcrypt.compare(plainPassword, hashedPassword);
  } catch {
    return false;
  }
};

// ==================== 用户查询辅助函数 ====================

const findUserByLoginIdentifier = async (connection, identifier) => {
  // identifier 可以是 username 或 email
  const [users] = await connection.execute(
    'SELECT * FROM users WHERE (username = ? OR email = ?) AND status = 1',
    [identifier, identifier]
  );
  return users.length > 0 ? users[0] : null;
};

// ==================== 邮箱验证码辅助函数 ====================

const saveEmailCode = async (connection, email, code, type = 'register') => {
  const expiresAt = new Date(Date.now() + securityConfig.codeExpiryMinutes * 60 * 1000);

  await connection.execute(
    `UPDATE email_codes SET used = 1 WHERE email = ? AND type = ? AND used = 0`,
    [email, type]
  );

  await connection.execute(
    `INSERT INTO email_codes (email, code, type, expires_at) VALUES (?, ?, ?, ?)`,
    [email, code, type, expiresAt]
  );
};

const verifyEmailCode = async (connection, email, code, type = 'register') => {
  const [codes] = await connection.execute(
    `SELECT * FROM email_codes WHERE email = ? AND code = ? AND type = ? AND used = 0
     ORDER BY created_at DESC LIMIT 1`,
    [email, code, type]
  );

  if (codes.length === 0) {
    return { valid: false, message: '验证码错误' };
  }

  const emailCode = codes[0];
  if (new Date(emailCode.expires_at) < new Date()) {
    return { valid: false, message: '验证码已过期' };
  }

  await connection.execute(
    'UPDATE email_codes SET used = 1 WHERE id = ?',
    [emailCode.id]
  );

  return { valid: true };
};

// ==================== 注册相关路由 ====================

// 用户注册（用户名 + 邮箱 + 密码）
router.post('/register', loginRateLimiter, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const { username, email, password, nickname } = req.body;

    // 验证用户名
    const usernameValidation = validateUsername(username);
    if (!usernameValidation.valid) {
      await logAttempt(null, username, req, 'register', false, usernameValidation.message);
      await connection.rollback();
      return res.status(400).json({ status: 'error', message: usernameValidation.message });
    }

    // 验证邮箱
    const emailValidation = validateEmail(email);
    if (!emailValidation.valid) {
      await logAttempt(null, username, req, 'register', false, emailValidation.message);
      await connection.rollback();
      return res.status(400).json({ status: 'error', message: emailValidation.message });
    }

    // 验证密码
    const passwordValidation = validatePassword(password);
    if (!passwordValidation.valid) {
      await logAttempt(null, username, req, 'register', false, passwordValidation.message);
      await connection.rollback();
      return res.status(400).json({ status: 'error', message: passwordValidation.message });
    }

    // 检查用户名是否已存在
    const [existingUsername] = await connection.execute(
      'SELECT id FROM users WHERE username = ?',
      [username]
    );
    if (existingUsername.length > 0) {
      await logAttempt(null, username, req, 'register', false, '用户名已被注册');
      await connection.rollback();
      return res.status(409).json({ status: 'error', message: '用户名已被注册' });
    }

    // 检查邮箱是否已存在
    const [existingEmail] = await connection.execute(
      'SELECT id FROM users WHERE email = ?',
      [email]
    );
    if (existingEmail.length > 0) {
      await logAttempt(null, username, req, 'register', false, '邮箱已被注册');
      await connection.rollback();
      return res.status(409).json({ status: 'error', message: '邮箱已被注册' });
    }

    // 加密密码
    const hashedPassword = await hashPassword(password);

    // 生成激活令牌
    const activationToken = generateActivationToken();
    const activationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24小时

    const cleanNickname = xssSanitize(nickname || username);
    const defaultAvatar = `https://picsum.photos/id/${Math.floor(Math.random() * 1000)}/100/100`;

    const [result] = await connection.execute(
      `INSERT INTO users (username, email, password, nickname, avatar, email_verified, activation_token, activation_expires, status)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, 1)`,
      [username, email, hashedPassword, cleanNickname, defaultAvatar, activationToken, activationExpires]
    );

    const userId = result.insertId;

    await connection.commit();

    await logAttempt(userId, username, req, 'register', true, null);

    res.json({
      status: 'ok',
      message: '注册成功，请前往邮箱激活账号',
      data: {
        userId,
        username,
        email,
        activationToken // 开发环境中返回，生产环境应通过邮件发送
      }
    });
  } catch (error) {
    if (connection) { try { await connection.rollback(); } catch (e) { /* ignore */ } }
    console.error('注册失败:', error);
    await logAttempt(null, req.body.username, req, 'register', false, error.message);
    const statusCode = error.code === 'ER_ACCESS_DENIED_ERROR' || error.code === 'ECONNREFUSED' ? 503 : 500;
    res.status(statusCode).json({
      status: 'error',
      message: error.code === 'ER_ACCESS_DENIED_ERROR' ? '数据库服务暂不可用' : '注册失败，请稍后重试'
    });
  } finally {
    if (connection) { connection.release(); }
  }
});

// 账号激活
router.get('/activate/:token', async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const { token } = req.params;

    const [users] = await connection.execute(
      'SELECT * FROM users WHERE activation_token = ?',
      [token]
    );

    if (users.length === 0) {
      return res.status(404).json({ status: 'error', message: '激活链接无效' });
    }

    const user = users[0];

    if (user.email_verified) {
      return res.json({ status: 'ok', message: '账号已激活，无需重复操作' });
    }

    if (user.activation_expires && new Date(user.activation_expires) < new Date()) {
      return res.status(400).json({ status: 'error', message: '激活链接已过期，请重新发送' });
    }

    await connection.execute(
      'UPDATE users SET email_verified = 1, activation_token = NULL, activation_expires = NULL WHERE id = ?',
      [user.id]
    );

    res.json({ status: 'ok', message: '账号激活成功，现在可以登录了' });
  } catch (error) {
    console.error('账号激活失败:', error);
    res.status(500).json({ status: 'error', message: '激活失败，请稍后重试' });
  } finally {
    if (connection) { connection.release(); }
  }
});

// 重新发送激活邮件
router.post('/resend-activation', loginRateLimiter, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const { email } = req.body;

    const emailValidation = validateEmail(email);
    if (!emailValidation.valid) {
      return res.status(400).json({ status: 'error', message: emailValidation.message });
    }

    const [users] = await connection.execute(
      'SELECT * FROM users WHERE email = ?',
      [email]
    );

    if (users.length === 0) {
      return res.status(404).json({ status: 'error', message: '邮箱未注册' });
    }

    const user = users[0];

    if (user.email_verified) {
      return res.json({ status: 'ok', message: '账号已激活，可以直接登录' });
    }

    const activationToken = generateActivationToken();
    const activationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await connection.execute(
      'UPDATE users SET activation_token = ?, activation_expires = ? WHERE id = ?',
      [activationToken, activationExpires, user.id]
    );

    res.json({
      status: 'ok',
      message: '激活邮件已重新发送',
      data: { activationToken }
    });
  } catch (error) {
    console.error('重新发送激活邮件失败:', error);
    res.status(500).json({ status: 'error', message: '操作失败，请稍后重试' });
  } finally {
    if (connection) { connection.release(); }
  }
});

// ==================== 邮箱验证码相关 ====================

// 发送邮箱验证码
router.post('/email/send-code', loginRateLimiter, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const { email, type = 'register' } = req.body;

    const emailValidation = validateEmail(email);
    if (!emailValidation.valid) {
      return res.status(400).json({ status: 'error', message: emailValidation.message });
    }

    // 注册场景：检查邮箱是否已存在
    if (type === 'register') {
      const [existing] = await connection.execute(
        'SELECT id FROM users WHERE email = ?',
        [email]
      );
      if (existing.length > 0) {
        return res.status(409).json({ status: 'error', message: '邮箱已被注册' });
      }
    }

    // 生成6位验证码
    const code = Math.floor(100000 + Math.random() * 900000).toString();

    // 保存验证码
    await saveEmailCode(connection, email, code, type);

    console.log(`[Email] 验证码已生成 -> ${email}: ${code}`);

    // TODO: 实际发送邮件
    // await emailService.sendVerificationCode(email, code);

    res.json({
      status: 'ok',
      message: '验证码已发送到您的邮箱',
      data: {
        expiresIn: securityConfig.codeExpiryMinutes * 60
      }
    });
  } catch (error) {
    console.error('发送邮箱验证码失败:', error);
    res.status(500).json({ status: 'error', message: '发送验证码失败，请稍后重试' });
  } finally {
    if (connection) { connection.release(); }
  }
});

// ==================== 密码登录 ====================

// 密码登录（用户名/邮箱 + 密码）
router.post('/login', loginRateLimiter, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const { identifier, password } = req.body;

    if (!identifier || !password) {
      await logAttempt(null, identifier, req, 'login', false, '缺少必要参数');
      await connection.rollback();
      return res.status(400).json({ status: 'error', message: '请输入账号和密码' });
    }

    // 查找用户（支持用户名、邮箱）
    const user = await findUserByLoginIdentifier(connection, identifier);

    if (!user) {
      await logAttempt(null, identifier, req, 'login', false, '账号不存在');
      await connection.rollback();
      return res.status(401).json({ status: 'error', message: '账号或密码错误' });
    }

    // 检查账户锁定状态
    if (user.lock_until && new Date(user.lock_until) > new Date()) {
      const remainingMinutes = Math.ceil((new Date(user.lock_until) - new Date()) / 60000);
      await logAttempt(user.id, identifier, req, 'login', false, '账户已锁定');
      await connection.rollback();
      return res.status(423).json({
        status: 'error',
        message: `账户已被锁定，请${remainingMinutes}分钟后再试`
      });
    }

    // 检查邮箱是否已验证（开发环境跳过）
    if (process.env.NODE_ENV !== 'development' && user.email && !user.email_verified) {
      await logAttempt(user.id, identifier, req, 'login', false, '邮箱未验证');
      await connection.rollback();
      return res.status(403).json({
        status: 'error',
        message: '账号未激活，请先验证邮箱',
        code: 'EMAIL_NOT_VERIFIED'
      });
    }

    // 验证密码
    const passwordValid = await comparePassword(password, user.password);

    if (!passwordValid) {
      // 增加失败次数
      const newAttempts = (user.failed_login_attempts || 0) + 1;
      const lockUntil = newAttempts >= securityConfig.maxLoginAttempts
        ? new Date(Date.now() + securityConfig.lockDurationMinutes * 60 * 1000)
        : null;

      await connection.execute(
        'UPDATE users SET failed_login_attempts = ?, lock_until = ? WHERE id = ?',
        [newAttempts, lockUntil, user.id]
      );

      await connection.commit();

      await logAttempt(user.id, identifier, req, 'login', false, '密码错误');

      return res.status(401).json({
        status: 'error',
        message: '账号或密码错误',
        remainingAttempts: Math.max(0, securityConfig.maxLoginAttempts - newAttempts)
      });
    }

    // 登录成功，重置失败计数
    await connection.execute(
      'UPDATE users SET failed_login_attempts = 0, lock_until = NULL WHERE id = ?',
      [user.id]
    );

    const responseData = await handleLoginSuccess(user, req, res, connection);

    await connection.commit();

    await logAttempt(user.id, identifier, req, 'login', true, null);

    res.json({
      status: 'ok',
      message: '登录成功',
      data: responseData
    });
  } catch (error) {
    if (connection) { try { await connection.rollback(); } catch (e) { /* ignore */ } }
    console.error('密码登录失败:', error);
    await logAttempt(null, req.body.identifier, req, 'login', false, error.message);
    const statusCode = error.code === 'ER_ACCESS_DENIED_ERROR' || error.code === 'ECONNREFUSED' ? 503 : 500;
    res.status(statusCode).json({
      status: 'error',
      message: error.code === 'ER_ACCESS_DENIED_ERROR' ? '数据库服务暂不可用' : '登录失败，请稍后重试'
    });
  } finally {
    if (connection) { connection.release(); }
  }
});

// ==================== 密码找回 ====================

// 忘记密码 - 发送重置验证码
router.post('/forgot-password/send-code', loginRateLimiter, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const { identifier } = req.body; // 可以是用户名或邮箱

    if (!identifier) {
      return res.status(400).json({ status: 'error', message: '请输入账号信息' });
    }

    // 查找用户
    const user = await findUserByLoginIdentifier(connection, identifier);

    if (!user) {
      // 为了安全，不暴露用户是否存在
      return res.json({ status: 'ok', message: '如果该账号存在，验证码已发送' });
    }

    // 通过邮箱发送重置验证码
    if (user.email) {
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      await saveEmailCode(connection, user.email, code, 'reset');
      console.log(`[Password Reset] 邮箱验证码 -> ${user.email}: ${code}`);
    } else {
      return res.status(400).json({ status: 'error', message: '该账号未绑定邮箱，无法找回密码' });
    }

    res.json({
      status: 'ok',
      message: '验证码已发送',
      data: { expiresIn: securityConfig.codeExpiryMinutes * 60 }
    });
  } catch (error) {
    console.error('发送重置验证码失败:', error);
    res.status(500).json({ status: 'error', message: '操作失败，请稍后重试' });
  } finally {
    if (connection) { connection.release(); }
  }
});

// 验证重置验证码
router.post('/forgot-password/verify-code', loginRateLimiter, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const { identifier, code } = req.body;

    if (!identifier || !code) {
      return res.status(400).json({ status: 'error', message: '缺少必要参数' });
    }

    const user = await findUserByLoginIdentifier(connection, identifier);
    if (!user) {
      return res.status(400).json({ status: 'error', message: '验证码错误' });
    }

    let verifyResult;
    if (user.email) {
      verifyResult = await verifyEmailCode(connection, user.email, code, 'reset');
    } else {
      return res.status(400).json({ status: 'error', message: '验证码错误' });
    }

    if (!verifyResult.valid) {
      return res.status(400).json({ status: 'error', message: verifyResult.message });
    }

    // 生成重置令牌
    const resetToken = generateActivationToken();
    const resetExpires = new Date(Date.now() + 30 * 60 * 1000); // 30分钟

    await connection.execute(
      'UPDATE users SET password_reset_token = ?, password_reset_expires = ? WHERE id = ?',
      [resetToken, resetExpires, user.id]
    );

    res.json({
      status: 'ok',
      message: '验证码验证成功',
      data: { resetToken }
    });
  } catch (error) {
    console.error('验证重置码失败:', error);
    res.status(500).json({ status: 'error', message: '验证失败，请稍后重试' });
  } finally {
    if (connection) { connection.release(); }
  }
});

// 重置密码
router.post('/reset-password', loginRateLimiter, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const { resetToken, newPassword } = req.body;

    if (!resetToken || !newPassword) {
      return res.status(400).json({ status: 'error', message: '缺少必要参数' });
    }

    const passwordValidation = validatePassword(newPassword);
    if (!passwordValidation.valid) {
      return res.status(400).json({ status: 'error', message: passwordValidation.message });
    }

    const [users] = await connection.execute(
      'SELECT * FROM users WHERE password_reset_token = ?',
      [resetToken]
    );

    if (users.length === 0) {
      return res.status(400).json({ status: 'error', message: '重置链接无效' });
    }

    const user = users[0];

    if (user.password_reset_expires && new Date(user.password_reset_expires) < new Date()) {
      await connection.execute(
        'UPDATE users SET password_reset_token = NULL, password_reset_expires = NULL WHERE id = ?',
        [user.id]
      );
      return res.status(400).json({ status: 'error', message: '重置链接已过期，请重新申请' });
    }

    const hashedPassword = await hashPassword(newPassword);

    await connection.execute(
      `UPDATE users SET password = ?, password_reset_token = NULL, password_reset_expires = NULL,
       failed_login_attempts = 0, lock_until = NULL WHERE id = ?`,
      [hashedPassword, user.id]
    );

    // 撤销所有现有会话（安全措施）
    await revokeAllUserSessions(user.id);

    res.json({ status: 'ok', message: '密码重置成功，请使用新密码登录' });
  } catch (error) {
    console.error('重置密码失败:', error);
    res.status(500).json({ status: 'error', message: '重置密码失败，请稍后重试' });
  } finally {
    if (connection) { connection.release(); }
  }
});

// ==================== 令牌刷新 ====================

router.post('/refresh-token', async (req, res) => {
  try {
    const { refreshToken, token } = req.body;

    if (!refreshToken || !token) {
      return res.status(400).json({ status: 'error', message: '缺少必要参数' });
    }

    const [sessions] = await pool.execute(
      `SELECT s.*, u.* FROM user_sessions s
       LEFT JOIN users u ON s.user_id = u.id
       WHERE s.refresh_token = ? AND s.token = ? AND s.revoked = 0`,
      [refreshToken, token]
    );

    if (sessions.length === 0) {
      return res.status(401).json({ status: 'error', message: '无效的刷新令牌' });
    }

    const session = sessions[0];
    const expiresAt = new Date(session.expires_at);

    if (expiresAt < new Date()) {
      return res.status(401).json({ status: 'error', message: '刷新令牌已过期' });
    }

    if (!session.status) {
      return res.status(403).json({ status: 'error', message: '账户已被禁用' });
    }

    await revokeSession(token);

    const user = session;
    const { token: newToken, refreshToken: newRefreshToken } = await generateAuthTokens(user, req);

    res.json({
      status: 'ok',
      message: '令牌刷新成功',
      data: {
        token: newToken,
        refreshToken: newRefreshToken,
        expiresIn: securityConfig.tokenExpiryHours * 3600,
        user: buildUserResponse(user)
      }
    });
  } catch (error) {
    console.error('刷新令牌失败:', error);
    res.status(500).json({ status: 'error', message: '刷新令牌失败，请重新登录' });
  }
});

// ==================== 退出登录 ====================

router.post('/logout', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      await revokeSession(token);
    }

    res.json({ status: 'ok', message: '退出登录成功' });
  } catch (error) {
    console.error('退出登录失败:', error);
    res.status(500).json({ status: 'error', message: '退出登录失败' });
  }
});

router.post('/logout-all', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ status: 'error', message: '未提供有效的认证令牌' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, ACTUAL_JWT_SECRET);

    if (decoded && decoded.userId) {
      await revokeAllUserSessions(decoded.userId);
    }

    res.json({ status: 'ok', message: '已退出所有设备登录' });
  } catch (error) {
    console.error('退出所有设备失败:', error);
    res.status(500).json({ status: 'error', message: '操作失败，请稍后重试' });
  }
});

// ==================== 账号注销（永久删除） ====================

// 注销账户：删除账户及全部个人数据，不可恢复。
// 守卫：存在待付款订单、创建的搭子队伍仍有其他成员时拒绝注销。
router.post('/delete-account', userAuth, async (req, res) => {
  const userId = req.user.id;
  const connection = await pool.getConnection();
  const filesToDelete = [];

  try {
    // ---------- 业务守卫（事务前校验） ----------
    // 1. 待付款订单（status=0）
    const [pendingOrders] = await connection.execute(
      'SELECT COUNT(*) AS cnt FROM orders WHERE user_id = ? AND status = 0',
      [userId]
    );
    if (pendingOrders[0].cnt > 0) {
      return res.status(409).json({
        status: 'error',
        message: '您有待付款订单，请先完成支付或取消订单后再注销账户'
      });
    }

    // 2. 创建的搭子队伍仍有其他成员（队伍会随用户级联删除，影响他人）
    const [ownedTeams] = await connection.execute(
      `SELECT t.id FROM teams t
       WHERE t.creator_id = ? AND t.status = 1
         AND EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = t.id AND tm.user_id <> ?)
       LIMIT 1`,
      [userId, userId]
    );
    if (ownedTeams.length > 0) {
      return res.status(409).json({
        status: 'error',
        message: '您创建的搭子队伍仍有其他成员，请先解散队伍后再注销账户'
      });
    }

    // ---------- 收集实名认证材料文件（事务成功后尽力删除） ----------
    const [studentApps] = await connection.execute(
      'SELECT student_card_image, chsi_report_image FROM student_auth_applications WHERE user_id = ?',
      [userId]
    );
    const collectUpload = (imageUrl, subdir) => {
      if (typeof imageUrl !== 'string') return;
      const match = imageUrl.match(new RegExp(`^/uploads/${subdir}/(\\d+-[a-z0-9]+)\\.(jpg|jpeg|png)$`, 'i'));
      if (!match) return;
      const filePath = path.join(__dirname, '../uploads', subdir, match[1] + '.' + match[2]);
      if (fs.existsSync(filePath)) filesToDelete.push(filePath);
    };
    studentApps.forEach((app) => {
      collectUpload(app.student_card_image, 'student-cards');
      collectUpload(app.chsi_report_image, 'chsi-reports');
    });

    // ---------- 事务内删除 ----------
    await connection.beginTransaction();

    // 无外键的表需显式清理；计数列先修正再删记录
    // 1) 笔记点赞：递减他人笔记的 likes 计数（本人笔记随用户级联删除，无需处理）
    await connection.execute(
      `UPDATE contents c
         JOIN content_likes cl ON cl.content_id = c.id AND cl.user_id = ?
         SET c.likes = GREATEST(c.likes - 1, 0)
       WHERE c.user_id <> ?`,
      [userId, userId]
    );
    await connection.execute('DELETE FROM content_likes WHERE user_id = ?', [userId]);

    // 2) 笔记评论：递减他人笔记的 comments 计数
    await connection.execute(
      `UPDATE contents c
         JOIN content_comments cc ON cc.content_id = c.id AND cc.user_id = ?
         SET c.comments = GREATEST(c.comments - 1, 0)
       WHERE c.user_id <> ?`,
      [userId, userId]
    );
    await connection.execute('DELETE FROM content_comments WHERE user_id = ?', [userId]);

    // 3) 关注关系（双向）
    await connection.execute(
      'DELETE FROM user_follows WHERE follower_id = ? OR following_id = ?',
      [userId, userId]
    );

    // 4) 站内消息（无外键，归属本人）
    await connection.execute('DELETE FROM user_messages WHERE user_id = ?', [userId]);

    // 5) 安全事件记录（含用户行为数据）
    await connection.execute('DELETE FROM security_events WHERE user_id = ?', [userId]);

    // 6) 邮箱验证码（按邮箱关联，无 user_id 字段）
    if (req.user.email) {
      await connection.execute('DELETE FROM email_codes WHERE email = ?', [req.user.email]);
    }

    // 7) 加入他人队伍的成员计数修正（成员行随后随用户级联删除）
    await connection.execute(
      `UPDATE teams t
         JOIN team_members tm ON tm.team_id = t.id AND tm.user_id = ?
         SET t.current_members = GREATEST(t.current_members - 1, 1)
       WHERE t.creator_id <> ?`,
      [userId, userId]
    );

    // 8) 会话表（由 run-007 迁移创建，无外键不级联）显式删除，令所有 token/refresh_token 立即失效
    await connection.execute('DELETE FROM user_sessions WHERE user_id = ?', [userId]);

    // 9) 删除用户主记录：以下表均 ON DELETE CASCADE 级联删除——
    //    user_sessions（会话即时失效）、cart_items/orders/order_items、
    //    自建 teams/team_members、points_records、contents（笔记）、messages/conversations、
    //    user_membership(+history)/user_benefits、user_task_completions、
    //    charity_task_submissions、student_auth_applications(+audit_records)、
    //    spot_posts/spot_post_likes/spot_post_comments、password_reset_codes
    const [result] = await connection.execute('DELETE FROM users WHERE id = ?', [userId]);
    if (!result.affectedRows) {
      throw new Error('用户不存在');
    }

    // 10) 级联删除后清理孤儿行（点赞/评论表无外键，随笔记删除产生孤儿数据）
    await connection.execute(
      'DELETE cl FROM content_likes cl LEFT JOIN contents c ON c.id = cl.content_id WHERE c.id IS NULL'
    );
    await connection.execute(
      'DELETE cc FROM content_comments cc LEFT JOIN contents c ON c.id = cc.content_id WHERE c.id IS NULL'
    );

    await connection.commit();

    // ---------- 事务外善后（尽力而为，失败不影响注销结果） ----------
    try {
      const wsServer = require('../services/wsServer');
      wsServer.disconnectUser(userId);
    } catch (wsErr) {
      console.error('注销账户断开 WebSocket 失败:', wsErr.message);
    }
    filesToDelete.forEach((f) => {
      try {
        fs.unlinkSync(f);
      } catch (e) {
        console.error('注销账户删除上传文件失败:', f, e.message);
      }
    });

    console.log(`[Auth] 用户 ${userId} 已注销账户并删除全部关联数据`);

    res.json({ status: 'ok', message: '账户注销成功' });
  } catch (error) {
    try {
      await connection.rollback();
    } catch (_) { /* 事务未开启时忽略 */ }
    console.error('账号注销失败:', error);
    res.status(500).json({ status: 'error', message: '注销失败，请稍后重试' });
  } finally {
    connection.release();
  }
});

module.exports = router;
