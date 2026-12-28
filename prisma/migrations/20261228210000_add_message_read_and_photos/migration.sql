-- DropIndex
DROP INDEX "conversations_buyer_id_idx";

-- DropIndex
DROP INDEX "conversations_shopper_id_idx";

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "last_message_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Backfill (written by hand): existing chats sort by their newest message, else when they began.
UPDATE "conversations" AS c
SET "last_message_at" = COALESCE(
  (SELECT MAX(m."created_at") FROM "messages" AS m WHERE m."conversation_id" = c."id"),
  c."created_at"
);

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "client_id" UUID,
ADD COLUMN     "read_at" TIMESTAMPTZ,
ALTER COLUMN "body" DROP NOT NULL;

-- CreateTable
CREATE TABLE "message_images" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "message_images_message_id_position_key" ON "message_images"("message_id", "position");

-- CreateIndex
CREATE INDEX "conversations_buyer_id_last_message_at_idx" ON "conversations"("buyer_id", "last_message_at");

-- CreateIndex
CREATE INDEX "conversations_shopper_id_last_message_at_idx" ON "conversations"("shopper_id", "last_message_at");

-- CreateIndex
CREATE INDEX "messages_conversation_id_read_at_idx" ON "messages"("conversation_id", "read_at");

-- CreateIndex
CREATE UNIQUE INDEX "messages_sender_id_client_id_key" ON "messages"("sender_id", "client_id");

-- AddForeignKey
ALTER TABLE "message_images" ADD CONSTRAINT "message_images_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
