// Zod field builders and schemas shared by the schemas in validation/, and the go-live date checks,
// so a rule more than one uses can't drift between them.
const { z } = require('zod');
const { blankToUndefined } = require('./validate');
const { ServerError } = require('../errors');

const DEFAULT_PAGE_SIZE = 50;
const PUBLISH_AT_DRAFT_ONLY = 'Only a draft can have a go-live date.';
const PUBLISH_AT_IN_FUTURE = 'Pick a go-live date after today.';
const THUMBNAIL_CROP_MESSAGE = 'Thumbnail crop must be a square inside the image.';
const MOBILE_CROP_MESSAGE =
  'Mobile crop must be inside the image and at least as tall as it is wide.';
const THUMBNAILS_MESSAGE = 'Add a thumbnail crop to every image, or remove them all.';
const MOBILES_MESSAGE = 'Add a mobile crop to every image, or remove them all.';
const SHAPES_MESSAGE = 'Every mobile crop must be the same shape.';
// Link URLs follow the same https rule as image URLs.
const LINK_URL = httpsUrl('Link URL');

function requiredText(label, max) {
  return z.preprocess(
    blankToUndefined,
    z
      .string({ error: `${label} is required.` })
      .max(max, `${label} must be ${max} characters or fewer.`),
  );
}

function optionalText(label, max) {
  return z
    .preprocess(
      blankToUndefined,
      z.string().max(max, `${label} must be ${max} characters or fewer.`).optional(),
    )
    .transform((value) => value ?? null);
}

function httpsUrl(label) {
  return z.preprocess(
    blankToUndefined,
    z.url({
      protocol: /^https$/,
      error: (issue) =>
        issue.input === undefined
          ? `${label} is required.`
          : 'Must be a valid URL starting with https://',
    }),
  );
}

// The index of the first character from `start` that passes `isStop`, or text.length.
function scanTo(text, start, isStop) {
  let index = start;
  while (index < text.length && !isStop(text[index])) index += 1;
  return index;
}

// Every [link text](url) in a paragraph, left to right. Link text has no ] or line break; the URL
// has no whitespace and ends at the first ). Anything else is plain text.
// Each character is read about once, so a long paragraph of unmatched [ or ]( stays fast:
// - a [ whose link text never reaches ]( fails the same way for every [ before that point,
//   so the search skips past it;
// - a URL that ran out before a ) is remembered, and a later URL starting before that point
//   fails without being read again.
function findLinks(text) {
  const links = [];
  let urlStopAt = -1;
  let open = text.indexOf('[');
  while (open !== -1) {
    const close = scanTo(text, open + 1, (char) => char === ']' || char === '\n');
    let next = close + 1;
    if (text[close] === ']' && text[close + 1] === '(') {
      const urlStart = close + 2;
      const urlEnd =
        urlStart <= urlStopAt
          ? urlStopAt
          : scanTo(text, urlStart, (char) => char === ')' || /\s/.test(char));
      if (text[urlEnd] === ')') {
        links.push({ linkText: text.slice(open + 1, close), url: text.slice(urlStart, urlEnd) });
        next = urlEnd + 1;
      } else {
        urlStopAt = urlEnd;
      }
    }
    open = text.indexOf('[', next);
  }
  return links;
}

// The message for the first failing link in a paragraph, or null when every link passes.
// A link's text is checked before its URL.
function findLinkError(text) {
  for (const { linkText, url } of findLinks(text)) {
    const name = linkText.trim();
    if (!name) return 'Each link needs link text.';
    if (name.length > 100) return 'Link text must be 100 characters or fewer.';
    if (!LINK_URL.safeParse(url).success) {
      return 'Each link must be a valid URL starting with https://';
    }
  }
  return null;
}

// Text that may hold paragraph formatting (docs/endpoints.md → Paragraph formatting): a post
// paragraph, an update's body or a thread message. Every link in it must pass.
function formattedText(label, max) {
  return requiredText(label, max).superRefine((text, ctx) => {
    const message = findLinkError(text);
    if (message) ctx.addIssue({ code: 'custom', message });
  });
}

// Image width/height: whole numbers 1–10000 (next/image on the client website needs them).
function dimension(label) {
  const message = `${label} must be a whole number between 1 and 10000.`;
  return z.number({ error: message }).int(message).min(1, message).max(10000, message);
}

// Optional on edit: existing items carry their id, new ones have none.
const itemId = z.preprocess(blankToUndefined, z.string().optional());

// The website a post, gallery, staff profile or FAQ is created for, an ability is added to, or an
// upload is signed for.
const websiteId = z.preprocess(blankToUndefined, z.string({ error: 'Website is required.' }));

// An email address is trimmed and lowercased before validation, so it is compared and stored
// lowercase. Blank is undefined.
function toLowerEmail(value) {
  const trimmed = blankToUndefined(value);
  return typeof trimmed === 'string' ? trimmed.toLowerCase() : trimmed;
}

// An email address: an account's, or a contact form sender's.
const email = z.preprocess(
  toLowerEmail,
  z.email({
    error: (issue) =>
      issue.input === undefined ? 'Email is required.' : 'Enter a valid email address.',
  }),
);

// An email address that may be left blank (a staff profile's): blank is null.
const optionalEmail = z
  .preprocess(toLowerEmail, z.email({ error: 'Enter a valid email address.' }).optional())
  .transform((value) => value ?? null);

// An uploaded image's fields, the same in a post body, a gallery and a staff profile.
const imageShape = {
  src: httpsUrl('Image URL'),
  width: dimension('Width'),
  height: dimension('Height'),
  altText: requiredText('Alt text', 200),
};

// A crop's numbers are whole pixels: x and y from 0, width and height from 1. Whether it fits the
// image is checked on the image, which knows its own size. Absent or null is no crop.
function cropField(message) {
  const offset = z.number({ error: message }).int(message).min(0, message);
  const size = z.number({ error: message }).int(message).min(1, message);
  return z
    .object({ x: offset, y: offset, width: size, height: size }, { error: message })
    .nullish()
    .transform((crop) => crop ?? null);
}

function fitsImage(crop, image) {
  return crop.x + crop.width <= image.width && crop.y + crop.height <= image.height;
}

// Adds the crop's message on the crop itself (images.N.thumbnailCrop) when it doesn't fit the
// image, or doesn't have the shape it needs.
function refineCrops(image, ctx) {
  const { thumbnailCrop, mobileCrop } = image;
  const isSquare = thumbnailCrop && thumbnailCrop.width === thumbnailCrop.height;
  if (thumbnailCrop && !(isSquare && fitsImage(thumbnailCrop, image))) {
    ctx.addIssue({ code: 'custom', path: ['thumbnailCrop'], message: THUMBNAIL_CROP_MESSAGE });
  }
  const isPortrait = mobileCrop && mobileCrop.height >= mobileCrop.width;
  if (mobileCrop && !(isPortrait && fitsImage(mobileCrop, image))) {
    ctx.addIssue({ code: 'custom', path: ['mobileCrop'], message: MOBILE_CROP_MESSAGE });
  }
}

// Two crops have the same shape when their width / height are within 1%, which allows for
// whole-pixel rounding (a 4:5 crop scaled to 750 × 938). The frontend's sameShape is the same rule.
function sameShape(a, b) {
  const ratio = b.width / b.height;
  return Math.abs(a.width / a.height - ratio) <= ratio * 0.01;
}

// The crop rules across a list of images (a gallery's or a portfolio's), on the list itself. The
// first mobile crop in list order sets the shape the others must match.
function refineCropConsistency(images, ctx) {
  const addIssue = (message) => ctx.addIssue({ code: 'custom', path: [], message });
  const thumbnails = images.filter((image) => image.thumbnailCrop);
  if (thumbnails.length > 0 && thumbnails.length < images.length) addIssue(THUMBNAILS_MESSAGE);

  const mobiles = images.map((image) => image.mobileCrop).filter(Boolean);
  if (mobiles.length > 0 && mobiles.length < images.length) addIssue(MOBILES_MESSAGE);
  if (mobiles.some((crop) => !sameShape(crop, mobiles[0]))) addIssue(SHAPES_MESSAGE);
}

// An image in a gallery or a staff profile's portfolio.
const galleryImageShape = {
  ...imageShape,
  caption: optionalText('Caption', 300),
  thumbnailCrop: cropField(THUMBNAIL_CROP_MESSAGE),
  mobileCrop: cropField(MOBILE_CROP_MESSAGE),
};

// A gallery's images or a portfolio, each image in `shape` with its own crops checked, then the
// crop rules across the list. With `minMessage`, an empty list is refused.
function croppedImageList(shape, { listError, max, maxMessage, minMessage }) {
  const image = z.object(shape, { error: 'Image is required.' }).superRefine(refineCrops);
  const list = z.array(image, { error: listError });
  const sized = (minMessage ? list.min(1, minMessage) : list).max(max, maxMessage);
  // Only once every image passed its own checks, so the rules read crops that are whole.
  return sized.superRefine(refineCropConsistency, {
    when: (payload) => payload.issues.length === 0,
  });
}

// A post's, gallery's, staff profile's or FAQ's status.
const status = z.enum(['draft', 'published'], { error: 'Status must be draft or published.' });

// The request message's body: where on the client website posts, staff profiles or a gallery
// should go. Line breaks are kept.
const requestNoteSchema = z.object({ requestNote: requiredText('Request note', 1000) });

// Absent stays undefined, while null or blank becomes null: a field that can be cleared.
function blankToNull(value) {
  return value === undefined ? undefined : (blankToUndefined(value) ?? null);
}

// An ISO 8601 instant with an offset ("2026-11-20T14:00:00.000Z"), turned into a Date.
const isoInstant = z.iso
  .datetime({ offset: true, error: 'Enter a valid date and time.' })
  .transform((value) => new Date(value));

// A draft's go-live date. Absent stays undefined (edit leaves it unchanged, for frontends that
// don't send it), while null or blank is null (cleared).
const publishAt = z.preprocess(blankToNull, isoInstant.nullable().optional());

// The body of a post's, gallery's or staff profile's Set publish date route: publishAt is
// required, as a date or null to clear it.
const publishAtSchema = z.object({
  publishAt: z.preprocess(blankToNull, isoInstant.nullable()),
});

// Why a go-live date can't be saved on an item with this status, or null if it can. The date is
// sent as midnight local time, so today's has already passed. One that has passed is accepted only
// when it is the one already stored, so a form resent between two runs of the scheduled publish job
// doesn't fail on a field the site owner didn't touch.
function publishAtProblem(value, status, storedPublishAt = null) {
  if (!value) return null;
  if (status === 'published') return PUBLISH_AT_DRAFT_ONLY;
  if (value > new Date()) return null;
  if (storedPublishAt && value.getTime() === storedPublishAt.getTime()) return null;
  return PUBLISH_AT_IN_FUTURE;
}

// Create: the status is in the body.
function refinePublishAt(input, ctx) {
  const message = publishAtProblem(input.publishAt, input.status);
  if (message) ctx.addIssue({ code: 'custom', path: ['publishAt'], message });
}

// Edit: the body has no status, so the stored item's status and go-live date decide.
function assertPublishAtAllowed(value, stored) {
  const message = publishAtProblem(value, stored.status, stored.publishAt);
  if (message)
    throw new ServerError(400, 'Please fix the highlighted fields.', { publishAt: message });
}

// A paginated list's query (docs/scaling.md §6). Every query value arrives as a string: `limit` is
// coerced to a number, and a parameter sent twice (an array) fails its check. Both are optional;
// `limit` defaults to DEFAULT_PAGE_SIZE.
const pageShape = {
  limit: z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ error: 'Limit must be a whole number from 1 to 100.' })
      .int('Limit must be a whole number from 1 to 100.')
      .min(1, 'Limit must be a whole number from 1 to 100.')
      .max(100, 'Limit must be a whole number from 1 to 100.')
      .default(DEFAULT_PAGE_SIZE),
  ),
  // The nextCursor of the previous page: the id of its last item.
  cursor: z.preprocess(blankToUndefined, z.uuid({ error: 'Invalid cursor.' }).optional()),
};

// A website's ordered list (its staff profiles or FAQs): every one of its items, each once, first
// to last. That the list is exactly those is checked by lib/orderedItems.js → reorderItems.
const orderSchema = z.object({
  websiteId,
  ids: z.array(z.string({ error: 'Invalid order.' }), { error: 'Invalid order.' }),
});

// A list route's query when the page is all it takes.
const pageSchema = z.object(pageShape);

module.exports = {
  requiredText,
  optionalText,
  formattedText,
  itemId,
  websiteId,
  email,
  optionalEmail,
  httpsUrl,
  imageShape,
  galleryImageShape,
  cropField,
  fitsImage,
  sameShape,
  croppedImageList,
  pageShape,
  pageSchema,
  status,
  orderSchema,
  requestNoteSchema,
  isoInstant,
  publishAt,
  publishAtSchema,
  refinePublishAt,
  assertPublishAtAllowed,
};
