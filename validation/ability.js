// Zod schemas for a website's abilities: add one, turn it on or off, and the admin setting it live.
// The request form's body is requestNoteSchema (validation/fields.js).
const { z } = require('zod');
const { websiteId } = require('./fields');

const FRAME_MESSAGE = 'Choose a frame: square or portrait.';

// Staff Profiles also takes the frame its main photos are cropped to; any other kind ignores it.
const addAbilitySchema = z
  .object({
    websiteId,
    kind: z.enum(['posts', 'galleries', 'staffProfiles', 'faqs'], {
      error: 'Choose posts, galleries, staff profiles or FAQs.',
    }),
    frame: z.enum(['square', 'portrait'], { error: FRAME_MESSAGE }).optional(),
  })
  .superRefine((input, ctx) => {
    if (input.kind === 'staffProfiles' && !input.frame) {
      ctx.addIssue({ code: 'custom', path: ['frame'], message: FRAME_MESSAGE });
    }
  })
  .transform((input) =>
    input.kind === 'staffProfiles' ? input : { websiteId: input.websiteId, kind: input.kind },
  );

const turnedOnSchema = z.object({
  turnedOn: z.boolean({ error: 'Turned on must be true or false.' }),
});

// Only live for now: the admin sets an ability live once its code is wired into the client website.
const abilityStatusSchema = z.object({
  status: z.literal('live', { error: 'Status must be live.' }),
});

module.exports = { addAbilitySchema, turnedOnSchema, abilityStatusSchema };
