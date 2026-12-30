const request = require('../../utils/request.js');
const { resolveImageUrl } = require('../../utils/image.js');

Page({
  data: {
    formData: {
      realName: '',
      studentId: '',
      university: '',
      department: '',
      enrollmentYear: '',
      major: '',
      phone: ''
    },
    studentCardImage: '',
    chsiReportImage: '',
    isSubmitting: false,
    status: null,
    application: null,
    hasApplication: false,
    showSuccessModal: false,
    showStatusModal: false,
    backCountdown: 3,
    enrollmentYears: []
  },

  onLoad() {
    this.initEnrollmentYears();
    this.loadAuthStatus();
  },

  onUnload() {
    this.clearBackTimer();
  },

  initEnrollmentYears() {
    const currentYear = new Date().getFullYear();
    const years = [];
    for (let year = currentYear; year >= 1990; year--) {
      years.push(year);
    }
    this.setData({ enrollmentYears: years });
  },

  async loadAuthStatus() {
    try {
      const res = await request.get('/student-auth/status');
      if (res.data && res.data.status === 'ok') {
        const { hasApplication, status, application } = res.data.data;
        // 审核通过后同步学校名到本地档案，供搭子同校组队、个人资料等模块展示
        if (status === 'approved' && application && application.university) {
          this.syncUniversityToProfile(application.university);
        }
        // 后端返回 /uploads/... 相对路径，必须拼上服务器源地址，
        // 否则 <image> 会把相对路径当小程序本地资源加载（__pageframe__ 404）
        if (application) {
          application.studentCardImage = resolveImageUrl(application.studentCardImage);
          application.chsiReportImage = resolveImageUrl(application.chsiReportImage);
        }
        this.setData({
          hasApplication,
          status,
          application
        });
      }
    } catch (error) {
      console.error('加载认证状态失败:', error);
    }
  },

  // 将已认证的学校名写入本地存储与全局 userInfo
  syncUniversityToProfile(university) {
    try {
      wx.setStorageSync('userUniversity', university);
      const app = getApp();
      if (app && typeof app.updateUserInfo === 'function') {
        app.updateUserInfo({ university });
      }
    } catch (error) {
      console.error('同步学校信息失败:', error);
    }
  },

  onInputChange(e) {
    const { field } = e.currentTarget.dataset;
    const { value } = e.detail;
    this.setData({
      [`formData.${field}`]: value.trim()
    });
  },

  onYearChange(e) {
    // picker selector 模式的 e.detail.value 是索引而非值，需映射为真实年份
    const idx = Number(e.detail.value);
    const year = this.data.enrollmentYears[idx];
    if (year) {
      this.setData({ 'formData.enrollmentYear': String(year) });
    }
  },

  onImageUpload() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFilePaths[0];
        this.setData({
          studentCardImage: tempFilePath
        });
      },
      fail: (error) => {
        console.error('选择图片失败:', error);
        wx.showToast({
          title: '选择图片失败',
          icon: 'none'
        });
      }
    });
  },

  previewImage() {
    if (this.data.studentCardImage) {
      wx.previewImage({
        urls: [this.data.studentCardImage]
      });
    }
  },

  removeImage() {
    this.setData({
      studentCardImage: ''
    });
  },

  onChsiUpload() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFilePaths[0];
        this.setData({
          chsiReportImage: tempFilePath
        });
      },
      fail: (error) => {
        console.error('选择学信网报告截图失败:', error);
        wx.showToast({
          title: '选择图片失败',
          icon: 'none'
        });
      }
    });
  },

  previewChsiImage() {
    const chsiReportImage = this.data.chsiReportImage ||
      (this.data.application && this.data.application.chsiReportImage);
    if (chsiReportImage) {
      wx.previewImage({
        urls: [chsiReportImage]
      });
    }
  },

  removeChsiImage() {
    this.setData({
      chsiReportImage: ''
    });
  },

  validateForm() {
    const { formData, studentCardImage, chsiReportImage } = this.data;
    const errors = [];

    if (!formData.realName) {
      errors.push('请输入姓名');
    } else if (formData.realName.length > 50) {
      errors.push('姓名不能超过50个字符');
    }

    if (!formData.studentId) {
      errors.push('请输入学号');
    } else if (formData.studentId.length > 50) {
      errors.push('学号不能超过50个字符');
    }

    if (!formData.university) {
      errors.push('请输入学校名称');
    } else if (formData.university.length > 100) {
      errors.push('学校名称不能超过100个字符');
    }

    if (!formData.department) {
      errors.push('请输入院系名称');
    } else if (formData.department.length > 100) {
      errors.push('院系名称不能超过100个字符');
    }

    if (!formData.enrollmentYear) {
      errors.push('请选择入学年份');
    }

    if (!studentCardImage) {
      errors.push('请上传学生证图片');
    }

    if (!chsiReportImage) {
      errors.push('请上传学信网在线学籍认证报告截图');
    }

    if (formData.phone && !/^1[3-9]\d{9}$/.test(formData.phone)) {
      errors.push('手机号格式不正确');
    }

    return { valid: errors.length === 0, errors };
  },

  // 解析 wx.uploadFile 响应
  parseUploadResponse(res) {
    if (!res || !res.data) {
      const code = res && res.statusCode ? ` (HTTP ${res.statusCode})` : '';
      throw new Error(`服务器返回数据为空${code}，请确认后端已启动最新代码`);
    }
    try {
      return typeof res.data === 'object' ? res.data : JSON.parse(res.data);
    } catch (parseError) {
      throw new Error(`服务器响应格式错误 (HTTP ${res.statusCode || 'unknown'})`);
    }
  },

  // 通用单文件上传：使用显式回调包装 Promise，不依赖 wx.uploadFile 的 Promise 化行为
  // （部分开发者工具/基础库下 await wx.uploadFile 会立即 resolve 出无 data 的 UploadTask，
  //  导致"服务器返回数据为空"假错误；回调风格在所有环境行为一致）
  uploadImageFile(baseURL, endpoint, fileField, filePath) {
    return new Promise((resolve, reject) => {
      wx.uploadFile({
        url: `${baseURL}${endpoint}`,
        filePath,
        name: fileField,
        header: {
          'Authorization': `Bearer ${wx.getStorageSync('token')}`
        },
        success: (res) => resolve(res),
        fail: (err) => reject(new Error((err && err.errMsg) || '上传失败，请检查网络'))
      });
    }).then((res) => {
      const data = this.parseUploadResponse(res);
      if (data.status !== 'ok' || !data.data || !data.data.url) {
        throw new Error(data.message || '图片上传失败');
      }
      return data.data.url;
    });
  },

  async onSubmit() {
    // 同步守卫：按钮 disabled 依赖渲染层更新，快速双击时渲染可能滞后
    if (this.data.isSubmitting) return;

    const validation = this.validateForm();
    if (!validation.valid) {
      wx.showToast({
        title: validation.errors[0],
        icon: 'none'
      });
      return;
    }

    this.setData({ isSubmitting: true });

    try {
      const { formData, studentCardImage, chsiReportImage } = this.data;

      wx.showLoading({ title: '上传学信网报告...', mask: true });

      const baseURL = await request.getWorkingBaseURL();
      if (!baseURL) {
        wx.hideLoading();
        // hideLoading 与 showToast 连用会触发开发者工具模拟器崩溃重启，延迟避开
        setTimeout(() => wx.showToast({ title: '无法连接服务器', icon: 'none' }), 250);
        return;
      }

      // 第一步：上传学信网在线学籍认证报告截图
      let chsiReportUrl;
      try {
        chsiReportUrl = await this.uploadImageFile(baseURL, '/student-auth/upload-chsi', 'chsi_report_image', chsiReportImage);
      } catch (error) {
        wx.hideLoading();
        console.error('学信网报告截图上传失败:', error);
        const errorMsg = error.message && error.message.includes('token') ? '登录已过期，请重新登录' :
                         error.message || '学信网报告截图上传失败，请稍后重试';
        setTimeout(() => wx.showToast({ title: errorMsg, icon: 'none' }), 250);
        return;
      }

      // 第二步：上传学生证图片
      wx.showLoading({ title: '上传学生证照片...', mask: true });
      let cardImageUrl;
      try {
        cardImageUrl = await this.uploadImageFile(baseURL, '/student-auth/upload-card', 'student_card_image', studentCardImage);
      } catch (error) {
        wx.hideLoading();
        console.error('学生证图片上传失败:', error);
        const errorMsg = error.message && error.message.includes('token') ? '登录已过期，请重新登录' :
                         error.message || '学生证图片上传失败，请稍后重试';
        setTimeout(() => wx.showToast({ title: errorMsg, icon: 'none' }), 250);
        return;
      }

      // 第三步：JSON 提交申请（两张图的 URL + 表单字段）；错误提示由下方 catch 统一处理
      wx.showLoading({ title: '提交申请...', mask: true });
      const res = await request.post('/student-auth/apply', {
        real_name: formData.realName,
        student_id: formData.studentId,
        university: formData.university,
        department: formData.department,
        enrollment_year: formData.enrollmentYear,
        major: formData.major,
        phone: formData.phone,
        student_card_image: cardImageUrl,
        chsi_report_image: chsiReportUrl
      }, { showError: false });

      wx.hideLoading();

      if (res.data && res.data.status === 'ok') {
        this.setData({
          showSuccessModal: true,
          hasApplication: true,
          status: 'pending',
          backCountdown: 3
        });
        this.startBackCountdown();
      } else {
        const errorMsg = (res.data && res.data.message) || (res.data && res.data.errors && res.data.errors[0]) || '提交失败';
        setTimeout(() => wx.showToast({ title: errorMsg, icon: 'none' }), 250);
      }
    } catch (error) {
      wx.hideLoading();
      console.error('提交申请失败:', error);
      const errorMsg = error.message && error.message.includes('token') ? '登录已过期，请重新登录' :
                       error.message && error.message.includes('connection') ? '网络连接失败' :
                       error.message || '提交失败，请稍后重试';
      setTimeout(() => wx.showToast({ title: errorMsg, icon: 'none' }), 250);
    } finally {
      this.setData({ isSubmitting: false });
    }
  },

  // 成功弹窗倒计时，结束后自动返回上一页
  startBackCountdown() {
    this.clearBackTimer();
    this._backTimer = setInterval(() => {
      const next = this.data.backCountdown - 1;
      if (next <= 0) {
        this.clearBackTimer();
        this.navigateBackSafe();
        return;
      }
      this.setData({ backCountdown: next });
    }, 1000);
  },

  clearBackTimer() {
    if (this._backTimer) {
      clearInterval(this._backTimer);
      this._backTimer = null;
    }
  },

  // 安全返回上一页；页面栈只有当前页时降级到个人中心 tab
  navigateBackSafe() {
    this.setData({ showSuccessModal: false });
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.switchTab({ url: '/pages/profile/profile' });
    }
  },

  closeSuccessModal() {
    this.clearBackTimer();
    this.navigateBackSafe();
  },

  viewStatus() {
    this.setData({
      showStatusModal: true
    });
  },

  closeStatusModal() {
    this.setData({
      showStatusModal: false
    });
  },

  onBack() {
    wx.navigateBack({
      delta: 1
    });
  },

  reapply() {
    this.setData({
      formData: {
        realName: '',
        studentId: '',
        university: '',
        department: '',
        enrollmentYear: '',
        major: '',
        phone: ''
      },
      studentCardImage: '',
      chsiReportImage: '',
      status: null,
      application: null,
      hasApplication: false,
      showStatusModal: false
    });
  }
});