/**
 * 商城模块 API 全流程自测脚本
 * 用法（项目根目录）: node backend/scripts/mall-api-test.js
 * 流程：管理员登录 → 建三类商品 → 用户 token → 商品列表/详情 → 加购/改量 → 下单 → 模拟支付 → 校验库存/积分/订单状态
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const mysql = require('mysql2/promise');

const BASE = 'http://localhost:3000';

let passCount = 0;
let failCount = 0;

const check = (name, cond, detail) => {
  if (cond) {
    passCount++;
    console.log(`PASS: ${name}`);
  } else {
    failCount++;
    console.log(`FAIL: ${name}${detail ? ' -> ' + detail : ''}`);
  }
};

async function api(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const resp = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = await resp.json(); } catch (e) { /* ignore */ }
  return { status: resp.status, json };
}

(async () => {
  // 1. 管理员登录
  const login = await api('POST', '/api/admin/login', { username: 'admin', password: 'admin123' });
  check('管理员登录', login.status === 200 && login.json.status === 'ok' && login.json.data.token, JSON.stringify(login.json && login.json.message));
  const adminToken = login.json.data.token;

  // 2. 铸造测试用户 token（直接写会话表）
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'wecheat',
    port: parseInt(process.env.DB_PORT || '3306')
  });
  const [users] = await conn.execute('SELECT id, points FROM users WHERE status = 1 ORDER BY id LIMIT 1');
  check('存在测试用户', users.length > 0);
  const userId = users[0].id;
  const userPointsBefore = Number(users[0].points) || 0;
  const userToken = jwt.sign({ userId }, process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-in-production', { expiresIn: '2h' });
  const sessionId = crypto.randomBytes(32).toString('hex');
  await conn.execute(
    'INSERT INTO user_sessions (id, user_id, token, refresh_token, expires_at) VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 2 HOUR))',
    [sessionId, userId, userToken, crypto.randomBytes(32).toString('hex')]
  );
  console.log(`测试用户 id=${userId}, 积分=${userPointsBefore}`);

  // 3. 未登录访问应 401
  const noAuth = await api('GET', '/api/mall/products');
  check('未登录访问商品列表返回 401', noAuth.status === 401, `status=${noAuth.status}`);

  // 4. 管理员创建三类商品
  const p1 = await api('POST', '/api/admin/mall/products', {
    name: '测试文创-黄山明信片', description: '精选黄山美景/一套12张', price: 15, original_price: 20,
    type: 'cultural', stock: 100, category: '文创', status: 1
  }, adminToken);
  check('创建文创商品（含 / 文本不被转义）', p1.status === 200 && p1.json.status === 'ok' && p1.json.data.description.includes('/'), p1.json.data && JSON.stringify(p1.json.data.description));
  const culturalId = p1.json.data.id;

  const p2 = await api('POST', '/api/admin/mall/products', {
    name: '测试积分-纪念徽章', description: '限量纪念徽章', price: 0, points_price: 100,
    type: 'points', stock: 50, category: '兑换', status: 1
  }, adminToken);
  check('创建积分商品', p2.status === 200 && p2.json.status === 'ok', JSON.stringify(p2.json));
  const pointsId = p2.json.data.id;

  const p3 = await api('POST', '/api/admin/mall/products', {
    name: '测试门票-西湖游船', description: '游船套票', price: 45, original_price: 80,
    type: 'group', stock: 30, category: '门票', status: 1
  }, adminToken);
  check('创建拼团门票', p3.status === 200 && p3.json.status === 'ok', JSON.stringify(p3.json));
  const groupId = p3.json.data.id;

  // 5. 校验失败场景：积分商品缺积分价
  const badPoints = await api('POST', '/api/admin/mall/products', {
    name: '坏数据', price: 0, type: 'points', stock: 1, status: 1
  }, adminToken);
  check('积分商品缺积分价被拒绝', badPoints.status === 400, `status=${badPoints.status}`);

  // 6. 管理端列表 + 搜索 + 筛选
  const adminList = await api('GET', '/api/admin/mall/products?page=1&pageSize=10&keyword=测试', null, adminToken);
  check('管理端商品列表（关键词搜索）', adminList.status === 200 && adminList.json.data.total >= 3, `total=${adminList.json.data && adminList.json.data.total}`);
  const typeFilter = await api('GET', '/api/admin/mall/products?type=points', null, adminToken);
  check('管理端类型筛选', typeFilter.status === 200 && typeFilter.json.data.list.every(p => p.type === 'points'));

  // 7. 编辑 + 上下架
  const upd = await api('PUT', `/api/admin/mall/products/${culturalId}`, {
    name: '测试文创-黄山明信片(改)', description: '改后描述', price: 18, original_price: 25,
    points_price: null, type: 'cultural', stock: 90, image: '/uploads/images/test.jpg', category: '文创', status: 1
  }, adminToken);
  check('编辑商品', upd.status === 200 && upd.json.data.price === 18 && upd.json.data.image === '/uploads/images/test.jpg', JSON.stringify(upd.json.data));
  const off = await api('PUT', `/api/admin/mall/products/${groupId}/status`, { status: 0 }, adminToken);
  check('下架商品', off.status === 200 && off.json.data.status === 0);
  const userListAfterOff = await api('GET', '/api/mall/products', null, userToken);
  check('用户端看不到已下架商品', userListAfterOff.status === 200 && !userListAfterOff.json.data.list.some(p => p.id === groupId));
  const on = await api('PUT', `/api/admin/mall/products/${groupId}/status`, { status: 1 }, adminToken);
  check('重新上架', on.status === 200 && on.json.data.status === 1);

  // 8. 用户端商品列表 + 详情 + 类型筛选
  const ulist = await api('GET', '/api/mall/products', null, userToken);
  check('用户端商品列表', ulist.status === 200 && ulist.json.data.list.length >= 3, `total=${ulist.json.data.total}`);
  const udetail = await api('GET', `/api/mall/products/${culturalId}`, null, userToken);
  check('用户端商品详情', udetail.status === 200 && udetail.json.data.name.includes('改'));

  // 9. 购物车：加购 → 改量 → 列表
  const add1 = await api('POST', '/api/mall/cart', { productId: culturalId, quantity: 2 }, userToken);
  check('加入购物车', add1.status === 200 && add1.json.status === 'ok');
  const add2 = await api('POST', '/api/mall/cart', { productId: groupId, quantity: 1 }, userToken);
  check('再次加购另一商品', add2.status === 200);
  const cart1 = await api('GET', '/api/mall/cart', null, userToken);
  const culturalItem = cart1.json.data.items.find(i => i.product_id === culturalId);
  check('重复加购数量累加为 2', culturalItem && culturalItem.quantity === 2, `qty=${culturalItem && culturalItem.quantity}`);
  const cartItemId = culturalItem.id;
  const setQty = await api('PUT', `/api/mall/cart/${cartItemId}`, { quantity: 3 }, userToken);
  check('修改购物车数量', setQty.status === 200);
  const overStock = await api('PUT', `/api/mall/cart/${cartItemId}`, { quantity: 99999 }, userToken);
  check('超出库存被拒绝', overStock.status === 400, `status=${overStock.status}`);

  // 10. 下单（文创x3 + 门票x1）
  const stockBefore = {};
  for (const pid of [culturalId, groupId]) {
    const [r] = await conn.execute('SELECT stock FROM products WHERE id = ?', [pid]);
    stockBefore[pid] = Number(r[0].stock);
  }
  const order = await api('POST', '/api/mall/order', {
    items: [{ productId: culturalId, quantity: 3 }, { productId: groupId, quantity: 1 }],
    address: '杭州市西湖区测试路1号', phone: '13800000000', receiver: '测试用户'
  }, userToken);
  check('创建订单（待付款）', order.status === 200 && order.json.status === 'ok' && order.json.data.totalPrice === 18 * 3 + 45, JSON.stringify(order.json.data));
  const orderId = order.json.data.orderId;

  const [orderRow] = await conn.execute('SELECT status, total_price, points_used FROM orders WHERE id = ?', [orderId]);
  check('订单状态=0 待付款', Number(orderRow[0].status) === 0, `status=${orderRow[0].status}`);
  const [stockAfter] = await conn.execute('SELECT stock FROM products WHERE id = ?', [culturalId]);
  check('下单后库存已扣减', Number(stockAfter[0].stock) === stockBefore[culturalId] - 3, `${stockBefore[culturalId]} -> ${stockAfter[0].stock}`);
  const cartAfterOrder = await api('GET', '/api/mall/cart', null, userToken);
  check('下单后购物车已清对应商品', !cartAfterOrder.json.data.items.some(i => i.product_id === culturalId || i.product_id === groupId));

  // 11. 库存不足下单被拒
  const badOrder = await api('POST', '/api/mall/order', {
    items: [{ productId: culturalId, quantity: 999999 }],
    address: 'x', phone: '13800000000', receiver: 't'
  }, userToken);
  check('库存不足下单被拒', badOrder.status === 400, `status=${badOrder.status}`);

  // 12. 模拟支付（现金订单）
  const pay = await api('POST', `/api/mall/order/${orderId}/pay`, {}, userToken);
  check('模拟支付成功', pay.status === 200 && pay.json.data.paymentMethod === 'simulated', JSON.stringify(pay.json));
  const [paidRow] = await conn.execute('SELECT status, payment_method FROM orders WHERE id = ?', [orderId]);
  check('订单状态变为已付款', Number(paidRow[0].status) === 1 && paidRow[0].payment_method === 'simulated');
  const repay = await api('POST', `/api/mall/order/${orderId}/pay`, {}, userToken);
  check('重复支付被拒', repay.status === 400);

  // 13. 积分兑换订单：下单 + 支付扣积分
  const pointsOrder = await api('POST', '/api/mall/order', {
    items: [{ productId: pointsId, quantity: 1 }],
    address: '杭州市西湖区测试路1号', phone: '13800000000', receiver: '测试用户'
  }, userToken);
  check('积分商品下单（points_used=100）', pointsOrder.status === 200 && pointsOrder.json.data.pointsUsed === 100, JSON.stringify(pointsOrder.json.data));
  const pointsOrderId = pointsOrder.json.data.orderId;
  // 充值到已知积分再支付，避免测试用户积分不足
  await conn.execute('UPDATE users SET points = 500 WHERE id = ?', [userId]);
  const pointsPay = await api('POST', `/api/mall/order/${pointsOrderId}/pay`, {}, userToken);
  check('积分支付成功', pointsPay.status === 200 && pointsPay.json.data.paymentMethod === 'points', JSON.stringify(pointsPay.json));
  const [userAfter] = await conn.execute('SELECT points FROM users WHERE id = ?', [userId]);
  check('用户积分已扣减 100', Number(userAfter[0].points) === 400, `500 -> ${userAfter[0].points}`);
  const [rec] = await conn.execute('SELECT type, points, reason FROM points_records WHERE user_id = ? ORDER BY id DESC LIMIT 1', [userId]);
  check('积分流水记录（type=2 支出）', Number(rec[0].type) === 2 && Number(rec[0].points) === 100, JSON.stringify(rec[0]));

  // 14. 积分不足场景：临时把用户积分调低
  await conn.execute('UPDATE users SET points = 10 WHERE id = ?', [userId]);
  const pointsOrder2 = await api('POST', '/api/mall/order', {
    items: [{ productId: pointsId, quantity: 1 }],
    address: 'x', phone: '13800000000', receiver: 't'
  }, userToken);
  const pointsPay2 = await api('POST', `/api/mall/order/${pointsOrder2.json.data.orderId}/pay`, {}, userToken);
  check('积分不足支付被拒', pointsPay2.status === 400 && pointsPay2.json.message.includes('积分不足'), JSON.stringify(pointsPay2.json));
  const [orderRolled] = await conn.execute('SELECT status FROM orders WHERE id = ?', [pointsOrder2.json.data.orderId]);
  check('支付失败订单保持待付款', Number(orderRolled[0].status) === 0);
  const [userRestored] = await conn.execute('SELECT points FROM users WHERE id = ?', [userId]);
  check('积分不足未误扣（仍为 10）', Number(userRestored[0].points) === 10, `points=${userRestored[0].points}`);
  await conn.execute('UPDATE users SET points = ? WHERE id = ?', [userPointsBefore, userId]);

  // 15. 我的订单列表 + 状态筛选
  const myOrders = await api('GET', '/api/mall/orders?page=1&pageSize=10', null, userToken);
  check('我的订单列表', myOrders.status === 200 && myOrders.json.data.total >= 2 && myOrders.json.data.list[0].items.length > 0);
  const paidOnly = await api('GET', '/api/mall/orders?status=1', null, userToken);
  check('按状态筛选订单', paidOnly.status === 200 && paidOnly.json.data.list.every(o => Number(o.status) === 1));

  // 16. 删除保护：有订单的商品不可删，无订单的可删
  const delProtected = await api('DELETE', `/api/admin/mall/products/${culturalId}`, null, adminToken);
  check('有订单商品禁止删除', delProtected.status === 400, `status=${delProtected.status}`);
  const pTmp = await api('POST', '/api/admin/mall/products', { name: '待删除商品', price: 1, type: 'cultural', stock: 1, status: 1 }, adminToken);
  const delOk = await api('DELETE', `/api/admin/mall/products/${pTmp.json.data.id}`, null, adminToken);
  check('无订单商品可删除', delOk.status === 200);

  console.log(`\n结果: ${passCount} 通过, ${failCount} 失败`);
  await conn.end();
  process.exit(failCount > 0 ? 1 : 0);
})().catch(e => {
  console.error('测试脚本异常:', e);
  process.exit(1);
});
