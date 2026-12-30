// ugc-works.js 我的作品（图文 + 视频）
// 数据源为后端已发布笔记（/notes/mine），与发布页/发现页同源同步
const { get } = require('../../utils/request.js');
const apiConfig = require('../../config/api.js');
const { resolveImageUrl, resolveImageList } = require('../../utils/image.js');

Page({
  data: {
    activeTab: 'photos', // photos | videos
    photos: [],
    videos: []
  },

  onLoad(options) {
    console.log('我的作品页加载', options)
    if (options.tab === 'videos') {
      this.setData({ activeTab: 'videos' })
    }
  },

  onShow() {
    // 每次显示页面时加载作品数据
    this.loadWorks()
  },

  // 切换 Tab
  onTabChange(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab !== this.data.activeTab) {
      this.setData({ activeTab: tab })
    }
  },

  // 加载图文和视频数据（来自后端已发布笔记）
  async loadWorks() {
    wx.showLoading({
      title: '加载中...',
      mask: true
    })

    try {
      const res = await get(apiConfig.api.notes.mine)

      if (res.data && res.data.status === 'ok') {
        const data = res.data.data || {}
        const list = (data.list || []).map(item => this.formatWorkItem(item))

        this.setData({
          photos: list.filter(item => item.type === 'photos'),
          videos: list.filter(item => item.type === 'videos')
        })

        // 更新用户信息中的作品数量（"我的"页面入口同步展示）
        this.updateUserWorksCount(data.stats || {})
      } else {
        this.setData({ photos: [], videos: [] })
        wx.showToast({
          title: (res.data && res.data.message) || '加载失败',
          icon: 'none',
          duration: 1500
        })
      }
    } catch (error) {
      console.error('加载作品数据失败:', error)
      this.setData({ photos: [], videos: [] })
      wx.showToast({
        title: '加载失败，请检查网络',
        icon: 'none',
        duration: 1500
      })
    } finally {
      wx.hideLoading()
    }
  },

  // 后端笔记 → 作品卡片结构
  formatWorkItem(item) {
    const images = resolveImageList(item.images || [])
    const isVideo = item.type === 'video'
    // 图文封面取首图，视频封面取 videoCover
    const cover = isVideo ? resolveImageUrl(item.videoCover || '') : (images[0] || '')

    return {
      id: item.id,
      type: isVideo ? 'videos' : 'photos',
      title: item.title || '未命名作品',
      cover,
      createdAt: this.formatDate(item.createdAt),
      likes: item.likes || 0,
      comments: item.comments || 0,
      collects: item.collects || 0
    }
  },

  // ISO 时间 → YYYY-MM-DD
  formatDate(dateStr) {
    if (!dateStr) return ''
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return ''
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  },

  // 更新用户信息中的作品数量（同步到「我的」页面入口）
  updateUserWorksCount(stats) {
    const photoCount = stats.photos || 0
    const videoCount = stats.videos || 0

    const app = getApp()
    const userInfo = app.getUserInfo()

    if (userInfo) {
      userInfo.ugc = userInfo.ugc || {}
      userInfo.ugc.photos = photoCount
      userInfo.ugc.videos = videoCount

      // 更新全局和本地存储
      app.globalData.userInfo = userInfo
      wx.setStorageSync('userInfo', userInfo)
    }
  },

  // 查看作品详情（跳转社区笔记详情页）
  onWorkTap(e) {
    const { id } = e.currentTarget.dataset
    if (!id) return
    wx.navigateTo({
      url: `/pages/content-detail/index?id=${id}`
    })
  }
})
