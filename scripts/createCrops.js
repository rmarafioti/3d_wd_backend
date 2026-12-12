// Entry point for `npm run crops:create` (services/createStoredCrops.js): makes every stored crop
// in Cloudinary once, run by hand. Logs counts only; on a failure exits 1 and reports to Sentry.
require('dotenv/config');
const { initSentry, reportError, flushSentry, exitWithError } = require('../lib/sentry');
const { missingEnvMessage } = require('../lib/config');
const { describeError } = require('../lib/errorLog');

const REQUIRED_ENV = [
  'DATABASE_URL',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
  'CLOUDINARY_FOLDER',
];
async function main() {
  initSentry();

  const missing = missingEnvMessage(REQUIRED_ENV, process.env);
  if (missing) return exitWithError(missing);

  // Required only once the env is checked: prisma/index.js reads DATABASE_URL as it loads.
  const prisma = require('../prisma');
  const createStoredCrops = require('../services/createStoredCrops');

  try {
    const { images, failed } = await createStoredCrops();
    console.log(`Crops: ${images} images, ${failed} failed.`);
    // Each failed image is logged and reported by the service; running the script again retries
    // it. Its Sentry warnings are sent before the script exits.
    if (failed > 0) {
      process.exitCode = 1;
      await flushSentry();
    }
  } catch (err) {
    console.error(describeError(err));
    reportError(err);
    await flushSentry();
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
