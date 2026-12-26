// Site owner FAQ routes, mounted at /api/siteOwner/faqs: create one or a whole FAQ section, read,
// edit, draft or publish, delete, and order the FAQ section.
const express = require('express');
const prisma = require('../../prisma');
const { ServerError } = require('../../errors');
const { validate } = require('../../validation/validate');
const {
  createFaqSchema,
  createFaqsSchema,
  updateFaqSchema,
  faqStatusSchema,
} = require('../../validation/faq');
const { orderSchema } = require('../../validation/fields');
const { ownedWebsiteWhere, findOwnedContent } = require('../../lib/ownership');
const { retryOnClash } = require('../../lib/retry');
const { assertRoomForItems, nextPosition, reorderItems } = require('../../lib/orderedItems');
const { AUDIT_ACTIONS, recordContentEvent } = require('../../lib/audit');
const { toStatusData, toNewStatusData } = require('../../lib/status');
const revalidate = require('../../services/revalidate');

const router = express.Router();

const FAQ_NOT_FOUND = 'FAQ not found.';
const WEBSITE_NOT_FOUND = 'Website not found.';
const ADD_FAQS_FIRST = 'Add FAQs to this website first.';

const FAQ_SELECT = {
  id: true,
  websiteId: true,
  question: true,
  answer: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  website: { select: { websiteName: true } },
};

// Prisma row (selected with FAQ_SELECT) → the contract's Faq shape.
function toFaq(faq) {
  return {
    id: faq.id,
    websiteId: faq.websiteId,
    websiteName: faq.website.websiteName,
    question: faq.question,
    answer: faq.answer,
    status: faq.status,
    publishedAt: faq.publishedAt,
    createdAt: faq.createdAt,
    updatedAt: faq.updatedAt,
  };
}

// An FAQ has no go-live date: the status columns lib/status.js gives, without its publishAt.
function withoutGoLiveDate({ publishAt, ...statusData }) {
  return statusData;
}

// The site owner's website a create is for: 404 when it isn't theirs, 403 without FAQs.
async function assertWebsiteForCreate(req, websiteId) {
  const website = await prisma.website.findFirst({
    where: { id: websiteId, ...ownedWebsiteWhere(req.user.id) },
    select: {
      id: true,
      abilities: { where: { kind: 'faqs', removedAt: null }, select: { id: true } },
    },
  });
  if (!website) throw new ServerError(404, WEBSITE_NOT_FOUND);
  if (website.abilities.length === 0) throw new ServerError(403, ADD_FAQS_FIRST);
  return website;
}

// FAQs in list order after the website's last one, each with its audit event, in one transaction:
// if any insert fails nothing is saved. Serializable, so two creates at once can't both pass the
// cap or take one position: Postgres fails one, and retryOnClash runs it again. Returns them in
// order.
function createFaqs(req, websiteId, status, faqs) {
  return retryOnClash(() =>
    prisma.$transaction(
      async (tx) => {
        await assertRoomForItems(tx, 'faqs', websiteId, faqs.length);
        const first = await nextPosition(tx, 'faqs', websiteId);
        const created = [];
        for (const [index, faq] of faqs.entries()) {
          const row = await tx.faq.create({
            data: {
              websiteId,
              position: first + index,
              question: faq.question,
              answer: faq.answer,
              ...withoutGoLiveDate(toNewStatusData(status, null)),
            },
            select: FAQ_SELECT,
          });
          await recordContentEvent(tx, req, AUDIT_ACTIONS.FAQ_CREATED, 'faq', row);
          created.push(row);
        }
        return created;
      },
      { isolationLevel: 'Serializable' },
    ),
  );
}

// POST /api/siteOwner/faqs — create an FAQ, last in the FAQ section.
router.post('/', async (req, res) => {
  const input = validate(createFaqSchema, req.body ?? {});

  const website = await assertWebsiteForCreate(req, input.websiteId);
  const [faq] = await createFaqs(req, website.id, input.status, [input]);

  res.status(201).json({ data: toFaq(faq) });
  revalidate(website.id, { faqId: faq.id });
});

// POST /api/siteOwner/faqs/batch — Create FAQs: a whole FAQ section, 1 to 25 FAQs in one save, all
// or nothing, in list order after any FAQs the website has. One status for them all.
router.post('/batch', async (req, res) => {
  const { websiteId, status, faqs } = validate(createFaqsSchema, req.body ?? {});

  const website = await assertWebsiteForCreate(req, websiteId);
  const created = await createFaqs(req, website.id, status, faqs);

  res.status(201).json({ data: created.map(toFaq) });
  // The FAQ section gains several FAQs at once, so the ability's pages are revalidated.
  revalidate(website.id, { ability: 'faqs' });
});

// PATCH /api/siteOwner/faqs/order — the FAQ section's order: the website's FAQs, every one of them
// once, first to last.
router.patch('/order', async (req, res) => {
  const input = validate(orderSchema, req.body ?? {});

  const { websiteId, items } = await reorderItems(req, 'faqs', input);

  res.json({ data: items });
  // The whole FAQ section changes, so the ability's pages are revalidated, not one FAQ's.
  revalidate(websiteId, { ability: 'faqs' });
});

// GET /api/siteOwner/faqs/:id — one FAQ.
router.get('/:id', async (req, res) => {
  const faq = await findOwnedContent(prisma.faq, req.user.id, req.params.id, FAQ_SELECT);
  if (!faq) throw new ServerError(404, FAQ_NOT_FOUND);
  res.json({ data: toFaq(faq) });
});

// PATCH /api/siteOwner/faqs/:id — the edit form: question and answer. websiteId, status and
// position can't be changed here.
router.patch('/:id', async (req, res) => {
  const input = validate(updateFaqSchema, req.body ?? {});

  const faq = await findOwnedContent(prisma.faq, req.user.id, req.params.id, {
    id: true,
    websiteId: true,
  });
  if (!faq) throw new ServerError(404, FAQ_NOT_FOUND);

  const updated = await prisma.$transaction(async (tx) => {
    await recordContentEvent(tx, req, AUDIT_ACTIONS.FAQ_UPDATED, 'faq', faq);
    return tx.faq.update({
      where: { id: faq.id },
      data: { question: input.question, answer: input.answer },
      select: FAQ_SELECT,
    });
  });

  res.json({ data: toFaq(updated) });
  revalidate(faq.websiteId, { faqId: faq.id });
});

// PATCH /api/siteOwner/faqs/:id/status — set an FAQ to draft or published. A draft keeps its place
// in the order and is hidden from the client website.
router.patch('/:id/status', async (req, res) => {
  const { status } = validate(faqStatusSchema, req.body ?? {});

  const faq = await findOwnedContent(prisma.faq, req.user.id, req.params.id, {
    id: true,
    websiteId: true,
    status: true,
  });
  if (!faq) throw new ServerError(404, FAQ_NOT_FOUND);

  const action = status === 'published' ? AUDIT_ACTIONS.FAQ_PUBLISHED : AUDIT_ACTIONS.FAQ_DRAFTED;
  const updated = await prisma.$transaction(async (tx) => {
    await recordContentEvent(tx, req, action, 'faq', faq);
    return tx.faq.update({
      where: { id: faq.id },
      data: withoutGoLiveDate(toStatusData(status, faq.status)),
      select: FAQ_SELECT,
    });
  });

  res.json({ data: toFaq(updated) });
  revalidate(faq.websiteId, { faqId: faq.id });
});

// DELETE /api/siteOwner/faqs/:id — soft delete: stamps deletedAt, so the FAQ leaves the client
// website but stays in the database, restorable from Recently Deleted for 30 days.
router.delete('/:id', async (req, res) => {
  const faq = await findOwnedContent(prisma.faq, req.user.id, req.params.id, {
    id: true,
    websiteId: true,
  });
  if (!faq) throw new ServerError(404, FAQ_NOT_FOUND);

  await prisma.$transaction(async (tx) => {
    await recordContentEvent(tx, req, AUDIT_ACTIONS.FAQ_DELETED, 'faq', faq);
    await tx.faq.update({ where: { id: faq.id }, data: { deletedAt: new Date() } });
  });

  res.status(204).end();
  revalidate(faq.websiteId, { faqId: faq.id });
});

module.exports = router;
