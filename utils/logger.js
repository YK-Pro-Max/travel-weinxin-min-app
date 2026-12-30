// utils/logger.js
// 日志埋点与错误监控模块
// 支持：调试日志、请求日志、错误收集、性能监控、日志上报

const LOG_LEVELS = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3
};

const config = {
  level: LOG_LEVELS.DEBUG,
  maxLogCount: 1000,
  enableReport: true,
  reportInterval: 60000, // 60秒批量上报
  reportEndpoint: '/api/logs/report'
};

// 日志缓冲区
let logBuffer = {
  requests: [],
  errors: [],
  performance: [],
  pageViews: [],
  custom: []
};

// 性能标记存储
const performanceMarks = {};

// 获取当前环境信息
const getEnvInfo = () => {
  try {
    // 优先新版拆分接口，避免 getSystemInfoSync 废弃告警；老基础库回退旧接口
    const systemInfo = (typeof wx.getDeviceInfo === 'function')
      ? Object.assign({}, wx.getDeviceInfo() || {}, (typeof wx.getAppBaseInfo === 'function' ? wx.getAppBaseInfo() : {}))
      : wx.getSystemInfoSync();
    const accountInfo = wx.getAccountInfoSync ? wx.getAccountInfoSync() : {};
    return {
      platform: systemInfo.platform,
      system: systemInfo.system,
      wechatVersion: systemInfo.version,
      SDKVersion: systemInfo.SDKVersion,
      model: systemInfo.model,
      brand: systemInfo.brand,
      envVersion: accountInfo.miniProgram?.envVersion || 'develop',
      appId: accountInfo.miniProgram?.appId || ''
    };
  } catch (e) {
    return { platform: 'unknown' };
  }
};

const getTimestamp = () => new Date().toISOString();

const formatLog = (type, level, message, data = {}) => ({
  type,
  level,
  message,
  data,
  timestamp: getTimestamp(),
  pagePath: getCurrentPagePath(),
  envInfo: getEnvInfo()
});

const getCurrentPagePath = () => {
  try {
    const pages = getCurrentPages();
    if (pages.length > 0) {
      return pages[pages.length - 1].route;
    }
  } catch (e) {}
  return 'app';
};

// --- 调试日志 ---
const debug = (message, data = {}) => {
  if (config.level <= LOG_LEVELS.DEBUG) {
    console.log(`[DEBUG] ${message}`, data);
  }
};

const info = (message, data = {}) => {
  if (config.level <= LOG_LEVELS.INFO) {
    console.log(`[INFO] ${message}`, data);
  }
};

const warn = (message, data = {}) => {
  if (config.level <= LOG_LEVELS.WARN) {
    console.warn(`[WARN] ${message}`, data);
  }
};

const error = (message, data = {}, reportImmediately = false) => {
  if (config.level <= LOG_LEVELS.ERROR) {
    console.error(`[ERROR] ${message}`, data);
  }
  
  const log = formatLog('error', 'ERROR', message, data);
  logBuffer.errors.push(log);
  
  if (config.enableReport && reportImmediately) {
    reportErrors([log]);
  }
  
  trimBuffer('errors');
};

// --- 请求日志 ---
const logRequest = (requestInfo) => {
  const log = formatLog('request', 'INFO', 'API请求', requestInfo);
  logBuffer.requests.push(log);
  trimBuffer('requests');
};

// --- 性能监控 ---
const markStart = (name) => {
  performanceMarks[name] = Date.now();
};

const markEnd = (name) => {
  const startTime = performanceMarks[name];
  if (startTime) {
    const duration = Date.now() - startTime;
    delete performanceMarks[name];
    
    const log = formatLog('performance', 'INFO', `性能标记: ${name}`, { 
      name, 
      duration,
      threshold: duration > 1000 ? 'slow' : 'normal'
    });
    logBuffer.performance.push(log);
    trimBuffer('performance');
    
    if (duration > 3000) {
      warn(`慢性能警告: ${name} 耗时 ${duration}ms`);
    }
    
    return duration;
  }
  return 0;
};

// --- 页面追踪 ---
const logPageView = (pagePath, query = {}) => {
  const log = formatLog('pageView', 'INFO', '页面访问', { pagePath, query });
  logBuffer.pageViews.push(log);
  trimBuffer('pageViews');
};

const logPageLeave = (pagePath, stayDuration) => {
  const log = formatLog('pageView', 'INFO', '页面离开', { pagePath, stayDuration });
  logBuffer.pageViews.push(log);
};

// --- 用户行为 ---
const logEvent = (eventName, eventData = {}) => {
  const log = formatLog('custom', 'INFO', eventName, eventData);
  logBuffer.custom.push(log);
  trimBuffer('custom');
};

// --- 错误收集 ---
const captureGlobalError = () => {
  // 小程序错误监听
  if (typeof wx.onError === 'function') {
    wx.onError((msg) => {
      error('全局错误捕获', { message: msg }, true);
    });
  }
  
  // 未处理的 Promise 拒绝
  if (typeof wx.onUnhandledRejection === 'function') {
    wx.onUnhandledRejection((res) => {
      error('未处理的Promise拒绝', {
        reason: res.reason,
        promise: String(res.promise)
      }, true);
    });
  }
  
  // 页面404错误
  if (typeof wx.onPageNotFound === 'function') {
    wx.onPageNotFound((res) => {
      error('页面未找到', {
        path: res.path,
        query: res.query,
        isEntryPage: res.isEntryPage
      }, true);
    });
  }
  
  // 内存警告
  if (typeof wx.onMemoryWarning === 'function') {
    wx.onMemoryWarning((res) => {
      warn('内存警告', { level: res.level });
    });
  }
};

// --- 缓冲区管理 ---
const trimBuffer = (key) => {
  if (logBuffer[key] && logBuffer[key].length > config.maxLogCount) {
    logBuffer[key] = logBuffer[key].slice(-config.maxLogCount / 2);
  }
};

// --- 日志上报 ---
const report = (url, logs) => {
  if (!logs || logs.length === 0) return;
  
  wx.request({
    url,
    method: 'POST',
    data: {
      logs,
      envInfo: getEnvInfo(),
      timestamp: getTimestamp()
    },
    header: {
      'Content-Type': 'application/json'
    },
    timeout: 5000,
    success: () => {
      // 上报成功
    },
    fail: (err) => {
      if (config.level <= LOG_LEVELS.DEBUG) {
        console.warn('[Logger] 日志上报失败:', err);
      }
    }
  });
};

const reportErrors = (errors) => {
  const apiConfig = require('../config/api.js');
  report(apiConfig.buildURL(config.reportEndpoint), errors);
};

const flushAll = () => {
  if (!config.enableReport) return;
  
  const allLogs = [
    ...logBuffer.errors,
    ...logBuffer.performance,
    ...logBuffer.custom
  ];
  
  if (allLogs.length > 0) {
    const apiConfig = require('../config/api.js');
    report(apiConfig.buildURL(config.reportEndpoint), allLogs);
  }
  
  // 清空缓冲区
  logBuffer = {
    requests: [],
    errors: [],
    performance: [],
    pageViews: [],
    custom: []
  };
};

const getLogBufferStats = () => ({
  requests: logBuffer.requests.length,
  errors: logBuffer.errors.length,
  performance: logBuffer.performance.length,
  pageViews: logBuffer.pageViews.length,
  custom: logBuffer.custom.length
});

// 初始化：自动捕获全局错误
captureGlobalError();

// 定时上报（每60秒）
if (config.enableReport) {
  setInterval(() => {
    const stats = getLogBufferStats();
    const totalLogs = Object.values(stats).reduce((a, b) => a + b, 0);
    if (totalLogs > 0) {
      flushAll();
    }
  }, config.reportInterval);
}

// 在App初始化时调用，确保获取正确的配置
const init = (customConfig = {}) => {
  Object.assign(config, customConfig);
  
  if (config.level <= LOG_LEVELS.DEBUG) {
    console.log('[Logger] 日志系统已初始化', config);
  }
};

module.exports = {
  LOG_LEVELS,
  debug,
  info,
  warn,
  error,
  logRequest,
  logPageView,
  logPageLeave,
  logEvent,
  markStart,
  markEnd,
  captureGlobalError,
  flushAll,
  getLogBufferStats,
  getCurrentPagePath,
  getEnvInfo,
  init
};