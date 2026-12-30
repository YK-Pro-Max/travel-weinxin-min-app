// pages/security-authentication/security-authentication.js
const auth = require('../../utils/auth.js');

Page({
  data: {
    userInfo: {},  // 用户信息
    securityLevel: '低',  // 安全等级：低、中、高
    securityLevelColor: '#ff6b6b'  // 安全等级颜色
  },

  onLoad(options) {
    // 页面加载时执行
    console.log('安全认证页面加载', options);
    this.setData({
      from: options.from || '' // 记录来源页面
    });
    this.loadUserInfo();
  },

  async onShow() {
    // 页面显示时重新加载用户信息和计算安全等级
    this.loadUserInfo();

    // 实时拉取学生认证状态：登录缓存的 isStudentAuthenticated 是静态快照，
    // 管理端审核通过后必须从这里刷新（utils/auth 统一实现，含缓存回填）
    try {
      const authData = await auth.fetchStudentAuthStatus();
      if (authData && authData.status === 'approved' && !this.data.userInfo.isStudentAuthenticated) {
        this.setData({ 'userInfo.isStudentAuthenticated': true });
        this.calculateSecurityLevel();
      }
    } catch (e) {
      console.error('刷新学生认证状态失败:', e);
    }

    // 检查认证状态，如果是从同校组队页面过来且已完成学生认证，则跳回同校组队页面
    // （放在刷新之后，用最新状态判断）
    const { userInfo, from } = this.data;
    if (from === 'same-uni-team' && userInfo.isStudentAuthenticated) {
      // 延迟执行跳转，确保用户看到认证成功的状态
      setTimeout(() => {
        wx.navigateTo({
          url: '/pages/match/same-uni-team'
        });
      }, 1000);
    }
  },
  
  // 计算安全等级
  calculateSecurityLevel() {
    const { userInfo } = this.data;
    let level = '低';
    let color = '#ff6b6b';  // 红色表示低
    
    // 根据认证情况计算安全等级
    if (userInfo.isAuthenticated && userInfo.isStudentAuthenticated) {
      // 完成实名认证和学生认证
      level = '高';
      color = '#4CAF50';  // 绿色表示高
    } else if (userInfo.isAuthenticated || userInfo.isStudentAuthenticated) {
      // 完成其中一项认证
      level = '中';
      color = '#ffc107';  // 黄色表示中
    } else {
      // 未完成任何认证
      level = '低';
      color = '#ff6b6b';  // 红色表示低
    }
    
    this.setData({
      securityLevel: level,
      securityLevelColor: color
    });
  },
  
  // 加载用户信息
  loadUserInfo() {
    const app = getApp();
    const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo') || {};
    this.setData({
      userInfo: userInfo
    });
    
    // 计算安全等级
    this.calculateSecurityLevel();
  },
  
  // 返回我的页面
  onBackToProfile() {
    wx.navigateBack({
      delta: 1  // 返回上一页，即我的页面
    });
  },
  
  // 处理认证项目点击
  onAuthItemTap(e) {
    const authType = e.currentTarget.dataset.type;
    
    switch (authType) {
      case 'id-card':
        // 跳转到实名认证页面
        wx.navigateTo({
          url: '/pages/real-name-auth/real-name-auth'
        });
        break;
      case 'student-card':
        // 跳转到学生认证页面
        wx.navigateTo({
          url: '/pages/student-auth/student-auth'
        });
        break;
      default:
        break;
    }
  }
});