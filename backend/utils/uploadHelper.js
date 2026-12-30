// backend/utils/uploadHelper.js
// 上传文件命名工具（当前已无调用方，保留作为行为约束的说明文档）
//
// 【重要背景】微信开发者工具模拟器的 wx.uploadFile 存在崩溃 bug：
//   当服务端"流式写盘（multer pipe 到磁盘）"与"响应前的同步文件系统 I/O
//   （renameSync 等）"组合出现时，uploadFile 成功返回 200 后，模拟器应用服务
//   会在 0.4~11s 内崩溃并冷启动（scene:1001），小程序被重置回入口首页。
//   2026-10-29 通过 20+ 组对照实验确认（实验脚本见 scripts/）：
//     - multer({ dest }) / dest+limits / dest+fileFilter / dest+limits+fileFilter
//       （无响应前 I/O）                     → 不触发
//     - multer({ storage: diskStorage })     → 触发
//     - dest+limits+fileFilter + 响应前 renameSync → 触发
//     - 纯 data 监听消费 + 响应前 renameSync       → 不触发（组合才触发）
//     - req.pipe(writeStream) 后 finish 内响应      → 触发
//
// 【最终方案】全项目上传统一使用 multer dest 简写模式 + limits/fileFilter，
// 响应直接返回 dest 原始文件名（32 位 hex、无扩展名），严禁在响应前对上传
// 文件做任何文件系统操作；无扩展名文件的 Content-Type 由 backend/index.js 中
// 挂载在 express.static 之前的嗅探中间件按文件头 magic bytes 提供。
//
// 历史说明：曾尝试"响应前 renameSync 补扩展名"方案（finalizeUploadName），
// 实测仍触发崩溃，已被上述最终方案替代。

module.exports = {};
