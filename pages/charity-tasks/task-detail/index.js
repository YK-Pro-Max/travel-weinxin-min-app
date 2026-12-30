// pages/charity-tasks/task-detail/index.js
const { get, post } = require('../../../utils/request.js');
const apiConfig = require('../../../config/api.js');

const MAX_IMAGES = 9;
const MAX_SIZE = 5 * 1024 * 1024; // 5MB

Page({
  data: {
    taskId: null,
    submissionId: null,
    task: null,
    submission: null,
    loading: true,

    // 提交相关
    proofImages: [],      // 新选择的本地图片路径
    proofImageUrls: [],   // 已上传到服务器的图片URL
    description: '',
    submitting: false,
    uploading: false,

    // 状态文本映射
    statusMap: { 0: '已参与', 1: '审核中', 2: '已通过', 3: '已驳回' }
  },

  onLoad(options) {
    const { taskId, submissionId } = options;
    this.setData({ taskId, submissionId });
    this.loadData();
  },

  async loadData() {
    this.setData({ loading: true });

    try {
      // 加载任务详情和提交状态
      const [taskRes, subRes] = await Promise.all([
        get(apiConfig.api.charity.detail(this.data.taskId)),
        get(apiConfig.api.charity.submission(this.data.submissionId))
      ]);

      if (taskRes.data && taskRes.data.status === 'ok') {
        this.setData({ task: taskRes.data.data });
      }
      if (subRes.data && subRes.data.status === 'ok') {
        const submission = subRes.data.data;
        this.setData({
          submission,
          proofImageUrls: submission.images || [],
          description: submission.description || ''
        });
      } else {
        wx.showToast({ title: (subRes.data && subRes.data.message) || '记录不存在', icon: 'none' });
      }
    } catch (err) {
      console.error('加载数据失败:', err);
      wx.showToast({ title: err.message || '加载失败，请稍后重试', icon: 'none' });
    }

    this.setData({ loading: false });
  },

  // 选择图片（多选）
  onChooseImage() {
    const currentCount = this.data.proofImages.length + this.data.proofImageUrls.length;
    const remain = MAX_IMAGES - currentCount;

    if (remain <= 0) {
      wx.showToast({ title: `最多上传${MAX_IMAGES}张图片`, icon: 'none' });
      return;
    }

    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        // 过滤超大图片
        const valid = res.tempFiles.filter(f => f.size <= MAX_SIZE);
        if (valid.length < res.tempFiles.length) {
          wx.showToast({ title: '部分图片超过5MB已被忽略', icon: 'none' });
        }
        if (valid.length === 0) return;

        const newImages = valid.map(f => f.tempFilePath);
        const safeProofImages = Array.isArray(this.data.proofImages) ? this.data.proofImages : [];
        this.setData({ proofImages: [...safeProofImages, ...newImages].slice(0, MAX_IMAGES) });
      }
    });
  },

  // 预览图片
  onPreviewImage(e) {
    const { index } = e.currentTarget.dataset;
    // 本地新图 + 已上传图合并预览
    const urls = [...(this.data.proofImages || []), ...(this.data.proofImageUrls || [])];
    if (!urls.length) return;
    wx.previewImage({
      current: urls[index],
      urls
    });
  },

  // 删除图片（仅可删除本地未上传的）
  onRemoveImage(e) {
    const { index } = e.currentTarget.dataset;
    const images = [...this.data.proofImages];
    images.splice(index, 1);
    this.setData({ proofImages: images });
  },

  // 描述输入
  onDescriptionInput(e) {
    this.setData({ description: e.detail.value });
  },

  // 逐张上传图片到服务器，返回URL数组
  uploadImages() {
    const files = this.data.proofImages;
    if (!files || files.length === 0) return Promise.resolve([]);

    this.setData({ uploading: true });

    const uploadOne = (filePath) => {
      return new Promise((resolve, reject) => {
        wx.uploadFile({
          url: apiConfig.baseURL + apiConfig.api.charity.uploadImages,
          filePath,
          name: 'images',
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
      });
    };

    // 串行上传，保证顺序与进度可见
    return files.reduce((chain, file) => chain.then(urls => uploadOne(file).then(url => [...urls, url])), Promise.resolve([]))
      .then(urls => {
        this.setData({ uploading: false });
        return urls;
      })
      .catch(err => {
        this.setData({ uploading: false });
        throw err;
      });
  },

  // 提交任务成果
  async onSubmit() {
    if (this.data.submitting || this.data.uploading) return;

    // 登录校验
    const token = wx.getStorageSync('token');
    if (!token) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }

    const newCount = this.data.proofImages.length;
    const existingCount = this.data.proofImageUrls.length;

    if (newCount === 0 && existingCount === 0) {
      wx.showToast({ title: '请上传活动凭证图片', icon: 'none' });
      return;
    }

    try {
      // 有新选择的本地图片则先上传
      let imageUrls = [...this.data.proofImageUrls];
      if (newCount > 0) {
        wx.showLoading({ title: '上传图片中...', mask: true });
        const uploadedUrls = await this.uploadImages();
        wx.hideLoading();
        imageUrls = [...imageUrls, ...uploadedUrls];
      }

      if (imageUrls.length === 0) {
        wx.showToast({ title: '请上传活动凭证图片', icon: 'none' });
        return;
      }

      this.setData({ submitting: true });
      wx.showLoading({ title: '提交中...', mask: true });

      const res = await post(apiConfig.api.charity.submit, {
        submissionId: this.data.submissionId,
        images: imageUrls,
        description: this.data.description
      });

      wx.hideLoading();
      this.setData({ submitting: false });

      if (res.data && res.data.status === 'ok') {
        // hideLoading 与 showToast 连用会触发开发者工具模拟器崩溃重启（冷启动回首页），延迟避开
        setTimeout(() => wx.showToast({ title: '提交成功，等待审核', icon: 'success' }), 250);
        this.setData({
          'submission.status': 1,
          proofImages: [],
          proofImageUrls: imageUrls
        });
        setTimeout(() => {
          wx.navigateBack();
        }, 1500);
      } else {
        setTimeout(() => wx.showToast({ title: (res.data && res.data.message) || '提交失败', icon: 'none' }), 250);
      }
    } catch (err) {
      wx.hideLoading();
      this.setData({ submitting: false });
      console.error('提交失败:', err);
      setTimeout(() => wx.showToast({ title: err.message || '提交失败，请稍后重试', icon: 'none' }), 250);
    }
  },

  onShareAppMessage() {
    return {
      title: `${(this.data.task && this.data.task.title) || '公益任务'} - 一起传递温暖吧！`,
      path: `/pages/charity-tasks/task-detail/index?taskId=${this.data.taskId}&submissionId=${this.data.submissionId}`
    };
  }
});
