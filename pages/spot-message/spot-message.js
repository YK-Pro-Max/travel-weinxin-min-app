// pages/spot-message/spot-message.js
// 景点扫码留言 - 朋友圈风格留言墙
// 入口：行程页扫码（code=qr_token）或小程序码 scene 进入
// 规则：留言数据保存一周后刷新；可点赞/评论他人留言；每周点赞最多者奖励 10 积分

const { get, post, delete: del, getWorkingBaseURL } = require('../../utils/request');
const { isLoggedIn } = require('../../utils/auth');
const { decodeEntities } = require('../../utils/image');

const DEFAULT_AVATAR = '';

Page({
  data: {
    spot: null,
    ranking: null,          // 本周点赞王 { nickname, like_count }
    posts: [],
    page: 1,
    pageSize: 10,
    hasMore: true,
    loading: false,
    loadingText: '加载中...',

    // 发布面板
    showPublisher: false,
    publishContent: '',
    publishImages: [],
    publishing: false,

    // 评论
    activePostId: null,
    commentFocus: false,
    commentValue: '',
    sendingComment: false,

    myUserId: null
  },

  async onLoad(options) {
    const app = getApp();
    const userInfo = wx.getStorageSync('userInfo');
    this.setData({
      myUserId: (app.globalData && app.globalData.userInfo && app.globalData.userInfo.id) ||
        (userInfo && userInfo.id) || null
    });

    // 支持三种进入方式：code（扫码结果 qr_token）、scene（小程序码 scene）、code 中带完整前缀
    let code = options.code || '';
    if (options.scene) {
      code = decodeURIComponent(options.scene);
    }
    code = String(code).replace(/^wecheat:spot:/, '').trim();

    if (!code) {
      wx.showToast({ title: '缺少景点二维码信息', icon: 'none' });
      setTimeout(() => wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/ask/ask' }) }), 1500);
      return;
    }

    // 解析后端地址，用于把相对路径的图片/头像拼成完整 URL
    this.imageBase = '';
    try {
      this.imageBase = await getWorkingBaseURL();
    } catch (e) {
      // 解析失败保持空，图片按相对路径原样渲染
    }

    this.spotCode = code;
    this.loadSpot();
  },

  // ==================== 数据加载 ====================

  async loadSpot() {
    try {
      const res = await get(`/spots/code/${this.spotCode}`);
      if (res.data && res.data.status === 'ok') {
        this.setData({ spot: res.data.data });
        this.loadPosts(true);
        this.loadRanking();
      } else {
        throw new Error(res.data.message || '景点不存在');
      }
    } catch (error) {
      wx.showToast({ title: error.message || '景点不存在或二维码已失效', icon: 'none' });
      setTimeout(() => wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/ask/ask' }) }), 1800);
    }
  },

  async loadPosts(reset = false) {
    if (this.data.loading) return;
    const page = reset ? 1 : this.data.page;
    if (!reset && !this.data.hasMore) return;

    this.setData({ loading: true, loadingText: reset ? '加载中...' : '加载更多...' });
    try {
      const res = await get(`/spots/${this.data.spot.id}/posts`, {
        page,
        pageSize: this.data.pageSize
      });
      const data = (res.data && res.data.data) || {};
      const list = (data.list || []).map(this.decoratePost.bind(this));
      this.setData({
        posts: reset ? list : this.data.posts.concat(list),
        page,
        hasMore: !!data.has_more,
        loadingText: data.has_more ? '上拉加载更多' : (list.length === 0 && reset ? '还没有留言，快来抢沙发～' : '— 没有更多了 —')
      });
    } catch (error) {
      console.error('[SpotMessage] 加载留言失败:', error);
      this.setData({ loadingText: '加载失败，下拉重试' });
    } finally {
      this.setData({ loading: false });
    }
  },

  async loadRanking() {
    try {
      const res = await get(`/spots/${this.data.spot.id}/ranking`);
      const ranking = (res.data && res.data.data && res.data.data.ranking && res.data.data.ranking[0]) || null;
      this.setData({ ranking });
    } catch (e) {
      // 榜单为空或失败不阻塞主流程
    }
  },

  /**
   * 装饰单条留言：相对时间、图片/头像完整 URL、图片栅格模式
   */
  decoratePost(item) {
    const base = this.imageBase || '';
    return {
      ...item,
      avatar: resolveUrl(item.avatar, base),
      images: (item.images || []).map(img => resolveUrl(img, base)),
      timeText: formatTimeText(item.created_at),
      avatarText: (item.nickname || '游')[0],
      imageMode: (item.images && item.images.length === 1) ? 'single' : 'grid'
    };
  },

  onPullDownRefresh() {
    Promise.all([this.loadPosts(true), this.loadRanking()])
      .finally(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (this.data.hasMore && this.data.spot) {
      this.loadPosts(false);
    }
  },

  // ==================== 登录检查 ====================

  checkLogin() {
    if (isLoggedIn()) return true;
    wx.showModal({
      title: '需要登录',
      content: '登录后才能发布留言、点赞和评论',
      confirmText: '去登录',
      success: (res) => {
        if (res.confirm) {
          wx.navigateTo({ url: '/pages/login/login' });
        }
      }
    });
    return false;
  },

  // ==================== 点赞 ====================

  onLike(e) {
    if (!this.checkLogin()) return;
    const index = e.currentTarget.dataset.index;
    const postItem = this.data.posts[index];
    if (!postItem) return;

    // 乐观更新，失败回滚
    const liked = !postItem.liked;
    const likeCount = postItem.like_count + (liked ? 1 : -1);
    this.setData({
      [`posts[${index}].liked`]: liked,
      [`posts[${index}].like_count`]: likeCount
    });

    post(`/posts/${postItem.id}/like`).catch(() => {
      this.setData({
        [`posts[${index}].liked`]: postItem.liked,
        [`posts[${index}].like_count`]: postItem.like_count
      });
    });
  },

  // ==================== 评论 ====================

  onCommentTap(e) {
    if (!this.checkLogin()) return;
    const index = e.currentTarget.dataset.index;
    const postItem = this.data.posts[index];
    if (!postItem) return;
    this.setData({
      activePostId: postItem.id,
      activePostIndex: index,
      commentFocus: true
    });
  },

  onCommentInput(e) {
    this.setData({ commentValue: e.detail.value });
  },

  onCommentBlur() {
    // 输入框失焦且为空时收起评论栏
    if (!this.data.commentValue) {
      this.setData({ activePostId: null, commentFocus: false });
    }
  },

  onCancelComment() {
    this.setData({ activePostId: null, commentValue: '', commentFocus: false });
  },

  async sendComment() {
    const content = (this.data.commentValue || '').trim();
    if (!content || this.data.sendingComment || this.data.activePostId === null) return;

    this.setData({ sendingComment: true });
    try {
      const res = await post(`/posts/${this.data.activePostId}/comments`, { content });
      const comment = res.data && res.data.data;
      const index = this.data.activePostIndex;
      const postItem = this.data.posts[index];
      if (postItem && comment) {
        this.setData({
          [`posts[${index}].comment_count`]: comment.comment_count || postItem.comment_count + 1,
          [`posts[${index}].comments`]: postItem.comments.concat([comment]),
          commentValue: '',
          activePostId: null,
          commentFocus: false
        });
        wx.showToast({ title: '评论成功', icon: 'success' });
      }
    } catch (error) {
      console.error('[SpotMessage] 评论失败:', error);
    } finally {
      this.setData({ sendingComment: false });
    }
  },

  // ==================== 图片预览 / 删除 ====================

  onPreview(e) {
    const { index, imgIndex } = e.currentTarget.dataset;
    const postItem = this.data.posts[index];
    if (!postItem || !postItem.images.length) return;
    wx.previewImage({
      current: postItem.images[imgIndex],
      urls: postItem.images
    });
  },

  onDeletePost(e) {
    const index = e.currentTarget.dataset.index;
    const postItem = this.data.posts[index];
    if (!postItem || !postItem.is_owner) return;
    wx.showModal({
      title: '删除留言',
      content: '确定删除这条留言吗？',
      confirmColor: '#E53935',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await del(`/posts/${postItem.id}`);
          const posts = this.data.posts.slice();
          posts.splice(index, 1);
          this.setData({ posts });
          wx.showToast({ title: '已删除', icon: 'success' });
        } catch (error) {
          console.error('[SpotMessage] 删除失败:', error);
        }
      }
    });
  },

  // ==================== 发布留言 ====================

  onOpenPublisher() {
    if (!this.checkLogin()) return;
    this.setData({ showPublisher: true });
  },

  onClosePublisher() {
    if (this.data.publishing) return;
    this.setData({ showPublisher: false });
  },

  onPublishInput(e) {
    this.setData({ publishContent: e.detail.value });
  },

  onPublishContentBlur(e) {
    // 兼容键盘弹起：textarea 失焦时同步内容
    if (e && e.detail && e.detail.value !== undefined) {
      this.setData({ publishContent: e.detail.value });
    }
  },

  onChooseImage() {
    const remain = 9 - this.data.publishImages.length;
    if (remain <= 0) {
      wx.showToast({ title: '最多上传 9 张图片', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const paths = (res.tempFiles || []).map(f => f.tempFilePath);
        this.setData({ publishImages: this.data.publishImages.concat(paths).slice(0, 9) });
      }
    });
  },

  onRemoveImage(e) {
    const index = e.currentTarget.dataset.index;
    const images = this.data.publishImages.slice();
    images.splice(index, 1);
    this.setData({ publishImages: images });
  },

  /**
   * 上传单张图片（走统一 /upload/images 接口）
   */
  uploadOneImage(tempFilePath) {
    return new Promise(async (resolve, reject) => {
      try {
        const base = await getWorkingBaseURL();
        wx.uploadFile({
          url: `${base}/upload/images`,
          filePath: tempFilePath,
          name: 'images',
          header: { Authorization: `Bearer ${wx.getStorageSync('token')}` },
          success: (res) => {
            let data = null;
            try {
              data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
            } catch (e) {
              return reject(new Error(`服务器返回数据为空 (HTTP ${res.statusCode})`));
            }
            if (res.statusCode >= 200 && res.statusCode < 300 && data && data.status === 'ok' && data.data.urls.length) {
              resolve(data.data.urls[0]);
            } else {
              reject(new Error((data && data.message) || `上传失败 (HTTP ${res.statusCode})`));
            }
          },
          fail: (err) => reject(new Error(err.errMsg || '上传失败'))
        });
      } catch (e) {
        reject(e);
      }
    });
  },

  async onPublish() {
    if (this.data.publishing) return;
    const content = (this.data.publishContent || '').trim();
    const images = this.data.publishImages;
    if (!content && images.length === 0) {
      wx.showToast({ title: '写点什么或选张照片吧', icon: 'none' });
      return;
    }

    this.setData({ publishing: true });
    wx.showLoading({ title: '发布中...', mask: true });
    try {
      // 依次上传图片
      const urls = [];
      for (const path of images) {
        urls.push(await this.uploadOneImage(path));
      }
      const res = await post(`/spots/${this.data.spot.id}/posts`, { content, images: urls });
      if (res.data && res.data.status === 'ok') {
        wx.hideLoading();
        // hideLoading 与 showToast 连用会触发开发者工具模拟器崩溃重启（冷启动回首页），延迟避开
        setTimeout(() => wx.showToast({ title: '发布成功', icon: 'success' }), 250);
        this.setData({
          showPublisher: false,
          publishContent: '',
          publishImages: []
        });
        this.loadPosts(true);
        this.loadSpot();
      } else {
        throw new Error((res.data && res.data.message) || '发布失败');
      }
    } catch (error) {
      wx.hideLoading();
      console.error('[SpotMessage] 发布失败:', error);
      setTimeout(() => wx.showToast({ title: error.message || '发布失败，请重试', icon: 'none' }), 250);
    } finally {
      this.setData({ publishing: false });
    }
  },

  noop() {},

  onShareAppMessage() {
    const spot = this.data.spot || {};
    return {
      title: `我在${spot.name}留下了旅行心情，快来围观`,
      path: `/pages/spot-message/spot-message?code=${this.spotCode}`
    };
  }
});

/**
 * 相对时间格式化（朋友圈风格）
 */
function formatTimeText(dateStr) {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const diff = Date.now() - d.getTime();
  const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  if (diff < MIN) return '刚刚';
  if (diff < HOUR) return `${Math.floor(diff / MIN)}分钟前`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}小时前`;
  if (diff < 2 * DAY) return '昨天';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/**
 * 把后端返回的相对路径（/uploads/...）拼成完整 URL；
 * 已是完整 URL 或本地临时路径的保持原样
 */
function resolveUrl(url, base) {
  if (!url) return '';
  // 兼容后端 XSS 转义后的历史数据（&#x2F; 等实体）
  url = decodeEntities(url);
  if (/^https?:\/\//.test(url) || url.startsWith('wxfile://') || url.startsWith('http://tmp')) {
    return url;
  }
  return base ? base + url : url;
}
