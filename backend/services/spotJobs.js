/**
 * 景点扫码留言定时任务
 * 1. 过期清理：留言保存一周，expires_at 到期后删除（点赞/评论经外键级联删除）
 * 2. 每周结算：统计上一周（week_key）点赞最多者，奖励 10 积分并写入积分明细；
 *    spot_weekly_awards.week_key 唯一约束保证每周只结算一次
 *
 * 由 index.js 启动时调用 startSpotJobs()
 */
const pool = require('../config/db');
const { getWeekKey } = require('../routes/scenicSpots');

const WEEKLY_AWARD_POINTS = 10;
const CLEAN_INTERVAL_MS = 60 * 60 * 1000;       // 每小时清理过期留言
const SETTLE_INTERVAL_MS = 60 * 60 * 1000;      // 每小时检查上一周是否已结算

/**
 * 清理过期留言（点赞、评论由 FK ON DELETE CASCADE 级联删除）
 */
const cleanExpiredPosts = async () => {
  const [result] = await pool.execute(
    'DELETE FROM spot_posts WHERE expires_at < NOW()'
  );
  if (result.affectedRows > 0) {
    console.log(`[spotJobs] 已清理 ${result.affectedRows} 条过期留言`);
  }
  return result.affectedRows;
};

/**
 * 结算上一周点赞冠军：
 * - 统计 spot_post_likes 按「被点赞留言的作者」聚合
 * - 并列时取最早获得该票数的用户
 * - 无点赞时写入空记录（user_id 为 NULL）标记该周已结算
 */
const settleWeeklyAward = async (weekKeyParam = null) => {
  const prevWeekKey = weekKeyParam || getWeekKey(new Date(Date.now() - 7 * 24 * 3600 * 1000));

  const [winners] = await pool.execute(
    `SELECT p.user_id, COUNT(*) AS like_count, MIN(l.created_at) AS first_like
     FROM spot_post_likes l
     JOIN spot_posts p ON l.post_id = p.id
     WHERE l.week_key = ?
     GROUP BY p.user_id
     ORDER BY like_count DESC, first_like ASC
     LIMIT 1`,
    [prevWeekKey]
  );

  const winner = winners.length > 0 ? winners[0] : null;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 唯一键 week_key 保证幂等：已结算过则 affectedRows = 0，直接跳过
    const [insertResult] = await connection.execute(
      `INSERT IGNORE INTO spot_weekly_awards (week_key, user_id, like_count, points_awarded)
       VALUES (?, ?, ?, ?)`,
      [
        prevWeekKey,
        winner ? winner.user_id : null,
        winner ? winner.like_count : 0,
        winner ? WEEKLY_AWARD_POINTS : 0
      ]
    );

    if (insertResult.affectedRows === 0) {
      await connection.rollback();
      return { settled: false, weekKey: prevWeekKey };
    }

    if (winner) {
      await connection.execute(
        'UPDATE users SET points = points + ? WHERE id = ?',
        [WEEKLY_AWARD_POINTS, winner.user_id]
      );
      await connection.execute(
        'INSERT INTO points_records (user_id, points, type, reason) VALUES (?, ?, 1, ?)',
        [winner.user_id, WEEKLY_AWARD_POINTS, `景点留言周榜点赞冠军（${prevWeekKey}）奖励`]
      );
    }

    await connection.commit();

    if (winner) {
      console.log(`[spotJobs] ${prevWeekKey} 周点赞冠军: 用户 ${winner.user_id}（${winner.like_count} 赞），已奖励 ${WEEKLY_AWARD_POINTS} 积分`);
    } else {
      console.log(`[spotJobs] ${prevWeekKey} 无点赞数据，已记录空结算`);
    }
    return { settled: true, weekKey: prevWeekKey, winner };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const startSpotJobs = () => {
  // 启动时立即执行一次（补偿服务器停机期间错过的清理与结算）
  cleanExpiredPosts().catch(e => console.error('[spotJobs] 清理过期留言失败:', e.message));
  settleWeeklyAward().catch(e => console.error('[spotJobs] 周榜结算失败:', e.message));

  setInterval(() => {
    cleanExpiredPosts().catch(e => console.error('[spotJobs] 清理过期留言失败:', e.message));
    settleWeeklyAward().catch(e => console.error('[spotJobs] 周榜结算失败:', e.message));
  }, SETTLE_INTERVAL_MS);

  console.log('[spotJobs] 景点留言定时任务已启动（每小时：过期清理 + 周榜结算检查）');
};

module.exports = { startSpotJobs, cleanExpiredPosts, settleWeeklyAward };
