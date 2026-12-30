const apiConfig = require('../../config/api.js')
const { get, post } = require('../../utils/request.js')

Page({
  data: {
    points: 0, // 当前积分数
    userLevel: 1, // 用户等级
    levelProgress: 0, // 升级进度百分比
    nextLevelPoints: 100, // 下一等级所需积分
    showPointsChange: false, // 是否显示积分变动动画
    pointsChangeType: 'earn', // 积分变动类型：earn或spend
    pointsChangeValue: 0, // 积分变动值
    totalEarnPoints: 0, // 累计获取积分
    totalSpendPoints: 0, // 累计使用积分
    recentEarnPoints: 0, // 本周获取积分
    expiringPoints: 0, // 即将过期的积分
    expireDays: 0, // 过期天数
    pointsSuggestion: '', // 积分建议
    activeTab: 'tasks',
    exchangeTab: 'coupon',
    filterType: 'all',
    filteredRecords: [],
    dailyTasks: [
      {
        id: 1,
        name: '每日签到',
        description: '每天签到获取积分',
        points: 10,
        icon: '📅',
        status: 'pending'
      },
      {
        id: 7,
        name: '分享产品',
        description: '分享产品到社交平台',
        points: 10,
        icon: '📤',
        status: 'pending'
      }
    ],
    growthTasks: [
      {
        id: 2,
        name: '完善出行偏好',
        description: '完善个人出行偏好信息',
        points: 30,
        icon: '🎯',
        status: 'completed'
      },
      {
        id: 3,
        name: '首次消费',
        description: '完成首次消费',
        points: 50,
        icon: '🛒',
        status: 'completed'
      },
      {
        id: 4,
        name: '邀请好友注册',
        description: '邀请好友注册并完成认证',
        points: 15,
        icon: '👥',
        status: 'pending'
      },
      {
        id: 5,
        name: '邀请好友消费',
        description: '邀请好友完成首次消费',
        points: 30,
        icon: '🎁',
        status: 'pending'
      },
      {
        id: 6,
        name: '评价订单',
        description: '评价已完成的订单',
        points: 10,
        icon: '⭐',
        status: 'pending'
      }
    ],
    exchangeItems: [
      {
        id: 1,
        name: '满100减10元优惠券',
        description: '消费满100元可使用',
        point_cost: 100,
        value: '10元',
        icon: '💵'
      },
      {
        id: 2,
        name: '满300减30元优惠券',
        description: '消费满300元可使用',
        point_cost: 250,
        value: '30元',
        icon: '💵'
      },
      {
        id: 3,
        name: '满500减50元优惠券',
        description: '消费满500元可使用',
        point_cost: 400,
        value: '50元',
        icon: '💵'
      }
    ],
    allExchangeItems: [
      // 优惠券
      {
        id: 1,
        name: '满100减10元优惠券',
        description: '消费满100元可使用',
        point_cost: 100,
        value: '10元',
        type: 'coupon',
        icon: '💵'
      },
      {
        id: 2,
        name: '满300减30元优惠券',
        description: '消费满300元可使用',
        point_cost: 250,
        value: '30元',
        type: 'coupon',
        icon: '💵'
      },
      {
        id: 3,
        name: '满500减50元优惠券',
        description: '消费满500元可使用',
        point_cost: 400,
        value: '50元',
        type: 'coupon',
        icon: '💵'
      },
      // 景区门票
      {
        id: 4,
        name: '黄山景区门票',
        description: '黄山景区成人门票',
        point_cost: 500,
        value: '1张',
        type: 'ticket',
        icon: '🎫'
      },
      {
        id: 5,
        name: '西湖游船票',
        description: '西湖游船成人票',
        point_cost: 200,
        value: '1张',
        type: 'ticket',
        icon: '🚣'
      },
      {
        id: 6,
        name: '张家界天门山门票',
        description: '天门山国家森林公园门票',
        point_cost: 400,
        value: '1张',
        type: 'ticket',
        icon: '🏔️'
      },
      // 酒店房晚
      {
        id: 7,
        name: '经济型酒店房晚',
        description: '全国经济型酒店通用',
        point_cost: 800,
        value: '1晚',
        type: 'hotel',
        icon: '🏨'
      },
      {
        id: 8,
        name: '舒适型酒店房晚',
        description: '全国舒适型酒店通用',
        point_cost: 1500,
        value: '1晚',
        type: 'hotel',
        icon: '🏢'
      },
      // 周边礼品
      {
        id: 9,
        name: '旅行背包',
        description: '轻便旅行背包',
        point_cost: 300,
        value: '1个',
        type: 'gift',
        icon: '🎒'
      },
      {
        id: 10,
        name: '旅行洗漱包',
        description: '便携洗漱包',
        point_cost: 150,
        value: '1个',
        type: 'gift',
        icon: '🧳'
      },
      {
        id: 11,
        name: '旅行颈枕',
        description: '舒适旅行颈枕',
        point_cost: 200,
        value: '1个',
        type: 'gift',
        icon: '😴'
      }
    ],
    records: [
      {
        id: 1,
        title: '每日签到',
        points: 10,
        type: 'earn',
        date: '2024-12-01 08:30'
      },
      {
        id: 2,
        title: '评价订单',
        points: 15,
        type: 'earn',
        date: '2024-11-30 14:20'
      },
      {
        id: 3,
        title: '兑换满100减10元优惠券',
        points: 1000,
        type: 'spend',
        date: '2024-11-28 10:15'
      },
      {
        id: 4,
        title: '首次消费',
        points: 100,
        type: 'earn',
        date: '2024-11-25 16:45'
      },
      {
        id: 5,
        title: '完善出行偏好',
        points: 50,
        type: 'earn',
        date: '2024-11-20 09:10'
      }
    ]
  },

  onLoad: function(options) {
    console.log('积分页面加载');
    // 初始化 filteredRecords 与默认 records 同步
    this.setData({ filteredRecords: this.data.records || [] });
    this._initialLoad = true;
    this.loadPoints();
  },

  onShow: function() {
    // 首次 onShow 与 onLoad 重复，跳过，避免双重请求与动画互相打断
    if (this._initialLoad) {
      this._initialLoad = false;
      return;
    }
    // 后续页面显示时加载最新积分
    this.loadPoints();
  },

  onUnload: function() {
    // 清理动画定时器
    if (this.animateTimer) {
      clearTimeout(this.animateTimer);
      this.animateTimer = null;
    }
  },

  // 数字滚动动画
  animateNumber: function(start, end, duration = 1000) {
    const startTime = Date.now();
    const range = end - start;
    
    // 清除之前的动画定时器
    if (this.animateTimer) {
      clearTimeout(this.animateTimer);
    }
    
    const updateNumber = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // 使用缓动函数使动画更自然
      const easeProgress = 1 - Math.pow(1 - progress, 3);
      const current = Math.floor(start + range * easeProgress);
      
      this.setData({ points: current });

      if (progress < 1) {
        // 降频至约 30fps：数字滚动动画对帧率不敏感，
        // 可将跨线程 setData 次数减半，降低主线程压力
        this.animateTimer = setTimeout(updateNumber, 33);
      } else {
        this.setData({ points: end });
        this.animateTimer = null;
      }
    };
    
    updateNumber();
  },

  // 显示积分变动动画
  showPointsChange: function(type, value) {
    this.setData({
      showPointsChange: true,
      pointsChangeType: type,
      pointsChangeValue: value
    });
    
    // 2秒后隐藏动画
    setTimeout(() => {
      this.setData({ showPointsChange: false });
    }, 2000);
  },

  // 获取等级名称
  getLevelName: function(level) {
    const levelNames = {
      1: '新手',
      2: '进阶',
      3: '熟练',
      4: '专家',
      5: '大师',
      6: '王者'
    };
    return levelNames[level] || '新手';
  },

  // 获取等级权益
  getLevelBenefit: function(level) {
    const benefits = {
      1: '基础兑换权益',
      2: '9.5折优惠',
      3: '9折优惠 + 专属礼品',
      4: '8.5折优惠 + 优先兑换',
      5: '8折优惠 + 生日礼包',
      6: '7.5折优惠 + 专属客服'
    };
    return benefits[level] || '基础兑换权益';
  },

  // 快捷操作 - 跳转到积分兑换
  goToExchange: function() {
    this.setData({ activeTab: 'exchange' });
  },

  // 快捷操作 - 跳转到任务中心
  goToTasks: function() {
    this.setData({ activeTab: 'tasks' });
  },

  // 快捷操作 - 跳转到积分记录
  goToRecords: function() {
    this.setData({ activeTab: 'records' });
  },

  // 显示等级详情
  showLevelDetail: function() {
    const level = this.data.userLevel;
    const levelName = this.getLevelName(level);
    const benefit = this.getLevelBenefit(level);
    const points = this.data.points;
    const nextLevelPoints = this.data.nextLevelPoints;
    const pointsNeeded = nextLevelPoints - points;
    
    wx.showModal({
      title: `${levelName} (Lv.${level})`,
      content: `当前积分: ${points}\n升级还需: ${pointsNeeded} 积分\n等级权益: ${benefit}\n\n等级越高，享受的权益越多哦！`,
      showCancel: false,
      confirmText: '我知道了',
      confirmColor: '#ff6b6b'
    });
  },

  // 生成积分建议
  generatePointsSuggestion: function(points) {
    if (points < 100) {
      return '您的积分较少，建议完成每日任务获取更多积分。';
    } else if (points < 300) {
      return '积分已累积到一定数量，可兑换一些小额优惠券。';
    } else if (points < 600) {
      return '积分充足，建议兑换景区门票或酒店房晚。';
    } else {
      return '积分丰富，可兑换高价值礼品或大额优惠券。';
    }
  },

  // 检查过期积分
  checkExpiringPoints: function() {
    // 模拟过期积分数据
    const expiringPoints = Math.floor(Math.random() * 200);
    const expireDays = Math.floor(Math.random() * 30) + 1;
    
    return {
      expiringPoints: expiringPoints,
      expireDays: expireDays
    };
  },

  // 计算用户等级和升级进度
  calculateLevel: function(points) {
    // 等级规则：每100积分升1级
    const level = Math.floor(points / 100) + 1;
    const nextLevelPoints = level * 100;
    const progress = ((points % 100) / 100) * 100;
    
    this.setData({
      userLevel: level,
      nextLevelPoints: nextLevelPoints,
      levelProgress: progress
    });
  },

  getCurrentUserId: function() {
    const app = getApp()
    const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo')
    return userInfo && userInfo.id ? userInfo.id : 1
  },

  loadPoints: function() {
    const userId = this.getCurrentUserId()
    
    wx.showLoading({
      title: '加载中...',
      mask: true
    });
    
    const loadFromCache = (errorMsg) => {
      wx.hideLoading();
      if (errorMsg) {
        console.error('获取积分失败:', errorMsg);
        wx.showToast({
          title: '网络连接失败，使用缓存积分',
          icon: 'none',
          duration: 2000
        });
      }
      const points = wx.getStorageSync('userPoints') || 1500;
      const oldPoints = this.data.points;
      this.calculateLevel(points);
      this.animateNumber(oldPoints, points);
      
      const totalEarnPoints = points + 200;
      const totalSpendPoints = 200;
      const recentEarnPoints = 50;
      
      const pointsSuggestion = this.generatePointsSuggestion(points);
      const { expiringPoints, expireDays } = this.checkExpiringPoints();
      
      this.setData({
        totalEarnPoints: totalEarnPoints,
        totalSpendPoints: totalSpendPoints,
        recentEarnPoints: recentEarnPoints,
        pointsSuggestion: pointsSuggestion,
        expiringPoints: expiringPoints,
        expireDays: expireDays
      });
    };
    
    get(apiConfig.api.points(userId))
      .then((res) => {
        wx.hideLoading();
        if (res.data && res.data.status === 'ok') {
          const formattedRecords = (res.data.records || []).map(record => ({
            id: record.id,
            title: record.reason,
            points: record.points,
            type: record.type === 1 ? 'earn' : record.type === 2 ? 'spend' : 'expire',
            date: record.created_at
          }));
          
          const oldPoints = this.data.points;
          this.calculateLevel(res.data.points);
          wx.setStorageSync('userPoints', res.data.points);
          this.animateNumber(oldPoints, res.data.points);
          
          const totalEarnPoints = res.data.totalEarnPoints || res.data.points + 200;
          const totalSpendPoints = res.data.totalSpendPoints || 200;
          const recentEarnPoints = res.data.recentEarnPoints || 50;
          
          const pointsSuggestion = this.generatePointsSuggestion(res.data.points);
          const { expiringPoints, expireDays } = this.checkExpiringPoints();
          
          this.setData({
            records: formattedRecords,
            filteredRecords: formattedRecords,
            totalEarnPoints: totalEarnPoints,
            totalSpendPoints: totalSpendPoints,
            recentEarnPoints: recentEarnPoints,
            pointsSuggestion: pointsSuggestion,
            expiringPoints: expiringPoints,
            expireDays: expireDays
          });
        } else {
          const errorMsg = (res.data && res.data.message) || '获取积分失败';
          wx.showToast({
            title: errorMsg,
            icon: 'none',
            duration: 2000
          });
          loadFromCache(null);
        }
      })
      .catch((error) => {
        loadFromCache(error);
      });
  },

  // 切换功能标签
  switchTab: function(e) {
    const tab = e.currentTarget.dataset.tab;
    this.setData({
      activeTab: tab
    });
  },

  // 切换兑换分类标签
  switchExchangeTab: function(e) {
    const tab = e.currentTarget.dataset.tab;
    this.setData({
      exchangeTab: tab
    });
    // 筛选兑换物品
    this.filterExchangeItems(tab);
  },

  // 筛选兑换物品
  filterExchangeItems: function(type) {
    const filteredItems = this.data.allExchangeItems.filter(item => item.type === type);
    this.setData({
      exchangeItems: filteredItems
    });
  },

  // 切换记录筛选
  switchFilter: function(e) {
    const type = e.currentTarget.dataset.type;
    const filteredRecords = this.getFilteredRecordsByType(type);
    this.setData({
      filterType: type,
      filteredRecords: filteredRecords
    });
  },

  // 根据筛选类型获取积分记录
  getFilteredRecordsByType: function(filterType) {
    const { records } = this.data;
    if (!Array.isArray(records)) return [];
    if (filterType === 'all') return records;
    return records.filter(r => r && r.type === filterType);
  },

  completeTask: function(e) {
    const taskId = e.currentTarget.dataset.id;
    const userId = this.getCurrentUserId();
    
    post(apiConfig.api.tasksComplete, {
      userId: userId,
      taskId: taskId
    })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          wx.showToast({
            title: '任务完成',
            icon: 'success',
            duration: 1500
          });

          let dailyTasks = this.data.dailyTasks;
          let growthTasks = this.data.growthTasks;
          
          dailyTasks = dailyTasks.map(task => {
            if (task.id === taskId) {
              return { ...task, status: 'completed' };
            }
            return task;
          });
          
          growthTasks = growthTasks.map(task => {
            if (task.id === taskId) {
              return { ...task, status: 'completed' };
            }
            return task;
          });

          const oldPoints = this.data.points;
          const pointsChange = res.data.points - oldPoints;
          this.calculateLevel(res.data.points);
          wx.setStorageSync('userPoints', res.data.points);
          this.animateNumber(oldPoints, res.data.points);
          this.showPointsChange('earn', pointsChange);
          this.setData({
            dailyTasks: dailyTasks,
            growthTasks: growthTasks
          });
        } else {
          wx.showToast({
            title: (res.data && res.data.message) || '任务完成失败',
            icon: 'none',
            duration: 2000
          });
        }
      })
      .catch((error) => {
        console.error('完成任务失败:', error);
        this.simulateCompleteTask(taskId);
      });
  },

  // 模拟完成任务（后端API不可用时）
  simulateCompleteTask: function(taskId) {
    wx.showToast({
      title: '任务完成',
      icon: 'success',
      duration: 1500
    });

    // 更新任务状态
    let dailyTasks = Array.isArray(this.data.dailyTasks) ? this.data.dailyTasks : [];
    let growthTasks = Array.isArray(this.data.growthTasks) ? this.data.growthTasks : [];
    
    dailyTasks = dailyTasks.map(task => {
      if (task.id === taskId) {
        return { ...task, status: 'completed' };
      }
      return task;
    });
    
    growthTasks = growthTasks.map(task => {
      if (task.id === taskId) {
        return { ...task, status: 'completed' };
      }
      return task;
    });

    // 增加积分
    const task = [...dailyTasks, ...growthTasks].find(task => task.id === taskId);
    if (task) {
        const newPoints = this.data.points + task.points;
        const oldPoints = this.data.points;
        const pointsChange = task.points;
        wx.setStorageSync('userPoints', newPoints);
        // 重新计算等级和升级进度
        this.calculateLevel(newPoints);
        // 使用数字滚动动画更新积分
        this.animateNumber(oldPoints, newPoints);
        // 显示积分变动动画
        this.showPointsChange('earn', pointsChange);
      }

    this.setData({
      dailyTasks: dailyTasks,
      growthTasks: growthTasks
    });
  },

  // 点击兑换商品
  onExchangeItemTap: function(e) {
    const item = e.currentTarget.dataset.item;
    const currentPoints = this.data.points;
    
    // 检查积分是否足够
    if (currentPoints < item.point_cost) {
      wx.showToast({
        title: '积分不足',
        icon: 'none',
        duration: 2000
      });
      return;
    }
    
    // 显示兑换确认弹窗
    wx.showModal({
      title: '确认兑换',
      content: `是否使用 ${item.point_cost} 积分兑换 ${item.name}？`,
      success: (res) => {
        if (res.confirm) {
          // 执行兑换逻辑
          this.exchangeItem(item);
        }
      }
    });
  },

  exchangeItem: function(item) {
    const userId = this.getCurrentUserId();
    
    post(apiConfig.api.pointsExchange, {
      userId: userId,
      itemId: item.id,
      itemName: item.name,
      pointCost: item.point_cost
    })
      .then((res) => {
        if (res.data && res.data.status === 'ok') {
          const oldPoints = this.data.points;
          const pointsChange = oldPoints - res.data.points;
          this.calculateLevel(res.data.points);
          wx.setStorageSync('userPoints', res.data.points);
          this.animateNumber(oldPoints, res.data.points);
          this.showPointsChange('spend', pointsChange);
          
          wx.showToast({
            title: '兑换成功',
            icon: 'success',
            duration: 2000
          });
        } else {
          wx.showToast({
            title: (res.data && res.data.message) || '兑换失败',
            icon: 'none',
            duration: 2000
          });
        }
      })
      .catch((error) => {
        console.error('兑换失败:', error);
        this.simulateExchangeItem(item);
      });
  },

  // 模拟兑换（后端API不可用时）
  simulateExchangeItem: function(item) {
    // 扣除积分
    const newPoints = this.data.points - item.point_cost;
    this.setData({
      points: newPoints
    });
    
    // 保存积分到缓存
    wx.setStorageSync('userPoints', newPoints);
    
    // 显示兑换成功提示
    wx.showToast({
      title: '兑换成功',
      icon: 'success',
      duration: 2000
    });
    
    console.log(`兑换成功：${item.name}，消耗 ${item.point_cost} 积分`);
  },



  // 获取筛选后的记录
  getFilteredRecords: function() {
    const { records, filterType } = this.data;
    
    if (filterType === 'all') {
      return records;
    } else {
      return records.filter(record => {
        // 将后端的数字类型转换为前端的字符串类型
        const recordType = record.type === 1 ? 'earn' : record.type === 2 ? 'spend' : 'expire';
        return recordType === filterType;
      });
    }
  },
});