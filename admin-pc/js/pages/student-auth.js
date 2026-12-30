(function() {
  var state = {
    applications: [],
    page: 1,
    pageSize: 20,
    statusFilter: '',
    total: 0,
    currentTab: 'applications',
    stats: { pending: 0, approved: 0, rejected: 0, total: 0 }
  };

  App.register('student-auth', {
    render: function(container) {
      if (!App.hasPerm('student_auth:view')) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🔒</div><div class="empty-state-text">暂无访问权限</div></div>';
        return;
      }
      container.innerHTML = getLayout();
      bindEvents(container);
      loadStats(container);
      loadApplications(container);
    }
  });

  function getLayout() {
    return [
      '<div class="tabs" id="sa-tabs">',
        '<button class="tab-item active" data-tab="applications">📋 认证申请</button>',
        '<button class="tab-item" data-tab="audit-records">📝 审核记录</button>',
      '</div>',
      '<div id="sa-tab-content"></div>'
    ].join('');
  }

  function bindEvents(container) {
    container.querySelectorAll('.tab-item').forEach(function(tab) {
      tab.addEventListener('click', function() {
        container.querySelectorAll('.tab-item').forEach(function(t) { t.classList.remove('active'); });
        tab.classList.add('active');
        state.currentTab = tab.getAttribute('data-tab');
        if (state.currentTab === 'applications') {
          loadApplications(container);
        } else {
          loadAuditRecords(container);
        }
      });
    });
  }

  function loadStats(container) {
    API.get('/admin/student-auth/stats')
      .then(function(res) {
        if (res.status === 'ok' && res.data) {
          state.stats = res.data;
        }
      })
      .catch(function() {});
  }

  function loadApplications(container) {
    var content = container.querySelector('#sa-tab-content');
    content.innerHTML = '<div class="loading-overlay"><div class="spinner"></div></div>';

    API.get('/admin/student-auth/list', { 
      page: state.page, 
      pageSize: state.pageSize, 
      status: state.statusFilter 
    })
      .then(function(res) {
        if (res.status !== 'ok') {
          content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">' + (res.message || '加载失败') + '</div></div>';
          return;
        }
        state.applications = res.data.list || [];
        state.total = res.data.total || 0;
        state.page = res.data.page || 1;
        renderApplications(content);
      })
      .catch(function(err) {
        content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">网络错误: ' + err.message + '</div></div>';
      });
  }

  function renderApplications(content) {
    content.innerHTML = [
      '<div class="toolbar">',
        '<div class="filter-tabs">',
          '<button class="filter-tab ' + (state.statusFilter === '' ? 'active' : '') + '" data-status="">全部</button>',
          '<button class="filter-tab ' + (state.statusFilter === 'pending' ? 'active' : '') + '" data-status="pending">待审核</button>',
          '<button class="filter-tab ' + (state.statusFilter === 'approved' ? 'active' : '') + '" data-status="approved">已通过</button>',
          '<button class="filter-tab ' + (state.statusFilter === 'rejected' ? 'active' : '') + '" data-status="rejected">已拒绝</button>',
        '</div>',
        '<button class="btn btn-primary btn-sm" id="sa-refresh">🔄 刷新</button>',
      '</div>',
      '<div class="card">',
        '<div class="table-container">',
          '<table><thead><tr>',
            '<th>ID</th><th>用户信息</th><th>姓名</th><th>学号</th><th>学校</th><th>院系</th><th>入学年份</th><th>状态</th><th>提交时间</th><th>操作</th>',
          '</tr></thead>',
          '<tbody id="sa-tbody"></tbody>',
          '</table>',
        '</div>',
        '<div id="sa-pagination" class="pagination"></div>',
      '</div>'
    ].join('');

    var tbody = content.querySelector('#sa-tbody');
    if (state.applications.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无认证申请</div></div></td></tr>';
    } else {
      tbody.innerHTML = state.applications.map(function(app) {
        var statusMap = {
          pending: ['status-pending', '待审核'],
          approved: ['status-active', '已通过'],
          rejected: ['status-banned', '已拒绝']
        };
        var st = statusMap[app.status] || ['status-inactive', '未知'];
        var userInfo = app.user ? escHtml(app.user.nickname || '-') : '-';
        var phoneInfo = app.user && app.user.phone ? '<br/><small style="color:var(--text-muted)">' + app.user.phone + '</small>' : '';
        
        return '<tr>' +
          '<td>' + app.id + '</td>' +
          '<td>' + userInfo + phoneInfo + '</td>' +
          '<td><strong>' + escHtml(app.realName || '-') + '</strong></td>' +
          '<td>' + escHtml(app.studentId || '-') + '</td>' +
          '<td class="text-ellipsis" title="' + escAttr(app.university || '') + '">' + escHtml(app.university || '-') + '</td>' +
          '<td class="text-ellipsis" title="' + escAttr(app.department || '') + '">' + escHtml(app.department || '-') + '</td>' +
          '<td>' + (app.enrollmentYear || '-') + '</td>' +
          '<td><span class="status-badge ' + st[0] + '">' + st[1] + '</span></td>' +
          '<td>' + formatTime(app.createdAt) + '</td>' +
          '<td><div class="btn-group">' +
            '<button class="btn btn-sm btn-outline sa-detail-btn" data-id="' + app.id + '">详情</button>' +
            (App.hasPerm('student_auth:approve') && app.status === 'pending' ? '<button class="btn btn-sm btn-success sa-approve-btn" data-id="' + app.id + '">通过</button>' : '') +
            (App.hasPerm('student_auth:reject') && app.status === 'pending' ? '<button class="btn btn-sm btn-danger sa-reject-btn" data-id="' + app.id + '">拒绝</button>' : '') +
          '</div></td>' +
        '</tr>';
      }).join('');

      tbody.querySelectorAll('.sa-detail-btn').forEach(function(btn) {
        btn.addEventListener('click', function() { showDetail(parseInt(btn.getAttribute('data-id'))); });
      });
      tbody.querySelectorAll('.sa-approve-btn').forEach(function(btn) {
        btn.addEventListener('click', function() { approveApplication(parseInt(btn.getAttribute('data-id'))); });
      });
      tbody.querySelectorAll('.sa-reject-btn').forEach(function(btn) {
        btn.addEventListener('click', function() { showRejectModal(parseInt(btn.getAttribute('data-id'))); });
      });
    }

    content.querySelectorAll('.filter-tab').forEach(function(btn) {
      btn.addEventListener('click', function() {
        state.statusFilter = btn.getAttribute('data-status');
        state.page = 1;
        loadApplications(document.querySelector('#sa-tab-content').closest('#content-area'));
      });
    });

    content.querySelector('#sa-refresh').addEventListener('click', function() {
      loadApplications(document.querySelector('#sa-tab-content').closest('#content-area'));
      loadStats(document.querySelector('#sa-tab-content').closest('#content-area'));
    });

    renderPagination(content);
  }

  function renderPagination(content) {
    var pagination = content.querySelector('#sa-pagination');
    var totalPages = Math.ceil(state.total / state.pageSize);
    if (totalPages <= 1) {
      pagination.innerHTML = '';
      return;
    }

    var html = '<span class="pagination-info">共 ' + state.total + ' 条，第 ' + state.page + '/' + totalPages + ' 页</span>';
    html += '<div class="btn-group">';
    html += '<button class="btn btn-sm btn-outline page-btn" data-page="' + Math.max(1, state.page - 1) + '" ' + (state.page <= 1 ? 'disabled' : '') + '>上一页</button>';
    html += '<button class="btn btn-sm btn-outline page-btn" data-page="' + Math.min(totalPages, state.page + 1) + '" ' + (state.page >= totalPages ? 'disabled' : '') + '>下一页</button>';
    html += '</div>';
    pagination.innerHTML = html;

    pagination.querySelectorAll('.page-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        state.page = parseInt(btn.getAttribute('data-page'));
        loadApplications(document.querySelector('#sa-tab-content').closest('#content-area'));
      });
    });
  }

  function showDetail(id) {
    API.get('/admin/student-auth/detail/' + id)
      .then(function(res) {
        if (res.status !== 'ok') {
          Toast.error(res.message || '加载详情失败');
          return;
        }
        var app = res.data;
        var statusMap = {
          pending: ['status-pending', '待审核'],
          approved: ['status-active', '已通过'],
          rejected: ['status-banned', '已拒绝']
        };
        var st = statusMap[app.status] || ['status-inactive', '未知'];
        
        var auditRecordsHtml = '';
        if (app.auditRecords && app.auditRecords.length > 0) {
          auditRecordsHtml = [
            '<div style="margin-top:24px;">',
              '<div style="font-size:14px;font-weight:600;color:var(--text-primary);margin-bottom:12px;">📝 审核记录</div>',
              '<div class="card"><div class="card-body">',
              '<table style="width:100%;">',
              '<thead><tr><th>操作</th><th>审核人</th><th>原因</th><th>时间</th></tr></thead>',
              '<tbody>' + app.auditRecords.map(function(r) {
                var actionText = r.action === 'approve' ? '✅ 通过' : '❌ 拒绝';
                return '<tr>' +
                  '<td>' + actionText + '</td>' +
                  '<td>' + escHtml(r.adminUsername || '-') + '</td>' +
                  '<td>' + escHtml(r.reason || '-') + '</td>' +
                  '<td>' + formatTime(r.createdAt) + '</td>' +
                '</tr>';
              }).join('') + '</tbody></table></div></div>',
            '</div>'
          ].join('');
        }

        var html = [
          '<div class="modal-overlay" id="sa-detail-overlay"><div class="modal" style="max-width:700px;max-height:85vh;">',
            '<div class="modal-header"><div class="modal-title">📋 认证申请详情 #' + app.id + '</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
            '<div class="modal-body" style="overflow-y:auto;">',
              '<div class="stats-grid" style="margin-bottom:20px;">',
                '<div class="stat-card" style="padding:12px 16px;">',
                  '<div class="stat-info"><div class="stat-value" style="font-size:20px;">' + escHtml(app.realName || '-') + '</div><div class="stat-label">姓名</div></div>',
                '</div>',
                '<div class="stat-card" style="padding:12px 16px;">',
                  '<div class="stat-info"><div class="stat-value" style="font-size:20px;">' + escHtml(app.studentId || '-') + '</div><div class="stat-label">学号</div></div>',
                '</div>',
                '<div class="stat-card" style="padding:12px 16px;">',
                  '<div class="stat-info"><div class="stat-value" style="font-size:20px;">' + (app.enrollmentYear || '-') + '</div><div class="stat-label">入学年份</div></div>',
                '</div>',
                '<div class="stat-card" style="padding:12px 16px;">',
                  '<div class="stat-info"><div class="stat-value" style="font-size:20px;"><span class="status-badge ' + st[0] + '">' + st[1] + '</span></div><div class="stat-label">状态</div></div>',
                '</div>',
              '</div>',
              '<div class="detail-grid">',
                '<div><div class="detail-label">学校名称</div><div class="detail-value">' + escHtml(app.university || '-') + '</div></div>',
                '<div><div class="detail-label">院系</div><div class="detail-value">' + escHtml(app.department || '-') + '</div></div>',
                '<div><div class="detail-label">专业</div><div class="detail-value">' + escHtml(app.major || '-') + '</div></div>',
                '<div><div class="detail-label">联系电话</div><div class="detail-value">' + escHtml(app.phone || '-') + '</div></div>',
                '<div><div class="detail-label">提交时间</div><div class="detail-value">' + formatTime(app.createdAt) + '</div></div>',
                '<div><div class="detail-label">更新时间</div><div class="detail-value">' + formatTime(app.updatedAt) + '</div></div>',
              '</div>',
              '<div style="margin-top:16px;">',
                imageBlockHtml('学生证图片', app.studentCardImage),
                (app.chsiReportImage ? imageBlockHtml('学信网在线学籍认证报告截图', app.chsiReportImage) : ''),
              '</div>',
              (app.rejectReason ? '<div style="margin-top:16px;padding:12px;background:var(--danger-light);border-radius:8px;"><div style="font-size:13px;font-weight:600;color:var(--danger);margin-bottom:4px;">拒绝原因</div><div style="font-size:14px;color:var(--text-primary);">' + escHtml(app.rejectReason) + '</div></div>' : ''),
              auditRecordsHtml,
            '</div>',
            '<div class="modal-footer">' +
              (App.hasPerm('student_auth:approve') && app.status === 'pending' ? '<button class="btn btn-success sa-detail-approve-btn" data-id="' + app.id + '">✅ 通过</button>' : '') +
              (App.hasPerm('student_auth:reject') && app.status === 'pending' ? '<button class="btn btn-danger sa-detail-reject-btn" data-id="' + app.id + '">❌ 拒绝</button>' : '') +
              '<button class="btn btn-outline" onclick="document.getElementById(\'sa-detail-overlay\').remove()">关闭</button>' +
            '</div>',
          '</div></div>'
        ].join('');

        var existing = document.getElementById('sa-detail-overlay');
        if (existing) existing.remove();
        document.body.insertAdjacentHTML('beforeend', html);

        var approveBtn = document.querySelector('.sa-detail-approve-btn');
        if (approveBtn) {
          approveBtn.addEventListener('click', function() {
            approveApplication(parseInt(this.getAttribute('data-id')));
          });
        }
        var rejectBtn = document.querySelector('.sa-detail-reject-btn');
        if (rejectBtn) {
          rejectBtn.addEventListener('click', function() {
            showRejectModal(parseInt(this.getAttribute('data-id')));
          });
        }
      })
      .catch(function(err) {
        Toast.error('加载详情失败: ' + err.message);
      });
  }

  function approveApplication(id) {
    Confirm.show('确认通过', '确定要通过该学生认证申请吗？', function() {
      API.put('/admin/student-auth/approve/' + id)
        .then(function(res) {
          if (res.status === 'ok') {
            Toast.success('审核通过');
            var overlay = document.getElementById('sa-detail-overlay');
            if (overlay) overlay.remove();
            loadApplications(document.querySelector('#content-area'));
            loadStats(document.querySelector('#content-area'));
          } else {
            Toast.error(res.message || '操作失败');
          }
        })
        .catch(function(err) {
          Toast.error('操作失败: ' + err.message);
        });
    });
  }

  function showRejectModal(id) {
    var html = [
      '<div class="modal-overlay" id="sa-reject-overlay"><div class="modal" style="max-width:520px;">',
        '<div class="modal-header"><div class="modal-title">❌ 拒绝申请</div><button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button></div>',
        '<div class="modal-body">',
          '<div class="form-group">',
            '<label class="form-label">拒绝原因 <span style="color:var(--danger);">*</span></label>',
            '<textarea class="form-textarea" id="sa-reject-reason" placeholder="请输入拒绝原因（不超过500个字符）" rows="4"></textarea>',
            '<div class="error-text" id="sa-reject-error" style="color:var(--danger);font-size:12px;margin-top:4px;display:none;"></div>',
          '</div>',
        '</div>',
        '<div class="modal-footer">',
          '<button class="btn btn-outline" onclick="document.getElementById(\'sa-reject-overlay\').remove()">取消</button>',
          '<button class="btn btn-danger" id="sa-reject-submit" data-id="' + id + '">确认拒绝</button>',
        '</div>',
      '</div></div>'
    ].join('');

    var existing = document.getElementById('sa-reject-overlay');
    if (existing) existing.remove();
    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById('sa-reject-submit').addEventListener('click', function() {
      var reason = document.getElementById('sa-reject-reason').value.trim();
      var errorEl = document.getElementById('sa-reject-error');
      
      if (!reason) {
        errorEl.textContent = '请填写拒绝原因';
        errorEl.style.display = 'block';
        return;
      }
      if (reason.length > 500) {
        errorEl.textContent = '拒绝原因不能超过500个字符';
        errorEl.style.display = 'block';
        return;
      }
      
      errorEl.style.display = 'none';
      rejectApplication(id, reason);
    });
  }

  function rejectApplication(id, reason) {
    API.put('/admin/student-auth/reject/' + id, { reason: reason })
      .then(function(res) {
        if (res.status === 'ok') {
          Toast.success('已拒绝申请');
          var overlay = document.getElementById('sa-reject-overlay');
          if (overlay) overlay.remove();
          var detailOverlay = document.getElementById('sa-detail-overlay');
          if (detailOverlay) detailOverlay.remove();
          loadApplications(document.querySelector('#content-area'));
          loadStats(document.querySelector('#content-area'));
        } else {
          Toast.error(res.message || '操作失败');
        }
      })
      .catch(function(err) {
        Toast.error('操作失败: ' + err.message);
      });
  }

  var auditState = { page: 1, pageSize: 20, total: 0, records: [] };

  function loadAuditRecords(container) {
    var content = container.querySelector('#sa-tab-content');
    content.innerHTML = '<div class="loading-overlay"><div class="spinner"></div></div>';

    API.get('/admin/student-auth/audit-records', {
      page: auditState.page,
      pageSize: auditState.pageSize
    })
      .then(function(res) {
        if (res.status !== 'ok') {
          content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">' + (res.message || '加载失败') + '</div></div>';
          return;
        }
        auditState.records = res.data.list || [];
        auditState.total = res.data.total || 0;
        auditState.page = res.data.page || 1;
        renderAuditRecords(content);
      })
      .catch(function(err) {
        content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">网络错误: ' + err.message + '</div></div>';
      });
  }

  function renderAuditRecords(content) {
    content.innerHTML = [
      '<div class="toolbar">',
        '<button class="btn btn-primary btn-sm" id="sa-audit-refresh">🔄 刷新</button>',
      '</div>',
      '<div class="card">',
        '<div class="table-container">',
          '<table><thead><tr>',
            '<th>ID</th><th>申请人</th><th>学号</th><th>学校</th><th>操作</th><th>审核人</th><th>原因</th><th>时间</th>',
          '</tr></thead>',
          '<tbody id="sa-audit-tbody"></tbody>',
          '</table>',
        '</div>',
        '<div id="sa-audit-pagination" class="pagination"></div>',
      '</div>'
    ].join('');

    var tbody = content.querySelector('#sa-audit-tbody');
    if (auditState.records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8"><div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-text">暂无审核记录</div></div></td></tr>';
    } else {
      tbody.innerHTML = auditState.records.map(function(record) {
        var actionText = record.action === 'approve' ? '<span style="color:var(--success);font-weight:600;">✅ 通过</span>' : '<span style="color:var(--danger);font-weight:600;">❌ 拒绝</span>';
        return '<tr>' +
          '<td>' + record.id + '</td>' +
          '<td>' + escHtml(record.realName || '-') + '</td>' +
          '<td>' + escHtml(record.studentId || '-') + '</td>' +
          '<td class="text-ellipsis" title="' + escAttr(record.university || '') + '">' + escHtml(record.university || '-') + '</td>' +
          '<td>' + actionText + '</td>' +
          '<td>' + escHtml(record.adminUsername || '-') + '</td>' +
          '<td>' + escHtml(record.reason || '-') + '</td>' +
          '<td>' + formatTime(record.createdAt) + '</td>' +
        '</tr>';
      }).join('');
    }

    content.querySelector('#sa-audit-refresh').addEventListener('click', function() {
      loadAuditRecords(document.querySelector('#sa-tab-content').closest('#content-area'));
    });

    renderAuditPagination(content);
  }

  function renderAuditPagination(content) {
    var pagination = content.querySelector('#sa-audit-pagination');
    var totalPages = Math.ceil(auditState.total / auditState.pageSize);
    if (totalPages <= 1) {
      pagination.innerHTML = '';
      return;
    }

    var html = '<span class="pagination-info">共 ' + auditState.total + ' 条，第 ' + auditState.page + '/' + totalPages + ' 页</span>';
    html += '<div class="btn-group">';
    html += '<button class="btn btn-sm btn-outline page-btn" data-page="' + Math.max(1, auditState.page - 1) + '" ' + (auditState.page <= 1 ? 'disabled' : '') + '>上一页</button>';
    html += '<button class="btn btn-sm btn-outline page-btn" data-page="' + Math.min(totalPages, auditState.page + 1) + '" ' + (auditState.page >= totalPages ? 'disabled' : '') + '>下一页</button>';
    html += '</div>';
    pagination.innerHTML = html;

    pagination.querySelectorAll('.page-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        auditState.page = parseInt(btn.getAttribute('data-page'));
        loadAuditRecords(document.querySelector('#sa-tab-content').closest('#content-area'));
      });
    });
  }

  function escHtml(s) {
    if (!s) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function imageBlockHtml(label, imgPath) {
    var errSvg = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200' viewBox='0 0 200 200'%3E%3Crect fill='%23E2E8F0' width='200' height='200'/%3E%3Ctext fill='%2394A3B8' font-family='sans-serif' font-size='14' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E图片加载失败%3C/text%3E%3C/svg%3E";
    return '<div class="detail-label">' + escHtml(label) + '</div>' +
      '<div style="margin-top:8px;">' +
        '<img src="' + (imgPath ? API.getBaseURL().replace('/api', '') + imgPath : '') + '" ' +
        'style="max-width:100%;max-height:400px;border-radius:8px;border:1px solid var(--border);" ' +
        'onerror="this.src=\'' + errSvg + '\'" />' +
      '</div>';
  }

  function escAttr(s) {
    if (!s) return '';
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function formatTime(d) {
    if (!d) return '-';
    var t = new Date(d);
    return t.toLocaleDateString('zh-CN') + ' ' + t.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
})();