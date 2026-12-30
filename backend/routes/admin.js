/**
 * 访山河 · 管理员账户管理路由
 * RBAC权限控制下管理员CRUD操作
 */
const express = require('express');
const bcrypt = require('bcrypt');
const pool = require('../config/db');
const { adminAuth } = require('../middleware/auth');
const { requirePermission, requireSuperAdmin, ROLES } = require('../middleware/rbac');
const { validateUsername, validatePassword } = require('../middleware/security');

const router = express.Router();

// 所有路由都需要管理员认证
router.use(adminAuth);

// 获取管理员列表 (需要 admin:view 权限)
router.get('/list', requirePermission('admin:view'), async (req, res) => {
  try {
    const { page = 1, pageSize = 20 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    
    const [countRows] = await pool.execute('SELECT COUNT(*) as total FROM admins');
    const total = countRows && countRows[0] ? countRows[0].total : 0;
    const [admins] = await pool.execute(
      'SELECT id, username, email, role, phone, avatar, status, last_login_at, created_at FROM admins ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [parseInt(pageSize), offset]
    );
    
    res.json({
      status: 'ok',
      data: {
        list: admins,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取管理员列表失败', error: error.message });
  }
});

// 创建管理员 (需要 admin:create 权限)
router.post('/create', requirePermission('admin:create'), async (req, res) => {
  try {
    const { username, password, email, role = ROLES.VIEWER, phone } = req.body;
    
    // 验证用户名
    const usernameValidation = validateUsername(username);
    if (!usernameValidation.valid) {
      return res.json({ status: 'error', message: usernameValidation.message });
    }
    
    // 验证密码
    const passwordValidation = validatePassword(password);
    if (!passwordValidation.valid) {
      return res.json({ status: 'error', message: passwordValidation.message });
    }
    
    // 检查用户名是否已存在
    const [existing] = await pool.execute('SELECT id FROM admins WHERE username = ?', [username]);
    if (existing.length > 0) {
      return res.json({ status: 'error', message: '用户名已存在' });
    }
    
    // 非超级管理员不能创建超级管理员
    if (role === ROLES.SUPER_ADMIN && req.admin.role !== ROLES.SUPER_ADMIN) {
      return res.json({ status: 'error', message: '无权限创建超级管理员' });
    }
    
    // 哈希密码
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);
    
    const [result] = await pool.execute(
      'INSERT INTO admins (username, password, email, role, phone, status) VALUES (?, ?, ?, ?, ?, ?)',
      [username, hashedPassword, email || null, role, phone || null, 1]
    );
    
    res.json({
      status: 'ok',
      message: '管理员创建成功',
      data: { id: result.insertId, username, role }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '创建管理员失败', error: error.message });
  }
});

// 更新管理员信息 (需要 admin:edit 权限)
router.put('/update/:id', requirePermission('admin:edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const { email, role, phone, status } = req.body;
    
    // 检查目标管理员是否存在
    const [existing] = await pool.execute('SELECT * FROM admins WHERE id = ?', [id]);
    if (!existing || existing.length === 0) {
      return res.json({ status: 'error', message: '管理员不存在' });
    }
    
    const targetAdmin = existing[0];
    
    // 非超级管理员不能修改其他管理员角色为 super_admin
    if (role === ROLES.SUPER_ADMIN && req.admin.role !== ROLES.SUPER_ADMIN) {
      return res.json({ status: 'error', message: '无权限设置超级管理员角色' });
    }
    
    // 非超级管理员不能修改超级管理员
    if (targetAdmin.role === ROLES.SUPER_ADMIN && req.admin.role !== ROLES.SUPER_ADMIN) {
      return res.json({ status: 'error', message: '无权限修改超级管理员' });
    }
    
    const updates = [];
    const params = [];
    
    if (email !== undefined) { updates.push('email = ?'); params.push(email); }
    if (role !== undefined) { updates.push('role = ?'); params.push(role); }
    if (phone !== undefined) { updates.push('phone = ?'); params.push(phone); }
    if (status !== undefined) { updates.push('status = ?'); params.push(parseInt(status)); }
    
    if (updates.length === 0) {
      return res.json({ status: 'error', message: '无更新内容' });
    }
    
    params.push(id);
    await pool.execute(
      `UPDATE admins SET ${updates.join(', ')} WHERE id = ?`,
      params
    );
    
    res.json({ status: 'ok', message: '管理员信息更新成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新管理员失败', error: error.message });
  }
});

// 修改管理员密码 (需要 admin:edit 权限)
router.put('/password/:id', requirePermission('admin:edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const { password } = req.body;
    
    const [existing] = await pool.execute('SELECT * FROM admins WHERE id = ?', [id]);
    if (!existing || existing.length === 0) {
      return res.json({ status: 'error', message: '管理员不存在' });
    }
    
    // 非超级管理员不能修改超级管理员密码
    if (existing[0].role === ROLES.SUPER_ADMIN && req.admin.role !== ROLES.SUPER_ADMIN) {
      return res.json({ status: 'error', message: '无权限修改超级管理员密码' });
    }
    
    const passwordValidation = validatePassword(password);
    if (!passwordValidation.valid) {
      return res.json({ status: 'error', message: passwordValidation.message });
    }
    
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);
    
    await pool.execute('UPDATE admins SET password = ? WHERE id = ?', [hashedPassword, id]);
    
    res.json({ status: 'ok', message: '密码修改成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '修改密码失败', error: error.message });
  }
});

// 删除管理员 (需要 admin:delete 权限)
router.delete('/delete/:id', requirePermission('admin:delete'), async (req, res) => {
  try {
    const { id } = req.params;
    
    const [existing] = await pool.execute('SELECT * FROM admins WHERE id = ?', [id]);
    if (!existing || existing.length === 0) {
      return res.json({ status: 'error', message: '管理员不存在' });
    }
    
    // 不能删除自己
    if (parseInt(id) === req.admin.id) {
      return res.json({ status: 'error', message: '不能删除自己的账户' });
    }
    
    // 非超级管理员不能删除超级管理员
    if (existing[0].role === ROLES.SUPER_ADMIN && req.admin.role !== ROLES.SUPER_ADMIN) {
      return res.json({ status: 'error', message: '无权限删除超级管理员' });
    }
    
    await pool.execute('DELETE FROM admins WHERE id = ?', [id]);
    
    res.json({ status: 'ok', message: '管理员已删除' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '删除管理员失败', error: error.message });
  }
});

// 获取当前管理员权限信息
router.get('/my-permissions', async (req, res) => {
  try {
    const { ROLES, ROLE_PERMISSIONS } = require('../middleware/rbac');
    const admin = req.admin;
    
    res.json({
      status: 'ok',
      data: {
        admin: {
          id: admin.id,
          username: admin.username,
          role: admin.role,
          email: admin.email,
          phone: admin.phone,
          avatar: admin.avatar,
          status: admin.status,
          last_login_at: admin.last_login_at,
          created_at: admin.created_at
        },
        role: admin.role,
        permissions: ROLE_PERMISSIONS[admin.role] || [],
        availableRoles: Object.values(ROLES)
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取权限信息失败', error: error.message });
  }
});

module.exports = router;