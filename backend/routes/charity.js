/**
 * 访山河 · 公益任务路由
 * 用户端：任务浏览 / 参与申请 / 活动凭证图上传（多图）/ 提交审核 / 我的记录
 * 管理端：任务创建 / 编辑 / 上下架 / 提交审核（通过发积分，驳回填原因）/ 统计
 */
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const { adminAuth, userAuth } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');

const router = express.Router();

// 状态映射（任务/提交通用）
// 任务/提交状态: 0-已参与, 1-审核中, 2-已通过, 3-已驳回

// ==================== 文件上传配置 ====================
const charityUploadsDir = path.join(__dirname, '..', 'uploads', 'charity');
if (!fs.existsSync(charityUploadsDir)) {
  fs.mkdirSync(charityUploadsDir, { recursive: true });
}

// 【修复 2026-10-29】显式 diskStorage 会触发微信开发者工具模拟器 wx.uploadFile
// 成功后的应用服务崩溃（见 utils/uploadHelper.js 顶部说明），改用 dest 模式，
// 扩展名由 finalizeUploadName 重命名补全。
const charityUpload = multer({
  dest: charityUploadsDir,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp', 'image/gif', 'image/bmp'];
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedTypes.includes(file.mimetype) || allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('仅支持 JPG、PNG、WEBP、GIF、BMP 格式的图片'));
    }
  }
});

// ==================== 用户端 API ====================

// 获取所有上架的公益任务列表（发现页/列表页用）
router.get('/list', async (req, res) => {
  try {
    const now = new Date();
    const [tasks] = await pool.execute(
      `SELECT id, title, subtitle, description, requirements, reward, icon, color, tag, tag_color,
              rewards_desc, max_participants, current_participants, start_time, end_time, status, created_at
       FROM charity_tasks
       WHERE status = 1
         AND (start_time IS NULL OR start_time <= ?)
         AND (end_time IS NULL OR end_time >= ?)
       ORDER BY
         CASE WHEN tag = '精选' THEN 0
              WHEN tag = '热门' THEN 1
              WHEN tag = '推荐' THEN 2
              WHEN tag = '新上线' THEN 3
              ELSE 4 END,
         created_at DESC`,
      [now, now]
    );

    res.json({
      status: 'ok',
      data: tasks
    });
  } catch (error) {
    console.error('获取公益任务列表失败:', error);
    res.status(500).json({ status: 'error', message: '获取公益任务列表失败' });
  }
});

// 获取单个公益任务详情
router.get('/detail/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const [tasks] = await pool.execute('SELECT * FROM charity_tasks WHERE id = ?', [id]);

    if (tasks.length === 0) {
      return res.json({ status: 'error', message: '任务不存在' });
    }

    const task = tasks[0];
    const [[{ participantCount }]] = await pool.execute(
      'SELECT COUNT(*) as participantCount FROM charity_task_submissions WHERE task_id = ?',
      [id]
    );
    const [[{ approvedCount }]] = await pool.execute(
      'SELECT COUNT(*) as approvedCount FROM charity_task_submissions WHERE task_id = ? AND status = 2',
      [id]
    );

    task.participantCount = participantCount;
    task.approvedCount = approvedCount;

    res.json({
      status: 'ok',
      data: task
    });
  } catch (error) {
    console.error('获取公益任务详情失败:', error);
    res.status(500).json({ status: 'error', message: '获取公益任务详情失败' });
  }
});

// 用户参与任务（创建提交记录，初始状态为"已参与"）
router.post('/participate', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { taskId } = req.body;

    if (!taskId) {
      return res.json({ status: 'error', message: '缺少任务ID' });
    }

    // 检查任务是否存在且有效
    const [tasks] = await pool.execute(
      'SELECT * FROM charity_tasks WHERE id = ? AND status = 1',
      [taskId]
    );
    if (tasks.length === 0) {
      return res.json({ status: 'error', message: '任务不存在或已下架' });
    }
    const task = tasks[0];

    // 检查时间有效期（end_time 为截止时间）
    const now = new Date();
    if (task.start_time && new Date(task.start_time) > now) {
      return res.json({ status: 'error', message: '任务尚未开始' });
    }
    if (task.end_time && new Date(task.end_time) < now) {
      return res.json({ status: 'error', message: '任务已过截止时间' });
    }

    // 检查参与人数上限
    if (task.max_participants > 0 && task.current_participants >= task.max_participants) {
      return res.json({ status: 'error', message: '参与人数已满' });
    }

    // 检查是否已参与（防重复，uk_task_user 唯一键兜底）
    const [existing] = await pool.execute(
      'SELECT id FROM charity_task_submissions WHERE user_id = ? AND task_id = ?',
      [userId, taskId]
    );
    if (existing.length > 0) {
      return res.json({ status: 'error', message: '您已参与此任务' });
    }

    // 创建参与记录（状态: 0-已参与, 等待上传活动凭证）
    const [result] = await pool.execute(
      'INSERT INTO charity_task_submissions (user_id, task_id, status, images) VALUES (?, ?, 0, ?)',
      [userId, taskId, JSON.stringify([])]
    );

    // 更新参与人数
    await pool.execute(
      'UPDATE charity_tasks SET current_participants = current_participants + 1 WHERE id = ?',
      [taskId]
    );

    res.json({
      status: 'ok',
      message: '参与成功，请上传活动凭证完成提交',
      data: {
        submissionId: result.insertId,
        taskId: taskId
      }
    });
  } catch (error) {
    console.error('参与公益任务失败:', error);
    res.status(500).json({ status: 'error', message: '参与失败' });
  }
});

// 上传活动凭证图片（支持多图，单次最多9张）
router.post('/upload-images', userAuth, charityUpload.array('images', 9), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.json({ status: 'error', message: '请上传活动凭证图片' });
    }

    const urls = req.files.map(file => {
      // 【注意】响应前禁止文件系统操作（规避模拟器 uploadFile 崩溃 bug），
      // dest 模式原始文件名直接作为 URL，Content-Type 由后端嗅探中间件提供
      return `/uploads/charity/${file.filename}`;
    });

    res.json({
      status: 'ok',
      message: '上传成功',
      data: { urls }
    });
  } catch (error) {
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ status: 'error', message: '单张图片不能超过 5MB' });
      }
    }
    res.status(400).json({ status: 'error', message: error.message || '上传失败' });
  }
});

// 提交任务凭证（进入审核）
router.post('/submit', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { submissionId, images, description } = req.body;

    if (!submissionId) {
      return res.json({ status: 'error', message: '缺少提交记录ID' });
    }
    if (!images || !Array.isArray(images) || images.length === 0) {
      return res.json({ status: 'error', message: '请上传活动凭证图片' });
    }
    if (images.length > 9) {
      return res.json({ status: 'error', message: '最多上传9张图片' });
    }

    // 验证提交记录属于当前用户
    const [submissions] = await pool.execute(
      'SELECT * FROM charity_task_submissions WHERE id = ? AND user_id = ?',
      [submissionId, userId]
    );
    if (submissions.length === 0) {
      return res.json({ status: 'error', message: '提交记录不存在' });
    }
    const submission = submissions[0];

    // 只允许从"已参与(0)"或"已驳回(3)"状态提交
    if (submission.status === 1) {
      return res.json({ status: 'error', message: '任务正在审核中，请勿重复提交' });
    }
    if (submission.status !== 0 && submission.status !== 3) {
      const statusMap = { 0: '已参与', 1: '审核中', 2: '已通过', 3: '已驳回' };
      return res.json({ status: 'error', message: `当前状态为"${statusMap[submission.status] || '未知'}"，无法提交` });
    }

    // 校验任务是否已过截止时间（驳回后补交也受截止时间约束）
    const [tasks] = await pool.execute('SELECT end_time, status FROM charity_tasks WHERE id = ?', [submission.task_id]);
    if (tasks.length === 0 || tasks[0].status !== 1) {
      return res.json({ status: 'error', message: '任务已下架，无法提交' });
    }
    if (tasks[0].end_time && new Date(tasks[0].end_time) < new Date()) {
      return res.json({ status: 'error', message: '任务已过截止时间，无法提交' });
    }

    // 更新提交记录（保存创作说明，管理端审核列表展示；表列为 VARCHAR(500)）
    await pool.execute(
      `UPDATE charity_task_submissions
       SET images = ?, description = ?, status = 1, rejection_reason = NULL, submitted_at = NOW()
       WHERE id = ?`,
      [JSON.stringify(images), String(description || '').trim().substring(0, 500), submissionId]
    );

    res.json({
      status: 'ok',
      message: '提交成功，等待管理员审核'
    });
  } catch (error) {
    console.error('提交公益任务失败:', error);
    res.status(500).json({ status: 'error', message: '提交失败' });
  }
});

// 获取用户参与的任务记录
router.get('/my-submissions', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { page = 1, pageSize = 20 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);

    const [[{ total }]] = await pool.execute(
      'SELECT COUNT(*) as total FROM charity_task_submissions WHERE user_id = ?',
      [userId]
    );

    const [submissions] = await pool.execute(
      `SELECT s.*, t.title as taskTitle, t.reward, t.icon, t.color, t.rewards_desc
       FROM charity_task_submissions s
       LEFT JOIN charity_tasks t ON s.task_id = t.id
       WHERE s.user_id = ?
       ORDER BY s.created_at DESC
       LIMIT ? OFFSET ?`,
      [userId, parseInt(pageSize), offset]
    );

    // 解析 images JSON
    const formatted = submissions.map(s => ({
      ...s,
      images: typeof s.images === 'string' ? JSON.parse(s.images) : (s.images || [])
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
    console.error('获取用户提交记录失败:', error);
    res.status(500).json({ status: 'error', message: '获取记录失败' });
  }
});

// 获取用户单条提交记录详情
router.get('/submission/:id', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const [submissions] = await pool.execute(
      `SELECT s.*, t.title as taskTitle, t.reward, t.icon, t.color, t.rewards_desc,
              t.description as taskDescription, t.requirements as taskRequirements
       FROM charity_task_submissions s
       LEFT JOIN charity_tasks t ON s.task_id = t.id
       WHERE s.id = ? AND s.user_id = ?`,
      [id, userId]
    );

    if (submissions.length === 0) {
      return res.json({ status: 'error', message: '记录不存在' });
    }

    const submission = submissions[0];
    submission.images = typeof submission.images === 'string' ? JSON.parse(submission.images) : (submission.images || []);

    res.json({
      status: 'ok',
      data: submission
    });
  } catch (error) {
    console.error('获取提交详情失败:', error);
    res.status(500).json({ status: 'error', message: '获取详情失败' });
  }
});

// ==================== 管理员端 API ====================

// 获取所有公益任务（管理用，含已下架的）
router.get('/admin/list', adminAuth, async (req, res) => {
  try {
    const [tasks] = await pool.execute(
      `SELECT t.*,
              (SELECT COUNT(*) FROM charity_task_submissions WHERE task_id = t.id) as submissionCount,
              (SELECT COUNT(*) FROM charity_task_submissions WHERE task_id = t.id AND status = 2) as approvedCount
       FROM charity_tasks t
       ORDER BY t.created_at DESC`
    );

    res.json({
      status: 'ok',
      data: tasks
    });
  } catch (error) {
    console.error('获取公益任务管理列表失败:', error);
    res.status(500).json({ status: 'error', message: '获取任务列表失败' });
  }
});

// 创建公益任务
router.post('/admin/create', adminAuth, requirePermission('task:create'), async (req, res) => {
  try {
    const {
      title, description, subtitle = '', requirements = '',
      reward = 0, icon = '🌱', color = '#4CAF50', tag = '', tag_color = '#4CAF50',
      start_time = null, end_time = null, rewards_desc = '',
      max_participants = 100, status = 1
    } = req.body;

    if (!title || !description) {
      return res.json({ status: 'error', message: '任务名称和描述不能为空' });
    }
    if (reward < 0 || parseInt(reward) != reward) {
      return res.json({ status: 'error', message: '积分奖励必须为非负整数' });
    }
    if (end_time && start_time && new Date(end_time) < new Date(start_time)) {
      return res.json({ status: 'error', message: '截止时间不能早于开始时间' });
    }

    const [result] = await pool.execute(
      `INSERT INTO charity_tasks (title, subtitle, description, requirements, reward, icon, color, tag, tag_color,
        start_time, end_time, rewards_desc, max_participants, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [title, subtitle, description, requirements, reward, icon, color, tag, tag_color,
       start_time || null, end_time || null, rewards_desc, max_participants, status]
    );

    // 记录操作日志
    await pool.execute(
      `INSERT INTO operation_logs (admin_id, admin_username, operation, target_type, target_id, target_name, detail)
       VALUES (?, ?, 'charity_task_create', 'charity_task', ?, ?, ?)`,
      [req.admin.id, req.admin.username, result.insertId, title, JSON.stringify(req.body)]
    );

    res.json({
      status: 'ok',
      message: '创建成功',
      data: { id: result.insertId }
    });
  } catch (error) {
    console.error('创建公益任务失败:', error);
    res.status(500).json({ status: 'error', message: '创建失败' });
  }
});

// 更新公益任务
router.put('/admin/update/:id', adminAuth, requirePermission('task:edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title, description, subtitle, requirements,
      reward, icon, color, tag, tag_color,
      start_time, end_time, rewards_desc,
      max_participants, status
    } = req.body;

    const [existing] = await pool.execute('SELECT * FROM charity_tasks WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.json({ status: 'error', message: '任务不存在' });
    }
    if (!title || !description) {
      return res.json({ status: 'error', message: '任务名称和描述不能为空' });
    }
    if (end_time && start_time && new Date(end_time) < new Date(start_time)) {
      return res.json({ status: 'error', message: '截止时间不能早于开始时间' });
    }

    await pool.execute(
      `UPDATE charity_tasks SET
        title = ?, description = ?, subtitle = ?, requirements = ?,
        reward = ?, icon = ?, color = ?, tag = ?, tag_color = ?,
        start_time = ?, end_time = ?, rewards_desc = ?,
        max_participants = ?, status = ?
       WHERE id = ?`,
      [title, description, subtitle || '', requirements || '',
       reward, icon, color, tag, tag_color,
       start_time || null, end_time || null, rewards_desc || '',
       max_participants, status, id]
    );

    // 记录操作日志
    const opType = status === 1 ? 'charity_task_update' : 'charity_task_disable';
    await pool.execute(
      `INSERT INTO operation_logs (admin_id, admin_username, operation, target_type, target_id, target_name, detail)
       VALUES (?, ?, ?, 'charity_task', ?, ?, ?)`,
      [req.admin.id, req.admin.username, opType, id, title, JSON.stringify(req.body)]
    );

    res.json({ status: 'ok', message: '更新成功' });
  } catch (error) {
    console.error('更新公益任务失败:', error);
    res.status(500).json({ status: 'error', message: '更新失败' });
  }
});

// 删除公益任务（软删除/下架，保留历史记录）
router.delete('/admin/delete/:id', adminAuth, requirePermission('task:delete'), async (req, res) => {
  try {
    const { id } = req.params;

    const [existing] = await pool.execute('SELECT * FROM charity_tasks WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.json({ status: 'error', message: '任务不存在' });
    }

    await pool.execute('UPDATE charity_tasks SET status = 0 WHERE id = ?', [id]);

    // 记录操作日志
    await pool.execute(
      `INSERT INTO operation_logs (admin_id, admin_username, operation, target_type, target_id, target_name, detail)
       VALUES (?, ?, 'charity_task_disable', 'charity_task', ?, ?, '{"action":"delete"}')`,
      [req.admin.id, req.admin.username, id, existing[0].title]
    );

    res.json({ status: 'ok', message: '已下架' });
  } catch (error) {
    console.error('下架公益任务失败:', error);
    res.status(500).json({ status: 'error', message: '下架失败' });
  }
});

// 获取提交审核列表
router.get('/admin/submissions', adminAuth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, status = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);

    let whereClause = '';
    const params = [];

    if (status !== '') {
      whereClause = 'WHERE s.status = ?';
      params.push(parseInt(status));
    }

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) as total FROM charity_task_submissions s ${whereClause}`,
      params
    );

    const [submissions] = await pool.execute(
      `SELECT s.*, t.title as taskTitle, t.description as taskDescription, t.reward, u.nickname, u.avatar
       FROM charity_task_submissions s
       LEFT JOIN charity_tasks t ON s.task_id = t.id
       LEFT JOIN users u ON s.user_id = u.id
       ${whereClause}
       ORDER BY s.status ASC, s.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(pageSize), offset]
    );

    const formatted = submissions.map(s => ({
      ...s,
      images: typeof s.images === 'string' ? JSON.parse(s.images) : (s.images || [])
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
    console.error('获取公益任务提交列表失败:', error);
    res.status(500).json({ status: 'error', message: '获取列表失败' });
  }
});

// 审核提交（通过发积分 / 驳回填原因），事务保证积分一致性
router.put('/admin/review/:id', adminAuth, requirePermission('task:review'), async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const { id } = req.params;
    const { status, comment, rejectionReason } = req.body;

    if (![2, 3].includes(status)) {
      connection.release();
      return res.json({ status: 'error', message: '无效的审核状态' });
    }

    const [submissions] = await connection.execute(
      'SELECT * FROM charity_task_submissions WHERE id = ?',
      [id]
    );
    if (submissions.length === 0) {
      connection.release();
      return res.json({ status: 'error', message: '提交记录不存在' });
    }
    const submission = submissions[0];

    // 只能审核状态为 1（审核中）的提交，防止重复发放积分
    if (submission.status !== 1) {
      connection.release();
      return res.json({ status: 'error', message: '该提交当前状态不可审核' });
    }

    await connection.beginTransaction();

    // 更新提交状态
    const rejection_reason = status === 3 ? (rejectionReason || '') : null;
    await connection.execute(
      `UPDATE charity_task_submissions
       SET status = ?, rejection_reason = ?, reviewed_at = NOW(), reviewed_by = ?
       WHERE id = ?`,
      [status, rejection_reason, req.admin.id, id]
    );

    // 记录审核日志
    await connection.execute(
      `INSERT INTO charity_task_reviews (submission_id, admin_id, status, comment)
       VALUES (?, ?, ?, ?)`,
      [id, req.admin.id, status, comment || '']
    );

    // 审核通过 -> 发放积分奖励
    if (status === 2) {
      const [tasks] = await connection.execute(
        'SELECT title, reward FROM charity_tasks WHERE id = ?',
        [submission.task_id]
      );
      if (tasks.length > 0) {
        const { title: taskTitle, reward } = tasks[0];

        // 更新用户积分账户
        await connection.execute(
          'UPDATE users SET points = points + ? WHERE id = ?',
          [reward, submission.user_id]
        );

        // 记录积分变动日志
        await connection.execute(
          `INSERT INTO points_records (user_id, points, type, reason, created_at)
           VALUES (?, ?, 1, ?, NOW())`,
          [submission.user_id, reward, `完成公益任务「${taskTitle}」获得${reward}积分`]
        );
      }
    }

    await connection.commit();

    res.json({
      status: 'ok',
      message: status === 2 ? '审核通过，积分已发放' : '已驳回'
    });
  } catch (error) {
    await connection.rollback();
    console.error('审核公益任务提交失败:', error);
    res.status(500).json({ status: 'error', message: '审核失败' });
  } finally {
    connection.release();
  }
});

// 获取公益任务统计数据
router.get('/admin/stats', adminAuth, async (req, res) => {
  try {
    const [[{ totalTasks }]] = await pool.execute('SELECT COUNT(*) as totalTasks FROM charity_tasks');
    const [[{ activeTasks }]] = await pool.execute('SELECT COUNT(*) as activeTasks FROM charity_tasks WHERE status = 1');
    const [[{ totalSubmissions }]] = await pool.execute('SELECT COUNT(*) as totalSubmissions FROM charity_task_submissions');
    const [[{ pendingReviews }]] = await pool.execute('SELECT COUNT(*) as pendingReviews FROM charity_task_submissions WHERE status = 1');
    const [[{ approvedCount }]] = await pool.execute('SELECT COUNT(*) as approvedCount FROM charity_task_submissions WHERE status = 2');
    const [[{ rejectedCount }]] = await pool.execute('SELECT COUNT(*) as rejectedCount FROM charity_task_submissions WHERE status = 3');
    const [[{ totalParticipants }]] = await pool.execute('SELECT COUNT(DISTINCT user_id) as totalParticipants FROM charity_task_submissions');

    res.json({
      status: 'ok',
      data: {
        overview: {
          totalTasks,
          activeTasks,
          totalSubmissions,
          pendingReviews,
          approvedCount,
          rejectedCount,
          totalParticipants
        }
      }
    });
  } catch (error) {
    console.error('获取公益任务统计数据失败:', error);
    res.status(500).json({ status: 'error', message: '获取统计失败' });
  }
});

// 获取待审核数量（用于导航栏红点提示）
router.get('/admin/pending-count', adminAuth, async (req, res) => {
  try {
    const [[{ count }]] = await pool.execute(
      'SELECT COUNT(*) as count FROM charity_task_submissions WHERE status = 1'
    );
    res.json({ status: 'ok', data: { count } });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取失败' });
  }
});

module.exports = router;
