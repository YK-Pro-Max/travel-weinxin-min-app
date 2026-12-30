// chat.js
const apiConfig = require('../../../config/api.js')
const { get, post } = require('../../../utils/request.js')
const { resolveImageUrl } = require('../../../utils/image.js')

Page({
  data: {
    userId: '',
    userName: '张三',
    userAvatar: '',
    inputMessage: '',
    chatMessages: [],
    sendStatus: 'idle',
    isSending: false
  },

  getCurrentUserId() {
    const app = getApp()
    const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo')
    return userInfo && userInfo.id ? userInfo.id : 1
  },

  onLoad(options) {
    console.log('聊天页面加载', options)
    this.setData({
      userId: options.userId || '1'
    })
    this.loadUserInfo()
    this.loadChatMessages()
  },

  onShow() {
    console.log('聊天页面显示，初始inputMessage:', this.data.inputMessage)
    console.log('初始isSending:', this.data.isSending)
    // 更新自定义tabBar的选中状态
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({
        selected: 4
      })
    }
  },

  // 加载用户信息
  loadUserInfo() {
    // 从消息列表中获取用户信息
    const messageList = wx.getStorageSync('messageList') || [];
    const userInfo = messageList.find(item => item.userId === this.data.userId);
    
    if (userInfo) {
      this.setData({
        userName: userInfo.userName,
        userAvatar: resolveImageUrl(userInfo.avatar)
      })
    } else {
      // 模拟从服务器获取用户信息（备用方案）
      const users = [
        { id: '1', name: '张三' },
        { id: '2', name: '李四' },
        { id: '3', name: '王五' }
      ]
      
      const user = users.find(u => u.id === this.data.userId)
      if (user) {
        this.setData({
          userName: user.name
        })
      }
    }
  },

  loadChatMessages() {
    const currentUserId = this.getCurrentUserId();
    const otherUserId = this.data.userId;
    
    const processMessages = (messages) => {
      return messages.map(msg => {
        if (msg.content.includes('请求加入你的')) {
          return {
            ...msg,
            type: 'joinRequest',
            status: msg.status || 'pending'
          };
        }
        return msg;
      });
    };
    
    const loadFromStorage = () => {
      const messages = wx.getStorageSync('chatMessages') || {};
      const chatMessages = messages[otherUserId] || [];
      const processedMessages = processMessages(chatMessages);
      this.setData({
        chatMessages: processedMessages
      });
    };
    
    get(apiConfig.api.chat(currentUserId, otherUserId))
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          const processedMessages = processMessages(res.data.messages);
          
          this.setData({
            chatMessages: processedMessages
          });
          
          const messages = wx.getStorageSync('chatMessages') || {};
          messages[otherUserId] = processedMessages;
          wx.setStorageSync('chatMessages', messages);
        } else {
          loadFromStorage();
        }
      })
      .catch((error) => {
        console.error('获取聊天记录失败:', error);
        loadFromStorage();
      });
  },

  // 返回上一页
  onBack() {
    wx.navigateBack({
      delta: 1
    })
  },

  // 更多选项
  onMore() {
    wx.showActionSheet({
      itemList: ['查看资料', '清空聊天记录', '删除会话'],
      success: (res) => {
        console.log('选择了:', res.tapIndex)
        switch (res.tapIndex) {
          case 0:
            wx.showToast({
              title: '查看资料功能开发中',
              icon: 'none'
            })
            break
          case 1:
            wx.showToast({
              title: '清空聊天记录功能开发中',
              icon: 'none'
            })
            break
          case 2:
            wx.showToast({
              title: '删除会话功能开发中',
              icon: 'none'
            })
            break
        }
      }
    })
  },

  // 输入框内容变化
  onInputChange(e) {
    console.log('输入框内容变化:', e.detail.value)
    this.setData({
      inputMessage: e.detail.value
    })
    console.log('inputMessage更新后:', this.data.inputMessage)
  },

  // 输入框获得焦点
  onInputFocus() {
    console.log('输入框获得焦点')
  },

  // 输入框失去焦点
  onInputBlur() {
    console.log('输入框失去焦点')
  },

  // 发送消息
  onSendMessage() {
    console.log('onSendMessage被调用')
    console.log('当前inputMessage:', this.data.inputMessage)
    console.log('当前isSending:', this.data.isSending)
    const message = this.data.inputMessage.trim()
    console.log('trim后的message:', message)
    if (!message || this.data.isSending) {
      console.log('消息为空或正在发送，返回')
      return
    }
    
    console.log('开始发送消息')
    this.setData({
      isSending: true,
      sendStatus: 'sending'
    })
    console.log('isSending和sendStatus已更新')
    
    // 获取当前时间
    const now = new Date();
    const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const date = now.toLocaleDateString('zh-CN');
    
    // 添加消息到聊天列表（带发送中状态）
    const newMessage = {
      id: Date.now().toString(),
      type: 'sent',
      content: message,
      time: time,
      date: date,
      status: 'sending'
    }
    
    const safeChatMessages = Array.isArray(this.data.chatMessages) ? this.data.chatMessages : []
    const updatedMessages = [...safeChatMessages, newMessage]
    
    this.setData({
      chatMessages: updatedMessages,
      inputMessage: ''
    })
    
    // 滚动到底部
    this.scrollToBottom()
    
    const senderId = this.getCurrentUserId();
    
    console.log('开始调用后端API发送消息')
    post(apiConfig.api.messagesSend, {
      senderId: senderId,
      receiverId: this.data.userId,
      content: message,
      type: 'text'
    })
      .then((res) => {
        console.log('发送消息成功:', res.data)
        if (res.data && res.data.status === 'ok') {
          const safeChatMessages = Array.isArray(this.data.chatMessages) ? this.data.chatMessages : [];
          const messagesWithStatus = safeChatMessages.map(msg => {
            if (msg.id === newMessage.id) {
              return { ...msg, status: 'sent', id: res.data.messageId }
            }
            return msg
          })
          
          this.setData({
            chatMessages: messagesWithStatus,
            sendStatus: 'success'
          })
          console.log('消息状态更新完成')
          
          this.saveMessageToStorage(message, time, date)
          console.log('消息已保存到本地存储')
          
          setTimeout(() => {
            console.log('重置发送状态')
            this.setData({
              sendStatus: 'idle',
              isSending: false
            })
            console.log('状态重置完成，isSending:', this.data.isSending)
          }, 2000)
          
          this.scrollToBottom()
          this.simulateReply()
        } else {
          this.setData({
            sendStatus: 'error',
            isSending: false
          })
          wx.showToast({
            title: (res.data && res.data.message) || '发送失败',
            icon: 'none'
          })
        }
      })
      .catch((error) => {
        console.error('发送消息失败:', error)
        this.setData({
          sendStatus: 'error',
          isSending: false,
          inputMessage: message
        })
        wx.showToast({
          title: '网络错误，发送失败',
          icon: 'none'
        })
      })
  },

  // 模拟对方回复
  simulateReply() {
    setTimeout(() => {
      const replyTime = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      const replyMessage = {
        id: (Date.now() + 1).toString(),
        type: 'received',
        content: '好的，我收到了',
        time: replyTime,
        date: new Date().toLocaleDateString('zh-CN')
      }
      
      const safeChatMessages = Array.isArray(this.data.chatMessages) ? this.data.chatMessages : [];
      const updatedWithReply = [...safeChatMessages, replyMessage];
      
      this.setData({
        chatMessages: updatedWithReply
      })
      
      // 保存回复消息到本地存储
      this.saveMessageToStorage('好的，我收到了', replyTime, replyMessage.date, 'received');
      
      // 滚动到底部
      this.scrollToBottom()
    }, 1000)
  },

  // 滚动到底部
  scrollToBottom() {
    wx.createSelectorQuery()
      .select('.chat-content')
      .boundingClientRect((rect) => {
        if (rect) {
          wx.pageScrollTo({
            scrollTop: rect.height,
            duration: 200
          })
        }
      })
      .exec()
  },

  // 保存消息到本地存储
  saveMessageToStorage(content, time, date, type = 'sent') {
    console.log('开始保存消息到本地存储:', content, time, date, type);
    try {
      // 读取现有消息记录
      const messages = wx.getStorageSync('chatMessages') || {};
      console.log('读取到的现有消息:', messages);
      
      // 初始化用户消息列表
      if (!messages[this.data.userId]) {
        messages[this.data.userId] = [];
        console.log('初始化用户消息列表');
      }
      
      // 添加新消息
      const newMsg = {
        id: Date.now().toString(),
        type: type,
        content: content,
        time: time,
        date: date
      };
      messages[this.data.userId].push(newMsg);
      console.log('添加新消息:', newMsg);
      
      // 保存消息记录
      wx.setStorageSync('chatMessages', messages);
      console.log('消息已保存到本地存储');
      
      // 更新消息列表预览
      this.updateMessageListPreview(content, time);
      console.log('消息列表预览已更新');
    } catch (error) {
      console.error('保存消息出错:', error);
    }
  },

  // 更新消息列表预览
  updateMessageListPreview(content, time) {
    console.log('开始更新消息列表预览:', content, time);
    try {
      // 读取现有消息列表
      const messageList = wx.getStorageSync('messageList') || [];
      console.log('读取到的现有消息列表:', messageList);
      
      // 查找当前用户的消息记录
      const existingIndex = messageList.findIndex(item => item.userId === this.data.userId);
      console.log('用户消息记录索引:', existingIndex);
      
      if (existingIndex !== -1) {
        // 更新现有记录
        messageList[existingIndex] = {
          ...messageList[existingIndex],
          preview: content,
          time: time,
          unreadCount: 0
        };
        console.log('更新后的消息记录:', messageList[existingIndex]);
        
        // 保存消息列表
        wx.setStorageSync('messageList', messageList);
        console.log('消息列表已保存');
      } else {
        console.log('用户消息记录不存在，跳过更新');
      }
    } catch (error) {
      console.error('更新消息列表预览出错:', error);
    }
  },

  // 处理加入请求
  handleJoinRequest(messageId, action) {
    // 读取现有消息记录
    const messages = wx.getStorageSync('chatMessages') || {};
    const chatMessages = messages[this.data.userId] || [];
    
    // 更新消息状态
    const updatedMessages = chatMessages.map(msg => {
      if (msg.id === messageId) {
        return {
          ...msg,
          status: action === 'accept' ? 'accepted' : 'rejected'
        };
      }
      return msg;
    });
    
    // 保存更新后的消息
    messages[this.data.userId] = updatedMessages;
    wx.setStorageSync('chatMessages', messages);
    
    // 添加系统消息
    const now = new Date();
    const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const date = now.toLocaleDateString('zh-CN');
    
    const systemMessage = {
      id: Date.now().toString(),
      type: 'system',
      content: action === 'accept' ? '已同意加入请求' : '已拒绝加入请求',
      time: time,
      date: date
    };
    
    const finalMessages = [...updatedMessages, systemMessage];
    this.setData({
      chatMessages: finalMessages
    });
    
    // 保存系统消息
    messages[this.data.userId] = finalMessages;
    wx.setStorageSync('chatMessages', messages);
    
    // 显示操作结果
    wx.showToast({
      title: action === 'accept' ? '已同意加入请求' : '已拒绝加入请求',
      icon: 'success'
    });
  }
})