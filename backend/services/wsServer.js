/**
 * 访山河 · WebSocket 实时推送服务
 * 管理员操作公益任务后，实时通知所有小程序端更新数据
 * 支持登录状态实时监测
 *
 * 架构说明：
 *   - 使用原生 ws 库（WebSocket 标准协议，微信小程序原生支持）
 *   - 服务端维护连接池，按角色分类（admin / miniapp）
 *   - 支持已认证用户绑定（auth 消息携带 token）
 *   - 心跳检测防止断连
 *   - 无数据时最小化带宽消耗
 *
 * 消息类型：
 *   { type: 'auth',             data: { token } }                      // 客户端认证
 *   { type: 'auth.success',     data: { userId, clientId } }            // 认证成功
 *   { type: 'auth.failed',      data: { reason } }                      // 认证失败
 *   { type: 'user.login',       data: { userId, nickname, timestamp } } // 用户上线通知
 *   { type: 'user.logout',      data: { userId, timestamp } }           // 用户下线通知
 *   { type: 'session.revoked',  data: { reason } }                      // 会话被撤销
 *   { type: 'security.alert',   data: { userId, riskLevel, reasons } }  // 安全告警
 *   { type: 'task.created',     data: { taskId, title } }
 *   { type: 'task.updated',     data: { taskId, title } }
 *   { type: 'task.status_changed', data: { taskId, title, status } }
 *   { type: 'task.submission_reviewed', data: { submissionId, status } }
 *   { type: 'task.sync',        data: { tasks: [...], timestamp } }
 *   { type: 'ping' }
 *   { type: 'pong' }
 *   { type: 'welcome',          data: { clientId, serverTime } }
 */

const { WebSocketServer } = require('ws');

const jwt = require('jsonwebtoken');

// 客户端连接池
const clients = new Map(); // clientId -> { ws, role, userId, username, connectedAt, lastHeartbeat }

let clientIdCounter = 0;
let wss = null;

// JWT_SECRET 延迟加载（避免循环依赖）
const getJwtSecret = () => {
  return process.env.JWT_SECRET || 'default_jwt_secret_key_change_me';
};

/**
 * 初始化 WebSocket 服务器
 * @param {import('http').Server} server - HTTP 服务器实例
 * @returns {object} wss
 */
function initWSServer(server) {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const clientId = ++clientIdCounter;
    const clientIP = req.socket.remoteAddress || 'unknown';
    
    // 从查询参数确定角色（admin 或 miniapp）
    const url = new URL(req.url, `http://${req.headers.host}`);
    const role = url.searchParams.get('role') || 'miniapp';

    const clientData = {
      ws,
      role,
      userId: null,
      username: null,
      authenticated: false,
      connectedAt: Date.now(),
      lastHeartbeat: Date.now(),
      ip: clientIP
    };

    clients.set(clientId, clientData);

    console.log(`[WS] 客户端连接: ${clientId}, role=${role}, ip=${clientIP}, 当前在线: ${clients.size}`);

    // 发送欢迎消息
    sendTo(clientId, {
      type: 'welcome',
      data: {
        clientId,
        serverTime: Date.now()
      }
    });

    // 处理消息（目前主要接收心跳 ping）
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === 'auth') {
          // 客户端认证：验证JWT token
          handleClientAuth(clientId, msg.data);
        } else if (msg.type === 'ping') {
          // 更新心跳
          const client = clients.get(clientId);
          if (client) {
            client.lastHeartbeat = Date.now();
          }
          sendTo(clientId, { type: 'pong', data: { serverTime: Date.now() } });
        }
      } catch (e) {
        // 忽略无效消息
      }
    });

    // 处理断开
    ws.on('close', () => {
      clients.delete(clientId);
      console.log(`[WS] 客户端断开: ${clientId}, 当前在线: ${clients.size}`);
    });

    ws.on('error', (err) => {
      console.error(`[WS] 客户端 ${clientId} 错误:`, err.message);
      clients.delete(clientId);
    });
  });

  // 心跳检测：每30秒检查一次，超过90秒无心跳的断开
  setInterval(() => {
    const now = Date.now();
    const timeout = 90 * 1000;
    for (const [id, client] of clients) {
      if (now - client.lastHeartbeat > timeout) {
        console.log(`[WS] 心跳超时，断开客户端: ${id}`);
        client.ws.terminate();
        clients.delete(id);
      }
    }
  }, 30000);

  console.log('[WS] WebSocket 服务器初始化完成，路径: /ws');
  return wss;
}

/**
 * 发送消息给指定客户端
 * @param {number} clientId
 * @param {object} data
 */
function sendTo(clientId, data) {
  const client = clients.get(clientId);
  if (client && client.ws.readyState === 1) { // WebSocket.OPEN = 1
    try {
      client.ws.send(JSON.stringify(data));
    } catch (e) {
      console.error(`[WS] 发送消息给 ${clientId} 失败:`, e.message);
    }
  }
}

/**
 * 广播消息给所有小程序端客户端
 * @param {object} data - 消息内容
 */
function broadcastToMiniApp(data) {
  let count = 0;
  for (const [id, client] of clients) {
    if (client.role === 'miniapp' && client.ws.readyState === 1) {
      try {
        client.ws.send(JSON.stringify(data));
        count++;
      } catch (e) {
        console.error(`[WS] 广播消息给 ${id} 失败:`, e.message);
      }
    }
  }
  if (count > 0) {
    console.log(`[WS] 广播消息到 ${count} 个小程序客户端: type=${data.type}`);
  }
}

/**
 * 广播消息给所有管理员端客户端
 */
function broadcastToAdmin(data) {
  let count = 0;
  for (const [id, client] of clients) {
    if (client.role === 'admin' && client.ws.readyState === 1) {
      try {
        client.ws.send(JSON.stringify(data));
        count++;
      } catch (e) {
        console.error(`[WS] 广播消息给 ${id} 失败:`, e.message);
      }
    }
  }
  if (count > 0) {
    console.log(`[WS] 广播消息到 ${count} 个管理员客户端`);
  }
}

/** 广播给所有客户端 */
function broadcastAll(data) {
  broadcastToMiniApp(data);
  broadcastToAdmin(data);
}

// ==================== 业务事件通知 ====================

/**
 * 通知：公益任务已创建
 */
function notifyTaskCreated(task) {
  broadcastToMiniApp({
    type: 'task.created',
    data: {
      taskId: task.id,
      title: task.title,
      timestamp: Date.now()
    }
  });
}

/**
 * 通知：公益任务已更新
 */
function notifyTaskUpdated(task, changes) {
  broadcastToMiniApp({
    type: 'task.updated',
    data: {
      taskId: task.id,
      title: task.title,
      changes: changes || {},
      timestamp: Date.now()
    }
  });
}

/**
 * 通知：公益任务状态变更（上架/下架）
 */
function notifyTaskStatusChanged(taskId, title, status) {
  broadcastToMiniApp({
    type: 'task.status_changed',
    data: {
      taskId,
      title,
      status, // 1=启用, 0=下架
      timestamp: Date.now()
    }
  });
}

/**
 * 通知：任务提交已审核
 */
function notifySubmissionReviewed(submissionId, taskId, userId, newStatus) {
  broadcastToMiniApp({
    type: 'task.submission_reviewed',
    data: {
      submissionId,
      taskId,
      userId,
      status: newStatus, // 2=通过, 3=拒绝
      timestamp: Date.now()
    }
  });
  // 同时通知管理员端更新审核计数
  broadcastToAdmin({
    type: 'task.submission_reviewed_admin',
    data: {
      submissionId,
      status: newStatus,
      timestamp: Date.now()
    }
  });
}

/**
 * 全局同步通知（强制客户端刷新）
 */
function notifyFullSync() {
  broadcastToMiniApp({
    type: 'task.full_sync',
    data: {
      reason: 'admin_operation',
      timestamp: Date.now()
    }
  });
}

/**
 * 获取在线统计
 */
function getStats() {
  let miniappCount = 0;
  let adminCount = 0;
  for (const [, client] of clients) {
    if (client.role === 'miniapp') miniappCount++;
    else if (client.role === 'admin') adminCount++;
  }
  return {
    total: clients.size,
    miniapp: miniappCount,
    admin: adminCount
  };
}

/**
 * 处理客户端认证
 */
const handleClientAuth = (clientId, data) => {
  const client = clients.get(clientId);
  if (!client || !data || !data.token) {
    sendTo(clientId, { type: 'auth.failed', data: { reason: '无效的认证信息' } });
    return;
  }

  try {
    const decoded = jwt.verify(data.token, getJwtSecret());
    if (decoded && decoded.userId) {
      client.userId = decoded.userId;
      client.username = decoded.nickname || decoded.phone || 'unknown';
      client.authenticated = true;

      sendTo(clientId, {
        type: 'auth.success',
        data: { userId: decoded.userId, clientId }
      });

      // 通知管理员有新用户上线
      broadcastToAdmin({
        type: 'user.login',
        data: {
          userId: decoded.userId,
          nickname: client.username,
          timestamp: Date.now()
        }
      });

      console.log(`[WS] 客户端 ${clientId} 认证成功: userId=${decoded.userId}, name=${client.username}`);
    } else {
      sendTo(clientId, { type: 'auth.failed', data: { reason: '令牌无效' } });
    }
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      sendTo(clientId, { type: 'auth.failed', data: { reason: '令牌已过期' } });
    } else {
      sendTo(clientId, { type: 'auth.failed', data: { reason: '认证失败' } });
    }
  }
};

/**
 * 通知用户会话已撤销（强制下线）
 */
const notifySessionRevoked = (userId, reason = '会话已失效') => {
  for (const [id, client] of clients) {
    if (client.userId === userId && client.authenticated) {
      sendTo(id, {
        type: 'session.revoked',
        data: { reason, timestamp: Date.now() }
      });
    }
  }
};

/**
 * 安全告警通知管理员
 */
const notifySecurityAlert = (userId, riskLevel, reasons) => {
  broadcastToAdmin({
    type: 'security.alert',
    data: {
      userId,
      riskLevel,
      reasons,
      timestamp: Date.now()
    }
  });
};

/**
 * 实时推送消息给指定用户的所有已连接客户端
 * @param {number} userId
 * @param {object} data - { type, data }
 * @returns {number} 实际送达的连接数
 */
const notifyUser = (userId, data) => {
  const targets = findClientsByUserId(userId);
  let count = 0;
  for (const t of targets) {
    sendTo(t.clientId, data);
    count++;
  }
  if (count > 0) {
    console.log(`[WS] 已推送 type=${data.type} 给用户 ${userId}（${count} 个连接）`);
  }
  return count;
};

/**
 * 根据用户ID查找已连接的客户端
 */
const findClientsByUserId = (userId) => {
  const result = [];
  for (const [id, client] of clients) {
    if (client.userId === userId && client.authenticated) {
      result.push({ clientId: id, ...client });
    }
  }
  return result;
};

/**
 * 强制断开指定用户的所有连接
 */
const disconnectUser = (userId) => {
  let count = 0;
  for (const [id, client] of clients) {
    if (client.userId === userId) {
      notifySessionRevoked(userId, '管理员已强制下线');
      setTimeout(() => {
        try { client.ws.terminate(); } catch (e) { /* ignore */ }
      }, 500);
      clients.delete(id);
      count++;
    }
  }
  return count;
};

/**
 * 获取在线用户列表
 */
const getOnlineUsers = () => {
  const users = new Map();
  for (const [, client] of clients) {
    if (client.authenticated && client.userId) {
      users.set(client.userId, {
        userId: client.userId,
        username: client.username,
        role: client.role,
        connectedAt: client.connectedAt,
        lastHeartbeat: client.lastHeartbeat,
        ip: client.ip
      });
    }
  }
  return Array.from(users.values());
};

/**
 * 获取认证在线用户统计
 */
const getAuthStats = () => {
  let authenticatedClients = 0;
  const baseStats = getStats();
  for (const [, client] of clients) {
    if (client.authenticated) {
      authenticatedClients++;
    }
  }
  return {
    ...baseStats,
    authenticated: authenticatedClients,
    onlineUsers: getOnlineUsers().length
  };
};

module.exports = {
  initWSServer,
  sendTo,
  broadcastToMiniApp,
  broadcastToAdmin,
  broadcastAll,
  notifyTaskCreated,
  notifyTaskUpdated,
  notifyTaskStatusChanged,
  notifySubmissionReviewed,
  notifyFullSync,
  notifySessionRevoked,
  notifySecurityAlert,
  notifyUser,
  findClientsByUserId,
  disconnectUser,
  getOnlineUsers,
  getStats,
  getAuthStats
};
