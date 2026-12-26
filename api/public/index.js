// Public routes, mounted at /api/public: a client website's published posts, its galleries by slug,
// its staff profiles, its FAQs and its contact form, called server-side with its API key.
const express = require('express');
const prisma = require('../../prisma');
const requireApiKey = require('../../middleware/requireApiKey');
const {
  invalidApiKeyRateLimit,
  publicApiRateLimit,
  websiteContactRateLimit,
} = require('../../lib/rateLimit');
const { toDateOnly } = require('../../lib/dates');
const { toBody } = require('../../lib/postBody');
const { ServerError } = require('../../errors');
const { CROP_SELECT, IMAGE_SELECT, toPublicImage } = require('../../lib/galleryImages');
const {
  DEFAULT_EMAIL_TEXT,
  PHOTO_SELECT,
  LINKS_SELECT,
  toPublicPhoto,
} = require('../../lib/staffProfiles');
const { shownOnceLiveWhere } = require('../../lib/orderedItems');
const { validate } = require('../../validation/validate');
const { websiteContactSchema } = require('../../validation/contact');
const { AUDIT_ACTIONS, recordAuditEvent } = require('../../lib/audit');
const sendWebsiteInquiryEmail = require('../../services/websiteInquiryEmail');

const router = express.Router();
router.use(invalidApiKeyRateLimit, requireApiKey, publicApiRateLimit);

const GALLERY_NOT_FOUND = 'Gallery not found.';
const STAFF_PROFILE_NOT_FOUND = 'Staff profile not found.';
// Up to 3 photos of at most 1 MB, sent as base64 (a third larger), plus the text fields. app.js
// skips its 256 KB parser for this route, so the key is checked before a large body is read.
const parseContactBody = express.json({ limit: '5mb' });

// GET /api/public/posts — the website's published posts (never a deleted one), newest first, each
// body in reading order; none while posts are turned off. A website finds a post by its slug in
// this list. postName is internal and is never returned here; neither are image ids.
router.get('/posts', async (req, res) => {
  const posts = await prisma.post.findMany({
    where: {
      websiteId: req.website.id,
      status: 'published',
      deletedAt: null,
      website: { abilities: { none: { kind: 'posts', turnedOn: false } } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      slug: true,
      header: true,
      subHeader: true,
      postDate: true,
      createdAt: true,
      updatedAt: true,
      elements: {
        orderBy: { position: 'asc' },
        select: {
          type: true,
          text: true,
          image: { select: { src: true, width: true, height: true, altText: true } },
        },
      },
    },
  });

  const data = posts.map(({ elements, ...post }) => ({
    ...post,
    postDate: toDateOnly(post.postDate),
    body: toBody(elements),
  }));
  res.json({ data });
});

// GET /api/public/galleries/:slug — one of the website's published galleries (never a deleted one,
// nor while galleries are turned off or removed), its images in order, each with its thumbnail and
// mobile versions when the site owner cropped them. galleryName is internal and is never returned
// here; neither are image ids.
router.get('/galleries/:slug', async (req, res) => {
  const gallery = await prisma.gallery.findFirst({
    where: {
      websiteId: req.website.id,
      slug: req.params.slug,
      status: 'published',
      deletedAt: null,
      website: {
        abilities: {
          none: { kind: 'galleries', OR: [{ turnedOn: false }, { removedAt: { not: null } }] },
        },
      },
    },
    select: {
      id: true,
      slug: true,
      title: true,
      copy: true,
      createdAt: true,
      updatedAt: true,
      images: {
        orderBy: { position: 'asc' },
        select: {
          src: true,
          width: true,
          height: true,
          altText: true,
          caption: true,
          ...CROP_SELECT,
        },
      },
    },
  });
  if (!gallery) throw new ServerError(404, GALLERY_NOT_FOUND);

  res.json({ data: { ...gallery, images: gallery.images.map(toPublicImage) } });
});

// GET /api/public/staffProfiles — the team page: the website's published staff profiles (never a
// deleted one) in the site owner's order, each with its name, slug, photo and links; none while
// Staff Profiles isn't live and on. A website is capped at 15, so the list is whole, not paged. The
// portfolio is left out to keep the page light: one profile by its slug has it.
router.get('/staffProfiles', async (req, res) => {
  const profiles = await prisma.staffProfile.findMany({
    where: {
      websiteId: req.website.id,
      status: 'published',
      deletedAt: null,
      ...shownOnceLiveWhere('staffProfiles'),
    },
    orderBy: { position: 'asc' },
    select: { id: true, slug: true, name: true, ...PHOTO_SELECT, links: LINKS_SELECT },
  });

  const data = profiles.map((profile) => ({
    id: profile.id,
    slug: profile.slug,
    name: profile.name,
    photo: toPublicPhoto(profile),
    links: profile.links,
  }));
  res.json({ data });
});

// GET /api/public/faqs — the FAQ section: the website's published FAQs (never a deleted one) in the
// site owner's order; none while FAQs isn't live and on. A website is capped at 25, so the list is
// whole, not paged. The answer is returned as stored, its paragraph formatting for the website to
// render.
router.get('/faqs', async (req, res) => {
  const faqs = await prisma.faq.findMany({
    where: {
      websiteId: req.website.id,
      status: 'published',
      deletedAt: null,
      ...shownOnceLiveWhere('faqs'),
    },
    orderBy: { position: 'asc' },
    select: { id: true, question: true, answer: true },
  });
  res.json({ data: faqs });
});

// GET /api/public/staffProfiles/:slug — one published staff profile with everything: bio, email,
// photo, links and its portfolio in order. Image ids are never returned here.
router.get('/staffProfiles/:slug', async (req, res) => {
  const profile = await prisma.staffProfile.findFirst({
    where: {
      websiteId: req.website.id,
      slug: req.params.slug,
      status: 'published',
      deletedAt: null,
      ...shownOnceLiveWhere('staffProfiles'),
    },
    select: {
      id: true,
      slug: true,
      name: true,
      bio: true,
      email: true,
      emailText: true,
      ...PHOTO_SELECT,
      createdAt: true,
      updatedAt: true,
      links: LINKS_SELECT,
      portfolio: IMAGE_SELECT,
    },
  });
  if (!profile) throw new ServerError(404, STAFF_PROFILE_NOT_FOUND);

  const data = {
    id: profile.id,
    slug: profile.slug,
    name: profile.name,
    bio: profile.bio,
    email: profile.email,
    emailText: profile.email ? (profile.emailText ?? DEFAULT_EMAIL_TEXT) : null,
    photo: toPublicPhoto(profile),
    links: profile.links,
    portfolio: profile.portfolio.map(toPublicImage),
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
  res.json({ data });
});

// POST /api/public/contact — body { name, email, message?, extras?, images? }. Saves a message
// from the website's contact form with its audit event, then emails it to the website's site
// owners with its photos attached, not awaited. The photos are never stored, only their count.
router.post('/contact', websiteContactRateLimit, parseContactBody, async (req, res) => {
  const { images, ...input } = validate(websiteContactSchema, req.body ?? {});

  const inquiry = await prisma.$transaction(async (tx) => {
    const created = await tx.websiteInquiry.create({
      data: {
        ...input,
        extras: input.extras.length > 0 ? input.extras : undefined,
        imageCount: images.length,
        websiteId: req.website.id,
      },
      select: { id: true },
    });
    // No actor: the visitor isn't an account. The ip is the website's server.
    await recordAuditEvent(tx, req, {
      action: AUDIT_ACTIONS.WEBSITE_INQUIRY_RECEIVED,
      actorId: null,
      actorEmail: null,
      targetType: 'website_inquiry',
      targetId: created.id,
      metadata: { websiteId: req.website.id, imageCount: images.length },
    });
    return created;
  });

  res.status(201).json({ data: { received: true } });
  sendWebsiteInquiryEmail(inquiry.id, images);
});

module.exports = router;
