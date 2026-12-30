/**
 * 访山河 · 内容管理页面
 */
(function() {
  var state = { page: 1, pageSize: 20, keyword: '', status: '', type: '', total: 0, list: [], selectedIds: [] };

  App.register('contents', {
    render: function(container, adminInfo, permissions) {
      if (!App.hasPerm('content:view')) { container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🔒</div><div class="empty-state-text">暂无访问权限</div></div>'; return; }
      container.innerHTML = getLayout();
      bindEvents(container);
      loadData(container);
    }
  });

  function getLayout() {
    return [
      '<div class="toolbar">',
        '<div class="search-box"><span class="search-icon">🔍</span><input class="form-input" id="content-search" type="text" placeholder="搜索标题..." /></div>',
        '<div class="filter-tabs">',
          '<button class="filter-tab active" data-status="">全部</button>',
          '<button class="filter-tab" data-status="1">已发布</button>',
          '<button class="filter-tab" data-status="0">待审核</button>',
          '<button class="filter-tab" data-status="2">已拒绝</button>',
          '<button class="filter-tab" data-status="3">已下架</button>',
        '</div>',
        App.hasPerm('content:create') ? '<button class="btn btn-success btn-sm" id="content-create-btn">✏️ 发布内容</button>' : '',
        '<button class="btn btn-primary btn-sm" id="content-refresh">🔄 刷新</button>',
        App.hasPerm('content:bulk') ? '<button class="btn btn-danger btn-sm" id="content-batch-delete" style="display:none">🗑️ 批量删除</button>' : '',
      '</div>',
      '<div class="card">',
        '<div class="table-container"><table><thead><tr>',
          App.hasPerm('content:bulk') ? '<th><input type="checkbox" id="content-select-all" /></th>' : '',
          '<th>ID</th><th>标题</th><th>作者</th><th>类型</th><th>创建时间</th><th>状态</th><th>操作</th>',
        '</tr></thead><tbody id="content-tbody"></tbody></table></div>',
        '<div id="content-pagination" class="pagination"></div>',
      '</div>',
      '<div id="content-editor-modal"></div>'
    ].join('');
  }

  function bindEvents(container) {
    var searchInput = container.querySelector('#content-search');
    var debounce;
    searchInput && searchInput.addEventListener('input', function() {
      clearTimeout(debounce);
      debounce = setTimeout(function() { state.keyword = searchInput.value.trim(); state.page = 1; loadData(container); }, 400);
    });

    container.querySelectorAll('.filter-tab').forEach(function(btn) {
      btn.addEventListener('click', function() {
        container.querySelectorAll('.filter-tab').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.status = btn.getAttribute('data-status');
        state.page = 1; loadData(container);
      });
    });

    var createBtn = container.querySelector('#content-create-btn');
    if (createBtn) createBtn.addEventListener('click', function() { showContentEditor(container); });

    var refreshBtn = container.querySelector('#content-refresh');
    if (refreshBtn) refreshBtn.addEventListener('click', function() { loadData(container); });

    var batchBtn = container.querySelector('#content-batch-delete');
    if (batchBtn) batchBtn.addEventListener('click', function() { batchDeleteContents(container); });
  }

  function loadData(container) {
    var tbody = container.querySelector('#content-tbody');
    tbody.innerHTML = '<tr><td colspan="8"><div class="loading-overlay"><div class="spinner"></div></div></td></tr>';
    API.get(API.endpoints.adminContents, { page: state.page, pageSize: state.pageSize, keyword: state.keyword, status: state.status, type: state.type })
      .then(function(res) {
        if (res.status !== 'ok') { tbody.innerHTML = '<tr><td colspan="8"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">' + (res.message || '加载失败') + '</div></div></td></tr>'; return; }
        state.total = res.data.total; state.list = res.data.list; state.page = res.data.page; state.selectedIds = [];
        renderTable(container); renderPagination(container);
        var batchBtn = container.querySelector('#content-batch-delete');
        if (batchBtn) batchBtn.style.display = 'none';
      })
      .catch(function(err) { tbody.innerHTML = '<tr><td colspan="8"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">网络错误</div></div></td></tr>'; });
  }

  function renderTable(container) {
    var tbody = container.querySelector('#content-tbody');
    if (state.list.length === 0) { tbody.innerHTML = '<tr><td colspan="8"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无内容</div></div></td></tr>'; return; }
    var hasBulk = App.hasPerm('content:bulk');
    tbody.innerHTML = state.list.map(function(c) {
      var statusMap = { 0: ['status-pending', '待审核'], 1: ['status-active', '已发布'], 2: ['status-banned', '已拒绝'], 3: ['status-inactive', '已下架'] };
      var s = statusMap[c.status] || ['status-inactive', '未知'];
      return '<tr>' +
        (hasBulk ? '<td><input type="checkbox" class="content-checkbox" data-id="' + c.id + '" /></td>' : '') +
        '<td>' + c.id + '</td>' +
        '<td><span class="text-ellipsis" title="' + escHtml(c.title) + '">' + escHtml(c.title) + '</span></td>' +
        '<td>' + escHtml(c.nickname || '-') + '</td>' +
        '<td>' + (c.type || 'article') + '</td>' +
        '<td>' + formatTime(c.created_at) + '</td>' +
        '<td><span class="status-badge ' + s[0] + '">' + s[1] + '</span></td>' +
        '<td><div class="btn-group">' +
          (App.hasPerm('content:review') && c.status === 0 ? '<button class="btn btn-sm btn-success content-approve-btn" data-id="' + c.id + '">通过</button>' : '') +
          (App.hasPerm('content:publish') && c.status !== 1 ? '<button class="btn btn-sm btn-outline content-publish-btn" data-id="' + c.id + '">发布</button>' : '') +
          (App.hasPerm('content:delete') ? '<button class="btn btn-sm btn-danger content-delete-btn" data-id="' + c.id + '">删除</button>' : '') +
        '</div></td></tr>';
    }).join('');
    if (hasBulk) {
      tbody.querySelectorAll('.content-checkbox').forEach(function(cb) { cb.addEventListener('change', function() { updateSelection(container); }); });
      var selectAll = container.querySelector('#content-select-all');
      if (selectAll) selectAll.addEventListener('change', function() { tbody.querySelectorAll('.content-checkbox').forEach(function(cb) { cb.checked = selectAll.checked; }); updateSelection(container); });
    }
    tbody.querySelectorAll('.content-approve-btn').forEach(function(b) { b.addEventListener('click', function() { updateContentStatus(container, parseInt(b.getAttribute('data-id')), 1); }); });
    tbody.querySelectorAll('.content-publish-btn').forEach(function(b) { b.addEventListener('click', function() { updateContentStatus(container, parseInt(b.getAttribute('data-id')), 1); }); });
    tbody.querySelectorAll('.content-delete-btn').forEach(function(b) { b.addEventListener('click', function() { deleteContent(container, parseInt(b.getAttribute('data-id'))); }); });
  }

  function updateSelection(container) {
    var checked = container.querySelectorAll('.content-checkbox:checked');
    state.selectedIds = Array.from(checked).map(function(cb) { return parseInt(cb.getAttribute('data-id')); });
    var batchBtn = container.querySelector('#content-batch-delete');
    if (batchBtn) batchBtn.style.display = state.selectedIds.length > 0 ? 'inline-flex' : 'none';
  }

  function renderPagination(container) {
    var pg = container.querySelector('#content-pagination');
    var tp = Math.ceil(state.total / state.pageSize);
    if (tp <= 1) { pg.innerHTML = ''; return; }
    pg.innerHTML = '<span class="pagination-info">共 ' + state.total + ' 条，' + state.page + '/' + tp + ' 页</span>' +
      '<div class="btn-group">' +
        '<button class="btn btn-sm btn-outline" ' + (state.page <= 1 ? 'disabled' : '') + ' onclick="var s=arguments[0]; s.page--;loadData(s.container)" data-page="prev">上一页</button>' +
        '<button class="btn btn-sm btn-outline" ' + (state.page >= tp ? 'disabled' : '') + ' onclick="var s=arguments[0]; s.page++;loadData(s.container)" data-page="next">下一页</button>' +
      '</div>';
    pg.querySelectorAll('button').forEach(function(b) {
      b.addEventListener('click', function() {
        if (b.getAttribute('data-page') === 'prev') state.page = Math.max(1, state.page - 1);
        else state.page = Math.min(tp, state.page + 1);
        loadData(container);
      });
    });
  }

  function updateContentStatus(container, id, newStatus) {
    API.put(API.endpoints.adminContentStatus(id), { status: newStatus })
      .then(function(res) {
        if (res.status === 'ok') { Toast.success('操作成功'); loadData(container); }
        else Toast.error(res.message || '操作失败');
      }).catch(function(err) { Toast.error('操作失败: ' + err.message); });
  }

  function deleteContent(container, id) {
    Confirm.show('确认删除', '确定要删除该内容吗？此操作不可撤销。', function() {
      API.post(API.endpoints.adminContentsBatchDelete, { ids: [id] })
        .then(function(res) { if (res.status === 'ok') { Toast.success('已删除'); loadData(container); } else Toast.error(res.message); })
        .catch(function(err) { Toast.error('删除失败: ' + err.message); });
    });
  }

  function batchDeleteContents(container) {
    if (state.selectedIds.length === 0) { Toast.warning('请先选择内容'); return; }
    Confirm.show('批量删除', '确定要删除选中的 ' + state.selectedIds.length + ' 条内容吗？此操作不可撤销。', function() {
      API.post(API.endpoints.adminContentsBatchDelete, { ids: state.selectedIds })
        .then(function(res) { if (res.status === 'ok') { Toast.success('已删除 ' + state.selectedIds.length + ' 条内容'); loadData(container); } else Toast.error(res.message); })
        .catch(function(err) { Toast.error('删除失败: ' + err.message); });
    });
  }

  function showContentEditor(container) {
    var html = [
      '<div class="modal-overlay" id="content-editor-overlay"><div class="modal" style="max-width:700px;">',
        '<div class="modal-header"><div class="modal-title">✏️ 发布内容</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
        '<div class="modal-body">',
          '<div class="form-group"><label class="form-label">标题 *</label><input class="form-input" id="ce-title" placeholder="请输入内容标题" /></div>',
          '<div class="form-group"><label class="form-label">类型</label><select class="form-select" id="ce-type"><option value="article">文章</option><option value="video">视频</option><option value="image">图片</option></select></div>',
          '<div class="form-group"><label class="form-label">内容</label><textarea class="form-textarea" id="ce-content" placeholder="请输入内容正文..." style="min-height:200px;"></textarea></div>',
          '<div class="form-group"><label class="form-label">标签（逗号分隔）</label><input class="form-input" id="ce-tags" placeholder="标签1,标签2" /></div>',
        '</div>',
        '<div class="modal-footer">',
          '<button class="btn btn-outline" onclick="document.getElementById(\'content-editor-overlay\').remove()">取消</button>',
          '<button class="btn btn-primary" id="ce-submit">发布</button>',
        '</div>',
      '</div></div>'
    ].join('');
    var existing = document.getElementById('content-editor-overlay');
    if (existing) existing.remove();
    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById('ce-submit').addEventListener('click', function() {
      var title = document.getElementById('ce-title').value.trim();
      var content = document.getElementById('ce-content').value.trim();
      var type = document.getElementById('ce-type').value;
      var tags = document.getElementById('ce-tags').value.trim();
      if (!title) { Toast.warning('请输入标题'); return; }
      var btn = document.getElementById('ce-submit');
      btn.disabled = true; btn.textContent = '发布中...';
      API.post(API.endpoints.adminPublishContent, { title: title, content: content, type: type, tags: JSON.stringify(tags ? tags.split(',').map(function(t) { return t.trim(); }) : []), images: '[]' })
        .then(function(res) {
          btn.disabled = false; btn.textContent = '发布';
          if (res.status === 'ok') { Toast.success('发布成功'); document.getElementById('content-editor-overlay').remove(); loadData(container); }
          else Toast.error(res.message || '发布失败');
        }).catch(function(err) { btn.disabled = false; btn.textContent = '发布'; Toast.error('发布失败: ' + err.message); });
    });
  }

  function escHtml(s) { if (!s) return ''; return String(s).replace(/&/g,'&').replace(/</g,'<').replace(/>/g,'>').replace(/"/g,'"'); }
  function formatTime(d) { if (!d) return '-'; var t = new Date(d); return t.toLocaleDateString('zh-CN') + ' ' + t.toLocaleTimeString('zh-CN', {hour:'2-digit',minute:'2-digit'}); }
})();