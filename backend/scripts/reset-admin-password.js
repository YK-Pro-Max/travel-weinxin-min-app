const bcrypt = require('bcrypt');
const pool = require('../config/db');

const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'admin123';
const ADMIN_ROLE = 'super_admin';

async function resetAdminPassword() {
  console.log('[Reset Admin] 开始重置管理员密码...');
  
  try {
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, saltRounds);
    console.log('[Reset Admin] 生成密码哈希:', hashedPassword);
    
    const connection = await pool.getConnection();
    
    try {
      await connection.beginTransaction();
      
      const [existing] = await connection.execute(
        'SELECT * FROM admins WHERE username = ?',
        [ADMIN_USERNAME]
      );
      
      if (existing.length > 0) {
        console.log('[Reset Admin] 更新现有管理员账户...');
        await connection.execute(
          'UPDATE admins SET password = ?, role = ? WHERE username = ?',
          [hashedPassword, ADMIN_ROLE, ADMIN_USERNAME]
        );
      } else {
        console.log('[Reset Admin] 创建新管理员账户...');
        await connection.execute(
          'INSERT INTO admins (username, password, role) VALUES (?, ?, ?)',
          [ADMIN_USERNAME, hashedPassword, ADMIN_ROLE]
        );
      }
      
      await connection.commit();
      
      const [updated] = await connection.execute(
        'SELECT id, username, role, created_at FROM admins WHERE username = ?',
        [ADMIN_USERNAME]
      );
      console.log('[Reset Admin] 管理员账户已更新:', JSON.stringify(updated[0]));
      
      const isValid = await bcrypt.compare(ADMIN_PASSWORD, hashedPassword);
      console.log('[Reset Admin] 密码验证:', isValid ? '✓ 验证通过' : '✗ 验证失败');
      
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    
    console.log('[Reset Admin] 操作完成！');
    process.exit(0);
  } catch (error) {
    console.error('[Reset Admin] 操作失败:', error.message);
    process.exit(1);
  }
}

resetAdminPassword();