// pages/ask/ask.js
// 智旅先行 - 旅行 AI 助手首页（tabBar 页）
// 三大入口：攻略生成 / 行程规划 / 旅行问答；附最近保存的行程
const request = require('../../utils/request.js');
const apiConfig = require('../../config/api.js');

const STORAGE_KEY = 'ask_chat_history';
const WELCOME = '你好呀，我是你的旅行 AI 助手「先行」～\n\n你可以直接问我任何旅行问题，比如：\n- 景点推荐、路线规划\n- 美食、住宿、交通\n- 签证、预算、行李清单\n\n也可以点击上方卡片，让我为你生成定制攻略和行程哦！';

const QUICK_EXAMPLES = [
  '三天两夜去杭州怎么玩？',
  '第一次去丽江有什么注意事项？',
  '两个人去成都吃火锅，人均预算多少合适？',
  '香港迪士尼怎样安排一天最合理？'
];

let msgIdSeed = 0;

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 轻量 markdown 渲染：标题 / 加粗 / 无序列表 / 空行 → rich-text HTML
function markdownToHtml(text) {
  const lines = String(text || '').split('\n');
  let html = '';
  let inList = false;

  const closeList = () => {
    if (inList) { html += '</div>'; inList = false; }
  };

  for (const raw of lines) {
    let line = escapeHtml(raw);
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeList();
      html += `<div style="font-weight:600;margin:3px 0 1px;">${heading[2]}</div>`;
      continue;
    }
    line = line.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    if (/^[-*•]\s+/.test(line)) {
      if (!inList) { html += '<div>'; inList = true; }
      html += `<div style="display:flex;margin:1px 0;"><span style="margin-right:5px;">•</span><span style="flex:1;">${line.replace(/^[-*•]\s+/, '')}</span></div>`;
      continue;
    }
    closeList();
    if (!line.trim()) {
      html += '<div style="height:3px;"></div>';
      continue;
    }
    html += `<div style="margin:1px 0;">${line}</div>`;
  }
  closeList();
  return html;
}

Page({
  data: {
    mode: 'home', // home | chat
    hasToken: false,
    quickExamples: QUICK_EXAMPLES,
    recentPlans: [],
    messages: [],
    inputValue: '',
    sending: false,
    scrollIntoView: '',
    keyboardHeight: 0,
    inputFocus: false,
    inputPlaceholder: '问问旅行相关的问题…',
    homeAsk: '',
    topicChips: ['景点推荐', '美食攻略', '住宿建议', '交通出行', '签证办理', '预算规划']
  },

  onLoad() {
    this.ensureWelcome();
    this._reqSeq = 0; // 请求序号：取消提问时递增，使旧请求结果失效
  },

  // 同步自定义 tabBar：聊天模式隐藏（custom tabBar 下 wx.hideTabBar 无效，须直接控制组件实例），
  // 并强制选中「先行」项（修复 component attached 时序导致的 selected 错位）
  syncTabBar() {
    if (typeof this.getTabBar !== 'function') return;
    const tb = this.getTabBar();
    if (!tb) return;
    tb.setData({
      hide: this.data.mode === 'chat',
      selected: 3
    });
    if (typeof tb.updateCurrentTab === 'function') {
      tb.updateCurrentTab();
    }
  },

  // 离开本页（切 tab / 跳子页 / 跳登录）时恢复 tabBar，避免其它 tabBar 页看不到导航
  onHide() {
    wx.showTabBar({ animation: false });
    if (typeof this.getTabBar === 'function') {
      const tb = this.getTabBar();
      if (tb) tb.setData({ hide: false });
    }
  },

  onShow() {
    const token = wx.getStorageSync('token');
    this.setData({ hasToken: !!token });
    if (token) {
      this.loadRecentPlans();
    }
    this.syncTabBar();
  },

  // 进入聊天模式：切视图 + 隐藏自定义 tabBar 避免遮挡输入栏
  enterChat() {
    if (this.data.mode !== 'chat') {
      this.setData({ mode: 'chat' });
    }
    wx.hideTabBar({ animation: true });
    this.syncTabBar();
  },

  ensureWelcome() {
    const stored = this.getStoredHistory();
    const welcomeMsg = this.buildWelcome();
    const historyMsgs = stored.map(item => ({
      id: ++msgIdSeed,
      role: item.role,
      content: item.content,
      html: this.roleHtml(item.role, item.content)
    }));
    this.setData({ messages: [welcomeMsg, ...historyMsgs] });
  },

  buildWelcome() {
    return {
      id: ++msgIdSeed,
      role: 'assistant',
      content: WELCOME,
      html: markdownToHtml(WELCOME),
      isWelcome: true
    };
  },

  roleHtml(role, content) {
    return role === 'assistant' ? markdownToHtml(content) : escapeHtml(content);
  },

  getStoredHistory() {
    try {
      const v = wx.getStorageSync(STORAGE_KEY);
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  },

  saveStoredHistory(list) {
    try {
      wx.setStorageSync(STORAGE_KEY, list.slice(-50));
    } catch (e) { /* 存储满时静默失败 */ }
  },

  loadRecentPlans() {
    request.get(apiConfig.api.ai.plans, {}, { showError: false })
      .then(res => {
        const list = Array.isArray(res.data) ? res.data : [];
        this.setData({ recentPlans: list.slice(0, 3) });
      })
      .catch(() => { /* 拉取失败不打扰用户 */ });
  },

  ensureLogin() {
    if (this.data.hasToken) return true;
    wx.showModal({
      title: '需要登录',
      content: '登录后才能使用 AI 旅行助手',
      confirmText: '去登录',
      success: (r) => {
        if (r.confirm) {
          wx.navigateTo({ url: '/pages/login/login' });
        }
      }
    });
    return false;
  },

  // ---------- 首页交互 ----------

  onGuideTap() {
    if (!this.ensureLogin()) return;
    wx.navigateTo({ url: '/pages/ask/guide/guide' });
  },

  onPlanTap() {
    if (!this.ensureLogin()) return;
    wx.navigateTo({ url: '/pages/ask/plan/plan' });
  },

  onChatTap() {
    if (!this.ensureLogin()) return;
    this.enterChat();
  },

  onExampleTap(e) {
    if (!this.ensureLogin()) return;
    const q = e.currentTarget.dataset.q;
    this.enterChat();
    this.sendMessage(q);
  },

  // 首页「随便问问」快捷提问
  onHomeAskInput(e) {
    this.setData({ homeAsk: e.detail.value });
  },

  onHomeAskSend() {
    const q = (this.data.homeAsk || '').trim();
    if (!q) {
      wx.showToast({ title: '请输入想问的问题', icon: 'none' });
      return;
    }
    if (!this.ensureLogin()) return;
    this.setData({ homeAsk: '' });
    this.enterChat();
    this.sendMessage(q);
  },

  // 聊天模式分类 chips：点选填入输入框，可修改后发送
  onTopicTap(e) {
    const t = e.currentTarget.dataset.t;
    if (!t) return;
    this.setData({ inputValue: t });
  },

  onLoginTap() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  onRecentPlanTap(e) {
    const item = e.currentTarget.dataset.item;
    if (!item || !item.id) return;
    const url = item.type === 'plan'
      ? '/pages/ask/plan/plan?id=' + item.id
      : '/pages/ask/guide/guide?id=' + item.id;
    wx.navigateTo({ url });
  },

  onAllPlansTap() {
    if (!this.ensureLogin()) return;
    wx.navigateTo({ url: '/pages/ask/plans/plans' });
  },

  onBackHome() {
    this.setData({ mode: 'home' });
    wx.showTabBar({ animation: true });
    this.syncTabBar();
  },

  // ---------- 聊天交互 ----------

  onInput(e) {
    this.setData({ inputValue: e.detail.value });
  },

  onInputBlur() {
    this.setData({ inputFocus: false });
  },

  onInputFocus() {
    this.setData({ inputFocus: true });
  },

  // 发送 / 停止 二合一按钮
  onSendTap() {
    if (this.data.sending) {
      this.onStop();
    } else {
      this.onSend();
    }
  },

  // 取消本次提问：界面立即停止等待，旧请求结果作废（后端请求无法真正中断，结果会被丢弃）
  onStop() {
    this._reqSeq++;
    this.setData({ sending: false });
    wx.showToast({ title: '已停止', icon: 'none' });
  },

  // 点击自己发过的消息：内容填回输入框，可修改后重新提问
  onEditMsg(e) {
    if (e.currentTarget.dataset.role !== 'user') return;
    const c = e.currentTarget.dataset.content;
    if (!c) return;
    this.setData({ inputValue: c, inputFocus: true });
  },

  onSend() {
    const content = (this.data.inputValue || '').trim();
    if (!content) {
      wx.showToast({ title: '请输入想问的问题', icon: 'none' });
      return;
    }
    this.sendMessage(content);
  },

  sendMessage(content) {
    if (this.data.sending) return;
    if (!this.ensureLogin()) return;

    this.enterChat();

    const userMsg = {
      id: ++msgIdSeed,
      role: 'user',
      content,
      html: escapeHtml(content)
    };
    const messages = this.data.messages.concat(userMsg);
    this.setData({
      messages,
      inputValue: '',
      sending: true,
      mode: 'chat',
      scrollIntoView: 'msg-' + userMsg.id
    });
    this.doRequest(content);
  },

  // 实际发请求（sendMessage 与重试共用）
  doRequest(content) {
    const seq = ++this._reqSeq;
    const history = this.getStoredHistory().slice(-12);
    request.post(apiConfig.api.ai.qa, {
      message: content,
      history
    }, { timeout: 65000, retryCount: 0, showError: false })
      .then(res => {
        if (seq !== this._reqSeq) return; // 请求已被取消，丢弃结果
        const reply = res.data && res.data.reply ? res.data.reply : '（AI 没有返回内容，点击重试）';
        const aiMsg = {
          id: ++msgIdSeed,
          role: 'assistant',
          content: reply,
          html: markdownToHtml(reply)
        };
        this.setData({
          messages: this.data.messages.concat(aiMsg),
          sending: false,
          scrollIntoView: 'msg-' + aiMsg.id,
          inputPlaceholder: '继续追问，或换个新问题…'
        });
        const stored = this.getStoredHistory();
        stored.push({ role: 'user', content });
        stored.push({ role: 'assistant', content: reply });
        this.saveStoredHistory(stored);
      })
      .catch(err => {
        if (seq !== this._reqSeq) return; // 请求已被取消，丢弃结果
        const errMsg = {
          id: ++msgIdSeed,
          role: 'assistant',
          content: err.message || '发送失败，点击重试',
          isError: true,
          html: escapeHtml(err.message || '发送失败，点击重试')
        };
        this.setData({
          messages: this.data.messages.concat(errMsg),
          sending: false,
          scrollIntoView: 'msg-' + errMsg.id
        });
      });
  },

  // 错误气泡点击重试：移除错误气泡，重发最后一条用户消息
  onRetryTap() {
    if (this.data.sending) return;
    const msgs = this.data.messages;
    let lastUser = null;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'user') { lastUser = msgs[i]; break; }
    }
    if (!lastUser) return;
    const withoutError = msgs.filter(m => !m.isError);
    this.setData({ messages: withoutError, sending: true });
    this.doRequest(lastUser.content);
  },

  onCopyMsg(e) {
    const content = e.currentTarget.dataset.content;
    if (!content) return;
    wx.setClipboardData({ data: content });
  },

  onClearChat() {
    wx.showModal({
      title: '清空对话',
      content: '确定清空所有聊天记录吗？',
      success: (r) => {
        if (!r.confirm) return;
        wx.removeStorageSync(STORAGE_KEY);
        this.setData({ messages: [this.buildWelcome()] });
        wx.showToast({ title: '已清空', icon: 'success' });
      }
    });
  }
});