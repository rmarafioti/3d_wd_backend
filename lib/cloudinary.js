// Everything that talks to or about 3DWD's Cloudinary (docs/setup.md → Image Hosting): upload
// signing, the src folder check, cropped URLs and making them, the cleanup's Admin API calls.
const crypto = require('node:crypto');
const { toSlug } = require('./slug');

// Signed into every upload (docs/endpoints.md → Sign an Upload). The transformation scales an
// image down to fit 2500 × 2500 as Cloudinary stores it, never up.
const ALLOWED_FORMATS = 'jpg,jpeg,png,webp';
const UPLOAD_TRANSFORMATION = 'c_limit,w_2500,h_2500';

// Each kind of upload's subfolder in the website's folder; a gallery's adds its own name below.
const UPLOAD_SUBFOLDERS = { post: 'posts', staffProfile: 'staff', gallery: 'galleries' };

// The Admin API's page size for listing, and its limit on ids per delete call.
const LIST_PAGE_SIZE = 500;
const DELETE_BATCH_SIZE = 100;

// How long making one image's crops may take. Cloudinary answers once every crop exists.
const EXPLICIT_TIMEOUT_MS = 30000;

// Read on every call, not at load time, so the values from .env (or testing/setup.js) are used.
function config() {
  return {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
    rootFolder: process.env.CLOUDINARY_FOLDER,
  };
}

// The website's folder under the environment's root: 3dwd/steviethedog in production.
function uploadFolder(mediaFolder) {
  return `${config().rootFolder}/${mediaFolder}`;
}

// The subfolder an upload of `kind` goes in: posts, staff, or galleries/<gallery name in slug
// form> (galleries/gallery for a name with no letter or digit). No kind is the website's folder
// itself, as uploads were signed before kinds. A renamed gallery's later uploads go under its new
// name; its earlier ones stay where they are.
function uploadSubfolder(kind, galleryName) {
  if (!kind) return null;
  if (kind !== 'gallery') return UPLOAD_SUBFOLDERS[kind];
  return `${UPLOAD_SUBFOLDERS.gallery}/${toSlug(galleryName) ?? 'gallery'}`;
}

// Cloudinary's signed-upload rule: the parameters sorted by name, joined as key=value with &,
// the secret appended, then the SHA-1 hex digest.
function sign(params, apiSecret) {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return crypto
    .createHash('sha1')
    .update(toSign + apiSecret)
    .digest('hex');
}

// The contract's UploadSignature for one website, into its folder or one of its subfolders. Every
// signed parameter is built here; the subfolder comes only from uploadSubfolder, never the raw
// request. fields keeps Cloudinary's own names, since the frontend posts it as-is.
function signUpload(mediaFolder, subfolder = null) {
  const { cloudName, apiKey, apiSecret } = config();
  const folder = uploadFolder(mediaFolder);
  const params = {
    allowed_formats: ALLOWED_FORMATS,
    folder: subfolder ? `${folder}/${subfolder}` : folder,
    timestamp: Math.floor(Date.now() / 1000),
    transformation: UPLOAD_TRANSFORMATION,
  };
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    fields: { ...params, signature: sign(params, apiSecret), api_key: apiKey },
  };
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// True only for a Cloudinary secure_url inside the website's folder or a folder below it:
// https://res.cloudinary.com/<cloud name>/image/upload/v<version>/<folder>/[<subfolders>/]<file>.
// The src must already be in URL's canonical form (no "..", no query or hash), and the folder name
// must be followed by "/", so a sibling folder (steviethedog-2) never passes. Any subfolder is
// accepted, not only the one for the item's kind: uploads made before subfolders sit at the top.
function isInFolder(src, mediaFolder) {
  let url;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  const isCanonical = url.href === src && !url.search && !url.hash;
  if (!isCanonical || url.protocol !== 'https:' || url.host !== 'res.cloudinary.com') {
    return false;
  }
  const path = new RegExp(
    `^/${escapeRegExp(config().cloudName)}/image/upload/v\\d+/${escapeRegExp(uploadFolder(mediaFolder))}/(?:[\\w-]+/)*[\\w-]+\\.[a-z0-9]+$`,
  );
  return path.test(url.pathname);
}

// A crop → the Cloudinary transformation that cuts it out. Both the delivery URL (croppedSrc) and
// making it at save (createDerived) use this one string: Cloudinary treats any other spelling of
// the same crop as a different image, which would be made again on its first visit.
function cropTransformation({ x, y, width, height }) {
  return `c_crop,x_${x},y_${y},w_${width},h_${height}`;
}

// A stored src → the URL of a rectangle cut from it: a Cloudinary delivery transformation placed
// after /image/upload/. Nothing is uploaded: the crop is made at save (createDerived), or else the
// first time the URL is requested, and cached. The crop is in the stored image's pixels, and the
// result is exactly crop.width × crop.height (docs/setup.md → Image Hosting → Gallery crops).
function croppedSrc(src, crop) {
  return src.replace('/image/upload/', `/image/upload/${cropTransformation(crop)}/`);
}

// A stored src → the Cloudinary public id it points at (3dwd/steviethedog/abc123): the path after
// the version, without the file extension. The cleanup compares uploads to images by public id.
function publicIdFromSrc(src) {
  const match = new URL(src).pathname.match(/\/image\/upload\/v\d+\/(.+)\.[^./]+$/);
  return match ? match[1] : null;
}

// The Admin API endpoint for uploaded images, with the Basic auth header it needs.
function adminRequest(query) {
  const { cloudName, apiKey, apiSecret } = config();
  const url = `https://api.cloudinary.com/v1_1/${cloudName}/resources/image/upload?${query}`;
  const auth = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
  return { url, headers: { Authorization: `Basic ${auth}` } };
}

// Throws with the status only, so nothing about the request (its Authorization header) is logged.
async function readAdminResponse(response, action) {
  if (!response.ok) throw new Error(`Cloudinary ${action} failed: HTTP ${response.status}`);
  return response.json();
}

// Every uploaded image whose public id starts with `prefix`, as { publicId, createdAt }.
async function listUploads(prefix) {
  const uploads = [];
  let cursor;
  do {
    const query = new URLSearchParams({ prefix, max_results: String(LIST_PAGE_SIZE) });
    if (cursor) query.set('next_cursor', cursor);
    const { url, headers } = adminRequest(query);
    const page = await readAdminResponse(await fetch(url, { headers }), 'list');
    for (const resource of page.resources) {
      uploads.push({ publicId: resource.public_id, createdAt: new Date(resource.created_at) });
    }
    cursor = page.next_cursor;
  } while (cursor);
  return uploads;
}

// Deletes the uploaded images with these public ids, in batches of the Admin API's limit.
async function deleteUploads(publicIds) {
  for (let start = 0; start < publicIds.length; start += DELETE_BATCH_SIZE) {
    const query = new URLSearchParams();
    for (const id of publicIds.slice(start, start + DELETE_BATCH_SIZE)) {
      query.append('public_ids[]', id);
    }
    const { url, headers } = adminRequest(query);
    await readAdminResponse(await fetch(url, { method: 'DELETE', headers }), 'delete');
  }
}

// Makes the cropped versions of one uploaded image now, with the Upload API's explicit method and
// eager transformations, so a client website's first visitor doesn't wait for them. Without
// eager_async Cloudinary answers only once they exist; one it already has isn't made again.
// Throws with the status only, so nothing about the request is logged.
async function createDerived(publicId, transformations) {
  const { cloudName, apiKey, apiSecret } = config();
  const params = {
    eager: transformations.join('|'),
    public_id: publicId,
    timestamp: Math.floor(Date.now() / 1000),
    type: 'upload',
  };
  const body = new URLSearchParams({
    ...params,
    signature: sign(params, apiSecret),
    api_key: apiKey,
  });
  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/explicit`, {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(EXPLICIT_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Cloudinary explicit failed: HTTP ${response.status}`);
}

module.exports = {
  uploadSubfolder,
  signUpload,
  isInFolder,
  cropTransformation,
  croppedSrc,
  publicIdFromSrc,
  createDerived,
  listUploads,
  deleteUploads,
};
