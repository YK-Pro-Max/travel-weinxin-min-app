// 崩溃防护 + 文件日志（必须最先加载：兜底全局异常，镜像所有输出到 backend/logs/）
require('./lib/crashGuard');

// 加载环境变量（必须在其他模块导入之前）
require('dotenv').config();

const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('./config/db');
const { adminAuth, userAuth } = require('./middleware/auth');
const { securityHeaders, sanitizeInput, rateLimiter, loginRateLimiter, validatePassword } = require('./middleware/security');
const { cleanExpiredSessions, logAttempt } = require('./middleware/audit');
const { requirePermission, requireSuperAdmin, PERMISSIONS } = require('./middleware/rbac');
const { logOperation, logTaskCreate, logTaskEdit, logTaskEnable, logTaskDisable } = require('./middleware/operationLog');
const authRoutes = require('./routes/auth');
const messageRoutes = require('./routes/messages');
const charityRoutes = require('./routes/charity');
const { noteRoutes, socialRoutes } = require('./routes/notes');
const studentAuthRoutes = require('./routes/studentAuth');
const adminStudentAuthRoutes = require('./routes/adminStudentAuth');
const aiRoutes = require('./routes/ai');
const { spotRoutes, postRoutes, adminSpotRoutes } = require('./routes/scenicSpots');
const { mallUserRoutes, mallAdminRoutes } = require('./routes/mall');
const { startSpotJobs } = require('./services/spotJobs');

const wsServer = require('./services/wsServer');

const app = express();
const port = process.env.PORT || 3000;

// ==================== 文件上传配置 ====================

// 图片上传配置
const imagesDir = path.join(__dirname, 'uploads', 'images');
if (!fs.existsSync(imagesDir)) {
  fs.mkdirSync(imagesDir, { recursive: true });
}

// 【修复 2026-10-29】multer 显式 diskStorage（回调式 destination/filename）会触发
// 微信开发者工具模拟器 wx.uploadFile 成功后的应用服务崩溃（上传成功→模拟器冷启动
// →小程序被重置回入口首页）。复现实验：dest 模式 + limits/fileFilter 均不触发。
// 故改用 dest 简写模式，文件扩展名由 finalizeUploadName 在响应前重命名补全。
const imageUpload = multer({
  dest: imagesDir,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      'image/jpeg', 
      'image/png', 
      'image/jpg',
      'image/webp',
      'image/gif',
      'image/bmp'
    ];
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];
    const ext = path.extname(file.originalname).toLowerCase();
    
    if (allowedTypes.includes(file.mimetype) || allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      // 带 status 的错误交给全局错误处理中间件返回 400（纯 Error 会落到 500）
      const err = new Error('仅支持 JPG、PNG、WEBP、GIF、BMP 格式的图片');
      err.status = 400;
      cb(err);
    }
  }
});

// 视频上传配置
const videosDir = path.join(__dirname, 'uploads', 'videos');
if (!fs.existsSync(videosDir)) {
  fs.mkdirSync(videosDir, { recursive: true });
}

// 同 imageUpload：dest 模式规避模拟器 uploadFile 崩溃 bug，扩展名由重命名补全
const videoUpload = multer({
  dest: videosDir,
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      'video/mp4', 
      'video/mov', 
      'video/avi', 
      'video/flv',
      'video/wmv',
      'video/mkv',
      'video/quicktime',
      'video/x-msvideo',
      'video/x-flv'
    ];
    const allowedExtensions = ['.mp4', '.mov', '.avi', '.flv', '.wmv', '.mkv'];
    const ext = path.extname(file.originalname).toLowerCase();
    
    if (allowedTypes.includes(file.mimetype) || allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('仅支持 MP4、MOV、AVI、FLV、WMV、MKV 格式的视频'));
    }
  }
});

// 无扩展名上传文件的嗅探静态服务（必须挂在 express.static 之前）
// 【背景】multer dest 模式（规避模拟器 uploadFile 崩溃 bug，见 utils/uploadHelper.js）
// 生成的文件名是 32 位 hex、不带扩展名，express.static 会以
// application/octet-stream 返回，部分小程序组件按 Content-Type 解码会失败。
// 此中间件按文件头 magic bytes 嗅探真实类型并附带正确 Content-Type 返回。
const sniffImageType = (buf) => {
  if (buf.length < 12) return 'application/octet-stream';
  if (buf[0] === 0xFF && buf[1] === 0xD8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  if (buf[0] === 0x42 && buf[1] === 0x4D) return 'image/bmp';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[8] === 0x57 && buf[9] === 0x45) return 'image/webp'; // RIFF....WEBP
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return 'video/mp4';  // ....ftyp
  return 'application/octet-stream';
};

app.get(['/uploads/images/:name', '/uploads/videos/:name', '/uploads/charity/:name', '/uploads/student-cards/:name', '/uploads/chsi-reports/:name'], (req, res, next) => {
  const name = path.basename(req.params.name || '');
  // 带扩展名的文件（历史数据）交给 express.static 按常规处理
  if (path.extname(name)) return next();
  const subDir = req.baseUrl || req.path.replace(/\/[^/]+$/, '');
  const filePath = path.join(__dirname, 'uploads', path.relative('/uploads', subDir), name);
  fs.readFile(filePath, (err, buf) => {
    if (err) return next();
    res.setHeader('Content-Type', sniffImageType(buf));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buf);
  });
});

// 静态文件服务：上传的图片
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// 中间件
app.use(cors());
app.use(securityHeaders);
app.use(bodyParser.json({ limit: '10mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
app.use(sanitizeInput);

// 【临时诊断日志】记录所有非 GET 请求的方法/路径/状态码，用于排查"请求消失"类问题；问题闭环后可删除
app.use((req, res, next) => {
  if (req.method === 'GET') return next();
  const start = Date.now();
  res.on('finish', () => {
    console.log(`[REQ] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
  });
  next();
});

// 数据库连接测试路由（在限流之前，避免健康检查消耗限流配额）
app.get('/api/test-db', async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const [rows] = await connection.execute('SELECT 1 + 1 AS result');

    res.json({
      status: 'ok',
      message: '数据库连接成功！',
      result: rows[0].result
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '数据库连接失败',
      error: error.message
    });
  } finally {
    // 必须释放，否则 MySQL 抖动时（如 MySQL 重启）每次探测都会泄漏一个连接，逐渐耗尽连接池
    if (connection) connection.release();
  }
});

// 限流仅应用于 API 路由（/api/test-db 已在上面定义，不受限流影响）
app.use('/api', rateLimiter);

// 限流计数诊断（仅开发环境，不受限流影响）
app.get('/api/rate-limit-debug', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ status: 'error', message: 'Not Found' });
  }
  res.json({ status: 'ok', data: rateLimiter.getStats() });
});

// 测试路由
app.get('/', (req, res) => {
  res.json({ 
    message: 'WeCheat 后端服务运行正常！',
    status: 'ok',
    timestamp: new Date().toISOString()
  });
});

// ==================== 管理员相关路由 ====================

// 管理员登录接口（含审计日志）
app.post('/api/admin/login', loginRateLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;
    
    // 参数验证
    if (!username || !password) {
      await logAttempt(null, username, req, 'admin_login', false, '缺少参数');
      return res.status(400).json({
        status: 'error',
        message: '用户名和密码不能为空'
      });
    }
    
    // 查询管理员
    const [admins] = await pool.execute(
      'SELECT * FROM admins WHERE username = ?',
      [username]
    );
    
    if (admins.length === 0) {
      await logAttempt(null, username, req, 'admin_login', false, '管理员不存在');
      return res.status(401).json({
        status: 'error',
        message: '用户名或密码错误'
      });
    }
    
    const admin = admins[0];
    
    // 检查账户状态
    if (admin.status !== undefined && admin.status !== 1) {
      await logAttempt(admin.id, username, req, 'admin_login', false, '账户已禁用');
      return res.status(403).json({
        status: 'error',
        message: '账户已被禁用'
      });
    }
    
    // 验证密码（支持 bcrypt 哈希密码和明文密码，兼容现有数据）
    let passwordValid = false;
    try {
      passwordValid = await bcrypt.compare(password, admin.password);
    } catch (bcryptError) {
      passwordValid = password === admin.password;
    }
    
    if (!passwordValid) {
      await logAttempt(admin.id, username, req, 'admin_login', false, '密码错误');
      return res.status(401).json({
        status: 'error',
        message: '用户名或密码错误'
      });
    }
    
    // 更新最后登录信息
    const ipAddress = req.headers['x-forwarded-for'] || req.connection.remoteAddress || 'unknown';
    const userAgent = (req.headers['user-agent'] || '').substring(0, 255);
    await pool.execute(
      'UPDATE admins SET last_login_at = NOW(), last_login_ip = ? WHERE id = ?',
      [ipAddress, admin.id]
    );
    
    // 生成 JWT Token
    const token = jwt.sign(
      {
        adminId: admin.id,
        username: admin.username,
        role: admin.role
      },
      process.env.JWT_SECRET || 'default_jwt_secret_key_change_me',
      { expiresIn: '24h' }
    );
    
    await logAttempt(admin.id, username, req, 'admin_login', true, null);
    
    // 返回登录成功响应
    res.json({
      status: 'ok',
      message: '登录成功',
      data: {
        token,
        admin: {
          id: admin.id,
          username: admin.username,
          role: admin.role,
          lastLoginAt: new Date().toISOString()
        }
      }
    });
  } catch (error) {
    console.error('管理员登录失败:', error);
    await logAttempt(null, req.body.username, req, 'admin_login', false, error.message);
    res.status(500).json({
      status: 'error',
      message: '登录失败',
      error: error.message
    });
  }
});

// 团队相关路由
app.get('/api/teams', async (req, res) => {
  try {
    const [teams] = await pool.execute(
      'SELECT * FROM teams WHERE status = 1 ORDER BY created_at DESC'
    );
    
    res.json({
      status: 'ok',
      teams
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '获取团队失败',
      error: error.message
    });
  }
});

// 获取用户信息接口
app.get('/api/user/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    const [users] = await pool.execute(
      'SELECT * FROM users WHERE id = ?',
      [id]
    );
    
    if (users.length > 0) {
      res.json({
        status: 'ok',
        user: users[0]
      });
    } else {
      res.json({
        status: 'error',
        message: '用户不存在'
      });
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '获取用户信息失败',
      error: error.message
    });
  }
});

// 更新用户信息接口
app.put('/api/user/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { nickname, avatar, gender, mbti, university } = req.body;
    
    await pool.execute(
      'UPDATE users SET nickname = ?, avatar = ?, gender = ?, mbti = ?, university = ? WHERE id = ?',
      [nickname, avatar, gender, mbti, university, id]
    );
    
    res.json({
      status: 'ok',
      message: '用户信息更新成功'
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '更新用户信息失败',
      error: error.message
    });
  }
});

// 积分相关接口
app.get('/api/points/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    const [users] = await pool.execute(
      'SELECT points FROM users WHERE id = ?',
      [userId]
    );
    
    if (users.length > 0) {
      const [records] = await pool.execute(
        'SELECT * FROM points_records WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
        [userId]
      );
      
      res.json({
        status: 'ok',
        points: users[0].points,
        records
      });
    } else {
      res.json({
        status: 'error',
        message: '用户不存在'
      });
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '获取积分失败',
      error: error.message
    });
  }
});

// 完成任务获取积分
app.post('/api/tasks/complete', userAuth, async (req, res) => {
  try {
    // 安全：userId 一律取认证身份，不信任请求体（防越权替他人刷积分）
    const userId = req.user.id;
    const taskId = parseInt(req.body.taskId);

    if (!Number.isInteger(taskId)) {
      return res.json({
        status: 'error',
        message: '任务不存在'
      });
    }

    // 从数据库查询任务（须为上架任务）
    const [tasks] = await pool.execute(
      'SELECT points FROM tasks WHERE id = ? AND is_active = 1',
      [taskId]
    );

    if (tasks.length === 0) {
      return res.json({
        status: 'error',
        message: '任务不存在'
      });
    }

    const taskPoints = tasks[0].points;

    // 防重复完成：user_task_completions 有 (user_id, task_id) 唯一键
    const [existing] = await pool.execute(
      'SELECT id FROM user_task_completions WHERE user_id = ? AND task_id = ?',
      [userId, taskId]
    );
    if (existing.length > 0) {
      return res.json({
        status: 'error',
        message: '该任务已完成，不能重复领取积分'
      });
    }

    // 开启事务
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // 更新用户积分
      await connection.execute(
        'UPDATE users SET points = points + ? WHERE id = ?',
        [taskPoints, userId]
      );

      // 记录积分变动
      await connection.execute(
        'INSERT INTO points_records (user_id, points, type, reason, created_at) VALUES (?, ?, ?, ?, ?)',
        [userId, taskPoints, 1, '完成任务', new Date()]
      );

      // 记录任务完成（唯一键兜底防并发重复领取）
      try {
        await connection.execute(
          'INSERT INTO user_task_completions (user_id, task_id) VALUES (?, ?)',
          [userId, taskId]
        );
      } catch (dupErr) {
        if (dupErr && dupErr.code === 'ER_DUP_ENTRY') {
          await connection.rollback();
          return res.json({
            status: 'error',
            message: '该任务已完成，不能重复领取积分'
          });
        }
        throw dupErr;
      }

      await connection.commit();

      // 获取更新后的积分
      const [users] = await connection.execute(
        'SELECT points FROM users WHERE id = ?',
        [userId]
      );

      res.json({
        status: 'ok',
        message: '任务完成，获得积分',
        points: users[0].points,
        earnedPoints: taskPoints
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '完成任务失败',
      error: error.message
    });
  }
});

// 积分兑换
app.post('/api/points/exchange', userAuth, async (req, res) => {
  try {
    // 安全：userId 一律取认证身份，不信任请求体（防越权操作他人账户）
    const userId = req.user.id;
    const itemId = req.body.itemId;
    const itemName = String(req.body.itemName || '').trim().substring(0, 100);
    const pointCost = parseInt(req.body.pointCost);

    // 安全：兑换价格必须为正整数（负数会把扣分变成加分）
    if (!Number.isInteger(pointCost) || pointCost <= 0 || pointCost > 100000) {
      return res.json({
        status: 'error',
        message: '兑换积分价格无效'
      });
    }
    if (!itemName) {
      return res.json({
        status: 'error',
        message: '兑换项目无效'
      });
    }

    // 开启事务
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // 检查积分是否足够（事务内校验+条件更新，防并发超扣）
      const [users] = await connection.execute(
        'SELECT points FROM users WHERE id = ?',
        [userId]
      );
      
      if (users.length === 0) {
        await connection.rollback();
        return res.json({
          status: 'error',
          message: '用户不存在'
        });
      }
      
      if (users[0].points < pointCost) {
        await connection.rollback();
        return res.json({
          status: 'error',
          message: '积分不足'
        });
      }
      
      // 扣除积分（条件更新：余额不足时 affectedRows=0，防并发超扣为负数）
      const [upd] = await connection.execute(
        'UPDATE users SET points = points - ? WHERE id = ? AND points >= ?',
        [pointCost, userId, pointCost]
      );
      if (upd.affectedRows === 0) {
        await connection.rollback();
        return res.json({
          status: 'error',
          message: '积分不足'
        });
      }
      
      // 记录积分变动
      await connection.execute(
        'INSERT INTO points_records (user_id, points, type, reason, created_at) VALUES (?, ?, ?, ?, ?)',
        [userId, pointCost, 2, `兑换${itemName}`, new Date()]
      );
      
      await connection.commit();
      
      // 获取更新后的积分
      const [updatedUsers] = await connection.execute(
        'SELECT points FROM users WHERE id = ?',
        [userId]
      );
      
      res.json({
        status: 'ok',
        message: '兑换成功',
        points: updatedUsers[0].points,
        spentPoints: pointCost
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '兑换失败',
      error: error.message
    });
  }
});

// 积分抵扣
app.post('/api/points/deduct', userAuth, async (req, res) => {
  try {
    // 安全：userId 一律取认证身份，不信任请求体（防越权扣减他人积分）
    const userId = req.user.id;
    const orderId = String(req.body.orderId || '').trim().substring(0, 50);
    const points = parseInt(req.body.points);

    if (!orderId) {
      return res.json({
        status: 'error',
        message: '缺少订单号'
      });
    }
    // 安全：抵扣积分为正整数，防负数变相加分；同一订单禁止重复抵扣
    if (!Number.isInteger(points) || points <= 0 || points > 100000) {
      return res.json({
        status: 'error',
        message: '抵扣积分无效'
      });
    }

    // 开启事务
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // 防重复抵扣：同一订单已存在抵扣记录则拒绝
      const [dups] = await connection.execute(
        "SELECT id FROM points_records WHERE user_id = ? AND type = 2 AND reason = ?",
        [userId, `订单${orderId}积分抵扣`]
      );
      if (dups.length > 0) {
        await connection.rollback();
        return res.json({
          status: 'error',
          message: '该订单已抵扣过积分，不能重复抵扣'
        });
      }

      // 检查积分是否足够
      const [users] = await connection.execute(
        'SELECT points FROM users WHERE id = ?',
        [userId]
      );
      
      if (users.length === 0) {
        await connection.rollback();
        return res.json({
          status: 'error',
          message: '用户不存在'
        });
      }
      
      if (users[0].points < points) {
        await connection.rollback();
        return res.json({
          status: 'error',
          message: '积分不足'
        });
      }
      
      // 扣除积分（条件更新防并发超扣为负）
      const [upd] = await connection.execute(
        'UPDATE users SET points = points - ? WHERE id = ? AND points >= ?',
        [points, userId, points]
      );
      if (upd.affectedRows === 0) {
        await connection.rollback();
        return res.json({
          status: 'error',
          message: '积分不足'
        });
      }
      
      // 记录积分变动
      await connection.execute(
        'INSERT INTO points_records (user_id, points, type, reason, created_at) VALUES (?, ?, ?, ?, ?)',
        [userId, points, 2, `订单${orderId}积分抵扣`, new Date()]
      );
      
      await connection.commit();
      
      // 获取更新后的积分
      const [updatedUsers] = await connection.execute(
        'SELECT points FROM users WHERE id = ?',
        [userId]
      );
      
      res.json({
        status: 'ok',
        message: '积分抵扣成功',
        points: updatedUsers[0].points,
        deductedPoints: points
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '积分抵扣失败',
      error: error.message
    });
  }
});

// 消费获取积分
app.post('/api/points/earn-by-spend', async (req, res) => {
  try {
    const { userId, orderId, amount } = req.body;
    
    // 计算积分（例如：1元=1积分）
    const points = Math.floor(amount);
    
    // 开启事务
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      
      // 更新用户积分
      await connection.execute(
        'UPDATE users SET points = points + ? WHERE id = ?',
        [points, userId]
      );
      
      // 记录积分变动
      await connection.execute(
        'INSERT INTO points_records (user_id, points, type, reason, created_at) VALUES (?, ?, ?, ?, ?)',
        [userId, points, 1, `订单${orderId}消费获得积分`, new Date()]
      );
      
      await connection.commit();
      
      // 获取更新后的积分
      const [users] = await connection.execute(
        'SELECT points FROM users WHERE id = ?',
        [userId]
      );
      
      res.json({
        status: 'ok',
        message: '消费获得积分',
        points: users[0].points,
        earnedPoints: points
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '获取积分失败',
      error: error.message
    });
  }
});



// 团队相关接口
app.post('/api/teams', async (req, res) => {
  try {
    const { name, description, creatorId, maxMembers, university } = req.body;
    
    const [result] = await pool.execute(
      'INSERT INTO teams (name, description, creator_id, max_members, university) VALUES (?, ?, ?, ?, ?)',
      [name, description, creatorId, maxMembers, university]
    );
    
    // 添加创建者为团队成员
    await pool.execute(
      'INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, ?)',
      [result.insertId, creatorId, 1] // 1 表示管理员
    );
    
    res.json({
      status: 'ok',
      teamId: result.insertId
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '创建团队失败',
      error: error.message
    });
  }
});

app.post('/api/teams/:teamId/join', async (req, res) => {
  try {
    const { teamId } = req.params;
    const { userId } = req.body;
    
    // 检查团队是否存在
    const [teams] = await pool.execute(
      'SELECT * FROM teams WHERE id = ?',
      [teamId]
    );
    
    if (teams.length === 0) {
      return res.json({
        status: 'error',
        message: '团队不存在'
      });
    }
    
    const team = teams[0];
    
    // 检查团队是否已满
    if (team.current_members >= team.max_members) {
      return res.json({
        status: 'error',
        message: '团队已满'
      });
    }
    
    // 检查是否已加入
    const [members] = await pool.execute(
      'SELECT * FROM team_members WHERE team_id = ? AND user_id = ?',
      [teamId, userId]
    );
    
    if (members.length > 0) {
      return res.json({
        status: 'error',
        message: '已经加入团队'
      });
    }
    
    // 开启事务
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      
      // 添加团队成员
      await connection.execute(
        'INSERT INTO team_members (team_id, user_id) VALUES (?, ?)',
        [teamId, userId]
      );
      
      // 更新团队成员数
      await connection.execute(
        'UPDATE teams SET current_members = current_members + 1 WHERE id = ?',
        [teamId]
      );
      
      await connection.commit();
      
      res.json({
        status: 'ok',
        message: '加入团队成功'
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '加入团队失败',
      error: error.message
    });
  }
});

app.get('/api/teams/:teamId/members', async (req, res) => {
  try {
    const { teamId } = req.params;
    
    const [members] = await pool.execute(
      `SELECT tm.*, u.nickname, u.avatar 
       FROM team_members tm 
       LEFT JOIN users u ON tm.user_id = u.id 
       WHERE tm.team_id = ?`,
      [teamId]
    );
    
    res.json({
      status: 'ok',
      members
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '获取团队成员失败',
      error: error.message
    });
  }
});

app.delete('/api/teams/:teamId', async (req, res) => {
  try {
    const { teamId } = req.params;
    
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      
      await connection.execute(
        'DELETE FROM team_members WHERE team_id = ?',
        [teamId]
      );
      
      await connection.execute(
        'DELETE FROM teams WHERE id = ?',
        [teamId]
      );
      
      await connection.commit();
      
      res.json({
        status: 'ok',
        message: '删除团队成功'
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '删除团队失败',
      error: error.message
    });
  }
});

// 消息中心路由（必须在此处注册：先于下方旧版 /api/messages/:userId 生效，
// 否则 GET /api/messages/list 等新路径会被 :userId 参数路由吞掉）
app.use('/api/messages', messageRoutes);

// 消息相关接口
// 获取消息列表
app.get('/api/messages/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    // 获取用户的所有会话
    const [conversations] = await pool.execute(
      `SELECT c.*, 
       CASE 
         WHEN c.user1_id = ? THEN (SELECT nickname FROM users WHERE id = c.user2_id) 
         ELSE (SELECT nickname FROM users WHERE id = c.user1_id) 
       END as userName,
       CASE 
         WHEN c.user1_id = ? THEN (SELECT avatar FROM users WHERE id = c.user2_id) 
         ELSE (SELECT avatar FROM users WHERE id = c.user1_id) 
       END as avatar
       FROM conversations c 
       WHERE c.user1_id = ? OR c.user2_id = ? 
       ORDER BY c.last_message_time DESC`,
      [userId, userId, userId, userId]
    );
    
    res.json({
      status: 'ok',
      messages: conversations.map(conv => ({
        userId: conv.user1_id === parseInt(userId) ? conv.user2_id : conv.user1_id,
        userName: conv.userName,
        avatar: conv.avatar,
        preview: conv.last_message,
        time: conv.last_message_time,
        unreadCount: 0 // 实际项目中需要计算未读消息数
      }))
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '获取消息列表失败',
      error: error.message
    });
  }
});

// 获取聊天记录
app.get('/api/chat/:userId/:otherUserId', async (req, res) => {
  try {
    const { userId, otherUserId } = req.params;
    
    // 获取两个用户之间的消息
    const [messages] = await pool.execute(
      `SELECT m.*, 
       CASE 
         WHEN m.sender_id = ? THEN 'sent' 
         ELSE 'received' 
       END as type
       FROM messages m 
       WHERE (m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?) 
       ORDER BY m.created_at ASC`,
      [userId, userId, otherUserId, otherUserId, userId]
    );
    
    res.json({
      status: 'ok',
      messages: messages.map(msg => ({
        id: msg.id,
        type: msg.type,
        content: msg.content,
        time: msg.created_at,
        date: msg.created_at
      }))
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '获取聊天记录失败',
      error: error.message
    });
  }
});

// 发送消息
app.post('/api/messages/send', async (req, res) => {
  try {
    const { senderId, receiverId, content, type = 'text' } = req.body;
    
    // 开启事务
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      
      // 插入消息
      const [messageResult] = await connection.execute(
        'INSERT INTO messages (sender_id, receiver_id, content, type, status) VALUES (?, ?, ?, ?, ?)',
        [senderId, receiverId, content, type, 'sent']
      );
      
      // 检查会话是否存在
      const [existingConversations] = await connection.execute(
        'SELECT * FROM conversations WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?)',
        [senderId, receiverId, receiverId, senderId]
      );
      
      if (existingConversations.length === 0) {
        // 创建新会话
        await connection.execute(
          'INSERT INTO conversations (user1_id, user2_id, last_message, last_message_time) VALUES (?, ?, ?, ?)',
          [senderId, receiverId, content, new Date()]
        );
      } else {
        // 更新会话
        await connection.execute(
          'UPDATE conversations SET last_message = ?, last_message_time = ? WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?)',
          [content, new Date(), senderId, receiverId, receiverId, senderId]
        );
      }
      
      await connection.commit();
      
      res.json({
        status: 'ok',
        message: '消息发送成功',
        messageId: messageResult.insertId
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '发送消息失败',
      error: error.message
    });
  }
});

// 标记消息为已读
app.put('/api/messages/read/:userId/:otherUserId', async (req, res) => {
  try {
    const { userId, otherUserId } = req.params;
    
    // 标记消息为已读
    await pool.execute(
      'UPDATE messages SET status = ? WHERE sender_id = ? AND receiver_id = ? AND status != ?',
      ['read', otherUserId, userId, 'read']
    );
    
    res.json({
      status: 'ok',
      message: '消息已标记为已读'
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: '标记消息为已读失败',
      error: error.message
    });
  }
});

// ==================== 管理员仪表盘 ====================

// 管理员仪表盘数据
app.get('/api/admin/dashboard', adminAuth, async (req, res) => {
  try {
    const [[{ userCount }]] = await pool.execute('SELECT COUNT(*) as userCount FROM users');
    const [[{ contentCount }]] = await pool.execute('SELECT COUNT(*) as contentCount FROM contents');
    const [[{ orderCount }]] = await pool.execute('SELECT COUNT(*) as orderCount FROM orders');
    const [[{ pendingContentCount }]] = await pool.execute('SELECT COUNT(*) as pendingContentCount FROM contents WHERE status = 0');
    
    // 今日新增用户
    const [[{ todayNewUsers }]] = await pool.execute(
      'SELECT COUNT(*) as todayNewUsers FROM users WHERE DATE(created_at) = CURDATE()'
    );
    
    // 今日订单
    const [[{ todayOrders }]] = await pool.execute(
      'SELECT COUNT(*) as todayOrders FROM orders WHERE DATE(created_at) = CURDATE()'
    );

    res.json({
      status: 'ok',
      data: {
        userCount,
        contentCount,
        orderCount,
        pendingContentCount,
        todayNewUsers,
        todayOrders
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取仪表盘数据失败', error: error.message });
  }
});

// ==================== 管理员用户管理 ====================

// 获取用户列表
app.get('/api/admin/users', adminAuth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, keyword = '', status = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    
    let whereClause = 'WHERE 1=1';
    const params = [];
    
    if (keyword) {
      whereClause += ' AND (nickname LIKE ? OR phone LIKE ? OR username LIKE ? OR email LIKE ?)';
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    if (status !== '') {
      whereClause += ' AND status = ?';
      params.push(parseInt(status));
    }

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) as total FROM users ${whereClause}`,
      params
    );

    const [users] = await pool.execute(
      `SELECT id, username, email, phone, nickname, avatar, gender, mbti, university, points, status,
              failed_login_attempts, lock_until, last_login_at, created_at
       FROM users ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(pageSize), offset]
    );
    
    res.json({
      status: 'ok',
      data: {
        list: users,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取用户列表失败', error: error.message });
  }
});

// 获取用户详情
app.get('/api/admin/users/:id', adminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    // 显式列名，避免把 password/激活令牌等敏感字段返回给前端
    const [users] = await pool.execute(
      `SELECT id, username, email, email_verified, phone, nickname, avatar, gender, mbti, university,
              points, status, failed_login_attempts, lock_until, last_login_at, last_login_ip,
              last_login_device, is_student_authenticated, created_at, updated_at
       FROM users WHERE id = ?`,
      [id]
    );
    
    if (users.length === 0) {
      return res.json({ status: 'error', message: '用户不存在' });
    }
    
    // 获取用户订单统计
    const [[{ orderCount, totalSpend }]] = await pool.execute(
      'SELECT COUNT(*) as orderCount, COALESCE(SUM(total_price), 0) as totalSpend FROM orders WHERE user_id = ?',
      [id]
    );
    
    // 获取用户内容统计
    const [[{ contentCount }]] = await pool.execute(
      'SELECT COUNT(*) as contentCount FROM contents WHERE user_id = ?',
      [id]
    );

    // 获取用户公益任务完成统计（已审核通过）
    let charityCount = 0;
    try {
      const [[{ approvedCount }]] = await pool.execute(
        'SELECT COUNT(*) as approvedCount FROM charity_task_submissions WHERE user_id = ? AND status = 2',
        [id]
      );
      charityCount = approvedCount;
    } catch (e) { charityCount = 0; }

    res.json({
      status: 'ok',
      data: {
        user: users[0],
        stats: { orderCount, totalSpend, contentCount, charityCount }
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取用户详情失败', error: error.message });
  }
});

// 更新用户状态（启用/禁用）
app.put('/api/admin/users/:id/status', adminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    await pool.execute('UPDATE users SET status = ? WHERE id = ?', [status, id]);

    res.json({ status: 'ok', message: '用户状态更新成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新用户状态失败', error: error.message });
  }
});

// 编辑用户资料（昵称/性别/大学/MBTI）
app.put('/api/admin/users/:id/profile', adminAuth, requirePermission('user:edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const { nickname, gender, university, mbti } = req.body;

    const [users] = await pool.execute('SELECT id, nickname FROM users WHERE id = ?', [id]);
    if (users.length === 0) {
      return res.json({ status: 'error', message: '用户不存在' });
    }

    const updates = [];
    const params = [];
    if (nickname !== undefined) {
      const name = String(nickname).trim();
      if (!name || name.length > 50) {
        return res.json({ status: 'error', message: '昵称不能为空且不超过50个字符' });
      }
      updates.push('nickname = ?'); params.push(name);
    }
    if (gender !== undefined) {
      const g = parseInt(gender);
      if (![0, 1, 2].includes(g)) {
        return res.json({ status: 'error', message: '性别取值不合法' });
      }
      updates.push('gender = ?'); params.push(g);
    }
    if (university !== undefined) {
      const uni = String(university).trim();
      if (uni.length > 100) {
        return res.json({ status: 'error', message: '大学名称不超过100个字符' });
      }
      updates.push('university = ?'); params.push(uni || null);
    }
    if (mbti !== undefined) {
      const m = String(mbti).trim().toUpperCase();
      if (m && !/^[IE][NS][FT][JP]$/.test(m)) {
        return res.json({ status: 'error', message: 'MBTI 格式不正确（如 INFP）' });
      }
      updates.push('mbti = ?'); params.push(m || null);
    }

    if (updates.length === 0) {
      return res.json({ status: 'error', message: '无更新内容' });
    }

    params.push(id);
    await pool.execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

    await logOperation(req.admin, req, 'user_edit', 'user', parseInt(id), users[0].nickname, {
      changes: { nickname, gender, university, mbti }
    });

    res.json({ status: 'ok', message: '用户资料更新成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新用户资料失败', error: error.message });
  }
});

// 重置用户密码（管理员设置新密码，同时解除登录锁定并作废旧密码重置令牌）
app.put('/api/admin/users/:id/password', adminAuth, requirePermission('user:edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const { password } = req.body;

    const [users] = await pool.execute('SELECT id, nickname FROM users WHERE id = ?', [id]);
    if (users.length === 0) {
      return res.json({ status: 'error', message: '用户不存在' });
    }

    const passwordValidation = validatePassword(password);
    if (!passwordValidation.valid) {
      return res.json({ status: 'error', message: passwordValidation.message });
    }

    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    await pool.execute(
      `UPDATE users SET password = ?, password_reset_token = NULL, password_reset_expires = NULL,
       failed_login_attempts = 0, lock_until = NULL WHERE id = ?`,
      [hashedPassword, id]
    );

    // 审计日志：只记录操作事实，不记录密码明文
    await logOperation(req.admin, req, 'user_password_reset', 'user', parseInt(id), users[0].nickname, {
      note: '管理员重置用户密码'
    });

    res.json({ status: 'ok', message: '密码重置成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '重置密码失败', error: error.message });
  }
});

// 调整用户积分（正数加分/负数减分，必须填写原因，写入积分流水）
app.post('/api/admin/users/:id/points', adminAuth, requirePermission('user:edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const { delta, reason } = req.body;

    const amount = Number(delta);
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) {
      return res.json({ status: 'error', message: '调整分值必须为非0整数且不超过±100000' });
    }
    if (!reason || !String(reason).trim()) {
      return res.json({ status: 'error', message: '请填写调整原因' });
    }
    if (String(reason).length > 255) {
      return res.json({ status: 'error', message: '调整原因不超过255个字符' });
    }

    const [users] = await pool.execute('SELECT id, nickname, points FROM users WHERE id = ?', [id]);
    if (users.length === 0) {
      return res.json({ status: 'error', message: '用户不存在' });
    }

    // 条件更新：减分时防止扣成负数（并发安全）
    const [result] = await pool.execute(
      'UPDATE users SET points = points + ? WHERE id = ? AND points + ? >= 0',
      [amount, id, amount]
    );
    if (result.affectedRows === 0) {
      return res.json({ status: 'error', message: `调整失败：积分不足（当前 ${users[0].points} 分，不能扣至负数）` });
    }

    const [[{ newPoints }]] = await pool.execute('SELECT points as newPoints FROM users WHERE id = ?', [id]);
    const recordType = amount > 0 ? 1 : 2;
    await pool.execute(
      'INSERT INTO points_records (user_id, points, type, reason, created_at) VALUES (?, ?, ?, ?, NOW())',
      [id, Math.abs(amount), recordType, `管理员调整：${String(reason).trim()}`]
    );

    await logOperation(req.admin, req, 'user_points_adjust', 'user', parseInt(id), users[0].nickname, {
      delta: amount,
      reason: String(reason).trim(),
      before: users[0].points,
      after: newPoints
    });

    res.json({ status: 'ok', message: `积分调整成功（${amount > 0 ? '+' : ''}${amount}），当前 ${newPoints} 分`, data: { points: newPoints } });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '调整积分失败', error: error.message });
  }
});

// 解锁用户账号（清零登录失败计数与锁定时间）
app.post('/api/admin/users/:id/unlock', adminAuth, requirePermission('user:edit'), async (req, res) => {
  try {
    const { id } = req.params;

    const [users] = await pool.execute('SELECT id, nickname, lock_until, failed_login_attempts FROM users WHERE id = ?', [id]);
    if (users.length === 0) {
      return res.json({ status: 'error', message: '用户不存在' });
    }
    const user = users[0];
    const isLocked = (user.lock_until && new Date(user.lock_until) > new Date()) || (user.failed_login_attempts || 0) > 0;
    if (!isLocked) {
      return res.json({ status: 'error', message: '该账号未处于锁定状态' });
    }

    await pool.execute('UPDATE users SET failed_login_attempts = 0, lock_until = NULL WHERE id = ?', [id]);

    await logOperation(req.admin, req, 'user_unlock', 'user', parseInt(id), user.nickname, {
      failed_login_attempts: user.failed_login_attempts,
      lock_until: user.lock_until
    });

    res.json({ status: 'ok', message: '账号已解锁' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '解锁账号失败', error: error.message });
  }
});

// ==================== 管理员内容管理 ====================

// 获取内容列表
app.get('/api/admin/contents', adminAuth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, keyword = '', status = '', type = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    
    let whereClause = 'WHERE 1=1';
    const params = [];
    
    if (keyword) {
      whereClause += ' AND c.title LIKE ?';
      params.push(`%${keyword}%`);
    }
    if (status !== '') {
      whereClause += ' AND c.status = ?';
      params.push(parseInt(status));
    }
    if (type) {
      whereClause += ' AND c.type = ?';
      params.push(type);
    }
    
    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) as total FROM contents c ${whereClause}`,
      params
    );
    
    const [contents] = await pool.execute(
      `SELECT c.*, u.nickname, u.avatar 
       FROM contents c 
       LEFT JOIN users u ON c.user_id = u.id 
       ${whereClause} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(pageSize), offset]
    );
    
    res.json({
      status: 'ok',
      data: {
        list: contents,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取内容列表失败', error: error.message });
  }
});

// 获取内容详情
app.get('/api/admin/contents/:id', adminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const [contents] = await pool.execute(
      `SELECT c.*, u.nickname, u.avatar 
       FROM contents c 
       LEFT JOIN users u ON c.user_id = u.id 
       WHERE c.id = ?`,
      [id]
    );
    
    if (contents.length === 0) {
      return res.json({ status: 'error', message: '内容不存在' });
    }
    
    res.json({ status: 'ok', data: contents[0] });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取内容详情失败', error: error.message });
  }
});

// 更新内容状态（审核通过/拒绝/下架）
app.put('/api/admin/contents/:id/status', adminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    
    await pool.execute('UPDATE contents SET status = ? WHERE id = ?', [status, id]);
    
    res.json({ status: 'ok', message: '内容状态更新成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新内容状态失败', error: error.message });
  }
});

// 批量删除内容
app.post('/api/admin/contents/batch-delete', adminAuth, async (req, res) => {
  try {
    const { ids } = req.body;
    
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.json({ status: 'error', message: '请选择要删除的内容' });
    }
    
    const placeholders = ids.map(() => '?').join(',');
    await pool.execute(`DELETE FROM contents WHERE id IN (${placeholders})`, ids);
    
    res.json({ status: 'ok', message: `成功删除 ${ids.length} 条内容` });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '批量删除失败', error: error.message });
  }
});

// 管理员发布内容
app.post('/api/admin/contents/publish', adminAuth, async (req, res) => {
  try {
    const { title, content, type = 'article', images = '[]', tags = '[]' } = req.body;
    
    if (!title) {
      return res.json({ status: 'error', message: '标题不能为空' });
    }
    
    const [result] = await pool.execute(
      'INSERT INTO contents (user_id, title, content, type, images, tags, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.admin.id, title, content, type, images, tags, 1]
    );
    
    res.json({ status: 'ok', message: '发布成功', data: { id: result.insertId } });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '发布内容失败', error: error.message });
  }
});

// ==================== 管理员订单管理 ====================

// 获取订单列表
app.get('/api/admin/orders', adminAuth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, status = '', keyword = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    
    let whereClause = 'WHERE 1=1';
    const params = [];
    
    if (status !== '') {
      whereClause += ' AND o.status = ?';
      params.push(parseInt(status));
    }
    if (keyword) {
      whereClause += ' AND (o.id LIKE ? OR u.nickname LIKE ?)';
      params.push(`%${keyword}%`, `%${keyword}%`);
    }
    
    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) as total FROM orders o ${whereClause}`,
      params
    );
    
    const [orders] = await pool.execute(
      `SELECT o.*, u.nickname, u.avatar 
       FROM orders o 
       LEFT JOIN users u ON o.user_id = u.id 
       ${whereClause} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(pageSize), offset]
    );
    
    res.json({
      status: 'ok',
      data: {
        list: orders,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取订单列表失败', error: error.message });
  }
});

// 更新订单状态
app.put('/api/admin/orders/:id/status', adminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    
    await pool.execute('UPDATE orders SET status = ? WHERE id = ?', [status, id]);
    
    res.json({ status: 'ok', message: '订单状态更新成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新订单状态失败', error: error.message });
  }
});

// 图片上传接口（支持单张/多张，支持 JPG/PNG/WEBP/GIF/BMP，单张 ≤ 5MB）
app.post('/api/upload/images', imageUpload.array('images', 9), (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ status: 'error', message: '请选择要上传的图片' });
    }

    const urls = req.files.map(file => {
      // 【注意】此处不得做任何响应前的文件系统操作（rename 等）——
      // "multer 流式写盘 + 响应前同步文件 I/O" 的组合会触发微信开发者工具
      // 模拟器 wx.uploadFile 成功后的应用服务崩溃（详见 utils/uploadHelper.js）。
      // dest 模式原始文件名（32 位 hex 无扩展名）直接作为 URL，
      // Content-Type 由 /uploads 无扩展名嗅探中间件按文件头提供。
      return `/uploads/images/${file.filename}`;
    });

    res.json({
      status: 'ok',
      message: '上传成功',
      data: { urls, count: urls.length }
    });
  } catch (error) {
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ status: 'error', message: '单张图片不能超过 5MB' });
      }
      if (error.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ status: 'error', message: '最多上传 9 张图片' });
      }
    }
    res.status(400).json({ status: 'error', message: error.message || '上传失败' });
  }
});

// 视频上传接口（支持单视频，支持 MP4/MOV/AVI/FLV/WMV/MKV，≤ 50MB）
app.post('/api/upload/video', videoUpload.single('video'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: 'error', message: '请选择要上传的视频' });
    }

    // 【注意】同图片路由：响应前禁止文件系统操作（规避模拟器 uploadFile 崩溃 bug）
    const url = `/uploads/videos/${req.file.filename}`;
    const duration = parseInt(req.body.duration) || 0;
    const coverImage = req.body.coverImage || '';

    res.json({
      status: 'ok',
      message: '视频上传成功',
      data: {
        url,
        filename: req.file.filename,
        size: req.file.size,
        duration,
        coverImage
      }
    });
  } catch (error) {
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ status: 'error', message: '视频不能超过 50MB' });
      }
    }
    res.status(400).json({ status: 'error', message: error.message || '视频上传失败' });
  }
});

// 用户发布内容接口
app.post('/api/contents/publish', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      title,
      content,
      type = 'image',
      images = [],
      videoUrl = '',
      videoCover = '',
      videoDuration = 0,
      tags = [],
      location = '',
      locationInfo = null,
      visibility = 'public',
      syncWeibo = false
    } = req.body;

    if (!userId) {
      return res.json({ status: 'error', message: '用户未登录' });
    }

    const textContent = (title || '') + (content || '');
    if (textContent.trim().length < 10) {
      return res.json({ status: 'error', message: '内容至少需要 10 个字符' });
    }
    if (textContent.length > 5000) {
      return res.json({ status: 'error', message: '内容最多 5000 个字符' });
    }

    if (images.length > 9) {
      return res.json({ status: 'error', message: '最多上传 9 张图片' });
    }

    // 视频类型必须有视频链接
    if (type === 'video' && !videoUrl) {
      return res.json({ status: 'error', message: '视频内容必须上传视频' });
    }

    const [result] = await pool.execute(
      `INSERT INTO contents (user_id, type, title, content, images, video_url, video_cover, video_duration, tags, location, location_info, visibility, sync_weibo, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        type,
        title || '',
        content || '',
        JSON.stringify(images),
        videoUrl || null,
        videoCover || null,
        videoDuration || 0,
        JSON.stringify(tags),
        location || null,
        locationInfo ? JSON.stringify(locationInfo) : null,
        visibility,
        syncWeibo ? 1 : 0,
        1 // 直接发布，不需要审核
      ]
    );

    res.json({
      status: 'ok',
      message: '发布成功',
      data: { id: result.insertId }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '发布失败', error: error.message });
  }
});

// 获取内容列表（支持分页）
app.get('/api/contents', async (req, res) => {
  try {
    const { page = 1, pageSize = 20, type = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);

    let whereClause = 'WHERE c.status = 1';
    const params = [];

    if (type) {
      whereClause += ' AND c.type = ?';
      params.push(type);
    }

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) as total FROM contents c ${whereClause}`,
      params
    );

    const [contents] = await pool.execute(
      `SELECT c.*, u.nickname, u.avatar
       FROM contents c
       LEFT JOIN users u ON c.user_id = u.id
       ${whereClause} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(pageSize), offset]
    );

    const formatted = contents.map(item => ({
      ...item,
      images: JSON.parse(item.images || '[]'),
      videoUrl: item.video_url || null,
      videoCover: item.video_cover || null,
      videoDuration: item.video_duration || 0,
      tags: JSON.parse(item.tags || '[]'),
      locationInfo: item.location_info ? JSON.parse(item.location_info) : null
    }));

    res.json({
      status: 'ok',
      data: {
        list: formatted,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取内容列表失败', error: error.message });
  }
});

// ==================== 认证相关路由 ====================
app.use('/api/auth', authRoutes);

// 公益任务路由
app.use('/api/charity', charityRoutes);

// 社区笔记路由（发现页 feed + 发布笔记）——注意必须注册在兜底参数路由之前
app.use('/api/notes', noteRoutes);
app.use('/api/social', socialRoutes);

// 学生认证路由
app.use('/api/student-auth', studentAuthRoutes);

// 管理员学生认证路由
app.use('/api/admin/student-auth', adminStudentAuthRoutes);

// AI 代理路由（行程生成等）
app.use('/api/ai', aiRoutes);

// 景点扫码留言路由
app.use('/api/spots', spotRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/admin/spots', adminSpotRoutes);
app.use('/api/mall', mallUserRoutes);
app.use('/api/admin/mall', mallAdminRoutes);

// 景点留言定时任务（过期清理 + 每周点赞冠军奖励）
startSpotJobs();

// 定期清理过期会话（每小时执行一次）
setInterval(async () => {
  try {
    await cleanExpiredSessions();
  } catch (error) {
    console.error('清理过期会话失败:', error);
  }
}, 60 * 60 * 1000);

// 管理员后台静态文件服务
const adminPcPath = path.join(__dirname, '../admin-pc');
if (fs.existsSync(adminPcPath)) {
  app.use('/admin', express.static(adminPcPath));
}

// ==================== WebSocket 统计 API ====================
app.get('/api/admin/ws-stats', adminAuth, (req, res) => {
  res.json({ status: 'ok', data: wsServer.getStats() });
});

// WebSocket 认证在线用户统计
app.get('/api/admin/ws-auth-stats', adminAuth, (req, res) => {
  res.json({ status: 'ok', data: wsServer.getAuthStats() });
});

// WebSocket 在线用户列表
app.get('/api/admin/ws-online-users', adminAuth, (req, res) => {
  res.json({ status: 'ok', data: wsServer.getOnlineUsers() });
});

// 强制断开用户 WebSocket 连接
app.post('/api/admin/ws-disconnect/:userId', adminAuth, async (req, res) => {
  const { userId } = req.params;
  const count = wsServer.disconnectUser(parseInt(userId));
  res.json({ status: 'ok', message: `已断开 ${count} 个连接`, data: { disconnected: count } });
});

// ==================== 会话管理 API ====================

// 获取所有活跃会话列表
app.get('/api/admin/sessions', adminAuth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, userId = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);

    let whereClause = 'WHERE s.revoked = 0 AND s.expires_at > NOW()';
    const params = [];
    if (userId) {
      whereClause += ' AND s.user_id = ?';
      params.push(parseInt(userId));
    }

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) as total FROM user_sessions s ${whereClause}`,
      params
    );

    const [sessions] = await pool.execute(
      `SELECT s.id, s.user_id, s.ip_address, s.device_info, s.user_agent,
              s.created_at, s.last_activity, s.expires_at,
              u.nickname, u.phone, u.email
       FROM user_sessions s
       LEFT JOIN users u ON s.user_id = u.id
       ${whereClause}
       ORDER BY s.last_activity DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(pageSize), offset]
    );

    res.json({
      status: 'ok',
      data: {
        list: sessions,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取会话列表失败', error: error.message });
  }
});

// 撤销指定用户的所有会话
app.post('/api/admin/sessions/revoke/:userId', adminAuth, async (req, res) => {
  try {
    const { userId } = req.params;
    await pool.execute(
      'UPDATE user_sessions SET revoked = 1 WHERE user_id = ? AND revoked = 0',
      [parseInt(userId)]
    );

    // 同时通过 WebSocket 通知用户
    wsServer.notifySessionRevoked(parseInt(userId), '管理员已撤销会话');

    res.json({ status: 'ok', message: '用户会话已撤销' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '撤销会话失败', error: error.message });
  }
});

// 撤销指定会话
app.post('/api/admin/sessions/revoke-single/:sessionId', adminAuth, async (req, res) => {
  try {
    const { sessionId } = req.params;
    await pool.execute(
      'UPDATE user_sessions SET revoked = 1 WHERE id = ?',
      [sessionId]
    );
    res.json({ status: 'ok', message: '会话已撤销' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '撤销会话失败', error: error.message });
  }
});

// 会话统计概览
app.get('/api/admin/sessions/stats', adminAuth, async (req, res) => {
  try {
    const [[{ activeCount }]] = await pool.execute(
      'SELECT COUNT(*) as activeCount FROM user_sessions WHERE revoked = 0 AND expires_at > NOW()'
    );
    const [[{ onlineToday }]] = await pool.execute(
      'SELECT COUNT(DISTINCT user_id) as onlineToday FROM user_sessions WHERE created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)'
    );
    const wsStats = wsServer.getAuthStats();

    res.json({
      status: 'ok',
      data: {
        activeSessions: activeCount,
        onlineToday,
        wsConnections: wsStats.total,
        wsAuthenticated: wsStats.authenticated,
        wsOnlineUsers: wsStats.onlineUsers
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取统计失败', error: error.message });
  }
});

// ==================== 登录审计 API ====================

// 获取登录尝试记录
app.get('/api/admin/login-attempts', adminAuth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, userId = '', success = '', type = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);

    let whereClause = 'WHERE 1=1';
    const params = [];
    if (userId) {
      whereClause += ' AND la.user_id = ?';
      params.push(parseInt(userId));
    }
    if (success !== '') {
      whereClause += ' AND la.success = ?';
      params.push(parseInt(success));
    }
    if (type) {
      whereClause += ' AND la.attempt_type = ?';
      params.push(type);
    }

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) as total FROM login_attempts la ${whereClause}`,
      params
    );

    const [attempts] = await pool.execute(
      `SELECT la.*, u.nickname, u.phone
       FROM login_attempts la
       LEFT JOIN users u ON la.user_id = u.id
       ${whereClause}
       ORDER BY la.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(pageSize), offset]
    );

    res.json({
      status: 'ok',
      data: {
        list: attempts,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取登录记录失败', error: error.message });
  }
});

// 登录统计概览
app.get('/api/admin/login-stats', adminAuth, async (req, res) => {
  try {
    const [[{ totalAttempts }]] = await pool.execute(
      'SELECT COUNT(*) as totalAttempts FROM login_attempts WHERE created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)'
    );
    const [[{ failedAttempts }]] = await pool.execute(
      'SELECT COUNT(*) as failedAttempts FROM login_attempts WHERE success = 0 AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)'
    );
    const [[{ uniqueLogins }]] = await pool.execute(
      'SELECT COUNT(DISTINCT user_id) as uniqueLogins FROM login_attempts WHERE success = 1 AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)'
    );

    // 获取各类型登录分布
    const [typeDistribution] = await pool.execute(
      `SELECT attempt_type, COUNT(*) as count
       FROM login_attempts
       WHERE created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)
       GROUP BY attempt_type`
    );

    res.json({
      status: 'ok',
      data: {
        totalAttempts24h: totalAttempts,
        failedAttempts24h: failedAttempts,
        uniqueLogins24h: uniqueLogins,
        typeDistribution
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取登录统计失败', error: error.message });
  }
});

// ==================== 安全事件 API ====================

// 获取安全事件列表
app.get('/api/admin/security-events', adminAuth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, riskLevel = '', resolved = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);

    let whereClause = 'WHERE 1=1';
    const params = [];
    if (riskLevel) {
      whereClause += ' AND risk_level = ?';
      params.push(riskLevel);
    }
    if (resolved !== '') {
      whereClause += ' AND resolved = ?';
      params.push(parseInt(resolved));
    }

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) as total FROM security_events ${whereClause}`,
      params
    );

    const [events] = await pool.execute(
      `SELECT se.*, u.nickname, u.phone
       FROM security_events se
       LEFT JOIN users u ON se.user_id = u.id
       ${whereClause}
       ORDER BY se.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(pageSize), offset]
    );

    res.json({
      status: 'ok',
      data: {
        list: events,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取安全事件失败', error: error.message });
  }
});

// 标记安全事件为已处理
app.put('/api/admin/security-events/:id/resolve', adminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.execute(
      'UPDATE security_events SET resolved = 1, resolved_by = ?, resolved_at = NOW() WHERE id = ?',
      [req.admin.id, id]
    );
    res.json({ status: 'ok', message: '安全事件已标记为已处理' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '操作失败', error: error.message });
  }
});

// ==================== 数据库连接池健康检查 API ====================
app.get('/api/admin/db-pool-stats', adminAuth, (req, res) => {
  const poolStats = require('./config/db').getPoolStats();
  res.json({ status: 'ok', data: poolStats });
});

app.get('/api/admin/db-health', adminAuth, async (req, res) => {
  const health = await require('./config/db').healthCheck();
  res.json({ status: health.healthy ? 'ok' : 'error', data: health });
});

// 健康检查（含 WebSocket 在线统计）
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    ws: wsServer.getStats()
  });
});

// ==================== 全局错误处理中间件 ====================
app.use((error, req, res, next) => {
  console.error('全局错误处理:', error);
  
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ status: 'error', message: '文件大小超过限制' });
    }
    if (error.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ status: 'error', message: '文件数量超过限制' });
    }
    return res.status(400).json({ status: 'error', message: error.message });
  }
  
  res.status(error.status || 500).json({
    status: 'error',
    message: error.message || '服务器内部错误',
    ...(process.env.NODE_ENV === 'development' && { stack: error.stack })
  });
});

// 启动服务器
const http = require('http');
const server = http.createServer(app);

// 双栈监听 '::'：同时接受 IPv6 (::1) 与 IPv4 (127.0.0.1) 连接。
// 只绑 '0.0.0.0' 时浏览器访问 http://localhost 会优先解析到 IPv6 ::1 而连接被拒（curl 会自动回落 IPv4，所以命令行测得出、浏览器打不开）
let listenHost = '::';

// 监听失败（典型：EADDRINUSE 端口被旧实例占用）必须打到终端——
// 否则 crashGuard 只把堆栈写进日志文件，终端只剩 watchdog 重启循环，看不到原因
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[启动失败] 端口 ${port} 已被占用（EADDRINUSE），通常是另一个后端实例仍在运行。`);
    console.error('处理：关闭旧的后端终端/进程后 watchdog 会自动拉起；');
    console.error('或执行 PowerShell: Get-NetTCPConnection -LocalPort ' + port + ' | Select OwningProcess 查找占用进程。');
  } else if (err && err.code === 'EADDRNOTAVAIL' && listenHost === '::') {
    // 系统未启用 IPv6，无法双栈监听 → 回落纯 IPv4
    console.log('[启动] IPv6 不可用，回落为 IPv4 监听 (0.0.0.0)，localhost 将解析为 127.0.0.1');
    listenHost = '0.0.0.0';
    server.listen(port, listenHost);
    return;
  } else {
    console.error('[启动失败] 服务器监听出错:', err);
  }
  process.exit(1);
});

// 初始化 WebSocket 服务（挂载到同一 HTTP 服务器）
wsServer.initWSServer(server);

server.listen(port, listenHost, () => {
  const os = require('os');
  const ifaces = os.networkInterfaces();
  const lanIps = [];
  Object.keys(ifaces).forEach(name => {
    ifaces[name].forEach(iface => {
      if (iface.family === 'IPv4' && !iface.internal) lanIps.push(iface.address);
    });
  });

  console.log(`= =======================================================`);
  console.log(`=  WeCheat 后端服务启动成功！`);
  console.log(`=  服务地址 (本机):     http://localhost:${port}`);
  lanIps.forEach(ip => console.log(`=  服务地址 (局域网):   http://${ip}:${port}`));
  console.log(`=  测试接口:            http://localhost:${port}/api/test-db`);
  console.log(`=  管理员后台:          http://localhost:${port}/admin`);
  console.log(`= =======================================================`);
  if (lanIps.length > 0) {
    console.log(`=  微信小程序真机调试: 将 config/api.js 中 LAN_IP_ADDRESSES 添加为 ${lanIps[0]}`);
  }
  console.log(`= =======================================================`);
});

// 优雅关闭
process.on('SIGTERM', () => {
  console.log('收到 SIGTERM 信号，正在关闭服务器...');
  server.close(() => {
    console.log('服务器已关闭');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('收到 SIGINT 信号，正在关闭服务器...');
  server.close(() => {
    console.log('服务器已关闭');
    process.exit(0);
  });
});

module.exports = app;
