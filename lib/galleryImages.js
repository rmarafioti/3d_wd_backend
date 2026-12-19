// Gallery and portfolio images: their select, site owner and public shapes, writer and crops (four
// columns per crop ↔ the API's Crop object), and the list of crops to make at save.
const { croppedSrc } = require('./cloudinary');

// The crop columns, for any select that reads crops. `kind` below is their prefix: 'thumbnail'
// or 'mobile'.
const CROP_SELECT = {
  thumbnailX: true,
  thumbnailY: true,
  thumbnailWidth: true,
  thumbnailHeight: true,
  mobileX: true,
  mobileY: true,
  mobileWidth: true,
  mobileHeight: true,
};

// A gallery's images or a profile's portfolio, in position order.
const IMAGE_SELECT = {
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

// One crop ({ x, y, width, height } or null) → its four columns, all set or all null.
function cropColumns(kind, crop) {
  return {
    [`${kind}X`]: crop?.x ?? null,
    [`${kind}Y`]: crop?.y ?? null,
    [`${kind}Width`]: crop?.width ?? null,
    [`${kind}Height`]: crop?.height ?? null,
  };
}

// A validated image's two crops → its eight crop columns.
function toCropColumns({ thumbnailCrop, mobileCrop }) {
  return { ...cropColumns('thumbnail', thumbnailCrop), ...cropColumns('mobile', mobileCrop) };
}

// One kind of crop from a row selected with CROP_SELECT → { x, y, width, height }, or null when
// the image has none. The columns are written together, so one null means all four are.
function toCrop(row, kind) {
  if (row[`${kind}X`] === null) return null;
  return {
    x: row[`${kind}X`],
    y: row[`${kind}Y`],
    width: row[`${kind}Width`],
    height: row[`${kind}Height`],
  };
}

// A row selected with IMAGE_SELECT → the contract's gallery or portfolio image, its crops as
// Crop objects.
function toImage(image) {
  return {
    id: image.id,
    src: image.src,
    width: image.width,
    height: image.height,
    altText: image.altText,
    caption: image.caption,
    thumbnailCrop: toCrop(image, 'thumbnail'),
    mobileCrop: toCrop(image, 'mobile'),
  };
}

// Writes a gallery's images or a profile's portfolio inside a transaction, in list order: an image
// with an id is updated (its position included), one without is inserted. `model` is
// tx.galleryImage or tx.portfolioImage, and `parent` its owner's id ({ galleryId } or
// { staffProfileId }).
async function writeImages(model, parent, images) {
  for (const [position, { id, thumbnailCrop, mobileCrop, ...image }] of images.entries()) {
    const data = { ...image, position, ...toCropColumns({ thumbnailCrop, mobileCrop }) };
    if (id) {
      await model.update({ where: { id }, data });
      continue;
    }
    await model.create({ data: { ...data, ...parent } });
  }
}

// The cropped version of an image for a client website: its URL and exact size, or null.
function toCroppedImage(row, kind) {
  const crop = toCrop(row, kind);
  if (!crop) return null;
  return { src: croppedSrc(row.src, crop), width: crop.width, height: crop.height };
}

// A gallery or portfolio image (selected with CROP_SELECT) → its public shape: no id, and its
// thumbnail and mobile versions when the site owner cropped them.
function toPublicImage(image) {
  return {
    src: image.src,
    width: image.width,
    height: image.height,
    altText: image.altText,
    caption: image.caption,
    thumbnail: toCroppedImage(image, 'thumbnail'),
    mobile: toCroppedImage(image, 'mobile'),
  };
}

// Gallery or portfolio images in the contract's shape ({ src, thumbnailCrop, mobileCrop }) → each
// image's src with its crops, for services/createCrops.js.
function imageCrops(images) {
  return images.map(({ src, thumbnailCrop, mobileCrop }) => ({
    src,
    crops: [thumbnailCrop, mobileCrop].filter(Boolean),
  }));
}

module.exports = {
  CROP_SELECT,
  IMAGE_SELECT,
  toCropColumns,
  toCrop,
  toImage,
  writeImages,
  toPublicImage,
  imageCrops,
};
