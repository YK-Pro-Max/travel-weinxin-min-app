-- 创建数据库
CREATE DATABASE IF NOT EXISTS wecheat DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 使用数据库
USE wecheat;

-- 创建用户表
CREATE TABLE IF NOT EXISTS users (
  id INT PRIMARY KEY AUTO_INCREMENT,
  phone VARCHAR(20) UNIQUE,
  username VARCHAR(50) UNIQUE,
  password VARCHAR(255),
  nickname VARCHAR(50) NOT NULL,
  avatar VARCHAR(255),
  gender TINYINT,
  mbti VARCHAR(10),
  university VARCHAR(100),
  points INT DEFAULT 0,
  failed_login_attempts INT DEFAULT 0,
  lock_until TIMESTAMP NULL,
  last_login_at TIMESTAMP NULL,
  last_login_ip VARCHAR(45),
  last_login_device VARCHAR(255),
  last_login_ua VARCHAR(255),
  status TINYINT DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 创建商品表
CREATE TABLE IF NOT EXISTS products (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  price DECIMAL(10,2) NOT NULL,
  stock INT NOT NULL DEFAULT 0,
  image VARCHAR(255),
  category VARCHAR(50),
  status TINYINT DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 创建购物车表
CREATE TABLE IF NOT EXISTS cart_items (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  UNIQUE KEY (user_id, product_id)
);

-- 创建订单表
CREATE TABLE IF NOT EXISTS orders (
  id VARCHAR(32) PRIMARY KEY,
  user_id INT NOT NULL,
  total_price DECIMAL(10,2) NOT NULL,
  status TINYINT DEFAULT 0,
  payment_method VARCHAR(20),
  address VARCHAR(255),
  phone VARCHAR(20),
  receiver VARCHAR(50),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 创建订单商品表
CREATE TABLE IF NOT EXISTS order_items (
  id INT PRIMARY KEY AUTO_INCREMENT,
  order_id VARCHAR(32) NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

-- 创建团队表
CREATE TABLE IF NOT EXISTS teams (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  creator_id INT NOT NULL,
  max_members INT NOT NULL,
  current_members INT DEFAULT 1,
  status TINYINT DEFAULT 1,
  university VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 创建团队成员表
CREATE TABLE IF NOT EXISTS team_members (
  id INT PRIMARY KEY AUTO_INCREMENT,
  team_id INT NOT NULL,
  user_id INT NOT NULL,
  role TINYINT DEFAULT 0,
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY (team_id, user_id)
);

-- 创建积分记录表
CREATE TABLE IF NOT EXISTS points_records (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  type TINYINT NOT NULL,
  points INT NOT NULL,
  reason VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 创建内容表
CREATE TABLE IF NOT EXISTS contents (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  type VARCHAR(20) NOT NULL,
  title VARCHAR(100) NOT NULL,
  content TEXT,
  status TINYINT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 创建管理员表
CREATE TABLE IF NOT EXISTS admins (
  id INT PRIMARY KEY AUTO_INCREMENT,
  username VARCHAR(50) UNIQUE NOT NULL,
  password VARCHAR(255) NOT NULL,
  role TINYINT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 创建会员等级表
CREATE TABLE IF NOT EXISTS member_levels (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(50) NOT NULL,
  level INT NOT NULL,
  icon VARCHAR(255),
  min_spend DECIMAL(10,2) DEFAULT 0,
  min_orders INT DEFAULT 0,
  min_invites INT DEFAULT 0,
  min_tasks INT DEFAULT 0,
  validity_days INT DEFAULT 0,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 创建用户会员信息表
CREATE TABLE IF NOT EXISTS user_membership (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  current_level_id INT NOT NULL,
  total_spend DECIMAL(10,2) DEFAULT 0,
  total_orders INT DEFAULT 0,
  total_invites INT DEFAULT 0,
  total_tasks INT DEFAULT 0,
  level_expire_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (current_level_id) REFERENCES member_levels(id) ON DELETE CASCADE
);

-- 创建会员等级历史表
CREATE TABLE IF NOT EXISTS user_membership_history (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  level_id INT NOT NULL,
  start_at TIMESTAMP NOT NULL,
  end_at TIMESTAMP NULL,
  reason VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (level_id) REFERENCES member_levels(id) ON DELETE CASCADE
);

-- 创建权益表
CREATE TABLE IF NOT EXISTS benefits (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  description TEXT NOT NULL,
  type VARCHAR(50) NOT NULL,
  icon VARCHAR(50) NOT NULL,
  value VARCHAR(100) NOT NULL,
  usage_condition TEXT,
  max_usage INT DEFAULT 1,
  validity_days INT DEFAULT 0,
  is_active TINYINT DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 创建会员等级权益表
CREATE TABLE IF NOT EXISTS level_benefits (
  id INT PRIMARY KEY AUTO_INCREMENT,
  level_id INT NOT NULL,
  benefit_id INT NOT NULL,
  min_level INT NOT NULL,
  max_level INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (level_id) REFERENCES member_levels(id) ON DELETE CASCADE,
  FOREIGN KEY (benefit_id) REFERENCES benefits(id) ON DELETE CASCADE
);

-- 创建用户权益领取表
CREATE TABLE IF NOT EXISTS user_benefits (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  benefit_id INT NOT NULL,
  status ENUM('available', 'used', 'expired') DEFAULT 'available',
  claimed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  used_at TIMESTAMP NULL,
  expired_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (benefit_id) REFERENCES benefits(id) ON DELETE CASCADE
);

-- 创建任务表
CREATE TABLE IF NOT EXISTS tasks (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  description TEXT NOT NULL,
  points INT NOT NULL,
  type VARCHAR(50) NOT NULL,
  icon VARCHAR(50) NOT NULL,
  max_completions INT DEFAULT 1,
  is_active TINYINT DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 创建用户任务完成表
CREATE TABLE IF NOT EXISTS user_task_completions (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  task_id INT NOT NULL,
  completed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  UNIQUE KEY (user_id, task_id)
);

-- 创建公益任务表
CREATE TABLE IF NOT EXISTS charity_tasks (
  id INT PRIMARY KEY AUTO_INCREMENT,
  title VARCHAR(100) NOT NULL,
  subtitle VARCHAR(100) DEFAULT '' AFTER title,
  description TEXT NOT NULL,
  requirements TEXT NOT NULL,
  location VARCHAR(200) DEFAULT '' AFTER requirements,
  reward INT NOT NULL,
  icon VARCHAR(50) NOT NULL,
  color VARCHAR(20) DEFAULT '#4CAF50' AFTER icon,
  tag VARCHAR(20) DEFAULT '' AFTER color,
  tag_color VARCHAR(20) DEFAULT '#FF6B6B' AFTER tag,
  max_completions INT DEFAULT 1,
  start_time TIMESTAMP NULL AFTER max_completions,
  end_time TIMESTAMP NULL AFTER start_time,
  status TINYINT DEFAULT 1,
  rewards_desc VARCHAR(200) DEFAULT '' AFTER status,
  max_participants INT DEFAULT 200 AFTER rewards_desc,
  current_participants INT DEFAULT 0 AFTER max_participants,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 创建公益任务提交表
CREATE TABLE IF NOT EXISTS charity_task_submissions (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  task_id INT NOT NULL,
  status TINYINT DEFAULT 1, -- 0-已参与, 1-待审核, 2-审核中, 3-已通过, 4-已拒绝
  current_review_level INT DEFAULT 1,
  total_review_levels INT DEFAULT 2,
  images JSON NOT NULL,
  submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMP NULL,
  rejection_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES charity_tasks(id) ON DELETE CASCADE
);

-- 创建公益任务审核表
CREATE TABLE IF NOT EXISTS charity_task_reviews (
  id INT PRIMARY KEY AUTO_INCREMENT,
  submission_id INT NOT NULL,
  admin_id INT NOT NULL,
  status TINYINT NOT NULL, -- 2-已通过, 3-已拒绝
  comment TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (submission_id) REFERENCES charity_task_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
);

-- 创建消息表
CREATE TABLE IF NOT EXISTS messages (
  id INT PRIMARY KEY AUTO_INCREMENT,
  sender_id INT NOT NULL,
  receiver_id INT NOT NULL,
  content TEXT NOT NULL,
  type VARCHAR(20) DEFAULT 'text',
  status ENUM('pending', 'sent', 'delivered', 'read') DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 创建消息会话表
CREATE TABLE IF NOT EXISTS conversations (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user1_id INT NOT NULL,
  user2_id INT NOT NULL,
  last_message TEXT,
  last_message_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user1_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (user2_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY (user1_id, user2_id)
);

-- 创建索引
CREATE INDEX idx_products_category ON products(category);
CREATE INDEX idx_products_status ON products(status);
CREATE INDEX idx_orders_user_id ON orders(user_id);
CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_orders_created_at ON orders(created_at);
CREATE INDEX idx_order_items_order_id ON order_items(order_id);
CREATE INDEX idx_order_items_product_id ON order_items(product_id);
CREATE INDEX idx_teams_creator_id ON teams(creator_id);
CREATE INDEX idx_teams_status ON teams(status);
CREATE INDEX idx_teams_university ON teams(university);
CREATE INDEX idx_team_members_team_id ON team_members(team_id);
CREATE INDEX idx_team_members_user_id ON team_members(user_id);
CREATE INDEX idx_points_records_user_id ON points_records(user_id);
CREATE INDEX idx_points_records_created_at ON points_records(created_at);
CREATE INDEX idx_contents_user_id ON contents(user_id);
CREATE INDEX idx_contents_status ON contents(status);
CREATE INDEX idx_contents_created_at ON contents(created_at);
CREATE INDEX idx_user_membership_user_id ON user_membership(user_id);
CREATE INDEX idx_user_membership_history_user_id ON user_membership_history(user_id);
CREATE INDEX idx_level_benefits_level_id ON level_benefits(level_id);
CREATE INDEX idx_level_benefits_benefit_id ON level_benefits(benefit_id);
CREATE INDEX idx_user_benefits_user_id ON user_benefits(user_id);
CREATE INDEX idx_user_benefits_benefit_id ON user_benefits(benefit_id);
CREATE INDEX idx_user_benefits_status ON user_benefits(status);
CREATE INDEX idx_tasks_type ON tasks(type);
CREATE INDEX idx_tasks_is_active ON tasks(is_active);
CREATE INDEX idx_user_task_completions_user_id ON user_task_completions(user_id);
CREATE INDEX idx_user_task_completions_task_id ON user_task_completions(task_id);

-- 为公益任务相关表创建索引
CREATE INDEX idx_charity_tasks_status ON charity_tasks(status);
CREATE INDEX idx_charity_task_submissions_user_id ON charity_task_submissions(user_id);
CREATE INDEX idx_charity_task_submissions_task_id ON charity_task_submissions(task_id);
CREATE INDEX idx_charity_task_submissions_status ON charity_task_submissions(status);
CREATE INDEX idx_charity_task_reviews_submission_id ON charity_task_reviews(submission_id);
CREATE INDEX idx_charity_task_reviews_admin_id ON charity_task_reviews(admin_id);

-- 插入默认管理员
INSERT IGNORE INTO admins (username, password, role) 
VALUES ('admin', '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW', 1);


-- 插入会员等级数据
INSERT IGNORE INTO member_levels (name, level, icon, min_spend, min_orders, min_invites, min_tasks, validity_days, description) VALUES
('普通会员', 1, '', 0, 0, 0, 0, 0, '基础会员等级，享受基本权益'),
('银卡会员', 2, '', 500, 5, 2, 3, 365, '消费满500元或完成5个订单，享受银卡会员权益'),
('金卡会员', 3, '', 2000, 15, 5, 10, 365, '消费满2000元或完成15个订单，享受金卡会员权益');

-- 插入权益数据
INSERT IGNORE INTO benefits (name, description, type, icon, value, usage_condition, max_usage, validity_days) VALUES
-- 基础权益（全等级通用）
('积分累计', '消费可获得积分，消费1元累计1积分', 'points', '💰', '1:1', '所有消费', 9999, 0),
('订单优先处理', '会员订单在高峰期优先安排出票/确认', 'service', '⚡', '优先处理', '所有订单', 9999, 0),
('专属客服', '会员可接入人工客服绿色通道，缩短等待时间', 'service', '💬', '绿色通道', '所有会员', 9999, 0),
-- 普通会员权益
('生日月积分翻倍', '生日月消费可获得双倍积分', 'points', '🎂', '2倍积分', '生日月消费', 1, 30),
('免费取消', '每月可免费取消1次低客单价订单', 'service', '❌', '1次/月', '客单价低于200元的订单', 1, 30),
-- 银卡会员权益
('预订立减', '预订产品满300元减30元', 'discount', '💵', '满300减30', '消费满300元', 1, 30),
('景区快速通道', '每月可使用1次景区快速通道', 'service', '🎫', '1次/月', '指定景区', 1, 30),
('酒店延迟退房', '酒店可延迟2小时退房', 'service', '🏨', '2小时', '所有合作酒店', 1, 30),
-- 金卡会员权益
('专属折扣', '所有产品享受9折优惠', 'discount', '🔖', '9折', '所有产品', 9999, 0),
('免费升级酒店房型', '入住酒店可免费升级房型', 'service', '🏠', '免费升级', '所有合作酒店', 1, 30),
('机场/高铁站接送', '每年可享受2次机场/高铁站接送服务', 'service', '🚗', '2次/年', '指定城市', 2, 365);

-- 插入会员等级权益关联
INSERT IGNORE INTO level_benefits (level_id, benefit_id, min_level, max_level) VALUES
-- 基础权益（全等级通用）
(1, 1, 1, NULL),
(1, 2, 1, NULL),
(1, 3, 1, NULL),
-- 普通会员权益
(1, 4, 1, 1),
(1, 5, 1, 1),
-- 银卡会员权益
(2, 6, 2, 2),
(2, 7, 2, 2),
(2, 8, 2, 2),
-- 金卡会员权益
(3, 9, 3, 3),
(3, 10, 3, 3),
(3, 11, 3, 3);


-- 插入任务数据
INSERT IGNORE INTO tasks (name, description, points, type, icon, max_completions) VALUES
-- 日常任务
('每日签到', '每天签到获取积分', 10, 'daily', '📅', 9999),
('完善出行偏好', '完善个人出行偏好信息', 50, 'profile', '🎯', 1),
('首次消费', '完成首次消费', 100, 'consumption', '🛒', 1),
-- 社交任务
('邀请好友注册', '邀请好友注册并完成认证', 20, 'invite', '👥', 9999),
('邀请好友消费', '邀请好友完成首次消费', 50, 'invite', '🎁', 9999),
('评价订单', '评价已完成的订单', 15, 'review', '⭐', 9999),
('分享产品', '分享产品到社交平台', 10, 'share', '📤', 9999),
-- 节日任务
('国庆活动', '国庆期间消费双倍积分', 0, 'holiday', '🇨🇳', 9999),
('春节活动', '春节期间消费双倍积分', 0, 'holiday', '🧧', 9999);


-- 插入示例公益任务
INSERT IGNORE INTO charity_tasks (title, description, requirements, reward, icon, max_completions) VALUES
('山野净行', '户外徒步 + 环保行动 - 结伴户外徒步，捡拾沿途垃圾，实拍环境对比打卡，守护自然环境', '① 结伴参与户外徒步活动，建议2-5人同行\n② 沿途捡拾垃圾并分类处理（可回收/不可回收）\n③ 拍摄清理前与清理后的环境对比照片（至少2组）\n④ 上传对比图至平台完成打卡', 80, '🏔️', 1),
('乡村助农探店', '下乡出游 + 公益宣传 - 下乡出游实拍农家特产，发布图文免费帮农户宣传', '① 前往乡村探访当地农户或农业合作社\n② 实拍农家特产（水果、蔬菜、手工艺品等）\n③ 在平台发布图文探店内容，标注产地与农户信息\n④ 内容需真实原创，不得搬运他人素材', 60, '🌾', 1),
('冷门文旅拾遗', '城市探索 + 攻略编撰 - 打卡城市小众古迹，编撰游玩攻略，充实平台便民指南', '① 探访城市中的小众古迹或冷门文化景点\n② 拍摄景点实景照片（至少5张，含全景和细节）\n③ 编撰详细的游玩攻略（含交通路线、历史背景、看点推荐）\n④ 攻略需原创，图文并茂发布至平台便民指南', 70, '🏛️', 1),
('非遗随手记', '老街寻访 + 手艺记录 - 老街寻访非遗匠人，记录传统手艺，留存本土人文资料', '① 前往老街/古镇寻访非遗传承人或传统手工艺人\n② 拍摄手艺制作过程（图片或短视频均可，需经匠人同意）\n③ 记录手艺历史渊源、工艺流程和匠人故事\n④ 整理成图文/视频内容发布至平台', 90, '🎭', 1),
('旅途图书漂流', '爱心捐书 + 乡村助学 - 出游携带闲置书籍，去往乡村书屋捐书，完成爱心助学', '① 整理家中闲置的适合中小学生阅读的课外图书\n② 出行时携带书籍前往乡村书屋/乡村小学\n③ 捐赠至少3本八成新以上的正版图书\n④ 拍摄捐赠现场照片（含书籍与书屋/学校合影）上传确认', 50, '📖', 1);

-- 创建登录审计表
CREATE TABLE IF NOT EXISTS login_attempts (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT,
  username VARCHAR(50),
  ip_address VARCHAR(45) NOT NULL,
  user_agent VARCHAR(255),
  attempt_type ENUM('login', 'register', 'password_reset', 'wechat_login', 'phone_login', 'send_sms_code') NOT NULL,
  success TINYINT(1) NOT NULL,
  failure_reason VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_user_id (user_id),
  INDEX idx_ip_address (ip_address),
  INDEX idx_created_at (created_at),
  INDEX idx_attempt_type (attempt_type)
);

-- 创建用户会话表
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

-- 创建密码重置码表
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

-- 为用户表添加索引
CREATE INDEX idx_users_username ON users(username);
CREATE INDEX idx_users_phone ON users(phone);
CREATE INDEX idx_users_status ON users(status);
CREATE INDEX idx_users_lock_until ON users(lock_until);

-- 为 charity_tasks 表添加审核级别字段（如果不存在）
ALTER TABLE charity_tasks
  ADD COLUMN IF NOT EXISTS review_levels INT DEFAULT 2 AFTER status;

-- 创建操作日志表
CREATE TABLE IF NOT EXISTS operation_logs (
  id INT PRIMARY KEY AUTO_INCREMENT,
  admin_id INT NOT NULL,
  admin_username VARCHAR(50) NOT NULL,
  operation VARCHAR(50) NOT NULL COMMENT '操作类型: task_create, task_edit, task_enable, task_disable',
  target_type VARCHAR(50) NOT NULL COMMENT '目标类型: charity_task',
  target_id INT NOT NULL COMMENT '目标ID',
  target_name VARCHAR(200) DEFAULT '' COMMENT '目标名称',
  detail JSON COMMENT '操作详情(变更字段及值)',
  ip_address VARCHAR(45) DEFAULT '',
  user_agent VARCHAR(500) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
  INDEX idx_operation (operation),
  INDEX idx_target (target_type, target_id),
  INDEX idx_admin_id (admin_id),
  INDEX idx_created_at (created_at)
);
