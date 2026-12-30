/**
 * 商城路由（自营商品，超级管理员后台上架）
 * - mallUserRoutes  (/api/mall)       商品列表/详情、购物车、下单、模拟支付、我的订单
 * - mallAdminRoutes (/api/admin/mall) 商品管理（列表、新增、编辑、上下架、删除）
 *
 * 商品类型 type：
 * - cultural 景区文创：普通购买（price）
 * - points   积分兑换：支付时扣积分（points_price），price 通常为 0
 * - group    拼团门票：展示拼团价 price + 划线价 original_price，购买走普通下单
 *
 * 规则：
 * - 价格、库存、积分全部服务端计算校验，前端值仅作展示
 * - 下单生成 status=0 待付款订单并锁行扣库存；模拟支付将订单置为 status=1
 * - 订单含积分商品时，支付事务内原子扣积分（不足则回滚）
 */
const express = require('express');
const pool = require('../config/db');
const { userAuth, adminAuth } = require('../middleware/auth');

const mallUserRoutes = express.Router();
const mallAdminRoutes = express.Router();

const PRODUCT_TYPES = ['cultural', 'points', 'group'];
const ORDER_STATUS = { PENDING: 0, PAID: 1, SHIPPED: 2, DONE: 3, CANCELLED: 4, REFUNDED: 5 };

/** 业务校验失败（用于事务回滚后返回 400） */
class BusinessError extends Error {}

// ==================== 工具函数 ====================

/**
 * 格式化商品行（DECIMAL 转数字，便于前端直接使用）
 */
const formatProduct = (row) => {
  if (!row) return row;
  return {
    ...row,
    price: Number(row.price),
    original_price: row.original_price === null ? null : Number(row.original_price),
    points_price: row.points_price === null ? null : Number(row.points_price),
    stock: Number(row.stock),
    status: Number(row.status)
  };
};

const isValidType = (type) => PRODUCT_TYPES.includes(type);

/**
 * 校验并规整管理员提交的商品字段，返回 { error } 或 { data }
 */
const validateProductPayload = (body, { requireAll }) => {
  const data = {};

  if (requireAll || body.name !== undefined) {
    const name = String(body.name || '').trim();
    if (!name) return { error: '商品名称不能为空' };
    if (name.length > 100) return { error: '商品名称不能超过 100 字' };
    data.name = name;
  }
  if (requireAll || body.type !== undefined) {
    const type = String(body.type || '').trim();
    if (!isValidType(type)) return { error: '商品类型无效' };
    data.type = type;
  }
  if (requireAll || body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 0) return { error: '价格无效' };
    data.price = price;
  }
  if (body.original_price !== undefined && body.original_price !== null && body.original_price !== '') {
    const op = Number(body.original_price);
    if (!Number.isFinite(op) || op < 0) return { error: '划线价无效' };
    data.original_price = op;
  } else if (requireAll) {
    data.original_price = null;
  }
  if (body.points_price !== undefined && body.points_price !== null && body.points_price !== '') {
    const pp = Number(body.points_price);
    if (!Number.isInteger(pp) || pp < 0) return { error: '积分价无效' };
    data.points_price = pp;
  } else if (requireAll) {
    data.points_price = null;
  }
  if (requireAll || body.stock !== undefined) {
    const stock = Number(body.stock);
    if (!Number.isInteger(stock) || stock < 0) return { error: '库存无效' };
    data.stock = stock;
  }
  if (body.image !== undefined) {
    const image = String(body.image || '').trim();
    if (image.length > 255) return { error: '图片地址过长' };
    data.image = image || null;
  } else if (requireAll) {
    data.image = null;
  }
  if (body.category !== undefined) {
    const category = String(body.category || '').trim();
    if (category.length > 50) return { error: '分类不能超过 50 字' };
    data.category = category || null;
  } else if (requireAll) {
    data.category = null;
  }
  if (body.description !== undefined) {
    const description = String(body.description || '').trim();
    if (description.length > 5000) return { error: '商品描述不能超过 5000 字' };
    data.description = description || null;
  } else if (requireAll) {
    data.description = null;
  }
  if (body.status !== undefined) {
    const status = Number(body.status);
    if (status !== 0 && status !== 1) return { error: '上架状态无效' };
    data.status = status;
  } else if (requireAll) {
    data.status = 1;
  }

  // 积分商品必须配置积分价
  const finalType = data.type;
  if (finalType === 'points') {
    const finalPoints = data.points_price;
    if (finalPoints === null || finalPoints === undefined) return { error: '积分商品必须设置积分价' };
  }
  if (data.type === 'points' && requireAll && data.points_price !== undefined && data.points_price <= 0) {
    return { error: '积分商品积分价必须大于 0' };
  }

  return { data };
};

/**
 * 生成订单号：ORD + 时间戳 + 随机串
 */
const genOrderId = () => 'ORD' + Date.now() + Math.random().toString(36).substr(2, 9);

// ==================== 用户接口：商品 ====================

/**
 * 商品列表 GET /api/mall/products?type=cultural|points|group&page=1&pageSize=10
 */
mallUserRoutes.get('/products', userAuth, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize) || 20, 1), 50);
    const offset = (page - 1) * pageSize;
    const type = String(req.query.type || '').trim();

    let countSql = 'SELECT COUNT(*) AS total FROM products WHERE status = 1';
    let listSql = 'SELECT * FROM products WHERE status = 1';
    const params = [];
    if (type) {
      if (!isValidType(type)) {
        return res.status(400).json({ status: 'error', message: '商品类型无效' });
      }
      countSql += ' AND type = ?';
      listSql += ' AND type = ?';
      params.push(type);
    }

    const [countRows] = await pool.execute(countSql, params);
    const total = countRows[0].total;

    const [rows] = await pool.execute(
      `${listSql} ORDER BY created_at DESC LIMIT ${pageSize} OFFSET ${offset}`,
      params
    );

    res.json({
      status: 'ok',
      data: {
        list: rows.map(formatProduct),
        total,
        page,
        pageSize,
        has_more: offset + rows.length < total
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取商品列表失败', error: error.message });
  }
});

/**
 * 商品详情 GET /api/mall/products/:id
 */
mallUserRoutes.get('/products/:id', userAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const [rows] = await pool.execute(
      'SELECT * FROM products WHERE id = ? AND status = 1',
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ status: 'error', message: '商品不存在或已下架' });
    }
    res.json({ status: 'ok', data: formatProduct(rows[0]) });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取商品详情失败', error: error.message });
  }
});

// ==================== 用户接口：购物车 ====================

/**
 * 购物车列表 GET /api/mall/cart
 */
mallUserRoutes.get('/cart', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const [rows] = await pool.execute(
      `SELECT ci.id, ci.product_id, ci.quantity, ci.created_at,
              p.name, p.price, p.original_price, p.points_price, p.type, p.image, p.stock, p.status AS product_status, p.category
       FROM cart_items ci
       JOIN products p ON ci.product_id = p.id
       WHERE ci.user_id = ?
       ORDER BY ci.created_at DESC`,
      [userId]
    );

    const items = rows.map(r => ({
      id: r.id,
      product_id: r.product_id,
      quantity: Number(r.quantity),
      name: r.name,
      price: Number(r.price),
      original_price: r.original_price === null ? null : Number(r.original_price),
      points_price: r.points_price === null ? null : Number(r.points_price),
      type: r.type,
      image: r.image,
      stock: Number(r.stock),
      product_status: Number(r.product_status),
      category: r.category
    }));

    const totalCount = items.reduce((sum, i) => sum + i.quantity, 0);
    res.json({ status: 'ok', data: { items, totalCount } });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取购物车失败', error: error.message });
  }
});

/**
 * 加入购物车 POST /api/mall/cart  { productId, quantity? }
 */
mallUserRoutes.post('/cart', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const productId = parseInt(req.body.productId);
    const quantity = Math.max(parseInt(req.body.quantity) || 1, 1);

    if (!Number.isInteger(productId)) {
      return res.status(400).json({ status: 'error', message: '商品 ID 无效' });
    }

    const [products] = await pool.execute(
      'SELECT id, name, stock, status FROM products WHERE id = ?',
      [productId]
    );
    if (products.length === 0 || products[0].status !== 1) {
      return res.status(400).json({ status: 'error', message: '商品不存在或已下架' });
    }
    if (products[0].stock < quantity) {
      return res.status(400).json({ status: 'error', message: '商品库存不足' });
    }

    const [existing] = await pool.execute(
      'SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?',
      [userId, productId]
    );

    if (existing.length > 0) {
      const newQty = Math.min(existing[0].quantity + quantity, products[0].stock);
      await pool.execute(
        'UPDATE cart_items SET quantity = ? WHERE id = ?',
        [newQty, existing[0].id]
      );
    } else {
      await pool.execute(
        'INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)',
        [userId, productId, Math.min(quantity, products[0].stock)]
      );
    }

    res.json({ status: 'ok', message: '已加入购物车' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '加入购物车失败', error: error.message });
  }
});

/**
 * 更新购物车数量 PUT /api/mall/cart/:id  { quantity }
 */
mallUserRoutes.put('/cart/:id', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const id = parseInt(req.params.id);
    const quantity = parseInt(req.body.quantity);

    if (!Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ status: 'error', message: '数量无效' });
    }

    const [items] = await pool.execute(
      `SELECT ci.id, p.stock, p.status AS product_status
       FROM cart_items ci JOIN products p ON ci.product_id = p.id
       WHERE ci.id = ? AND ci.user_id = ?`,
      [id, userId]
    );
    if (items.length === 0) {
      return res.status(404).json({ status: 'error', message: '购物车项不存在' });
    }
    if (items[0].product_status !== 1) {
      return res.status(400).json({ status: 'error', message: '商品已下架，请删除后重新选购' });
    }
    if (items[0].stock < quantity) {
      return res.status(400).json({ status: 'error', message: '超出商品库存' });
    }

    await pool.execute('UPDATE cart_items SET quantity = ? WHERE id = ?', [quantity, id]);
    res.json({ status: 'ok', message: '购物车已更新' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新购物车失败', error: error.message });
  }
});

/**
 * 删除购物车项 DELETE /api/mall/cart/:id
 */
mallUserRoutes.delete('/cart/:id', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const id = parseInt(req.params.id);
    const [result] = await pool.execute(
      'DELETE FROM cart_items WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ status: 'error', message: '购物车项不存在' });
    }
    res.json({ status: 'ok', message: '已从购物车删除' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '删除购物车项失败', error: error.message });
  }
});

// ==================== 用户接口：订单 ====================

/**
 * 创建订单 POST /api/mall/order
 * body: { items: [{ productId, quantity }], address, phone, receiver }
 * 事务：锁行校验库存 → 按数据库价格计算总价 → 建订单(待付款)+明细 → 扣库存 → 清对应购物车项
 */
mallUserRoutes.post('/order', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { items, address, phone, receiver } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ status: 'error', message: '请选择要购买的商品' });
    }
    if (items.length > 50) {
      return res.status(400).json({ status: 'error', message: '单笔订单商品种类过多' });
    }
    const addr = String(address || '').trim();
    const tel = String(phone || '').trim();
    const name = String(receiver || '').trim();
    if (!addr || !tel || !name) {
      return res.status(400).json({ status: 'error', message: '请填写完整的收货信息' });
    }
    if (addr.length > 255 || tel.length > 20 || name.length > 50) {
      return res.status(400).json({ status: 'error', message: '收货信息超长' });
    }

    // 规整条目
    const normalized = [];
    for (const item of items) {
      const productId = parseInt(item.productId);
      const quantity = parseInt(item.quantity);
      if (!Number.isInteger(productId) || !Number.isInteger(quantity) || quantity < 1) {
        return res.status(400).json({ status: 'error', message: '商品条目无效' });
      }
      normalized.push({ productId, quantity });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // 锁行读取商品，校验并计算金额
      let totalPrice = 0;
      let pointsUsed = 0;
      const orderItems = [];
      for (const { productId, quantity } of normalized) {
        const [rows] = await connection.execute(
          'SELECT id, name, price, points_price, type, stock, status FROM products WHERE id = ? FOR UPDATE',
          [productId]
        );
        if (rows.length === 0) throw new BusinessError('商品不存在或已下架');
        const p = rows[0];
        if (Number(p.status) !== 1) throw new BusinessError(`商品「${p.name}」已下架`);
        if (Number(p.stock) < quantity) throw new BusinessError(`商品「${p.name}」库存不足`);

        const unitPrice = Number(p.price);
        totalPrice += unitPrice * quantity;
        if (p.type === 'points') {
          if (p.points_price === null) throw new BusinessError(`商品「${p.name}」未配置积分价`);
          pointsUsed += Number(p.points_price) * quantity;
        }
        orderItems.push({ productId, quantity, unitPrice });
      }

      // 创建订单（待付款）
      const orderId = genOrderId();
      await connection.execute(
        'INSERT INTO orders (id, user_id, total_price, points_used, address, phone, receiver) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [orderId, userId, totalPrice, pointsUsed, addr, tel, name]
      );

      // 订单明细 + 扣库存
      for (const item of orderItems) {
        await connection.execute(
          'INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)',
          [orderId, item.productId, item.quantity, item.unitPrice]
        );
        const [upd] = await connection.execute(
          'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?',
          [item.quantity, item.productId, item.quantity]
        );
        if (upd.affectedRows === 0) throw new BusinessError('库存不足，请稍后重试');
      }

      // 清除购物车中对应商品
      for (const item of orderItems) {
        await connection.execute(
          'DELETE FROM cart_items WHERE user_id = ? AND product_id = ?',
          [userId, item.productId]
        );
      }

      await connection.commit();
      res.json({ status: 'ok', data: { orderId, totalPrice, pointsUsed } });
    } catch (err) {
      await connection.rollback();
      if (err instanceof BusinessError) {
        return res.status(400).json({ status: 'error', message: err.message });
      }
      throw err;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({ status: 'error', message: '创建订单失败', error: error.message });
  }
});

/**
 * 模拟支付 POST /api/mall/order/:id/pay
 * 待付款订单 → 已付款；含积分商品时事务内原子扣积分，不足则失败回滚
 */
mallUserRoutes.post('/order/:id/pay', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const orderId = String(req.params.id || '').trim();

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [orders] = await connection.execute(
        'SELECT id, user_id, status, points_used FROM orders WHERE id = ? FOR UPDATE',
        [orderId]
      );
      if (orders.length === 0 || orders[0].user_id !== userId) {
        await connection.rollback();
        return res.status(404).json({ status: 'error', message: '订单不存在' });
      }
      if (Number(orders[0].status) !== ORDER_STATUS.PENDING) {
        await connection.rollback();
        return res.status(400).json({ status: 'error', message: '订单状态不支持支付' });
      }

      const pointsUsed = Number(orders[0].points_used) || 0;

      // 查订单内的支付构成（是否含现金商品）
      const [cashRows] = await connection.execute(
        `SELECT COUNT(*) AS cnt FROM order_items oi
         JOIN products p ON oi.product_id = p.id
         WHERE oi.order_id = ? AND p.type <> 'points'`,
        [orderId]
      );
      const hasCash = cashRows[0].cnt > 0;
      const paymentMethod = pointsUsed > 0 ? (hasCash ? 'mixed' : 'points') : 'simulated';

      // 原子扣积分（不足则失败）
      if (pointsUsed > 0) {
        const [deduct] = await connection.execute(
          'UPDATE users SET points = points - ? WHERE id = ? AND points >= ?',
          [pointsUsed, userId, pointsUsed]
        );
        if (deduct.affectedRows === 0) {
          await connection.rollback();
          return res.status(400).json({ status: 'error', message: '积分不足，无法完成兑换' });
        }
        await connection.execute(
          'INSERT INTO points_records (user_id, points, type, reason, created_at) VALUES (?, ?, 2, ?, NOW())',
          [userId, pointsUsed, `订单${orderId}积分抵扣`]
        );
      }

      // 更新订单为已付款
      await connection.execute(
        'UPDATE orders SET status = ?, payment_method = ? WHERE id = ?',
        [ORDER_STATUS.PAID, paymentMethod, orderId]
      );

      await connection.commit();
      res.json({ status: 'ok', message: '支付成功', data: { orderId, paymentMethod, pointsUsed } });
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  } catch (error) {
    res.status(500).json({ status: 'error', message: '支付失败', error: error.message });
  }
});

/**
 * 我的订单列表 GET /api/mall/orders?status=&page=1&pageSize=10
 */
mallUserRoutes.get('/orders', userAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize) || 10, 1), 50);
    const offset = (page - 1) * pageSize;
    const status = req.query.status;

    let countSql = 'SELECT COUNT(*) AS total FROM orders WHERE user_id = ?';
    let listSql = 'SELECT * FROM orders WHERE user_id = ?';
    const params = [userId];
    if (status !== undefined && status !== '') {
      const s = parseInt(status);
      if (!Number.isInteger(s)) {
        return res.status(400).json({ status: 'error', message: '订单状态无效' });
      }
      countSql += ' AND status = ?';
      listSql += ' AND status = ?';
      params.push(s);
    }

    const [countRows] = await pool.execute(countSql, params);
    const total = countRows[0].total;

    const [orders] = await pool.execute(
      `${listSql} ORDER BY created_at DESC LIMIT ${pageSize} OFFSET ${offset}`,
      params
    );

    // 批量取订单明细
    let itemsByOrder = {};
    if (orders.length > 0) {
      const ids = orders.map(o => o.id);
      const placeholders = ids.map(() => '?').join(',');
      const [items] = await pool.execute(
        `SELECT oi.order_id, oi.product_id, oi.quantity, oi.price,
                p.name, p.image, p.type
         FROM order_items oi
         LEFT JOIN products p ON oi.product_id = p.id
         WHERE oi.order_id IN (${placeholders})`,
        ids
      );
      items.forEach(it => {
        if (!itemsByOrder[it.order_id]) itemsByOrder[it.order_id] = [];
        itemsByOrder[it.order_id].push({
          product_id: it.product_id,
          name: it.name,
          image: it.image,
          type: it.type,
          quantity: Number(it.quantity),
          price: Number(it.price)
        });
      });
    }

    const list = orders.map(o => ({
      ...o,
      total_price: Number(o.total_price),
      points_used: Number(o.points_used),
      status: Number(o.status),
      items: itemsByOrder[o.id] || []
    }));

    res.json({
      status: 'ok',
      data: { list, total, page, pageSize, has_more: offset + orders.length < total }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取订单列表失败', error: error.message });
  }
});

// ==================== 管理端接口：商品管理 ====================

/**
 * 商品管理列表 GET /api/admin/mall/products?keyword=&type=&status=&page=1&pageSize=20
 */
mallAdminRoutes.get('/products', adminAuth, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize) || 20, 1), 100);
    const offset = (page - 1) * pageSize;
    const keyword = String(req.query.keyword || '').trim();
    const type = String(req.query.type || '').trim();
    const status = req.query.status;

    let where = ' WHERE 1=1';
    const params = [];
    if (keyword) {
      where += ' AND name LIKE ?';
      params.push(`%${keyword}%`);
    }
    if (type) {
      if (!isValidType(type)) {
        return res.status(400).json({ status: 'error', message: '商品类型无效' });
      }
      where += ' AND type = ?';
      params.push(type);
    }
    if (status !== undefined && status !== '') {
      const s = parseInt(status);
      if (s !== 0 && s !== 1) {
        return res.status(400).json({ status: 'error', message: '上架状态无效' });
      }
      where += ' AND status = ?';
      params.push(s);
    }

    const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM products${where}`, params);
    const total = countRows[0].total;

    const [rows] = await pool.execute(
      `SELECT * FROM products${where} ORDER BY created_at DESC LIMIT ${pageSize} OFFSET ${offset}`,
      params
    );

    res.json({
      status: 'ok',
      data: {
        list: rows.map(formatProduct),
        total,
        page,
        pageSize,
        has_more: offset + rows.length < total
      }
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '获取商品列表失败', error: error.message });
  }
});

/**
 * 新增商品 POST /api/admin/mall/products
 */
mallAdminRoutes.post('/products', adminAuth, async (req, res) => {
  try {
    const { error, data } = validateProductPayload(req.body || {}, { requireAll: true });
    if (error) return res.status(400).json({ status: 'error', message: error });

    const [result] = await pool.execute(
      `INSERT INTO products (name, description, price, original_price, points_price, type, stock, image, category, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.name, data.description, data.price, data.original_price, data.points_price,
       data.type, data.stock, data.image, data.category, data.status]
    );

    const [rows] = await pool.execute('SELECT * FROM products WHERE id = ?', [result.insertId]);
    res.json({ status: 'ok', message: '商品已创建', data: formatProduct(rows[0]) });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '创建商品失败', error: error.message });
  }
});

/**
 * 编辑商品 PUT /api/admin/mall/products/:id
 */
mallAdminRoutes.put('/products/:id', adminAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { error, data } = validateProductPayload(req.body || {}, { requireAll: true });
    if (error) return res.status(400).json({ status: 'error', message: error });

    const [existing] = await pool.execute('SELECT id FROM products WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ status: 'error', message: '商品不存在' });
    }

    await pool.execute(
      `UPDATE products SET name = ?, description = ?, price = ?, original_price = ?, points_price = ?,
       type = ?, stock = ?, image = ?, category = ?, status = ? WHERE id = ?`,
      [data.name, data.description, data.price, data.original_price, data.points_price,
       data.type, data.stock, data.image, data.category, data.status, id]
    );

    const [rows] = await pool.execute('SELECT * FROM products WHERE id = ?', [id]);
    res.json({ status: 'ok', message: '商品已更新', data: formatProduct(rows[0]) });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新商品失败', error: error.message });
  }
});

/**
 * 上下架 PUT /api/admin/mall/products/:id/status  { status: 0|1 }
 */
mallAdminRoutes.put('/products/:id/status', adminAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const status = Number(req.body.status);
    if (status !== 0 && status !== 1) {
      return res.status(400).json({ status: 'error', message: '上架状态无效' });
    }

    const [result] = await pool.execute(
      'UPDATE products SET status = ? WHERE id = ?',
      [status, id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ status: 'error', message: '商品不存在' });
    }

    const [rows] = await pool.execute('SELECT * FROM products WHERE id = ?', [id]);
    res.json({
      status: 'ok',
      message: status === 1 ? '商品已上架' : '商品已下架',
      data: formatProduct(rows[0])
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '更新上架状态失败', error: error.message });
  }
});

/**
 * 删除商品 DELETE /api/admin/mall/products/:id
 * 已产生订单记录的商品不允许物理删除（保护订单历史），请使用下架
 */
mallAdminRoutes.delete('/products/:id', adminAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);

    const [orderRefs] = await pool.execute(
      'SELECT COUNT(*) AS cnt FROM order_items WHERE product_id = ?',
      [id]
    );
    if (orderRefs[0].cnt > 0) {
      return res.status(400).json({ status: 'error', message: '该商品已有订单记录，不能删除，请使用下架' });
    }

    const [result] = await pool.execute('DELETE FROM products WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ status: 'error', message: '商品不存在' });
    }
    res.json({ status: 'ok', message: '商品已删除' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: '删除商品失败', error: error.message });
  }
});

// ==================== 导出 ====================

module.exports = { mallUserRoutes, mallAdminRoutes };
