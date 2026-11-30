-- A Staff Profiles ability always has its frame: every main photo's crop is checked against it,
-- so a row without one (made by hand) would fail every save with a photo. Prisma can't express a
-- CHECK constraint, so it lives only here.
ALTER TABLE "website_ability" ADD CONSTRAINT "website_ability_staff_profiles_frame_check"
  CHECK ("kind" <> 'staffProfiles' OR "frame" IS NOT NULL);
