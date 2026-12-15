// The Express app: the middleware stack (docs/endpoints.md → Middleware Stack), the routers, the
// 404 and the error handler. Exported without listening, for index.js and the tests.
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const requireCsrfHeader = require('./middleware/requireCsrfHeader');
const apiRouter = require('./api');
const { errorHandler, ServerError } = require('./errors');

const app = express();

const WEBSITE_CONTACT_PATH = '/api/public/contact';

// On Render, two proxies sit in front of the API: Cloudflare, then Render's load balancer. Each
// appends to X-Forwarded-For, so req.ip (the rate limits' key and the audit log's ip) is the entry
// two from the end. A count, never `true`: Render keeps whatever X-Forwarded-For a client sends,
// so entries further left can be faked. Locally there is one proxy (Next's dev rewrite), and
// Express stops at the leftmost entry. Checked on staging (docs/launch-record.md step 19).
app.set('trust proxy', 2);

app.use(helmet());
// The emails' images (lib/emailHtml.js), outside /api. Mail apps load them from another origin,
// so helmet's same-origin resource policy is lifted for them alone.
app.use(
  '/email',
  express.static(path.join(__dirname, 'assets', 'email'), {
    maxAge: '30d',
    setHeaders: (res) => res.set('Cross-Origin-Resource-Policy', 'cross-origin'),
  }),
);
// Exact origin, never a wildcard: browsers refuse credentialed responses with `*`.
app.use(
  cors({
    origin: process.env.CORS_ORIGIN,
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-CSRF-Protection', 'Authorization'],
  }),
);
// Set explicitly instead of Express's 100kb default: a post at its limits (5 paragraphs of 10,000
// characters, which can be multibyte, plus images and links) must always fit.
const parseJson = express.json({ limit: '256kb' });
// A client website's contact form carries up to 3 photos, so its route parses its own body, up to
// 5 MB, only once the API key is checked (api/public/index.js). Every other route keeps 256 KB.
app.use((req, res, next) =>
  req.method === 'POST' && req.path === WEBSITE_CONTACT_PATH ? next() : parseJson(req, res, next),
);
app.use(cookieParser());
app.use(requireCsrfHeader);

app.use('/api', apiRouter);

// Unknown routes still get the JSON error envelope instead of Express's HTML page.
app.use(() => {
  throw new ServerError(404, 'Not found.');
});

app.use(errorHandler);

module.exports = app;
