const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { validateSession } = require('./audit');

// 管理员认证中间件
const adminAuth = async (req, res, next) => {
  try {
    // 从请求头获取 Authorization
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        status: 'error',
        message: '未提供有效的认证令牌'
      });
    }
    
    const token = authHeader.split(' ')[1];
    
    // 验证 JWT token
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'default_jwt_secret_key_change_me');
    
    // 检查 decoded 是否包含管理员 ID
    if (!decoded || !decoded.adminId) {
      return res.status(401).json({
        status: 'error',
        message: '无效的认证令牌'
      });
    }
    
    // 从数据库查询管理员信息
    const [admins] = await pool.execute(
      'SELECT * FROM admins WHERE id = ?',
      [decoded.adminId]
    );
    
    if (admins.length === 0) {
      return res.status(401).json({
        status: 'error',
        message: '管理员账户不存在或已被禁用'
      });
    }
    
    // 将管理员信息挂载到请求对象
    req.admin = admins[0];
    next();
  } catch (error) {
    console.error('管理员认证失败:', error);
    
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        status: 'error',
        message: '认证令牌已过期'
      });
    }
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        status: 'error',
        message: '无效的认证令牌'
      });
    }
    
    return res.status(500).json({
      status: 'error',
      message: '认证失败',
      error: error.message
    });
  }
};

// 普通用户认证中间件
const userAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        status: 'error',
        message: '未提供有效的认证令牌'
      });
    }
    
    const token = authHeader.split(' ')[1];
    
    const sessionResult = await validateSession(token);
    if (!sessionResult.valid) {
      return res.status(401).json({
        status: 'error',
        message: '认证令牌已失效，请重新登录',
        code: 'TOKEN_INVALID'
      });
    }
    
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'default_jwt_secret_key_change_me');
    
    if (!decoded || !decoded.userId) {
      return res.status(401).json({
        status: 'error',
        message: '无效的认证令牌'
      });
    }
    
    const [users] = await pool.execute(
      'SELECT * FROM users WHERE id = ? AND status = 1',
      [decoded.userId]
    );
    
    if (users.length === 0) {
      return res.status(401).json({
        status: 'error',
        message: '用户账户不存在或已被禁用'
      });
    }
    
    req.user = users[0];
    req.session = sessionResult.session;
    next();
  } catch (error) {
    console.error('用户认证失败:', error);
    
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        status: 'error',
        message: '认证令牌已过期',
        code: 'TOKEN_EXPIRED'
      });
    }
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        status: 'error',
        message: '无效的认证令牌'
      });
    }
    
    return res.status(500).json({
      status: 'error',
      message: '认证失败',
      error: error.message
    });
  }
};

module.exports = {
  adminAuth,
  userAuth
};
