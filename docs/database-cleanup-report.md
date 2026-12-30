# 数据库清理操作报告

## 一、概览

| 项目 | 内容 |
|---|---|
| 数据库 | `wecheat`（MySQL 5.7.35-log） |
| 操作时间 | 2026/10/31 22:49:44 |
| 盘点表数量 | 41 张 |
| 删除表数量 | 4 张 |
| 剩余表数量 | 37 张 |
| 外键变化 | 32 → 28 |
| 触发器/视图/存储过程 | 0 / 0 / 0（无需额外清理） |
| 备份文件 | `backup/wecheat_backup_20261031_224054.sql`（126,718 字节，41 张表全量结构与数据） |

## 二、盘点与判定方法

1. 读取 `information_schema` 核对全部 41 张表的行数、容量、索引、外键、触发器。
2. 扫描 `backend/index.js`、`routes/`、`middleware/`、`services/`、`init-db.js/sql` 中的 SQL 语句，按 `FROM/JOIN/INTO/UPDATE/DELETE FROM` 统计真实表引用。
3. 扫描小程序端 `pages/`、`config/api.js`，确认对应功能是否有前端调用。
4. 参考 `performance_schema.table_io_waits_summary_by_table` 的读写计数（自 MySQL 启动以来）作为辅助证据。
5. 对每张候选表校验：行数为 0、无入向外键依赖、无业务 SQL 引用、无前端调用。

## 三、删除明细

| 表名 | 删除前数据 | 索引 | 外键 | 删除原因 | 释放的关联对象 |
|---|---|---|---|---|---|
| `user_point_exchanges` | 0 行 | 3 个 | 2 个 | 旧版用户积分兑换记录；仅被 point_exchanges 外键引用，代码 0 引用，随目录表一并删除 | 主键/普通索引自动随表删除；外键约束自动删除 |
| `point_exchanges` | 0 行 | 1 个 | 0 个 | 已废弃的积分兑换商品目录；运行代码 0 处 SQL 引用，/api/points/exchange 仅写 points_records，不读该表 | 主键/普通索引自动随表删除；外键约束自动删除 |
| `reviews` | 0 行 | 4 个 | 2 个 | 旧版商城评价；仅被 backend/index.js 中 /api/reviews 两个遗留接口使用，前端无任何调用，接口已同步移除 | 主键/普通索引自动随表删除；外键约束自动删除 |
| `trips` | 0 行 | 3 个 | 0 个 | 旧版旅行行程；仅 /api/trips 只读遗留接口使用，前端无调用且 trip 页面未注册，接口已同步移除 | 主键/普通索引自动随表删除；外键约束自动删除 |

删除顺序：`user_point_exchanges` → `point_exchanges` → `reviews` → `trips`（先删子表，避免外键依赖报错）。所有表删除前行数均为 0，无历史数据需要归档。

## 四、代码与结构定义同步

- `backend/index.js`：移除 `GET /api/trips`、`POST /api/reviews`、`GET /api/reviews/:productId` 三个遗留接口（-73 行）。
- `backend/init-db.sql`：移除 `reviews`、`trips`、`point_exchanges`、`user_point_exchanges` 建表语句、8 条索引及积分兑换种子数据（-82 行）。
- `backend/init-db.js`：移除 `reviews`、`trips` 建表语句与 5 条索引创建语句，避免重新初始化时重建已删表。
- `backend/routes/auth.js`：从账号注销级联注释中移除已删表名。
- `backend/middleware/security.js`：移除限流白名单中已失效的 `/api/trips` 条目。
- 上述改动已同步到工作区 `D:\Travel_yk` 与运行副本 `D:\WeCheat_y`，两份文件哈希一致并通过 `node --check`。

## 五、二次确认结论

- 删除前 4 张表均为 0 行，不涉及历史业务数据归档。
- 全库无触发器、无视图、无存储过程；删除仅涉及表及其索引、外键约束。
- 删除后全仓库（排除 `.history` 与文档）无任何 SQL 引用残留；`/api/trips`、`/api/reviews/*` 已从运行代码移除。
- 被保留的空表（如 `cart_items`、`email_codes`、`team_members`、`travel_plans` 等）均存在活跃 SQL 写入/读取路径或关联业务接口，故不删除。

## 六、清理后验证

| 检查项 | 结果 |
|---|---|
| 数据库连接 | 正常（`SELECT 1` = 1） |
| 表数量 | 37 张 |
| 外键完整性 | 28 个，无孤立约束 |
| `GET /api/test-db` | 200，数据库连接成功 |
| `GET /api/teams` | 200 |
| `GET /api/notes` | 200 |
| `GET /api/mall/products` | 401（未携带登录令牌，属正常鉴权响应） |
| `GET /api/trips` | 404（遗留接口已移除，符合预期） |
| `GET /api/reviews/1` | 404（遗留接口已移除，符合预期） |
| 后端进程 | 由 watchdog 自动重启，新 PID 加载更新后代码 |

## 七、备份与回滚

- 全库备份：`D:\Travel_yk\backup\wecheat_backup_20261031_224054.sql`（同步一份至 `D:\WeCheat_y\backup`）。
- 回滚命令：
```powershell
mysql -uroot -p wecheat < "D:\Travel_yk\backup\wecheat_backup_20261031_224054.sql"
```
- 如需恢复已删表，可从备份中提取对应 `CREATE TABLE` 与 `INSERT` 段落后重新导入。

---

清理执行人：TraeCode 自动清理任务；操作范围仅限 `wecheat` 库，未改动数据库账号与业务数据。
