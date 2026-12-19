// Makes gallery, portfolio and staff photo crops in Cloudinary as they are saved, before the
// website is revalidated, so a client website's first visitor finds them made. Never rejects.
const { createDerived, cropTransformation, publicIdFromSrc } = require('../lib/cloudinary');
const { reportWarning } = require('../lib/sentry');
const { failureReason } = require('../lib/errorLog');

// Images whose crops are made at the same time. A batch of staff profiles can send over 100.
const CONCURRENCY = 4;

function cropsFailed(websiteId, reason) {
  const message = `Creating crops failed for website ${websiteId}: ${reason}`;
  console.error(message);
  reportWarning(message, ['crops', websiteId]);
}

// Makes every crop of `images` ([{ src, crops }], from imageCrops or staffProfileCrops), one
// Cloudinary call per image with all its crops, CONCURRENCY at a time. A failure is logged and
// reported, never thrown: that crop is then made on its first visit, slower but right. Resolves to
// the number of images that failed.
async function createCrops(websiteId, images) {
  const cropsBySrc = new Map();
  for (const { src, crops } of images) {
    if (crops.length > 0) cropsBySrc.set(src, [...(cropsBySrc.get(src) ?? []), ...crops]);
  }
  const queue = [...cropsBySrc];
  let failed = 0;

  async function work() {
    while (queue.length > 0) {
      const [src, crops] = queue.shift();
      try {
        await createDerived(publicIdFromSrc(src), crops.map(cropTransformation));
      } catch (err) {
        // A timeout (TimeoutError), a network failure (TypeError: fetch failed) or the status
        // Cloudinary answered. Never the src, the request or its signature.
        failed += 1;
        cropsFailed(websiteId, failureReason(err));
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
  return failed;
}

module.exports = createCrops;
