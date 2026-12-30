/**
 * MBTI 性格测试页面（重设计版，规范见 docs/mbti-ui-redesign-spec.md）
 * - 点选即答：选中后 480ms 自动切题（期间可改选或点上一题打断），交互次数减半
 * - 维度过渡改为非阻塞顶部横幅（1.6s 自动收起，期间可继续作答）
 * - 品牌绿锚点 + 四维度功能标识色（S/N 由翠绿调整为紫色，避免与品牌绿同色相）
 * - 自动保存 & 恢复进度（沿用 unfinishedMBTITest / userMBTI / mbtiTestResults）
 */

// ========== 维度名称配置（颜色令牌由 wxss 的 chip-*/badge-* 类承载） ==========
const DIMENSION_THEMES = {
  EI: { name: '外向 / 内向', shortName: 'E/I' },
  SN: { name: '感觉 / 直觉', shortName: 'S/N' },
  TF: { name: '思考 / 情感', shortName: 'T/F' },
  JP: { name: '判断 / 知觉', shortName: 'J/P' }
}

// 维度边界（题目索引范围） —— 与题目数据严格对应
const DIMENSION_RANGES = {
  EI: { start: 0,  end: 20 },  // 第 1-21 题
  SN: { start: 21, end: 41 },  // 第 22-42 题
  TF: { start: 42, end: 62 },  // 第 43-63 题
  JP: { start: 63, end: 92 }   // 第 64-93 题
}

// ========== 工具函数 ==========
function formatRelativeTime(date) {
  const now = new Date()
  const diff = now - date
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes}分钟前`
  const hours = Math.floor(diff / 3600000)
  if (hours < 24) return `${hours}小时前`
  return `${Math.floor(diff / 86400000)}天前`
}

// ========== 主逻辑 ==========
Page({
  data: {
    // 欢迎页
    showWelcome: true,

    // 题目 & 答题
    currentQuestion: 0,
    currentQuestionText: '',
    currentOptionA: '',
    currentOptionB: '',
    selectedOption: '',
    answers: {},

    // 进度 & 动画
    loading: false,
    overallProgress: 0,

    // 当前维度信息（用于模板渲染）
    currentDimension: 'EI',
    currentDimensionName: '外向 / 内向',
    currentDimShort: 'E/I',
    currentQuestionInDim: 0,
    currentDimTotal: 21,
    isLastQuestion: false,

    // 维度过渡横幅（非阻塞，1.6s 自动收起，期间可继续作答）
    showDimBanner: false,
    dimBannerText: '',

    // ========== 原始题目数据（保持与旧版一致，便于对比） ==========
    questions: [
      // E-I 维度（1-21 题）
      { id: 1,  question: '1. 你更倾向于？', optionA: '喜欢与人交往聚会', optionB: '喜欢独处安静' },
      { id: 2,  question: '2. 你更倾向于？', optionA: '主动发起话题', optionB: '被动回应' },
      { id: 3,  question: '3. 你更倾向于？', optionA: '行动快、说得多', optionB: '思考多、说得少' },
      { id: 4,  question: '4. 你更倾向于？', optionA: '喜欢热闹环境', optionB: '喜欢安静环境' },
      { id: 5,  question: '5. 你更倾向于？', optionA: '认识新朋友快', optionB: '熟悉后才放开' },
      { id: 6,  question: '6. 你更倾向于？', optionA: '边做边想', optionB: '想清楚再做' },
      { id: 7,  question: '7. 你更倾向于？', optionA: '表达直接坦率', optionB: '表达含蓄内敛' },
      { id: 8,  question: '8. 你更倾向于？', optionA: '喜欢团队合作', optionB: '喜欢独立完成' },
      { id: 9,  question: '9. 你更倾向于？', optionA: '精力来自社交', optionB: '精力来自独处' },
      { id: 10, question: '10. 你更倾向于？', optionA: '喜欢公开表达', optionB: '喜欢私下沟通' },
      { id: 11, question: '11. 你更倾向于？', optionA: '反应迅速', optionB: '反应沉稳' },
      { id: 12, question: '12. 你更倾向于？', optionA: '容易被外界带动', optionB: '不易被外界影响' },
      { id: 13, question: '13. 你更倾向于？', optionA: '喜欢多任务并行', optionB: '喜欢专注一件事' },
      { id: 14, question: '14. 你更倾向于？', optionA: '聚会中活跃', optionB: '聚会中观察' },
      { id: 15, question: '15. 你更倾向于？', optionA: '先行动后反思', optionB: '先反思后行动' },
      { id: 16, question: '16. 你更倾向于？', optionA: '喜欢被关注', optionB: '喜欢低调' },
      { id: 17, question: '17. 你更倾向于？', optionA: '说话直接', optionB: '说话委婉' },
      { id: 18, question: '18. 你更倾向于？', optionA: '社交后更有活力', optionB: '社交后需要充电' },
      { id: 19, question: '19. 你更倾向于？', optionA: '喜欢口头沟通', optionB: '喜欢文字沟通' },
      { id: 20, question: '20. 你更倾向于？', optionA: '容易融入群体', optionB: '慢热谨慎' },
      { id: 21, question: '21. 你更倾向于？', optionA: '外向开朗', optionB: '内向沉稳' },

      // S-N 维度（22-42 题）
      { id: 22, question: '22. 你更倾向于？', optionA: '关注具体事实', optionB: '关注抽象概念' },
      { id: 23, question: '23. 你更倾向于？', optionA: '重视细节', optionB: '重视整体' },
      { id: 24, question: '24. 你更倾向于？', optionA: '喜欢实际操作', optionB: '喜欢理论想象' },
      { id: 25, question: '25. 你更倾向于？', optionA: '相信眼见为实', optionB: '相信直觉灵感' },
      { id: 26, question: '26. 你更倾向于？', optionA: '按步骤执行', optionB: '跳跃式思考' },
      { id: 27, question: '27. 你更倾向于？', optionA: '喜欢具体描述', optionB: '喜欢比喻隐喻' },
      { id: 28, question: '28. 你更倾向于？', optionA: '关注当下', optionB: '关注未来' },
      { id: 29, question: '29. 你更倾向于？', optionA: '务实可靠', optionB: '创意灵活' },
      { id: 30, question: '30. 你更倾向于？', optionA: '喜欢已知事物', optionB: '喜欢新奇事物' },
      { id: 31, question: '31. 你更倾向于？', optionA: '注重实用性', optionB: '注重可能性' },
      { id: 32, question: '32. 你更倾向于？', optionA: '经验主义', optionB: '理想主义' },
      { id: 33, question: '33. 你更倾向于？', optionA: '喜欢具体计划', optionB: '喜欢灵活方向' },
      { id: 34, question: '34. 你更倾向于？', optionA: '描述精准', optionB: '描述概括' },
      { id: 35, question: '35. 你更倾向于？', optionA: '重视现实', optionB: '重视想象' },
      { id: 36, question: '36. 你更倾向于？', optionA: '循序渐进', optionB: '跳跃创新' },
      { id: 37, question: '37. 你更倾向于？', optionA: '喜欢传统稳定', optionB: '喜欢变化突破' },
      { id: 38, question: '38. 你更倾向于？', optionA: '关注细节差异', optionB: '关注模式规律' },
      { id: 39, question: '39. 你更倾向于？', optionA: '脚踏实地', optionB: '天马行空' },
      { id: 40, question: '40. 你更倾向于？', optionA: '喜欢实际案例', optionB: '喜欢理论模型' },
      { id: 41, question: '41. 你更倾向于？', optionA: '注重当下体验', optionB: '注重未来意义' },
      { id: 42, question: '42. 你更倾向于？', optionA: '具体明确', optionB: '抽象模糊' },

      // T-F 维度（43-63 题）
      { id: 43, question: '43. 你更倾向于？', optionA: '理性客观决策', optionB: '感性共情决策' },
      { id: 44, question: '44. 你更倾向于？', optionA: '重视逻辑对错', optionB: '重视感受和谐' },
      { id: 45, question: '45. 你更倾向于？', optionA: '直言不讳', optionB: '顾及他人感受' },
      { id: 46, question: '46. 你更倾向于？', optionA: '对事不对人', optionB: '对人不对事' },
      { id: 47, question: '47. 你更倾向于？', optionA: '原则优先', optionB: '关系优先' },
      { id: 48, question: '48. 你更倾向于？', optionA: '批评直接', optionB: '批评委婉' },
      { id: 49, question: '49. 你更倾向于？', optionA: '公平公正', optionB: '温暖包容' },
      { id: 50, question: '50. 你更倾向于？', optionA: '理智冷静', optionB: '感性热情' },
      { id: 51, question: '51. 你更倾向于？', optionA: '重视效率', optionB: '重视感受' },
      { id: 52, question: '52. 你更倾向于？', optionA: '客观分析', optionB: '主观体验' },
      { id: 53, question: '53. 你更倾向于？', optionA: '讲道理', optionB: '讲感受' },
      { id: 54, question: '54. 你更倾向于？', optionA: '坚定立场', optionB: '灵活妥协' },
      { id: 55, question: '55. 你更倾向于？', optionA: '逻辑清晰', optionB: '情感丰富' },
      { id: 56, question: '56. 你更倾向于？', optionA: '解决问题导向', optionB: '关怀他人导向' },
      { id: 57, question: '57. 你更倾向于？', optionA: '冷静客观', optionB: '温暖体贴' },
      { id: 58, question: '58. 你更倾向于？', optionA: '重视规则', optionB: '重视人情' },
      { id: 59, question: '59. 你更倾向于？', optionA: '理性说服', optionB: '情感打动' },
      { id: 60, question: '60. 你更倾向于？', optionA: '就事论事', optionB: '顾及情面' },
      { id: 61, question: '61. 你更倾向于？', optionA: '客观评价', optionB: '鼓励支持' },
      { id: 62, question: '62. 你更倾向于？', optionA: '逻辑优先', optionB: '感受优先' },
      { id: 63, question: '63. 你更倾向于？', optionA: '冷静处理冲突', optionB: '温和化解冲突' },

      // J-P 维度（64-93 题）
      { id: 64, question: '64. 你更倾向于？', optionA: '喜欢计划安排', optionB: '喜欢灵活随性' },
      { id: 65, question: '65. 你更倾向于？', optionA: '做事有条理', optionB: '做事凭感觉' },
      { id: 66, question: '66. 你更倾向于？', optionA: '提前准备', optionB: '临场发挥' },
      { id: 67, question: '67. 你更倾向于？', optionA: '喜欢确定结果', optionB: '喜欢开放过程' },
      { id: 68, question: '68. 你更倾向于？', optionA: '按计划执行', optionB: '随情况调整' },
      { id: 69, question: '69. 你更倾向于？', optionA: '喜欢秩序整洁', optionB: '喜欢自由随意' },
      { id: 70, question: '70. 你更倾向于？', optionA: '快速做决定', optionB: '保留选择空间' },
      { id: 71, question: '71. 你更倾向于？', optionA: '目标明确', optionB: '过程探索' },
      { id: 72, question: '72. 你更倾向于？', optionA: '喜欢收尾完成', optionB: '喜欢开始探索' },
      { id: 73, question: '73. 你更倾向于？', optionA: '结构清晰', optionB: '灵活多变' },
      { id: 74, question: '74. 你更倾向于？', optionA: '重视截止日期', optionB: '重视过程体验' },
      { id: 75, question: '75. 你更倾向于？', optionA: '喜欢确定性', optionB: '喜欢可能性' },
      { id: 76, question: '76. 你更倾向于？', optionA: '规划生活', optionB: '适应生活' },
      { id: 77, question: '77. 你更倾向于？', optionA: '喜欢结论明确', optionB: '喜欢开放讨论' },
      { id: 78, question: '78. 你更倾向于？', optionA: '做事有始有终', optionB: '做事灵活多变' },
      { id: 79, question: '79. 你更倾向于？', optionA: '喜欢整理归类', optionB: '喜欢自由摆放' },
      { id: 80, question: '80. 你更倾向于？', optionA: '提前规划行程', optionB: '临时决定行程' },
      { id: 81, question: '81. 你更倾向于？', optionA: '喜欢完成任务', optionB: '喜欢开启新事' },
      { id: 82, question: '82. 你更倾向于？', optionA: '重视秩序', optionB: '重视自由' },
      { id: 83, question: '83. 你更倾向于？', optionA: '决策果断', optionB: '决策谨慎' },
      { id: 84, question: '84. 你更倾向于？', optionA: '喜欢结构化', optionB: '喜欢无结构' },
      { id: 85, question: '85. 你更倾向于？', optionA: '按部就班', optionB: '即兴而为' },
      { id: 86, question: '86. 你更倾向于？', optionA: '喜欢确定答案', optionB: '喜欢探索答案' },
      { id: 87, question: '87. 你更倾向于？', optionA: '生活规律', optionB: '生活随性' },
      { id: 88, question: '88. 你更倾向于？', optionA: '重视结果', optionB: '重视过程' },
      { id: 89, question: '89. 你更倾向于？', optionA: '喜欢计划变更少', optionB: '喜欢计划有弹性' },
      { id: 90, question: '90. 你更倾向于？', optionA: '快速收尾', optionB: '慢慢完善' },
      { id: 91, question: '91. 你更倾向于？', optionA: '喜欢安排好一切', optionB: '喜欢顺其自然' },
      { id: 92, question: '92. 你更倾向于？', optionA: '目标导向', optionB: '过程导向' },
      { id: 93, question: '93. 你更倾向于？', optionA: '喜欢确定性', optionB: '喜欢未知性' }
    ]
  },

  // ========== 生命周期 ==========
  onLoad(options) {
    // 页面初始化阶段先把第 0 题的派生状态一次性写入，避免渲染时取空
    this.refreshQuestionState(0)

    // 优先级 1：检查是否有未完成的测试
    const unfinished = wx.getStorageSync('unfinishedMBTITest')
    if (unfinished && unfinished.answers && Object.keys(unfinished.answers).length > 0) {
      wx.showModal({
        title: '发现未完成的测试',
        content: '是否从上次的进度继续？',
        confirmText: '继续答题',
        cancelText: '重新开始',
        success: (res) => {
          if (res.confirm) {
            this.setData({
              currentQuestion: unfinished.currentQuestion || 0,
              answers: unfinished.answers || {},
              showWelcome: false
            })
            // 基于"当前题"一次性刷新所有派生状态
            this.refreshQuestionState(unfinished.currentQuestion || 0)
          } else {
            wx.removeStorageSync('unfinishedMBTITest')
            this.refreshQuestionState(0)
            // 用户选择重新开始后，再判断是否有已完成结果，给出"查看/重测"选项
            this.checkCompletedAndPrompt()
          }
        }
      })
      return
    }

    // 优先级 2：检查是否已完成过测试
    this.checkCompletedAndPrompt()
  },

  // 检查是否已保存过结果，若有则提示用户查看结果或重新测试
  checkCompletedAndPrompt() {
    const savedMBTI = wx.getStorageSync('userMBTI')
    if (savedMBTI) {
      wx.showModal({
        title: '你已完成过测试',
        content: `你的MBTI类型为 ${savedMBTI}，是否查看结果或重新测试？`,
        confirmText: '查看结果',
        cancelText: '重新测试',
        success: (res) => {
          if (res.confirm) {
            // 跳转到结果页（result 页会自行从 storage 读取 userMBTI）
            wx.redirectTo({
              url: `/pages/match/mbti-result?mbti=${savedMBTI}`
            })
          } else {
            // 重新测试：清空历史结果与未完成进度，回到欢迎页
            this.clearAllTestData()
            this.refreshQuestionState(0)
          }
        }
      })
    }
  },

  // 清空所有测试相关数据
  clearAllTestData() {
    wx.removeStorageSync('unfinishedMBTITest')
    this.setData({
      currentQuestion: 0,
      answers: {},
      selectedOption: '',
      showWelcome: true
    })
  },

  onUnload() {
    if (this.advanceTimer) clearTimeout(this.advanceTimer)
    if (this.bannerTimer) clearTimeout(this.bannerTimer)
    // 页面卸载时，如果测试未完成，自动保存
    const answeredCount = Object.keys(this.data.answers).length
    if (answeredCount > 0 && answeredCount < this.data.questions.length) {
      this.saveUnfinishedTest()
    }
  },

  onHide() {
    // 切后台时取消待执行的自动切题与横幅计时，避免恢复后状态错乱
    if (this.advanceTimer) clearTimeout(this.advanceTimer)
    if (this.bannerTimer) clearTimeout(this.bannerTimer)
  },

  // ========== 欢迎页 ==========
  onStartTest() {
    // 进入题目页时一并刷新派生状态，确保第一次渲染就有题目文本
    this.setData({ showWelcome: false })
    this.refreshQuestionState(this.data.currentQuestion)
  },

  // ========== 退出 ==========
  onBack() {
    // 已禁用：返回按钮已从界面移除，此处保留空函数以兼容可能的旧调用
  },

  // ========== 选择选项（点选即答） ==========
  onSelectOption(e) {
    const option = e.currentTarget.dataset.option
    const answers = { ...this.data.answers, [this.data.currentQuestion]: option }

    this.setData({
      selectedOption: option,
      answers
    })
    this.saveUnfinishedTest()

    // 480ms 后自动切题；期间可改选（重置计时）或点上一题（取消计时）
    if (this.advanceTimer) clearTimeout(this.advanceTimer)
    this.advanceTimer = setTimeout(() => this.advance(), 480)
  },

  // ========== 自动切题（替代原「下一题」按钮路径） ==========
  advance() {
    this.advanceTimer = null

    // 最后一题 → 提交结果
    if (this.data.currentQuestion === this.data.questions.length - 1) {
      this.setData({ loading: true })
      setTimeout(() => this.calculateMBTI(), 600)
      return
    }

    const nextIdx = this.data.currentQuestion + 1
    const willSwitchDim = this.willSwitchDimension(this.data.currentQuestion, nextIdx)

    // 原子地跳到下一题（题号 + 题目 + 选项 + 选中状态 + 主题 + 进度 同时刷新）
    this.goToQuestion(nextIdx, 'right')

    // 跨维度时展示非阻塞横幅，不打断作答
    if (willSwitchDim) {
      this.showDimBannerOnce(nextIdx)
    }
  },

  // ========== 维度过渡横幅：展示 1.6s 后自动收起 ==========
  showDimBannerOnce(nextIdx) {
    const nextDim = this.getDimensionByIndex(nextIdx)
    const theme = DIMENSION_THEMES[nextDim]
    this.setData({
      showDimBanner: true,
      dimBannerText: `进入${theme.name} ${theme.shortName}`
    })
    if (this.bannerTimer) clearTimeout(this.bannerTimer)
    this.bannerTimer = setTimeout(() => {
      this.bannerTimer = null
      this.setData({ showDimBanner: false })
    }, 1600)
  },

  // ========== 上一题（回改答案，取消待执行的自动切题） ==========
  onPrev() {
    if (this.data.currentQuestion <= 0) return
    if (this.advanceTimer) {
      clearTimeout(this.advanceTimer)
      this.advanceTimer = null
    }
    this.goToQuestion(this.data.currentQuestion - 1, 'left')
  },

  // （原 onNext 已由 onSelectOption 的自动切题路径 advance() 取代）

  // ========== 原子切题：单一写入点，不再做动画 / 延迟 setData ==========
  goToQuestion(idx, direction) {
    const patch = this.computeQuestionPatch(idx)
    if (!patch) return

    // 只 setData 真正变化的字段，避免无关字段被重新写入触发整页重渲染造成闪屏
    const changed = {}
    Object.keys(patch).forEach(key => {
      if (patch[key] !== this.data[key]) {
        changed[key] = patch[key]
      }
    })
    if (Object.keys(changed).length > 0) {
      this.setData(changed)
    }
  },

  // （原维度完成阻塞弹窗已改为非阻塞横幅，见 showDimBannerOnce）

  // ========== 工具：判断题目跨越维度边界 ==========
  willSwitchDimension(prevIdx, nextIdx) {
    const ranges = [
      { start: 0,  end: 20 },
      { start: 21, end: 41 },
      { start: 42, end: 62 },
      { start: 63, end: 92 }
    ]
    const prevDim = ranges.findIndex(r => prevIdx >= r.start && prevIdx <= r.end)
    const nextDim = ranges.findIndex(r => nextIdx >= r.start && nextIdx <= r.end)
    return prevDim !== nextDim && nextIdx !== this.data.questions.length
  },

  getDimensionByIndex(idx) {
    if (idx <= 20) return 'EI'
    if (idx <= 41) return 'SN'
    if (idx <= 62) return 'TF'
    return 'JP'
  },

  // ========== 根据目标题号，计算一整套派生状态（唯一写入点） ==========
  computeQuestionPatch(idx) {
    const total = this.data.questions.length
    const safeIdx = (idx >= 0 && idx < total) ? idx : 0
    const currentDimKey = this.data.currentDimension
    const newDimKey = this.getDimensionByIndex(safeIdx)
    const dimChanged = currentDimKey !== newDimKey

    const theme = DIMENSION_THEMES[newDimKey]
    const range = DIMENSION_RANGES[newDimKey]
    const q = this.data.questions[safeIdx]
    const answers = this.data.answers

    const overallProgress = Math.round((Object.keys(answers).length / total) * 100)

    // 基础：题号、题目文本、选项、选中状态、进度 —— 每次必更
    const patch = {
      currentQuestion: safeIdx,
      currentQuestionText: (q && q.question) ? q.question : '',
      currentOptionA: (q && q.optionA) ? q.optionA : '',
      currentOptionB: (q && q.optionB) ? q.optionB : '',
      selectedOption: answers[safeIdx] || '',
      currentQuestionInDim: safeIdx - range.start,
      currentDimTotal: range.end - range.start + 1,
      currentDimShort: theme.shortName,
      isLastQuestion: safeIdx === total - 1,
      overallProgress
    }

    // 只有维度切换时才重写主题字段，避免顶部区域闪烁
    if (dimChanged) {
      patch.currentDimension = newDimKey
      patch.currentDimensionName = theme.name
    }

    return patch
  },

  // ========== 对外刷新：以唯一写入点更新整套状态 ==========
  refreshQuestionState(idx) {
    const target = typeof idx === 'number' ? idx : this.data.currentQuestion
    const patch = this.computeQuestionPatch(target)
    if (!patch) return

    // 仅写入差异字段，避免初次进入时整页闪屏
    const changed = {}
    Object.keys(patch).forEach(key => {
      if (patch[key] !== this.data[key]) {
        changed[key] = patch[key]
      }
    })
    if (Object.keys(changed).length > 0) {
      this.setData(changed)
    }
  },

  // ========== 保留空壳，兼容可能遗留的调用 ==========
  animateQuestionChange(cb, direction) {
    cb && cb()
  },

  // ========== 保存未完成测试 ==========
  saveUnfinishedTest() {
    wx.setStorageSync('unfinishedMBTITest', {
      currentQuestion: this.data.currentQuestion,
      answers: this.data.answers,
      savedAt: Date.now()
    })
  },

  // ========== 计算 MBTI 结果 & 跳转 ==========
  calculateMBTI() {
    const answers = this.data.answers
    const scores = { E: 0, I: 0, S: 0, N: 0, T: 0, F: 0, J: 0, P: 0 }
    const questions = this.data.questions

    for (let i = 0; i < questions.length; i++) {
      const ans = answers[i]
      if (i < 21) {
        if (ans === 'A') scores.E++
        else if (ans === 'B') scores.I++
      } else if (i < 42) {
        if (ans === 'A') scores.S++
        else if (ans === 'B') scores.N++
      } else if (i < 63) {
        if (ans === 'A') scores.T++
        else if (ans === 'B') scores.F++
      } else {
        if (ans === 'A') scores.J++
        else if (ans === 'B') scores.P++
      }
    }

    const mbti =
      (scores.E >= scores.I ? 'E' : 'I') +
      (scores.S >= scores.N ? 'S' : 'N') +
      (scores.T >= scores.F ? 'T' : 'F') +
      (scores.J >= scores.P ? 'J' : 'P')

    const dimensionScores = {
      EI: { E: scores.E, I: scores.I },
      SN: { S: scores.S, N: scores.N },
      TF: { T: scores.T, F: scores.F },
      JP: { J: scores.J, P: scores.P }
    }

    // 保存结果历史
    const history = wx.getStorageSync('mbtiTestResults') || []
    history.unshift({
      id: Date.now(),
      mbti,
      dimensionScores,
      timestamp: Date.now(),
      testTime: new Date().toLocaleString('zh-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit'
      })
    })
    if (history.length > 10) history.splice(10)
    wx.setStorageSync('mbtiTestResults', history)
    wx.setStorageSync('userMBTI', mbti)
    wx.removeStorageSync('unfinishedMBTITest')

    this.setData({ loading: false })

    wx.redirectTo({
      url: `/pages/match/mbti-result?mbti=${mbti}&dimensionScores=${encodeURIComponent(JSON.stringify(dimensionScores))}`
    })
  }
})
