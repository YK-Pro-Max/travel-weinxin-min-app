// pages/profile/personal-info/personal-info.js
const { resolveImageUrl } = require('../../../utils/image.js')
const auth = require('../../../utils/auth.js')

Page({
  data: {
    // 用户信息
    userInfo: {
      name: '',
      avatar: '',
      gender: '',
      mbtiType: '',
      university: '',
      studentId: ''
    },

    // 学生认证状态：loading-加载中 none-未提交 pending-审核中 approved-已认证 rejected-已驳回 unknown-查询失败
    studentAuth: {
      status: 'loading',
      university: '',
      studentId: '',
      rejectReason: ''
    },
    authValueText: '加载中...',
    authBadge: '',       // 空字符串表示不显示徽标
    authBadgeText: '',
    
    // 编辑状态
    isEditing: false,
    editUserInfo: {},
    
    // 性别选项
    genderOptions: [
      { value: '', label: '请选择' },
      { value: 'male', label: '男' },
      { value: 'female', label: '女' },
      { value: 'other', label: '其他' }
    ],
    
    // 加载状态
    loading: false,
    saving: false,
    
    // 性别选择器索引
    genderIndex: 0
  },

  onLoad(options) {
    console.log('个人信息页面加载', options)
    this.loadUserInfo()
  },

  onShow() {
    // 页面显示时重新加载用户信息
    this.loadUserInfo()
    // 实时刷新学生认证状态（审核结果可能在其他时间点更新）
    this.loadStudentAuthStatus()
  },

  // 拉取学生认证最新状态（utils/auth 统一实现：后端拉取 + 缓存回退 + 档案回填）
  async loadStudentAuthStatus() {
    const authData = await auth.fetchStudentAuthStatus()
    this.applyStudentAuth(authData)
  },

  // 根据认证状态计算展示文案与徽标
  applyStudentAuth(authData) {
    const map = {
      loading:  { value: '加载中...', badge: '', badgeText: '' },
      none:     { value: '未认证', badge: 'none', badgeText: '未认证' },
      pending:  { value: '申请审核中，请耐心等待', badge: 'pending', badgeText: '审核中' },
      approved: { value: authData.university ? `${authData.university} (${authData.studentId})` : '已认证', badge: 'approved', badgeText: '已认证' },
      rejected: { value: authData.rejectReason ? `未通过：${authData.rejectReason}` : '认证未通过', badge: 'rejected', badgeText: '未通过' },
      unknown:  { value: '状态获取失败', badge: '', badgeText: '' }
    }
    const view = map[authData.status] || map.unknown
    this.setData({
      studentAuth: authData,
      authValueText: view.value,
      authBadge: view.badge,
      authBadgeText: view.badgeText
    })
    // 已认证时同步刷新当前页展示
    if (authData.status === 'approved') {
      this.setData({
        'userInfo.isAuthenticated': true,
        'userInfo.university': authData.university || '',
        'userInfo.studentId': authData.studentId || ''
      })
    }
  },

  // 加载用户信息
  async loadUserInfo() {
    this.setData({ loading: true })
    
    try {
      const app = getApp()
      let userInfo = app.globalData.userInfo
      
      // 如果全局数据中没有用户信息，尝试从本地存储获取
      if (!userInfo) {
        userInfo = wx.getStorageSync('userInfo')
      }
      
      // 如果还没有用户信息，跳转到登录页面
      if (!userInfo) {
        wx.redirectTo({
          url: '/pages/login/login?redirect=/pages/profile/personal-info/personal-info'
        })
        return
      }
      
      // 格式化用户信息
    const formattedUserInfo = this.formatUserInfo(userInfo)
    const editUserInfo = JSON.parse(JSON.stringify(formattedUserInfo))
    
    // 计算性别选择器的索引
    const genderIndex = this.calculateGenderIndex(editUserInfo.gender)
    
    this.setData({
      userInfo: formattedUserInfo,
      editUserInfo: editUserInfo,
      genderIndex: genderIndex
    })
      
    } catch (error) {
      console.error('加载用户信息失败:', error)
      wx.showToast({
        title: '加载失败',
        icon: 'error'
      })
    } finally {
      this.setData({ loading: false })
    }
  },

  // 格式化用户信息
  formatUserInfo(userInfo) {
    // 确保所有字段都有默认值
    return {
      name: userInfo.name || '',
      avatar: resolveImageUrl(userInfo.avatar || ''),
      gender: userInfo.gender || '',
      mbtiType: userInfo.mbtiType || '',
      university: userInfo.university || '',
      studentId: userInfo.studentId || ''
    }
  },

  // 切换编辑模式
  toggleEditMode() {
    const isEditing = !this.data.isEditing
    const editUserInfo = isEditing ? JSON.parse(JSON.stringify(this.data.userInfo)) : {}
    
    // 计算性别选择器的索引
    const genderIndex = this.calculateGenderIndex(editUserInfo.gender)
    
    this.setData({ 
      isEditing,
      editUserInfo,
      genderIndex
    })
  },
  
  // 计算性别选择器索引
  calculateGenderIndex(gender) {
    return this.data.genderOptions.findIndex(item => item.value === gender)
  },

  // 处理输入变化
  onInputChange(e) {
    const { field } = e.currentTarget.dataset
    const value = e.detail.value
    
    this.setData({
      [`editUserInfo.${field}`]: value
    })
  },

  // 选择性别
  onGenderSelect(e) {
    const index = e.detail.value
    const genderValue = this.data.genderOptions[index].value
    this.setData({
      'editUserInfo.gender': genderValue,
      genderIndex: index
    })
  },

  // 上传头像
  onUploadAvatar() {
    const that = this
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success(res) {
        const tempFilePath = res?.tempFilePaths?.[0] || ''
        if (!tempFilePath) {
          wx.showToast({ title: '图片选择失败', icon: 'none' })
          return
        }
        that.setData({
          'editUserInfo.avatar': tempFilePath
        })
        
        // 这里可以添加上传到服务器的逻辑
        // that.uploadAvatarToServer(tempFilePath)
      }
    })
  },

  // 保存个人信息
  onSaveInfo() {
    const { editUserInfo } = this.data
    
    // 验证必填字段
    if (!editUserInfo.name || !editUserInfo.name.trim()) {
      wx.showToast({
        title: '请输入昵称',
        icon: 'none'
      })
      return
    }
    
    this.setData({ saving: true })
    
    try {
      // 更新本地数据
      this.setData({
        userInfo: editUserInfo,
        isEditing: false
      })
      
      // 更新全局数据
      const app = getApp()
      app.globalData.userInfo = {
        ...app.globalData.userInfo,
        ...editUserInfo
      }
      
      // 保存到本地存储
      wx.setStorageSync('userInfo', app.globalData.userInfo)
      
      wx.showToast({
        title: '保存成功',
        icon: 'success',
        duration: 1500
      })
      
    } catch (error) {
      console.error('保存用户信息失败:', error)
      wx.showToast({
        title: '保存失败',
        icon: 'error'
      })
    } finally {
      this.setData({ saving: false })
    }
  },

  // 取消编辑
  onCancelEdit() {
    this.setData({
      isEditing: false,
      editUserInfo: {}
    })
  },

  // 跳转到MBTI测试
  navigateToMBTITest() {
    wx.navigateTo({
      url: '/pages/match/mbti-test'
    })
  },

  // 跳转到学生认证
  navigateToStudentAuth() {
    wx.navigateTo({
      url: '/pages/student-auth/student-auth'
    })
  },

  // 跳转到实名认证
  navigateToRealNameAuth() {
    wx.navigateTo({
      url: '/pages/real-name-auth/real-name-auth'
    })
  }
})