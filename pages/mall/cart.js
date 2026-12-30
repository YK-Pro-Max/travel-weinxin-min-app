// cart.js - 购物车（数据来自后端 /mall/cart，选中状态仅保留在前端）
const request = require('../../utils/request.js')

// 商品图片地址补全：后端返回 /uploads/... 相对路径
function resolveImage(image, baseURL) {
  if (!image) return ''
  if (image.startsWith('http://') || image.startsWith('https://')) return image
  return (baseURL || '') + image
}

Page({
  data: {
    cartItems: [], // 购物车商品列表
    selectedAll: false, // 是否全选
    totalPrice: 0, // 总价（现金部分）
    totalCount: 0, // 总数
    priceAnimation: false // 价格变化动画
  },

  onLoad() {
    request.getWorkingBaseURL().then((baseURL) => {
      this._baseURL = baseURL
    })
  },

  onShow() {
    // 每次显示页面时重新加载购物车数据
    this.loadCartData()
  },

  // 是否已登录
  checkLogin() {
    const token = wx.getStorageSync('token')
    if (!token) {
      wx.showModal({
        title: '请先登录',
        content: '登录后即可使用购物车',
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

  // 加载购物车数据（服务端为准）
  loadCartData() {
    if (!this.checkLogin()) return
    request.get('/mall/cart', {}, { showError: false })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          const baseURL = this._baseURL || ''
          const cartItems = (res.data.data.items || []).map((item, index) => ({
            ...item,
            image: resolveImage(item.image, baseURL),
            // 有效期校验：已下架商品标记，不可结算
            selected: Number(item.product_status) === 1
          }))
          this.setData({ cartItems }, () => {
            this.calculateTotal()
          })
        }
      })
      .catch(() => {})
  },

  // 计算总价和总数（仅统计选中且现金商品；积分商品在确认页单独展示）
  calculateTotal() {
    const { cartItems } = this.data
    let totalPrice = 0
    let totalCount = 0
    let selectedAll = cartItems.length > 0

    cartItems.forEach((item) => {
      const isSelected = item.selected !== false
      if (isSelected) {
        if (item.type !== 'points') {
          totalPrice += (Number(item.price) || 0) * (item.quantity || 1)
        }
        totalCount += item.quantity || 1
      } else {
        selectedAll = false
      }
    })

    this.setData({
      totalPrice: Math.round(totalPrice * 100) / 100,
      totalCount: totalCount,
      selectedAll: selectedAll
    })
  },

  // 切换商品选中状态
  toggleSelect(e) {
    const { index } = e.currentTarget.dataset
    const safeCartItems = Array.isArray(this.data.cartItems) ? this.data.cartItems : []
    const key = `cartItems[${index}].selected`
    this.setData({
      [key]: !safeCartItems[index].selected
    }, () => {
      this.calculateTotal()
    })
  },

  // 全选/取消全选
  toggleSelectAll() {
    const { selectedAll, cartItems } = this.data
    const newSelectedAll = !selectedAll
    const updated = {}
    cartItems.forEach((item, index) => {
      updated[`cartItems[${index}].selected`] = newSelectedAll
    })
    this.setData(updated, () => {
      this.calculateTotal()
    })
  },

  // 增加商品数量
  increaseQuantity(e) {
    const { index } = e.currentTarget.dataset
    const item = this.data.cartItems[index]
    this.changeQuantity(item, item.quantity + 1, index)
  },

  // 减少商品数量
  decreaseQuantity(e) {
    const { index } = e.currentTarget.dataset
    const item = this.data.cartItems[index]
    if (item.quantity <= 1) return
    this.changeQuantity(item, item.quantity - 1, index)
  },

  // 调用后端更新数量，成功后更新界面
  changeQuantity(item, quantity, index) {
    request.put(`/mall/cart/${item.id}`, { quantity })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          this.setData({
            [`cartItems[${index}].quantity`]: quantity
          }, () => {
            this.calculateTotal()
          })
        } else {
          wx.showToast({ title: (res.data && res.data.message) || '更新失败', icon: 'none' })
        }
      })
      .catch(() => {})
  },

  // 删除商品
  deleteItem(e) {
    const { index } = e.currentTarget.dataset
    const item = this.data.cartItems[index]
    wx.showModal({
      title: '确认删除',
      content: `确定要删除"${item.name}"吗？`,
      success: (res) => {
        if (res.confirm) {
          const { delete: del } = request
          del(`/mall/cart/${item.id}`)
            .then((res2) => {
              if (res2.data && res2.data.status === 'ok') {
                const cartItems = [...this.data.cartItems]
                cartItems.splice(index, 1)
                this.setData({ cartItems }, () => {
                  this.calculateTotal()
                  wx.showToast({ title: '删除成功', icon: 'success' })
                })
              } else {
                wx.showToast({ title: (res2.data && res2.data.message) || '删除失败', icon: 'none' })
              }
            })
            .catch(() => {})
        }
      }
    })
  },

  // 清空购物车
  clearCart() {
    if (this.data.cartItems.length === 0) {
      wx.showToast({ title: '购物车为空', icon: 'none' })
      return
    }
    wx.showModal({
      title: '清空购物车',
      content: '确定要清空购物车吗？',
      success: (res) => {
        if (res.confirm) {
          const { delete: del } = request
          const ids = this.data.cartItems.map(i => i.id)
          Promise.all(ids.map(id => del(`/mall/cart/${id}`).catch(() => {})))
            .then(() => {
              this.setData({ cartItems: [] }, () => {
                this.calculateTotal()
                wx.showToast({ title: '购物车已清空', icon: 'success' })
              })
            })
        }
      }
    })
  },

  // 结算
  checkout() {
    const selectedItems = this.data.cartItems.filter(item => item.selected)
    if (selectedItems.length === 0) {
      wx.showToast({ title: '请选择要结算的商品', icon: 'none' })
      return
    }

    // 传给订单确认页（含积分商品，确认页统一处理）
    const checkoutItems = selectedItems.map(item => ({
      product_id: item.product_id,
      quantity: item.quantity,
      name: item.name,
      price: Number(item.price) || 0,
      points_price: item.points_price === null ? 0 : Number(item.points_price),
      type: item.type,
      image: item.image
    }))
    wx.setStorageSync('mall_checkout_items', checkoutItems)

    // 跳转到订单确认页面
    wx.navigateTo({
      url: '/pages/order/confirm'
    })
  },

  // 返回商城
  goBack() {
    wx.navigateBack()
  },

  // 去逛逛（跳转到商城首页）
  goShopping() {
    wx.switchTab({
      url: '/pages/mall/mall'
    })
  }
})
