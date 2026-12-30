/**
 * 访山河 · 商品管理页面（自营商城）
 * 商品增删改查、图片上传、上下架
 */
(function() {
  var state = { page: 1, pageSize: 20, keyword: '', type: '', status: '', total: 0, list: [] };

  var TYPE_MAP = { cultural: '景区文创', points: '积分兑换', group: '拼团门票' };

  App.register('goods', {
    render: function(container) {
      container.innerHTML = getLayout();
      bindEvents(container);
      loadData(container);
    }
  });

  function getLayout() {
    var typeTabs = ['<button class="filter-tab active" data-type="">全部</button>'];
    Object.keys(TYPE_MAP).forEach(function(t) {
      typeTabs.push('<button class="filter-tab" data-type="' + t + '">' + TYPE_MAP[t] + '</button>');
    });
    return [
      '<div class="toolbar">',
        '<div class="search-box"><span class="search-icon">🔍</span><input class="form-input" id="goods-search" type="text" placeholder="搜索商品名称..." /></div>',
        '<div class="filter-tabs">',
          '<button class="filter-tab active" data-status="">全部状态</button>',
          '<button class="filter-tab" data-status="1">已上架</button>',
          '<button class="filter-tab" data-status="0">已下架</button>',
        '</div>',
        '<button class="btn btn-primary btn-sm" id="goods-create">＋ 新增商品</button>',
        '<button class="btn btn-outline btn-sm" id="goods-refresh">🔄 刷新</button>',
      '</div>',
      '<div class="toolbar" style="margin-top:8px;">',
        '<div class="filter-tabs" id="goods-type-tabs">',
          typeTabs.join(''),
        '</div>',
      '</div>',
      '<div class="card"><div class="table-container"><table><thead><tr>',
        '<th>图片</th><th>商品名称</th><th>类型</th><th>价格</th><th>库存</th><th>分类</th><th>状态</th><th>创建时间</th><th>操作</th>',
      '</tr></thead><tbody id="goods-tbody"></tbody></table></div>',
      '<div id="goods-pagination" class="pagination"></div></div>'
    ].join('');
  }

  function bindEvents(container) {
    var searchInput = container.querySelector('#goods-search');
    var debounce;
    searchInput.addEventListener('input', function() { clearTimeout(debounce); debounce = setTimeout(function() { state.keyword = searchInput.value.trim(); state.page = 1; loadData(container); }, 400); });
    container.querySelectorAll('[data-status]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        container.querySelectorAll('[data-status]').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.status = btn.getAttribute('data-status'); state.page = 1; loadData(container);
      });
    });
    container.querySelectorAll('#goods-type-tabs .filter-tab').forEach(function(btn) {
      btn.addEventListener('click', function() {
        container.querySelectorAll('#goods-type-tabs .filter-tab').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.type = btn.getAttribute('data-type'); state.page = 1; loadData(container);
      });
    });
    container.querySelector('#goods-create').addEventListener('click', function() { showEditModal(container, null); });
    container.querySelector('#goods-refresh').addEventListener('click', function() { loadData(container); });
  }

  // ==================== 数据加载 ====================

  function loadData(container) {
    var tbody = container.querySelector('#goods-tbody');
    tbody.innerHTML = '<tr><td colspan="9"><div class="loading-overlay"><div class="spinner"></div></div></td></tr>';
    API.get(API.endpoints.adminMallProducts, { page: state.page, pageSize: state.pageSize, keyword: state.keyword, type: state.type, status: state.status })
      .then(function(res) {
        if (res.status !== 'ok') {
          tbody.innerHTML = emptyRow(res.message || '加载失败');
          return;
        }
        state.total = res.data.total; state.list = res.data.list; state.page = res.data.page;
        renderTable(container); renderPagination(container);
      })
      .catch(function() { tbody.innerHTML = emptyRow('网络错误'); });
  }

  function emptyRow(msg) {
    return '<tr><td colspan="9"><div class="empty-state"><div class="empty-state-icon">📦</div><div class="empty-state-text">' + escHtml(msg) + '</div></div></td></tr>';
  }

  // ==================== 列表渲染 ====================

  function renderTable(container) {
    var tbody = container.querySelector('#goods-tbody');
    if (state.list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无商品，点击「新增商品」上架自营商品</div></div></td></tr>';
      return;
    }
    tbody.innerHTML = state.list.map(function(p) {
      var priceHtml = '<strong>¥' + p.price + '</strong>';
      if (p.type === 'points') priceHtml = '<strong>' + p.points_price + ' 积分</strong>';
      if (p.original_price) priceHtml += ' <del class="text-muted" style="font-size:12px;">¥' + p.original_price + '</del>';
      return '<tr>' +
        '<td>' + (p.image ? '<img src="' + escHtml(p.image) + '" style="width:44px;height:44px;object-fit:cover;border-radius:6px;" />' : '<div style="width:44px;height:44px;border-radius:6px;background:var(--border);display:flex;align-items:center;justify-content:center;">📦</div>') + '</td>' +
        '<td><strong>' + escHtml(p.name) + '</strong><br/><small class="text-muted">' + escHtml(p.description || '-') + '</small></td>' +
        '<td><span class="status-badge status-pending">' + (TYPE_MAP[p.type] || p.type) + '</span></td>' +
        '<td>' + priceHtml + '</td>' +
        '<td>' + p.stock + '</td>' +
        '<td>' + escHtml(p.category || '-') + '</td>' +
        '<td><span class="status-badge ' + (p.status === 1 ? 'status-active' : 'status-inactive') + '">' + (p.status === 1 ? '已上架' : '已下架') + '</span></td>' +
        '<td>' + formatTime(p.created_at) + '</td>' +
        '<td><div class="btn-group">' +
          '<button class="btn btn-sm btn-outline goods-edit-btn" data-id="' + p.id + '">编辑</button>' +
          '<button class="btn btn-sm btn-outline goods-toggle-btn" data-id="' + p.id + '">' + (p.status === 1 ? '下架' : '上架') + '</button>' +
          '<button class="btn btn-sm btn-danger goods-delete-btn" data-id="' + p.id + '">删除</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    tbody.querySelectorAll('.goods-edit-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { showEditModal(container, getGoods(parseInt(this.getAttribute('data-id')))); });
    });
    tbody.querySelectorAll('.goods-toggle-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var g = getGoods(parseInt(this.getAttribute('data-id')));
        var next = g.status === 1 ? 0 : 1;
        API.put(API.endpoints.adminMallProductStatus(g.id), { status: next })
          .then(function(res) {
            if (res.status === 'ok') { Toast.success(next === 1 ? '商品已上架' : '商品已下架'); loadData(container); }
            else Toast.error(res.message || '操作失败');
          })
          .catch(function(err) { Toast.error('操作失败: ' + err.message); });
      });
    });
    tbody.querySelectorAll('.goods-delete-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var g = getGoods(parseInt(this.getAttribute('data-id')));
        Confirm.show('删除商品', '确定删除「' + escHtml(g.name) + '」吗？已有订单记录的商品无法删除，建议使用下架。', function() {
          API.delete(API.endpoints.adminMallProduct(g.id))
            .then(function(res) {
              if (res.status === 'ok') { Toast.success('商品已删除'); loadData(container); }
              else Toast.error(res.message || '删除失败');
            })
            .catch(function(err) { Toast.error('删除失败: ' + err.message); });
        });
      });
    });
  }

  function renderPagination(container) {
    var pg = container.querySelector('#goods-pagination');
    var tp = Math.ceil(state.total / state.pageSize);
    if (tp <= 1) { pg.innerHTML = ''; return; }
    pg.innerHTML = '<span class="pagination-info">共 ' + state.total + ' 条，' + state.page + '/' + tp + ' 页</span><div class="btn-group">' +
      '<button class="btn btn-sm btn-outline" ' + (state.page <= 1 ? 'disabled' : '') + '>上一页</button>' +
      '<button class="btn btn-sm btn-outline" ' + (state.page >= tp ? 'disabled' : '') + '>下一页</button></div>';
    var btns = pg.querySelectorAll('button');
    btns[0].addEventListener('click', function() { if (state.page > 1) { state.page--; loadData(container); } });
    btns[1].addEventListener('click', function() { if (state.page < tp) { state.page++; loadData(container); } });
  }

  function getGoods(id) {
    return state.list.filter(function(g) { return g.id === id; })[0] || {};
  }

  // ==================== 新增 / 编辑弹窗 ====================

  function showEditModal(container, goods) {
    var isEdit = !!goods;
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML =
      '<div class="modal" style="max-width:560px;">' +
        '<div class="modal-header"><div class="modal-title">' + (isEdit ? '编辑商品' : '新增商品') + '</div><button class="modal-close">&times;</button></div>' +
        '<div class="modal-body">' +
          '<div class="form-group"><label class="form-label">商品类型 *</label><select class="form-select" id="goods-form-type">' +
            '<option value="cultural"' + (isEdit && goods.type === 'cultural' ? ' selected' : '') + '>景区文创（普通购买）</option>' +
            '<option value="points"' + (isEdit && goods.type === 'points' ? ' selected' : '') + '>积分兑换（积分支付）</option>' +
            '<option value="group"' + (isEdit && goods.type === 'group' ? ' selected' : '') + '>拼团门票（拼团价+划线价）</option>' +
          '</select></div>' +
          '<div class="form-group"><label class="form-label">商品名称 *</label><input class="form-input" id="goods-form-name" type="text" maxlength="100" placeholder="如：西湖风景明信片" value="' + escHtml(isEdit ? goods.name : '') + '" /></div>' +
          '<div class="form-group"><label class="form-label">分类（小程序内展示）</label><input class="form-input" id="goods-form-category" type="text" maxlength="50" placeholder="如：文创 / 门票 / 装备" value="' + escHtml(isEdit ? (goods.category || '') : '') + '" /></div>' +
          '<div style="display:flex;gap:12px;">' +
            '<div class="form-group" style="flex:1;"><label class="form-label">价格（元）*</label><input class="form-input" id="goods-form-price" type="number" min="0" step="0.01" value="' + (isEdit ? goods.price : '') + '" /></div>' +
            '<div class="form-group" style="flex:1;"><label class="form-label">划线原价（元，可选）</label><input class="form-input" id="goods-form-original" type="number" min="0" step="0.01" value="' + (isEdit && goods.original_price != null ? goods.original_price : '') + '" /></div>' +
          '</div>' +
          '<div style="display:flex;gap:12px;">' +
            '<div class="form-group" style="flex:1;" id="goods-form-points-group"><label class="form-label">积分价（积分兑换商品必填）</label><input class="form-input" id="goods-form-points" type="number" min="0" step="1" value="' + (isEdit && goods.points_price != null ? goods.points_price : '') + '" /></div>' +
            '<div class="form-group" style="flex:1;"><label class="form-label">库存 *</label><input class="form-input" id="goods-form-stock" type="number" min="0" step="1" value="' + (isEdit ? goods.stock : '') + '" /></div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label">商品图片</label>' +
            '<div style="display:flex;align-items:center;gap:12px;">' +
              '<img id="goods-form-img-preview" src="' + escHtml(isEdit && goods.image ? goods.image : '') + '" style="width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--border);' + (isEdit && goods.image ? '' : 'display:none;') + '" />' +
              '<div><input type="file" id="goods-form-file" accept="image/*" style="display:none;" />' +
              '<button class="btn btn-sm btn-outline" id="goods-form-upload">📤 上传图片</button>' +
              '<button class="btn btn-sm btn-outline" id="goods-form-clearimg" style="margin-left:8px;">移除</button>' +
              '<div style="margin-top:4px;font-size:12px;color:var(--text-muted);" id="goods-form-upload-tip">支持 JPG/PNG/WEBP，不超过 5MB</div></div>' +
            '</div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label">商品描述</label><textarea class="form-input" id="goods-form-desc" rows="3" placeholder="商品介绍、规格、使用说明等">' + escHtml(isEdit ? (goods.description || '') : '') + '</textarea></div>' +
          '<div class="form-group"><label class="form-label">上架状态</label><select class="form-select" id="goods-form-status">' +
            '<option value="1"' + (!isEdit || goods.status === 1 ? ' selected' : '') + '>立即上架</option>' +
            '<option value="0"' + (isEdit && goods.status === 0 ? ' selected' : '') + '>暂不上架（保存到后台）</option>' +
          '</select></div>' +
        '</div>' +
        '<div class="modal-footer">' +
          '<button class="btn btn-outline cancel-btn">取消</button>' +
          '<button class="btn btn-primary save-btn">' + (isEdit ? '保存' : '创建商品') + '</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);

    var fileInput = overlay.querySelector('#goods-form-file');
    var preview = overlay.querySelector('#goods-form-img-preview');
    var currentImage = isEdit ? (goods.image || '') : '';

    var syncTypeUI = function() {
      var t = overlay.querySelector('#goods-form-type').value;
      var pointsGroup = overlay.querySelector('#goods-form-points-group');
      pointsGroup.style.display = t === 'points' ? '' : 'none';
      // 积分商品价格固定为 0（用积分支付）
      if (t === 'points') overlay.querySelector('#goods-form-price').value = 0;
    };
    syncTypeUI();
    overlay.querySelector('#goods-form-type').addEventListener('change', syncTypeUI);

    var applyPreview = function() {
      if (currentImage) { preview.src = currentImage; preview.style.display = ''; }
      else preview.style.display = 'none';
    };
    applyPreview();

    overlay.querySelector('#goods-form-upload').addEventListener('click', function() { fileInput.click(); });
    overlay.querySelector('#goods-form-clearimg').addEventListener('click', function() { currentImage = ''; applyPreview(); });
    fileInput.addEventListener('change', function() {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) { Toast.error('图片不能超过 5MB'); return; }
      var tip = overlay.querySelector('#goods-form-upload-tip');
      tip.textContent = '上传中...';
      var fd = new FormData();
      fd.append('images', file);
      fetch(API.getBaseURL() + '/upload/images', { method: 'POST', headers: { 'Authorization': 'Bearer ' + API.getToken() }, body: fd })
        .then(function(r) { return r.json(); })
        .then(function(res) {
          if (res.status === 'ok' && res.data.urls && res.data.urls.length > 0) {
            currentImage = res.data.urls[0];
            applyPreview();
            tip.textContent = '上传成功';
            Toast.success('图片已上传');
          } else {
            tip.textContent = '上传失败: ' + (res.message || '未知错误');
            Toast.error(res.message || '上传失败');
          }
        })
        .catch(function(err) { tip.textContent = '上传失败: ' + err.message; Toast.error('上传失败: ' + err.message); });
    });

    overlay.querySelector('.modal-close').addEventListener('click', function() { overlay.remove(); });
    overlay.querySelector('.cancel-btn').addEventListener('click', function() { overlay.remove(); });
    overlay.querySelector('.save-btn').addEventListener('click', function() {
      var type = overlay.querySelector('#goods-form-type').value;
      var name = overlay.querySelector('#goods-form-name').value.trim();
      var category = overlay.querySelector('#goods-form-category').value.trim();
      var price = parseFloat(overlay.querySelector('#goods-form-price').value);
      var original = overlay.querySelector('#goods-form-original').value;
      var points = overlay.querySelector('#goods-form-points').value;
      var stock = parseInt(overlay.querySelector('#goods-form-stock').value, 10);
      var description = overlay.querySelector('#goods-form-desc').value.trim();
      var status = parseInt(overlay.querySelector('#goods-form-status').value, 10);

      if (!name) { Toast.error('请填写商品名称'); return; }
      if (isNaN(price) || price < 0) { Toast.error('请填写有效价格'); return; }
      if (isNaN(stock) || stock < 0) { Toast.error('请填写有效库存'); return; }
      if (type === 'points') {
        var pp = parseInt(points, 10);
        if (isNaN(pp) || pp <= 0) { Toast.error('积分商品必须设置大于 0 的积分价'); return; }
      }

      var payload = {
        name: name,
        type: type,
        price: price,
        original_price: original === '' ? null : parseFloat(original),
        points_price: points === '' ? null : parseInt(points, 10),
        stock: stock,
        image: currentImage || null,
        category: category || null,
        description: description || null,
        status: status
      };

      var req = isEdit
        ? API.put(API.endpoints.adminMallProduct(goods.id), payload)
        : API.post(API.endpoints.adminMallProducts, payload);

      req.then(function(res) {
        if (res.status === 'ok') {
          Toast.success(isEdit ? '商品已更新' : '商品已创建');
          overlay.remove();
          loadData(container);
        } else {
          Toast.error(res.message || '保存失败');
        }
      }).catch(function(err) { Toast.error('保存失败: ' + err.message); });
    });
  }

  // ==================== 工具 ====================

  function escHtml(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function formatTime(d) {
    if (!d) return '-';
    var t = new Date(d);
    return t.toLocaleDateString('zh-CN') + ' ' + t.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
})();
