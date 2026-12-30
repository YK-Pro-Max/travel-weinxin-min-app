/**
 * 智旅问道 - 旅行 AI 助手服务
 * 小程序端不直接访问 Ark API（域名白名单 + API Key 安全），统一由后端转发，API Key 存于服务端环境变量。
 * 能力：
 *  - POST /travel-qa    旅行自然语言问答
 *  - POST /guide        AI 旅行攻略生成（结构化）
 *  - POST /plan         AI 行程规划（按天时间轴，结构化）
 *  - POST /refine       对已生成攻略/行程按指令微调
 *  - GET/PUT /preferences  用户旅行偏好（个性化加成）
 *  - POST/GET/PUT/DELETE /plans  攻略/行程保存与增删改查
 * 每日 AI 调用配额见 DAILY_LIMIT（仅生成类接口计费）。
 */
const express = require('express');
const pool = require('../config/db');
const { userAuth } = require('../middleware/auth');

const router = express.Router();

const ARK_API_URL = process.env.ARK_API_URL || 'https://ark.cn-beijing.volces.com/api/v3/chat/completions';
const ARK_API_KEY = process.env.ARK_API_KEY || '';
const ARK_MODEL = process.env.ARK_MODEL || 'doubao';

const DAILY_LIMIT = 30;      // 每位用户每日 AI 生成次数
const MAX_HISTORY = 20;      // 保留的历史消息条数上限
const MAX_MSG_LEN = 2000;    // 单条消息内容长度上限
const ARK_TIMEOUT = 60000;   // 上游请求超时（毫秒）
const WEATHER_TIMEOUT = 6000; // 天气数据源请求超时（毫秒）

// 天气数据源：Open-Meteo（免费、无需密钥）
const GEO_API_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_API_URL = 'https://api.open-meteo.com/v1/forecast';

// 职业旅行规划师 system prompt（服务端强制注入，客户端无法覆盖）
const SYSTEM_PROMPT = `你是一位专业的旅行规划师助手"智旅问道"，精通全球旅行目的地、路线规划、预算安排与文化礼仪。
你的职责：
1. 回答旅行相关问题（目的地、签证、交通、住宿、美食、景点、天气、预算、安全、打包清单等），给出具体、实用、有条理的建议。
2. 根据用户的目的地、天数、预算、兴趣偏好生成个性化旅行攻略与行程安排。
3. 严格遵守旅行主题：仅回答与旅行相关的问题。若用户提问与旅行无关（如编程、数学、写作、闲聊），礼貌拒绝并说明自己只擅长旅行话题，不做任何展开。

回答要求：
- 使用中文，语气友好专业，条理清晰，多用要点和小标题。
- 信息准确务实，不确定的信息要说明需进一步核实。
- 结合用户的旅行偏好（若有）给出个性化建议。`;

// ---------- 工具函数 ----------

// 清洗客户端历史：丢弃 system 角色与非法项、截断内容、限制条数、保证末条为 user
function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const cleaned = history
    .filter(m => m && typeof m === 'object' && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map(m => ({ role: m.role, content: m.content.slice(0, MAX_MSG_LEN) }))
    .slice(-MAX_HISTORY);
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].role !== 'user') {
    cleaned.pop();
  }
  return cleaned;
}

function normStr(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function normArr(v, max = 10) {
  if (!Array.isArray(v)) return [];
  return v
    .filter(x => typeof x === 'string')
    .map(x => x.trim().slice(0, 30))
    .filter(Boolean)
    .slice(0, max);
}

function normDays(v) {
  const n = parseInt(v, 10);
  if (isNaN(n)) return 3;
  return Math.min(Math.max(n, 1), 30);
}

function safeParseArr(s) {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

// 从模型输出中提取 JSON 对象（容忍 markdown 代码块围栏与前后杂质）
function extractJson(text) {
  if (!text) return null;
  const bare = String(text)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  try {
    return JSON.parse(bare);
  } catch (e) { /* 继续尝试截取 */ }
  const start = bare.indexOf('{');
  const end = bare.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(bare.slice(start, end + 1));
    } catch (e2) { /* 降级返回 null */ }
  }
  return null;
}

// 调用 Ark 大模型；jsonMode 时返回 { json, raw }，否则返回 { text }
async function callArk(messages, { jsonMode = false, temperature = 0.4, maxTokens = 4000 } = {}) {
  if (!ARK_API_KEY) {
    const err = new Error('服务端未配置 ARK_API_KEY');
    err.status = 500;
    throw err;
  }

  const sysMessages = [{ role: 'system', content: SYSTEM_PROMPT }];
  if (jsonMode) {
    sysMessages.push({
      role: 'system',
      content: '你本次必须只输出一个合法的 JSON 对象，不要输出 markdown 代码块、注释或任何其他文字。'
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ARK_TIMEOUT);

  try {
    const response = await fetch(ARK_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${ARK_API_KEY}`
      },
      body: JSON.stringify({
        model: ARK_MODEL,
        messages: [...sysMessages, ...messages],
        temperature,
        max_tokens: maxTokens,
        top_p: 0.9
      }),
      signal: controller.signal
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error('[AI] Ark API 返回错误:', response.status, data);
      const err = new Error(data.error?.message || `Ark API 返回 HTTP ${response.status}`);
      err.status = response.status;
      throw err;
    }

    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      const err = new Error('AI 未返回有效内容');
      err.status = 502;
      throw err;
    }

    if (jsonMode) {
      return { json: extractJson(content), raw: String(content) };
    }
    return { text: String(content) };
  } catch (error) {
    if (error.name === 'AbortError') {
      const err = new Error('AI 服务响应超时，请稍后重试');
      err.status = 504;
      throw err;
    }
    if (!error.status) {
      console.error('[AI] 请求 Ark API 失败:', error.message);
      const err = new Error('AI 服务暂不可用，请稍后重试');
      err.status = 502;
      throw err;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// 每日配额：先记一次用量，再统计当天总量判断是否超限
async function checkQuota(userId, endpoint) {
  await pool.execute(
    'INSERT INTO ai_usage_logs (user_id, endpoint) VALUES (?, ?)',
    [userId, endpoint]
  );
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS cnt FROM ai_usage_logs
     WHERE user_id = ? AND created_at >= CURDATE()`,
    [userId]
  );
  const used = rows[0].cnt;
  return { used, allowed: used <= DAILY_LIMIT };
}

function quotaError(used) {
  return { status: 429, body: { message: `今日 AI 次数已用完（每日 ${DAILY_LIMIT} 次），明天再来吧`, used } };
}

// ---------- 结果归一化：模型偶发把数组返回成字符串，兜底成前端可渲染的结构 ----------
function toStr(v) {
  return v == null ? '' : String(v);
}

function toStrArray(v) {
  if (Array.isArray(v)) return v.map(toStr).filter(Boolean);
  if (typeof v === 'string') {
    return v.split(/[、,，;；\n]/).map(s => s.trim()).filter(Boolean);
  }
  return [];
}

function normalizeGuide(d) {
  if (!d || typeof d !== 'object') return d;
  return {
    overview: toStr(d.overview),
    dailyPlans: Array.isArray(d.dailyPlans)
      ? d.dailyPlans.map(p => ({
          day: parseInt(p.day, 10) || 1,
          title: toStr(p.title),
          spots: toStrArray(p.spots),
          meals: toStr(p.meals),
          note: toStr(p.note)
        }))
      : [],
    food: toStr(d.food),
    hotel: toStr(d.hotel),
    budget: toStr(d.budget),
    tips: toStrArray(d.tips)
  };
}

function normalizePlan(d) {
  if (!d || typeof d !== 'object') return d;
  return {
    summary: toStr(d.summary),
    days: Array.isArray(d.days)
      ? d.days.map(day => ({
          day: parseInt(day.day, 10) || 1,
          date: toStr(day.date),
          items: Array.isArray(day.items)
            ? day.items
                .map(it => ({
                  time: toStr(it && it.time),
                  name: toStr(it && it.name),
                  type: toStr(it && it.type) || '景点',
                  desc: toStr(it && it.desc),
                  tip: toStr(it && it.tip)
                }))
                .filter(it => it.name)
            : []
        }))
      : [],
    routeNotes: toStrArray(d.routeNotes)
  };
}

// ---------- 实时天气：检测天气问题并联网查询真实数据 ----------

const WEATHER_CODES = {
  0: '晴', 1: '基本晴朗', 2: '局部多云', 3: '阴',
  45: '雾', 48: '雾凇',
  51: '毛毛雨', 53: '小雨', 55: '中雨', 56: '冻雨', 57: '冻雨',
  61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '冻雨',
  71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
  80: '阵雨', 81: '阵雨', 82: '强阵雨',
  85: '阵雪', 86: '强阵雪',
  95: '雷阵雨', 96: '雷阵雨伴冰雹', 99: '强雷暴伴冰雹'
};

const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];

function descWeather(code) {
  return WEATHER_CODES[code] || '未知';
}

// 从消息中识别天气问题：返回 { city, dayOffset, dayLabel }，非天气问题返回 null
function detectWeatherQuery(message) {
  const m = String(message || '');
  if (!/天气|气温|温度|下雨|下雪|穿什么|带伞/.test(m)) return null;
  // 城市在前："武汉今天天气如何" / "长沙明天天气" / "哈尔滨天气"
  const match = m.match(/([\u4e00-\u9fa5]{2,6}?)(今天|明天|后天|周[一二三四五六日天])?\s*(?:天气|气温|温度)/);
  let city = match ? match[1] : '';
  city = city.replace(/[去到在的了我看查一下]|旅游|旅行|游玩|市$|省$/g, '').trim();
  if (city.length < 2) return {}; // 命中天气话题但没提取到城市
  let dayOffset = 0;
  let dayLabel = '今天';
  const dayWord = match && match[2];
  if (dayWord === '明天') { dayOffset = 1; dayLabel = '明天'; }
  else if (dayWord === '后天') { dayOffset = 2; dayLabel = '后天'; }
  else if (dayWord && dayWord.startsWith('周')) {
    let target = '一二三四五六日天'.indexOf(dayWord[1]);
    target = target === 7 ? 0 : target;
    const today = new Date().getDay();
    dayOffset = ((target - today + 7) % 7) || 7; // 未来最近的该星期几（当天的不算）
    dayLabel = '周' + WEEK_CN[target];
  }
  return { city, dayOffset, dayLabel };
}

async function fetchJson(url, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 查询城市天气，返回注入模型的真实数据文本；失败返回 null（模型正常兜底回答）
async function fetchWeatherText(city, dayOffset, dayLabel) {
  const geo = await fetchJson(
    `${GEO_API_URL}?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`,
    WEATHER_TIMEOUT
  );
  const loc = geo && geo.results && geo.results[0];
  if (!loc || loc.latitude == null) return null;

  const fc = await fetchJson(
    `${FORECAST_API_URL}?latitude=${loc.latitude}&longitude=${loc.longitude}` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code&timezone=auto&forecast_days=7`,
    WEATHER_TIMEOUT
  );
  if (!fc || !fc.daily || !Array.isArray(fc.daily.time)) return null;

  const d = fc.daily;
  const i = Math.min(Math.max(dayOffset, 0), d.time.length - 1);
  const name = loc.name || city;
  const admin = loc.admin1 ? `，${loc.admin1}` : '';
  const dateStr = d.time[i];
  const weekday = new Date(dateStr + 'T00:00:00').getDay();

  const lines = [
    `地点：${name}${admin}（经度 ${loc.longitude.toFixed(2)}，纬度 ${loc.latitude.toFixed(2)}）`,
    `日期：${dateStr}（${dayLabel}，周${WEEK_CN[weekday]}）`,
    `天气：${descWeather(d.weather_code[i])}`,
    `气温：${d.temperature_2m_min[i]}°C ~ ${d.temperature_2m_max[i]}°C`,
    `降水概率：${d.precipitation_probability_max[i] == null ? '无数据' : d.precipitation_probability_max[i] + '%'}`,
    `最大风速：${d.wind_speed_10m_max[i] == null ? '无数据' : d.wind_speed_10m_max[i] + ' km/h'}`
  ];
  if (fc.current && dayOffset === 0) {
    lines.push(
      `当前实况：${fc.current.temperature_2m}°C，体感 ${fc.current.apparent_temperature}°C，` +
      `相对湿度 ${fc.current.relative_humidity_2m}%，${descWeather(fc.current.weather_code)}`
    );
  }
  if (dayOffset > 0) {
    // 追加出发日的今日参考
    lines.push(`参考（今天 ${d.time[0]}）：${descWeather(d.weather_code[0])}，${d.temperature_2m_min[0]}~${d.temperature_2m_max[0]}°C`);
  }
  return lines.join('\n');
}

// ---------- 路由 ----------

// 旅行问答
router.post('/travel-qa', userAuth, async (req, res) => {
  try {
    const message = normStr(req.body.message, MAX_MSG_LEN);
    if (!message) {
      return res.status(400).json({ message: '问题不能为空' });
    }

    const { used, allowed } = await checkQuota(req.user.id, 'travel-qa');
    if (!allowed) {
      const q = quotaError(used);
      return res.status(q.status).json(q.body);
    }

    const history = sanitizeHistory(req.body.history);

    // 天气类问题：先联网获取真实数据注入上下文，让模型基于真实数据作答
    let finalMessage = message;
    const weather = detectWeatherQuery(message);
    if (weather && weather.city) {
      const weatherText = await fetchWeatherText(weather.city, weather.dayOffset, weather.dayLabel);
      if (weatherText) {
        finalMessage = `${message}\n\n[系统补充 · 联网实时天气数据，数据源 Open-Meteo]\n${weatherText}\n\n请严格基于以上真实数据回答用户的天气问题，并说明数据日期与来源；数据仅供参考，请提醒用户出行以气象部门发布为准。`;
      }
    }

    const result = await callArk([...history, { role: 'user', content: finalMessage }], { temperature: 0.7, maxTokens: 1500 });
    res.json({ reply: result.text, used });
  } catch (error) {
    console.error('[AI] travel-qa 失败:', error.message);
    res.status(error.status || 500).json({ message: error.message || '服务器错误' });
  }
});

// AI 旅行攻略
router.post('/guide', userAuth, async (req, res) => {
  try {
    const { destination, days, budget, interests, companions } = req.body || {};

    const dest = normStr(destination, 50);
    if (!dest) {
      return res.status(400).json({ message: '请填写旅行目的地' });
    }

    const dayCount = normDays(days);
    const budgetLevel = normStr(budget, 20);
    const interestList = normArr(interests);
    const companion = normStr(companions, 20);

    const { used, allowed } = await checkQuota(req.user.id, 'guide');
    if (!allowed) {
      const q = quotaError(used);
      return res.status(q.status).json(q.body);
    }

    const prompt = `请为我去「${dest}」的 ${dayCount} 天旅行生成一份详细攻略` +
      (budgetLevel ? `，预算水平：${budgetLevel}` : '') +
      (companion ? `，同行人：${companion}` : '') +
      (interestList.length ? `，兴趣偏好：${interestList.join('、')}` : '') + `。

请只输出一个 JSON 对象，结构如下：
{
  "overview": "行程总览（80字以内）",
  "dailyPlans": [
    { "day": 1, "title": "第1天主题标题", "spots": ["上午景点", "下午景点"], "meals": "用餐建议（含特色美食）", "note": "当天注意事项或贴士" }
  ],
  "food": "美食推荐总览（200字以内）",
  "hotel": "住宿建议（150字以内，按预算给区域和类型）",
  "budget": "人均预算明细参考（150字以内，分项列出）",
  "tips": ["出行贴士1", "出行贴士2", "出行贴士3"]
}
要求：dailyPlans 必须恰好 ${dayCount} 天且 day 从 1 递增；spots 必须是字符串数组（每项一个景点，禁止拼成单个字符串）；tips 为字符串数组；内容丰富实用、契合兴趣偏好。`;

    const result = await callArk([{ role: 'user', content: prompt }], { jsonMode: true, temperature: 0.4 });
    res.json(result.json ? normalizeGuide(result.json) : { raw: result.raw });
  } catch (error) {
    console.error('[AI] guide 失败:', error.message);
    res.status(error.status || 500).json({ message: error.message || '服务器错误' });
  }
});

// AI 行程规划
router.post('/plan', userAuth, async (req, res) => {
  try {
    const { destination, days, budget, interests, companions, pace } = req.body || {};

    const dest = normStr(destination, 50);
    if (!dest) {
      return res.status(400).json({ message: '请填写旅行目的地' });
    }

    const dayCount = normDays(days);
    const budgetLevel = normStr(budget, 20);
    const interestList = normArr(interests);
    const companion = normStr(companions, 20);
    const paceLevel = normStr(pace, 10);

    const { used, allowed } = await checkQuota(req.user.id, 'plan');
    if (!allowed) {
      const q = quotaError(used);
      return res.status(q.status).json(q.body);
    }

    const prompt = `请为我去「${dest}」制定一份 ${dayCount} 天详细行程安排` +
      (paceLevel ? `，旅行节奏：${paceLevel}` : '') +
      (budgetLevel ? `，预算水平：${budgetLevel}` : '') +
      (companion ? `，同行人：${companion}` : '') +
      (interestList.length ? `，兴趣偏好：${interestList.join('、')}` : '') + `。

请只输出一个 JSON 对象，结构如下：
{
  "summary": "行程概括（60字以内）",
  "days": [
    {
      "day": 1,
      "date": "第1天",
      "items": [
        { "time": "09:00", "name": "景点/活动名", "type": "景点", "desc": "一句话介绍", "tip": "实用提醒" }
      ]
    }
  ],
  "routeNotes": ["路线安排说明1", "交通衔接提示2"]
}
要求：days 必须恰好 ${dayCount} 天；每天 items 4-8 项且按时间升序；type 只能取"景点"、"美食"、"交通"、"住宿"之一；时间用 24 小时制。`;

    const result = await callArk([{ role: 'user', content: prompt }], { jsonMode: true, temperature: 0.4 });
    res.json(result.json ? normalizePlan(result.json) : { raw: result.raw });
  } catch (error) {
    console.error('[AI] plan 失败:', error.message);
    res.status(error.status || 500).json({ message: error.message || '服务器错误' });
  }
});

// 攻略/行程微调
router.post('/refine', userAuth, async (req, res) => {
  try {
    const { mode, current, instruction, history } = req.body || {};
    const md = mode === 'plan' ? 'plan' : 'guide';
    const instr = normStr(instruction, 500);

    if (!current || typeof current !== 'object') {
      return res.status(400).json({ message: '缺少当前内容' });
    }
    if (!instr) {
      return res.status(400).json({ message: '请填写调整要求' });
    }

    const { used, allowed } = await checkQuota(req.user.id, 'refine');
    if (!allowed) {
      const q = quotaError(used);
      return res.status(q.status).json(q.body);
    }

    const currentJson = JSON.stringify(current).slice(0, 30000);
    const hist = sanitizeHistory(history);

    let prompt;
    if (md === 'plan') {
      prompt = `我之前为你生成的行程 JSON 如下：\n${currentJson}\n\n请按以下要求调整这份行程：${instr}\n请只输出调整后的完整 JSON 对象，保持原结构不变（summary/days/routeNotes），days 天数与原行程一致。`;
    } else {
      prompt = `我之前为你生成的攻略 JSON 如下：\n${currentJson}\n\n请按以下要求调整这份攻略：${instr}\n请只输出调整后的完整 JSON 对象，保持原结构不变（overview/dailyPlans/food/hotel/budget/tips）。`;
    }

    const result = await callArk([...hist, { role: 'user', content: prompt }], { jsonMode: true, temperature: 0.4 });
    if (!result.json) {
      return res.json({ raw: result.raw });
    }
    res.json(md === 'plan' ? normalizePlan(result.json) : normalizeGuide(result.json));
  } catch (error) {
    console.error('[AI] refine 失败:', error.message);
    res.status(error.status || 500).json({ message: error.message || '服务器错误' });
  }
});

// 旅行偏好
router.get('/preferences', userAuth, async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT interests, budget_level, pace, companions FROM travel_preferences WHERE user_id = ?',
      [req.user.id]
    );
    if (!rows.length) {
      return res.json({ interests: [], budget_level: '', pace: '', companions: '' });
    }
    res.json({
      interests: safeParseArr(rows[0].interests),
      budget_level: rows[0].budget_level || '',
      pace: rows[0].pace || '',
      companions: rows[0].companions || ''
    });
  } catch (error) {
    console.error('[AI] preferences 读取失败:', error.message);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.put('/preferences', userAuth, async (req, res) => {
  try {
    const interests = normArr(req.body.interests, 10);
    const budget_level = normStr(req.body.budget_level, 10);
    const pace = normStr(req.body.pace, 10);
    const companions = normStr(req.body.companions, 20);

    await pool.execute(
      `INSERT INTO travel_preferences (user_id, interests, budget_level, pace, companions, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE interests = VALUES(interests), budget_level = VALUES(budget_level),
         pace = VALUES(pace), companions = VALUES(companions), updated_at = CURRENT_TIMESTAMP`,
      [req.user.id, JSON.stringify(interests), budget_level, pace, companions]
    );
    res.json({ ok: true, message: '偏好已保存', interests, budget_level, pace, companions });
  } catch (error) {
    console.error('[AI] preferences 保存失败:', error.message);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 攻略/行程保存记录
router.post('/plans', userAuth, async (req, res) => {
  try {
    const { type, title, destination, days, budget, payload } = req.body || {};
    const t = type === 'plan' ? 'plan' : 'guide';
    const tt = normStr(title, 100);
    const dd = normStr(destination, 100);

    if (!tt || !dd || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return res.status(400).json({ message: '参数不完整' });
    }

    const [result] = await pool.execute(
      `INSERT INTO travel_plans (user_id, type, title, destination, days, budget, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, t, tt, dd, normDays(days), normStr(budget, 20), JSON.stringify(payload)]
    );
    res.json({ id: result.insertId, message: '保存成功' });
  } catch (error) {
    console.error('[AI] plans 保存失败:', error.message);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.get('/plans', userAuth, async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT id, type, title, destination, days, budget, payload, created_at, updated_at
       FROM travel_plans WHERE user_id = ? ORDER BY created_at DESC`,
      [req.user.id]
    );
    res.json(rows.map(r => ({ ...r, payload: parsePayload(r.payload) })));
  } catch (error) {
    console.error('[AI] plans 列表失败:', error.message);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.get('/plans/:id', userAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      return res.status(400).json({ message: '参数不合法' });
    }
    const [rows] = await pool.execute(
      'SELECT id, type, title, destination, days, budget, payload, created_at, updated_at FROM travel_plans WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!rows.length) {
      return res.status(404).json({ message: '记录不存在' });
    }
    res.json({ ...rows[0], payload: parsePayload(rows[0].payload) });
  } catch (error) {
    console.error('[AI] plans 详情失败:', error.message);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.put('/plans/:id', userAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      return res.status(400).json({ message: '参数不合法' });
    }
    const { title, destination, days, budget, payload } = req.body || {};

    const sets = [];
    const params = [];
    if (typeof title === 'string') {
      sets.push('title = ?');
      params.push(normStr(title, 100));
    }
    if (typeof destination === 'string') {
      sets.push('destination = ?');
      params.push(normStr(destination, 100));
    }
    if (typeof days !== 'undefined') {
      sets.push('days = ?');
      params.push(normDays(days));
    }
    if (typeof budget === 'string') {
      sets.push('budget = ?');
      params.push(normStr(budget, 20));
    }
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      sets.push('payload = ?');
      params.push(JSON.stringify(payload));
    }
    if (!sets.length) {
      return res.status(400).json({ message: '没有需要更新的内容' });
    }

    sets.push('updated_at = CURRENT_TIMESTAMP');
    params.push(id, req.user.id);

    const [result] = await pool.execute(
      `UPDATE travel_plans SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`,
      params
    );
    if (!result.affectedRows) {
      return res.status(404).json({ message: '记录不存在' });
    }
    res.json({ ok: true, message: '更新成功' });
  } catch (error) {
    console.error('[AI] plans 更新失败:', error.message);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.delete('/plans/:id', userAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      return res.status(400).json({ message: '参数不合法' });
    }
    const [result] = await pool.execute(
      'DELETE FROM travel_plans WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!result.affectedRows) {
      return res.status(404).json({ message: '记录不存在' });
    }
    res.json({ ok: true, message: '删除成功' });
  } catch (error) {
    console.error('[AI] plans 删除失败:', error.message);
    res.status(500).json({ message: '服务器错误' });
  }
});

function parsePayload(raw) {
  try {
    return JSON.parse(raw);
  } catch (e) {
    return { raw: String(raw) };
  }
}

module.exports = router;