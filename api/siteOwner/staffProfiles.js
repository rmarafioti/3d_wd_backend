// Site owner staff profile routes, mounted at /api/siteOwner/staffProfiles: create one or a whole
// staff, read, edit, draft or publish, set a publish date, delete, and order the team page.
const express = require('express');
const prisma = require('../../prisma');
const { ServerError } = require('../../errors');
const { validate } = require('../../validation/validate');
const {
  createStaffProfileSchema,
  createStaffProfilesSchema,
  updateStaffProfileSchema,
  staffProfileStatusSchema,
  staffProfileOrderSchema,
} = require('../../validation/staffProfile');
const { publishAtSchema, assertPublishAtAllowed } = require('../../validation/fields');
const { ownedWebsiteWhere, assertOwnImages, assertImagesInFolder } = require('../../lib/ownership');
const { retryOnClash } = require('../../lib/retry');
const { findFreeSlug } = require('../../lib/slug');
const { toCropColumns, toCrop } = require('../../lib/galleryImages');
const {
  PHOTO_SELECT,
  STAFF_PROFILE_SUMMARY_SELECT,
  PORTFOLIO_SELECT,
  LINKS_SELECT,
  assertPhotoFrame,
  assertRoomForProfile,
  nextPosition,
  toPhotoColumns,
  toPhoto,
  toStaffProfileSummary,
  staffProfileCrops,
} = require('../../lib/staffProfiles');
const { AUDIT_ACTIONS, recordAuditEvent, recordContentEvent } = require('../../lib/audit');
const { toStatusData } = require('../../lib/status');
const revalidate = require('../../services/revalidate');
const createCrops = require('../../services/createCrops');

const router = express.Router();

const STAFF_PROFILE_NOT_FOUND = 'Staff profile not found.';
const WEBSITE_NOT_FOUND = 'Website not found.';
const ADD_STAFF_PROFILES_FIRST = 'Add Staff Profiles to this website first.';
const INVALID_ORDER = 'Invalid order.';

const STAFF_PROFILE_SELECT = {
  id: true,
  websiteId: true,
  slug: true,
  name: true,
  bio: true,
  email: true,
  emailText: true,
  ...PHOTO_SELECT,
  status: true,
  publishAt: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  website: { select: { websiteName: true } },
  links: LINKS_SELECT,
  portfolio: PORTFOLIO_SELECT,
};

// The website's Staff Profiles ability, for its frame. Removed, it is as if never added.
const STAFF_PROFILES_ABILITY = {
  where: { kind: 'staffProfiles', removedAt: null },
  select: { frame: true },
};

function findOwnedStaffProfile(accountId, staffProfileId, select) {
  return prisma.staffProfile.findFirst({
    where: { id: staffProfileId, deletedAt: null, website: ownedWebsiteWhere(accountId) },
    select,
  });
}

// Prisma row (selected with STAFF_PROFILE_SELECT) → the contract's StaffProfile shape.
function toStaffProfile(profile) {
  return {
    id: profile.id,
    websiteId: profile.websiteId,
    websiteName: profile.website.websiteName,
    name: profile.name,
    slug: profile.slug,
    bio: profile.bio,
    email: profile.email,
    emailText: profile.emailText,
    photo: toPhoto(profile),
    links: profile.links,
    status: profile.status,
    publishAt: profile.publishAt,
    publishedAt: profile.publishedAt,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    portfolio: profile.portfolio.map((image) => ({
      id: image.id,
      src: image.src,
      width: image.width,
      height: image.height,
      altText: image.altText,
      caption: image.caption,
      thumbnailCrop: toCrop(image, 'thumbnail'),
      mobileCrop: toCrop(image, 'mobile'),
    })),
  };
}

// The profile's fields the create and edit forms both write.
function toProfileData(input) {
  return {
    name: input.name,
    bio: input.bio,
    email: input.email,
    // The words belong to the email link: without an email they are dropped, not refused.
    emailText: input.email ? input.emailText : null,
    ...toPhotoColumns(input.photo),
    publishAt: input.publishAt,
  };
}

// Writes a profile's links inside a transaction, in list order. Links have no ids: an edit
// replaces them all.
async function writeLinks(tx, staffProfileId, links) {
  await tx.staffProfileLink.createMany({
    data: links.map((link, position) => ({ ...link, position, staffProfileId })),
  });
}

// Writes a profile's portfolio inside a transaction, in list order: an image with an id is updated
// (its position included), one without is inserted.
async function writePortfolio(tx, staffProfileId, images) {
  for (const [position, { id, thumbnailCrop, mobileCrop, ...image }] of images.entries()) {
    const data = { ...image, position, ...toCropColumns({ thumbnailCrop, mobileCrop }) };
    if (id) {
      await tx.portfolioImage.update({ where: { id }, data });
      continue;
    }
    await tx.portfolioImage.create({ data: { ...data, staffProfileId } });
  }
}

// Inserts one profile with its links, portfolio and audit event at `position`, inside the
// caller's transaction. Its slug is drawn here, so it sees the profiles inserted before it.
async function insertStaffProfile(tx, req, websiteId, input, position) {
  const created = await tx.staffProfile.create({
    data: {
      websiteId,
      slug: await findFreeSlug(tx.staffProfile, websiteId, input.name),
      position,
      ...toProfileData(input),
      publishAt: input.publishAt ?? null,
      status: input.status,
      publishedAt: input.status === 'published' ? new Date() : null,
    },
    select: { id: true, websiteId: true },
  });
  await writeLinks(tx, created.id, input.links);
  await writePortfolio(tx, created.id, input.portfolio);
  await recordContentEvent(tx, req, AUDIT_ACTIONS.STAFF_PROFILE_CREATED, 'staffProfile', created);
  return created.id;
}

// Profiles in list order after the website's last one, each with its links and portfolio, in one
// transaction: if any insert fails nothing is saved. Serializable, so two creates at once can't
// both pass the cap or take one position: Postgres fails one, and the retry (retryOnClash) runs it
// again. Returns them in order.
function createStaffProfiles(req, websiteId, profiles) {
  return prisma.$transaction(
    async (tx) => {
      await assertRoomForProfile(tx, websiteId, profiles.length);
      const first = await nextPosition(tx, websiteId);
      const ids = [];
      for (const [index, profile] of profiles.entries()) {
        ids.push(await insertStaffProfile(tx, req, websiteId, profile, first + index));
      }
      return tx.staffProfile.findMany({
        where: { id: { in: ids } },
        orderBy: { position: 'asc' },
        select: STAFF_PROFILE_SELECT,
      });
    },
    { isolationLevel: 'Serializable' },
  );
}

// The site owner's website a create is for, with its Staff Profiles frame: 404 when it isn't
// theirs, 403 without the ability. Then every photo's crop has the frame's shape (its message on
// photo.crop, or on profiles.N.photo.crop when `listPath` names the list) and every image is in the
// website's folder.
async function findWebsiteForCreate(req, websiteId, profiles, listPath = '') {
  const website = await prisma.website.findFirst({
    where: { id: websiteId, ...ownedWebsiteWhere(req.user.id) },
    select: { id: true, mediaFolder: true, abilities: STAFF_PROFILES_ABILITY },
  });
  if (!website) throw new ServerError(404, WEBSITE_NOT_FOUND);
  const [ability] = website.abilities;
  if (!ability) throw new ServerError(403, ADD_STAFF_PROFILES_FIRST);

  for (const [index, profile] of profiles.entries()) {
    assertPhotoFrame(profile.photo, ability.frame, listPath && `${listPath}.${index}.`);
  }
  const images = profiles.flatMap((profile) => [profile.photo, ...profile.portfolio]);
  assertImagesInFolder(images.filter(Boolean), website.mediaFolder);
  return website;
}

// POST /api/siteOwner/staffProfiles — create a staff profile, last on the team page.
router.post('/', async (req, res) => {
  const input = validate(createStaffProfileSchema, req.body ?? {});

  const website = await findWebsiteForCreate(req, input.websiteId, [input]);
  const [profile] = await retryOnClash(() => createStaffProfiles(req, website.id, [input]));

  const data = toStaffProfile(profile);
  res.status(201).json({ data });
  // After commit and after responding; never awaited, never throws. The crops are made first, so
  // the revalidated page's first visitor finds them (services/createCrops.js).
  createCrops(website.id, staffProfileCrops(data)).then(() =>
    revalidate(website.id, { staffProfileId: profile.id }),
  );
});

// POST /api/siteOwner/staffProfiles/batch — Create Staff Profiles: its first 1 to 5 members in
// one save, all or nothing, in list order after any profiles the website has. One status and
// go-live date for them all.
router.post('/batch', async (req, res) => {
  const { websiteId, status, publishAt, profiles } = validate(
    createStaffProfilesSchema,
    req.body ?? {},
  );

  const website = await findWebsiteForCreate(req, websiteId, profiles, 'profiles');
  const withStatus = profiles.map((profile) => ({ ...profile, status, publishAt }));
  const created = await retryOnClash(() => createStaffProfiles(req, website.id, withStatus));

  const data = created.map(toStaffProfile);
  res.status(201).json({ data });
  // The team page gains several profiles at once, so the ability's pages are revalidated, once
  // every profile's crops are made.
  createCrops(website.id, data.flatMap(staffProfileCrops)).then(() =>
    revalidate(website.id, { ability: 'staffProfiles' }),
  );
});

// PATCH /api/siteOwner/staffProfiles/order — the team page's order: the website's profiles, every
// one of them once, first to last.
router.patch('/order', async (req, res) => {
  const input = validate(staffProfileOrderSchema, req.body ?? {});

  const website = await prisma.website.findFirst({
    where: { id: input.websiteId, ...ownedWebsiteWhere(req.user.id) },
    select: { id: true, staffProfiles: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!website) throw new ServerError(404, WEBSITE_NOT_FOUND);

  const storedIds = new Set(website.staffProfiles.map((profile) => profile.id));
  const isEveryProfileOnce =
    input.ids.length === storedIds.size &&
    new Set(input.ids).size === input.ids.length &&
    input.ids.every((id) => storedIds.has(id));
  if (!isEveryProfileOnce) throw new ServerError(400, INVALID_ORDER);

  const profiles = await prisma.$transaction(async (tx) => {
    for (const [position, id] of input.ids.entries()) {
      await tx.staffProfile.update({ where: { id }, data: { position }, select: { id: true } });
    }
    await recordAuditEvent(tx, req, {
      action: AUDIT_ACTIONS.STAFF_PROFILES_REORDERED,
      targetType: 'website',
      targetId: website.id,
      metadata: { websiteId: website.id },
    });
    return tx.staffProfile.findMany({
      where: { websiteId: website.id, deletedAt: null },
      orderBy: { position: 'asc' },
      select: STAFF_PROFILE_SUMMARY_SELECT,
    });
  });

  res.json({ data: profiles.map(toStaffProfileSummary) });
  // The whole team page changes, so the ability's pages are revalidated, not one profile's.
  revalidate(website.id, { ability: 'staffProfiles' });
});

// GET /api/siteOwner/staffProfiles/:id — one staff profile with its links and portfolio.
router.get('/:id', async (req, res) => {
  const profile = await findOwnedStaffProfile(req.user.id, req.params.id, STAFF_PROFILE_SELECT);
  if (!profile) throw new ServerError(404, STAFF_PROFILE_NOT_FOUND);
  res.json({ data: toStaffProfile(profile) });
});

// PATCH /api/siteOwner/staffProfiles/:id — full edit form: the profile's fields, its links and its
// complete portfolio. websiteId, status, slug and position can't be changed here; publishAt is
// left as it is when it isn't sent.
router.patch('/:id', async (req, res) => {
  const input = validate(updateStaffProfileSchema, req.body ?? {});

  const profile = await findOwnedStaffProfile(req.user.id, req.params.id, {
    id: true,
    websiteId: true,
    status: true,
    publishAt: true,
    website: { select: { mediaFolder: true, abilities: STAFF_PROFILES_ABILITY } },
    portfolio: { select: { id: true } },
  });
  if (!profile) throw new ServerError(404, STAFF_PROFILE_NOT_FOUND);
  // Removing the ability deletes its profiles, so this holds only if the two cross mid-request.
  const [ability] = profile.website.abilities;
  if (!ability) throw new ServerError(403, ADD_STAFF_PROFILES_FIRST);

  assertPublishAtAllowed(input.publishAt, profile);
  assertPhotoFrame(input.photo, ability.frame);
  assertOwnImages(input.portfolio, profile.portfolio);
  assertImagesInFolder(
    [input.photo, ...input.portfolio].filter(Boolean),
    profile.website.mediaFolder,
  );
  const keptImageIds = input.portfolio.filter((image) => image.id).map((image) => image.id);

  // The links are replaced, portfolio images missing from the list are deleted, then
  // writePortfolio updates the kept ones in their new order and inserts the new ones. If any part
  // fails, nothing is changed.
  const updated = await prisma.$transaction(async (tx) => {
    await tx.staffProfile.update({ where: { id: profile.id }, data: toProfileData(input) });
    await tx.staffProfileLink.deleteMany({ where: { staffProfileId: profile.id } });
    await writeLinks(tx, profile.id, input.links);
    await tx.portfolioImage.deleteMany({
      where: { staffProfileId: profile.id, id: { notIn: keptImageIds } },
    });
    await writePortfolio(tx, profile.id, input.portfolio);
    await recordContentEvent(tx, req, AUDIT_ACTIONS.STAFF_PROFILE_UPDATED, 'staffProfile', profile);
    return tx.staffProfile.findUnique({ where: { id: profile.id }, select: STAFF_PROFILE_SELECT });
  });

  const data = toStaffProfile(updated);
  res.json({ data });
  // Every crop is sent, changed or not: Cloudinary skips one it already has.
  createCrops(profile.websiteId, staffProfileCrops(data)).then(() =>
    revalidate(profile.websiteId, { staffProfileId: profile.id }),
  );
});

// PATCH /api/siteOwner/staffProfiles/:id/status — set a profile to draft or published. A draft
// keeps its place in the order and is hidden from the client website. Publishing by hand clears a
// go-live date.
router.patch('/:id/status', async (req, res) => {
  const { status } = validate(staffProfileStatusSchema, req.body ?? {});

  const profile = await findOwnedStaffProfile(req.user.id, req.params.id, {
    id: true,
    websiteId: true,
    status: true,
  });
  if (!profile) throw new ServerError(404, STAFF_PROFILE_NOT_FOUND);

  const action =
    status === 'published'
      ? AUDIT_ACTIONS.STAFF_PROFILE_PUBLISHED
      : AUDIT_ACTIONS.STAFF_PROFILE_DRAFTED;
  const updated = await prisma.$transaction(async (tx) => {
    await recordContentEvent(tx, req, action, 'staffProfile', profile);
    return tx.staffProfile.update({
      where: { id: profile.id },
      data: toStatusData(status, profile.status),
      select: STAFF_PROFILE_SELECT,
    });
  });

  res.json({ data: toStaffProfile(updated) });
  revalidate(profile.websiteId, { staffProfileId: profile.id });
});

// PATCH /api/siteOwner/staffProfiles/:id/publishAt — set or clear a draft's go-live date from the
// profile's page, without the full edit form. Only a draft has one, so there is no revalidation.
router.patch('/:id/publishAt', async (req, res) => {
  const input = validate(publishAtSchema, req.body ?? {});

  const profile = await findOwnedStaffProfile(req.user.id, req.params.id, {
    id: true,
    websiteId: true,
    status: true,
    publishAt: true,
  });
  if (!profile) throw new ServerError(404, STAFF_PROFILE_NOT_FOUND);

  assertPublishAtAllowed(input.publishAt, profile);

  const updated = await prisma.$transaction(async (tx) => {
    await recordContentEvent(tx, req, AUDIT_ACTIONS.STAFF_PROFILE_UPDATED, 'staffProfile', profile);
    return tx.staffProfile.update({
      where: { id: profile.id },
      data: { publishAt: input.publishAt },
      select: STAFF_PROFILE_SELECT,
    });
  });

  res.json({ data: toStaffProfile(updated) });
});

// DELETE /api/siteOwner/staffProfiles/:id — soft delete: stamps deletedAt, so the profile, its
// main photo and portfolio leave the client website together but stay in the database. The upload
// cleanup deletes its images 30 days later (services/sweepUploads.js).
router.delete('/:id', async (req, res) => {
  const profile = await findOwnedStaffProfile(req.user.id, req.params.id, {
    id: true,
    websiteId: true,
  });
  if (!profile) throw new ServerError(404, STAFF_PROFILE_NOT_FOUND);

  await prisma.$transaction(async (tx) => {
    await recordContentEvent(tx, req, AUDIT_ACTIONS.STAFF_PROFILE_DELETED, 'staffProfile', profile);
    await tx.staffProfile.update({
      where: { id: profile.id },
      data: { deletedAt: new Date(), publishAt: null },
    });
  });

  res.status(204).end();
  revalidate(profile.websiteId, { staffProfileId: profile.id });
});

module.exports = router;
