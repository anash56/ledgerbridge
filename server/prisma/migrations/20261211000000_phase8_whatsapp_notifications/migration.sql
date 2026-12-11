ALTER TYPE "NotificationStatus" ADD VALUE 'DELIVERED';
ALTER TYPE "NotificationStatus" ADD VALUE 'READ';

ALTER TABLE "organizations"
  ADD COLUMN "whatsapp_phone_number" VARCHAR(20);

ALTER TABLE "notifications"
  ADD COLUMN "payload" JSONB,
  ADD COLUMN "attempt_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "sent_at" TIMESTAMP(3),
  ADD COLUMN "delivered_at" TIMESTAMP(3),
  ADD COLUMN "read_at" TIMESTAMP(3);

CREATE INDEX "notifications_provider_provider_message_id_idx"
  ON "notifications"("provider", "provider_message_id");
