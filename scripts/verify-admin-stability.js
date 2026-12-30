/**
 * 管理员链路稳定性验证：登录 → 核心接口 → 连接池状态
 */
const BASE = 'http://127.0.0.1:3000';

async function api(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const resp = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await resp.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* 非 JSON */ }
  return { status: resp.status, json, text: text.substring(0, 200) };
}

(async () => {
  const results = [];
  const ok = (name, pass, extra = '') => {
    results.push(`${pass ? 'PASS' : 'FAIL'} ${name} ${extra}`);
    return pass;
  };

  // 1. 健康检查
  const health = await api('GET', '/api/test-db');
  ok('test-db', health.status === 200 && health.json && health.json.status === 'ok', `HTTP ${health.status}`);

  // 2. 管理员登录
  const login = await api('POST', '/api/admin/login', { username: 'admin', password: 'admin123' });
  const token = login.json && login.json.data && login.json.data.token;
  ok('admin-login', login.status === 200 && token, `HTTP ${login.status}`);
  if (!token) { console.log(results.join('\n')); console.log('登录响应:', login.text); process.exit(1); }

  // 3. 登录后立即访问的核心接口（admin-pc 面板会请求这些）
  const checks = [
    ['GET', '/api/admin/dashboard'],
    ['GET', '/api/admin/users?page=1&pageSize=10'],
    ['GET', '/api/admin/contents?page=1&pageSize=10'],
    ['GET', '/api/charity/admin/list'],
    ['GET', '/api/charity/admin/stats'],
    ['GET', '/api/charity/admin/pending-count'],
    ['GET', '/api/admin/ws-stats'],
    ['GET', '/api/admin/login-attempts'],
    ['GET', '/api/admin/sessions'],
    ['GET', '/api/admin/mall/products']
  ];
  for (const [m, p] of checks) {
    const r = await api(m, p, null, token);
    ok(p, r.status === 200, `HTTP ${r.status}`);
  }

  // 4. 重复登录 5 次 + 并发 50 请求压测（观察池稳定性）
  for (let i = 0; i < 5; i++) {
    const l = await api('POST', '/api/admin/login', { username: 'admin', password: 'admin123' });
    if (l.status !== 200) ok(`repeat-login-${i}`, false, `HTTP ${l.status}`);
  }
  const burst = await Promise.all(
    Array.from({ length: 50 }, (_, i) => api('GET', i % 2 ? '/api/test-db' : '/api/charity/admin/stats', null, token))
  );
  const burstOk = burst.filter(r => r.status === 200).length;
  ok('burst-50', burstOk === 50, `${burstOk}/50 成功`);

  console.log(results.join('\n'));
  const failCount = results.filter(r => r.startsWith('FAIL')).length;
  console.log(failCount === 0 ? '\n=== 全部通过 ===' : `\n=== ${failCount} 项失败 ===`);
  process.exit(failCount === 0 ? 0 : 1);
})();
