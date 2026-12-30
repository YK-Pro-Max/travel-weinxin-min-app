// utils/auth.js
// 登录态统一管理：注册/密码登录/令牌刷新/退出/管理员登录态 + 学生认证状态工具。
// 学生认证部分：事实来源为 /student-auth/status（后端 users.is_student_authenticated）。
// 登录时缓存的 userInfo.isAuthenticated 是静态快照，审核通过后必须靠 fetchStudentAuthStatus 刷新。

const apiConfig = require('../config/api');
const { post, get } = require('./request');
const { resolveImageUrl } = require('./image');

const TOKEN_KEY = 'token';
const REFRESH_TOKEN_KEY = 'refresh_token';
const USER_INFO_KEY = 'userInfo';
const TOKEN_EXPIRES_KEY = 'token_expires_at';

const getExpiresTime = (expiresIn) => {
  return Date.now() + expiresIn * 1000;
};

const isTokenExpired = () => {
  const expiresAt = wx.getStorageSync(TOKEN_EXPIRES_KEY);
  if (!expiresAt) return true;
  return Date.now() > expiresAt;
};

const saveAuthData = (data) => {
  const { token, refreshToken, expiresIn, user } = data;

  // 后端头像可能是 /uploads/... 相对路径，入库（本地缓存）前统一补全为绝对 URL
  const normalizedUser = user
    ? { ...user, avatar: resolveImageUrl(user.avatar) }
    : user;

  wx.setStorageSync(TOKEN_KEY, token);
  wx.setStorageSync(REFRESH_TOKEN_KEY, refreshToken);
  wx.setStorageSync(TOKEN_EXPIRES_KEY, getExpiresTime(expiresIn));
  wx.setStorageSync(USER_INFO_KEY, normalizedUser);

  const app = getApp();
  if (app) {
    app.globalData.token = token;
    app.globalData.userInfo = normalizedUser;
    app.globalData.isAuthenticated = true;
  }
};

const clearAuthData = () => {
  wx.removeStorageSync(TOKEN_KEY);
  wx.removeStorageSync(REFRESH_TOKEN_KEY);
  wx.removeStorageSync(TOKEN_EXPIRES_KEY);
  wx.removeStorageSync(USER_INFO_KEY);

  const app = getApp();
  if (app) {
    app.globalData.token = null;
    app.globalData.userInfo = null;
    app.globalData.isAuthenticated = false;
  }
};

const getToken = () => {
  return wx.getStorageSync(TOKEN_KEY) || '';
};

const getRefreshToken = () => {
  return wx.getStorageSync(REFRESH_TOKEN_KEY) || '';
};

const getUserInfo = () => {
  return wx.getStorageSync(USER_INFO_KEY) || null;
};

const isLoggedIn = () => {
  const token = getToken();
  return !!token && !isTokenExpired();
};

// ==================== 注册相关 ====================

/**
 * 用户注册（用户名 + 邮箱 + 密码）
 * @param {Object} params - { username, email, password, nickname }
 */
const register = async (params) => {
  try {
    const res = await post(apiConfig.api.auth.register, params);

    if (res.data && res.data.status === 'ok') {
      return { success: true, data: res.data.data };
    } else {
      return { success: false, message: res.data?.message || '注册失败' };
    }
  } catch (error) {
    console.error('注册失败:', error);
    return { success: false, message: error.message || '注册失败，请稍后重试' };
  }
};

/**
 * 发送邮箱验证码
 * @param {string} email
 * @param {string} type - 'register' | 'activation' | 'reset'
 */
const sendEmailCode = async (email, type = 'register') => {
  try {
    const res = await post(apiConfig.api.auth.sendEmailCode, { email, type });

    if (res.data && res.data.status === 'ok') {
      return { success: true, data: res.data.data };
    } else {
      return { success: false, message: res.data?.message || '发送验证码失败' };
    }
  } catch (error) {
    console.error('发送邮箱验证码失败:', error);
    return { success: false, message: error.message || '发送邮箱验证码失败' };
  }
};

/**
 * 激活账号
 * @param {string} token - 激活令牌
 */
const activateAccount = async (token) => {
  try {
    const res = await get(apiConfig.api.auth.activate(token));

    if (res.data && res.data.status === 'ok') {
      return { success: true, message: res.data.message };
    } else {
      return { success: false, message: res.data?.message || '激活失败' };
    }
  } catch (error) {
    console.error('激活账号失败:', error);
    return { success: false, message: error.message || '激活账号失败' };
  }
};

/**
 * 重新发送激活邮件
 * @param {string} email
 */
const resendActivation = async (email) => {
  try {
    const res = await post(apiConfig.api.auth.resendActivation, { email });

    if (res.data && res.data.status === 'ok') {
      return { success: true, data: res.data.data };
    } else {
      return { success: false, message: res.data?.message || '操作失败' };
    }
  } catch (error) {
    console.error('重新发送激活邮件失败:', error);
    return { success: false, message: error.message || '操作失败，请稍后重试' };
  }
};

// ==================== 密码登录 ====================

/**
 * 密码登录（用户名/邮箱 + 密码）
 * @param {string} identifier - 用户名或邮箱
 * @param {string} password
 */
const passwordLogin = async (identifier, password) => {
  try {
    const res = await post(apiConfig.api.auth.login, { identifier, password });

    if (res.data && res.data.status === 'ok') {
      const data = res.data.data;
      saveAuthData(data);

      const app = getApp();
      if (app && typeof app.loginSuccess === 'function') {
        app.loginSuccess(data.user, data.token);
      }

      return { success: true, data };
    } else {
      return { success: false, message: res.data?.message || '登录失败' };
    }
  } catch (error) {
    console.error('密码登录失败:', error);
    return { success: false, message: error.message || '登录失败，请稍后重试' };
  }
};

// ==================== 密码找回 ====================

/**
 * 忘记密码 - 发送验证码
 * @param {string} identifier - 用户名或邮箱
 */
const sendForgotPasswordCode = async (identifier) => {
  try {
    const res = await post(apiConfig.api.auth.forgotPasswordSendCode, { identifier });

    if (res.data && res.data.status === 'ok') {
      return { success: true, data: res.data.data };
    } else {
      return { success: false, message: res.data?.message || '操作失败' };
    }
  } catch (error) {
    console.error('发送重置验证码失败:', error);
    return { success: false, message: error.message || '操作失败，请稍后重试' };
  }
};

/**
 * 验证重置验证码
 * @param {string} identifier
 * @param {string} code
 */
const verifyForgotPasswordCode = async (identifier, code) => {
  try {
    const res = await post(apiConfig.api.auth.forgotPasswordVerifyCode, { identifier, code });

    if (res.data && res.data.status === 'ok') {
      return { success: true, data: res.data.data };
    } else {
      return { success: false, message: res.data?.message || '验证失败' };
    }
  } catch (error) {
    console.error('验证重置码失败:', error);
    return { success: false, message: error.message || '验证失败，请稍后重试' };
  }
};

/**
 * 重置密码
 * @param {string} resetToken
 * @param {string} newPassword
 */
const resetPassword = async (resetToken, newPassword) => {
  try {
    const res = await post(apiConfig.api.auth.resetPassword, { resetToken, newPassword });

    if (res.data && res.data.status === 'ok') {
      return { success: true, message: res.data.message };
    } else {
      return { success: false, message: res.data?.message || '重置密码失败' };
    }
  } catch (error) {
    console.error('重置密码失败:', error);
    return { success: false, message: error.message || '重置密码失败，请稍后重试' };
  }
};

// ==================== 令牌管理 ====================

const refreshToken = async () => {
  try {
    const currentToken = getToken();
    const currentRefreshToken = getRefreshToken();

    if (!currentToken || !currentRefreshToken) {
      return { success: false, message: '缺少令牌信息' };
    }

    const res = await post(apiConfig.api.auth.refreshToken, {
      token: currentToken,
      refreshToken: currentRefreshToken
    }, { showError: false });

    if (res.data && res.data.status === 'ok') {
      const data = res.data.data;
      saveAuthData(data);
      return { success: true, data };
    } else {
      clearAuthData();
      return { success: false, message: res.data?.message || '刷新令牌失败' };
    }
  } catch (error) {
    console.error('刷新令牌失败:', error);
    clearAuthData();
    return { success: false, message: error.message || '刷新令牌失败' };
  }
};

// ==================== 退出登录 ====================

const logout = async (allDevices = false) => {
  try {
    const endpoint = allDevices ? apiConfig.api.auth.logoutAll : apiConfig.api.auth.logout;
    await post(endpoint, {}, { showError: false });
  } catch (error) {
    console.error('登出请求失败:', error);
  } finally {
    clearAuthData();
    // 注意：此处不可调用 app.logout()——app.logout 内部会 await auth.logout()，
    // 双方互调会形成无限递归，疯狂发送 /api/auth/logout 请求直至触发服务端限流。
    // app 级清理（WS 断开、角标清零、缓存清空）由 app.js 的 logout() finally 块负责。
  }
};

// ==================== 账号注销 ====================

// 仅发起注销请求，不清理本地登录态——由 app.js 的 deleteAccount() 统一清理，
// 避免与 app.logout() 同源的互调递归问题。
const deleteAccount = async () => {
  return post(apiConfig.api.auth.deleteAccount, {}, { showError: false });
};

// ==================== 认证检查 ====================

const checkAuth = async () => {
  if (!isLoggedIn()) {
    if (getRefreshToken()) {
      const result = await refreshToken();
      return result.success;
    }
    return false;
  }
  return true;
};

const requireAuth = async (redirectUrl = '') => {
  const isAuth = await checkAuth();
  if (!isAuth) {
    const url = redirectUrl
      ? `/pages/login/login?redirect=${encodeURIComponent(redirectUrl)}`
      : '/pages/login/login';
    wx.navigateTo({ url });
    return false;
  }
  return true;
};

// ==================== 管理员登录态 ====================

const ADMIN_TOKEN_KEY = 'adminToken';
const ADMIN_INFO_KEY = 'adminInfo';

const saveAdminAuth = (data) => {
  wx.setStorageSync(ADMIN_TOKEN_KEY, data.token);
  wx.setStorageSync(ADMIN_INFO_KEY, data.admin);
};

const clearAdminAuth = () => {
  wx.removeStorageSync(ADMIN_TOKEN_KEY);
  wx.removeStorageSync(ADMIN_INFO_KEY);
};

const getAdminToken = () => {
  return wx.getStorageSync(ADMIN_TOKEN_KEY) || '';
};

const getAdminInfo = () => {
  return wx.getStorageSync(ADMIN_INFO_KEY) || null;
};

const isAdminLoggedIn = () => {
  return !!getAdminToken();
};

const adminLogin = async (username, password) => {
  try {
    const res = await post(apiConfig.api.adminLogin, { username, password });

    if (res.data && res.data.status === 'ok') {
      saveAdminAuth(res.data.data);
      return { success: true, data: res.data.data };
    }
    return { success: false, message: (res.data && res.data.message) || '登录失败' };
  } catch (error) {
    console.error('管理员登录失败:', error);
    return { success: false, message: error.message || '登录失败，请稍后重试' };
  }
};

const adminLogout = () => {
  clearAdminAuth();
};

const checkAdminAuth = async () => {
  const token = getAdminToken();
  if (!token) return false;

  try {
    const res = await get(apiConfig.api.adminMyPermissions, {}, {
      header: { Authorization: 'Bearer ' + token },
      showError: false
    });
    return !!(res.data && res.data.status === 'ok');
  } catch (error) {
    return false;
  }
};

// ==================== 学生认证状态 ====================

function cachedStudentAuth() {
  try {
    return wx.getStorageSync('studentAuthStatus') || null;
  } catch (e) {
    return null;
  }
}

// 已认证时把认证结果回填到全局与本地用户档案，
// 使依赖 userInfo.isAuthenticated / university 的页面（个人主页、实名认证页、同校组队等）同步生效
function syncToProfile(authData) {
  const patch = {
    isAuthenticated: true,
    isStudentAuthenticated: true,
    university: authData.university || '',
    studentId: authData.studentId || ''
  };
  try {
    wx.setStorageSync('userUniversity', patch.university);
    const app = getApp();
    if (app && typeof app.updateUserInfo === 'function') {
      app.updateUserInfo(patch);
    } else if (app) {
      // 兜底：直接写 storage 与 globalData
      const ui = wx.getStorageSync('userInfo');
      if (ui) {
        Object.assign(ui, patch);
        wx.setStorageSync('userInfo', ui);
      }
      app.globalData.userInfo = { ...(app.globalData.userInfo || ui || {}), ...patch };
    }
  } catch (e) {
    console.error('同步认证信息到用户档案失败:', e);
  }
}

/**
 * 拉取学生认证最新状态（失败回退本地缓存）
 * @returns {Promise<{status:'none'|'pending'|'approved'|'rejected'|'unknown', university, studentId, rejectReason}>}
 */
async function fetchStudentAuthStatus() {
  let authData;
  try {
    const res = await get('/student-auth/status', {}, { showError: false });
    if (res.data && res.data.status === 'ok') {
      const { hasApplication, status, application } = res.data.data;
      authData = {
        status: hasApplication ? status : 'none',
        university: application ? application.university : '',
        studentId: application ? application.studentId : '',
        rejectReason: application ? (application.rejectReason || '') : ''
      };
      try { wx.setStorageSync('studentAuthStatus', authData); } catch (e) { /* 存储失败不阻断 */ }
    } else {
      authData = cachedStudentAuth() || { status: 'unknown', university: '', studentId: '', rejectReason: '' };
    }
  } catch (e) {
    console.error('查询学生认证状态失败:', e);
    authData = cachedStudentAuth() || { status: 'unknown', university: '', studentId: '', rejectReason: '' };
  }
  if (authData.status === 'approved') syncToProfile(authData);
  return authData;
}

module.exports = {
  // 注册
  register,
  sendEmailCode,
  activateAccount,
  resendActivation,
  // 密码登录
  passwordLogin,
  // 密码找回
  sendForgotPasswordCode,
  verifyForgotPasswordCode,
  resetPassword,
  // 令牌管理
  refreshToken,
  // 退出登录
  logout,
  // 账号注销
  deleteAccount,
  // 状态检查
  isLoggedIn,
  checkAuth,
  requireAuth,
  getToken,
  getUserInfo,
  isTokenExpired,
  saveAuthData,
  clearAuthData,
  // 管理员登录态
  saveAdminAuth,
  clearAdminAuth,
  getAdminToken,
  getAdminInfo,
  isAdminLoggedIn,
  adminLogin,
  adminLogout,
  checkAdminAuth,
  // 学生认证状态
  fetchStudentAuthStatus,
  cachedStudentAuth,
  syncToProfile
};
