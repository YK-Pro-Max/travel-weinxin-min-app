// real-name-auth.js
Page({
  data: {
    realName: '',  // 真实姓名
    idCard: '',    // 身份证号
    isSubmitting: false  // 是否正在提交
  },
  
  onLoad() {
    console.log('实名认证页面加载');
  },
  
  // 返回上一页
  onBack() {
    wx.navigateBack({
      delta: 1  // 返回上一页
    });
  },
  
  // 处理姓名输入
  onRealNameInput(e) {
    this.setData({
      realName: e.detail.value.trim()
    });
  },
  
  // 处理身份证号输入
  onIdCardInput(e) {
    this.setData({
      idCard: e.detail.value.trim()
    });
  },
  
  // 验证身份证号格式
  validateIdCard(idCard) {
    // 简单的身份证号格式验证（18位）
    const reg = /^[1-9]\d{5}(18|19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dXx]$/;
    return reg.test(idCard);
  },
  
  // 提交认证
  onSubmitAuth() {
    const { realName, idCard } = this.data;
    
    // 验证表单
    if (!realName) {
      wx.showToast({
        title: '请输入真实姓名',
        icon: 'none'
      });
      return;
    }
    
    if (!idCard) {
      wx.showToast({
        title: '请输入身份证号码',
        icon: 'none'
      });
      return;
    }
    
    // 验证身份证号格式
    if (!this.validateIdCard(idCard)) {
      wx.showToast({
        title: '请输入有效的身份证号码',
        icon: 'none'
      });
      return;
    }
    
    // 设置提交中状态
    this.setData({
      isSubmitting: true
    });
    
    // 模拟提交认证请求
    setTimeout(() => {
      // 更新用户认证状态
      const app = getApp();
      const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo') || {};
      
      // 更新用户信息
      const updatedUserInfo = {
        ...userInfo,
        isAuthenticated: true,
        realName: realName,
        idCard: idCard  // 实际项目中应加密存储
      };
      
      // 保存到全局数据
      app.globalData.userInfo = updatedUserInfo;
      
      // 保存到本地存储
      wx.setStorageSync('userInfo', updatedUserInfo);
      
      // 显示成功提示
      wx.showToast({
        title: '实名认证成功',
        icon: 'success',
        duration: 1500,
        success: () => {
          // 延迟返回上一页，确保用户看到成功提示
          setTimeout(() => {
            wx.navigateBack({
              delta: 2  // 返回上一页（安全认证页）
            });
          }, 1500);
        }
      });
    }, 1500);
  }
});