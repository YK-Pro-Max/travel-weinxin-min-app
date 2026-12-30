/**
 * 崩溃防护与持久化日志（必须在所有其他模块之前加载）
 *
 * 解决的问题：
 *   1. stdout 日志随进程消失，崩溃原因永远丢失 → 全部输出镜像写入 backend/logs/
 *   2. Node 24 下 unhandledRejection 默认直接杀死进程（Express 4 捕获不了 async 异常）
 *      → 兜底记录并保持进程存活，服务不中断
 *   3. uncaughtException（同步代码崩溃）→ 完整记录后退出，交由看门狗 3 秒内拉起
 *
 * 日志文件：backend/logs/app-YYYY-MM-DD.log（自动按天切分）
 */
const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', 'logs');
if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

const today = () => new Date().toISOString().substring(0, 10);
const ts = () => new Date().toISOString();

// 当天日志文件句柄（按天惰性切换）
let currentDate = today();
let logStream = null;

function getStream() {
  const d = today();
  if (d !== currentDate || !logStream) {
    if (logStream) logStream.end();
    currentDate = d;
    logStream = fs.createWriteStream(path.join(LOG_DIR, `app-${d}.log`), { flags: 'a' });
  }
  return logStream;
}

function writeLine(level, args) {
  try {
    const body = args.map(a => {
      if (a instanceof Error) return a.stack || a.message;
      if (typeof a === 'object') {
        try { return JSON.stringify(a); } catch (_) { return String(a); }
      }
      return String(a);
    }).join(' ');
    getStream().write(`[${ts()}] [${level}] ${body}\n`);
  } catch (_) { /* 日志失败不能影响业务 */ }
}

// 镜像 console 输出到文件（保留原有 stdout 行为，供开发者终端实时查看）
for (const level of ['log', 'error', 'warn', 'info']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    original(...args);
    writeLine(level.toUpperCase(), args);
  };
}

// 启动标记（便于在日志中区分进程生命周期）
const START_MARKER = `================ 后端进程启动 PID=${process.pid} node=${process.version} ================`;
getStream().write(`[${ts()}] [BOOT] ${START_MARKER}\n`);

// ---- unhandledRejection：记录并保持存活（防止偶发异步错误杀死整个服务）----
process.on('unhandledRejection', (reason) => {
  const where = reason && reason.stack ? reason.stack.split('\n').slice(0, 4).join(' | ') : String(reason);
  console.error('[UNHANDLED_REJECTION] 已兜底捕获（进程保持运行）:', where);
});

// ---- uncaughtException：同步崩溃无法安全恢复，记录完整堆栈后退出（看门狗自动拉起）----
process.on('uncaughtException', (err) => {
  try {
    writeLine('FATAL', ['[UNCAUGHT_EXCEPTION] 进程即将退出，堆栈:', err && err.stack ? err.stack : err]);
  } catch (_) { /* ignore */ }
  setTimeout(() => process.exit(1), 100).unref();
});

// ---- 退出标记 ----
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    writeLine('EXIT', [`收到 ${sig}，进程正常关闭`]);
  });
}
process.on('exit', (code) => {
  try {
    getStream().write(`[${ts()}] [EXIT] 进程退出 code=${code} 运行时长=${Math.round(process.uptime())}s\n`);
  } catch (_) { /* ignore */ }
});

module.exports = { LOG_DIR };
