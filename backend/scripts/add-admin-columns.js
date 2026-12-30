const pool = require('../config/db');

async function addAdminColumns() {
  console.log('[Add Columns] 开始为 admins 表添加缺失字段...');
  
  try {
    const connection = await pool.getConnection();
    
    try {
      await connection.beginTransaction();
      
      const columns = [
        'email VARCHAR(100) DEFAULT NULL AFTER role',
        'phone VARCHAR(20) DEFAULT NULL AFTER email',
        'avatar VARCHAR(255) DEFAULT NULL AFTER phone',
        'status TINYINT DEFAULT 1 AFTER avatar',
        'last_login_at TIMESTAMP NULL AFTER status',
        'last_login_ip VARCHAR(45) DEFAULT NULL AFTER last_login_at'
      ];
      
      for (const col of columns) {
        try {
          await connection.execute(`ALTER TABLE admins ADD COLUMN ${col}`);
          console.log(`[Add Columns] 添加字段: ${col.split(' ')[0]}`);
        } catch (e) {
          if (e.code === 'ER_DUP_FIELDNAME') {
            console.log(`[Add Columns] 字段已存在: ${col.split(' ')[0]}`);
          } else {
            throw e;
          }
        }
      }
      
      await connection.commit();
      console.log('[Add Columns] 字段添加完成！');
      
      const [admins] = await connection.execute('SELECT * FROM admins');
      console.log('[Add Columns] 当前管理员数据:', JSON.stringify(admins[0]));
      
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    
    process.exit(0);
  } catch (error) {
    console.error('[Add Columns] 操作失败:', error.message);
    process.exit(1);
  }
}

addAdminColumns();