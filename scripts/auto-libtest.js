// auto-libtest.js — 指定基础库版本下测试 uploadFile 是否崩溃（裸调用版）
const automator = require('miniprogram-automator')

const TINY_JPG_BASE64 =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAARCAADuAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6RkdNUldYWVpPTVFlWFlZVldYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVhYWVh//EALsQAAIBAwMCBAQEBAQEAAwAAAAAAAQECAxEEEiExQQRRYRRRcYGhIjKhscHR8QgUYnCS4vFjov/aAAgBAQAAPwD3AAAAAAAYAAABgAAAAAAGAAAAYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD//2Q=='

async function main() {
  const miniProgram = await automator.connect({ wsEndpoint: 'ws://localhost:9420' })
  console.log('[libtest] 已连接')

  const sdk = await miniProgram.systemInfo()
  console.log('[libtest] 当前基础库 SDKVersion:', sdk.SDKVersion)

  // 写入测试文件
  await miniProgram.evaluate(function (b64) {
    return new Promise((resolve, reject) => {
      const fs = wx.getFileSystemManager()
      fs.writeFile({
        filePath: `${wx.env.USER_DATA_PATH}/v5-cover.jpg`,
        data: b64, encoding: 'base64',
        success: () => resolve(1), fail: (e) => reject(new Error(e.errMsg))
      })
    })
  }, TINY_JPG_BASE64)

  // 连续 3 次裸 uploadFile，观察稳定性
  for (let round = 1; round <= 3; round++) {
    const r = await miniProgram.evaluate(function () {
      return new Promise((resolve) => {
        wx.uploadFile({
          url: 'http://localhost:3000/api/upload/images',
          filePath: `${wx.env.USER_DATA_PATH}/v5-cover.jpg`,
          name: 'images',
          success: (res) => resolve({ code: res.statusCode }),
          fail: (e) => resolve({ err: String(e.errMsg).slice(0, 60) })
        })
      })
    })
    let crashed = false
    for (let i = 0; i <= 12; i++) {
      await new Promise(r2 => setTimeout(r2, 500))
      const p = await miniProgram.evaluate(function () { return 1 }).catch(() => null)
      if (p === null) { crashed = true; break }
    }
    console.log(`[libtest] 第 ${round} 次 uploadFile=${JSON.stringify(r)} 崩溃=${crashed}`)
    if (crashed) {
      console.log('[libtest] *** 该基础库版本下仍会崩溃 ***')
      break
    }
  }
  await miniProgram.disconnect().catch(() => {})
}

main().catch(e => { console.error('[libtest] 失败:', e && e.message); process.exit(1) })
