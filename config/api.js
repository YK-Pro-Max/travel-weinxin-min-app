// config/api.js
// API 统一配置文件 - 多环境支持 + 自动 fallback 机制
// 注意：LAN_IP_ADDRESSES 中的条目会在开发工具里依次作为 fallback 尝试
//       默认优先级：localhost > 本机自动探测到的 LAN IP > 用户手动补充 IP

const ENV_DEVELOPMENT = 'development';
const ENV_TEST = 'test';
const ENV_PRODUCTION = 'production';

// ---------- 本机 LAN IP 自动探测（小程序端使用 wx.getLocalIPAddress / wx.getNetworkType） ----------
// 真机运行时 request 模块会通过 wx.getLocalIPAddress 动态获取当前网段 IP 并优先探测；
// 此处仅作为动态获取失败时的手动兜底，换网络后请把当前电脑 WLAN 的 IPv4 追加到最前。
// 可在 PowerShell 执行 `Get-NetIPAddress -AddressFamily IPv4` 查看当前 IP。
const USER_LAN_IPS = [
  '172.21.160.79',      // current WLAN (latest probe)
  '10.4.1.130',         // history
  '10.51.48.37',        // 历史网络（2026-10-05 探测）
  '10.132.217.37',
  '192.168.1.54',
  '192.168.50.236',
  '192.168.5.11',       // 历史网络：宿舍 Wi-Fi
  '192.168.137.1'       // Windows ICS 虚拟网卡（手机热点共享场景）
];

const LAN_IP_ADDRESSES = [...USER_LAN_IPS, '127.0.0.1'];

const DEFAULT_PORT = '3000';

const buildBaseURL = (host, port = DEFAULT_PORT) => `http://${host}:${port}/api`;

// ---------- 运行时环境判断 ----------
// 优先用新版拆分接口（getDeviceInfo/getAppBaseInfo），
// 老基础库没有这些接口时才回退 getSystemInfoSync（该接口已废弃，会打印告警）
const readSystemInfo = () => {
  if (typeof wx === 'undefined') return {};
  try {
    if (typeof wx.getDeviceInfo === 'function') {
      const device = wx.getDeviceInfo() || {};
      const appBase = (typeof wx.getAppBaseInfo === 'function' && wx.getAppBaseInfo()) || {};
      return Object.assign({}, device, appBase);
    }
    if (typeof wx.getSystemInfoSync === 'function') {
      return wx.getSystemInfoSync();
    }
  } catch (e) {
    // ignore
  }
  return {};
};
const systemInfo = readSystemInfo();
const isDevTools = systemInfo.platform === 'devtools';
const isIOS = systemInfo.platform === 'ios';
const isAndroid = systemInfo.platform === 'android';

const generateBaseURLs = () => {
  const urls = [];

  if (isDevTools) {
    // 开发工具里 localhost 优先级最高（电脑本地跑的后端）
    urls.push(buildBaseURL('localhost'));
    LAN_IP_ADDRESSES.forEach(ip => urls.push(buildBaseURL(ip)));
  } else {
    // 真机：127.0.0.1 无法访问本机电脑服务，只使用局域网 IP
    LAN_IP_ADDRESSES.forEach(ip => {
      if (ip !== '127.0.0.1') urls.push(buildBaseURL(ip));
    });
  }

  // 去重
  return urls.filter((v, i, a) => a.indexOf(v) === i);
};

const CONFIG = {
  [ENV_DEVELOPMENT]: {
    env: ENV_DEVELOPMENT,
    baseURL: isDevTools ? buildBaseURL('localhost') : buildBaseURL('172.21.160.79'),
    fallbackBaseURLs: generateBaseURLs(),
    timeout: 15000,
    retryCount: 2,
    retryDelay: 1000,
    debug: true
  },

  [ENV_TEST]: {
    env: ENV_TEST,
    baseURL: buildBaseURL('172.21.160.79'),
    fallbackBaseURLs: generateBaseURLs(),
    timeout: 15000,
    retryCount: 2,
    retryDelay: 1000,
    debug: true
  },

  [ENV_PRODUCTION]: {
    env: ENV_PRODUCTION,
    baseURL: '',
    fallbackBaseURLs: [],
    timeout: 10000,
    retryCount: 1,
    retryDelay: 2000,
    debug: false
  }
};

const getCurrentEnvironment = () => {
  if (typeof __wxConfig__ !== 'undefined' && __wxConfig__.envVersion) {
    const envVersion = __wxConfig__.envVersion;
    if (envVersion === 'release') return ENV_PRODUCTION;
    if (envVersion === 'trial') return ENV_TEST;
  }
  return ENV_DEVELOPMENT;
};

const currentEnv = getCurrentEnvironment();
const apiConfig = CONFIG[currentEnv];

module.exports = {
  ...apiConfig,
  
  ENV_DEVELOPMENT,
  ENV_TEST,
  ENV_PRODUCTION,
  currentEnv,
  isDevTools,
  isIOS,
  isAndroid,
  
  api: {
    adminLogin: '/admin/login',
    adminMyPermissions: '/admin/my-permissions',
    adminDashboard: '/admin/dashboard',
    adminUsers: '/admin/users',
    adminUserDetail: (userId) => `/admin/users/${userId}`,
    adminUserStatus: (userId) => `/admin/users/${userId}/status`,
    adminContents: '/admin/contents',
    adminContentDetail: (contentId) => `/admin/contents/${contentId}`,
    adminContentStatus: (contentId) => `/admin/contents/${contentId}/status`,
    adminContentsBatchDelete: '/admin/contents/batch-delete',
    adminOrders: '/admin/orders',
    adminOrderStatus: (orderId) => `/admin/orders/${orderId}/status`,
    adminPublishContent: '/admin/contents/publish',
    user: (userId) => `/user/${userId}`,
    points: (userId) => `/points/${userId}`,
    pointsExchange: '/points/exchange',
    tasksComplete: '/tasks/complete',
    messages: (userId) => `/messages/${userId}`,
    messagesSend: '/messages/send',
    chat: (userId, otherUserId) => `/chat/${userId}/${otherUserId}`,
    // 消息中心（我的消息：组队申请/申请结果/系统通知）
    msgCenter: {
      list: '/messages/list',
      unreadCount: '/messages/unread-count',
      read: '/messages/read',
      teamApply: '/messages/team-apply',
      applyAction: '/messages/apply/action'
    },
    testDB: '/test-db',
    // 公益任务 API
    charity: {
      list: '/charity/list',
      detail: (id) => `/charity/detail/${id}`,
      participate: '/charity/participate',
      uploadImages: '/charity/upload-images',
      submit: '/charity/submit',
      mySubmissions: '/charity/my-submissions',
      submission: (id) => `/charity/submission/${id}`,
      adminSubmissions: '/charity/admin/submissions',
      adminReview: (id) => `/charity/admin/review/${id}`
    },
    auth: {
      // 注册 & 激活
      register: '/auth/register',
      activate: (token) => `/auth/activate/${token}`,
      resendActivation: '/auth/resend-activation',
      // 邮箱验证码
      sendEmailCode: '/auth/email/send-code',
      // 密码登录
      login: '/auth/login',
      // 密码找回
      forgotPasswordSendCode: '/auth/forgot-password/send-code',
      forgotPasswordVerifyCode: '/auth/forgot-password/verify-code',
      resetPassword: '/auth/reset-password',
      // 令牌管理
      refreshToken: '/auth/refresh-token',
      logout: '/auth/logout',
      logoutAll: '/auth/logout-all',
      // 账号注销（永久删除账户）
      deleteAccount: '/auth/delete-account'
    },
    
    // 社区笔记（发现页 + 发布笔记）
    notes: {
      feed: '/notes',
      topics: '/notes/topics',
      detail: (id) => `/notes/${id}`,
      publish: '/notes',
      mine: '/notes/mine',
      like: (id) => `/notes/${id}/like`,
      comments: (id) => `/notes/${id}/comments`,
      addComment: (id) => `/notes/${id}/comments`,
      follow: (userId) => `/social/follow/${userId}`
    },
    // 图片/视频通用上传
    upload: {
      images: '/upload/images',
      video: '/upload/video'
    },

    studentAuth: {
      apply: '/student-auth/apply',
      status: '/student-auth/status'
    },

    // 智旅问道（旅行 AI 助手）
    ai: {
      qa: '/ai/travel-qa',
      guide: '/ai/guide',
      plan: '/ai/plan',
      refine: '/ai/refine',
      preferences: '/ai/preferences',
      plans: '/ai/plans',
      planDetail: (id) => `/ai/plans/${id}`
    }
  },
  
  buildURL: (endpoint) => {
    if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
      return endpoint;
    }
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    return `${apiConfig.baseURL}${cleanEndpoint}`;
  }
};