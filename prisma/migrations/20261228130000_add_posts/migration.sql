-- CreateEnum
CREATE TYPE "post_status" AS ENUM ('OPEN');

-- CreateEnum
CREATE TYPE "payment_type" AS ENUM ('FULL', 'TWO_INSTALMENTS', 'THREE_INSTALMENTS');

-- CreateTable
CREATE TABLE "posts" (
    "id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "budget_amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "payment_type" "payment_type" NOT NULL,
    "delivery_address" TEXT NOT NULL,
    "status" "post_status" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_items" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "image_url" TEXT,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "post_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_instalments" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "post_instalments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "posts_buyer_id_created_at_idx" ON "posts"("buyer_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "post_items_post_id_position_key" ON "post_items"("post_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "post_instalments_post_id_position_key" ON "post_instalments"("post_id", "position");

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_items" ADD CONSTRAINT "post_items_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_instalments" ADD CONSTRAINT "post_instalments_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
