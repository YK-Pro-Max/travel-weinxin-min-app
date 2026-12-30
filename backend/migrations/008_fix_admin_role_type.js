const pool = require('../config/db');

async function runMigration() {
  console.log('[Migration 008] 开始修复管理员角色类型...');
  
  try {
    const connection = await pool.getConnection();
    
    try {
      await connection.beginTransaction();
      
      console.log('[Migration 008] 修改 admins 表的 role 字段类型...');
      await connection.execute(`
        ALTER TABLE admins 
        MODIFY COLUMN role VARCHAR(20) NOT NULL DEFAULT 'admin'
      `);
      
      console.log('[Migration 008] 更新现有管理员角色数据...');
      await connection.execute(`
        UPDATE admins 
        SET role = CASE 
          WHEN role = '1' THEN 'super_admin'
          WHEN role = '0' THEN 'admin'
          ELSE role 
        END
      `);
      
      await connection.commit();
      console.log('[Migration 008] 迁移完成！');
      
      const [admins] = await connection.execute('SELECT id, username, role FROM admins');
      console.log('[Migration 008] 当前管理员数据:', JSON.stringify(admins));
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    
    process.exit(0);
  } catch (error) {
    console.error('[Migration 008] 迁移失败:', error.message);
    process.exit(1);
  }
}

runMigration();