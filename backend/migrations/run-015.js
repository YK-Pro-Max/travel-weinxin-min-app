/**
 * 运行 015 迁移 - 我的消息中心（组队申请/结果/系统通知）
 *
 * 1. 新建 user_messages 表：以接收者为中心的互动消息模型，
 *    与现有 conversations/messages（1v1 私信会话）相互独立
 *    - type: team_apply(组队申请) / team_apply_result(申请结果) / system(系统通知)
 *    - direction: 0=收到的消息（带接受/拒绝按钮） 1=发出的消息（显示处理状态）
 *    - action_status: none/pending/accepted/rejected（组队申请处理状态）
 * 2. 预写入一条系统欢迎消息（幂等）
 *
 * 注意：
 * - 幂等，兼容 MySQL 5.7（不支持 ADD COLUMN IF NOT EXISTS）
 * - created_at 显式 DEFAULT CURRENT_TIMESTAMP，抑制 5.7 第一列 TIMESTAMP
 *   的隐式 ON UPDATE CURRENT_TIMESTAMP 行为
 * - 不建外键（peer_id 发起方可能被删除，参照 login_attempts 无外键惯例）
 * 用法: node backend/migrations/run-015.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const mysql = require('mysql2/promise');

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'wecheat',
    port: parseInt(process.env.DB_PORT || '3306'),
    charset: 'utf8mb4'
  });

  console.log('数据库连接成功');

  try {
    // ========== 1. 新建 user_messages 表（幂等） ==========
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS user_messages (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL COMMENT '接收者用户id（消息归属人）',
        peer_id INT DEFAULT NULL COMMENT '对方用户id（申请消息=申请人，结果消息=处理人，系统消息=NULL）',
        peer_name VARCHAR(100) DEFAULT '' COMMENT '对方昵称快照',
        peer_avatar VARCHAR(500) DEFAULT '' COMMENT '对方头像快照',
        direction TINYINT DEFAULT 0 COMMENT '0=收到 1=发出',
        type ENUM('team_apply','team_apply_result','system') NOT NULL DEFAULT 'system',
        title VARCHAR(100) DEFAULT '' COMMENT '消息标题',
        content VARCHAR(500) NOT NULL COMMENT '消息内容摘要',
        payload TEXT COMMENT 'JSON扩展数据（队伍/申请上下文）',
        action_status ENUM('none','pending','accepted','rejected') NOT NULL DEFAULT 'none',
        is_read TINYINT NOT NULL DEFAULT 0 COMMENT '0=未读 1=已读',
        read_at DATETIME NULL DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_user_read (user_id, is_read),
        INDEX idx_user_id_id (user_id, id),
        INDEX idx_type (type)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户互动消息中心'
    `);
    console.log('OK: 表 user_messages 已就绪');

    // ========== 2. 预写系统欢迎消息（幂等：按 title 判断） ==========
    const [rows] = await conn.execute(
      "SELECT COUNT(*) AS c FROM user_messages WHERE type = 'system' AND title = '欢迎来到智旅先锋'"
    );
    if (rows[0].c === 0) {
      await conn.execute(
        `INSERT INTO user_messages (user_id, peer_id, peer_name, peer_avatar, direction, type, title, content, payload, action_status, is_read)
         VALUES (1, NULL, '智旅先锋', '', 0, 'system', '欢迎来到智旅先锋',
                 '欢迎使用消息中心！在这里你可以收到组队申请、申请结果和系统通知。', '{}', 'none', 0)`
      );
      console.log('OK: 预写系统欢迎消息');
    } else {
      console.log('SKIP: 系统欢迎消息已存在');
    }

    console.log('\n迁移完成');
  } catch (error) {
    console.error('迁移失败:', error.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
})();
