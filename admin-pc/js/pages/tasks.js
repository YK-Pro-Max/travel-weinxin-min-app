/**
 * 访山河 · 公益任务管理页面
 * 支持任务的创建、编辑、上架/下架操作，以及参与记录的审核（通过发放积分/驳回填写原因）
 * 注：2026-09-27 按工艺任务管理页架构重构，工艺任务模块已移除
 */
(function() {
  var state = { tasks: [], submissions: [], subPage: 1, subTotal: 0, subStatusFilter: '1', currentTab: 'tasks' };

  App.register('tasks', {
    render: function(container) {
      if (!App.hasPerm('task:view')) { container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🔒</div><div class="empty-state-text">暂无访问权限</div></div>'; return; }
      container.innerHTML = getLayout();
      bindEvents(container);
      loadTaskList(container);
      loadPendingCount();
    }
  });

  function getLayout() {
    return [
      '<div class="tabs" id="task-tabs">',
        '<button class="tab-item active" data-tab="tasks">🌱 任务列表</button>',
        '<button class="tab-item" data-tab="submissions">📋 参与审核</button>',
      '</div>',
      '<div id="task-tab-content"></div>'
    ].join('');
  }

  function bindEvents(container) {
    container.querySelectorAll('.tab-item').forEach(function(tab) {
      tab.addEventListener('click', function() {
        container.querySelectorAll('.tab-item').forEach(function(t){t.classList.remove('active');});
        tab.classList.add('active');
        state.currentTab = tab.getAttribute('data-tab');
        if (state.currentTab === 'tasks') loadTaskList(container);
        else loadSubmissions(container);
      });
    });
  }

  // ===== 任务列表 =====
  function loadTaskList(container) {
    var content = container.querySelector('#task-tab-content');
    content.innerHTML = '<div class="loading-overlay"><div class="spinner"></div></div>';

    API.get(API.endpoints.adminCharityTasks)
      .then(function(res) {
        if (res.status !== 'ok') { content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">加载失败</div></div>'; return; }
        state.tasks = res.data || [];
        renderTaskList(content, container);
      })
      .catch(function() { content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">网络错误</div></div>'; });
  }

  function renderTaskList(content, container) {
    content.innerHTML = [
      '<div class="toolbar">',
        App.hasPerm('task:create') ? '<button class="btn btn-success btn-sm" id="task-create-btn">🌱 创建公益任务</button>' : '',
        '<button class="btn btn-primary btn-sm" id="task-refresh-btn">🔄 刷新</button>',
      '</div>',
      '<div class="card"><div class="table-container"><table><thead><tr>',
        '<th>ID</th><th>图标</th><th>任务名称</th><th>副标题</th><th>积分奖励</th><th>标签</th><th>参与/上限</th><th>截止时间</th><th>提交数</th><th>通过数</th><th>状态</th><th>操作</th>',
      '</tr></thead><tbody id="task-tbody"></tbody></table></div></div>'
    ].join('');

    var tbody = content.querySelector('#task-tbody');
    if (state.tasks.length === 0) {
      tbody.innerHTML = '<tr><td colspan="12"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无公益任务</div></div></td></tr>';
    } else {
      tbody.innerHTML = state.tasks.map(function(t) {
        var statusCls = t.status === 1 ? 'status-active' : 'status-inactive';
        var tagHtml = t.tag ? '<span class="badge badge-sm" style="background:' + (t.tag_color || '#4CAF50') + '">' + escHtml(t.tag) + '</span>' : '-';
        var participants = (t.current_participants || 0) + ' / ' + (t.max_participants || 100);
        var expired = t.end_time && new Date(t.end_time) < new Date();
        var endTimeHtml = t.end_time ? (expired ? '<span style="color:var(--danger)">' + formatTime(t.end_time) + '（已截止）</span>' : formatTime(t.end_time)) : '-';
        return '<tr>' +
          '<td>' + t.id + '</td>' +
          '<td><span style="font-size:24px;">' + (t.icon || '🌱') + '</span></td>' +
          '<td><strong>' + escHtml(t.title) + '</strong><br/><small style="color:var(--text-muted)">' + escHtml((t.description || '').substring(0, 40)) + '</small></td>' +
          '<td><small>' + escHtml(t.subtitle || '-') + '</small></td>' +
          '<td>' + (t.reward || 0) + ' 积分</td>' +
          '<td>' + tagHtml + '</td>' +
          '<td>' + participants + '</td>' +
          '<td><small>' + endTimeHtml + '</small></td>' +
          '<td>' + (t.submissionCount || 0) + '</td>' +
          '<td>' + (t.approvedCount || 0) + '</td>' +
          '<td><span class="status-badge ' + statusCls + '">' + (t.status === 1 ? '启用' : '下架') + '</span></td>' +
          '<td><div class="btn-group">' +
            (App.hasPerm('task:edit') ? '<button class="btn btn-sm btn-outline task-edit-btn" data-id="' + t.id + '">编辑</button>' : '') +
            (App.hasPerm('task:edit') ? '<button class="btn btn-sm ' + (t.status === 1 ? 'btn-danger' : 'btn-success') + ' task-toggle-btn" data-id="' + t.id + '" data-status="' + (t.status === 1 ? 0 : 1) + '">' + (t.status === 1 ? '下架' : '上架') + '</button>' : '') +
          '</div></td></tr>';
      }).join('');

      tbody.querySelectorAll('.task-toggle-btn').forEach(function(btn) { btn.addEventListener('click', function() { toggleTaskStatus(container, parseInt(btn.getAttribute('data-id')), parseInt(btn.getAttribute('data-status'))); }); });
      tbody.querySelectorAll('.task-edit-btn').forEach(function(btn) { btn.addEventListener('click', function() { showTaskEditor(container, parseInt(btn.getAttribute('data-id'))); }); });
    }

    var createBtn = content.querySelector('#task-create-btn');
    if (createBtn) createBtn.addEventListener('click', function() { showTaskEditor(container); });
    var refreshBtn = content.querySelector('#task-refresh-btn');
    if (refreshBtn) refreshBtn.addEventListener('click', function() { loadTaskList(container); });
  }

  function toggleTaskStatus(container, taskId, newStatus) {
    var task = state.tasks.find(function(t) { return t.id === taskId; });
    if (!task) return;
    // 构建完整的更新数据
    var data = {
      title: task.title,
      description: task.description,
      requirements: task.requirements || '',
      reward: task.reward,
      icon: task.icon,
      status: newStatus,
      subtitle: task.subtitle || '',
      color: task.color || '#4CAF50',
      tag: task.tag || '',
      tag_color: task.tag_color || '#4CAF50',
      start_time: task.start_time || null,
      end_time: task.end_time || null,
      rewards_desc: task.rewards_desc || '',
      max_participants: task.max_participants || 100
    };
    API.put(API.endpoints.adminCharityTasksUpdate(taskId), data)
      .then(function(res) {
        if (res.status === 'ok') { Toast.success('操作成功'); loadTaskList(container); }
        else Toast.error(res.message);
      })
      .catch(function(err) { Toast.error('操作失败: ' + err.message); });
  }

  function showTaskEditor(container, taskId) {
    var task = taskId ? state.tasks.find(function(t) { return t.id === taskId; }) : null;
    var isEdit = !!task;

    // 格式化日期时间为 input[type=datetime-local] 格式
    function fmtDateTime(d) {
      if (!d) return '';
      var t = new Date(d);
      if (isNaN(t.getTime())) return '';
      return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0') + 'T' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
    }

    var formHtml = [
      '<div class="modal-overlay" id="task-editor-overlay"><div class="modal" style="max-width:700px;">',
        '<div class="modal-header"><div class="modal-title">' + (isEdit ? '✏️ 编辑公益任务' : '🌱 创建公益任务') + '</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
        '<div class="modal-body" style="max-height:70vh;overflow-y:auto;">',

        // 基本信息
        '<div class="form-section-title">📝 基本信息</div>',
        '<div style="display:grid;grid-template-columns:80px 1fr;gap:12px;">',
          '<div class="form-group"><label class="form-label">图标</label><input class="form-input" id="cte-icon" value="' + (task ? escAttr(task.icon || '🌱') : '🌱') + '" placeholder="emoji" maxlength="10" style="font-size:20px;text-align:center;" /></div>',
          '<div class="form-group"><label class="form-label">任务名称 *</label><input class="form-input" id="cte-title" value="' + (task ? escAttr(task.title) : '') + '" placeholder="请输入任务名称" /></div>',
        '</div>',
        '<div class="form-group"><label class="form-label">副标题</label><input class="form-input" id="cte-subtitle" value="' + (task ? escAttr(task.subtitle || '') : '') + '" placeholder="简短描述（显示在卡片上）" /></div>',
        '<div class="form-group"><label class="form-label">任务描述 *</label><textarea class="form-textarea" id="cte-desc" placeholder="请输入任务详细描述" rows="3">' + (task ? escHtml(task.description || '') : '') + '</textarea></div>',
        '<div class="form-group"><label class="form-label">参与要求</label><textarea class="form-textarea" id="cte-req" placeholder="参与要求（如：① 要求一 ② 要求二...）" rows="3">' + (task ? escHtml(task.requirements || '') : '') + '</textarea></div>',

        // 积分与限制
        '<div class="form-section-title">🎯 积分与限制</div>',
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">',
          '<div class="form-group"><label class="form-label">积分奖励</label><input class="form-input" id="cte-reward" type="number" value="' + (task ? task.reward || 0 : 0) + '" min="0" /></div>',
          '<div class="form-group"><label class="form-label">最大参与人数</label><input class="form-input" id="cte-max-participants" type="number" value="' + (task ? task.max_participants || 100 : 100) + '" min="1" /></div>',
        '</div>',
        '<div class="form-group"><label class="form-label">奖励说明</label><input class="form-input" id="cte-rewards-desc" value="' + (task ? escAttr(task.rewards_desc || '') : '') + '" placeholder="如：审核通过即可获得80积分" /></div>',

        // 标签与外观
        '<div class="form-section-title">🌱 标签与外观</div>',
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">',
          '<div class="form-group"><label class="form-label">标签文字</label><input class="form-input" id="cte-tag" value="' + (task ? escAttr(task.tag || '') : '') + '" placeholder="如：热门、推荐、新上线、精选" /></div>',
          '<div class="form-group"><label class="form-label">标签颜色</label>',
            '<div style="display:flex;gap:8px;align-items:center;">',
              '<input type="color" id="cte-tag-color" value="' + (task ? task.tag_color || '#4CAF50' : '#4CAF50') + '" style="width:40px;height:36px;border:none;cursor:pointer;" />',
              '<input class="form-input" id="cte-tag-color-text" value="' + (task ? escAttr(task.tag_color || '#4CAF50') : '#4CAF50') + '" placeholder="#4CAF50" style="flex:1;" />',
            '</div>',
          '</div>',
        '</div>',
        '<div class="form-group"><label class="form-label">主题色</label>',
          '<div style="display:flex;gap:8px;align-items:center;">',
            '<input type="color" id="cte-color" value="' + (task ? task.color || '#4CAF50' : '#4CAF50') + '" style="width:40px;height:36px;border:none;cursor:pointer;" />',
            '<input class="form-input" id="cte-color-text" value="' + (task ? escAttr(task.color || '#4CAF50') : '#4CAF50') + '" placeholder="#4CAF50" style="flex:1;" />',
          '</div>',
        '</div>',

        // 时间设置（截止时间）
        '<div class="form-section-title">📅 时间设置</div>',
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">',
          '<div class="form-group"><label class="form-label">开始时间</label><input class="form-input" id="cte-start-time" type="datetime-local" value="' + fmtDateTime(task ? task.start_time : null) + '" /></div>',
          '<div class="form-group"><label class="form-label">截止时间</label><input class="form-input" id="cte-end-time" type="datetime-local" value="' + fmtDateTime(task ? task.end_time : null) + '" /></div>',
        '</div>',

        '</div>',
        '<div class="modal-footer">',
          '<button class="btn btn-outline" onclick="document.getElementById(\'task-editor-overlay\').remove()">取消</button>',
          '<button class="btn btn-primary" id="cte-submit">' + (isEdit ? '💾 保存修改' : '🌱 创建任务') + '</button>',
        '</div>',
      '</div></div>'
    ].join('');

    var existing = document.getElementById('task-editor-overlay');
    if (existing) existing.remove();
    document.body.insertAdjacentHTML('beforeend', formHtml);

    // 颜色选择器联动
    var tagColorPicker = document.getElementById('cte-tag-color');
    var tagColorText = document.getElementById('cte-tag-color-text');
    var colorPicker = document.getElementById('cte-color');
    var colorText = document.getElementById('cte-color-text');
    if (tagColorPicker && tagColorText) {
      tagColorPicker.addEventListener('input', function() { tagColorText.value = tagColorPicker.value; });
      tagColorText.addEventListener('input', function() { tagColorPicker.value = tagColorText.value; });
    }
    if (colorPicker && colorText) {
      colorPicker.addEventListener('input', function() { colorText.value = colorPicker.value; });
      colorText.addEventListener('input', function() { colorPicker.value = colorText.value; });
    }

    document.getElementById('cte-submit').addEventListener('click', function() {
      var title = document.getElementById('cte-title').value.trim();
      var desc = document.getElementById('cte-desc').value.trim();
      if (!title || !desc) { Toast.warning('请填写任务名称和描述'); return; }

      var rewardVal = parseInt(document.getElementById('cte-reward').value) || 0;
      if (rewardVal < 0) { Toast.warning('积分奖励不能为负数'); return; }

      var startTimeVal = document.getElementById('cte-start-time').value;
      var endTimeVal = document.getElementById('cte-end-time').value;
      if (startTimeVal && endTimeVal && new Date(endTimeVal) < new Date(startTimeVal)) {
        Toast.warning('截止时间不能早于开始时间');
        return;
      }

      var data = {
        title: title,
        description: desc,
        subtitle: document.getElementById('cte-subtitle').value.trim(),
        requirements: document.getElementById('cte-req').value.trim(),
        reward: rewardVal,
        icon: document.getElementById('cte-icon').value.trim() || '🌱',
        color: document.getElementById('cte-color-text').value.trim() || '#4CAF50',
        tag: document.getElementById('cte-tag').value.trim(),
        tag_color: document.getElementById('cte-tag-color-text').value.trim() || '#4CAF50',
        start_time: startTimeVal ? new Date(startTimeVal).toISOString() : null,
        end_time: endTimeVal ? new Date(endTimeVal).toISOString() : null,
        rewards_desc: document.getElementById('cte-rewards-desc').value.trim(),
        max_participants: parseInt(document.getElementById('cte-max-participants').value) || 100,
        status: 1
      };

      var btn = document.getElementById('cte-submit');
      btn.disabled = true; btn.textContent = '提交中...';
      var req = isEdit ? API.put(API.endpoints.adminCharityTasksUpdate(taskId), data) : API.post(API.endpoints.adminCharityTasksCreate, data);
      req.then(function(res) {
        btn.disabled = false; btn.textContent = isEdit ? '💾 保存修改' : '🌱 创建任务';
        if (res.status === 'ok') { Toast.success(isEdit ? '已更新' : '创建成功'); document.getElementById('task-editor-overlay').remove(); loadTaskList(container); }
        else Toast.error(res.message);
      }).catch(function(err) { btn.disabled = false; btn.textContent = isEdit ? '💾 保存修改' : '🌱 创建任务'; Toast.error('操作失败: ' + err.message); });
    });
  }

  // ===== 参与审核 =====
  function loadSubmissions(container) {
    var content = container.querySelector('#task-tab-content');
    content.innerHTML = '<div class="loading-overlay"><div class="spinner"></div></div>';

    API.get(API.endpoints.adminCharityTasksSubmissions, { page: state.subPage, pageSize: 20, status: state.subStatusFilter })
      .then(function(res) {
        if (res.status !== 'ok') { content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">加载失败</div></div>'; return; }
        state.submissions = res.data.list; state.subTotal = res.data.total;
        renderSubmissions(content, container);
      })
      .catch(function() { content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">网络错误</div></div>'; });
  }

  function renderSubmissions(content, container) {
    content.innerHTML = [
      '<div class="toolbar">',
        '<div class="filter-tabs">',
          '<button class="filter-tab ' + (state.subStatusFilter === '' ? 'active' : '') + '" data-status="">全部</button>',
          '<button class="filter-tab ' + (state.subStatusFilter === '1' ? 'active' : '') + '" data-status="1">待审核</button>',
          '<button class="filter-tab ' + (state.subStatusFilter === '2' ? 'active' : '') + '" data-status="2">已通过</button>',
          '<button class="filter-tab ' + (state.subStatusFilter === '3' ? 'active' : '') + '" data-status="3">已驳回</button>',
        '</div>',
        '<button class="btn btn-primary btn-sm" id="sub-refresh-btn">🔄 刷新</button>',
      '</div>',
      '<div class="card"><div class="table-container"><table><thead><tr>',
        '<th>ID</th><th>用户</th><th>任务</th><th>成果图片</th><th>创作说明</th><th>状态</th><th>提交时间</th><th>操作</th>',
      '</tr></thead><tbody id="sub-tbody"></tbody></table></div><div id="sub-pagination" class="pagination"></div></div>'
    ].join('');

    var tbody = content.querySelector('#sub-tbody');
    if (state.submissions.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无参与记录</div></div></td></tr>';
    } else {
      tbody.innerHTML = state.submissions.map(function(s) {
        var statusMap = { 0: ['status-pending', '已参与'], 1: ['status-pending', '待审核'], 2: ['status-active', '已通过'], 3: ['status-banned', '已驳回'] };
        var st = statusMap[s.status] || ['status-inactive', '未知'];
        var images = s.images || [];
        var imgHtml = images.length > 0 ? '<div class="image-grid">' + images.map(function(img) { return '<img class="image-thumb" src="' + img + '" onclick="window.open(\'' + img + '\')" onerror="this.style.display=\'none\'" />'; }).join('') + '</div>' : '无';
        return '<tr>' +
          '<td>' + s.id + '</td>' +
          '<td>' + escHtml(s.nickname || '-') + '</td>' +
          '<td>' + escHtml(s.taskTitle || '-') + '<br/><small style="color:var(--success)">' + (s.reward || 0) + ' 积分</small></td>' +
          '<td>' + imgHtml + '</td>' +
          '<td><small>' + escHtml(s.description || '-') + '</small></td>' +
          '<td><span class="status-badge ' + st[0] + '">' + st[1] + (s.rejection_reason ? '<br/><small>' + escHtml(s.rejection_reason) + '</small>' : '') + '</span></td>' +
          '<td>' + formatTime(s.submitted_at || s.created_at) + '</td>' +
          '<td><div class="btn-group">' +
            (App.hasPerm('task:review') && s.status === 1 ? '<button class="btn btn-sm btn-success sub-approve-btn" data-id="' + s.id + '">通过</button><button class="btn btn-sm btn-danger sub-reject-btn" data-id="' + s.id + '">驳回</button>' : '') +
          '</div></td></tr>';
      }).join('');

      tbody.querySelectorAll('.sub-approve-btn').forEach(function(btn) { btn.addEventListener('click', function() { reviewSubmission(container, parseInt(btn.getAttribute('data-id')), 2); }); });
      tbody.querySelectorAll('.sub-reject-btn').forEach(function(btn) { btn.addEventListener('click', function() { reviewSubmission(container, parseInt(btn.getAttribute('data-id')), 3); }); });
    }

    // 筛选
    content.querySelectorAll('.filter-tab').forEach(function(btn) { btn.addEventListener('click', function() { state.subStatusFilter = btn.getAttribute('data-status'); state.subPage = 1; loadSubmissions(container); }); });
    content.querySelector('#sub-refresh-btn').addEventListener('click', function() { loadSubmissions(container); });

    // 分页
    var pg = content.querySelector('#sub-pagination');
    var tp = Math.ceil(state.subTotal / 20);
    if (tp > 1) {
      pg.innerHTML = '<span class="pagination-info">共 ' + state.subTotal + ' 条</span><div class="btn-group"><button class="btn btn-sm btn-outline"' + (state.subPage <= 1 ? ' disabled' : '') + '>上一页</button><button class="btn btn-sm btn-outline"' + (state.subPage >= tp ? ' disabled' : '') + '>下一页</button></div>';
      pg.querySelectorAll('button')[0].addEventListener('click', function() { if (state.subPage > 1) { state.subPage--; loadSubmissions(container); } });
      pg.querySelectorAll('button')[1].addEventListener('click', function() { if (state.subPage < tp) { state.subPage++; loadSubmissions(container); } });
    }
  }

  function reviewSubmission(container, subId, action) {
    var msg = action === 2 ? '通过' : '驳回';
    var reason = '';
    if (action === 3) {
      reason = prompt('请输入驳回原因（可选）：');
      if (reason === null) return; // 用户取消
    }
    API.put(API.endpoints.adminCharityTasksReview(subId), { status: action, comment: msg, rejectionReason: reason || '' })
      .then(function(res) {
        if (res.status === 'ok') { Toast.success(action === 2 ? '审核通过，积分已发放' : '已驳回'); loadSubmissions(container); loadPendingCount(); }
        else Toast.error(res.message);
      })
      .catch(function(err) { Toast.error('审核失败: ' + err.message); });
  }

  function loadPendingCount() {
    App.loadPendingCount();
  }

  function escHtml(s) { if (s === null || s === undefined) return ''; return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function escAttr(s) { if (s === null || s === undefined) return ''; return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function formatTime(d) { if (!d) return '-'; var t = new Date(d); return t.toLocaleDateString('zh-CN') + ' ' + t.toLocaleTimeString('zh-CN', {hour:'2-digit',minute:'2-digit'}); }
})();
