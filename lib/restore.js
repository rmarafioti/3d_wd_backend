// Restoring a site owner's deleted post, gallery or staff profile from Recently Deleted, each in
// its own transaction: the restorable check, a gallery's name, a profile's cap, the audit event.
const prisma = require('../prisma');
const { ServerError } = require('../errors');
const { AUDIT_ACTIONS, recordContentEvent } = require('./audit');
const {
  restorablePostWhere,
  restorableGalleryWhere,
  restorableStaffProfileWhere,
} = require('./ownership');
const { assertRoomForProfile, nextPosition } = require('./staffProfiles');
const { assertNameAvailable } = require('./galleryNames');
const { retryOnClash } = require('./retry');

const POST_NOT_FOUND = 'Post not found.';
const GALLERY_NOT_FOUND = 'Gallery not found.';
const STAFF_PROFILE_NOT_FOUND = 'Staff profile not found.';

// Brings back a post the account deleted in the last 30 days, with its body, images and status;
// posts placement is left as it is. Returns { id, websiteId }, or throws the 404.
async function restorePost(req, postId) {
  const post = await prisma.post.findFirst({
    where: { id: postId, ...restorablePostWhere(req.user.id) },
    select: { id: true, websiteId: true },
  });
  if (!post) throw new ServerError(404, POST_NOT_FOUND);

  await prisma.$transaction(async (tx) => {
    await recordContentEvent(tx, req, AUDIT_ACTIONS.POST_RESTORED, 'post', post);
    await tx.post.update({
      where: { id: post.id },
      data: { deletedAt: null },
      select: { id: true },
    });
  });
  return post;
}

// Brings back a gallery the account deleted in the last 30 days, with its images, crops, status and
// placement. Serializable, as a create is, since it takes its name back: a gallery created since
// with that name throws the 409. Returns { id, websiteId }, or throws the 404.
async function restoreGallery(req, galleryId) {
  const gallery = await prisma.gallery.findFirst({
    where: { id: galleryId, ...restorableGalleryWhere(req.user.id) },
    select: { id: true, websiteId: true, galleryName: true },
  });
  if (!gallery) throw new ServerError(404, GALLERY_NOT_FOUND);

  await retryOnClash(() =>
    prisma.$transaction(
      async (tx) => {
        await assertNameAvailable(tx, gallery.websiteId, gallery.galleryName, gallery.id);
        await recordContentEvent(tx, req, AUDIT_ACTIONS.GALLERY_RESTORED, 'gallery', gallery);
        await tx.gallery.update({
          where: { id: gallery.id },
          data: { deletedAt: null },
          select: { id: true },
        });
      },
      { isolationLevel: 'Serializable' },
    ),
  );
  return { id: gallery.id, websiteId: gallery.websiteId };
}

// Brings back a staff profile the account deleted in the last 30 days, with its photo, links,
// portfolio and status, last on the team page. Serializable, as a create is, so it can't pass the
// website's cap or take a position beside a create: a website already full throws the 409.
// Returns { id, websiteId }, or throws the 404.
async function restoreStaffProfile(req, staffProfileId) {
  const profile = await prisma.staffProfile.findFirst({
    where: { id: staffProfileId, ...restorableStaffProfileWhere(req.user.id) },
    select: { id: true, websiteId: true },
  });
  if (!profile) throw new ServerError(404, STAFF_PROFILE_NOT_FOUND);

  await retryOnClash(() =>
    prisma.$transaction(
      async (tx) => {
        await assertRoomForProfile(tx, profile.websiteId);
        const position = await nextPosition(tx, profile.websiteId);
        await recordContentEvent(
          tx,
          req,
          AUDIT_ACTIONS.STAFF_PROFILE_RESTORED,
          'staffProfile',
          profile,
        );
        await tx.staffProfile.update({
          where: { id: profile.id },
          data: { deletedAt: null, position },
          select: { id: true },
        });
      },
      { isolationLevel: 'Serializable' },
    ),
  );
  return profile;
}

module.exports = { restorePost, restoreGallery, restoreStaffProfile };
