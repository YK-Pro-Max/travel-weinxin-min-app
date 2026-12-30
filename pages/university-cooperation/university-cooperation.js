Page({
  data: {
    // 页面数据
  },
  
  onLoad() {
    // 页面加载时执行
    console.log('高校合作页面加载');
  },
  
  // 返回我的页面
  onBackToProfile() {
    wx.navigateBack({
      delta: 1  // 返回上一页，即我的页面
    });
  },
  
  onApplyCooperation() {
    // 申请合作按钮点击事件
    wx.showToast({
      title: '合作申请已提交，我们会尽快与您联系',
      icon: 'success',
      duration: 2000
    });
  }
});