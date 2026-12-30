/**
 * 访山河 · 数据仪表盘页面
 */
(function() {
  App.register('dashboard', {
    render: function(container, adminInfo, permissions) {
      var hasPerm = App.hasPerm('dashboard:view');
      if (!hasPerm) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🔒</div><div class="empty-state-text">暂无访问权限</div></div>';
        return;
      }

      API.get(API.endpoints.adminDashboard)
        .then(function(res) {
          if (res.status !== 'ok') { container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">' + (res.message || '加载失败') + '</div></div>'; return; }
          var d = res.data;
          container.innerHTML = [
            '<div class="stats-grid">',
              buildStatCard('👥', 'stat-icon-blue', d.userCount || 0, '总用户数', 'users'),
              buildStatCard('📝', 'stat-icon-green', d.contentCount || 0, '总内容数', 'contents'),
              buildStatCard('📦', 'stat-icon-orange', d.orderCount || 0, '总订单数', 'orders'),
              buildStatCard('🌱', 'stat-icon-purple', d.charityTaskCount || 0, '公益任务数', 'tasks'),
            '</div>',
            '<div class="menu-grid">',
              buildMenuCard('👥', '用户管理', '管理平台所有注册用户', 'users'),
              buildMenuCard('📝', '内容管理', '审核和管理用户发布内容', 'contents'),
              buildMenuCard('📦', '订单管理', '查看和处理所有订单', 'orders'),
              buildMenuCard('🌱', '公益任务', '管理和审核公益任务', 'tasks'),
              buildMenuCard('🔄', '待审核内容', (d.pendingContentCount || 0) + ' 条待审核', 'contents'),
              buildMenuCard('⏳', '待审核任务', (d.pendingReviewCount || 0) + ' 条待审核', 'tasks'),
              buildMenuCard('🆕', '今日新增', (d.todayNewUsers || 0) + ' 位新用户', 'users'),
              buildMenuCard('📊', '今日订单', (d.todayOrders || 0) + ' 笔订单', 'orders'),
            '</div>',
            '<div class="card"><div class="card-header"><div class="card-title">⚡ 快速操作</div></div><div class="card-body"><div class="btn-group">',
              '<button class="btn btn-primary" onclick="App.navigate(\'users\')">👥 查看用户</button>',
              '<button class="btn btn-success" onclick="App.navigate(\'contents\')">📝 发布内容</button>',
              '<button class="btn btn-warning" onclick="App.navigate(\'orders\')">📦 查看订单</button>',
              '<button class="btn btn-outline" onclick="App.navigate(\'tasks\')">🌱 管理任务</button>',
            '</div></div></div>'
          ].join('');
        })
        .catch(function(err) {
          container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-text">加载仪表盘失败: ' + err.message + '</div></div>';
        });
    }
  });

  function buildStatCard(icon, cls, value, label, page) {
    var onclick = page ? ' onclick="App.navigate(\'' + page + '\')"' : '';
    var cssClass = page ? 'stat-card stat-card-clickable' : 'stat-card';
    return '<div class="' + cssClass + '"' + onclick + '><div class="stat-icon ' + cls + '">' + icon + '</div><div class="stat-info"><div class="stat-value">' + value + '</div><div class="stat-label">' + label + '</div></div></div>';
  }

  function buildMenuCard(icon, name, desc, page) {
    return '<div class="menu-card" onclick="App.navigate(\'' + page + '\')"><div class="menu-card-icon">' + icon + '</div><div class="menu-card-info"><div class="menu-card-name">' + name + '</div><div class="menu-card-desc">' + desc + '</div></div></div>';
  }
})();