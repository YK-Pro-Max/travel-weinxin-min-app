/**
 * 景点扫码留言路由
 * - spotRoutes       (/api/spots)  景点信息、留言列表、发布、周榜
 * - postRoutes       (/api/posts)  留言点赞、评论、删除
 * - adminSpotRoutes  (/api/admin/spots) 景点管理、二维码生成
 *
 * 规则：
 * - 每个景点唯一二维码（内容为 wecheat:spot:<qr_token>）
 * - 留言数据保存一周（expires_at），到期由定时任务清理
 * - 用户可对他人留言点赞/评论；每周点赞最多者由定时任务奖励 10 积分
 */
const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const QRCode = require('qrcode');
const pool = require('../config/db');
const { userAuth, adminAuth } = require('../middleware/auth');

const spotRoutes = express.Router();
const postRoutes = express.Router();
const adminSpotRoutes = express.Router();

const QR_PREFIX = 'wecheat:spot:';
const POST_RETENTION_DAYS = 7;
const WEEKLY_AWARD_POINTS = 10;

// ==================== 工具函数 ====================

/**
 * 获取 ISO 周标识，如 2026-W39
 */
const getWeekKey = (date = new Date()) => {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
};

const getPrevWeekKey = () => getWeekKey(new Date(Date.now() - 7 * 24 * 3600 * 1000));

/**
 * 可选认证：登录则挂载 req.user，未登录/无效 token 静默跳过
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'default_jwt_secret_key_change_me');
      if (decoded && decoded.userId) {
        const [users] = await pool.execute(
          'SELECT * FROM users WHERE id = ? AND status = 1',
          [decoded.userId]
        );
        if (users.length > 0) {
          req.user = users[0];
        }
      }
    }
  } catch (e) {
    // 未登录或 token 无效，按游客处理
  }
  next();
};

const parseImages = (raw) => {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
};

// ==================== 用户接口：景点 ====================

/**
 * 扫码获取景点信息 GET /api/spots/code/:qrToken
 */
spotRoutes.get('/code/:qrToken', async (req, res) => {
  try {
    const { qrToken } = req.params;
    const [spots] = await pool.execute(
      'SELECT id, name, description, location, cover_image FROM scenic_spots WHERE qr_token = ? AND status = 1',
      [qrToken]
    );
    if (spots.length === 0) {
      return res.status(404).json({ status: 'error', message: '景点不存在或二维码已失效' });
    }
    const spot = spots[0];
    const [stats] = await pool.execute(
      'SELECT COUNT(*) AS post_count FROM spot_posts WHERE spot_id = ? AND expires_at > NOW()',
      [spot.id]
    );
    res.json({
      status: 'ok',
      data: { ...spot, post_count: stats[0].post_count, retention_days: POST_RETENTION_DAYS }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取景点信息失败', error: error.message });
  }
});

/**
 * 留言列表 GET /api/spots/:spotId/posts?page=1&pageSize=10
 * 游客可浏览；登录用户返回 liked 标记
 */
spotRoutes.get('/:spotId/posts', optionalAuth, async (req, res) => {
  try {
    const spotId = parseInt(req.params.spotId);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize) || 10, 1), 50);
    const offset = (page - 1) * pageSize;
    const currentUserId = req.user ? req.user.id : 0;

    const [countRows] = await pool.execute(
      'SELECT COUNT(*) AS total FROM spot_posts WHERE spot_id = ? AND expires_at > NOW()',
      [spotId]
    );
    const total = countRows[0].total;

    const [posts] = await pool.execute(
      `SELECT p.id, p.spot_id, p.user_id, p.content, p.images, p.like_count, p.comment_count,
              p.created_at, p.expires_at,
              u.nickname, u.avatar,
              (SELECT COUNT(*) FROM spot_post_likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked
       FROM spot_posts p
       JOIN users u ON p.user_id = u.id
       WHERE p.spot_id = ? AND p.expires_at > NOW()
       ORDER BY p.created_at DESC
       LIMIT ${pageSize} OFFSET ${offset}`,
      [currentUserId, spotId]
    );

    // 批量取每条留言的前 2 条评论
    if (posts.length > 0) {
      const postIds = posts.map(p => p.id);
      const placeholders = postIds.map(() => '?').join(',');
      const [comments] = await pool.execute(
        `SELECT c.id, c.post_id, c.content, c.created_at, u.id AS user_id, u.nickname, u.avatar
         FROM spot_post_comments c
         JOIN users u ON c.user_id = u.id
         WHERE c.post_id IN (${placeholders})
         ORDER BY c.created_at ASC`,
        postIds
      );
      const commentMap = {};
      comments.forEach(c => {
        if (!commentMap[c.post_id]) commentMap[c.post_id] = [];
        if (commentMap[c.post_id].length < 2) {
          commentMap[c.post_id].push({
            id: c.id,
            content: c.content,
            created_at: c.created_at,
            user: { id: c.user_id, nickname: c.nickname, avatar: c.avatar }
          });
        }
      });
      posts.forEach(p => {
        p.images = parseImages(p.images);
        p.liked = p.liked > 0;
        p.is_owner = req.user && p.user_id === req.user.id;
        p.comments = commentMap[p.id] || [];
        delete p.user_id;
      });
    }

    res.json({
      status: 'ok',
      data: {
        list: posts,
        total,
        page,
        pageSize,
        has_more: offset + posts.length < total
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取留言列表失败', error: error.message });
  }
});

/**
 * 发布留言 POST /api/spots/:spotId/posts  { content, images: [] }
 * images 先经 POST /api/upload/images 上传，传返回的 url 数组（最多 9 张）
 */
spotRoutes.post('/:spotId/posts', userAuth, async (req, res) => {
  try {
    const spotId = parseInt(req.params.spotId);
    const userId = req.user.id;
    const { content = '', images = [] } = req.body || {};

    if (!String(content).trim() && (!Array.isArray(images) || images.length === 0)) {
      return res.status(400).json({ status: 'error', message: '请填写留言内容或上传图片' });
    }
    if (String(content).length > 1000) {
      return res.status(400).json({ status: 'error', message: '留言内容不能超过 1000 字' });
    }
    if (!Array.isArray(images) || images.length > 9) {
      return res.status(400).json({ status: 'error', message: '图片最多 9 张' });
    }

    const [spots] = await pool.execute(
      'SELECT id FROM scenic_spots WHERE id = ? AND status = 1',
      [spotId]
    );
    if (spots.length === 0) {
      return res.status(404).json({ status: 'error', message: '景点不存在' });
    }

    const weekKey = getWeekKey();
    const [result] = await pool.execute(
      `INSERT INTO spot_posts (spot_id, user_id, content, images, week_key, expires_at)
       VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ${POST_RETENTION_DAYS} DAY))`,
      [spotId, userId, String(content).trim(), JSON.stringify(images), weekKey]
    );

    res.json({
      status: 'ok',
      message: '发布成功',
      data: { id: result.insertId }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '发布留言失败', error: error.message });
  }
});

/**
 * 本景点本周点赞榜 GET /api/spots/:spotId/ranking
 */
spotRoutes.get('/:spotId/ranking', async (req, res) => {
  try {
    const spotId = parseInt(req.params.spotId);
    const weekKey = getWeekKey();
    const [rows] = await pool.execute(
      `SELECT p.user_id, u.nickname, u.avatar, COUNT(*) AS like_count
       FROM spot_post_likes l
       JOIN spot_posts p ON l.post_id = p.id
       JOIN users u ON p.user_id = u.id
       WHERE l.week_key = ? AND p.spot_id = ?
       GROUP BY p.user_id, u.nickname, u.avatar
       ORDER BY like_count DESC
       LIMIT 10`,
      [weekKey, spotId]
    );
    res.json({
      status: 'ok',
      data: {
        week_key: weekKey,
        award_points: WEEKLY_AWARD_POINTS,
        ranking: rows
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取点赞榜失败', error: error.message });
  }
});

// ==================== 用户接口：留言点赞/评论 ====================

/**
 * 点赞/取消点赞 POST /api/posts/:postId/like
 */
postRoutes.post('/:postId/like', userAuth, async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const postId = parseInt(req.params.postId);
    const userId = req.user.id;
    const weekKey = getWeekKey();

    await connection.beginTransaction();

    const [posts] = await connection.execute(
      'SELECT id, user_id, expires_at FROM spot_posts WHERE id = ? FOR UPDATE',
      [postId]
    );
    if (posts.length === 0 || posts[0].expires_at < new Date()) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', message: '留言不存在或已过期' });
    }

    const [existing] = await connection.execute(
      'SELECT id FROM spot_post_likes WHERE post_id = ? AND user_id = ? FOR UPDATE',
      [postId, userId]
    );

    let liked;
    if (existing.length > 0) {
      await connection.execute('DELETE FROM spot_post_likes WHERE id = ?', [existing[0].id]);
      await connection.execute(
        'UPDATE spot_posts SET like_count = GREATEST(like_count - 1, 0) WHERE id = ?',
        [postId]
      );
      liked = false;
    } else {
      await connection.execute(
        'INSERT INTO spot_post_likes (post_id, user_id, week_key) VALUES (?, ?, ?)',
        [postId, userId, weekKey]
      );
      await connection.execute(
        'UPDATE spot_posts SET like_count = like_count + 1 WHERE id = ?',
        [postId]
      );
      liked = true;
    }

    const [updated] = await connection.execute(
      'SELECT like_count FROM spot_posts WHERE id = ?',
      [postId]
    );

    await connection.commit();
    res.json({
      status: 'ok',
      message: liked ? '点赞成功' : '已取消点赞',
      data: { liked, like_count: updated[0].like_count }
    });
  } catch (error) {
    await connection.rollback();
    res.status(500).json({ status: 'error', message: '点赞操作失败', error: error.message });
  } finally {
    connection.release();
  }
});

/**
 * 评论列表 GET /api/posts/:postId/comments
 */
postRoutes.get('/:postId/comments', async (req, res) => {
  try {
    const postId = parseInt(req.params.postId);
    const [comments] = await pool.execute(
      `SELECT c.id, c.content, c.created_at, u.id AS user_id, u.nickname, u.avatar
       FROM spot_post_comments c
       JOIN users u ON c.user_id = u.id
       WHERE c.post_id = ?
       ORDER BY c.created_at ASC`,
      [postId]
    );
    res.json({
      status: 'ok',
      data: comments.map(c => ({
        id: c.id,
        content: c.content,
        created_at: c.created_at,
        user: { id: c.user_id, nickname: c.nickname, avatar: c.avatar }
      }))
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取评论失败', error: error.message });
  }
});

/**
 * 发表评论 POST /api/posts/:postId/comments  { content }
 */
postRoutes.post('/:postId/comments', userAuth, async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const postId = parseInt(req.params.postId);
    const userId = req.user.id;
    const content = String((req.body && req.body.content) || '').trim();

    if (!content) {
      return res.status(400).json({ status: 'error', message: '评论内容不能为空' });
    }
    if (content.length > 500) {
      return res.status(400).json({ status: 'error', message: '评论内容不能超过 500 字' });
    }

    await connection.beginTransaction();

    const [posts] = await connection.execute(
      'SELECT id, expires_at FROM spot_posts WHERE id = ? FOR UPDATE',
      [postId]
    );
    if (posts.length === 0 || posts[0].expires_at < new Date()) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', message: '留言不存在或已过期' });
    }

    const weekKey = getWeekKey();
    const [result] = await connection.execute(
      'INSERT INTO spot_post_comments (post_id, user_id, content, week_key) VALUES (?, ?, ?, ?)',
      [postId, userId, content, weekKey]
    );
    await connection.execute(
      'UPDATE spot_posts SET comment_count = comment_count + 1 WHERE id = ?',
      [postId]
    );
    const [updated] = await connection.execute(
      'SELECT comment_count FROM spot_posts WHERE id = ?',
      [postId]
    );

    await connection.commit();
    res.json({
      status: 'ok',
      message: '评论成功',
      data: {
        id: result.insertId,
        comment_count: updated[0].comment_count,
        content,
        created_at: new Date(),
        user: { id: req.user.id, nickname: req.user.nickname, avatar: req.user.avatar }
      }
    });
  } catch (error) {
    await connection.rollback();
    res.status(500).json({ status: 'error', message: '评论失败', error: error.message });
  } finally {
    connection.release();
  }
});

/**
 * 删除自己的留言 DELETE /api/posts/:postId
 */
postRoutes.delete('/:postId', userAuth, async (req, res) => {
  try {
    const postId = parseInt(req.params.postId);
    const [result] = await pool.execute(
      'DELETE FROM spot_posts WHERE id = ? AND user_id = ?',
      [postId, req.user.id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ status: 'error', message: '留言不存在或无权删除' });
    }
    res.json({ status: 'ok', message: '删除成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '删除留言失败', error: error.message });
  }
});

// ==================== 管理接口（需管理员鉴权） ====================
adminSpotRoutes.use(adminAuth);

/**
 * 景点列表 GET /api/admin/spots
 */
adminSpotRoutes.get('/', async (req, res) => {
  try {
    const [spots] = await pool.execute(
      `SELECT s.*, 
              (SELECT COUNT(*) FROM spot_posts p WHERE p.spot_id = s.id AND p.expires_at > NOW()) AS active_posts
       FROM scenic_spots s
       ORDER BY s.created_at DESC`
    );
    res.json({ status: 'ok', data: spots });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取景点列表失败', error: error.message });
  }
});

/**
 * 创建景点 POST /api/admin/spots  { name, description, location }
 */
adminSpotRoutes.post('/', async (req, res) => {
  try {
    const { name, description = '', location = '' } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ status: 'error', message: '景点名称不能为空' });
    }
    const qrToken = crypto.randomBytes(12).toString('hex');
    const [result] = await pool.execute(
      'INSERT INTO scenic_spots (name, description, location, qr_token) VALUES (?, ?, ?, ?)',
      [String(name).trim(), description, location, qrToken]
    );
    res.json({
      status: 'ok',
      message: '创建成功',
      data: { id: result.insertId, qr_token: qrToken }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '创建景点失败', error: error.message });
  }
});

/**
 * 更新景点 PUT /api/admin/spots/:id  { name, description, location, status }
 */
adminSpotRoutes.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { name, description, location, status } = req.body || {};

    const fields = [];
    const params = [];
    if (name !== undefined) { fields.push('name = ?'); params.push(String(name).trim()); }
    if (description !== undefined) { fields.push('description = ?'); params.push(description); }
    if (location !== undefined) { fields.push('location = ?'); params.push(location); }
    if (status !== undefined) { fields.push('status = ?'); params.push(status ? 1 : 0); }

    if (fields.length === 0) {
      return res.status(400).json({ status: 'error', message: '无需要更新的字段' });
    }
    params.push(id);
    await pool.execute(`UPDATE scenic_spots SET ${fields.join(', ')} WHERE id = ?`, params);
    res.json({ status: 'ok', message: '更新成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新景点失败', error: error.message });
  }
});

/**
 * 删除景点 DELETE /api/admin/spots/:id（级联删除其留言/点赞/评论）
 */
adminSpotRoutes.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await pool.execute('DELETE FROM scenic_spots WHERE id = ?', [id]);
    res.json({ status: 'ok', message: '删除成功' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '删除景点失败', error: error.message });
  }
});

/**
 * 景点二维码 GET /api/admin/spots/:id/qrcode?size=300
 * 返回 PNG 图片，二维码内容为 wecheat:spot:<qr_token>
 */
adminSpotRoutes.get('/:id/qrcode', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const size = Math.min(Math.max(parseInt(req.query.size) || 300, 100), 1000);
    const [spots] = await pool.execute(
      'SELECT name, qr_token FROM scenic_spots WHERE id = ?',
      [id]
    );
    if (spots.length === 0) {
      return res.status(404).json({ status: 'error', message: '景点不存在' });
    }
    const pngBuffer = await QRCode.toBuffer(QR_PREFIX + spots[0].qr_token, {
      type: 'png',
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M'
    });
    res.set('Content-Type', 'image/png');
    res.set('Content-Disposition', `inline; filename="spot-${id}-qrcode.png"`);
    res.send(pngBuffer);
  } catch (error) {
    res.status(500).json({ status: 'error', message: '生成二维码失败', error: error.message });
  }
});

/**
 * 各周点赞冠军统计 GET /api/admin/spots/weekly-stats
 */
adminSpotRoutes.get('/weekly-stats', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT a.*, u.nickname
       FROM spot_weekly_awards a
       LEFT JOIN users u ON a.user_id = u.id
       ORDER BY a.week_key DESC
       LIMIT 52`
    );
    res.json({ status: 'ok', data: rows });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取周榜统计失败', error: error.message });
  }
});

module.exports = { spotRoutes, postRoutes, adminSpotRoutes, getWeekKey, QR_PREFIX };
