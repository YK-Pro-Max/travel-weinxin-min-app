const auth = require('../../utils/auth')

Page({
  data: {
    // 当前激活的 tab: 'login' | 'register' | 'forgot'
    activeTab: 'login',
    isSubmitting: false,
    redirectUrl: '',
    agreed: false,
    errorMessage: '',

    // ===== 密码登录表单 =====
    loginForm: {
      identifier: '',
      password: ''
    },

    // ===== 注册表单 =====
    registerForm: {
      username: '',
      email: '',
      password: '',
      confirmPassword: '',
      nickname: ''
    },

    // ===== 找回密码表单 =====
    // 步骤: 1=输入账号, 2=验证验证码, 3=设置新密码
    forgotStep: 1,
    forgotForm: {
      identifier: '',
      code: '',
      newPassword: '',
      confirmPassword: ''
    },
    forgotResetToken: ''
  },

  onLoad(options) {
    this.setData({
      redirectUrl: options.redirect || ''
    })
  },

  // ==================== Tab 切换 ====================

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    this.setData({
      activeTab: tab,
      errorMessage: '',
      forgotStep: 1,
      forgotResetToken: ''
    })
  },

  // ==================== 协议勾选 ====================

  onAgreementChange(e) {
    this.setData({
      agreed: e.detail.value.includes('agree')
    })
  },

  checkAgreement() {
    if (!this.data.agreed) {
      wx.showToast({ title: '请阅读并同意相关协议', icon: 'none' })
      return false
    }
    return true
  },

  // ==================== 表单输入 ====================

  onLoginInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({
      [`loginForm.${field}`]: e.detail.value,
      errorMessage: ''
    })
  },

  onRegisterInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({
      [`registerForm.${field}`]: e.detail.value,
      errorMessage: ''
    })
  },

  onForgotInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({
      [`forgotForm.${field}`]: e.detail.value,
      errorMessage: ''
    })
  },

  // ==================== 密码登录 ====================

  async handlePasswordLogin() {
    if (!this.checkAgreement()) return

    const { identifier, password } = this.data.loginForm

    if (!identifier) {
      this.setData({ errorMessage: '请输入账号（用户名/邮箱）' })
      return
    }
    if (!password) {
      this.setData({ errorMessage: '请输入密码' })
      return
    }
    if (password.length < 6) {
      this.setData({ errorMessage: '密码至少需要6个字符' })
      return
    }
    if (this.data.isSubmitting) return

    this.setData({ isSubmitting: true, errorMessage: '' })

    try {
      wx.showLoading({ title: '登录中...' })
      const result = await auth.passwordLogin(identifier, password)
      wx.hideLoading()

      if (result.success) {
        wx.showToast({ title: '登录成功', icon: 'success' })
        setTimeout(() => this.navigateAfterLogin(), 1000)
      } else {
        throw new Error(result.message)
      }
    } catch (error) {
      wx.hideLoading()
      this.setData({
        errorMessage: error.message || '登录失败，请稍后重试',
        isSubmitting: false
      })
    }
  },

  // ==================== 注册 ====================

  validateRegisterForm() {
    const { username, email, password, confirmPassword } = this.data.registerForm

    if (!username || username.length < 3) {
      this.setData({ errorMessage: '用户名至少需要3个字符' })
      return false
    }
    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      this.setData({ errorMessage: '用户名只能包含字母、数字和下划线' })
      return false
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.setData({ errorMessage: '请输入有效的邮箱地址' })
      return false
    }
    if (!password || password.length < 6) {
      this.setData({ errorMessage: '密码至少需要6个字符' })
      return false
    }
    if (!/[a-zA-Z]/.test(password)) {
      this.setData({ errorMessage: '密码必须包含字母' })
      return false
    }
    if (!/[0-9]/.test(password)) {
      this.setData({ errorMessage: '密码必须包含数字' })
      return false
    }
    if (!/[A-Z]/.test(password)) {
      this.setData({ errorMessage: '密码必须包含大写字母' })
      return false
    }
    if (!/[a-z]/.test(password)) {
      this.setData({ errorMessage: '密码必须包含小写字母' })
      return false
    }
    if (password !== confirmPassword) {
      this.setData({ errorMessage: '两次输入的密码不一致' })
      return false
    }
    return true
  },

  async handleRegister() {
    if (!this.checkAgreement()) return
    if (!this.validateRegisterForm()) return
    if (this.data.isSubmitting) return

    const { username, email, password, nickname } = this.data.registerForm

    this.setData({ isSubmitting: true, errorMessage: '' })

    try {
      wx.showLoading({ title: '注册中...' })
      const result = await auth.register({ username, email, password, nickname })
      wx.hideLoading()

      if (result.success) {
        wx.showModal({
          title: '注册成功',
          content: '注册成功！请前往邮箱激活账号后再登录。',
          showCancel: false,
          confirmText: '去登录',
          success: () => {
            this.setData({
              activeTab: 'login',
              loginForm: { identifier: email, password: '' }
            })
          }
        })
        this.setData({ isSubmitting: false })
      } else {
        throw new Error(result.message)
      }
    } catch (error) {
      wx.hideLoading()
      this.setData({
        errorMessage: error.message || '注册失败，请稍后重试',
        isSubmitting: false
      })
    }
  },

  // ==================== 密码找回 ====================

  async handleForgotSendCode() {
    const { identifier } = this.data.forgotForm
    if (!identifier) {
      this.setData({ errorMessage: '请输入账号（用户名/邮箱）' })
      return
    }
    if (this.data.isSubmitting) return

    this.setData({ isSubmitting: true, errorMessage: '' })

    try {
      wx.showLoading({ title: '发送中...' })
      const result = await auth.sendForgotPasswordCode(identifier)
      wx.hideLoading()

      if (result.success) {
        wx.showToast({ title: '验证码已发送', icon: 'success' })
        this.setData({ forgotStep: 2 })
      } else {
        throw new Error(result.message)
      }
    } catch (error) {
      wx.hideLoading()
      this.setData({
        errorMessage: error.message || '发送验证码失败',
        isSubmitting: false
      })
    }
  },

  async handleForgotVerifyCode() {
    const { identifier, code } = this.data.forgotForm
    if (!code || code.length !== 6) {
      this.setData({ errorMessage: '请输入6位验证码' })
      return
    }
    if (this.data.isSubmitting) return

    this.setData({ isSubmitting: true, errorMessage: '' })

    try {
      wx.showLoading({ title: '验证中...' })
      const result = await auth.verifyForgotPasswordCode(identifier, code)
      wx.hideLoading()

      if (result.success && result.data.resetToken) {
        this.setData({
          forgotStep: 3,
          forgotResetToken: result.data.resetToken
        })
      } else {
        throw new Error(result.message || '验证失败')
      }
    } catch (error) {
      wx.hideLoading()
      this.setData({
        errorMessage: error.message || '验证失败',
        isSubmitting: false
      })
    }
  },

  async handleResetPassword() {
    const { newPassword, confirmPassword } = this.data.forgotForm

    if (!newPassword || newPassword.length < 6) {
      this.setData({ errorMessage: '新密码至少需要6个字符' })
      return
    }
    if (!/[a-zA-Z]/.test(newPassword)) {
      this.setData({ errorMessage: '新密码必须包含字母' })
      return
    }
    if (!/[0-9]/.test(newPassword)) {
      this.setData({ errorMessage: '新密码必须包含数字' })
      return
    }
    if (newPassword !== confirmPassword) {
      this.setData({ errorMessage: '两次输入的密码不一致' })
      return
    }
    if (this.data.isSubmitting) return

    this.setData({ isSubmitting: true, errorMessage: '' })

    try {
      wx.showLoading({ title: '重置中...' })
      const result = await auth.resetPassword(this.data.forgotResetToken, newPassword)
      wx.hideLoading()

      if (result.success) {
        wx.showModal({
          title: '密码重置成功',
          content: '密码已重置，请使用新密码登录。',
          showCancel: false,
          confirmText: '去登录',
          success: () => {
            this.setData({
              activeTab: 'login',
              forgotStep: 1,
              forgotResetToken: '',
              loginForm: { identifier: '', password: '' }
            })
          }
        })
      } else {
        throw new Error(result.message)
      }
      this.setData({ isSubmitting: false })
    } catch (error) {
      wx.hideLoading()
      this.setData({
        errorMessage: error.message || '重置密码失败',
        isSubmitting: false
      })
    }
  },

  // ==================== 导航 ====================

  navigateAfterLogin() {
    const redirectUrl = this.data.redirectUrl
    if (redirectUrl) {
      const decodedUrl = decodeURIComponent(redirectUrl)
      const tabBarPages = ['pages/index/index', 'pages/match/match', 'pages/ask/ask', 'pages/mall/mall', 'pages/profile/profile']
      if (tabBarPages.includes(decodedUrl.replace(/^\//, ''))) {
        wx.switchTab({ url: '/' + decodedUrl })
      } else {
        wx.redirectTo({ url: decodedUrl })
      }
    } else {
      wx.switchTab({ url: '/pages/profile/profile' })
    }
  },

  // ==================== 协议弹窗 ====================

  onTermsTap() {
    wx.showModal({ title: '用户协议', content: '用户协议内容...', showCancel: false })
  },

  onPrivacyTap() {
    wx.showModal({ title: '隐私政策', content: '隐私政策内容...', showCancel: false })
  },

  onPlatformTap() {
    wx.showModal({ title: '平台服务协议', content: '平台服务协议内容...', showCancel: false })
  }
})