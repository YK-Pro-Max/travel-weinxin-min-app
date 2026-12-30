Component({
  properties: {
    icon: {
      type: String,
      value: '📭'
    },
    title: {
      type: String,
      value: '暂无数据'
    },
    desc: {
      type: String,
      value: ''
    },
    buttonText: {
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
    handleButtonTap() {
      this.triggerEvent('buttonTap')
    }
  }
})
