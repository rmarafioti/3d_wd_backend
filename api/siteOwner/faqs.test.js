// Request tests for the site owner FAQ routes (api/siteOwner/faqs.js).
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
  createFaq,
  createAbility,
  createOwnerWithWebsite,
  sessionCookie,
  assertNoSecrets,
  auditEvents,
  mockFetch,
  fetchCalls,
  waitFor,
} = require('../../testing/helpers');

const FAQ_NOT_FOUND = { error: { message: 'FAQ not found.' } };
const WEBSITE_NOT_FOUND = { error: { message: 'Website not found.' } };
const INVALID_ORDER = { error: { message: 'Invalid order.' } };
const FIX_FIELDS = 'Please fix the highlighted fields.';
const UNKNOWN_ID = '019a0000-0000-7000-8000-000000000000';

let fetchMock;

beforeEach(async () => {
  await resetState();
  fetchMock = mockFetch(mock);
});
afterEach(() => mock.restoreAll());
after(disconnect);

// A site owner whose website has FAQs, as every route needs.
async function ownerWithFaqs() {
  const created = await createOwnerWithWebsite();
  await createAbility(created.website, 'faqs');
  return created;
}

// Sends a request as the given account. Writes carry the CSRF header.
function as(account, method, path) {
  const req = request(app)[method](path).set('Cookie', sessionCookie(account));
  return method === 'get' ? req : req.set(CSRF);
}

// The audit event a site owner's FAQ change writes, as audit_event rows return it.
function faqEvent(owner, action, faqId, websiteId) {
  return {
    action,
    actorId: owner.id,
    actorEmail: owner.email,
    targetType: 'faq',
    targetId: faqId,
    metadata: { websiteId },
  };
}

// Waits for the fire-and-forget revalidation call and returns the body it sent.
async function revalidationBody() {
  await waitFor(() => assert.equal(fetchCalls(fetchMock, '/api/revalidate').length, 1));
  const [{ options }] = fetchCalls(fetchMock, '/api/revalidate');
  return JSON.parse(options.body);
}

// A stored FAQ in the contract's Faq shape.
function toFaq(faq, website) {
  return {
    id: faq.id,
    websiteId: website.id,
    websiteName: website.websiteName,
    question: faq.question,
    answer: faq.answer,
    status: faq.status,
    publishedAt: faq.publishedAt && faq.publishedAt.toISOString(),
    createdAt: faq.createdAt.toISOString(),
    updatedAt: faq.updatedAt.toISOString(),
  };
}

describe('site owner FAQ route guards', () => {
  const routes = [
    ['post', '/api/siteOwner/faqs'],
    ['post', '/api/siteOwner/faqs/batch'],
    ['patch', '/api/siteOwner/faqs/order'],
    ['get', '/api/siteOwner/faqs/some-id'],
    ['patch', '/api/siteOwner/faqs/some-id'],
    ['patch', '/api/siteOwner/faqs/some-id/status'],
    ['delete', '/api/siteOwner/faqs/some-id'],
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
    const { owner, website } = await ownerWithFaqs();

    const res = await request(app)
      .post('/api/siteOwner/faqs')
      .set('Cookie', sessionCookie(owner))
      .send({ websiteId: website.id, question: 'Q?', answer: 'A.' });

    assert.equal(res.status, 403);
    assert.deepEqual(res.body, { error: { message: 'Request blocked.' } });
  });
});

describe('POST /api/siteOwner/faqs', () => {
  it('creates a published FAQ, trimmed, with its event and a revalidation', async () => {
    const { owner, website } = await ownerWithFaqs();

    const res = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: '  Do you groom cats? ',
      answer: 'We do:\n- short hair\n- **long hair**',
    });

    assert.equal(res.status, 201);
    const stored = await prisma.faq.findFirstOrThrow();
    assert.deepEqual(res.body, { data: toFaq(stored, website) });
    assert.equal(stored.question, 'Do you groom cats?');
    assert.equal(stored.answer, 'We do:\n- short hair\n- **long hair**');
    assert.equal(stored.status, 'published');
    assert.ok(stored.publishedAt);
    assert.equal(stored.position, 0);
    await assertNoSecrets(res.body);
    assert.deepEqual(await auditEvents(), [faqEvent(owner, 'faq.created', stored.id, website.id)]);
    assert.deepEqual(await revalidationBody(), { websiteId: website.id, faqId: stored.id });
  });

  it("creates a draft with no publishedAt, last after the website's FAQs", async () => {
    const { owner, website } = await ownerWithFaqs();
    await createFaq(website, { position: 0 });
    await createFaq(website, { position: 4 });

    const res = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: 'Q?',
      answer: 'A.',
      status: 'draft',
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, 'draft');
    assert.equal(res.body.data.publishedAt, null);
    const stored = await prisma.faq.findUniqueOrThrow({ where: { id: res.body.data.id } });
    assert.equal(stored.position, 5);
  });

  it('returns 400 on fields for a missing question and answer and an unknown status', async () => {
    const { owner, website } = await ownerWithFaqs();

    const res = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: ' ',
      status: 'live',
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, {
      error: {
        message: FIX_FIELDS,
        fields: {
          question: 'Question is required.',
          answer: 'Answer is required.',
          status: 'Status must be draft or published.',
        },
      },
    });
  });

  it('returns 400 for a question over 300 and an answer over 5000', async () => {
    const { owner, website } = await ownerWithFaqs();

    const res = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: 'q'.repeat(301),
      answer: 'a'.repeat(5001),
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, {
      question: 'Question must be 300 characters or fewer.',
      answer: 'Answer must be 5000 characters or fewer.',
    });
  });

  it('accepts a question of 300 and an answer of 5000', async () => {
    const { owner, website } = await ownerWithFaqs();

    const res = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: 'q'.repeat(300),
      answer: 'a'.repeat(5000),
    });

    assert.equal(res.status, 201);
  });

  it('returns 400 for a link in the answer that fails the link rules', async () => {
    const { owner, website } = await ownerWithFaqs();

    const res = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: 'Q?',
      answer: 'See [our page](http://example.com).',
    });

    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body.error.fields), ['answer']);
  });

  it("returns 404 for another site owner's website, and nothing is saved", async () => {
    const { owner } = await ownerWithFaqs();
    const { website: other } = await createWebsite();
    await createAbility(other, 'faqs');

    const res = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: other.id,
      question: 'Q?',
      answer: 'A.',
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, WEBSITE_NOT_FOUND);
    assert.equal(await prisma.faq.count(), 0);
  });

  it('returns 403 on a website without FAQs, or with FAQs removed', async () => {
    const { owner, website } = await createOwnerWithWebsite();

    const without = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: 'Q?',
      answer: 'A.',
    });
    await createAbility(website, 'faqs', { removedAt: new Date() });
    const removed = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: 'Q?',
      answer: 'A.',
    });

    for (const res of [without, removed]) {
      assert.equal(res.status, 403);
      assert.deepEqual(res.body, { error: { message: 'Add FAQs to this website first.' } });
    }
  });

  it('returns 409 past 25 FAQs, deleted ones not counted', async () => {
    const { owner, website } = await ownerWithFaqs();
    for (let i = 0; i < 24; i += 1) await createFaq(website);
    await createFaq(website, { deletedAt: new Date() });

    const last = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: 'Q?',
      answer: 'A.',
    });
    const over = await as(owner, 'post', '/api/siteOwner/faqs').send({
      websiteId: website.id,
      question: 'Q?',
      answer: 'A.',
    });

    assert.equal(last.status, 201);
    assert.equal(over.status, 409);
    assert.deepEqual(over.body, { error: { message: 'A website can have at most 25 FAQs.' } });
  });
});

describe('POST /api/siteOwner/faqs/batch', () => {
  function sendBatch(owner, body) {
    return as(owner, 'post', '/api/siteOwner/faqs/batch').send(body);
  }

  // `count` valid FAQs for a batch body.
  function faqList(count) {
    return Array.from({ length: count }, (_, i) => ({ question: `Q${i}?`, answer: `A${i}.` }));
  }

  it('saves the FAQs in list order after the existing ones, one status for all, revalidating once', async () => {
    const { owner, website } = await ownerWithFaqs();
    await createFaq(website, { position: 0 });

    const res = await sendBatch(owner, {
      websiteId: website.id,
      status: 'draft',
      faqs: [
        { question: ' First? ', answer: 'One.' },
        { question: 'Second?', answer: 'Two:\n- **a**\n- b' },
        { question: 'Third?', answer: 'Three.' },
      ],
    });

    assert.equal(res.status, 201);
    const stored = await prisma.faq.findMany({
      where: { id: { in: res.body.data.map((faq) => faq.id) } },
      orderBy: { position: 'asc' },
      include: { website: true },
    });
    assert.deepEqual(res.body, { data: stored.map((faq) => toFaq(faq, website)) });
    assert.deepEqual(
      stored.map((faq) => [faq.question, faq.position, faq.status]),
      [
        ['First?', 1, 'draft'],
        ['Second?', 2, 'draft'],
        ['Third?', 3, 'draft'],
      ],
    );
    await assertNoSecrets(res.body);
    assert.deepEqual(
      await auditEvents(),
      stored.map((faq) => faqEvent(owner, 'faq.created', faq.id, website.id)),
    );
    assert.deepEqual(await revalidationBody(), { websiteId: website.id, ability: 'faqs' });
  });

  it('publishes the batch unless the request says otherwise', async () => {
    const { owner, website } = await ownerWithFaqs();

    const res = await sendBatch(owner, { websiteId: website.id, faqs: faqList(2) });

    assert.equal(res.status, 201);
    for (const faq of res.body.data) {
      assert.equal(faq.status, 'published');
      assert.ok(faq.publishedAt);
    }
  });

  it('returns 400 naming each bad item, and saves none of the batch', async () => {
    const { owner, website } = await ownerWithFaqs();

    const res = await sendBatch(owner, {
      websiteId: website.id,
      faqs: [
        { question: 'Fine?', answer: 'Yes.' },
        { question: ' ', answer: 'Yes.' },
        { question: 'Link?', answer: 'See [it](http://example.com).' },
      ],
    });

    assert.equal(res.status, 400);
    assert.equal(res.body.error.message, FIX_FIELDS);
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), [
      'faqs.1.question',
      'faqs.2.answer',
    ]);
    assert.equal(res.body.error.fields['faqs.1.question'], 'Question is required.');
    assert.equal(await prisma.faq.count(), 0);
  });

  it('returns 400 on faqs for a missing, empty or over-25 list', async () => {
    const { owner, website } = await ownerWithFaqs();

    const missing = await sendBatch(owner, { websiteId: website.id });
    const empty = await sendBatch(owner, { websiteId: website.id, faqs: [] });
    const notList = await sendBatch(owner, { websiteId: website.id, faqs: 'x' });
    const over = await sendBatch(owner, { websiteId: website.id, faqs: faqList(26) });

    for (const res of [missing, empty, notList]) {
      assert.equal(res.status, 400);
      assert.deepEqual(res.body.error.fields, { faqs: 'Add at least one FAQ.' });
    }
    assert.equal(over.status, 400);
    assert.deepEqual(over.body.error.fields, { faqs: 'A website can have at most 25 FAQs.' });
  });

  it('returns 409 when the batch would take the website past 25, and saves none of it', async () => {
    const { owner, website } = await ownerWithFaqs();
    for (let i = 0; i < 23; i += 1) await createFaq(website);

    const over = await sendBatch(owner, { websiteId: website.id, faqs: faqList(3) });
    const fits = await sendBatch(owner, { websiteId: website.id, faqs: faqList(2) });

    assert.equal(over.status, 409);
    assert.deepEqual(over.body, { error: { message: 'A website can have at most 25 FAQs.' } });
    assert.equal(fits.status, 201);
    assert.equal(await prisma.faq.count(), 25);
  });

  it("returns 404 for another site owner's website and 403 without FAQs", async () => {
    const { owner, website } = await createOwnerWithWebsite();
    const { website: other } = await createWebsite();
    await createAbility(other, 'faqs');

    const notYours = await sendBatch(owner, { websiteId: other.id, faqs: faqList(1) });
    const noAbility = await sendBatch(owner, { websiteId: website.id, faqs: faqList(1) });

    assert.equal(notYours.status, 404);
    assert.deepEqual(notYours.body, WEBSITE_NOT_FOUND);
    assert.equal(noAbility.status, 403);
    assert.deepEqual(noAbility.body, { error: { message: 'Add FAQs to this website first.' } });
    assert.equal(await prisma.faq.count(), 0);
  });
});

describe('GET /api/siteOwner/faqs/:id', () => {
  it('returns the FAQ', async () => {
    const { owner, website } = await ownerWithFaqs();
    const faq = await createFaq(website);

    const res = await as(owner, 'get', `/api/siteOwner/faqs/${faq.id}`);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { data: toFaq(faq, website) });
  });

  it("returns 404 for another site owner's, a deleted and an unknown FAQ", async () => {
    const { owner, website } = await ownerWithFaqs();
    const { website: other } = await createWebsite();
    const others = await createFaq(other);
    const deleted = await createFaq(website, { deletedAt: new Date() });

    for (const id of [others.id, deleted.id, UNKNOWN_ID]) {
      const res = await as(owner, 'get', `/api/siteOwner/faqs/${id}`);

      assert.equal(res.status, 404);
      assert.deepEqual(res.body, FAQ_NOT_FOUND);
    }
  });
});

describe('PATCH /api/siteOwner/faqs/:id', () => {
  it('saves the question and answer, keeping status and position, with its event', async () => {
    const { owner, website } = await ownerWithFaqs();
    const faq = await createFaq(website, { status: 'draft', position: 3 });

    const res = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}`).send({
      question: 'New question?',
      answer: 'New answer.',
      status: 'published',
      position: 0,
    });

    assert.equal(res.status, 200);
    const stored = await prisma.faq.findUniqueOrThrow({ where: { id: faq.id } });
    assert.deepEqual(res.body, { data: toFaq(stored, website) });
    assert.equal(stored.question, 'New question?');
    assert.equal(stored.answer, 'New answer.');
    assert.equal(stored.status, 'draft');
    assert.equal(stored.position, 3);
    assert.deepEqual(await auditEvents(), [faqEvent(owner, 'faq.updated', faq.id, website.id)]);
    assert.deepEqual(await revalidationBody(), { websiteId: website.id, faqId: faq.id });
  });

  it('returns 400 for a blank question, and nothing changes', async () => {
    const { owner, website } = await ownerWithFaqs();
    const faq = await createFaq(website);

    const res = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}`).send({
      question: '',
      answer: 'A.',
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, { question: 'Question is required.' });
    const stored = await prisma.faq.findUniqueOrThrow({ where: { id: faq.id } });
    assert.equal(stored.question, faq.question);
  });

  it("returns 404 for another site owner's FAQ", async () => {
    const { owner } = await ownerWithFaqs();
    const { website: other } = await createWebsite();
    const faq = await createFaq(other);

    const res = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}`).send({
      question: 'Q?',
      answer: 'A.',
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, FAQ_NOT_FOUND);
  });
});

describe('PATCH /api/siteOwner/faqs/:id/status', () => {
  it('returns the whole Faq as stored after the change', async () => {
    const { owner, website } = await ownerWithFaqs();
    const faq = await createFaq(website, { answer: 'Yes, **most** days.' });

    const res = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}/status`).send({
      status: 'draft',
    });

    assert.equal(res.status, 200);
    const stored = await prisma.faq.findUniqueOrThrow({ where: { id: faq.id } });
    assert.equal(stored.status, 'draft');
    assert.deepEqual(res.body, { data: toFaq(stored, website) });
    await revalidationBody();
  });

  it('drafts and publishes, clearing and stamping publishedAt, with their events', async () => {
    const { owner, website } = await ownerWithFaqs();
    const faq = await createFaq(website, { publishedAt: new Date('2026-01-01T00:00:00Z') });

    const drafted = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}/status`).send({
      status: 'draft',
    });
    const published = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}/status`).send({
      status: 'published',
    });

    assert.equal(drafted.status, 200);
    assert.equal(drafted.body.data.status, 'draft');
    assert.equal(drafted.body.data.publishedAt, null);
    assert.equal(published.body.data.status, 'published');
    assert.ok(new Date(published.body.data.publishedAt) > new Date('2026-01-01T00:00:00Z'));
    assert.deepEqual(await auditEvents(), [
      faqEvent(owner, 'faq.drafted', faq.id, website.id),
      faqEvent(owner, 'faq.published', faq.id, website.id),
    ]);
  });

  it('keeps publishedAt when a published FAQ is published again', async () => {
    const { owner, website } = await ownerWithFaqs();
    const publishedAt = new Date('2026-01-01T00:00:00Z');
    const faq = await createFaq(website, { publishedAt });

    const res = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}/status`).send({
      status: 'published',
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.publishedAt, publishedAt.toISOString());
  });

  it('returns 400 for an unknown status', async () => {
    const { owner, website } = await ownerWithFaqs();
    const faq = await createFaq(website);

    const res = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}/status`).send({
      status: 'live',
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, { status: 'Status must be draft or published.' });
  });

  it("returns 404 for another site owner's FAQ", async () => {
    const { owner } = await ownerWithFaqs();
    const { website: other } = await createWebsite();
    const faq = await createFaq(other);

    const res = await as(owner, 'patch', `/api/siteOwner/faqs/${faq.id}/status`).send({
      status: 'draft',
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, FAQ_NOT_FOUND);
  });
});

describe('DELETE /api/siteOwner/faqs/:id', () => {
  it('stamps deletedAt, keeps the row, writes its event and revalidates', async () => {
    const { owner, website } = await ownerWithFaqs();
    const faq = await createFaq(website);

    const res = await as(owner, 'delete', `/api/siteOwner/faqs/${faq.id}`);

    assert.equal(res.status, 204);
    const stored = await prisma.faq.findUniqueOrThrow({ where: { id: faq.id } });
    assert.ok(stored.deletedAt);
    assert.deepEqual(await auditEvents(), [faqEvent(owner, 'faq.deleted', faq.id, website.id)]);
    assert.deepEqual(await revalidationBody(), { websiteId: website.id, faqId: faq.id });
  });

  it("returns 404 for another site owner's and an already deleted FAQ", async () => {
    const { owner, website } = await ownerWithFaqs();
    const { website: other } = await createWebsite();
    const others = await createFaq(other);
    const deleted = await createFaq(website, { deletedAt: new Date() });

    for (const id of [others.id, deleted.id]) {
      const res = await as(owner, 'delete', `/api/siteOwner/faqs/${id}`);

      assert.equal(res.status, 404);
      assert.deepEqual(res.body, FAQ_NOT_FOUND);
    }
  });
});

describe('PATCH /api/siteOwner/faqs/order', () => {
  it('returns each FaqSummary whole, in the new order', async () => {
    const { owner, website } = await ownerWithFaqs();
    const publishedAt = new Date('2026-01-01T00:00:00Z');
    const first = await createFaq(website, { position: 0, question: 'First?', publishedAt });
    const second = await createFaq(website, { position: 1, question: 'Second?', status: 'draft' });

    const res = await as(owner, 'patch', '/api/siteOwner/faqs/order').send({
      websiteId: website.id,
      ids: [second.id, first.id],
    });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      data: [
        {
          id: second.id,
          question: 'Second?',
          status: 'draft',
          publishedAt: null,
          createdAt: second.createdAt.toISOString(),
        },
        {
          id: first.id,
          question: 'First?',
          status: 'published',
          publishedAt: '2026-01-01T00:00:00.000Z',
          createdAt: first.createdAt.toISOString(),
        },
      ],
    });
    await revalidationBody();
  });

  it('sets the order and returns the summaries in it, with one event on the website', async () => {
    const { owner, website } = await ownerWithFaqs();
    const first = await createFaq(website, { position: 0 });
    const second = await createFaq(website, { position: 1, status: 'draft' });

    const res = await as(owner, 'patch', '/api/siteOwner/faqs/order').send({
      websiteId: website.id,
      ids: [second.id, first.id],
    });

    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.data.map((faq) => faq.id),
      [second.id, first.id],
    );
    assert.deepEqual(Object.keys(res.body.data[0]).sort(), [
      'createdAt',
      'id',
      'publishedAt',
      'question',
      'status',
    ]);
    const stored = await prisma.faq.findMany({ orderBy: { position: 'asc' } });
    assert.deepEqual(
      stored.map((faq) => faq.id),
      [second.id, first.id],
    );
    assert.deepEqual(await auditEvents(), [
      {
        action: 'faqs.reordered',
        actorId: owner.id,
        actorEmail: owner.email,
        targetType: 'website',
        targetId: website.id,
        metadata: { websiteId: website.id },
      },
    ]);
    assert.deepEqual(await revalidationBody(), { websiteId: website.id, ability: 'faqs' });
  });

  it("returns 400 Invalid order. for a list missing one, with one twice, a deleted one or another's", async () => {
    const { owner, website } = await ownerWithFaqs();
    const first = await createFaq(website);
    const second = await createFaq(website);
    const deleted = await createFaq(website, { deletedAt: new Date() });
    const { website: other } = await createWebsite();
    const others = await createFaq(other);

    for (const ids of [
      [first.id],
      [first.id, first.id],
      [first.id, second.id, deleted.id],
      [first.id, others.id],
    ]) {
      const res = await as(owner, 'patch', '/api/siteOwner/faqs/order').send({
        websiteId: website.id,
        ids,
      });

      assert.equal(res.status, 400);
      assert.deepEqual(res.body, INVALID_ORDER);
    }
  });

  it("returns 404 for another site owner's website", async () => {
    const { owner } = await ownerWithFaqs();
    const { website: other } = await createWebsite();

    const res = await as(owner, 'patch', '/api/siteOwner/faqs/order').send({
      websiteId: other.id,
      ids: [],
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, WEBSITE_NOT_FOUND);
  });
});
