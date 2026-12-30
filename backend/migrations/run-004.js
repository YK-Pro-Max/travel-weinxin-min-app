require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const mysql = require('mysql2/promise');

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'wecheat',
    charset: 'utf8mb4'
  });

  console.log('数据库连接成功');

  const [cols] = await conn.execute('DESCRIBE charity_tasks');
  const existingCols = cols.map(c => c.Field);
  console.log('现有 charity_tasks 列:', existingCols.join(', '));

  const columnsToAdd = [
    { name: 'subtitle', sql: 'ADD COLUMN subtitle VARCHAR(100) DEFAULT ""' },
    { name: 'location', sql: 'ADD COLUMN location VARCHAR(200) DEFAULT ""' },
    { name: 'color', sql: 'ADD COLUMN color VARCHAR(20) DEFAULT "#4CAF50"' },
    { name: 'tag', sql: 'ADD COLUMN tag VARCHAR(20) DEFAULT ""' },
    { name: 'tag_color', sql: 'ADD COLUMN tag_color VARCHAR(20) DEFAULT "#FF6B6B"' },
    { name: 'start_time', sql: 'ADD COLUMN start_time TIMESTAMP NULL' },
    { name: 'end_time', sql: 'ADD COLUMN end_time TIMESTAMP NULL' },
    { name: 'rewards_desc', sql: 'ADD COLUMN rewards_desc VARCHAR(200) DEFAULT ""' },
    { name: 'max_participants', sql: 'ADD COLUMN max_participants INT DEFAULT 200' },
    { name: 'current_participants', sql: 'ADD COLUMN current_participants INT DEFAULT 0' },
    { name: 'review_levels', sql: 'ADD COLUMN review_levels INT DEFAULT 2' }
  ];

  for (const col of columnsToAdd) {
    if (existingCols.includes(col.name)) {
      console.log(`SKIP: ${col.name} 已存在`);
      continue;
    }
    try {
      await conn.execute(`ALTER TABLE charity_tasks ${col.sql}`);
      console.log(`OK: 添加列 ${col.name}`);
    } catch (e) {
      console.error(`ERR: 添加列 ${col.name} -> ${e.message}`);
    }
  }

  const [finalCols] = await conn.execute('DESCRIBE charity_tasks');
  console.log('\n最终 charity_tasks 列:', finalCols.map(c => c.Field).join(', '));

  await conn.end();
  console.log('\n迁移完成');
  process.exit(0);
})();