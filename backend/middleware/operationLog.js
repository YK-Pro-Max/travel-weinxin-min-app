/**
 * 访山河 · 操作日志中间件
 * 记录管理员对关键数据的操作，用于审计追溯
 */
const pool = require('../config/db');
const { getClientIp } = require('./security');

/**
 * 记录管理操作日志
 * @param {Object} admin - 管理员对象 (含 id, username)
 * @param {Object} req - Express 请求对象
 * @param {string} operation - 操作类型: task_create, task_edit, task_enable, task_disable
 * @param {string} targetType - 目标类型: charity_task
 * @param {number} targetId - 目标ID
 * @param {string} targetName - 目标名称
 * @param {Object} detail - 操作详情 (变更字段及新旧值)
 */
async function logOperation(admin, req, operation, targetType, targetId, targetName, detail = {}) {
  try {
    const ipAddress = getClientIp(req);
    const userAgent = (req.headers['user-agent'] || '').substring(0, 500);

    await pool.execute(
      `INSERT INTO operation_logs 
       (admin_id, admin_username, operation, target_type, target_id, target_name, detail, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        admin.id,
        admin.username,
        operation,
        targetType,
        targetId,
        targetName || '',
        JSON.stringify(detail),
        ipAddress,
        userAgent
      ]
    );
  } catch (error) {
    // 日志记录失败不影响主业务
    console.error('[OperationLog] 记录操作日志失败:', error.message);
  }
}

/**
 * 记录任务创建日志
 */
async function logTaskCreate(admin, req, taskId, taskTitle, taskData) {
  await logOperation(admin, req, 'task_create', 'charity_task', taskId, taskTitle, {
    created: taskData
  });
}

/**
 * 记录任务编辑日志
 */
async function logTaskEdit(admin, req, taskId, taskTitle, changes) {
  await logOperation(admin, req, 'task_edit', 'charity_task', taskId, taskTitle, {
    changes
  });
}

/**
 * 记录任务启用日志
 */
async function logTaskEnable(admin, req, taskId, taskTitle) {
  await logOperation(admin, req, 'task_enable', 'charity_task', taskId, taskTitle, {
    from: 'disabled',
    to: 'enabled'
  });
}

/**
 * 记录任务下架日志
 */
async function logTaskDisable(admin, req, taskId, taskTitle) {
  await logOperation(admin, req, 'task_disable', 'charity_task', taskId, taskTitle, {
    from: 'enabled',
    to: 'disabled'
  });
}

module.exports = {
  logOperation,
  logTaskCreate,
  logTaskEdit,
  logTaskEnable,
  logTaskDisable
};