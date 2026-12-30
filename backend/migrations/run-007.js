/**
 * 运行 007 迁移 - 安全添加缺失列和表
 * 用法: node backend/migrations/run-007.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const mysql = require('mysql2/promise');

const MIGRATIONS = {
  // users 表缺失列
  columns: [
    'ADD COLUMN username VARCHAR(50) UNIQUE',
    'ADD COLUMN email VARCHAR(100) UNIQUE',
    'ADD COLUMN password VARCHAR(255)',
    'ADD COLUMN email_verified TINYINT(1) DEFAULT 0',
    'ADD COLUMN activation_token VARCHAR(128)',
    'ADD COLUMN activation_expires TIMESTAMP NULL',
    'ADD COLUMN password_reset_token VARCHAR(128)',
    'ADD COLUMN password_reset_expires TIMESTAMP NULL',
    // 登录流程所需列（来自迁移 001/002/003，MySQL 5.7 不支持 IF NOT EXISTS，在此幂等补齐）
    'ADD COLUMN failed_login_attempts INT DEFAULT 0',
    'ADD COLUMN lock_until TIMESTAMP NULL',
    'ADD COLUMN last_login_at DATETIME DEFAULT NULL',
    'ADD COLUMN last_login_ip VARCHAR(45)',
    'ADD COLUMN last_login_device VARCHAR(255)',
    'ADD COLUMN last_login_ua VARCHAR(255)',
  ],
  // 需要创建的表
  tables: [
    `CREATE TABLE IF NOT EXISTS email_codes (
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
    )`,
    `CREATE TABLE IF NOT EXISTS login_attempts (
      id INT PRIMARY KEY AUTO_INCREMENT,
      user_id INT,
      username VARCHAR(100),
      email VARCHAR(100),
      ip_address VARCHAR(45),
      user_agent VARCHAR(255),
      attempt_type VARCHAR(50) NOT NULL,
      success TINYINT(1) DEFAULT 0,
      failure_reason VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user_id (user_id),
      INDEX idx_created_at (created_at),
      INDEX idx_attempt_type (attempt_type)
    )`,
    `CREATE TABLE IF NOT EXISTS user_sessions (
      id VARCHAR(64) PRIMARY KEY,
      user_id INT NOT NULL,
      token VARCHAR(512) NOT NULL,
      refresh_token VARCHAR(512) NOT NULL,
      ip_address VARCHAR(45),
      user_agent VARCHAR(255),
      device_info VARCHAR(255),
      revoked TINYINT(1) DEFAULT 0,
      last_activity TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_token (token(255)),
      INDEX idx_user_id (user_id),
      INDEX idx_expires_at (expires_at)
    )`
  ]
};

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'wecheat',
    charset: 'utf8mb4'
  });

  console.log('数据库连接成功');

  // 获取现有列
  const [cols] = await conn.execute('DESCRIBE users');
  const existingCols = cols.map(c => c.Field);
  console.log('现有 users 列:', existingCols.join(', '));

  // 添加缺失列
  for (const addSql of MIGRATIONS.columns) {
    const colMatch = addSql.match(/ADD\s+COLUMN\s+(\w+)/i);
    if (!colMatch) continue;
    const colName = colMatch[1];
    if (existingCols.includes(colName)) {
      console.log(`SKIP: ${colName} 已存在`);
      continue;
    }
    try {
      await conn.execute(`ALTER TABLE users ${addSql}`);
      console.log(`OK: ${addSql}`);
    } catch (e) {
      console.error(`ERR: ${addSql} -> ${e.message}`);
    }
  }

  // 创建缺失表
  const [tables] = await conn.execute('SHOW TABLES');
  const existingTables = tables.map(t => Object.values(t)[0]);

  for (const createSql of MIGRATIONS.tables) {
    const tableMatch = createSql.match(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+(\w+)/i);
    if (!tableMatch) continue;
    const tableName = tableMatch[1];
    if (existingTables.includes(tableName)) {
      console.log(`SKIP: 表 ${tableName} 已存在`);
      continue;
    }
    try {
      await conn.execute(createSql);
      console.log(`OK: 创建表 ${tableName}`);
    } catch (e) {
      console.error(`ERR: 创建表 ${tableName} -> ${e.message}`);
    }
  }

  // 验证最终状态
  const [finalCols] = await conn.execute('DESCRIBE users');
  console.log('\n最终 users 列:', finalCols.map(c => c.Field).join(', '));

  const [finalTables] = await conn.execute('SHOW TABLES');
  console.log('最终表列表:', finalTables.map(t => Object.values(t)[0]).join(', '));

  await conn.end();
  console.log('\n迁移完成');
  process.exit(0);
})();