// team-detail.js - 组队贴详情页面逻辑
const { submitTeamApply } = require('../../../utils/team-apply.js')
const { resolveImageUrl } = require('../../../utils/image.js')

Page({
  data: {
    team: null,
    isLoading: true
  },

  onLoad(options) {
    console.log('组队详情页面加载', options);
    this.loadTeamDetail(options.id);
  },

  /**
   * 加载组队详情
   */
  loadTeamDetail(teamId) {
    this.setData({
      isLoading: true
    });

    try {
      // 从本地存储获取组队数据
      const teams = wx.getStorageSync('teams') || [];
      const team = teams.find(t => t.id == teamId);

      if (team) {
        this.applyTeam(team);
      } else {
        // 如果找不到组队数据，使用模拟数据
        this.applyTeam(this.getMockTeamData());
      }
    } catch (error) {
      console.error('加载组队详情失败:', error);
      wx.showToast({
        title: '加载失败',
        icon: 'error',
        duration: 1500
      });
      this.applyTeam(this.getMockTeamData());
    }
  },

  /**
   * 归一化展示数据：头像/照片地址补全，出发地与目的地兜底，避免空白
   */
  applyTeam(team) {
    if (team) {
      team.creatorAvatar = resolveImageUrl(team.creatorAvatar)

      const photoUrls = []
      const pushPhoto = (raw) => {
        const url = resolveImageUrl(raw)
        if (url && photoUrls.indexOf(url) === -1) photoUrls.push(url)
      }
      if (team.cover) pushPhoto(team.cover)
      if (Array.isArray(team.photos)) team.photos.forEach(pushPhoto)
      if (Array.isArray(team.images)) team.images.forEach(pushPhoto)

      team.photoUrls = photoUrls.map(url => ({ url, failed: false }))
      team.originText = String(team.origin || team.location || '').trim() || '待定'
      team.destinationText = String(team.destination || '').trim() || '待定'
    }
    this.setData({
      team: team,
      isLoading: false
    });
  },

  /**
   * 预览旅行照片
   */
  onPreviewPhoto(e) {
    const { team } = this.data
    if (!team || !Array.isArray(team.photoUrls)) return
    const urls = team.photoUrls.filter(p => !p.failed && p.url).map(p => p.url)
    if (urls.length === 0) return
    const current = urls[Number(e.currentTarget.dataset.index)] || urls[0]
    wx.previewImage({ current, urls })
  },

  /**
   * 图片加载失败时切换占位，避免破图
   */
  onPhotoError(e) {
    const index = Number(e.currentTarget.dataset.index)
    if (isNaN(index)) return
    this.setData({ [`team.photoUrls[${index}].failed`]: true })
  },

  /**
   * 获取模拟组队数据
   */
  getMockTeamData() {
    return {
      id: Date.now(),
      creator: '旅行达人',
      creatorAvatar: 'https://placeholder.pics/svg/100x100/DEDEDE/555555/用户头像',
      mbti: 'ENTP',
      destination: '黄山',
      startTime: '2024-10-01',
      endTime: '2024-10-05',
      teamSize: 4,
      currentMembers: 1,
      budget: '1000-2000元',
      location: '北京',
      plan: '第一天：北京出发，到达黄山脚下\n第二天：登山，观赏云海\n第三天：游览西海大峡谷\n第四天：下山，返回北京',
      requirements: '1. 身体健康，能够适应登山\n2. 有团队精神，服从安排\n3. 自备登山装备',
      tags: ['徒步爱好者', '摄影达人', '自然爱好者'],
      status: '招募中',
      images: [
        'https://placeholder.pics/svg/300x300/DEDEDE/555555/黄山风景1',
        'https://placeholder.pics/svg/300x300/DEDEDE/555555/黄山风景2',
        'https://placeholder.pics/svg/300x300/DEDEDE/555555/黄山风景3'
      ]
    };
  },

  /**
   * 返回上一页
   */
  onBack() {
    wx.navigateBack({
      delta: 1
    });
  },

  /**
   * 联系队长
   */
  onContactCreator() {
    const { team } = this.data;

    wx.showActionSheet({
      itemList: ['发送消息'],
      itemColor: '#4CAF50',
      success: (res) => {
        if (res.tapIndex === 0) {
          this.sendChatMessage(team);
        }
      },
      fail: (err) => {
        console.error('选择联系方式失败:', err);
      }
    });
  },

  /**
   * 发送聊天消息
   */
  sendChatMessage(team) {
    wx.showModal({
      title: '发送消息',
      content: `发送消息给 ${team.creator}`,
      editable: true,
      placeholderText: '请输入消息内容',
      success: (res) => {
        if (res.confirm && res.content) {
          // 保存消息到本地存储
          this.saveMessageToStorage(team, res.content);
          
          // 模拟消息发送
          wx.showToast({
            title: '消息已发送',
            icon: 'success',
            duration: 2000,
            success: () => {
              console.log('发送消息:', res.content, '给:', team.creator);
            }
          });
        }
      }
    });
  },

  /**
   * 申请加入组队
   */
  onJoinTeam() {
    const { team } = this.data;

    wx.showModal({
      title: '申请加入',
      content: `确定要申请加入${team.creator}的${team.destination}之旅吗？`,
      success: (res) => {
        if (res.confirm) {
          submitTeamApply({
            match: team,
            peerId: team.ownerId || team.creatorId || team.peerId || team.userId,
            teamId: team.id,
            type: 'join'
          }).then(result => {
            if (result.ok) {
              wx.showToast({
                title: '申请已发送，可在"我的消息"查看进度',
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
        }
      }
    });
  },

  /**
   * 保存消息到本地存储
   */
  saveMessageToStorage(team, content) {
    // 获取当前时间
    const now = new Date();
    const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const date = now.toLocaleDateString('zh-CN');
    
    // 读取现有消息记录
    const messages = wx.getStorageSync('chatMessages') || {};
    
    // 生成用户ID
    const userId = team.id || `team_${team.creator}`;
    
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
    this.updateMessageList(team, content, time);
  },

  /**
   * 更新消息列表
   */
  updateMessageList(team, content, time) {
    // 读取现有消息列表
    const messageList = wx.getStorageSync('messageList') || [];
    
    // 生成用户ID
    const userId = team.id || `team_${team.creator}`;
    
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
        userName: team.creator,
        avatar: team.creatorAvatar || 'https://placeholder.pics/svg/100x100/DEDEDE/555555/用户头像',
        avatarPlaceholder: team.creator.charAt(0),
        preview: content,
        time: time,
        unreadCount: 0
      });
    }
    
    // 保存消息列表
    wx.setStorageSync('messageList', messageList);
  }
});