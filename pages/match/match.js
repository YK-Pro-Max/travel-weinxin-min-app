// match.js
// 搭子筛选排序工具函数
const { resolveImageUrl } = require('../../utils/image.js')

const FilterUtils = {
  // 活动类型映射
  activityTypes: {
    study: { name: '学习', icon: '📚' },
    sport: { name: '运动', icon: '⚽' },
    entertainment: { name: '娱乐', icon: '🎮' },
    travel: { name: '旅行', icon: '✈️' },
    food: { name: '美食', icon: '🍔' },
    music: { name: '音乐', icon: '🎵' },
    art: { name: '艺术', icon: '🎨' },
    reading: { name: '阅读', icon: '📖' }
  },

  // 性别选项
  genderOptions: [
    { value: 'any', label: '不限' },
    { value: 'male', label: '仅男生' },
    { value: 'female', label: '仅女生' }
  ],

  // 时间选项
  timeOptions: [
    { value: 'any', label: '不限时间' },
    { value: 'today', label: '今天' },
    { value: 'week', label: '本周内' },
    { value: 'month', label: '本月内' },
    { value: 'custom', label: '自定义' }
  ],

  // 人数范围选项
  peopleOptions: [
    { value: 'any', label: '不限人数' },
    { value: '2', label: '2人' },
    { value: '3-5', label: '3-5人' },
    { value: '6-10', label: '6-10人' },
    { value: '10+', label: '10人以上' }
  ],

  // 距离范围选项
  distanceOptions: [
    { value: 'any', label: '不限距离' },
    { value: '1', label: '< 1km' },
    { value: '3', label: '< 3km' },
    { value: '5', label: '< 5km' },
    { value: '10', label: '< 10km' },
    { value: '20', label: '< 20km' }
  ],

  // 排序选项
  sortOptions: [
    { value: 'time_desc', label: '最新发布', icon: '🕐' },
    { value: 'time_asc', label: '最早发布', icon: '🕐' },
    { value: 'distance_asc', label: '距离最近', icon: '📍' },
    { value: 'distance_desc', label: '距离最远', icon: '📍' },
    { value: 'popularity_desc', label: '热度最高', icon: '🔥' },
    { value: 'popularity_asc', label: '热度最低', icon: '🔥' }
  ]
}

// 模块级缓存模拟数据：避免 MB 级数据反复同步读写 storage 阻塞主线程
let cachedMockData = null

// 生成1000+模拟数据
function generateMockData() {
  const mockData = []
  const names = ['张三', '李四', '王五', '赵六', '孙七', '周八', '吴九', '郑十', '小明', '小红', '阿强', '阿花', '大壮', '小美', '志明', '春娇', '建国', '翠花', '铁柱', '淑芬', '浩然', '雨涵', '子轩', '梓涵', '一诺', '欣怡', '宇轩', '诗涵', '思远', '若曦']
  const destinations = ['黄山', '西湖', '张家界', '北京', '三亚', '丽江', '成都', '重庆', '厦门', '西安', '南京', '苏州', '杭州', '青岛', '大理', '桂林', '拉萨', '哈尔滨', '大连', '长沙', '武汉', '广州', '深圳', '珠海', '昆明']
  // 模拟推荐的出发地：与目的地配对，避免卡片出现空白的「出发地」
  const origins = ['北京', '上海', '广州', '深圳', '杭州', '成都', '武汉', '西安', '南京', '重庆']
  const tagPools = ['徒步爱好者', '摄影达人', '自然爱好者', '文化探索', '文艺青年', '拍照党', '户外运动', '探险', '背包客', '历史迷', '美食控', '购物狂', '音乐人', '阅读者', '绘画爱好者', '舞蹈达人', '科技爱好者', '环保志愿者', '宠物达人', '瑜伽爱好者']
  const genders = ['male', 'female']
  const activityTypeKeys = Object.keys(FilterUtils.activityTypes)
  
  const baseTime = new Date()
  
  for (let i = 0; i < 1050; i++) {
    const activityKey = activityTypeKeys[i % activityTypeKeys.length]
    const gender = genders[i % 2]
    const publishOffset = Math.floor(Math.random() * 90) * 24 * 60 * 60 * 1000 // 0-90天前
    const startOffset = Math.floor(Math.random() * 60) * 24 * 60 * 60 * 1000 // 0-60天后开始
    const duration = (Math.floor(Math.random() * 10) + 1) * 24 * 60 * 60 * 1000 // 1-10天
    
    const publishTime = new Date(baseTime.getTime() - publishOffset)
    const startTime = new Date(baseTime.getTime() + startOffset)
    const endTime = new Date(startTime.getTime() + duration)
    
    const maxPeople = Math.floor(Math.random() * 9) + 2 // 2-10人
    const currentPeople = Math.floor(Math.random() * maxPeople) + 1
    const distance = parseFloat((Math.random() * 50 + 0.5).toFixed(1)) // 0.5-50km
    const lat = 30 + Math.random() * 5 - 2.5 // 模拟纬度偏移
    const lng = 120 + Math.random() * 5 - 2.5 // 模拟经度偏移
    
    // 随机选2-4个标签
    const tagCount = Math.floor(Math.random() * 3) + 2
    const shuffledTags = [...tagPools].sort(() => Math.random() - 0.5)
    const tags = shuffledTags.slice(0, tagCount)
    
    const views = Math.floor(Math.random() * 2000) + 50
    const joins = Math.floor(Math.random() * 100) + 1
    const popularity = views + joins * 10
    
    mockData.push({
      id: `mock_${i + 1}`,
      name: names[i % names.length],
      mbti: ['ESTJ', 'INFP', 'ENTP', 'ISFJ', 'ENFJ', 'ISTJ', 'ESFP', 'INTJ'][i % 8],
      avatar: `https://randomuser.me/api/portraits/${gender === 'male' ? 'men' : 'women'}/${(i % 70) + 1}.jpg`,
      destination: destinations[i % destinations.length],
      origin: origins[i % origins.length],
      time: `${startTime.getFullYear()}-${String(startTime.getMonth() + 1).padStart(2, '0')}-${String(startTime.getDate()).padStart(2, '0')}至${endTime.getFullYear()}-${String(endTime.getMonth() + 1).padStart(2, '0')}-${String(endTime.getDate()).padStart(2, '0')}`,
      tags: tags,
      isTeam: Math.random() > 0.3,
      teamSize: maxPeople,
      currentMembers: currentPeople,
      description: `一起${FilterUtils.activityTypes[activityKey].name}的搭子，期待有趣的小伙伴加入！`,
      matchScore: Math.floor(Math.random() * 30) + 70,
      createdAt: publishTime.toISOString(),
      publishTime: publishTime.getTime(),
      startTimeStamp: startTime.getTime(),
      endTimeStamp: endTime.getTime(),
      distance: distance,
      lat: lat,
      lng: lng,
      gender: gender,
      genderLabel: gender === 'male' ? '男生' : '女生',
      activityType: activityKey,
      activityTypeName: FilterUtils.activityTypes[activityKey].name,
      activityTypeIcon: FilterUtils.activityTypes[activityKey].icon,
      views: views,
      joins: joins,
      popularity: popularity,
      postTime: getRelativeTime(publishTime)
    })
  }
  return mockData
}

// 相对时间格式化
function getRelativeTime(date) {
  const now = new Date()
  const diff = now - date
  const minutes = Math.floor(diff / 60000)
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)
  
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes}分钟前`
  if (hours < 24) return `${hours}小时前`
  if (days < 30) return `${days}天前`
  return `${Math.floor(days / 30)}个月前`
}

Page({
  data: {
    hasMBTI: false,
    userMBTI: '',
    // 已完成测试的用户默认折叠功能卡片，未测试用户保持展开
    mbtiCardCollapsed: false,
    // 瀑布流双列数据
    leftList: [],
    rightList: [],
    totalCount: 0,
    
    
    // 筛选相关
    showFilterPanel: false,
    showSortPanel: false,
    filters: {
      activityType: 'any',
      time: 'any',
      customStartTime: '',
      customEndTime: '',
      people: 'any',
      distance: 'any',
      gender: 'any'
    },
    sortType: 'time_desc',
    activeFiltersCount: 0,
    
    // 预设选项（供模板使用）
    activityTypeOptions: [],
    genderOptions: FilterUtils.genderOptions,
    timeOptions: FilterUtils.timeOptions,
    peopleOptions: FilterUtils.peopleOptions,
    distanceOptions: FilterUtils.distanceOptions,
    sortOptions: FilterUtils.sortOptions,
    
    // 当前排序标签
    currentSortLabel: '最新发布',
    
    // 分页加载
    displayCount: 20,
    hasMore: true,
    isLoading: false,
    
    // 动画状态
    filterPanelClass: '',
    sortPanelClass: '',
    maskClass: ''
  },

  // 原始全部数据
  allMatches: [],
  
  // 瀑布流列高追踪（基于真实测量，逻辑层不渲染）
  _leftHeight: 0,
  _rightHeight: 0,
  // 卡片间距（rpx），与 WXSS 保持一致
  _cardGap: 24,
  // 列数（响应式：窄屏2列，宽屏3列）
  _columnCount: 2,
  
  onLoad() {
    console.log('匹配页加载')
    
    const userMBTI = wx.getStorageSync('userMBTI')
    if (userMBTI) {
      this.setData({
        hasMBTI: true,
        userMBTI: userMBTI,
        // 已测试用户默认折叠功能卡片
        mbtiCardCollapsed: true
      })
    }
    
    // 初始化活动类型选项
    const activityTypeOptions = [{ value: 'any', label: '全部类型', icon: '🌟' }]
    Object.keys(FilterUtils.activityTypes).forEach(key => {
      activityTypeOptions.push({
        value: key,
        label: FilterUtils.activityTypes[key].name,
        icon: FilterUtils.activityTypes[key].icon
      })
    })
    this.setData({ activityTypeOptions })
    
    // 恢复筛选排序状态
    this.restoreFilterState()
    
    // 加载数据
    this.loadAllData()
  },
  
  // 加载全部数据
  loadAllData() {
    // 从本地存储获取用户发布的组队信息
    const rawUserTeams = wx.getStorageSync('teams');
    const rawMatchContents = wx.getStorageSync('matchContents');
    const userTeams = Array.isArray(rawUserTeams) ? rawUserTeams : [];
    const matchContents = Array.isArray(rawMatchContents) ? rawMatchContents : [];

    // 模拟数据使用模块级缓存，不再落 storage（避免 MB 级同步 IO 阻塞主线程）
    if (!Array.isArray(cachedMockData) || cachedMockData.length === 0) {
      cachedMockData = generateMockData()
    }
    const mockData = cachedMockData

    // 循环外读取一次，避免 map 回调内高频同步存储读取
    const currentUserMBTI = wx.getStorageSync('userMBTI') || '未知'

    // 用户发布的搭子内容转换
    const userMatches = userTeams.map(team => ({
      id: team.id,
      name: team.creator || '我',
      mbti: currentUserMBTI,
      avatar: 'https://placeholder.pics/svg/100x100/DEDEDE/555555/用户头像',
      origin: team.origin,
      destination: team.destination,
      time: `${team.startTime}至${team.endTime}`,
      tags: team.tags || [],
      isTeam: true,
      // 用户自己发起的组队帖：推荐列表中优先展示
      isUserTeam: true,
      teamSize: team.teamSize,
      currentMembers: team.currentMembers || 1,
      description: team.plan || team.requirements || '我发起的旅行组队',
      matchScore: 100,
      createdAt: team.createdAt || new Date().toISOString(),
      publishTime: team.createdAt ? new Date(team.createdAt).getTime() : Date.now(),
      startTimeStamp: team.startTime ? new Date(team.startTime).getTime() : Date.now(),
      endTimeStamp: team.endTime ? new Date(team.endTime).getTime() : Date.now() + 86400000,
      distance: parseFloat((Math.random() * 3 + 0.5).toFixed(1)),
      lat: 30.26,
      lng: 120.19,
      gender: 'any',
      genderLabel: '不限',
      activityType: 'travel',
      activityTypeName: '旅行',
      activityTypeIcon: '✈️',
      views: team.views || 0,
      joins: team.joins || 0,
      popularity: (team.views || 0) + (team.joins || 0) * 10,
      postTime: getRelativeTime(new Date(team.createdAt || Date.now())),
      creator: team.creator || '我',
      creatorAvatar: 'https://placeholder.pics/svg/100x100/DEDEDE/555555/用户头像',
      startTime: team.startTime,
      endTime: team.endTime,
      plan: team.plan,
      requirements: team.requirements,
      budget: team.budget,
      location: team.location,
      images: team.images,
      photos: team.photos,
      cover: team.cover,
      status: team.status
    }))
    
    const userMatchesFromContents = matchContents.map((content, index) => ({
      id: `match_${content.userId}_${index}`,
      name: content.username || '我',
      mbti: currentUserMBTI,
      avatar: content.avatar || 'https://placeholder.pics/svg/100x100/DEDEDE/555555/用户头像',
      origin: content.origin,
      destination: content.location,
      time: content.date,
      tags: [content.activityTypeName],
      isTeam: true,
      teamSize: content.people,
      currentMembers: 1,
      description: content.description,
      matchScore: 100,
      createdAt: content.createdAt || new Date().toISOString(),
      publishTime: content.createdAt ? new Date(content.createdAt).getTime() : Date.now(),
      startTimeStamp: Date.now(),
      endTimeStamp: Date.now() + 86400000,
      distance: parseFloat((Math.random() * 3 + 0.5).toFixed(1)),
      lat: 30.26,
      lng: 120.19,
      gender: 'any',
      genderLabel: '不限',
      activityType: content.activityType || 'travel',
      activityTypeName: content.activityTypeName || '旅行',
      activityTypeIcon: content.activityTypeIcon || '✈️',
      views: content.views || 0,
      joins: content.joins || 0,
      popularity: (content.views || 0) + (content.joins || 0) * 10,
      postTime: content.postTime || '刚刚',
      title: content.title,
      contact: content.contact,
      isJoined: content.isJoined || false
    }))
    
    // 合并所有数据
    const safeUserMatches = Array.isArray(userMatches) ? userMatches : []
    const safeUserMatchesFromContents = Array.isArray(userMatchesFromContents) ? userMatchesFromContents : []
    const safeMockData = Array.isArray(mockData) ? mockData : []
    const allUserContent = [...safeUserMatches, ...safeUserMatchesFromContents]
    // 统一补齐卡片展示字段，保证所有卡片（用户组队/模拟推荐）都能完整呈现出发地和目的地
    this.allMatches = [...allUserContent, ...safeMockData].map(item => ({
      ...item,
      originText: String(item.origin || item.location || '').trim() || '待定',
      destinationText: String(item.destination || '').trim() || '待定',
      isUserTeam: item.isUserTeam === true
    }))
    
    // 应用筛选和排序
    this.applyFiltersAndSort()
  },
  
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      const tabBar = this.getTabBar()
      if (tabBar.data.selected !== 1) {
        tabBar.setData({ selected: 1 })
      }
    }
    
    const app = getApp()
    if (!app.globalData.userInfo) {
      wx.redirectTo({
        url: `/pages/login/login?redirect=pages/match/match`
      })
      return
    }
    
    // 同步 MBTI 测试状态：用户完成测试返回后，功能卡片折叠收起
    const userMBTI = wx.getStorageSync('userMBTI')
    if (userMBTI && !this.data.hasMBTI) {
      this.setData({
        hasMBTI: true,
        userMBTI: userMBTI,
        mbtiCardCollapsed: true
      })
    }
    
    // 仅在有新数据（发布组队等标记）或首次加载时重建列表，
    // 避免每次切 tab 都重复读取 storage、重建 1000+ 条数据并全量 setData
    const appData = getApp().globalData
    if (this.allMatches.length === 0 || appData.matchDataDirty) {
      appData.matchDataDirty = false
      this.loadAllData()
    }
  },
  
  // ==================== 筛选功能 ====================
  
  // 切换筛选面板
  toggleFilterPanel() {
    const show = !this.data.showFilterPanel
    if (show) {
      this.setData({
        showFilterPanel: true,
        showSortPanel: false,
        filterPanelClass: 'panel-enter',
        maskClass: 'mask-visible'
      })
    } else {
      this.setData({
        filterPanelClass: 'panel-leave',
        maskClass: ''
      })
      setTimeout(() => {
        this.setData({
          showFilterPanel: false,
          filterPanelClass: ''
        })
      }, 300)
    }
  },
  
  // 切换排序面板
  toggleSortPanel() {
    const show = !this.data.showSortPanel
    if (show) {
      this.setData({
        showSortPanel: true,
        showFilterPanel: false,
        sortPanelClass: 'panel-enter',
        maskClass: 'mask-visible'
      })
    } else {
      this.setData({
        sortPanelClass: 'panel-leave',
        maskClass: ''
      })
      setTimeout(() => {
        this.setData({
          showSortPanel: false,
          sortPanelClass: ''
        })
      }, 300)
    }
  },
  
  // 关闭所有面板
  closePanels() {
    if (this.data.showFilterPanel) {
      this.toggleFilterPanel()
    }
    if (this.data.showSortPanel) {
      this.toggleSortPanel()
    }
  },
  
  // 阻止冒泡
  preventBubble() {},
  
  // 设置筛选条件
  onFilterSelect(e) {
    const { key, value } = e.currentTarget.dataset
    const filters = { ...this.data.filters }
    filters[key] = value
    
    // 如果时间不是自定义，清空自定义时间
    if (key === 'time' && value !== 'custom') {
      filters.customStartTime = ''
      filters.customEndTime = ''
    }
    
    this.setData({ filters }, () => {
      this.updateActiveFiltersCount()
      this.applyFiltersAndSort()
      this.saveFilterState()
    })
  },
  
  // 自定义时间变更
  onCustomTimeChange(e) {
    const { field } = e.currentTarget.dataset
    const filters = { ...this.data.filters }
    filters[field] = e.detail.value
    this.setData({ filters }, () => {
      this.applyFiltersAndSort()
      this.saveFilterState()
    })
  },
  
  // 更新活跃筛选条件数量
  updateActiveFiltersCount() {
    const { filters } = this.data
    let count = 0
    if (filters.activityType !== 'any') count++
    if (filters.time !== 'any') count++
    if (filters.people !== 'any') count++
    if (filters.distance !== 'any') count++
    if (filters.gender !== 'any') count++
    this.setData({ activeFiltersCount: count })
  },
  
  // 应用筛选逻辑
  applyFilters(matches) {
    const { filters } = this.data
    const safeMatches = Array.isArray(matches) ? matches : []
    
    return safeMatches.filter(item => {
      // 活动类型筛选
      if (filters.activityType !== 'any') {
        if (item.activityType !== filters.activityType) return false
      }
      
      // 性别筛选
      if (filters.gender !== 'any') {
        if (item.gender !== 'any' && item.gender !== filters.gender) return false
      }
      
      // 时间筛选
      if (filters.time !== 'any') {
        const now = new Date()
        const itemStart = new Date(item.startTimeStamp)
        
        if (filters.time === 'today') {
          const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)
          if (itemStart > todayEnd) return false
        } else if (filters.time === 'week') {
          const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
          if (itemStart > weekEnd) return false
        } else if (filters.time === 'month') {
          const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59)
          if (itemStart > monthEnd) return false
        } else if (filters.time === 'custom') {
          if (filters.customStartTime && itemStart < new Date(filters.customStartTime)) return false
          if (filters.customEndTime && itemStart > new Date(filters.customEndTime + 'T23:59:59')) return false
        }
      }
      
      // 人数筛选
      if (filters.people !== 'any') {
        const maxPeople = item.teamSize || 2
        if (filters.people === '2') {
          if (maxPeople !== 2) return false
        } else if (filters.people === '3-5') {
          if (maxPeople < 3 || maxPeople > 5) return false
        } else if (filters.people === '6-10') {
          if (maxPeople < 6 || maxPeople > 10) return false
        } else if (filters.people === '10+') {
          if (maxPeople <= 10) return false
        }
      }
      
      // 距离筛选
      if (filters.distance !== 'any') {
        const maxDistance = parseFloat(filters.distance)
        const itemDistance = item.distance || 0
        if (itemDistance > maxDistance) return false
      }
      
      return true
    })
  },
  
  // ==================== 排序功能 ====================
  
  // 选择排序方式
  onSortSelect(e) {
    const { value } = e.currentTarget.dataset
    const sortOption = FilterUtils.sortOptions.find(o => o.value === value)
    this.setData({
      sortType: value,
      currentSortLabel: sortOption ? sortOption.label : '最新发布'
    }, () => {
      this.applyFiltersAndSort()
      this.saveFilterState()
      this.toggleSortPanel()
    })
  },
  
  // 应用排序逻辑
  applySort(matches) {
    const { sortType } = this.data
    const safeMatches = Array.isArray(matches) ? matches : []
    
    const sorted = [...safeMatches]
    
    switch (sortType) {
      case 'time_desc': // 最新发布
        sorted.sort((a, b) => (b.publishTime || 0) - (a.publishTime || 0))
        break
      case 'time_asc': // 最早发布
        sorted.sort((a, b) => (a.publishTime || 0) - (b.publishTime || 0))
        break
      case 'distance_asc': // 距离最近
        sorted.sort((a, b) => (a.distance || 999) - (b.distance || 999))
        break
      case 'distance_desc': // 距离最远
        sorted.sort((a, b) => (b.distance || 0) - (a.distance || 0))
        break
      case 'popularity_desc': // 热度最高
        sorted.sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
        break
      case 'popularity_asc': // 热度最低
        sorted.sort((a, b) => (a.popularity || 0) - (b.popularity || 0))
        break
      default:
        sorted.sort((a, b) => (b.publishTime || 0) - (a.publishTime || 0))
    }
    
    return sorted
  },
  
  // ==================== 瀑布流布局 ====================
  
  /**
   * 估算卡片高度（rpx），用于将新卡片分配到较短列
   * 依据：描述长度、标签行数、固定区域（头部/统计/操作/内边距）
   */
  estimateCardHeight(item) {
    // 半宽卡片约 12 个中文字符/行
    const CHARS_PER_LINE = 12
    const LINE_HEIGHT = 44
    // 固定区域：头像头部 + 出发地/目的地路线 + 时间 + 统计行 + 操作按钮 + 卡片内边距
    const BASE_HEIGHT = 400
    
    const desc = (item.description || '').trim()
    const descLines = Math.max(1, Math.ceil(desc.length / CHARS_PER_LINE))
    let height = BASE_HEIGHT + descLines * LINE_HEIGHT
    
    // 标签：半宽约 2 个/行
    const tagCount = (item.tags && item.tags.length) || 0
    const tagRows = Math.ceil(tagCount / 2)
    height += tagRows * 56
    
    return height
  },
  
  /**
   * 将一批卡片按"较短列优先"分配到左右两列
   * @param {Array} items 新加入的卡片
   * @param {boolean} reset 是否清空已有列（筛选/排序变化时为 true）
   */
  distributeItemsToColumns(items, reset) {
    let left = reset ? [] : [...this.data.leftList]
    let right = reset ? [] : [...this.data.rightList]
    let leftH = reset ? 0 : this._leftHeight
    let rightH = reset ? 0 : this._rightHeight
    const gap = this._cardGap
    
    items.forEach(item => {
      const h = this.estimateCardHeight(item)
      // 加上当前卡片与上一张的间距
      if (leftH <= rightH) {
        left.push(item)
        leftH += h + (left.length > 1 ? gap : 0)
      } else {
        right.push(item)
        rightH += h + (right.length > 1 ? gap : 0)
      }
    })
    
    this._leftHeight = leftH
    this._rightHeight = rightH
    
    return { left, right }
  },
  
  /**
   * 渲染后用选择器查询真实卡片高度，修正列高追踪，
   * 使下一批分配更准确（避免纯估算导致的列高差累积）
   * 注意：boundingClientRect 返回 px，需转换为 rpx 与估算高度保持同一单位
   */
  measureActualHeights() {
    // 优先新版 getWindowInfo（getSystemInfoSync 已废弃）；老基础库回退旧接口
    const winInfo = (typeof wx.getWindowInfo === 'function') ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const screenWidth = winInfo.windowWidth || winInfo.screenWidth || 375
    // px -> rpx 换算系数
    const rpxRatio = 750 / screenWidth
    const gap = this._cardGap
    
    const query = wx.createSelectorQuery().in(this)
    query.selectAll('.left-column .waterfall-card').boundingClientRect()
    query.selectAll('.right-column .waterfall-card').boundingClientRect()
    query.exec(res => {
      if (res[0] && res[0].length) {
        this._leftHeight = res[0].reduce((s, r) => s + r.height * rpxRatio, 0) + (res[0].length - 1) * gap
      }
      if (res[1] && res[1].length) {
        this._rightHeight = res[1].reduce((s, r) => s + r.height * rpxRatio, 0) + (res[1].length - 1) * gap
      }
    })
  },
  
  // 综合应用筛选和排序
  applyFiltersAndSort() {
    // 先筛选
    let result = this.applyFilters(this.allMatches)

    // 用户自己发起的组队帖作为核心推荐内容，固定在推荐列表最前面；
    // 其余推荐仍按用户选择的排序方式排列，保证匹配结果的相关性
    const userTeamPosts = result.filter(item => item.isUserTeam)
    const otherMatches = result.filter(item => !item.isUserTeam)
    userTeamPosts.sort((a, b) => (b.publishTime || 0) - (a.publishTime || 0))
    result = [...userTeamPosts, ...this.applySort(otherMatches)]

    // 完整结果仅保留在逻辑层，渲染层只传当前分页切片，
    // 避免一次筛选/排序向渲染层传输 1000+ 条大数组
    this._filteredResult = result

    const displayCount = 20
    const slice = result.slice(0, displayCount).map(item => ({
      ...item,
      avatar: resolveImageUrl(item.avatar),
      postTime: item.createdAt ? getRelativeTime(new Date(item.createdAt)) : item.postTime
    }))

    // 分配到瀑布流双列（重置列高）
    const { left, right } = this.distributeItemsToColumns(slice, true)

    // 单次 setData 同时完成列表渲染与相对时间更新
    this.setData({
      leftList: left,
      rightList: right,
      displayCount,
      totalCount: result.length,
      hasMore: result.length > displayCount
    }, () => {
      // 渲染后测量真实高度，修正列高追踪
      this.measureActualHeights()
    })
  },

  // ==================== 分页加载 ====================
  
  loadMore() {
    const { displayCount, isLoading, hasMore } = this.data
    if (isLoading || !hasMore) return

    this.setData({ isLoading: true })

    const fullResult = Array.isArray(this._filteredResult) ? this._filteredResult : []
    const nextCount = displayCount + 20
    const slice = fullResult.slice(displayCount, nextCount).map(item => ({
      ...item,
      avatar: resolveImageUrl(item.avatar),
      postTime: item.createdAt ? getRelativeTime(new Date(item.createdAt)) : item.postTime
    }))

    // 增量分配到较短列（不清空已有列）
    const { left, right } = this.distributeItemsToColumns(slice, false)

    this.setData({
      leftList: left,
      rightList: right,
      displayCount: nextCount,
      hasMore: nextCount < fullResult.length,
      isLoading: false
    }, () => {
      this.measureActualHeights()
    })
  },
  
  // 上拉触底加载更多（页面级生命周期）
  onReachBottom() {
    this.loadMore()
  },
  
  // ==================== 状态持久化 ====================
  
  // 保存筛选排序状态
  saveFilterState() {
    const state = {
      filters: this.data.filters,
      sortType: this.data.sortType,
      currentSortLabel: this.data.currentSortLabel,
      activeFiltersCount: this.data.activeFiltersCount
    }
    wx.setStorageSync('matchFilterState', state)
  },
  
  // 恢复筛选排序状态
  restoreFilterState() {
    try {
      const state = wx.getStorageSync('matchFilterState')
      if (state) {
        this.setData({
          filters: state.filters || this.data.filters,
          sortType: state.sortType || 'time_desc',
          currentSortLabel: state.currentSortLabel || '最新发布',
          activeFiltersCount: state.activeFiltersCount || 0
        })
      }
    } catch (e) {
      // 忽略恢复错误，使用默认值
    }
  },
  
  // ==================== 原有功能 ====================
  
  // 折叠/展开 MBTI 功能卡片
  toggleMBTICard() {
    this.setData({
      mbtiCardCollapsed: !this.data.mbtiCardCollapsed
    })
  },
  
  onMBTITest() {
    const unfinishedTest = wx.getStorageSync('unfinishedMBTITest')
    
    if (unfinishedTest && unfinishedTest.answers && Object.keys(unfinishedTest.answers).length > 0) {
      wx.showModal({
        title: '继续测试',
        content: '您有未完成的MBTI测试，是否继续上次的测试？',
        confirmText: '继续测试',
        cancelText: '重新开始',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({
              url: '/pages/match/mbti-test?continue=true'
            })
          } else if (res.cancel) {
            wx.removeStorageSync('unfinishedMBTITest')
            wx.navigateTo({
              url: '/pages/match/mbti-test'
            })
          }
        }
      })
    } else {
      wx.navigateTo({
        url: '/pages/match/mbti-test'
      })
    }
  },
  
  onUniTeam() {
    wx.navigateTo({
      url: '/pages/match/same-uni-team'
    })
  },
  
  updateRecommendations() {
    console.log('推荐列表已加载')
  },
  
  onJoinTeam(e) {
    const id = e.currentTarget.dataset.id
    // 瀑布流双列，在左右两列中查找目标卡片
    const allShown = [...this.data.leftList, ...this.data.rightList]
    const match = allShown.find(item => item.id === id)
    
    if (match.isTeam) {
      wx.showModal({
        title: '加入队伍',
        content: `确定要加入${match.name}的${match.destinationText || match.destination}之旅吗？`,
        success: (res) => {
          if (res.confirm) {
            this.submitApply(match, 'join')
          }
        }
      })
    } else {
      wx.showModal({
        title: '发起组队',
        content: `确定要邀请${match.name}一起去${match.destinationText || match.destination}吗？`,
        success: (res) => {
          if (res.confirm) {
            this.submitApply(match, 'invite')
          }
        }
      })
    }
  },

  /**
   * 提交组队申请/邀请到后端消息中心
   * 申请会立即同步到"我的消息"（服务端同步写库 + WebSocket 实时推送对方）
   */
  submitApply(match, type) {
    const { submitTeamApply } = require('../../utils/team-apply.js')
    submitTeamApply({
      match,
      peerId: match.ownerId || match.creatorId || match.peerId || match.userId,
      type
    }).then(result => {
      if (result.ok) {
        wx.showToast({
          title: type === 'invite' ? '邀请已发送，可在"我的消息"查看' : '申请已发送，请等待发起者同意',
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
  },
  
  onStartMatch() {
    wx.navigateTo({
      url: '/pages/match/create-team'
    })
  },
  
  onFilter() {
    this.toggleFilterPanel()
  },
  
  onSort() {
    this.toggleSortPanel()
  },
  
  onViewTestResults() {
    const testResults = wx.getStorageSync('mbtiTestResults') || []
    
    if (testResults.length === 0) {
      wx.showToast({
        title: '暂无测试记录',
        icon: 'none'
      })
      return
    }
    
    wx.navigateTo({
      url: '/pages/match/mbti-results-history'
    })
  },
  
  onSwitchTab(e) {
    const index = e.currentTarget.dataset.index
    this.setData({
      currentTab: index
    })
  },
  
  onMatchCardClick(e) {
    const match = e.currentTarget.dataset.match
    if (!match) return

    // 优先通过 eventChannel 传参；同时写入临时存储兜底，
    // 避免 emit 时序早于详情页 onLoad 注册监听导致数据丢失
    wx.setStorageSync('pendingMatchDetail', match)

    wx.navigateTo({
      url: '/pages/match/match-detail',
      success: (res) => {
        res.eventChannel.emit('matchData', { match })
      },
      fail: () => {
        wx.showToast({ title: '打开详情失败', icon: 'none' })
      }
    })
  },
  
  saveMessageToStorage(match, content) {
    const now = new Date()
    const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    const date = now.toLocaleDateString('zh-CN')
    
    const messages = wx.getStorageSync('chatMessages') || {}
    const userId = match.id || `user_${match.name}`
    
    if (!messages[userId]) {
      messages[userId] = []
    }
    
    messages[userId].push({
      id: Date.now().toString(),
      type: 'sent',
      content: content,
      time: time,
      date: date
    })
    
    wx.setStorageSync('chatMessages', messages)
    this.updateMessageList(match, content, time)
  },
  
  updateMessageList(match, content, time) {
    const messageList = wx.getStorageSync('messageList') || []
    const userId = match.id || `user_${match.name}`
    const existingIndex = messageList.findIndex(item => item.userId === userId)
    
    if (existingIndex !== -1) {
      messageList[existingIndex] = {
        ...messageList[existingIndex],
        preview: content,
        time: time,
        unreadCount: 0
      }
    } else {
      messageList.unshift({
        userId: userId,
        userName: match.name,
        avatar: match.avatar || '',
        avatarPlaceholder: match.name.charAt(0),
        preview: content,
        time: time,
        unreadCount: 0
      })
    }
    
    wx.setStorageSync('messageList', messageList)
  },
  
  // 重置筛选条件
  resetFilters() {
    this.setData({
      filters: {
        activityType: 'any',
        time: 'any',
        customStartTime: '',
        customEndTime: '',
        people: 'any',
        distance: 'any',
        gender: 'any'
      },
      activeFiltersCount: 0
    }, () => {
      this.applyFiltersAndSort()
      this.saveFilterState()
    })
  }
})