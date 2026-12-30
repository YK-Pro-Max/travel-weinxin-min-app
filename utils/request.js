// utils/request.js
// 统一网络请求封装 - 支持自动重试、fallback、缓存、完善的错误处理

const apiConfig = require('../config/api.js');
const cache = require('./cache.js');
const logger = require('./logger.js');

let cachedWorkingBaseURL = null;
let baseURLCheckInProgress = false;
const baseURLCheckCallbacks = [];

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 图片模块的源地址需与探测到的可用后端保持一致（图片 <image> 不经过 wx.request，
// 无法享受自动 fallback）。懒加载避免循环依赖。
const syncImageOrigin = (baseURL) => {
  try {
    require('./image.js').setOriginFromApiBase(baseURL);
  } catch (e) { /* image 模块不可用时忽略 */ }
};

// 获取"手机自身"的局域网 IP（注意：这是手机自己的 IP，不是电脑后端的 IP！
// 仅用于 ①从候选后端地址中剔除自身（微信禁止与本机 IP 通信，否则真机报
// request:fail invalid request）②推导当前网段以优先探测同网段的候选后端）
const getDeviceLANIPs = () => new Promise((resolve) => {
  if (typeof wx === 'undefined' || typeof wx.getLocalIPAddress !== 'function') {
    return resolve([]);
  }
  try {
    wx.getLocalIPAddress({
      success: (res) => {
        const ips = Array.isArray(res.localip)
          ? res.localip
          : (res.localip ? [res.localip] : []);
        resolve(ips.filter(ip => typeof ip === 'string' && ip));
      },
      fail: () => resolve([])
    });
  } catch (e) {
    resolve([]);
  }
});

const extractErrorMessage = (error) => {
  if (!error) return '未知错误';
  
  if (error.errno !== undefined && error.errno !== null && error.errno !== '') {
    const errnoMap = {
      1001: 'DNS解析失败，请检查网络设置',
      1002: '请求超时，请检查网络连接',
      1003: '服务器连接被拒绝，请检查服务器是否启动',
      1004: 'SSL证书错误，请检查安全设置',
      1005: '没有网络连接，请检查网络',
      1006: '网络已断开，请检查网络连接',
      1007: '网络数据接收失败，请重试',
      1008: '网络数据发送失败，请重试',
      1009: '请求被中断，请重试',
       '-1': '请求失败，可能是域名未配置或网络问题',
      0: '请求被中止'
    };
    if (errnoMap[error.errno]) {
      return errnoMap[error.errno];
    }
  }
  
  if (error.errMsg) {
    const msg = error.errMsg.toLowerCase();
    
    if (msg.includes('err_connection_refused') || (msg.includes('fail') && msg.includes('connection refused'))) {
      return '服务器连接被拒绝，请检查服务器是否启动';
    }
    if (msg.includes('err_connection_reset')) {
      return '网络连接被重置，请检查网络或稍后重试';
    }
    if (msg.includes('err_timed_out') || msg.includes('timeout')) {
      return '请求超时，请检查网络连接';
    }
    if (msg.includes('err_name_not_resolved') || msg.includes('dns')) {
      return 'DNS解析失败，请检查网络设置';
    }
    if (msg.includes('err_ssl') || msg.includes('ssl') || msg.includes('https')) {
      return 'SSL证书错误，请检查安全设置';
    }
    if (msg.includes('err_internet_disconnected') || msg.includes('no network')) {
      return '没有网络连接，请检查网络';
    }
    if (msg.includes('fail') && !msg.includes('success')) {
      if (error.errno === undefined || error.errno === null) {
        return '网络请求失败，请检查：1.服务器是否启动 2.域名是否在微信后台配置 3.开发者工具是否开启不校验域名';
      }
      return '网络连接失败，请检查网络';
    }
    
    return error.errMsg;
  }
  
  if (error.message) return error.message;
  if (error.errno !== undefined && error.errno !== null) return `错误代码: ${error.errno}`;
  
  return '网络请求失败';
};

const checkBaseURL = (baseURL) => {
  return new Promise((resolve) => {
    const testURL = `${baseURL}/test-db`;
    
    wx.request({
      url: testURL,
      method: 'GET',
      timeout: 3000,
      success: (res) => {
        resolve(res.statusCode === 200);
      },
      fail: () => {
        resolve(false);
      }
    });
  });
};

const findWorkingBaseURL = async () => {
  if (cachedWorkingBaseURL) {
    return cachedWorkingBaseURL;
  }
  
  if (baseURLCheckInProgress) {
    return new Promise((resolve) => {
      baseURLCheckCallbacks.push(resolve);
    });
  }
  
  baseURLCheckInProgress = true;

  let workingURL = null;

  // 开发工具：后端就在本机，优先且仅探测 localhost（及 127.0.0.1）。
  // 不能冷启动就向硬编码的历史 LAN IP 并发放请求——换网络后那些主机
  // 可能"在线但端口关闭"而回 RST，控制台会报 ERR_CONNECTION_REFUSED 噪音。
  if (apiConfig.isDevTools) {
    const localURLs = [...new Set([
      apiConfig.baseURL,
      'http://localhost:3000/api',
      'http://127.0.0.1:3000/api'
    ].filter(Boolean))];

    if (apiConfig.debug) {
      console.log('[Request] 正在检测本机 API 服务器...', localURLs);
    }

    // localhost 与 127.0.0.1 同机，并行探测，取配置优先级靠前者
    const localResults = await Promise.all(
      localURLs.map((url, i) => checkBaseURL(url).then(isWorking => ({ url, isWorking, index: i })))
    );
    const localFound = localResults.find(r => r.isWorking);
    if (localFound) {
      workingURL = localFound.url;
    }
  }

  // 本机探测失败（devtools）或真机环境：再并行探测 LAN 候选。
  // 真机优先探测与手机同网段的候选后端，且严格排除手机自身 IP。
  if (!workingURL) {
    const fallbackURLs = Array.isArray(apiConfig.fallbackBaseURLs) ? apiConfig.fallbackBaseURLs : [];

    // 【关键修复 2026-10-31】wx.getLocalIPAddress 返回的是"手机自身"的 IP，
    // 绝不能拼成后端地址——微信官方规定局域网通信"不允许与本机 IP 通信"，
    // 否则客户端在建连前直接拒绝，真机控制台抛 request:fail invalid request。
    // 自身 IP 在这里只用于两件事：
    //   ① 把它从候选地址中剔除（避免 invalid request）；
    //   ② 推导手机当前网段，只优先探测同 /24 网段的候选（跨网段跳过，省超时）。
    const selfIPs = apiConfig.isDevTools ? [] : await getDeviceLANIPs();
    const selfSet = new Set(selfIPs);
    const seg = (ip) => { const p = String(ip).split('.'); return p.length === 4 ? `${p[0]}.${p[1]}.${p[2]}` : ''; };
    const selfSegs = new Set(selfIPs.map(seg).filter(Boolean));
    const hostOf = (u) => { const m = /\/\/([^/:]+)/.exec(u || ''); return m ? m[1] : ''; };
    const sameSeg = (u) => !selfSegs.size || selfSegs.has(seg(hostOf(u)));

    // 真机手动指定后端地址（优先级最高，换 Wi-Fi/网段后免改代码重编译）：
    // 在调试控制台执行 wx.setStorageSync('debugApiBase', 'http://10.4.1.130:3000/api')
    let customURL = '';
    try { customURL = (typeof wx !== 'undefined' && wx.getStorageSync('debugApiBase')) || ''; } catch (e) { customURL = ''; }

    const urlsToTry = [
      customURL,
      ...fallbackURLs.filter(sameSeg),
      apiConfig.baseURL,
      ...fallbackURLs.filter((u) => !sameSeg(u))
    ];
    const uniqueURLs = [...new Set(urlsToTry)]
      .filter(url => url && url.indexOf('//localhost') === -1 && url.indexOf('//127.0.0.1') === -1)
      // 双保险：剔除任何等于手机自身 IP 的候选（含手动配置的地址）
      .filter(url => !selfSet.has(hostOf(url)));

    if (apiConfig.debug) {
      console.log('[Request] 本机地址不可用，探测 LAN 候选:', uniqueURLs);
    }

    // 并行探测，全部完成后按候选顺序取第一个可用地址（总耗时≈单次超时）
    const results = await Promise.all(
      uniqueURLs.map((url, i) =>
        checkBaseURL(url).then(isWorking => ({ url, isWorking, index: i })))
    );
    const found = results.find(r => r.isWorking);
    workingURL = found ? found.url : null;
  }

  if (workingURL && apiConfig.debug) {
    console.log(`[Request] ✓ 找到可用服务器: ${workingURL}`);
  }

  if (workingURL) {
    cachedWorkingBaseURL = workingURL;
    // 同步图片/视频静态资源源地址，保证 <image> 与 API 走同一后端
    syncImageOrigin(workingURL);
  }

  baseURLCheckInProgress = false;
  baseURLCheckCallbacks.forEach(cb => cb(workingURL));
  baseURLCheckCallbacks.length = 0;

  return workingURL;
};

const buildRequestURL = async (endpoint) => {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    return endpoint;
  }
  
  if (!cachedWorkingBaseURL) {
    const workingURL = await findWorkingBaseURL();
    if (workingURL) {
      cachedWorkingBaseURL = workingURL;
    }
  }
  
  const baseURL = cachedWorkingBaseURL || apiConfig.baseURL;
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  
  return `${baseURL}${cleanEndpoint}`;
};

// 同接口并发请求去重：同一 GET 请求进行中时，后续相同请求复用同一 Promise，
// 避免多页面/多组件同时拉取同一接口造成重复网络开销
const inflightRequests = new Map();

const request = (options) => {
  const {
    url,
    method = 'GET',
    data = {},
    header = {},
    timeout = apiConfig.timeout,
    retryCount = apiConfig.retryCount,
    retryDelay = apiConfig.retryDelay,
    showError = true,
    autoFindServer = true,
    useCache = false,
    cacheTTL = cache.DEFAULT_TTL
  } = options;

  // 缓存处理（仅对GET请求）
  const cacheKey = (useCache && method === 'GET')
    ? cache.generateRequestCacheKey(url, method, data)
    : null;

  if (cacheKey) {
    const cachedData = cache.get(cacheKey);
    if (cachedData !== null) {
      logger.debug('[Request] Cache hit:', url);
      return Promise.resolve({ data: cachedData, statusCode: 200, cached: true });
    }
  }

  const promise = new Promise(async (resolve, reject) => {

    let lastError = null;
    let attempt = 0;
    
    const defaultHeader = {
      'Content-Type': 'application/json',
      ...header
    };
    
    // 仅在调用方未显式传入 Authorization 时，才自动附加用户 token；
    // 管理员等场景可自行传入 adminToken，避免被用户 token 覆盖。
    if (!defaultHeader['Authorization']) {
      const token = wx.getStorageSync('token');
      if (token) {
        defaultHeader['Authorization'] = `Bearer ${token}`;
      }
    }
    
    const startTime = Date.now();

    while (attempt <= retryCount) {
      attempt++;

      let requestURL;
      try {
        // 第一次请求以及后续重试都走 resolveRequestURL：
        // 它会优先返回已探测的 baseURL，避免硬编码到错误的地址触发
        // ERR_CONNECTION_REFUSED；如未探测过则顺带探测一次。
        requestURL = autoFindServer
          ? await resolveRequestURL(url)
          : apiConfig.buildURL(url);
      } catch (e) {
        requestURL = apiConfig.buildURL(url);
      }
      
      if (apiConfig.debug) {
        console.log(`[Request] ${method} ${requestURL} (尝试 ${attempt}/${retryCount + 1})`);
        if (Object.keys(data).length > 0) {
          console.log('[Request] 参数:', data);
        }
      }
      
      try {
        const result = await new Promise((innerResolve, innerReject) => {
          wx.request({
            url: requestURL,
            method,
            data,
            header: defaultHeader,
            timeout,
            success: (res) => {
              const duration = Date.now() - startTime;
              
              if (apiConfig.debug) {
                console.log(`[Request] ✓ 响应状态: ${res.statusCode} (${duration}ms)`);
                console.log('[Request] 响应数据:', res.data);
              }
              
              if (res.statusCode >= 200 && res.statusCode < 300) {
                // 记录请求成功日志
                logger.logRequest({
                  url: requestURL,
                  method,
                  statusCode: res.statusCode,
                  duration,
                  success: true
                });
                
                innerResolve(res);
              } else {
              const serverMessage = res.data && (res.data.message || res.data.msg);
              const errorMessage = serverMessage
                ? serverMessage
                : `HTTP ${res.statusCode}: ${res.statusMessage || '请求失败'}`;
              const error = new Error(errorMessage);
              error.statusCode = res.statusCode;
              error.response = res;
              error.serverData = res.data;
              // 限流响应可能带 Retry-After（秒），供退避重试参考
              const retryAfter = res.header && (res.header['Retry-After'] || res.header['retry-after']);
              error.retryAfterMs = retryAfter ? parseFloat(retryAfter) * 1000 : 0;
              
              logger.logRequest({
                url: requestURL,
                method,
                statusCode: res.statusCode,
                duration,
                success: false,
                error: errorMessage
              });
              
              innerReject(error);
              }
            },
            fail: (err) => {
              const duration = Date.now() - startTime;
              const errorMessage = extractErrorMessage(err);
              const error = new Error(errorMessage);
              error.originalError = err;
              error.errMsg = err.errMsg;
              error.errno = err.errno;
              
              logger.logRequest({
                url: requestURL,
                method,
                statusCode: 0,
                duration,
                success: false,
                error: errorMessage
              });
              
              if (apiConfig.debug) {
                console.error(`[Request] ✗ 失败: ${errorMessage}`);
                console.error('[Request] 原始错误:', err);
                console.error('[Request] 错误代码(errno):', err.errno);
                console.error('[Request] 错误信息(errMsg):', err.errMsg);
                console.error('[Request] 请求URL:', requestURL);
                console.error('[Request] 请求方法:', method);
              }
              
              innerReject(error);
            }
          });
        });
        
        // 缓存响应数据（仅对GET请求）
        if (cacheKey && method === 'GET' && result.data) {
          cache.set(cacheKey, result.data, cacheTTL);
        }
        
        resolve(result);
        return;
        
      } catch (error) {
        lastError = error;

        // 4xx（除 429）为确定性错误（路径错误/未授权/参数问题），重试无意义，
        // 盲目重试只会放大请求量并触发服务端限流；
        // 仅对网络层错误、429、5xx 重试，且采用指数退避
        const status = error.statusCode;
        const canRetry = !status || status === 429 || status >= 500;

        if (attempt <= retryCount && canRetry) {
          const backoffMs = retryDelay * Math.pow(2, attempt - 1);
          // 429 额外尊重服务端 Retry-After，且退避更久，尽快让限流窗口恢复
          const waitMs = status === 429
            ? Math.min(Math.max(backoffMs * 2, error.retryAfterMs || 0), 10000)
            : backoffMs;
          if (apiConfig.debug) {
            console.log(`[Request] ${waitMs}ms 后进行第 ${attempt + 1} 次重试（指数退避）...`);
          }
          await sleep(waitMs);
          continue;
        }

        break;
      }
    }
    
    if (showError && lastError) {
      wx.showToast({
        title: lastError.message,
        icon: 'none',
        duration: 3000
      });
    }
    
    reject(lastError);
  });

  // GET 请求登记进 inflight 表，完成后移除；并发相同请求直接复用
  if (method === 'GET') {
    const inflightKey = `GET:${url}:${JSON.stringify(data || {})}`;
    const existing = inflightRequests.get(inflightKey);
    if (existing) {
      return existing;
    }
    inflightRequests.set(inflightKey, promise);
    const cleanup = () => inflightRequests.delete(inflightKey);
    promise.then(cleanup, cleanup);
  }

  return promise;
};

/**
 * 返回当前已探测到的可用 API baseURL；如尚未探测则先执行一次探测。
 * 供 WebSocket 等需要同一后端地址的模块使用。
 */
const getWorkingBaseURL = async () => {
  if (cachedWorkingBaseURL) return cachedWorkingBaseURL;
  const working = await findWorkingBaseURL();
  return working || cachedWorkingBaseURL || apiConfig.baseURL;
};

/**
 * 确保 cachedWorkingBaseURL 已被解析（首次请求前先做一次探测），
 * 避免第一次请求直接 hardcode 到 apiConfig.baseURL 触发
 * ERR_CONNECTION_REFUSED 后才在 retry 中再去探测 fallback 列表。
 */
const ensureWorkingBaseURL = async () => {
  if (cachedWorkingBaseURL) return cachedWorkingBaseURL;
  try {
    const working = await getWorkingBaseURL();
    if (working) {
      cachedWorkingBaseURL = working;
    }
    return cachedWorkingBaseURL;
  } catch (e) {
    if (apiConfig.debug) {
      console.warn('[Request] 探测可用 baseURL 异常:', e && e.message);
    }
    return cachedWorkingBaseURL || null;
  }
};

const resolveRequestURL = async (endpoint) => {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    return endpoint;
  }
  // 始终优先用已探测到的 baseURL；若尚未探测则探测一次。
  // 这样首次请求也能拿到真实可用的后端地址，避免直接打到错误的 localhost/端口。
  const baseURL = await ensureWorkingBaseURL();
  const url = baseURL || apiConfig.baseURL;
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${url}${cleanEndpoint}`;
};

module.exports = {
  request,

  get: (url, data = {}, options = {}) =>
    request({ url, method: 'GET', data, ...options }),

  post: (url, data = {}, options = {}) =>
    request({ url, method: 'POST', data, ...options }),

  put: (url, data = {}, options = {}) =>
    request({ url, method: 'PUT', data, ...options }),

  delete: (url, data = {}, options = {}) =>
    request({ url, method: 'DELETE', data, ...options }),

  cachedGet: (url, data = {}, cacheTTL = cache.DEFAULT_TTL, options = {}) =>
    request({ url, method: 'GET', data, useCache: true, cacheTTL, ...options }),

  clearCache: () => cache.clearAll(),

  clearRequestCache: (url, method, params) => {
    if (url) {
      const key = cache.generateRequestCacheKey(url, method || 'GET', params);
      cache.remove(key);
    }
  },

  findWorkingBaseURL,
  getWorkingBaseURL,
  ensureWorkingBaseURL,
  resolveRequestURL,
  extractErrorMessage,
  clearCachedBaseURL: () => {
    cachedWorkingBaseURL = null;
  }
};
