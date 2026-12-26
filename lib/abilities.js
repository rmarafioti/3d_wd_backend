// Shared by the site owner's and the admin's ability routes: the Ability shape, the owned-ability
// lookup, what each kind holds and where its placement is, and the ability audit event.
const prisma = require('../prisma');
const { ownedWebsiteWhere } = require('./ownership');
const { AUDIT_ACTIONS, recordAuditEvent } = require('./audit');

// The items an ability holds, which removing it deletes and adding it back within 30 days
// restores. Posts can't be removed, so they have none here. `hasGoLiveDate` items have a
// publishAt, which removing them clears.
const ABILITY_ITEMS = {
  galleries: {
    model: 'gallery',
    hasGoLiveDate: true,
    deleted: AUDIT_ACTIONS.GALLERY_DELETED,
    restored: AUDIT_ACTIONS.GALLERY_RESTORED,
  },
  staffProfiles: {
    model: 'staffProfile',
    hasGoLiveDate: true,
    deleted: AUDIT_ACTIONS.STAFF_PROFILE_DELETED,
    restored: AUDIT_ACTIONS.STAFF_PROFILE_RESTORED,
  },
  faqs: {
    model: 'faq',
    hasGoLiveDate: false,
    deleted: AUDIT_ACTIONS.FAQ_DELETED,
    restored: AUDIT_ACTIONS.FAQ_RESTORED,
  },
};

const ABILITY_SELECT = {
  id: true,
  websiteId: true,
  kind: true,
  status: true,
  turnedOn: true,
  placement: true,
  frame: true,
  requestNote: true,
  requestedAt: true,
  removedAt: true,
  createdAt: true,
  updatedAt: true,
};

// An ability the site owner has: its website is theirs and active, and it isn't removed.
function findOwnedAbility(accountId, abilityId) {
  return prisma.websiteAbility.findFirst({
    where: { id: abilityId, removedAt: null, website: ownedWebsiteWhere(accountId) },
    select: ABILITY_SELECT,
  });
}

// Prisma row (selected with ABILITY_SELECT) → the contract's Ability shape.
function toAbility(ability) {
  return {
    id: ability.id,
    kind: ability.kind,
    status: ability.status,
    turnedOn: ability.turnedOn,
    placement: ability.placement,
    frame: ability.frame,
    requestNote: ability.requestNote,
    requestedAt: ability.requestedAt,
    createdAt: ability.createdAt,
    updatedAt: ability.updatedAt,
  };
}

// Posts, staff profiles and FAQs are placed once, on the ability, since they all go in one place on
// the client website; each gallery is placed on its own.
function hasAbilityPlacement(kind) {
  return kind !== 'galleries';
}

// `ability` is the row after the change, selected with ABILITY_SELECT.
function recordAbilityEvent(tx, req, action, ability) {
  return recordAuditEvent(tx, req, {
    action,
    targetType: 'ability',
    targetId: ability.id,
    metadata: {
      websiteId: ability.websiteId,
      kind: ability.kind,
      status: ability.status,
      turnedOn: ability.turnedOn,
      placement: ability.placement,
      removed: ability.removedAt !== null,
    },
  });
}

module.exports = {
  ABILITY_SELECT,
  ABILITY_ITEMS,
  findOwnedAbility,
  toAbility,
  hasAbilityPlacement,
  recordAbilityEvent,
};
