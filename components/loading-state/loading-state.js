Component({
  properties: {
    type: {
      type: String,
      value: 'spinner',
      options: ['spinner', 'skeleton']
    },
    text: {
      type: String,
      value: '加载中...'
    },
    fullscreen: {
      type: Boolean,
      value: false
    },
    skeletonCount: {
      type: Number,
      value: 3
    }
  },

  data: {

  },

  methods: {

  }
})
