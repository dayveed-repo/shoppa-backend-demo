-- When the password was last reset; a reset pass issued before it is refused.
ALTER TABLE "users" ADD COLUMN "password_changed_at" TIMESTAMPTZ;
