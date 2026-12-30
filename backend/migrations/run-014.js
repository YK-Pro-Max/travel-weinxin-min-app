/**
 * 运行 014 迁移 - 公益任务模块重构（对齐工艺任务架构）并移除工艺任务模块
 *
 * 1. 重建公益三表为与工艺模块完全一致的数据结构：
 *    - charity_tasks / charity_task_submissions / charity_task_reviews
 *    - 提交状态语义: 0-已参与, 1-审核中, 2-已通过(积分已发放), 3-已驳回(可重新提交)
 * 2. 删除工艺任务三表：craft_task_reviews / craft_task_submissions / craft_tasks
 *
 * 注意：
 * - 执行前已通过 mysqldump 备份（backup/craft-removal-20260927/db-charity-craft-tables.sql）
 * - 公益三表在 2026-09-27 线上均为 0 行，故采用 DROP + CREATE 重建；
 *   迁移内置空表校验，若存在数据会中止以保护数据
 * - 幂等，兼容 MySQL 5.7（不支持 ADD COLUMN IF NOT EXISTS）
 * 用法: node backend/migrations/run-014.js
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
    // ========== 0. 安全校验：公益三表必须为空才允许 DROP 重建 ==========
    for (const t of ['charity_tasks', 'charity_task_submissions', 'charity_task_reviews']) {
      try {
        const [[{ c }]] = await conn.execute(`SELECT COUNT(*) as c FROM \`${t}\``);
        if (c > 0) {
          throw new Error(`表 ${t} 存在 ${c} 行数据，中止迁移。请先备份并人工确认后再执行。`);
        }
        console.log(`CHECK OK: ${t} 为空表`);
      } catch (e) {
        if (e.message.includes('行数据')) throw e;
        console.log(`CHECK SKIP: ${t} 不存在（将新建）`);
      }
    }

    // ========== 1. 删除旧公益三表（结构过时：多级审核字段/JSON images/无唯一键） ==========
    await conn.execute('DROP TABLE IF EXISTS charity_task_reviews');
    await conn.execute('DROP TABLE IF EXISTS charity_task_submissions');
    await conn.execute('DROP TABLE IF EXISTS charity_tasks');
    console.log('OK: 已删除旧公益三表');

    // ========== 2. 重建公益任务表（与 craft_tasks 结构一致，默认值公益主题化） ==========
    await conn.execute(`
      CREATE TABLE charity_tasks (
        id INT PRIMARY KEY AUTO_INCREMENT,
        title VARCHAR(100) NOT NULL,
        subtitle VARCHAR(200) DEFAULT '',
        description TEXT NOT NULL,
        requirements TEXT,
        reward INT DEFAULT 0,
        icon VARCHAR(16) DEFAULT '🌱',
        color VARCHAR(16) DEFAULT '#4CAF50',
        tag VARCHAR(20) DEFAULT '',
        tag_color VARCHAR(16) DEFAULT '#4CAF50',
        rewards_desc VARCHAR(200) DEFAULT '',
        start_time DATETIME NULL,
        end_time DATETIME NULL,
        max_participants INT DEFAULT 100,
        current_participants INT DEFAULT 0,
        status TINYINT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_status (status),
        INDEX idx_end_time (end_time)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    console.log('OK: 重建表 charity_tasks');

    // ========== 3. 重建公益提交记录表（与 craft_task_submissions 结构一致） ==========
    await conn.execute(`
      CREATE TABLE charity_task_submissions (
        id INT PRIMARY KEY AUTO_INCREMENT,
        task_id INT NOT NULL,
        user_id INT NOT NULL,
        images TEXT,
        description VARCHAR(500) DEFAULT '',
        status TINYINT DEFAULT 0,
        rejection_reason VARCHAR(255) DEFAULT NULL,
        submitted_at DATETIME NULL,
        reviewed_at DATETIME NULL,
        reviewed_by INT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_task_id (task_id),
        INDEX idx_user_id (user_id),
        INDEX idx_status (status),
        UNIQUE KEY uk_task_user (task_id, user_id),
        FOREIGN KEY (task_id) REFERENCES charity_tasks(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    console.log('OK: 重建表 charity_task_submissions');

    // ========== 4. 重建公益审核日志表（与 craft_task_reviews 结构一致） ==========
    await conn.execute(`
      CREATE TABLE charity_task_reviews (
        id INT PRIMARY KEY AUTO_INCREMENT,
        submission_id INT NOT NULL,
        admin_id INT NOT NULL,
        status TINYINT NOT NULL,
        comment VARCHAR(255) DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_submission_id (submission_id),
        FOREIGN KEY (submission_id) REFERENCES charity_task_submissions(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    console.log('OK: 重建表 charity_task_reviews');

    // ========== 5. 预置示例公益任务（幂等：按 title 判断） ==========
    const sampleTasks = [
      ['社区植树护绿行动', '植树造林 + 绿地养护', '参与社区植树与绿地养护活动，亲手种下一棵树或养护一片绿地，记录活动过程与劳动成果', '① 报名参加社区组织的植树/养护活动\n② 独立完成植树或绿地养护任务\n③ 上传活动过程照片不少于3张及劳动成果', 80, '🌱', '#4CAF50', '热门', '#FF6B6B', '审核通过即可获得80积分', 100],
      ['敬老院温暖陪伴日', '爱心陪伴 + 文艺互动', '前往敬老院陪伴老人，聊天、表演节目或协助整理环境，用镜头记录温暖瞬间', '① 联系当地敬老院参与志愿陪伴\n② 完成不少于半天的陪伴服务\n③ 上传服务过程及互动瞬间照片', 100, '🏠', '#2196F3', '精选', '#2196F3', '审核通过即可获得100积分', 60],
      ['河道清洁捡跑行动', '环保捡跑 + 河道清洁', '参与河道周边的环保捡跑（Plogging），边慢跑边捡拾垃圾，守护城市水环境', '① 前往指定河段参与捡跑活动\n② 完成不少于3公里的清洁捡跑\n③ 上传捡跑过程及垃圾收集成果照片', 60, '♻️', '#009688', '推荐', '#FF6B35', '审核通过即可获得60积分', 80]
    ];
    for (const [title, subtitle, description, requirements, reward, icon, color, tag, tagColor, rewardsDesc, maxParticipants] of sampleTasks) {
      const [rows] = await conn.execute(
        'SELECT id FROM charity_tasks WHERE title = ?',
        [title]
      );
      if (rows.length === 0) {
        await conn.execute(
          `INSERT INTO charity_tasks (title, subtitle, description, requirements, reward, icon, color, tag, tag_color, rewards_desc, max_participants, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [title, subtitle, description, requirements, reward, icon, color, tag, tagColor, rewardsDesc, maxParticipants]
        );
        console.log(`OK: 预置示例公益任务「${title}」`);
      } else {
        console.log(`SKIP: 公益任务「${title}」已存在`);
      }
    }

    // ========== 6. 删除工艺任务三表 ==========
    await conn.execute('DROP TABLE IF EXISTS craft_task_reviews');
    await conn.execute('DROP TABLE IF EXISTS craft_task_submissions');
    await conn.execute('DROP TABLE IF EXISTS craft_tasks');
    console.log('OK: 已删除工艺三表 craft_task_reviews / craft_task_submissions / craft_tasks');

    console.log('\n迁移完成');
  } catch (error) {
    console.error('迁移失败:', error.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
})();
