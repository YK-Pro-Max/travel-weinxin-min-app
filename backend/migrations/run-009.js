const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

async function runMigration() {
  const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'wecheat',
    port: parseInt(process.env.DB_PORT || '3306'),
    charset: 'utf8mb4'
  });

  try {
    console.log('⏳ 正在执行数据库迁移 009_student_auth.sql...');
    
    const connection = await pool.getConnection();
    try {
      await connection.query(`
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
      console.log('  ✓ CREATE TABLE student_auth_applications');

      await connection.query(`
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
        )
      `);
      console.log('  ✓ CREATE TABLE student_auth_audit_records');

      const [cols] = await connection.query(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'"
      );
      const colNames = cols.map(c => c.COLUMN_NAME);

      if (!colNames.includes('is_student_authenticated')) {
        await connection.query('ALTER TABLE users ADD COLUMN is_student_authenticated TINYINT(1) DEFAULT 0');
        console.log('  ✓ ADD COLUMN is_student_authenticated');
      } else {
        console.log('  ⏭  COLUMN is_student_authenticated already exists');
      }

      if (!colNames.includes('student_auth_updated_at')) {
        await connection.query('ALTER TABLE users ADD COLUMN student_auth_updated_at TIMESTAMP NULL');
        console.log('  ✓ ADD COLUMN student_auth_updated_at');
      } else {
        console.log('  ⏭  COLUMN student_auth_updated_at already exists');
      }

      const [indexes] = await connection.query(
        "SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'idx_users_is_student_authenticated'"
      );
      if (indexes.length === 0) {
        await connection.query('CREATE INDEX idx_users_is_student_authenticated ON users(is_student_authenticated)');
        console.log('  ✓ CREATE INDEX idx_users_is_student_authenticated');
      } else {
        console.log('  ⏭  INDEX idx_users_is_student_authenticated already exists');
      }

    } finally {
      connection.release();
    }

    console.log('\n✅ 数据库迁移 009_student_auth.sql 执行完成！');
    process.exit(0);
  } catch (error) {
    console.error('\n❌ 迁移失败:', error.message);
    console.error('详细信息:', error);
    process.exit(1);
  }
}

runMigration();