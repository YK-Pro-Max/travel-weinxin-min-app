// app.js
const auth = require('./utils/auth')
const logger = require('./utils/logger')
const cache = require('./utils/cache')
const notify = require('./utils/notify')
const wsClient = require('./utils/ws-client')
const apiConfig = require('./config/api')
const { resolveImageUrl } = require('./utils/image')

App({
  onLaunch(options) {
    logger.info('智旅先锋小程序启动', { 
      scene: options.scene,
      query: options.query,
      path: options.path
    })
    
    // 日志埋点初始化
    logger.init({
      level: logger.LOG_LEVELS.DEBUG,
      enableReport: false // 开发环境下关闭上报，生产环境开启
    })
    
    this.setupRouteGuard()
    this.initUserInfo()
    this.setUpTokenRefresh()
    this.setUpPageInterceptors()
    this.initPrivacyAuthorization()
    this.setupNetworkMonitor()

    // 预热 API baseURL：启动时探测一次可用后端，避免首次业务请求打到
    // 错误的地址触发 ERR_CONNECTION_REFUSED。
    try {
      const request = require('./utils/request')
      request.ensureWorkingBaseURL().catch(() => {})
    } catch (e) {
      // ignore
    }

    // 消息通知初始化：已登录时连接 WebSocket 接收实时消息推送
    // （组队申请等 message.new 事件 → 未读角标/震动/提示音）
    this.initMessageNotify()
  },

  /**
   * 初始化消息通知（登录态下生效；登录成功后由 loginSuccess 再次触发）
   */
  initMessageNotify() {
    try {
      notify.init()
    } catch (e) {
      logger.warn('消息通知初始化失败', { error: e.message })
    }
  },

  onShow(options) {
    logger.debug('小程序切到前台', options)
    // 回前台：重连 WS（小程序切后台可能被系统断开）并立即刷新未读角标
    if (this.globalData.isAuthenticated) {
      wsClient.resetForRelogin()
      wsClient.connect()
      notify.refreshUnread()
    }
  },

  onHide() {
    logger.debug('小程序切到后台')
    logger.flushAll()
  },

  onError(msg) {
    logger.error('小程序全局错误', { message: msg })
    console.error('小程序全局错误:', msg)
  },

  /**
   * 全局路由防抖锁：拦截快速连点/重复触发的页面跳转。
   * 两次 navigateTo 竞争会导致前一个 webview 被销毁，框架报
   * "routeDone with a webviewId X is not found"，此处在源头统一拦截。
   */
  setupRouteGuard() {
    const RAPID_LOCK_MS = 500    // 任意两次路由之间的最小间隔（仅导航进行中生效）
    const DUP_WINDOW_MS = 1000   // 同一 URL 的去重窗口
    const SETTLE_FALLBACK_MS = 800 // complete 未回调时的解锁兜底
    let lastTime = 0
    let lastUrl = ''

    ;['navigateTo', 'redirectTo', 'switchTab', 'reLaunch', 'navigateBack'].forEach((name) => {
      const original = wx[name]
      if (typeof original !== 'function') return
      wx[name] = function (options = {}) {
        const now = Date.now()
        const url = options.url || ''
        const isDuplicate = url && url === lastUrl && now - lastTime < DUP_WINDOW_MS
        const isRapid = now - lastTime < RAPID_LOCK_MS
        if (isDuplicate || isRapid) {
          logger.warn(`已拦截重复路由 ${name}: ${url || '(back)'}`, { isDuplicate, isRapid })
          return
        }
        lastTime = now
        lastUrl = url
        // 导航落定（complete 回调或兜底计时）后解除去重状态，
        // 避免"返回后立刻再次进入同一页"这类合法操作被 1s 窗口误伤
        let settled = false
        const settle = () => {
          if (settled) return
          settled = true
          lastUrl = ''
          lastTime = 0
        }
        const wrapped = Object.assign({}, options)
        const origComplete = wrapped.complete
        wrapped.complete = function () {
          settle()
          if (typeof origComplete === 'function') origComplete.apply(this, arguments)
        }
        const ret = original.call(wx, wrapped)
        setTimeout(settle, SETTLE_FALLBACK_MS)
        return ret
      }
    })
  },

  initUserInfo() {
    try {
      const userInfo = wx.getStorageSync('userInfo')
      const token = wx.getStorageSync('token')

      if (userInfo && token) {
        this.globalData.userInfo = userInfo
        this.globalData.token = token
        this.globalData.isAuthenticated = true
        logger.debug('从缓存恢复用户登录态')
      }
    } catch (e) {
      logger.error('恢复用户信息失败', { error: e.message })
    }
  },

  setUpTokenRefresh() {
    this.tokenRefreshTimer = setInterval(async () => {
      if (this.globalData.isAuthenticated && auth.isTokenExpired()) {
        try {
          const result = await auth.refreshToken()
          if (result.success) {
            logger.debug('Token自动刷新成功')
          } else {
            logger.warn('Token刷新失败，需要重新登录')
            this.forceLogout()
          }
        } catch (error) {
          logger.error('Token自动刷新异常', { error: error.message }, true)
        }
      }
    }, 5 * 60 * 1000)
  },

  setUpPageInterceptors() {
    this.globalData.authRequiredPages = [
      'pages/profile/profile',
      'pages/settings/settings',
      'pages/points/points',
      'pages/orders/orders',
      'pages/messages/messages',
      'pages/mall/cart',
      'pages/order/confirm',
      'pages/profile/personal-info/personal-info',
      'pages/security-authentication/security-authentication',
      'pages/real-name-auth/real-name-auth',
      'pages/student-auth/student-auth'
    ]
  },

  /**
   * 初始化微信隐私授权
   * 根据微信平台要求，处理用户隐私协议授权
   */
  initPrivacyAuthorization() {
    // 检查是否需要隐私授权
    if (typeof wx.getPrivacySetting === 'function') {
      wx.getPrivacySetting({
        success: (res) => {
          logger.debug('隐私设置状态', res)
          if (res.needAuthorization) {
            // 需要用户同意隐私协议
            this.globalData.needPrivacyAuth = true
            // 监听隐私接口调用
            if (typeof wx.onNeedPrivacyAuthorization === 'function') {
              wx.onNeedPrivacyAuthorization((resolve, eventInfo) => {
                logger.debug('需要隐私授权', { event: eventInfo.referrer })
                // 此处可以弹出自定义隐私弹窗
                // 调用 resolve({ event: 'agree' }) 同意
                // 或 resolve({ event: 'disagree' }) 拒绝
                this.globalData.privacyResolve = resolve
                this.globalData.privacyEventInfo = eventInfo
              })
            }
          } else {
            this.globalData.needPrivacyAuth = false
          }
        },
        fail: (err) => {
          logger.warn('获取隐私设置失败', err)
        }
      })
    }
  },

  /**
   * 处理用户隐私授权
   */
  handlePrivacyAgree() {
    if (this.globalData.privacyResolve) {
      this.globalData.privacyResolve({ event: 'agree', buttonId: 'agree-btn' })
      this.globalData.privacyResolve = null
      this.globalData.needPrivacyAuth = false
      logger.logEvent('privacy_agree')
    }
  },

  handlePrivacyDisagree() {
    if (this.globalData.privacyResolve) {
      this.globalData.privacyResolve({ event: 'disagree' })
      this.globalData.privacyResolve = null
      logger.logEvent('privacy_disagree')
    }
  },

  /**
   * 网络状态监控
   */
  setupNetworkMonitor() {
    wx.getNetworkType({
      success: (res) => {
        this.globalData.networkType = res.networkType
        logger.debug('当前网络类型', { networkType: res.networkType })
      }
    })

    wx.onNetworkStatusChange((res) => {
      const oldType = this.globalData.networkType
      this.globalData.networkType = res.networkType
      this.globalData.isConnected = res.isConnected
      
      logger.logEvent('network_change', {
        from: oldType,
        to: res.networkType,
        isConnected: res.isConnected
      })
      
      if (!res.isConnected) {
        wx.showToast({ title: '网络已断开', icon: 'none', duration: 2000 })
      } else {
        // 网络恢复，清除缓存的服务器地址以便重新检测
        const request = require('./utils/request')
        request.clearCachedBaseURL()
      }
    })
  },

  /**
   * 检查网络状态
   */
  checkNetworkStatus() {
    return new Promise((resolve) => {
      wx.getNetworkType({
        success: (res) => {
          const isConnected = res.networkType !== 'none'
          this.globalData.networkType = res.networkType
          this.globalData.isConnected = isConnected
          resolve(isConnected)
        },
        fail: () => resolve(true)
      })
    })
  },

  checkPageAuth(pagePath) {
    if (!this.globalData.authRequiredPages) return true
    const cleanPath = pagePath.replace(/^\//, '')
    const needsAuth = this.globalData.authRequiredPages.some(p => cleanPath.startsWith(p))
    
    if (needsAuth && !this.globalData.isAuthenticated) {
      logger.logEvent('auth_redirect', { page: cleanPath })
      wx.redirectTo({
        url: `/pages/login/login?redirect=${encodeURIComponent(pagePath)}`
      })
      return false
    }
    return true
  },

  loginSuccess(userInfo, token) {
    let formattedUserInfo

    if (userInfo.userInfo) {
      formattedUserInfo = {
        ...userInfo,
        name: userInfo.userInfo.nickName,
        avatar: resolveImageUrl(userInfo.userInfo.avatarUrl),
        isAuthenticated: true
      }
    } else {
      formattedUserInfo = {
        ...userInfo,
        name: userInfo.nickname || userInfo.nickName,
        avatar: resolveImageUrl(userInfo.avatar || userInfo.avatarUrl),
        isAuthenticated: true
      }
    }

    this.globalData.userInfo = formattedUserInfo
    this.globalData.token = token
    this.globalData.isAuthenticated = true

    wx.setStorageSync('userInfo', formattedUserInfo)
    wx.setStorageSync('token', token)

    // 登录成功：连接消息推送通道并拉取未读角标
    this.initMessageNotify()
    notify.refreshUnread()

    logger.logEvent('login_success', { 
      userId: this.getUserId(),
      name: formattedUserInfo.name
    })
  },

  async logout(allDevices = false) {
    try {
      await auth.logout(allDevices)
      logger.logEvent('logout', { allDevices })
    } catch (error) {
      logger.error('登出请求失败', { error: error.message })
    } finally {
      this.clearAuthState()
      cache.clearAll()
    }
  },

  // 账号注销：请求失败时向上抛出、登录态保持不变；成功后彻底清理本地会话
  async deleteAccount() {
    await auth.deleteAccount()
    logger.logEvent('account_deleted')
    this.clearAuthState()
    cache.clearAll()
  },

  forceLogout() {
    this.clearAuthState()

    wx.showToast({
      title: '登录已过期，请重新登录',
      icon: 'none',
      duration: 2000
    })

    setTimeout(() => {
      // 已在登录页时不重复重定向（避免叠加路由/刷新登录页）
      const pages = getCurrentPages()
      const current = pages.length ? pages[pages.length - 1].route : ''
      if (current === 'pages/login/login') return
      // reLaunch 清空页面栈，防止返回键回到登录已过期的页面
      wx.reLaunch({
        url: '/pages/login/login'
      })
    }, 1500)
  },

  clearAuthState() {
    this.globalData.userInfo = null
    this.globalData.token = null
    this.globalData.isAuthenticated = false

    // 断开消息推送通道并清零角标，停止未读数轮询（否则空 token 每 15s 触发一次 401）
    wsClient.disconnect()
    notify.stopPolling()
    notify.setUnreadCount(0)

    wx.removeStorageSync('userInfo')
    wx.removeStorageSync('token')
    wx.removeStorageSync('refresh_token')
    wx.removeStorageSync('token_expires_at')
    wx.removeStorageSync('remember_me')
  },

  checkLogin() {
    return this.globalData.isAuthenticated && !!this.globalData.token
  },

  getUserInfo() {
    return this.globalData.userInfo
  },

  getToken() {
    return this.globalData.token
  },

  getUserId() {
    if (!this.globalData.userInfo) return null
    return this.globalData.userInfo.id || this.globalData.userInfo._id
  },

  updateUserInfo(updates) {
    if (!this.globalData.userInfo) return
    
    const updatedUserInfo = {
      ...this.globalData.userInfo,
      ...updates
    }
    
    this.globalData.userInfo = updatedUserInfo
    wx.setStorageSync('userInfo', updatedUserInfo)
    
    logger.debug('用户信息已更新', { updates })
  },

  /**
   * 获取性能数据
   */
  getPerformanceData() {
    return logger.getLogBufferStats()
  },

  globalData: {
    userInfo: null,
    token: null,
    isAuthenticated: false,
    authRequiredPages: null,
    needPrivacyAuth: false,
    privacyResolve: null,
    privacyEventInfo: null,
    networkType: 'unknown',
    isConnected: true
  }
})