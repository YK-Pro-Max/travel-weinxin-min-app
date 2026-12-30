-- =============================================
-- 访山河 · RBAC 权限增强迁移脚本
-- 添加角色、邮箱、手机号等字段到 admins 表
-- =============================================

-- 检查并添加 admins 表的新字段
ALTER TABLE admins 
  ADD COLUMN IF NOT EXISTS email VARCHAR(100) DEFAULT NULL COMMENT '邮箱',
  ADD COLUMN IF NOT EXISTS phone VARCHAR(20) DEFAULT NULL COMMENT '手机号',
  ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'admin' COMMENT '角色: super_admin/admin/editor/viewer',
  ADD COLUMN IF NOT EXISTS avatar VARCHAR(255) DEFAULT NULL COMMENT '头像',
  ADD COLUMN IF NOT EXISTS status TINYINT(1) DEFAULT 1 COMMENT '状态: 1=启用, 0=禁用',
  ADD COLUMN IF NOT EXISTS last_login_at DATETIME DEFAULT NULL COMMENT '最后登录时间',
  ADD COLUMN IF NOT EXISTS last_login_ip VARCHAR(45) DEFAULT NULL COMMENT '最后登录IP',
  ADD COLUMN IF NOT EXISTS created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间';

-- 修改现有 admin 用户角色为 super_admin（如果存在）
UPDATE admins SET role = 'super_admin' WHERE username = 'admin' AND (role IS NULL OR role = '');

-- 创建管理员操作审计日志表
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  admin_id INT NOT NULL COMMENT '管理员ID',
  action VARCHAR(50) NOT NULL COMMENT '操作类型',
  target_type VARCHAR(50) DEFAULT NULL COMMENT '目标类型',
  target_id VARCHAR(100) DEFAULT NULL COMMENT '目标ID',
  detail TEXT DEFAULT NULL COMMENT '操作详情(JSON)',
  ip_address VARCHAR(45) DEFAULT NULL COMMENT '操作IP',
  user_agent VARCHAR(255) DEFAULT NULL COMMENT '浏览器UA',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '操作时间',
  INDEX idx_admin_id (admin_id),
  INDEX idx_action (action),
  INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='管理员操作审计日志';

-- 如果 admins 表不存在则创建（兼容全新部署）
CREATE TABLE IF NOT EXISTS admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE COMMENT '用户名',
  password VARCHAR(255) NOT NULL COMMENT '密码(bcrypt哈希)',
  email VARCHAR(100) DEFAULT NULL COMMENT '邮箱',
  phone VARCHAR(20) DEFAULT NULL COMMENT '手机号',
  role VARCHAR(20) DEFAULT 'admin' COMMENT '角色',
  avatar VARCHAR(255) DEFAULT NULL COMMENT '头像',
  status TINYINT(1) DEFAULT 1 COMMENT '状态',
  last_login_at DATETIME DEFAULT NULL COMMENT '最后登录时间',
  last_login_ip VARCHAR(45) DEFAULT NULL COMMENT '最后登录IP',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  INDEX idx_username (username),
  INDEX idx_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='管理员表';