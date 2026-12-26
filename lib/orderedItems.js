// The abilities whose items the site owner orders, capped per website and public only once the
// ability is live: Staff Profiles and FAQs, which share their cap, position, order and public gate.
const prisma = require('../prisma');
const { ServerError } = require('../errors');
const { MAX_STAFF_PROFILES } = require('../validation/staffProfile');
const { MAX_FAQS } = require('../validation/faq');
const { ownedWebsiteWhere } = require('./ownership');
const { AUDIT_ACTIONS, recordAuditEvent } = require('./audit');
const { ABILITY_ITEMS } = require('./abilities');
const { STAFF_PROFILE_SUMMARY_SELECT } = require('./staffProfiles');
const { FAQ_SUMMARY_SELECT } = require('./faqs');

const TOO_MANY_STAFF_PROFILES = `A website can have at most ${MAX_STAFF_PROFILES} staff profiles.`;
const TOO_MANY_FAQS = `A website can have at most ${MAX_FAQS} FAQs.`;
const STAFF_PROFILE_NOT_FOUND = 'Staff profile not found.';
const FAQ_NOT_FOUND = 'FAQ not found.';
const INVALID_ORDER = 'Invalid order.';

// Keyed by the ability's kind, which is also the website's relation to its items; the Prisma model
// and the restore's audit action are ABILITY_ITEMS' (lib/abilities.js). `tooMany` makes the 409
// when a create or a restore would pass `max`, and `notFound` the restore's 404.
const ORDERED_ITEMS = {
  staffProfiles: {
    max: MAX_STAFF_PROFILES,
    tooMany: () => new ServerError(409, TOO_MANY_STAFF_PROFILES),
    notFound: () => new ServerError(404, STAFF_PROFILE_NOT_FOUND),
    reordered: AUDIT_ACTIONS.STAFF_PROFILES_REORDERED,
    summarySelect: STAFF_PROFILE_SUMMARY_SELECT,
  },
  faqs: {
    max: MAX_FAQS,
    tooMany: () => new ServerError(409, TOO_MANY_FAQS),
    notFound: () => new ServerError(404, FAQ_NOT_FOUND),
    reordered: AUDIT_ACTIONS.FAQS_REORDERED,
    summarySelect: FAQ_SUMMARY_SELECT,
  },
};

// An order must name every one of the website's items that isn't deleted (`storedItems`), each
// once, else the 400. Stops an order dropping an item or moving another website's.
function assertWholeOrder(ids, storedItems) {
  const storedIds = new Set(storedItems.map((item) => item.id));
  const isEveryItemOnce =
    ids.length === storedIds.size &&
    new Set(ids).size === ids.length &&
    ids.every((id) => storedIds.has(id));
  if (!isEveryItemOnce) throw new ServerError(400, INVALID_ORDER);
}

// Throws the 409 when adding `adding` items would take the website past the most it can have
// (deleted ones not counted).
async function assertRoomForItems(tx, kind, websiteId, adding = 1) {
  const { max, tooMany } = ORDERED_ITEMS[kind];
  const { model } = ABILITY_ITEMS[kind];
  const count = await tx[model].count({ where: { websiteId, deletedAt: null } });
  if (count + adding > max) throw tooMany();
}

// The position after the website's last item: a new or restored item goes at the end.
async function nextPosition(tx, kind, websiteId) {
  const { _max } = await tx[ABILITY_ITEMS[kind].model].aggregate({
    where: { websiteId, deletedAt: null },
    _max: { position: true },
  });
  return _max.position === null ? 0 : _max.position + 1;
}

// The order route's work for either kind: the site owner's website (404 "Website not found."),
// `ids` every one of its items once (400 "Invalid order."), then one transaction sets each position
// to its index and writes one audit event on the website. Returns { websiteId, items }, the items'
// summaries in the new order.
async function reorderItems(req, kind, { websiteId, ids }) {
  const { reordered, summarySelect } = ORDERED_ITEMS[kind];
  const { model } = ABILITY_ITEMS[kind];
  const website = await prisma.website.findFirst({
    where: { id: websiteId, ...ownedWebsiteWhere(req.user.id) },
    select: { id: true, [kind]: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!website) throw new ServerError(404, 'Website not found.');
  assertWholeOrder(ids, website[kind]);

  const items = await prisma.$transaction(async (tx) => {
    for (const [position, id] of ids.entries()) {
      await tx[model].update({ where: { id }, data: { position }, select: { id: true } });
    }
    await recordAuditEvent(tx, req, {
      action: reordered,
      targetType: 'website',
      targetId: website.id,
      metadata: { websiteId: website.id },
    });
    return tx[model].findMany({
      where: { websiteId: website.id, deletedAt: null },
      orderBy: { position: 'asc' },
      select: summarySelect,
    });
  });
  return { websiteId: website.id, items };
}

// Whether a kind's items are public only once its ability is live (and on, and not removed), so
// setting it live revalidates the client website.
function isShownOnceLive(kind) {
  return kind in ORDERED_ITEMS;
}

// The public `where` for such items: the admin has set the ability live, and it is on and not
// removed.
function shownOnceLiveWhere(kind) {
  return {
    website: { abilities: { some: { kind, status: 'live', turnedOn: true, removedAt: null } } },
  };
}

module.exports = {
  ORDERED_ITEMS,
  assertRoomForItems,
  nextPosition,
  reorderItems,
  isShownOnceLive,
  shownOnceLiveWhere,
};
