// pages/publish/publish.js
// 发笔记（对标携程发笔记）：图文/视频上传 + 地点 + 拍摄时间 + 内容声明 + 推荐话题 + 发布送积分
const { post, cachedGet } = require('../../utils/request.js');
const { isLoggedIn } = require('../../utils/auth.js');
const apiConfig = require('../../config/api.js');

const CONTENT_TYPES = [
  { value: 'real', name: '真实体验' },
  { value: 'fiction', name: '虚构创作' },
  { value: 'ad', name: '商业合作' }
];

// 与后端 /api/upload/images 的单张限制一致（超限时后端返回 400，
// 而 wx.uploadFile 在非 2xx 时拿不到响应体，必须在前端选图时就拦下）
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

Page({
  data: {
    // 媒体
    images: [],            // [{ path: 临时路径 }]
    video: null,           // { path, cover, duration, durationText }

    // 文案
    title: '',
    content: '',

    // 信息行
    location: '',
    shootDate: '',
    today: '',
    contentTypeNames: CONTENT_TYPES.map(t => t.name),
    contentTypeIndex: -1,

    // 推荐话题
    recommended: [],
    selectedTopics: {},

    // 状态
    canSubmit: false,
    uploading: false,
    submitting: false
  },

  onLoad() {
    if (!isLoggedIn()) {
      wx.showModal({
        title: '提示',
        content: '发布笔记前请先登录',
        confirmText: '去登录',
        showCancel: false,
        success: () => {
          wx.redirectTo({ url: '/pages/login/login' });
        }
      });
      return;
    }

    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    this.setData({ today, shootDate: today });
    this.loadRecommendedTopics();
  },

  // 推荐话题
  async loadRecommendedTopics() {
    try {
      const res = await cachedGet(apiConfig.api.notes.topics, {}, 5 * 60 * 1000);
      if (res.data && res.data.status === 'ok' && res.data.data) {
        this.setData({ recommended: res.data.data.recommended || [] });
      }
    } catch (err) {
      console.error('加载推荐话题失败:', err);
      // 话题为可选项，失败不打断发布
    }
  },

  // ==================== 媒体选择 ====================

  onChooseImage() {
    if (this.data.video) {
      wx.showToast({ title: '图文和视频只能二选一', icon: 'none' });
      return;
    }
    const remain = 9 - this.data.images.length;
    if (remain <= 0) {
      wx.showToast({ title: '最多添加9张图片', icon: 'none' });
      return;
    }

    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const files = res.tempFiles || [];
        // 前置校验单张 5MB（与后端限制一致），超限的直接拦在选图环节
        const oversized = files.filter(f => f.size > MAX_IMAGE_SIZE);
        if (oversized.length > 0) {
          wx.showToast({
            title: oversized.length === files.length
              ? '单张图片不能超过5MB'
              : `${oversized.length}张图片超过5MB已跳过`,
            icon: 'none',
            duration: 2000
          });
        }
        const added = files
          .filter(f => f.size <= MAX_IMAGE_SIZE)
          .map(f => ({ path: f.tempFilePath, uploadedUrl: '' }));
        const images = [...this.data.images, ...added].slice(0, 9);
        this.setData({ images });
        this.updateCanSubmit();
      }
    });
  },

  onRemoveImage(e) {
    if (this.data.uploading) return;
    const { index } = e.currentTarget.dataset;
    const images = this.data.images.filter((_, i) => i !== index);
    this.setData({ images });
    this.updateCanSubmit();
  },

  onChooseVideo() {
    if (this.data.images.length > 0) {
      wx.showToast({ title: '图文和视频只能二选一', icon: 'none' });
      return;
    }

    wx.chooseMedia({
      count: 1,
      mediaType: ['video'],
      maxDuration: 60,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const file = (res.tempFiles || [])[0];
        if (!file) return;
        if (file.size > 50 * 1024 * 1024) {
          wx.showToast({ title: '视频不能超过50MB', icon: 'none' });
          return;
        }
        const duration = Math.round(file.duration || 0);
        this.setData({
          video: {
            path: file.tempFilePath,
            cover: file.thumbTempFilePath || '',
            duration,
            durationText: `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}`
          }
        });
        this.updateCanSubmit();
      }
    });
  },

  onRemoveVideo() {
    if (this.data.uploading) return;
    this.setData({ video: null });
    this.updateCanSubmit();
  },

  // ==================== 输入 ====================

  onTitleInput(e) {
    this.setData({ title: e.detail.value });
    this.updateCanSubmit();
  },

  onContentInput(e) {
    this.setData({ content: e.detail.value });
  },

  // ==================== 信息行 ====================

  onChooseLocation() {
    wx.chooseLocation({
      success: (res) => {
        // 优先展示地名，其次地址
        this.setData({ location: res.name || res.address || '' });
      },
      fail: (err) => {
        if (err && err.errMsg && err.errMsg.includes('deny')) {
          wx.showToast({ title: '未授权位置信息', icon: 'none' });
        }
      }
    });
  },

  onClearLocation() {
    this.setData({ location: '' });
  },

  onShootDateChange(e) {
    this.setData({ shootDate: e.detail.value });
  },

  onContentTypeChange(e) {
    this.setData({ contentTypeIndex: Number(e.detail.value) });
  },

  // ==================== 话题 ====================

  onToggleTopic(e) {
    const { name } = e.currentTarget.dataset;
    const selectedTopics = { ...this.data.selectedTopics };
    if (selectedTopics[name]) {
      delete selectedTopics[name];
    } else {
      selectedTopics[name] = true;
    }
    this.setData({ selectedTopics });
  },

  onShowAgreement() {
    wx.showModal({
      title: '智旅社区发布协议',
      content: '1. 发布内容须为原创或已获授权，不得侵犯他人权益；\n2. 不得发布违法违规、虚假夸大信息；\n3. 商业推广内容须选择「商业合作」声明；\n4. 违规内容将被下架并扣除相应积分。',
      showCancel: false,
      confirmText: '我知道了'
    });
  },

  // ==================== 发布 ====================

  updateCanSubmit() {
    const { title, images, video, uploading, submitting } = this.data;
    const can = !!(title || '').trim() && (images.length > 0 || !!video) && !uploading && !submitting;
    this.setData({ canSubmit: can });
  },

  onPublish() {
    if (!this.data.canSubmit) {
      if (!(this.data.title || '').trim()) {
        wx.showToast({ title: '请填写笔记标题', icon: 'none' });
      } else if (this.data.images.length === 0 && !this.data.video) {
        wx.showToast({ title: '请至少添加一张图片或视频', icon: 'none' });
      }
      return;
    }
    // 内容类型声明为合规必选项（对标携程），不进 canSubmit 以保留点击反馈
    if (this.data.contentTypeIndex < 0) {
      wx.showToast({ title: '请选择内容类型声明', icon: 'none' });
      return;
    }
    if (this.data.uploading || this.data.submitting) return;
    this.doPublish();
  },

  async doPublish() {
    this.setData({ uploading: true, submitting: true, canSubmit: false });

    try {
      // 1. 上传图片（串行，保证顺序；wx.uploadFile 单文件）
      // 已成功上传过的图（uploadedUrl 非空）直接复用，失败重试不重复传
      const imageUrls = [];
      for (let i = 0; i < this.data.images.length; i++) {
        const item = this.data.images[i];
        if (item.uploadedUrl) {
          imageUrls.push(item.uploadedUrl);
          continue;
        }
        wx.showLoading({ title: `上传图片 ${i + 1}/${this.data.images.length} 0%`, mask: true });
        const url = await this.uploadOneImage(item.path, `上传图片 ${i + 1}/${this.data.images.length}`);
        imageUrls.push(url);
        // 回写到数据项：本次失败重试或后续重发时跳过该图
        this.setData({ [`images[${i}].uploadedUrl`]: url });
      }

      // 2. 上传视频 + 视频封面（与图片一致：已成功上传的直接复用，失败重试不重传 50MB 大文件）
      let videoUrl = '', videoCover = '', videoDuration = 0;
      if (this.data.video) {
        const v = this.data.video;
        videoDuration = v.duration;
        if (v.uploadedUrl) {
          videoUrl = v.uploadedUrl;
        } else {
          wx.showLoading({ title: '上传视频 0%', mask: true });
          videoUrl = await this.uploadVideo(v.path, v.duration, '上传视频');
          this.setData({ 'video.uploadedUrl': videoUrl });
        }
        if (v.cover) {
          if (v.uploadedCoverUrl) {
            videoCover = v.uploadedCoverUrl;
          } else {
            wx.showLoading({ title: '上传封面', mask: true });
            videoCover = await this.uploadOneImage(v.cover);
            this.setData({ 'video.uploadedCoverUrl': videoCover });
          }
        }
      }

      // 3. 提交笔记
      wx.showLoading({ title: '发布中', mask: true });
      const tags = Object.keys(this.data.selectedTopics);
      const contentType = this.data.contentTypeIndex >= 0
        ? CONTENT_TYPES[this.data.contentTypeIndex].value
        : '';

      const res = await post(apiConfig.api.notes.publish, {
        title: this.data.title.trim(),
        content: this.data.content || '',
        images: imageUrls,
        videoUrl,
        videoCover,
        videoDuration,
        tags,
        location: (this.data.location || '').slice(0, 255), // location 列 VARCHAR(255)，后端未校验长度，超长会 500
        shootTime: this.data.shootDate || null,
        contentType
      });

      wx.hideLoading();

      if (res.data && res.data.status === 'ok') {
        const data = res.data.data || {};
        // 通知发现页刷新
        wx.setStorageSync('notesFeedDirty', true);

        const tip = data.awardedPoints > 0
          ? `发布成功！获得 ${data.awardedPoints} 积分\n当前积分：${data.totalPoints}`
          : '发布成功！';
        // hideLoading 与 showModal 连用会触发开发者工具模拟器崩溃重启（冷启动回首页），延迟避开
        setTimeout(() => {
          wx.showModal({
            title: '🎉',
            content: tip,
            showCancel: false,
            confirmText: '太棒了',
            success: () => {
              wx.navigateBack();
            }
          });
        }, 250);
      } else {
        this.setData({ submitting: false });
        this.updateCanSubmit();
        setTimeout(() => wx.showToast({ title: (res.data && res.data.message) || '发布失败', icon: 'none' }), 250);
      }
    } catch (err) {
      wx.hideLoading();
      console.error('发布失败:', err);
      this.setData({ submitting: false });
      this.updateCanSubmit();
      // 填表期间 token 过期：媒体已传但笔记未落库，引导重新登录后重试
      if (err && err.statusCode === 401) {
        // hideLoading 与 showModal 连用会触发开发者工具模拟器崩溃重启，延迟避开
        setTimeout(() => {
          wx.showModal({
            title: '提示',
            content: '登录状态已失效，请重新登录后再发布',
            confirmText: '去登录',
            cancelText: '暂不',
            success: (res) => {
              if (res.confirm) {
                wx.navigateTo({ url: '/pages/login/login' });
              }
            }
          });
        }, 250);
        return;
      }
      setTimeout(() => wx.showToast({ title: (err && err.message) || '发布失败，请重试', icon: 'none' }), 250);
    } finally {
      this.setData({ uploading: false });
    }
  },

  // 上传单张图片（复用通用 /upload/images 接口，字段名 images；label 传入时展示实时进度）
  uploadOneImage(filePath, label) {
    return new Promise((resolve, reject) => {
      const task = wx.uploadFile({
        url: apiConfig.baseURL + apiConfig.api.upload.images,
        filePath,
        name: 'images',
        timeout: 120000, // 默认 60s 对弱网大图偏紧
        header: {
          'Authorization': 'Bearer ' + (wx.getStorageSync('token') || '')
        },
        success: (res) => {
          try {
            const data = JSON.parse(res.data);
            if (data.status === 'ok' && data.data && data.data.urls && data.data.urls.length > 0) {
              resolve(data.data.urls[0]);
            } else {
              reject(new Error(data.message || `上传失败 (HTTP ${res.statusCode})`));
            }
          } catch (e) {
            reject(new Error(`服务器返回数据异常 (HTTP ${res.statusCode})`));
          }
        },
        fail: (err) => {
          reject(new Error(err.errMsg || '网络异常，上传失败'));
        }
      });
      if (label) {
        // showLoading 高频连调会拖垮开发者工具模拟器（此前每个 tick 一次），按 ≥10% 台阶节流
        let lastPercent = -100;
        task.onProgressUpdate((res) => {
          if (res.progress < 100 && res.progress - lastPercent >= 10) {
            lastPercent = res.progress;
            wx.showLoading({ title: `${label} ${res.progress}%`, mask: true });
          }
        });
      }
    });
  },

  // 上传视频（复用通用 /upload/video 接口，字段名 video；label 传入时展示实时进度）
  uploadVideo(filePath, duration, label) {
    return new Promise((resolve, reject) => {
      const task = wx.uploadFile({
        url: apiConfig.baseURL + apiConfig.api.upload.video,
        filePath,
        name: 'video',
        timeout: 600000, // 50MB 视频弱网耗时远超默认 60s，放宽到 10 分钟
        formData: {
          duration: String(duration || 0)
        },
        header: {
          'Authorization': 'Bearer ' + (wx.getStorageSync('token') || '')
        },
        success: (res) => {
          try {
            const data = JSON.parse(res.data);
            if (data.status === 'ok' && data.data && data.data.url) {
              resolve(data.data.url);
            } else {
              reject(new Error(data.message || `视频上传失败 (HTTP ${res.statusCode})`));
            }
          } catch (e) {
            reject(new Error(`服务器返回数据异常 (HTTP ${res.statusCode})`));
          }
        },
        fail: (err) => {
          reject(new Error(err.errMsg || '网络异常，上传失败'));
        }
      });
      if (label) {
        // showLoading 高频连调会拖垮开发者工具模拟器，按 ≥10% 台阶节流
        let lastPercent = -100;
        task.onProgressUpdate((res) => {
          if (res.progress < 100 && res.progress - lastPercent >= 10) {
            lastPercent = res.progress;
            wx.showLoading({ title: `${label} ${res.progress}%`, mask: true });
          }
        });
      }
    });
  }
});
