/**
 * 运行 010 迁移 - 学生认证申请表新增学信网在线学籍认证报告截图列
 * 幂等，兼容 MySQL 5.7（不支持 ADD COLUMN IF NOT EXISTS）
 * 用法: node backend/migrations/run-010.js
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
    // 1. 确保表存在（全新库直接带新列建表）
    const [tables] = await conn.execute('SHOW TABLES');
    const existingTables = tables.map(t => Object.values(t)[0]);

    if (!existingTables.includes('student_auth_applications')) {
      await conn.execute(`
        CREATE TABLE student_auth_applications (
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
        )
      `);
      console.log('OK: 创建表 student_auth_applications（含 chsi_report_image）');
    } else {
      console.log('SKIP: 表 student_auth_applications 已存在');
    }

    // 2. 幂等补齐 chsi_report_image 列
    const [cols] = await conn.execute(
      "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'student_auth_applications'"
    );
    const colNames = cols.map(c => c.COLUMN_NAME);

    if (colNames.includes('chsi_report_image')) {
      console.log('SKIP: chsi_report_image 已存在');
    } else {
      await conn.execute(
        "ALTER TABLE student_auth_applications ADD COLUMN chsi_report_image VARCHAR(500) NULL AFTER student_card_image"
      );
      console.log('OK: ADD COLUMN chsi_report_image');
    }

    // 3. 验证最终状态
    const [finalCols] = await conn.execute('DESCRIBE student_auth_applications');
    console.log('\n最终 student_auth_applications 列:', finalCols.map(c => c.Field).join(', '));

    console.log('\n迁移完成');
  } catch (error) {
    console.error('迁移失败:', error.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
})();
