// pages/charity-tasks/index/index.js
const { get, post, cachedGet } = require('../../../utils/request.js');
const apiConfig = require('../../../config/api.js');

Page({
  data: {
    tasks: [],
    loading: true,
    error: '',
    currentSwiperIndex: 0,
    autoplay: true,
    interval: 4000,
    duration: 500,
    // 任务详情弹窗
    showTaskModal: false,
    currentTask: null,
    // 参与状态 { taskId: { participated, submissionId, status, statusText } }
    participationStatus: {}
  },

  onLoad() {
    this._initialLoad = true;
    this.loadCharityTasks();
  },

  onShow() {
    // 首次 onShow 与 onLoad 重复，跳过；后续显示时刷新
    if (this._initialLoad) {
      this._initialLoad = false;
      return;
    }
    this.loadCharityTasks();
  },

  // 加载公益任务列表
  async loadCharityTasks() {
    if (this._loadingTasks) return;
    this._loadingTasks = true;

    this.setData({ loading: true, error: '' });

    try {
      // 列表类 GET 接口走 5 分钟缓存，减少重复网络请求
      const res = await cachedGet(apiConfig.api.charity.list, {}, 5 * 60 * 1000);
      if (res.data && res.data.status === 'ok') {
        const tasks = res.data.data || [];
        this.setData({ tasks, loading: false });
        wx.setStorageSync('charityTasks', tasks);
        this.loadParticipationStatus();
      } else {
        this.setData({
          loading: false,
          error: (res.data && res.data.message) || '加载失败'
        });
        this.loadCachedTasks();
      }
    } catch (err) {
      console.error('加载公益任务失败:', err);
      this.setData({ loading: false, error: '网络错误，显示缓存数据' });
      this.loadCachedTasks();
    } finally {
      this._loadingTasks = false;
    }
  },

  // 加载缓存任务数据（作为兜底）
  loadCachedTasks() {
    const cached = wx.getStorageSync('charityTasks');
    if (Array.isArray(cached) && cached.length > 0) {
      this.setData({ tasks: cached });
      this.loadParticipationStatus();
    }
  },

  // 加载用户参与状态（未登录时静默跳过）
  async loadParticipationStatus() {
    try {
      const token = wx.getStorageSync('token');
      if (!token) return;

      const res = await get(apiConfig.api.charity.mySubmissions, { pageSize: 100 });
      if (res.data && res.data.status === 'ok') {
        const submissions = (res.data.data && res.data.data.list) || [];
        const statusMap = {};
        submissions.forEach(s => {
          statusMap[s.task_id] = {
            participated: true,
            submissionId: s.id,
            status: s.status, // 0-已参与, 1-审核中, 2-已通过, 3-已驳回
            statusText: ['已参与', '审核中', '已通过', '已驳回'][s.status] || '已参与'
          };
        });
        this.setData({ participationStatus: statusMap });
      }
    } catch (err) {
      // 未登录或网络异常时静默失败，不影响任务浏览主流程
      console.warn('加载参与状态失败:', err);
    }
  },

  // 轮播切换事件
  onSwiperChange(e) {
    this.setData({ currentSwiperIndex: e.detail.current });
  },

  // 点击轮播指示器
  onIndicatorTap(e) {
    this.setData({ currentSwiperIndex: e.currentTarget.dataset.index });
  },

  // 查看任务详情
  onTaskTap(e) {
    const task = e.currentTarget.dataset.task;
    const participation = this.data.participationStatus[task.id];

    if (participation && participation.participated) {
      // 已参与，跳转查看/提交状态
      wx.navigateTo({
        url: `/pages/charity-tasks/task-detail/index?taskId=${task.id}&submissionId=${participation.submissionId}`
      });
    } else {
      // 未参与，显示任务详情弹窗
      this.setData({ showTaskModal: true, currentTask: task });
    }
  },

  // 关闭任务弹窗
  closeTaskModal() {
    this.setData({ showTaskModal: false, currentTask: null });
  },

  // 弹窗占位（阻止冒泡）
  noop() {},

  // 参与任务
  onParticipate() {
    const task = this.data.currentTask;
    if (!task || this._participating) return;

    // 登录校验
    const token = wx.getStorageSync('token');
    if (!token) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      setTimeout(() => {
        wx.navigateTo({ url: '/pages/login/login' });
      }, 800);
      return;
    }

    this._participating = true;
    wx.showLoading({ title: '参与中...', mask: true });

    post(apiConfig.api.charity.participate, { taskId: task.id }).then(res => {
      wx.hideLoading();
      this._participating = false;
      if (res.data && res.data.status === 'ok') {
        const submissionId = res.data.data.submissionId;

        // 更新参与状态
        const statusMap = { ...this.data.participationStatus };
        statusMap[task.id] = {
          participated: true,
          submissionId,
          status: 0,
          statusText: '已参与'
        };
        this.setData({
          showTaskModal: false,
          currentTask: null,
          participationStatus: statusMap
        });

        wx.showToast({ title: '参与成功', icon: 'success' });
        // 跳转到成果上传页
        setTimeout(() => {
          wx.navigateTo({
            url: `/pages/charity-tasks/task-detail/index?taskId=${task.id}&submissionId=${submissionId}`
          });
        }, 600);
      } else {
        wx.showToast({ title: (res.data && res.data.message) || '参与失败', icon: 'none' });
      }
    }).catch(err => {
      wx.hideLoading();
      this._participating = false;
      console.error('参与失败:', err);
      wx.showToast({ title: err.message || '参与失败，请稍后重试', icon: 'none' });
    });
  },

  // 跳转到我的公益记录
  goToRecords() {
    wx.navigateTo({ url: '/pages/charity-tasks/task-records/index' });
  },

  onShareAppMessage() {
    return {
      title: '发现公益任务，一起传递温暖吧！',
      path: '/pages/charity-tasks/index/index'
    };
  }
});
