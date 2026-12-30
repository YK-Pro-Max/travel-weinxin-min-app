/**
 * 访山河 · 用户管理页面
 * 功能：列表/搜索、详情、编辑资料、重置密码、调整积分、账号解锁、启用/禁用
 */
(function() {
  var state = { page: 1, pageSize: 20, keyword: '', status: '', total: 0, list: [], selected: [] };

  App.register('users', {
    render: function(container, adminInfo, permissions) {
      if (!App.hasPerm('user:view')) { container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🔒</div><div class="empty-state-text">暂无访问权限</div></div>'; return; }

      container.innerHTML = getLayout();
      bindEvents(container);
      loadData(container);
    }
  });

  function getLayout() {
    return [
      '<div class="toolbar">',
        '<div class="search-box"><span class="search-icon">🔍</span><input class="form-input" id="user-search" type="text" placeholder="搜索用户名/昵称/邮箱..." /></div>',
        '<div class="filter-tabs">',
          '<button class="filter-tab active" data-status="">全部</button>',
          '<button class="filter-tab" data-status="1">活跃</button>',
          '<button class="filter-tab" data-status="0">禁用</button>',
        '</div>',
        '<button class="btn btn-primary btn-sm" id="user-refresh">🔄 刷新</button>',
      '</div>',
      '<div class="card">',
        '<div class="table-container">',
          '<table><thead><tr>',
            '<th>ID</th><th>用户名</th><th>昵称</th><th>邮箱</th><th>性别</th><th>大学</th><th>积分</th><th>状态</th><th>注册时间</th><th>操作</th>',
          '</tr></thead>',
          '<tbody id="user-tbody"></tbody>',
          '</table>',
        '</div>',
        '<div id="user-pagination" class="pagination"></div>',
      '</div>',
      '<div id="user-detail-modal" style="display:none;"></div>'
    ].join('');
  }

  function bindEvents(container) {
    var searchInput = container.querySelector('#user-search');
    var debounce;
    searchInput.addEventListener('input', function() {
      clearTimeout(debounce);
      debounce = setTimeout(function() { state.keyword = searchInput.value.trim(); state.page = 1; loadData(container); }, 400);
    });

    container.querySelectorAll('.filter-tab').forEach(function(btn) {
      btn.addEventListener('click', function() {
        container.querySelectorAll('.filter-tab').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.status = btn.getAttribute('data-status');
        state.page = 1;
        loadData(container);
      });
    });

    container.querySelector('#user-refresh').addEventListener('click', function() { loadData(container); });
  }

  function loadData(container) {
    var tbody = container.querySelector('#user-tbody');
    tbody.innerHTML = '<tr><td colspan="10"><div class="loading-overlay"><div class="spinner"></div></div></td></tr>';

    API.get(API.endpoints.adminUsers, { page: state.page, pageSize: state.pageSize, keyword: state.keyword, status: state.status })
      .then(function(res) {
        if (res.status !== 'ok') { tbody.innerHTML = '<tr><td colspan="10"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">' + (res.message || '加载失败') + '</div></div></td></tr>'; return; }
        state.total = res.data.total;
        state.list = res.data.list;
        state.page = res.data.page;
        renderTable(container);
        renderPagination(container);
      })
      .catch(function(err) {
        tbody.innerHTML = '<tr><td colspan="10"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">网络错误: ' + err.message + '</div></div></td></tr>';
      });
  }

  function isLocked(u) {
    return (u.lock_until && new Date(u.lock_until) > new Date()) || (u.failed_login_attempts || 0) > 0;
  }

  function renderTable(container) {
    var tbody = container.querySelector('#user-tbody');
    if (state.list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无用户数据</div></div></td></tr>';
      return;
    }

    tbody.innerHTML = state.list.map(function(u) {
      var genderText = u.gender === 1 ? '男' : u.gender === 2 ? '女' : '-';
      var locked = isLocked(u);
      var statusHtml = locked
        ? '<span class="status-badge status-banned" title="连续登录失败 ' + (u.failed_login_attempts || 0) + ' 次' + (u.lock_until ? '，锁定至 ' + formatTime(u.lock_until) : '') + '">🔒 锁定</span>'
        : '<span class="status-badge ' + (u.status === 1 ? 'status-active' : 'status-banned') + '">' + (u.status === 1 ? '活跃' : '禁用') + '</span>';

      var canEdit = App.hasPerm('user:edit');
      var actions = '<button class="btn btn-sm btn-outline user-detail-btn" data-id="' + u.id + '">详情</button>';
      if (canEdit) {
        actions += '<button class="btn btn-sm btn-outline user-edit-btn" data-id="' + u.id + '">编辑</button>';
        actions += '<button class="btn btn-sm btn-warning user-pwd-btn" data-id="' + u.id + '">重置密码</button>';
        actions += '<button class="btn btn-sm btn-outline user-points-btn" data-id="' + u.id + '">积分</button>';
      }
      if (canEdit && locked) {
        actions += '<button class="btn btn-sm btn-success user-unlock-btn" data-id="' + u.id + '">解锁</button>';
      }
      if (App.hasPerm('user:status')) {
        actions += '<button class="btn btn-sm ' + (u.status === 1 ? 'btn-danger' : 'btn-success') + ' user-status-btn" data-id="' + u.id + '" data-status="' + (u.status === 1 ? 0 : 1) + '">' + (u.status === 1 ? '禁用' : '启用') + '</button>';
      }

      return '<tr>' +
        '<td>' + u.id + '</td>' +
        '<td><strong>' + escHtml(u.username || '-') + '</strong></td>' +
        '<td>' + escHtml(u.nickname || '未设置') + '</td>' +
        '<td>' + escHtml(u.email || '-') + '</td>' +
        '<td>' + genderText + '</td>' +
        '<td>' + escHtml(u.university || '-') + '</td>' +
        '<td>' + (u.points || 0) + '</td>' +
        '<td>' + statusHtml + '</td>' +
        '<td>' + formatTime(u.created_at) + '</td>' +
        '<td><div class="btn-group">' + actions + '</div></td>' +
      '</tr>';
    }).join('');

    // 绑定事件
    tbody.querySelectorAll('.user-detail-btn').forEach(function(btn) { btn.addEventListener('click', function() { showUserDetail(container, parseInt(btn.getAttribute('data-id'))); }); });
    tbody.querySelectorAll('.user-edit-btn').forEach(function(btn) { btn.addEventListener('click', function() { showUserEditor(container, parseInt(btn.getAttribute('data-id'))); }); });
    tbody.querySelectorAll('.user-pwd-btn').forEach(function(btn) { btn.addEventListener('click', function() { showPasswordReset(container, parseInt(btn.getAttribute('data-id'))); }); });
    tbody.querySelectorAll('.user-points-btn').forEach(function(btn) { btn.addEventListener('click', function() { showPointsAdjust(container, parseInt(btn.getAttribute('data-id'))); }); });
    tbody.querySelectorAll('.user-unlock-btn').forEach(function(btn) { btn.addEventListener('click', function() { unlockUser(container, parseInt(btn.getAttribute('data-id'))); }); });
    tbody.querySelectorAll('.user-status-btn').forEach(function(btn) { btn.addEventListener('click', function() { toggleUserStatus(container, parseInt(btn.getAttribute('data-id')), parseInt(btn.getAttribute('data-status'))); }); });
  }

  function renderPagination(container) {
    var pagination = container.querySelector('#user-pagination');
    var totalPages = Math.ceil(state.total / state.pageSize);
    if (totalPages <= 1) { pagination.innerHTML = ''; return; }

    var html = '<span class="pagination-info">共 ' + state.total + ' 条，第 ' + state.page + '/' + totalPages + ' 页</span>';
    html += '<div class="btn-group">';
    html += '<button class="btn btn-sm btn-outline page-btn" data-page="' + Math.max(1, state.page - 1) + '" ' + (state.page <= 1 ? 'disabled' : '') + '>上一页</button>';
    html += '<button class="btn btn-sm btn-outline page-btn" data-page="' + Math.min(totalPages, state.page + 1) + '" ' + (state.page >= totalPages ? 'disabled' : '') + '>下一页</button>';
    html += '</div>';
    pagination.innerHTML = html;

    pagination.querySelectorAll('.page-btn').forEach(function(btn) { btn.addEventListener('click', function() { state.page = parseInt(btn.getAttribute('data-page')); loadData(container); }); });
  }

  function toggleUserStatus(container, userId, newStatus) {
    var action = newStatus === 1 ? '启用' : '禁用';
    Confirm.show('确认操作', '确定要' + action + '该用户吗？', function() {
      API.put(API.endpoints.adminUserStatus(userId), { status: newStatus })
        .then(function(res) {
          if (res.status === 'ok') { Toast.success(action + '成功'); loadData(container); }
          else { Toast.error(res.message || '操作失败'); }
        })
        .catch(function(err) { Toast.error('操作失败: ' + err.message); });
    });
  }

  function unlockUser(container, userId) {
    Confirm.show('确认解锁', '确定要解除该账号的登录锁定吗？将清零失败计数并立即允许登录。', function() {
      API.post(API.endpoints.adminUserUnlock(userId))
        .then(function(res) {
          if (res.status === 'ok') { Toast.success('账号已解锁'); loadData(container); }
          else { Toast.error(res.message || '操作失败'); }
        })
        .catch(function(err) { Toast.error('解锁失败: ' + err.message); });
    });
  }

  // ==================== 编辑用户资料 ====================

  function showUserEditor(container, userId) {
    var u = state.list.find(function(item) { return item.id === userId; });
    if (!u) { Toast.error('用户数据不存在'); return; }

    var genderOptions = [
      { value: 0, text: '未知' },
      { value: 1, text: '男' },
      { value: 2, text: '女' }
    ];

    var html = [
      '<div class="modal-overlay" id="user-editor-overlay"><div class="modal" style="max-width:520px;">',
        '<div class="modal-header"><div class="modal-title">✏️ 编辑用户 #' + u.id + '（' + escHtml(u.nickname || u.username || '') + '）</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
        '<div class="modal-body">',
          '<div class="form-group"><label class="form-label">昵称 *</label><input class="form-input" id="ue-nickname" maxlength="50" value="' + escHtml(u.nickname || '') + '" placeholder="请输入昵称" /></div>',
          '<div class="form-group"><label class="form-label">性别</label><select class="form-select" id="ue-gender">' +
            genderOptions.map(function(g) { return '<option value="' + g.value + '"' + ((u.gender || 0) === g.value ? ' selected' : '') + '>' + g.text + '</option>'; }).join('') +
          '</select></div>',
          '<div class="form-group"><label class="form-label">大学</label><input class="form-input" id="ue-university" maxlength="100" value="' + escHtml(u.university || '') + '" placeholder="请输入大学名称" /></div>',
          '<div class="form-group"><label class="form-label">MBTI</label><input class="form-input" id="ue-mbti" maxlength="4" value="' + escHtml(u.mbti || '') + '" placeholder="如 INFP，留空表示未设置" /></div>',
          '<div style="font-size:12px;color:#999;">用户名、邮箱为登录标识，暂不支持在此修改。</div>',
        '</div>',
        '<div class="modal-footer">',
          '<button class="btn btn-outline" onclick="document.getElementById(\'user-editor-overlay\').remove()">取消</button>',
          '<button class="btn btn-primary" id="ue-submit">保存</button>',
        '</div>',
      '</div></div>'
    ].join('');
    removeModal('user-editor-overlay');
    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById('ue-submit').addEventListener('click', function() {
      var btn = this;
      var data = {
        nickname: document.getElementById('ue-nickname').value.trim(),
        gender: parseInt(document.getElementById('ue-gender').value),
        university: document.getElementById('ue-university').value.trim(),
        mbti: document.getElementById('ue-mbti').value.trim()
      };
      if (!data.nickname) { Toast.warning('请输入昵称'); return; }
      if (data.mbti && !/^[ie][ns][ft][jp]$/i.test(data.mbti)) { Toast.warning('MBTI 格式不正确（如 INFP）'); return; }

      btn.disabled = true; btn.textContent = '保存中...';
      API.put(API.endpoints.adminUserProfile(userId), data)
        .then(function(res) {
          btn.disabled = false; btn.textContent = '保存';
          if (res.status === 'ok') { Toast.success('资料更新成功'); removeModal('user-editor-overlay'); loadData(container); }
          else { Toast.error(res.message || '更新失败'); }
        })
        .catch(function(err) { btn.disabled = false; btn.textContent = '保存'; Toast.error('更新失败: ' + err.message); });
    });
  }

  // ==================== 重置用户密码 ====================

  // 生成满足强度要求的随机密码：大写+小写+数字+特殊字符，去除易混淆字符
  function generateRandomPassword(len) {
    len = len || 12;
    var upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // 去掉 I、O
    var lower = 'abcdefghijkmnpqrstuvwxyz';   // 去掉 l、o
    var digits = '23456789';                  // 去掉 0、1
    var special = '@#$%&*+-';
    var all = upper + lower + digits + special;
    var chars = [upper, lower, digits, special].map(function(set) { return set.charAt(Math.floor(Math.random() * set.length)); });
    for (var i = chars.length; i < len; i++) {
      chars.push(all.charAt(Math.floor(Math.random() * all.length)));
    }
    // 洗牌
    for (var j = chars.length - 1; j > 0; j--) {
      var k = Math.floor(Math.random() * (j + 1));
      var tmp = chars[j]; chars[j] = chars[k]; chars[k] = tmp;
    }
    return chars.join('');
  }

  function showPasswordReset(container, userId) {
    var u = state.list.find(function(item) { return item.id === userId; });
    if (!u) { Toast.error('用户数据不存在'); return; }

    var html = [
      '<div class="modal-overlay" id="user-pwd-overlay"><div class="modal" style="max-width:480px;">',
        '<div class="modal-header"><div class="modal-title">🔑 重置密码 — #' + u.id + ' ' + escHtml(u.nickname || u.username || '') + '</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
        '<div class="modal-body">',
          '<div class="checkbox-group" style="margin-bottom:14px;"><input type="radio" name="up-mode" id="up-mode-random" checked /><label for="up-mode-random" style="font-size:13px;cursor:pointer;">随机生成强密码（推荐）</label></div>',
          '<div class="checkbox-group" style="margin-bottom:14px;"><input type="radio" name="up-mode" id="up-mode-custom" /><label for="up-mode-custom" style="font-size:13px;cursor:pointer;">自定义密码</label></div>',
          '<div class="form-group" id="up-random-group">',
            '<label class="form-label">新密码</label>',
            '<div style="display:flex;gap:8px;">',
              '<input class="form-input" id="up-random-pwd" readonly style="flex:1;font-family:monospace;letter-spacing:1px;" />',
              '<button class="btn btn-outline btn-sm" id="up-regen" type="button">🔄 换一个</button>',
            '</div>',
          '</div>',
          '<div class="form-group" id="up-custom-group" style="display:none;">',
            '<label class="form-label">新密码 *</label>',
            '<input class="form-input" id="up-custom-pwd" type="text" maxlength="64" placeholder="至少6位，须含大小写字母及数字/特殊字符" />',
            '<div style="font-size:12px;color:#999;margin-top:4px;">要求：至少6位，包含大小写字母，且数字/特殊字符至少占一类。</div>',
          '</div>',
          '<div style="background:#fff7e6;border:1px solid #ffd591;border-radius:6px;padding:10px 12px;font-size:12px;color:#ad6800;">⚠️ 重置后该用户旧密码立即失效，同时解除登录锁定。请务必将新密码告知用户。</div>',
        '</div>',
        '<div class="modal-footer">',
          '<button class="btn btn-outline" onclick="document.getElementById(\'user-pwd-overlay\').remove()">取消</button>',
          '<button class="btn btn-primary" id="up-submit">确认重置</button>',
        '</div>',
      '</div></div>'
    ].join('');
    removeModal('user-pwd-overlay');
    document.body.insertAdjacentHTML('beforeend', html);

    var randomInput = document.getElementById('up-random-pwd');
    randomInput.value = generateRandomPassword(12);

    document.getElementById('up-regen').addEventListener('click', function() { randomInput.value = generateRandomPassword(12); });
    document.getElementById('up-mode-random').addEventListener('change', function() {
      document.getElementById('up-random-group').style.display = this.checked ? 'block' : 'none';
      document.getElementById('up-custom-group').style.display = this.checked ? 'none' : 'block';
    });
    document.getElementById('up-mode-custom').addEventListener('change', function() {
      document.getElementById('up-random-group').style.display = this.checked ? 'none' : 'block';
      document.getElementById('up-custom-group').style.display = this.checked ? 'block' : 'none';
    });

    document.getElementById('up-submit').addEventListener('click', function() {
      var isRandom = document.getElementById('up-mode-random').checked;
      var newPwd = isRandom ? randomInput.value : document.getElementById('up-custom-pwd').value;
      if (!newPwd || newPwd.length < 6) { Toast.warning('密码至少6位'); return; }

      var btn = this;
      Confirm.show('确认重置', '确定要重置用户 #' + userId + ' 的登录密码吗？该操作立即生效。', function() {
        btn.disabled = true; btn.textContent = '提交中...';
        API.put(API.endpoints.adminUserPassword(userId), { password: newPwd })
          .then(function(res) {
            if (res.status === 'ok') {
              showPasswordResult(u, newPwd);
              removeModal('user-pwd-overlay');
              loadData(container);
            } else { btn.disabled = false; btn.textContent = '确认重置'; Toast.error(res.message || '重置失败'); }
          })
          .catch(function(err) { btn.disabled = false; btn.textContent = '确认重置'; Toast.error('重置失败: ' + err.message); });
      });
    });
  }

  // 重置成功后展示新密码（支持一键复制）
  function showPasswordResult(user, newPwd) {
    var html = [
      '<div class="modal-overlay" id="user-pwd-result-overlay"><div class="modal" style="max-width:440px;">',
        '<div class="modal-header"><div class="modal-title">✅ 密码重置成功</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
        '<div class="modal-body" style="text-align:center;">',
          '<div style="font-size:13px;color:#666;margin-bottom:12px;">用户 #' + user.id + '（' + escHtml(user.nickname || user.username || '') + '）的新密码为：</div>',
          '<div id="upr-pwd" style="font-family:monospace;font-size:20px;letter-spacing:2px;font-weight:700;background:#f0f9ff;border:1px dashed #91caff;border-radius:8px;padding:14px;user-select:all;">' + escHtml(newPwd) + '</div>',
          '<div style="font-size:12px;color:#999;margin-top:12px;">请立即复制并安全告知用户，关闭弹窗后将无法再次查看。</div>',
        '</div>',
        '<div class="modal-footer">',
          '<button class="btn btn-primary" id="upr-copy">📋 复制密码</button>',
          '<button class="btn btn-outline" onclick="document.getElementById(\'user-pwd-result-overlay\').remove()">我已保存，关闭</button>',
        '</div>',
      '</div></div>'
    ].join('');
    removeModal('user-pwd-result-overlay');
    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById('upr-copy').addEventListener('click', function() {
      var btn = this;
      var done = function() { btn.textContent = '✓ 已复制'; Toast.success('密码已复制到剪贴板'); setTimeout(function() { btn.textContent = '📋 复制密码'; }, 2000); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(newPwd).then(done).catch(function() { fallbackCopy(newPwd); done(); });
      } else { fallbackCopy(newPwd); done(); }
    });
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  // ==================== 调整积分 ====================

  function showPointsAdjust(container, userId) {
    var u = state.list.find(function(item) { return item.id === userId; });
    if (!u) { Toast.error('用户数据不存在'); return; }

    var html = [
      '<div class="modal-overlay" id="user-points-overlay"><div class="modal" style="max-width:460px;">',
        '<div class="modal-header"><div class="modal-title">🪙 调整积分 — #' + u.id + ' ' + escHtml(u.nickname || u.username || '') + '</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
        '<div class="modal-body">',
          '<div style="font-size:13px;color:#666;margin-bottom:14px;">当前积分：<strong style="color:var(--primary);font-size:18px;">' + (u.points || 0) + '</strong></div>',
          '<div class="form-group"><label class="form-label">调整分值 *</label>',
            '<div style="display:flex;gap:8px;align-items:center;">',
              '<input class="form-input" id="upj-delta" type="number" step="1" placeholder="正数加分，负数减分，如 50 或 -20" style="flex:1;" />',
              '<button class="btn btn-outline btn-sm" type="button" id="upj-plus50">+50</button>',
              '<button class="btn btn-outline btn-sm" type="button" id="upj-minus10">-10</button>',
            '</div>',
            '<div style="font-size:12px;color:#999;margin-top:4px;">范围为 ±100000 的非零整数；减分不能使余额为负。</div>',
          '</div>',
          '<div class="form-group"><label class="form-label">调整原因 *</label><input class="form-input" id="upj-reason" maxlength="200" placeholder="如：活动奖励发放 / 违规扣除" /></div>',
          '<div style="font-size:12px;color:#999;">调整将写入用户积分流水（reason 前缀「管理员调整」），并记录操作审计日志。</div>',
        '</div>',
        '<div class="modal-footer">',
          '<button class="btn btn-outline" onclick="document.getElementById(\'user-points-overlay\').remove()">取消</button>',
          '<button class="btn btn-primary" id="upj-submit">确认调整</button>',
        '</div>',
      '</div></div>'
    ].join('');
    removeModal('user-points-overlay');
    document.body.insertAdjacentHTML('beforeend', html);

    var deltaInput = document.getElementById('upj-delta');
    document.getElementById('upj-plus50').addEventListener('click', function() { deltaInput.value = '50'; });
    document.getElementById('upj-minus10').addEventListener('click', function() { deltaInput.value = '-10'; });

    document.getElementById('upj-submit').addEventListener('click', function() {
      var btn = this;
      var deltaStr = deltaInput.value.trim();
      var delta = Number(deltaStr);
      if (!deltaStr || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) {
        Toast.warning('请输入 ±100000 内的非零整数'); return;
      }
      var reason = document.getElementById('upj-reason').value.trim();
      if (!reason) { Toast.warning('请填写调整原因'); return; }

      btn.disabled = true; btn.textContent = '提交中...';
      API.post(API.endpoints.adminUserPoints(userId), { delta: delta, reason: reason })
        .then(function(res) {
          if (res.status === 'ok') {
            Toast.success(res.message || '积分调整成功');
            removeModal('user-points-overlay');
            loadData(container);
          } else { btn.disabled = false; btn.textContent = '确认调整'; Toast.error(res.message || '调整失败'); }
        })
        .catch(function(err) { btn.disabled = false; btn.textContent = '确认调整'; Toast.error('调整失败: ' + err.message); });
    });
  }

  // ==================== 用户详情 ====================

  function showUserDetail(container, userId) {
    API.get(API.endpoints.adminUserDetail(userId))
      .then(function(res) {
        if (res.status !== 'ok') { Toast.error(res.message); return; }
        var u = res.data.user;
        var stats = res.data.stats;
        var locked = isLocked(u);
        var statusHtml = locked
          ? '<span class="status-badge status-banned">🔒 锁定（失败 ' + (u.failed_login_attempts || 0) + ' 次' + (u.lock_until ? '，至 ' + formatTime(u.lock_until) : '') + '）</span>'
          : '<span class="status-badge ' + (u.status === 1 ? 'status-active' : 'status-banned') + '">' + (u.status === 1 ? '活跃' : '禁用') + '</span>';
        var html = [
          '<div class="modal-overlay" id="user-detail-overlay"><div class="modal" style="max-width:640px;">',
            '<div class="modal-header"><div class="modal-title">👤 用户详情 #' + u.id + '</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
            '<div class="modal-body">',
              '<div class="detail-grid">',
                '<div><div class="detail-label">用户名</div><div class="detail-value">' + escHtml(u.username || '-') + '</div></div>',
                '<div><div class="detail-label">昵称</div><div class="detail-value">' + (u.nickname || '-') + '</div></div>',
                '<div><div class="detail-label">邮箱</div><div class="detail-value">' + escHtml(u.email || '-') + (u.email_verified ? ' <span class="status-badge status-active">已验证</span>' : '') + '</div></div>',
                '<div><div class="detail-label">手机号</div><div class="detail-value">' + (u.phone || '-') + '</div></div>',
                '<div><div class="detail-label">性别</div><div class="detail-value">' + (u.gender === 1 ? '男' : u.gender === 2 ? '女' : '-') + '</div></div>',
                '<div><div class="detail-label">大学</div><div class="detail-value">' + (u.university || '-') + '</div></div>',
                '<div><div class="detail-label">MBTI</div><div class="detail-value">' + (u.mbti || '-') + '</div></div>',
                '<div><div class="detail-label">积分</div><div class="detail-value">' + (u.points || 0) + '</div></div>',
                '<div><div class="detail-label">订单数</div><div class="detail-value">' + (stats.orderCount || 0) + '</div></div>',
                '<div><div class="detail-label">消费总额</div><div class="detail-value">¥' + (stats.totalSpend || 0) + '</div></div>',
                '<div><div class="detail-label">发布内容</div><div class="detail-value">' + (stats.contentCount || 0) + '</div></div>',
                '<div><div class="detail-label">公益完成</div><div class="detail-value">' + (stats.charityCount || 0) + '</div></div>',
                '<div><div class="detail-label">状态</div><div class="detail-value">' + statusHtml + '</div></div>',
                '<div><div class="detail-label">最后登录</div><div class="detail-value">' + formatTime(u.last_login_at) + (u.last_login_ip ? '（IP ' + escHtml(String(u.last_login_ip)) + '）' : '') + '</div></div>',
                '<div><div class="detail-label">注册时间</div><div class="detail-value">' + formatTime(u.created_at) + '</div></div>',
              '</div>',
            '</div>',
          '</div></div>'
        ].join('');
        removeModal('user-detail-overlay');
        document.body.insertAdjacentHTML('beforeend', html);
      })
      .catch(function(err) { Toast.error('加载详情失败: ' + err.message); });
  }

  function removeModal(id) {
    var existing = document.getElementById(id);
    if (existing) existing.remove();
  }

  function escHtml(s) { if (!s) return ''; return String(s).replace(/&/g,'&#38;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&#34;').replace(/'/g,'&#39;'); }
  function formatTime(d) { if (!d) return '-'; var t = new Date(d); return t.toLocaleDateString('zh-CN') + ' ' + t.toLocaleTimeString('zh-CN', {hour:'2-digit',minute:'2-digit'}); }
})();
