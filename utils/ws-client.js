// utils/ws-client.js
// 小程序端 WebSocket 客户端：连接后端 /ws 通道，接收实时消息推送
// （组队申请、申请结果等 message.new 事件），支撑"我的消息"3秒内同步
//
// 特性：
//   - 连接后自动携带 token 认证（服务端 JWT 校验绑定 userId）
//   - 25s 心跳保活，断线指数退避自动重连（1s→2s→…→60s 封顶）
//   - 事件订阅制：on(type, cb) / off(type, cb)
//   - 未登录时不连接，登录成功后由 notify.js 触发连接

const logger = require('./logger.js');

const HEARTBEAT_INTERVAL = 25 * 1000;
const MAX_RECONNECT_DELAY = 60 * 1000;

class WsClient {
  constructor() {
    this.socket = null;
    this.connected = false;
    this.authenticated = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.listeners = new Map(); // type -> Set<cb>
    this.manualClosed = false;
  }

  /**
   * 建立 WS 连接（已连接时幂等返回）
   */
  async connect() {
    if (this.connected || this.socket) return;

    const token = wx.getStorageSync('token');
    if (!token) {
      logger.debug('[WS] 未登录，跳过连接');
      return;
    }

    this.manualClosed = false;

    try {
      // 复用 request 模块探测到的可用后端地址，http→ws
      const request = require('./request.js');
      const baseURL = await request.getWorkingBaseURL();
      // http://host:3000/api → ws://host:3000/ws
      const wsURL = baseURL
        .replace(/^http/, 'ws')
        .replace(/\/api$/, '') + '/ws?role=miniapp';

      logger.debug('[WS] 正在连接:', wsURL);

      this.socket = wx.connectSocket({
        url: wsURL,
        fail: (err) => {
          logger.warn('[WS] 连接发起失败:', err && err.errMsg);
          this.socket = null;
          this.scheduleReconnect();
        }
      });

      if (!this.socket) return;

      this.socket.onOpen(() => {
        logger.debug('[WS] 连接成功，发送认证');
        this.connected = true;
        this.reconnectAttempts = 0;
        this.send({ type: 'auth', data: { token } });
        this.startHeartbeat();
      });

      this.socket.onMessage((res) => {
        let msg = null;
        try { msg = JSON.parse(res.data); } catch (e) { return; }
        this.dispatch(msg);
      });

      this.socket.onClose(() => {
        logger.debug('[WS] 连接关闭');
        this.connected = false;
        this.authenticated = false;
        this.socket = null;
        this.stopHeartbeat();
        if (!this.manualClosed) this.scheduleReconnect();
      });

      this.socket.onError((err) => {
        logger.warn('[WS] 连接错误:', err && err.errMsg);
        // onClose 会跟着触发，重连逻辑在 onClose 里处理
      });
    } catch (e) {
      logger.warn('[WS] 连接异常:', e && e.message);
      this.scheduleReconnect();
    }
  }

  send(payload) {
    if (this.socket && this.connected) {
      this.socket.send({
        data: JSON.stringify(payload),
        fail: () => {}
      });
    }
  }

  /**
   * 服务端认证成功后由 auth.success 消息标记
   */
  markAuthenticated() {
    this.authenticated = true;
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.send({ type: 'ping' });
    }, HEARTBEAT_INTERVAL);
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  scheduleReconnect() {
    if (this.manualClosed || this.reconnectTimer) return;
    this.reconnectAttempts++;
    // 指数退避：1s, 2s, 4s, 8s ... 60s 封顶
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts - 1), MAX_RECONNECT_DELAY);
    logger.debug(`[WS] ${delay}ms 后进行第 ${this.reconnectAttempts} 次重连`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  /**
   * 订阅事件
   * @param {string} type - 消息类型，如 'message.new'、'auth.success'
   * @param {Function} cb
   */
  on(type, cb) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type).add(cb);
  }

  off(type, cb) {
    const set = this.listeners.get(type);
    if (set) set.delete(cb);
  }

  dispatch(msg) {
    if (!msg || !msg.type) return;

    if (msg.type === 'auth.success') {
      this.authenticated = true;
      logger.debug('[WS] 认证成功 userId=', msg.data && msg.data.userId);
    } else if (msg.type === 'auth.failed') {
      this.authenticated = false;
      logger.warn('[WS] 认证失败:', msg.data && msg.data.reason);
      // token 失效：不再重连，等待重新登录后触发
      this.manualClosed = true;
      this.closeSocket();
      return;
    }

    const set = this.listeners.get(msg.type);
    if (set) {
      set.forEach(cb => {
        try { cb(msg.data || {}); } catch (e) {
          logger.error('[WS] 事件回调异常:', e.message);
        }
      });
    }
  }

  closeSocket() {
    if (this.socket) {
      try { this.socket.close({}); } catch (e) { /* ignore */ }
      this.socket = null;
    }
    this.connected = false;
    this.authenticated = false;
    this.stopHeartbeat();
  }

  /**
   * 主动断开（登出时调用），并停止重连
   */
  disconnect() {
    this.manualClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeSocket();
  }

  /**
   * 登录成功/恢复登录态后重新允许连接
   */
  resetForRelogin() {
    this.manualClosed = false;
    this.reconnectAttempts = 0;
  }
}

// 全局单例
module.exports = new WsClient();
