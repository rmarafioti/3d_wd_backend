// Rate limiters, one per route that can be hammered, each with its own in-memory store
// (docs/security.md → Rate limits).
const { rateLimit, MemoryStore } = require('express-rate-limit');
const { ServerError } = require('../errors');

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_MINUTE = 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;
const PUBLIC_BURST = 100;
// 100 tokens refilled in 200 seconds is 30 a minute, the public content routes' sustained rate.
const PUBLIC_REFILL_MS = 200 * 1000;
const TOO_MANY_REQUESTS = 'Too many requests. Please try again later.';

const stores = [];

// Over the limit, the request is thrown to the error handler like any other error, so it leaves
// as the usual { error: { message } } envelope. Standard RateLimit-* headers are sent.
function createLimiter({ store = new MemoryStore(), ...options }) {
  stores.push(store);
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store,
    handler: (req, res, next) => next(new ServerError(429, TOO_MANY_REQUESTS)),
    ...options,
  });
}

// A token bucket in express-rate-limit's Store shape: each key may spend `capacity` requests at
// once, and the bucket refills evenly, full again after `refillMs`. The limiter's `limit` must
// equal `capacity`: a refused request reports `capacity + 1` hits so the limiter answers 429, and
// it takes no token, so a client that backs off gets its requests back. One entry per key, in
// memory like the MemoryStore.
function createTokenBucketStore({ capacity, refillMs }) {
  const buckets = new Map();
  const msPerToken = refillMs / capacity;

  function refill(key, now) {
    const bucket = buckets.get(key) ?? { tokens: capacity, updatedAt: now };
    bucket.tokens = Math.min(capacity, bucket.tokens + (now - bucket.updatedAt) / msPerToken);
    bucket.updatedAt = now;
    buckets.set(key, bucket);
    return bucket;
  }

  return {
    localKeys: true,
    async increment(key) {
      const now = Date.now();
      const bucket = refill(key, now);
      if (bucket.tokens < 1) {
        const nextToken = now + (1 - bucket.tokens) * msPerToken;
        return { totalHits: capacity + 1, resetTime: new Date(nextToken) };
      }
      bucket.tokens -= 1;
      const full = now + (capacity - bucket.tokens) * msPerToken;
      return { totalHits: Math.ceil(capacity - bucket.tokens), resetTime: new Date(full) };
    },
    async decrement(key) {
      const bucket = refill(key, Date.now());
      bucket.tokens = Math.min(capacity, bucket.tokens + 1);
    },
    async resetKey(key) {
      buckets.delete(key);
    },
    async resetAll() {
      buckets.clear();
    },
  };
}

// POST /api/auth/login, per IP. Sign-in is through Google, so there is no password to guess:
// this stops floods, and a real person retries once or twice.
const loginRateLimit = createLimiter({ windowMs: FIFTEEN_MINUTES, limit: 5 });

// GET /api/public/* (posts, galleries, staff profiles and FAQs) with a valid key, per website, one
// count for the whole public API (runs after requireApiKey). Keyed by website, not IP, because
// client websites on Vercel share outgoing IP addresses. A token bucket: a build prerenders pages
// in parallel workers, each fetching the same content, so a website may spend 100 at once, then
// 30 a minute, which still caps a leaked key or a runaway loop. The contact form's POST has its
// own limit instead, so a bot sending a website's form can't stop that website fetching content.
const publicApiRateLimit = createLimiter({
  windowMs: PUBLIC_REFILL_MS,
  limit: PUBLIC_BURST,
  identifier: '100-burst-30-per-min',
  store: createTokenBucketStore({ capacity: PUBLIC_BURST, refillMs: PUBLIC_REFILL_MS }),
  keyGenerator: (req) => req.website.id,
  skip: (req) => req.method === 'POST',
});

// GET /api/public/* with a refused key, per IP (runs before requireApiKey). Only the 401s
// requireApiKey throws are counted, so a website's valid calls never use it up.
const invalidApiKeyRateLimit = createLimiter({
  windowMs: ONE_MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
});

// POST /api/siteOwner/uploads/sign, per signed-in account (runs after requireAuth). One sign per
// Publish. It limits signatures, not uploads: one signature allows uploads for an hour.
const uploadSignRateLimit = createLimiter({
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  keyGenerator: (req) => req.user.id,
});

// POST /api/siteOwner/threads and POST /api/siteOwner/threads/:id/messages, one count for both,
// per signed-in account (runs after requireAuth).
const threadMessageRateLimit = createLimiter({
  windowMs: FIFTEEN_MINUTES,
  limit: 20,
  keyGenerator: (req) => req.user.id,
});

// POST /api/contact, per IP. A real person sends the form once, and a resend after a typo still
// fits. It also bounds the confirmation emails sent to any one address (docs/endpoints.md → Inquiry
// Emails).
const contactRateLimit = createLimiter({ windowMs: ONE_HOUR, limit: 5 });

// POST /api/public/contact, per website (runs after requireApiKey). The caller is the website's
// server, so every visitor shares its IP: this bounds what a bot past the site's honeypot can send
// to one site owner, and the emails it costs.
const websiteContactRateLimit = createLimiter({
  windowMs: ONE_HOUR,
  limit: 20,
  keyGenerator: (req) => req.website.id,
});

// Tests only: every test starts with empty counts.
async function resetRateLimits() {
  await Promise.all(stores.map((store) => store.resetAll()));
}

module.exports = {
  loginRateLimit,
  publicApiRateLimit,
  invalidApiKeyRateLimit,
  uploadSignRateLimit,
  threadMessageRateLimit,
  contactRateLimit,
  websiteContactRateLimit,
  resetRateLimits,
};
