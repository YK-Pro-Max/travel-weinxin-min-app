-- ============================================================
-- 006_enhance_auth.sql
-- 增强用户认证系统：支持用户名/邮箱注册、密码登录、
-- 账号激活、密码找回
-- ============================================================

-- 1. 为 users 表添加/修改字段用于注册认证
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email VARCHAR(100) UNIQUE AFTER phone,
  ADD COLUMN IF NOT EXISTS email_verified TINYINT(1) DEFAULT 0 AFTER email,
  ADD COLUMN IF NOT EXISTS activation_token VARCHAR(128) AFTER email_verified,
  ADD COLUMN IF NOT EXISTS activation_expires TIMESTAMP NULL AFTER activation_token,
  MODIFY COLUMN IF EXISTS password VARCHAR(255);

-- 2. 创建邮箱验证码表
CREATE TABLE IF NOT EXISTS email_codes (
  id INT PRIMARY KEY AUTO_INCREMENT,
  email VARCHAR(100) NOT NULL,
  code VARCHAR(6) NOT NULL,
  type ENUM('register', 'activation', 'reset') NOT NULL DEFAULT 'register',
  used TINYINT(1) DEFAULT 0,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_email (email),
  INDEX idx_code (code),
  INDEX idx_expires_at (expires_at)
);

-- 3. 为 login_attempts 添加邮箱字段
ALTER TABLE login_attempts
  ADD COLUMN IF NOT EXISTS email VARCHAR(100) AFTER username;

-- 4. 为 users 表添加密码重置字段
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_reset_token VARCHAR(128) AFTER activation_expires,
  ADD COLUMN IF NOT EXISTS password_reset_expires TIMESTAMP NULL AFTER password_reset_token;

-- 5. 为 users 表增加索引
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_activation_token ON users(activation_token);
CREATE INDEX IF NOT EXISTS idx_users_password_reset_token ON users(password_reset_token);

-- 6. 确保现有微信/手机登录用户有默认的 email_verified 状态
UPDATE users SET email_verified = 0 WHERE email_verified IS NULL;