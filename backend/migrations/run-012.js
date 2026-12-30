/**
 * 运行 012 迁移 - 智旅问道 AI 旅行助手
 * 表：ai_usage_logs（AI 用量日志，用于每日配额）、travel_preferences（用户旅行偏好）、
 *    travel_plans（AI 生成的攻略/行程保存记录）
 * 幂等，兼容 MySQL 5.7（不支持 ADD COLUMN IF NOT EXISTS）
 * 用法: node backend/migrations/run-012.js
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
    // 1. AI 用量日志（按 user_id + 日期统计当日调用次数，实现每日配额）
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        endpoint VARCHAR(50) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_user_created (user_id, created_at),
        INDEX idx_endpoint (endpoint)
      )
    `);
    console.log('OK: 确保表 ai_usage_logs 存在');

    // 2. 用户旅行偏好（每人一行，upsert）
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS travel_preferences (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        interests TEXT,
        budget_level VARCHAR(20),
        pace VARCHAR(20),
        companions VARCHAR(50),
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uk_user (user_id)
      )
    `);
    console.log('OK: 确保表 travel_preferences 存在');

    // 3. AI 生成的攻略/行程保存记录（payload 为 AI 返回的结构化 JSON 字符串）
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS travel_plans (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        type VARCHAR(10) NOT NULL,
        title VARCHAR(100) NOT NULL,
        destination VARCHAR(100) NOT NULL,
        days INT NOT NULL DEFAULT 1,
        budget VARCHAR(20),
        payload MEDIUMTEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_user (user_id),
        INDEX idx_user_type (user_id, type)
      )
    `);
    console.log('OK: 确保表 travel_plans 存在');

    console.log('\n迁移完成');
  } catch (error) {
    console.error('迁移失败:', error.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
})();