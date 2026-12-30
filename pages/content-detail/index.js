// pages/content-detail/index.js
// 笔记详情页 - 小红书风格（数据源：后端 /api/notes）
const { get, post } = require('../../utils/request.js');
const { resolveImageUrl, resolveImageList } = require('../../utils/image.js');
const { isLoggedIn } = require('../../utils/auth.js');
const apiConfig = require('../../config/api.js');

// 头像兜底图（后端可能返回空 avatar）
const DEFAULT_AVATAR = 'https://placeholder.pics/svg/100x100/DEDEDE/555555/用户头像';

// ==================== 手势与播放常量 ====================
const STAGE_TAP_MAX_DIST = 10;       // px：轻点判定最大位移
const STAGE_TAP_MAX_DURATION = 350;  // ms：轻点判定最大时长
const SWIPE_MIN_DISTANCE = 60;       // px：滑切视频的最小垂直位移
const SWIPE_DIRECTION_RATIO = 1.5;  // 垂直分量需显著大于水平分量，避免误触
const DRAWER_CLOSE_SWIPE = 50;       // px：评论抽屉下拉关闭阈值
const POS_STORAGE_KEY = 'videoPositions'; // 播放位置记忆表 { [noteId]: 秒 }
const POS_MAX_ENTRIES = 100;         // 位置表上限，防存储无限膨胀
const POS_RESUME_MIN = 3;            // 小于3秒不记忆/不恢复

Page({
  data: {
    contentId: null,
    content: null,
    comments: [],
    currentImageIndex: 0,
    previewImageIndex: 0,
    showImagePreview: false,
    commentInput: '',
    isPageReady: false,
    inputBarFocus: false,
    inputBarHeight: 0,
    scrollTop: 0,
    isFollowed: false,
    sendBtnActive: false,

    // 视频沉浸模式
    isVideoMode: false,
    videoAutoplay: false,   // 首次进入不自动播（点击即播）；切换视频后为 true
    videoInitialTime: 0,    // 恢复上次播放位置
    isPlaying: false,
    videoBuffering: false,
    videoSwitching: false,  // 切换遮罩（防止切换期误触）
    bufferPercent: 0,       // 切换/缓冲时已缓冲百分比（进度条展示）
    videoSeq: 0,            // 当前是第几个视频（1-based）
    videoTotal: 0,
    drawerOpen: false       // 评论抽屉展开态
  },

  onLoad(options) {
    if (options && options.id) {
      const id = parseInt(options.id);
      // feed 上下文（follow / discover / channel:xxx）：视频切换时在同一范围内取播放列表
      this._feedCtx = options.ctx ? decodeURIComponent(options.ctx) : '';
      this.setData({ contentId: id });
      this.loadContent(id);
      this.loadComments(id);
    } else {
      this.handleContentNotFound();
    }
  },

  /**
   * 从后端加载笔记详情（游客可读；带 token 时附带 isLiked/isFollowed）
   */
  async loadContent(contentId) {
    try {
      const res = await get(apiConfig.api.notes.detail(contentId));
      if (res.data && res.data.status === 'ok' && res.data.data) {
        const content = this.formatContent(res.data.data);
        this.setData({ isFollowed: !!content.isFollowed });
        this.formatContentDisplayNumbers(content);
        this.setData({ content, isPageReady: true });

        // 视频类型进入沉浸模式：恢复播放位置 + 拉取切换播放列表
        if (content.type === 'video') {
          this.setData({ isVideoMode: true });
          this.initVideoMeta(content);
          this.ensureVideoPlaylist();
        } else {
          this.setData({ isVideoMode: false });
        }
      } else {
        this.handleContentNotFound();
      }
    } catch (error) {
      console.error('加载内容失败:', error);
      this.handleContentNotFound();
    }
  },

  /**
   * 后端行 → 页面渲染结构（字段与 WXML 绑定保持一致）
   */
  formatContent(raw) {
    return {
      id: raw.id,
      type: raw.type,
      title: raw.title,
      description: raw.description || '',
      images: resolveImageList(raw.images),
      videoUrl: resolveImageUrl(raw.videoUrl),
      videoCover: resolveImageUrl(raw.videoCover),
      videoDuration: raw.videoDuration || 0,
      tags: raw.tags || [],
      location: raw.location || '',
      topic: raw.topic || '',
      likes: raw.likes || 0,
      comments: raw.comments || 0,
      collects: raw.collects || 0,
      isLiked: !!raw.isLiked,
      isCollected: false,
      isSelf: !!raw.isSelf,
      postTime: raw.postTime || '刚刚',
      user: {
        id: raw.user ? raw.user.id : 0,
        username: (raw.user && raw.user.username) || '旅友',
        avatar: resolveImageUrl((raw.user && raw.user.avatar) || DEFAULT_AVATAR)
      }
    };
  },

  /**
   * 加载评论列表（公开接口）
   */
  async loadComments(contentId) {
    try {
      const res = await get(apiConfig.api.notes.comments(contentId));
      if (res.data && res.data.status === 'ok') {
        const comments = (res.data.data || []).map(c => ({
          id: c.id,
          content: c.content,
          time: c.time || '刚刚',
          likes: 0,
          isLiked: false,
          user: {
            id: c.user ? c.user.id : 0,
            username: (c.user && c.user.username) || '旅友',
            avatar: resolveImageUrl((c.user && c.user.avatar) || DEFAULT_AVATAR)
          }
        }));
        this.setData({ comments });
      }
    } catch (error) {
      console.error('加载评论失败:', error);
      // 评论加载失败不阻塞正文展示
    }
  },

  /**
   * 内容不存在时的处理
   */
  handleContentNotFound() {
    this.setData({
      content: null,
      isPageReady: true
    });
  },

  // ==================== 互动操作 ====================

  /**
   * 点赞切换（后端持久化 + 乐观更新）
   */
  onLike() {
    const content = this.data.content;
    if (!content) return;

    if (!isLoggedIn()) {
      this.confirmLogin('登录后才能点赞哦');
      return;
    }

    const prev = { isLiked: content.isLiked, likes: content.likes };
    const newIsLiked = !prev.isLiked;
    const newLikes = Math.max(0, prev.likes + (newIsLiked ? 1 : -1));

    this.applyLikeState(newIsLiked, newLikes);
    wx.vibrateShort({ type: 'light' });

    post(apiConfig.api.notes.like(content.id), {}, { showError: false })
      .then(res => {
        if (res.data && res.data.status === 'ok' && res.data.data) {
          const { isLiked, likes } = res.data.data;
          this.applyLikeState(isLiked, likes);
        }
      })
      .catch(err => {
        if (err && err.statusCode === 401) {
          this.confirmLogin('登录状态已失效，请重新登录');
        }
        this.applyLikeState(prev.isLiked, prev.likes);
      });
  },

  applyLikeState(isLiked, likes) {
    const content = { ...this.data.content, isLiked, likes };
    this.formatContentDisplayNumbers(content);
    this.setData({ content });
  },

  /**
   * 收藏切换（本地视觉状态）
   */
  onCollect() {
    const content = this.data.content;
    if (!content) return;

    const newIsCollected = !content.isCollected;
    const updated = {
      ...content,
      isCollected: newIsCollected,
      collects: newIsCollected ? content.collects + 1 : content.collects - 1
    };
    this.formatContentDisplayNumbers(updated);
    this.setData({ content: updated });

    wx.vibrateShort({ type: 'light' });
    wx.showToast({ title: newIsCollected ? '已收藏' : '已取消收藏', icon: 'none', duration: 800 });
  },

  /**
   * 聚焦评论区（视频模式：展开评论抽屉；图文模式：聚焦底部输入框）
   */
  onComment() {
    if (this.data.isVideoMode) {
      this.openCommentDrawer();
      return;
    }
    this.setData({ inputBarFocus: true });
  },

  /**
   * 分享操作
   */
  onShare() {
    wx.showActionSheet({
      itemList: ['微信好友', '朋友圈', '复制链接', '举报'],
      success(res) {
        if (res.tapIndex === 2) {
          wx.setClipboardData({
            data: '分享链接',
            success() {
              wx.showToast({ title: '链接已复制', icon: 'none' });
            }
          });
        } else if (res.tapIndex === 3) {
          wx.showToast({ title: '举报已提交', icon: 'none' });
        }
      }
    });
  },

  /**
   * 关注/取消关注作者（后端持久化）
   */
  onFollow(e) {
    const { id } = e.currentTarget.dataset;
    if (!id) return;

    if (!isLoggedIn()) {
      this.confirmLogin('登录后才能关注作者哦');
      return;
    }

    const prevFollowed = this.data.isFollowed;
    const newFollowed = !prevFollowed;
    this.setData({ isFollowed: newFollowed });

    post(apiConfig.api.notes.follow(id), {}, { showError: false })
      .then(res => {
        if (res.data && res.data.status === 'ok' && res.data.data) {
          this.setData({ isFollowed: !!res.data.data.isFollowed });
          if (res.data.data.isFollowed) {
            wx.showToast({ title: '已关注', icon: 'none', duration: 800 });
          }
        } else {
          this.setData({ isFollowed: prevFollowed });
        }
      })
      .catch(err => {
        this.setData({ isFollowed: prevFollowed });
        if (err && err.statusCode === 401) {
          this.confirmLogin('登录状态已失效，请重新登录');
        }
      });

    wx.vibrateShort({ type: 'light' });
  },

  // ==================== 评论功能 ====================

  onCommentInput(e) {
    const value = e.detail.value;
    this.setData({
      commentInput: value,
      sendBtnActive: value && value.trim().length > 0
    });
  },

  /**
   * 发送评论（后端持久化 + 本地置顶）
   */
  onSendComment() {
    const { commentInput, content, comments } = this.data;

    if (!commentInput.trim()) {
      wx.showToast({ title: '请输入评论内容', icon: 'none' });
      return;
    }
    if (!isLoggedIn()) {
      this.confirmLogin('登录后才能评论哦');
      return;
    }

    const text = commentInput.trim();
    post(apiConfig.api.notes.addComment(content.id), { content: text }, { showError: false })
      .then(res => {
        if (res.data && res.data.status === 'ok' && res.data.data) {
          const d = res.data.data;
          const newComment = {
            id: d.id,
            content: d.content,
            time: '刚刚',
            likes: 0,
            isLiked: false,
            user: {
              id: d.user.id,
              username: d.user.username,
              avatar: resolveImageUrl(d.user.avatar || DEFAULT_AVATAR)
            }
          };
          const updatedContent = { ...content, comments: d.totalComments || content.comments + 1 };
          this.formatContentDisplayNumbers(updatedContent);
          this.setData({
            comments: [newComment, ...comments],
            commentInput: '',
            inputBarFocus: false,
            sendBtnActive: false,
            content: updatedContent
          });
          wx.showToast({ title: '评论成功', icon: 'success', duration: 1000 });
          wx.vibrateShort();
        } else {
          wx.showToast({ title: (res.data && res.data.message) || '评论失败', icon: 'none' });
        }
      })
      .catch(err => {
        if (err && err.statusCode === 401) {
          this.confirmLogin('登录状态已失效，请重新登录');
        } else {
          wx.showToast({ title: (err && err.message) || '评论失败', icon: 'none' });
        }
      });
  },

  /**
   * 评论点赞（本地视觉状态）
   */
  onCommentLike(e) {
    const { id } = e.currentTarget.dataset;
    const { comments } = this.data;

    const updatedComments = comments.map(comment => {
      if (comment.id === id) {
        const newIsLiked = !comment.isLiked;
        return {
          ...comment,
          isLiked: newIsLiked,
          likes: newIsLiked ? comment.likes + 1 : comment.likes - 1
        };
      }
      return comment;
    });

    this.setData({ comments: updatedComments });
    wx.vibrateShort({ type: 'light' });
  },

  /**
   * 回复评论（填充 @昵称，一并发送）
   */
  onReply(e) {
    const { id } = e.currentTarget.dataset;
    const { comments } = this.data;
    const comment = comments.find(c => c.id === id);
    const replyTo = comment ? comment.user.username : '用户';

    this.setData({
      commentInput: `回复 @${replyTo}：`,
      inputBarFocus: true
    });
  },

  // ==================== 未登录引导 ====================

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

  // ==================== 页面导航 ====================

  /**
   * 格式化大数值为简写显示（如 1.5k、2.3k）
   * WXML 模板不支持方法调用，所以在 JS 层预处理
   */
  formatContentDisplayNumbers(content) {
    if (!content) return;
    content.likesDisplay = this.formatNumberDisplay(content.likes);
    content.commentsDisplay = this.formatNumberDisplay(content.comments);
    content.collectsDisplay = this.formatNumberDisplay(content.collects);
  },

  formatNumberDisplay(num) {
    if (num == null || num === undefined) return '0';
    if (num > 999) {
      return (num / 1000).toFixed(1) + 'k';
    }
    return String(num);
  },

  goBack() {
    wx.navigateBack({
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' });
      }
    });
  },

  /**
   * 监听内容区域滚动，用于顶部导航栏阴影控制
   */
  onContentScroll(e) {
    const isScrolled = e.detail.scrollTop > 20;
    if (this._headerScrolled === isScrolled) return;
    this._headerScrolled = isScrolled;
    this.setData({ scrollTop: isScrolled ? 21 : 0 });
  },

  // ==================== 视频沉浸模式 ====================

  // 空操作：WXML 中用于 catchtouchmove 阻断滚动穿透（视频舞台/抽屉遮罩/抽屉头部）
  noop() {},

  /**
   * 首次进入视频详情：恢复上次播放位置（切换场景在 playVideoAt 中已提前设置）
   */
  initVideoMeta(content) {
    if (this.data.videoAutoplay) return; // 切换场景在 playVideoAt 中已设置
    const initialTime = this.getSavedPosition(content.id, content.videoDuration);
    this._needSeekCheck = initialTime > POS_RESUME_MIN; // initial-time 兜底校正标记
    this.setData({ videoInitialTime: initialTime });
  },

  /**
   * 拉取切换播放列表：与来源 feed 同范围（关注流/频道/全站）内的视频笔记
   */
  async ensureVideoPlaylist() {
    if (this._videoPlaylist) return; // 仅加载一次
    const params = { type: 'video', pageSize: 30 };
    if (this._feedCtx === 'follow') {
      params.scope = 'follow';
    } else if (this._feedCtx && this._feedCtx.indexOf('channel:') === 0) {
      params.channel = this._feedCtx.slice(8);
    }
    try {
      const res = await get(apiConfig.api.notes.feed, params);
      if (res.data && res.data.status === 'ok') {
        const list = (res.data.data.list || []).map(n => ({ id: n.id, videoDuration: n.videoDuration || 0 }));
        this._videoPlaylist = list;
        const idx = list.findIndex(n => n.id === this.data.contentId);
        this._videoIndex = idx;
        this.setData({ videoSeq: idx >= 0 ? idx + 1 : 0, videoTotal: list.length });
      }
    } catch (e) {
      // 播放列表失败不阻塞单视频播放，仅无法左右切换
      console.error('加载视频播放列表失败:', e);
    }
  },

  /**
   * videoContext 全局唯一，避免重复创建
   */
  getVideoContext() {
    if (!this._videoCtx) {
      this._videoCtx = wx.createVideoContext('mainVideo', this);
    }
    return this._videoCtx;
  },

  /**
   * 视频区手势：轻点 → 立即播放/暂停；上滑 → 下一个；下拉 → 上一个
   */
  onStageTouchStart(e) {
    const t = e.touches[0];
    this._stageTouch = { startX: t.clientX, startY: t.clientY, time: Date.now() };
  },

  onStageTouchEnd(e) {
    const s = this._stageTouch;
    this._stageTouch = null;
    if (!s || !this.data.isVideoMode || this.data.videoSwitching) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.startX;
    const dy = t.clientY - s.startY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const duration = Date.now() - s.time;

    // 轻点：立即切换播放/暂停，无中间确认
    if (dist < STAGE_TAP_MAX_DIST && duration < STAGE_TAP_MAX_DURATION) {
      this.togglePlay();
      return;
    }

    // 纵向滑动切换视频：垂直分量占主导才触发，避免与斜向误触混淆
    if (Math.abs(dy) >= SWIPE_MIN_DISTANCE && Math.abs(dy) > Math.abs(dx) * SWIPE_DIRECTION_RATIO) {
      this.switchVideo(dy < 0 ? 1 : -1);
    }
  },

  /**
   * 点击立即播放/暂停
   */
  togglePlay() {
    if (!this.data.content || !this.data.content.videoUrl) return;
    const ctx = this.getVideoContext();
    if (!ctx) return;
    if (this.data.isPlaying) {
      ctx.pause();
    } else {
      ctx.play();
    }
    wx.vibrateShort({ type: 'light' });
  },

  /**
   * 切换到上/下一个视频：先停掉当前视频并记忆位置，新视频自动播放
   */
  switchVideo(step) {
    if (this._switching) return; // 上一次切换未完成，忽略连滑
    const list = this._videoPlaylist;
    if (!list || list.length === 0) {
      wx.showToast({ title: '暂无可切换的视频', icon: 'none' });
      return;
    }
    const cur = this._videoIndex; // 当前笔记不在列表内时视为 -1
    const next = (cur < 0 ? -1 : cur) + step;
    if (next < 0) {
      wx.showToast({ title: '已经是第一个视频啦', icon: 'none' });
      return;
    }
    if (next >= list.length) {
      wx.showToast({ title: '没有更多视频了', icon: 'none' });
      return;
    }
    this.playVideoAt(next);
  },

  /**
   * 播放指定视频（切换核心）：
   * 1) 停止当前视频并保存其播放位置
   * 2) 新视频恢复上次位置并自动播放（videoAutoplay + src 变更触发重载）
   */
  playVideoAt(idx) {
    const item = this._videoPlaylist[idx];
    this._switching = true;

    // 停掉当前视频，避免两个播放状态冲突
    this.saveVideoPosition();
    const vctx = this.getVideoContext();
    if (vctx) vctx.pause();

    this._videoIndex = idx;
    this._lastVideoTime = 0;

    // 先设好新视频的初始位置与自动播放标记，再换内容（同一渲染批次内 src/autoplay/initial-time 同步生效）
    const initialTime = this.getSavedPosition(item.id, item.videoDuration);
    this._needSeekCheck = initialTime > POS_RESUME_MIN;
    this._lastBufPct = 0;
    this.setData({
      isPlaying: false,
      videoBuffering: true,
      videoSwitching: true,
      videoAutoplay: true,
      videoInitialTime: initialTime,
      bufferPercent: 0,
      videoSeq: idx + 1,
      drawerOpen: false, // 切换后新视频评论区收起
      contentId: item.id
    });
    wx.vibrateShort({ type: 'light' });

    this.loadContent(item.id)
      .then(() => {
        // autoplay 标记个别机型不生效时兜底；重复调用 play 无副作用
        this.getVideoContext().play();
        this._switching = false;
      })
      .catch(() => { this._switching = false; });
    this.loadComments(item.id);
  },

  // ==================== 视频播放事件 ====================

  onVideoPlay() {
    this.setData({ isPlaying: true });
  },

  onVideoPause() {
    // 主动暂停即记忆当前位置（再次进入从该处继续）
    this.saveVideoPosition();
    this.setData({ isPlaying: false });
  },

  onVideoEnded() {
    // 看完清除位置记忆，下次从头播放
    if (this.data.content) this.clearVideoPosition(this.data.content.id);
    this.setData({ isPlaying: false });
  },

  onVideoWaiting() {
    this.setData({ videoBuffering: true });
  },

  onVideoPlaying() {
    this.setData({ videoBuffering: false, videoSwitching: false, bufferPercent: 0 });
  },

  onVideoError() {
    this.setData({ videoBuffering: false, videoSwitching: false, isPlaying: false, bufferPercent: 0 });
    wx.showToast({ title: '视频加载失败，请稍后重试', icon: 'none' });
  },

  /**
   * 缓冲进度（仅在切换/缓冲展示期间更新，节流 ≥3%，避免频繁 setData）
   */
  onVideoProgress(e) {
    if (!this.data.videoSwitching && !this.data.videoBuffering) return;
    const b = (e.detail && e.detail.buffered) || 0;
    // buffered 兼容 0-1 小数与 0-100 两种返回口径
    const pct = Math.max(0, Math.min(100, Math.round(b > 1 ? b : b * 100)));
    if (Math.abs(pct - (this._lastBufPct || 0)) >= 3) {
      this._lastBufPct = pct;
      this.setData({ bufferPercent: pct });
    }
  },

  onVideoTimeUpdate(e) {
    const t = e.detail.currentTime || 0;
    this._lastVideoTime = t;
    // initial-time 兜底：个别基础库 src 更新后 initial-time 不生效，首次 tick 手动校正
    if (this._needSeekCheck) {
      this._needSeekCheck = false;
      const want = this.data.videoInitialTime;
      const dur = e.detail.duration || 0;
      if (want > POS_RESUME_MIN && t < want - POS_RESUME_MIN && (!dur || want < dur - 5)) {
        this.getVideoContext().seek(want);
      }
    }
  },

  // ==================== 播放位置记忆 ====================

  /**
   * 读取记忆的播放位置：过短不恢复，接近片尾（剩5秒内）从头播放
   */
  getSavedPosition(noteId, duration) {
    try {
      const map = wx.getStorageSync(POS_STORAGE_KEY) || {};
      const pos = map[noteId] || 0;
      if (pos < POS_RESUME_MIN) return 0;
      if (duration && pos > duration - 5) return 0;
      return pos;
    } catch (e) {
      return 0;
    }
  },

  /**
   * 保存当前视频播放位置（暂停/切换/离开页面时调用）
   */
  saveVideoPosition() {
    const { content } = this.data;
    if (!content || !this._lastVideoTime || this._lastVideoTime < POS_RESUME_MIN) return;
    try {
      const map = wx.getStorageSync(POS_STORAGE_KEY) || {};
      map[content.id] = this._lastVideoTime;
      // 控制存储体积：超上限丢最早一条
      const keys = Object.keys(map);
      if (keys.length > POS_MAX_ENTRIES) delete map[keys[0]];
      wx.setStorageSync(POS_STORAGE_KEY, map);
    } catch (e) {
      // 存储失败不影响播放
    }
  },

  clearVideoPosition(noteId) {
    try {
      const map = wx.getStorageSync(POS_STORAGE_KEY) || {};
      if (map[noteId] !== undefined) {
        delete map[noteId];
        wx.setStorageSync(POS_STORAGE_KEY, map);
      }
    } catch (e) {}
  },

  // ==================== 评论抽屉（视频模式） ====================

  openCommentDrawer() {
    if (this.data.drawerOpen) return;
    this.setData({ drawerOpen: true, inputBarFocus: false });
    wx.vibrateShort({ type: 'light' });
  },

  closeCommentDrawer() {
    this.setData({ drawerOpen: false, inputBarFocus: false });
  },

  /**
   * 笔记内容区上滑手势：展开完整评论区（滚动到顶部时才响应，避免与正文滚动冲突）
   */
  onNoteTouchStart(e) {
    const t = e.touches[0];
    this._noteTouch = { startX: t.clientX, startY: t.clientY };
  },

  onNoteTouchEnd(e) {
    const s = this._noteTouch;
    this._noteTouch = null;
    if (!s || this.data.drawerOpen || !this.data.isVideoMode) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.startX;
    const dy = t.clientY - s.startY;
    if (dy < -SWIPE_MIN_DISTANCE && Math.abs(dy) > Math.abs(dx) * SWIPE_DIRECTION_RATIO && (this._noteScrollTop || 0) < 5) {
      this.openCommentDrawer();
    }
  },

  onNoteScroll(e) {
    this._noteScrollTop = e.detail.scrollTop || 0;
  },

  /**
   * 抽屉顶部下拉手势：关闭评论区
   */
  onDrawerTouchStart(e) {
    const t = e.touches[0];
    this._drawerTouch = { y: t.clientY };
  },

  onDrawerTouchEnd(e) {
    const s = this._drawerTouch;
    this._drawerTouch = null;
    if (!s) return;
    const t = e.changedTouches[0];
    if (t.clientY - s.y > DRAWER_CLOSE_SWIPE) {
      this.closeCommentDrawer();
    }
  },

  // ==================== 生命周期：位置记忆与资源释放 ====================

  onHide() {
    if (!this.data.isVideoMode) return;
    this.saveVideoPosition();
    const vctx = this.getVideoContext();
    if (vctx) vctx.pause();
  },

  onUnload() {
    if (!this.data.isVideoMode) return;
    this.saveVideoPosition();
    const vctx = this.getVideoContext();
    if (vctx) {
      try { vctx.stop(); } catch (e) {}
    }
  },

  // ==================== 图片操作 ====================

  onImageChange(e) {
    this.setData({ currentImageIndex: e.detail.current });
  },

  /**
   * 预览单张图片（使用微信原生预览）
   */
  previewImage(e) {
    const { index } = e.currentTarget.dataset;
    const { content } = this.data;
    if (!content || !content.images) return;

    wx.previewImage({
      current: content.images[index],
      urls: content.images
    });
  },

  // ==================== 分享配置 ====================

  onShareAppMessage() {
    const { content } = this.data;
    return {
      title: content?.title || '分享内容',
      path: `/pages/content-detail/index?id=${content?.id}`,
      imageUrl: content?.images?.[0] || content?.videoCover || ''
    };
  },

  onShareTimeline() {
    const { content } = this.data;
    return {
      title: content?.title || '分享内容',
      query: `id=${content?.id}`,
      imageUrl: content?.images?.[0] || content?.videoCover || ''
    };
  }
});
