// auto-repro-create-team.js (v4)
// 真实复现发起组队页封面上传 → 观察是否异常跳转回首页
// 全部通过 miniProgram.evaluate 驱动（避开 callMethod/currentPage 兼容性问题）
// 判定依据：
//   a) 页面栈中 create-team 消失/重置为入口页
//   b) 捕获 app onLaunch 冷启动日志 = 模拟器崩溃重启
const automator = require('miniprogram-automator')

const ROUNDS = (() => {
  const i = process.argv.indexOf('--rounds')
  return i > -1 ? parseInt(process.argv[i + 1]) || 3 : 3
})()

const TINY_JPG_BASE64 =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAARCAADuAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6RkdNUldYWVpPTVFlWFlZVldYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVh//EALsQAAIBAwMCBAQEBAQEAAwAAAAAAAQECAxEEEiExQQRRYRRRcYGhIjKhscHR8QgUYnCS4vFjov/aAAgBAQAAPwD3AAAAAAAYAAABgAAAAAAGAAAAYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD//2Q=='

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

async function main() {
  console.log('[repro] 连接自动化端口 9420 ...')
  const miniProgram = await automator.connect({ wsEndpoint: 'ws://localhost:9420' })
  console.log('[repro] 已连接')

  let coldStarts = 0
  await miniProgram.on('console', (msg) => {
    const text = (msg.args || []).map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
    if (text.indexOf('智旅先锋小程序启动') > -1) {
      coldStarts++
      console.log('    *** 检测到小程序冷启动（onLaunch）——模拟器崩溃重启签名 ***')
    }
  })

  try {
    // ---- 清理草稿，避免恢复弹窗干扰 ----
    await miniProgram.evaluate(function () {
      wx.removeStorageSync('teamDrafts')
    })

    // ---- 导航到发起组队页 ----
    await miniProgram.reLaunch('/pages/match/create-team?teamType=same')
      .catch(e => console.log('[repro] reLaunch 异常（可忽略）:', e.message))
    await sleep(1500)

    let nav = await miniProgram.evaluate(function () {
      const pages = getCurrentPages()
      return { stack: pages.map(p => p.route), hasMethod: typeof pages[pages.length - 1].onChooseCover }
    })
    console.log('[repro] 页面栈:', JSON.stringify(nav.stack), 'onChooseCover:', nav.hasMethod)
    if (!nav.stack.some(p => p.includes('create-team'))) throw new Error('未能进入发起组队页')

    // ---- 写入沙箱图片 + 覆盖 chooseMedia ----
    await miniProgram.evaluate(function (b64) {
      return new Promise((resolve, reject) => {
        const fs = wx.getFileSystemManager()
        const p = `${wx.env.USER_DATA_PATH}/repro-cover.jpg`
        fs.writeFile({
          filePath: p, data: b64, encoding: 'base64',
          success: () => {
            // 覆盖 chooseMedia：直接回调真实沙箱文件（绕过相册对话框）
            wx.chooseMedia = function (o) {
              o.success({ tempFiles: [{ tempFilePath: p, size: 4096 }] })
            }
            resolve(p)
          },
          fail: (e) => reject(new Error(e.errMsg))
        })
      })
    }, TINY_JPG_BASE64)
    console.log('[repro] 沙箱图片已写入，chooseMedia 已接管')

    // ---- 每轮上传 + 观察跳转 ----
    for (let round = 1; round <= ROUNDS; round++) {
      console.log(`\n[repro] ===== 第 ${round} 轮上传 =====`)
      const r = await miniProgram.evaluate(function () {
        return new Promise((resolve) => {
          const pages = getCurrentPages()
          const p = pages[pages.length - 1]
          if (!p || typeof p.onChooseCover !== 'function') {
            resolve({ ok: false, err: '页面实例缺失: ' + (pages.map(x => x.route).join(',')) })
            return
          }
          Promise.resolve(p.onChooseCover()).then(
            () => resolve({ ok: true }),
            (e) => resolve({ ok: false, err: e && e.message })
          )
        })
      })
      console.log('[repro] onChooseCover 结果:', JSON.stringify(r))

      // 上传完成后密集观察 6 秒
      let jumped = false
      for (let wait = 0; wait <= 6000; wait += 400) {
        await sleep(400)
        const paths = await miniProgram.evaluate(function () {
          return getCurrentPages().map(p => p.route)
        })
        const still = paths.some(x => String(x).includes('create-team'))
        if (!still) {
          console.log(`[repro] (+${wait}ms) *** 异常跳转！页面栈: ${JSON.stringify(paths)} ***`)
          jumped = true
          break
        }
      }
      if (!jumped) {
        const st = await miniProgram.evaluate(function () {
          const pages = getCurrentPages()
          const p = pages[pages.length - 1]
          return p.route.includes('create-team') ? {
            cover: p.data.teamInfo.cover,
            coverUrl: String(p.data.coverUrl).slice(0, 60),
            uploading: p.data.coverUploading,
            err: p.data.coverUploadError,
            step: p.data.currentStep
          } : { gone: true }
        })
        console.log('[repro] 上传后状态:', JSON.stringify(st))
      } else {
        console.log('[repro] ===== 已复现异常跳转，停止 =====')
        break
      }
    }

    console.log('\n[repro] 结论：冷启动(崩溃重启)次数 =', coldStarts)
    await miniProgram.disconnect().catch(() => {})
  } catch (e) {
    console.error('[repro] 失败:', e && (e.stack || e.message))
    process.exit(1)
  }
}

main()
