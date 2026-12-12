// Tests for services/createStoredCrops.js: which stored crops `npm run crops:create` makes, and
// that it writes nothing.
require('../testing/setup');
const { describe, it, beforeEach, afterEach, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../prisma');
const createStoredCrops = require('./createStoredCrops');
const {
  resetState,
  disconnect,
  createWebsite,
  createGallery,
  createStaffProfile,
  imageSrc,
  mockFetch,
  fetchCalls,
} = require('../testing/helpers');

let fetchMock;

beforeEach(async () => {
  await resetState();
  fetchMock = mockFetch(mock);
});
afterEach(() => mock.restoreAll());
after(disconnect);

// A gallery or portfolio image row named `name`, with a thumbnail crop unless `hasCrop` is false.
function imageRow(website, name, hasCrop = true) {
  const crop = hasCrop
    ? { thumbnailX: 0, thumbnailY: 0, thumbnailWidth: 600, thumbnailHeight: 600 }
    : {};
  return { src: imageSrc(website, name), width: 1200, height: 800, altText: 'A', ...crop };
}

// The public id each explicit call asked Cloudinary to make crops for, by its last part.
function requestedNames() {
  return fetchCalls(fetchMock, '/image/explicit')
    .map((call) => Object.fromEntries(call.options.body).public_id.split('/').pop())
    .sort();
}

describe('createStoredCrops', () => {
  it('makes the crops of kept galleries, portfolios and photos on active websites, drafts included', async () => {
    const { website } = await createWebsite();
    const { website: inactive } = await createWebsite({ active: false });
    await createGallery(website, {
      status: 'draft',
      images: [imageRow(website, 'kept'), imageRow(website, 'uncropped', false)],
    });
    await createGallery(website, { deletedAt: new Date(), images: [imageRow(website, 'deleted')] });
    await createGallery(inactive, { images: [imageRow(inactive, 'inactive')] });
    await createStaffProfile(website, {
      photoSrc: imageSrc(website, 'photo'),
      photoWidth: 1000,
      photoHeight: 1000,
      photoAltText: 'Jess',
      photoCropX: 0,
      photoCropY: 0,
      photoCropWidth: 1000,
      photoCropHeight: 1000,
      portfolio: [imageRow(website, 'portfolio')],
    });

    const result = await createStoredCrops();

    assert.deepEqual(result, { images: 3, failed: 0 });
    assert.deepEqual(requestedNames(), ['kept', 'photo', 'portfolio']);
  });

  it('counts the images Cloudinary failed and changes no row', async (t) => {
    t.mock.method(console, 'error', () => {});
    mock.restoreAll();
    fetchMock = mockFetch(mock, 500);
    const { website } = await createWebsite();
    const gallery = await createGallery(website, { images: [imageRow(website, 'a')] });
    const before = await prisma.galleryImage.findMany({ where: { galleryId: gallery.id } });

    const result = await createStoredCrops();

    assert.deepEqual(result, { images: 1, failed: 1 });
    assert.deepEqual(
      await prisma.galleryImage.findMany({ where: { galleryId: gallery.id } }),
      before,
    );
  });
});
