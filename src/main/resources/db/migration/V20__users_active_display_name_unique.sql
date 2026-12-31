-- E9-S1: display-name uniqueness applies only to active users. Deleted rows are
-- anonymised to "Former member", so several deleted rows may share that name and a
-- new account may reuse a deleted user's old display name.
DROP INDEX IF EXISTS idx_users_display_name_nocase;
-- Legacy admin-deleted rows (pre-E9-S1) kept their old display name; anonymise them now so
-- several deleted rows may share "Former member". Their finds/photos/prefs/Wrapped rows are
-- intentionally not retroactively cleaned (see docs/operations.md).
UPDATE users SET display_name = 'Former member', disabled_at = COALESCE(disabled_at, deleted_at)
  WHERE deleted_at IS NOT NULL;
CREATE UNIQUE INDEX idx_users_display_name_nocase ON users (display_name COLLATE NOCASE)
  WHERE deleted_at IS NULL;