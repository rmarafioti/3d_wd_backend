// Makes every stored gallery, portfolio and staff photo crop in Cloudinary, for `npm run
// crops:create` (docs/setup.md → Gallery crops). Reads the database, never writes it.
const prisma = require('../prisma');
const createCrops = require('./createCrops');
const { CROP_SELECT, toCrop, imageCrops } = require('../lib/galleryImages');
const { PHOTO_SELECT, toPhoto } = require('../lib/staffProfiles');

// Kept items, drafts included, of an active website: the crops a client website can show.
const ON_ACTIVE_WEBSITE = { deletedAt: null, website: { active: true } };
const HAS_CROP = { OR: [{ thumbnailX: { not: null } }, { mobileX: { not: null } }] };
const IMAGE_SELECT = { src: true, ...CROP_SELECT };

// A gallery or portfolio image row → its src with its crops.
function rowCrops(row) {
  const [image] = imageCrops([
    { src: row.src, thumbnailCrop: toCrop(row, 'thumbnail'), mobileCrop: toCrop(row, 'mobile') },
  ]);
  return image;
}

// Every crop, made website by website. Resolves to { images, failed }: how many images had crops,
// and how many of those Cloudinary didn't make (each logged by services/createCrops.js).
async function createStoredCrops() {
  const [galleryImages, portfolioImages, photos] = await Promise.all([
    prisma.galleryImage.findMany({
      where: { ...HAS_CROP, gallery: ON_ACTIVE_WEBSITE },
      select: { ...IMAGE_SELECT, gallery: { select: { websiteId: true } } },
    }),
    prisma.portfolioImage.findMany({
      where: { ...HAS_CROP, staffProfile: ON_ACTIVE_WEBSITE },
      select: { ...IMAGE_SELECT, staffProfile: { select: { websiteId: true } } },
    }),
    prisma.staffProfile.findMany({
      where: { ...ON_ACTIVE_WEBSITE, photoSrc: { not: null } },
      select: { websiteId: true, ...PHOTO_SELECT },
    }),
  ]);

  const imagesByWebsite = new Map();
  function add(websiteId, image) {
    imagesByWebsite.set(websiteId, [...(imagesByWebsite.get(websiteId) ?? []), image]);
  }
  for (const row of galleryImages) add(row.gallery.websiteId, rowCrops(row));
  for (const row of portfolioImages) add(row.staffProfile.websiteId, rowCrops(row));
  for (const row of photos) {
    const photo = toPhoto(row);
    add(row.websiteId, { src: photo.src, crops: [photo.crop] });
  }

  let images = 0;
  let failed = 0;
  for (const [websiteId, websiteImages] of imagesByWebsite) {
    images += websiteImages.length;
    failed += await createCrops(websiteId, websiteImages);
  }
  return { images, failed };
}

module.exports = createStoredCrops;
