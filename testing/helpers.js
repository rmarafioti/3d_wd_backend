// Shared test helpers: the per-test reset, row builders and contract shapes, the session cookie and
// CSRF header, the no-secrets check, the audit log reader and builder, a backfill, and the mocks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { OAuth2Client } = require('google-auth-library');
const prisma = require('../prisma');
const { SESSION_COOKIE, signSession } = require('../lib/jwt');
const { resetRateLimits } = require('../lib/rateLimit');
const {
  generateApiKey,
  generateWebhookSecret,
  hashApiKey,
  encryptSecret,
} = require('../lib/crypto');

const CSRF = { 'X-CSRF-Protection': '1' };

// Field names that must never appear in any response body.
const SECRET_FIELDS = [
  'apiKeyHash',
  'webhookSecretEncrypted',
  'api_key_hash',
  'webhook_secret_encrypted',
];

let sequence = 0;
// A value unique within the test run, for emails and URLs.
function unique() {
  sequence += 1;
  return sequence;
}

// Run in beforeEach: every test starts from an empty database and empty rate limit counts.
async function resetState() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE thread_message, thread, notification_recipient, notification, website_ability, gallery_image, gallery, staff_profile_link, portfolio_image, staff_profile, faq, element, image, post, account_website, website, account, audit_event, inquiry, website_inquiry CASCADE',
  );
  await resetRateLimits();
}

// Run in each file's after hook, so the Prisma connection pool doesn't keep the process alive.
async function disconnect() {
  await prisma.$disconnect();
}

// Runs the backfill of the migration named `name` (its folder without the timestamp), the SQL
// between its "-- backfill:start" and "-- backfill:end" comments, on the test's own rows.
async function runMigrationBackfill(name) {
  const migrations = path.join(__dirname, '../prisma/migrations');
  const folder = fs.readdirSync(migrations).find((entry) => entry.endsWith(`_${name}`));
  const sql = fs.readFileSync(path.join(migrations, folder, 'migration.sql'), 'utf8');
  await prisma.$executeRawUnsafe(sql.split('-- backfill:start')[1].split('-- backfill:end')[0]);
}

function createAdmin(overrides = {}) {
  return prisma.account.create({
    data: { name: 'Admin', email: `admin${unique()}@example.com`, role: 'admin', ...overrides },
  });
}

function createSiteOwner(overrides = {}) {
  return prisma.account.create({
    data: {
      name: 'Site Owner',
      email: `owner${unique()}@example.com`,
      role: 'site_owner',
      ...overrides,
    },
  });
}

// Creates a website with a real API key and webhook secret, returned in plaintext so tests can
// use the key and check the secret sent on revalidation.
async function createWebsite(overrides = {}) {
  const apiKey = generateApiKey();
  const webhookSecret = generateWebhookSecret();
  const website = await prisma.website.create({
    data: {
      websiteName: 'Website',
      url: `https://site${unique()}.example.com`,
      apiKeyHash: hashApiKey(apiKey),
      webhookSecretEncrypted: encryptSecret(webhookSecret),
      mediaFolder: `site${unique()}`,
      ...overrides,
    },
  });
  return { website, apiKey, webhookSecret };
}

function linkWebsite(account, website) {
  return prisma.accountWebsite.create({ data: { accountId: account.id, websiteId: website.id } });
}

// A Cloudinary secure_url in the website's upload folder (lib/cloudinary.js → isInFolder), the
// only kind of image src the post routes accept. `name` makes it distinct within a post.
function imageSrc(website, name = 'a') {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_FOLDER } = process.env;
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/v1760000000/${CLOUDINARY_FOLDER}/${website.mediaFolder}/${name}.jpg`;
}

// A paragraph element for createPost's body.
function paragraph(text = 'Body') {
  return { type: 'paragraph', text };
}

// An image element for createPost's body; `image` is { src, width, height, altText }.
function imageElement(image) {
  return { type: 'image', image };
}

// Creates a post with its body, inserted in list order, in one transaction. `body` is a list of
// paragraph() / imageElement() items. The slug is unique unless one is passed. Returns the post
// with its images (in body order).
function createPost(website, { body = [paragraph()], status = 'published', ...overrides } = {}) {
  return prisma.$transaction(async (tx) => {
    const post = await tx.post.create({
      data: {
        websiteId: website.id,
        postName: 'Post',
        slug: `post-${unique()}`,
        status,
        ...overrides,
      },
    });
    const images = [];
    for (const [position, element] of body.entries()) {
      if (element.type === 'paragraph') {
        await tx.element.create({ data: { postId: post.id, position, ...element } });
        continue;
      }
      const image = await tx.image.create({ data: { ...element.image, postId: post.id } });
      await tx.element.create({
        data: { postId: post.id, position, type: 'image', imageId: image.id },
      });
      images.push(image);
    }
    return { ...post, images };
  });
}

// Creates a gallery with its images (rows of gallery_image's columns, without galleryId and
// position), inserted in list order. The slug is unique unless one is passed.
// Returns the gallery with its images in order.
function createGallery(website, { images = [], ...overrides } = {}) {
  return prisma.$transaction(async (tx) => {
    const gallery = await tx.gallery.create({
      data: {
        websiteId: website.id,
        galleryName: 'Gallery',
        slug: `gallery-${unique()}`,
        ...overrides,
      },
    });
    const created = [];
    for (const [position, image] of images.entries()) {
      created.push(
        await tx.galleryImage.create({ data: { ...image, galleryId: gallery.id, position } }),
      );
    }
    return { ...gallery, images: created };
  });
}

// Creates a staff profile with its links ({ text, url }) and portfolio (rows of portfolio_image's
// columns, without staffProfileId and position), in list order. The slug is unique and the profile
// goes after any created before it, unless either is passed. Returns it with its portfolio.
function createStaffProfile(website, { links = [], portfolio = [], ...overrides } = {}) {
  return prisma.$transaction(async (tx) => {
    const n = unique();
    const profile = await tx.staffProfile.create({
      data: { websiteId: website.id, name: 'Jess', slug: `jess-${n}`, position: n, ...overrides },
    });
    for (const [position, link] of links.entries()) {
      await tx.staffProfileLink.create({ data: { ...link, staffProfileId: profile.id, position } });
    }
    const created = [];
    for (const [position, image] of portfolio.entries()) {
      created.push(
        await tx.portfolioImage.create({
          data: { ...image, staffProfileId: profile.id, position },
        }),
      );
    }
    return { ...profile, portfolio: created };
  });
}

// Creates an FAQ, published unless overridden, after any created before it unless position is
// passed.
function createFaq(website, overrides = {}) {
  return prisma.faq.create({
    data: {
      websiteId: website.id,
      question: 'Do you take walk-ins?',
      answer: 'Yes, most days.',
      position: unique(),
      ...overrides,
    },
  });
}

// A Date column as a response carries it: its ISO string, or null.
function isoOrNull(date) {
  return date ? date.toISOString() : null;
}

// A stored crop's four columns (`thumbnailX`…, `mobileX`…, `photoCropX`…) as the contract's Crop,
// or null when it has none.
function cropOf(row, prefix) {
  if (row[`${prefix}X`] === null) return null;
  return {
    x: row[`${prefix}X`],
    y: row[`${prefix}Y`],
    width: row[`${prefix}Width`],
    height: row[`${prefix}Height`],
  };
}

// A stored gallery or portfolio image row in the contract's GalleryImage shape.
function toGalleryImage(row) {
  return {
    id: row.id,
    src: row.src,
    width: row.width,
    height: row.height,
    altText: row.altText,
    caption: row.caption,
    thumbnailCrop: cropOf(row, 'thumbnail'),
    mobileCrop: cropOf(row, 'mobile'),
  };
}

// Gives a website one of its abilities (website_ability): added and on unless overridden.
function createAbility(website, kind, overrides = {}) {
  return prisma.websiteAbility.create({ data: { websiteId: website.id, kind, ...overrides } });
}

// A site owner linked to an active website: the starting point of most site owner tests.
async function createOwnerWithWebsite(websiteOverrides = {}) {
  const owner = await createSiteOwner();
  const { website, apiKey, webhookSecret } = await createWebsite(websiteOverrides);
  await linkWebsite(owner, website);
  return { owner, website, apiKey, webhookSecret };
}

// An update sent by `admin` to `recipients` (accounts), all unread.
function createNotification(admin, recipients, overrides = {}) {
  return prisma.notification.create({
    data: {
      title: 'Update',
      body: 'News',
      kind: 'general',
      createdById: admin.id,
      recipients: { create: recipients.map((account) => ({ accountId: account.id })) },
      ...overrides,
    },
  });
}

// A thread started by `owner` with one message, read by the owner and not yet by the admin.
function createThread(owner, overrides = {}) {
  const now = new Date();
  return prisma.thread.create({
    data: {
      accountId: owner.id,
      subject: 'A question',
      lastMessageAt: now,
      ownerReadAt: now,
      messages: { create: { authorId: owner.id, body: 'Hello', createdAt: now } },
      ...overrides,
    },
  });
}

// The Cookie header for a signed-in account, built with the app's own signSession.
function sessionCookie(account) {
  return `${SESSION_COOKIE}=${signSession(account)}`;
}

// Fails if the body contains a secret field name or any stored hash / encrypted value.
async function assertNoSecrets(body) {
  const text = JSON.stringify(body);
  for (const field of SECRET_FIELDS) {
    assert.ok(!text.includes(field), `response contains ${field}`);
  }
  const websites = await prisma.website.findMany({
    select: { apiKeyHash: true, webhookSecretEncrypted: true },
  });
  for (const { apiKeyHash, webhookSecretEncrypted } of websites) {
    assert.ok(!text.includes(apiKeyHash), 'response contains an API key hash');
    assert.ok(!text.includes(webhookSecretEncrypted), 'response contains an encrypted secret');
  }
}

// Every audit event written so far, oldest first, without id, ip and createdAt.
function auditEvents() {
  return prisma.auditEvent.findMany({
    orderBy: { id: 'asc' },
    select: {
      action: true,
      actorId: true,
      actorEmail: true,
      targetType: true,
      targetId: true,
      metadata: true,
    },
  });
}

// Writes one audit event. Pass createdAt to place it in a month; ids follow insertion order, so
// a test inserts events oldest first.
function createAuditEvent(overrides = {}) {
  return prisma.auditEvent.create({
    data: {
      action: 'auth.login_succeeded',
      actorEmail: 'admin@example.com',
      ip: '203.0.113.1',
      ...overrides,
    },
  });
}

// Replaces Google's ID-token verification: resolves with a ticket carrying `payload`, or rejects
// with `error`. `tracker` is node:test's `mock` (or a test's `t.mock`), which restores it.
function mockGoogle(tracker, { payload, error }) {
  return tracker.method(OAuth2Client.prototype, 'verifyIdToken', async () => {
    if (error) throw error;
    return { getPayload: () => payload };
  });
}

// Replaces the global fetch, for every outbound call (revalidation, crops, Resend, R2, Sentry).
// `outcome` is a status code to respond with, an Error to reject with, or 'hang' for a call that
// never settles. `tracker` as in mockGoogle.
function mockFetch(tracker, outcome = 200) {
  return tracker.method(globalThis, 'fetch', async () => {
    if (outcome instanceof Error) throw outcome;
    if (outcome === 'hang') return new Promise(() => {});
    return new Response(null, { status: outcome });
  });
}

// The calls a fetch mock received to a URL ending in `pathEnd`, in order, each with its place among
// all the calls (`index`), its URL and its options.
function fetchCalls(fetchMock, pathEnd) {
  return fetchMock.mock.calls
    .map(({ arguments: [url, options] }, index) => ({ index, url: String(url), options }))
    .filter((call) => call.url.endsWith(pathEnd));
}

// Polls until `check` stops throwing, for fire-and-forget work like revalidation.
async function waitFor(check, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await check();
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

module.exports = {
  CSRF,
  resetState,
  disconnect,
  runMigrationBackfill,
  createAdmin,
  createSiteOwner,
  createWebsite,
  linkWebsite,
  imageSrc,
  paragraph,
  imageElement,
  createPost,
  createGallery,
  createStaffProfile,
  createFaq,
  createAbility,
  isoOrNull,
  cropOf,
  toGalleryImage,
  createOwnerWithWebsite,
  createNotification,
  createThread,
  sessionCookie,
  assertNoSecrets,
  auditEvents,
  createAuditEvent,
  mockGoogle,
  mockFetch,
  fetchCalls,
  waitFor,
};
