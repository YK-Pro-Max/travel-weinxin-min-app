Component({
  data: {
    selected: 0,
    hide: false, // 由页面通过 getTabBar().setData 控制：先行页聊天模式隐藏，避免遮挡输入栏
    color: '#666666',
    selectedColor: '#4CAF50',
    list: [
      { 
        text: '发现', 
        pagePath: 'pages/index/index', 
        showBadge: false, 
        badgeCount: 0,
        iconType: 'discover'
      },
      { 
        text: '搭子', 
        pagePath: 'pages/match/match', 
        showBadge: false, 
        badgeCount: 0,
        iconType: 'match'
      },
      { 
        text: '商城', 
        pagePath: 'pages/mall/mall', 
        showBadge: false, 
        badgeCount: 0,
        iconType: 'mall'
      },
      { 
        text: '先行', 
        pagePath: 'pages/ask/ask', 
        showBadge: false, 
        badgeCount: 0,
        iconType: 'ask'
      },
      { 
        text: '我的', 
        pagePath: 'pages/profile/profile', 
        showBadge: false, 
        badgeCount: 0,
        iconType: 'profile'
      }
    ]
  },
  attached() {
    // 初始化时设置当前选中项
    this.updateCurrentTab();
  },
  methods: {
    updateCurrentTab() {
      const pages = getCurrentPages();
      if (pages.length > 0) {
        const currentPage = pages[pages.length - 1];
        const currentPath = currentPage.route;
        
        // 查找当前页面在tabBar列表中的索引
        const index = this.data.list.findIndex(item => item.pagePath === currentPath);
        if (index !== -1 && this.data.selected !== index) {
          this.setData({
            selected: index
          });
        }
      }
    },
    
    switchTab(e) {
      const data = e.currentTarget.dataset;
      const path = data.path;
      const index = data.index;
      
      // 如果没有路径，直接返回
      if (!path) {
        console.error('Tab path is undefined');
        return;
      }
      
      // 如果点击的是当前已选中的tab，则不执行切换
      if (this.data.selected === index) {
        return;
      }
      
      // 添加点击动画效果
      this.triggerAnimation(index);
      
      // 更新选中状态
      this.setData({
        selected: index
      });
      
      // 切换页面
      wx.switchTab({
        url: '/' + path,
        success: () => {
          console.log('Tab switch success');
        },
        fail: (err) => {
          console.error('Tab switch failed:', err);
        }
      });
    },
    
    triggerAnimation(index) {
      // 这里可以添加自定义的动画逻辑
      // 例如，给选中的tab添加一个弹跳效果
      const tabItem = this.selectComponent(`.tab-item-${index}`);
      if (tabItem) {
        // 可以在这里触发组件内部的动画
      }
    },
    
    // 外部调用方法：更新角标（按路径更新单项，避免全量重传 list 数组）
    updateBadge(index, count) {
      this.setData({
        [`list[${index}].showBadge`]: count > 0,
        [`list[${index}].badgeCount`]: count
      });
    },

    // 外部调用方法：重置所有角标（仅更新变化的项）
    resetBadges() {
      const update = {};
      this.data.list.forEach((item, i) => {
        if (item.showBadge || item.badgeCount !== 0) {
          update[`list[${i}].showBadge`] = false;
          update[`list[${i}].badgeCount`] = 0;
        }
      });
      if (Object.keys(update).length > 0) {
        this.setData(update);
      }
    }
  }
});