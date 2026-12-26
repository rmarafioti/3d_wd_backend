// Request tests for the site owner staff profile routes (api/siteOwner/staffProfiles.js).
require('../../testing/setup');
const { describe, it, beforeEach, afterEach, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../../app');
const prisma = require('../../prisma');
const {
  CSRF,
  resetState,
  disconnect,
  createAdmin,
  createWebsite,
  imageSrc,
  createStaffProfile,
  createAbility,
  isoOrNull,
  cropOf,
  toGalleryImage,
  createOwnerWithWebsite,
  sessionCookie,
  assertNoSecrets,
  auditEvents,
  mockFetch,
  fetchCalls,
  waitFor,
} = require('../../testing/helpers');

const STAFF_PROFILE_NOT_FOUND = { error: { message: 'Staff profile not found.' } };
const WEBSITE_NOT_FOUND = { error: { message: 'Website not found.' } };
const INVALID_IMAGE = { error: { message: 'Invalid image.' } };
const INVALID_ORDER = { error: { message: 'Invalid order.' } };
const FIX_FIELDS = 'Please fix the highlighted fields.';
const PHOTO_CROP = 'Crop the photo to its frame, inside the photo.';
const UNKNOWN_ID = '019a0000-0000-7000-8000-000000000000';

let fetchMock;

beforeEach(async () => {
  await resetState();
  fetchMock = mockFetch(mock);
});
afterEach(() => mock.restoreAll());
after(disconnect);

// A site owner whose website has Staff Profiles with the given frame, as every route needs.
async function ownerWithStaffProfiles(frame = 'square') {
  const created = await createOwnerWithWebsite();
  await createAbility(created.website, 'staffProfiles', { frame });
  return created;
}

// Sends a request as the given account. Writes carry the CSRF header.
function as(account, method, path) {
  const req = request(app)[method](path).set('Cookie', sessionCookie(account));
  return method === 'get' ? req : req.set(CSRF);
}

// A 1000 × 1250 main photo in the website's folder with a square crop; override any field.
function photo(website, overrides = {}) {
  return {
    src: imageSrc(website, 'photo'),
    width: 1000,
    height: 1250,
    altText: 'Jess smiling',
    crop: { x: 0, y: 100, width: 1000, height: 1000 },
    ...overrides,
  };
}

// A portfolio image in the website's folder, as a request sends it; override any field.
function image(website, overrides = {}) {
  return { src: imageSrc(website), width: 1200, height: 800, altText: 'A', ...overrides };
}

// A stored portfolio image row: no crops unless given.
function storedImage(website, overrides = {}) {
  return { src: imageSrc(website), width: 1200, height: 800, altText: 'A', ...overrides };
}

// The profile as stored now, in the contract's StaffProfile shape: what every profile route
// answers.
async function storedProfile(website, id) {
  const profile = await prisma.staffProfile.findUniqueOrThrow({
    where: { id },
    include: {
      links: { orderBy: { position: 'asc' } },
      portfolio: { orderBy: { position: 'asc' } },
    },
  });
  const photo = profile.photoSrc && {
    src: profile.photoSrc,
    width: profile.photoWidth,
    height: profile.photoHeight,
    altText: profile.photoAltText,
    crop: cropOf(profile, 'photoCrop'),
  };
  return {
    id: profile.id,
    websiteId: website.id,
    websiteName: website.websiteName,
    name: profile.name,
    slug: profile.slug,
    bio: profile.bio,
    email: profile.email,
    emailText: profile.emailText,
    photo,
    links: profile.links.map(({ text, url }) => ({ text, url })),
    status: profile.status,
    publishAt: isoOrNull(profile.publishAt),
    publishedAt: isoOrNull(profile.publishedAt),
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
    portfolio: profile.portfolio.map(toGalleryImage),
  };
}

// A stored profile's main photo columns: photo(website) as the row holds it.
function storedPhoto(website) {
  return {
    photoSrc: imageSrc(website, 'photo'),
    photoWidth: 1000,
    photoHeight: 1250,
    photoAltText: 'Jess smiling',
    photoCropX: 0,
    photoCropY: 100,
    photoCropWidth: 1000,
    photoCropHeight: 1000,
  };
}

// The full edit body: every field sent; override any.
function editProfile(overrides = {}) {
  return {
    name: 'Jess',
    bio: null,
    email: null,
    photo: null,
    links: [],
    portfolio: [],
    ...overrides,
  };
}

// The audit event a site owner's staff profile change writes, as audit_event rows return it.
function profileEvent(owner, action, staffProfileId, websiteId) {
  return {
    action,
    actorId: owner.id,
    actorEmail: owner.email,
    targetType: 'staffProfile',
    targetId: staffProfileId,
    metadata: { websiteId },
  };
}

// Waits for the fire-and-forget revalidation call and returns the body it sent. Calls to make
// crops come before it (cropRequests).
async function revalidationBody() {
  await waitFor(() => assert.equal(fetchCalls(fetchMock, '/api/revalidate').length, 1));
  const [{ options }] = fetchCalls(fetchMock, '/api/revalidate');
  return JSON.parse(options.body);
}

// Once the website is revalidated: each call made to Cloudinary's explicit method, as its form
// fields, every one of them before the revalidation call.
async function cropRequests() {
  await revalidationBody();
  const [revalidation] = fetchCalls(fetchMock, '/api/revalidate');
  const explicit = fetchCalls(fetchMock, '/image/explicit');
  for (const call of explicit) assert.ok(call.index < revalidation.index);
  return explicit.map((call) => Object.fromEntries(call.options.body));
}

describe('site owner staff profile route guards', () => {
  const routes = [
    ['post', '/api/siteOwner/staffProfiles'],
    ['post', '/api/siteOwner/staffProfiles/batch'],
    ['patch', '/api/siteOwner/staffProfiles/order'],
    ['get', '/api/siteOwner/staffProfiles/some-id'],
    ['patch', '/api/siteOwner/staffProfiles/some-id'],
    ['patch', '/api/siteOwner/staffProfiles/some-id/status'],
    ['patch', '/api/siteOwner/staffProfiles/some-id/publishAt'],
    ['delete', '/api/siteOwner/staffProfiles/some-id'],
  ];

  for (const [method, path] of routes) {
    it(`returns 401 for ${method.toUpperCase()} ${path} without a session`, async () => {
      const res = await request(app)[method](path).set(CSRF);

      assert.equal(res.status, 401);
      assert.deepEqual(res.body, {
        error: { message: 'Your session expired, please sign in again.' },
      });
    });

    it(`returns 403 for ${method.toUpperCase()} ${path} as the admin`, async () => {
      const admin = await createAdmin();

      const res = await as(admin, method, path);

      assert.equal(res.status, 403);
      assert.deepEqual(res.body, { error: { message: 'You do not have access to this page.' } });
    });
  }

  it('returns 403 for a write without the CSRF header', async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await request(app)
      .post('/api/siteOwner/staffProfiles')
      .set('Cookie', sessionCookie(owner))
      .send({ websiteId: website.id, name: 'Jess' });

    assert.equal(res.status, 403);
    assert.deepEqual(res.body, { error: { message: 'Request blocked.' } });
  });
});

describe('POST /api/siteOwner/staffProfiles', () => {
  it('returns the whole StaffProfile as stored for a profile with every part', async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Jess Rivera',
      bio: 'Groomer.',
      email: 'jess@example.com',
      emailText: 'Email me',
      photo: photo(website),
      links: [{ text: 'Instagram', url: 'https://instagram.com/jess' }],
      portfolio: [
        image(website, {
          caption: 'First',
          thumbnailCrop: { x: 0, y: 0, width: 800, height: 800 },
        }),
      ],
    });

    assert.equal(res.status, 201);
    const expected = await storedProfile(website, res.body.data.id);
    assert.deepEqual(expected.photo, photo(website));
    assert.equal(expected.emailText, 'Email me');
    assert.deepEqual(res.body, { data: expected });
    await revalidationBody();
  });

  it('creates a profile with only a name, its slug from the name, every other part empty', async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: '  Jess Rivera ',
      bio: '',
      email: ' ',
    });

    assert.equal(res.status, 201);
    const stored = await prisma.staffProfile.findFirstOrThrow();
    assert.deepEqual(res.body, {
      data: {
        id: stored.id,
        websiteId: website.id,
        websiteName: website.websiteName,
        name: 'Jess Rivera',
        slug: 'jess-rivera',
        bio: null,
        email: null,
        emailText: null,
        photo: null,
        links: [],
        status: 'published',
        publishAt: null,
        publishedAt: stored.publishedAt.toISOString(),
        createdAt: stored.createdAt.toISOString(),
        updatedAt: stored.updatedAt.toISOString(),
        portfolio: [],
      },
    });
    assert.equal(stored.position, 0);
    await assertNoSecrets(res.body);
  });

  it('creates a profile with every part, links and portfolio in order, as a draft', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const thumbnailCrop = { x: 0, y: 0, width: 800, height: 800 };

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Jess Rivera',
      bio: 'Groomer.\nLoves poodles.',
      email: 'Jess@Example.com',
      photo: photo(website),
      links: [
        { text: 'Instagram', url: 'https://instagram.com/jess' },
        { text: 'Book', url: 'https://book.example.com' },
      ],
      status: 'draft',
      portfolio: [
        image(website, { src: imageSrc(website, 'one'), caption: 'First', thumbnailCrop }),
        image(website, { src: imageSrc(website, 'two'), thumbnailCrop }),
      ],
    });

    assert.equal(res.status, 201);
    const { data } = res.body;
    assert.equal(data.bio, 'Groomer.\nLoves poodles.');
    assert.equal(data.email, 'jess@example.com');
    assert.deepEqual(data.photo, photo(website));
    assert.deepEqual(data.links, [
      { text: 'Instagram', url: 'https://instagram.com/jess' },
      { text: 'Book', url: 'https://book.example.com' },
    ]);
    assert.equal(data.status, 'draft');
    assert.equal(data.publishedAt, null);
    assert.deepEqual(
      data.portfolio.map(({ id, ...rest }) => (assert.ok(id), rest)),
      [
        {
          src: imageSrc(website, 'one'),
          width: 1200,
          height: 800,
          altText: 'A',
          caption: 'First',
          thumbnailCrop,
          mobileCrop: null,
        },
        {
          src: imageSrc(website, 'two'),
          width: 1200,
          height: 800,
          altText: 'A',
          caption: null,
          thumbnailCrop,
          mobileCrop: null,
        },
      ],
    );
  });

  it('accepts a portrait photo cropped to 4:5 within whole-pixel rounding', async () => {
    const { owner, website } = await ownerWithStaffProfiles('portrait');
    const crop = { x: 0, y: 0, width: 750, height: 938 };

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Jess',
      photo: photo(website, { crop }),
    });

    assert.equal(res.status, 201);
    assert.deepEqual(res.body.data.photo.crop, crop);
  });

  it("returns 400 on photo.crop for a crop that isn't the frame's shape, is outside, or is missing", async () => {
    const { owner, website } = await ownerWithStaffProfiles('portrait');
    const send = (crop) =>
      as(owner, 'post', '/api/siteOwner/staffProfiles').send({
        websiteId: website.id,
        name: 'Jess',
        photo: photo(website, { crop }),
      });

    for (const crop of [
      { x: 0, y: 0, width: 1000, height: 1000 },
      { x: 500, y: 0, width: 800, height: 1000 },
      null,
    ]) {
      const res = await send(crop);
      assert.equal(res.status, 400, JSON.stringify(crop));
      assert.deepEqual(res.body, {
        error: { message: FIX_FIELDS, fields: { 'photo.crop': PHOTO_CROP } },
      });
    }
    assert.equal(await prisma.staffProfile.count(), 0);
  });

  it('gives a clashing name -2, a deleted profile included, and a name with no letters a code', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    await createStaffProfile(website, { slug: 'jess-rivera', deletedAt: new Date() });
    const send = (name) =>
      as(owner, 'post', '/api/siteOwner/staffProfiles').send({ websiteId: website.id, name });

    const second = await send('Jess Rivera');
    const symbols = await send('!!!');

    assert.equal(second.body.data.slug, 'jess-rivera-2');
    assert.match(symbols.body.data.slug, /^[a-z0-9]{8}$/);
  });

  it('puts each new profile last, after a draft, and creates two sent at once', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    await createStaffProfile(website, { status: 'draft', position: 4 });
    const send = () =>
      as(owner, 'post', '/api/siteOwner/staffProfiles').send({
        websiteId: website.id,
        name: 'Sam',
      });

    const statuses = (await Promise.all([send(), send()])).map((res) => res.status);

    assert.deepEqual(statuses, [201, 201]);
    const profiles = await prisma.staffProfile.findMany({
      orderBy: { position: 'asc' },
      select: { position: true, slug: true },
    });
    assert.deepEqual(
      profiles.map((profile) => profile.position),
      [4, 5, 6],
    );
    assert.deepEqual(
      profiles
        .slice(1)
        .map((profile) => profile.slug)
        .sort(),
      ['sam', 'sam-2'],
    );
  });

  it('returns 409 for a 16th profile, not counting deleted ones', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    for (let i = 0; i < 15; i += 1) await createStaffProfile(website);
    await createStaffProfile(website, { deletedAt: new Date() });

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Sam',
    });

    assert.equal(res.status, 409);
    assert.deepEqual(res.body, {
      error: { message: 'A website can have at most 15 staff profiles.' },
    });
    assert.equal(await prisma.staffProfile.count(), 16);
  });

  it('records the new profile in the audit log and revalidates the website', async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Jess',
    });

    assert.deepEqual(await auditEvents(), [
      profileEvent(owner, 'staff_profile.created', res.body.data.id, website.id),
    ]);
    assert.deepEqual(await revalidationBody(), {
      websiteId: website.id,
      staffProfileId: res.body.data.id,
    });
  });

  it("makes the photo's and the portfolio's crops in Cloudinary before revalidating", async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const cropped = image(website, {
      thumbnailCrop: { x: 0, y: 0, width: 800, height: 800 },
      mobileCrop: { x: 0, y: 0, width: 400, height: 800 },
    });

    await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Jess',
      photo: photo(website),
      portfolio: [cropped],
    });

    const folder = `${process.env.CLOUDINARY_FOLDER}/${website.mediaFolder}`;
    assert.deepEqual(
      (await cropRequests()).map(({ public_id, eager }) => ({ public_id, eager })),
      [
        { public_id: `${folder}/photo`, eager: 'c_crop,x_0,y_100,w_1000,h_1000' },
        {
          public_id: `${folder}/a`,
          eager: 'c_crop,x_0,y_0,w_800,h_800|c_crop,x_0,y_0,w_400,h_800',
        },
      ],
    );
  });

  it("returns 404 for another owner's website", async () => {
    const { owner } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();
    await createAbility(other, 'staffProfiles', { frame: 'square' });

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: other.id,
      name: 'Jess',
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, WEBSITE_NOT_FOUND);
  });

  it('returns 403 on a website without Staff Profiles, or with it removed', async () => {
    const { owner, website } = await createOwnerWithWebsite();
    const send = () =>
      as(owner, 'post', '/api/siteOwner/staffProfiles').send({
        websiteId: website.id,
        name: 'Jess',
      });

    const without = await send();
    await createAbility(website, 'staffProfiles', { frame: 'square', removedAt: new Date() });
    const removed = await send();

    for (const res of [without, removed]) {
      assert.equal(res.status, 403);
      assert.deepEqual(res.body, {
        error: { message: 'Add Staff Profiles to this website first.' },
      });
    }
  });

  it("returns 400 Invalid image. for a photo or portfolio image outside the website's folder", async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();
    const send = (body) =>
      as(owner, 'post', '/api/siteOwner/staffProfiles').send({
        websiteId: website.id,
        name: 'Jess',
        ...body,
      });

    const badPhoto = await send({ photo: photo(website, { src: imageSrc(other) }) });
    const badPortfolio = await send({ portfolio: [image(website, { src: imageSrc(other) })] });

    for (const res of [badPhoto, badPortfolio]) {
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, INVALID_IMAGE);
    }
  });

  it('returns 400 with a message per field for invalid input', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const link = { text: 'Site', url: 'https://example.com' };

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: ' ',
      bio: 'x'.repeat(2001),
      email: 'not-an-email',
      links: [link, link, link, link, link],
      portfolio: Array.from({ length: 21 }, () => image(website)),
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, {
      error: {
        message: FIX_FIELDS,
        fields: {
          name: 'Name is required.',
          bio: 'Bio must be 2000 characters or fewer.',
          email: 'Enter a valid email address.',
          links: 'A profile can have at most 4 links.',
          portfolio: 'A portfolio can have at most 20 images.',
        },
      },
    });
  });

  it("returns 400 on a link's text and url", async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Jess',
      links: [{ text: '', url: 'http://example.com' }],
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, {
      'links.0.text': 'Link text is required.',
      'links.0.url': 'Must be a valid URL starting with https://',
    });
  });

  it('returns 400 on portfolio when the crops are not the same across it', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const thumbnailCrop = { x: 0, y: 0, width: 800, height: 800 };

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Jess',
      portfolio: [image(website, { thumbnailCrop }), image(website)],
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, {
      portfolio: 'Add a thumbnail crop to every image, or remove them all.',
    });
  });

  it('saves the words with an email, blank as null, and drops them without an email', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const send = (body) =>
      as(owner, 'post', '/api/siteOwner/staffProfiles').send({
        websiteId: website.id,
        name: 'Jess',
        ...body,
      });

    const words = await send({ email: 'jess@example.com', emailText: ' Email me ' });
    const blank = await send({ email: 'jess@example.com', emailText: '' });
    const noEmail = await send({ emailText: 'Email me' });

    assert.equal(words.body.data.emailText, 'Email me');
    assert.equal(blank.body.data.emailText, null);
    assert.equal(noEmail.body.data.emailText, null);
  });

  it('returns 400 for email text over 100 characters', async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await as(owner, 'post', '/api/siteOwner/staffProfiles').send({
      websiteId: website.id,
      name: 'Jess',
      email: 'jess@example.com',
      emailText: 'x'.repeat(101),
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, {
      emailText: 'Email text must be 100 characters or fewer.',
    });
  });
});

describe('GET /api/siteOwner/staffProfiles/:id', () => {
  it('returns the whole StaffProfile as stored', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, {
      bio: 'Groomer.',
      email: 'jess@example.com',
      emailText: 'Email me',
      ...storedPhoto(website),
      links: [{ text: 'Instagram', url: 'https://instagram.com/jess' }],
      portfolio: [
        storedImage(website, {
          caption: 'First',
          thumbnailX: 0,
          thumbnailY: 0,
          thumbnailWidth: 800,
          thumbnailHeight: 800,
        }),
      ],
    });

    const res = await as(owner, 'get', `/api/siteOwner/staffProfiles/${profile.id}`);

    assert.equal(res.status, 200);
    const expected = await storedProfile(website, profile.id);
    assert.deepEqual(expected.photo, photo(website));
    assert.deepEqual(res.body, { data: expected });
  });

  it('returns the profile with its links and portfolio in order', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, {
      links: [
        { text: 'B', url: 'https://b.example.com' },
        { text: 'A', url: 'https://a.example.com' },
      ],
      portfolio: [
        storedImage(website, { src: imageSrc(website, 'two') }),
        storedImage(website, { src: imageSrc(website, 'one') }),
      ],
    });

    const res = await as(owner, 'get', `/api/siteOwner/staffProfiles/${profile.id}`);

    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.data.links.map((link) => link.text),
      ['B', 'A'],
    );
    assert.deepEqual(
      res.body.data.portfolio.map((item) => item.src),
      [imageSrc(website, 'two'), imageSrc(website, 'one')],
    );
  });

  it("returns 404 for another owner's, a deleted or an unknown profile", async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();
    const others = await createStaffProfile(other);
    const deleted = await createStaffProfile(website, { deletedAt: new Date() });

    for (const id of [others.id, deleted.id, UNKNOWN_ID]) {
      const res = await as(owner, 'get', `/api/siteOwner/staffProfiles/${id}`);
      assert.equal(res.status, 404);
      assert.deepEqual(res.body, STAFF_PROFILE_NOT_FOUND);
    }
  });
});

describe('PATCH /api/siteOwner/staffProfiles/:id', () => {
  it('returns the whole StaffProfile as stored after the edit', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website);

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(
      editProfile({
        bio: 'Groomer.',
        email: 'jess@example.com',
        emailText: 'Email me',
        photo: photo(website),
        links: [{ text: 'Instagram', url: 'https://instagram.com/jess' }],
        portfolio: [image(website, { caption: 'First' })],
      }),
    );

    assert.equal(res.status, 200);
    const expected = await storedProfile(website, profile.id);
    assert.equal(expected.portfolio[0].caption, 'First');
    assert.deepEqual(res.body, { data: expected });
    await revalidationBody();
  });

  it('replaces the links, reorders, updates, deletes and adds portfolio images, and keeps the slug', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, {
      name: 'Jess',
      slug: 'jess',
      links: [{ text: 'Old', url: 'https://old.example.com' }],
      portfolio: [
        storedImage(website, { src: imageSrc(website, 'keep') }),
        storedImage(website, { src: imageSrc(website, 'drop') }),
      ],
    });
    const [kept] = profile.portfolio;

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(
      editProfile({
        name: 'Jessica Rivera',
        bio: 'New bio',
        email: 'jessica@example.com',
        photo: photo(website),
        links: [{ text: 'New', url: 'https://new.example.com' }],
        portfolio: [
          image(website, { src: imageSrc(website, 'new') }),
          image(website, { id: kept.id, src: imageSrc(website, 'keep'), caption: 'Kept' }),
        ],
      }),
    );

    assert.equal(res.status, 200);
    const { data } = res.body;
    assert.equal(data.name, 'Jessica Rivera');
    assert.equal(data.slug, 'jess');
    assert.equal(data.bio, 'New bio');
    assert.deepEqual(data.photo, photo(website));
    assert.deepEqual(data.links, [{ text: 'New', url: 'https://new.example.com' }]);
    assert.deepEqual(
      data.portfolio.map((item) => [item.src, item.caption]),
      [
        [imageSrc(website, 'new'), null],
        [imageSrc(website, 'keep'), 'Kept'],
      ],
    );
    assert.equal(data.portfolio[1].id, kept.id);
    assert.equal(await prisma.portfolioImage.count(), 2);
    assert.equal(await prisma.staffProfileLink.count(), 1);
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.position, profile.position);
  });

  it('clears the bio, email and photo with null', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, {
      bio: 'Bio',
      email: 'jess@example.com',
      photoSrc: imageSrc(website),
      photoWidth: 1000,
      photoHeight: 1000,
      photoAltText: 'Jess',
      photoCropX: 0,
      photoCropY: 0,
      photoCropWidth: 1000,
      photoCropHeight: 1000,
    });

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(
      editProfile(),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.data.bio, null);
    assert.equal(res.body.data.email, null);
    assert.equal(res.body.data.photo, null);
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.photoCropWidth, null);
  });

  it("returns 400 Invalid image. for another profile's portfolio image id, and changes nothing", async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, { name: 'Jess' });
    const other = await createStaffProfile(website, { portfolio: [storedImage(website)] });

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(
      editProfile({
        name: 'Changed',
        portfolio: [image(website, { id: other.portfolio[0].id })],
      }),
    );

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, INVALID_IMAGE);
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.name, 'Jess');
  });

  it('records the edit in the audit log and revalidates the website', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website);

    await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(editProfile());

    assert.deepEqual(await auditEvents(), [
      profileEvent(owner, 'staff_profile.updated', profile.id, website.id),
    ]);
    assert.deepEqual(await revalidationBody(), {
      websiteId: website.id,
      staffProfileId: profile.id,
    });
  });

  it("makes the edited photo's crop in Cloudinary before revalidating", async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website);

    await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(
      editProfile({ photo: photo(website, { crop: { x: 0, y: 0, width: 900, height: 900 } }) }),
    );

    assert.deepEqual(
      (await cropRequests()).map((request) => request.eager),
      ['c_crop,x_0,y_0,w_900,h_900'],
    );
  });

  it("returns 404 for another owner's profile and changes nothing", async () => {
    const { owner } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();
    const profile = await createStaffProfile(other, { name: 'Theirs' });

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(
      editProfile({ name: 'Mine' }),
    );

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, STAFF_PROFILE_NOT_FOUND);
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.name, 'Theirs');
  });

  it('sets, clears and drops the words on edit', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website);
    const send = (body) =>
      as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(editProfile(body));

    const set = await send({ email: 'jess@example.com', emailText: 'My email' });
    const cleared = await send({ email: 'jess@example.com', emailText: null });
    await send({ email: 'jess@example.com', emailText: 'My email' });
    const dropped = await send({ email: null, emailText: 'My email' });

    assert.equal(set.body.data.emailText, 'My email');
    assert.equal(cleared.body.data.emailText, null);
    assert.equal(dropped.body.data.emailText, null);
  });

  it("returns 400 on photo.crop for a photo that isn't the frame's shape, and changes nothing", async () => {
    const { owner, website } = await ownerWithStaffProfiles('portrait');
    const profile = await createStaffProfile(website, { name: 'Jess' });

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(
      editProfile({
        name: 'Changed',
        photo: photo(website, { crop: { x: 0, y: 0, width: 1000, height: 1000 } }),
      }),
    );

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, {
      error: { message: FIX_FIELDS, fields: { 'photo.crop': PHOTO_CROP } },
    });
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.name, 'Jess');
  });

  it("returns 400 Invalid image. for a photo or portfolio image outside the website's folder, and changes nothing", async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();
    const profile = await createStaffProfile(website, { name: 'Jess' });
    const send = (body) =>
      as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}`).send(
        editProfile({ name: 'Changed', ...body }),
      );

    const badPhoto = await send({ photo: photo(website, { src: imageSrc(other) }) });
    const badPortfolio = await send({ portfolio: [image(website, { src: imageSrc(other) })] });

    for (const res of [badPhoto, badPortfolio]) {
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, INVALID_IMAGE);
    }
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.name, 'Jess');
    assert.equal(await prisma.portfolioImage.count(), 0);
  });
});

describe('PATCH /api/siteOwner/staffProfiles/:id/status', () => {
  it('returns the whole StaffProfile as stored after the change', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, {
      bio: 'Groomer.',
      email: 'jess@example.com',
      emailText: 'Email me',
      ...storedPhoto(website),
      links: [{ text: 'Instagram', url: 'https://instagram.com/jess' }],
      portfolio: [
        storedImage(website, {
          caption: 'First',
          thumbnailX: 0,
          thumbnailY: 0,
          thumbnailWidth: 800,
          thumbnailHeight: 800,
        }),
      ],
    });

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}/status`).send({
      status: 'draft',
    });

    assert.equal(res.status, 200);
    const expected = await storedProfile(website, profile.id);
    assert.equal(expected.status, 'draft');
    assert.deepEqual(res.body, { data: expected });
    await revalidationBody();
  });

  it('sets a profile to draft and back to published, each in the audit log', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website);
    const send = (status) =>
      as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}/status`).send({ status });

    const drafted = await send('draft');
    const published = await send('published');

    assert.equal(drafted.body.data.status, 'draft');
    assert.equal(drafted.body.data.publishedAt, null);
    assert.equal(published.body.data.status, 'published');
    assert.ok(published.body.data.publishedAt);
    assert.deepEqual(await auditEvents(), [
      profileEvent(owner, 'staff_profile.drafted', profile.id, website.id),
      profileEvent(owner, 'staff_profile.published', profile.id, website.id),
    ]);
  });

  it('returns 400 on status when it is not draft or published', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website);

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}/status`).send({
      status: 'live',
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, { status: 'Status must be draft or published.' });
  });

  it("returns 404 for another owner's profile and changes nothing", async () => {
    const { owner } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();
    const profile = await createStaffProfile(other);

    const res = await as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}/status`).send({
      status: 'draft',
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, STAFF_PROFILE_NOT_FOUND);
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.status, 'published');
  });
});

describe('PATCH /api/siteOwner/staffProfiles/:id/publishAt', () => {
  it('returns the whole StaffProfile as stored after setting the date', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, { status: 'draft', bio: 'Groomer.' });
    const publishAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();

    const res = await as(
      owner,
      'patch',
      `/api/siteOwner/staffProfiles/${profile.id}/publishAt`,
    ).send({
      publishAt,
    });

    assert.equal(res.status, 200);
    const expected = await storedProfile(website, profile.id);
    assert.equal(expected.publishAt, publishAt);
    assert.deepEqual(res.body, { data: expected });
  });

  it("sets and clears a draft profile's go-live date and records staff_profile.updated", async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, { status: 'draft' });
    const publishAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const send = (value) =>
      as(owner, 'patch', `/api/siteOwner/staffProfiles/${profile.id}/publishAt`).send({
        publishAt: value,
      });

    const set = await send(publishAt);
    const cleared = await send(null);

    assert.equal(set.body.data.publishAt, publishAt);
    assert.equal(cleared.body.data.publishAt, null);
    assert.equal((await auditEvents()).length, 2);
  });

  it('returns 400 for a go-live date on a published profile', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website);

    const res = await as(
      owner,
      'patch',
      `/api/siteOwner/staffProfiles/${profile.id}/publishAt`,
    ).send({
      publishAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, { publishAt: 'Only a draft can have a go-live date.' });
  });

  it("returns 404 for another owner's profile and changes nothing", async () => {
    const { owner } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();
    const profile = await createStaffProfile(other, { status: 'draft' });

    const res = await as(
      owner,
      'patch',
      `/api/siteOwner/staffProfiles/${profile.id}/publishAt`,
    ).send({
      publishAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, STAFF_PROFILE_NOT_FOUND);
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.publishAt, null);
  });
});

describe('DELETE /api/siteOwner/staffProfiles/:id', () => {
  it('stamps deletedAt, clears publishAt, keeps the rows, records it and revalidates', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const profile = await createStaffProfile(website, {
      status: 'draft',
      publishAt: new Date(Date.now() + 86400000),
      portfolio: [storedImage(website)],
    });

    const res = await as(owner, 'delete', `/api/siteOwner/staffProfiles/${profile.id}`);

    assert.equal(res.status, 204);
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.ok(stored.deletedAt);
    assert.equal(stored.publishAt, null);
    assert.equal(await prisma.portfolioImage.count(), 1);
    assert.deepEqual(await auditEvents(), [
      profileEvent(owner, 'staff_profile.deleted', profile.id, website.id),
    ]);
    assert.deepEqual(await revalidationBody(), {
      websiteId: website.id,
      staffProfileId: profile.id,
    });
    const after = await as(owner, 'get', `/api/siteOwner/staffProfiles/${profile.id}`);
    assert.equal(after.status, 404);
  });

  it("returns 404 for another owner's profile and changes nothing", async () => {
    const { owner } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();
    const profile = await createStaffProfile(other);

    const res = await as(owner, 'delete', `/api/siteOwner/staffProfiles/${profile.id}`);

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, STAFF_PROFILE_NOT_FOUND);
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { id: profile.id } });
    assert.equal(stored.deletedAt, null);
    assert.deepEqual(await auditEvents(), []);
  });
});

describe('PATCH /api/siteOwner/staffProfiles/order', () => {
  it('returns each StaffProfileSummary whole, in the new order', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const publishedAt = new Date('2026-01-01T00:00:00Z');
    const publishAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const first = await createStaffProfile(website, { name: 'First', slug: 'first', publishedAt });
    const second = await createStaffProfile(website, {
      name: 'Second',
      slug: 'second',
      status: 'draft',
      publishAt,
    });

    const res = await as(owner, 'patch', '/api/siteOwner/staffProfiles/order').send({
      websiteId: website.id,
      ids: [second.id, first.id],
    });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      data: [
        {
          id: second.id,
          name: 'Second',
          slug: 'second',
          status: 'draft',
          publishAt: publishAt.toISOString(),
          publishedAt: null,
          createdAt: second.createdAt.toISOString(),
        },
        {
          id: first.id,
          name: 'First',
          slug: 'first',
          status: 'published',
          publishAt: null,
          publishedAt: '2026-01-01T00:00:00.000Z',
          createdAt: first.createdAt.toISOString(),
        },
      ],
    });
    await revalidationBody();
  });

  it('sets the order, returns the summaries in it, records one event and revalidates the team page', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const first = await createStaffProfile(website, { name: 'First' });
    const second = await createStaffProfile(website, { name: 'Second', status: 'draft' });
    const third = await createStaffProfile(website, { name: 'Third' });
    await createStaffProfile(website, { deletedAt: new Date() });

    const res = await as(owner, 'patch', '/api/siteOwner/staffProfiles/order').send({
      websiteId: website.id,
      ids: [third.id, first.id, second.id],
    });

    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.data.map((profile) => [profile.name, profile.status]),
      [
        ['Third', 'published'],
        ['First', 'published'],
        ['Second', 'draft'],
      ],
    );
    assert.deepEqual(Object.keys(res.body.data[0]).sort(), [
      'createdAt',
      'id',
      'name',
      'publishAt',
      'publishedAt',
      'slug',
      'status',
    ]);
    assert.deepEqual(await auditEvents(), [
      {
        action: 'staff_profiles.reordered',
        actorId: owner.id,
        actorEmail: owner.email,
        targetType: 'website',
        targetId: website.id,
        metadata: { websiteId: website.id },
      },
    ]);
    assert.deepEqual(await revalidationBody(), {
      websiteId: website.id,
      ability: 'staffProfiles',
    });
  });

  it("returns 400 Invalid order. for a list missing one, with one twice, a deleted one or another's", async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const first = await createStaffProfile(website);
    const second = await createStaffProfile(website);
    const deleted = await createStaffProfile(website, { deletedAt: new Date() });
    const { website: other } = await createWebsite();
    const others = await createStaffProfile(other);

    for (const ids of [
      [first.id],
      [first.id, first.id],
      [first.id, second.id, deleted.id],
      [first.id, others.id],
    ]) {
      const res = await as(owner, 'patch', '/api/siteOwner/staffProfiles/order').send({
        websiteId: website.id,
        ids,
      });
      assert.equal(res.status, 400, JSON.stringify(ids));
      assert.deepEqual(res.body, INVALID_ORDER);
    }
    assert.deepEqual(await auditEvents(), []);
  });

  it("returns 404 for another owner's website", async () => {
    const { owner } = await ownerWithStaffProfiles();
    const { website: other } = await createWebsite();

    const res = await as(owner, 'patch', '/api/siteOwner/staffProfiles/order').send({
      websiteId: other.id,
      ids: [],
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, WEBSITE_NOT_FOUND);
  });
});

describe('POST /api/siteOwner/staffProfiles/batch', () => {
  // Sends a whole staff for the website; override any field.
  function sendStaff(owner, website, overrides = {}) {
    return as(owner, 'post', '/api/siteOwner/staffProfiles/batch').send({
      websiteId: website.id,
      profiles: [{ name: 'Jess' }],
      ...overrides,
    });
  }

  it('returns each StaffProfile whole, as stored, in list order', async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await sendStaff(owner, website, {
      status: 'draft',
      profiles: [
        {
          name: 'Jess Rivera',
          bio: 'Groomer.',
          email: 'jess@example.com',
          emailText: 'Email me',
          photo: photo(website),
          links: [{ text: 'Instagram', url: 'https://instagram.com/jess' }],
          portfolio: [image(website, { caption: 'First' })],
        },
        { name: 'Sam' },
      ],
    });

    assert.equal(res.status, 201);
    const stored = await prisma.staffProfile.findMany({ orderBy: { position: 'asc' } });
    const expected = await Promise.all(stored.map((row) => storedProfile(website, row.id)));
    assert.deepEqual(
      expected.map((profile) => [profile.name, profile.status]),
      [
        ['Jess Rivera', 'draft'],
        ['Sam', 'draft'],
      ],
    );
    assert.deepEqual(res.body, { data: expected });
    await revalidationBody();
  });

  it('creates the staff in list order after the existing profiles, one event each and one revalidation', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const existing = await createStaffProfile(website, { position: 0 });

    const res = await sendStaff(owner, website, {
      profiles: [
        { name: 'Jess Rivera', photo: photo(website), links: [{ text: 'A', url: 'https://a.io' }] },
        { name: 'Sam', portfolio: [image(website)] },
        { name: 'Jess Rivera' },
      ],
    });

    assert.equal(res.status, 201);
    assert.deepEqual(
      res.body.data.map((profile) => [profile.name, profile.slug, profile.status]),
      [
        ['Jess Rivera', 'jess-rivera', 'published'],
        ['Sam', 'sam', 'published'],
        ['Jess Rivera', 'jess-rivera-2', 'published'],
      ],
    );
    assert.deepEqual(res.body.data[0].photo, photo(website));
    assert.equal(res.body.data[1].portfolio.length, 1);
    const stored = await prisma.staffProfile.findMany({
      where: { id: { not: existing.id } },
      orderBy: { position: 'asc' },
      select: { id: true, position: true },
    });
    assert.deepEqual(
      stored.map((profile) => profile.id),
      res.body.data.map((profile) => profile.id),
    );
    assert.deepEqual(
      stored.map((profile) => profile.position),
      [1, 2, 3],
    );
    assert.deepEqual(
      await auditEvents(),
      res.body.data.map((profile) =>
        profileEvent(owner, 'staff_profile.created', profile.id, website.id),
      ),
    );
    assert.deepEqual(await revalidationBody(), { websiteId: website.id, ability: 'staffProfiles' });
    await assertNoSecrets(res.body);
  });

  it("makes every profile's crops in Cloudinary before the one revalidation", async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    await sendStaff(owner, website, {
      profiles: [
        { name: 'Jess', photo: photo(website, { src: imageSrc(website, 'jess') }) },
        { name: 'Sam' },
        { name: 'Ana', photo: photo(website, { src: imageSrc(website, 'ana') }) },
      ],
    });

    const folder = `${process.env.CLOUDINARY_FOLDER}/${website.mediaFolder}`;
    assert.deepEqual(
      (await cropRequests()).map((request) => request.public_id),
      [`${folder}/jess`, `${folder}/ana`],
    );
  });

  it('gives every profile the one status and go-live date, and refuses a date on published', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const publishAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();

    const drafts = await sendStaff(owner, website, {
      status: 'draft',
      publishAt,
      profiles: [{ name: 'Jess' }, { name: 'Sam' }],
    });
    const published = await sendStaff(owner, website, { publishAt });

    assert.equal(drafts.status, 201);
    assert.deepEqual(
      drafts.body.data.map((profile) => [profile.status, profile.publishAt]),
      [
        ['draft', publishAt],
        ['draft', publishAt],
      ],
    );
    assert.equal(published.status, 400);
    assert.deepEqual(published.body.error.fields, {
      publishAt: 'Only a draft can have a go-live date.',
    });
  });

  it('returns 400 on profiles for an empty, missing or over 5 list', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    const six = Array.from({ length: 6 }, () => ({ name: 'Jess' }));

    for (const [profiles, message] of [
      [[], 'Add at least one staff member.'],
      [undefined, 'Add at least one staff member.'],
      [six, 'Add up to 5 staff members here. You can add more once the staff is saved.'],
    ]) {
      const res = await sendStaff(owner, website, { profiles });
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, {
        error: { message: FIX_FIELDS, fields: { profiles: message } },
      });
    }
  });

  it("keys each profile's field messages by its place in the list", async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await sendStaff(owner, website, {
      profiles: [
        { name: 'Jess' },
        { name: ' ', links: [{ text: 'Site', url: 'http://example.com' }] },
      ],
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, {
      'profiles.1.name': 'Name is required.',
      'profiles.1.links.0.url': 'Must be a valid URL starting with https://',
    });
  });

  it('saves nothing when one profile fails: a photo off the frame on the third', async () => {
    const { owner, website } = await ownerWithStaffProfiles('portrait');
    const portrait = photo(website, { crop: { x: 0, y: 0, width: 800, height: 1000 } });

    const res = await sendStaff(owner, website, {
      profiles: [
        { name: 'Jess', photo: portrait },
        { name: 'Sam' },
        { name: 'Alex', photo: photo(website) },
      ],
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, {
      error: { message: FIX_FIELDS, fields: { 'profiles.2.photo.crop': PHOTO_CROP } },
    });
    assert.equal(await prisma.staffProfile.count(), 0);
  });

  it('returns 409 when the existing profiles plus the staff pass 15, and saves nothing', async () => {
    const { owner, website } = await ownerWithStaffProfiles();
    for (let i = 0; i < 14; i += 1) await createStaffProfile(website);

    const res = await sendStaff(owner, website, { profiles: [{ name: 'A' }, { name: 'B' }] });

    assert.equal(res.status, 409);
    assert.deepEqual(res.body, {
      error: { message: 'A website can have at most 15 staff profiles.' },
    });
    assert.equal(await prisma.staffProfile.count(), 14);
  });

  it("returns 403 without Staff Profiles, 404 for another owner's website, and Invalid image. outside the folder", async () => {
    const { owner, website } = await createOwnerWithWebsite();
    const { website: other } = await createWebsite();
    await createAbility(other, 'staffProfiles', { frame: 'square' });

    const without = await sendStaff(owner, website);
    const notTheirs = await sendStaff(owner, other);
    await createAbility(website, 'staffProfiles', { frame: 'square' });
    const outside = await sendStaff(owner, website, {
      profiles: [
        { name: 'Jess' },
        { name: 'Sam', portfolio: [image(website, { src: imageSrc(other) })] },
      ],
    });

    assert.equal(without.status, 403);
    assert.deepEqual(without.body, {
      error: { message: 'Add Staff Profiles to this website first.' },
    });
    assert.equal(notTheirs.status, 404);
    assert.deepEqual(notTheirs.body, WEBSITE_NOT_FOUND);
    assert.equal(outside.status, 400);
    assert.deepEqual(outside.body, INVALID_IMAGE);
    assert.equal(await prisma.staffProfile.count(), 0);
  });

  it("returns 400 on profiles.N.emailText for one profile's email text over 100 characters", async () => {
    const { owner, website } = await ownerWithStaffProfiles();

    const res = await sendStaff(owner, website, {
      profiles: [
        { name: 'Sam' },
        { name: 'Jess', email: 'jess@example.com', emailText: 'x'.repeat(101) },
      ],
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, {
      'profiles.1.emailText': 'Email text must be 100 characters or fewer.',
    });
  });
});
