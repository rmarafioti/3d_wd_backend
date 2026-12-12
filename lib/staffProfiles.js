// Staff profile pieces shared by its routes, Recently Deleted's restore and the public API: the
// photo's columns and frame, the 15 cap, the next position, the shapes and the crops to make.
const { ServerError } = require('../errors');
const { sameShape } = require('../validation/fields');
const { MAX_STAFF_PROFILES, PHOTO_CROP_MESSAGE } = require('../validation/staffProfile');
const { croppedSrc } = require('./cloudinary');
const { CROP_SELECT, toCrop, imageCrops } = require('./galleryImages');

// The same words as the batch's validation message on profiles (validation/staffProfile.js).
const TOO_MANY_PROFILES = `A website can have at most ${MAX_STAFF_PROFILES} staff profiles.`;

// The email link's words when the site owner left them blank. Resolved here, not on each client
// website, so every site shows the same default.
const DEFAULT_EMAIL_TEXT = 'Contact me';

// The shape (width : height) each frame crops a main photo to.
const FRAME_SHAPES = { square: { width: 1, height: 1 }, portrait: { width: 4, height: 5 } };

const PHOTO_SELECT = {
  photoSrc: true,
  photoWidth: true,
  photoHeight: true,
  photoAltText: true,
  photoCropX: true,
  photoCropY: true,
  photoCropWidth: true,
  photoCropHeight: true,
};

// The site owner's list of a website's profiles, and the order route's answer.
const STAFF_PROFILE_SUMMARY_SELECT = {
  id: true,
  name: true,
  slug: true,
  status: true,
  publishAt: true,
  publishedAt: true,
  createdAt: true,
};

// A profile's portfolio images, in position order.
const PORTFOLIO_SELECT = {
  orderBy: { position: 'asc' },
  select: {
    id: true,
    src: true,
    width: true,
    height: true,
    altText: true,
    caption: true,
    ...CROP_SELECT,
  },
};

const LINKS_SELECT = { orderBy: { position: 'asc' }, select: { text: true, url: true } };

// Throws the 400 on photo.crop (after `path`, such as profiles.2.) when the main photo's crop isn't
// the frame's shape (within 1%, as gallery crops are compared). No photo passes.
function assertPhotoFrame(photo, frame, path = '') {
  if (!photo || sameShape(photo.crop, FRAME_SHAPES[frame])) return;
  throw new ServerError(400, 'Please fix the highlighted fields.', {
    [`${path}photo.crop`]: PHOTO_CROP_MESSAGE,
  });
}

// Throws the 409 when adding `adding` profiles would take the website past the most it can have
// (deleted ones not counted).
async function assertRoomForProfile(tx, websiteId, adding = 1) {
  const count = await tx.staffProfile.count({ where: { websiteId, deletedAt: null } });
  if (count + adding > MAX_STAFF_PROFILES) throw new ServerError(409, TOO_MANY_PROFILES);
}

// The position after the website's last profile: a new or restored profile goes at the end.
async function nextPosition(tx, websiteId) {
  const { _max } = await tx.staffProfile.aggregate({
    where: { websiteId, deletedAt: null },
    _max: { position: true },
  });
  return _max.position === null ? 0 : _max.position + 1;
}

// A validated main photo (or null) → its eight columns, all set or all null.
function toPhotoColumns(photo) {
  return {
    photoSrc: photo?.src ?? null,
    photoWidth: photo?.width ?? null,
    photoHeight: photo?.height ?? null,
    photoAltText: photo?.altText ?? null,
    photoCropX: photo?.crop.x ?? null,
    photoCropY: photo?.crop.y ?? null,
    photoCropWidth: photo?.crop.width ?? null,
    photoCropHeight: photo?.crop.height ?? null,
  };
}

// A row selected with PHOTO_SELECT → the site owner's photo { src, width, height, altText, crop },
// or null when the profile has none.
function toPhoto(row) {
  if (row.photoSrc === null) return null;
  return {
    src: row.photoSrc,
    width: row.photoWidth,
    height: row.photoHeight,
    altText: row.photoAltText,
    crop: toCrop(row, 'photoCrop'),
  };
}

// A row selected with PHOTO_SELECT → the public photo: cropped to its frame, with the crop's size,
// or null when the profile has none.
function toPublicPhoto(row) {
  if (row.photoSrc === null) return null;
  const crop = toCrop(row, 'photoCrop');
  return {
    src: croppedSrc(row.photoSrc, crop),
    width: crop.width,
    height: crop.height,
    altText: row.photoAltText,
  };
}

function toStaffProfileSummary(profile) {
  return {
    id: profile.id,
    name: profile.name,
    slug: profile.slug,
    status: profile.status,
    publishAt: profile.publishAt,
    publishedAt: profile.publishedAt,
    createdAt: profile.createdAt,
  };
}

// A staff profile in the contract's shape → its photo's crop and its portfolio's crops, for
// services/createCrops.js.
function staffProfileCrops({ photo, portfolio }) {
  const photoCrops = photo ? [{ src: photo.src, crops: [photo.crop] }] : [];
  return [...photoCrops, ...imageCrops(portfolio)];
}

module.exports = {
  DEFAULT_EMAIL_TEXT,
  PHOTO_SELECT,
  STAFF_PROFILE_SUMMARY_SELECT,
  PORTFOLIO_SELECT,
  LINKS_SELECT,
  assertPhotoFrame,
  assertRoomForProfile,
  nextPosition,
  toPhotoColumns,
  toPhoto,
  toPublicPhoto,
  toStaffProfileSummary,
  staffProfileCrops,
};
