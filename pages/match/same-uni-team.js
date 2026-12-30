const { resolveImageUrl } = require('../../utils/image.js')

/**
 * 发布时间的可读展示：
 * 1 分钟内「刚刚」、1 小时内「x分钟前」、24 小时内「x小时前」，
 * 更早的时间显示「YYYY-MM-DD HH:mm」，避免直接把 ISO 字符串抛给用户。
 */
function formatPostTime(value) {
  if (!value) return '刚刚'
  const date = new Date(value)
  if (isNaN(date.getTime())) return String(value)
  const diff = Date.now() - date.getTime()
  if (diff >= 0 && diff < 60 * 1000) return '刚刚'
  if (diff >= 0 && diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}分钟前`
  if (diff >= 0 && diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)}小时前`
  const pad = num => (num < 10 ? '0' + num : String(num))
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * 汇总帖子照片：封面优先，其次多图照片 / 历史 images 字段
 * 统一解析为可加载的完整地址并去重，避免同一张图重复展示
 */
function buildPostPhotos(post) {
  const urls = []
  const push = (raw) => {
    const url = resolveImageUrl(raw)
    if (url && urls.indexOf(url) === -1) urls.push(url)
  }
  if (post.cover) push(post.cover)
  if (Array.isArray(post.photos)) post.photos.forEach(push)
  if (Array.isArray(post.images)) post.images.forEach(push)
  return urls.map(url => ({ url, failed: false }))
}

Page({
  data: {
    userUniversity: '',
    notCertified: false,
    teamPosts: [],
    savedPosts: []
  },

  onLoad() {
    console.log('同校组队页面加载')
    this.initData()
    this.loadTeamPosts()
    this.loadSavedPosts()
  },

  onShow() {
    // 每次显示页面时重新加载帖子数据，确保最新
    this.loadTeamPosts()
  },

  /**
   * 初始化数据
   */
  initData() {
    // 学校名来自学生认证审核通过后的同步（userUniversity）或登录返回的 userInfo
    const app = getApp()
    const profile = (app && typeof app.getUserInfo === 'function' && app.getUserInfo()) || {}
    const userUniversity = wx.getStorageSync('userUniversity') || profile.university || ''
    this.setData({
      userUniversity,
      notCertified: !userUniversity
    })
    // 本地无学校信息时（如审核通过后未重进认证页），从认证状态兜底拉取
    if (!userUniversity) {
      this.tryFetchUniversityFromAuth()
    }
  },

  /**
   * 从学生认证状态兜底获取学校名
   */
  async tryFetchUniversityFromAuth() {
    try {
      const app = getApp()
      if (!app || typeof app.checkLogin !== 'function' || !app.checkLogin()) return
      const request = require('../../utils/request.js')
      const res = await request.get('/student-auth/status')
      const d = res.data && res.data.data
      if (d && d.status === 'approved' && d.application && d.application.university) {
        const university = d.application.university
        wx.setStorageSync('userUniversity', university)
        if (typeof app.updateUserInfo === 'function') {
          app.updateUserInfo({ university })
        }
        this.setData({ userUniversity: university, notCertified: false })
        this.loadTeamPosts()
      }
    } catch (error) {
      // 静默失败：未登录或接口异常时保持未认证空态
    }
  },

  /**
   * 加载同校组队帖子
   */
  loadTeamPosts() {
    wx.showLoading({
      title: '加载中...',
      mask: true
    })
    
    try {
      // 获取当前用户学校（未认证时直接空态，引导去认证）
      const { userUniversity } = this.data
      if (!userUniversity) {
        this.setData({ teamPosts: [] })
        return
      }

      // 从本地存储获取组队帖子数据（兼容非数组异常数据，避免展开报错）
      const rawTeams = wx.getStorageSync('teams')
      const teams = Array.isArray(rawTeams) ? rawTeams : []
      
      // 模拟数据，如果没有数据则使用模拟数据
      const mockPosts = [
        {
          id: 1,
          creator: '张三',
          avatar: 'https://randomuser.me/api/portraits/men/32.jpg',
          destination: '北京故宫',
          startTime: '2024-10-01',
          endTime: '2024-10-03',
          teamSize: 4,
          currentMembers: 2,
          tags: ['文化探索', '历史迷', '拍照党'],
          plan: '一起游览北京故宫，探索中国古代文化，拍照留念',
          requirements: '性格开朗，喜欢历史文化',
          createdAt: '刚刚',
          participants: [
            { avatar: 'https://randomuser.me/api/portraits/men/32.jpg' },
            { avatar: 'https://randomuser.me/api/portraits/women/44.jpg' }
          ]
        },
        {
          id: 2,
          creator: '李四',
          avatar: 'https://randomuser.me/api/portraits/women/44.jpg',
          destination: '八达岭长城',
          startTime: '2024-10-05',
          endTime: '2024-10-05',
          teamSize: 6,
          currentMembers: 3,
          tags: ['徒步爱好者', '自然爱好者', '拍照党'],
          plan: '一天游长城，挑战自我，欣赏美景',
          requirements: '体力较好，喜欢户外活动',
          createdAt: '1小时前',
          participants: [
            { avatar: 'https://randomuser.me/api/portraits/women/44.jpg' },
            { avatar: 'https://randomuser.me/api/portraits/men/67.jpg' },
            { avatar: 'https://randomuser.me/api/portraits/women/29.jpg' }
          ]
        }
      ]
      
      // 合并模拟数据和真实数据，补齐展示字段并解析图片地址
      const allPosts = [...teams, ...mockPosts].map(post => {
        const createdAtText = formatPostTime(post.createdAt)
        const destinationText = String(post.destination || '').trim() || '未填写'
        // 历史数据没有独立的 origin 字段时，用集合地点兜底，避免展示空白
        const originText = String(post.origin || post.location || '').trim() || '未填写'
        const photoItems = buildPostPhotos(post)
        return {
          ...post,
          avatar: resolveImageUrl(post.avatar),
          creator: post.creator || '匿名用户',
          participants: Array.isArray(post.participants)
            ? post.participants.map(p => ({ ...p, avatar: resolveImageUrl(p.avatar) }))
            : [],
          photoItems,
          photoCount: photoItems.length,
          originText,
          destinationText,
          createdAtText,
          university: post.university || userUniversity, // 确保每个帖子都有学校信息
          isSaved: this.data.savedPosts.includes(post.id)
        }
      })
      
      // 只显示同校且已发布的帖子（排除草稿）
      const sameUniPosts = allPosts.filter(post => 
        post.university === userUniversity && 
        post.status === '招募中' // 只显示已发布的帖子，排除草稿
      )
      
      // 按创建时间倒序排序（解析失败时回退到 id，避免 localeCompare 空值报错）
      const sortedPosts = sameUniPosts.sort((a, b) => {
        const timeA = new Date(a.createdAt).getTime()
        const timeB = new Date(b.createdAt).getTime()
        const validA = isNaN(timeA) ? 0 : timeA
        const validB = isNaN(timeB) ? 0 : timeB
        return (validB - validA) || (b.id - a.id)
      })
      
      this.setData({
        teamPosts: sortedPosts
      })
      
    } catch (error) {
      console.error('加载组队帖子失败:', error)
      wx.showToast({
        title: '加载失败',
        icon: 'error',
        duration: 1500
      })
    } finally {
      wx.hideLoading()
    }
  },
  
  /**
   * 加载已保存的帖子
   */
  loadSavedPosts() {
    try {
      const rawSaved = wx.getStorageSync('savedTeamPosts')
      const savedPosts = Array.isArray(rawSaved) ? rawSaved : []
      this.setData({
        savedPosts
      })
    } catch (error) {
      console.error('加载已保存帖子失败:', error)
    }
  },
  
  /**
   * 发布组队帖子
   */
  onPublishTeam() {
    wx.navigateTo({
      url: '/pages/match/create-team?teamType=same'
    })
  },

  /**
   * 前往学生认证
   */
  onGoCertify() {
    wx.navigateTo({
      url: '/pages/student-auth/student-auth'
    })
  },
  
  /**
   * 保存/取消保存帖子
   */
  onSavePost(e) {
    const postId = e.currentTarget.dataset.id
    let savedPosts = [...this.data.savedPosts]
    let teamPosts = [...this.data.teamPosts]
    
    // 找到帖子在列表中的索引
    const postIndex = teamPosts.findIndex(post => post.id === postId)
    
    if (savedPosts.includes(postId)) {
      // 取消保存
      savedPosts = savedPosts.filter(id => id !== postId)
      teamPosts[postIndex].isSaved = false
      wx.showToast({
        title: '已取消保存',
        icon: 'success',
        duration: 1000
      })
    } else {
      // 保存帖子
      savedPosts.push(postId)
      teamPosts[postIndex].isSaved = true
      wx.showToast({
        title: '保存成功',
        icon: 'success',
        duration: 1000
      })
    }
    
    // 更新数据
    this.setData({
      savedPosts,
      teamPosts
    })
    
    // 保存到本地存储
    try {
      wx.setStorageSync('savedTeamPosts', savedPosts)
    } catch (error) {
      console.error('保存帖子失败:', error)
    }
  },
  
  /**
   * 加入组队
   */
  onJoinTeam(e) {
    const postId = e.currentTarget.dataset.id
    const post = this.data.teamPosts.find(item => item.id === postId)
    
    wx.showModal({
      title: '加入组队',
      content: `确定要加入${post.creator}的${post.destination}之旅吗？`,
      success: (res) => {
        if (res.confirm) {
          const { submitTeamApply } = require('../../utils/team-apply.js')
          submitTeamApply({
            match: post,
            peerId: post.ownerId || post.creatorId || post.peerId || post.userId,
            teamId: post.id,
            type: 'join'
          }).then(result => {
            if (result.ok) {
              wx.showToast({
                title: '申请已发送，可在"我的消息"查看进度',
                icon: 'none',
                duration: 2000
              })
            } else {
              wx.showToast({
                title: result.message || '发送失败，请重试',
                icon: 'none'
              })
            }
          })
        }
      }
    })
  },
  
  /**
   * 预览帖子照片（按当前展示顺序）
   */
  onPreviewPhoto(e) {
    const postIndex = Number(e.currentTarget.dataset.postIndex)
    const photoIndex = Number(e.currentTarget.dataset.photoIndex)
    const post = this.data.teamPosts[postIndex]
    if (!post || !Array.isArray(post.photoItems)) return

    const urls = post.photoItems
      .filter(item => item && !item.failed && item.url)
      .map(item => item.url)
    if (urls.length === 0) return

    const currentItem = post.photoItems[photoIndex]
    const current = currentItem && !currentItem.failed && currentItem.url
      ? currentItem.url
      : urls[0]

    wx.previewImage({ current, urls })
  },

  /**
   * 图片加载失败：切换为占位样式，避免出现破图/空白
   */
  onPhotoError(e) {
    const postIndex = Number(e.currentTarget.dataset.postIndex)
    const photoIndex = Number(e.currentTarget.dataset.photoIndex)
    if (isNaN(postIndex) || isNaN(photoIndex)) return
    const post = this.data.teamPosts[postIndex]
    if (!post || !post.photoItems || !post.photoItems[photoIndex]) return
    this.setData({
      [`teamPosts[${postIndex}].photoItems[${photoIndex}].failed`]: true
    })
  },
  
  /**
   * 更新本地存储中的组队信息
   */
  updateTeamInStorage(teamId, updatedTeam) {
    try {
      let teams = wx.getStorageSync('teams') || []
      const teamIndex = teams.findIndex(team => team.id === teamId)
      
      if (teamIndex > -1) {
        // 如果找到则更新
        teams[teamIndex] = updatedTeam
      } else {
        // 如果没找到则添加
        teams.push(updatedTeam)
      }
      
      wx.setStorageSync('teams', teams)
      // 标记搭子页数据已变更，避免其 onShow 无条件全量重建
      getApp().globalData.matchDataDirty = true
    } catch (error) {
      console.error('更新组队信息失败:', error)
    }
  },

  /**
   * 保存消息到本地存储
   */
  saveMessageToStorage(match, content) {
    // 获取当前时间
    const now = new Date();
    const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const date = now.toLocaleDateString('zh-CN');
    
    // 读取现有消息记录
    const messages = wx.getStorageSync('chatMessages') || {};
    
    // 生成用户ID
    const userId = match.id || `user_${match.creator}`;
    
    // 初始化用户消息列表
    if (!messages[userId]) {
      messages[userId] = [];
    }
    
    // 添加新消息
    messages[userId].push({
      id: Date.now().toString(),
      type: 'sent',
      content: content,
      time: time,
      date: date
    });
    
    // 保存消息记录
    wx.setStorageSync('chatMessages', messages);
    
    // 更新消息列表
    this.updateMessageList(match, content, time);
  },

  /**
   * 更新消息列表
   */
  updateMessageList(match, content, time) {
    // 读取现有消息列表
    const messageList = wx.getStorageSync('messageList') || [];
    
    // 生成用户ID
    const userId = match.id || `user_${match.creator}`;
    
    // 查找是否已有该用户的消息记录
    const existingIndex = messageList.findIndex(item => item.userId === userId);
    
    if (existingIndex !== -1) {
      // 更新现有记录
      messageList[existingIndex] = {
        ...messageList[existingIndex],
        preview: content,
        time: time,
        unreadCount: 0
      };
    } else {
      // 添加新记录
      messageList.unshift({
        userId: userId,
        userName: match.creator,
        avatar: match.avatar || '',
        avatarPlaceholder: match.creator.charAt(0),
        preview: content,
        time: time,
        unreadCount: 0
      });
    }
    
    // 保存消息列表
    wx.setStorageSync('messageList', messageList);
  }
})