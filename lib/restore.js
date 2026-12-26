// Restoring a site owner's deleted post, gallery, staff profile or FAQ, each in its own
// transaction: the restorable check, a gallery's name or the website's cap, the audit event.
const prisma = require('../prisma');
const { ServerError } = require('../errors');
const { AUDIT_ACTIONS, recordContentEvent } = require('./audit');
const { restorablePostWhere, restorableAbilityItemWhere } = require('./ownership');
const { ABILITY_ITEMS } = require('./abilities');
const { ORDERED_ITEMS, assertRoomForItems, nextPosition } = require('./orderedItems');
const { assertNameAvailable } = require('./galleryNames');
const { retryOnClash } = require('./retry');

const POST_NOT_FOUND = 'Post not found.';
const GALLERY_NOT_FOUND = 'Gallery not found.';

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
    where: { id: galleryId, ...restorableAbilityItemWhere(req.user.id, 'galleries') },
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

// Brings back a staff profile or FAQ (`kind` is its ability, staffProfiles or faqs) the account
// deleted in the last 30 days, with everything it had and its status, last in the site owner's
// order. Serializable, as a create is, so it can't pass the website's cap or take a position beside
// a create: a website already full throws the 409. Returns { id, websiteId }, or throws the 404.
async function restoreOrderedItem(req, kind, id) {
  const { notFound } = ORDERED_ITEMS[kind];
  const { model, restored } = ABILITY_ITEMS[kind];
  const item = await prisma[model].findFirst({
    where: { id, ...restorableAbilityItemWhere(req.user.id, kind) },
    select: { id: true, websiteId: true },
  });
  if (!item) throw notFound();

  await retryOnClash(() =>
    prisma.$transaction(
      async (tx) => {
        await assertRoomForItems(tx, kind, item.websiteId);
        const position = await nextPosition(tx, kind, item.websiteId);
        await recordContentEvent(tx, req, restored, model, item);
        await tx[model].update({
          where: { id: item.id },
          data: { deletedAt: null, position },
          select: { id: true },
        });
      },
      { isolationLevel: 'Serializable' },
    ),
  );
  return item;
}

module.exports = { restorePost, restoreGallery, restoreOrderedItem };
