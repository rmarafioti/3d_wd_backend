// Zod schemas for photo galleries: create, edit, status and the admin's placement
// (docs/endpoints.md → Validation rules). The image crop rules are in validation/fields.js.
const { z } = require('zod');
const {
  requiredText,
  optionalText,
  itemId,
  websiteId,
  galleryImageShape,
  refineCrops,
  refineCropConsistency,
  status,
  publishAt,
  refinePublishAt,
} = require('./fields');

const MAX_IMAGES = 30;

function imageList(shape) {
  const image = z.object(shape, { error: 'Image is required.' }).superRefine(refineCrops);
  return (
    z
      .array(image, { error: 'Images must be a list.' })
      .min(1, 'Add at least one image.')
      .max(MAX_IMAGES, `A gallery can have at most ${MAX_IMAGES} images.`)
      // Only once every image passed its own checks, so the rules read crops that are whole.
      .superRefine(refineCropConsistency, { when: (payload) => payload.issues.length === 0 })
  );
}

const galleryFields = {
  galleryName: requiredText('Gallery name', 100),
  title: optionalText('Title', 150),
  copy: optionalText('Copy', 2000),
};

// A new gallery is published unless the request says otherwise.
// A go-live date is only for a draft (validation/fields.js → refinePublishAt).
const createGallerySchema = z
  .object({
    websiteId,
    ...galleryFields,
    status: status.default('published'),
    publishAt,
    images: imageList(galleryImageShape),
  })
  .superRefine(refinePublishAt, { when: (payload) => payload.issues.length === 0 });

// websiteId, status and slug are not part of the edit form; zod strips them if sent.
const updateGallerySchema = z.object({
  ...galleryFields,
  publishAt,
  images: imageList({ id: itemId, ...galleryImageShape }),
});

const galleryStatusSchema = z.object({ status });

// The admin's Set a Gallery Live: live is the only placement the admin sets.
const galleryPlacementSchema = z.object({
  placement: z.literal('live', { error: 'Placement must be live.' }),
});

module.exports = {
  createGallerySchema,
  updateGallerySchema,
  galleryStatusSchema,
  galleryPlacementSchema,
};
