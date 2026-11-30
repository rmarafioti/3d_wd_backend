// Zod schema for Sign an Upload: the website the images are uploaded for, and what they are for,
// which picks the subfolder. Every signed parameter is built by the backend (lib/cloudinary.js).
const { z } = require('zod');
const { websiteId, optionalText } = require('./fields');

const GALLERY_NAME_REQUIRED = 'Gallery name is required.';

// kind is optional, so a frontend that doesn't send it still signs the website's own folder. A
// gallery's name names its subfolder, so it is required with that kind; other kinds ignore it.
const signUploadSchema = z
  .object({
    websiteId,
    kind: z
      .enum(['post', 'gallery', 'staffProfile'], {
        error: 'Choose post, gallery or staff profile.',
      })
      .optional(),
    galleryName: optionalText('Gallery name', 100),
  })
  .superRefine((input, ctx) => {
    if (input.kind === 'gallery' && !input.galleryName) {
      ctx.addIssue({ code: 'custom', path: ['galleryName'], message: GALLERY_NAME_REQUIRED });
    }
  });

module.exports = { signUploadSchema };
