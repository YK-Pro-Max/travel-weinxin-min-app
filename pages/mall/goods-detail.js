// goods-detail.js - 商品详情（数据来自后端 /mall/products/:id）
const request = require('../../utils/request.js')

// 商品图片地址补全：后端返回 /uploads/... 相对路径
function resolveImage(image, baseURL) {
  if (!image) return ''
  if (image.startsWith('http://') || image.startsWith('https://')) return image
  return (baseURL || '') + image
}

Page({
  data: {
    goods: {}, // 商品详情数据
    cartCount: 0, // 购物车数量
    categoryText: '', // 商品分类文字
    imageBaseURL: ''
  },

  onLoad(options) {
    console.log('商品详情页加载', options)
    const goodsId = parseInt(options.id)

    request.getWorkingBaseURL().then((baseURL) => {
      this.setData({ imageBaseURL: baseURL })
      this.loadGoods(goodsId)
    })
  },

  onShow() {
    // 每次显示页面时更新购物车数量
    this.updateCartCount()
  },

  // 是否已登录
  checkLogin() {
    const token = wx.getStorageSync('token')
    if (!token) {
      wx.showModal({
        title: '请先登录',
        content: '登录后即可购买商品',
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

  // 加载商品详情
  loadGoods(goodsId) {
    if (!Number.isInteger(goodsId)) {
      wx.showToast({ title: '商品 ID 无效', icon: 'none' })
      return
    }
    request.get(`/mall/products/${goodsId}`, {}, { showError: false })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          const goods = res.data.data
          goods.image = resolveImage(goods.image, this.data.imageBaseURL)
          this.setData({
            goods,
            categoryText: this.getCategoryText(goods.type)
          })
        } else {
          wx.showToast({ title: (res.data && res.data.message) || '商品不存在或已下架', icon: 'none' })
          setTimeout(() => wx.navigateBack(), 1500)
        }
      })
      .catch(() => {})
  },

  // 获取分类中文名称
  getCategoryText(type) {
    const categoryMap = {
      'cultural': '景区文创',
      'points': '积分兑换',
      'group': '拼团门票'
    }
    return categoryMap[type] || '其他商品'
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

  // 立即购买/兑换按钮点击事件
  onBuyTap() {
    const { goods } = this.data
    if (!goods || !goods.id) return
    if (!this.checkLogin()) return

    switch (goods.type) {
      case 'points':
        this.handleBuyPoints(goods)
        break
      default:
        // cultural / group 都按现价立即购买（group 为拼团价）
        this.handleBuyNow(goods)
        break
    }
  },

  // 立即购买（文创/拼团门票）
  handleBuyNow(goods) {
    this.goCheckout([this.toCheckoutItem(goods, 1)])
  },

  // 积分兑换
  handleBuyPoints(goods) {
    request.get('/points/' + (wx.getStorageSync('userInfo').id), {}, { showError: false })
      .then((res) => {
        const points = (res.data && res.data.status === 'ok') ? (res.data.points || 0) : 0
        if (points < goods.points_price) {
          wx.showToast({ title: '积分不足', icon: 'none' })
          return
        }
        wx.showModal({
          title: '积分兑换',
          content: `将使用 ${goods.points_price} 积分兑换「${goods.name}」，是否继续？`,
          success: (m) => {
            if (m.confirm) {
              this.goCheckout([this.toCheckoutItem(goods, 1)])
            }
          }
        })
      })
      .catch(() => {})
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
  goCheckout(items) {
    wx.setStorageSync('mall_checkout_items', items)
    wx.navigateTo({ url: '/pages/order/confirm' })
  },

  // 加入购物车按钮点击事件
  onAddCartTap() {
    const { goods } = this.data
    if (!goods || !goods.id) return
    if (!this.checkLogin()) return

    request.post('/mall/cart', { productId: goods.id, quantity: 1 })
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
  }
})
