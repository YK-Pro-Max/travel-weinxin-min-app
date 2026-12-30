/**
 * 访山河 · 景点留言管理页面
 * 景点增删改查、二维码预览/下载、每周点赞冠军统计
 */
(function() {
  var state = { keyword: '', list: [] };

  App.register('spots', {
    render: function(container) {
      container.innerHTML = getLayout();
      bindEvents(container);
      loadData(container);
      loadWeeklyStats(container);
    }
  });

  function getLayout() {
    return [
      '<div class="toolbar">',
        '<div class="search-box"><span class="search-icon">🔍</span><input class="form-input" id="spot-search" type="text" placeholder="搜索景点名称..." /></div>',
        '<div style="flex:1"></div>',
        '<button class="btn btn-primary btn-sm" id="spot-create">＋ 新建景点</button>',
        '<button class="btn btn-outline btn-sm" id="spot-refresh">🔄 刷新</button>',
      '</div>',
      '<div class="card"><div class="table-container"><table><thead><tr>',
        '<th>ID</th><th>景点名称</th><th>位置</th><th>简介</th><th>活跃留言</th><th>二维码</th><th>状态</th><th>创建时间</th><th>操作</th>',
      '</tr></thead><tbody id="spot-tbody"></tbody></table></div></div>',
      '<div class="card" style="margin-top:16px;">',
        '<div style="padding:16px 20px;font-weight:600;border-bottom:1px solid var(--border);">🏆 每周点赞冠军（每周结算，冠军 +10 积分）</div>',
        '<div class="table-container"><table><thead><tr>',
          '<th>周</th><th>点赞冠军</th><th>获得点赞</th><th>奖励积分</th><th>结算时间</th>',
        '</tr></thead><tbody id="spot-weekly-tbody"></tbody></table></div>',
      '</div>'
    ].join('');
  }

  function bindEvents(container) {
    var searchInput = container.querySelector('#spot-search');
    var debounce;
    searchInput.addEventListener('input', function() {
      clearTimeout(debounce);
      debounce = setTimeout(function() { state.keyword = searchInput.value.trim().toLowerCase(); renderTable(container); }, 300);
    });
    container.querySelector('#spot-refresh').addEventListener('click', function() { loadData(container); loadWeeklyStats(container); });
    container.querySelector('#spot-create').addEventListener('click', function() { showEditModal(container, null); });
  }

  // ==================== 数据加载 ====================

  function loadData(container) {
    var tbody = container.querySelector('#spot-tbody');
    tbody.innerHTML = '<tr><td colspan="9"><div class="loading-overlay"><div class="spinner"></div></div></td></tr>';
    API.get('/admin/spots')
      .then(function(res) {
        if (res.status !== 'ok') {
          tbody.innerHTML = emptyRow(res.message || '加载失败');
          return;
        }
        state.list = res.data || [];
        renderTable(container);
      })
      .catch(function(err) {
        tbody.innerHTML = emptyRow('网络错误: ' + err.message);
      });
  }

  function loadWeeklyStats(container) {
    var tbody = container.querySelector('#spot-weekly-tbody');
    tbody.innerHTML = '<tr><td colspan="5"><div class="loading-overlay"><div class="spinner"></div></div></td></tr>';
    API.get('/admin/spots/weekly-stats')
      .then(function(res) {
        var rows = (res.status === 'ok' && res.data) ? res.data : [];
        if (rows.length === 0) {
          tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无结算记录（每周自动结算上一周数据）</div></div></td></tr>';
          return;
        }
        tbody.innerHTML = rows.map(function(a) {
          return '<tr>' +
            '<td><strong>' + escHtml(a.week_key) + '</strong></td>' +
            '<td>' + (a.user_id ? escHtml(a.nickname || ('用户 #' + a.user_id)) : '<span class="text-muted">无点赞数据</span>') + '</td>' +
            '<td>' + (a.like_count || 0) + '</td>' +
            '<td>' + (a.points_awarded ? '<span class="status-badge status-active">+' + a.points_awarded + '</span>' : '-') + '</td>' +
            '<td>' + formatTime(a.created_at) + '</td>' +
          '</tr>';
        }).join('');
      })
      .catch(function(err) {
        tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">加载失败: ' + escHtml(err.message) + '</div></div></td></tr>';
      });
  }

  function emptyRow(msg) {
    return '<tr><td colspan="9"><div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">' + escHtml(msg) + '</div></div></td></tr>';
  }

  // ==================== 列表渲染 ====================

  function renderTable(container) {
    var tbody = container.querySelector('#spot-tbody');
    var list = state.list.filter(function(s) {
      if (!state.keyword) return true;
      return (s.name || '').toLowerCase().indexOf(state.keyword) !== -1 ||
             (s.location || '').toLowerCase().indexOf(state.keyword) !== -1;
    });
    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">' + (state.keyword ? '无匹配景点' : '暂无景点，点击「新建景点」创建') + '</div></div></td></tr>';
      return;
    }
    tbody.innerHTML = list.map(function(s) {
      return '<tr>' +
        '<td>' + s.id + '</td>' +
        '<td><strong>' + escHtml(s.name) + '</strong></td>' +
        '<td>' + escHtml(s.location || '-') + '</td>' +
        '<td><small class="text-muted">' + escHtml(s.description || '-') + '</small></td>' +
        '<td><span class="status-badge status-pending">' + (s.active_posts || 0) + ' 条</span></td>' +
        '<td><button class="btn btn-sm btn-outline spot-qr-btn" data-id="' + s.id + '">🎫 查看</button></td>' +
        '<td><span class="status-badge ' + (s.status === 1 ? 'status-active' : 'status-inactive') + '">' + (s.status === 1 ? '启用' : '停用') + '</span></td>' +
        '<td>' + formatTime(s.created_at) + '</td>' +
        '<td><div class="btn-group">' +
          '<button class="btn btn-sm btn-outline spot-edit-btn" data-id="' + s.id + '">编辑</button>' +
          '<button class="btn btn-sm btn-outline spot-toggle-btn" data-id="' + s.id + '">' + (s.status === 1 ? '停用' : '启用') + '</button>' +
          '<button class="btn btn-sm btn-danger spot-delete-btn" data-id="' + s.id + '">删除</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    tbody.querySelectorAll('.spot-qr-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { showQrModal(parseInt(this.getAttribute('data-id'))); });
    });
    tbody.querySelectorAll('.spot-edit-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { showEditModal(container, getSpot(parseInt(this.getAttribute('data-id')))); });
    });
    tbody.querySelectorAll('.spot-toggle-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var spot = getSpot(parseInt(this.getAttribute('data-id')));
        toggleSpot(container, spot);
      });
    });
    tbody.querySelectorAll('.spot-delete-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var spot = getSpot(parseInt(this.getAttribute('data-id')));
        Confirm.show('删除景点', '确定删除「' + escHtml(spot.name) + '」吗？该景点下所有留言、点赞、评论将被一并删除，且不可恢复。', function() {
          API.delete('/admin/spots/' + spot.id)
            .then(function(res) {
              if (res.status === 'ok') { Toast.success('景点已删除'); loadData(container); }
              else Toast.error(res.message || '删除失败');
            })
            .catch(function(err) { Toast.error('删除失败: ' + err.message); });
        });
      });
    });
  }

  function getSpot(id) {
    return state.list.filter(function(s) { return s.id === id; })[0] || {};
  }

  // ==================== 新建 / 编辑弹窗 ====================

  function showEditModal(container, spot) {
    var isEdit = !!spot;
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML =
      '<div class="modal">' +
        '<div class="modal-header"><div class="modal-title">' + (isEdit ? '编辑景点' : '新建景点') + '</div><button class="modal-close">&times;</button></div>' +
        '<div class="modal-body">' +
          '<div class="form-group"><label class="form-label">景点名称 *</label><input class="form-input" id="spot-form-name" type="text" placeholder="如：西湖断桥" value="' + escHtml(isEdit ? spot.name : '') + '" /></div>' +
          '<div class="form-group"><label class="form-label">位置</label><input class="form-input" id="spot-form-location" type="text" placeholder="如：浙江省杭州市西湖区北山街" value="' + escHtml(isEdit ? (spot.location || '') : '') + '" /></div>' +
          '<div class="form-group"><label class="form-label">简介（展示在留言墙顶部）</label><textarea class="form-input" id="spot-form-desc" rows="3" placeholder="如：白娘子与许仙相会之地，扫码记录你此刻的西湖心事。">' + escHtml(isEdit ? (spot.description || '') : '') + '</textarea></div>' +
          (isEdit ? '' : '<div class="form-group"><small class="text-muted">保存后系统自动生成唯一二维码，扫码即可进入该景点留言墙。</small></div>') +
        '</div>' +
        '<div class="modal-footer">' +
          '<button class="btn btn-outline cancel-btn">取消</button>' +
          '<button class="btn btn-primary save-btn">' + (isEdit ? '保存' : '创建') + '</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);
    overlay.querySelector('.modal-close').addEventListener('click', function() { overlay.remove(); });
    overlay.querySelector('.cancel-btn').addEventListener('click', function() { overlay.remove(); });
    overlay.querySelector('.save-btn').addEventListener('click', function() {
      var name = overlay.querySelector('#spot-form-name').value.trim();
      var location = overlay.querySelector('#spot-form-location').value.trim();
      var description = overlay.querySelector('#spot-form-desc').value.trim();
      if (!name) { Toast.error('请填写景点名称'); return; }

      var req = isEdit
        ? API.put('/admin/spots/' + spot.id, { name: name, location: location, description: description })
        : API.post('/admin/spots', { name: name, location: location, description: description });

      req.then(function(res) {
        if (res.status === 'ok') {
          Toast.success(isEdit ? '保存成功' : '景点创建成功，可点击「查看」获取二维码');
          overlay.remove();
          loadData(container);
        } else {
          Toast.error(res.message || '保存失败');
        }
      }).catch(function(err) { Toast.error('保存失败: ' + err.message); });
    });
  }

  function toggleSpot(container, spot) {
    API.put('/admin/spots/' + spot.id, { status: spot.status === 1 ? 0 : 1 })
      .then(function(res) {
        if (res.status === 'ok') {
          Toast.success(spot.status === 1 ? '已停用，扫码将提示失效' : '已启用');
          loadData(container);
        } else Toast.error(res.message || '操作失败');
      })
      .catch(function(err) { Toast.error('操作失败: ' + err.message); });
  }

  // ==================== 二维码弹窗 ====================

  var currentQrUrl = null;

  function showQrModal(spotId) {
    var spot = getSpot(spotId);
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML =
      '<div class="modal" style="max-width:380px;">' +
        '<div class="modal-header"><div class="modal-title">景点二维码 - ' + escHtml(spot.name || '') + '</div><button class="modal-close">&times;</button></div>' +
        '<div class="modal-body" style="text-align:center;">' +
          '<div id="spot-qr-loading" style="padding:40px 0;"><div class="spinner"></div><div style="color:var(--text-muted);margin-top:8px;">生成中...</div></div>' +
          '<img id="spot-qr-img" style="display:none;width:260px;height:260px;border:1px solid var(--border);border-radius:8px;" />' +
          '<div style="margin-top:12px;color:var(--text-muted);font-size:12px;">用户在小程序内扫码进入「' + escHtml(spot.name || '') + '」留言墙<br/>留言每周刷新，点赞冠军奖 10 积分</div>' +
        '</div>' +
        '<div class="modal-footer">' +
          '<button class="btn btn-outline cancel-btn">关闭</button>' +
          '<button class="btn btn-primary" id="spot-qr-download">⬇️ 下载 PNG</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);

    var cleanup = function() {
      if (currentQrUrl) { URL.revokeObjectURL(currentQrUrl); currentQrUrl = null; }
      overlay.remove();
    };
    overlay.querySelector('.modal-close').addEventListener('click', cleanup);
    overlay.querySelector('.cancel-btn').addEventListener('click', cleanup);

    fetchQrObjectUrl(spotId, 400).then(function(url) {
      currentQrUrl = url;
      overlay.querySelector('#spot-qr-loading').style.display = 'none';
      var img = overlay.querySelector('#spot-qr-img');
      img.src = url;
      img.style.display = 'inline-block';
    }).catch(function(err) {
      overlay.querySelector('#spot-qr-loading').innerHTML = '<div class="empty-state-text">二维码生成失败: ' + escHtml(err.message) + '</div>';
    });

    overlay.querySelector('#spot-qr-download').addEventListener('click', function() {
      if (!currentQrUrl) { Toast.error('二维码尚未生成'); return; }
      var a = document.createElement('a');
      a.href = currentQrUrl;
      a.download = 'spot-' + spotId + '-qrcode.png';
      a.click();
      Toast.success('已开始下载');
    });
  }

  function fetchQrObjectUrl(spotId, size) {
    var url = API.getBaseURL() + '/admin/spots/' + spotId + '/qrcode?size=' + size;
    return fetch(url, { headers: { 'Authorization': 'Bearer ' + API.getToken() } })
      .then(function(r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then(function(blob) { return URL.createObjectURL(blob); });
  }

  // ==================== 工具 ====================

  function escHtml(s) {
    if (!s) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function formatTime(d) {
    if (!d) return '-';
    var t = new Date(d);
    return t.toLocaleDateString('zh-CN') + ' ' + t.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
})();
