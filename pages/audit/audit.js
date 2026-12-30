// pages/audit/audit.js
// 任务提交审核页面
const { get, put } = require('../../utils/request.js');
const apiConfig = require('../../config/api.js');

Page({
  data: {
    list: [],           // 提交审核列表
    loading: true,      // 首次加载中
    loadingMore: false, // 加载更多中
    page: 1,
    pageSize: 20,
    total: 0,
    hasMore: false,
    statusFilter: '',   // 筛选：'' 全部 / 1 审核中 / 2 已通过 / 3 已拒绝
    statusMap: { 0: '已参与', 1: '审核中', 2: '已通过', 3: '已拒绝' },
    noAuth: false,      // 无管理员登录态

    // 审核弹窗
    showReviewModal: false,
    currentTask: null,
    reviewing: false,
    rejectReason: ''
  },

  onLoad() {
    this.checkAdminAuth();
  },

  onShow() {
    // 从管理员登录页返回后，若之前无登录态则重新校验
    if (this.data.noAuth) {
      this.checkAdminAuth();
    }
  },

  onPullDownRefresh() {
    this.setData({ page: 1 }, () => {
      this.loadList().finally(() => wx.stopPullDownRefresh());
    });
  },

  // 校验管理员登录态
  checkAdminAuth() {
    const adminToken = wx.getStorageSync('adminToken');
    if (!adminToken) {
      this.setData({ loading: false, noAuth: true });
      return;
    }
    this.loadList();
  },

  // 构造管理员请求头（携带 adminToken，避免被用户 token 覆盖）
  getAdminHeader() {
    return { Authorization: 'Bearer ' + (wx.getStorageSync('adminToken') || '') };
  },

  // 加载审核列表
  async loadList() {
    if (this.data.loadingMore) return;

    if (this.data.page === 1) {
      this.setData({ loading: true });
    } else {
      this.setData({ loadingMore: true });
    }

    try {
      const res = await get(apiConfig.api.charity.adminSubmissions, {
        page: this.data.page,
        pageSize: this.data.pageSize,
        status: this.data.statusFilter
      }, {
        header: this.getAdminHeader()
      });

      if (res.data && res.data.status === 'ok') {
        const data = res.data.data || {};
        const list = Array.isArray(data.list) ? data.list : [];
        const total = data.total || 0;
        const merged = this.data.page === 1 ? list : [...this.data.list, ...list];

        this.setData({
          list: merged,
          total,
          hasMore: merged.length < total,
          loading: false,
          loadingMore: false,
          noAuth: false
        });
      } else {
        this.setData({ loading: false, loadingMore: false });
      }
    } catch (err) {
      console.error('加载审核列表失败:', err);
      if (err && err.statusCode === 401) {
        this.setData({ loading: false, loadingMore: false, noAuth: true });
        return;
      }
      this.setData({ loading: false, loadingMore: false });
    }
  },

  // 切换状态筛选
  onFilterTap(e) {
    const status = e.currentTarget.dataset.status;
    if (status === this.data.statusFilter) return;
    this.setData({ statusFilter: status, page: 1, list: [] }, () => this.loadList());
  },

  // 点击审核任务
  clickCheckTask(e) {
    const task = e.currentTarget.dataset.task;
    if (!task || typeof task !== 'object') {
      wx.showToast({ title: '任务数据缺失', icon: 'none' });
      return;
    }
    this.setData({
      showReviewModal: true,
      currentTask: task,
      rejectReason: ''
    });
  },

  // 关闭审核弹窗
  closeReviewModal() {
    this.setData({ showReviewModal: false, currentTask: null, rejectReason: '' });
  },

  // 拒绝原因输入
  onRejectReasonInput(e) {
    this.setData({ rejectReason: e.detail.value });
  },

  // 审核操作（2 通过 / 3 拒绝）
  async onReview(e) {
    const status = Number(e.currentTarget.dataset.status);
    const task = this.data.currentTask;
    if (!task || this.data.reviewing) return;

    if (status === 3 && !this.data.rejectReason.trim()) {
      wx.showToast({ title: '请填写拒绝原因', icon: 'none' });
      return;
    }

    this.setData({ reviewing: true });

    try {
      const res = await put(apiConfig.api.charity.adminReview(task.id), {
        status,
        rejectionReason: this.data.rejectReason
      }, {
        header: this.getAdminHeader()
      });

      if (res.data && res.data.status === 'ok') {
        wx.showToast({ title: status === 2 ? '审核通过' : '已拒绝', icon: 'success' });
        this.setData({ showReviewModal: false, currentTask: null, rejectReason: '' });
        this.setData({ page: 1, list: [] }, () => this.loadList());
      } else {
        wx.showToast({ title: (res.data && res.data.message) || '操作失败', icon: 'none' });
      }
    } catch (err) {
      console.error('审核操作失败:', err);
      if (err && err.statusCode === 401) {
        this.setData({ showReviewModal: false, noAuth: true });
        return;
      }
      wx.showToast({ title: '网络错误，请重试', icon: 'none' });
    } finally {
      this.setData({ reviewing: false });
    }
  },

  // 加载更多
  onLoadMore() {
    if (this.data.hasMore && !this.data.loadingMore && !this.data.loading) {
      this.setData({ page: this.data.page + 1 }, () => this.loadList());
    }
  },

  // 跳转到管理员登录页
  goAdminLogin() {
    wx.navigateTo({
      url: '/pages/admin-login/admin-login'
    });
  },

  // 阻止弹窗冒泡
  noop() {}
});
