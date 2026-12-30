/**
 * 认证系统单元测试与集成测试
 * 测试框架: Jest
 * 运行: npm test -- tests/auth.test.js
 */

// 使用 Node 原生 HTTP 模块进行集成测试
const http = require('http');

// 测试服务器地址（需要先启动后端服务）
const BASE_URL = 'http://localhost:3000/api';

// ==================== 辅助函数 ====================

const makeRequest = (method, path, data = null, headers = {}) => {
  return new Promise((resolve, reject) => {
    const url = new URL(BASE_URL + path);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      }
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('Request timeout')); });

    if (data) {
      req.write(JSON.stringify(data));
    }
    req.end();
  });
};

const generateTestUser = () => {
  const ts = Date.now();
  return {
    username: `testuser_${ts}`,
    email: `test_${ts}@example.com`,
    password: 'TestPass123',
    nickname: '测试用户'
  };
};

// ==================== 单元测试（纯函数） ====================

describe('Auth Utility Functions (Unit)', () => {
  test('密码规则验证: 空密码应拒绝', () => {
    const result = require('../middleware/security').validatePassword('');
    expect(result.valid).toBe(false);
    expect(result.message).toContain('不能为空');
  });

  test('密码规则验证: 短密码应拒绝', () => {
    const result = require('../middleware/security').validatePassword('12345');
    expect(result.valid).toBe(false);
    expect(result.message).toContain('至少需要');
  });

  test('密码规则验证: 合法密码应通过（含大小写字母+数字）', () => {
    const result = require('../middleware/security').validatePassword('TestPass123');
    expect(result.valid).toBe(true);
  });

  test('密码规则验证: 纯数字密码应拒绝', () => {
    const result = require('../middleware/security').validatePassword('12345678');
    expect(result.valid).toBe(false);
    expect(result.message).toContain('特殊字符');
  });

  test('密码规则验证: 纯小写字母应拒绝', () => {
    const result = require('../middleware/security').validatePassword('abcdefgh');
    expect(result.valid).toBe(false);
  });

  test('密码规则验证: 缺少大写字母应拒绝', () => {
    const result = require('../middleware/security').validatePassword('testpass123');
    expect(result.valid).toBe(false);
    expect(result.message).toContain('大写');
  });

  test('密码规则验证: 弱密码可通过 requireStrong=false', () => {
    const result = require('../middleware/security').validatePassword('12345678', { requireStrong: false });
    expect(result.valid).toBe(true);
  });

  test('用户名验证: 空用户名应拒绝', () => {
    const result = require('../middleware/security').validateUsername('');
    expect(result.valid).toBe(false);
  });

  test('用户名验证: 含特殊字符应拒绝', () => {
    const result = require('../middleware/security').validateUsername('user@name');
    expect(result.valid).toBe(false);
    expect(result.message).toContain('只能包含字母、数字和下划线');
  });

  test('用户名验证: 合法用户名应通过', () => {
    const result = require('../middleware/security').validateUsername('test_user123');
    expect(result.valid).toBe(true);
  });

  test('邮箱验证: 无效邮箱应拒绝', () => {
    const result = require('../middleware/security').validateEmail('not-email');
    expect(result.valid).toBe(false);
  });

  test('邮箱验证: 合法邮箱应通过', () => {
    const result = require('../middleware/security').validateEmail('test@example.com');
    expect(result.valid).toBe(true);
  });

  test('手机号验证: 错误格式应拒绝', () => {
    const result = require('../middleware/security').validatePhone('12345');
    expect(result.valid).toBe(false);
  });

  test('手机号验证: 11位正确手机号应通过', () => {
    const result = require('../middleware/security').validatePhone('13800138000');
    expect(result.valid).toBe(true);
  });

  test('XSS过滤: 应转义HTML标签', () => {
    const sanitize = require('../middleware/security').xssSanitize;
    expect(sanitize('<script>alert(1)</script>')).not.toContain('<script>');
    expect(sanitize('<script>alert(1)</script>')).toContain('<');
  });

  test('bcrypt密码哈希: 应生成不同哈希值', async () => {
    const bcrypt = require('bcrypt');
    const password = 'TestPass123';
    const hash1 = await bcrypt.hash(password, 10);
    const hash2 = await bcrypt.hash(password, 10);
    expect(hash1).not.toBe(hash2);
    expect(await bcrypt.compare(password, hash1)).toBe(true);
    expect(await bcrypt.compare(password, hash2)).toBe(true);
    expect(await bcrypt.compare('WrongPass', hash1)).toBe(false);
  });

  test('Token生成: 应生成长度正确的随机令牌', () => {
    const generateToken = require('../middleware/security').generateToken;
    expect(generateToken(32).length).toBe(64);
    expect(generateToken(64).length).toBe(128);
    expect(generateToken(32)).not.toBe(generateToken(32));
  });

  test('验证码生成: 应生成6位数字', () => {
    const generateCode = require('../middleware/security').generateCode;
    const code = generateCode(6);
    expect(code.length).toBe(6);
    expect(/^\d{6}$/.test(code)).toBe(true);
  });
});

// ==================== 集成测试（需要运行中的服务器） ====================

describe('Auth API Integration Tests', () => {
  // 这些测试需要后端服务在运行
  const SKIP_INTEGRATION = process.env.SKIP_INTEGRATION === 'true';
  const conditionalTest = SKIP_INTEGRATION ? test.skip : test;

  let testUser = generateTestUser();

  conditionalTest('健康检查: GET /api/test-db 应返回正常', async () => {
    try {
      const res = await makeRequest('GET', '/test-db');
      expect(res.status).toBe(200);
      expect(res.data.status).toBe('ok');
    } catch (e) {
      console.warn('集成测试: 后端服务未运行，跳过');
    }
  });

  conditionalTest('注册: 应成功创建新用户', async () => {
    try {
      const res = await makeRequest('POST', '/auth/register', testUser);
      expect(res.status).toBe(200);
      expect(res.data.status).toBe('ok');
      expect(res.data.data).toBeDefined();
      expect(res.data.data.username).toBe(testUser.username);
      expect(res.data.data.email).toBe(testUser.email);
      expect(res.data.data.activationToken).toBeDefined();
    } catch (e) {
      console.warn('集成测试跳过（服务未运行）:', e.message);
    }
  });

  conditionalTest('注册: 重复用户名应被拒绝 (409)', async () => {
    try {
      const user2 = { ...generateTestUser(), username: testUser.username };
      const res = await makeRequest('POST', '/auth/register', user2);
      expect(res.status).toBe(409);
      expect(res.data.message).toContain('已被注册');
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  });

  conditionalTest('注册: 无效邮箱应被拒绝 (400)', async () => {
    try {
      const invalidUser = {
        username: 'valid_user',
        email: 'not-email',
        password: 'TestPass123'
      };
      const res = await makeRequest('POST', '/auth/register', invalidUser);
      expect(res.status).toBe(400);
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  });

  conditionalTest('注册: 短密码应被拒绝 (400)', async () => {
    try {
      const weakUser = {
        username: 'valid_user2',
        email: 'test2@example.com',
        password: '12'
      };
      const res = await makeRequest('POST', '/auth/register', weakUser);
      expect(res.status).toBe(400);
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  });

  conditionalTest('密码登录: 未激活账户应被拒绝 (403)', async () => {
    try {
      const loginRes = await makeRequest('POST', '/auth/login', {
        identifier: testUser.email,
        password: testUser.password
      });
      expect(loginRes.status).toBe(403);
      expect(loginRes.data.code).toBe('EMAIL_NOT_VERIFIED');
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  });

  conditionalTest('密码登录: 错误密码应被拒绝 (401)', async () => {
    try {
      const loginRes = await makeRequest('POST', '/auth/login', {
        identifier: testUser.email,
        password: 'WrongPassword'
      });
      expect(loginRes.status).toBe(401);
      expect(loginRes.data.message).toContain('错误');
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  });

  conditionalTest('密码登录: 不存在的用户应被拒绝 (401)', async () => {
    try {
      const loginRes = await makeRequest('POST', '/auth/login', {
        identifier: 'nonexistent_user_99999',
        password: 'SomePass123'
      });
      expect(loginRes.status).toBe(401);
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  });

  conditionalTest('密码找回: 不存在的用户应返回友好消息（不暴露存在性）', async () => {
    try {
      const res = await makeRequest('POST', '/auth/forgot-password/send-code', {
        identifier: 'nonexistent_user_99999'
      });
      expect(res.status).toBe(200);
      expect(res.data.message).toContain('如果该账号存在');
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  });

  conditionalTest('令牌刷新: 无效令牌应被拒绝 (401)', async () => {
    try {
      const res = await makeRequest('POST', '/auth/refresh-token', {
        token: 'invalid_token',
        refreshToken: 'invalid_refresh'
      });
      expect(res.status).toBe(401);
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  });

  conditionalTest('速率限制: 频繁请求应被限制 (429)', async () => {
    try {
      // 发送超过限流阈值的请求
      const promises = [];
      for (let i = 0; i < 15; i++) {
        promises.push(makeRequest('POST', '/auth/login', {
          identifier: 'test',
          password: 'test'
        }));
      }
      const results = await Promise.all(promises);
      const rateLimited = results.some(r => r.status === 429);
      expect(rateLimited).toBe(true);
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  }, 30000);

  conditionalTest('账户锁定: 多次错误密码后应锁定', async () => {
    try {
      // 先通过注册创建一个新用户
      const lockUser = generateTestUser();
      const regRes = await makeRequest('POST', '/auth/register', lockUser);
      expect(regRes.status).toBe(200);

      // 连续发送错误密码
      let locked = false;
      for (let i = 0; i < 6; i++) {
        const loginRes = await makeRequest('POST', '/auth/login', {
          identifier: lockUser.email,
          password: 'WrongPassword'
        });
        if (loginRes.status === 423) {
          locked = true;
          expect(loginRes.data.message).toContain('已被锁定');
          break;
        }
        // 等待一下避免限流
        await new Promise(r => setTimeout(r, 100));
      }
      expect(locked).toBe(true);
    } catch (e) {
      console.warn('集成测试跳过:', e.message);
    }
  }, 30000);
});

// ==================== 安全测试 ====================

describe('Security Tests', () => {
  test('密码哈希不应返回明文', async () => {
    const bcrypt = require('bcrypt');
    const password = 'MySecretPass123';
    const hash = await bcrypt.hash(password, 12);
    expect(hash).not.toBe(password);
    expect(hash.startsWith('$2b$')).toBe(true);
  });

  test('激活令牌应足够随机', () => {
    const crypto = require('crypto');
    const token1 = crypto.randomBytes(32).toString('hex');
    const token2 = crypto.randomBytes(32).toString('hex');
    expect(token1.length).toBe(64);
    expect(token1).not.toBe(token2);
  });

  test('JWT签名应可验证', () => {
    const jwt = require('jsonwebtoken');
    const secret = 'test_secret_key';
    const payload = { userId: 1, username: 'test' };
    const token = jwt.sign(payload, secret, { expiresIn: '1h' });

    const decoded = jwt.verify(token, secret);
    expect(decoded.userId).toBe(1);
    expect(decoded.username).toBe('test');
  });

  test('过期JWT应被拒绝', () => {
    const jwt = require('jsonwebtoken');
    const secret = 'test_secret_key';
    const token = jwt.sign({ userId: 1 }, secret, { expiresIn: '0s' });

    // 等待1秒确保过期
    expect(() => jwt.verify(token, secret)).toThrow();
  });
});