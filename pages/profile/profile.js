// profile.js
const auth = require('../../utils/auth');
const notify = require('../../utils/notify');
const { resolveImageUrl } = require('../../utils/image');
const { get } = require('../../utils/request.js');
const apiConfig = require('../../config/api.js');

Page({
  data: {
    isAdmin: false,
    msgUnread: 0,
    userInfo: {
      name: '游客',
      avatar: '',
      isAuthenticated: false,
      ugc: {
        photos: 0,
        videos: 0
      }
    },
    stats: {
      trips: 0,
      friends: 0,
      points: 0
    },
    loggingOut: false
  },

  async onLoad(options) {
    console.log('个人中心页加载', options);

    // 标记首次加载：onShow 中跳过与 onLoad 重复的校验与渲染
    this._initialLoad = true;

    const isAuth = await auth.requireAuth('pages/profile/profile');
    if (!isAuth) return;

    if (options.userInfo) {
      try {
        const userInfo = JSON.parse(decodeURIComponent(options.userInfo));
        this.setData({
          userInfo: {
            ...this.data.userInfo,
            ...userInfo,
            avatar: resolveImageUrl(userInfo.avatar || this.data.userInfo.avatar)
          }
        });
      } catch (error) {
        console.error('解析用户信息参数失败:', error);
      }
    } else {
      this.loadUserInfo();
    }

    // 首次进入同步「我的作品」数量（onShow 首次会被 _initialLoad 跳过）
    this.loadWorksStats();

    // 设置跨页面事件监听
    this.setupEventListeners();
  },

  onLogoutKeydown(e) {
    if (e.keyCode === 13 || e.keyCode === 32) {
      e.preventDefault();
      this.onLogout();
    }
  },
  
  setupEventListeners() {
    // 跨页面事件监听（预留扩展）
  },

  onUnload() {},
  
  // 获取当前登录用户ID
  getCurrentUserId() {
    const app = getApp();
    const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo');
    if (userInfo && userInfo.id) {
      return userInfo.id;
    }
    return null;
  },
  
  async onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      const tabBar = this.getTabBar();
      if (tabBar.data.selected !== 4) {
        tabBar.setData({ selected: 4 });
      }
    }

    // 订阅未读消息数变化，同步"我的消息"入口角标
    if (this._offUnread) this._offUnread();
    this._offUnread = notify.onUnreadChange((count) => {
      this.setData({ msgUnread: count });
    });
    this.setData({ msgUnread: notify.getUnreadCount() });
    if (this.data.userInfo.isAuthenticated) {
      notify.refreshUnread();
    }

    // 首次 onShow 与 onLoad 重复，跳过，避免重复校验与重复渲染
    if (this._initialLoad) {
      this._initialLoad = false;
      return;
    }

    // 管理员身份校验结果缓存 60 秒，避免每次 onShow 都请求后端
    if (!this._adminCheckTime || Date.now() - this._adminCheckTime > 60 * 1000) {
      auth.checkAdminAuth().then((isAdmin) => {
        this._adminCheckTime = Date.now();
        this.setData({ isAdmin });
      });
    }

    const isAuth = await auth.checkAuth();
    if (!isAuth) {
      await auth.requireAuth('pages/profile/profile');
      return;
    }

    this.loadUserInfo();
    this.loadPoints();
    this.loadWorksStats();

    // 学生认证状态实时刷新：登录缓存的 isAuthenticated 是静态快照，
    // 管理端审核通过后靠这里带回最新状态并回填用户档案
    auth.fetchStudentAuthStatus().then((authData) => {
      const isAuthed = !!(authData && authData.status === 'approved');
      if (isAuthed !== !!this.data.userInfo.isAuthenticated) {
        this.setData({ 'userInfo.isAuthenticated': isAuthed });
      }
    });
  },

  onHide() {
    if (this._offUnread) {
      this._offUnread();
      this._offUnread = null;
    }
  },

  onUnload() {
    this.onHide();
  },

  loadUserInfo() {
    const userInfo = wx.getStorageSync('userInfo');
    const app = getApp();
    let currentUserInfo = app.globalData.userInfo || userInfo || this.data.userInfo;

    console.log('当前用户信息:', currentUserInfo);

    this.setData({
      userInfo: {
        ...currentUserInfo,
        avatar: resolveImageUrl(currentUserInfo.avatar)
      }
    });
  },
  
  loadPoints() {
    const points = wx.getStorageSync('userPoints') || 0;
    this.setData({
      'stats.points': points
    });
  },

  // 同步「我的作品」数量（图文/视频），与后端已发布笔记保持一致
  async loadWorksStats() {
    try {
      const res = await get(apiConfig.api.notes.mine);
      if (res.data && res.data.status === 'ok') {
        const stats = (res.data.data || {}).stats || {};
        const photos = stats.photos || 0;
        const videos = stats.videos || 0;
        this.setData({
          'userInfo.ugc.photos': photos,
          'userInfo.ugc.videos': videos
        });
        // 同步到全局与本地存储，保持其他页面读取一致
        const app = getApp();
        const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo');
        if (userInfo) {
          userInfo.ugc = { ...(userInfo.ugc || {}), photos, videos };
          app.globalData.userInfo = userInfo;
          wx.setStorageSync('userInfo', userInfo);
        }
      }
    } catch (e) {
      // 统计同步失败不打断页面展示
      console.error('同步作品数量失败:', e);
    }
  },
  
  // 登录注册
  onLoginRegister() {
    console.log('登录注册')
    // 跳转到登录页面
    wx.redirectTo({
      url: '/pages/login/login?redirect=/pages/profile/profile'
    })
  },

  // 菜单点击事件
  onMenuItemTap(e) {
    const item = e.currentTarget.dataset.item
    console.log('菜单点击:', item)
    
    switch (item) {
      case 'points':
        // 跳转到积分页面
        wx.navigateTo({
          url: '/pages/points/points'
        })
        break
      case 'orders':
        // 跳转到订单页面
        wx.navigateTo({
          url: '/pages/orders/orders'
        })
        break
      case 'messages':
        // 跳转到消息页面
        wx.navigateTo({
          url: '/pages/messages/messages'
        })
        break
      case 'ugc-works':
        // 跳转到我的作品页面
        wx.navigateTo({
          url: '/pages/ugc-works/ugc-works'
        })
        break
      case 'settings':
        // 跳转到设置页面
        wx.navigateTo({
          url: '/pages/settings/settings'
        })
        break
      case 'university-cooperation':
        // 跳转到高校合作页面
        wx.navigateTo({
          url: '/pages/university-cooperation/university-cooperation'
        })
        break
      case 'security-authentication':
        // 跳转到安全认证页面
        wx.navigateTo({
          url: '/pages/security-authentication/security-authentication'
        })
        break
      case 'audit':
        // 跳转到任务审核页面
        wx.navigateTo({
          url: '/pages/audit/audit'
        })
        break
      case 'customer-service':
        // 跳转到客服页面
        wx.navigateTo({
          url: '/pages/customer-service/customer-service'
        })
        break
      default:
        wx.showToast({
          title: '功能开发中',
          icon: 'none'
        })
    }
  },



  // 跳转到个人信息页面
  onEditProfile() {
    wx.navigateTo({
      url: '/pages/profile/personal-info/personal-info'
    })
  },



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
      itemColor: '#ff6b6b',
      success: (res) => {
        if (res.tapIndex !== 0 && res.tapIndex !== 1) return;
        const allDevices = res.tapIndex === 1;

        wx.showModal({
          title: '退出登录',
          content: allDevices ? '确定要退出所有设备的登录吗？' : '确定要退出登录吗？',
          confirmText: '确定',
          cancelText: '取消',
          confirmColor: '#ff6b6b',
          success: async (modalRes) => {
            if (!modalRes.confirm) return;

            this.setData({ loggingOut: true });
            wx.showLoading({ title: '退出中...', mask: true });

            try {
              await app.logout(allDevices);

              this.setData({
                userInfo: {
                  name: '游客',
                  avatar: '',
                  isAuthenticated: false,
                  ugc: {
                    photos: 0,
                    videos: 0
                  }
                },
                stats: {
                  trips: 0,
                  friends: 0,
                  points: 0
                }
              });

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
              wx.hideLoading();
              console.error('退出登录失败:', error);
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
  }
})