/**
 * 消息中心路由 - 我的消息（组队申请/申请结果/系统通知）
 *
 * 挂载于 /api/messages（必须在 index.js 中旧版消息路由之前注册，
 * 避免 GET /api/messages/:userId 吞掉 /list、/unread-count 等新路径）
 *
 * 实时同步机制：
 *   搭子页面提交组队申请 → POST /team-apply 同步写库（<3s）
 *   → WebSocket notifyUser 推送 message.new 给接收方（在线时毫秒级到达）
 *   → 客户端 WS 断线时由 15s 轮询 /unread-count 兜底
 */
const express = require('express');
const pool = require('../config/db');
const { userAuth } = require('../middleware/auth');
const wsServer = require('../services/wsServer');

const router = express.Router();

// mysql2 .execute() 不展开数组参数，IN 子句占位符需手动拼接
const placeholders = (n) => Array(n).fill('?').join(',');

/**
 * 组队申请消息的 payload 结构：
 * {
 *   teamId, destination, travelTime,   // 组队上下文
 *   applyInfo                           // 申请人补充信息（MBTI/性别等，可扩展）
 * }
 */

// ==================== 消息列表（分页，时间倒序） ====================
router.get('/list', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize) || 20, 1), 50);
    const offset = (page - 1) * pageSize;
    const type = req.query.type || ''; // 可选类型过滤

    let whereClause = 'WHERE user_id = ?';
    const params = [userId];
    if (type) {
      whereClause += ' AND type = ?';
      params.push(type);
    }

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM user_messages ${whereClause}`,
      params
    );

    const [rows] = await pool.execute(
      `SELECT id, peer_id, peer_name, peer_avatar, direction, type, title, content,
              payload, action_status, is_read, read_at, created_at
       FROM user_messages ${whereClause}
       ORDER BY created_at DESC, id DESC
       LIMIT ${pageSize} OFFSET ${offset}`,
      params
    );

    const [[{ unreadCount }]] = await pool.execute(
      'SELECT COUNT(*) AS unreadCount FROM user_messages WHERE user_id = ? AND is_read = 0',
      [userId]
    );

    res.json({
      status: 'ok',
      data: {
        list: rows.map(formatMessage),
        total,
        page,
        pageSize,
        hasMore: offset + rows.length < total,
        unreadCount
      }
    });
  } catch (error) {
    console.error('获取消息列表失败:', error);
    res.status(500).json({ status: 'error', message: '获取消息列表失败', error: error.message });
  }
});

// ==================== 未读消息数（角标轮询） ====================
router.get('/unread-count', userAuth, async (req, res) => {
  try {
    const [[{ count }]] = await pool.execute(
      'SELECT COUNT(*) AS count FROM user_messages WHERE user_id = ? AND is_read = 0',
      [req.user.id]
    );
    res.json({ status: 'ok', data: { count } });
  } catch (error) {
    console.error('获取未读数失败:', error);
    res.status(500).json({ status: 'error', message: '获取未读数失败', error: error.message });
  }
});

// ==================== 标记已读（单条/批量/全部） ====================
router.put('/read', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { ids, all } = req.body || {};

    if (all === true) {
      await pool.execute(
        'UPDATE user_messages SET is_read = 1, read_at = NOW() WHERE user_id = ? AND is_read = 0',
        [userId]
      );
    } else if (Array.isArray(ids) && ids.length > 0) {
      // 数量安全上限，防止超大 IN 列表
      const safeIds = ids.map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 200);
      if (safeIds.length === 0) {
        return res.json({ status: 'error', message: '无效的消息 id' });
      }
      await pool.execute(
        `UPDATE user_messages SET is_read = 1, read_at = NOW()
         WHERE user_id = ? AND is_read = 0 AND id IN (${placeholders(safeIds.length)})`,
        [userId, ...safeIds]
      );
    } else {
      return res.json({ status: 'error', message: '请传入 ids 数组或 all=true' });
    }

    const [[{ count }]] = await pool.execute(
      'SELECT COUNT(*) AS count FROM user_messages WHERE user_id = ? AND is_read = 0',
      [userId]
    );
    res.json({ status: 'ok', message: '已标记为已读', data: { unreadCount: count } });
  } catch (error) {
    console.error('标记已读失败:', error);
    res.status(500).json({ status: 'error', message: '标记已读失败', error: error.message });
  }
});

// ==================== 提交组队申请（搭子页面入口） ====================
/**
 * body: {
 *   peerId?: number       // 对方真实用户id（mock 数据无真实 id 时可缺省）
 *   peerName: string      // 对方昵称（展示用快照）
 *   peerAvatar?: string
 *   teamId?: number       // 关联队伍 id（如有）
 *   destination: string   // 目的地
 *   travelTime?: string   // 出行时间
 *   content?: string      // 申请留言
 *   applyInfo?: object    // 申请人补充信息
 * }
 *
 * 行为：
 *   - peerId 为有效真实用户且 != 申请人：给对方写入未读申请消息（带接受/拒绝按钮）
 *     并 WebSocket 实时推送；给申请人写入发出记录（自动已读，显示处理状态）
 *   - peerId 缺失/无效/指向自己（mock 数据场景）：仅写入申请人的发出记录，
 *     保证申请动作立即同步到"我的消息"（<3s）
 */
router.post('/team-apply', userAuth, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const applicant = req.user;
    const {
      peerId, peerName = '', peerAvatar = '',
      teamId = null, destination = '', travelTime = '',
      content = '', applyInfo = {}
    } = req.body || {};

    if (!destination && !content) {
      connection.release();
      return res.json({ status: 'error', message: '申请内容不能为空' });
    }

    // 校验对方是否为有效真实用户（排除 mock 数据/自己）
    let validPeer = null;
    const pid = parseInt(peerId);
    if (Number.isInteger(pid) && pid > 0 && pid !== applicant.id) {
      const [peers] = await connection.execute(
        'SELECT id, nickname, avatar FROM users WHERE id = ? AND status = 1',
        [pid]
      );
      if (peers.length > 0) validPeer = peers[0];
    }

    const applyContent = content ||
      (travelTime
        ? `申请加入你的${destination}之旅（${travelTime}）`
        : `申请加入你的${destination}之旅`);
    const payloadJson = JSON.stringify({
      teamId: teamId ? Number(teamId) : null,
      destination,
      travelTime,
      applyInfo: {
        mbti: applicant.mbti || '',
        university: applicant.university || '',
        gender: applicant.gender || '',
        ...applyInfo
      }
    });

    await connection.beginTransaction();

    // 1) 申请人的"发出"记录（自动已读，显示处理状态）
    const [outResult] = await connection.execute(
      `INSERT INTO user_messages
         (user_id, peer_id, peer_name, peer_avatar, direction, type, title, content, payload, action_status, is_read)
       VALUES (?, ?, ?, ?, 1, 'team_apply', '组队申请已发送', ?, ?, 'pending', 1)`,
      [applicant.id, validPeer ? validPeer.id : null,
       validPeer ? validPeer.nickname : peerName,
       validPeer ? (validPeer.avatar || '') : peerAvatar,
       applyContent, payloadJson]
    );
    // 把发出记录 id 写入 payload，供后续接受/拒绝时精准回写状态
    const payloadWithRef = JSON.stringify({
      ...JSON.parse(payloadJson),
      applyMessageId: outResult.insertId
    });
    if (validPeer) {
      await connection.execute(
        'UPDATE user_messages SET payload = ? WHERE id = ?',
        [payloadWithRef, outResult.insertId]
      );
    }

    // 2) 对方的"收到"记录（未读，带接受/拒绝按钮；payload 带 applyMessageId 供状态回写）
    let inboxMessageId = null;
    if (validPeer) {
      const applicantName = applicant.nickname || `用户${applicant.id}`;
      const [inResult] = await connection.execute(
        `INSERT INTO user_messages
           (user_id, peer_id, peer_name, peer_avatar, direction, type, title, content, payload, action_status, is_read)
         VALUES (?, ?, ?, ?, 0, 'team_apply', '收到组队申请', ?, ?, 'pending', 0)`,
        [validPeer.id, applicant.id, applicantName, applicant.avatar || '',
         `${applicantName} 申请加入你的${destination}之旅`, payloadWithRef]
      );
      inboxMessageId = inResult.insertId;
    }

    await connection.commit();

    // 3) WebSocket 实时推送（在线时毫秒级到达，离线由轮询兜底）
    if (validPeer) {
      wsServer.notifyUser(validPeer.id, {
        type: 'message.new',
        data: {
          messageId: inboxMessageId,
          msgType: 'team_apply',
          title: '收到组队申请',
          content: `${applicant.nickname || `用户${applicant.id}`} 申请加入你的${destination}之旅`,
          senderName: applicant.nickname || `用户${applicant.id}`,
          timestamp: Date.now()
        }
      });
    }

    connection.release();
    res.json({
      status: 'ok',
      message: '组队申请已发送',
      data: {
        messageId: outResult.insertId,
        deliveredToPeer: !!validPeer,
        createdAt: new Date().toISOString()
      }
    });
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
      connection.release();
    }
    console.error('提交组队申请失败:', error);
    res.status(500).json({ status: 'error', message: '提交组队申请失败', error: error.message });
  }
});

// ==================== 处理组队申请（接受/拒绝） ====================
/**
 * body: { messageId, action: 'accept' | 'reject' }
 * 幂等：仅 action_status = pending 的收到申请可处理，重复处理返回提示
 */
router.post('/apply/action', userAuth, async (req, res) => {
  let connection = null;
  try {
    connection = await pool.getConnection();
    const userId = req.user.id;
    const { messageId, action } = req.body || {};

    if (!messageId || !['accept', 'reject'].includes(action)) {
      connection.release();
      return res.json({ status: 'error', message: '参数错误' });
    }

    const [messages] = await connection.execute(
      `SELECT * FROM user_messages WHERE id = ? AND user_id = ? FOR UPDATE`,
      [parseInt(messageId), userId]
    );
    if (messages.length === 0) {
      connection.release();
      return res.json({ status: 'error', message: '消息不存在' });
    }

    const msg = messages[0];
    if (msg.type !== 'team_apply' || msg.direction !== 0) {
      connection.release();
      return res.json({ status: 'error', message: '该消息不是可处理的组队申请' });
    }
    if (msg.action_status !== 'pending') {
      connection.release();
      return res.json({ status: 'error', message: '该申请已处理过，请勿重复操作' });
    }

    let peer = null;
    if (msg.peer_id) {
      const [peers] = await connection.execute(
        'SELECT id, nickname, avatar FROM users WHERE id = ?',
        [msg.peer_id]
      );
      if (peers.length > 0) peer = peers[0];
    }

    const accepted = action === 'accept';
    const newStatus = accepted ? 'accepted' : 'rejected';
    const resultTitle = accepted ? '组队申请已通过' : '组队申请被拒绝';
    const myName = req.user.nickname || `用户${userId}`;

    await connection.beginTransaction();

    // 1) 更新申请消息状态（接受时同步更新申请人发出的那条记录状态）
    await connection.execute(
      'UPDATE user_messages SET action_status = ? WHERE id = ?',
      [newStatus, msg.id]
    );
    if (peer) {
      // 精准回写申请人侧镜像记录的状态（team-apply 时已将 applyMessageId 写入 payload）
      let applyMessageId = NaN;
      try { applyMessageId = parseInt(JSON.parse(msg.payload || '{}').applyMessageId); } catch (e) { /* ignore */ }
      if (Number.isInteger(applyMessageId) && applyMessageId > 0) {
        await connection.execute(
          `UPDATE user_messages SET action_status = ?
           WHERE id = ? AND user_id = ? AND direction = 1 AND action_status = 'pending'`,
          [newStatus, applyMessageId, peer.id]
        );
      }

      // 2) 给申请人写结果通知消息（未读）
      await connection.execute(
        `INSERT INTO user_messages
           (user_id, peer_id, peer_name, peer_avatar, direction, type, title, content, payload, action_status, is_read)
         VALUES (?, ?, ?, ?, 0, 'team_apply_result', ?, ?, ?, 'none', 0)`,
        [peer.id, userId, myName, req.user.avatar || '',
         resultTitle,
         accepted
           ? `${myName} 已接受你的组队申请，快去聊聊行程吧！`
           : `${myName} 婉拒了你的组队申请`,
         msg.payload || '{}']
      );
    }

    // 3) 处理动作自动将该消息标记已读
    await connection.execute(
      'UPDATE user_messages SET is_read = 1, read_at = NOW() WHERE id = ? AND is_read = 0',
      [msg.id]
    );

    await connection.commit();

    // 4) WebSocket 实时通知申请人
    if (peer) {
      wsServer.notifyUser(peer.id, {
        type: 'message.new',
        data: {
          messageId: msg.id,
          msgType: 'team_apply_result',
          title: resultTitle,
          content: accepted
            ? `${myName} 已接受你的组队申请，快去聊聊行程吧！`
            : `${myName} 婉拒了你的组队申请`,
          senderName: myName,
          timestamp: Date.now()
        }
      });
    }

    connection.release();
    res.json({
      status: 'ok',
      message: accepted ? '已接受组队申请' : '已拒绝组队申请',
      data: { actionStatus: newStatus }
    });
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
      connection.release();
    }
    console.error('处理组队申请失败:', error);
    res.status(500).json({ status: 'error', message: '处理组队申请失败', error: error.message });
  }
});

// ==================== 格式化 ====================
function formatMessage(row) {
  let payload = {};
  try { payload = JSON.parse(row.payload || '{}'); } catch (e) { payload = {}; }
  return {
    id: row.id,
    peerId: row.peer_id,
    peerName: row.peer_name || '',
    peerAvatar: row.peer_avatar || '',
    direction: row.direction, // 0=收到 1=发出
    type: row.type,
    title: row.title,
    content: row.content,
    payload,
    actionStatus: row.action_status, // none/pending/accepted/rejected
    isRead: !!row.is_read,
    createdAt: row.created_at
  };
}

module.exports = router;
