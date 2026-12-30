/**
 * 运行 011 迁移 - 景点扫码留言功能
 * 表：scenic_spots（景点）、spot_posts（留言）、spot_post_likes（点赞）、
 *    spot_post_comments（评论）、spot_weekly_awards（每周点赞冠军奖励记录）
 * 幂等，兼容 MySQL 5.7（不支持 ADD COLUMN IF NOT EXISTS）
 * 用法: node backend/migrations/run-011.js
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
    // 1. 景点表（每个景点唯一 qr_token，二维码内容为 wecheat:spot:<qr_token>）
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS scenic_spots (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        location VARCHAR(255),
        cover_image VARCHAR(500),
        qr_token VARCHAR(32) NOT NULL,
        status TINYINT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_qr_token (qr_token)
      )
    `);
    console.log('OK: 确保表 scenic_spots 存在');

    // 2. 留言表（数据保存一周，expires_at 到期后由定时任务清理）
    // 注意：MySQL 5.7 且 explicit_defaults_for_timestamp=OFF 时，表中第一个 TIMESTAMP 列
    // 会被隐式加上 DEFAULT/ON UPDATE CURRENT_TIMESTAMP，导致点赞 UPDATE 时 expires_at 被刷新；
    // 因此两列均显式声明 DEFAULT CURRENT_TIMESTAMP 以抑制隐式 ON UPDATE 行为
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS spot_posts (
        id INT PRIMARY KEY AUTO_INCREMENT,
        spot_id INT NOT NULL,
        user_id INT NOT NULL,
        content TEXT,
        images TEXT,
        like_count INT DEFAULT 0,
        comment_count INT DEFAULT 0,
        week_key VARCHAR(16) NOT NULL,
        expires_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_spot_id (spot_id),
        INDEX idx_user_id (user_id),
        INDEX idx_week_key (week_key),
        INDEX idx_expires_at (expires_at),
        FOREIGN KEY (spot_id) REFERENCES scenic_spots(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    console.log('OK: 确保表 spot_posts 存在');

    // 3. 点赞表（同一用户对同一留言仅可点赞一次，week_key 用于周榜统计）
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS spot_post_likes (
        id INT PRIMARY KEY AUTO_INCREMENT,
        post_id INT NOT NULL,
        user_id INT NOT NULL,
        week_key VARCHAR(16) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uk_post_user (post_id, user_id),
        INDEX idx_week_key (week_key),
        FOREIGN KEY (post_id) REFERENCES spot_posts(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    console.log('OK: 确保表 spot_post_likes 存在');

    // 4. 评论表
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS spot_post_comments (
        id INT PRIMARY KEY AUTO_INCREMENT,
        post_id INT NOT NULL,
        user_id INT NOT NULL,
        content VARCHAR(500) NOT NULL,
        week_key VARCHAR(16) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_post_id (post_id),
        INDEX idx_user_id (user_id),
        FOREIGN KEY (post_id) REFERENCES spot_posts(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    console.log('OK: 确保表 spot_post_comments 存在');

    // 5. 每周点赞冠军奖励记录（week_key 唯一，防止重复发奖）
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS spot_weekly_awards (
        id INT PRIMARY KEY AUTO_INCREMENT,
        week_key VARCHAR(16) NOT NULL,
        user_id INT NULL,
        like_count INT DEFAULT 0,
        points_awarded INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uk_week_key (week_key)
      )
    `);
    console.log('OK: 确保表 spot_weekly_awards 存在');

    // 6. 预置示例景点（幂等：按 qr_token 判断）
    const sampleSpots = [
      ['西湖断桥', '白娘子与许仙相会之地，扫码记录你此刻的西湖心事。', '浙江省杭州市西湖区北山街', 'spot_xihuduanqiao'],
      ['外滩', '万国建筑博览群与浦江夜景，留下你的城市印象。', '上海市黄浦区中山东一路', 'spot_bund_shanghai'],
      ['鼓浪屿', '琴声与海风交织的小岛，写下你的旅行心情。', '福建省厦门市思明区鼓浪屿', 'spot_gulangyu']
    ];
    for (const [name, description, location, qrToken] of sampleSpots) {
      const [rows] = await conn.execute(
        'SELECT id FROM scenic_spots WHERE qr_token = ?',
        [qrToken]
      );
      if (rows.length === 0) {
        await conn.execute(
          'INSERT INTO scenic_spots (name, description, location, qr_token) VALUES (?, ?, ?, ?)',
          [name, description, location, qrToken]
        );
        console.log(`OK: 预置示例景点「${name}」(qr_token=${qrToken})`);
      } else {
        console.log(`SKIP: 景点「${name}」已存在`);
      }
    }

    // 6. 修复线上已建表：去掉 expires_at 的隐式 ON UPDATE CURRENT_TIMESTAMP，并修复已损坏数据
    const [tsCols] = await conn.execute(
      `SELECT COLUMN_NAME, EXTRA FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'spot_posts' AND COLUMN_NAME IN ('expires_at','created_at')`
    );
    const expiresAtCol = tsCols.find(c => c.COLUMN_NAME === 'expires_at');
    if (expiresAtCol && expiresAtCol.EXTRA.includes('on update CURRENT_TIMESTAMP')) {
      await conn.execute(
        "ALTER TABLE spot_posts MODIFY expires_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP"
      );
      await conn.execute(
        'UPDATE spot_posts SET expires_at = DATE_ADD(created_at, INTERVAL 7 DAY)'
      );
      console.log('OK: 已移除 expires_at 的隐式 ON UPDATE 并修复存量数据（+7天）');
    } else {
      console.log('SKIP: expires_at 无隐式 ON UPDATE，无需修复');
    }

    console.log('\n迁移完成');
  } catch (error) {
    console.error('迁移失败:', error.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
})();
