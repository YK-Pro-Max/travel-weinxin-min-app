// utils/cache.js
// 内存缓存 + Storage 持久化缓存模块

const CACHE_PREFIX = 'wx_cache_';
const DEFAULT_TTL = 5 * 60 * 1000; // 默认5分钟

const memoryCache = new Map();

const getCacheKey = (key) => `${CACHE_PREFIX}${key}`;

const getMemoryItem = (key) => {
  const item = memoryCache.get(key);
  if (!item) return null;
  if (Date.now() > item.expiry) {
    memoryCache.delete(key);
    return null;
  }
  return item.data;
};

const setMemoryItem = (key, data, ttl = DEFAULT_TTL) => {
  memoryCache.set(key, {
    data,
    expiry: Date.now() + ttl
  });
};

const getStorageItem = (key) => {
  try {
    const cacheKey = getCacheKey(key);
    const raw = wx.getStorageSync(cacheKey);
    if (!raw) return null;
    const item = JSON.parse(raw);
    if (Date.now() > item.expiry) {
      wx.removeStorageSync(cacheKey);
      return null;
    }
    return item.data;
  } catch (e) {
    return null;
  }
};

const setStorageItem = (key, data, ttl = DEFAULT_TTL) => {
  try {
    const cacheKey = getCacheKey(key);
    const item = {
      data,
      expiry: Date.now() + ttl
    };
    wx.setStorageSync(cacheKey, JSON.stringify(item));
  } catch (e) {
    console.warn('[Cache] Storage write failed:', e);
    if (e.errMsg && e.errMsg.includes('limit')) {
      clearExpiredStorage();
    }
  }
};

const clearExpiredStorage = () => {
  try {
    const info = wx.getStorageInfoSync();
    const now = Date.now();
    let clearedCount = 0;
    
    info.keys.forEach(key => {
      if (key.startsWith(CACHE_PREFIX)) {
        try {
          const raw = wx.getStorageSync(key);
          const item = JSON.parse(raw);
          if (now > item.expiry) {
            wx.removeStorageSync(key);
            clearedCount++;
          }
        } catch (e) {
          wx.removeStorageSync(key);
          clearedCount++;
        }
      }
    });
    
    if (clearedCount > 0) {
      console.log(`[Cache] Cleared ${clearedCount} expired cache items`);
    }
  } catch (e) {
    console.warn('[Cache] Clear expired failed:', e);
  }
};

const generateRequestCacheKey = (url, method, params = {}) => {
  const paramStr = JSON.stringify(params || {});
  return `req:${method}:${url}:${paramStr}`;
};

const get = (key) => {
  const memData = getMemoryItem(key);
  if (memData !== null) {
    return memData;
  }

  const storageData = getStorageItem(key);
  if (storageData !== null) {
    setMemoryItem(key, storageData);
    return storageData;
  }

  return null;
};

const set = (key, data, ttl = DEFAULT_TTL, persist = true) => {
  setMemoryItem(key, data, ttl);
  if (persist) {
    setStorageItem(key, data, ttl);
  }
};

const remove = (key) => {
  memoryCache.delete(key);
  try {
    wx.removeStorageSync(getCacheKey(key));
  } catch (e) {}
};

const clearAll = () => {
  memoryCache.clear();
  try {
    const info = wx.getStorageInfoSync();
    info.keys.forEach(key => {
      if (key.startsWith(CACHE_PREFIX)) {
        wx.removeStorageSync(key);
      }
    });
  } catch (e) {}
};

const getCacheSize = () => {
  let size = 0;
  try {
    const info = wx.getStorageInfoSync();
    info.keys.forEach(key => {
      if (key.startsWith(CACHE_PREFIX)) {
        size++;
      }
    });
  } catch (e) {}
  return size;
};

// 定期清理过期缓存（每30分钟）
setInterval(() => {
  clearExpiredStorage();
}, 30 * 60 * 1000);

module.exports = {
  get,
  set,
  remove,
  clearAll,
  clearExpiredStorage,
  getCacheSize,
  generateRequestCacheKey,
  DEFAULT_TTL
};