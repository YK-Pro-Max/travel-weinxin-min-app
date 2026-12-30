/**
 * 社区笔记路由（发现页 + 发布笔记）
 * - noteRoutes  挂载于 /api/notes：feed/详情/发布/点赞/评论/话题
 * - socialRoutes 挂载于 /api/social：关注/取关/查询关注状态
 *
 * 设计要点：
 * - 浏览类接口公开（发现页游客可刷），互动类接口 userAuth
 * - 可选认证 optionalAuth：带合法 token 则补充用户态（isLiked/isFollowed），否则游客浏览
 * - 发布送积分：+10/篇，每日上限 3 次（points_records 按 reason 前缀统计）
 * - 点赞走 content_likes 唯一键 + 事务，保证 contents.likes 计数与记录一致
 */
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { userAuth } = require('../middleware/auth');

const noteRoutes = express.Router();
const socialRoutes = express.Router();

// 每日发布积分奖励配置
const PUBLISH_POINTS = 10;
const PUBLISH_POINTS_DAILY_CAP = 3;

// ==================== 工具 ====================

// 可选认证：token 有效则挂 req.user，无效/缺失则游客继续
async function optionalAuth(req, res, next) {
  req.user = null;
  try {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'default_jwt_secret_key_change_me');
      if (decoded && decoded.userId) {
        const [users] = await pool.execute(
          'SELECT id, nickname, avatar FROM users WHERE id = ? AND status = 1',
          [decoded.userId]
        );
        if (users.length > 0) {
          req.user = users[0];
        }
      }
    }
  } catch (e) {
    // 游客态：token 无效一律静默降级
    req.user = null;
  }
  next();
}

// 相对时间文案（前端展示用）
function timeAgo(dateStr) {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins}分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}天前`;
  return '1个月前';
}

// 行 → 前端卡片结构（feed/详情共用）
function mapNoteRow(row, userId) {
  let images = [];
  let tags = [];
  try { images = JSON.parse(row.images || '[]'); } catch (e) { images = []; }
  try { tags = JSON.parse(row.tags || '[]'); } catch (e) { tags = []; }
  return {
    id: row.id,
    type: row.type === 'video' ? 'video' : 'image',
    title: row.title,
    description: row.content || '',
    images,
    videoUrl: row.video_url || '',
    videoCover: row.video_cover || '',
    videoDuration: row.video_duration || 0,
    tags,
    location: row.location || '',
    topic: row.topic || '',
    shootTime: row.shoot_time,
    contentType: row.content_type || '',
    likes: row.likes || 0,
    comments: row.comments || 0,
    collects: row.collects || 0,
    isLiked: !!row.is_liked,
    isFollowed: !!row.is_followed,
    isSelf: userId ? row.user_id === userId : false,
    createdAt: row.created_at,
    postTime: timeAgo(row.created_at),
    user: {
      id: row.user_id,
      username: row.nickname || '旅友',
      avatar: row.avatar || ''
    }
  };
}

// 内容类型声明白名单
const CONTENT_TYPES = new Set(['real', 'fiction', 'ad']);

// ==================== 话题 ====================

// 话题列表（频道 Tab + 发布页推荐话题），公开
noteRoutes.get('/topics', async (req, res) => {
  try {
    const [topics] = await pool.execute(
      'SELECT id, name, icon, heat, is_channel FROM note_topics WHERE status = 1 ORDER BY sort, id'
    );
    res.json({
      status: 'ok',
      data: {
        channels: topics.filter(t => t.is_channel === 1),
        recommended: topics.filter(t => t.is_channel === 0)
      }
    });
  } catch (error) {
    console.error('获取话题失败:', error);
    res.status(500).json({ status: 'error', message: '获取话题失败' });
  }
});

// ==================== feed ====================

// 笔记流：?page=1&pageSize=10&channel=徒步&scope=follow&sort=hot
noteRoutes.get('/', optionalAuth, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const pageSize = Math.min(30, Math.max(1, parseInt(req.query.pageSize) || 10));
    const offset = (page - 1) * pageSize;
    const { channel, scope } = req.query;
    // 内容推荐：sort=hot 按互动热度加权排序（评论权重最高，其次点赞/收藏），热度相同回退时间倒序
    const orderBy = req.query.sort === 'hot'
      ? 'ORDER BY (c.likes * 2 + c.comments * 3 + c.collects) DESC, c.created_at DESC'
      : 'ORDER BY c.created_at DESC';
    const userId = req.user ? req.user.id : null;

    let where = 'WHERE c.status = 1';
    const params = [];

    // 频道筛选：topic 精确匹配 或 tags 中含该话题
    if (channel) {
      where += ' AND (c.topic = ? OR c.tags LIKE ?)';
      params.push(channel, `%"${channel}"%`);
    }

    // 类型筛选：video / image（视频详情页的切换播放列表）
    if (req.query.type === 'video' || req.query.type === 'image') {
      where += ' AND c.type = ?';
      params.push(req.query.type);
    }

    // 关注流：仅登录用户；关注列表为空时自然返回空数组（前端展示空态）
    if (scope === 'follow') {
      if (!userId) {
        return res.json({ status: 'error', message: '请先登录后查看关注', code: 'NEED_LOGIN' });
      }
      where += ' AND c.user_id IN (SELECT following_id FROM user_follows WHERE follower_id = ?)';
      params.push(userId);
    }

    // 点赞/关注状态一次 JOIN 带出，避免 N+1
    const likeJoin = userId
      ? 'LEFT JOIN content_likes cl ON cl.content_id = c.id AND cl.user_id = ?'
      : '';
    const followJoin = userId
      ? 'LEFT JOIN user_follows uf ON uf.following_id = c.user_id AND uf.follower_id = ?'
      : '';
    const joinParams = userId ? [userId, userId] : [];

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM contents c ${where}`,
      params
    );

    const [rows] = await pool.execute(
      `SELECT c.*, u.nickname, u.avatar,
              ${userId ? 'cl.id IS NOT NULL' : 'FALSE'} AS is_liked,
              ${userId ? 'uf.id IS NOT NULL' : 'FALSE'} AS is_followed
       FROM contents c
       LEFT JOIN users u ON c.user_id = u.id
       ${likeJoin} ${followJoin}
       ${where}
       ${orderBy}
       LIMIT ? OFFSET ?`,
      [...joinParams, ...params, pageSize, offset]
    );

    res.json({
      status: 'ok',
      data: {
        list: rows.map(r => mapNoteRow(r, userId)),
        total: countRows[0].total,
        page,
        pageSize,
        hasMore: offset + rows.length < countRows[0].total
      }
    });
  } catch (error) {
    console.error('获取笔记流失败:', error);
    res.status(500).json({ status: 'error', message: '获取笔记流失败' });
  }
});

// 我的作品（需登录）：当前用户已发布的笔记列表 + 图文/视频统计
// 注意：必须注册在 GET /:id 之前，否则 "mine" 会被当作 id 匹配
noteRoutes.get('/mine', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const [rows] = await pool.execute(
      `SELECT c.*, u.nickname, u.avatar, FALSE AS is_liked, FALSE AS is_followed
       FROM contents c
       LEFT JOIN users u ON c.user_id = u.id
       WHERE c.user_id = ? AND c.status = 1
       ORDER BY c.created_at DESC
       LIMIT 100`,
      [userId]
    );
    const list = rows.map(r => mapNoteRow(r, userId));
    const stats = {
      photos: list.filter(n => n.type === 'image').length,
      videos: list.filter(n => n.type === 'video').length
    };
    res.json({ status: 'ok', data: { list, stats } });
  } catch (error) {
    console.error('获取我的作品失败:', error);
    res.status(500).json({ status: 'error', message: '获取我的作品失败' });
  }
});

// 笔记详情
noteRoutes.get('/:id', optionalAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (!id) return res.json({ status: 'error', message: '无效的笔记ID' });
    const userId = req.user ? req.user.id : null;

    const likeJoin = userId
      ? 'LEFT JOIN content_likes cl ON cl.content_id = c.id AND cl.user_id = ?'
      : '';
    const followJoin = userId
      ? 'LEFT JOIN user_follows uf ON uf.following_id = c.user_id AND uf.follower_id = ?'
      : '';
    const joinParams = userId ? [userId, userId] : [];

    const [rows] = await pool.execute(
      `SELECT c.*, u.nickname, u.avatar,
              ${userId ? 'cl.id IS NOT NULL' : 'FALSE'} AS is_liked,
              ${userId ? 'uf.id IS NOT NULL' : 'FALSE'} AS is_followed
       FROM contents c
       LEFT JOIN users u ON c.user_id = u.id
       ${likeJoin} ${followJoin}
       WHERE c.id = ? AND c.status = 1`,
      [...joinParams, id]
    );

    if (rows.length === 0) {
      return res.json({ status: 'error', message: '笔记不存在或已下架' });
    }

    res.json({ status: 'ok', data: mapNoteRow(rows[0], userId) });
  } catch (error) {
    console.error('获取笔记详情失败:', error);
    res.status(500).json({ status: 'error', message: '获取笔记详情失败' });
  }
});

// ==================== 发布 ====================

// 发布笔记（需登录）：图文或视频至少其一
noteRoutes.post('/', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      title, content = '', images = [], videoUrl = '', videoCover = '', videoDuration = 0,
      tags = [], location = '', shootTime = null, contentType = ''
    } = req.body;

    if (!title || !String(title).trim()) {
      return res.json({ status: 'error', message: '请填写笔记标题' });
    }
    if (String(title).trim().length > 100) {
      return res.json({ status: 'error', message: '标题最多100字' });
    }
    if (String(content).length > 3000) {
      return res.json({ status: 'error', message: '正文最多3000字' });
    }
    if (!Array.isArray(images) || images.length > 9) {
      return res.json({ status: 'error', message: '图片最多9张' });
    }
    // 视频/封面地址白名单：仅允许本站上传生成的 /uploads 相对路径或 http(s) 外链，
    // 这些字段跳过了全局 XSS 转义，必须在此显式约束，阻断 javascript: 等危险值
    const MEDIA_URL_RE = /^(?:\/uploads\/[A-Za-z0-9._\/-]+|https?:\/\/[^\s]+)$/;
    if (images.some(img => typeof img !== 'string' || !MEDIA_URL_RE.test(img))) {
      return res.json({ status: 'error', message: '图片地址不合法' });
    }
    // 图文/视频至少要有一个媒体
    if (images.length === 0 && !videoUrl) {
      return res.json({ status: 'error', message: '请至少添加一张图片或一个视频' });
    }
    if (videoUrl && !MEDIA_URL_RE.test(String(videoUrl))) {
      return res.json({ status: 'error', message: '视频地址不合法' });
    }
    if (videoCover && !MEDIA_URL_RE.test(String(videoCover))) {
      return res.json({ status: 'error', message: '视频封面地址不合法' });
    }
    // 内容类型声明为合规必选项
    if (!contentType) {
      return res.json({ status: 'error', message: '请选择内容类型声明' });
    }
    if (!CONTENT_TYPES.has(contentType)) {
      return res.json({ status: 'error', message: '无效的内容类型声明' });
    }

    // 视频笔记：images 仅作为附带图床（如封面），主体是 videoUrl
    const safeTags = Array.isArray(tags)
      ? tags.filter(t => typeof t === 'string' && t.trim()).slice(0, 10).map(t => t.trim().replace(/^#/, ''))
      : [];

    // 主频道：tags 中第一个命中已上架频道的名字（供频道 Tab 精确归组）
    const [channelRows] = await pool.execute(
      'SELECT name FROM note_topics WHERE is_channel = 1 AND status = 1'
    );
    const channelNames = new Set(channelRows.map(r => r.name));
    const topic = safeTags.find(t => channelNames.has(t)) || '';

    // 频道命中后补记入 tags，保证 LIKE 筛选与 topic 一致
    if (topic && !safeTags.includes(topic)) {
      safeTags.unshift(topic);
    }

    const [result] = await pool.execute(
      `INSERT INTO contents
         (user_id, type, title, content, status, images, tags, location, shoot_time,
          content_type, video_url, video_cover, video_duration, likes, comments, collects, topic)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)`,
      [
        userId, videoUrl ? 'video' : 'image', String(title).trim(), String(content || ''),
        JSON.stringify(images), JSON.stringify(safeTags), location || null,
        shootTime || null, contentType || '', videoUrl || null, videoCover || null,
        parseInt(videoDuration) || 0, topic
      ]
    );

    // 发布送积分：+10，每日上限 3 次（幂等按 reason 前缀统计）
    let awardedPoints = 0;
    const today = new Date();
    const todayStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')} 00:00:00`;
    const [[{ awardedToday }]] = await pool.execute(
      `SELECT COUNT(*) AS awardedToday FROM points_records
       WHERE user_id = ? AND reason LIKE '发布笔记%' AND created_at >= ?`,
      [userId, todayStart]
    );
    if (awardedToday < PUBLISH_POINTS_DAILY_CAP) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.execute(
          `INSERT INTO points_records (user_id, points, type, reason, created_at)
           VALUES (?, ?, 1, ?, NOW())`,
          [userId, PUBLISH_POINTS, `发布笔记「${String(title).trim().slice(0, 30)}」获得${PUBLISH_POINTS}积分`]
        );
        await conn.execute(
          'UPDATE users SET points = COALESCE(points, 0) + ? WHERE id = ?',
          [PUBLISH_POINTS, userId]
        );
        await conn.commit();
        awardedPoints = PUBLISH_POINTS;
      } catch (e) {
        await conn.rollback();
        console.error('发放发布积分失败:', e);
      } finally {
        conn.release();
      }
    }

    const [[{ points: totalPoints }]] = await pool.execute(
      'SELECT points FROM users WHERE id = ?', [userId]
    );

    res.json({
      status: 'ok',
      message: awardedPoints > 0 ? `发布成功，+${awardedPoints}积分` : '发布成功',
      data: {
        id: result.insertId,
        awardedPoints,
        totalPoints: totalPoints || 0
      }
    });
  } catch (error) {
    console.error('发布笔记失败:', error);
    res.status(500).json({ status: 'error', message: '发布失败' });
  }
});

// ==================== 点赞 ====================

// 点赞/取消点赞（toggle，需登录）
noteRoutes.post('/:id/like', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const contentId = parseInt(req.params.id);
    if (!contentId) return res.json({ status: 'error', message: '无效的笔记ID' });

    const [notes] = await pool.execute('SELECT id FROM contents WHERE id = ? AND status = 1', [contentId]);
    if (notes.length === 0) return res.json({ status: 'error', message: '笔记不存在' });

    const conn = await pool.getConnection();
    let isLiked;
    try {
      await conn.beginTransaction();
      const [existing] = await conn.execute(
        'SELECT id FROM content_likes WHERE user_id = ? AND content_id = ? FOR UPDATE',
        [userId, contentId]
      );
      if (existing.length > 0) {
        await conn.execute('DELETE FROM content_likes WHERE id = ?', [existing[0].id]);
        await conn.execute('UPDATE contents SET likes = GREATEST(likes - 1, 0) WHERE id = ?', [contentId]);
        isLiked = false;
      } else {
        await conn.execute(
          'INSERT IGNORE INTO content_likes (user_id, content_id) VALUES (?, ?)',
          [userId, contentId]
        );
        await conn.execute('UPDATE contents SET likes = likes + 1 WHERE id = ?', [contentId]);
        isLiked = true;
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }

    const [[{ likes }]] = await pool.execute('SELECT likes FROM contents WHERE id = ?', [contentId]);

    res.json({
      status: 'ok',
      message: isLiked ? '已点赞' : '已取消点赞',
      data: { isLiked, likes }
    });
  } catch (error) {
    console.error('点赞操作失败:', error);
    res.status(500).json({ status: 'error', message: '点赞操作失败' });
  }
});

// ==================== 评论 ====================

// 评论列表（公开，倒序）
noteRoutes.get('/:id/comments', async (req, res) => {
  try {
    const contentId = parseInt(req.params.id);
    if (!contentId) return res.json({ status: 'error', message: '无效的笔记ID' });

    const [rows] = await pool.execute(
      `SELECT cc.id, cc.content, cc.created_at, cc.user_id, u.nickname, u.avatar
       FROM content_comments cc
       LEFT JOIN users u ON cc.user_id = u.id
       WHERE cc.content_id = ?
       ORDER BY cc.id DESC
       LIMIT 200`,
      [contentId]
    );

    res.json({
      status: 'ok',
      data: rows.map(r => ({
        id: r.id,
        content: r.content,
        createdAt: r.created_at,
        time: timeAgo(r.created_at),
        user: {
          id: r.user_id,
          username: r.nickname || '旅友',
          avatar: r.avatar || ''
        }
      }))
    });
  } catch (error) {
    console.error('获取评论失败:', error);
    res.status(500).json({ status: 'error', message: '获取评论失败' });
  }
});

// 发表评论（需登录）
noteRoutes.post('/:id/comments', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const contentId = parseInt(req.params.id);
    const { content } = req.body;

    if (!contentId) return res.json({ status: 'error', message: '无效的笔记ID' });
    if (!content || !String(content).trim()) {
      return res.json({ status: 'error', message: '请输入评论内容' });
    }
    if (String(content).trim().length > 500) {
      return res.json({ status: 'error', message: '评论最多500字' });
    }

    const [notes] = await pool.execute('SELECT id FROM contents WHERE id = ? AND status = 1', [contentId]);
    if (notes.length === 0) return res.json({ status: 'error', message: '笔记不存在' });

    const [result] = await pool.execute(
      'INSERT INTO content_comments (content_id, user_id, content) VALUES (?, ?, ?)',
      [contentId, userId, String(content).trim()]
    );
    await pool.execute('UPDATE contents SET comments = comments + 1 WHERE id = ?', [contentId]);
    const [[{ comments }]] = await pool.execute('SELECT comments FROM contents WHERE id = ?', [contentId]);

    res.json({
      status: 'ok',
      message: '评论成功',
      data: {
        id: result.insertId,
        content: String(content).trim(),
        createdAt: new Date(),
        time: '刚刚',
        user: {
          id: userId,
          username: req.user.nickname || '旅友',
          avatar: req.user.avatar || ''
        },
        totalComments: comments || 0
      }
    });
  } catch (error) {
    console.error('发表评论失败:', error);
    res.status(500).json({ status: 'error', message: '评论失败' });
  }
});

// ==================== 关注（socialRoutes → /api/social） ====================

// 关注/取关（toggle，需登录）
socialRoutes.post('/follow/:userId', userAuth, async (req, res) => {
  try {
    const followerId = req.user.id;
    const followingId = parseInt(req.params.userId);
    if (!followingId) return res.json({ status: 'error', message: '无效的用户ID' });
    if (followingId === followerId) {
      return res.json({ status: 'error', message: '不能关注自己' });
    }

    const [targets] = await pool.execute('SELECT id FROM users WHERE id = ? AND status = 1', [followingId]);
    if (targets.length === 0) return res.json({ status: 'error', message: '用户不存在' });

    const [existing] = await pool.execute(
      'SELECT id FROM user_follows WHERE follower_id = ? AND following_id = ?',
      [followerId, followingId]
    );
    let isFollowed;
    if (existing.length > 0) {
      await pool.execute('DELETE FROM user_follows WHERE id = ?', [existing[0].id]);
      isFollowed = false;
    } else {
      await pool.execute(
        'INSERT IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)',
        [followerId, followingId]
      );
      isFollowed = true;
    }

    res.json({ status: 'ok', message: isFollowed ? '已关注' : '已取消关注', data: { isFollowed } });
  } catch (error) {
    console.error('关注操作失败:', error);
    res.status(500).json({ status: 'error', message: '关注操作失败' });
  }
});

module.exports = { noteRoutes, socialRoutes };
