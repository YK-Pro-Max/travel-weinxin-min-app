// pages/group/group-detail.js
Page({
  data: {
    groupId: '', // 拼团ID
    groupInfo: null, // 拼团详情
    goodsInfo: null, // 商品信息
    remainingTime: 0, // 剩余时间（秒）
    countdownInterval: null, // 倒计时定时器
    isJoined: false // 是否已参团
  },

  onLoad(options) {
    console.log('拼团详情页面加载', options)
    if (options.groupId) {
      this.setData({ groupId: options.groupId })
      this.loadGroupDetail()
    } else if (options.goodsId) {
      // 从商品详情进入，创建新的拼团
      this.createNewGroup(options.goodsId)
    }
  },

  onShow() {
    // 检查用户是否已参团
    this.checkUserJoined()
  },

  onUnload() {
    // 清除倒计时定时器
    if (this.data.countdownInterval) {
      clearInterval(this.data.countdownInterval)
    }
  },

  // 加载拼团详情
  loadGroupDetail() {
    // 模拟加载拼团数据
    wx.showLoading({
      title: '加载中...'
    })

    setTimeout(() => {
      // 模拟拼团数据
      const groupInfo = {
        id: this.data.groupId,
        goodsId: '6',
        leader: {
          id: 'user1',
          name: '用户1',
          nameFirstChar: '用户1'[0] // 预处理团长名称首字符
        },
        totalMembers: 3,
        currentMembers: 1,
        status: 'active', // active: 进行中, completed: 已完成, failed: 已失败
        createTime: Date.now() - 3600000, // 1小时前创建
        endTime: Date.now() + 7200000 // 2小时后结束
      }

      // 模拟商品数据
      const goodsInfo = {
        id: '6',
        name: '黄山景区门票',
        price: 90,
        originalPrice: 190,
        desc: '黄山景区成人门票，3人起拼',
        type: 'group',
        image: 'https://picsum.photos/id/1042/200/200'
      }

      this.setData({ groupInfo, goodsInfo })
      this.startCountdown(groupInfo.endTime)
      wx.hideLoading()
    }, 1000)
  },

  // 创建新拼团
  createNewGroup(goodsId) {
    wx.showLoading({
      title: '创建拼团中...'
    })

    setTimeout(() => {
      // 模拟创建新拼团
      const groupId = 'group_' + Date.now() + Math.random().toString(36).substr(2, 9)
      const groupInfo = {
        id: groupId,
        goodsId: goodsId,
        leader: {
          id: 'current_user',
          name: '您',
          nameFirstChar: '您'[0] // 预处理团长名称首字符
        },
        totalMembers: 3,
        currentMembers: 1,
        status: 'active',
        createTime: Date.now(),
        endTime: Date.now() + 7200000 // 2小时后结束
      }

      // 模拟商品数据
      const goodsList = [
        {
          id: '6',
          name: '黄山景区门票',
          price: 90,
          originalPrice: 190,
          desc: '黄山景区成人门票，3人起拼',
          type: 'group',
          image: 'https://picsum.photos/id/1042/200/200'
        },
        {
          id: '7',
          name: '西湖游船套票',
          price: 45,
          originalPrice: 80,
          desc: '西湖游船+三潭印月套票，2人起拼',
          type: 'group',
          image: 'https://picsum.photos/id/1043/200/200'
        },
        {
          id: '8',
          name: '张家界天门山门票',
          price: 120,
          originalPrice: 235,
          desc: '天门山国家森林公园门票，4人起拼',
          type: 'group',
          image: 'https://picsum.photos/id/1044/200/200'
        }
      ]

      const goodsInfo = goodsList.find(item => item.id === goodsId)

      this.setData({ groupId, groupInfo, goodsInfo })
      this.startCountdown(groupInfo.endTime)
      wx.hideLoading()

      // 保存拼团信息到本地存储
      this.saveGroupInfo(groupInfo)
    }, 1500)
  },

  // 保存拼团信息到本地存储
  saveGroupInfo(groupInfo) {
    const groups = wx.getStorageSync('groupData') || []
    groups.push(groupInfo)
    wx.setStorageSync('groupData', groups)
  },

  // 开始倒计时
  startCountdown(endTime) {
    const updateCountdown = () => {
      const now = Date.now()
      const remaining = Math.max(0, Math.floor((endTime - now) / 1000))
      this.setData({ remainingTime: remaining })

      if (remaining <= 0) {
        // 拼团时间结束
        this.handleGroupEnd()
      }
    }

    // 立即更新一次
    updateCountdown()
    
    // 设置定时器，每秒更新一次
    const interval = setInterval(updateCountdown, 1000)
    this.setData({ countdownInterval: interval })
  },

  // 格式化倒计时
  formatCountdown(seconds) {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const secs = seconds % 60
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  },

  // 处理拼团结束
  handleGroupEnd() {
    if (this.data.countdownInterval) {
      clearInterval(this.data.countdownInterval)
    }

    const groupInfo = { ...this.data.groupInfo }
    groupInfo.status = groupInfo.currentMembers >= groupInfo.totalMembers ? 'completed' : 'failed'
    this.setData({ groupInfo })

    // 保存更新后的拼团信息
    this.updateGroupInfo(groupInfo)

    // 显示拼团结果
    wx.showModal({
      title: groupInfo.status === 'completed' ? '拼团成功' : '拼团失败',
      content: groupInfo.status === 'completed' ? '恭喜！拼团成功！' : '很遗憾，拼团失败，请重新发起拼团。',
      showCancel: false,
      success: () => {
        // 返回上一页
        wx.navigateBack()
      }
    })
  },

  // 更新拼团信息
  updateGroupInfo(updatedGroup) {
    const groups = wx.getStorageSync('groupData') || []
    const index = groups.findIndex(group => group.id === updatedGroup.id)
    if (index !== -1) {
      groups[index] = updatedGroup
      wx.setStorageSync('groupData', groups)
    }
  },

  // 检查用户是否已参团
  checkUserJoined() {
    // 模拟检查用户参团状态
    this.setData({ isJoined: false })
  },

  // 参与拼团
  joinGroup() {
    if (this.data.isJoined) {
      wx.showToast({
        title: '您已参团',
        icon: 'none'
      })
      return
    }

    wx.showModal({
      title: '参与拼团',
      content: `是否参与拼团？\n拼团价: ¥${this.data.goodsInfo.price}\n原价: ¥${this.data.goodsInfo.originalPrice}`,
      success: (res) => {
        if (res.confirm) {
          this.processJoinGroup()
        }
      }
    })
  },

  // 处理参团逻辑
  processJoinGroup() {
    wx.showLoading({
      title: '处理中...'
    })

    setTimeout(() => {
      wx.hideLoading()
      
      // 更新拼团人数
      const groupInfo = { ...this.data.groupInfo }
      groupInfo.currentMembers += 1
      this.setData({ groupInfo, isJoined: true })

      // 保存更新后的拼团信息
      this.updateGroupInfo(groupInfo)

      // 检查拼团是否已满
      if (groupInfo.currentMembers >= groupInfo.totalMembers) {
        // 拼团成功
        this.handleGroupEnd()
      } else {
        wx.showToast({
          title: '参团成功',
          icon: 'success'
        })
      }
    }, 1500)
  },

  // 邀请好友
  inviteFriends() {
    wx.showActionSheet({
      itemList: ['微信好友', '朋友圈', '复制链接'],
      success: (res) => {
        switch (res.tapIndex) {
          case 0:
            wx.showToast({
              title: '分享给微信好友',
              icon: 'none'
            })
            break
          case 1:
            wx.showToast({
              title: '分享到朋友圈',
              icon: 'none'
            })
            break
          case 2:
            wx.setClipboardData({
              data: `https://weixin.qq.com/g/xxxxxxxxxx?groupId=${this.data.groupId}`,
              success: () => {
                wx.showToast({
                  title: '链接已复制',
                  icon: 'success'
                })
              }
            })
            break
        }
      }
    })
  },

  // 返回上一页
  goBack() {
    wx.navigateBack()
  }
})