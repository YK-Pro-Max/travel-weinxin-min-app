// pages/charity-tasks/task-records/index.js
const { get } = require('../../../utils/request.js');
const apiConfig = require('../../../config/api.js');

Page({
  data: {
    records: [],
    loading: true,
    page: 1,
    total: 0,
    hasMore: true,
    statusMap: { 0: '已参与', 1: '审核中', 2: '已通过', 3: '已驳回' }
  },

  onLoad() {
    this.loadRecords();
  },

  async loadRecords() {
    if (!this.data.hasMore && this.data.page > 1) return;

    this.setData({ loading: this.data.page === 1 });

    try {
      const res = await get(apiConfig.api.charity.mySubmissions, {
        page: this.data.page,
        pageSize: 20
      });

      if (res.data && res.data.status === 'ok') {
        const { list = [], total = 0 } = res.data.data || {};
        const safeList = Array.isArray(list) ? list : [];
        const records = this.data.page === 1 ? safeList : [...this.data.records, ...safeList];
        this.setData({
          records,
          total,
          page: this.data.page,
          hasMore: records.length < total,
          loading: false
        });
      } else {
        this.setData({ loading: false });
      }
    } catch (err) {
      console.error('加载公益记录失败:', err);
      this.setData({ loading: false });
      if (this.data.page === 1) {
        wx.showToast({ title: err.message || '加载失败，请稍后重试', icon: 'none' });
      }
    }
  },

  // 加载更多
  onLoadMore() {
    if (this.data.hasMore && !this.data.loading) {
      this.setData({ page: this.data.page + 1 }, () => {
        this.loadRecords();
      });
    }
  },

  // 查看详情
  onRecordTap(e) {
    const record = e.currentTarget.dataset.record;
    wx.navigateTo({
      url: `/pages/charity-tasks/task-detail/index?taskId=${record.task_id}&submissionId=${record.id}`
    });
  },

  // 预览记录中的成果图片
  onPreviewRecordImage(e) {
    const urls = e.currentTarget.dataset.urls || [];
    const current = e.currentTarget.dataset.current;
    if (!urls.length) return;
    wx.previewImage({
      current,
      urls
    });
  }
});
