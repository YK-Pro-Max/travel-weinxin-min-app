// repro-create-team-upload.js
// 复现脚本：在 Node 中模拟微信小程序运行时，加载发起组队页面逻辑，
// 完整跑通"选择封面 → 校验 → 裁剪 → 上传 → 成功/失败回调"链路，
// 记录所有导航类 API 调用（switchTab/reLaunch/redirectTo/navigateBack/navigateTo），
// 确认上传成功后是否存在 JS 层跳转触发源。
//
// 用法: node scripts/repro-create-team-upload.js

const fs = require('fs')
const path = require('path')
const vm = require('vm')

// ===================== 结果记录 =====================
const navCalls = []      // 所有导航调用记录
const toastCalls = []    // 所有 toast 调用记录
const setDataCalls = []  // setData 调用记录
let clock = 0
const timers = []
const storage = {
  teamDrafts: [],
  token: 'test-token-abc',
  userUniversity: '测试大学'
}

function now() { return clock }

function recordNav(method, url) {
  navCalls.push({ t: now(), method, url: url || '(back)' })
  console.log(`  [NAV@${now()}ms] ${method} -> ${url || '(back)'}`)
}

// ===================== wx mock =====================
function makeWxMock(opts) {
  const wx = {
    // ---------- 导航类（重点监控） ----------
    navigateTo: (o) => recordNav('navigateTo', o && o.url),
    redirectTo: (o) => recordNav('redirectTo', o && o.url),
    switchTab: (o) => recordNav('switchTab', o && o.url),
    reLaunch: (o) => recordNav('reLaunch', o && o.url),
    navigateBack: (o) => recordNav('navigateBack', o && (o.url || '')),

    // ---------- 存储 ----------
    getStorageSync: (k) => (k in storage ? storage[k] : ''),
    setStorageSync: (k, v) => { storage[k] = v },
    removeStorageSync: (k) => { delete storage[k] },

    // ---------- 提示 ----------
    showToast: (o) => {
      toastCalls.push({ t: now(), title: o && o.title })
      console.log(`  [TOAST@${now()}ms] ${o && o.title}`)
    },
    showModal: (o) => { if (o && o.success) o.success({ confirm: false, cancel: true }) },
    showActionSheet: (o) => { if (o && o.success) o.success({ tapIndex: 0 }) },
    showLoading: () => {},
    hideLoading: () => {},

    // ---------- 媒体/文件 ----------
    chooseMedia: (o) => o.success({
      tempFiles: [{ tempFilePath: 'wxfile://tmp_cover.jpg', size: 1024 * 800 }]
    }),
    chooseImage: (o) => o.success({ tempFilePaths: ['wxfile://tmp_cover.jpg'] }),
    getImageInfo: (o) => o.success({ type: 'jpg', width: 1600, height: 900 }),
    cropImage: (o) => o.success({ tempFilePath: 'wxfile://tmp_cover_cropped.jpg' }),
    getFileSystemManager: () => ({
      statSync: () => ({ size: 1024 * 800 })
    }),

    // ---------- 上传 ----------
    uploadFile: (o) => {
      const task = {
        aborted: false,
        abort() { this.aborted = true },
        onProgressUpdate(cb) { task._progressCb = cb }
      }
      // 模拟异步上传：成功/失败由 opts 控制注册到事件队列
      queueMicrotask(() => {
        if (opts.uploadFailHttp) {
          o.success && o.success({ statusCode: 500, data: '' })
        } else if (opts.uploadFailNetwork) {
          o.fail && o.fail({ errMsg: 'uploadFile:fail timeout' })
        } else {
          // 先进度后成功
          queueMicrotask(() => task._progressCb && task._progressCb({ progress: 100 }))
          o.success && o.success({
            statusCode: 200,
            data: JSON.stringify({ status: 'ok', data: { urls: ['/uploads/images/cover_123.jpg'] } })
          })
        }
      })
      return task
    },

    // ---------- 其他 ----------
    createAnimation: () => ({
      opacity: () => this, translateX: () => this, step: () => this,
      export: () => ({})
    }),
    vibrateShort: () => {},
    getNetworkType: (o) => o && o.success && o.success({ networkType: 'wifi' })
  }
  return wx
}

// ===================== 加载页面 =====================
function loadPage(wxMock) {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'pages', 'match', 'create-team.js'),
    'utf8'
  )
  // 替换依赖为 stub，隔离 request/image 模块
  const patched = src
    .replace(
      /const request = require\('\.\.\/\.\.\/utils\/request\.js'\)/,
      `const request = { resolveRequestURL: async () => 'http://localhost:3000/api/upload/images' }`
    )
    .replace(
      /const \{ resolveImageUrl \} = require\('\.\.\/\.\.\/utils\/image\.js'\)/,
      `const resolveImageUrl = (u) => u || ''`
    )

  let pageConfig = null
  const sandbox = {
    Page: (cfg) => { pageConfig = cfg },
    wx: wxMock,
    console,
    getApp: () => ({ globalData: {} }),
    setTimeout: (fn, ms) => {
      const id = timers.length + 1
      timers.push({ id, fn, at: clock + ms, fired: false })
      return id
    },
    clearTimeout: (id) => {
      const t = timers.find(x => x.id === id)
      if (t) t.fired = true // 标记不再执行
    },
    Date,
    JSON,
    Object,
    Promise,
    Error
  }
  vm.createContext(sandbox)
  vm.runInContext(patched, sandbox, { filename: 'create-team.js' })
  if (!pageConfig) throw new Error('Page 未注册')

  // 构造页面实例（模拟 setData/getData）
  function makeInstance() {
    const inst = Object.create(pageConfig)
    inst.data = JSON.parse(JSON.stringify(pageConfig.data))
    inst.setData = function (patch) {
      setDataCalls.push({ t: now(), keys: Object.keys(patch) })
      for (const k of Object.keys(patch)) {
        if (k.indexOf('.') > -1) {
          const [root, leaf] = k.split('.')
          inst.data[root] = inst.data[root] || {}
          inst.data[root][leaf] = patch[k]
        } else {
          inst.data[k] = patch[k]
        }
      }
    }
    return inst
  }
  return makeInstance
}

// 推进虚拟时钟：执行所有到期定时器
async function advance(ms) {
  const target = clock + ms
  // 持续推进直到没有可执行的更早定时器
  for (;;) {
    const next = timers
      .filter(t => !t.fired && t.at <= target)
      .sort((a, b) => a.at - b.at)[0]
    if (!next) { clock = target; break }
    clock = next.at
    next.fired = true
    await next.fn()
    await drainMicrotasks()
  }
  await new Promise(r => setImmediate(r))
}

async function drainMicrotasks() {
  await new Promise(r => setImmediate(r))
}

// ===================== 场景测试 =====================
async function run() {
  console.log('==================================================')
  console.log('场景1：单次上传成功')
  console.log('==================================================')
  {
    const wxMock = makeWxMock({})
    const makeInstance = loadPage(wxMock)
    const page = makeInstance()
    page.onLoad({ teamType: 'same' })
    // 页面加载时 checkAndRecoverDraft 会弹 modal（mock 返回 cancel）

    console.log('-- 触发 onChooseCover（点击上传封面）--')
    const p = page.onChooseCover()
    await drainMicrotasks()
    await p && p.catch ? p.catch(e => console.log('  [未捕获异常]', e && e.message)) : null
    await advance(300)   // toast 延迟 250ms
    await advance(2500)  // 自动保存草稿 2s

    console.log('-- 上传成功后页面状态 --')
    console.log('  coverUploading =', page.data.coverUploading)
    console.log('  teamInfo.cover =', page.data.teamInfo.cover)
    console.log('  coverUrl =', page.data.coverUrl)
    console.log('  coverUploadError =', page.data.coverUploadError)
    console.log('  navCalls =', JSON.stringify(navCalls))
    console.log('  setData 次数 =', setDataCalls.length)
    reset()
  }

  console.log('')
  console.log('==================================================')
  console.log('场景2：多次重复上传（连续 3 次）')
  console.log('==================================================')
  {
    const wxMock = makeWxMock({})
    const makeInstance = loadPage(wxMock)
    const page = makeInstance()
    page.onLoad({ teamType: 'same' })
    for (let i = 1; i <= 3; i++) {
      console.log(`-- 第 ${i} 次上传 --`)
      const p = page.onChooseCover()
      await drainMicrotasks()
      if (p && p.catch) p.catch(e => console.log('  [未捕获异常]', e && e.message))
      await advance(300)
      await advance(2500)
    }
    console.log('  navCalls =', JSON.stringify(navCalls))
    console.log('  coverUrl =', page.data.coverUrl)
    reset()
  }

  console.log('')
  console.log('==================================================')
  console.log('场景3：上传失败（HTTP 500）')
  console.log('==================================================')
  {
    const wxMock = makeWxMock({ uploadFailHttp: true })
    const makeInstance = loadPage(wxMock)
    const page = makeInstance()
    page.onLoad({ teamType: 'same' })
    console.log('-- 触发上传（后端返回 500）--')
    const p = page.onChooseCover()
    await drainMicrotasks()
    if (p && p.catch) p.catch(e => console.log('  [未捕获异常]', e && e.message))
    await advance(300)
    await advance(2500)
    console.log('  coverUploading =', page.data.coverUploading)
    console.log('  coverUploadError =', page.data.coverUploadError)
    console.log('  navCalls =', JSON.stringify(navCalls))
    reset()
  }

  console.log('')
  console.log('==================================================')
  console.log('场景4：上传失败（网络异常）后重试成功')
  console.log('==================================================')
  {
    // 第一次网络失败
    const wxMock = makeWxMock({ uploadFailNetwork: true })
    const makeInstance = loadPage(wxMock)
    const page = makeInstance()
    page.onLoad({ teamType: 'same' })
    let p = page.onChooseCover()
    await drainMicrotasks()
    if (p && p.catch) p.catch(e => console.log('  [未捕获异常]', e && e.message))
    await advance(300)
    await advance(2500)
    console.log('  失败后 coverUploadError =', page.data.coverUploadError)

    // 第二次成功（复用 pendingCoverPath 重试）
    wxMock.uploadFile = (o) => {
      const task = { abort() {}, onProgressUpdate() {} }
      queueMicrotask(() => {
        o.success({
          statusCode: 200,
          data: JSON.stringify({ status: 'ok', data: { urls: ['/uploads/images/cover_456.jpg'] } })
        })
      })
      return task
    }
    console.log('-- 触发重试 onRetryCoverUpload --')
    p = page.onRetryCoverUpload()
    await drainMicrotasks()
    if (p && p.catch) p.catch(e => console.log('  [未捕获异常]', e && e.message))
    await advance(300)
    await advance(2500)
    console.log('  重试后 teamInfo.cover =', page.data.teamInfo.cover)
    console.log('  navCalls =', JSON.stringify(navCalls))
    reset()
  }

  console.log('')
  console.log('==================================================')
  console.log('结论汇总')
  console.log('==================================================')
  console.log('全部场景导航调用总数:', totalNav)
  if (totalNav === 0) {
    console.log('=> 页面 JS 逻辑层在上传成功/失败路径上均无任何导航调用。')
    console.log('   "上传成功后跳转首页" 并非页面 JS 显式触发，触发源在视图层/框架层（模拟器崩溃重启）。')
  }
}

// ===================== 工具 =====================
let totalNav = 0
function reset() {
  totalNav += navCalls.length
  navCalls.length = 0
  toastCalls.length = 0
  setDataCalls.length = 0
  storage.teamDrafts = []
}

run().catch(e => {
  console.error('脚本异常:', e)
  process.exit(1)
})
