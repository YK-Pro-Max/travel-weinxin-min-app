// order/confirm.js - 订单确认与支付（真实下单 /mall/order + 模拟支付 /mall/order/:id/pay）
const request = require('../../utils/request.js')

// 商品图片地址补全：后端返回 /uploads/... 相对路径
function resolveImage(image, baseURL) {
  if (!image) return ''
  if (image.startsWith('http://') || image.startsWith('https://')) return image
  return (baseURL || '') + image
}

Page({
  data: {
    orderItems: [], // 订单商品列表
    totalPrice: '0.00', // 现金总价
    pointsUsed: 0, // 本单需扣积分
    allPoints: false, // 是否全部为积分商品
    address: null, // 收货地址
    selectedPayment: 'wechat', // 支付方式展示
    isPaying: false // 是否正在支付
  },

  onLoad(options) {
    console.log('订单确认页面加载', options)
    this.initOrderData()
    this.loadAddress()
  },

  onShow() {
    // 页面重新显示时，加载最新地址数据
    this.loadAddress()
  },

  // 初始化订单数据
  initOrderData() {
    // 结算数据由购物车结算/商品详情直购写入
    const items = wx.getStorageSync('mall_checkout_items') || []
    wx.removeStorageSync('mall_checkout_items')

    if (!Array.isArray(items) || items.length === 0) {
      wx.showToast({ title: '没有待结算的商品', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }

    // 计算现金总价与积分消耗（价格以结算数据为准，后端会再次校验）
    let cashTotal = 0
    let pointsUsed = 0
    let hasCash = false
    items.forEach(item => {
      const quantity = parseInt(item.quantity) || 1
      if (item.type === 'points') {
        pointsUsed += (Number(item.points_price) || 0) * quantity
      } else {
        hasCash = true
        cashTotal += (Number(item.price) || 0) * quantity
      }
    })

    // 补全图片地址
    request.getWorkingBaseURL().then((baseURL) => {
      const orderItems = items.map(item => ({
        ...item,
        image: resolveImage(item.image, baseURL)
      }))
      this.setData({
        orderItems,
        totalPrice: cashTotal.toFixed(2),
        pointsUsed,
        allPoints: !hasCash,
        selectedPayment: hasCash ? 'wechat' : 'points'
      })
    })
  },

  // 加载地址
  loadAddress() {
    // 从本地存储获取地址
    const address = wx.getStorageSync('user_address')
    if (address) {
      this.setData({ address })
    }
  },

  // 选择地址
  chooseAddress() {
    // 直接跳转到手动编辑地址页面
    this.navigateToAddressEdit()
  },

  // 跳转到地址编辑页面
  navigateToAddressEdit() {
    const { address } = this.data
    // 传递当前地址数据到编辑页面
    const addressStr = address ? encodeURIComponent(JSON.stringify(address)) : ''
    wx.navigateTo({
      url: `/pages/address-edit/address-edit?address=${addressStr}`
    })
  },

  // 选择支付方式
  selectPayment(e) {
    const type = e.currentTarget.dataset.type
    this.setData({ selectedPayment: type })
  },

  // 返回上一页
  goBack() {
    const pages = getCurrentPages()

    if (pages.length > 1) {
      wx.navigateBack({
        delta: 1,
        fail: () => {
          wx.redirectTo({ url: '/pages/mall/cart' })
        }
      })
    } else {
      wx.redirectTo({ url: '/pages/mall/cart' })
    }
  },

  // 组装收货信息
  buildReceiverInfo() {
    const { address } = this.data
    if (!address) return null
    const detail = `${address.province || ''}${address.city || ''}${address.county || ''}${address.detailInfo || ''}`
    return {
      address: detail,
      phone: address.phone || '',
      receiver: address.name || ''
    }
  },

  // 创建订单（调用后端，价格为服务端计算）
  async createOrder() {
    const receiverInfo = this.buildReceiverInfo()
    if (!receiverInfo || !receiverInfo.address || !receiverInfo.phone || !receiverInfo.receiver) {
      wx.showToast({ title: '请先完善收货地址', icon: 'none' })
      return null
    }

    const items = this.data.orderItems.map(item => ({
      productId: item.product_id,
      quantity: item.quantity
    }))

    const res = await request.post('/mall/order', {
      items,
      address: receiverInfo.address,
      phone: receiverInfo.phone,
      receiver: receiverInfo.receiver
    }, { showError: false })

    if (res.data && res.data.status === 'ok') {
      return res.data.data // { orderId, totalPrice, pointsUsed }
    }
    wx.showToast({ title: (res.data && res.data.message) || '创建订单失败', icon: 'none' })
    return null
  },

  // 发起支付（模拟支付：调用后端把订单置为已付款，积分商品自动扣积分）
  async onPay() {
    if (this.data.isPaying) return
    if (!this.data.address) {
      wx.showToast({ title: '请选择收货地址', icon: 'none' })
      return
    }

    this.setData({ isPaying: true })
    try {
      // 1. 创建订单（待付款）
      const order = await this.createOrder()
      if (!order) {
        this.setData({ isPaying: false })
        return
      }

      // 2. 模拟支付延迟后调用后端支付接口
      wx.showLoading({ title: '支付中...', mask: true })
      setTimeout(async () => {
        try {
          const payRes = await request.post(`/mall/order/${order.orderId}/pay`, {}, { showError: false })
          wx.hideLoading()
          if (payRes.data && payRes.data.status === 'ok') {
            wx.showToast({ title: '支付成功', icon: 'success', duration: 1500 })
            setTimeout(() => {
              wx.redirectTo({ url: '/pages/orders/orders?status=paid' })
            }, 1500)
          } else {
            // 支付失败（如积分不足）：订单保留待付款，可到「我的订单」重新支付
            wx.showToast({ title: (payRes.data && payRes.data.message) || '支付失败', icon: 'none', duration: 2500 })
            setTimeout(() => {
              wx.redirectTo({ url: '/pages/orders/orders?status=pendingPayment' })
            }, 2000)
          }
        } catch (e) {
          wx.hideLoading()
          wx.showToast({ title: e.message || '支付失败', icon: 'none' })
        } finally {
          this.setData({ isPaying: false })
        }
      }, 800)
    } catch (error) {
      console.error('支付流程出错', error)
      this.setData({ isPaying: false })
      wx.showToast({ title: `支付流程出错：${error.message}`, icon: 'none' })
    }
  }
})
