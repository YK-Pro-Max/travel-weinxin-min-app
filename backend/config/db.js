const mysql = require('mysql2/promise');

// 加载环境变量
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const poolConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'wecheat',
  port: parseInt(process.env.DB_PORT || '3306'),
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: parseInt(process.env.DB_POOL_SIZE || '20'),
  queueLimit: parseInt(process.env.DB_QUEUE_LIMIT || '50'),
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  connectTimeout: parseInt(process.env.DB_CONNECT_TIMEOUT || '10000'),
  // 空闲连接回收
  idleTimeout: 60000
};

const pool = mysql.createPool(poolConfig);

// ==================== 连接池监控 ====================

let poolStats = {
  totalConnections: 0,
  activeConnections: 0,
  idleConnections: 0,
  waitingRequests: 0,
  lastHealthCheck: null,
  isHealthy: true,
  errors: []
};

/**
 * 获取连接池统计信息
 */
const getPoolStats = () => {
  try {
    // mysql2 连接池内部属性（可能因版本而异）
    const internalPool = pool.pool;
    if (internalPool) {
      poolStats.totalConnections = internalPool._allConnections ? internalPool._allConnections.length : 0;
      poolStats.activeConnections = internalPool._acquiringConnections ? internalPool._acquiringConnections.length : 0;
      poolStats.idleConnections = internalPool._freeConnections ? internalPool._freeConnections.length : 0;
    }
    // 统计等待队列
    poolStats.waitingRequests = internalPool ? (internalPool._connectionQueue ? internalPool._connectionQueue.length : 0) : 0;
    poolStats.lastHealthCheck = new Date().toISOString();
    poolStats.poolConfig = {
      connectionLimit: poolConfig.connectionLimit,
      queueLimit: poolConfig.queueLimit,
      host: poolConfig.host,
      database: poolConfig.database
    };
  } catch (e) {
    console.error('[DB] 获取连接池统计失败:', e.message);
  }
  return poolStats;
};

/**
 * 数据库健康检查
 */
const healthCheck = async () => {
  const startTime = Date.now();
  let connection = null;
  try {
    connection = await pool.getConnection();
    const [result] = await connection.execute('SELECT 1 as health');

    const latency = Date.now() - startTime;
    poolStats.isHealthy = true;
    poolStats.lastHealthCheck = new Date().toISOString();
    poolStats.lastLatency = latency;

    return { healthy: true, latency, ...poolStats };
  } catch (error) {
    poolStats.isHealthy = false;
    poolStats.errors.push({
      time: new Date().toISOString(),
      message: error.message
    });
    // 只保留最近10条错误
    if (poolStats.errors.length > 10) {
      poolStats.errors = poolStats.errors.slice(-10);
    }

    return { healthy: false, error: error.message, ...poolStats };
  } finally {
    // 健康检查每 30s 执行一次，execute 失败时若不释放会持续泄漏连接直至池耗尽
    if (connection) connection.release();
  }
};

/**
 * 定期健康检查心跳
 */
let healthCheckInterval = null;
const startHealthCheck = (intervalMs = 30000) => {
  if (healthCheckInterval) return;
  healthCheckInterval = setInterval(async () => {
    await healthCheck();
  }, intervalMs);
  console.log(`[DB] 健康检查已启动，间隔: ${intervalMs}ms`);
};

const stopHealthCheck = () => {
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
    healthCheckInterval = null;
  }
};

// 自动启动健康检查
startHealthCheck();

// ==================== 连接错误处理 ====================

pool.on('error', (err) => {
  console.error('[DB] 连接池错误:', err.message);
  poolStats.errors.push({
    time: new Date().toISOString(),
    message: err.message
  });
});

pool.on('connection', (connection) => {
  if (process.env.NODE_ENV === 'development') {
    console.log(`[DB] 新连接建立，线程ID: ${connection.threadId}`);
  }
});

pool.on('acquire', (connection) => {
  // 连接被获取
});

pool.on('release', (connection) => {
  // 连接被释放
});

module.exports = pool;
module.exports.getPoolStats = getPoolStats;
module.exports.healthCheck = healthCheck;
module.exports.startHealthCheck = startHealthCheck;
module.exports.stopHealthCheck = stopHealthCheck;
module.exports.poolConfig = poolConfig;
