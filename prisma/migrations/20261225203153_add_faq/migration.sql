-- CreateEnum
CREATE TYPE "faq_status" AS ENUM ('draft', 'published');

-- AlterEnum
ALTER TYPE "ability_kind" ADD VALUE 'faqs';

-- CreateTable
CREATE TABLE "faq" (
    "id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "status" "faq_status" NOT NULL DEFAULT 'published',
    "published_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "faq_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "faq_website_id_deleted_at_idx" ON "faq"("website_id", "deleted_at");

-- CreateIndex
CREATE INDEX "faq_website_id_position_idx" ON "faq"("website_id", "position");

-- AddForeignKey
ALTER TABLE "faq" ADD CONSTRAINT "faq_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
