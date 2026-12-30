-- 补建缺失的 operation_logs 表（线上库遗漏，2026-09-29）
-- 与 init-db.sql 的差异：去掉 admin_id -> admins(id) 的外键。
-- 原因：学生认证用户端操作（upload_chsi/upload_card/apply）以 users.id 写入 admin_id，
-- 挂 admins 外键会导致 FK 违例（审计行静默丢失）或错误归属；与 login_attempts.user_id 去 FK 同理。
CREATE TABLE IF NOT EXISTS operation_logs (
  id INT PRIMARY KEY AUTO_INCREMENT,
  admin_id INT NOT NULL,
  admin_username VARCHAR(50) NOT NULL,
  operation VARCHAR(50) NOT NULL COMMENT '操作类型: task_create, student_auth_apply 等',
  target_type VARCHAR(50) NOT NULL COMMENT '目标类型: charity_task/student_auth',
  target_id INT NOT NULL COMMENT '目标ID',
  target_name VARCHAR(200) DEFAULT '' COMMENT '目标名称',
  detail JSON COMMENT '操作详情(变更字段及值)',
  ip_address VARCHAR(45) DEFAULT '',
  user_agent VARCHAR(500) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_operation (operation),
  INDEX idx_target (target_type, target_id),
  INDEX idx_admin_id (admin_id),
  INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
