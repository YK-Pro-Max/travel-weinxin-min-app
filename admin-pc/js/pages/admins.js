/**
 * 访山河 · 管理员管理页面
 */
(function() {
  var state = { page: 1, pageSize: 20, total: 0, list: [], myPermissions: [] };

  App.register('admins', {
    render: function(container) {
      if (!App.hasPerm('admin:view')) { container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🔒</div><div class="empty-state-text">暂无访问权限</div></div>'; return; }
      container.innerHTML = getLayout();
      bindEvents(container);
      loadMyPermissions(container);
      loadData(container);
    }
  });

  function getLayout() {
    return [
      '<div class="toolbar">',
        App.hasPerm('admin:create') ? '<button class="btn btn-success btn-sm" id="admin-create-btn">🔑 添加管理员</button>' : '',
        '<button class="btn btn-primary btn-sm" id="admin-refresh">🔄 刷新</button>',
      '</div>',
      '<div class="card" style="margin-bottom:20px;" id="my-perms-card"><div class="card-header"><div class="card-title">🔐 我的权限</div></div><div class="card-body"><div id="permissions-display">加载中...</div></div></div>',
      '<div class="card"><div class="table-container"><table><thead><tr>',
        '<th>ID</th><th>用户名</th><th>角色</th><th>邮箱</th><th>手机号</th><th>状态</th><th>最后登录</th><th>创建时间</th><th>操作</th>',
      '</tr></thead><tbody id="admin-tbody"></tbody></table></div>',
      '<div id="admin-pagination" class="pagination"></div></div>',
      '<div id="admin-editor-modal"></div>'
    ].join('');
  }

  function bindEvents(container) {
    var createBtn = container.querySelector('#admin-create-btn');
    if (createBtn) createBtn.addEventListener('click', function() { showAdminEditor(container); });
    container.querySelector('#admin-refresh').addEventListener('click', function() { loadData(container); });
  }

  function loadMyPermissions(container) {
    API.get('/admin/admins/my-permissions')
      .then(function(res) {
        if (res.status === 'ok' && res.data) {
          state.myPermissions = res.data.permissions || [];
          var display = container.querySelector('#permissions-display');
          if (display) {
            display.innerHTML = state.myPermissions.map(function(p) {
              return '<span class="perm-chip">' + p + '</span>';
            }).join('');
          }
        }
      })
      .catch(function() {});
  }

  function loadData(container) {
    var tbody = container.querySelector('#admin-tbody');
    tbody.innerHTML = '<tr><td colspan="9"><div class="loading-overlay"><div class="spinner"></div></div></td></tr>';
    API.get('/admin/admins/list', { page: state.page, pageSize: state.pageSize })
      .then(function(res) {
        if (res.status !== 'ok') { tbody.innerHTML = '<tr><td colspan="9"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">' + (res.message || '加载失败') + '</div></div></td></tr>'; return; }
        state.total = res.data.total; state.list = res.data.list; state.page = res.data.page;
        renderTable(container);
        renderPagination(container);
      })
      .catch(function() { tbody.innerHTML = '<tr><td colspan="9"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">网络错误</div></div></td></tr>'; });
  }

  function renderTable(container) {
    var tbody = container.querySelector('#admin-tbody');
    if (state.list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无管理员</div></div></td></tr>';
      return;
    }
    tbody.innerHTML = state.list.map(function(a) {
      var statusCls = a.status === 1 ? 'status-active' : 'status-banned';
      return '<tr>' +
        '<td>' + a.id + '</td>' +
        '<td><strong>' + escHtml(a.username) + '</strong></td>' +
        '<td><span class="status-badge status-active">' + (ROLE_NAMES[a.role] || a.role) + '</span></td>' +
        '<td>' + (a.email || '-') + '</td>' +
        '<td>' + (a.phone || '-') + '</td>' +
        '<td><span class="status-badge ' + statusCls + '">' + (a.status === 1 ? '活跃' : '禁用') + '</span></td>' +
        '<td>' + formatTime(a.last_login_at) + '</td>' +
        '<td>' + formatTime(a.created_at) + '</td>' +
        '<td><div class="btn-group">' +
          (App.hasPerm('admin:edit') ? '<button class="btn btn-sm btn-outline admin-edit-btn" data-id="' + a.id + '">编辑</button>' : '') +
          (App.hasPerm('admin:delete') ? '<button class="btn btn-sm btn-danger admin-delete-btn" data-id="' + a.id + '">删除</button>' : '') +
        '</div></td></tr>';
    }).join('');
    tbody.querySelectorAll('.admin-edit-btn').forEach(function(btn) { btn.addEventListener('click', function() { showAdminEditor(container, parseInt(btn.getAttribute('data-id'))); }); });
    tbody.querySelectorAll('.admin-delete-btn').forEach(function(btn) { btn.addEventListener('click', function() { deleteAdmin(container, parseInt(btn.getAttribute('data-id'))); }); });
  }

  function renderPagination(container) {
    var pg = container.querySelector('#admin-pagination');
    var tp = Math.ceil(state.total / state.pageSize);
    if (tp <= 1) { pg.innerHTML = ''; return; }
    pg.innerHTML = '<span class="pagination-info">共 ' + state.total + ' 条，' + state.page + '/' + tp + ' 页</span><div class="btn-group">' +
      '<button class="btn btn-sm btn-outline"' + (state.page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      '<button class="btn btn-sm btn-outline"' + (state.page >= tp ? ' disabled' : '') + '>下一页</button></div>';
    pg.querySelectorAll('button')[0].addEventListener('click', function() { if (state.page > 1) { state.page--; loadData(container); } });
    pg.querySelectorAll('button')[1].addEventListener('click', function() { if (state.page < tp) { state.page++; loadData(container); } });
  }

  function showAdminEditor(container, adminId) {
    var admin = adminId ? state.list.find(function(a) { return a.id === adminId; }) : null;
    var isEdit = !!admin;
    var roles = ['super_admin', 'admin', 'editor', 'viewer'];
    var formHtml = [
      '<div class="modal-overlay" id="admin-editor-overlay"><div class="modal" style="max-width:550px;">',
        '<div class="modal-header"><div class="modal-title">' + (isEdit ? '✏️ 编辑管理员' : '🔑 添加管理员') + '</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
        '<div class="modal-body">',
          isEdit ? '' : '<div class="form-group"><label class="form-label">用户名 *</label><input class="form-input" id="ae-username" placeholder="请输入用户名" /></div>',
          isEdit ? '' : '<div class="form-group"><label class="form-label">密码 *</label><input class="form-input" id="ae-password" type="password" placeholder="请输入密码（至少6位）" /></div>',
          '<div class="form-group"><label class="form-label">角色</label><select class="form-select" id="ae-role">' +
            roles.map(function(r) { return '<option value="' + r + '"' + (admin && admin.role === r ? ' selected' : '') + '>' + (ROLE_NAMES[r] || r) + '</option>'; }).join('') +
          '</select></div>',
          '<div class="form-group"><label class="form-label">邮箱</label><input class="form-input" id="ae-email" type="email" placeholder="请输入邮箱" value="' + (admin ? admin.email || '' : '') + '" /></div>',
          '<div class="form-group"><label class="form-label">手机号</label><input class="form-input" id="ae-phone" placeholder="请输入手机号" value="' + (admin ? admin.phone || '' : '') + '" /></div>',
          isEdit ? '<div class="form-group" id="ae-password-group" style="display:none;"><label class="form-label">新密码</label><input class="form-input" id="ae-new-password" type="password" placeholder="留空则不修改密码" /></div>' : '',
          isEdit ? '<div class="checkbox-group" style="margin-top:12px;"><input type="checkbox" id="ae-change-pwd" /><label for="ae-change-pwd" style="font-size:13px;">修改密码</label></div>' : '',
        '</div>',
        '<div class="modal-footer">',
          '<button class="btn btn-outline" onclick="document.getElementById(\'admin-editor-overlay\').remove()">取消</button>',
          '<button class="btn btn-primary" id="ae-submit">' + (isEdit ? '保存' : '创建') + '</button>',
        '</div>',
      '</div></div>'
    ].join('');
    var existing = document.getElementById('admin-editor-overlay');
    if (existing) existing.remove();
    document.body.insertAdjacentHTML('beforeend', formHtml);

    if (isEdit) {
      document.getElementById('ae-change-pwd').addEventListener('change', function() {
        document.getElementById('ae-password-group').style.display = this.checked ? 'block' : 'none';
      });
    }

    document.getElementById('ae-submit').addEventListener('click', function() {
      if (!isEdit) {
        var username = document.getElementById('ae-username').value.trim();
        var password = document.getElementById('ae-password').value.trim();
        if (!username) { Toast.warning('请输入用户名'); return; }
        if (!password || password.length < 6) { Toast.warning('密码至少6位'); return; }
        var data = {
          username: username, password: password,
          role: document.getElementById('ae-role').value,
          email: document.getElementById('ae-email').value.trim() || null,
          phone: document.getElementById('ae-phone').value.trim() || null
        };
        var btn = document.getElementById('ae-submit');
        btn.disabled = true; btn.textContent = '创建中...';
        API.post('/admin/admins/create', data)
          .then(function(res) {
            btn.disabled = false; btn.textContent = '创建';
            if (res.status === 'ok') { Toast.success('创建成功'); document.getElementById('admin-editor-overlay').remove(); loadData(container); }
            else Toast.error(res.message);
          }).catch(function(err) { btn.disabled = false; btn.textContent = '创建'; Toast.error('创建失败: ' + err.message); });
      } else {
        var data = {
          role: document.getElementById('ae-role').value,
          email: document.getElementById('ae-email').value.trim() || null,
          phone: document.getElementById('ae-phone').value.trim() || null
        };
        var btn = document.getElementById('ae-submit');
        btn.disabled = true; btn.textContent = '保存中...';

        var updatePromise = API.put('/admin/admins/update/' + adminId, data);
        var pwdPromise = Promise.resolve();
        if (document.getElementById('ae-change-pwd').checked) {
          var newPwd = document.getElementById('ae-new-password').value.trim();
          if (newPwd && newPwd.length >= 6) {
            pwdPromise = API.put('/admin/admins/password/' + adminId, { password: newPwd });
          }
        }

        Promise.all([updatePromise, pwdPromise])
          .then(function(results) {
            btn.disabled = false; btn.textContent = '保存';
            var ok = true;
            results.forEach(function(r) { if (r && r.status !== 'ok') { ok = false; Toast.error(r.message); } });
            if (ok) { Toast.success('更新成功'); document.getElementById('admin-editor-overlay').remove(); loadData(container); }
          }).catch(function(err) { btn.disabled = false; btn.textContent = '保存'; Toast.error('更新失败: ' + err.message); });
      }
    });
  }

  function deleteAdmin(container, adminId) {
    Confirm.show('确认删除', '确定要删除该管理员账户吗？', function() {
      API.delete('/admin/admins/delete/' + adminId)
        .then(function(res) {
          if (res.status === 'ok') { Toast.success('已删除'); loadData(container); }
          else Toast.error(res.message);
        }).catch(function(err) { Toast.error('删除失败: ' + err.message); });
    });
  }

  function escHtml(s) { if (!s) return ''; return String(s).replace(/&/g,'&').replace(/</g,'<').replace(/>/g,'>').replace(/"/g,'&#34;'); }
  function formatTime(d) { if (!d) return '-'; var t = new Date(d); return t.toLocaleDateString('zh-CN') + ' ' + t.toLocaleTimeString('zh-CN', {hour:'2-digit',minute:'2-digit'}); }
})();