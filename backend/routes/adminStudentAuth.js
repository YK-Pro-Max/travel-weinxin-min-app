const express = require('express');
const pool = require('../config/db');
const { adminAuth } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const { logOperation } = require('../middleware/operationLog');

const router = express.Router();

router.use(adminAuth);

router.get('/list', requirePermission('student_auth:view'), async (req, res) => {
  try {
    const { page = 1, pageSize = 20, status = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    
    let whereClause = '';
    let params = [];
    
    if (status && ['pending', 'approved', 'rejected'].includes(status)) {
      whereClause = 'WHERE a.status = ?';
      params.push(status);
    }
    
    const countQuery = `SELECT COUNT(*) as total FROM student_auth_applications a ${whereClause}`;
    const [[{ total }]] = await pool.execute(countQuery, params);
    
    const query = `
      SELECT a.*, u.nickname, u.avatar, u.phone as user_phone, u.email
      FROM student_auth_applications a
      LEFT JOIN users u ON a.user_id = u.id
      ${whereClause}
      ORDER BY a.created_at DESC
      LIMIT ? OFFSET ?
    `;
    
    params.push(parseInt(pageSize), offset);
    const [applications] = await pool.execute(query, params);
    
    res.json({
      status: 'ok',
      data: {
        list: applications.map(app => ({
          id: app.id,
          userId: app.user_id,
          realName: app.real_name,
          studentId: app.student_id,
          university: app.university,
          department: app.department,
          enrollmentYear: app.enrollment_year,
          major: app.major,
          phone: app.phone,
          studentCardImage: app.student_card_image,
          chsiReportImage: app.chsi_report_image,
          status: app.status,
          rejectReason: app.reject_reason,
          createdAt: app.created_at,
          updatedAt: app.updated_at,
          user: {
            nickname: app.nickname,
            avatar: app.avatar,
            phone: app.user_phone,
            email: app.email
          }
        })),
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    console.error('获取学生认证申请列表失败:', error);
    res.status(500).json({ status: 'error', message: '获取列表失败，请稍后重试' });
  }
});

router.get('/detail/:id', requirePermission('student_auth:view'), async (req, res) => {
  try {
    const { id } = req.params;
    
    const [applications] = await pool.execute(
      `SELECT a.*, u.nickname, u.avatar, u.phone as user_phone, u.email
       FROM student_auth_applications a
       LEFT JOIN users u ON a.user_id = u.id
       WHERE a.id = ?`,
      [id]
    );
    
    if (applications.length === 0) {
      return res.status(404).json({ status: 'error', message: '申请不存在' });
    }
    
    const app = applications[0];
    
    const [auditRecords] = await pool.execute(
      `SELECT ar.*, ad.username as admin_username
       FROM student_auth_audit_records ar
       LEFT JOIN admins ad ON ar.admin_id = ad.id
       WHERE ar.application_id = ?
       ORDER BY ar.created_at DESC`,
      [id]
    );
    
    res.json({
      status: 'ok',
      data: {
        id: app.id,
        userId: app.user_id,
        realName: app.real_name,
        studentId: app.student_id,
        university: app.university,
        department: app.department,
        enrollmentYear: app.enrollment_year,
        major: app.major,
        phone: app.phone,
        studentCardImage: app.student_card_image,
        chsiReportImage: app.chsi_report_image,
        status: app.status,
        rejectReason: app.reject_reason,
        createdAt: app.created_at,
        updatedAt: app.updated_at,
        user: {
          nickname: app.nickname,
          avatar: app.avatar,
          phone: app.user_phone,
          email: app.email
        },
        auditRecords: auditRecords.map(record => ({
          id: record.id,
          action: record.action,
          reason: record.reason,
          adminUsername: record.admin_username,
          createdAt: record.created_at
        }))
      }
    });
  } catch (error) {
    console.error('获取学生认证申请详情失败:', error);
    res.status(500).json({ status: 'error', message: '获取详情失败，请稍后重试' });
  }
});

router.put('/approve/:id', requirePermission('student_auth:approve'), async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    
    const { id } = req.params;
    
    const [applications] = await connection.execute(
      'SELECT * FROM student_auth_applications WHERE id = ?',
      [id]
    );
    
    if (applications.length === 0) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', message: '申请不存在' });
    }
    
    const application = applications[0];
    
    if (application.status !== 'pending') {
      await connection.rollback();
      return res.status(400).json({ status: 'error', message: '该申请已被处理' });
    }
    
    await connection.execute(
      'UPDATE student_auth_applications SET status = ?, updated_at = NOW() WHERE id = ?',
      ['approved', id]
    );
    
    // 审核通过：学校名随认证结果落库到 users，供搭子同校组队、个人资料等模块使用
    await connection.execute(
      'UPDATE users SET is_student_authenticated = 1, university = ?, student_auth_updated_at = NOW() WHERE id = ?',
      [application.university, application.user_id]
    );
    
    await connection.execute(
      'INSERT INTO student_auth_audit_records (application_id, admin_id, action, reason) VALUES (?, ?, ?, ?)',
      [id, req.admin.id, 'approve', null]
    );
    
    await logOperation(req.admin, req, 'student_auth_approve', 'student_auth', id, application.real_name, {
      applicationId: id,
      userId: application.user_id,
      realName: application.real_name,
      studentId: application.student_id
    });
    
    await connection.commit();
    
    res.json({
      status: 'ok',
      message: '审核通过',
      data: { applicationId: id, status: 'approved', university: application.university }
    });
  } catch (error) {
    if (connection) { try { await connection.rollback(); } catch (e) { /* ignore */ } }
    console.error('审核通过失败:', error);
    res.status(500).json({ status: 'error', message: '操作失败，请稍后重试' });
  } finally {
    if (connection) { connection.release(); }
  }
});

router.put('/reject/:id', requirePermission('student_auth:reject'), async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    
    const { id } = req.params;
    const { reason } = req.body;
    
    if (!reason || reason.trim().length === 0) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', message: '请填写拒绝原因' });
    }
    
    if (reason.trim().length > 500) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', message: '拒绝原因不能超过500个字符' });
    }
    
    const [applications] = await connection.execute(
      'SELECT * FROM student_auth_applications WHERE id = ?',
      [id]
    );
    
    if (applications.length === 0) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', message: '申请不存在' });
    }
    
    const application = applications[0];
    
    if (application.status !== 'pending') {
      await connection.rollback();
      return res.status(400).json({ status: 'error', message: '该申请已被处理' });
    }
    
    await connection.execute(
      'UPDATE student_auth_applications SET status = ?, reject_reason = ?, updated_at = NOW() WHERE id = ?',
      ['rejected', reason.trim(), id]
    );
    
    await connection.execute(
      'UPDATE users SET is_student_authenticated = 0, student_auth_updated_at = NOW() WHERE id = ?',
      [application.user_id]
    );
    
    await connection.execute(
      'INSERT INTO student_auth_audit_records (application_id, admin_id, action, reason) VALUES (?, ?, ?, ?)',
      [id, req.admin.id, 'reject', reason.trim()]
    );
    
    await logOperation(req.admin, req, 'student_auth_reject', 'student_auth', id, application.real_name, {
      applicationId: id,
      userId: application.user_id,
      realName: application.real_name,
      studentId: application.student_id,
      reason: reason.trim()
    });
    
    await connection.commit();
    
    res.json({
      status: 'ok',
      message: '已拒绝申请',
      data: { applicationId: id, status: 'rejected' }
    });
  } catch (error) {
    if (connection) { try { await connection.rollback(); } catch (e) { /* ignore */ } }
    console.error('拒绝申请失败:', error);
    res.status(500).json({ status: 'error', message: '操作失败，请稍后重试' });
  } finally {
    if (connection) { connection.release(); }
  }
});

router.get('/audit-records', requirePermission('student_auth:view'), async (req, res) => {
  try {
    const { page = 1, pageSize = 20 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    
    const [[{ total }]] = await pool.execute('SELECT COUNT(*) as total FROM student_auth_audit_records');
    
    const [records] = await pool.execute(
      `SELECT ar.*, ad.username as admin_username, a.real_name, a.student_id, a.university
       FROM student_auth_audit_records ar
       LEFT JOIN admins ad ON ar.admin_id = ad.id
       LEFT JOIN student_auth_applications a ON ar.application_id = a.id
       ORDER BY ar.created_at DESC
       LIMIT ? OFFSET ?`,
      [parseInt(pageSize), offset]
    );
    
    res.json({
      status: 'ok',
      data: {
        list: records.map(record => ({
          id: record.id,
          applicationId: record.application_id,
          adminId: record.admin_id,
          adminUsername: record.admin_username,
          action: record.action,
          reason: record.reason,
          realName: record.real_name,
          studentId: record.student_id,
          university: record.university,
          createdAt: record.created_at
        })),
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    console.error('获取审核记录失败:', error);
    res.status(500).json({ status: 'error', message: '获取记录失败，请稍后重试' });
  }
});

router.get('/stats', requirePermission('student_auth:view'), async (req, res) => {
  try {
    const [pendingResult] = await pool.execute(
      'SELECT COUNT(*) as count FROM student_auth_applications WHERE status = ?',
      ['pending']
    );
    
    const [approvedResult] = await pool.execute(
      'SELECT COUNT(*) as count FROM student_auth_applications WHERE status = ?',
      ['approved']
    );
    
    const [rejectedResult] = await pool.execute(
      'SELECT COUNT(*) as count FROM student_auth_applications WHERE status = ?',
      ['rejected']
    );
    
    const [totalResult] = await pool.execute(
      'SELECT COUNT(*) as count FROM student_auth_applications'
    );
    
    res.json({
      status: 'ok',
      data: {
        pending: pendingResult[0].count,
        approved: approvedResult[0].count,
        rejected: rejectedResult[0].count,
        total: totalResult[0].count
      }
    });
  } catch (error) {
    console.error('获取学生认证统计失败:', error);
    res.status(500).json({ status: 'error', message: '获取统计失败，请稍后重试' });
  }
});

module.exports = router;