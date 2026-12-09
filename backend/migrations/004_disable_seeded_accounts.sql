-- 004: lock the accounts seeded by the old schema.sql.
-- That file created admin@cakebuilder.com and owner@sweetcake.com with a
-- bcrypt hash whose password is public (it was also printed in README.md).
-- Anyone who read the repository could log in as the platform admin.
-- Every account still using that exact hash is disabled; nothing is deleted.
-- To get admin access back, run `npm run create-admin` (it sets a new
-- password and re-enables the account).
UPDATE users
   SET disabled_at = NOW()
 WHERE password_hash = '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi'
   AND disabled_at IS NULL;
