// mall.js - 商城主页（自营商品，数据来自后端 /api/mall）
const request = require('../../utils/request.js')

// 商品图片地址补全：后端返回 /uploads/... 相对路径
function resolveImage(image, baseURL) {
  if (!image) return ''
  if (image.startsWith('http://') || image.startsWith('https://')) return image
  return (baseURL || '') + image
}

Page({
  data: {
    activeCategory: 'all',
    userPoints: 0, // 用户积分余额
    cartCount: 0, // 购物车数量
    goods: [], // 商品列表（后端数据）
    filteredGoods: [], // 筛选后的商品列表
    loading: true,
    imageBaseURL: ''
  },

  onLoad() {
    console.log('商城页加载')
    request.getWorkingBaseURL().then((baseURL) => {
      this.setData({ imageBaseURL: baseURL })
      this.loadGoods()
    })
  },

  onShow() {
    // 每次显示页面时更新购物车数量与积分余额
    this.updateCartCount()
    this.loadUserPoints()
    // 登录后返回时若商品列表为空则重新加载
    if (this.data.goods.length === 0 && wx.getStorageSync('token')) {
      this.loadGoods()
    }
    // 更新自定义tabBar的选中状态（商城在 tabBar 列表中索引为 2）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      const tabBar = this.getTabBar()
      if (tabBar.data.selected !== 2) {
        tabBar.setData({ selected: 2 })
      }
    }
  },

  // 是否已登录
  checkLogin() {
    const token = wx.getStorageSync('token')
    if (!token) {
      wx.showModal({
        title: '请先登录',
        content: '登录后即可浏览商城商品',
        confirmText: '去登录',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/login/login' })
          }
        }
      })
      return false
    }
    return true
  },

  // 加载商品列表
  loadGoods() {
    if (!this.checkLogin()) {
      this.setData({ loading: false })
      return
    }
    request.get('/mall/products', { page: 1, pageSize: 50 })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          const baseURL = this.data.imageBaseURL
          const goods = (res.data.data.list || []).map((item) => ({
            ...item,
            image: resolveImage(item.image, baseURL)
          }))
          this.setData({ goods, loading: false })
          this.filterGoods()
        } else {
          this.setData({ loading: false })
          wx.showToast({ title: (res.data && res.data.message) || '获取商品失败', icon: 'none' })
        }
      })
      .catch(() => {
        this.setData({ loading: false })
      })
  },

  // 加载用户积分余额
  loadUserPoints() {
    const userInfo = wx.getStorageSync('userInfo')
    const token = wx.getStorageSync('token')
    if (!userInfo || !token) return
    const userId = userInfo.id || userInfo._id
    if (!userId) return
    request.get(`/points/${userId}`, {}, { showError: false })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          this.setData({ userPoints: res.data.points || 0 })
        }
      })
      .catch(() => {})
  },

  // 更新购物车数量
  updateCartCount() {
    const token = wx.getStorageSync('token')
    if (!token) return
    request.get('/mall/cart', {}, { showError: false })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          const totalCount = res.data.data.totalCount || 0
          if (totalCount !== this.data.cartCount) {
            this.setData({ cartCount: totalCount })
          }
        }
      })
      .catch(() => {})
  },

  // 分类点击事件
  onCategoryTap(e) {
    const category = e.currentTarget.dataset.category
    this.setData({ activeCategory: category })
    this.filterGoods()
  },

  // 商品分类筛选逻辑（type: all/cultural/points/group）
  filterGoods() {
    const { activeCategory, goods } = this.data
    const safeGoods = Array.isArray(goods) ? goods : []
    let filtered = [...safeGoods]
    if (activeCategory !== 'all') {
      filtered = safeGoods.filter(item => item.type === activeCategory)
    }
    this.setData({ filteredGoods: filtered })
  },

  // 商品购买/兑换/拼团事件
  onBuyGoods(e) {
    const { id, type } = e.currentTarget.dataset
    const { userPoints, goods } = this.data
    const goodsItem = goods.find(item => item.id === parseInt(id))

    if (!goodsItem) return

    switch (type) {
      case 'cultural':
        // 景区文创：加入购物车
        this.addToCart(goodsItem)
        break

      case 'points':
        // 积分兑换：确认后直接进入订单确认页
        if (userPoints < goodsItem.points_price) {
          wx.showToast({ title: '积分不足', icon: 'none' })
          return
        }
        wx.showModal({
          title: '积分兑换',
          content: `是否使用 ${goodsItem.points_price} 积分兑换 ${goodsItem.name}？`,
          success: (res) => {
            if (res.confirm) {
              this.goConfirm([this.toCheckoutItem(goodsItem, 1)])
            }
          }
        })
        break

      case 'group':
        // 拼团门票：按拼团价立即购买
        wx.showModal({
          title: '参与拼团',
          content: `是否购买 ${goodsItem.name}？\n拼团价: ¥${goodsItem.price}\n原价: ¥${goodsItem.original_price || '-'}`,
          success: (res) => {
            if (res.confirm) {
              this.goConfirm([this.toCheckoutItem(goodsItem, 1)])
            }
          }
        })
        break
    }
  },

  // 转换为结算数据格式
  toCheckoutItem(goodsItem, quantity) {
    return {
      product_id: goodsItem.id,
      quantity: quantity || 1,
      name: goodsItem.name,
      price: Number(goodsItem.price) || 0,
      points_price: goodsItem.points_price === null ? 0 : Number(goodsItem.points_price),
      type: goodsItem.type,
      image: goodsItem.image
    }
  },

  // 跳转订单确认页
  goConfirm(items) {
    wx.setStorageSync('mall_checkout_items', items)
    wx.navigateTo({ url: '/pages/order/confirm' })
  },

  // 添加到购物车
  addToCart(goodsItem) {
    const token = wx.getStorageSync('token')
    if (!token) {
      this.checkLogin()
      return
    }
    request.post('/mall/cart', { productId: goodsItem.id, quantity: 1 })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          this.updateCartCount()
          wx.showToast({ title: '已加入购物车', icon: 'success' })
        } else {
          wx.showToast({ title: (res.data && res.data.message) || '加入购物车失败', icon: 'none' })
        }
      })
      .catch(() => {})
  },

  // 购物车点击事件
  onCartTap() {
    wx.navigateTo({
      url: '/pages/mall/cart'
    })
  },

  // 商品点击事件，跳转到商品详情页
  onGoodsTap(e) {
    const goodsId = e.currentTarget.dataset.id
    wx.navigateTo({
      url: `/pages/mall/goods-detail?id=${goodsId}`
    })
  }
})
