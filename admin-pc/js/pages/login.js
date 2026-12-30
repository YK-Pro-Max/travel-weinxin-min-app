/**
 * 登录页面
 */
App.register('login', (container) => {
  container.innerHTML = `
    <div class="login-page">
      <div class="login-container">
        <div class="login-header">
          <div class="login-logo">🔐</div>
          <div class="login-title">管理员登录</div>
          <div class="login-subtitle">访山河 · 管理后台</div>
        </div>
        <div class="login-form">
          <div class="form-group">
            <label class="form-label">用户名</label>
            <input class="form-input" id="login-username" type="text" placeholder="请输入管理员用户名" maxlength="30" />
          </div>
          <div class="form-group">
            <label class="form-label">密码</label>
            <input class="form-input" id="login-password" type="password" placeholder="请输入密码" maxlength="30" />
          </div>
          <button class="btn btn-primary btn-block" id="login-btn">登录</button>
        </div>
        <div class="login-tip">
          <div>默认账号：<code>admin</code></div>
          <div>默认密码：<code>admin123</code></div>
        </div>
      </div>
    </div>
  `;

  // 绑定登录事件
  const usernameInput = document.getElementById('login-username');
  const passwordInput = document.getElementById('login-password');
  const loginBtn = document.getElementById('login-btn');

  async function handleLogin() {
    const username = usernameInput.value.trim();
    const password = passwordInput.value.trim();

    if (!username) { Toast.warning('请输入用户名'); return; }
    if (!password) { Toast.warning('请输入密码'); return; }

    loginBtn.disabled = true;
    loginBtn.innerHTML = '<span class="spinner" style="width:16px;height:16px;border-width:2px;"></span> 登录中...';

    try {
      const res = await API.post(API.endpoints.adminLogin, { username, password });

      if (res.status === 'ok') {
        localStorage.setItem('adminToken', res.data.token);
        localStorage.setItem('adminInfo', JSON.stringify(res.data.admin));
        Toast.success('登录成功');
        setTimeout(() => {
          document.body.innerHTML = '';
          const root = document.getElementById('app-root');
          window.location.hash = '#/dashboard';
          window.location.reload();
        }, 500);
      } else {
        Toast.error(res.message || '登录失败');
      }
    } catch (error) {
      Toast.error(error.message || '登录失败，请检查网络');
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = '登录';
    }
  }

  loginBtn.addEventListener('click', handleLogin);
  passwordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleLogin();
  });
  usernameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') passwordInput.focus();
  });
});