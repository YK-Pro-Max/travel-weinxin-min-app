/**
 * 后端看门狗：进程意外退出时自动重启（指数退避），并记录重启事件
 *
 * 用法：node backend/watchdog.js
 * 日志：backend/logs/watchdog-YYYY-MM-DD.log + 镜像应用日志 app-YYYY-MM-DD.log
 *
 * 启动/重启前会自动清理端口占用：
 * - 本项目残留的旧后端/旧看门狗进程 → 自动结束（含其父看门狗，防止两代看门狗互相拉起打架）
 * - 外部进程占用 → 打印占用进程信息并给出处理指引
 */
const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const PORT = Number(process.env.PORT || 3000);

const LOG_DIR = path.join(__dirname, 'logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

const today = () => new Date().toISOString().substring(0, 10);
let currentDate = today();
let logFd = null;

function log(msg) {
  const d = today();
  if (d !== currentDate || logFd === null) {
    if (logFd !== null) fs.closeSync(logFd);
    currentDate = d;
    logFd = fs.openSync(path.join(LOG_DIR, `watchdog-${d}.log`), 'a');
  }
  fs.writeSync(logFd, `[${new Date().toISOString()}] [watchdog] ${msg}\n`);
  console.log(`[watchdog] ${msg}`);
}

const CHILD = path.join(__dirname, 'index.js');
let child = null;
let intentionallyStopped = false;
let restartCount = 0;
let lastStartAt = 0;
let consecutiveFastFails = 0;

// ---------- 端口占用自动清理 ----------

function findListenPids(port) {
  try {
    const out = execSync('netstat -ano -p tcp', { encoding: 'utf8' });
    const pids = [];
    for (const line of out.split('\n')) {
      const m = line.match(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i);
      if (m && Number(m[1]) === port) pids.push(Number(m[2]));
    }
    return [...new Set(pids)];
  } catch (_) {
    return [];
  }
}

function getProcessInfo(pid) {
  try {
    const out = execSync(
      `powershell -NoProfile -Command "$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if($p){ $p.CommandLine; $p.ParentProcessId }"`,
      { encoding: 'utf8' }
    ).trim().split(/\r?\n/);
    return { cmdline: (out[0] || '').trim(), parentPid: Number(out[1]) || 0 };
  } catch (_) {
    return { cmdline: '', parentPid: 0 };
  }
}

// 是否为本项目后端/看门狗的 node 进程（命令行含 index.js/watchdog.js + 项目特征）
function isOwnBackend(cmdline) {
  if (!cmdline) return false;
  const lower = cmdline.toLowerCase();
  if (!lower.includes('node')) return false;
  return (lower.includes('index.js') || lower.includes('watchdog.js')) &&
         (lower.includes('wecheat') || lower.includes('backend'));
}

function killPid(pid) {
  try {
    execSync(`taskkill /PID ${pid} /F /T`, { stdio: 'ignore' });
    return true;
  } catch (_) {
    return false;
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// 启动前清理端口：杀掉本项目残留实例（连同其父看门狗），外部占用则仅提示
// 返回 'free' | 'killed' | 'foreign'
function clearStaleBackend() {
  const pids = findListenPids(PORT);
  if (pids.length === 0) return 'free';

  let killed = false;
  let foreign = false;
  for (const pid of pids) {
    if (pid === process.pid) continue;
    const info = getProcessInfo(pid);
    if (isOwnBackend(info.cmdline)) {
      // 先结束其父看门狗（若有），避免旧看门狗检测到子进程退出后又拉起，与新实例互相厮杀
      if (info.parentPid && info.parentPid !== process.pid) {
        const parent = getProcessInfo(info.parentPid);
        if (isOwnBackend(parent.cmdline)) {
          log(`同时结束旧看门狗进程 PID=${info.parentPid}`);
          killPid(info.parentPid);
        }
      }
      log(`端口 ${PORT} 被本项目旧后端进程占用 (PID=${pid}: ${info.cmdline || '未知'})，自动结束`);
      killPid(pid);
      killed = true;
    } else {
      log(`端口 ${PORT} 被外部进程占用 (PID=${pid}${info.cmdline ? ': ' + info.cmdline : '，进程信息获取失败'})，` +
          `如需释放请执行: Get-NetTCPConnection -LocalPort ${PORT} | Select OwningProcess 后 taskkill /PID <pid> /F`);
      foreign = true;
    }
  }

  if (killed) {
    // 等待端口释放（最多 5s）
    for (let i = 0; i < 10; i++) {
      if (findListenPids(PORT).length === 0) break;
      sleepSync(500);
    }
  }
  return foreign ? 'foreign' : (killed ? 'killed' : 'free');
}

function start() {
  const state = clearStaleBackend();
  if (state === 'killed') log('旧实例已清理，启动新后端进程');

  child = spawn(process.execPath, [CHILD], {
    cwd: path.join(__dirname, '..'), // 与 npm start 一致：从项目根目录加载根 .env
    stdio: ['ignore', 'inherit', 'inherit'],
    env: process.env
  });
  lastStartAt = Date.now();
  log(`启动后端进程 PID=${child.pid}`);
  restartCount++;

  child.on('exit', (code, signal) => {
    if (intentionallyStopped) {
      log(`后端进程已退出 code=${code} signal=${signal}（人为停止，不再重启）`);
      return;
    }
    // 秒退（如 EADDRINUSE 端口被占）时指数退避：3s→6s→…→30s 封顶，
    // 避免旧实例未清理期间每 3 秒空转重启一次；正常运行超过 10s 视为健康，重置计数
    const runtime = Date.now() - lastStartAt;
    if (runtime < 10 * 1000) {
      consecutiveFastFails++;
    } else {
      consecutiveFastFails = 0;
    }
    const delay = Math.min(3000 * Math.max(1, consecutiveFastFails), 30000);
    log(`后端进程异常退出 code=${code} signal=${signal}（运行 ${Math.round(runtime / 1000)}s），` +
        `${delay / 1000}s 后自动重启（第 ${restartCount} 次启动` +
        (consecutiveFastFails > 1 ? `，连续秒退 ${consecutiveFastFails} 次，注意检查端口占用/启动报错` : '') + '）');
    setTimeout(start, delay);
  });
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    intentionallyStopped = true;
    log(`收到 ${sig}，停止后端进程并退出`);
    if (child) {
      try { child.kill(sig); } catch (_) { /* ignore */ }
    }
    setTimeout(() => process.exit(0), 1000);
  });
}

if (require.main === module) {
  log('看门狗已启动，监控 backend/index.js');
  start();
}

module.exports = { PORT, findListenPids, getProcessInfo, isOwnBackend, clearStaleBackend };
