// search.js
Page({
  data: {
    searchText: '',
    isFocus: true, // 页面加载时自动聚焦搜索框
    searchHistory: [], // 搜索历史
    hotSearches: [ // 热门搜索数据
      { text: '故宫博物院' },
      { text: '长城' },
      { text: '黄山' },
      { text: '西湖' },
      { text: '张家界' },
      { text: '三亚' },
      { text: '成都大熊猫基地' },
      { text: '九寨沟' },
      { text: '桂林山水' },
      { text: '上海迪士尼' }
    ],
    searchResult: null, // 搜索结果
    // 模拟景点数据
    allAttractions: [
      {
        id: 1,
        title: '故宫博物院',
        desc: '明清皇家宫殿，世界文化遗产',
        tags: ['文化', '历史', '建筑'],
        image: ''
      },
      {
        id: 2,
        title: '长城',
        desc: '万里长城，世界七大奇迹之一',
        tags: ['文化', '历史', '自然风光'],
        image: ''
      },
      {
        id: 3,
        title: '黄山',
        desc: '五岳归来不看山，黄山归来不看岳',
        tags: ['自然风光', '徒步', '摄影'],
        image: ''
      },
      {
        id: 4,
        title: '西湖',
        desc: '人间天堂，西湖十景闻名天下',
        tags: ['自然风光', '文化', '美食'],
        image: ''
      },
      {
        id: 5,
        title: '张家界',
        desc: '世界自然遗产，奇峰异石',
        tags: ['自然风光', '探险', '摄影'],
        image: ''
      },
      {
        id: 6,
        title: '三亚',
        desc: '椰风海韵，度假天堂',
        tags: ['海滩', '度假', '美食'],
        image: ''
      },
      {
        id: 7,
        title: '成都大熊猫基地',
        desc: '近距离接触国宝大熊猫',
        tags: ['动物', '亲子', '休闲'],
        image: ''
      },
      {
        id: 8,
        title: '九寨沟',
        desc: '人间仙境，童话世界',
        tags: ['自然风光', '湖泊', '摄影'],
        image: ''
      },
      {
        id: 9,
        title: '桂林山水',
        desc: '桂林山水甲天下',
        tags: ['自然风光', '河流', '摄影'],
        image: ''
      },
      {
        id: 10,
        title: '上海迪士尼度假区',
        desc: '梦幻乐园，欢乐无限',
        tags: ['乐园', '亲子', '娱乐'],
        image: ''
      },
      {
        id: 11,
        title: '兵马俑',
        desc: '世界第八大奇迹',
        tags: ['文化', '历史', '考古'],
        image: ''
      },
      {
        id: 12,
        title: '布达拉宫',
        desc: '世界上海拔最高的宫殿',
        tags: ['文化', '宗教', '建筑'],
        image: ''
      }
    ]
  },

  onLoad(options) {
    console.log('搜索页面加载')
    // 从本地缓存加载搜索历史
    this.loadSearchHistory()
  },

  // 加载搜索历史
  loadSearchHistory() {
    const searchHistory = wx.getStorageSync('searchHistory') || []
    this.setData({
      searchHistory
    })
  },

  // 保存搜索历史
  saveSearchHistory(text) {
    if (!text.trim()) return

    let { searchHistory } = this.data
    // 移除重复项
    searchHistory = searchHistory.filter(item => item !== text)
    // 添加到历史记录开头
    searchHistory.unshift(text)
    // 最多保存10条历史记录
    if (searchHistory.length > 10) {
      searchHistory = searchHistory.slice(0, 10)
    }
    // 保存到本地缓存
    wx.setStorageSync('searchHistory', searchHistory)
    this.setData({
      searchHistory
    })
  },

  // 搜索输入事件
  onSearchInput(e) {
    this.setData({
      searchText: e.detail.value
    })
  },

  // 清除搜索输入
  onClearSearch() {
    this.setData({
      searchText: ''
    })
  },

  // 搜索事件
  onSearch() {
    const { searchText } = this.data
    if (!searchText.trim()) {
      wx.showToast({
        title: '请输入搜索内容',
        icon: 'none'
      })
      return
    }

    // 保存搜索历史
    this.saveSearchHistory(searchText)

    // 执行搜索
    this.doSearch(searchText)
  },

  // 执行搜索逻辑
  doSearch(keyword) {
    const { allAttractions } = this.data
    const keywordLower = keyword.toLowerCase()
    
    // 搜索所有包含关键词的景点
    const result = allAttractions.filter(attraction => {
      return attraction.title.toLowerCase().includes(keywordLower) ||
             attraction.desc.toLowerCase().includes(keywordLower) ||
             attraction.tags.some(tag => tag.toLowerCase().includes(keywordLower))
    })

    this.setData({
      searchResult: result
    })
  },

  // 搜索历史项点击
  onHistoryItemTap(e) {
    const { text } = e.currentTarget.dataset
    this.setData({
      searchText: text
    })
    this.doSearch(text)
  },

  // 热门搜索项点击
  onHotItemTap(e) {
    const { text } = e.currentTarget.dataset
    this.setData({
      searchText: text
    })
    this.saveSearchHistory(text)
    this.doSearch(text)
  },

  // 清空搜索历史
  onClearHistory() {
    wx.showModal({
      title: '提示',
      content: '确定要清空搜索历史吗？',
      success: (res) => {
        if (res.confirm) {
          wx.removeStorageSync('searchHistory')
          this.setData({
            searchHistory: []
          })
        }
      }
    })
  },

  // 搜索结果项点击
  onResultItemTap(e) {
    const { id } = e.currentTarget.dataset
    wx.navigateTo({
      url: `/pages/index/detail?id=${id}`
    })
  }
})
