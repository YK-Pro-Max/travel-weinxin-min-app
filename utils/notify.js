// utils/notify.js
// 消息通知管理器：未读数维护 + 角标同步 + 新消息视觉/声音提示
//
// 职责：
//   - 拉取/缓存未读数（GET /messages/unread-count）
//   - WebSocket message.new 事件 → 刷新未读数 + 震动 + 可选提示音 + 轻提示
//   - 页面通过 onUnreadChange(cb) 订阅未读数变化（profile 入口角标、消息页联动）
//   - WS 断线时 15s 轮询兜底，保证消息最终同步

const apiConfig = require('../config/api.js');
const { get } = require('./request.js');
const wsClient = require('./ws-client.js');
const logger = require('./logger.js');

const POLL_INTERVAL = 15 * 1000;
const UNREAD_STORAGE_KEY = 'msgUnreadCount';

let unreadCount = 0;
let unreadListeners = [];
let pollTimer = null;
let inited = false;

// ==================== 未读数管理 ====================

/**
 * 从服务端刷新未读数并同步角标
 * @returns {Promise<number>}
 */
function refreshUnread() {
  // 未登录（token 已清除）时不发请求，避免轮询在退出登录后持续触发 401
  if (!wx.getStorageSync('token')) return Promise.resolve(unreadCount);
  return get(apiConfig.api.msgCenter.unreadCount, {}, { showError: false })
    .then(res => {
      if (res.data && res.data.status === 'ok' && res.data.data) {
        setUnreadCount(res.data.data.count || 0);
      }
      return unreadCount;
    })
    .catch(err => {
      // 401 说明服务端已认定会话失效（登出/退出所有设备/session 过期/DB 异常），
      // 继续轮询只会每 15s 重复 401：停掉轮询并断开 WS，
      // 并清除死会话（否则 app.onShow 每次切前台都会再触发一次 401）
      if (err && err.statusCode === 401) {
        logger.warn('[Notify] 未读数接口返回 401，停止轮询并清除会话');
        stopPolling();
        wsClient.disconnect();
        try {
          const app = getApp();
          if (app && typeof app.forceLogout === 'function') app.forceLogout();
        } catch (e) { /* ignore */ }
      }
      logger.debug('[Notify] 刷新未读数失败:', err && err.message);
      return unreadCount;
    });
}

function setUnreadCount(count) {
  if (count === unreadCount) return;
  unreadCount = count;
  try { wx.setStorageSync(UNREAD_STORAGE_KEY, count); } catch (e) { /* ignore */ }
  // 通知所有订阅方（profile 入口角标、消息页等）
  unreadListeners.forEach(cb => {
    try { cb(unreadCount); } catch (e) { /* ignore */ }
  });
  // 同步当前页面自定义 tabBar「我的」tab 的红点角标
  syncCurrentTabBarBadge();
}

function getUnreadCount() {
  return unreadCount;
}

/**
 * 页面订阅未读数变化
 * @returns {Function} 取消订阅函数
 */
function onUnreadChange(cb) {
  unreadListeners.push(cb);
  return () => {
    unreadListeners = unreadListeners.filter(l => l !== cb);
  };
}

/**
 * 将未读数同步到当前页面的自定义 tabBar「我的」tab（index=4）
 */
function syncCurrentTabBarBadge() {
  try {
    const pages = getCurrentPages();
    if (!pages.length) return;
    const page = pages[pages.length - 1];
    if (typeof page.getTabBar === 'function') {
      const tabBar = page.getTabBar();
      if (tabBar && typeof tabBar.updateBadge === 'function') {
        tabBar.updateBadge(4, unreadCount > 99 ? '99+' : unreadCount);
      }
    }
  } catch (e) { /* ignore */ }
}

// ==================== 新消息到达处理 ====================

/**
 * WS message.new 事件处理：刷新未读数 + 震动 + 可选声音 + 轻提示
 */
function handleNewMessage(data) {
  logger.debug('[Notify] 收到新消息推送:', data);
  refreshUnread();
  vibrate();
  playNotifySound();
  showToastIfAllowed(data);
}

function vibrate() {
  try {
    wx.vibrateShort({ type: 'medium', fail: () => {} });
  } catch (e) { /* 部分设备不支持 */ }
}

function showToastIfAllowed(data) {
  try {
    const pages = getCurrentPages();
    const current = pages.length ? pages[pages.length - 1].route : '';
    // 已在消息页时不弹 toast（页面自己会刷新列表）
    if (current === 'pages/messages/messages') return;
    const title = (data && data.title) || '收到新消息';
    wx.showToast({ title: `📩 ${title}`, icon: 'none', duration: 2000 });
  } catch (e) { /* ignore */ }
}

// ==================== 提示音（运行时合成，无需音频资源文件） ====================

let audioCtx = null;
let soundEnabledCache = null;

/**
 * 声音提示开关（设置页可关闭），默认开启
 */
function isSoundEnabled() {
  if (soundEnabledCache === null) {
    const v = wx.getStorageSync('msgSoundEnabled');
    soundEnabledCache = v === '' ? true : !!v;
  }
  return soundEnabledCache;
}

function setSoundEnabled(enabled) {
  soundEnabledCache = !!enabled;
  try { wx.setStorageSync('msgSoundEnabled', !!enabled); } catch (e) { /* ignore */ }
}

/**
 * 播放提示音：首次调用时合成一段 880Hz 短促"嘀"声（WAV）写入用户目录
 */
function playNotifySound() {
  if (!isSoundEnabled()) return;
  try {
    ensureSoundFile((filePath) => {
      if (!filePath) return;
      if (!audioCtx) {
        audioCtx = wx.createInnerAudioContext();
        audioCtx.volume = 0.6;
      }
      audioCtx.src = filePath;
      audioCtx.play();
    });
  } catch (e) {
    logger.debug('[Notify] 播放提示音失败:', e.message);
  }
}

function ensureSoundFile(cb) {
  const fs = wx.getFileSystemManager();
  const filePath = `${wx.env.USER_DATA_PATH}/notify-beep.wav`;
  fs.access({
    path: filePath,
    success: () => cb(filePath),
    fail: () => {
      try {
        const base64 = wavToBase64(generateBeepWav());
        fs.writeFile({
          filePath,
          data: base64,
          encoding: 'base64',
          success: () => cb(filePath),
          fail: () => cb(null)
        });
      } catch (e) {
        cb(null);
      }
    }
  });
}

function generateBeepWav() {
  const sampleRate = 8000;
  const numSamples = Math.floor(sampleRate * 0.15); // 150ms
  const dataSize = numSamples * 2; // 16-bit mono
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);  // PCM
  view.setUint16(22, 1, true);  // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const fade = 1 - i / numSamples; // 淡出防爆音
    const sample = Math.sin(2 * Math.PI * 880 * t) * 0.5 * fade;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return buffer;
}

function wavToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    result += chars[b1 >> 2];
    result += chars[((b1 & 3) << 4) | (b2 >> 4)];
    result += i + 1 < bytes.length ? chars[((b2 & 15) << 2) | (b3 >> 6)] : '=';
    result += i + 2 < bytes.length ? chars[b3 & 63] : '=';
  }
  return result;
}

// ==================== 初始化与轮询兜底 ====================

/**
 * 初始化：登录态下连接 WS、订阅新消息事件、启动轮询兜底。
 * 在 app.js onLaunch / 登录成功后调用（幂等）。
 */
function init() {
  const token = wx.getStorageSync('token');
  if (!token) return;
  if (inited) {
    // 已初始化过（如登录态恢复），仅确保 WS 连接与轮询兜底在运行
    wsClient.resetForRelogin();
    wsClient.connect();
    startPolling();
    return;
  }
  inited = true;

  // 恢复缓存值，避免首帧角标闪 0
  const cached = wx.getStorageSync(UNREAD_STORAGE_KEY);
  if (typeof cached === 'number') unreadCount = cached;

  wsClient.on('message.new', handleNewMessage);
  wsClient.on('auth.success', () => refreshUnread());
  wsClient.connect();
  startPolling();
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    // WS 已认证在线时降频为 60s（WS 毫秒级推送为主），断线时 15s 兜底
    if (wsClient.authenticated) return; // WS 正常时跳过本轮
    refreshUnread();
  }, POLL_INTERVAL);
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

module.exports = {
  init,
  refreshUnread,
  setUnreadCount,
  getUnreadCount,
  onUnreadChange,
  syncCurrentTabBarBadge,
  isSoundEnabled,
  setSoundEnabled,
  startPolling,
  stopPolling
};
