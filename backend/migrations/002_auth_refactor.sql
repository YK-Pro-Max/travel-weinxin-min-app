-- 迁移：认证系统重构 - 统一为注册登录模式（用户名/邮箱 + 密码）
-- 执行前请确保已备份数据库

USE wecheat;

-- 1. 修改登录尝试表的 attempt_type ENUM
ALTER TABLE login_attempts 
MODIFY COLUMN attempt_type ENUM('login', 'register', 'password_reset', 'admin_login') NOT NULL;

-- 2. 为 users 表添加新的登录信息字段
ALTER TABLE users 
  ADD COLUMN IF NOT EXISTS last_login_device VARCHAR(255) AFTER last_login_ip,
  ADD COLUMN IF NOT EXISTS last_login_ua VARCHAR(255) AFTER last_login_device;

-- 3. 确保 username 和 password 字段允许为 NULL（兼容历史数据）
ALTER TABLE users MODIFY COLUMN username VARCHAR(50) UNIQUE NULL;
ALTER TABLE users MODIFY COLUMN password VARCHAR(255) NULL;

-- 迁移完成记录
SELECT 'Migration 002 (auth refactor) completed successfully' AS message;
