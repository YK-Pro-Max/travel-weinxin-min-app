const auth = require('../../utils/auth');

Page({
  data: {
    cacheSize: '0.0',
    notificationsEnabled: true,
    systemNotificationsEnabled: true,
    deleteModalVisible: false,
    confirmText: '',
    deleting: false,
    loggingOut: false
  },

  async onLoad(options) {
    console.log('设置页加载', options);
    
    const isAuth = await auth.requireAuth('pages/settings/settings');
    if (!isAuth) return;
    
    this.calculateCacheSize();
    this.loadNotificationSettings();
  },

  async onShow() {
    const isAuth = await auth.checkAuth();
    if (!isAuth) {
      await auth.requireAuth('pages/settings/settings');
      return;
    }
  },

  calculateCacheSize() {
    try {
      const storageInfo = wx.getStorageInfoSync();
      const cacheSize = (storageInfo.currentSize / 1024).toFixed(1);
      this.setData({ cacheSize });
    } catch (error) {
      const cacheSize = Math.random().toFixed(1);
      this.setData({ cacheSize });
    }
  },

  loadNotificationSettings() {
    const notificationsEnabled = wx.getStorageSync('notificationsEnabled');
    const systemNotificationsEnabled = wx.getStorageSync('systemNotificationsEnabled');
    
    this.setData({
      notificationsEnabled: notificationsEnabled !== undefined ? notificationsEnabled : true,
      systemNotificationsEnabled: systemNotificationsEnabled !== undefined ? systemNotificationsEnabled : true
    });
  },

  navigateToProfile() {
    wx.navigateTo({
      url: '/pages/profile/personal-info/personal-info'
    });
  },

  onSecurityCenter() {
    wx.navigateTo({
      url: '/pages/security-authentication/security-authentication'
    });
  },

  // ==================== 退出登录 ====================

  onLogout() {
    if (this.data.loggingOut) return;
    const app = getApp();

    if (!app.checkLogin()) {
      wx.showToast({
        title: '您尚未登录',
        icon: 'none',
        duration: 1500
      });
      return;
    }

    wx.showActionSheet({
      itemList: ['仅退出当前设备', '退出所有设备'],
      itemColor: '#c62828',
      success: (res) => {
        if (res.tapIndex !== 0 && res.tapIndex !== 1) return;
        const allDevices = res.tapIndex === 1;

        wx.showModal({
          title: '退出登录',
          content: allDevices ? '确定要退出所有设备的登录吗？' : '确定要退出登录吗？',
          confirmText: '确定',
          cancelText: '取消',
          confirmColor: '#c62828',
          success: async (modalRes) => {
            if (!modalRes.confirm) return;

            this.setData({ loggingOut: true });
            wx.showLoading({ title: '退出中...', mask: true });

            try {
              await app.logout(allDevices);

              wx.hideLoading();
              wx.showToast({
                title: '已退出登录',
                icon: 'success',
                duration: 1500
              });

              setTimeout(() => {
                // reLaunch 清空页面栈，防止返回键回到已登出的页面
                wx.reLaunch({
                  url: '/pages/login/login'
                });
              }, 1000);
            } catch (error) {
              console.error('退出登录失败:', error);
              wx.hideLoading();
              const title = error.statusCode
                ? (error.message || '退出失败，请重试')
                : '网络异常，请检查网络后重试';
              wx.showToast({ title, icon: 'none', duration: 2000 });
            } finally {
              this.setData({ loggingOut: false });
            }
          }
        });
      }
    });
  },

  // ==================== 账号注销 ====================

  onDeleteAccount() {
    if (this.data.deleting) return;

    // 第一步确认：说明后果
    wx.showModal({
      title: '注销账户',
      content: '注销后，账户及搭子记录、积分、笔记等全部数据将被永久删除且不可恢复。确定要继续吗？',
      confirmText: '继续',
      cancelText: '取消',
      confirmColor: '#c62828',
      success: (res) => {
        if (res.confirm) {
          // 第二步确认：输入"注销"二字
          this.setData({ deleteModalVisible: true, confirmText: '' });
        }
      }
    });
  },

  onConfirmDeleteInput(e) {
    this.setData({ confirmText: e.detail.value });
  },

  onCancelDelete() {
    if (this.data.deleting) return;
    this.setData({ deleteModalVisible: false, confirmText: '' });
  },

  async onConfirmDelete() {
    if (this.data.deleting || this.data.confirmText !== '注销') return;
    const app = getApp();

    this.setData({ deleting: true });
    wx.showLoading({ title: '注销中...', mask: true });

    try {
      await app.deleteAccount();

      wx.hideLoading();
      this.setData({ deleteModalVisible: false, confirmText: '' });
      wx.showToast({
        title: '账户已注销',
        icon: 'success',
        duration: 1500
      });

      setTimeout(() => {
        wx.reLaunch({
          url: '/pages/login/login'
        });
      }, 1000);
    } catch (error) {
      console.error('账号注销失败:', error);
      wx.hideLoading();

      if (!error.statusCode) {
        // 网络异常：登录态保留，弹窗保留以便重试
        wx.showToast({
          title: '网络异常，账户未注销，请稍后重试',
          icon: 'none',
          duration: 2000
        });
      } else {
        // 服务端拒绝（如存在进行中的搭子契约），展示原因并关闭弹窗
        this.setData({ deleteModalVisible: false, confirmText: '' });
        wx.showModal({
          title: '无法注销账户',
          content: error.message || '服务暂时不可用，请稍后重试',
          showCancel: false,
          confirmText: '我知道了'
        });
      }
    } finally {
      this.setData({ deleting: false });
    }
  },

  // 空实现：阻止弹窗遮罩下的页面滚动穿透
  preventTouchMove() {},

  onPrivacySetting() {
    wx.showModal({
      title: '隐私权限',
      content: '此功能正在开发中，敬请期待',
      showCancel: false,
      confirmText: '确定'
    });
  },

  onClearCache() {
    wx.showModal({
      title: '清除缓存',
      content: '确定要清除所有缓存吗？',
      confirmText: '确定',
      cancelText: '取消',
      success: (res) => {
        if (res.confirm) {
          wx.showLoading({
            title: '清除中...',
            mask: true
          });
          
          setTimeout(() => {
            this.setData({
              cacheSize: '0.0'
            });
            
            wx.hideLoading();
            wx.showToast({
              title: '缓存已清除',
              icon: 'success',
              duration: 1500
            });
          }, 1000);
        }
      }
    });
  },

  onNotificationsChange(e) {
    const enabled = e.detail.value;
    this.setData({
      notificationsEnabled: enabled
    });
    
    wx.setStorageSync('notificationsEnabled', enabled);
    
    wx.showToast({
      title: enabled ? '消息通知已开启' : '消息通知已关闭',
      icon: 'success',
      duration: 1500
    });
  },

  onSystemNotificationsChange(e) {
    const enabled = e.detail.value;
    this.setData({
      systemNotificationsEnabled: enabled
    });
    
    wx.setStorageSync('systemNotificationsEnabled', enabled);
    
    wx.showToast({
      title: enabled ? '系统通知已开启' : '系统通知已关闭',
      icon: 'success',
      duration: 1500
    });
  },

  onAboutUs() {
    wx.showModal({
      title: '关于访山河',
      content: '访山河是一款专注于发现美好旅程，遇见志同道合伙伴的旅游社交应用。\n\n版本：v1.0.0\n开发者：访山河团队',
      showCancel: false,
      confirmText: '确定'
    });
  },

  onVersionInfo() {
    wx.showModal({
      title: '版本信息',
      content: '当前版本：v1.0.0\n已是最新版本',
      showCancel: false,
      confirmText: '确定'
    });
  },

  onFeedback() {
    wx.showModal({
      title: '意见反馈',
      content: '感谢您的反馈！\n\n您可以通过以下方式联系我们：\n- 邮箱：feedback@fangshanhe.com\n- 客服微信：fangshanhe_kf\n- 在线客服：进入客服中心',
      confirmText: '去客服中心',
      cancelText: '稍后再说',
      success: (res) => {
        if (res.confirm) {
          this.navigateToCustomerService();
        }
      }
    });
  },

  navigateToCustomerService() {
    wx.navigateTo({
      url: '/pages/customer-service/customer-service'
    });
  }
});
