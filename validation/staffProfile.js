// Zod schemas for staff profiles: create one or a whole staff, edit, status and the team page's
// order (docs/endpoints.md → Validation rules).
const { z } = require('zod');
const {
  requiredText,
  optionalText,
  optionalEmail,
  httpsUrl,
  itemId,
  websiteId,
  imageShape,
  galleryImageShape,
  cropField,
  fitsImage,
  refineCrops,
  refineCropConsistency,
  status,
  publishAt,
  refinePublishAt,
} = require('./fields');

// The team page is read whole, so a website's profiles are capped instead of paged. Raising the
// cap is additive; lowering it would strand profiles.
const MAX_STAFF_PROFILES = 15;
const NO_PROFILES = 'Add at least one staff member.';
// The first save of a staff is kept small, well under the request size limit; more members are
// added one at a time afterwards.
const MAX_FIRST_STAFF = 5;
const TOO_MANY_AT_ONCE = `Add up to ${MAX_FIRST_STAFF} staff members here. You can add more once the staff is saved.`;
const MAX_LINKS = 4;
const MAX_PORTFOLIO_IMAGES = 20;
const PHOTO_CROP_MESSAGE = 'Crop the photo to its frame, inside the photo.';

// The main photo: an uploaded image and its crop to the frame, which is required. That the crop
// has the frame's shape is checked by the route, which reads the frame from the ability.
const photo = z
  .object(
    { ...imageShape, crop: cropField(PHOTO_CROP_MESSAGE) },
    { error: 'Photo must be an image.' },
  )
  .superRefine((image, ctx) => {
    if (!image.crop || !fitsImage(image.crop, image)) {
      ctx.addIssue({ code: 'custom', path: ['crop'], message: PHOTO_CROP_MESSAGE });
    }
  })
  .nullish()
  .transform((image) => image ?? null);

const link = z.object(
  { text: requiredText('Link text', 100), url: httpsUrl('Link URL') },
  { error: 'Link is required.' },
);

const links = z
  .array(link, { error: 'Links must be a list.' })
  .max(MAX_LINKS, `A profile can have at most ${MAX_LINKS} links.`)
  .default([]);

function portfolio(shape) {
  const image = z.object(shape, { error: 'Image is required.' }).superRefine(refineCrops);
  return (
    z
      .array(image, { error: 'Portfolio must be a list.' })
      .max(MAX_PORTFOLIO_IMAGES, `A portfolio can have at most ${MAX_PORTFOLIO_IMAGES} images.`)
      // Only once every image passed its own checks, so the rules read crops that are whole.
      .superRefine(refineCropConsistency, { when: (payload) => payload.issues.length === 0 })
      .default([])
  );
}

// Only the name is required: a profile may have any of the other parts, or none.
const profileFields = {
  name: requiredText('Name', 100),
  bio: optionalText('Bio', 2000),
  email: optionalEmail,
  // The email link's words; blank is null, which client websites show as "Contact me".
  emailText: optionalText('Email text', 100),
  photo,
  links,
};

// A new profile is published unless the request says otherwise.
// A go-live date is only for a draft (validation/fields.js → refinePublishAt).
const createStaffProfileSchema = z
  .object({
    websiteId,
    ...profileFields,
    status: status.default('published'),
    publishAt,
    portfolio: portfolio(galleryImageShape),
  })
  .superRefine(refinePublishAt, { when: (payload) => payload.issues.length === 0 });

// Create Staff Profiles: the first 1 to 5 members in one save, every profile shaped as on a single
// create. One status and go-live date apply to them all.
const createStaffProfilesSchema = z
  .object({
    websiteId,
    status: status.default('published'),
    publishAt,
    profiles: z
      .array(z.object({ ...profileFields, portfolio: portfolio(galleryImageShape) }), {
        error: NO_PROFILES,
      })
      .min(1, NO_PROFILES)
      .max(MAX_FIRST_STAFF, TOO_MANY_AT_ONCE),
  })
  .superRefine(refinePublishAt, { when: (payload) => payload.issues.length === 0 });

// The whole form: links and portfolio images left out are deleted. websiteId, status, slug and
// position are not part of it; zod strips them if sent.
const updateStaffProfileSchema = z.object({
  ...profileFields,
  publishAt,
  portfolio: portfolio({ id: itemId, ...galleryImageShape }),
});

const staffProfileStatusSchema = z.object({ status });

// The team page's order: every one of the website's profiles, each once. That the list is exactly
// those is checked by the route.
const staffProfileOrderSchema = z.object({
  websiteId,
  ids: z.array(z.string({ error: 'Invalid order.' }), { error: 'Invalid order.' }),
});

module.exports = {
  MAX_STAFF_PROFILES,
  PHOTO_CROP_MESSAGE,
  createStaffProfileSchema,
  createStaffProfilesSchema,
  updateStaffProfileSchema,
  staffProfileStatusSchema,
  staffProfileOrderSchema,
};
