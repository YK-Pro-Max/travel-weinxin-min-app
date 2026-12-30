// pages/ask/plans/plans.js
// 我的行程：攻略/行程保存记录列表，支持展开预览、编辑、删除
const request = require('../../../utils/request.js');
const apiConfig = require('../../../config/api.js');

function formatDate(s) {
  if (!s) return '';
  const d = new Date(String(s).replace(/-/g, '/'));
  if (isNaN(d.getTime())) return String(s).slice(0, 10);
  const p = (n) => (n < 10 ? '0' + n : n);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

Page({
  data: {
    list: [],
    loading: true
  },

  onShow() {
    this.loadList();
  },

  loadList() {
    request.get(apiConfig.api.ai.plans, {}, { showError: false })
      .then(res => {
        const list = (Array.isArray(res.data) ? res.data : []).map(item => {
          const payload = item.payload || {};
          let daysPreview = [];
          if (item.type === 'guide' && !payload.raw && Array.isArray(payload.dailyPlans)) {
            daysPreview = payload.dailyPlans.map(d => ({
              key: 'd' + d.day,
              label: 'D' + d.day + ' · ' + (d.title || ''),
              text: Array.isArray(d.spots) ? d.spots.join('、') : ''
            }));
          } else if (item.type === 'plan' && !payload.raw && Array.isArray(payload.days)) {
            daysPreview = payload.days.map(d => ({
              key: 'd' + d.day,
              label: 'D' + d.day + ' · ' + (d.date || ''),
              text: Array.isArray(d.items)
                ? d.items.map(it => (it.time ? it.time + ' ' : '') + (it.name || '')).join('、')
                : ''
            }));
          }
          return { ...item, daysPreview, createdAtText: formatDate(item.created_at), expanded: false };
        });
        this.setData({ list, loading: false });
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败', icon: 'none' });
      });
  },

  onToggle(e) {
    const id = e.currentTarget.dataset.id;
    const list = this.data.list.map(item => {
      if (item.id === id) {
        return { ...item, expanded: !item.expanded };
      }
      return item;
    });
    this.setData({ list });
  },

  onEdit(e) {
    const item = e.currentTarget.dataset.item;
    if (!item || !item.id) return;
    const url = item.type === 'plan'
      ? '/pages/ask/plan/plan?id=' + item.id
      : '/pages/ask/guide/guide?id=' + item.id;
    wx.navigateTo({ url });
  },

  onDelete(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.showModal({
      title: '删除行程',
      content: '确定删除这条记录吗？删除后无法恢复',
      confirmColor: '#e07856',
      success: (r) => {
        if (!r.confirm) return;
        request.delete(apiConfig.api.ai.planDetail(id), {}, { showError: false })
          .then(() => {
            this.setData({ list: this.data.list.filter(item => item.id !== id) });
            wx.showToast({ title: '已删除', icon: 'success' });
          })
          .catch(err => {
            wx.showToast({ title: err.message || '删除失败', icon: 'none' });
          });
      }
    });
  },

  onCreateNew() {
    wx.navigateTo({ url: '/pages/ask/guide/guide' });
  }
});