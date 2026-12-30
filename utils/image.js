// utils/image.js
// 图片地址工具：后端返回的 /uploads/... 为相对路径，需拼接服务器源地址；
// 外链（http/https 开头）与本地临时文件原样返回。

const apiConfig = require('../config/api.js');

// 服务器源地址（baseURL 形如 http://host:3000/api，去掉 /api 即源）
// 初始取静态配置；request 模块探测出真实可用后端后会通过
// setOriginFromApiBase() 同步覆盖（换网络/真机调试时两者必须一致）
let ORIGIN = (apiConfig.baseURL || '').replace(/\/api$/, '');

// 由 request 探测成功后回调：http://host:3000/api → http://host:3000
const setOriginFromApiBase = (apiBase) => {
  if (apiBase && /^https?:\/\//.test(apiBase)) {
    ORIGIN = apiBase.replace(/\/api$/, '');
  }
};

// 后端 XSS 中间件会把 / 等字符转义成 HTML 实体（如 &#x2F;），
// 媒体路径字段（videoUrl/videoCover 等）历史存量数据可能以此形态下发，
// 在识别协议/相对路径前先还原实体，避免被当成页面内裸相对路径加载。
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeEntities = (str) => str.replace(
  /&#x([0-9a-fA-F]+);|&#(\d+);|&([a-zA-Z]+);/g,
  (match, hex, dec, named) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (dec) return String.fromCodePoint(parseInt(dec, 10));
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, named)
      ? NAMED_ENTITIES[named]
      : match;
  }
);

/**
 * 将后端图片地址转为可显示的完整地址
 * @param {string} url - /uploads/xx.jpg、https://... 或 wxfile://tmp/...
 * @returns {string}
 */
const resolveImageUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  const decoded = decodeEntities(url.trim());
  if (/^https?:\/\//.test(decoded)) return decoded;
  if (/^(wxfile|http:\/\/tmp|https:\/\/tmp|cloud):/.test(decoded)) return decoded;
  if (decoded.startsWith('/uploads')) return ORIGIN + decoded;
  return decoded;
};

/**
 * 批量解析图片数组
 */
const resolveImageList = (list) => {
  if (!Array.isArray(list)) return [];
  return list.map(resolveImageUrl);
};

module.exports = { resolveImageUrl, resolveImageList, decodeEntities, setOriginFromApiBase, ORIGIN };
