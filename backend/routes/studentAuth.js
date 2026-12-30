const express = require('express');
const multer = require('multer');
const path = require('path');
const pool = require('../config/db');
const { userAuth } = require('../middleware/auth');
const { logOperation } = require('../middleware/operationLog');

const router = express.Router();

const MAX_FILE_SIZE = 5 * 1024 * 1024;

// 【修复 2026-10-29】显式 diskStorage 会触发微信开发者工具模拟器 wx.uploadFile
// 成功后的应用服务崩溃（见 utils/uploadHelper.js 顶部说明），改用 dest 模式，
// 扩展名由 finalizeUploadName 重命名补全（保持 `时间戳-随机串.ext` 格式以匹配
// validateUploadPath 的文件名校验正则）。
const studentCardsDir = path.join(__dirname, '../uploads/student-cards');
require('fs').mkdirSync(studentCardsDir, { recursive: true });

const chsiReportsDir = path.join(__dirname, '../uploads/chsi-reports');
require('fs').mkdirSync(chsiReportsDir, { recursive: true });

const fileFilter = (req, file, cb) => {
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png'];
  if (!allowedTypes.includes(file.mimetype)) {
    return cb(new Error('仅支持JPG、PNG格式图片'), false);
  }
  cb(null, true);
};

const upload = multer({
  dest: studentCardsDir,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE }
});

const chsiUpload = multer({
  dest: chsiReportsDir,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE }
});

// 校验上传文件路径，防止任意路径注入（subdir: chsi-reports / student-cards）
// 兼容两种文件名格式：
//   旧格式：时间戳-随机串.ext（带扩展名，历史存量数据）
//   新格式：32 位 hex 无扩展名（multer dest 模式，规避模拟器 uploadFile 崩溃 bug）
const validateUploadPath = (imageUrl, subdir) => {
  if (typeof imageUrl !== 'string') return false;
  const uploadsRoot = path.join(__dirname, '../uploads', subdir);
  // 新格式：multer dest 的 32 位 hex 文件名
  let match = imageUrl.match(new RegExp(`^/uploads/${subdir}/([0-9a-f]{32})$`, 'i'));
  if (match) {
    return require('fs').existsSync(path.join(uploadsRoot, match[1]));
  }
  // 旧格式：带扩展名
  match = imageUrl.match(new RegExp(`^/uploads/${subdir}/(\\d+-[a-z0-9]+)\\.(jpg|jpeg|png)$`, 'i'));
  if (match) {
    return require('fs').existsSync(path.join(uploadsRoot, match[1] + '.' + match[2]));
  }
  return false;
};

const validateChsiImagePath = (imageUrl) => validateUploadPath(imageUrl, 'chsi-reports');
const validateCardImagePath = (imageUrl) => validateUploadPath(imageUrl, 'student-cards');

// JSON 字段安全转字符串（JSON body 中字段可能缺失/非字符串）
const toStr = (v) => (typeof v === 'string' ? v.trim() : '');

const validateApplication = (data) => {
  const errors = [];
  
  if (!data.real_name || data.real_name.trim().length === 0) {
    errors.push('请输入姓名');
  } else if (data.real_name.trim().length > 50) {
    errors.push('姓名不能超过50个字符');
  }
  
  if (!data.student_id || data.student_id.trim().length === 0) {
    errors.push('请输入学号');
  } else if (data.student_id.trim().length > 50) {
    errors.push('学号不能超过50个字符');
  }
  
  if (!data.university || data.university.trim().length === 0) {
    errors.push('请输入学校名称');
  } else if (data.university.trim().length > 100) {
    errors.push('学校名称不能超过100个字符');
  }
  
  if (!data.department || data.department.trim().length === 0) {
    errors.push('请输入院系名称');
  } else if (data.department.trim().length > 100) {
    errors.push('院系名称不能超过100个字符');
  }
  
  if (!data.enrollment_year) {
    errors.push('请选择入学年份');
  } else {
    const year = parseInt(data.enrollment_year);
    const currentYear = new Date().getFullYear();
    if (isNaN(year) || year < 1900 || year > currentYear) {
      errors.push('入学年份无效');
    }
  }
  
  if (data.major && data.major.trim().length > 100) {
    errors.push('专业名称不能超过100个字符');
  }
  
  if (data.phone && !/^1[3-9]\d{9}$/.test(data.phone)) {
    errors.push('手机号格式不正确');
  }
  
  return { valid: errors.length === 0, errors };
};

// 上传学信网在线学籍认证报告截图（小程序 wx.uploadFile 单次只能传一个文件，先单独上传）
router.post('/upload-chsi', userAuth, chsiUpload.single('chsi_report_image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: 'error', message: '请选择学信网认证报告截图' });
    }

    // 【注意】响应前禁止文件系统操作（规避模拟器 uploadFile 崩溃 bug），
    // dest 模式原始文件名（32 位 hex 无扩展名）直接作为 URL
    const imageUrl = `/uploads/chsi-reports/${req.file.filename}`;

    // logOperation 签名为 (admin对象, req, 操作, 目标类型, 目标ID, 目标名称, 详情)——
    // 此前参数错位（字符串被当 req），导致学生认证操作日志始终记录失败
    await logOperation(req.user, req, 'student_auth_upload_chsi', 'student_auth', req.user.id, '学信网报告截图', { imageUrl });

    res.json({
      status: 'ok',
      message: '上传成功',
      data: { url: imageUrl }
    });
  } catch (error) {
    if (req.file && req.file.path) {
      try { require('fs').unlinkSync(req.file.path); } catch (e) { /* ignore */ }
    }
    console.error('学信网报告截图上传失败:', error);

    if (error.message && error.message.includes('仅支持JPG、PNG格式图片')) {
      return res.status(400).json({ status: 'error', message: error.message });
    }
    if (error.message && error.message.includes('file size')) {
      return res.status(400).json({ status: 'error', message: '图片大小不能超过5MB' });
    }

    res.status(500).json({ status: 'error', message: '上传失败，请稍后重试' });
  }
});

// 上传学生证图片（与 upload-chsi 同构的单文件上传，规避小程序多字段 multipart 的确定性故障）
router.post('/upload-card', userAuth, upload.single('student_card_image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: 'error', message: '请选择学生证图片' });
    }

    // 【注意】同 upload-chsi：响应前禁止文件系统操作
    const imageUrl = `/uploads/student-cards/${req.file.filename}`;

    await logOperation(req.user, req, 'student_auth_upload_card', 'student_auth', req.user.id, '学生证图片', { imageUrl });

    res.json({
      status: 'ok',
      message: '上传成功',
      data: { url: imageUrl }
    });
  } catch (error) {
    if (req.file && req.file.path) {
      try { require('fs').unlinkSync(req.file.path); } catch (e) { /* ignore */ }
    }
    console.error('学生证图片上传失败:', error);

    if (error.message && error.message.includes('仅支持JPG、PNG格式图片')) {
      return res.status(400).json({ status: 'error', message: error.message });
    }
    if (error.message && error.message.includes('file size')) {
      return res.status(400).json({ status: 'error', message: '图片大小不能超过5MB' });
    }

    res.status(500).json({ status: 'error', message: '上传失败，请稍后重试' });
  }
});

// 提交认证申请（JSON：两张图先经 /upload-chsi、/upload-card 上传，此处只传 URL）
router.post('/apply', userAuth, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const { student_card_image, chsi_report_image } = req.body;
    const real_name = toStr(req.body.real_name);
    const student_id = toStr(req.body.student_id);
    const university = toStr(req.body.university);
    const department = toStr(req.body.department);
    const enrollment_year = req.body.enrollment_year;
    const major = toStr(req.body.major);
    const phone = toStr(req.body.phone);

    if (!student_card_image || !validateCardImagePath(student_card_image)) {
      return res.status(400).json({
        status: 'error',
        message: '请先上传学生证图片'
      });
    }

    if (!chsi_report_image || !validateChsiImagePath(chsi_report_image)) {
      return res.status(400).json({
        status: 'error',
        message: '请先上传学信网在线学籍认证报告截图'
      });
    }

    const validation = validateApplication({
      real_name, student_id, university, department, enrollment_year, major, phone
    });

    if (!validation.valid) {
      console.log('[apply] 表单验证失败:', JSON.stringify(validation.errors));
      return res.status(400).json({
        status: 'error',
        message: '表单验证失败',
        errors: validation.errors
      });
    }

    const [existingApplications] = await connection.execute(
      'SELECT id, status FROM student_auth_applications WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      [req.user.id]
    );

    if (existingApplications.length > 0 && existingApplications[0].status === 'pending') {
      return res.status(400).json({
        status: 'error',
        message: '您已有待审核的申请，请耐心等待审核结果'
      });
    }

    const year = parseInt(enrollment_year);

    const [result] = await connection.execute(
      `INSERT INTO student_auth_applications
        (user_id, real_name, student_id, university, department, enrollment_year, major, phone, student_card_image, chsi_report_image, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        req.user.id,
        // 文本字段已由全局 sanitizeInput 统一做 XSS 转义（JSON body），此处不再二次转义
        real_name,
        student_id,
        university,
        department,
        year,
        major || null,
        phone || null,
        student_card_image,
        chsi_report_image
      ]
    );

    await logOperation(req.user, req, 'student_auth_apply', 'student_auth', result.insertId, real_name, {
      applicationId: result.insertId,
      realName: real_name,
      studentId: student_id,
      university: university
    });

    await connection.commit();

    res.json({
      status: 'ok',
      message: '申请提交成功，请等待管理员审核',
      data: {
        applicationId: result.insertId,
        status: 'pending'
      }
    });
  } catch (error) {
    if (connection) { try { await connection.rollback(); } catch (e) { /* ignore */ } }
    console.error('学生认证申请提交失败:', error);

    res.status(500).json({
      status: 'error',
      message: '申请提交失败，请稍后重试',
      error: error.message
    });
  } finally {
    if (connection) { connection.release(); }
  }
});

router.get('/status', userAuth, async (req, res) => {
  try {
    const [applications] = await pool.execute(
      'SELECT * FROM student_auth_applications WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      [req.user.id]
    );

    if (applications.length === 0) {
      return res.json({
        status: 'ok',
        data: {
          hasApplication: false,
          status: null,
          application: null
        }
      });
    }

    const application = applications[0];
    
    res.json({
      status: 'ok',
      data: {
        hasApplication: true,
        status: application.status,
        application: {
          id: application.id,
          realName: application.real_name,
          studentId: application.student_id,
          university: application.university,
          department: application.department,
          enrollmentYear: application.enrollment_year,
          major: application.major,
          phone: application.phone,
          studentCardImage: application.student_card_image,
          chsiReportImage: application.chsi_report_image,
          status: application.status,
          rejectReason: application.reject_reason,
          createdAt: application.created_at,
          updatedAt: application.updated_at
        }
      }
    });
  } catch (error) {
    console.error('查询学生认证状态失败:', error);
    res.status(500).json({ status: 'error', message: '查询失败，请稍后重试' });
  }
});

module.exports = router;