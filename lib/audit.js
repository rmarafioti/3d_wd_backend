// The audit log writer: one append-only audit_event row per sign-in, sign-out and change, written
// with `tx` inside the change's transaction (docs/endpoints.md → Audit Log).

const AUDIT_ACTIONS = {
  LOGIN_SUCCEEDED: 'auth.login_succeeded',
  LOGIN_FAILED: 'auth.login_failed',
  LOGOUT: 'auth.logout',
  ACCOUNT_CREATED: 'account.created',
  WEBSITE_CREATED: 'website.created',
  WEBSITE_LINKED: 'website.linked',
  POST_CREATED: 'post.created',
  POST_UPDATED: 'post.updated',
  // Rows written before Feature 8 name these post.archived and post.activated.
  POST_DRAFTED: 'post.drafted',
  POST_PUBLISHED: 'post.published',
  POST_DELETED: 'post.deleted',
  POST_RESTORED: 'post.restored',
  GALLERY_CREATED: 'gallery.created',
  GALLERY_UPDATED: 'gallery.updated',
  GALLERY_DRAFTED: 'gallery.drafted',
  GALLERY_PUBLISHED: 'gallery.published',
  GALLERY_DELETED: 'gallery.deleted',
  GALLERY_REQUESTED: 'gallery.requested',
  GALLERY_REQUEST_UPDATED: 'gallery.request_updated',
  GALLERY_LIVE: 'gallery.live',
  // The bulk restore of a gallery, and each gallery a removed Photo Galleries ability brings back
  // when it is added again within 30 days.
  GALLERY_RESTORED: 'gallery.restored',
  STAFF_PROFILE_CREATED: 'staff_profile.created',
  STAFF_PROFILE_UPDATED: 'staff_profile.updated',
  STAFF_PROFILE_DRAFTED: 'staff_profile.drafted',
  STAFF_PROFILE_PUBLISHED: 'staff_profile.published',
  STAFF_PROFILE_DELETED: 'staff_profile.deleted',
  // The bulk restore of a profile, and each one a removed Staff Profiles ability brings back.
  STAFF_PROFILE_RESTORED: 'staff_profile.restored',
  // The team page's order: one event on the website, not one per profile.
  STAFF_PROFILES_REORDERED: 'staff_profiles.reordered',
  FAQ_CREATED: 'faq.created',
  FAQ_UPDATED: 'faq.updated',
  FAQ_DRAFTED: 'faq.drafted',
  FAQ_PUBLISHED: 'faq.published',
  FAQ_DELETED: 'faq.deleted',
  // The bulk restore of an FAQ, and each one a removed FAQs ability brings back.
  FAQ_RESTORED: 'faq.restored',
  // The FAQ section's order: one event on the website, not one per FAQ.
  FAQS_REORDERED: 'faqs.reordered',
  ABILITY_ADDED: 'ability.added',
  ABILITY_REQUESTED: 'ability.requested',
  ABILITY_REQUEST_UPDATED: 'ability.request_updated',
  ABILITY_LIVE: 'ability.live',
  ABILITY_TURNED_ON: 'ability.turned_on',
  ABILITY_TURNED_OFF: 'ability.turned_off',
  ABILITY_REMOVED: 'ability.removed',
  ABILITY_RESTORED: 'ability.restored',
  NOTIFICATION_SENT: 'notification.sent',
  NOTIFICATION_UPDATED: 'notification.updated',
  NOTIFICATION_WITHDRAWN: 'notification.withdrawn',
  // Deleting and restoring mail is one viewer's mailbox only: the actor's side.
  NOTIFICATION_DELETED: 'notification.deleted',
  NOTIFICATION_RESTORED: 'notification.restored',
  THREAD_STARTED: 'thread.started',
  THREAD_REPLIED: 'thread.replied',
  THREAD_DELETED: 'thread.deleted',
  THREAD_RESTORED: 'thread.restored',
  // A contact form inquiry: no actor, since the sender isn't an account.
  INQUIRY_RECEIVED: 'inquiry.received',
  // A client website's contact form message: no actor either, and the ip is the website's server.
  WEBSITE_INQUIRY_RECEIVED: 'website_inquiry.received',
};

// `db` is the shared Prisma client or a transaction client. req.ip is the client's address, read
// through the proxies app.js trusts (trust proxy 2: Cloudflare, then Render's load balancer).
// actorEmail sits beside actorId so a row reads at a glance, and names who tried a failed login
// that has no account. The actor defaults to the signed-in account (req.user). Sign-in and sign-out
// pass their own actor; the scheduled publish job's request has no user, so its rows have none.
function recordAuditEvent(
  db,
  req,
  { action, actorId = req.user?.id, actorEmail = req.user?.email, targetType, targetId, metadata },
) {
  return db.auditEvent.create({
    data: { action, actorId, actorEmail, targetType, targetId, metadata, ip: req.ip },
    select: { id: true },
  });
}

// A post's, gallery's, staff profile's or FAQ's change: the row's id, and its website for the audit
// page's filter.
function recordContentEvent(db, req, action, targetType, row) {
  return recordAuditEvent(db, req, {
    action,
    targetType,
    targetId: row.id,
    metadata: { websiteId: row.websiteId },
  });
}

module.exports = { AUDIT_ACTIONS, recordAuditEvent, recordContentEvent };
