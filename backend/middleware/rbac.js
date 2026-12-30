/**
 * 访山河 · RBAC 权限控制中间件
 * 基于角色的访问控制 (Role-Based Access Control)
 */

// 角色定义
const ROLES = {
  SUPER_ADMIN: 'super_admin',   // 超级管理员 - 所有权限
  ADMIN: 'admin',               // 管理员 - 管理权限
  EDITOR: 'editor',             // 编辑 - 内容管理
  VIEWER: 'viewer'              // 查看者 - 只读
};

// 权限定义
const PERMISSIONS = {
  // 仪表盘
  DASHBOARD_VIEW: 'dashboard:view',
  
  // 用户管理
  USER_VIEW: 'user:view',
  USER_CREATE: 'user:create',
  USER_EDIT: 'user:edit',
  USER_DELETE: 'user:delete',
  USER_STATUS: 'user:status',
  USER_BULK: 'user:bulk',
  USER_EXPORT: 'user:export',
  
  // 内容管理
  CONTENT_VIEW: 'content:view',
  CONTENT_CREATE: 'content:create',
  CONTENT_EDIT: 'content:edit',
  CONTENT_DELETE: 'content:delete',
  CONTENT_PUBLISH: 'content:publish',
  CONTENT_REVIEW: 'content:review',
  CONTENT_BULK: 'content:bulk',
  
  // 订单管理
  ORDER_VIEW: 'order:view',
  ORDER_EDIT: 'order:edit',
  ORDER_DELETE: 'order:delete',
  ORDER_STATUS: 'order:status',
  ORDER_EXPORT: 'order:export',
  ORDER_REFUND: 'order:refund',
  
  // 公益任务
  TASK_VIEW: 'task:view',
  TASK_CREATE: 'task:create',
  TASK_EDIT: 'task:edit',
  TASK_DELETE: 'task:delete',
  TASK_REVIEW: 'task:review',
  TASK_EXPORT: 'task:export',
  
  // 学生认证管理
  STUDENT_AUTH_VIEW: 'student_auth:view',
  STUDENT_AUTH_APPROVE: 'student_auth:approve',
  STUDENT_AUTH_REJECT: 'student_auth:reject',
  
  // 系统管理
  ADMIN_VIEW: 'admin:view',
  ADMIN_CREATE: 'admin:create',
  ADMIN_EDIT: 'admin:edit',
  ADMIN_DELETE: 'admin:delete',
  SYSTEM_LOG: 'system:log',
  SYSTEM_CONFIG: 'system:config'
};

// 角色权限映射
const ROLE_PERMISSIONS = {
  [ROLES.SUPER_ADMIN]: Object.values(PERMISSIONS), // 所有权限
  [ROLES.ADMIN]: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.USER_VIEW, PERMISSIONS.USER_CREATE, PERMISSIONS.USER_EDIT, PERMISSIONS.USER_DELETE, PERMISSIONS.USER_STATUS, PERMISSIONS.USER_BULK, PERMISSIONS.USER_EXPORT,
    PERMISSIONS.CONTENT_VIEW, PERMISSIONS.CONTENT_CREATE, PERMISSIONS.CONTENT_EDIT, PERMISSIONS.CONTENT_DELETE, PERMISSIONS.CONTENT_PUBLISH, PERMISSIONS.CONTENT_REVIEW, PERMISSIONS.CONTENT_BULK,
    PERMISSIONS.ORDER_VIEW, PERMISSIONS.ORDER_EDIT, PERMISSIONS.ORDER_STATUS, PERMISSIONS.ORDER_EXPORT,
    PERMISSIONS.TASK_VIEW, PERMISSIONS.TASK_CREATE, PERMISSIONS.TASK_EDIT, PERMISSIONS.TASK_REVIEW,
    PERMISSIONS.STUDENT_AUTH_VIEW, PERMISSIONS.STUDENT_AUTH_APPROVE, PERMISSIONS.STUDENT_AUTH_REJECT,
    PERMISSIONS.ADMIN_VIEW, PERMISSIONS.SYSTEM_LOG
  ],
  [ROLES.EDITOR]: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.CONTENT_VIEW, PERMISSIONS.CONTENT_CREATE, PERMISSIONS.CONTENT_EDIT, PERMISSIONS.CONTENT_PUBLISH, PERMISSIONS.CONTENT_REVIEW,
    PERMISSIONS.TASK_VIEW, PERMISSIONS.TASK_CREATE, PERMISSIONS.TASK_EDIT, PERMISSIONS.TASK_REVIEW,
    PERMISSIONS.USER_VIEW,
    PERMISSIONS.STUDENT_AUTH_VIEW
  ],
  [ROLES.VIEWER]: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.USER_VIEW,
    PERMISSIONS.CONTENT_VIEW,
    PERMISSIONS.ORDER_VIEW,
    PERMISSIONS.TASK_VIEW
  ]
};

/**
 * 检查管理员是否有指定权限
 */
function hasPermission(adminRole, permission) {
  const permissions = ROLE_PERMISSIONS[adminRole];
  if (!permissions) return false;
  return permissions.includes(permission);
}

/**
 * RBAC 权限检查中间件工厂函数
 * @param {string} permission - 需要的权限标识
 * @returns {function} Express中间件
 */
function requirePermission(permission) {
  return (req, res, next) => {
    const admin = req.admin;
    
    if (!admin) {
      return res.status(401).json({
        status: 'error',
        message: '未认证'
      });
    }
    
    // 超级管理员拥有所有权限
    if (admin.role === ROLES.SUPER_ADMIN) {
      return next();
    }
    
    if (!hasPermission(admin.role, permission)) {
      return res.status(403).json({
        status: 'error',
        message: '权限不足',
        required: permission
      });
    }
    
    next();
  };
}

/**
 * 检查是否为超级管理员
 */
function requireSuperAdmin(req, res, next) {
  const admin = req.admin;
  
  if (!admin) {
    return res.status(401).json({
      status: 'error',
      message: '未认证'
    });
  }
  
  if (admin.role !== ROLES.SUPER_ADMIN) {
    return res.status(403).json({
      status: 'error',
      message: '需要超级管理员权限'
    });
  }
  
  next();
}

module.exports = {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  hasPermission,
  requirePermission,
  requireSuperAdmin
};