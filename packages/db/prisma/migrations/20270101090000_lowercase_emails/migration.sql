-- Emails are stored in lowercase from now on. Accounts that differ only by capitals are left as
-- they are: both may hold rooms, so they can't be merged automatically.
UPDATE "User" AS u
SET "email" = LOWER(u."email")
WHERE u."email" <> LOWER(u."email")
  AND NOT EXISTS (
    SELECT 1 FROM "User" AS other
    WHERE other."id" <> u."id" AND LOWER(other."email") = LOWER(u."email")
  );
