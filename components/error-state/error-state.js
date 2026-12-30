Component({
  properties: {
    icon: {
      type: String,
      value: '😕'
    },
    title: {
      type: String,
      value: '加载失败'
    },
    desc: {
      type: String,
      value: ''
    },
    primaryButtonText: {
      type: String,
      value: '重试'
    },
    secondaryButtonText: {
      type: String,
      value: ''
    },
    fullscreen: {
      type: Boolean,
      value: false
    }
  },

  data: {

  },

  methods: {
    handlePrimaryTap() {
      this.triggerEvent('primaryTap')
    },
    handleSecondaryTap() {
      this.triggerEvent('secondaryTap')
    }
  }
})
