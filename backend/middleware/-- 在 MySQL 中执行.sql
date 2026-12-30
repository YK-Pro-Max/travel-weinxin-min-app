-- 在 MySQL 中执行
ALTER TABLE charity_tasks ADD COLUMN IF NOT EXISTS review_levels INT DEFAULT 2 AFTER status;

CREATE TABLE IF NOT EXISTS operation_logs (
  id INT PRIMARY KEY AUTO_INCREMENT,
  admin_id INT NOT NULL,
  admin_username VARCHAR(50) NOT NULL,
  operation VARCHAR(50) NOT NULL,
  target_type VARCHAR(50) NOT NULL,
  target_id INT NOT NULL,
  target_name VARCHAR(200) DEFAULT '',
  detail JSON,
  ip_address VARCHAR(45) DEFAULT '',
  user_agent VARCHAR(500) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
  INDEX idx_operation (operation),
  INDEX idx_target (target_type, target_id),
  INDEX idx_admin_id (admin_id),
  INDEX idx_created_at (created_at)
);