# wecheat 数据库结构文档

- 数据库：`wecheat`
- MySQL 版本：5.7.35-log
- 当前表数量：37
- 外键数量：28
- 文档更新时间：2026/10/31 22:49:44

## 表清单

| 表名 | 估算行数 | 字段数 | 外键数 | 业务用途 |
|---|---|---|---|---|
| `admins` | 1 | 12 | 0 | 后台管理员账号与权限 |
| `ai_usage_logs` | 21 | 4 | 0 | AI 接口调用日志（限流统计） |
| `cart_items` | 0 | 6 | 2 | 商城购物车 |
| `charity_tasks` | 2 | 18 | 0 | 公益任务定义 |
| `charity_task_reviews` | 0 | 6 | 1 | 公益任务提交审核记录 |
| `charity_task_submissions` | 2 | 11 | 2 | 公益任务用户提交 |
| `contents` | 10 | 20 | 1 | 社区笔记内容 |
| `content_comments` | 0 | 5 | 0 | 笔记评论 |
| `content_likes` | 1 | 4 | 0 | 笔记点赞 |
| `conversations` | 0 | 6 | 2 | 私聊会话（旧版聊天） |
| `email_codes` | 0 | 7 | 0 | 邮箱验证码 |
| `login_attempts` | 186 | 9 | 0 | 登录尝试审计日志 |
| `messages` | 0 | 7 | 2 | 私聊消息（旧版聊天） |
| `note_topics` | 11 | 8 | 0 | 社区话题/频道 |
| `operation_logs` | 29 | 11 | 0 | 后台操作审计日志 |
| `orders` | 1 | 11 | 1 | 商城订单 |
| `order_items` | 0 | 5 | 2 | 商城订单明细 |
| `points_records` | 8 | 6 | 1 | 用户积分流水 |
| `products` | 10 | 13 | 0 | 商城商品 |
| `scenic_spots` | 4 | 9 | 0 | 景区基础信息 |
| `security_events` | 0 | 11 | 0 | 安全事件记录 |
| `spot_posts` | 0 | 10 | 2 | 景区打卡动态 |
| `spot_post_comments` | 2 | 6 | 2 | 打卡动态评论 |
| `spot_post_likes` | 0 | 5 | 2 | 打卡动态点赞 |
| `spot_weekly_awards` | 2 | 6 | 0 | 打卡周榜奖励 |
| `student_auth_applications` | 3 | 15 | 1 | 学生认证申请 |
| `student_auth_audit_records` | 4 | 6 | 2 | 学生认证审核记录 |
| `tasks` | 7 | 10 | 0 | 积分任务定义 |
| `teams` | 1 | 10 | 1 | 组队信息 |
| `team_members` | 0 | 5 | 2 | 组队成员 |
| `travel_plans` | 0 | 10 | 0 | AI 行程方案 |
| `travel_preferences` | 0 | 7 | 0 | AI 旅行偏好 |
| `users` | 8 | 27 | 0 | 用户主表 |
| `user_follows` | 0 | 4 | 0 | 用户关注关系 |
| `user_messages` | 4 | 14 | 0 | 消息中心通知 |
| `user_sessions` | 2 | 11 | 0 | 用户登录会话 |
| `user_task_completions` | 0 | 5 | 2 | 用户任务完成记录 |

## 外键关系

| 子表.字段 | 引用 | 约束名 |
|---|---|---|
| `cart_items.user_id` | `users.id` | `cart_items_ibfk_1` |
| `cart_items.product_id` | `products.id` | `cart_items_ibfk_2` |
| `charity_task_reviews.submission_id` | `charity_task_submissions.id` | `charity_task_reviews_ibfk_1` |
| `charity_task_submissions.task_id` | `charity_tasks.id` | `charity_task_submissions_ibfk_1` |
| `charity_task_submissions.user_id` | `users.id` | `charity_task_submissions_ibfk_2` |
| `contents.user_id` | `users.id` | `contents_ibfk_1` |
| `conversations.user1_id` | `users.id` | `conversations_ibfk_1` |
| `conversations.user2_id` | `users.id` | `conversations_ibfk_2` |
| `messages.sender_id` | `users.id` | `messages_ibfk_1` |
| `messages.receiver_id` | `users.id` | `messages_ibfk_2` |
| `orders.user_id` | `users.id` | `orders_ibfk_1` |
| `order_items.order_id` | `orders.id` | `order_items_ibfk_1` |
| `order_items.product_id` | `products.id` | `order_items_ibfk_2` |
| `points_records.user_id` | `users.id` | `points_records_ibfk_1` |
| `spot_posts.spot_id` | `scenic_spots.id` | `spot_posts_ibfk_1` |
| `spot_posts.user_id` | `users.id` | `spot_posts_ibfk_2` |
| `spot_post_comments.post_id` | `spot_posts.id` | `spot_post_comments_ibfk_1` |
| `spot_post_comments.user_id` | `users.id` | `spot_post_comments_ibfk_2` |
| `spot_post_likes.post_id` | `spot_posts.id` | `spot_post_likes_ibfk_1` |
| `spot_post_likes.user_id` | `users.id` | `spot_post_likes_ibfk_2` |
| `student_auth_applications.user_id` | `users.id` | `student_auth_applications_ibfk_1` |
| `student_auth_audit_records.application_id` | `student_auth_applications.id` | `student_auth_audit_records_ibfk_1` |
| `student_auth_audit_records.admin_id` | `admins.id` | `student_auth_audit_records_ibfk_2` |
| `teams.creator_id` | `users.id` | `teams_ibfk_1` |
| `team_members.team_id` | `teams.id` | `team_members_ibfk_1` |
| `team_members.user_id` | `users.id` | `team_members_ibfk_2` |
| `user_task_completions.user_id` | `users.id` | `user_task_completions_ibfk_1` |
| `user_task_completions.task_id` | `tasks.id` | `user_task_completions_ibfk_2` |

## 已移除表

| 表名 | 移除原因 |
|---|---|
| `point_exchanges` | 已废弃的积分兑换商品目录；运行代码 0 处 SQL 引用，/api/points/exchange 仅写 points_records，不读该表 |
| `user_point_exchanges` | 旧版用户积分兑换记录；仅被 point_exchanges 外键引用，代码 0 引用，随目录表一并删除 |
| `reviews` | 旧版商城评价；仅被 backend/index.js 中 /api/reviews 两个遗留接口使用，前端无任何调用，接口已同步移除 |
| `trips` | 旧版旅行行程；仅 /api/trips 只读遗留接口使用，前端无调用且 trip 页面未注册，接口已同步移除 |

---

> 本文档由数据库 information_schema 自动生成；表结构与索引以实际数据库为准，初始化脚本见 `backend/init-db.sql`。
