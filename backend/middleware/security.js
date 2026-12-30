const crypto = require('crypto');

const securityConfig = {
  maxLoginAttempts: 5,
  lockDurationMinutes: 15,
  tokenExpiryHours: 24,
  refreshTokenExpiryDays: 7,
  passwordMinLength: 6,
  passwordMaxLength: 50,
  usernameMinLength: 3,
  usernameMaxLength: 20,
  codeExpiryMinutes: 5,
  allowedOrigins: ['http://localhost:3000', 'http://127.0.0.1:3000'],
  rateLimitWindowMs: 15 * 60 * 1000,
  rateLimitMaxRequests: process.env.NODE_ENV === 'production' ? 200 : 5000,
  anomalyDetection: {
    maxDevicesPerHour: 5,
    maxLocationsPerDay: 3,
    suspiciousTimeStart: 0,
    suspiciousTimeEnd: 5
  }
};

const securityHeaders = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  
  const origin = req.headers.origin;
  if (origin && securityConfig.allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  }
  
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  
  next();
};

const xssSanitize = (str) => {
  if (typeof str !== 'string') return str;
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;')
    .replace(/\\/g, '&#x5C;')
    .replace(/`/g, '&#96;')
    .replace(/=/g, '&#x3D;');
};

// 不应被 XSS 转义的敏感字段（防止破坏密码、令牌等）
// name/description/image：商城商品字段，仅管理员可写，转义会破坏图片路径中的 "/" 与文案
// student_card_image/chsi_report_image：学生认证图片路径，服务端生成的 /uploads 相对路径，
// 路由内有正则白名单 + 文件存在性校验，转义 "/" 会破坏路径
// videoUrl/videoCover：视频笔记的视频与封面路径（服务端上传接口生成的 /uploads 相对路径，
// notes 发布路由内另有 URL 白名单正则校验），转义 "/" 会污染成 &#x2F;... 导致前端无法加载
// avatar：用户头像（微信外链 https://thirdwx.qlogo.cn/... 或 /uploads 相对路径），仅在
// <image src> 中展示、无脚本执行面，转义 "/" 会破坏微信头像 URL
const SKIP_SANITIZE_KEYS = new Set([
  'password', 'password_confirmation', 'confirmPassword',
  'newPassword', 'oldPassword', 'token', 'refreshToken',
  'code', 'resetToken', 'activationToken', 'identifier',
  'name', 'description', 'image',
  'student_card_image', 'chsi_report_image',
  'videoUrl', 'videoCover', 'avatar'
]);

const sanitizeInput = (req, res, next) => {
  if (req.body) {
    for (const key in req.body) {
      if (typeof req.body[key] === 'string' && !SKIP_SANITIZE_KEYS.has(key)) {
        req.body[key] = xssSanitize(req.body[key].trim());
      }
    }
  }
  
  if (req.query) {
    for (const key in req.query) {
      if (typeof req.query[key] === 'string' && !SKIP_SANITIZE_KEYS.has(key)) {
        req.query[key] = xssSanitize(req.query[key].trim());
      }
    }
  }
  
  if (req.params) {
    for (const key in req.params) {
      if (typeof req.params[key] === 'string' && !SKIP_SANITIZE_KEYS.has(key)) {
        req.params[key] = xssSanitize(req.params[key].trim());
      }
    }
  }
  
  next();
};

const getClientIp = (req) => {
  return req.headers['x-forwarded-for'] ||
         req.headers['x-real-ip'] ||
         req.connection.remoteAddress ||
         req.socket.remoteAddress ||
         (req.connection.socket ? req.connection.socket.remoteAddress : null);
};

const generateToken = (length = 32) => {
  return crypto.randomBytes(length).toString('hex');
};

const generateSessionId = () => {
  return crypto.randomBytes(32).toString('hex');
};

const generateCode = (length = 6) => {
  return Math.random().toString(10).substring(2, 2 + length);
};

const validateUsername = (username) => {
  if (!username) {
    return { valid: false, message: '用户名不能为空' };
  }
  if (typeof username !== 'string') {
    return { valid: false, message: '用户名格式不正确' };
  }
  if (username.length < securityConfig.usernameMinLength) {
    return { valid: false, message: `用户名至少需要${securityConfig.usernameMinLength}个字符` };
  }
  if (username.length > securityConfig.usernameMaxLength) {
    return { valid: false, message: `用户名最多${securityConfig.usernameMaxLength}个字符` };
  }
  const usernameRegex = /^[a-zA-Z0-9_]+$/;
  if (!usernameRegex.test(username)) {
    return { valid: false, message: '用户名只能包含字母、数字和下划线' };
  }
  return { valid: true };
};

const validatePassword = (password, options = {}) => {
  if (!password) {
    return { valid: false, message: '密码不能为空' };
  }
  if (typeof password !== 'string') {
    return { valid: false, message: '密码格式不正确' };
  }
  if (password.length < securityConfig.passwordMinLength) {
    return { valid: false, message: `密码至少需要${securityConfig.passwordMinLength}个字符` };
  }
  if (password.length > securityConfig.passwordMaxLength) {
    return { valid: false, message: `密码最多${securityConfig.passwordMaxLength}个字符` };
  }

  // 密码强度检查
  const requireStrong = options.requireStrong !== false;
  if (requireStrong) {
    const hasLetter = /[a-zA-Z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    const hasSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(password);
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);

    const strengthChecks = [hasLetter, hasNumber, hasSpecial].filter(Boolean).length;
    if (strengthChecks < 2) {
      return { valid: false, message: '密码必须包含字母、数字和特殊字符中的至少两种类型' };
    }

    if (!hasUpperCase || !hasLowerCase) {
      return { valid: false, message: '密码必须同时包含大写和小写字母' };
    }
  }

  return { valid: true };
};

const validatePhone = (phone) => {
  if (!phone) {
    return { valid: false, message: '手机号不能为空' };
  }
  const phoneRegex = /^1[3-9]\d{9}$/;
  if (!phoneRegex.test(phone)) {
    return { valid: false, message: '手机号格式不正确' };
  }
  return { valid: true };
};

const validateEmail = (email) => {
  if (!email) {
    return { valid: false, message: '邮箱不能为空' };
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return { valid: false, message: '邮箱格式不正确' };
  }
  return { valid: true };
};

// 公开只读接口白名单 - 这些接口不参与全局限流计数
// 注意：本中间件挂载于 '/api'，此时 req.path 不含 '/api' 前缀，
// 因此统一用 req.originalUrl（含 '/api' 前缀、不含 query）做匹配
const RATELIMIT_WHITELIST = [
  { method: 'GET', path: '/api/charity/list' },
  { method: 'GET', path: '/api/teams' },
  { method: 'GET', path: '/api/test-db' },
  // 商城高频只读接口（商品列表/详情、购物车/积分读取，页面 onShow 每次都会拉取）
  { method: 'GET', path: '/api/mall/products' },
  { method: 'GET', pattern: /^\/api\/mall\/products\/\d+$/ },
  { method: 'GET', path: '/api/mall/cart' },
  { method: 'GET', pattern: /^\/api\/points\/\d+$/ },
  // 景点留言游客浏览接口（扫码进入/浏览留言/周榜，公开只读）
  { method: 'GET', pattern: /^\/api\/spots\/code\/[^/]+$/ },
  { method: 'GET', pattern: /^\/api\/spots\/\d+\/posts$/ },
  { method: 'GET', pattern: /^\/api\/spots\/\d+\/ranking$/ },
  // 消息中心未读数轮询（WS 断线时的角标兜底刷新）
  { method: 'GET', path: '/api/messages/unread-count' },
  // 社区笔记发现页（feed/话题/详情/评论列表，游客可刷的公开只读接口）
  { method: 'GET', path: '/api/notes' },
  { method: 'GET', path: '/api/notes/topics' },
  { method: 'GET', pattern: /^\/api\/notes\/\d+$/ },
  { method: 'GET', pattern: /^\/api\/notes\/\d+\/comments$/ },
  // 管理端接口：adminAuth/requirePermission 保护的可信低频操作。
  // 管理后台与小程序共享出口 IP（开发环境同为 127.0.0.1），全局限流一旦锁定
  // 会导致管理员审核工作整体瘫痪；登录爆破由 loginRateLimiter 专门防护
  //（/admin/login 不在此豁免范围内，仍计入全局限流）。
  { method: 'GET', pattern: /^\/api\/admin\// },
  { method: 'POST', pattern: /^\/api\/admin\/(?!login$)/ },
  { method: 'PUT', pattern: /^\/api\/admin\// },
  { method: 'DELETE', pattern: /^\/api\/admin\// },
  { method: 'GET', pattern: /^\/api\/charity\/admin\// },
  { method: 'POST', pattern: /^\/api\/charity\/admin\// },
  { method: 'PUT', pattern: /^\/api\/charity\/admin\// },
  { method: 'DELETE', pattern: /^\/api\/charity\/admin\// },
  // 智旅问道 AI 接口（问答/攻略/行程/微调 + 偏好/保存记录的读写均需登录，
  // 调用频次低但单次耗时长，且由 ai_usage_logs 每日配额单独限流，豁免全局限流防止 429 锁死）
  { method: 'GET', pattern: /^\/api\/ai\// },
  { method: 'POST', pattern: /^\/api\/ai\// },
  { method: 'PUT', pattern: /^\/api\/ai\// },
  { method: 'DELETE', pattern: /^\/api\/ai\// },
  // 限流诊断接口：锁死期间仍可观测计数，定位高频请求来源
  { method: 'GET', path: '/api/rate-limit-debug' }
];

const isRateLimitExempt = (req) => {
  const url = (req.originalUrl || req.path).split('?')[0];
  return RATELIMIT_WHITELIST.some(
    rule => req.method === rule.method && (
      (rule.path && url === rule.path) ||
      (rule.pattern && rule.pattern.test(url))
    )
  );
};

const rateLimiter = (() => {
  const requests = new Map();

  // 定期清理过期 IP 记录，防止内存泄漏
  const CLEANUP_INTERVAL = 15 * 60 * 1000; // 15分钟
  setInterval(() => {
    const now = Date.now();
    const windowStart = now - securityConfig.rateLimitWindowMs;
    for (const [ip, timestamps] of requests.entries()) {
      const valid = timestamps.filter(t => t > windowStart);
      if (valid.length === 0) {
        requests.delete(ip);
      } else {
        requests.set(ip, valid);
      }
    }
  }, CLEANUP_INTERVAL);

  const middleware = (req, res, next) => {
    // 白名单接口直接放行，不计数
    if (isRateLimitExempt(req)) {
      return next();
    }
    
    const ip = getClientIp(req);
    const now = Date.now();
    const windowStart = now - securityConfig.rateLimitWindowMs;
    
    if (!requests.has(ip)) {
      requests.set(ip, []);
    }
    
    const userRequests = requests.get(ip).filter(time => time > windowStart);
    
    if (userRequests.length >= securityConfig.rateLimitMaxRequests) {
      console.warn(`[rateLimiter] 429 拦截: ip=${ip}, 15分钟窗口内第 ${userRequests.length} 次请求, path=${req.originalUrl}`);
      res.set('Retry-After', '60');
      return res.status(429).json({
        status: 'error',
        message: '请求过于频繁，请稍后再试'
      });
    }
    
    userRequests.push(now);
    requests.set(ip, userRequests);
    next();
  };

  // 限流计数诊断（仅开发环境调试用）
  middleware.getStats = () => {
    const windowStart = Date.now() - securityConfig.rateLimitWindowMs;
    const ips = [];
    for (const [ip, timestamps] of requests.entries()) {
      const valid = timestamps.filter(t => t > windowStart);
      if (valid.length > 0) ips.push({ ip, count: valid.length });
    }
    ips.sort((a, b) => b.count - a.count);
    return {
      node_env: process.env.NODE_ENV || '(未设置)',
      max_requests: securityConfig.rateLimitMaxRequests,
      window_ms: securityConfig.rateLimitWindowMs,
      ips: ips.slice(0, 10)
    };
  };

  return middleware;
})();

const loginRateLimiter = (() => {
  const attempts = new Map();
  
  return (req, res, next) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const key = `login:${ip}`;
    
    if (!attempts.has(key)) {
      attempts.set(key, []);
    }
    
    const userAttempts = attempts.get(key).filter(time => time > now - securityConfig.rateLimitWindowMs);
    
    if (userAttempts.length >= (process.env.NODE_ENV === 'production' ? 10 : 50)) {
      res.set('Retry-After', '300');
      return res.status(429).json({
        status: 'error',
        message: '登录尝试次数过多，请稍后再试'
      });
    }
    
    userAttempts.push(now);
    attempts.set(key, userAttempts);
    next();
  };
})();

const maskSensitiveData = (data) => {
  if (!data) return data;
  
  const masked = { ...data };
  
  if (masked.password) {
    masked.password = '***';
  }
  if (masked.token) {
    masked.token = '***';
  }
  if (masked.refreshToken) {
    masked.refreshToken = '***';
  }
  if (masked.code) {
    masked.code = '***';
  }
  
  return masked;
};

module.exports = {
  securityConfig,
  securityHeaders,
  sanitizeInput,
  xssSanitize,
  getClientIp,
  generateToken,
  generateSessionId,
  generateCode,
  validateUsername,
  validatePassword,
  validatePhone,
  validateEmail,
  rateLimiter,
  loginRateLimiter,
  maskSensitiveData
};
