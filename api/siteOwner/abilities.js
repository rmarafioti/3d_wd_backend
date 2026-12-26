// Site owner ability routes, mounted at /api/siteOwner/abilities: add an ability to a website,
// send or edit its request form, turn it on or off, and remove it.
const express = require('express');
const prisma = require('../../prisma');
const { ServerError } = require('../../errors');
const { validate } = require('../../validation/validate');
const { addAbilitySchema, turnedOnSchema } = require('../../validation/ability');
const { requestNoteSchema } = require('../../validation/fields');
const { ownedWebsiteWhere } = require('../../lib/ownership');
const { restoreCutoff } = require('../../lib/retention');
const {
  ABILITY_SELECT,
  ABILITY_ITEMS,
  findOwnedAbility,
  toAbility,
  hasAbilityPlacement,
  recordAbilityEvent,
} = require('../../lib/abilities');
const { AUDIT_ACTIONS, recordContentEvent } = require('../../lib/audit');
const revalidate = require('../../services/revalidate');
const sendRequestEmail = require('../../services/requestEmail');

const router = express.Router();

const ABILITY_NOT_FOUND = 'Ability not found.';
const WEBSITE_NOT_FOUND = 'Website not found.';
const ALREADY_ADDED = 'This ability has already been added.';
const ALREADY_REQUESTED = 'This ability has already been requested.';
const NOT_LIVE = 'This ability can be turned on or off once it is live.';
const POSTS_STAY = "Posts can't be removed.";
const GALLERIES_PER_GALLERY = 'Photo Galleries are requested one gallery at a time.';
const NOT_REQUESTED = "This ability hasn't been requested yet.";

// Soft-deletes or restores the ability's items (`where` picks them) with one event each, inside the
// caller's transaction.
async function setItemsDeletedAt(tx, req, kind, where, data, action) {
  const { model } = ABILITY_ITEMS[kind];
  const items = await tx[model].findMany({ where, select: { id: true, websiteId: true } });
  await tx[model].updateMany({ where: { id: { in: items.map((item) => item.id) } }, data });
  for (const item of items) {
    await recordContentEvent(tx, req, action, model, item);
  }
}

// A first add, or an add more than 30 days after a removal, once the items it deleted are gone for
// good. The ability keeps its status, switch, placement and frame: removing it never unwired its
// code. A Staff Profiles frame is set here, on the first add only.
async function addAbility(tx, req, websiteId, input, removed) {
  const ability = removed
    ? await tx.websiteAbility.update({
        where: { id: removed.id },
        data: { removedAt: null },
        select: ABILITY_SELECT,
      })
    : await tx.websiteAbility.create({
        data: { websiteId, kind: input.kind, frame: input.frame },
        select: ABILITY_SELECT,
      });
  await recordAbilityEvent(tx, req, AUDIT_ACTIONS.ABILITY_ADDED, ability);
  return ability;
}

// An add within 30 days of a removal: the items the removal deleted (stamped with its exact time,
// so items deleted one by one before it stay deleted) come back, and the ability keeps the status,
// switch, placement and frame it had.
async function restoreAbility(tx, req, removed) {
  await setItemsDeletedAt(
    tx,
    req,
    removed.kind,
    { websiteId: removed.websiteId, deletedAt: removed.removedAt },
    { deletedAt: null },
    ABILITY_ITEMS[removed.kind].restored,
  );
  const ability = await tx.websiteAbility.update({
    where: { id: removed.id },
    data: { removedAt: null },
    select: ABILITY_SELECT,
  });
  await recordAbilityEvent(tx, req, AUDIT_ACTIONS.ABILITY_RESTORED, ability);
  return ability;
}

// Saves the ability's request note and puts its placement to requested, for the admin to place (or
// move) its posts, staff profiles or FAQs on the client website. Its status is left as it is.
function saveRequest(req, ability, requestNote, action) {
  return prisma.$transaction(async (tx) => {
    const requested = await tx.websiteAbility.update({
      where: { id: ability.id },
      data: { placement: 'requested', requestNote, requestedAt: new Date() },
      select: ABILITY_SELECT,
    });
    await recordAbilityEvent(tx, req, action, requested);
    return requested;
  });
}

// POST /api/siteOwner/abilities — add an ability to one of the site owner's websites.
router.post('/', async (req, res) => {
  const input = validate(addAbilitySchema, req.body ?? {});

  const website = await prisma.website.findFirst({
    where: { id: input.websiteId, ...ownedWebsiteWhere(req.user.id) },
    select: { id: true },
  });
  if (!website) throw new ServerError(404, WEBSITE_NOT_FOUND);

  // One row per website and kind: a removed ability is the same row, added back.
  const existing = await prisma.websiteAbility.findUnique({
    where: { websiteId_kind: { websiteId: website.id, kind: input.kind } },
    select: ABILITY_SELECT,
  });
  if (existing && existing.removedAt === null) throw new ServerError(409, ALREADY_ADDED);

  const canRestore = existing !== null && existing.removedAt > restoreCutoff();

  let ability;
  try {
    ability = await prisma.$transaction((tx) =>
      canRestore
        ? restoreAbility(tx, req, existing)
        : addAbility(tx, req, website.id, input, existing),
    );
  } catch (err) {
    // Safety net: a concurrent add created the row after the check above.
    if (err.code === 'P2002') throw new ServerError(409, ALREADY_ADDED);
    throw err;
  }

  res.status(201).json({ data: toAbility(ability) });
  // Restored items return to the client website. A plain add shows nothing new there.
  if (canRestore) revalidate(website.id, { ability: ability.kind });
});

// POST /api/siteOwner/abilities/:id/request — the request form for posts, staff profiles or FAQs:
// where on the client website they should appear. Sent once, after the first one; deleting
// every one never asks for it again, and the site owner changes it with the PATCH below. Moves the
// placement to requested for the admin to place them. Photo Galleries are requested per gallery
// instead (./galleries.js).
router.post('/:id/request', async (req, res) => {
  const input = validate(requestNoteSchema, req.body ?? {});

  const ability = await findOwnedAbility(req.user.id, req.params.id);
  if (!ability) throw new ServerError(404, ABILITY_NOT_FOUND);
  if (!hasAbilityPlacement(ability.kind)) throw new ServerError(409, GALLERIES_PER_GALLERY);
  if (ability.placement !== null) throw new ServerError(409, ALREADY_REQUESTED);

  const updated = await saveRequest(
    req,
    ability,
    input.requestNote,
    AUDIT_ACTIONS.ABILITY_REQUESTED,
  );

  res.json({ data: toAbility(updated) });
  sendRequestEmail(ability.websiteId, { siteOwnerId: req.user.id, abilityId: ability.id });
});

// PATCH /api/siteOwner/abilities/:id/request — the site owner changed their mind about where posts,
// staff profiles or FAQs should go, live or not. Replaces the note and puts the placement back to
// requested, so the admin's pill marks it until the component is moved and set live.
router.patch('/:id/request', async (req, res) => {
  const input = validate(requestNoteSchema, req.body ?? {});

  const ability = await findOwnedAbility(req.user.id, req.params.id);
  if (!ability) throw new ServerError(404, ABILITY_NOT_FOUND);
  if (!hasAbilityPlacement(ability.kind)) throw new ServerError(409, GALLERIES_PER_GALLERY);
  if (!ability.requestedAt) throw new ServerError(409, NOT_REQUESTED);

  const updated = await saveRequest(
    req,
    ability,
    input.requestNote,
    AUDIT_ACTIONS.ABILITY_REQUEST_UPDATED,
  );

  res.json({ data: toAbility(updated) });
  sendRequestEmail(ability.websiteId, {
    siteOwnerId: req.user.id,
    abilityId: ability.id,
    isUpdate: true,
  });
});

// PATCH /api/siteOwner/abilities/:id/turnedOn — the site owner's On / Off switch, once the ability
// is live. Off hides its content from the public API; the site owner can still edit it.
router.patch('/:id/turnedOn', async (req, res) => {
  const { turnedOn } = validate(turnedOnSchema, req.body ?? {});

  const ability = await findOwnedAbility(req.user.id, req.params.id);
  if (!ability) throw new ServerError(404, ABILITY_NOT_FOUND);
  if (ability.status !== 'live') throw new ServerError(409, NOT_LIVE);
  // Already as asked: nothing changes, so no event and no revalidation.
  if (ability.turnedOn === turnedOn) return res.json({ data: toAbility(ability) });

  const action = turnedOn ? AUDIT_ACTIONS.ABILITY_TURNED_ON : AUDIT_ACTIONS.ABILITY_TURNED_OFF;
  const updated = await prisma.$transaction(async (tx) => {
    const switched = await tx.websiteAbility.update({
      where: { id: ability.id },
      data: { turnedOn },
      select: ABILITY_SELECT,
    });
    await recordAbilityEvent(tx, req, action, switched);
    return switched;
  });

  res.json({ data: toAbility(updated) });
  revalidate(ability.websiteId, { ability: ability.kind });
});

// DELETE /api/siteOwner/abilities/:id — remove Photo Galleries, Staff Profiles or FAQs from the
// website. Its galleries, profiles or FAQs are deleted with the same time stamped on the ability,
// so adding it back within 30 days can restore exactly those; after that the upload cleanup deletes
// their images (services/sweepUploads.js). Go-live dates are cleared, so an item that comes back
// with the ability never publishes by surprise.
router.delete('/:id', async (req, res) => {
  const ability = await findOwnedAbility(req.user.id, req.params.id);
  if (!ability) throw new ServerError(404, ABILITY_NOT_FOUND);
  if (ability.kind === 'posts') throw new ServerError(409, POSTS_STAY);

  const removedAt = new Date();
  const items = ABILITY_ITEMS[ability.kind];
  const removedData = items.hasGoLiveDate
    ? { deletedAt: removedAt, publishAt: null }
    : { deletedAt: removedAt };
  await prisma.$transaction(async (tx) => {
    await setItemsDeletedAt(
      tx,
      req,
      ability.kind,
      { websiteId: ability.websiteId, deletedAt: null },
      removedData,
      items.deleted,
    );
    const removed = await tx.websiteAbility.update({
      where: { id: ability.id },
      data: { removedAt },
      select: ABILITY_SELECT,
    });
    await recordAbilityEvent(tx, req, AUDIT_ACTIONS.ABILITY_REMOVED, removed);
  });

  res.status(204).end();
  revalidate(ability.websiteId, { ability: ability.kind });
});

module.exports = router;
