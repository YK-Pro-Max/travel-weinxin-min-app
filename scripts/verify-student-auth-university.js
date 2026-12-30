/* e2e: 管理端审核通过学生认证 → users.university 落库 → 用户 /status 返回学校名 */
const fs = require('fs');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');

// 从 ROOT .env 读取 JWT_SECRET（后端从根目录启动时加载的就是它）
const JWT_SECRET = fs.readFileSync('.env', 'utf8').match(/JWT_SECRET=(.+)/)[1].trim();

const BASE = 'http://localhost:3000';

async function main() {
  const results = [];
  const check = (name, cond, detail) => {
    results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' | ' + detail : ''}`);
  };

  const db = await mysql.createConnection({
    host: 'localhost', user: 'root', password: '123456', database: 'wecheat', port: 3306
  });

  // 1. 将申请 id=5 置回 pending，模拟待审核状态
  const [[app5]] = await db.execute('SELECT id, user_id, university, status FROM student_auth_applications WHERE id = 5');
  check('申请5存在且属于用户1', app5 && app5.user_id === 1, JSON.stringify(app5));
  await db.execute("UPDATE student_auth_applications SET status='pending' WHERE id=5");
  await db.execute('UPDATE users SET university=NULL, is_student_authenticated=0 WHERE id=1');

  // 2. 铸造用户 token（userAuth 校验用 ROOT .env 的 JWT_SECRET）
  const userToken = jwt.sign({ userId: 1 }, JWT_SECRET, { expiresIn: '1h' });
  // userAuth 还要求 user_sessions 存在该 token，补插测试会话（结束后清理）
  await db.execute(
    `INSERT INTO user_sessions (id, user_id, token, refresh_token, ip_address, user_agent, device_info, expires_at, revoked)
     VALUES (?, 1, ?, ?, '127.0.0.1', 'e2e', 'e2e-test', DATE_ADD(NOW(), INTERVAL 1 HOUR), 0)`,
    [`e2e_${Date.now()}`, userToken, `ref_${Date.now()}`]
  );

  // 3. 管理员登录
  const loginRes = await fetch(`${BASE}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' })
  });
  const loginData = await loginRes.json();
  check('管理员登录', loginRes.status === 200 && loginData.data && loginData.data.token, `HTTP ${loginRes.status}`);
  const adminToken = loginData.data && loginData.data.token;

  // 4. 审核通过申请5
  const approveRes = await fetch(`${BASE}/api/admin/student-auth/approve/5`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` }
  });
  const approveData = await approveRes.json();
  check('审核通过接口成功', approveRes.status === 200 && approveData.status === 'ok',
    `HTTP ${approveRes.status} ${JSON.stringify(approveData)}`);
  check('审核响应携带学校名', approveData.data && approveData.data.university === app5.university,
    `university=${approveData.data && approveData.data.university}`);

  // 5. 校验 users 表落库
  const [[user1]] = await db.execute('SELECT university, is_student_authenticated FROM users WHERE id = 1');
  check('users.university 已写入', user1.university === app5.university, `university=${user1.university}`);
  check('users.is_student_authenticated=1', user1.is_student_authenticated === 1);

  // 6. 用户端 /status 返回 approved + 学校名
  const statusRes = await fetch(`${BASE}/api/student-auth/status`, {
    headers: { 'Authorization': `Bearer ${userToken}` }
  });
  const statusData = await statusRes.json();
  const sd = statusData.data || {};
  check('/status 返回 approved', sd.status === 'approved', `status=${sd.status}`);
  check('/status 返回学校名', sd.application && sd.application.university === app5.university,
    `university=${sd.application && sd.application.university}`);

  console.log(results.join('\n'));
  const failed = results.filter(r => r.startsWith('FAIL')).length;
  console.log(`\n${results.length - failed}/${results.length} 通过`);
  // 清理测试会话
  await db.execute("DELETE FROM user_sessions WHERE device_info = 'e2e-test'");
  await db.end();
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error('E2E 异常:', e.message); process.exit(1); });
