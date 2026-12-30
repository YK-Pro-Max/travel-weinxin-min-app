-- 扩展 contents 表，支持图文发布完整功能
ALTER TABLE contents
  ADD COLUMN IF NOT EXISTS images JSON DEFAULT NULL AFTER content,
  ADD COLUMN IF NOT EXISTS tags JSON DEFAULT NULL AFTER images,
  ADD COLUMN IF NOT EXISTS location VARCHAR(255) DEFAULT NULL AFTER tags,
  ADD COLUMN IF NOT EXISTS location_info JSON DEFAULT NULL AFTER location,
  ADD COLUMN IF NOT EXISTS visibility VARCHAR(20) DEFAULT 'public' AFTER location_info,
  ADD COLUMN IF NOT EXISTS sync_weibo TINYINT DEFAULT 0 AFTER visibility,
  ADD COLUMN IF NOT EXISTS likes INT DEFAULT 0 AFTER sync_weibo,
  ADD COLUMN IF NOT EXISTS comments INT DEFAULT 0 AFTER likes,
  ADD COLUMN IF NOT EXISTS collects INT DEFAULT 0 AFTER comments;

-- 修改 type 字段长度，支持 image/video/article 等
ALTER TABLE contents MODIFY COLUMN type VARCHAR(20) NOT NULL DEFAULT 'article';

-- 修改 title 字段允许为空（部分动态可能无标题，但这里保持非空，前端做占位）
-- ALTER TABLE contents MODIFY COLUMN title VARCHAR(100) NOT NULL DEFAULT '';
