# Setup

Instructions for the setup and behavior of database functionality: schema, Prisma conventions, the test database, the crypto module and seeding. Read on demand (`CLAUDE.md` → Read before). What the system does is `CLAUDE.md` → Project Overview, and what isn't built is its Out of Scope.

## Schema

```
Table account {
  id         string   [primary key, default: uuid v7]
  name       string   [not null]
  email      string   [not null, unique]        // always stored lowercase
  role       role     [not null]
  active     bool     [not null, default: true]
  session_version integer [not null, default: 0] // bumped on logout; a session cookie works only while its sv matches
  created_at datetime [not null, default: now()]
  updated_at datetime [not null]                // auto-updated on every change
}

Table website {
  id                       string   [primary key, default: uuid v7]
  website_name             string   [not null]
  url                      string   [not null, unique]  // normalized: https, lowercase host, no trailing slash
  api_key_hash             string   [not null, unique]  // SHA-256 hex of the API key
  webhook_secret_encrypted string   [not null]          // "iv:tag:ciphertext", AES-256-GCM, base64 parts
  media_folder             string   [not null, unique]  // its Cloudinary upload folder, set once (Image Hosting)
  active                   bool     [not null, default: true]
  created_at               datetime [not null, default: now()]
  updated_at               datetime [not null]
}

Table account_website {
  id         string   [primary key, default: uuid v7]
  account_id string   [not null]
  website_id string   [not null]
  created_at datetime [not null, default: now()]

  indexes {
    (account_id, website_id) [unique]  // an account is never linked to the same website twice
    website_id
  }
}

Table post {
  id         string   [primary key, default: uuid v7]
  website_id string   [not null]
  post_name  string   [not null]   // internal label, shown on the dashboard only, never public
  post_date  date     [null]       // optional date shown on the website so readers know how recent the post is
  header     string   [null]       // optional public headline
  sub_header string   [null]       // optional
  slug       string   [not null]   // its address on the client website, set once: entered, else from the header, else a code (Post slugs)
  status     post_status [not null, default: 'published']  // draft or published; only published posts are public
  publish_at datetime [null]       // a draft's go-live date; the scheduled publish job publishes it and clears it
  published_at datetime [null]     // when it last went from draft to published; null while a draft
  deleted_at datetime [null]       // set by Delete a Post: the post is gone from every route, the row stays; Restore a Post clears it within 30 days
  created_at datetime [not null, default: now()]
  updated_at datetime [not null]

  indexes {
    (website_id, slug) [unique]    // a slug is unique within its website, deleted posts included
    website_id
    (website_id, deleted_at)       // Recently Deleted Posts
    (status, publish_at)           // Scheduled publish: drafts whose go-live date has passed
  }
}

Table element {
  id       string       [primary key, default: uuid v7]
  post_id  string       [not null]
  position integer      [not null]       // reading order within the post's body: 0, 1, 2…
  type     element_type [not null]
  text     string       [null]           // paragraph elements only; line breaks kept
  image_id string       [null, unique]   // image elements only; each image is placed once

  indexes {
    (post_id, position)
  }
}

Table image {
  id       string  [primary key, default: uuid v7]
  post_id  string  [not null]
  src      string  [not null]   // Cloudinary secure_url in 3DWD's account, in the website's folder
  width    integer [not null]   // required by next/image on the client website
  height   integer [not null]
  alt_text string  [not null]

  indexes {
    post_id
  }
}

Table gallery {
  id           string   [primary key, default: uuid v7]
  website_id   string   [not null]
  gallery_name string   [not null]   // internal label, shown on the dashboard only, never public
  slug         string   [not null]   // how the client website asks for it; set once (Gallery slugs)
  title        string   [null]       // optional public headline
  copy         string   [null]       // optional public description; line breaks kept
  status       gallery_status [not null, default: 'published']  // only published galleries are public
  request_note string   [null]       // its request message: where on the site it goes
  requested_at datetime [null]       // null until the message is sent; the dashboard asks for it
  placement    placement [null]      // requested → live (set by the admin); null until the message
  publish_at   datetime [null]       // a draft's go-live date, as on post
  published_at datetime [null]       // when it last went live, as on post
  deleted_at   datetime [null]       // set by Delete a Gallery: gone from every route, the row stays; restoring it from Recently Deleted clears it within 30 days
  created_at   datetime [not null, default: now()]
  updated_at   datetime [not null]

  indexes {
    (website_id, slug) [unique]  // a slug is unique within its website, deleted galleries included
    (status, publish_at)         // Scheduled publish
    (website_id, deleted_at)     // Recently Deleted
  }
}

Table gallery_image {
  id               string  [primary key, default: uuid v7]
  gallery_id       string  [not null]
  position         integer [not null]   // order within the gallery: 0, 1, 2…
  src              string  [not null]   // Cloudinary secure_url in 3DWD's account, in the website's folder
  width            integer [not null]   // the stored image's size, for next/image
  height           integer [not null]
  alt_text         string  [not null]
  caption          string  [null]
  thumbnail_x      integer [null]       // the thumbnail crop (a square), in the stored image's pixels:
  thumbnail_y      integer [null]       //   all four set, or none
  thumbnail_width  integer [null]
  thumbnail_height integer [null]
  mobile_x         integer [null]       // the mobile crop (at least as tall as wide), the same way
  mobile_y         integer [null]
  mobile_width     integer [null]
  mobile_height    integer [null]

  indexes {
    (gallery_id, position)
  }
}

Table website_ability {
  id           string   [primary key, default: uuid v7]
  website_id   string   [not null]
  kind         ability_kind   [not null]
  status       ability_status [not null, default: 'added']  // added → live: its code is wired
  turned_on    bool     [not null, default: true]  // the site owner's switch: off hides its content publicly
  request_note string   [null]       // the request form: where on the site it goes
  requested_at datetime [null]
  placement    placement [null]      // posts, staff profiles and FAQs: requested → live; null until the form is sent
  frame        profile_frame [null]  // staff profiles only (a CHECK makes it required there): square or portrait, set on the first add, never changed
  removed_at   datetime [null]       // galleries, staff profiles and FAQs; set by Remove, cleared when added again
  created_at   datetime [not null, default: now()]
  updated_at   datetime [not null]

  indexes {
    (website_id, kind) [unique]  // one row per website and ability, reused when added again
  }
}

Table staff_profile {            // one staff member: the team page lists them, each has its own page
  id                string   [primary key, default: uuid v7]
  website_id        string   [not null]
  slug              string   [not null]   // made from the name once, never changed (Post slugs)
  position          integer  [not null]   // the team page's order; a new or restored profile goes last
  name              string   [not null]
  bio               text     [null]       // line breaks kept
  email             string   [null]       // shown publicly as a mailto: link
  email_text        string   [null]       // that link's words; null shows "Contact me", kept only with an email
  photo_src         string   [null]       // the main photo: these eight are all set, or all null
  photo_width       integer  [null]
  photo_height      integer  [null]
  photo_alt_text    string   [null]
  photo_crop_x      integer  [null]       // the crop to the ability's frame, in the photo's pixels
  photo_crop_y      integer  [null]
  photo_crop_width  integer  [null]
  photo_crop_height integer  [null]
  status            staff_profile_status [not null, default: 'published']
  publish_at        datetime [null]       // a draft's go-live date (Scheduled publish)
  published_at      datetime [null]
  deleted_at        datetime [null]       // soft delete; restorable for 30 days
  created_at        datetime [not null, default: now()]
  updated_at        datetime [not null]

  indexes {
    (website_id, slug) [unique]  // deleted profiles included, so a slug is never reused
    (status, publish_at)
    (website_id, deleted_at)
    (website_id, position)
  }
}

Table faq {                      // one question and answer: the FAQ section lists the published ones in order
  id           string   [primary key, default: uuid v7]
  website_id   string   [not null]
  position     integer  [not null]   // the site owner's order; a new or restored FAQ goes last
  question     string   [not null]   // plain text
  answer       text     [not null]   // paragraph formatting, line breaks kept
  status       faq_status [not null, default: 'published']
  published_at datetime [null]
  deleted_at   datetime [null]       // soft delete; restorable for 30 days
  created_at   datetime [not null, default: now()]
  updated_at   datetime [not null]

  indexes {
    (website_id, deleted_at)
    (website_id, position)
  }
}

Table staff_profile_link {       // at most 4 per profile; an edit replaces them all
  id               string  [primary key, default: uuid v7]
  staff_profile_id string  [not null]
  position         integer [not null]
  text             string  [not null]
  url              string  [not null]   // https only

  indexes {
    (staff_profile_id, position)
  }
}

Table portfolio_image {          // at most 20 per profile: the same columns as gallery_image
  id               string  [primary key, default: uuid v7]
  staff_profile_id string  [not null]
  position         integer [not null]
  src              string  [not null]
  width            integer [not null]
  height           integer [not null]
  alt_text         string  [not null]
  caption          string  [null]
  thumbnail_x … mobile_height  integer [null]   // the eight crop columns, as gallery_image's

  indexes {
    (staff_profile_id, position)
  }
}

Table notification {             // an update from the admin, read in site owners' Inbox
  id         string   [primary key, default: uuid v7]
  title      string   [not null]
  body       text     [not null]    // paragraph formatting, as a post paragraph
  created_by string   [not null]    // the admin who sent it
  kind       notification_kind [not null]
  deleted_at datetime [null]        // set when withdrawn: gone from every inbox and route
  admin_deleted_at datetime [null]  // the admin deleted it from their own mailbox; site owners keep it
  created_at datetime [not null, default: now()]
  updated_at datetime [not null]

  indexes {
    created_by
    admin_deleted_at               // the admin's Recently Deleted
  }
}

Table notification_recipient {   // one site owner's copy of an update, fixed when it is sent
  id              string   [primary key, default: uuid v7]
  notification_id string   [not null]
  account_id      string   [not null]
  read_at         datetime [null]  // null until they open it
  deleted_at      datetime [null]  // the site owner deleted their copy; restorable for 30 days

  indexes {
    (account_id, notification_id) [unique]  // also the site owner's list, newest first
    notification_id
    (account_id, read_at)                   // the unread count
    (account_id, deleted_at)                // the site owner's Recently Deleted
  }
}

Table thread {                   // a message thread between one site owner and the admin
  id              string   [primary key, default: uuid v7]
  account_id      string   [not null]  // the site owner, whichever side started it
  subject         string   [not null]
  last_message_at datetime [not null]
  owner_read_at   datetime [null]      // a side has unread messages while its read time is
  admin_read_at   datetime [null]      // null or before last_message_at
  owner_deleted_at datetime [null]     // each side deletes it from its own mailbox only; the other
  admin_deleted_at datetime [null]     //   side's reply clears it, so a reply is never hidden
  created_at      datetime [not null, default: now()]

  indexes {
    (account_id, last_message_at)  // the site owner's list
    last_message_at                // the admin's list
    (account_id, owner_deleted_at) // the site owner's Recently Deleted
    admin_deleted_at               // the admin's Recently Deleted
  }
}

Table thread_message {           // at most 100 per thread
  id         string   [primary key, default: uuid v7]
  thread_id  string   [not null]
  author_id  string   [not null]  // the site owner or an admin
  body       text     [not null]  // paragraph formatting, as a post paragraph
  created_at datetime [not null, default: now()]

  indexes {
    (thread_id, created_at)
    author_id
  }
}

Table audit_event {
  id          string   [primary key, default: uuid v7]
  action      string   [not null]  // e.g. post.updated (docs/endpoints.md → Audit Log)
  actor_id    string   [null]      // the signed-in account; null for a failed login with no account, a scheduled publish or either kind of inquiry
  actor_email string   [null]      // the actor's email, readable at a glance; null for an unverified token, a scheduled publish or either kind of inquiry
  target_type string   [null]      // account, website, post, gallery, ability, notification, thread, inquiry, website_inquiry, staffProfile or faq
  target_id   string   [null]
  metadata    json     [null]      // never a key, secret, token, header or post content
  ip          string   [null]
  created_at  datetime [not null, default: now()]

  indexes {
    actor_id
    actor_email
    (target_type, target_id)
    created_at
  }
}

Table inquiry {                       // a contact form inquiry from the landing page; read with SQL
  id             string                 [primary key, default: uuid v7]
  name           string                 [not null]
  business       string                 [not null]
  email          string                 [not null]  // stored lowercase; not an account
  starting_point inquiry_starting_point [not null]
  goal           text                   [not null]
  created_at     datetime               [not null, default: now()]
  updated_at     datetime               [not null]

  indexes {
    (email, created_at)   // one confirmation per address a day (docs/endpoints.md → Inquiry Emails)
  }
}

Table website_inquiry {               // a message from a client website's contact form; read with SQL
  id          string   [primary key, default: uuid v7]
  website_id  string   [not null]
  name        string   [not null]
  email       string   [not null]  // stored lowercase; the visitor, not an account
  message     text     [null]
  extras      jsonb    [null]      // the form's own questions, [{ label, value }], blank answers left out
  image_count int      [not null, default: 0]  // photos are emailed, never stored
  created_at  datetime [not null, default: now()]

  indexes {
    (website_id, created_at)   // a website's messages, newest first, for the counts and list planned later
  }
}

Enum role {
  admin
  site_owner
}

Enum post_status {
  draft
  published
}

Enum gallery_status {
  draft
  published
}

Enum staff_profile_status {
  draft
  published
}

Enum faq_status {
  draft
  published
}

Enum ability_kind {
  posts
  galleries
  staffProfiles
  faqs
}

Enum profile_frame {  // a Staff Profiles ability's main photo shape
  square              // 1:1
  portrait            // 4:5
}

Enum ability_status {
  added
  live
}

Enum placement {     // where an item sits on the client website
  requested
  live
}

Enum notification_kind {  // general: every active site owner; automatic: a website's site owners
  general                // when the admin sets an ability or a gallery live
  automatic
}

Enum element_type {
  paragraph
  image
}

Enum inquiry_starting_point {
  has_website
  unfinished_website
  no_website
}

// join table - an account can have many websites,
// a website can be overseen by many accounts
Ref: account_website.account_id > account.id
Ref: account_website.website_id > website.id
Ref: post.website_id > website.id   // a website can have many posts
Ref: element.post_id > post.id      // a post's body is many elements (paragraphs and images)
Ref: element.image_id - image.id    // an image element shows exactly one image
Ref: image.post_id > post.id        // a post can have many images
Ref: gallery.website_id > website.id         // a website can have many galleries
Ref: gallery_image.gallery_id > gallery.id   // a gallery can have many images
Ref: website_ability.website_id > website.id // a website has one row per ability
Ref: staff_profile.website_id > website.id   // a website can have up to 15 staff profiles
Ref: staff_profile_link.staff_profile_id > staff_profile.id
Ref: portfolio_image.staff_profile_id > staff_profile.id
Ref: faq.website_id > website.id             // a website can have up to 25 FAQs
Ref: notification.created_by > account.id
Ref: notification_recipient.notification_id > notification.id
Ref: notification_recipient.account_id > account.id
Ref: thread.account_id > account.id
Ref: thread_message.thread_id > thread.id
Ref: thread_message.author_id > account.id
Ref: website_inquiry.website_id > website.id
// audit_event has no references on purpose: an event never blocks or depends on another row
// inquiry has none either: its sender isn't an account
```

### Prisma conventions

- Use the current stable Prisma. Models are PascalCase singular (`Account`, `Website`, `AccountWebsite`, `Post`, `Element`, `Image`, `Gallery`, `GalleryImage`, `StaffProfile`, `StaffProfileLink`, `PortfolioImage`, `Faq`, `WebsiteAbility`, `AuditEvent`, `Notification`, `NotificationRecipient`, `Thread`, `ThreadMessage`, `Inquiry`) mapped to the snake_case tables above with `@@map`.
- Every snake_case column has a camelCase field with `@map` (e.g. `apiKeyHash String @unique @map("api_key_hash")`), so nothing snake_case ever reaches an API response.
- Every `id`: `String @id @default(uuid(7))`. UUIDv7 is time-ordered, so `orderBy: { id: 'asc' }` returns rows in the order they were created.
- A post's body is its `element` rows, and a gallery's images its `gallery_image` rows, both read with `orderBy: { position: 'asc' }`. Elements are reordered on edit, so they carry an explicit `position` instead of relying on id order; an image's place in the post is its element's position.
- `createdAt DateTime @default(now()) @map("created_at")`, `updatedAt DateTime @updatedAt @map("updated_at")`.
- `postDate DateTime? @db.Date @map("post_date")`.
- `Element.text` is `@db.Text`.
- No `onDelete: Cascade` anywhere — accounts, websites, posts and galleries are never hard-deleted (a deleted post or gallery keeps its row, with `deleted_at` set). The only deletes are elements and images removed in Edit a Post, and gallery images removed in Edit a Gallery. `Element.image` is `onDelete: Restrict` (Prisma's default for an optional relation would be `SetNull`), so an image can't be deleted while an element still shows it.
- Prisma client is a single shared instance exported from `prisma/index.js`.

### Prisma 7 notes

- Generator is `prisma-client-js`. The newer `prisma-client` generator only outputs TypeScript, which would need a build step before Node could `require` it; `prisma-client-js` outputs plain CommonJS imported with `require('@prisma/client')`.
- `prisma.config.js` (repo root) holds the datasource URL, migrations path and seed command — not the schema's `datasource` block. It loads `.env` itself with `require('dotenv/config')`.
- `prisma/index.js` builds the client with the `PrismaPg` driver adapter (`@prisma/adapter-pg` + `pg`). It does not load `.env`; each entry point (`index.js`, `prisma/seed.js`) requires `dotenv/config` first, and every test file that touches the environment or the database requires `testing/setup.js` first.
- `prisma migrate dev` does **not** regenerate the client in v7. Run `npx prisma generate` after every schema change. The `postinstall` script covers fresh installs.
- Local Postgres (docker-compose) runs on host port **5433**, because a native Postgres already uses 5432.
- npm 11 (Node 24) runs a dependency's install scripts only once they are approved. Prisma's two (`prisma`, `@prisma/engines`) are approved in `package.json` → `allowScripts`, pinned to their version, so a Prisma upgrade shows the warning again until `npm install-scripts approve prisma @prisma/engines` is run on that branch.
- `package.json` → `overrides` pins `effect` at `3.22.5`: `@prisma/config` 7.10.1 pins `effect` `3.20.0`, which has a high advisory (GHSA-7589-6fvf-x4pw), and npm's own fix would downgrade Prisma to 6. On a Prisma upgrade, check `npm ls effect`: once Prisma's own pin is `3.22.1` or later, remove the override.
- `package.json` → `overrides` pins `mysql2` at `3.25.0`: `prisma` 7.10.1 pins `mysql2` `3.24.4`, which has a high advisory (GHSA-f763-mv98-7rv9, MySQL only, so never reached on Postgres), and npm's own fix would downgrade Prisma to 6. On a Prisma upgrade, check `npm ls mysql2`: once Prisma's own pin is `3.25.0` or later, remove the override.

### Test database

- `npm test` runs against a separate database on the same docker-compose Postgres: `TEST_DATABASE_URL` (`headless_cms_test` locally). The dev database is never used by the suite.
- `testing/setup.js` points `DATABASE_URL` at `TEST_DATABASE_URL` and refuses to run unless the database name ends in `_test`, because the suite truncates every table.
- The `pretest` script (`testing/migrate.js`) creates the test database if it doesn't exist, then runs `prisma migrate deploy` against it, so a new migration reaches the test database on the next `npm test`.
- Every test starts from empty tables and empty rate limit counts (`resetState` in `beforeEach`) and builds its own rows with `testing/helpers.js`. Nothing is seeded.

## Crypto Module — `lib/crypto.js`

The only place keys and secrets are generated, hashed, encrypted or decrypted. Used by Create an Account, Link a Website, `requireApiKey` and `services/revalidate.js`. Never duplicated inline.

- `generateApiKey()` → `crypto.randomBytes(32).toString('base64url')`.
- `generateWebhookSecret()` → `crypto.randomBytes(32).toString('base64url')`.
- `hashApiKey(key)` → SHA-256 hex digest. Stored in `api_key_hash`; the public endpoint hashes the incoming key and looks it up.
- `encryptSecret(secret)` → AES-256-GCM with a random 12-byte IV, key = `SECRET_ENCRYPTION_KEY` (32 bytes, base64 in `.env`). Stored as one string: `base64(iv):base64(authTag):base64(ciphertext)`.
- `decryptSecret(stored)` → reverses the above. Used only by `services/revalidate.js`, immediately before sending.

Database backups (`docs/deploy.md` → Render services):

- `generateBackupKeyPair()` → an RSA 4096 key pair, PEM. Run once through `npm run backup:keygen`; the private key goes only into 1Password.
- `backupPublicKey(encoded)` → reads `BACKUP_PUBLIC_KEY` (the public key's PEM, base64 on one line). Throws unless it is an RSA public key of at least 4096 bits; a private key is refused too.
- `createBackupEncryptor(publicKey)` → a stream that encrypts one dump: a random AES-256-GCM key for that dump, wrapped with the public key (RSA-OAEP, SHA-256). The file is `3DWDBK01` (8 bytes) | wrapped key length (2 bytes) | wrapped key | IV (12 bytes) | ciphertext | GCM tag (16 bytes). The tag goes last because GCM only knows it once the whole dump has passed through.
- `decryptBackup(filePath, privateKey, output)` → reverses it. A wrong key, a file that isn't a backup or any changed byte rejects, so the output is used only once it resolves.

`SECRET_ENCRYPTION_KEY` must be backed up as carefully as the database password — if it is lost, every stored webhook secret becomes unreadable.

## Image Hosting

Images are stored in 3DWD's Cloudinary account, so site owners never need one of their own. The browser shrinks each image to fit 2500 px and strips its metadata (`docs/endpoints.md` → API Contract, Notes), then uploads it straight to Cloudinary with a signature from `POST /api/siteOwner/uploads/sign` (`docs/endpoints.md` → Sign an Upload); the backend never handles the file.

The account uses Cloudinary's fixed folder mode, where the signed `folder` is also the start of each upload's public id (and so of its `secure_url`). The `src` rule and the cleanup both rely on that. Everything that talks to Cloudinary is in `lib/cloudinary.js` (no Cloudinary SDK: signing uses Node's `crypto`, the Admin API calls use `fetch`); the folder name rule is `lib/mediaFolder.js`.

Environment variables:

- `CLOUDINARY_CLOUD_NAME` and `CLOUDINARY_API_KEY`: the account's cloud name and API key. Both are public: they appear in upload URLs and in the signature's `fields`.
- `CLOUDINARY_API_SECRET`: signs uploads and the calls that make crops, and authorizes the cleanup. It is a secret like `SECRET_ENCRYPTION_KEY`: never logged, never returned, kept only in `.env` and Render, and backed up.
- `CLOUDINARY_FOLDER`: the environment's root folder, `3dwd` in production and `3dwd-dev` locally. Production and local share the one Cloudinary account, separated by this root. Tests use a fixed value and never call Cloudinary.

Every upload goes to `<CLOUDINARY_FOLDER>/<website.mediaFolder>/`. No folder is created by hand: Cloudinary creates each folder on the first upload into it. File names are Cloudinary's random public ids (letters, digits, `_` and `-`), and the `src` rule accepts only those, so the upload preset option "use filename" stays off. A stored `src` looks like `https://res.cloudinary.com/<cloud name>/image/upload/v1760000000/3dwd/steviethedog/abc123.jpg`, and the backend accepts an image `src` only in the post's website's folder.

### media_folder

Set once, when a website is created (Create an Account or Link a Website, new-website path), and never changed, so stored image URLs stay valid:

1. Take the normalized URL's host name (no port) and remove a leading `www.`.
2. Drop the last label (the top-level domain) and turn the remaining dots into hyphens. A host with a single label keeps it whole.
3. If another website already has that folder, add `-2`, then `-3`, and so on.

| URL                                             | `media_folder`    |
| ----------------------------------------------- | ----------------- |
| `https://www.steviethedog.com`                  | `steviethedog`    |
| `https://shop.example.co.uk`                    | `shop-example-co` |
| `https://example.org` (when `example` is taken) | `example-2`       |

The migration that adds the column backfills every existing website by the same rule (locally, Stevie The Dog → `steviethedog`).

Inside its folder, uploads are sorted by what they are for, the subfolder signed by Sign an Upload's `kind`:

```
3dwd/steviethedog/
  posts/                      post images
  staff/                      staff profile photos and portfolio images
  galleries/our-interior/     one folder per gallery, by its name in slug form
```

Images uploaded before subfolders stay at the folder's top, and an image is accepted from anywhere inside the website's folder (`lib/cloudinary.js` → `isInFolder`). The upload cleanup lists by the environment's root, so it reaches every subfolder. A client website's `remotePatterns` end in `<media_folder>/**`, which matches them too.

### Gallery crops

A gallery image is uploaded once. Its thumbnail and mobile versions are not separate uploads: the site owner picks a rectangle of the stored image for each, saved as four numbers (`thumbnail_x`, `thumbnail_y`, `thumbnail_width`, `thumbnail_height`, and the same for mobile), and the public API turns each into a Cloudinary delivery URL that cuts that rectangle out (`lib/cloudinary.js` → `croppedSrc`). A gallery's crops are consistent: all of its images have a thumbnail crop or none do, the same for mobile crops, and every mobile crop has one shape (`docs/endpoints.md` → Validation rules):

```
https://res.cloudinary.com/<cloud name>/image/upload/c_crop,x_200,y_0,w_800,h_800/v1760000000/3dwd/steviethedog/abc123.jpg
```

Nothing is uploaded for a crop, but Cloudinary has to make it, and a crop not yet made is made the first time its URL is requested: for a large image that can outlast a client website's image optimizer (Next gives up after 7 seconds) and show broken. So when a gallery or staff profile is created or edited, every crop it has is made then, before the website is revalidated (`services/createCrops.js`): one call per image to the Upload API's `explicit` method, with its crops as `eager` transformations, at most 4 at a time, answered once they exist (`lib/cloudinary.js` → `createDerived`). The eager transformation is the same string the URL carries (`cropTransformation`): Cloudinary treats any other spelling of a crop as a different image. A crop it already has isn't made again, so every crop is sent on every save. A failure is logged and reported, never thrown, and the save stands. This needs Cloudinary's "strict transformations" setting off, which it is in 3DWD's account; turning it on would break every cropped URL.

`npm run crops:create` (`scripts/createCrops.js`, running `services/createStoredCrops.js`) makes every stored crop of every kept gallery and staff profile, drafts included, on active websites. It reads the database and never writes it, logs counts only, exits 1 if any image failed, and is safe to re-run. It is run by hand, from the API's Render Shell in production, for crops saved before crops were made at save. The crop is in the stored image's pixels, so the cropped version is exactly the crop's `width` × `height`, which is what the public API returns for `<Image>`. A cropped URL has one more path segment than a stored `src` (the crop, before the version), so a client website that shows gallery crops needs the two extra `remotePatterns` entries in Client websites, below.

### Staff profile photos

A staff profile's main photo is uploaded like a gallery image, and cropped the same way: four numbers (`photo_crop_x`, `photo_crop_y`, `photo_crop_width`, `photo_crop_height`) that the public API turns into a `croppedSrc` URL. The crop is required, and its shape is the website's frame, set on its Staff Profiles ability: `square` (1:1) or `portrait` (4:5), within the same 1% allowance as gallery mobile crops (`lib/staffProfiles.js` → `assertPhotoFrame`). The public API returns only the cropped version, so every photo on a team page is the same shape. Portfolio images are gallery images in their own table, with the same crops and rules.

### Gallery slugs

A gallery's `slug` is how a client website asks for it (`GET /api/public/galleries/:slug`), shown to the site owner as the Gallery Code. It is generated once, when the gallery is created, and never changed, so renaming a gallery never breaks the website showing it (`lib/slug.js` → `findFreeGallerySlug`):

1. Draw 8 characters, each uniformly from `a`–`z` and `0`–`9` (`crypto.randomInt`), such as `k3x9p2qa`.
2. If another gallery on the same website already has it, deleted ones included, draw again. Other websites' galleries don't count. A clash is about 1 in 2.8 trillion; the `(website_id, slug)` unique index is the backstop.

It is never made from `galleryName`. Galleries created before this rule keep the name-based slugs they were given (`our-interior`, `our-interior-2`), so anything already wired to them keeps working.

### Post slugs

A post's `slug` is its readable address on the client website (`/blog/why-dbt-tests-matter`); the website finds the post by it in `GET /api/public/posts`. It is set once, when the post is created, and never changed, not even when the header is edited, so a shared link keeps working (`lib/slug.js`).

The site owner may enter one on the create form (its Web address, which shows the header's address as its placeholder while blank and is then sent blank). It is put through steps 1 and 2 below (`toSlug`, from `validation/post.js`), at most 60 characters as typed, and must keep a letter or digit. If any post on the website has it, deleted ones included, the create is refused (`409`), never given `-2`, since the site owner chose it (`assertSlugAvailable`). Otherwise it is made from the header (`toSlug`, `findFreeSlug`):

1. Take the `header`, decompose it (Unicode NFD) and remove the accent marks (U+0300–U+036F), then lowercase it.
2. Turn every run of characters that aren't `a`–`z` or `0`–`9` into one hyphen, and trim hyphens from both ends.
3. Over 60 characters, cut back to the last hyphen within the first 61, so no word is cut in half; a single word over 60 is cut at 60.
4. If nothing is left (no header, or one with no letter or digit), draw 8 random characters as a gallery's code is drawn (Gallery slugs).
5. If another post on the same website already has the slug, deleted ones included, add `-2`, then `-3`, and so on. Other websites' posts don't count. The `(website_id, slug)` unique index stops two creates at the same moment taking one slug: the loser is retried (`lib/retry.js`) and takes the next.

| Header                                  | `slug`                                          |
| --------------------------------------- | ----------------------------------------------- |
| `Why dbt Tests Matter!`                 | `why-dbt-tests-matter`                          |
| `Café Ñandú`                            | `cafe-nandu`                                    |
| `Why dbt Tests Matter!` (a second post) | `why-dbt-tests-matter-2`                        |
| none, or `!!!`                          | 8 random letters and digits, such as `k3x9p2qa` |
| any, with `My First Post` entered       | `my-first-post`                                 |

A letter that doesn't decompose into a base letter and a mark (`ß`, `ø`, `æ`, `ł`) becomes a hyphen (`Straße` → `stra-e`).

A staff profile's slug is made from its name by the same steps 1 to 5, against the website's other profiles (`Jess Rivera` → `jess-rivera`, then `jess-rivera-2`); there is no slug to enter. It never changes, even when the name is edited.

The `add_post_slug` migration gave every post that existed a slug by the same rule, written in SQL (its test checks the two agree): on each website, the earliest post took the slug and later ones `-2`, `-3`. A post with no letter or digit in its header got the column's database default then, 8 random hex characters, as its code. The `drop_post_slug_default` migration removed that default once no running code relied on it: the app always sets the slug itself.

### Upload cleanup

The database is the record of which images are kept. Post, gallery and staff profile saves never delete from Cloudinary (a gallery or staff profile save only makes its crops, Gallery crops): an image removed in an edit, uploaded for a save that then failed, or on a deleted post, gallery or profile, is left for the cleanup.

`npm run sweep:uploads` (`scripts/sweepUploads.js`, running `services/sweepUploads.js`):

- lists every image under `<CLOUDINARY_FOLDER>/` uploaded more than 24 hours ago (Cloudinary Admin API);
- deletes each one that no kept `image.src`, `gallery_image.src`, `portfolio_image.src` or `staff_profile.photo_src` refers to. An image is kept while its post, gallery or staff profile is published or a draft (drafts keep their images), or was deleted less than 30 days ago (removing Photo Galleries or Staff Profiles deletes the website's galleries or profiles, so the same 30 days apply). After 30 days a deleted item's images are deleted, unless an item that is still kept uses the same `src`. Image rows themselves are never deleted by the cleanup;
- never touches anything outside `CLOUDINARY_FOLDER`, so a local run can't delete production images, nor the reverse.

Uploads happen at Publish and the save follows straight away, so 24 hours leaves a wide margin: an image is never swept before its post is saved. The 30 days for a deleted post or gallery match how long database backups are kept, so a restored backup still has its images, and a mistaken delete can be undone with them (`DELETED_GRACE_MS` in `lib/retention.js`, since a site owner can restore a deleted post or gallery, and add a removed Photo Galleries ability back with its galleries, for the same 30 days, through the same cutoff, `restoreCutoff`, so anything a restore accepts still has its images; it may come down to 15 days if storage gets tight). The script is safe to re-run. Locally it is run by hand; in production, a daily Render cron job runs it.

### Scheduled publish

`npm run publish:scheduled` (`scripts/publishScheduled.js`, running `services/publishScheduled.js`) publishes every draft post, gallery and staff profile whose `publish_at` has passed, clears `publish_at`, writes the audit event with no actor and revalidates the website (`docs/endpoints.md` → Scheduled Publish). It needs `DATABASE_URL` and `SECRET_ENCRYPTION_KEY` (to decrypt the webhook secrets). Safe to re-run. Production runs it every 15 minutes as a Render cron job; locally and on staging it is run by hand. Scheduled drafts keep their images, as every draft does (Upload cleanup).

### Client websites

A client website shows its images with `next/image`, so its `next.config` must allow their host. It allows only its own images in 3DWD's account, never all of `res.cloudinary.com`: three `remotePatterns` entries (five once it shows crops: a gallery's, or staff profiles', whose main photo is always cropped), each with `protocol: "https"` and `hostname: "res.cloudinary.com"`:

| `pathname`                                                  | Allows                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------- |
| `/<cloud name>/image/upload/*/3dwd/<media_folder>/**`       | its uploads, production                                     |
| `/<cloud name>/image/upload/*/3dwd-dev/<media_folder>/**`   | its uploads, local testing                                  |
| `/<cloud name>/image/upload/**/<static folder>/**`          | its own static images (Stevie: `stevie_the_dog`)            |
| `/<cloud name>/image/upload/*/*/3dwd/<media_folder>/**`     | its crops, production (with galleries or staff profiles)    |
| `/<cloud name>/image/upload/*/*/3dwd-dev/<media_folder>/**` | its crops, local testing (with galleries or staff profiles) |

In a pattern `*` matches exactly one path segment: the version (`v1760000000`) in a stored `src`, and the crop then the version in a cropped image (Gallery crops, Staff profile photos). The crop rows are added when the website first shows a gallery or staff profiles (the one-`*` pattern refuses a cropped URL, the `*/*` pattern accepts it, and both refuse `steviethedog-2`). Another website's folder, a sibling folder such as `steviethedog-2`, and other Cloudinary accounts are refused. The client guide (`client-kit`'s `docs/cms/`, synced into each client repo: `client-website.md` → Images, `galleries.md` → Images and `staff-profiles.md` → Images) carries the same rule.

## Seed Users

Only the administrator is seeded. The test site owner is created afterwards through the real Create an Account flow, so that flow (validation, transaction, key generation, one-time reveal) is tested end to end through the UI.

Administrator (`prisma/seedData.js`):

```
name  : 'Richard Marafioti'
email : process.env.SEED_ADMIN_EMAIL   // never hardcoded; ask Rich for the value at build time
role  : 'admin'
```

The test site owner (entered through the Create an Account form — **not** seeded):

```
name         : 'Richard Marafioti'
email        : a second Google account, different from the admin's (ask Rich at build time)
website_name : 'Stevie The Dog'
url          : 'https://www.steviethedog.com'
```

## Seed Process

- `npm run seed` runs `prisma/seed.js`.
- The seed lowercases `SEED_ADMIN_EMAIL` and checks for an existing account with that email. If it exists, it is skipped — the script is safe to run more than once.
- If it does not exist, the administrator is created with `role: admin` (`id`, `active`, timestamps come from schema defaults).
- When `NODE_ENV=production`, the script refuses to run unless passed `--confirm-production` (`npm run seed -- --confirm-production`), since seeding production is a rare, deliberate action.
- The seed does not create websites and does not call the crypto module.
- Afterwards, check the row in Prisma Studio (`npx prisma studio`). If it's there, move on to signing in.
