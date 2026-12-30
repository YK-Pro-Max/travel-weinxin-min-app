// pages/index/index.js
// 智旅社区·发现页（对标携程社区）：话题频道 Tab + 瀑布流旅拍 + 发布送积分
const { get, post, cachedGet } = require('../../utils/request.js');
const { resolveImageUrl, resolveImageList } = require('../../utils/image.js');
const { isLoggedIn, getUserInfo } = require('../../utils/auth.js');
const apiConfig = require('../../config/api.js');

const PAGE_SIZE = 10;
const REFRESH_MIN_DURATION = 800;
const ERROR_DISPLAY_DURATION = 3000;

// 基础 Tab（频道从 /notes/topics 动态追加）
const BASE_TABS = [
  { key: 'follow', name: '关注' },
  { key: 'discover', name: '发现' }
];

Page({
  data: {
    // 顶部
    locationName: '全球',
    myAvatar: '',
    isLoggedIn: false,

    // 频道 Tab
    tabs: BASE_TABS,
    activeTab: 1,
    currentTabKey: 'discover',

    // feed
    feedLoading: true,
    loadMoreLoading: false,
    hasMore: true,
    hasAnyItems: false,
    // 内容推荐排序：hot=推荐（热度加权） new=最新
    feedSort: 'hot',
    feedTotal: 0,

    // 瀑布流两列渲染数据（完整列表留在逻辑层 this._items）
    leftColumnItems: [],
    rightColumnItems: [],

    // 下拉刷新
    refreshing: false,
    refresherText: '下拉刷新',
    lastRefreshTime: 0,

    // 公益任务轮播
    charityTasks: [],
    charityLoading: true,
    charityIndex: 0,

    // 发布悬浮按钮气泡
    bubbleClosed: false,
    showFab: true,

    showError: false,
    errorMessage: ''
  },

  onLoad() {
    this._initialLoad = true;
    this._items = [];
    this._page = 1;
    this.setData({
      isLoggedIn: isLoggedIn(),
      myAvatar: resolveImageUrl((getUserInfo() || {}).avatar || '')
    });
    this.loadTopics();
    this.loadCharityTasks();
    this.loadFeed(true);
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      const tabBar = this.getTabBar();
      if (tabBar.data.selected !== 0) {
        tabBar.setData({ selected: 0 });
      }
    }

    // 首次 onShow 与 onLoad 重复，跳过
    if (this._initialLoad) {
      this._initialLoad = false;
      return;
    }

    // 登录态可能已变化（登录/退出返回），同步顶部头像与登录标记
    const loggedIn = isLoggedIn();
    const avatar = resolveImageUrl((getUserInfo() || {}).avatar || '');
    if (loggedIn !== this.data.isLoggedIn || avatar !== this.data.myAvatar) {
      this.setData({ isLoggedIn: loggedIn, myAvatar: avatar });
      // 未登录状态下切回发现 Tab（关注 Tab 显示登录引导）
      if (!loggedIn && this.data.currentTabKey === 'follow') {
        this._items = [];
        this.loadFeed(true);
      }
    }

    // 从发布页返回：立即刷新 feed
    if (wx.getStorageSync('notesFeedDirty')) {
      wx.removeStorageSync('notesFeedDirty');
      this.loadFeed(true);
    }

    const now = Date.now();
    if (now - this.data.lastRefreshTime > 5 * 60 * 1000) {
      this.loadCharityTasks();
    }
  },

  // ==================== 话题频道 ====================

  async loadTopics() {
    try {
      const res = await cachedGet(apiConfig.api.notes.topics, {}, 5 * 60 * 1000);
      if (res.data && res.data.status === 'ok' && res.data.data) {
        const channels = (res.data.data.channels || []).map(c => ({
          key: `channel:${c.name}`,
          name: c.name
        }));
        this.setData({ tabs: [...BASE_TABS, ...channels] });
      }
    } catch (err) {
      console.error('加载话题频道失败:', err);
      // 失败时保持基础 Tab，不打断 feed
    }
  },

  // ==================== feed ====================

  // 当前 Tab 标识（follow / discover / channel:xxx）
  getCurrentTabKey() {
    const { tabs, activeTab } = this.data;
    return (tabs[activeTab] || {}).key || 'discover';
  },

  async loadFeed(reset = false) {
    const tabKey = this.getCurrentTabKey();

    // 关注流需要登录
    if (tabKey === 'follow' && !isLoggedIn()) {
      this._items = [];
      this.setData({ hasAnyItems: false, leftColumnItems: [], rightColumnItems: [], feedLoading: false, hasMore: false, feedTotal: 0 });
      return;
    }

    if (reset) {
      this._page = 1;
      this._items = [];
      this.setData({ feedLoading: true, hasMore: true });
    }

    const requestTab = tabKey;
    const page = reset ? 1 : this._page + 1;

    try {
      const params = { page, pageSize: PAGE_SIZE };
      if (this.data.feedSort === 'hot') {
        params.sort = 'hot';
      }
      if (tabKey === 'follow') {
        params.scope = 'follow';
      } else if (tabKey.startsWith('channel:')) {
        params.channel = tabKey.slice(8);
      }

      const res = await get(apiConfig.api.notes.feed, params);
      if (this.getCurrentTabKey() !== requestTab) return; // 已切换 Tab，丢弃过期响应

      if (res.data && res.data.status === 'ok') {
        const data = res.data.data || {};
        const list = (data.list || []).map(item => this.formatFeedItem(item));

        this._page = page;
        this._items = reset ? list : [...this._items, ...list];

        this.setData({
          hasAnyItems: this._items.length > 0,
          hasMore: !!data.hasMore,
          feedLoading: false,
          feedTotal: data.total || 0
        });
        this.distributeContentToColumns(this._items);
      } else {
        this.setData({ feedLoading: false });
        this.showErrorToast((res.data && res.data.message) || '加载失败');
      }
    } catch (err) {
      if (this.getCurrentTabKey() !== requestTab) return;
      console.error('加载笔记流失败:', err);
      this.setData({ feedLoading: false });
      // 静默失败：保留已有内容，仅顶部提示
      if (reset) this.showErrorToast('内容加载失败，请下拉重试');
    }
  },

  // 后端行 → 卡片渲染结构
  formatFeedItem(item) {
    const images = resolveImageList(item.images);
    const cover = images[0] || resolveImageUrl(item.videoCover);
    // 作者头像同样可能是后端相对路径（/uploads/...），需拼接服务器源地址
    const user = item.user
      ? { ...item.user, avatar: resolveImageUrl(item.user.avatar) }
      : item.user;
    return {
      ...item,
      user,
      images,
      coverImage: cover,
      imageCount: images.length,
      formattedLikes: this.formatLikeCount(item.likes),
      formattedComments: this.formatLikeCount(item.comments),
      duration: this.formatDuration(item.videoDuration),
      avatarChar: ((item.user && item.user.username) || '旅')[0]
    };
  },

  formatLikeCount(likes) {
    if (!likes || likes <= 0) return '';
    if (likes >= 1000) return (likes / 1000).toFixed(1) + 'k';
    return String(likes);
  },

  formatDuration(seconds) {
    const s = parseInt(seconds);
    if (!s || s <= 0) return '';
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  },

  // 按图片宽高比把卡片分配到较矮的一列
  estimateCardHeight(item) {
    let height = 1.33;
    const coverUrl = item.coverImage || '';
    const match = coverUrl.match(/(\d+)x(\d+)/);
    if (match) {
      height = parseInt(match[2]) / parseInt(match[1]);
    }
    const titleLines = Math.min(Math.ceil((item.title || '').length / 18), 2);
    return height + titleLines * 0.08 + 0.2;
  },

  distributeContentToColumns(items) {
    const leftItems = [];
    const rightItems = [];
    const heights = { left: 0, right: 0 };

    items.forEach(item => {
      const estimated = this.estimateCardHeight(item);
      if (heights.left <= heights.right) {
        leftItems.push(item);
        heights.left += estimated;
      } else {
        rightItems.push(item);
        heights.right += estimated;
      }
    });

    this.setData({
      leftColumnItems: leftItems,
      rightColumnItems: rightItems
    });
  },

  // 在两列中定位卡片，返回 { column, index }
  findItemPosition(id) {
    const { leftColumnItems, rightColumnItems } = this.data;
    const li = leftColumnItems.findIndex(item => item.id === id);
    if (li !== -1) return { column: 'leftColumnItems', index: li };
    const ri = rightColumnItems.findIndex(item => item.id === id);
    if (ri !== -1) return { column: 'rightColumnItems', index: ri };
    return null;
  },

  // 按路径局部更新单张卡片
  updateItemByPath(id, patch) {
    const pos = this.findItemPosition(id);
    if (!pos) return;
    const update = {};
    Object.keys(patch).forEach(key => {
      update[`${pos.column}[${pos.index}].${key}`] = patch[key];
    });
    this.setData(update);
  },

  // ==================== Tab 切换 ====================

  onTabTap(e) {
    const index = e.currentTarget.dataset.index;
    if (index === undefined || index === this.data.activeTab) return;
    const tabKey = (this.data.tabs[index] || {}).key || 'discover';
    this.setData({
      activeTab: index,
      currentTabKey: tabKey,
      hasAnyItems: false,
      leftColumnItems: [],
      rightColumnItems: []
    });
    this._items = [];
    this.loadFeed(true);
  },

  // ==================== 排序切换（内容推荐） ====================

  onSortTap(e) {
    const sort = e.currentTarget.dataset.sort;
    if (!sort || sort === this.data.feedSort) return;
    this.setData({ feedSort: sort });
    this.loadFeed(true);
  },

  // ==================== 互动 ====================

  onLikeTap(e) {
    const { id } = e.currentTarget.dataset;
    const item = (this._items || []).find(it => it.id === id);
    if (!item) return;

    if (!isLoggedIn()) {
      this.confirmLogin('登录后才能给喜欢的旅拍点赞哦');
      return;
    }

    // 保存原值用于失败回滚
    const prev = { isLiked: item.isLiked, likes: item.likes };
    const newIsLiked = !prev.isLiked;
    const newLikes = Math.max(0, prev.likes + (newIsLiked ? 1 : -1));

    // 乐观更新（item 即 _items 中的引用，渲染层按路径局部刷新）
    item.isLiked = newIsLiked;
    item.likes = newLikes;
    this.updateItemByPath(id, {
      isLiked: newIsLiked,
      likes: newLikes,
      formattedLikes: this.formatLikeCount(newLikes)
    });
    wx.vibrateShort({ type: 'light' });

    post(apiConfig.api.notes.like(id), {}, { showError: false })
      .then(res => {
        if (res.data && res.data.status === 'ok' && res.data.data) {
          const { isLiked, likes } = res.data.data;
          item.isLiked = isLiked;
          item.likes = likes;
          this.updateItemByPath(id, {
            isLiked,
            likes,
            formattedLikes: this.formatLikeCount(likes)
          });
        }
      })
      .catch(err => {
        if (err && err.statusCode === 401) {
          this.confirmLogin('登录状态已失效，请重新登录');
        }
        item.isLiked = prev.isLiked;
        item.likes = prev.likes;
        this.updateItemByPath(id, {
          isLiked: prev.isLiked,
          likes: prev.likes,
          formattedLikes: this.formatLikeCount(prev.likes)
        });
      });
  },

  onContentTap(e) {
    const { id } = e.currentTarget.dataset;
    // 携带当前 feed 上下文：视频详情页切换视频时在同一范围内取播放列表
    const ctx = encodeURIComponent(this.getCurrentTabKey());
    wx.navigateTo({
      url: `/pages/content-detail/index?id=${id}&from=feed&ctx=${ctx}`
    });
  },

  // ==================== 发布入口 ====================

  onPublishTap() {
    if (!isLoggedIn()) {
      this.confirmLogin('发布笔记前请先登录');
      return;
    }
    wx.navigateTo({ url: '/pages/publish/publish' });
  },

  onCloseBubble() {
    this.setData({ bubbleClosed: true });
  },

  // ==================== 顶部 ====================

  onLocationTap() {
    wx.showToast({ title: '更多城市即将开通', icon: 'none' });
  },

  onSearchBoxTap() {
    wx.navigateTo({ url: '/pages/search/search' });
  },

  onAvatarTap() {
    wx.switchTab({ url: '/pages/profile/profile' });
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  // 未登录统一引导
  confirmLogin(message) {
    wx.showModal({
      title: '提示',
      content: message,
      confirmText: '去登录',
      cancelText: '暂不',
      success: (res) => {
        if (res.confirm) {
          wx.navigateTo({ url: '/pages/login/login' });
        }
      }
    });
  },

  // ==================== 下拉刷新 ====================

  async onRefresh() {
    if (this.data.refreshing) return;
    const startTime = Date.now();

    this.setData({ refreshing: true });

    try {
      await Promise.all([
        this.loadFeed(true),
        this.loadCharityTasks()
      ]);

      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, REFRESH_MIN_DURATION - elapsed);
      if (remaining > 0) {
        await new Promise(resolve => setTimeout(resolve, remaining));
      }

      this.setData({ refreshing: false, lastRefreshTime: Date.now() });
      wx.vibrateShort({ type: 'light' });
    } catch (error) {
      console.error('刷新失败:', error);
      this.setData({ refreshing: false });
      this.showErrorToast('刷新失败，请稍后重试');
    }
  },

  onRefreshRestore() {
    this.setData({ refreshing: false });
  },

  onRefreshAbort() {
    this.setData({ refreshing: false });
  },

  // ==================== 加载更多 ====================

  onLoadMore() {
    if (this.data.loadMoreLoading || this.data.feedLoading || !this.data.hasMore) return;
    if (!this._items || this._items.length === 0) return;

    this.setData({ loadMoreLoading: true });
    this.loadFeed(false).finally(() => {
      this.setData({ loadMoreLoading: false });
    });
  },

  // ==================== 公益任务 ====================

  async loadCharityTasks() {
    if (this._loadingCharityTasks) return;
    this._loadingCharityTasks = true;

    this.setData({ charityLoading: true });
    try {
      const res = await cachedGet(apiConfig.api.charity.list, {}, 5 * 60 * 1000);
      if (res.data && res.data.status === 'ok') {
        const tasks = res.data.data || [];
        this.setData({ charityTasks: tasks, charityLoading: false });
        wx.setStorageSync('charityTasks', tasks);
      } else {
        this.setData({ charityLoading: false });
        this.loadCachedCharityTasks();
      }
    } catch (err) {
      console.error('加载公益任务失败:', err);
      this.setData({ charityLoading: false });
      this.loadCachedCharityTasks();
    } finally {
      this._loadingCharityTasks = false;
    }
  },

  loadCachedCharityTasks() {
    const cached = wx.getStorageSync('charityTasks');
    if (Array.isArray(cached) && cached.length > 0) {
      this.setData({ charityTasks: cached });
    }
  },

  onCharitySwiperChange(e) {
    this.setData({ charityIndex: e.detail.current });
  },

  onCharityTaskTap() {
    wx.navigateTo({ url: '/pages/charity-tasks/index/index' });
  },

  onViewAllCharityTasks() {
    wx.navigateTo({ url: '/pages/charity-tasks/index/index' });
  },

  // ==================== 错误提示 ====================

  showErrorToast(message) {
    this.setData({ showError: true, errorMessage: message });
    setTimeout(() => {
      this.setData({ showError: false });
    }, ERROR_DISPLAY_DURATION);
  }
});
