/**
 * 商城起始商品上架脚本（通过管理端 API 真实上架）
 * 用法（项目根目录）: node backend/scripts/seed-mall-products.js
 * 已存在同名商品时自动跳过，可重复执行
 */
const http = require('http');

const PRODUCTS = [
  // 景区文创（普通购买）
  { name: '西湖十景纸质书签套装', description: '西湖十景烫金书签一套十枚，配国风礼盒，自用送礼皆宜', price: 19.9, original_price: 29.9, type: 'cultural', stock: 200, category: '文创' },
  { name: '黄山迎客松冰箱贴', description: '3D 立体树脂冰箱贴，迎客松经典造型，旅行纪念首选', price: 25, original_price: 35, type: 'cultural', stock: 150, category: '文创' },
  { name: '鼓浪屿钢琴岛帆布袋', description: '加厚帆布单肩袋，钢琴岛手绘插画印花，环保耐用', price: 39.9, type: 'cultural', stock: 100, category: '文创' },
  { name: '外滩建筑剪影明信片', description: '外滩万国建筑群剪影明信片一套八张，附手写祝福代寄服务', price: 15, original_price: 20, type: 'cultural', stock: 300, category: '文创' },
  // 积分兑换
  { name: '旅行护照笔记本', description: '定制「访山河」旅行护照笔记本，可盖章打卡记录旅途足迹', price: 0, points_price: 200, type: 'points', stock: 50, category: '兑换' },
  { name: '景区门票 9 折优惠券', description: '全平台景区门票通用 9 折券，下单自动抵扣，有效期 30 天', price: 0, points_price: 100, type: 'points', stock: 999, category: '兑换' },
  { name: '国风文创贴纸包', description: '名山大川国风和纸贴纸 60 枚装，手账装饰必备', price: 0, points_price: 150, type: 'points', stock: 80, category: '兑换' },
  // 拼团门票
  { name: '西湖游船双人拼团购票', description: '西湖画舫游船双人票，环湖 40 分钟，含三潭印月登岛', price: 45, original_price: 80, type: 'group', stock: 60, category: '门票' },
  { name: '黄山风景区拼团门票', description: '黄山风景区成人票拼团价，含环保车，周末节假日通用', price: 99, original_price: 190, type: 'group', stock: 40, category: '门票' },
  { name: '鼓浪屿轮渡+日光岩联票', description: '鼓浪屿往返轮渡 + 日光岩 + 菽庄花园联票，扫码入园', price: 50, original_price: 90, type: 'group', stock: 80, category: '门票' }
];

function call(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: 'localhost', port: 3000, path, method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, res => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(b); } catch (e) { /* ignore */ }
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const login = await call('POST', '/api/admin/login', { username: 'admin', password: 'admin123' });
  if (login.status !== 200 || !login.json || login.json.status !== 'ok') {
    console.error('管理员登录失败:', login.status, login.json && login.json.message);
    process.exit(1);
  }
  const adminToken = login.json.data.token;

  // 已有商品列表（用于跳过同名）
  const existing = await call('GET', '/api/admin/mall/products?page=1&pageSize=100', null, adminToken);
  const existingNames = new Set(
    (existing.json && existing.json.data && existing.json.data.items || []).map(p => p.name)
  );

  let created = 0, skipped = 0, failed = 0;
  for (const p of PRODUCTS) {
    if (existingNames.has(p.name)) {
      console.log(`跳过(已存在): ${p.name}`);
      skipped++;
      continue;
    }
    const r = await call('POST', '/api/admin/mall/products', { ...p, status: 1 }, adminToken);
    if (r.status === 200 && r.json.status === 'ok') {
      console.log(`✓ 上架: ${p.name} [${p.type}] ¥${p.price}${p.points_price ? '/' + p.points_price + '积分' : ''}`);
      created++;
    } else {
      console.error(`✗ 失败: ${p.name} ->`, r.status, r.json && r.json.message);
      failed++;
    }
  }
  console.log(`\n完成: 新上架 ${created}，跳过 ${skipped}，失败 ${failed}`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
