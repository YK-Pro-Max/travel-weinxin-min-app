/**
 * 商城模块测试遗留数据清理脚本
 * 用法（项目根目录）:
 *   node backend/scripts/mall-cleanup-test-data.js inspect  # 仅查看
 *   node backend/scripts/mall-cleanup-test-data.js clean    # 备份后删除
 * 清理范围：
 *   1. 名称含「测试」的商品（含其 cart_items / order_items / orders / points_records 关联数据）
 *   2. 测试脚本铸造的临时 user_sessions
 * 删除前先备份到 backend/scripts/backup-mall-test-data-<ts>.json
 * 注意：mysql2 .execute() 预编译不支持数组参数展开，需手动生成占位符
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const MODE = process.argv[2] || 'inspect';
const ph = (n) => Array(n).fill('?').join(',');

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'wecheat',
    port: parseInt(process.env.DB_PORT || '3306')
  });

  // 1. 找出测试商品
  const [prods] = await conn.execute(
    "SELECT id, name, type, price, original_price, points_price, stock, status, category, description, image, created_at FROM products WHERE name LIKE '%测试%'"
  );
  console.log(`=== 测试商品 (${prods.length}) ===`);
  console.table(prods);
  const ids = prods.map(p => p.id);

  let orderRows = [], orderItemRows = [], cartRows = [], pointRows = [];

  if (ids.length) {
    [orderItemRows] = await conn.execute(
      `SELECT * FROM order_items WHERE product_id IN (${ph(ids.length)})`, ids
    );
    const orderIds = [...new Set(orderItemRows.map(o => o.order_id))];
    if (orderIds.length) {
      [orderRows] = await conn.execute(`SELECT * FROM orders WHERE id IN (${ph(orderIds.length)})`, orderIds);
    }
    [cartRows] = await conn.execute(`SELECT * FROM cart_items WHERE product_id IN (${ph(ids.length)})`, ids);
  }

  // 2. 关联的积分流水（线上 points_records 无 order_id 列，订单号嵌在 reason 文本中）
  const orderIds = orderRows.map(o => o.id);
  if (orderIds.length) {
    const reasonClauses = orderIds.map(() => 'reason LIKE CONCAT(\'%\', ?, \'%\')').join(' OR ');
    [pointRows] = await conn.execute(
      `SELECT * FROM points_records WHERE reason LIKE '%测试%' OR ${reasonClauses}`,
      [...orderIds]
    );
  } else {
    [pointRows] = await conn.execute("SELECT * FROM points_records WHERE reason LIKE '%测试%'", []);
  }

  console.log(`=== 关联订单 (${orderRows.length}) ===`);
  console.table(orderRows.map(o => ({ id: o.id, user_id: o.user_id, total: o.total_price, points_used: o.points_used, status: o.status, pay: o.payment_method })));
  console.log(`=== 关联 order_items (${orderItemRows.length}) ===`);
  console.table(orderItemRows);
  console.log(`=== 关联 cart_items (${cartRows.length}) ===`);
  console.table(cartRows);
  console.log(`=== 关联积分流水 (${pointRows.length}) ===`);
  console.table(pointRows.map(p => ({ id: p.id, user_id: p.user_id, type: p.type, points: p.points, reason: p.reason })));

  // 3. 测试脚本铸造的临时会话（有效期恰好 2 小时；真实登录会话为 24 小时+，需排除）
  const [sessions] = await conn.execute(
    "SELECT id, user_id, expires_at, created_at, TIMESTAMPDIFF(SECOND, created_at, expires_at)/3600 AS valid_hours FROM user_sessions WHERE expires_at > NOW() AND TIMESTAMPDIFF(SECOND, created_at, expires_at) BETWEEN 7195 AND 7205"
  );
  console.log(`=== 测试脚本会话(2h 有效期) (${sessions.length}) ===`);
  console.table(sessions);

  // 4. 相关用户当前积分
  const userIds = [...new Set([
    ...orderRows.map(o => o.user_id),
    ...pointRows.map(p => p.user_id),
    ...sessions.map(s => s.user_id)
  ])];
  let userRows = [];
  if (userIds.length) {
    [userRows] = await conn.execute(`SELECT id, username, points FROM users WHERE id IN (${ph(userIds.length)})`, userIds);
  }
  console.log(`=== 相关用户积分 ===`);
  console.table(userRows);

  if (MODE !== 'clean') {
    console.log('\n[inspect 模式] 未做任何修改。执行 clean 以备份并删除。');
    await conn.end();
    return;
  }

  // ====== 备份 ======
  const backup = {
    created_at: new Date().toISOString(),
    products: prods,
    orders: orderRows,
    order_items: orderItemRows,
    cart_items: cartRows,
    points_records: pointRows,
    user_sessions: sessions
  };
  const backupPath = path.join(__dirname, `backup-mall-test-data-${Date.now()}.json`);
  fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2));
  console.log(`\n备份已保存: ${backupPath}`);

  // ====== 删除（顺序：子表 → 父表） ======
  await conn.beginTransaction();
  try {
    if (ids.length) {
      const [r1] = await conn.execute(`DELETE FROM cart_items WHERE product_id IN (${ph(ids.length)})`, ids);
      console.log(`删除 cart_items: ${r1.affectedRows}`);
    }
    if (orderIds.length) {
      const reasonClauses = orderIds.map(() => 'reason LIKE CONCAT(\'%\', ?, \'%\')').join(' OR ');
      const [r2] = await conn.execute(`DELETE FROM points_records WHERE ${reasonClauses}`, orderIds);
      console.log(`删除 points_records(按订单): ${r2.affectedRows}`);
      const [r3] = await conn.execute(`DELETE FROM order_items WHERE order_id IN (${ph(orderIds.length)})`, orderIds);
      console.log(`删除 order_items: ${r3.affectedRows}`);
      const [r4] = await conn.execute(`DELETE FROM orders WHERE id IN (${ph(orderIds.length)})`, orderIds);
      console.log(`删除 orders: ${r4.affectedRows}`);
    }
    if (pointRows.length) {
      const pointIds = pointRows.map(p => p.id);
      const [r5] = await conn.execute(`DELETE FROM points_records WHERE id IN (${ph(pointIds.length)})`, pointIds);
      console.log(`删除 points_records(测试描述): ${r5.affectedRows}`);
    }
    if (ids.length) {
      const [r6] = await conn.execute(`DELETE FROM products WHERE id IN (${ph(ids.length)})`, ids);
      console.log(`删除 products: ${r6.affectedRows}`);
    }
    if (sessions.length) {
      const sessIds = sessions.map(s => s.id);
      const [r7] = await conn.execute(`DELETE FROM user_sessions WHERE id IN (${ph(sessIds.length)})`, sessIds);
      console.log(`删除 user_sessions: ${r7.affectedRows}`);
    }
    await conn.commit();
    console.log('\n✅ 清理完成（事务已提交）');
  } catch (e) {
    await conn.rollback();
    console.error('❌ 清理失败，已回滚:', e.message);
    process.exitCode = 1;
  }
  await conn.end();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
