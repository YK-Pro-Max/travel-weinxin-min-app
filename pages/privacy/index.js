// pages/privacy/index.js
Page({
  data: {
    statusBarHeight: 0,
    navBarHeight: 44
  },

  onLoad() {
    // 优先新版 getWindowInfo（getSystemInfoSync 已废弃）；老基础库回退旧接口
    const winInfo = (typeof wx.getWindowInfo === 'function')
      ? wx.getWindowInfo()
      : (typeof wx.getSystemInfoSync === 'function' ? wx.getSystemInfoSync() : {});
    const sysInfo = wx.getStorageSync('systemInfo') || winInfo;
    this.setData({
      statusBarHeight: sysInfo.statusBarHeight || 20,
      navBarHeight: 44
    });
  },

  goBack() {
    wx.navigateBack({
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' });
      }
    });
  }
});