/**
 * 运行 016 迁移 - 发现页（携程社区式）+ 发布笔记功能
 *
 * 1. 扩展 contents 表（补齐 005 迁移在 MySQL 5.7 上从未生效的列）：
 *    images/tags/location/video 系列、likes/comments/collects 计数列
 *    以及发布笔记新增字段：shoot_time(拍摄时间)/content_type(内容类型声明)/topic(频道)
 * 2. 新建 note_topics 话题表：频道 Tab（徒步/避暑/玩水...）+ 推荐话题（发布页快捷选择）
 * 3. 新建 content_likes 笔记点赞表 / content_comments 笔记评论表 / user_follows 关注表
 * 4. contents 为空时预置演示笔记（使用现有真实用户，图片为外链占位图）
 *
 * 注意：
 * - 幂等，兼容 MySQL 5.7（不支持 ADD COLUMN IF NOT EXISTS，逐列查 information_schema）
 * - 所有 TIMESTAMP 列显式 DEFAULT CURRENT_TIMESTAMP，抑制 5.7 首列隐式 ON UPDATE
 * - 不建外键（笔记作者/评论者被删时不级联，参照 user_messages 惯例）
 * 用法: node backend/migrations/run-016.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const mysql = require('mysql2/promise');

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'wecheat',
    port: parseInt(process.env.DB_PORT || '3306'),
    charset: 'utf8mb4'
  });

  console.log('数据库连接成功');

  try {
    // ========== 1. 扩展 contents 表（逐列检查，MySQL 5.7 安全） ==========
    const columnsToAdd = [
      ["images", "TEXT COMMENT '图片URL数组JSON'"],
      ["tags", "TEXT COMMENT '话题标签JSON数组'"],
      ["location", "VARCHAR(255) DEFAULT NULL COMMENT '笔记地点'"],
      ["shoot_time", "DATETIME DEFAULT NULL COMMENT '拍摄时间'"],
      ["content_type", "VARCHAR(20) DEFAULT '' COMMENT '内容类型声明：real=真实体验 fiction=虚构创作 ad=商业合作'"],
      ["video_url", "VARCHAR(500) DEFAULT NULL COMMENT '视频地址'"],
      ["video_cover", "VARCHAR(500) DEFAULT NULL COMMENT '视频封面'"],
      ["video_duration", "INT DEFAULT 0 COMMENT '视频时长(秒)'"],
      ["likes", "INT DEFAULT 0 COMMENT '点赞数'"],
      ["comments", "INT DEFAULT 0 COMMENT '评论数'"],
      ["collects", "INT DEFAULT 0 COMMENT '收藏数'"],
      ["topic", "VARCHAR(50) DEFAULT '' COMMENT '所属频道（话题名）'"]
    ];

    const [existingCols] = await conn.execute(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'contents'",
      [process.env.DB_NAME || 'wecheat']
    );
    const existing = new Set(existingCols.map(r => r.COLUMN_NAME));

    for (const [name, definition] of columnsToAdd) {
      if (existing.has(name)) {
        console.log(`SKIP: contents.${name} 已存在`);
        continue;
      }
      await conn.execute(`ALTER TABLE contents ADD COLUMN ${name} ${definition}`);
      console.log(`OK: contents.${name} 已添加`);
    }

    // ========== 2. 话题表（频道 + 推荐话题） ==========
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS note_topics (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(50) NOT NULL COMMENT '话题名（不含#）',
        icon VARCHAR(10) DEFAULT '' COMMENT '展示图标emoji',
        heat INT DEFAULT 0 COMMENT '热度值',
        is_channel TINYINT NOT NULL DEFAULT 0 COMMENT '1=发现页频道Tab 0=发布页推荐话题',
        sort INT DEFAULT 0 COMMENT '排序权重，越小越靠前',
        status TINYINT NOT NULL DEFAULT 1 COMMENT '1=上架 0=下架',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uk_name (name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='社区话题（频道/推荐话题）'
    `);
    console.log('OK: 表 note_topics 已就绪');

    const seedTopics = [
      // 频道 Tab（对标携程：关注/发现为固定Tab，其余为频道）
      ['徒步', '🥾', 9200, 1, 1],
      ['避暑', '🏖️', 8600, 1, 2],
      ['玩水', '🏊', 7800, 1, 3],
      ['美食', '🍜', 12800, 1, 4],
      ['亲子', '👶', 5600, 1, 5],
      ['自驾', '🚗', 6700, 1, 6],
      ['拍照', '📸', 9900, 1, 7],
      // 推荐话题（发布页快捷选择，对标携程 #中秋国庆嗨玩季 等）
      ['中秋国庆嗨玩季', '🎉', 15600, 0, 1],
      ['十一欢迎来我家乡', '🏘️', 12300, 0, 2],
      ['记录十一之旅', '🧳', 9800, 0, 3],
      ['十一旅行真心话', '💬', 7500, 0, 4]
    ];
    for (const [name, icon, heat, isChannel, sort] of seedTopics) {
      await conn.execute(
        `INSERT IGNORE INTO note_topics (name, icon, heat, is_channel, sort) VALUES (?, ?, ?, ?, ?)`,
        [name, icon, heat, isChannel, sort]
      );
    }
    console.log('OK: 话题种子数据已就绪（INSERT IGNORE 幂等）');

    // ========== 3. 点赞表 ==========
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS content_likes (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL COMMENT '点赞用户',
        content_id INT NOT NULL COMMENT '笔记id（contents.id）',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uk_user_content (user_id, content_id),
        INDEX idx_content (content_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='笔记点赞记录'
    `);
    console.log('OK: 表 content_likes 已就绪');

    // ========== 4. 评论表 ==========
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS content_comments (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        content_id INT NOT NULL COMMENT '笔记id（contents.id）',
        user_id INT NOT NULL COMMENT '评论用户',
        content VARCHAR(500) NOT NULL COMMENT '评论内容',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_content (content_id, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='笔记评论'
    `);
    console.log('OK: 表 content_comments 已就绪');

    // ========== 5. 关注表 ==========
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS user_follows (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        follower_id INT NOT NULL COMMENT '关注发起人',
        following_id INT NOT NULL COMMENT '被关注人',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uk_follow (follower_id, following_id),
        INDEX idx_following (following_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户关注关系'
    `);
    console.log('OK: 表 user_follows 已就绪');

    // ========== 6. 预置演示笔记（仅 contents 为空时） ==========
    const [[{ cnt }]] = await conn.execute('SELECT COUNT(*) AS cnt FROM contents');
    if (cnt === 0) {
      const [users] = await conn.execute(
        'SELECT id FROM users WHERE status = 1 ORDER BY id LIMIT 4'
      );
      if (users.length === 0) {
        console.log('SKIP: 无可用用户，跳过演示笔记种子');
      } else {
        const uid = i => users[i % users.length].id;
        const demoNotes = [
          {
            uid: uid(0), type: 'image', title: '武功山徒步全攻略｜云中草原美到失语',
            content: '两天一夜反穿武功山，全程避开90%的人流！\n\n🥾 路线：龙山村→发云界→金顶\nDay1 龙山上到发云界扎营，下午云海就在脚下翻涌\nDay2 凌晨4点半冲金顶看日出，梯田+云海+日出一次集齐\n\n💡 Tips：\n• 山上昼夜温差大，冲锋衣必带\n• 帐篷可山顶租（120/晚），但自带更干净\n• 反穿线路下坡多，护膝强烈建议',
            images: JSON.stringify([
              'https://picsum.photos/id/1018/600/800', 'https://picsum.photos/id/1036/600/750', 'https://picsum.photos/id/1043/600/900'
            ]),
            tags: JSON.stringify(['武功山', '徒步', '露营', '中秋国庆嗨玩季']),
            location: '江西·萍乡武功山', shoot_time: '2026-09-20 06:30:00', content_type: 'real',
            topic: '徒步', likes: 1286, comments: 3
          },
          {
            uid: uid(1), type: 'image', title: '贵州避暑天花板｜19℃的夏天谁懂啊',
            content: '8月从38℃的火炉城市逃到贵阳，一下高铁就感受到了凉意！\n\n🏖️ 避暑行程（4天3晚）：\nDay1 黔灵山公园+甲秀楼，晚上青云市集吃小吃\nDay2 黄果树瀑布，水帘洞穿行超凉爽\nDay3 荔波小七孔，卧龙潭的蓝绿色水美到不真实\nDay4 青岩古镇慢悠悠逛半天\n\n💰 人均花费：1800左右（含高铁）',
            images: JSON.stringify([
              'https://picsum.photos/id/1039/600/820', 'https://picsum.photos/id/1051/600/700'
            ]),
            tags: JSON.stringify(['贵州', '避暑', '黄果树瀑布']),
            location: '贵州·贵阳', shoot_time: '2026-08-15 14:00:00', content_type: 'real',
            topic: '避暑', likes: 953, comments: 1
          },
          {
            uid: uid(2), type: 'video', title: '万宁冲浪初体验vlog｜被浪拍哭但真上头',
            content: '在日月湾玩了三天冲浪，从趴板都站不稳到能滑行5米！\n\n🏊 新手建议：\n• 选日月湾，浪温和沙底安全\n• 第一课一定请教练（150/节含板）\n• 防晒用冲浪专用的，普通防晒霜一下水就没了\n• 被浪拍进水里别慌，抱膝浮出就好\n\n后期剪辑：剪映，BGM在评论区～',
            images: JSON.stringify([]),
            video_url: '/uploads/videos/demo-surf.mp4', video_cover: 'https://picsum.photos/id/1053/600/800',
            video_duration: 45,
            tags: JSON.stringify(['万宁', '冲浪', '玩水']),
            location: '海南·万宁日月湾', shoot_time: '2026-09-12 10:00:00', content_type: 'real',
            topic: '玩水', likes: 2107, comments: 1
          },
          {
            uid: uid(0), type: 'image', title: '长沙48小时干饭指南｜胃是借来的',
            content: '人均600吃遍长沙！这个攻略请收好🍗\n\n🍜 必吃清单：\n• 茶颜悦色：幽兰拿铁一天两杯起\n• 文和友：小龙虾+猪油拌饭，排队取号要趁早\n• 笨萝卜：酸萝卜炒肚丝绝了\n• 冬瓜山肉肠：夜宵天花板\n\n⚠️ 避雷：五一广场某些网红店又贵又一般，往老城区巷子里走才是宝藏',
            images: JSON.stringify([
              'https://picsum.photos/id/292/600/750', 'https://picsum.photos/id/312/600/860', 'https://picsum.photos/id/322/600/700', 'https://picsum.photos/id/425/600/800'
            ]),
            tags: JSON.stringify(['长沙', '美食', '记录十一之旅']),
            location: '湖南·长沙', shoot_time: '2026-09-06 18:30:00', content_type: 'real',
            topic: '美食', likes: 3421, comments: 1
          },
          {
            uid: uid(1), type: 'image', title: '带3岁娃的青岛亲子游｜慢节奏才舒服',
            content: '带娃旅行核心就一条：一天只安排一件事！\n\n👶 行程（4天）：\nDay1 海水浴场挖沙一整天，娃不肯走\nDay2 海洋世界看海豚（上午场人少）\nDay3 崂山仰口线，缆车上下娃也轻松\nDay4 大学路+信号山，咖啡店遛娃两不误\n\n🏨 住宿：台东附近家庭房，出门就是美食街',
            images: JSON.stringify([
              'https://picsum.photos/id/1040/600/780', 'https://picsum.photos/id/1071/600/720'
            ]),
            tags: JSON.stringify(['青岛', '亲子游']),
            location: '山东·青岛', shoot_time: '2026-08-22 09:00:00', content_type: 'real',
            topic: '亲子', likes: 764, comments: 0
          },
          {
            uid: uid(2), type: 'image', title: '青甘大环线自驾7日｜此生必去的西北',
            content: '2600公里青甘环线，每一天都在换壁纸🚗\n\n🚗 路线：西宁→青海湖→茶卡→大柴旦→敦煌→嘉峪关→张掖→西宁\n\n📸 最出片的三个点：\n1. 茶卡盐湖：穿红裙，上午10点前无风最出镜\n2. 翡翠湖：比茶卡人少，颜色更野\n3. 71冰川路口的经幡：夕阳绝了\n\n⛽ 加油提示：大柴旦到敦煌段400公里，见加油站就加满',
            images: JSON.stringify([
              'https://picsum.photos/id/1015/600/760', 'https://picsum.photos/id/1016/600/850', 'https://picsum.photos/id/1029/600/700'
            ]),
            tags: JSON.stringify(['青甘环线', '自驾', '十一旅行真心话']),
            location: '青海·西宁', shoot_time: '2026-09-01 16:00:00', content_type: 'real',
            topic: '自驾', likes: 2879, comments: 0
          },
          {
            uid: uid(0), type: 'image', title: '鼓浪屿拍照机位分享｜9张不够发',
            content: '在鼓浪屿暴走一天，整理出8个免费机位📸\n\n📸 机位清单：\n1. 最美转角：早8点前没人\n2. 菽庄花园四十四桥：借景拍海\n3. 内厝澳码头堤岸：本地人才来的日落点\n4. 笔山路老别墅群：随手拍都是复古大片\n\n🎒 装备：一部手机足够，穿浅色系衣服更出片',
            images: JSON.stringify([
              'https://picsum.photos/id/1049/600/880', 'https://picsum.photos/id/163/600/740', 'https://picsum.photos/id/178/600/800'
            ]),
            tags: JSON.stringify(['鼓浪屿', '拍照', '十一欢迎来我家乡']),
            location: '福建·厦门鼓浪屿', shoot_time: '2026-09-18 08:00:00', content_type: 'real',
            topic: '拍照', likes: 1567, comments: 0
          },
          {
            uid: uid(1), type: 'image', title: '莫干山民宿天花板｜躺进山里什么都不想干',
            content: '这次选的民宿真的可以封神，推窗就是竹海🏔️\n\n🏠 民宿亮点：\n• 无边泳池正对山谷，泡着看云\n• 管家做的土灶饭，笋干烧肉可以吃三碗饭\n• 晚上萤火虫超多，孩子看到尖叫\n\n💰 价格：工作日980/晚含双早+晚餐，节假日翻倍，建议错峰',
            images: JSON.stringify([
              'https://picsum.photos/id/1044/600/770', 'https://picsum.photos/id/1048/600/830'
            ]),
            tags: JSON.stringify(['莫干山', '民宿', '避暑']),
            location: '浙江·湖州莫干山', shoot_time: '2026-08-28 15:00:00', content_type: 'real',
            topic: '避暑', likes: 1892, comments: 0
          },
          {
            uid: uid(2), type: 'image', title: '十一反向出游｜这5个小城人少景美',
            content: '十一怕挤？收藏这5个冷门宝藏城市🧳\n\n1. 广西崇左：德天瀑布+明仕田园，人少到像包场\n2. 甘肃张掖：七彩丹霞日落美哭\n3. 湖南郴州：高椅岭+雾漫小东江\n4. 云南弥勒：东风韵小镇，红砖城堡出片\n5. 江西景德镇：陶溪川夜市淘手作\n\n💬 你们还有什么私藏小城？评论区交换情报～',
            images: JSON.stringify([
              'https://picsum.photos/id/1041/600/800', 'https://picsum.photos/id/1037/600/720'
            ]),
            tags: JSON.stringify(['小众旅行', '十一旅行真心话', '中秋国庆嗨玩季']),
            location: '', shoot_time: '2026-09-25 21:00:00', content_type: 'real',
            topic: '', likes: 4521, comments: 0
          }
        ];

        for (const n of demoNotes) {
          await conn.execute(
            `INSERT INTO contents
               (user_id, type, title, content, status, images, tags, location, shoot_time,
                content_type, video_url, video_cover, video_duration, likes, comments, collects, topic)
             VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [n.uid, n.type, n.title, n.content, n.images, n.tags, n.location || null,
             n.shoot_time, n.content_type, n.video_url || null, n.video_cover || null,
             n.video_duration || 0, n.likes, n.comments, 0, n.topic]
          );
        }
        console.log(`OK: 预置 ${demoNotes.length} 条演示笔记`);
      }
    } else {
      console.log('SKIP: contents 已有数据，跳过演示笔记种子');
    }

    console.log('\n迁移完成');
  } catch (error) {
    console.error('迁移失败:', error.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
})();
