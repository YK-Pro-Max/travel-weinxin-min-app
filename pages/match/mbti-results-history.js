// mbti-results-history.js
Page({
  data: {
    testResults: [],
    mbtiTypes: {
      'ISTJ': { desc: '物流师型人格' },
      'ISFJ': { desc: '守卫者型人格' },
      'INFJ': { desc: '倡导者型人格' },
      'INTJ': { desc: '建筑师型人格' },
      'ISTP': { desc: '鉴赏家型人格' },
      'ISFP': { desc: '探险家型人格' },
      'INFP': { desc: '调停者型人格' },
      'INTP': { desc: '逻辑学家型人格' },
      'ESTP': { desc: '企业家型人格' },
      'ESFP': { desc: '表演者型人格' },
      'ENFP': { desc: '竞选者型人格' },
      'ENTP': { desc: '辩论家型人格' },
      'ESTJ': { desc: '执行官型人格' },
      'ESFJ': { desc: '领事型人格' },
      'ENFJ': { desc: '主人公型人格' },
      'ENTJ': { desc: '指挥官型人格' }
    }
  },
  
  onLoad() {
    console.log('MBTI测试结果历史页面加载')
    this.loadTestResults()
  },
  
  loadTestResults() {
    // 从本地存储获取历史测试结果
    const testResults = wx.getStorageSync('mbtiTestResults') || []
    
    // 按时间倒序排列
    testResults.sort((a, b) => b.timestamp - a.timestamp)
    
    this.setData({
      testResults: testResults
    })
  },
  
  onViewDetail(e) {
    const result = e.currentTarget.dataset.result
    
    wx.navigateTo({
      url: '/pages/match/mbti-result?mbti=' + result.mbti + '&history=true'
    })
  },
  
  onBack() {
    wx.navigateBack()
  }
})