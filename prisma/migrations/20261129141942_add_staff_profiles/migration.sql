-- CreateEnum
CREATE TYPE "staff_profile_status" AS ENUM ('draft', 'published');

-- CreateEnum
CREATE TYPE "profile_frame" AS ENUM ('square', 'portrait');

-- AlterEnum
ALTER TYPE "ability_kind" ADD VALUE 'staffProfiles';

-- AlterTable
ALTER TABLE "website_ability" ADD COLUMN     "frame" "profile_frame";

-- CreateTable
CREATE TABLE "staff_profile" (
    "id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "bio" TEXT,
    "email" TEXT,
    "photo_src" TEXT,
    "photo_width" INTEGER,
    "photo_height" INTEGER,
    "photo_alt_text" TEXT,
    "photo_crop_x" INTEGER,
    "photo_crop_y" INTEGER,
    "photo_crop_width" INTEGER,
    "photo_crop_height" INTEGER,
    "status" "staff_profile_status" NOT NULL DEFAULT 'published',
    "publish_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_profile_link" (
    "id" TEXT NOT NULL,
    "staff_profile_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "url" TEXT NOT NULL,

    CONSTRAINT "staff_profile_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_image" (
    "id" TEXT NOT NULL,
    "staff_profile_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "src" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "alt_text" TEXT NOT NULL,
    "caption" TEXT,
    "thumbnail_x" INTEGER,
    "thumbnail_y" INTEGER,
    "thumbnail_width" INTEGER,
    "thumbnail_height" INTEGER,
    "mobile_x" INTEGER,
    "mobile_y" INTEGER,
    "mobile_width" INTEGER,
    "mobile_height" INTEGER,

    CONSTRAINT "portfolio_image_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "staff_profile_status_publish_at_idx" ON "staff_profile"("status", "publish_at");

-- CreateIndex
CREATE INDEX "staff_profile_website_id_deleted_at_idx" ON "staff_profile"("website_id", "deleted_at");

-- CreateIndex
CREATE INDEX "staff_profile_website_id_position_idx" ON "staff_profile"("website_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profile_website_id_slug_key" ON "staff_profile"("website_id", "slug");

-- CreateIndex
CREATE INDEX "staff_profile_link_staff_profile_id_position_idx" ON "staff_profile_link"("staff_profile_id", "position");

-- CreateIndex
CREATE INDEX "portfolio_image_staff_profile_id_position_idx" ON "portfolio_image"("staff_profile_id", "position");

-- AddForeignKey
ALTER TABLE "staff_profile" ADD CONSTRAINT "staff_profile_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_profile_link" ADD CONSTRAINT "staff_profile_link_staff_profile_id_fkey" FOREIGN KEY ("staff_profile_id") REFERENCES "staff_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_image" ADD CONSTRAINT "portfolio_image_staff_profile_id_fkey" FOREIGN KEY ("staff_profile_id") REFERENCES "staff_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
