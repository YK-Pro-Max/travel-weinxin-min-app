// create-team.js - 分步骤优化版
// 功能：
// 1. 分步骤表单设计
// 2. 智能草稿自动保存
// 3. 草稿恢复和继续编辑
// 4. 步骤间导航和验证
// 5. 组队封面上传（选择/校验/16:9裁剪/进度/重试）

const request = require('../../utils/request.js')
const { resolveImageUrl } = require('../../utils/image.js')

// 封面约束常量
const COVER_MAX_SIZE = 5 * 1024 * 1024 // 5MB
const COVER_ALLOWED_TYPES = ['jpg', 'jpeg', 'png']

// 旅行照片约束（与后端 /upload/images 限制一致：单张 5MB，最多 9 张）
const PHOTO_MAX_COUNT = 9
const PHOTO_ALLOWED_TYPES = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp']

Page({
  data: {
    // 步骤管理
    currentStep: 1,
    totalSteps: 3,
    
    // 表单数据
    teamInfo: {
      origin: '',
      destination: '',
      startTime: '',
      endTime: '',
      teamSize: 2,
      tags: [],
      plan: '',
      requirements: '',
      budget: '',
      location: '',
      cover: '', // 组队封面（后端相对路径 /uploads/images/xxx；选填）
      photos: [] // 旅行照片（后端相对路径数组，按上传顺序展示）
    },

    // 旅行照片上传项：{ key, path(本地预览图), url(后端相对路径), status, percent }
    photoItems: [],
    photoMaxCount: PHOTO_MAX_COUNT,

    // 组队封面状态
    coverUrl: '',            // 展示用完整地址（由 teamInfo.cover 解析而来）
    coverUploading: false,   // 上传中标记，同时用于防重入
    coverUploadPercent: 0,   // 上传进度 0-100
    coverUploadError: '',    // 上传错误信息（有值且非上传中时展示重试条）

    // 标签选中映射，供 WXML 取值（Mustache 不支持 includes 等方法调用）
    tagMap: {},
    
    // 标签分类
    tagCategories: [
      {
        name: '兴趣爱好',
        tags: [
          { name: '拍照党', icon: '📷' },
          { name: '美食控', icon: '🍔' },
          { name: '摄影达人', icon: '📸' },
          { name: '购物狂', icon: '🛍️' },
          { name: '文艺青年', icon: '🎨' }
        ]
      },
      {
        name: '旅行方式',
        tags: [
          { name: '徒步爱好者', icon: '🚶' },
          { name: '背包客', icon: '🎒' },
          { name: '户外运动', icon: '⛰️' }
        ]
      },
      {
        name: '探索主题',
        tags: [
          { name: '文化探索', icon: '🏛️' },
          { name: '历史迷', icon: '📜' },
          { name: '自然爱好者', icon: '🌿' }
        ]
      },
      {
        name: '特色标签',
        tags: [
          { name: '美食家', icon: '👨‍🍳' }
        ]
      }
    ],
    
    // 状态管理
    isLoading: false,
    isSaving: false,
    hasDraft: false,
    
    // 错误管理
    currentStepErrors: {},
    allErrors: {},
    
    // 配置
    maxTeamSize: 20,
    minTeamSize: 2,
    todayDate: '',
    teamType: 'same',
    
    // 草稿相关
    draftId: null,
    lastSavedAt: null,
    autoSaveTimer: null,
    
    // 防抖配置
    AUTO_SAVE_DELAY: 2000 // 2秒后自动保存
  },
  
  // ==================== 生命周期 ====================
  
  onLoad(options) {
    console.log('发起组队页面加载', options)
    
    // 页面存活标记：上传等异步回调据此判断是否还能 setData，
    // 避免页面已销毁后继续写入视图触发框架异常
    this._pageAlive = true
    
    this.setTodayDate()
    this.setData({
      teamType: options.teamType || 'same'
    })
    
    // 检查是否有草稿可以恢复
    this.checkAndRecoverDraft()
    
    // 初始化默认时间
    this.initFormData()
  },
  
  onUnload() {
    // 先标记页面已销毁，后续异步回调不再 setData
    this._pageAlive = false
    
    // 清理定时器
    if (this.data.autoSaveTimer) {
      clearTimeout(this.data.autoSaveTimer)
    }
    
    // 中止未完成的上传，避免离开页面后孤儿请求
    if (this._coverUploadTask && typeof this._coverUploadTask.abort === 'function') {
      try { this._coverUploadTask.abort() } catch (e) {}
    }
    this._coverUploadTask = null

    // 中止未完成的照片上传
    if (this._photoTasks) {
      Object.keys(this._photoTasks).forEach(key => {
        const task = this._photoTasks[key]
        if (task && typeof task.abort === 'function') {
          try { task.abort() } catch (e) {}
        }
      })
    }
    this._photoTasks = {}
    
    // 立即落盘草稿（此前用 2s 防抖，会在页面销毁后仍执行 setData）
    try {
      this.persistDraft()
    } catch (e) {
      console.error('离开页面保存草稿失败:', e)
    }
  },
  
  // ==================== 草稿管理 ====================
  
  /**
   * 检查并恢复草稿
   */
  checkAndRecoverDraft() {
    const drafts = wx.getStorageSync('teamDrafts') || []
    
    if (drafts.length > 0) {
      // 查找最近的草稿
      const latestDraft = drafts.reduce((prev, curr) => 
        (prev.updatedAt || prev.createdAt) > (curr.updatedAt || curr.createdAt) ? prev : curr
      )
      
      wx.showModal({
        title: '发现未完成的组队',
        content: '是否继续编辑上次的草稿？',
        confirmText: '继续编辑',
        cancelText: '重新创建',
        success: (res) => {
          if (res.confirm) {
            this.recoverDraft(latestDraft)
          }
        }
      })
    }
  },
  
  /**
   * 恢复草稿
   */
  recoverDraft(draft) {
    const restoredTags = draft.tags || []
    const restoredPhotos = Array.isArray(draft.photos) ? draft.photos : []
    const tagMap = {}
    restoredTags.forEach(t => { tagMap[t] = true })
    // 恢复数据
    this.setData({
      teamInfo: {
        origin: draft.origin || '',
        destination: draft.destination || '',
        startTime: draft.startTime || '',
        endTime: draft.endTime || '',
        teamSize: draft.teamSize || 2,
        tags: restoredTags,
        plan: draft.plan || '',
        requirements: draft.requirements || '',
        budget: draft.budget || '',
        location: draft.location || '',
        cover: draft.cover || '',
        photos: restoredPhotos
      },
      tagMap,
      coverUrl: resolveImageUrl(draft.cover || ''),
      // 已上传照片按原顺序恢复为可删除/可预览的已完成项
      photoItems: restoredPhotos.map((url, index) => ({
        key: 'draft_' + index + '_' + Date.now(),
        path: resolveImageUrl(url),
        url,
        status: 'done',
        percent: 100
      })),
      draftId: draft.id,
      hasDraft: true,
      lastSavedAt: draft.updatedAt || draft.createdAt
    })
    
    // 验证并确定当前步骤
    this.determineCurrentStep()
    
    wx.showToast({
      title: '草稿已恢复',
      icon: 'success'
    })
  },
  
  /**
   * 自动保存草稿（防抖）
   */
  autoSaveDraft() {
    // 清除之前的定时器
    if (this.data.autoSaveTimer) {
      clearTimeout(this.data.autoSaveTimer)
    }
    
    // 设置新的定时器
    const timer = setTimeout(() => {
      // 页面已销毁则不再写视图
      if (this._pageAlive === false) return
      this.saveDraft()
    }, this.data.AUTO_SAVE_DELAY)
    
    this.setData({ autoSaveTimer: timer })
  },
  
  /**
   * 把当前表单写入本地存储（纯数据操作，不触碰视图）
   * 供 saveDraft 与 onUnload 复用
   */
  persistDraft() {
    let drafts = wx.getStorageSync('teamDrafts') || []
    
    // 获取用户学校信息（未认证时为空，草稿不带学校）
    const userUniversity = wx.getStorageSync('userUniversity') || ''

    const draftData = {
      ...this.data.teamInfo,
      id: this.data.draftId || Date.now(),
      teamType: this.data.teamType,
      university: userUniversity,
      creator: '当前用户',
      currentMembers: 1,
      createdAt: this.data.draftId ? this.data.lastSavedAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastStep: this.data.currentStep, // 保存当前步骤
      status: 'draft'
    }
    
    // 更新或添加草稿
    if (this.data.draftId) {
      const draftIndex = drafts.findIndex(item => item.id === this.data.draftId)
      if (draftIndex > -1) {
        drafts[draftIndex] = draftData
      } else {
        drafts.push(draftData)
      }
    } else {
      drafts.push(draftData)
    }
    
    // 保存草稿
    wx.setStorageSync('teamDrafts', drafts)
    return draftData
  },
  
  /**
   * 立即保存草稿
   */
  async saveDraft() {
    if (this.data.isSaving) return
    
    try {
      this.setData({ isSaving: true })
      
      const draftData = this.persistDraft()
      
      this.setData({
        hasDraft: true,
        draftId: draftData.id,
        lastSavedAt: draftData.updatedAt
      })
      
      console.log('草稿自动保存成功')
      
    } catch (error) {
      console.error('保存草稿失败:', error)
    } finally {
      if (this._pageAlive !== false) {
        this.setData({ isSaving: false })
      }
    }
  },
  
  /**
   * 删除草稿
   */
  deleteDraft() {
    if (!this.data.draftId) return
    
    let drafts = wx.getStorageSync('teamDrafts') || []
    const draftIndex = drafts.findIndex(item => item.id === this.data.draftId)
    
    if (draftIndex > -1) {
      drafts.splice(draftIndex, 1)
      wx.setStorageSync('teamDrafts', drafts)
      
      this.setData({
        hasDraft: false,
        draftId: null
      })
    }
  },
  
  // ==================== 步骤管理 ====================
  
  /**
   * 根据数据确定当前步骤
   */
  determineCurrentStep() {
    const { teamInfo } = this.data
    let step = 1
    
    // 检查步骤1是否完成
    if (teamInfo.origin && teamInfo.destination && teamInfo.startTime && teamInfo.endTime) {
      step = 2
      
      // 检查步骤2是否完成
      if (teamInfo.tags.length > 0) {
        step = 3
      }
    }
    
    this.setData({ currentStep: step })
  },
  
  /**
   * 进入下一步
   */
  onNextStep() {
    // 验证当前步骤
    if (!this.validateCurrentStep()) {
      return
    }
    
    // 保存当前进度
    this.saveDraft()
    
    if (this.data.currentStep < this.data.totalSteps) {
      // 添加动画效果
      const stepAnimation = wx.createAnimation({
        duration: 300,
        timingFunction: 'ease-out'
      })
      
      stepAnimation.opacity(0).translateX(-30).step()
      this.setData({ stepAnimation: stepAnimation.export() })
      
      setTimeout(() => {
        this.setData({
          currentStep: this.data.currentStep + 1,
          currentStepErrors: {} // 清除当前步骤错误
        })
        
        stepAnimation.opacity(1).translateX(0).step()
        this.setData({ stepAnimation: stepAnimation.export() })
      }, 300)
    }
  },
  
  /**
   * 返回上一步
   */
  onPrevStep() {
    if (this.data.currentStep > 1) {
      // 保存当前进度
      this.saveDraft()
      
      const stepAnimation = wx.createAnimation({
        duration: 300,
        timingFunction: 'ease-out'
      })
      
      stepAnimation.opacity(0).translateX(30).step()
      this.setData({ stepAnimation: stepAnimation.export() })
      
      setTimeout(() => {
        this.setData({
          currentStep: this.data.currentStep - 1,
          currentStepErrors: {}
        })
        
        stepAnimation.opacity(1).translateX(0).step()
        this.setData({ stepAnimation: stepAnimation.export() })
      }, 300)
    }
  },
  
  /**
   * 跳转到指定步骤（已完成的步骤）
   */
  goToStep(e) {
    const targetStep = parseInt(e.currentTarget.dataset.step)
    
    // 只能跳转到已完成的步骤或当前步骤
    if (targetStep < this.data.currentStep) {
      this.setData({
        currentStep: targetStep,
        currentStepErrors: {}
      })
    }
  },
  
  // ==================== 表单验证 ====================
  
  /**
   * 验证当前步骤
   */
  validateCurrentStep() {
    const step = this.data.currentStep
    let errors = {}
    
    switch (step) {
      case 1:
        errors = this.validateStep1()
        break
      case 2:
        errors = this.validateStep2()
        break
      case 3:
        // 预览步骤，不需要验证
        errors = {}
        break
    }
    
    this.setData({ currentStepErrors: errors })
    return Object.keys(errors).length === 0
  },
  
  /**
   * 验证步骤1: 基本信息
   */
  validateStep1() {
    const errors = {}
    const { teamInfo } = this.data
    
    if (!(teamInfo.origin || '').trim()) {
      errors.origin = '请输入出发地'
    }
    
    if (!teamInfo.destination.trim()) {
      errors.destination = '请输入目的地'
    }
    
    if (!teamInfo.startTime) {
      errors.startTime = '请选择出发时间'
    }
    
    if (!teamInfo.endTime) {
      errors.endTime = '请选择结束时间'
    }
    
    if (teamInfo.startTime && teamInfo.endTime && teamInfo.startTime > teamInfo.endTime) {
      errors.dateRange = '出发时间不能晚于结束时间'
    }
    
    return errors
  },
  
  /**
   * 验证步骤2: 旅行细节
   */
  validateStep2() {
    const errors = {}
    const { teamInfo } = this.data
    
    if (teamInfo.tags.length === 0) {
      errors.tags = '请至少选择一个旅行标签'
    }
    
    if (teamInfo.tags.length > 5) {
      errors.tags = '最多选择5个标签'
    }
    
    return errors
  },
  
  /**
   * 完整表单验证（发布前）
   */
  validateFullForm() {
    const errors = {}
    const { teamInfo } = this.data
    
    // 步骤1验证
    if (!(teamInfo.origin || '').trim()) {
      errors.origin = '请输入出发地'
    }
    
    if (!teamInfo.destination.trim()) {
      errors.destination = '请输入目的地'
    }
    
    if (!teamInfo.startTime) {
      errors.startTime = '请选择出发时间'
    }
    
    if (!teamInfo.endTime) {
      errors.endTime = '请选择结束时间'
    }
    
    if (teamInfo.startTime && teamInfo.endTime && teamInfo.startTime > teamInfo.endTime) {
      errors.dateRange = '出发时间不能晚于结束时间'
    }
    
    // 步骤2验证
    if (teamInfo.tags.length === 0) {
      errors.tags = '请至少选择一个旅行标签'
    }
    
    return errors
  },
  
  // ==================== 表单输入处理 ====================
  
  onOriginInput(e) {
    this.setData({
      'teamInfo.origin': e.detail.value.trim()
    })
    this.clearCurrentStepError('origin')
    this.autoSaveDraft()
  },
  
  onDestinationInput(e) {
    this.setData({
      'teamInfo.destination': e.detail.value.trim()
    })
    this.clearCurrentStepError('destination')
    this.autoSaveDraft()
  },
  
  onStartTimeChange(e) {
    this.setData({
      'teamInfo.startTime': e.detail.value
    })
    this.clearCurrentStepError('startTime')
    this.validateDateRange()
    this.autoSaveDraft()
  },
  
  onEndTimeChange(e) {
    this.setData({
      'teamInfo.endTime': e.detail.value
    })
    this.clearCurrentStepError('endTime')
    this.validateDateRange()
    this.autoSaveDraft()
  },
  
  onBudgetInput(e) {
    this.setData({
      'teamInfo.budget': e.detail.value
    })
    this.autoSaveDraft()
  },
  
  onLocationInput(e) {
    this.setData({
      'teamInfo.location': e.detail.value
    })
    this.autoSaveDraft()
  },
  
  onDecrease() {
    if (this.data.teamInfo.teamSize > this.data.minTeamSize) {
      this.setData({
        'teamInfo.teamSize': this.data.teamInfo.teamSize - 1
      })
      this.autoSaveDraft()
    }
  },
  
  onIncrease() {
    if (this.data.teamInfo.teamSize < this.data.maxTeamSize) {
      this.setData({
        'teamInfo.teamSize': this.data.teamInfo.teamSize + 1
      })
      this.autoSaveDraft()
    }
  },
  
  onTagTap(e) {
    const tagName = e.currentTarget.dataset.tag
    let tags = [...this.data.teamInfo.tags]
    
    const tagIndex = tags.indexOf(tagName)
    if (tagIndex > -1) {
      // 取消选择
      tags.splice(tagIndex, 1)
    } else {
      // 添加选择，限制最多选择5个标签
      if (tags.length < 5) {
        tags.push(tagName)
      } else {
        wx.showToast({
          title: '最多选择5个标签',
          icon: 'none'
        })
        return
      }
    }
    
    const tagMap = {}
    tags.forEach(t => { tagMap[t] = true })
    this.setData({
      'teamInfo.tags': tags,
      tagMap
    })
    this.clearCurrentStepError('tags')
    this.autoSaveDraft()
  },
  
  onPlanInput(e) {
    this.setData({
      'teamInfo.plan': e.detail.value
    })
    this.autoSaveDraft()
  },
  
  onRequirementsInput(e) {
    this.setData({
      'teamInfo.requirements': e.detail.value
    })
    this.autoSaveDraft()
  },

  // ==================== 组队封面上传 ====================

  /**
   * 选择封面主流程：选择 → 大小/格式校验 → 16:9 裁剪 → 上传
   * 全程无阻塞（不用 showLoading），进度通过封面卡片内的进度条展示
   */
  async onChooseCover() {
    // 同步守卫：正在上传时忽略重复点击
    if (this.data.coverUploading) return

    let picked = null
    try {
      picked = await this.pickCoverTempFile()
    } catch (err) {
      if (err && err.canceled) return // 用户取消选择：静默返回
      this.showCoverError((err && err.message) || '选择图片失败，请重试')
      return
    }

    // 大小校验（≤5MB）
    let size = picked.size || 0
    if (!size) {
      try {
        size = (wx.getFileSystemManager().statSync(picked.path) || {}).size || 0
      } catch (e) { size = 0 }
    }
    if (size > COVER_MAX_SIZE) {
      this.showCoverError('图片不能超过 5MB，请压缩后重试')
      return
    }

    // 格式校验（仅 JPG/PNG）
    let type = ''
    try {
      type = await this.getCoverImageType(picked.path)
    } catch (err) {
      this.showCoverError((err && err.message) || '图片读取失败，请重新选择')
      return
    }
    if (COVER_ALLOWED_TYPES.indexOf(type) === -1) {
      this.showCoverError('仅支持 JPG / PNG 格式的图片')
      return
    }

    // 16:9 裁剪（基础库不支持或用户取消时退回原图，展示层仍按 16:9 裁切）
    let croppedPath = picked.path
    try {
      croppedPath = await this.cropCoverTo16x9(picked.path)
    } catch (err) {
      // 裁剪失败不阻断：保留原图继续上传
      console.warn('封面裁剪失败，使用原图:', err)
    }

    try {
      const url = await this.uploadCoverFile(croppedPath)
      if (this._pageAlive === false) return
      // 展示用本地裁剪图（即时预览，无需再下一次网络加载，降低模拟器内存压力）；
      // 后端相对路径存入 teamInfo.cover 供草稿/发布使用
      this.setData({
        'teamInfo.cover': url,
        coverUrl: croppedPath,
        coverUploading: false,
        coverUploadError: ''
      })
      this.autoSaveDraft()
      // 延迟到视图更新落定后再弹 Toast（与上传回调同帧弹提示易触发模拟器崩溃重启）
      setTimeout(() => {
        if (this._pageAlive === false) return
        wx.showToast({ title: '封面已更新', icon: 'none' })
      }, 250)
    } catch (err) {
      if (err && err.canceled) return // 用户中途取消了上传，静默结束
      if (this._pageAlive === false) return
      console.error('封面上传失败:', err)
      this.setData({ coverUploading: false })
      this.showCoverError((err && err.message) || '封面上传失败，请重试')
    }
  },

  /**
   * 选择本地图片文件（优先 chooseMedia，老基础库回退 chooseImage）
   * @returns {Promise<{path:string, size:number}>} size 缺失时为 0
   */
  pickCoverTempFile() {
    return new Promise((resolve, reject) => {
      const done = (res) => {
        if (res.tempFilePaths && res.tempFilePaths.length > 0) {
          resolve({ path: res.tempFilePaths[0], size: 0 })
          return
        }
        if (res.tempFiles && res.tempFiles.length > 0) {
          resolve({ path: res.tempFiles[0].tempFilePath, size: res.tempFiles[0].size || 0 })
          return
        }
        reject(new Error('未获取到所选图片'))
      }
      const failHandler = (err) => {
        const msg = (err && err.errMsg) || ''
        if (/cancel/i.test(msg)) {
          reject({ canceled: true })
        } else {
          reject(new Error(msg || '选择图片失败，请重试'))
        }
      }

      if (typeof wx.chooseMedia === 'function') {
        wx.chooseMedia({
          count: 1,
          mediaType: ['image'],
          sourceType: ['album', 'camera'],
          sizeType: ['original'],
          success: done,
          fail: failHandler
        })
      } else {
        wx.chooseImage({
          count: 1,
          sourceType: ['album', 'camera'],
          sizeType: ['original'],
          success: done,
          fail: failHandler
        })
      }
    })
  },

  /**
   * 读取图片真实格式（jpg/jpeg/png/webp/gif...）
   */
  getCoverImageType(filePath) {
    return new Promise((resolve, reject) => {
      wx.getImageInfo({
        src: filePath,
        success: (info) => resolve(String(info.type || '').toLowerCase()),
        fail: (err) => reject(new Error((err && err.errMsg) || '图片读取失败'))
      })
    })
  },

  /**
   * 16:9 裁剪。基础库不支持 wx.cropImage 时直接返回原路径（展示层兜底裁切）
   */
  cropCoverTo16x9(filePath) {
    return new Promise((resolve, reject) => {
      if (typeof wx.cropImage !== 'function') {
        resolve(filePath)
        return
      }
      wx.cropImage({
        src: filePath,
        cropScale: '16:9',
        success: (res) => resolve(res.tempFilePath || filePath),
        fail: () => reject(new Error('裁剪已取消'))
      })
    })
  },

  /**
   * 上传封面文件到后端 /upload/images（字段名 images），带实时进度
   * @returns {Promise<string>} 后端相对路径 /uploads/images/xxx
   */
  async uploadCoverFile(filePath) {
    if (this.data.coverUploading) {
      throw new Error('封面正在上传中，请稍候')
    }

    this._pendingCoverPath = filePath // 失败后供"重试上传"复用，无需重新选择

    if (this._pageAlive === false) {
      throw new Error('页面已关闭')
    }

    this.setData({
      coverUploading: true,
      coverUploadPercent: 0,
      coverUploadError: ''
    })

    let uploadUrl = ''
    try {
      uploadUrl = await request.resolveRequestURL('/upload/images')
    } catch (err) {
      console.warn('解析上传地址失败，回退默认后端:', err)
      uploadUrl = ''
    }
    if (!uploadUrl) {
      throw new Error('无法连接服务器，请检查网络后重试')
    }

    return new Promise((resolve, reject) => {
      const task = wx.uploadFile({
        url: uploadUrl,
        filePath,
        name: 'images',
        timeout: 120000, // 默认 60s 对弱网大图偏紧
        header: {
          'Authorization': 'Bearer ' + (wx.getStorageSync('token') || '')
        },
        success: (res) => {
          // 非 2xx 时 uploadFile 的 data 常为空，把 HTTP 状态码带进错误信息便于定位
          if (res.statusCode !== 200 && res.statusCode !== 201) {
            reject(new Error('上传失败 (HTTP ' + res.statusCode + ')，请确认后端服务已启动'))
            return
          }
          let data = null
          try {
            data = typeof res.data === 'object' ? res.data : JSON.parse(res.data)
          } catch (e) { data = null }
          if (data && data.status === 'ok' && data.data && data.data.urls && data.data.urls.length > 0) {
            resolve(data.data.urls[0])
          } else {
            reject(new Error((data && data.message) || '服务器返回数据异常，请重试'))
          }
        },
        fail: (err) => {
          const msg = (err && err.errMsg) || ''
          // 用户主动取消（abort）不算错误，静默结束
          if (/abort|cancel/i.test(msg)) {
            reject({ canceled: true })
          } else {
            reject(new Error(msg || '网络异常，上传失败'))
          }
        }
      })

      this._coverUploadTask = task

      // 实时进度：只更新页面数据，不弹全局 Loading，保证流程无阻塞。
      // 进度回调非常密集，这里按 10% 台阶节流，避免高频 setData 压垮模拟器视图层
      let lastPercent = 0
      task.onProgressUpdate((res) => {
        if (this._pageAlive === false) return
        const percent = res.progress || 0
        if (percent >= 100 || percent - lastPercent >= 10) {
          lastPercent = percent
          this.setData({ coverUploadPercent: percent })
        }
      })
    })
  },

  /**
   * 上传失败后的重试（复用上一次裁剪后的临时文件，无需重新选择/裁剪）
   */
  async onRetryCoverUpload() {
    if (this.data.coverUploading) return
    if (!this._pendingCoverPath) {
      this.onChooseCover()
      return
    }
    try {
      const url = await this.uploadCoverFile(this._pendingCoverPath)
      if (this._pageAlive === false) return
      this.setData({
        'teamInfo.cover': url,
        coverUrl: this._pendingCoverPath, // 复用本地裁剪图即时预览
        coverUploading: false,
        coverUploadError: ''
      })
      this.autoSaveDraft()
      setTimeout(() => {
        if (this._pageAlive === false) return
        wx.showToast({ title: '封面已更新', icon: 'none' })
      }, 250)
    } catch (err) {
      if (err && err.canceled) return // 用户中途取消了上传，静默结束
      if (this._pageAlive === false) return
      console.error('封面重传失败:', err)
      this.setData({ coverUploading: false })
      this.showCoverError((err && err.message) || '上传失败，请重试')
    }
  },

  /**
   * 已上传封面点击：弹出更换/移除菜单（移动端与 PC 微信客户端均可用）
   */
  onCoverTap() {
    if (this.data.coverUploading) return
    wx.showActionSheet({
      itemList: ['更换封面', '移除封面'],
      success: (res) => {
        if (res.tapIndex === 0) {
          this.onChooseCover()
        } else if (res.tapIndex === 1) {
          this.onRemoveCover()
        }
      },
      fail: () => {}
    })
  },

  /**
   * 移除封面（上传中时还承担"取消上传"职责）
   */
  onRemoveCover() {
    if (this.data.coverUploading && this._coverUploadTask) {
      if (typeof this._coverUploadTask.abort === 'function') {
        try { this._coverUploadTask.abort() } catch (e) {}
      }
    }
    this._coverUploadTask = null
    this._pendingCoverPath = ''
    this.setData({
      'teamInfo.cover': '',
      coverUrl: '',
      coverUploading: false,
      coverUploadPercent: 0,
      coverUploadError: ''
    })
    this.autoSaveDraft()
    wx.showToast({ title: '已移除封面', icon: 'none' })
  },

  /**
   * 统一封面错误提示：Toast + 卡片内错误条（供重试）
   */
  showCoverError(message) {
    this.setData({ coverUploadError: message || '封面上传失败，请重试' })
    wx.showToast({ title: message || '封面上传失败，请重试', icon: 'none' })
  },

  // ==================== 旅行照片上传 ====================

  /**
   * 选择照片：校验大小/格式后按选择顺序追加，并串行上传
   * 上传期间不阻塞页面，进度展示在每张照片上
   */
  async onChoosePhotos() {
    const remain = this.data.photoMaxCount - this.data.photoItems.length
    if (remain <= 0) {
      wx.showToast({ title: `最多上传 ${this.data.photoMaxCount} 张照片`, icon: 'none' })
      return
    }

    let picked = []
    try {
      picked = await this.pickPhotoFiles(remain)
    } catch (err) {
      if (err && err.canceled) return
      wx.showToast({ title: (err && err.message) || '选择照片失败，请重试', icon: 'none' })
      return
    }
    if (picked.length === 0) return

    // 逐张校验：单张 ≤ 5MB，格式与后端 /upload/images 保持一致
    const accepted = []
    let rejected = 0
    for (let i = 0; i < picked.length; i++) {
      const file = picked[i]
      let size = file.size || 0
      if (!size) {
        try {
          size = (wx.getFileSystemManager().statSync(file.path) || {}).size || 0
        } catch (e) { size = 0 }
      }
      if (size > COVER_MAX_SIZE) {
        rejected++
        continue
      }
      let type = ''
      try {
        type = await this.getCoverImageType(file.path)
      } catch (err) {
        rejected++
        continue
      }
      if (PHOTO_ALLOWED_TYPES.indexOf(type) === -1) {
        rejected++
        continue
      }
      accepted.push(file)
    }

    if (rejected > 0) {
      wx.showToast({
        title: `已跳过 ${rejected} 张不符合要求的照片`,
        icon: 'none'
      })
    }
    if (accepted.length === 0) return

    const now = Date.now()
    const items = accepted.map((file, index) => ({
      key: 'photo_' + now + '_' + index,
      path: file.path,
      url: '',
      status: 'uploading',
      percent: 0
    }))

    this.setData({
      photoItems: this.data.photoItems.concat(items)
    })
    this.uploadPhotoQueue(items)
  },

  /**
   * 选择本地照片（多选，优先 chooseMedia，老基础库回退 chooseImage）
   * @returns {Promise<Array<{path:string, size:number}>>}
   */
  pickPhotoFiles(count) {
    return new Promise((resolve, reject) => {
      const done = (res) => {
        const files = (res.tempFiles || []).map(f => ({
          path: f.tempFilePath,
          size: f.size || 0
        }))
        if (files.length > 0) {
          resolve(files)
          return
        }
        if (res.tempFilePaths && res.tempFilePaths.length > 0) {
          resolve(res.tempFilePaths.map(p => ({ path: p, size: 0 })))
          return
        }
        reject(new Error('未获取到所选照片'))
      }
      const failHandler = (err) => {
        const msg = (err && err.errMsg) || ''
        if (/cancel/i.test(msg)) {
          reject({ canceled: true })
        } else {
          reject(new Error(msg || '选择照片失败，请重试'))
        }
      }

      if (typeof wx.chooseMedia === 'function') {
        wx.chooseMedia({
          count,
          mediaType: ['image'],
          sourceType: ['album', 'camera'],
          sizeType: ['compressed'],
          success: done,
          fail: failHandler
        })
      } else {
        wx.chooseImage({
          count,
          sourceType: ['album', 'camera'],
          sizeType: ['compressed'],
          success: done,
          fail: failHandler
        })
      }
    })
  },

  /**
   * 串行上传：保证展示顺序与选择顺序一致，也避免并发上传压垮弱网
   */
  async uploadPhotoQueue(items) {
    for (let i = 0; i < items.length; i++) {
      if (this._pageAlive === false) return
      // 上传前再次确认该项仍存在（用户可能已删除）
      const exists = this.data.photoItems.some(p => p.key === items[i].key)
      if (!exists) continue
      await this.uploadPhotoByKey(items[i].key)
    }
  },

  /**
   * 按 key 上传单张照片并回写状态
   */
  async uploadPhotoByKey(key) {
    const index = this.data.photoItems.findIndex(p => p.key === key)
    if (index === -1) return
    const item = this.data.photoItems[index]
    if (!item || !item.path) return
    if (this._photoTasks && this._photoTasks[key]) return

    this.setData({
      [`photoItems[${index}].status`]: 'uploading',
      [`photoItems[${index}].percent`]: 0
    })

    try {
      const url = await this.uploadPhotoFile(item)
      if (this._pageAlive === false) return
      const currentIndex = this.data.photoItems.findIndex(p => p.key === key)
      if (currentIndex === -1) return
      this.setData({
        [`photoItems[${currentIndex}].url`]: url,
        [`photoItems[${currentIndex}].status`]: 'done',
        [`photoItems[${currentIndex}].percent`]: 100
      })
      this.syncPhotos()
    } catch (err) {
      if (err && err.canceled) return
      if (this._pageAlive === false) return
      const currentIndex = this.data.photoItems.findIndex(p => p.key === key)
      if (currentIndex === -1) return
      this.setData({
        [`photoItems[${currentIndex}].status`]: 'error',
        [`photoItems[${currentIndex}].percent`]: 0
      })
      wx.showToast({ title: '照片上传失败，可点击重试', icon: 'none' })
    }
  },

  /**
   * 上传单张照片到后端 /upload/images
   * @returns {Promise<string>} 后端相对路径 /uploads/images/xxx
   */
  async uploadPhotoFile(item) {
    let uploadUrl = this._photoUploadUrl
    if (!uploadUrl) {
      try {
        uploadUrl = await request.resolveRequestURL('/upload/images')
      } catch (err) {
        uploadUrl = ''
      }
      if (!uploadUrl) throw new Error('无法连接服务器，请检查网络后重试')
      this._photoUploadUrl = uploadUrl
    }

    return new Promise((resolve, reject) => {
      const task = wx.uploadFile({
        url: uploadUrl,
        filePath: item.path,
        name: 'images',
        timeout: 120000,
        header: {
          'Authorization': 'Bearer ' + (wx.getStorageSync('token') || '')
        },
        success: (res) => {
          delete this._photoTasks[item.key]
          if (res.statusCode !== 200 && res.statusCode !== 201) {
            reject(new Error('上传失败 (HTTP ' + res.statusCode + ')，请确认后端服务已启动'))
            return
          }
          let data = null
          try {
            data = typeof res.data === 'object' ? res.data : JSON.parse(res.data)
          } catch (e) { data = null }
          if (data && data.status === 'ok' && data.data && data.data.urls && data.data.urls.length > 0) {
            resolve(data.data.urls[0])
          } else {
            reject(new Error((data && data.message) || '服务器返回数据异常，请重试'))
          }
        },
        fail: (err) => {
          delete this._photoTasks[item.key]
          const msg = (err && err.errMsg) || ''
          if (/abort|cancel/i.test(msg)) {
            reject({ canceled: true })
          } else {
            reject(new Error(msg || '网络异常，上传失败'))
          }
        }
      })

      this._photoTasks = this._photoTasks || {}
      this._photoTasks[item.key] = task

      // 进度按 10% 台阶节流，避免高频 setData
      task.onProgressUpdate((res) => {
        if (this._pageAlive === false) return
        const index = this.data.photoItems.findIndex(p => p.key === item.key)
        if (index === -1) return
        const percent = res.progress || 0
        const last = (this._photoPercents && this._photoPercents[item.key]) || 0
        if (percent >= 100 || percent - last >= 10) {
          this._photoPercents = this._photoPercents || {}
          this._photoPercents[item.key] = percent
          this.setData({ [`photoItems[${index}].percent`]: percent })
        }
      })
    })
  },

  /**
   * 上传失败重试
   */
  onRetryPhoto(e) {
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.photoItems[index]
    if (!item) return
    this.uploadPhotoByKey(item.key)
  },

  /**
   * 删除照片（上传中会先中止任务）
   */
  onRemovePhoto(e) {
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.photoItems[index]
    if (!item) return
    if (this._photoTasks && this._photoTasks[item.key]) {
      const task = this._photoTasks[item.key]
      if (task && typeof task.abort === 'function') {
        try { task.abort() } catch (err) {}
      }
      delete this._photoTasks[item.key]
    }
    const photoItems = this.data.photoItems.slice()
    photoItems.splice(index, 1)
    this.setData({ photoItems })
    this.syncPhotos(photoItems)
  },

  /**
   * 照片预览（只预览有地址的项，按当前顺序）
   */
  onPreviewPhoto(e) {
    const index = Number(e.currentTarget.dataset.index)
    const urls = this.data.photoItems
      .map(p => p.path || p.url)
      .filter(Boolean)
    if (urls.length === 0) return
    wx.previewImage({
      current: urls[index] || urls[0],
      urls
    })
  },

  /**
   * 把已上传成功的照片同步到 teamInfo.photos（草稿/发布共用）
   */
  syncPhotos(list) {
    if (this._pageAlive === false) return
    const source = Array.isArray(list) ? list : this.data.photoItems
    const photos = source
      .filter(p => p.status === 'done' && p.url)
      .map(p => p.url)
    this.setData({ 'teamInfo.photos': photos })
    this.autoSaveDraft()
  },
  
  // ==================== 辅助方法 ====================
  
  /**
   * 初始化表单数据
   */
  initFormData() {
    if (!this.data.draftId) {
      const tomorrow = this.getDateString(1)
      const dayAfterTomorrow = this.getDateString(2)
      
      this.setData({
        'teamInfo.startTime': tomorrow,
        'teamInfo.endTime': dayAfterTomorrow
      })
    }
  },
  
  /**
   * 设置今天的日期
   */
  setTodayDate() {
    const today = this.getDateString(0)
    this.setData({
      todayDate: today
    })
  },
  
  /**
   * 获取日期字符串
   */
  getDateString(daysFromNow) {
    const date = new Date()
    date.setDate(date.getDate() + daysFromNow)
    return date.toISOString().split('T')[0]
  },
  
  /**
   * 清除当前步骤错误
   */
  clearCurrentStepError(field) {
    const errors = { ...this.data.currentStepErrors }
    delete errors[field]
    this.setData({ currentStepErrors: errors })
  },
  
  /**
   * 验证日期范围
   */
  validateDateRange() {
    const { startTime, endTime } = this.data.teamInfo
    if (startTime && endTime && startTime > endTime) {
      this.setData({
        'currentStepErrors.dateRange': '出发时间不能晚于结束时间'
      })
    } else {
      this.clearCurrentStepError('dateRange')
    }
  },
  
  /**
   * 返回上一页
   */
  onBack() {
    wx.showModal({
      title: '确认离开',
      content: '离开后已填写的信息将保存为草稿，是否离开？',
      confirmText: '保存并离开',
      cancelText: '继续编辑',
      success: (res) => {
        if (res.confirm) {
          this.saveDraft()
          wx.navigateBack()
        }
      }
    })
  },
  
  // ==================== 发布功能 ====================
  
  /**
   * 发布组队
   */
  async onPublish() {
    // 照片仍在传输或失败时不允许发布，避免展示缺失
    const uploadingPhotos = this.data.photoItems.filter(p => p.status === 'uploading')
    if (uploadingPhotos.length > 0) {
      wx.showToast({ title: '照片上传中，请稍候再发布', icon: 'none' })
      return
    }
    const failedPhotos = this.data.photoItems.filter(p => p.status === 'error')
    if (failedPhotos.length > 0) {
      wx.showToast({ title: '有照片上传失败，请重试或删除后再发布', icon: 'none' })
      return
    }

    // 完整验证
    const errors = this.validateFullForm()
    if (Object.keys(errors).length > 0) {
      this.setData({ currentStepErrors: errors })
      wx.showToast({
        title: '请完善必填信息',
        icon: 'none'
      })
      return
    }
    
    this.setData({ isLoading: true })

    try {
      // 获取用户学校信息（来自学生认证审核结果）
      const userUniversity = wx.getStorageSync('userUniversity') || ''

      // 同校组队必须已完成学校认证，否则组队帖子无法进入任何同校列表
      if (this.data.teamType === 'same' && !userUniversity) {
        this.setData({ isLoading: false })
        wx.showModal({
          title: '需要学校认证',
          content: '完成学校认证并通过审核后，才能发布同校组队',
          confirmText: '去认证',
          success: (res) => {
            if (res.confirm) {
              wx.navigateTo({ url: '/pages/student-auth/student-auth' })
            }
          }
        })
        return
      }

      // 准备发布数据
      const teamData = {
        ...this.data.teamInfo,
        origin: (this.data.teamInfo.origin || '').trim(),
        // 只写入已成功上传的照片，顺序与选择顺序一致
        photos: this.data.photoItems
          .filter(item => item.status === 'done' && item.url)
          .map(item => item.url),
        id: Date.now(),
        teamType: this.data.teamType,
        university: userUniversity,
        creator: '当前用户',
        currentMembers: 1,
        createdAt: new Date().toISOString(),
        publishedAt: new Date().toISOString(),
        status: '招募中'
      }
      
      // 发布帖子
      const teams = wx.getStorageSync('teams') || []
      teams.push(teamData)
      wx.setStorageSync('teams', teams)
      // 标记搭子页数据已变更，避免其 onShow 无条件全量重建
      getApp().globalData.matchDataDirty = true
      
      // 删除对应的草稿
      this.deleteDraft()
      
      wx.showToast({
        title: '组队已发布',
        icon: 'success',
        duration: 1000,
        success: () => {
          setTimeout(() => {
            wx.switchTab({
              url: '/pages/match/match'
            })
          }, 500)
        }
      })
      
    } catch (error) {
      console.error('发布组队失败:', error)
      wx.showToast({
        title: '发布失败，请重试',
        icon: 'error'
      })
    } finally {
      this.setData({ isLoading: false })
    }
  }
})
