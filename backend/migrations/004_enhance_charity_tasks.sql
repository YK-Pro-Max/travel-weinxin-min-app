-- 增强 charity_tasks 表结构，添加更丰富的任务字段
-- 支持创建/编辑任务时设置更完善的元数据

ALTER TABLE charity_tasks
  ADD COLUMN IF NOT EXISTS subtitle VARCHAR(100) DEFAULT '' AFTER title,
  ADD COLUMN IF NOT EXISTS location VARCHAR(200) DEFAULT '' AFTER requirements,
  ADD COLUMN IF NOT EXISTS color VARCHAR(20) DEFAULT '#4CAF50' AFTER icon,
  ADD COLUMN IF NOT EXISTS tag VARCHAR(20) DEFAULT '' AFTER color,
  ADD COLUMN IF NOT EXISTS tag_color VARCHAR(20) DEFAULT '#FF6B6B' AFTER tag,
  ADD COLUMN IF NOT EXISTS start_time TIMESTAMP NULL AFTER max_completions,
  ADD COLUMN IF NOT EXISTS end_time TIMESTAMP NULL AFTER start_time,
  ADD COLUMN IF NOT EXISTS rewards_desc VARCHAR(200) DEFAULT '' AFTER status,
  ADD COLUMN IF NOT EXISTS max_participants INT DEFAULT 200 AFTER rewards_desc,
  ADD COLUMN IF NOT EXISTS current_participants INT DEFAULT 0 AFTER max_participants;

-- 更新现有示例公益任务数据，添加更多元数据
UPDATE charity_tasks SET 
  subtitle = '户外徒步 + 环保行动', location = '城市周边山林步道', color = '#4CAF50', tag = '热门', tag_color = '#FF6B6B',
  start_time = DATE_ADD(NOW(), INTERVAL 1 DAY), end_time = DATE_ADD(NOW(), INTERVAL 30 DAY),
  rewards_desc = '完成打卡即可获得80积分', max_participants = 200, current_participants = 67
WHERE title = '山野净行';

UPDATE charity_tasks SET 
  subtitle = '下乡出游 + 公益宣传', location = '各乡村农家 / 农业合作社', color = '#FF9800', tag = '推荐', tag_color = '#FF9800',
  start_time = DATE_ADD(NOW(), INTERVAL 2 DAY), end_time = DATE_ADD(NOW(), INTERVAL 45 DAY),
  rewards_desc = '完成打卡即可获得60积分', max_participants = 150, current_participants = 43
WHERE title = '乡村助农探店';

UPDATE charity_tasks SET 
  subtitle = '城市探索 + 攻略编撰', location = '各城市小众古迹 / 历史街区', color = '#9C27B0', tag = '新上线', tag_color = '#9C27B0',
  start_time = DATE_ADD(NOW(), INTERVAL 1 DAY), end_time = DATE_ADD(NOW(), INTERVAL 60 DAY),
  rewards_desc = '完成打卡即可获得70积分', max_participants = 100, current_participants = 32
WHERE title = '冷门文旅拾遗';

UPDATE charity_tasks SET 
  subtitle = '老街寻访 + 手艺记录', location = '各地老街 / 非遗工坊', color = '#E91E63', tag = '精选', tag_color = '#E91E63',
  start_time = DATE_ADD(NOW(), INTERVAL 3 DAY), end_time = DATE_ADD(NOW(), INTERVAL 50 DAY),
  rewards_desc = '完成打卡即可获得90积分', max_participants = 80, current_participants = 25
WHERE title = '非遗随手记';

UPDATE charity_tasks SET 
  subtitle = '爱心捐书 + 乡村助学', location = '各乡村书屋 / 乡村小学', color = '#2196F3', tag = '热门', tag_color = '#FF6B6B',
  start_time = DATE_ADD(NOW(), INTERVAL 1 DAY), end_time = DATE_ADD(NOW(), INTERVAL 60 DAY),
  rewards_desc = '完成打卡即可获得50积分', max_participants = 300, current_participants = 112
WHERE title = '旅途图书漂流';