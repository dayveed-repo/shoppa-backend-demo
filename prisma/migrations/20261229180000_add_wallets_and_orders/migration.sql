-- Wallets, orders and new statuses (prompts/06-wallet-payments.md).
-- The CHECKs at the end are written by hand: Prisma has no syntax for them.

-- CreateEnum
CREATE TYPE "wallet_transaction_kind" AS ENUM ('TOP_UP', 'PAYMENT', 'PAYOUT');

-- CreateEnum
CREATE TYPE "money_action" AS ENUM ('TOP_UP', 'PAY', 'CONFIRM');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('ACTIVE', 'COMPLETED');

-- AlterEnum
ALTER TYPE "post_status" ADD VALUE 'IN_PROGRESS';

-- AlterEnum (several values in one migration needs PostgreSQL 12+)
ALTER TYPE "offer_status" ADD VALUE 'IN_PROGRESS';
ALTER TYPE "offer_status" ADD VALUE 'DECLINED';
ALTER TYPE "offer_status" ADD VALUE 'COMPLETED';

-- AlterTable
ALTER TABLE "posts" ADD COLUMN     "client_id" UUID;

-- CreateTable
CREATE TABLE "wallets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "account_number_enc" TEXT NOT NULL,
    "account_number_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_transactions" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "kind" "wallet_transaction_kind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "order_id" UUID,
    "order_payment_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "money_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "action" "money_action" NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "money_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "shopper_id" UUID NOT NULL,
    "price_amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "payment_type" "payment_type" NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'ACTIVE',
    "held_amount" INTEGER NOT NULL DEFAULT 0,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_payments" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "due_on" DATE NOT NULL,
    "paid_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wallets_user_id_key" ON "wallets"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_account_number_hash_key" ON "wallets"("account_number_hash");

-- CreateIndex
CREATE INDEX "wallet_transactions_wallet_id_created_at_idx" ON "wallet_transactions"("wallet_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "money_requests_user_id_client_id_key" ON "money_requests"("user_id", "client_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_post_id_key" ON "orders"("post_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_offer_id_key" ON "orders"("offer_id");

-- CreateIndex
CREATE INDEX "orders_buyer_id_idx" ON "orders"("buyer_id");

-- CreateIndex
CREATE INDEX "orders_shopper_id_idx" ON "orders"("shopper_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_payments_order_id_position_key" ON "order_payments"("order_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "posts_buyer_id_client_id_key" ON "posts"("buyer_id", "client_id");

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_order_payment_id_fkey" FOREIGN KEY ("order_payment_id") REFERENCES "order_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "money_requests" ADD CONSTRAINT "money_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shopper_id_fkey" FOREIGN KEY ("shopper_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Money rules the database enforces, as a backstop to the service checks.
-- A wallet never goes below ₦0 or above ₦10,000,000 (1,000,000,000 kobo).
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_balance_range" CHECK ("balance" >= 0 AND "balance" <= 1000000000);

-- A history row always moves money.
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_amount_not_zero" CHECK ("amount" <> 0);

-- Shoppa never holds more than the price, or less than nothing.
ALTER TABLE "orders" ADD CONSTRAINT "orders_held_amount_range" CHECK ("held_amount" >= 0 AND "held_amount" <= "price_amount");

-- Every scheduled payment is for something.
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_amount_positive" CHECK ("amount" > 0);
