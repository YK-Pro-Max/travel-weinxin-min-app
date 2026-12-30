// messages.js
// 我的消息（消息中心）- 参考抖音私信交互
// 双 Tab：互动消息（组队申请/申请结果/系统通知）+ 私信（1v1会话）
// 支持分页加载、未读标识、批量已读、组队申请接受/拒绝
// 实时同步：WebSocket message.new 推送（毫秒级）+ 15s 轮询兜底

const apiConfig = require('../../config/api.js')
const { get, put, post, cachedGet } = require('../../utils/request.js')
const { resolveImageUrl } = require('../../utils/image.js')
const notify = require('../../utils/notify.js')

Page({
  data: {
    currentTab: 0, // 0=互动消息 1=私信
    loading: true,

    // 互动消息（分页）
    interactMessages: [],
    page: 1,
    pageSize: 20,
    hasMore: false,
    total: 0,
    unreadCount: 0,
    loadingMore: false,

    // 私信会话
    conversations: []
  },

  getCurrentUserId() {
    const app = getApp()
    const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo')
    return userInfo && userInfo.id ? userInfo.id : 1
  },

  onLoad() {
    this._initialLoad = true
    this.loadInteractMessages(true)
    this.loadConversations()
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 4 })
    }

    // 订阅未读数变化（WS 推送/轮询驱动）
    this._offUnread = notify.onUnreadChange((count) => {
      this.setData({ unreadCount: count })
    })
    this.setData({ unreadCount: notify.getUnreadCount() })

    if (this._initialLoad) {
      this._initialLoad = false
    } else {
      // 每次进入页面强制刷新（绕过 GET 去重缓存场景，直接拉最新）
      this.refreshAll()
    }
  },

  onHide() {
    if (this._offUnread) {
      this._offUnread()
      this._offUnread = null
    }
  },

  onUnload() {
    this.onHide()
  },

  onPullDownRefresh() {
    this.refreshAll().finally(() => wx.stopPullDownRefresh())
  },

  // 触底加载更多（互动消息分页）
  onReachBottom() {
    if (this.data.currentTab !== 0 || !this.data.hasMore || this.data.loadingMore) return
    this.loadInteractMessages(false)
  },

  refreshAll() {
    return Promise.all([
      this.loadInteractMessages(true),
      this.loadConversations()
    ])
  },

  // ==================== 互动消息 ====================

  /**
   * 加载互动消息（重置 or 追加分页）
   * @param {boolean} reset - true=重置到第一页
   */
  loadInteractMessages(reset) {
    if (this._loadingInteract) return Promise.resolve()
    this._loadingInteract = true

    const page = reset ? 1 : this.data.page + 1

    return get(apiConfig.api.msgCenter.list, {
      page,
      pageSize: this.data.pageSize
    }, { showError: false })
      .then(res => {
        if (!(res.data && res.data.status === 'ok')) {
          throw new Error((res.data && res.data.message) || '加载失败')
        }
        const data = res.data.data
        const list = (data.list || []).map(m => this.formatInteractMessage(m))

        this.setData({
          interactMessages: reset ? list : this.data.interactMessages.concat(list),
          page,
          hasMore: !!data.hasMore,
          total: data.total || 0,
          unreadCount: data.unreadCount || 0,
          loading: false,
          loadingMore: false
        })

        // 服务端未读数同步到全局角标
        notify.setUnreadCount(data.unreadCount || 0)
      })
      .catch(err => {
        console.error('获取互动消息失败:', err)
        this.setData({ loading: false, loadingMore: false })
        if (reset) {
          wx.showToast({ title: '消息加载失败，请下拉重试', icon: 'none' })
        }
      })
      .finally(() => {
        this._loadingInteract = false
      })
  },

  /**
   * 后端消息 → 视图模型（含时间格式化、按钮/状态标签逻辑）
   */
  formatInteractMessage(m) {
    const isTeamApplyInbox = m.type === 'team_apply' && m.direction === 0
    const showActions = isTeamApplyInbox && m.actionStatus === 'pending'

    let statusText = ''
    let statusClass = ''
    if (m.type === 'team_apply' && m.direction === 1) {
      // 发出的申请：显示处理状态
      if (m.actionStatus === 'pending') { statusText = '等待对方处理'; statusClass = 'pending' }
      else if (m.actionStatus === 'accepted') { statusText = '对方已接受'; statusClass = 'accepted' }
      else if (m.actionStatus === 'rejected') { statusText = '对方已婉拒'; statusClass = 'rejected' }
    } else if (isTeamApplyInbox && m.actionStatus !== 'pending') {
      statusText = m.actionStatus === 'accepted' ? '已接受' : '已婉拒'
      statusClass = m.actionStatus === 'accepted' ? 'accepted' : 'rejected'
    }

    return {
      id: m.id,
      type: m.type,
      direction: m.direction,
      title: m.title,
      content: m.content,
      peerName: m.peerName || '系统通知',
      avatar: resolveImageUrl(m.peerAvatar),
      avatarChar: (m.peerName || '系').charAt(0),
      typeIcon: m.type === 'team_apply' ? '🤝' : (m.type === 'team_apply_result' ? '📬' : '📢'),
      isRead: m.isRead,
      timeText: this.formatTime(m.createdAt),
      showActions,
      statusText,
      statusClass
    }
  },

  // 时间格式化：今天 HH:mm / 昨天 / MM-DD / YYYY-MM-DD
  formatTime(timeStr) {
    if (!timeStr) return ''
    const d = new Date(String(timeStr).replace(/-/g, '/'))
    if (isNaN(d.getTime())) return timeStr
    const now = new Date()
    const pad = n => String(n).padStart(2, '0')
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
    const sameDay = d.toDateString() === now.toDateString()
    if (sameDay) return hm
    const yesterday = new Date(now.getTime() - 86400000)
    if (d.toDateString() === yesterday.toDateString()) return `昨天 ${hm}`
    if (d.getFullYear() === now.getFullYear()) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  },

  // 切换 Tab
  onSwitchTab(e) {
    const tab = parseInt(e.currentTarget.dataset.tab)
    if (tab === this.data.currentTab) return
    this.setData({ currentTab: tab })
    if (tab === 0 && this.data.interactMessages.length === 0) {
      this.loadInteractMessages(true)
    }
    if (tab === 1 && this.data.conversations.length === 0) {
      this.loadConversations()
    }
  },

  // 点击互动消息：未读则标记已读
  onInteractTap(e) {
    const index = e.currentTarget.dataset.index
    const item = this.data.interactMessages[index]
    if (!item) return
    if (!item.isRead) {
      this.markRead([item.id])
      this.setData({
        [`interactMessages[${index}].isRead`]: true
      })
    }
  },

  // 接受组队申请
  onAccept(e) {
    this.handleApplyAction(e, 'accept')
  },

  // 拒绝组队申请
  onReject(e) {
    this.handleApplyAction(e, 'reject')
  },

  handleApplyAction(e, action) {
    const index = e.currentTarget.dataset.index
    const item = this.data.interactMessages[index]
    if (!item) return

    wx.showLoading({ title: '处理中...', mask: true })
    post(apiConfig.api.msgCenter.applyAction, {
      messageId: item.id,
      action
    }).then(res => {
      wx.hideLoading()
      const body = res.data || {}
      if (body.status === 'ok') {
        const newStatus = action === 'accept' ? 'accepted' : 'rejected'
        this.setData({
          [`interactMessages[${index}].showActions`]: false,
          [`interactMessages[${index}].statusText`]: action === 'accept' ? '已接受' : '已婉拒',
          [`interactMessages[${index}].statusClass`]: action === 'accept' ? 'accepted' : 'rejected',
          [`interactMessages[${index}].isRead`]: true
        })
        notify.refreshUnread()
        wx.showToast({ title: body.message || '操作成功', icon: 'success' })
      } else {
        // 已被处理等情况：刷新列表拿到最新状态
        wx.showToast({ title: body.message || '操作失败', icon: 'none' })
        this.loadInteractMessages(true)
      }
    }).catch(err => {
      wx.hideLoading()
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
    })
  },

  // 标记消息已读（服务端）并刷新角标
  markRead(ids) {
    return put(apiConfig.api.msgCenter.read, { ids }).then(res => {
      if (res.data && res.data.status === 'ok' && res.data.data) {
        notify.setUnreadCount(res.data.data.unreadCount || 0)
      }
    }).catch(() => {})
  },

  // 全部已读
  onMarkAllRead() {
    if (this.data.unreadCount === 0) {
      wx.showToast({ title: '没有未读消息', icon: 'none' })
      return
    }
    put(apiConfig.api.msgCenter.read, { all: true }).then(res => {
      if (res.data && res.data.status === 'ok') {
        const count = res.data.data ? res.data.data.unreadCount : 0
        notify.setUnreadCount(count)
        // 本地同步：全部标记为已读
        const updated = this.data.interactMessages.map(m => ({ ...m, isRead: true }))
        this.setData({ interactMessages: updated, unreadCount: count })
        wx.showToast({ title: '已全部标记为已读', icon: 'success' })
      }
    }).catch(() => {
      wx.showToast({ title: '操作失败，请重试', icon: 'none' })
    })
  },

  // ==================== 私信会话（保留原有能力） ====================

  loadConversations() {
    if (this._loadingConversations) return Promise.resolve()
    this._loadingConversations = true

    const userId = this.getCurrentUserId()

    return cachedGet(apiConfig.api.messages(userId), {}, 30 * 1000)
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          const list = (res.data.messages || []).map(c => ({
            ...c,
            avatar: resolveImageUrl(c.avatar),
            avatarChar: (c.userName || '友').charAt(0),
            timeText: this.formatTime(c.time)
          }))
          this.setData({ conversations: list })
          // 缓存归一化后的列表（聊天页会读取其中的 avatar）
          wx.setStorageSync('messageList', list)
        }
      })
      .catch((error) => {
        console.error('获取私信列表失败:', error)
        const messageList = wx.getStorageSync('messageList') || []
        if (messageList.length) {
          this.setData({
            conversations: messageList.map(c => ({
              ...c,
              avatar: resolveImageUrl(c.avatar),
              avatarChar: (c.userName || '友').charAt(0),
              timeText: c.time
            }))
          })
        }
      })
      .finally(() => {
        this._loadingConversations = false
      })
  },

  // 点击私信会话进入聊天页
  onMessageTap(e) {
    const userId = e.currentTarget.dataset.userId
    wx.navigateTo({
      url: `/pages/messages/chat/chat?userId=${userId}`
    })
  },

  onAddContact() {
    wx.showToast({ title: '添加联系人功能开发中', icon: 'none' })
  }
})
