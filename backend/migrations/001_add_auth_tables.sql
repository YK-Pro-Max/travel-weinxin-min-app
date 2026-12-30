-- 迁移：添加认证相关字段和表
-- 执行前请确保已备份数据库

USE wecheat;

-- 1. 为 users 表添加新字段
ALTER TABLE users 
  ADD COLUMN IF NOT EXISTS username VARCHAR(50) UNIQUE AFTER phone,
  ADD COLUMN IF NOT EXISTS password VARCHAR(255) AFTER username,
  ADD COLUMN IF NOT EXISTS failed_login_attempts INT DEFAULT 0 AFTER points,
  ADD COLUMN IF NOT EXISTS lock_until TIMESTAMP NULL AFTER failed_login_attempts,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP NULL AFTER lock_until,
  ADD COLUMN IF NOT EXISTS last_login_ip VARCHAR(45) AFTER last_login_at;

-- 2. 修改 openid 字段允许为 NULL（因为用户名/密码登录不需要 openid）
ALTER TABLE users MODIFY COLUMN openid VARCHAR(100) UNIQUE NULL;

-- 3. 创建登录审计表
CREATE TABLE IF NOT EXISTS login_attempts (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT,
  username VARCHAR(50),
  ip_address VARCHAR(45) NOT NULL,
  user_agent VARCHAR(255),
  attempt_type ENUM('login', 'register', 'password_reset') NOT NULL,
  success TINYINT(1) NOT NULL,
  failure_reason VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_user_id (user_id),
  INDEX idx_ip_address (ip_address),
  INDEX idx_created_at (created_at),
  INDEX idx_attempt_type (attempt_type)
);

-- 4. 创建用户会话表
CREATE TABLE IF NOT EXISTS user_sessions (
  id VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  token VARCHAR(255) NOT NULL,
  refresh_token VARCHAR(255),
  ip_address VARCHAR(45),
  user_agent VARCHAR(255),
  device_info VARCHAR(255),
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_activity TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  revoked TINYINT(1) DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uk_token (token),
  INDEX idx_user_id (user_id),
  INDEX idx_expires_at (expires_at),
  INDEX idx_revoked (revoked)
);

-- 5. 创建密码重置码表
CREATE TABLE IF NOT EXISTS password_reset_codes (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  code VARCHAR(6) NOT NULL,
  phone VARCHAR(20),
  email VARCHAR(100),
  type ENUM('phone', 'email') NOT NULL,
  used TINYINT(1) DEFAULT 0,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_user_id (user_id),
  INDEX idx_code (code),
  INDEX idx_expires_at (expires_at)
);

-- 6. 为用户表添加索引
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE INDEX IF NOT EXISTS idx_users_lock_until ON users(lock_until);

-- 迁移完成记录
SELECT 'Migration 001 completed successfully' AS message;
