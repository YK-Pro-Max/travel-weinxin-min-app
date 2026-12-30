// customer-service.js
Page({
  data: {
    faqExpanded: [false, false, false, false], // 控制每个FAQ的展开状态
    feedbackContent: ''
  },

  onLoad(options) {
    console.log('客服中心页加载', options)
  },

  // 电话客服
  onCallService() {
    wx.makePhoneCall({
      phoneNumber: '4001234567',
      success: (res) => {
        console.log('拨打电话成功', res)
      },
      fail: (err) => {
        console.error('拨打电话失败', err)
        wx.showToast({
          title: '拨打电话失败',
          icon: 'error',
          duration: 1500
        })
      }
    })
  },

  // 在线客服
  onOnlineChat() {
    wx.showModal({
      title: '在线客服',
      content: '在线客服功能正在开发中，敬请期待',
      showCancel: false,
      confirmText: '确定'
    })
  },

  // 邮箱客服
  onSendEmail() {
    wx.showModal({
      title: '邮箱客服',
      content: '客服邮箱：service@fangshanhe.com\n\n是否复制邮箱地址？',
      confirmText: '复制',
      cancelText: '取消',
      success: (res) => {
        if (res.confirm) {
          wx.setClipboardData({
            data: 'service@fangshanhe.com',
            success: () => {
              wx.showToast({
                title: '邮箱已复制',
                icon: 'success',
                duration: 1500
              })
            }
          })
        }
      }
    })
  },

  // 微信客服
  onWechatService() {
    wx.showModal({
      title: '微信客服',
      content: '客服微信：fangshanhe_kf\n\n是否复制微信号？',
      confirmText: '复制',
      cancelText: '取消',
      success: (res) => {
        if (res.confirm) {
          wx.setClipboardData({
            data: 'fangshanhe_kf',
            success: () => {
              wx.showToast({
                title: '微信号已复制',
                icon: 'success',
                duration: 1500
              })
            }
          })
        }
      }
    })
  },

  // 常见问题点击事件
  onFaqTap(e) {
    const faqIndex = parseInt(e.currentTarget.dataset.faqIndex)
    const safeFaqExpanded = Array.isArray(this.data.faqExpanded) ? this.data.faqExpanded : []
    const faqExpanded = [...safeFaqExpanded]
    faqExpanded[faqIndex] = !faqExpanded[faqIndex]
    
    this.setData({
      faqExpanded: faqExpanded
    })
  },

  // 意见反馈输入
  onFeedbackInput(e) {
    this.setData({
      feedbackContent: e.detail.value
    })
  },

  // 提交意见反馈
  onSubmitFeedback() {
    const content = this.data.feedbackContent.trim()
    
    if (!content) {
      wx.showToast({
        title: '请输入反馈内容',
        icon: 'none',
        duration: 1500
      })
      return
    }
    
    wx.showLoading({
      title: '提交中...',
      mask: true
    })
    
    // 模拟提交反馈
    setTimeout(() => {
      wx.hideLoading()
      
      wx.showModal({
        title: '反馈成功',
        content: '感谢您的宝贵反馈，我们会尽快处理！',
        showCancel: false,
        confirmText: '确定',
        success: () => {
          // 清空反馈内容
          this.setData({
            feedbackContent: ''
          })
        }
      })
    }, 1500)
  }
})
