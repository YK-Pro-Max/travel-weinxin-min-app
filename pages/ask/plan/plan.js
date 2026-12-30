// pages/ask/plan/plan.js
// AI 行程规划页（表单引导 + 按天时间轴 + 微调 + 保存）
const request = require('../../../utils/request.js');
const apiConfig = require('../../../config/api.js');

const LOADING_TEXTS = [
  '正在分析目的地交通…',
  '正在编排景点顺序…',
  '正在规划时间轴…',
  '正在加入美食与休整时间…'
];

const REQ_OPTIONS = { timeout: 65000, retryCount: 0, showError: false };

// 中文类型 -> 英文类名（WXSS 选择器不支持中文，需映射后绑定 class）
const TYPE_CLASS_MAP = {
  '景点': 'sight',
  '美食': 'food',
  '交通': 'transport',
  '住宿': 'hotel'
};

function decorateResult(plan) {
  if (plan && Array.isArray(plan.days)) {
    plan.days.forEach(day => {
      if (Array.isArray(day.items)) {
        day.items.forEach(it => {
          it.typeClass = TYPE_CLASS_MAP[it.type] || 'other';
        });
      }
    });
  }
  return plan;
}

Page({
  data: {
    id: null,
    destination: '',
    days: 3,
    budgetOptions: ['穷游', '经济', '舒适', '豪华'],
    budget: '',
    interestOptions: ['自然风光', '人文历史', '美食', '亲子', '摄影', '购物', '探险'],
    interests: [],
    interestMap: {}, // 选中态映射，供 WXML 取值（Mustache 不支持 indexOf 等方法调用）
    companionOptions: ['独自', '情侣', '朋友', '家庭', '亲子'],
    companions: '',
    paceOptions: ['轻松', '适中', '紧凑'],
    pace: '适中',
    generating: false,
    loadingText: LOADING_TEXTS[0],
    result: null,
    resultRaw: null,
    refining: false,
    refineInput: '',
    saved: false
  },

  onLoad(options) {
    if (options && options.id) {
      const id = parseInt(options.id, 10);
      this.setData({ id });
      this.loadPlan(id);
    } else {
      this.loadPreferences();
    }
  },

  loadPlan(id) {
    request.get(apiConfig.api.ai.planDetail(id), {}, { showError: false })
      .then(res => {
        const d = res.data || {};
        const payload = d.payload || {};
        this.setData({
          destination: d.destination || '',
          days: d.days || 3,
          budget: d.budget || '',
          result: payload.raw ? null : payload,
          resultRaw: payload.raw || null,
          saved: true
        });
        const savedInterests = Array.isArray(d.interests) ? d.interests
          : Array.isArray(payload.interests) ? payload.interests : null;
        if (savedInterests) {
          this.applyInterests(savedInterests.filter(x => this.data.interestOptions.indexOf(x) >= 0));
        }
      })
      .catch(() => {
        wx.showToast({ title: '加载失败', icon: 'none' });
      });
  },

  loadPreferences() {
    request.get(apiConfig.api.ai.preferences, {}, { showError: false })
      .then(res => {
        const d = res.data || {};
        const patch = {};
        if (d.budget_level) patch.budget = d.budget_level;
        if (d.companions) patch.companions = d.companions;
        if (d.pace) patch.pace = d.pace;
        if (Object.keys(patch).length) this.setData(patch);
        if (Array.isArray(d.interests) && d.interests.length) {
          this.applyInterests(d.interests.filter(x => this.data.interestOptions.indexOf(x) >= 0));
        }
      })
      .catch(() => { /* 偏好加载失败忽略 */ });
  },

  // ---------- 表单 ----------
  onDestinationInput(e) {
    this.setData({ destination: e.detail.value });
  },

  onStepDays(e) {
    const step = parseInt(e.currentTarget.dataset.step, 10) || 0;
    const days = Math.min(Math.max((this.data.days || 3) + step, 1), 30);
    this.setData({ days });
  },

  onBudgetTap(e) {
    const v = e.currentTarget.dataset.value;
    this.setData({ budget: this.data.budget === v ? '' : v });
  },

  onInterestTap(e) {
    const v = e.currentTarget.dataset.value;
    const interests = this.data.interests.slice();
    const i = interests.indexOf(v);
    if (i >= 0) interests.splice(i, 1);
    else interests.push(v);
    this.applyInterests(interests);
  },

  // 统一更新兴趣数组 + 选中映射
  applyInterests(interests) {
    const interestMap = {};
    (interests || []).forEach(name => { interestMap[name] = true; });
    this.setData({ interests, interestMap });
  },

  onCompanionTap(e) {
    const v = e.currentTarget.dataset.value;
    this.setData({ companions: this.data.companions === v ? '' : v });
  },

  onPaceTap(e) {
    this.setData({ pace: e.currentTarget.dataset.value });
  },

  // ---------- 生成 ----------
  startGenerate() {
    if (this.data.generating) return;
    const destination = (this.data.destination || '').trim();
    if (!destination) {
      wx.showToast({ title: '请先填写目的地', icon: 'none' });
      return;
    }

    this.setData({ generating: true, result: null, resultRaw: null, saved: false });
    this.startLoadingCycle();

    request.post(apiConfig.api.ai.plan, {
      destination,
      days: this.data.days,
      budget: this.data.budget,
      interests: this.data.interests,
      companions: this.data.companions,
      pace: this.data.pace
    }, REQ_OPTIONS)
      .then(res => {
        this.stopLoadingCycle();
        const d = res.data || {};
        if (d.raw) {
          this.setData({ resultRaw: d.raw, generating: false });
        } else {
          this.setData({ result: decorateResult(d), generating: false });
        }
        wx.pageScrollTo({ scrollTop: 99999, duration: 300 });
      })
      .catch(err => {
        this.stopLoadingCycle();
        wx.showToast({ title: err.message || '生成失败，请重试', icon: 'none', duration: 2500 });
        this.setData({ generating: false });
      });
  },

  startLoadingCycle() {
    this.stopLoadingCycle();
    let idx = 0;
    this.setData({ loadingText: LOADING_TEXTS[0] });
    this._loadingTimer = setInterval(() => {
      idx = (idx + 1) % LOADING_TEXTS.length;
      this.setData({ loadingText: LOADING_TEXTS[idx] });
    }, 1500);
  },

  stopLoadingCycle() {
    if (this._loadingTimer) {
      clearInterval(this._loadingTimer);
      this._loadingTimer = null;
    }
  },

  onUnload() {
    this.stopLoadingCycle();
  },

  // ---------- 微调 ----------
  onRefineInput(e) {
    this.setData({ refineInput: e.detail.value });
  },

  startRefine() {
    const instruction = (this.data.refineInput || '').trim();
    if (!instruction || this.data.refining) return;
    const current = this.data.result || { raw: this.data.resultRaw };
    if (!current) return;

    this.setData({ refining: true, refineInput: '' });
    wx.showLoading({ title: '调整中…', mask: true });

    request.post(apiConfig.api.ai.refine, {
      mode: 'plan',
      current,
      instruction
    }, REQ_OPTIONS)
      .then(res => {
        wx.hideLoading();
        const d = res.data || {};
        if (d.raw) {
          this.setData({ resultRaw: d.raw, refining: false });
        } else {
          this.setData({ result: decorateResult(d), refining: false });
        }
      })
      .catch(err => {
        wx.hideLoading();
        wx.showToast({ title: err.message || '调整失败', icon: 'none' });
        this.setData({ refining: false });
      });
  },

  // ---------- 保存 ----------
  savePlan() {
    const destination = (this.data.destination || '').trim();
    const payload = this.data.result || { raw: this.data.resultRaw };
    if (!payload) {
      wx.showToast({ title: '还没有可保存的行程', icon: 'none' });
      return;
    }
    if (!destination) {
      wx.showToast({ title: '请先填写目的地', icon: 'none' });
      return;
    }

    const title = `${destination}${this.data.days}日行程安排`;
    const payloadToSave = payload && typeof payload === 'object'
      ? Object.assign({}, payload, { interests: this.data.interests })
      : payload;
    const body = {
      title,
      destination,
      days: this.data.days,
      budget: this.data.budget,
      payload: payloadToSave
    };

    wx.showLoading({ title: '保存中…', mask: true });
    const done = () => {
      wx.hideLoading();
      this.setData({ saved: true });
      wx.showToast({ title: '已保存到我的行程', icon: 'success' });
    };

    if (this.data.id) {
      request.put(apiConfig.api.ai.planDetail(this.data.id), body, {})
        .then(done)
        .catch(err => {
          wx.hideLoading();
          wx.showToast({ title: err.message || '保存失败', icon: 'none' });
        });
    } else {
      request.post(apiConfig.api.ai.plans, { ...body, type: 'plan' }, {})
        .then(done)
        .catch(err => {
          wx.hideLoading();
          wx.showToast({ title: err.message || '保存失败', icon: 'none' });
        });
    }
  },

  goMyPlans() {
    wx.navigateTo({ url: '/pages/ask/plans/plans' });
  }
});