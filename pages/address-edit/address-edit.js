// pages/address-edit/address-edit.js
Page({
  data: {
    // 地址信息
    address: {
      name: '',
      phone: '',
      province: '',
      city: '',
      county: '',
      detailInfo: ''
    }
  },

  onLoad(options) {
    // 检查是否有地址数据传递过来
    if (options.address) {
      try {
        const address = JSON.parse(decodeURIComponent(options.address))
        this.setData({ address })
      } catch (e) {
        console.error('解析地址数据失败', e)
      }
    } else {
      // 尝试从本地存储获取地址
      const address = wx.getStorageSync('user_address')
      if (address) {
        this.setData({ address })
      }
    }
  },

  // 输入框内容变化事件
  onInput(e) {
    const { field } = e.currentTarget.dataset
    const { value } = e.detail
    this.setData({
      [`address.${field}`]: value
    })
  },

  // 保存地址
  saveAddress() {
    const { address } = this.data
    
    // 表单验证
    if (!address.name) {
      wx.showToast({
        title: '请输入收货人姓名',
        icon: 'none'
      })
      return
    }
    
    if (!address.phone) {
      wx.showToast({
        title: '请输入手机号码',
        icon: 'none'
      })
      return
    }
    
    // 简单的手机号验证
    const phoneReg = /^1[3-9]\d{9}$/
    if (!phoneReg.test(address.phone)) {
      wx.showToast({
        title: '请输入正确的手机号码',
        icon: 'none'
      })
      return
    }
    
    if (!address.province || !address.city || !address.county) {
      wx.showToast({
        title: '请输入完整的省市区信息',
        icon: 'none'
      })
      return
    }
    
    if (!address.detailInfo) {
      wx.showToast({
        title: '请输入详细地址',
        icon: 'none'
      })
      return
    }
    
    // 保存到本地存储
    wx.setStorageSync('user_address', address)
    
    // 返回到上一页
    wx.navigateBack({
      delta: 1,
      success: () => {
        // 通知上一页刷新地址信息
        const pages = getCurrentPages()
        const prevPage = pages[pages.length - 2]
        if (prevPage && typeof prevPage.loadAddress === 'function') {
          prevPage.loadAddress()
        }
      }
    })
  },

  // 返回上一页
  goBack() {
    wx.navigateBack()
  }
})