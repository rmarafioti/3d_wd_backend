// Zod schemas for FAQs: create one or a whole FAQ section, edit and status (docs/endpoints.md →
// Validation rules). Their order is orderSchema (validation/fields.js).
const { z } = require('zod');
const { requiredText, formattedText, websiteId, status } = require('./fields');

// The FAQ section is read whole, so a website's FAQs are capped instead of paged. Raising the cap
// is additive; lowering it would strand FAQs.
const MAX_FAQS = 25;
const NO_FAQS = 'Add at least one FAQ.';
const TOO_MANY_FAQS = `A website can have at most ${MAX_FAQS} FAQs.`;

// The question is plain text, styled by each client website; the answer may hold paragraph
// formatting, bullets included.
const faqFields = {
  question: requiredText('Question', 300),
  answer: formattedText('Answer', 5000),
};

// A new FAQ is published unless the request says otherwise.
const createFaqSchema = z.object({
  websiteId,
  ...faqFields,
  status: status.default('published'),
});

// Create FAQs: a whole FAQ section in one save, every FAQ shaped as on a single create, with one
// status for them all.
const createFaqsSchema = z.object({
  websiteId,
  status: status.default('published'),
  faqs: z
    .array(z.object(faqFields), { error: NO_FAQS })
    .min(1, NO_FAQS)
    .max(MAX_FAQS, TOO_MANY_FAQS),
});

// The whole form. websiteId, status and position are not part of it; zod strips them if sent.
const updateFaqSchema = z.object(faqFields);

const faqStatusSchema = z.object({ status });

module.exports = {
  MAX_FAQS,
  createFaqSchema,
  createFaqsSchema,
  updateFaqSchema,
  faqStatusSchema,
};
