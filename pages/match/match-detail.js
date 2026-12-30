// match-detail.js
const { submitTeamApply } = require('../../utils/team-apply.js')
const { resolveImageUrl } = require('../../utils/image.js')

Page({
  data: {
    match: null,
    isLoading: true
  },

  onLoad() {
    // 获取事件通道
    const eventChannel = this.getOpenerEventChannel()
    let received = false

    // 优先从 eventChannel 接收上一页传来的数据
    eventChannel.on('matchData', (data) => {
      received = true
      const match = data.match || {}
      match.tags = Array.isArray(match.tags) ? match.tags : []
      match.avatar = resolveImageUrl(match.avatar)
      this.setData({ match, isLoading: false })
    })

    // 兜底：若 eventChannel 因时序未触发，则从临时存储读取
    // 给一个小延时确保 eventChannel 优先
    setTimeout(() => {
      if (!received) {
        const match = wx.getStorageSync('pendingMatchDetail')
        if (match) {
          match.tags = Array.isArray(match.tags) ? match.tags : []
          match.avatar = resolveImageUrl(match.avatar)
          this.setData({ match, isLoading: false })
        } else {
          this.setData({ isLoading: false })
        }
      }
      // 清理临时存储
      wx.removeStorageSync('pendingMatchDetail')
    }, 100)
  },

  // 返回上一页
  onBack() {
    wx.navigateBack()
  },

  // 加入队伍
  onJoinTeam() {
    if (this.data.match.isTeam) {
      wx.showModal({
        title: '加入队伍',
        content: `确定要加入${this.data.match.name}的${this.data.match.destination}之旅吗？`,
        success: (res) => {
          if (res.confirm) {
            this.submitApply('join');
          }
        }
      })
    } else {
      wx.showModal({
        title: '发起组队',
        content: `确定要邀请${this.data.match.name}一起去${this.data.match.destination}吗？`,
        success: (res) => {
          if (res.confirm) {
            this.submitApply('invite');
          }
        }
      })
    }
  },

  // 提交组队申请/邀请到后端消息中心（同步写库，"我的消息"3秒内可见）
  submitApply(type) {
    const match = this.data.match;
    submitTeamApply({
      match,
      peerId: match.ownerId || match.creatorId || match.peerId || match.userId,
      type
    }).then(result => {
      if (result.ok) {
        wx.showToast({
          title: type === 'invite' ? '邀请已发送，可在"我的消息"查看' : '请求已发送，请等待发起者同意',
          icon: 'none',
          duration: 2000
        });
      } else {
        wx.showToast({
          title: result.message || '发送失败，请重试',
          icon: 'none'
        });
      }
    });
  },

  // 联系发起者
  onContactCreator() {
    const { match } = this.data
    
    wx.showActionSheet({
      itemList: ['发送消息'],
      itemColor: '#4CAF50',
      success: (res) => {
        switch (res.tapIndex) {
          case 0:
            this.sendChatMessage(match);
            break;
        }
      },
      fail: (err) => {
        console.error('选择联系方式失败:', err);
      }
    })
  },

  // 发送聊天消息
  sendChatMessage(match) {
    wx.showModal({
      title: '发送消息',
      content: `发送消息给 ${match.name}`,
      editable: true,
      placeholderText: '请输入消息内容',
      success: (res) => {
        if (res.confirm && res.content) {
          // 保存消息到本地存储
          this.saveMessageToStorage(match, res.content);
          
          // 模拟消息发送
          wx.showToast({
            title: '消息已发送',
            icon: 'success',
            duration: 2000,
            success: () => {
              console.log('发送消息:', res.content, '给:', match.name);
            }
          });
        }
      }
    });
  },

  // 保存消息到本地存储
  saveMessageToStorage(match, content) {
    // 获取当前时间
    const now = new Date();
    const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const date = now.toLocaleDateString('zh-CN');
    
    // 读取现有消息记录
    const messages = wx.getStorageSync('chatMessages') || {};
    
    // 生成用户ID
    const userId = match.id || `user_${match.name}`;
    
    // 初始化用户消息列表
    if (!messages[userId]) {
      messages[userId] = [];
    }
    
    // 添加新消息
    messages[userId].push({
      id: Date.now().toString(),
      type: 'sent',
      content: content,
      time: time,
      date: date
    });
    
    // 保存消息记录
    wx.setStorageSync('chatMessages', messages);
    
    // 更新消息列表
    this.updateMessageList(match, content, time);
  },

  // 更新消息列表
  updateMessageList(match, content, time) {
    // 读取现有消息列表
    const messageList = wx.getStorageSync('messageList') || [];
    
    // 生成用户ID
    const userId = match.id || `user_${match.name}`;
    
    // 查找是否已有该用户的消息记录
    const existingIndex = messageList.findIndex(item => item.userId === userId);
    
    if (existingIndex !== -1) {
      // 更新现有记录
      messageList[existingIndex] = {
        ...messageList[existingIndex],
        preview: content,
        time: time,
        unreadCount: 0
      };
    } else {
      // 添加新记录
      messageList.unshift({
        userId: userId,
        userName: match.name,
        avatar: match.avatar || '',
        avatarPlaceholder: match.name.charAt(0),
        preview: content,
        time: time,
        unreadCount: 0
      });
    }
    
    // 保存消息列表
    wx.setStorageSync('messageList', messageList);
  },

  // 显示微信信息
  showWeChatInfo(match) {
    wx.showModal({
      title: '添加微信',
      content: `发起者 ${match.name} 的微信号：wx_${match.name.toLowerCase()}`,
      confirmText: '复制微信号',
      cancelText: '取消',
      success: (res) => {
        if (res.confirm) {
          // 复制微信号到剪贴板
          wx.setClipboardData({
            data: `wx_${match.name.toLowerCase()}`,
            success: () => {
              wx.showToast({
                title: '微信号已复制',
                icon: 'success'
              });
            }
          });
        }
      }
    });
  },

  // 显示发起者资料
  showCreatorProfile(match) {
    wx.showModal({
      title: `${match.name} 的资料`,
      content: `
昵称：${match.name}
MBTI：${match.mbti || '未知'}
旅行目的地：${match.destination}
旅行时间：${match.time || '未知'}
旅行标签：${match.tags?.join('、') || '无'}
      `.trim(),
      showCancel: false,
      confirmText: '确定'
    });
  },

  // 分享
  onShare() {
    const { match } = this.data
    
    wx.showShareMenu({
      withShareTicket: true
    })
  },

  // 页面分享
  onShareAppMessage() {
    const { match } = this.data
    
    return {
      title: `${match.name}的${match.destination}之旅`,
      path: '/pages/match/match-detail',
      imageUrl: match.avatar
    }
  }
})