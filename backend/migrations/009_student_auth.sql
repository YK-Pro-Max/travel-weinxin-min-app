-- ============================================================
-- 009_student_auth.sql
-- 学生认证系统：人工审核机制
-- 创建学生认证申请表和审核记录表
-- ============================================================

-- 1. 创建学生认证申请表
CREATE TABLE IF NOT EXISTS student_auth_applications (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  real_name VARCHAR(50) NOT NULL,
  student_id VARCHAR(50) NOT NULL,
  university VARCHAR(100) NOT NULL,
  department VARCHAR(100) NOT NULL,
  enrollment_year YEAR NOT NULL,
  major VARCHAR(100),
  phone VARCHAR(20),
  student_card_image VARCHAR(500) NOT NULL,
  chsi_report_image VARCHAR(500),
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  reject_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_user_id (user_id),
  INDEX idx_status (status),
  INDEX idx_created_at (created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 2. 创建审核记录表
CREATE TABLE IF NOT EXISTS student_auth_audit_records (
  id INT PRIMARY KEY AUTO_INCREMENT,
  application_id INT NOT NULL,
  admin_id INT NOT NULL,
  action ENUM('approve', 'reject') NOT NULL,
  reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_application_id (application_id),
  INDEX idx_admin_id (admin_id),
  INDEX idx_created_at (created_at),
  FOREIGN KEY (application_id) REFERENCES student_auth_applications(id) ON DELETE CASCADE,
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
);

-- 3. 为users表添加学生认证相关字段
-- 使用过程式方式添加列，兼容MySQL 5.7
DELIMITER $$
CREATE PROCEDURE IF NOT EXISTS add_student_auth_columns()
BEGIN
  DECLARE col_exists INT DEFAULT 0;
  SELECT COUNT(*) INTO col_exists FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_student_authenticated';
  IF col_exists = 0 THEN
    ALTER TABLE users ADD COLUMN is_student_authenticated TINYINT(1) DEFAULT 0;
  END IF;
  
  SELECT COUNT(*) INTO col_exists FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'student_auth_updated_at';
  IF col_exists = 0 THEN
    ALTER TABLE users ADD COLUMN student_auth_updated_at TIMESTAMP NULL;
  END IF;
END$$
DELIMITER ;

CALL add_student_auth_columns();
DROP PROCEDURE IF EXISTS add_student_auth_columns;

-- 4. 创建索引
CREATE INDEX IF NOT EXISTS idx_users_is_student_authenticated ON users(is_student_authenticated);