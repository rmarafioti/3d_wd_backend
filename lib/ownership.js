// The site owner ownership checks shared by the post, gallery and staff profile routes (CLAUDE.md →
// Role Ownership Check Rule): the owned website and content, restorable items, own images.
const { ServerError } = require('../errors');
const { isInFolder } = require('./cloudinary');
const { restoreCutoff } = require('./retention');

const INVALID_IMAGE = 'Invalid image.';

// The Prisma `where` for "an active website linked to this account".
function ownedWebsiteWhere(accountId) {
  return { active: true, accountWebsites: { some: { accountId } } };
}

// A post, gallery or staff profile (`model` is prisma.post, prisma.gallery or prisma.staffProfile)
// that isn't deleted, on an active website linked to this account, or null: the caller answers 404.
function findOwnedContent(model, accountId, id, select) {
  return model.findFirst({
    where: { id, deletedAt: null, website: ownedWebsiteWhere(accountId) },
    select,
  });
}

// The account's posts deleted in the last 30 days, which Restore a Post and Recently Deleted read.
function restorablePostWhere(accountId) {
  return { deletedAt: { gt: restoreCutoff() }, website: ownedWebsiteWhere(accountId) };
}

// The account's items of an ability's kind deleted in the last 30 days, on a website that still
// has that ability: items deleted by removing it come back by adding it again, not one at a time.
function restorableAbilityItemWhere(accountId, kind) {
  return {
    deletedAt: { gt: restoreCutoff() },
    website: { ...ownedWebsiteWhere(accountId), abilities: { some: { kind, removedAt: null } } },
  };
}

// The account's restorable galleries, on a website that still has Photo Galleries.
function restorableGalleryWhere(accountId) {
  return restorableAbilityItemWhere(accountId, 'galleries');
}

// The account's restorable staff profiles, on a website that still has Staff Profiles.
function restorableStaffProfileWhere(accountId) {
  return restorableAbilityItemWhere(accountId, 'staffProfiles');
}

// Every image id sent on an edit must already belong to the item being edited, and
// appear only once. Stops a site owner editing another item's images by guessing ids.
function assertOwnImages(images, storedImages) {
  const storedIds = new Set(storedImages.map((image) => image.id));
  const seen = new Set();
  for (const { id } of images) {
    if (id === undefined) continue;
    if (!storedIds.has(id) || seen.has(id)) {
      throw new ServerError(400, INVALID_IMAGE);
    }
    seen.add(id);
  }
}

// Every image src must be a Cloudinary upload in the website's own folder (lib/cloudinary.js).
// Stops a post, gallery or staff profile showing an image from anywhere else, including another
// website's folder.
function assertImagesInFolder(images, mediaFolder) {
  if (images.some((image) => !isInFolder(image.src, mediaFolder))) {
    throw new ServerError(400, INVALID_IMAGE);
  }
}

module.exports = {
  ownedWebsiteWhere,
  findOwnedContent,
  restorablePostWhere,
  restorableGalleryWhere,
  restorableStaffProfileWhere,
  assertOwnImages,
  assertImagesInFolder,
};
