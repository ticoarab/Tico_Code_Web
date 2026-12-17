-- ============================================================
-- Migration 0009: علامات المشاريع + حظر المشروع + حد نقاط مخصص
-- ============================================================
-- شغّلها (بعد النشر أو قبله) من مجلد المشروع:
--   npx wrangler d1 execute tico-db --remote --file=src/migrations/0009_project_flags_points_override.sql

-- مصدر المشروع (مستورد / هدية من الإدارة) وامتداد الملف المستورد
ALTER TABLE projects ADD COLUMN source TEXT DEFAULT NULL;
ALTER TABLE projects ADD COLUMN source_ext TEXT DEFAULT NULL;

-- حظر مشروع (لا يستطيع صاحبه فتحه)
ALTER TABLE projects ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN ban_reason TEXT DEFAULT NULL;

-- حد نقاط مخصص لمستخدم (يتجاوز سقف الخطة عند وجوده)
ALTER TABLE user_points ADD COLUMN max_override INTEGER DEFAULT NULL;

-- المشاريع المستوردة سابقاً: كان وصفها يبدأ بـ "مستورد من:"
UPDATE projects
SET source = 'import', source_ext = 'html'
WHERE source IS NULL AND project_description LIKE 'مستورد من:%';

CREATE INDEX IF NOT EXISTS idx_projects_banned ON projects(is_banned);