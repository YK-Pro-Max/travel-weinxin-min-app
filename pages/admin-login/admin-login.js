// pages/admin-login/admin-login.js
// 管理员登录页面
const auth = require('../../utils/auth.js');

Page({
  data: {
    username: '',
    password: '',
    isSubmitting: false,
    errorMessage: ''
  },

  onUsernameInput(e) {
    this.setData({ username: e.detail.value, errorMessage: '' });
  },

  onPasswordInput(e) {
    this.setData({ password: e.detail.value, errorMessage: '' });
  },

  async handleLogin() {
    const username = this.data.username.trim();
    const password = this.data.password;

    if (!username) {
      this.setData({ errorMessage: '请输入管理员用户名' });
      return;
    }
    if (!password) {
      this.setData({ errorMessage: '请输入密码' });
      return;
    }

    if (this.data.isSubmitting) return;
    this.setData({ isSubmitting: true, errorMessage: '' });

    const result = await auth.adminLogin(username, password);

    this.setData({ isSubmitting: false });

    if (result.success) {
      wx.showToast({ title: '登录成功', icon: 'success' });
      setTimeout(() => {
        const pages = getCurrentPages();
        if (pages.length > 1) {
          wx.navigateBack();
        } else {
          wx.reLaunch({ url: '/pages/index/index' });
        }
      }, 800);
    } else {
      this.setData({ errorMessage: result.message || '登录失败' });
    }
  }
});
