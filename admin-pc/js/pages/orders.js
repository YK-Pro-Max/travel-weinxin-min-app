/**
 * 访山河 · 订单管理页面
 */
(function() {
  var state = { page: 1, pageSize: 20, keyword: '', status: '', total: 0, list: [] };

  var ORDER_STATUS = { 0: ['status-pending', '待付款'], 1: ['status-active', '已付款'], 2: ['status-active', '已发货'], 3: ['status-active', '已完成'], 4: ['status-banned', '已取消'], 5: ['status-inactive', '已退款'] };

  App.register('orders', {
    render: function(container) {
      if (!App.hasPerm('order:view')) { container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🔒</div><div class="empty-state-text">暂无访问权限</div></div>'; return; }
      container.innerHTML = getLayout();
      bindEvents(container);
      loadData(container);
    }
  });

  function getLayout() {
    return [
      '<div class="toolbar">',
        '<div class="search-box"><span class="search-icon">🔍</span><input class="form-input" id="order-search" type="text" placeholder="搜索订单号或用户..." /></div>',
        '<div class="filter-tabs">',
          '<button class="filter-tab active" data-status="">全部</button>',
          '<button class="filter-tab" data-status="0">待付款</button>',
          '<button class="filter-tab" data-status="1">已付款</button>',
          '<button class="filter-tab" data-status="2">已发货</button>',
          '<button class="filter-tab" data-status="3">已完成</button>',
          '<button class="filter-tab" data-status="4">已取消</button>',
        '</div>',
        '<button class="btn btn-primary btn-sm" id="order-refresh">🔄 刷新</button>',
      '</div>',
      '<div class="card"><div class="table-container"><table><thead><tr>',
        '<th>订单号</th><th>用户</th><th>金额</th><th>收货信息</th><th>状态</th><th>创建时间</th><th>操作</th>',
      '</tr></thead><tbody id="order-tbody"></tbody></table></div>',
      '<div id="order-pagination" class="pagination"></div></div>'
    ].join('');
  }

  function bindEvents(container) {
    var searchInput = container.querySelector('#order-search');
    var debounce;
    searchInput.addEventListener('input', function() { clearTimeout(debounce); debounce = setTimeout(function() { state.keyword = searchInput.value.trim(); state.page = 1; loadData(container); }, 400); });
    container.querySelectorAll('.filter-tab').forEach(function(btn) { btn.addEventListener('click', function() { container.querySelectorAll('.filter-tab').forEach(function(b){b.classList.remove('active');}); btn.classList.add('active'); state.status = btn.getAttribute('data-status'); state.page = 1; loadData(container); }); });
    container.querySelector('#order-refresh').addEventListener('click', function() { loadData(container); });
  }

  function loadData(container) {
    var tbody = container.querySelector('#order-tbody');
    tbody.innerHTML = '<tr><td colspan="7"><div class="loading-overlay"><div class="spinner"></div></div></td></tr>';
    API.get(API.endpoints.adminOrders, { page: state.page, pageSize: state.pageSize, keyword: state.keyword, status: state.status })
      .then(function(res) {
        if (res.status !== 'ok') { tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">' + (res.message || '加载失败') + '</div></div></td></tr>'; return; }
        state.total = res.data.total; state.list = res.data.list; state.page = res.data.page;
        renderTable(container); renderPagination(container);
      })
      .catch(function() { tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">网络错误</div></div></td></tr>'; });
  }

  function renderTable(container) {
    var tbody = container.querySelector('#order-tbody');
    if (state.list.length === 0) { tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无订单</div></div></td></tr>'; return; }
    tbody.innerHTML = state.list.map(function(o) {
      var s = ORDER_STATUS[o.status] || ['status-inactive', '未知'];
      return '<tr>' +
        '<td><code>' + escHtml(o.id) + '</code></td>' +
        '<td>' + escHtml(o.nickname || '-') + '</td>' +
        '<td><strong>¥' + (o.total_price || 0) + '</strong></td>' +
        '<td><small>' + escHtml(o.receiver || '') + ' ' + escHtml(o.phone || '') + '<br/>' + escHtml(o.address || '') + '</small></td>' +
        '<td><span class="status-badge ' + s[0] + '">' + s[1] + '</span></td>' +
        '<td>' + formatTime(o.created_at) + '</td>' +
        '<td><div class="btn-group">' +
          (App.hasPerm('order:status') ? '<select class="form-select order-status-select" data-id="' + o.id + '" style="height:30px;font-size:12px;width:auto;">' +
            '<option value="0"' + (o.status === 0 ? ' selected' : '') + '>待付款</option>' +
            '<option value="1"' + (o.status === 1 ? ' selected' : '') + '>已付款</option>' +
            '<option value="2"' + (o.status === 2 ? ' selected' : '') + '>已发货</option>' +
            '<option value="3"' + (o.status === 3 ? ' selected' : '') + '>已完成</option>' +
            '<option value="4"' + (o.status === 4 ? ' selected' : '') + '>已取消</option>' +
          '</select>' : '') +
        '</div></td></tr>';
    }).join('');
    tbody.querySelectorAll('.order-status-select').forEach(function(sel) { sel.addEventListener('change', function() { updateOrderStatus(container, this.getAttribute('data-id'), parseInt(this.value)); }); });
  }

  function renderPagination(container) {
    var pg = container.querySelector('#order-pagination');
    var tp = Math.ceil(state.total / state.pageSize);
    if (tp <= 1) { pg.innerHTML = ''; return; }
    pg.innerHTML = '<span class="pagination-info">共 ' + state.total + ' 条，' + state.page + '/' + tp + ' 页</span><div class="btn-group">' +
      '<button class="btn btn-sm btn-outline" ' + (state.page <= 1 ? 'disabled' : '') + '>上一页</button>' +
      '<button class="btn btn-sm btn-outline" ' + (state.page >= tp ? 'disabled' : '') + '>下一页</button></div>';
    var btns = pg.querySelectorAll('button');
    btns[0].addEventListener('click', function() { if (state.page > 1) { state.page--; loadData(container); } });
    btns[1].addEventListener('click', function() { if (state.page < tp) { state.page++; loadData(container); } });
  }

  function updateOrderStatus(container, orderId, newStatus) {
    API.put(API.endpoints.adminOrderStatus(orderId), { status: newStatus })
      .then(function(res) { if (res.status === 'ok') { Toast.success('订单状态已更新'); loadData(container); } else Toast.error(res.message); })
      .catch(function(err) { Toast.error('更新失败: ' + err.message); });
  }

  function escHtml(s) { if (!s) return ''; return String(s).replace(/&/g,'&').replace(/</g,'<').replace(/>/g,'>').replace(/"/g,'"'); }
  function formatTime(d) { if (!d) return '-'; var t = new Date(d); return t.toLocaleDateString('zh-CN') + ' ' + t.toLocaleTimeString('zh-CN', {hour:'2-digit',minute:'2-digit'}); }
})();