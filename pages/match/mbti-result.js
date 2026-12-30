// mbti-result.js
Page({
  data: {
    userMBTI: '',
    // 四维对峙条数据（dimensionScores 由测试页通过 URL 传入）
    dimensionBars: [],
    barsMounted: false,
    mbtiTypes: {
      'ISTJ': {
        desc: '物流师型人格',
        characters: ['可靠', '务实', '有条理', '责任感强', '注重细节'],
        travelStyle: '喜欢有计划的旅行，提前做好详细攻略，注重实用性和效率，喜欢参观历史文化景点和自然景观。',
        compatible: ['ESTP', 'ESFP', 'ISFJ', 'ISTP']
      },
      'ISFJ': {
        desc: '守卫者型人格',
        characters: ['温暖', '体贴', '有耐心', '乐于助人', '传统'],
        travelStyle: '喜欢与家人或朋友一起旅行，注重舒适度和安全性，喜欢参观有历史意义的地方和人文景观。',
        compatible: ['ESFP', 'ESTP', 'ISFJ', 'ISTJ']
      },
      'INFJ': {
        desc: '倡导者型人格',
        characters: ['理想主义', '有洞察力', '富有创造性', '深思熟虑', '富有同情心'],
        travelStyle: '喜欢探索有深度和意义的目的地，注重精神体验，喜欢参观艺术画廊、博物馆和文化中心。',
        compatible: ['ENFP', 'ENTP', 'INFJ', 'INTJ']
      },
      'INTJ': {
        desc: '建筑师型人格',
        characters: ['独立', '理性', '有远见', '擅长分析', '追求卓越'],
        travelStyle: '喜欢独立旅行，注重目的地的独特性和挑战性，喜欢参观科技创新中心和自然奇观。',
        compatible: ['ENTP', 'ENFP', 'INTJ', 'INFJ']
      },
      'ISTP': {
        desc: '鉴赏家型人格',
        characters: ['灵活', '实用', '擅长解决问题', '冷静', '冒险精神'],
        travelStyle: '喜欢自由行和冒险活动，注重体验和探索，喜欢参与户外运动和极限挑战。',
        compatible: ['ESFJ', 'ESTJ', 'ISTP', 'ISFP']
      },
      'ISFP': {
        desc: '探险家型人格',
        characters: ['敏感', '温和', '艺术气质', '享受当下', '富有好奇心'],
        travelStyle: '喜欢亲近自然的旅行，注重美感和个人体验，喜欢参观艺术村和自然保护区。',
        compatible: ['ESFJ', 'ESTJ', 'ISFP', 'ISTP']
      },
      'INFP': {
        desc: '调停者型人格',
        characters: ['理想主义', '敏感', '富有想象力', '价值观强', '友善'],
        travelStyle: '喜欢充满诗意和浪漫的旅行，注重情感体验，喜欢参观文学圣地和艺术之都。',
        compatible: ['ENFJ', 'ENTJ', 'INFP', 'INTP']
      },
      'INTP': {
        desc: '逻辑学家型人格',
        characters: ['理性', '好奇', '富有创意', '分析能力强', '思想开放'],
        travelStyle: '喜欢有深度的旅行，注重知识获取，喜欢参观科学博物馆和历史遗迹。',
        compatible: ['ENTJ', 'ENFJ', 'INTP', 'INFP']
      },
      'ESTP': {
        desc: '企业家型人格',
        characters: ['外向', '务实', '乐观', '冒险精神', '善于沟通'],
        travelStyle: '喜欢热闹和刺激的旅行，注重社交和体验，喜欢参与当地活动和夜生活。',
        compatible: ['ISFJ', 'ISTJ', 'ESTP', 'ESFP']
      },
      'ESFP': {
        desc: '表演者型人格',
        characters: ['热情', '友好', '活泼', '享受生活', '富有表现力'],
        travelStyle: '喜欢充满活力的旅行，注重娱乐和社交，喜欢参观主题公园和购物中心。',
        compatible: ['ISFJ', 'ISTJ', 'ESFP', 'ESTP']
      },
      'ENFP': {
        desc: '竞选者型人格',
        characters: ['热情', '富有创意', '乐观', '善于社交', '理想主义'],
        travelStyle: '喜欢探索新事物的旅行，注重体验和冒险，喜欢参与文化交流和志愿活动。',
        compatible: ['INFJ', 'INTJ', 'ENFP', 'ENTP']
      },
      'ENTP': {
        desc: '辩论家型人格',
        characters: ['聪明', '好奇', '善于辩论', '富有创意', '思想开放'],
        travelStyle: '喜欢有挑战性的旅行，注重探索和发现，喜欢参与文化讨论和智力活动。',
        compatible: ['INFJ', 'INTJ', 'ENTP', 'ENFP']
      },
      'ESTJ': {
        desc: '执行官型人格',
        characters: ['外向', '务实', '组织能力强', '责任感强', '传统'],
        travelStyle: '喜欢有计划和组织的旅行，注重效率和实用性，喜欢参观历史建筑和文化遗址。',
        compatible: ['ISFP', 'ISTP', 'ESTJ', 'ESFJ']
      },
      'ESFJ': {
        desc: '领事型人格',
        characters: ['热情', '友好', '善于社交', '有责任感', '注重传统'],
        travelStyle: '喜欢与朋友或家人一起旅行，注重社交和体验，喜欢参观当地市场和节庆活动。',
        compatible: ['ISFP', 'ISTP', 'ESFJ', 'ESTJ']
      },
      'ENFJ': {
        desc: '主人公型人格',
        characters: ['热情', '理想主义', '善于沟通', '有领导力', '富有同情心'],
        travelStyle: '喜欢有意义的旅行，注重文化交流和人际关系，喜欢参与志愿活动和社区项目。',
        compatible: ['INFP', 'INTP', 'ENFJ', 'ENTJ']
      },
      'ENTJ': {
        desc: '指挥官型人格',
        characters: ['自信', '有领导力', '理性', '目标明确', '果断'],
        travelStyle: '喜欢有挑战性和影响力的旅行，注重目标实现和效率，喜欢参观政治和经济中心。',
        compatible: ['INFP', 'INTP', 'ENTJ', 'ENFJ']
      }
    }
  },
  
  onLoad(options) {
    console.log('MBTI测试结果页面加载', options)

    // 优先从 URL 参数读取；否则从本地存储恢复，确保"再次进入该页面"时也能正常显示
    let mbti = options.mbti
    if (!mbti) {
      mbti = wx.getStorageSync('userMBTI')
    }

    // 四维对峙条：dimensionScores 由测试页通过 URL 传入；
    // 历史记录等旧入口无此参数时，回退读取最近一次得分，仍无则隐藏该区块
    let dimScores = null
    if (options.dimensionScores) {
      try {
        dimScores = JSON.parse(decodeURIComponent(options.dimensionScores))
      } catch (e) {
        dimScores = null
      }
    }
    // 历史入口（history=true）的旧记录没有当次得分，不回退展示最近一次得分，直接隐藏对峙条
    if (!dimScores && !options.history) {
      dimScores = wx.getStorageSync('lastMBTIDimensionScores') || null
    }

    let dimensionBars = []
    if (dimScores) {
      const DIM_META = [
        { key: 'EI', left: 'E 外向', right: 'I 内向', color: '#6366F1' },
        { key: 'SN', left: 'S 实感', right: 'N 直觉', color: '#8B5CF6' },
        { key: 'TF', left: 'T 思考', right: 'F 情感', color: '#F59E0B' },
        { key: 'JP', left: 'J 判断', right: 'P 知觉', color: '#EC4899' }
      ]
      dimensionBars = DIM_META.map(m => {
        const pair = dimScores[m.key] || {}
        const lv = pair[m.key.charAt(0)] || 0
        const rv = pair[m.key.charAt(1)] || 0
        const total = lv + rv
        const pct = total > 0 ? Math.round(lv / total * 100) : 50
        return {
          key: m.key,
          leftLabel: m.left,
          rightLabel: m.right,
          color: m.color,
          pct: pct,
          leftPct: pct,
          rightPct: 100 - pct
        }
      })
      wx.setStorageSync('lastMBTIDimensionScores', dimScores)
    }

    if (mbti && this.data.mbtiTypes[mbti]) {
      this.setData({
        userMBTI: mbti,
        dimensionBars
      })
      // 对峙条生长动画：延迟写入宽度以触发 CSS transition
      setTimeout(() => this.setData({ barsMounted: true }), 300)
      // 同步写入本地存储，确保后续从其它入口进入时也能读取
      wx.setStorageSync('userMBTI', mbti)
    } else {
      // 没有可用结果时给出提示并返回
      wx.showToast({
        title: '暂无测试结果',
        icon: 'none',
        duration: 1500,
        success: () => {
          setTimeout(() => {
            wx.switchTab({ url: '/pages/match/match' })
          }, 1500)
        }
      })
    }

  },

  onBack() {
    wx.navigateBack()
  },
  
  onSave() {
    // 显示保存成功提示
    wx.showToast({
      title: '结果已保存',
      icon: 'success',
      duration: 1500,
      success: () => {
        // 延迟跳转到主测试页面，让用户看到保存成功的提示
        setTimeout(() => {
          // 跳转到主测试页面
          wx.switchTab({
            url: '/pages/match/match'
          })
        }, 1500)
      }
    })
  },
  
  onRetest() {
    // 重新测试前清空历史结果与未完成进度，避免再次进入时仍弹出"查看结果"提示
    wx.removeStorageSync('userMBTI')
    wx.removeStorageSync('unfinishedMBTITest')
    wx.redirectTo({
      url: '/pages/match/mbti-test'
    })
  }
})