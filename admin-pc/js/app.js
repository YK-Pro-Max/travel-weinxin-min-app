/**
 * 访山河 · PC管理后台 - 主应用控制器
 * 处理登录、导航、权限和页面生命周期
 */
(function() {
  'use strict';

  // ============ Toast 工具 ============
  const Toast = {
    container: null,
    init() {
      if (!this.container) {
        this.container = document.createElement('div');
        this.container.className = 'toast-container';
        document.body.appendChild(this.container);
      }
    },
    show(msg, type, duration) {
      type = type || 'info';
      duration = duration || 3000;
      this.init();
      const el = document.createElement('div');
      el.className = 'toast ' + type;
      el.textContent = msg;
      this.container.appendChild(el);
      setTimeout(function() { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; setTimeout(function() { el.remove(); }, 300); }, duration);
    },
    success: function(m) { this.show(m, 'success'); },
    error: function(m) { this.show(m, 'error'); },
    warning: function(m) { this.show(m, 'warning'); }
  };

  // ============ 确认对话框 ============
  const Confirm = {
    show: function(title, message, onConfirm) {
      var overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML = '<div class="modal"><div class="modal-header"><div class="modal-title">' + title + '</div><button class="modal-close">&times;</button></div><div class="modal-body"><p>' + message + '</p></div><div class="modal-footer"><button class="btn btn-outline cancel-btn">取消</button><button class="btn btn-danger confirm-btn">确定</button></div></div>';
      overlay.querySelector('.modal-close').addEventListener('click', function() { overlay.remove(); });
      overlay.querySelector('.cancel-btn').addEventListener('click', function() { overlay.remove(); });
      overlay.querySelector('.confirm-btn').addEventListener('click', function() { overlay.remove(); if (onConfirm) onConfirm(); });
      document.body.appendChild(overlay);
    }
  };

  // ============ 角色名称映射 ============
  var ROLE_NAMES = {
    super_admin: '超级管理员',
    admin: '管理员',
    editor: '编辑',
    viewer: '查看者'
  };

  // ============ 主应用 ============
  var App = {
    currentPage: 'dashboard',
    adminInfo: null,
    permissions: [],
    pageModules: {},

    // 注册页面模块
    register: function(name, module) {
      this.pageModules[name] = module;
    },

    // 导航到页面
    navigate: function(pageId) {
      var self = this;
      if (pageId === 'logout') { this.logout(); return; }
      if (pageId === self.currentPage && document.getElementById('content-area').children.length > 1) return;

      self.currentPage = pageId;

      // 更新侧边栏高亮
      document.querySelectorAll('.nav-item').forEach(function(item) {
        item.classList.remove('active');
      });
      var navItem = document.querySelector('[data-page="' + pageId + '"]');
      if (navItem) navItem.classList.add('active');

      // 更新顶栏
      var titles = { dashboard: '数据仪表盘', users: '用户管理', contents: '内容管理', orders: '订单管理', goods: '商品管理', admins: '管理员管理', tasks: '公益任务管理', 'student-auth': '学生认证管理', spots: '景点留言管理' };
      var breadcrumbs = { dashboard: '首页 / 数据仪表盘', users: '管理 / 用户管理', contents: '管理 / 内容管理', orders: '管理 / 订单管理', goods: '管理 / 商品管理', admins: '系统 / 管理员管理', tasks: '管理 / 公益任务', 'student-auth': '管理 / 学生认证', spots: '管理 / 景点留言' };
      document.getElementById('page-title').textContent = titles[pageId] || pageId;
      document.getElementById('breadcrumb').textContent = breadcrumbs[pageId] || pageId;

      // 渲染页面
      self.renderPage(pageId);
    },

    // 渲染页面
    renderPage: function(pageId) {
      var area = document.getElementById('content-area');
      area.innerHTML = '<div class="loading-overlay"><div class="spinner"></div><div style="color:var(--text-muted);">加载中...</div></div>';

      var module = this.pageModules[pageId];
      if (module && module.render) {
        try {
          module.render(area, this.adminInfo, this.permissions);
        } catch(e) {
          area.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">页面渲染失败: ' + e.message + '</div></div>';
          console.error('渲染页面失败:', pageId, e);
        }
      } else {
        area.innerHTML = '<div class="empty-state"><div class="empty-state-icon">📄</div><div class="empty-state-text">页面模块未加载: ' + pageId + '</div></div>';
      }
    },

    // 登录
    login: function(username, password) {
      var self = this;
      var btn = document.getElementById('login-btn');
      btn.disabled = true;
      btn.classList.add('btn-loading');

      API.post(API.endpoints.adminLogin, { username: username, password: password })
        .then(function(res) {
          btn.disabled = false;
          btn.classList.remove('btn-loading');

          if (res.status === 'ok') {
            localStorage.setItem('adminToken', res.data.token);
            localStorage.setItem('adminInfo', JSON.stringify(res.data.admin));
            document.getElementById('login-form-content').style.display = 'none';
            document.getElementById('login-success').style.display = 'block';
            setTimeout(function() { self.showAdmin(); }, 1200);
          } else {
            Toast.error(res.message || '登录失败');
          }
        })
        .catch(function(err) {
          btn.disabled = false;
          btn.classList.remove('btn-loading');
          Toast.error('网络请求失败或后端未启动');
        });
    },

    // 显示管理后台
    showAdmin: function() {
      var self = this;
      var info = JSON.parse(localStorage.getItem('adminInfo') || '{}');
      self.adminInfo = info;

      document.getElementById('login-page').style.display = 'none';
      document.getElementById('admin-layout').style.display = 'flex';

      document.getElementById('sidebar-username').textContent = info.username || '管理员';
      document.getElementById('sidebar-role').textContent = ROLE_NAMES[info.role] || info.role || '未知角色';

      // 加载权限信息
      API.get('/admin/admins/my-permissions')
        .then(function(res) {
          if (res.status === 'ok' && res.data) {
            self.permissions = res.data.permissions || [];
            // 根据权限显示/隐藏管理页面
            if (self.permissions.indexOf('admin:view') !== -1) {
              document.getElementById('nav-admins').style.display = 'flex';
            }
            if (self.permissions.indexOf('student_auth:view') !== -1) {
              document.getElementById('nav-student-auth').style.display = 'flex';
            }
          }
        })
        .catch(function() {});

    // 渲染仪表盘
      self.navigate('dashboard');

      // 连接 WebSocket 实时推送
      self.connectAdminWS();
    },

    // ============ WebSocket 实时连接（管理员端） ============
    _adminWs: null,
    _adminWsReconnectTimer: null,
    _adminWsReconnectAttempts: 0,

    connectAdminWS: function() {
      var self = this;
      if (self._adminWs) {
        try { self._adminWs.close(); } catch(e) {}
        self._adminWs = null;
      }

      // 从当前 API baseURL 推导 WebSocket URL
      var apiBase = API.getBaseURL ? API.getBaseURL() : '';
      if (!apiBase) {
        // 默认从 location 推导
        var loc = window.location;
        apiBase = (loc.protocol === 'https:' ? 'https://' : 'http://') + loc.hostname + ':3000/api';
      }
      var wsURL = apiBase.replace(/^http:/, 'ws:').replace(/\/api$/, '') + '/ws?role=admin';

      console.log('[AdminWS] 连接中:', wsURL);
      try {
        self._adminWs = new WebSocket(wsURL);
      } catch(e) {
        console.error('[AdminWS] 连接失败:', e);
        self._scheduleAdminWSReconnect();
        return;
      }

      self._adminWs.onopen = function() {
        self._adminWsReconnectAttempts = 0;
        console.log('[AdminWS] 已连接');
        // 更新仪表盘连接状态
        var wsIndicator = document.getElementById('ws-status-indicator');
        if (wsIndicator) { wsIndicator.textContent = '🟢 实时'; wsIndicator.style.color = 'var(--success)'; }
      };

      self._adminWs.onmessage = function(event) {
        try {
          var msg = JSON.parse(event.data);
          self._handleAdminWSMessage(msg);
        } catch(e) { console.error('[AdminWS] 消息解析失败:', e); }
      };

      self._adminWs.onerror = function() {
        console.error('[AdminWS] 连接错误');
        var wsIndicator = document.getElementById('ws-status-indicator');
        if (wsIndicator) { wsIndicator.textContent = '🔴 离线'; wsIndicator.style.color = 'var(--danger)'; }
      };

      self._adminWs.onclose = function(event) {
        console.log('[AdminWS] 已断开:', event.code);
        var wsIndicator = document.getElementById('ws-status-indicator');
        if (wsIndicator) { wsIndicator.textContent = '🟡 重连中'; wsIndicator.style.color = 'var(--warning)'; }
        // 自动重连
        self._scheduleAdminWSReconnect();
      };
    },

    _scheduleAdminWSReconnect: function() {
      var self = this;
      if (self._adminWsReconnectAttempts >= 10) return;
      var delay = Math.min(1000 * Math.pow(2, self._adminWsReconnectAttempts), 30000);
      self._adminWsReconnectAttempts++;
      self._adminWsReconnectTimer = setTimeout(function() {
        self.connectAdminWS();
      }, delay);
    },

    _handleAdminWSMessage: function(msg) {
      var self = this;
      switch(msg.type) {
        case 'welcome':
          console.log('[AdminWS] 欢迎，clientId:', msg.data && msg.data.clientId);
          break;
        case 'pong':
          break;
        case 'task.submission_reviewed_admin':
          // 审核操作后刷新待审核计数
          self.loadPendingCount();
          break;
        default:
          break;
      }
    },

    // 断开 WebSocket
    disconnectAdminWS: function() {
      if (this._adminWsReconnectTimer) {
        clearTimeout(this._adminWsReconnectTimer);
        this._adminWsReconnectTimer = null;
      }
      if (this._adminWs) {
        try { this._adminWs.close(1000, 'logout'); } catch(e) {}
        this._adminWs = null;
      }
      this._adminWsReconnectAttempts = 0;
    },

    // 退出登录
    logout: function() {
      var self = this;
      Confirm.show('确认退出', '确定要退出管理后台吗？', function() {
        self.disconnectAdminWS();
        localStorage.removeItem('adminToken');
        localStorage.removeItem('adminInfo');
        self.adminInfo = null;
        self.permissions = [];
        document.getElementById('admin-layout').style.display = 'none';
        document.getElementById('login-page').style.display = 'flex';
        document.getElementById('login-form-content').style.display = 'block';
        document.getElementById('login-success').style.display = 'none';
        document.getElementById('login-username').value = '';
        document.getElementById('login-password').value = '';
      });
    },

    // 检查是否有权限
    hasPerm: function(perm) {
      if (!this.permissions || this.permissions.length === 0) return true; // 未加载时放行
      return this.permissions.indexOf(perm) !== -1;
    },

    // 加载待审核公益任务数量
    loadPendingCount: function() {
      var badge = document.getElementById('nav-tasks-badge');
      if (badge) {
        API.get(API.endpoints.adminCharityTasksPendingCount)
          .then(function(res) {
            if (res.status === 'ok' && res.data) {
              var count = res.data.count || 0;
              if (count > 0) {
                badge.textContent = count > 99 ? '99+' : count;
                badge.style.display = 'inline-flex';
              } else {
                badge.style.display = 'none';
              }
            }
          })
          .catch(function() {});
      }
    }
  };

  // ============ 事件绑定 ============
  document.addEventListener('DOMContentLoaded', function() {
    // 登录按钮
    document.getElementById('login-btn').addEventListener('click', function() {
      var username = document.getElementById('login-username').value.trim();
      var password = document.getElementById('login-password').value;
      var ue = document.getElementById('username-error');
      var pe = document.getElementById('password-error');

      ue.classList.remove('show');
      pe.classList.remove('show');
      document.getElementById('login-username').classList.remove('error-field');
      document.getElementById('login-password').classList.remove('error-field');

      var valid = true;
      if (!username) { ue.querySelector('span:last-child').textContent = '请输入用户名'; ue.classList.add('show'); document.getElementById('login-username').classList.add('error-field'); valid = false; }
      if (!password) { pe.querySelector('span:last-child').textContent = '请输入密码'; pe.classList.add('show'); document.getElementById('login-password').classList.add('error-field'); valid = false; }
      if (!valid) return;

      App.login(username, password);
    });

    // 回车登录
    document.getElementById('login-password').addEventListener('keydown', function(e) {
      if (e.key === 'Enter') document.getElementById('login-btn').click();
    });

    // 侧边栏导航
    document.getElementById('sidebar-nav').addEventListener('click', function(e) {
      var navItem = e.target.closest('.nav-item');
      if (!navItem) return;
      var page = navItem.getAttribute('data-page');
      if (page) App.navigate(page);
    });

    // 退出按钮
    document.getElementById('logout-btn').addEventListener('click', function() { App.logout(); });

    // 检查登录状态
    function checkAutoLogin() {
      var token = localStorage.getItem('adminToken');
      if (token) {
        App.showAdmin();
      }
    }

    // 连接状态检查
    function checkConnection() {
      API.checkConnection(function(ok) {
        var status = document.getElementById('connection-status');
        if (status) {
          status.textContent = ok ? '🟢 已连接' : '🔴 未连接';
          status.style.color = ok ? 'var(--success)' : 'var(--danger)';
        }
      });
    }

    checkAutoLogin();
    checkConnection();
    setInterval(checkConnection, 15000);
  });

  // 暴露全局
  window.App = App;
  window.Toast = Toast;
  window.Confirm = Confirm;
  window.ROLE_NAMES = ROLE_NAMES;
})();