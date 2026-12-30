// orders.js - 我的订单（数据来自后端 /mall/orders，支持待付款订单模拟支付）
const request = require('../../utils/request.js')

// 商品图片地址补全：后端返回 /uploads/... 相对路径
function resolveImage(image, baseURL) {
  if (!image) return ''
  if (image.startsWith('http://') || image.startsWith('https://')) return image
  return (baseURL || '') + image
}

Page({
  data: {
    activeTab: 'all',
    orders: [],
    loading: false
  },

  onLoad(options) {
    if (options && options.status) {
      // 支付成功/失败跳转时定位到对应 tab
      this.setData({ activeTab: options.status === 'paid' ? 'pendingTravel' : options.status })
    }
    request.getWorkingBaseURL().then((baseURL) => {
      this._baseURL = baseURL
      this.loadOrders(this.data.activeTab)
    })
  },

  onShow() {
    if (this._baseURL) {
      this.loadOrders(this.data.activeTab)
    }
  },

  // 加载订单数据（一次拉取后在本地按 tab 过滤）
  loadOrders(tab) {
    const token = wx.getStorageSync('token')
    if (!token) {
      this.setData({ orders: [] })
      wx.showModal({
        title: '请先登录',
        content: '登录后即可查看订单',
        confirmText: '去登录',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/login/login' })
          }
        }
      })
      return
    }

    this.setData({ loading: true })
    request.get('/mall/orders', { page: 1, pageSize: 50 }, { showError: false })
      .then((res) => {
        this.setData({ loading: false })
        if (res.data && res.data.status === 'ok') {
          const baseURL = this._baseURL || ''
          const allOrders = (res.data.data.list || []).map(o => this.formatOrder(o, baseURL))
          const orders = allOrders.filter(order => {
            switch (tab) {
              case 'all': return true
              case 'pendingPayment': return order.rawStatus === 0
              case 'pendingTravel': return order.rawStatus === 1 || order.rawStatus === 2
              case 'pendingReview': return order.rawStatus === 3
              case 'refund': return order.rawStatus === 5
              default: return false
            }
          })
          this.setData({ orders })
        } else {
          this.setData({ orders: [] })
        }
      })
      .catch(() => {
        this.setData({ loading: false, orders: [] })
      })
  },

  // 转换后端订单为页面展示格式
  formatOrder(order, baseURL) {
    const firstItem = (order.items && order.items[0]) || {}
    const rawStatus = Number(order.status)

    // 积分兑换订单展示积分消耗
    let title = firstItem.name || '商品订单'
    let priceText = `¥${order.total_price}`
    if (order.points_used > 0 && Number(order.total_price) === 0) {
      title = `[积分兑换] ${title}`
      priceText = `${order.points_used} 积分`
    }

    return {
      id: order.id,
      rawStatus: rawStatus,
      status: this.getOrderStatus(rawStatus),
      statusText: this.getOrderStatusText(rawStatus),
      title: title,
      priceText: priceText,
      date: this.formatDate(order.created_at),
      image: resolveImage(firstItem.image, baseURL) || '/images/order-default.png'
    }
  },

  // 后端订单状态 → tab 标识
  getOrderStatus(status) {
    const statusMap = {
      0: 'pendingPayment',
      1: 'pendingTravel',
      2: 'pendingTravel',
      3: 'pendingReview',
      4: 'pendingPayment',
      5: 'refund'
    }
    return statusMap[status] || 'unknown'
  },

  // 后端订单状态 → 展示文本
  getOrderStatusText(status) {
    const statusTextMap = {
      0: '待支付',
      1: '已支付',
      2: '已发货',
      3: '已完成',
      4: '已取消',
      5: '已退款'
    }
    return statusTextMap[status] || '未知状态'
  },

  // 格式化日期
  formatDate(dateString) {
    const date = new Date(dateString)
    if (isNaN(date.getTime())) return '-'
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  },

  // 切换标签
  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    this.setData({ activeTab: tab })
    this.loadOrders(tab)
  },

  // 手机号查询订单
  phoneSearch() {
    wx.showToast({
      title: '功能开发中',
      icon: 'none'
    })
  },

  // 订单操作
  onOrderAction(e) {
    const order = e.currentTarget.dataset.order

    switch (order.status) {
      case 'pendingPayment':
        this.payOrder(order)
        break
      case 'pendingTravel':
        wx.showToast({ title: '查看订单详情', icon: 'none' })
        break
      case 'pendingReview':
        wx.showToast({ title: '跳转到点评页面', icon: 'none' })
        break
      case 'refund':
        wx.showToast({ title: '查看退款详情', icon: 'none' })
        break
      default:
        wx.showToast({ title: '功能开发中', icon: 'none' })
    }
  },

  // 待付款订单：模拟支付
  payOrder(order) {
    wx.showModal({
      title: '确认支付',
      content: `订单 ${order.id}，应付 ${order.priceText}，确认支付？`,
      success: (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '支付中...', mask: true })
        request.post(`/mall/order/${order.id}/pay`, {}, { showError: false })
          .then((resp) => {
            wx.hideLoading()
            if (resp.data && resp.data.status === 'ok') {
              wx.showToast({ title: '支付成功', icon: 'success' })
              this.loadOrders(this.data.activeTab)
            } else {
              wx.showToast({ title: (resp.data && resp.data.message) || '支付失败', icon: 'none', duration: 2500 })
            }
          })
          .catch(() => {
            wx.hideLoading()
          })
      }
    })
  }
})
