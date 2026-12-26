# Endpoints

Full behavioral spec for each backend endpoint. `CLAUDE.md` holds the short, always-loaded rules (ownership checks, anti-patterns, patterns); this file holds the API contract and the per-endpoint detail those rules apply to. Read on demand (`CLAUDE.md` → Read before).

The API Contract section below is the **source of truth** for both repos. The frontend repo keeps an identical copy in its `docs/api.md`. Any change to the contract is made in both repos in the same piece of work.

## API Contract

The single agreement between the frontend and backend repos. The backend copy (`backend/docs/endpoints.md`) is the source of truth; the frontend keeps an identical copy in `docs/api.md`. Any change to the contract is made in **both** repos in the same piece of work.

### Conventions

- Every route lives under `/api`.
- All request and response fields are camelCase. snake_case exists only inside the database (Prisma `@map`). One exception: `fields` in `UploadSignature` keeps Cloudinary's own form-field names (`api_key`, `timestamp`, …), because the frontend sends it to Cloudinary unchanged.
- Dates and times are ISO 8601 strings. `postDate` is a date only: `YYYY-MM-DD`.
- Success response: `{ "data": ... }`
- Error response: `{ "error": { "message": "...", "fields": { "fieldName": "message" } } }` — `fields` is only present on validation errors (400) so the form can show a message next to each field. Each key is the full path to the input, joined with dots: top-level fields use their own name (`email`, `postName`), items in a list use their index (`body.0.text`, `body.1.image.src`), and a list-level error such as too many items uses the list name (`body`).
- Every `POST`, `PATCH` and `DELETE` must carry the header `X-CSRF-Protection: 1`, or the backend returns `403`. `GET` requests do not need it.
- Every request from the app frontend is sent with `credentials: 'include'` (the session cookie). This is handled once, in the frontend's `apiFetch()`.
- `api_key_hash` and `webhook_secret_encrypted` never appear in any response.

### Status codes

| Code | Meaning                                                                                                                                                                                                                                                                                             |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200  | OK                                                                                                                                                                                                                                                                                                  |
| 201  | Created                                                                                                                                                                                                                                                                                             |
| 204  | OK, no body (logout, delete a post, gallery, staff profile or FAQ, remove an ability, withdraw an update)                                                                                                                                                                                           |
| 400  | Invalid input (validation failed, an image id that doesn't belong to the post, gallery or staff profile, or an image not uploaded for its website, or a staff profile or FAQ order that isn't the website's whole list)                                                                             |
| 401  | Not signed in / session expired or invalid / not authorized to log in / bad API key                                                                                                                                                                                                                 |
| 403  | Signed in but wrong role, missing CSRF header, or a gallery, staff profile or FAQ created on a website without its ability                                                                                                                                                                          |
| 404  | Not found **or not yours** — the same answer either way, so ids can't be probed                                                                                                                                                                                                                     |
| 409  | Conflict — duplicate email, duplicate website URL, account already linked to that website, a gallery name or post web address the website already has, a website already holding its most staff profiles or FAQs, or an ability change its current state doesn't allow, or a reply to a full thread |
| 413  | Request body over its limit: 256 KB, or 5 MB for a website's contact form                                                                                                                                                                                                                           |
| 429  | Too many requests: over a rate limit (login, the public API, upload signing, thread messages, the contact forms)                                                                                                                                                                                    |
| 500  | Server error — message is always the generic "Something went wrong, please try again."                                                                                                                                                                                                              |

### Shapes

```
Account        { id, name, email, role, active, createdAt }
WebsiteSummary { id, websiteName, url, active }
Credentials    { apiKey, webhookSecret }            // plaintext, one-time only
UploadSignature { uploadUrl, fields }               // fields: Cloudinary form fields, posted as-is
Image          { id, src, width, height, altText }
Element        { type: 'paragraph', text } | { type: 'image', image: Image }
PostSummary    { id, postName, postDate, status, publishAt, publishedAt, createdAt }
DeletedPostSummary { id, websiteId, websiteName, postName, postDate, status, deletedAt, restorableUntil }
DeletedItem    { type: 'post' | 'gallery' | 'staffProfile' | 'faq' | 'update' | 'thread', id, name,
                 websiteId, websiteName, deletedAt, restorableUntil }   // websiteId, websiteName null for mail
DeletedRef     { type, id }                          // an item a bulk delete or restore named
FailedRef      { type, id, message }                 // one it couldn't delete or restore, and why
AuditEvent     { id, action, actorEmail, targetType, targetId, metadata, ip, createdAt }
Post           { id, websiteId, websiteName, postName, slug, header, subHeader,
                 postDate, status, publishAt, publishedAt, createdAt, updatedAt, body: Element[] }
GallerySummary { id, galleryName, slug, status, placement, requestedAt, publishAt, publishedAt, createdAt }
AdminPostSummary { id, postName, status }
AdminGallerySummary { id, galleryName, slug, status, placement, requestNote, imageCount, hasThumbnails, hasMobileCrops }
Crop           { x, y, width, height }              // pixels of the stored image
GalleryImage   { id, src, width, height, altText, caption,
                 thumbnailCrop: Crop | null, mobileCrop: Crop | null }
Gallery        { id, websiteId, websiteName, galleryName, slug, title, copy, status, placement,
                 requestNote, requestedAt, publishAt, publishedAt, createdAt, updatedAt, images: GalleryImage[] }
CroppedImage   { src, width, height }
PublicGallery  { id, slug, title, copy, createdAt, updatedAt,
                 images: [{ src, width, height, altText, caption,
                            thumbnail: CroppedImage | null, mobile: CroppedImage | null }] }
StaffProfileSummary { id, name, slug, status, publishAt, publishedAt, createdAt }
AdminStaffProfileSummary { id, name, slug, status }
StaffProfileLink { text, url }
ProfilePhoto   { src, width, height, altText, crop: Crop }   // crop: to the ability's frame
StaffProfile   { id, websiteId, websiteName, name, slug, bio, email, emailText, photo: ProfilePhoto | null,
                 links: StaffProfileLink[], status, publishAt, publishedAt, createdAt, updatedAt,
                 portfolio: GalleryImage[] }
PublicPhoto    { src, width, height, altText }             // src cropped to the frame; the crop's size
PublicStaffProfileSummary { id, slug, name, photo: PublicPhoto | null, links: StaffProfileLink[] }
PublicStaffProfile { id, slug, name, bio, email, emailText, photo: PublicPhoto | null, links: StaffProfileLink[],
                     portfolio: [ PublicGallery image ], createdAt, updatedAt }
FaqSummary     { id, question, status, publishedAt, createdAt }
AdminFaqSummary { id, question, status }
Faq            { id, websiteId, websiteName, question, answer, status, publishedAt, createdAt, updatedAt }
PublicFaq      { id, question, answer }
Ability        { id, kind: 'posts' | 'galleries' | 'staffProfiles' | 'faqs', status: 'added' | 'live', turnedOn,
                 placement, frame: 'square' | 'portrait' | null, requestNote, requestedAt, createdAt, updatedAt }
// placement: 'requested' | 'live' | null, on Ability (posts, staff profiles and FAQs) and on every gallery shape
// frame: staff profiles only, set when the ability is first added and never changed; null for the others
Notification   { id, title, body, kind: 'general' | 'automatic', createdAt, updatedAt, readAt }
AdminNotification { id, title, body, kind, createdAt, updatedAt,
                    recipientCount, readCount }
ThreadSummary  { id, subject, lastMessageAt, createdAt, unread }
AdminThreadSummary ThreadSummary + { account: { id, name } }
ThreadMessage  { id, from: 'admin' | 'site_owner', authorName, body, createdAt }
Thread         ThreadSummary + { messages: ThreadMessage[] }      // oldest message first
AdminThread    AdminThreadSummary + { messages: ThreadMessage[] }
```

Optional post fields (`header`, `subHeader`, `postDate`) are `null` when empty. Optional gallery fields (`title`, `copy`, an image's `caption`) are `null` when empty too. An ability's `requestNote`, `requestedAt` and `placement` are `null` until its request form is sent, and a gallery's until its request message is sent. A galleries ability's are always `null`: each gallery has its own. Optional staff profile fields (`bio`, `email`, `emailText`, `photo`) are `null` when empty, and `links` and `portfolio` are `[]`.

A post's `body` is its content as an ordered list of elements: each element is a paragraph or an image, returned in the order the site owner arranged them, so a client website renders `body` in order to interleave text and photos. Elements have no `id`; they are identified by their position. A paragraph's `text` keeps the line breaks the site owner typed (render it with `white-space: pre-line`). A paragraph's `text` may also contain formatting markup, described in Paragraph formatting below.

### Endpoints

| Method & path                                                | Who                                               | Request body                                                                                                                                                                                                                       | Success                                                                                                                                                                                                          |
| ------------------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/login`                                       | anyone                                            | `{ credential }` (Google ID token)                                                                                                                                                                                                 | `200 { role }` + sets session cookie                                                                                                                                                                             |
| `POST /api/auth/logout`                                      | anyone                                            | —                                                                                                                                                                                                                                  | `204`, ends every session of the account                                                                                                                                                                         |
| `GET /api/auth/me`                                           | signed in                                         | —                                                                                                                                                                                                                                  | `200 { id, name, email, role }`                                                                                                                                                                                  |
| `GET /api/admin/accounts`                                    | admin                                             | —                                                                                                                                                                                                                                  | `200 [ Account + { websites: [ WebsiteSummary + { abilities: Ability[], posts: AdminPostSummary[], galleries: AdminGallerySummary[], staffProfiles: AdminStaffProfileSummary[], faqs: AdminFaqSummary[] } ] } ]` |
| `GET /api/admin/websites`                                    | admin                                             | —                                                                                                                                                                                                                                  | `200 WebsiteSummary[]` (active only)                                                                                                                                                                             |
| `GET /api/admin/auditEvents?month=&from=&to=&limit=&cursor=` | admin                                             | —                                                                                                                                                                                                                                  | `200 { data: AuditEvent[], nextCursor, pages }`                                                                                                                                                                  |
| `GET /api/admin/auditEvents/months`                          | admin                                             | —                                                                                                                                                                                                                                  | `200 string[]` (`YYYY-MM`, newest first)                                                                                                                                                                         |
| `POST /api/admin/accounts`                                   | admin                                             | `{ name, email, websiteId }` **or** `{ name, email, websiteName, websiteUrl }`                                                                                                                                                     | `201 { account, website, credentials? }`                                                                                                                                                                         |
| `POST /api/admin/accounts/:id/websites`                      | admin                                             | `{ websiteId }` **or** `{ websiteName, websiteUrl }`                                                                                                                                                                               | `201 { website, credentials? }`                                                                                                                                                                                  |
| `PATCH /api/admin/abilities/:id/status`                      | admin                                             | `{ status: 'live' }`                                                                                                                                                                                                               | `200 Ability`                                                                                                                                                                                                    |
| `PATCH /api/admin/galleries/:id/placement`                   | admin                                             | `{ placement: 'live' }`                                                                                                                                                                                                            | `200 AdminGallerySummary`                                                                                                                                                                                        |
| `POST /api/admin/notifications`                              | admin                                             | `{ title, body }`                                                                                                                                                                                                                  | `201 AdminNotification`                                                                                                                                                                                          |
| `GET /api/admin/notifications?limit=&cursor=`                | admin                                             | —                                                                                                                                                                                                                                  | `200 { data: AdminNotification[], nextCursor }`                                                                                                                                                                  |
| `PATCH /api/admin/notifications/:id`                         | admin                                             | `{ title, body }`                                                                                                                                                                                                                  | `200 AdminNotification`                                                                                                                                                                                          |
| `DELETE /api/admin/notifications/:id`                        | admin                                             | —                                                                                                                                                                                                                                  | `204`                                                                                                                                                                                                            |
| `POST /api/admin/threads`                                    | admin                                             | `{ accountId, subject, message }`                                                                                                                                                                                                  | `201 AdminThread`                                                                                                                                                                                                |
| `GET /api/admin/threads?limit=&cursor=`                      | admin                                             | —                                                                                                                                                                                                                                  | `200 { data: AdminThreadSummary[], nextCursor }`                                                                                                                                                                 |
| `GET /api/admin/threads/unreadCount`                         | admin                                             | —                                                                                                                                                                                                                                  | `200 { threads }`                                                                                                                                                                                                |
| `GET /api/admin/threads/:id`                                 | admin                                             | —                                                                                                                                                                                                                                  | `200 AdminThread`                                                                                                                                                                                                |
| `POST /api/admin/threads/:id/messages`                       | admin                                             | `{ message }`                                                                                                                                                                                                                      | `201 AdminThread`                                                                                                                                                                                                |
| `POST /api/admin/threads/:id/read`                           | admin                                             | —                                                                                                                                                                                                                                  | `200 AdminThreadSummary`                                                                                                                                                                                         |
| `GET /api/admin/deleted?limit=&cursor=`                      | admin                                             | —                                                                                                                                                                                                                                  | `200 { data: DeletedItem[], nextCursor }`                                                                                                                                                                        |
| `POST /api/admin/deleted`                                    | admin                                             | `{ items: [{ type: 'update' \| 'thread', id }] }`                                                                                                                                                                                  | `200 { data: { deleted: DeletedRef[], failed: FailedRef[] } }`                                                                                                                                                   |
| `POST /api/admin/deleted/restore`                            | admin                                             | `{ items: [{ type: 'update' \| 'thread', id }] }`                                                                                                                                                                                  | `200 { data: { restored: DeletedRef[], failed: FailedRef[] } }`                                                                                                                                                  |
| `GET /api/siteOwner/websites`                                | site owner                                        | —                                                                                                                                                                                                                                  | `200 [ WebsiteSummary + { abilities: Ability[], posts: PostSummary[], galleries: GallerySummary[], staffProfiles: StaffProfileSummary[], faqs: FaqSummary[] } ]`                                                 |
| `POST /api/siteOwner/posts`                                  | site owner                                        | `{ websiteId, postName, header?, slug?, subHeader?, postDate?, status?, publishAt?, body: [{ type: 'paragraph', text } \| { type: 'image', image: { src, width, height, altText } }] }`                                            | `201 Post`                                                                                                                                                                                                       |
| `GET /api/siteOwner/posts/:id`                               | site owner                                        | —                                                                                                                                                                                                                                  | `200 Post`                                                                                                                                                                                                       |
| `PATCH /api/siteOwner/posts/:id`                             | site owner                                        | `{ postName, header, subHeader, postDate, publishAt?, body: [{ type: 'paragraph', text } \| { type: 'image', image: { id?, src, width, height, altText } }] }`                                                                     | `200 Post`                                                                                                                                                                                                       |
| `PATCH /api/siteOwner/posts/:id/status`                      | site owner                                        | `{ status }`                                                                                                                                                                                                                       | `200 Post`                                                                                                                                                                                                       |
| `PATCH /api/siteOwner/posts/:id/publishAt`                   | site owner                                        | `{ publishAt }`                                                                                                                                                                                                                    | `200 Post`                                                                                                                                                                                                       |
| `DELETE /api/siteOwner/posts/:id`                            | site owner                                        | —                                                                                                                                                                                                                                  | `204`                                                                                                                                                                                                            |
| `GET /api/siteOwner/posts/deleted?limit=&cursor=`            | site owner                                        | —                                                                                                                                                                                                                                  | `200 { data: DeletedPostSummary[], nextCursor }`                                                                                                                                                                 |
| `POST /api/siteOwner/posts/:id/restore`                      | site owner                                        | —                                                                                                                                                                                                                                  | `200 Post`                                                                                                                                                                                                       |
| `POST /api/siteOwner/galleries`                              | site owner                                        | `{ websiteId, galleryName, title?, copy?, status?, publishAt?, images: [{ src, width, height, altText, caption?, thumbnailCrop?, mobileCrop? }] }`                                                                                 | `201 Gallery`                                                                                                                                                                                                    |
| `GET /api/siteOwner/galleries/:id`                           | site owner                                        | —                                                                                                                                                                                                                                  | `200 Gallery`                                                                                                                                                                                                    |
| `PATCH /api/siteOwner/galleries/:id`                         | site owner                                        | `{ galleryName, title, copy, publishAt?, images: [{ id?, src, width, height, altText, caption, thumbnailCrop, mobileCrop }] }`                                                                                                     | `200 Gallery`                                                                                                                                                                                                    |
| `PATCH /api/siteOwner/galleries/:id/status`                  | site owner                                        | `{ status }`                                                                                                                                                                                                                       | `200 Gallery`                                                                                                                                                                                                    |
| `PATCH /api/siteOwner/galleries/:id/publishAt`               | site owner                                        | `{ publishAt }`                                                                                                                                                                                                                    | `200 Gallery`                                                                                                                                                                                                    |
| `POST /api/siteOwner/galleries/:id/request`                  | site owner                                        | `{ requestNote }`                                                                                                                                                                                                                  | `200 Gallery`                                                                                                                                                                                                    |
| `PATCH /api/siteOwner/galleries/:id/request`                 | site owner                                        | `{ requestNote }`                                                                                                                                                                                                                  | `200 Gallery`                                                                                                                                                                                                    |
| `DELETE /api/siteOwner/galleries/:id`                        | site owner                                        | —                                                                                                                                                                                                                                  | `204`                                                                                                                                                                                                            |
| `POST /api/siteOwner/staffProfiles`                          | site owner                                        | `{ websiteId, name, bio?, email?, emailText?, photo?: { src, width, height, altText, crop }, links?: [{ text, url }], status?, publishAt?, portfolio?: [{ src, width, height, altText, caption?, thumbnailCrop?, mobileCrop? }] }` | `201 StaffProfile`                                                                                                                                                                                               |
| `POST /api/siteOwner/staffProfiles/batch`                    | site owner                                        | `{ websiteId, status?, publishAt?, profiles: [{ name, bio?, email?, emailText?, photo?, links?, portfolio? }] }` (each profile as on the single create)                                                                            | `201 StaffProfile[]`                                                                                                                                                                                             |
| `GET /api/siteOwner/staffProfiles/:id`                       | site owner                                        | —                                                                                                                                                                                                                                  | `200 StaffProfile`                                                                                                                                                                                               |
| `PATCH /api/siteOwner/staffProfiles/:id`                     | site owner                                        | `{ name, bio, email, emailText, photo, links, publishAt?, portfolio: [{ id?, src, width, height, altText, caption, thumbnailCrop, mobileCrop }] }`                                                                                 | `200 StaffProfile`                                                                                                                                                                                               |
| `PATCH /api/siteOwner/staffProfiles/:id/status`              | site owner                                        | `{ status }`                                                                                                                                                                                                                       | `200 StaffProfile`                                                                                                                                                                                               |
| `PATCH /api/siteOwner/staffProfiles/:id/publishAt`           | site owner                                        | `{ publishAt }`                                                                                                                                                                                                                    | `200 StaffProfile`                                                                                                                                                                                               |
| `DELETE /api/siteOwner/staffProfiles/:id`                    | site owner                                        | —                                                                                                                                                                                                                                  | `204`                                                                                                                                                                                                            |
| `PATCH /api/siteOwner/staffProfiles/order`                   | site owner                                        | `{ websiteId, ids }`                                                                                                                                                                                                               | `200 StaffProfileSummary[]`                                                                                                                                                                                      |
| `POST /api/siteOwner/faqs`                                   | site owner                                        | `{ websiteId, question, answer, status? }`                                                                                                                                                                                         | `201 Faq`                                                                                                                                                                                                        |
| `POST /api/siteOwner/faqs/batch`                             | site owner                                        | `{ websiteId, status?, faqs: [{ question, answer }] }` (each FAQ as on the single create)                                                                                                                                          | `201 Faq[]`                                                                                                                                                                                                      |
| `GET /api/siteOwner/faqs/:id`                                | site owner                                        | —                                                                                                                                                                                                                                  | `200 Faq`                                                                                                                                                                                                        |
| `PATCH /api/siteOwner/faqs/:id`                              | site owner                                        | `{ question, answer }`                                                                                                                                                                                                             | `200 Faq`                                                                                                                                                                                                        |
| `PATCH /api/siteOwner/faqs/:id/status`                       | site owner                                        | `{ status }`                                                                                                                                                                                                                       | `200 Faq`                                                                                                                                                                                                        |
| `DELETE /api/siteOwner/faqs/:id`                             | site owner                                        | —                                                                                                                                                                                                                                  | `204`                                                                                                                                                                                                            |
| `PATCH /api/siteOwner/faqs/order`                            | site owner                                        | `{ websiteId, ids }`                                                                                                                                                                                                               | `200 FaqSummary[]`                                                                                                                                                                                               |
| `POST /api/siteOwner/abilities`                              | site owner                                        | `{ websiteId, kind, frame? }`                                                                                                                                                                                                      | `201 Ability`                                                                                                                                                                                                    |
| `POST /api/siteOwner/abilities/:id/request`                  | site owner                                        | `{ requestNote }`                                                                                                                                                                                                                  | `200 Ability`                                                                                                                                                                                                    |
| `PATCH /api/siteOwner/abilities/:id/request`                 | site owner                                        | `{ requestNote }`                                                                                                                                                                                                                  | `200 Ability`                                                                                                                                                                                                    |
| `PATCH /api/siteOwner/abilities/:id/turnedOn`                | site owner                                        | `{ turnedOn }`                                                                                                                                                                                                                     | `200 Ability`                                                                                                                                                                                                    |
| `DELETE /api/siteOwner/abilities/:id`                        | site owner                                        | —                                                                                                                                                                                                                                  | `204`                                                                                                                                                                                                            |
| `POST /api/siteOwner/uploads/sign`                           | site owner                                        | `{ websiteId, kind?: 'post' \| 'gallery' \| 'staffProfile', galleryName? }`                                                                                                                                                        | `200 UploadSignature`                                                                                                                                                                                            |
| `GET /api/siteOwner/notifications?limit=&cursor=`            | site owner                                        | —                                                                                                                                                                                                                                  | `200 { data: Notification[], nextCursor }`                                                                                                                                                                       |
| `GET /api/siteOwner/notifications/unreadCount`               | site owner                                        | —                                                                                                                                                                                                                                  | `200 { updates, threads }`                                                                                                                                                                                       |
| `POST /api/siteOwner/notifications/:id/read`                 | site owner                                        | —                                                                                                                                                                                                                                  | `200 Notification`                                                                                                                                                                                               |
| `POST /api/siteOwner/threads`                                | site owner                                        | `{ subject, message }`                                                                                                                                                                                                             | `201 Thread`                                                                                                                                                                                                     |
| `GET /api/siteOwner/threads?limit=&cursor=`                  | site owner                                        | —                                                                                                                                                                                                                                  | `200 { data: ThreadSummary[], nextCursor }`                                                                                                                                                                      |
| `GET /api/siteOwner/threads/:id`                             | site owner                                        | —                                                                                                                                                                                                                                  | `200 Thread`                                                                                                                                                                                                     |
| `POST /api/siteOwner/threads/:id/messages`                   | site owner                                        | `{ message }`                                                                                                                                                                                                                      | `201 Thread`                                                                                                                                                                                                     |
| `POST /api/siteOwner/threads/:id/read`                       | site owner                                        | —                                                                                                                                                                                                                                  | `200 ThreadSummary`                                                                                                                                                                                              |
| `GET /api/siteOwner/deleted?limit=&cursor=`                  | site owner                                        | —                                                                                                                                                                                                                                  | `200 { data: DeletedItem[], nextCursor }`                                                                                                                                                                        |
| `POST /api/siteOwner/deleted`                                | site owner                                        | `{ items: [{ type: 'update' \| 'thread', id }] }`                                                                                                                                                                                  | `200 { data: { deleted: DeletedRef[], failed: FailedRef[] } }`                                                                                                                                                   |
| `POST /api/siteOwner/deleted/restore`                        | site owner                                        | `{ items: [{ type: 'post' \| 'gallery' \| 'staffProfile' \| 'faq' \| 'update' \| 'thread', id }] }`                                                                                                                                | `200 { data: { restored: DeletedRef[], failed: FailedRef[] } }`                                                                                                                                                  |
| `GET /api/public/posts`                                      | client website (`Authorization: Bearer <apiKey>`) | —                                                                                                                                                                                                                                  | `200 PublicPost[]`                                                                                                                                                                                               |
| `GET /api/public/galleries/:slug`                            | client website (`Authorization: Bearer <apiKey>`) | —                                                                                                                                                                                                                                  | `200 PublicGallery`                                                                                                                                                                                              |
| `GET /api/public/staffProfiles`                              | client website (`Authorization: Bearer <apiKey>`) | —                                                                                                                                                                                                                                  | `200 PublicStaffProfileSummary[]`                                                                                                                                                                                |
| `GET /api/public/staffProfiles/:slug`                        | client website (`Authorization: Bearer <apiKey>`) | —                                                                                                                                                                                                                                  | `200 PublicStaffProfile`                                                                                                                                                                                         |
| `GET /api/public/faqs`                                       | client website (`Authorization: Bearer <apiKey>`) | —                                                                                                                                                                                                                                  | `200 PublicFaq[]`                                                                                                                                                                                                |
| `POST /api/public/contact`                                   | client website (`Authorization: Bearer <apiKey>`) | `{ name, email, message?, extras?: [{ label, value }], images?: [{ content }] }`                                                                                                                                                   | `201 { received: true }`                                                                                                                                                                                         |
| `GET /api/health`                                            | anyone                                            | —                                                                                                                                                                                                                                  | `200 { ok: true }`                                                                                                                                                                                               |
| `POST /api/contact`                                          | anyone (no session)                               | `{ name, business, email, startingPoint, goal, contactCode? }`                                                                                                                                                                     | `201 { received: true }`                                                                                                                                                                                         |

Notes:

- `GET /api/admin/accounts` gives each website its posts that aren't deleted, drafts included, newest `createdAt` first, as `AdminPostSummary`: the name and status only, never the post's content (header, sub header, date, body or images). A website with no posts has `posts: []`. It also gives each website its galleries that aren't deleted, drafts included, newest first, as `AdminGallerySummary`: the name, the slug (the Gallery Code the site owner sees too), status, the site owner's request note (where it should go on the site), number of images, and whether every one of its images has a thumbnail crop (`hasThumbnails`) and a mobile crop (`hasMobileCrops`); a flag is `false` when any image lacks that crop, though saves already keep a gallery's crops all or none (Validation rules). Counts and flags only, never images, captions, title or copy, so the administrator can see a gallery was cropped (crops aren't files, so they don't show in Cloudinary). A website with no galleries has `galleries: []`. The other admin routes return the plain `WebsiteSummary`.
- `GET /api/admin/auditEvents` lists one month of audit events, newest first, a page at a time. `month` is `YYYY-MM`, a UTC calendar month, and defaults to the current one. Instead of a month, `from` and `to` (ISO 8601 instants, such as `2026-11-05T05:00:00.000Z`, always sent together) give a time range: events with `from` ≤ `createdAt` < `to`, at most 31 days, and `month` is ignored. The frontend sends the admin's local day this way, local midnight to the next converted to UTC. `limit` is 1–100, default 50. `nextCursor` sits beside `data` in the success body: send it as `cursor`, with the same `month` or `from` and `to`, to get the next page; it is `null` on the last page. `pages` is how many pages of `limit` events the whole month or range fills, the same on every page of it (`0` when it has none), so the frontend can show "Page 2 of 3" while counting the page it is on itself; events written while paging can raise it on a later page. Every query parameter is optional. `AuditEvent`'s `actorEmail`, `targetType`, `targetId`, `metadata` and `ip` are `null` when the row has none; `metadata` holds only ids and short facts (`{ websiteId }`, or a failed login's `{ reason }`). A scheduled publish (`post.published`, `gallery.published` or `staff_profile.published` written by the go-live job) has no actor and `metadata.scheduled` `true`, so the page shows it as scheduled. Read-only: no route edits or deletes an audit event.
- `GET /api/admin/auditEvents/months` lists every UTC month that has at least one audit event, as `YYYY-MM`, newest first, so the page's month controls reach only months with events. An empty log returns `[]`. It is not paginated: there is one item per month, so years of history stay a few dozen strings.
- `credentials` is only present when a **new** website was created. Its presence is what tells the frontend to open the one-time reveal dialog. When an existing website was linked, it is absent.
- On `POST /api/admin/accounts` and `POST /api/admin/accounts/:id/websites` the body must contain **either** `websiteId` **or** both `websiteName` and `websiteUrl` — never both, never neither (400, on `websiteId`: "Select a website or enter a new one." when neither is sent, "Select an existing website or enter a new one, not both." when both are).
- `PATCH /api/siteOwner/posts/:id` is a full submission of the edit form: all fields are sent every time. Send `null` to clear an optional field. `body` is the complete current list, in order. An existing image carries its `image.id`, a new one has none, and any image stored but missing from the body is deleted. Paragraphs carry no id. `websiteId`, `status` and `slug` cannot be changed here. `publishAt` is the one field that may be left out: absent leaves it as it is, `null` clears it.
- A post's `status` is `draft` or `published`: a published post shows on the client website, a draft doesn't (the site owner still sees it). A new post is `published` unless the request says otherwise.
- `publishAt` is a draft's go-live date, or `null`. The site owner picks a date only, never a time: the frontend sends midnight at the start of that day in the browser's time zone, as an ISO 8601 instant with its offset, so the earliest date is tomorrow. When that moment passes, the draft becomes `published` by itself (Scheduled Publish), up to 15 minutes later. The backend stores and checks the instant, so a time could be offered later without a contract change. Only a draft has one: publishing by hand or deleting clears it, so a restored post comes back without one, and removing Photo Galleries clears it on that website's galleries. A post or gallery published on schedule keeps its `createdAt`, so the client website lists it where its creation date puts it; the dashboard suggests setting Post Date to the go-live day. A scheduled gallery still needs its placement to show on the site, and while an ability is turned off its published items stay hidden, scheduled or not. It is kept apart from `postDate`, the date readers see.
- `publishedAt` is when a post or gallery last went live: set when it is created as `published`, when a draft is published by hand or on schedule, and back to `null` when it is set to draft (publishing an item that is already published keeps it). A draft has `null`. Items published before this field existed have their `createdAt`. The dashboard's Live on column shows `publishedAt` for a published item and `publishAt` for a scheduled draft.
- `PublicPost` is `{ id, slug, header, subHeader, postDate, createdAt, updatedAt, body: [{ type: 'paragraph', text } | { type: 'image', image: { src, width, height, altText } }] }` — `postName` is internal and is **never** returned publicly, and neither are image ids. Only published posts, newest `createdAt` first.
- A post's `slug` gives it a readable address on the client website (`/blog/why-dbt-tests-matter`): the website finds the post by its `slug` in `GET /api/public/posts`. It is set once, when the post is created, and never changed: not when the header is edited, the post is published or drafted, deleted or restored, and no route edits it. On create the site owner may enter one (`slug`, the post form's Web address, which shows the header's address as its placeholder while blank and is then sent blank): it is saved in slug form (accents removed, lowercased, every other run of characters one hyphen, ends trimmed; `docs/setup.md` → Post slugs), so `My First Post` is saved as `my-first-post`, and it is refused with `409` "A post with this web address already exists." when another post on the website already has it, deleted posts included. Left out or blank, the backend makes it from the `header` by the same rule, cut to at most 60 characters at a word boundary, and adds `-2`, `-3` when another post on the website already has it. With neither a web address nor a header that has a letter or digit, the post gets 8 random lowercase letters and digits, like a gallery's code.
- `DELETE /api/siteOwner/posts/:id` takes a post off the client website and out of the dashboard: from then on the site owner post routes return `404` "Post not found." for it, `GET /api/siteOwner/websites` leaves it out, and `GET /api/public/posts` never returns it. For 30 days it is listed by `GET /api/siteOwner/posts/deleted` and can be restored (below); after that it is gone for good. A draft is different: it hides a post from the client website while the site owner still sees it and can publish it again.
- `GET /api/siteOwner/posts/deleted` lists the posts the site owner deleted in the last 30 days, on every active website linked to the account, newest `deletedAt` first, a page at a time: `limit` is 1–100, default 50, and `nextCursor` sits beside `data` (send it as `cursor` for the next page; `null` on the last page). `restorableUntil` is the moment the post can no longer be restored, 30 days after `deletedAt`: the frontend shows the days left from it, never from a number of its own. If the post a `cursor` names is restored before the next page is asked for, that page is empty with `nextCursor` `null`, so after a restore the list is fetched again from the start. `POST /api/siteOwner/posts/:id/restore` brings one back until `restorableUntil`, exactly as it was deleted: its body, images and `status` (a published post goes back on the client website). Posts `placement` is left as it is. After `restorableUntil` the post is `404` "Post not found." on both, since the upload cleanup has deleted its images.
- Images are uploaded to 3DWD's Cloudinary account from the post form; nobody types or pastes an image URL. A picked image stays in the browser until Publish. On Publish, when the body has new images, the frontend:
  1. shrinks each new image in the browser: decoded with its own orientation (so a photo the phone saved rotated stays upright), scaled so its long side fits 2500 px, never up, and re-encoded as a jpg at 0.85 quality, except a png with transparency, which stays png to keep it. Every new image is re-encoded, however small, so its metadata, including a phone photo's GPS location, never leaves the browser. If the browser can't decode or encode a file, the file goes up as picked;
  2. requests one `UploadSignature` for the post's website (`POST /api/siteOwner/uploads/sign`);
  3. uploads each new image to `uploadUrl` as `multipart/form-data`: every entry of `fields`, plus the image as `file`. One signature covers every upload in that Publish. It expires after one hour, so it is requested at Publish, never when the form opens;
  4. saves the post with each new image's `src` set to Cloudinary's `secure_url`, and its `width` and `height` from Cloudinary's response.

  If any upload fails, the post is not saved. Before shrinking, the frontend checks that each file as picked is jpg, png or webp and at most 10 MB; Cloudinary also refuses any other format. Cloudinary still scales a larger image down to fit 2500 × 2500 as it stores it (the signed transformation, a safety net for a file that went up as picked), so the `width` and `height` it returns are the stored size.

- A gallery is a section of a client website showing a series of images. A website can have many galleries, each with 1 to 30 images in the order the site owner arranged them. Its images are uploaded exactly as a post's are (the steps above, with the gallery form's Submit in place of Publish), into the same website folder.
- A gallery's `slug` is how the client website asks for it: `GET /api/public/galleries/:slug`. The backend generates it when the gallery is created, 8 random lowercase letters and digits (`k3x9p2qa`), unique within the website, and never changes it, so renaming a gallery never breaks the website. It is not made from `galleryName`; galleries made before keep the name-based slugs they have. The dashboard shows it as the Gallery Code, so the site owner can say which gallery goes where.
- `galleryName` is internal and is **never** returned publicly, and neither are image ids. A gallery's `status` is `draft` or `published`, like a post's, and a new gallery is `published` unless the request says otherwise.
- `PATCH /api/siteOwner/galleries/:id` is a full submission of the edit form, like a post edit: `images` is the complete current list, in order; an existing image carries its `id`, a new one has none, and any stored image missing from the list is deleted. `websiteId`, `status` and `slug` cannot be changed here.
- `DELETE /api/siteOwner/galleries/:id` works like deleting a post: every site owner gallery route then returns `404` "Gallery not found." for it, `GET /api/siteOwner/websites` leaves it out, and the public route never returns it. For 30 days it is in Recently Deleted, and restoring it (`POST /api/siteOwner/deleted/restore`) brings it back as it was deleted: its images, crops, `status` and `placement` (a published, placed gallery goes back on the client website). If another gallery on the website has taken its name since, that item fails with "A gallery with this name already exists." and the gallery stays deleted until that one is renamed. A gallery deleted by removing Photo Galleries isn't listed or restorable on its own ("Gallery not found."): adding Photo Galleries back within 30 days brings those galleries back (Abilities).
- A **staff profile** is one staff member of a client website: the team page lists the published ones in the site owner's order, and each has its own page. Only `name` is required; a profile may have any of the others, or none: `bio`, `email` (shown publicly, as a `mailto:` link), a main `photo`, up to 4 `links` (`{ text, url }`: social profiles, a booking page, a personal website) and a `portfolio` of up to 20 images shaped like gallery images. A website must add Staff Profiles before creating one (`403` "Add Staff Profiles to this website first."), and holds at most 15 that aren't deleted (`409` "A website can have at most 15 staff profiles.", on create and restore), so the public team list is one whole list, not paged.
  - `emailText` is the email link's own words ("Email me", "My email"), as a paragraph link's text is. Left blank it is stored and returned as `null`, and client websites show "Contact me": `PublicStaffProfile.emailText` is already resolved, the stored words, or "Contact me" when they are `null`, and `null` when the profile has no email. It is kept only with an `email`: without one it is saved as `null`, never refused. The team list carries no email, so it has no `emailText`.
  - The main `photo` is uploaded like a gallery image, with a required `crop` to the website's frame: `square` (1:1) or `portrait` (4:5), chosen when Staff Profiles is added (`Ability.frame`) and never changed, so every photo on a team page is the same shape. The crop's width ÷ height must be within 1% of the frame's, the same allowance gallery crops have.
  - Its `slug` is made from the name once, when the profile is created, by the post slug rule (`Jess Rivera` → `jess-rivera`, `-2`, `-3` when another profile on the website has it, deleted ones included; a name with no letter or digit gets 8 random characters), and never changes, even when the name is edited.
  - `status` and `publishAt` are as on a gallery: a new profile is `published` unless the request says otherwise, and a draft may get a go-live date (Scheduled Publish).
  - **Create Staff Profiles** (`POST /api/siteOwner/staffProfiles/batch`) saves the first members of a staff in one request: `profiles` is 1 to 5 profiles, each shaped and validated exactly as on the single create, with one `status` and `publishAt` for them all. It is all or nothing: any failure saves none of them. Field messages are keyed by each profile's place in the list (`profiles.2.links.0.url`, `profiles.0.photo.crop`). The website's existing profiles plus the batch must be at most 15. They are saved in list order after any existing profiles, each slug drawn in turn, so two `Jess Rivera` become `jess-rivera` and `jess-rivera-2`. The answer is `201 StaffProfile[]` in that order, and the website is revalidated once, `{ ability: 'staffProfiles' }`. More members, up to the website's 15, are added one at a time with `POST /api/siteOwner/staffProfiles`. Five full profiles stay well under the 256 KB request limit. The backend doesn't refuse a batch on a website that already has profiles; the dashboard offers Create Staff Profiles only while it has none.
  - **Deleting every profile** leaves the Staff Profiles ability as it was: its frame, placement and status stay, so the next profiles go straight back onto the placed team page.
  - **Order:** a new profile goes last, and a draft keeps its place, so it appears where the owner put it when it goes live. `PATCH /api/siteOwner/staffProfiles/order` sets the whole order: `ids` must be every one of the website's profiles that isn't deleted, each once, first to last (`400` "Invalid order." otherwise). A restored profile comes back last.
  - `PATCH /api/siteOwner/staffProfiles/:id` is a full submission of the edit form: `links` is the whole list (it replaces the stored one), and `portfolio` is the complete list in order, an existing image with its `id` and any stored image missing from the list deleted, as a gallery's `images`. Send `null` to clear `bio`, `email`, `emailText` or `photo`. `websiteId`, `status`, `slug` and the order can't be changed here; `publishAt` may be left out.
  - `DELETE /api/siteOwner/staffProfiles/:id` works like deleting a gallery: the profile leaves the client website with its photo and portfolio together, and for 30 days restoring it from Recently Deleted brings it all back with its `status`. A profile deleted by removing Staff Profiles comes back by adding Staff Profiles again within 30 days, not on its own.
  - `GET /api/public/staffProfiles` is the team page: the website's published profiles in the site owner's order, each with its name, slug, photo and links, and no portfolio, so the page stays light. `GET /api/public/staffProfiles/:slug` is one profile with everything. Both show profiles only while Staff Profiles is `live`, turned on and not removed (the list is `[]`, one profile `404` "Staff profile not found." otherwise). `PublicPhoto` is the photo cropped to its frame, with the crop's own `width` and `height`; portfolio images are shaped like `PublicGallery`'s. Image ids are never returned.
- An **FAQ** is one question and its answer on a client website's FAQ section, which lists the published ones in the site owner's order. Both are required: the `question` is plain text, with no formatting (each client website styles it), and the `answer` holds paragraph formatting, bullets included (Paragraph formatting), returned as stored for the client website to render. A website must add FAQs before creating one (`403` "Add FAQs to this website first."), and holds at most 25 that aren't deleted (`409` "A website can have at most 25 FAQs.", on create and restore), so the public list is one whole list, not paged. An FAQ has no images, no slug and no go-live date.
  - `status` is `draft` or `published`, and a new FAQ is `published` unless the request says otherwise; `publishedAt` records when it last went live, as a post's does.
  - **Create FAQs** (`POST /api/siteOwner/faqs/batch`) saves a website's whole FAQ section in one request, as Create Staff Profiles does a staff: `faqs` is 1 to 25 FAQs, each shaped and validated exactly as on the single create, with one `status` for them all. It is all or nothing: any failure saves none of them. Field messages are keyed by each FAQ's place in the list (`faqs.2.answer`). The website's existing FAQs plus the batch must be at most 25. They are saved in list order after any existing FAQs; the answer is `201 Faq[]` in that order, and the website is revalidated once, `{ ability: 'faqs' }`. Further FAQs are added one at a time with `POST /api/siteOwner/faqs`. The backend doesn't refuse a batch on a website that already has FAQs. The dashboard sends the FAQs request form straight after a batch, while `placement` is `null`.
  - **Order:** as staff profiles': a new FAQ goes last, a draft keeps its place, `PATCH /api/siteOwner/faqs/order` sets the whole order with every one of the website's FAQs that isn't deleted, each once (`400` "Invalid order." otherwise), and a restored FAQ comes back last.
  - `PATCH /api/siteOwner/faqs/:id` sends the whole form, `question` and `answer`; `websiteId`, `status` and the order can't be changed here.
  - `DELETE /api/siteOwner/faqs/:id` works like deleting a staff profile: for 30 days restoring it from Recently Deleted brings it back with its `status`, and one deleted by removing FAQs comes back by adding FAQs again within 30 days. Deleting every FAQ leaves the FAQs ability as it was.
  - `GET /api/public/faqs` is the FAQ section: the website's published FAQs in the site owner's order, only while FAQs is `live`, turned on and not removed (`[]` otherwise).
- **Recently Deleted** is one list per role of everything that viewer deleted in the last 30 days and can restore: `GET /api/siteOwner/deleted` gives the site owner's posts, galleries, staff profiles, FAQs, updates and threads; `GET /api/admin/deleted` gives the admin's updates and threads. Newest `deletedAt` first across every type, a page at a time like the deleted posts list (`limit` 1–100, default 50, `nextCursor` beside `data`; after a restore the list is fetched again from the start). A `DeletedItem`'s `name` is the post name, gallery name, staff profile name, FAQ question, update title or thread subject; `websiteId` and `websiteName` name a post's, gallery's, staff profile's or FAQ's website and are `null` for mail. An item is named by its `type` and `id` (an update's `id` is its notification's). `restorableUntil` is `deletedAt` plus 30 days; after it the item leaves the list and can't be restored. Nothing is ever hard-deleted: the rows stay, as a deleted post's do. Abilities are not in it: turning one off is undone by turning it on, and removing one stays behind its confirmation. `GET /api/siteOwner/posts/deleted`, `DeletedPostSummary` and `POST /api/siteOwner/posts/:id/restore` remain until the frontend has moved to this list and the bulk routes, then are removed.
- **Bulk delete and restore.** The mailboxes and Recently Deleted act on the items the viewer ticks, one request for all of them, `{ items: [{ type, id }] }` with 1 to 100 items (an item sent twice is handled once):
  - `POST /api/siteOwner/deleted` and `POST /api/admin/deleted` move updates and threads from the viewer's own mailbox to Recently Deleted, in one transaction. For the admin an `update` is one they sent, hidden from their mailbox only; site owners keep it (withdrawing is separate).
  - `POST /api/siteOwner/deleted/restore` restores any type in the site owner's Recently Deleted; `POST /api/admin/deleted/restore` restores the admin's updates and threads. Each item is restored on its own, exactly as it was deleted (a post with its body, images and `status`, a gallery, staff profile or FAQ as above, mail with its read state), so one that fails doesn't stop the rest. A restored post, gallery, staff profile or FAQ revalidates its website after commit, once per website in a request.
  - Both answer `200` with what was done and `failed`, each failure with the message for it: "Update not found." or "Thread not found." (not in the mailbox, or not in Recently Deleted), "Post not found.", "Gallery not found.", "Staff profile not found." or "FAQ not found.", "A gallery with this name already exists.", "A website can have at most 15 staff profiles." or "A website can have at most 25 FAQs.". A request where every item failed is still `200`. The frontend fetches its lists again from the start afterwards. Deleting isn't confirmed for one item, and is for 2 or more: "Delete {n} messages? You can restore them for 30 days."
- An ability is something the Client Portal lets a site owner update on their website themselves: `posts`, `galleries` (Photo Galleries), `staffProfiles` (Staff Profiles) or `faqs` (FAQs). It belongs to a website. `abilities` on a website lists the ones it has, oldest first; a kind it doesn't have isn't listed, and the dashboard offers "+ Add" for it. Every website has `posts` from the moment it is created, and it can't be removed. A website must add `galleries` before creating a gallery, `staffProfiles` before creating a staff profile, and `faqs` before creating an FAQ (`403` otherwise). Adding `staffProfiles` needs its `frame`, `square` or `portrait`: the shape every main photo is cropped to. The dashboard asks it first: "If you use a main photo for each staff member (a profile photo), which shape: square or portrait?" It is set on the first add and kept by every later add; other kinds ignore it.
- An ability's `status` says whether its code is wired into the client website: `added` → `live`. The site owner adds it, and the administrator sets it `live` once its component is in the site. Where its content goes is a separate thing, `placement`: `requested` once the site owner says where on their site it should appear, then `live` once the administrator has placed and styled it and the site owner approved the mock-up. A status never goes back to `added`, and nothing a site owner does to a post or gallery changes it. Where it goes is asked in a required message:
  - **Posts, Staff Profiles and FAQs:** one placement each, on the ability, since all of them go in one place on the site. Below, posts; Staff Profiles and FAQs work the same way, with the form sent after the website's first profile (whichever create route made it) or first FAQ.
  - **Posts:** one placement, on the posts ability. The request form (`POST /api/siteOwner/abilities/:id/request`) is sent once, after the website's first post. Deleting posts, every one included, never changes the placement and never asks for the form again: a `requested` or `live` placement stays as it is, and the site owner changes it only through the edit form (`PATCH`). The administrator sets posts live with one switch (`PATCH /api/admin/abilities/:id/status`), which sets both their `placement` and, if still `added`, the ability's `status`.
  - **Photo Galleries:** a placement per gallery. Each gallery's own request message (`POST /api/siteOwner/galleries/:id/request`) is sent once, after that gallery is created, since two galleries usually go in different places. A gallery whose `requestedAt` is `null` still needs its message. The administrator sets the ability live on its own, with no request, once the gallery component is wired, and then each gallery live (`PATCH /api/admin/galleries/:id/placement`), which needs the ability live first. Deleting a gallery changes nothing on the ability.
  - **Changing where it goes:** a message already sent can be edited, live or not, with the same route as a `PATCH` (`PATCH /api/siteOwner/abilities/:id/request` for posts, staff profiles or FAQs, `PATCH /api/siteOwner/galleries/:id/request` for a gallery). The edit replaces the note and puts that `placement` back to `requested` until the administrator moves the content and sets it `live` again. The ability's `status` stays as it is.
  - Sending or editing a message also emails the administrator; the response never waits for it (`docs/endpoints.md` → Request Emails).
- `turnedOn` is the site owner's switch, changeable only once `live`: while it is `false`, `GET /api/public/posts` returns `[]` for posts, `GET /api/public/galleries/:slug` returns `404` for galleries, `GET /api/public/staffProfiles` returns `[]` (one profile `404`) for staff profiles, and `GET /api/public/faqs` returns `[]` for FAQs. The site owner can still create and edit while it is off. An ability's pill reads "off" while it is `live` and `turnedOn` is `false`, else its status; posts and each gallery also show their `placement` ("requested" or "live") once their message is sent.
- `DELETE /api/siteOwner/abilities/:id` removes Photo Galleries, Staff Profiles or FAQs from the website: its galleries, profiles or FAQs are deleted with it, and the upload cleanup deletes their images 30 days later. Adding it again (`POST /api/siteOwner/abilities`) keeps the ability's status, switch, placement and frame, since removing it doesn't unwire its code; within those 30 days it also brings those galleries back, each with its own placement (or those profiles or FAQs, in their order), and after 30 days they stay deleted. A removed ability isn't listed and is `404` "Ability not found." on every ability route.
- Crops: each gallery image may have a `thumbnailCrop` (a square) and a `mobileCrop` (at least as tall as it is wide), the part of the image the site owner chose for a thumbnail and for phones. A crop is in the stored image's pixels, the `width` and `height` Cloudinary returned, so a crop picked on a larger file in the browser is scaled to the stored size before it is sent. Send `null` (or leave it out on create) for no crop. A gallery's crops are consistent: every image has a thumbnail crop or none does, every image has a mobile crop or none does, and every mobile crop has the same shape (Validation rules). `PublicGallery` returns each crop as a ready `CroppedImage`, a Cloudinary URL that cuts that rectangle from the stored image, with the crop's own `width` and `height` for `<Image>`. Cloudinary makes every crop when the gallery is saved, before the client website is revalidated, so its first visitor doesn't wait for them (`docs/setup.md` → Gallery crops); it is `null` when there is no crop, and the client website then shows the full image.
- **Updates and threads** (the Inbox). The admin reaches site owners two ways, and they differ in whether a reply is possible:
  - An **update** (`Notification`) is one way: nobody replies to it. `kind` `general` is the admin's site-wide update (`POST /api/admin/notifications`), sent to every account that is an active site owner at that moment; an account created later never receives it. `kind` `automatic` is written by the backend when the administrator sets an ability live (`PATCH /api/admin/abilities/:id/status`) or a gallery live (`PATCH /api/admin/galleries/:id/placement`), to the active site owners linked to that website, in the same transaction as the change (none is written when the website has no active site owner). The wording: Photo Galleries "Your Photo Galleries are now live!" / "Photo Galleries are now part of [Website Name]. Add a gallery from your dashboard and send its request message to say where it goes."; posts "Your posts are now live!" / "Your posts now show on [Website Name]."; Staff Profiles "Your Staff Profiles are now live!" / "Your staff profiles now show on [Website Name]. Add, edit and order your team from your dashboard."; FAQs "Your FAQs are now live!" / "Your FAQs now show on [Website Name]. Add, edit and order them from your dashboard."; a gallery "Your gallery is on your website" / ""[Gallery Name]" is now live on [Website Name]." An update's `body` uses paragraph formatting (Paragraph formatting below).
  - A **thread** is a conversation between one site owner and the admin, which either side starts and both reply to: a site owner's suggestion or question (`POST /api/siteOwner/threads`), or the admin's message to one site owner (`POST /api/admin/threads`). Messages use paragraph formatting. A thread holds at most 100 messages; past that, a new thread is started.
- A site owner's updates are listed newest first, a page at a time, each with its own `readAt` (`null` until `POST /api/siteOwner/notifications/:id/read`, which keeps the first `readAt` when sent again). `GET /api/siteOwner/notifications/unreadCount` gives `updates` (unread updates) and `threads` (threads with a message they haven't read), so the navbar badge shows their sum. The admin's badge is `GET /api/admin/threads/unreadCount` (`threads` only: the admin receives no updates).
- The administrator can edit an update's `title` and `body` (`PATCH`), which keeps its recipients and their `readAt`, or withdraw it (`DELETE`), which removes it from every inbox, and every Recently Deleted, for good: every route then answers `404` "Update not found." for it.
- **Deleting mail is per viewer.** Either side deletes an update or a thread from its own mailbox only; the other side keeps its copy. Mail is deleted with the bulk delete below: the admin's own sent update is hidden from the admin only, with its read tally (site owners keep it; withdrawing is separate). A deleted item leaves that viewer's list and unread count, and every mailbox route of theirs answers `404` for it; restoring it from Recently Deleted brings it back with its read state for 30 days.
- **A reply brings a thread back:** when the other side writes in a thread you deleted, it returns to your mailbox, unread, and leaves your Recently Deleted, even after 30 days. A deleted thread never hides a new message.
- Mail nobody deleted never expires. `AdminNotification` gives counts only, `recipientCount` (how many it was sent to) and `readCount` (how many opened it), never who: the admin doesn't see which site owner read an update.
- A thread's `unread` is from the viewer's side: true while the other side has written a message since that side last marked it read (`POST .../threads/:id/read`). Writing a message, or starting the thread, never makes it unread for its author. Threads are listed newest activity (`lastMessageAt`) first, a page at a time; a thread that gets a message while paging moves to the top, so the list is fetched again from the start after a reply. A site owner sees only their own threads (another's is `404` "Thread not found."); the admin sees every site owner's, with `account` naming the site owner. A message's `from` says which side wrote it and `authorName` who.
- **Contact form** (`POST /api/contact`): the landing page's inquiry form. It is public: no session is read, no role is checked, and it never answers `401` (the frontend's `apiFetch` turns a 401 into a sign-in redirect). Like every `POST`, it needs `X-CSRF-Protection: 1`. In production it is called cross-origin, from `https://3dwebdev.com` to `https://api.3dwebdev.com`, which `CORS_ORIGIN` already allows. The inquiry is saved first, then emailed (Inquiry Emails), so a failed email loses nothing.
  - `startingPoint` is a key, not the sentence the form shows, so the form's copy can change without a contract change: `has_website` ("I have a website, but it isn't bringing in work"), `unfinished_website` ("I started a website, but didn't finish it") or `no_website` ("I don't have a website yet"). The frontend maps each key to its sentence.
  - `contactCode` is a honeypot: the frontend renders it hidden from people (visually hidden, `tabIndex={-1}`, `autoComplete="off"`, `aria-hidden`), so only a bot fills it. It is named so browser autofill has no category for it. When it is not blank, the answer is the same `201 { received: true }`, and nothing is validated, saved or sent, so a bot can't tell it was caught.
- **A website's contact form** (`POST /api/public/contact`): a client website's own contact form, sent through the CMS in place of a per-client email service. It is not an ability: it is wired into the website at onboarding, and the Client Portal shows nothing of it. The website's **server** calls it with its API key, like the other public routes, plus `X-CSRF-Protection: 1` as every `POST` needs; the browser never does, so the key never reaches it. The message is saved, then emailed to the website's active site owners, Reply-To the visitor (Website Inquiry Emails); the visitor gets no email, and the website shows its own thank-you.
  - Each client's form is its own. `name` and `email` are always sent (the email is the reply address). A form may add a `message`, its own questions as `extras` (`[{ label, value }]`, shown in the email as `Label: value` in the order sent; an extra whose `value` is blank is dropped) and up to 3 photos as `images`.
  - A photo's `content` is the image file in base64, without a `data:` prefix. The website's form shrinks each photo in the browser before sending, its long side to at most 1600 px and re-encoded as a jpg at 0.8 quality, which also strips its metadata (a phone photo's location), so 3 photos fit under the 4.5 MB a Vercel function accepts. The backend checks each one by its bytes (a jpg, png or webp, never by a name or a declared type) and its size (at most 1 MB), names it `photo-1.jpg` and so on itself, attaches it to the email and never stores it: the saved message records only how many there were.
  - Its body may be up to 5 MB; every other route keeps 256 KB. It is rate limited per website, since every visitor reaches it through the website's server (Middleware Stack). The website's form must have its own honeypot, checked in its server before it calls the route: the backend has none for this route.

### Error messages the frontend displays

| Situation                                                                                                                                        | Code | `error.message`                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ----------------------------------------------------------------------------------------------------------------- |
| Login: no account, inactive account, unverified or invalid Google token                                                                          | 401  | You are not authorized to log in.                                                                                 |
| Any session route with no / expired / invalid cookie                                                                                             | 401  | Your session expired, please sign in again.                                                                       |
| Wrong role                                                                                                                                       | 403  | You do not have access to this page.                                                                              |
| Missing CSRF header                                                                                                                              | 403  | Request blocked.                                                                                                  |
| Validation failed                                                                                                                                | 400  | Please fix the highlighted fields. (+ `fields`)                                                                   |
| Create account: email already exists                                                                                                             | 409  | An account with this email already exists.                                                                        |
| New website: URL already exists                                                                                                                  | 409  | A website with this URL already exists. Select it from the dropdown.                                              |
| New website: URL belongs to an inactive website                                                                                                  | 409  | A website with this URL already exists but is inactive. It's named [Website Name]. Reactivate and then try again. |
| Gallery create, edit or restore: another gallery on this website (not deleted) has that name, in any case                                        | 409  | A gallery with this name already exists.                                                                          |
| Post create: another post on this website, deleted ones included, has the web address entered                                                    | 409  | A post with this web address already exists.                                                                      |
| Create a gallery on a website without the Photo Galleries ability                                                                                | 403  | Add Photo Galleries to this website first.                                                                        |
| Create or edit a staff profile on a website without the Staff Profiles ability                                                                   | 403  | Add Staff Profiles to this website first.                                                                         |
| Create one or many staff profiles, or restore one, past 15 on the website                                                                        | 409  | A website can have at most 15 staff profiles.                                                                     |
| Order staff profiles with a list that isn't every one of the website's profiles, each once                                                       | 400  | Invalid order.                                                                                                    |
| Create an FAQ on a website without the FAQs ability                                                                                              | 403  | Add FAQs to this website first.                                                                                   |
| Create or restore an FAQ past 25 on the website                                                                                                  | 409  | A website can have at most 25 FAQs.                                                                               |
| Order FAQs with a list that isn't every one of the website's FAQs, each once                                                                     | 400  | Invalid order.                                                                                                    |
| Add an ability the website already has (posts always)                                                                                            | 409  | This ability has already been added.                                                                              |
| Posts, Staff Profiles or FAQs request form: already requested or live                                                                            | 409  | This ability has already been requested.                                                                          |
| Request form for a Photo Galleries ability, sent or edited                                                                                       | 409  | Photo Galleries are requested one gallery at a time.                                                              |
| A gallery's request message sent twice                                                                                                           | 409  | This gallery has already been requested.                                                                          |
| Edit a gallery's request message before it is sent                                                                                               | 409  | This gallery hasn't been requested yet.                                                                           |
| Edit the posts, Staff Profiles or FAQs request form before it is sent                                                                            | 409  | This ability hasn't been requested yet.                                                                           |
| Turn on or off an ability that isn't live                                                                                                        | 409  | This ability can be turned on or off once it is live.                                                             |
| Remove posts                                                                                                                                     | 409  | Posts can't be removed.                                                                                           |
| Admin: set posts, Staff Profiles or FAQs live before their request form is sent                                                                  | 409  | This ability hasn't been requested yet.                                                                           |
| Admin: set live Photo Galleries already live, or posts, Staff Profiles or FAQs already placed live                                               | 409  | This ability is already live.                                                                                     |
| Admin: set a gallery live before Photo Galleries is live                                                                                         | 409  | Set Photo Galleries live first.                                                                                   |
| Admin: set a gallery live before its request message is sent                                                                                     | 409  | This gallery hasn't been requested yet.                                                                           |
| Admin: set a gallery live that is already live                                                                                                   | 409  | This gallery is already live.                                                                                     |
| Reply to a thread that already has 100 messages                                                                                                  | 409  | This thread is full. Start a new thread.                                                                          |
| Update withdrawn, not found, not sent to this site owner, or deleted from this viewer's mailbox                                                  | 404  | Update not found.                                                                                                 |
| Thread not found, another site owner's, or deleted from this viewer's mailbox                                                                    | 404  | Thread not found.                                                                                                 |
| Link: account already linked to that website                                                                                                     | 409  | This account is already linked to [Website Name].                                                                 |
| Website / account / post / gallery / ability not found or not yours                                                                              | 404  | [Website / Account / Post / Gallery / Ability] not found.                                                         |
| Public: no published gallery with that slug on this website                                                                                      | 404  | Gallery not found.                                                                                                |
| Staff profile not found or not yours; public: no published profile with that slug, or Staff Profiles not live and on                             | 404  | Staff profile not found.                                                                                          |
| FAQ not found, not yours or deleted                                                                                                              | 404  | FAQ not found.                                                                                                    |
| Create / edit: an image id that isn't on this post, gallery or staff profile's portfolio, or an image `src` outside this website's upload folder | 400  | Invalid image.                                                                                                    |
| Public: missing / unknown key, or inactive website                                                                                               | 401  | Invalid API key.                                                                                                  |
| Request body over its limit (256 KB, or 5 MB for a website's contact form)                                                                       | 413  | Request body is too large.                                                                                        |
| Over a rate limit: login, the public API, upload signing, thread messages or a contact form                                                      | 429  | Too many requests. Please try again later.                                                                        |

### Validation rules (identical on frontend and backend)

- Every text field is trimmed first; a field that is blank after trimming counts as empty.
- A text field's messages, on its own `fields` key, name the field in words (`postName` is "Post name", `subHeader` is "Sub header"): "[Label] is required." when a required one is missing or blank, and "[Label] must be [max] characters or fewer." over its limit, such as "Title is required." or "Body must be 10000 characters or fewer.".
- `name` (account): required, max 100.
- `email`: required, valid email format ("Enter a valid email address."), stored lowercase.
- `websiteName`: required, max 100.
- `websiteUrl`, image `src`: valid URL starting with `https://` ("Must be a valid URL starting with https://", with no full stop). Website URLs are normalized by the backend (lowercase host, no trailing slash) before the uniqueness check and before saving. The uniqueness check treats `www.example.com` and `example.com` as the same website; the URL is stored as entered (it is also the revalidation target).
- Image `src` must also be a Cloudinary `secure_url` in the item's website's upload folder or a folder below it: `https://res.cloudinary.com/<cloud name>/image/upload/v<version>/<folder>/[<subfolders>/]<file name>`, where `<folder>` is the website's folder (`<CLOUDINARY_FOLDER>/<media_folder>`). Any subfolder of it is accepted, not only the one for the item's kind, since images uploaded before subfolders sit at its top; another website's folder, or one that only starts with its name (`steviethedog-2`), never is. Checked on create and edit, for every image, new and existing. A `src` outside the folder is `400` "Invalid image." without `fields`, since the site owner can't fix it in the form.
- `postName`: required, max 100. `header`: optional, max 150. `subHeader`: optional, max 200.
- `slug` (create only; the form's Web address): optional, max 60 as typed, saved in slug form (Post slugs in API Contract → Notes), and it must keep at least one letter or digit ("Web address needs at least one letter or digit."). Unique on the website, deleted posts included (`409` "A post with this web address already exists.").
- `postDate`: optional, valid date `YYYY-MM-DD` ("Enter a valid date (YYYY-MM-DD).").
- `body`: a list of elements ("Body must be a list."), each with `type` `paragraph` or `image` ("Element type must be paragraph or image."). At least 1 paragraph, max 5 paragraphs and max 5 images per post, with the message on `body` ("Add at least one paragraph.", "A post can have at most 5 paragraphs.", "A post can have at most 5 images."). Paragraph `text`: required, max 10000 (trimmed at the ends; line breaks inside are kept). Image element: `image` required ("Image is required."), with `src`, `width`, `height`, `altText` all required; `width`/`height` whole numbers 1–10000; `altText` max 200.
- Paragraph links: every `[text](url)` in a paragraph's `text` (see Paragraph formatting) must have link text (max 100, after trimming) and a valid URL starting with `https://`. A failing link reports on that paragraph's `body.N.text`, with the message for the first failing link in the text (a link's text is checked before its URL).
- `status` (create / status): `draft` or `published` ("Status must be draft or published."). Optional on create; the status route needs it.
- `publishAt` (a post's, gallery's or staff profile's, create / edit / Set Publish Date): optional on create and edit, required on Set Publish Date, an ISO 8601 instant with an offset ("Enter a valid date and time."), or `null` / blank to clear it. Only on a draft ("Only a draft can have a go-live date."): on create the body's `status` decides, which is `published` when left out; on edit and Set Publish Date the stored status does. It must be in the future ("Pick a go-live date after today.", since today's midnight has passed), except on edit and Set Publish Date when it is the go-live date already stored, so a form resent between two runs of the job doesn't fail. When more than one fails, the message is the first of these. On create the go-live check runs once every other field passes.
- `galleryName`: required, max 100, and unique among the website's galleries that aren't deleted, ignoring case (`409` "A gallery with this name already exists.", on create and edit; a gallery may keep its own name). The frontend checks it first, against the website's `galleries` summaries, and doesn't let the site owner submit a name that's taken; the 409 is the backend's fallback. `title`: optional, max 150. `copy`: optional, max 2000 (line breaks kept, plain text with no formatting markup).
- Gallery `images`: a list ("Images must be a list."), at least 1 ("Add at least one image."), at most 30 ("A gallery can have at most 30 images."), on `images`. Each image is required ("Image is required."), with `src`, `width`, `height`, `altText` as for a post image (the same upload folder rule); `caption` optional, max 300.
- Crops: `x` and `y` whole numbers from 0, `width` and `height` whole numbers from 1, and the rectangle inside the image (`x + width` at most the image's `width`, `y + height` at most its `height`). A `thumbnailCrop` must also be square ("Thumbnail crop must be a square inside the image."); a `mobileCrop` must be at least as tall as it is wide ("Mobile crop must be inside the image and at least as tall as it is wide."). The message is on `images.N.thumbnailCrop` or `images.N.mobileCrop` (on one of its numbers, such as `images.N.thumbnailCrop.x`, when that number isn't a whole number in range).
- Crops across a gallery, checked once every image passes its own rules, with the message on `images`: if any image has a `thumbnailCrop`, every image must ("Add a thumbnail crop to every image, or remove them all."); if any image has a `mobileCrop`, every image must ("Add a mobile crop to every image, or remove them all."); and every `mobileCrop`'s width ÷ height must be within 1% of the first one's in list order, which allows for whole-pixel rounding such as 750 × 938 for 4:5 ("Every mobile crop must be the same shape."). When more than one fails, the message is the first of these three.
- Create Staff Profiles: `profiles` a list ("Add at least one staff member." when missing, not a list or empty) of at most 5 ("Add up to 5 staff members here. You can add more once the staff is saved."), both on `profiles`; each profile as below, its messages on `profiles.N.<field>`. `status` and `publishAt` as a gallery's, once for the whole list.
- Staff profiles: `name` required, max 100. `bio` optional, max 2000 (line breaks kept, plain text with no formatting markup). `email` optional, a valid email ("Enter a valid email address."), stored lowercase. `emailText` optional, max 100 ("Email text must be 100 characters or fewer."), plain text, saved as `null` without an `email`. `links` optional, a list ("Links must be a list.") of at most 4 ("A profile can have at most 4 links.", on `links`), each an object ("Link is required.", on `links.N`) with `text` required, max 100 ("Link text is required.") and `url` a valid URL starting with `https://` ("Link URL is required." when missing). `photo` optional (`null` for none): an object ("Photo must be an image." otherwise), an image as for a post (`src` in the upload folder, `width`, `height`, `altText`) with a required `crop` inside it and the frame's shape ("Crop the photo to its frame, inside the photo.", on `photo.crop`). `portfolio` optional, a list ("Portfolio must be a list.") of at most 20 ("A portfolio can have at most 20 images.", on `portfolio`), each image and its crops as a gallery image's, and the crops across the portfolio as across a gallery, on `portfolio`. `status` and `publishAt` as a gallery's. The order route's `ids`: a list of ids ("Invalid order." otherwise, as the whole order is).
- FAQs: `question` required, max 300 (plain text, no formatting markup). `answer` required, max 5000 (line breaks kept), with the paragraph link rules on `answer`. `status` as a post's. Order: `ids` a list of ids ("Invalid order.").
- Create FAQs: `faqs` a list ("Add at least one FAQ." when missing, not a list or empty) of at most 25 ("A website can have at most 25 FAQs."), both on `faqs`; each FAQ as above, its messages on `faqs.N.<field>`. `status` once for the whole list.
- Gallery `status` (create / status): `draft` or `published` ("Status must be draft or published."). Optional on create; the status route needs it.
- Abilities: `kind` is `posts`, `galleries`, `staffProfiles` or `faqs` ("Choose posts, galleries, staff profiles or FAQs."). `frame`, for `staffProfiles` only, is `square` or `portrait` ("Choose a frame: square or portrait."). `requestNote` (an ability's or a gallery's): required, max 1000 (line breaks kept). `turnedOn`: a boolean ("Turned on must be true or false."). The admin's `status`: `live` ("Status must be live."). The admin's gallery `placement`: `live` ("Placement must be live.").
- Updates: `title` required, max 120; `body` required, max 10000 (line breaks kept), with the paragraph link rules on `body`.
- Threads: `subject` required, max 120; `message` required, max 5000 (line breaks kept), with the paragraph link rules on `message`. The admin's new thread also needs `accountId` ("Choose an account."), an active site owner (`404` "Account not found." otherwise).
- Deleted posts, Recently Deleted, updates and threads queries: `limit` and `cursor` as in the audit events query below.
- Sign an Upload: `kind` optional, `post`, `gallery` or `staffProfile` ("Choose post, gallery or staff profile."). `galleryName` required with `gallery` ("Gallery name is required."), max 100 ("Gallery name must be 100 characters or fewer."), and ignored with any other kind.
- Bulk delete and restore: `items` a list of 1 to 100 (on `items`: "Choose at least one item." when missing, empty or not a list, "Choose at most 100 items." over 100). Each item's `type` is `update` or `thread` for a delete and the admin's restore ("Type must be update or thread."), and `post`, `gallery`, `staffProfile`, `faq`, `update` or `thread` for the site owner's restore ("Type must be post, gallery, staff profile, FAQ, update or thread."), on `items.N.type`; its `id` a UUID ("Invalid id.", on `items.N.id`).
- Contact form: `name` required, max 100. `business` required, max 100 ("Business name is required.", "Business name must be 100 characters or fewer."). `email` as above. `startingPoint` one of `has_website`, `unfinished_website`, `no_website` ("Choose where you're starting from."). `goal` required, max 2000, line breaks kept, plain text with no formatting markup ("Tell me what you want your site to do." when missing or blank, "Your answer must be 2000 characters or fewer." over the limit). `contactCode` is the honeypot and is never validated.
- A website's contact form: `name` required, max 100. `email` as above. `message` optional, max 5000, line breaks kept, plain text with no formatting markup. `extras` optional, a list ("Extras must be a list.") of at most 10 ("A form can send at most 10 extra fields.", on `extras`), each an object ("Each extra field needs a label and a value.", on `extras.N`) with `label` required, max 60, and `value` optional, max 1000 (on `extras.N.label` / `extras.N.value`). `images` optional, a list ("Images must be a list.") of at most 3 ("A message can have at most 3 images.", on `images`), each `{ content }` ("Image is required." otherwise): base64 that decodes to a jpg, png or webp ("Each image must be a JPG, PNG or WebP.") of at most 1 MB ("Each image must be 1 MB or smaller."), on `images.N.content`.
- Audit events query: `month` matches `YYYY-MM` with a month from 01 to 12 ("Enter a month as YYYY-MM."); `limit` is a whole number from 1 to 100 ("Limit must be a whole number from 1 to 100."); `cursor` is a UUID ("Invalid cursor."); `from` and `to` are ISO 8601 instants ("Enter a valid date and time."), sent together (on the missing one: "Send from and to together."), `to` after `from` (on `to`: "To must be after from.") and at most 31 days apart (on `to`: "The range can be at most 31 days."). A parameter sent twice fails its rule.

### Paragraph formatting

A paragraph's `text` is stored exactly as the site owner typed it. Five patterns in it are shown formatted; everything else is plain text.

- `**text**` is bold.
- `*text*` is italic.
- `***text***` is bold and italic.
- `[link text](https://…)` is a link.
- A line starting `- ` is an item in a bulleted list.

Rules:

1. Read the text left to right. At each `[`, try a link; at `***`, try bold-italic; at `**`, try bold; at a single `*`, try italic. If the pattern doesn't complete, only its first character shows as typed, and reading continues with the next character (so `**a*` is a `*` followed by italic `a`).
2. A link is `[`, the link text (no `]` and no line break), `](`, the URL (no spaces, no line break and no `)`), then `)`. Because the URL ends at the first `)`, a URL that itself contains `)` can't be linked in v1.
3. Bold-italic ends at the next `***` on the same line, bold at the next `**`, and italic at the next `*`. While looking for the closing marker, a link (rule 2) is skipped whole, so markers inside its text or URL don't close the format. A format applies only when the text between the markers isn't empty and doesn't start or end with a space. Formatting never crosses a line break.
4. Bold, italic and bold-italic may contain links, and nothing else: any other markup inside them shows as typed. Link text is plain: markup inside it shows as typed.
5. `_text_` is not italic. There is one way to write each format.
6. HTML is never stored or rendered. `<`, `>` and `&` in the text show as typed. A renderer builds elements from the text and never sets raw HTML.
7. Bold renders as `<b>`, italic as `<i>`, and bold-italic as `<b><i>…</i></b>`, so one CSS rule styles them the same everywhere. A link renders as `<a>` with its URL as `href`, inside any format around it. A link is built only when its URL starts with `https://`; otherwise its characters show as typed (saving rejects such a link, but the preview shows unsaved text). Whether a link opens in a new tab is up to the renderer.
8. A list item is a line that starts with `- ` (a hyphen and a space, at the very start of the line) with text after it that isn't blank. Its text is what follows `- `, trimmed, and rules 1 to 7 apply inside it. These lines are not list items and show as typed: `-item` (no space), an indented `  - item`, a line of only `-` or `- `, `* item`, `• item` and `1. item`.
9. Back-to-back list items make one list. Any other line, a blank one included, ends it, so two lists split by a blank line render as two lists, back to back. There are no nested or numbered lists. Formatting never crosses into or out of a list item (rule 3).
10. A paragraph renders as blocks, in order: each run of lines between lists as a `<p>`, and each list as a `<ul>` with one `<li>` per item, side by side and never one inside the other. Blank lines at the start or end of a run are dropped, and a run with nothing left renders nothing, since the space between blocks already separates them; line breaks inside a run are kept. A paragraph with no list is one `<p>`, as before.
11. A list adds no validation rule: it counts toward the text's limit like any other characters, and every link in it is checked as anywhere else.

Line breaks are kept as in any paragraph (`white-space: pre-line` on each `<p>`). The dashboard (post page and preview) and the client website template must render identically, and both test against the examples below. The output column is written as HTML to show the result; renderers build the equivalent elements. A row whose output shows no `<p>` or `<ul>` is the contents of the paragraph's one `<p>`.

Rendering examples:

| Input                                                                   | Output                                                                                     |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `Hello **world**`                                                       | `Hello <b>world</b>`                                                                       |
| `An *easy* walk`                                                        | `An <i>easy</i> walk`                                                                      |
| `See [our menu](https://example.com/menu).`                             | `See <a href="https://example.com/menu">our menu</a>.`                                     |
| `**Bold** and *italic* and [a link](https://example.com)`               | `<b>Bold</b> and <i>italic</i> and <a href="https://example.com">a link</a>`               |
| `5 * 3 * 2`                                                             | `5 * 3 * 2`                                                                                |
| `** not bold **`                                                        | `** not bold **`                                                                           |
| `*open`                                                                 | `*open`                                                                                    |
| `[no url]`                                                              | `[no url]`                                                                                 |
| `[menu] (https://example.com)`                                          | `[menu] (https://example.com)`                                                             |
| `**across` + line break + `lines**`                                     | `**across` + line break + `lines**`                                                        |
| `_not italic_`                                                          | `_not italic_`                                                                             |
| `**a *b* c**`                                                           | `<b>a *b* c</b>`                                                                           |
| `[**Menu**](https://example.com)`                                       | `<a href="https://example.com">**Menu**</a>`                                               |
| `<b>hi</b> & more`                                                      | `&lt;b&gt;hi&lt;/b&gt; &amp; more` (shown as typed)                                        |
| `***both***`                                                            | `<b><i>both</i></b>`                                                                       |
| `*** spaced ***`                                                        | `*** spaced ***`                                                                           |
| `**a*`                                                                  | `*<i>a</i>`                                                                                |
| `**[our menu](https://example.com/menu)**`                              | `<b><a href="https://example.com/menu">our menu</a></b>`                                   |
| `*see [the map](https://example.com/map)*`                              | `<i>see <a href="https://example.com/map">the map</a></i>`                                 |
| `***[both](https://example.com)***`                                     | `<b><i><a href="https://example.com">both</a></i></b>`                                     |
| `**[a](https://example.com/**x)**`                                      | `<b><a href="https://example.com/**x">a</a></b>`                                           |
| `[menu](http://example.com)` (preview only)                             | `[menu](http://example.com)`                                                               |
| `Packing list:` + line break + `- Leash` + line break + `- Water`       | `<p>Packing list:</p><ul><li>Leash</li><li>Water</li></ul>`                                |
| `- **Bold** item` + line break + `- [the map](https://example.com/map)` | `<ul><li><b>Bold</b> item</li><li><a href="https://example.com/map">the map</a></li></ul>` |
| `Before` + line break + `- one` + line break + `After`                  | `<p>Before</p><ul><li>one</li></ul><p>After</p>`                                           |
| `Before` + 2 line breaks + `- one` + 3 line breaks + `After`            | `<p>Before</p><ul><li>one</li></ul><p>After</p>`                                           |
| `Intro` + 2 line breaks + `More` + line break + `- x`                   | `<p>Intro` + line break + line break + `More</p><ul><li>x</li></ul>`                       |
| `- a` + 2 line breaks + `- b`                                           | `<ul><li>a</li></ul><ul><li>b</li></ul>`                                                   |
| `- spaced   ` (spaces after)                                            | `<ul><li>spaced</li></ul>`                                                                 |
| `**across` + line break + `- item**`                                    | `<p>**across</p><ul><li>item**</li></ul>`                                                  |
| `- <b>x</b>`                                                            | `<ul><li>&lt;b&gt;x&lt;/b&gt;</li></ul>` (shown as typed)                                  |
| `-no space`                                                             | `-no space`                                                                                |
| `5 - 3 = 2`                                                             | `5 - 3 = 2`                                                                                |
| `a` + line break + `  - indented`                                       | `a` + line break + `  - indented`                                                          |
| `a` + line break + `-` + line break + `b`                               | `a` + line break + `-` + line break + `b`                                                  |
| `* not a bullet`                                                        | `* not a bullet`                                                                           |

Rejected examples (`400` on `body.N.text`):

| Input                                           | Field message                                        |
| ----------------------------------------------- | ---------------------------------------------------- |
| `[menu](http://example.com)`                    | Each link must be a valid URL starting with https:// |
| `[menu](javascript:alert(1))`                   | Each link must be a valid URL starting with https:// |
| `**[menu](http://example.com)**`                | Each link must be a valid URL starting with https:// |
| `[ ](https://example.com)`                      | Each link needs link text.                           |
| `[` + 101 characters + `](https://example.com)` | Link text must be 100 characters or fewer.           |

---

## Middleware Stack

`app.js` first sets `app.set('trust proxy', 2)`: on Render (staging and production) two proxies sit in front of the API, Cloudflare and then Render's load balancer, and each appends to `X-Forwarded-For`. So `req.ip`, which the rate limits and the audit log need, is the client's address two entries from the end. It is a count, never `true`, because Render keeps an `X-Forwarded-For` the client sends, so the entries further left can be faked. Locally there is one proxy (Next's dev rewrite) and Express stops at the leftmost entry.

Applied in `app.js` / `api/index.js`, in this order:

1. `helmet()` — standard security headers.
   - Then the emails' images, served from `assets/email` at `/email` (outside `/api`), with `Cross-Origin-Resource-Policy: cross-origin` so mail apps on another origin can load them.
2. `cors({ origin: process.env.CORS_ORIGIN, credentials: true, allowedHeaders: ['Content-Type', 'X-CSRF-Protection', 'Authorization'] })` — exact origin, never a wildcard.
3. `express.json({ limit: '256kb' })` and `cookie-parser`. The limit is set explicitly (Express defaults to 100kb) so a post at its validation limits always fits. `POST /api/public/contact` is skipped here: its router parses its body itself, up to 5 MB, once the API key has passed, so a request without a valid key is refused before a large body is read.
4. `requireCsrfHeader` — every `POST` / `PATCH` / `DELETE` without `X-CSRF-Protection: 1` returns `403`. `GET` passes through.
5. Routers mounted at `/api/auth`, `/api/admin`, `/api/siteOwner`, `/api/public`, `/api/contact`, plus `GET /api/health`.
6. A catch-all for unknown routes — `404` "Not found.", so they get the JSON envelope instead of Express's HTML page.
7. The single error handler from `errors/` — every error leaves the server as the `{ error: { message, fields? } }` envelope. A malformed JSON body (rejected by `express.json()`) is `400` "Invalid request body."; a body over the limit is `413` "Request body is too large." Unexpected errors are logged and returned as a generic 500.

Per-router guards:

- `/api/admin/*` → `requireAuth` then `requireRole('admin')`.
- `/api/siteOwner/*` → `requireAuth` then `requireRole('site_owner')`.
- `/api/public/*` → `invalidApiKeyRateLimit`, `requireApiKey`, then `publicApiRateLimit` (no cookie; server to server). `POST /api/public/contact` skips `publicApiRateLimit`, so form traffic never uses up the website's content fetches; it has `websiteContactRateLimit` and its 5 MB body parser instead, and, as a `POST`, needs the CSRF header.
- `/api/contact` → `contactRateLimit` only: no session, no role (the CSRF header is still checked by step 4).

Rate limits (`lib/rateLimit.js`, express-rate-limit, in-memory per instance). Over a limit → `429` "Too many requests. Please try again later.", with the standard `RateLimit` and `RateLimit-Policy` headers. The numbers are a few times real use of each route, to be tuned from the audit log after launch:

| Route                                                                                          | Limit                           | Keyed by   |
| ---------------------------------------------------------------------------------------------- | ------------------------------- | ---------- |
| `POST /api/auth/login`                                                                         | 5 per 15 min                    | IP         |
| `GET /api/public/*`, valid key                                                                 | 100 at once, then 30 per minute | website    |
| `/api/public/*`, refused key                                                                   | 10 per minute                   | IP         |
| `POST /api/siteOwner/uploads/sign`                                                             | 10 per 15 min                   | site owner |
| `POST /api/siteOwner/threads` and `POST /api/siteOwner/threads/:id/messages`, counted together | 20 per 15 min                   | site owner |
| `POST /api/contact`                                                                            | 5 per hour                      | IP         |
| `POST /api/public/contact`                                                                     | 20 per hour                     | website    |

The public valid-key limit counts the public `GET` routes together (posts, galleries, staff profiles and FAQs) and is keyed by website, not IP, because client websites on Vercel share outgoing IP addresses. It is a token bucket: a website may spend 100 requests at once, refilled at 30 a minute (one every 2 seconds), because a client website's build prerenders its pages in parallel workers that each fetch the same content; a refused request spends nothing. Its `RateLimit-Policy` is `q=100; w=200`, the 200 seconds the bucket takes to refill. The refused-key limit counts only `requireApiKey`'s 401s, so a website's valid calls never use it up.

`requireAuth`: reads the `session` cookie, verifies the JWT (`lib/jwt.js`), then loads the account by `sub`. If the cookie is missing, the JWT is invalid/expired, its `sv` doesn't match the account's `sessionVersion` (ended by a logout), or the account no longer exists or is inactive → clear the cookie and return `401` "Your session expired, please sign in again." Otherwise sets `req.user = { id, name, email, role }`. Clearing the cookie on a bad token matters: the frontend `proxy.js` redirects on cookie _presence_, so a dead cookie must not be left behind.

`requireRole(role)`: `req.user.role !== role` → `403` "You do not have access to this page."

`requireApiKey`: reads `Authorization: Bearer <apiKey>`, hashes it with SHA-256 (`lib/crypto.js`), looks up `website` by `api_key_hash`. Missing header, no match, or `website.active === false` → `401` "Invalid API key." Otherwise sets `req.website`.

---

## Session Cookie

- Name: `session`. Value: a JWT signed with `JWT_SECRET`, payload `{ sub: account.id, role, sv: account.sessionVersion }`, expires in **24 hours** (fixed — no refresh tokens, no sliding expiry).
- `sv` is the account's session version. Logout increments it, so every cookie issued before then stops working (Logout).
- Production: `httpOnly: true, secure: true, sameSite: 'lax', domain: COOKIE_DOMAIN (.3dwebdev.com), path: '/', maxAge: 24h`.
- Local: `httpOnly: true, secure: false, sameSite: 'lax'`, no domain (the frontend dev proxy makes the backend same-origin).
- The token is **only** ever in the `Set-Cookie` header — never in a JSON body.

---

## Auth

### Login — `POST /api/auth/login`

1. Body `{ credential }` — the Google ID token from the frontend's Google sign-in button.
2. Verify it with `google-auth-library` (`OAuth2Client.verifyIdToken`, `audience: GOOGLE_CLIENT_ID`) — this checks signature, expiry and that it was issued for our app.
3. Require `payload.email_verified === true`.
4. Look up the account by `payload.email` lowercased. Email only — the Google display name is never compared.
5. No account, or `account.active === false`, or any failure in steps 2–3 → `401` "You are not authorized to log in." (one message for every case, so nobody can probe which emails have accounts). The failure is written to the audit log with its reason (`invalid_token`, `no_account` with the verified email as the actor email, or `inactive` with the account as actor); the reason never reaches the response.
6. Success → write `auth.login_succeeded` to the audit log, set the session cookie and return `200 { data: { role } }`. The frontend uses `role` once, to route to `/admin` or `/dashboard`.

### Logout — `POST /api/auth/logout`

Ends **every** session of the account, then clears the `session` cookie (same options it was set with) and returns `204`.

- If the cookie verifies and carries an `sv`, increment the account's `sessionVersion` where it still equals that `sv`, and write `auth.logout` to the audit log, in one transaction. Every cookie issued before then, in this browser or any other, now fails `requireAuth`. The `sv` condition means an already-ended cookie sent again changes nothing.
- Works whether or not the cookie is valid: a missing or bad cookie changes nothing and is still `204`.

### Me — `GET /api/auth/me`

Behind `requireAuth`. Returns `200 { data: req.user }` → `{ id, name, email, role }`. The frontend's `/dashboard` and `/admin` layouts call this on load to know who is signed in after a page refresh.

---

## Admin

All admin routes: `requireAuth` + `requireRole('admin')`. `api_key_hash` and `webhook_secret_encrypted` are always excluded from every `select`.

### Get All Accounts — `GET /api/admin/accounts`

Every account where `role = site_owner` (active and inactive), sorted by `name`, each with its linked websites (via `account_website`), in the shape in the Endpoints table. Each website's abilities are the ones not removed, oldest first; its posts and galleries are the ones not deleted, drafts included, newest `createdAt` first, and its staff profiles the ones not deleted, drafts included, in the team page's order (`AdminStaffProfileSummary`: name, slug and status only), and its FAQs the same way (`AdminFaqSummary`: question and status only). `imageCount` and the two crop flags are worked out from the gallery's `gallery_image` rows. No post or gallery content (API Contract → Notes). Powers the account list on `/admin`.

### Get All Websites — `GET /api/admin/websites`

Every **active** website, sorted by `websiteName`: `[{ id, websiteName, url, active }]`. Powers the website picker in Create an Account and Link a Website.

### Get Audit Events — `GET /api/admin/auditEvents`

The read-only audit log view, so the administrator can answer "who changed this?" without the Render Shell. Query `?month=YYYY-MM&from=&to=&limit=&cursor=`, all optional.

1. Validate the query with `validation/auditEvent.js` → `400` with `fields.month`, `fields.from`, `fields.to`, `fields.limit` or `fields.cursor`.
2. With `from` and `to`, read the `audit_event` rows created from `from` up to, not including, `to`, and ignore `month`. Otherwise read the rows created in that UTC month (from the 1st at 00:00 UTC up to, not including, the next month's), or in the current UTC month when `month` is absent. With a `cursor`, only rows whose `id` is below it. Ordered by `id` descending: UUIDv7 ids are time-ordered, so this is newest first.
3. Read `limit` + 1 rows (default 50); the extra row only tells whether another page follows. Beside it, count the rows in the whole month or range, ignoring the cursor.
4. Return `200 { data: AuditEvent[], nextCursor, pages }`: every column but `actorId` (`actorEmail` already names the actor), `nextCursor` the id of the page's last event when another page follows, else `null`, and `pages` the count divided by `limit`, rounded up.

Reading the log writes no audit event.

### Get Audit Event Months — `GET /api/admin/auditEvents/months`

Every UTC month with at least one `audit_event` row, as `YYYY-MM`, newest first: `200 { data: ["2026-10", "2026-09"] }`, or `[]` for an empty log. The Audit Events page's Previous / Next month controls step only through these months. No query parameters. `created_at` is a timestamp without time zone holding UTC, so its month is read with `to_char(created_at, 'YYYY-MM')`. Not paginated, because the list is bounded by the calendar, not by use (`docs/scaling.md` §6). Reading it writes no audit event.

Get Audit Events and Get Audit Event Months are the only routes that read `audit_event`.

### Set an Ability Live — `PATCH /api/admin/abilities/:id/status`

Body `{ status: 'live' }`, the only value for now. Status apart from placement: API Contract → Notes.

1. Validate → `400` on `fields.status`.
2. The ability must exist and not be removed → `404` "Ability not found."
3. **Photo Galleries:** its `status` must be `added` → otherwise `409` "This ability is already live."
4. **Posts, Staff Profiles and FAQs:** one switch each. Its `placement` must be `requested` → `409` "This ability hasn't been requested yet." (`null`) or "This ability is already live." (`live`).
5. One transaction: set `status` to `live` (and, for posts, staff profiles and FAQs, `placement` to `live`), write `ability.live`, and send the website's active site owners the automatic update (API Contract → Notes) with its `notification.sent`.
6. Return `200 { data: Ability }`. For Staff Profiles and FAQs, then `revalidate(websiteId, { ability })` after commit, since their public routes show them only once the ability is live (`lib/orderedItems.js` → `isShownOnceLive`). No revalidation for the others: the public API already returns their content whatever the status.

### Set a Gallery Live — `PATCH /api/admin/galleries/:id/placement`

Body `{ placement: 'live' }`, the only value (API Contract → Notes).

1. Validate → `400` on `fields.placement`.
2. The gallery must exist and not be deleted → `404` "Gallery not found."
3. Its website's Photo Galleries ability must be `live` → `409` "Set Photo Galleries live first."
4. Its `placement` must be `requested` → `409` "This gallery hasn't been requested yet." (`null`) or "This gallery is already live." (`live`).
5. One transaction: write `gallery.live`, set `placement` to `live`, and send the website's active site owners the automatic update with its `notification.sent`.
6. Return `200 { data: AdminGallerySummary }`. No revalidation: nothing public changes.

### Send an Update — `POST /api/admin/notifications`

Body `{ title, body }`.

1. Validate → `400` on `fields.title` / `fields.body`.
2. Read every active `site_owner` account.
3. One transaction: insert the `notification` (`kind` `general`, `created_by` the admin), one `notification_recipient` per account, and `notification.sent` with `{ recipientCount, kind }`.
4. Return `201 { data: AdminNotification }`.

### Get Updates — `GET /api/admin/notifications`

The updates in the admin's mailbox (not withdrawn, `admin_deleted_at` null), newest first (`id` descending), `limit` + 1 rows as Get Audit Events reads them: `200 { data: AdminNotification[], nextCursor }`. Automatic updates are listed too.

### Edit an Update — `PATCH /api/admin/notifications/:id`

Body `{ title, body }`; anything else is ignored. Validate → `400`; withdrawn, deleted from the admin's mailbox or not found → `404` "Update not found."; one transaction: `notification.updated` and the new title and body. Recipients and their `readAt` stay. Returns `200 { data: AdminNotification }`.

### Withdraw an Update — `DELETE /api/admin/notifications/:id`

Withdrawn, deleted from the admin's mailbox or not found → `404` "Update not found."; one transaction: `notification.withdrawn` and `deleted_at` set (never a hard delete). Returns `204`.

### Admin's Recently Deleted — `GET /api/admin/deleted`

In `api/admin/deleted.js`, as the site owner's Recently Deleted below, with the admin's two types:

- `GET /`: the updates and threads with `admin_deleted_at` in the last 30 days (withdrawn updates excluded) → `200 { data: DeletedItem[], nextCursor }`.
- `POST /` (bulk delete): an `update` must be in the admin's mailbox (not withdrawn, `admin_deleted_at` null) and gets `admin_deleted_at` now with `notification.deleted`; a `thread` must have `admin_deleted_at` null and gets it now with `thread.deleted`. Site owners' copies are left as they are.
- `POST /restore`: an `update` must not be withdrawn and have `admin_deleted_at` within the last 30 days, a `thread` `admin_deleted_at` within the last 30 days; each clears it with `notification.restored` or `thread.restored`.

### Admin Threads — `/api/admin/threads`

- `POST /` body `{ accountId, subject, message }`: validate → `400`; `accountId` must be an active `site_owner` → `404` "Account not found."; one transaction: the thread (`account_id` the site owner, `admin_read_at` and `last_message_at` now), its first message and `thread.started`. Returns `201 { data: AdminThread }`.
  Every route below reads only threads in the admin's mailbox (`admin_deleted_at` null); any other is `404` "Thread not found."

- `GET /` lists every thread in the admin's mailbox, `last_message_at` then `id` descending, with Prisma's cursor: `200 { data: AdminThreadSummary[], nextCursor }`.
- `GET /unreadCount` → `200 { data: { threads } }`, the threads in the mailbox unread for the admin.
- `GET /:id` → `200 { data: AdminThread }`, or `404` "Thread not found."
- `POST /:id/messages` body `{ message }`: validate → `400`; not found → `404`; one transaction: `last_message_at` and `admin_read_at` set to now and `owner_deleted_at` cleared, so a thread the site owner deleted comes back to them (the update locks the thread's row), at 100 messages already → `409` "This thread is full. Start a new thread.", the message, and `thread.replied`. Returns `201 { data: AdminThread }`.
- `POST /:id/read` sets `admin_read_at` to now → `200 { data: AdminThreadSummary }`. Not audited.
- Deleting and restoring a thread is the bulk routes' (Admin's Recently Deleted).

### Create an Account — `POST /api/admin/accounts`

Body: `{ name, email, websiteId }` (link an existing website) **or** `{ name, email, websiteName, websiteUrl }` (create a new website).

1. Validate with `validation/account.js` + `validation/website.js` (zod). Exactly one of `websiteId` or (`websiteName` + `websiteUrl`) → otherwise `400`.
2. Lowercase the email. If an account with that email exists → `409` "An account with this email already exists."
3. **Existing website path** (`websiteId`): the website must exist and be active → otherwise `404` "Website not found." In one transaction: insert `account` (role `site_owner`), insert the `account_website` row. No key or secret is generated.
4. **New website path** (`websiteName` + `websiteUrl`): normalize the URL (`lib/normalizeUrl.js`). If a website with that URL exists, with or without a leading `www.` (`urlVariants`) → `409` "A website with this URL already exists. Select it from the dropdown." If that website is inactive (so it is not in the dropdown), the `409` names it instead: "A website with this URL already exists but is inactive. It's named [Website Name]. Reactivate and then try again." Generate the API key and webhook secret with `lib/crypto.js`, hash the key, encrypt the secret. Derive the website's `media_folder` from the normalized URL (`docs/setup.md` → Image Hosting). In one transaction: insert `account`, insert `website` (with `api_key_hash`, `webhook_secret_encrypted`, `media_folder`), insert its `posts` ability (`added`, Abilities), insert the `account_website` row — four inserts, if any fails nothing is saved.
5. Return `201 { data: { account, website, credentials? } }`. `credentials: { apiKey, webhookSecret }` (plaintext) is included **only** on the new-website path, and only in this one response.

### Link a Website — `POST /api/admin/accounts/:id/websites`

Gives an existing site owner another website. Body: `{ websiteId }` **or** `{ websiteName, websiteUrl }`.

1. `:id` must be an existing `site_owner` account → otherwise `404` "Account not found."
2. Validate the body exactly as in Create an Account (minus `name` / `email`).
3. **Existing website path**: website must exist and be active (`404` "Website not found."). If this account is already linked to it → `409` "This account is already linked to [Website Name]." Insert the `account_website` row only.
4. **New website path**: identical to Create an Account step 4, minus the account insert — website, its `posts` ability and `account_website` in one transaction, generate key and secret.
5. Return `201 { data: { website, credentials? } }` — `credentials` only on the new-website path.

---

## Site Owner

All site-owner routes: `requireAuth` + `requireRole('site_owner')`.

**Ownership check (every route below):** the account comes from `req.user` (the session), never from anything the client sends. A website belongs to the site owner when an `account_website` row links `req.user.id` to it **and** `website.active = true`. A post, gallery, staff profile or FAQ belongs to the site owner when its website does **and** it is not deleted (`deletedAt` null). Recently Deleted Posts, Restore a Post and Recently Deleted's list and restore are the one exception: they read only posts, galleries, staff profiles and FAQs deleted in the last 30 days, through the same website check. The shared checks are in `lib/ownership.js`. Anything that fails the check returns `404` — identical to "doesn't exist".

### Get All Websites Tied To the Account — `GET /api/siteOwner/websites`

The site owner's active websites (via `account_website`), sorted by `websiteName`, in the shape in the Endpoints table: abilities not removed, oldest first; post and gallery summaries not deleted, drafts included, each newest `createdAt` first; staff profile and FAQ summaries not deleted, drafts included, in the site owner's order. No post body or gallery images: they load with the single post or gallery. Powers the `/dashboard` list and the website dropdown in Create a Post and Create a Gallery.

### Create a Post — `POST /api/siteOwner/posts`

1. Validate with `validation/post.js` — the backend re-validates everything regardless of what the frontend checked.
2. Ownership check on `websiteId` → `404` "Website not found." if it fails.
3. Every image `src` must be in the website's upload folder (Validation rules) → otherwise `400` "Invalid image."
4. One transaction: the post's slug is the entered `slug`, or with none, one made from its header (`lib/slug.js`, `docs/setup.md` → Post slugs); an entered one that a post on the website already has, deleted ones included, is `409` "A post with this web address already exists.". Then insert the post (`status` defaults to `published`; a published post gets `publishedAt` now), then its body in order (each image element's image, then every element with its position). If any insert fails the whole create rolls back — no orphaned post. Two creates on one website at the same moment can pick the same slug: the `(website_id, slug)` unique index fails one, which is retried after a short random pause (`lib/retry.js`): an entered slug then answers the `409`, and one made from the header takes the next free slug.
5. Return `201 { data: Post }`.
6. After the transaction has committed, call `revalidate(website.id, { postId: post.id })` (see Revalidation). Do not await it before responding.

### Get a Post by ID — `GET /api/siteOwner/posts/:id`

Ownership check → `404` "Post not found." Returns `200 { data: Post }` including `websiteName`, and the body in order. Powers `/dashboard/post/[id]` and pre-fills the Edit form.

### Edit a Post — `PATCH /api/siteOwner/posts/:id`

Request body: the full edit form, `{ postName, header, subHeader, postDate, publishAt?, body }` (API Contract → Notes). `websiteId`, `status` and `slug` are stripped: a post never moves websites, its status changes only through the status route, and its slug never changes.

1. Validate with `validation/post.js`.
2. Ownership check → `404` "Post not found."
3. The go-live date against the stored post (`validation/fields.js` → `assertPublishAtAllowed`): one on a published post, or a new one that has passed → `400` on `fields.publishAt` (Validation rules).
4. Every image `id` (inside `body`) must belong to this post and appear only once, and every image `src` must be in the post's website's upload folder → otherwise `400` "Invalid image." (stops editing another post's images by guessing ids, and saving an image uploaded for another website).
5. One transaction:
   - Update the post's own fields.
   - Body: the post's elements are deleted and rewritten in the new order. Stored images whose `id` is missing from the body → delete; images with an `id` → update; images without → insert. Image ids stay stable across edits; elements are re-created.
   - `updated_at` refreshes automatically (`@updatedAt`).
   - If any part fails, nothing is changed.
6. Return `200 { data: Post }`, then call `revalidate(post.websiteId, { postId: post.id })` after commit.

### Draft / Publish — `PATCH /api/siteOwner/posts/:id/status`

Body `{ status: 'draft' | 'published' }`.

1. Validate with `validation/post.js` → `400` on `fields.status`.
2. Ownership check → `404` "Post not found."
3. One transaction: write `post.drafted` or `post.published` to the audit log, and set `post.status` (`lib/status.js` → `toStatusData`). Publishing a draft also clears `publishAt` and sets `publishedAt` to now; drafting sets `publishedAt` to `null`.
4. Return `200 { data: Post }`, then call `revalidate(post.websiteId, { postId: post.id })` after commit.

### Set a Post's Publish Date — `PATCH /api/siteOwner/posts/:id/publishAt`

Body `{ publishAt }`: a go-live date, or `null` to clear it. It is required ("Enter a valid date and time." when left out). The post's page sets it without the full edit form.

1. Validate with `validation/fields.js` → `publishAtSchema` → `400` on `fields.publishAt`.
2. Ownership check → `404` "Post not found."
3. The go-live date against the stored post, as on Edit a Post → `400` on `fields.publishAt`.
4. One transaction: write `post.updated` to the audit log and set `publishAt`.
5. Return `200 { data: Post }`. No revalidation: only a draft has a go-live date, so the client website shows nothing new.

### Delete a Post — `DELETE /api/siteOwner/posts/:id`

A soft delete (API Contract → Notes): the row stays in the database with `deleted_at` stamped.

1. Ownership check → `404` "Post not found." A post already deleted fails it too (every site owner post route but Recently Deleted Posts and Restore a Post reads only posts whose `deletedAt` is null).
2. One transaction: write `post.deleted` to the audit log, set `post.deletedAt` to now and clear `publishAt`. The posts placement is left as it is, even when this was the website's last post.
3. Return `204`, then call `revalidate(post.websiteId, { postId: post.id })` after commit, so the post leaves the client website.

No request body. The post's elements and image rows are kept. The upload cleanup deletes its images from Cloudinary 30 days after `deleted_at` (`docs/setup.md` → Upload cleanup), so until then the site owner can restore it, with its images (Restore a Post).

### Recently Deleted Posts — `GET /api/siteOwner/posts/deleted`

Query `limit` and `cursor` (API Contract → Notes).

1. Validate with `validation/post.js` → `400` on `fields.limit` / `fields.cursor`.
2. Read the posts whose `deletedAt` is within the last 30 days (`DELETED_GRACE_MS`, the upload cleanup's cutoff) on the account's active websites (the ownership check as a filter), ordered by `deletedAt` then `id`, newest first, one more than `limit` to tell whether another page follows. The cursor is Prisma's own (`cursor: { id }`), since the order isn't the id's.
3. Return `200 { data: DeletedPostSummary[], nextCursor }`. No body or images.

Registered before `GET /api/siteOwner/posts/:id`, so `deleted` is never read as an id.

### Restore a Post — `POST /api/siteOwner/posts/:id/restore`

No request body.

1. Ownership check, on deleted posts this time: the post's website is the site owner's and active, and its `deletedAt` is within the last 30 days → otherwise `404` "Post not found." (a post that isn't deleted, deleted too long ago, or not yours).
2. One transaction: write `post.restored` to the audit log and set `post.deletedAt` to `null`. The post keeps its `status`, and posts `placement` is left as it is.
3. Return `200 { data: Post }`, then call `revalidate(post.websiteId, { postId: post.id })` after commit, so a published post is back on the client website.

The restore and the upload cleanup share the cutoff, and it only moves forward, so a post that can be restored still has its images.

### Create a Gallery — `POST /api/siteOwner/galleries`

The gallery routes live in `api/siteOwner/galleries.js`, mounted at `/api/siteOwner/galleries` behind the site owner router's guards.

1. Validate with `validation/gallery.js`.
2. Ownership check on `websiteId` → `404` "Website not found."
3. The website must have the Photo Galleries ability, not removed → otherwise `403` "Add Photo Galleries to this website first." (Abilities). The other gallery routes need no such check: removing the ability deletes the website's galleries.
4. Every image `src` must be in the website's upload folder → otherwise `400` "Invalid image."
5. One transaction: check no other gallery on the website (not deleted) has the name in any case (`409` "A gallery with this name already exists."), generate the slug (`lib/slug.js`, `docs/setup.md` → Gallery slugs), insert the gallery (`status` defaults to `published`; a published gallery gets `publishedAt` now), insert its images in list order with their positions and crop columns, and write `gallery.created` to the audit log. If any insert fails, nothing is saved. The transaction is `Serializable`, so two creates on one website at the same moment can't both pass the name check: Postgres fails one (a serialization failure, or a unique index clash), and it is retried after a short random pause, up to 5 tries, which answers the 409 for the same name, or saves a different name with its own slug.
6. Return `201 { data: Gallery }`, then call `revalidate(website.id, { galleryId: gallery.id })` after commit.

### Get a Gallery by ID — `GET /api/siteOwner/galleries/:id`

Ownership check → `404` "Gallery not found." Returns `200 { data: Gallery }`, its images in order with their crops. Powers the gallery page and pre-fills the Edit form.

### Edit a Gallery — `PATCH /api/siteOwner/galleries/:id`

Request body: the full edit form, `{ galleryName, title, copy, publishAt?, images }`. `websiteId`, `status` and `slug` are not accepted here (zod strips them).

1. Validate with `validation/gallery.js`.
2. Ownership check → `404` "Gallery not found."
3. The go-live date against the stored gallery, as on Edit a Post → `400` on `fields.publishAt`.
4. Every image `id` must belong to this gallery and appear only once, and every image `src` must be in the website's upload folder → otherwise `400` "Invalid image."
5. One transaction: check the name as on create (another gallery's name is `409`; its own name, in any case, is fine), update the gallery's fields (the slug never changes), delete stored images whose `id` is missing from the list, update each kept image (its new position included), insert the new ones, and write `gallery.updated` to the audit log. If any part fails, nothing is changed.
6. Return `200 { data: Gallery }`, then call `revalidate(gallery.websiteId, { galleryId: gallery.id })` after commit.

### Draft / Publish a Gallery — `PATCH /api/siteOwner/galleries/:id/status`

Body `{ status: 'draft' | 'published' }`. Validate (`400` on `fields.status`), ownership check (`404` "Gallery not found."), then in one transaction write `gallery.drafted` or `gallery.published` and set `status`, `publishAt` and `publishedAt` as on Draft / Publish. Return `200 { data: Gallery }`, then revalidate after commit.

### Set a Gallery's Publish Date — `PATCH /api/siteOwner/galleries/:id/publishAt`

Body `{ publishAt }`, as on Set a Post's Publish Date: validate, ownership check (`404` "Gallery not found."), check the go-live date against the stored gallery, then in one transaction write `gallery.updated` and set `publishAt`. Return `200 { data: Gallery }`, with no revalidation.

### Request a Gallery — `POST /api/siteOwner/galleries/:id/request`

Body `{ requestNote }`, sent once per gallery (API Contract → Notes).

1. Validate → `400` on `fields.requestNote`. Ownership check → `404` "Gallery not found."
2. The gallery's `requestedAt` must be `null` → otherwise `409` "This gallery has already been requested."
3. One transaction: set the gallery's `requestNote`, `requestedAt` and `placement` (`requested`), and write `gallery.requested` (without the note). The ability isn't changed.
4. Return `200 { data: Gallery }`, then call `sendRequestEmail` (Request Emails) after commit, not awaited. No revalidation: nothing public changes.

Galleries made before this route (the `backfill_gallery_request` migration) have `requestedAt` set to when they were created and no note, so no message is asked for them.

### Edit a Gallery's Request — `PATCH /api/siteOwner/galleries/:id/request`

Body `{ requestNote }`, live or not (API Contract → Notes).

1. Validate → `400` on `fields.requestNote`. Ownership check → `404` "Gallery not found."
2. The gallery's `requestedAt` must be set → otherwise `409` "This gallery hasn't been requested yet." A gallery backfilled with `requestedAt` and no note can be edited, which gives it one.
3. One transaction, as in Request a Gallery: replace the gallery's `requestNote`, set `requestedAt` to now and `placement` back to `requested`, and write `gallery.request_updated` (without the note). The ability isn't changed.
4. Return `200 { data: Gallery }`, then call `sendRequestEmail` after commit, not awaited.

### Delete a Gallery — `DELETE /api/siteOwner/galleries/:id`

A soft delete, like Delete a Post. Ownership check (`404` "Gallery not found.", a gallery already deleted included), then in one transaction write `gallery.deleted`, set `deletedAt` to now and clear `publishAt`. Return `204`, then revalidate after commit. The gallery's image rows are kept; the upload cleanup deletes its images from Cloudinary 30 days after `deleted_at`, and its slug stays taken, so a new gallery never reuses it.

A deleted gallery is restored from Recently Deleted (`POST /api/siteOwner/deleted/restore`, below).

### Staff Profiles — `/api/siteOwner/staffProfiles`

The staff profile routes live in `api/siteOwner/staffProfiles.js`. A profile belongs to the site owner through its website, and must not be deleted (`404` "Staff profile not found." otherwise). Each change writes its `staff_profile.*` event in the same transaction and calls `revalidate(websiteId, { staffProfileId })` after commit, not awaited, as the gallery routes do (Set Publish Date doesn't revalidate: only a draft has one).

- **Create** (`POST`): validate → `400`. Ownership check on `websiteId` → `404` "Website not found." The website's Staff Profiles ability, not removed → `403` "Add Staff Profiles to this website first." The photo's crop has the ability's frame → `400` on `photo.crop`. Every `src` in the website's folder → `400` "Invalid image." Then one Serializable transaction (retried on a clash, `lib/retry.js`): the website has fewer than 15 profiles → `409`; insert the profile with its slug and the next position, its links and portfolio, and `staff_profile.created`. Return `201 StaffProfile`.
- **Create Staff Profiles** (`POST /batch`): as Create, for every profile in the list: validate (keys `profiles.N.…`), ownership, the ability, each photo's frame (`400` on `profiles.N.photo.crop`) and the folder; then one Serializable transaction checks that the existing profiles plus the batch are at most 15 (`409`) and inserts each in list order after the last, with its slug, links, portfolio and `staff_profile.created`. Return `201 StaffProfile[]`, then one `revalidate(websiteId, { ability: 'staffProfiles' })`.
- **Get** (`GET /:id`) → `200 StaffProfile`.
- **Edit** (`PATCH /:id`): validate; ownership; the go-live date, frame, portfolio ids (`assertOwnImages`) and folder checks; then one transaction replaces the links, deletes the portfolio images left out, writes the rest in list order and `staff_profile.updated`. Nothing changes if any part fails.
- **Draft / Publish** (`PATCH /:id/status`) and **Set Publish Date** (`PATCH /:id/publishAt`): as a gallery's, writing `staff_profile.published` / `staff_profile.drafted` or `staff_profile.updated`.
- **Delete** (`DELETE /:id`): one transaction writes `staff_profile.deleted`, sets `deletedAt` and clears `publishAt`. Return `204`. Its rows are kept; the upload cleanup deletes its photo and portfolio from Cloudinary 30 days later, and its slug stays taken.
- **Order** (`PATCH /order`, body `{ websiteId, ids }`, `lib/orderedItems.js` → `reorderItems`, shared with FAQs): ownership on `websiteId` → `404`; `ids` exactly the website's profiles that aren't deleted, each once → else `400` "Invalid order."; one transaction sets each `position` to its index and writes one `staff_profiles.reordered` on the website. Return `200 StaffProfileSummary[]` in the new order, then `revalidate(websiteId, { ability: 'staffProfiles' })`, since the whole team page changed.

A deleted profile is restored from Recently Deleted (below): it comes back last on the team page, and a website already holding 15 fails that item with `409`.

### FAQs — `/api/siteOwner/faqs`

The FAQ routes live in `api/siteOwner/faqs.js`, built from the pieces Staff Profiles uses: the cap, the next position and the order are `lib/orderedItems.js`, the restore `lib/restore.js` → `restoreOrderedItem`. An FAQ belongs to the site owner through its website, and must not be deleted (`404` "FAQ not found." otherwise). Each change writes its `faq.*` event in the same transaction and calls `revalidate(websiteId, { faqId })` after commit, not awaited.

- **Create** (`POST`): validate → `400`. Ownership check on `websiteId` → `404` "Website not found." The website's FAQs ability, not removed → `403` "Add FAQs to this website first." Then one Serializable transaction (retried on a clash, `lib/retry.js`): the website has fewer than 25 FAQs → `409`; insert the FAQ at the next position with `faq.created`. Return `201 Faq`.
- **Create FAQs** (`POST /batch`): as Create, for every FAQ in the list (keys `faqs.N.…`); then one Serializable transaction checks that the existing FAQs plus the batch are at most 25 (`409`) and inserts each in list order after the last, with `faq.created`. Create and Create FAQs share one code path (`createFaqs`). Return `201 Faq[]`, then one `revalidate(websiteId, { ability: 'faqs' })`.
- **Get** (`GET /:id`) → `200 Faq`.
- **Edit** (`PATCH /:id`): validate; ownership; one transaction saves `question` and `answer` and writes `faq.updated`. Return `200 Faq`.
- **Draft / Publish** (`PATCH /:id/status`): as a staff profile's, writing `faq.published` / `faq.drafted`; publishing a draft stamps `publishedAt`, drafting clears it (`lib/status.js`). There is no go-live date.
- **Delete** (`DELETE /:id`): one transaction writes `faq.deleted` and sets `deletedAt`. Return `204`. Its row is kept.
- **Order** (`PATCH /order`, body `{ websiteId, ids }`): as Staff Profiles' Order, writing one `faqs.reordered` on the website. Return `200 FaqSummary[]` in the new order, then `revalidate(websiteId, { ability: 'faqs' })`.

A deleted FAQ is restored from Recently Deleted (below): it comes back last, and a website already holding 25 fails that item with `409`.

### Abilities

The ability routes live in `api/siteOwner/abilities.js`, mounted at `/api/siteOwner/abilities` behind the site owner router's guards. An ability is one `website_ability` row per website and kind (`docs/setup.md`), reused when a removed ability is added again. It belongs to the site owner when its website does and it isn't removed (`lib/abilities.js` → `findOwnedAbility`); anything else is `404` "Ability not found." Every change writes its audit event in the same transaction, with the ability's whole state after the change in `metadata` (Audit Log).

**Add — `POST /api/siteOwner/abilities`**, body `{ websiteId, kind, frame? }` (`frame` required for `staffProfiles`, ignored for the others).

1. Validate. Ownership check on `websiteId` → `404` "Website not found."
2. The website already has it (a row that isn't removed; `posts` always) → `409` "This ability has already been added."
3. One transaction, one of three:
   - **No row:** insert it (`added`, on, with its `frame` for Staff Profiles) and write `ability.added`.
   - **Removed less than 30 days ago:** clear `removedAt`, and clear `deletedAt` on the website's galleries (or staff profiles, or FAQs) whose `deletedAt` equals the ability's `removedAt` (the ones the removal deleted; ones deleted one by one before stay deleted), writing `gallery.restored` (or `staff_profile.restored`, or `faq.restored`) for each, then `ability.restored`. The status, switch, placement, frame and request note are kept, each gallery keeps its placement and each profile or FAQ its place in the order. 30 days is `DELETED_GRACE_MS` (`lib/retention.js`), the time the upload cleanup keeps a deleted gallery's images.
   - **Removed longer ago:** clear `removedAt`, keeping the status, switch, placement and frame (removing doesn't unwire the code); the galleries, profiles or FAQs stay deleted → `ability.added`.
4. Return `201 { data: Ability }`. After a restore, call `revalidate(websiteId, { ability })` after commit, since the galleries, profiles or FAQs return to the website.

**Request form — `POST /api/siteOwner/abilities/:id/request`**, body `{ requestNote }`. Posts, Staff Profiles and FAQs; when it is sent is in API Contract → Notes.

1. Validate → `400` on `fields.requestNote`. Ownership check → `404`.
2. A galleries ability → `409` "Photo Galleries are requested one gallery at a time."
3. `placement` must be `null` → otherwise `409` "This ability has already been requested." The backend doesn't check that the website has a post (or a profile, or an FAQ): the frontend's dialog keeps that order, and a request sent before any post only flags the dashboard early.
4. One transaction: set `placement` to `requested`, and `requestNote` and `requestedAt` (replacing any earlier ones), and write `ability.requested` (without the note). The `status` is left as it is.
5. Return `200 { data: Ability }`, then call `sendRequestEmail` (Request Emails) after commit, not awaited.

**Edit the request form — `PATCH /api/siteOwner/abilities/:id/request`**, body `{ requestNote }`. Posts, Staff Profiles and FAQs, live or not.

1. Validate → `400` on `fields.requestNote`. Ownership check → `404`.
2. A galleries ability → `409` "Photo Galleries are requested one gallery at a time." (each gallery's message is edited on the gallery).
3. `requestedAt` must be set (the form was sent) → otherwise `409` "This ability hasn't been requested yet."
4. One transaction: set `placement` to `requested`, replace `requestNote`, set `requestedAt` to now, and write `ability.request_updated` (without the note). The `status` is left as it is. The new `requestedAt` is what a later new first post is compared with.
5. Return `200 { data: Ability }`, then call `sendRequestEmail` after commit, not awaited.

**On / Off — `PATCH /api/siteOwner/abilities/:id/turnedOn`**, body `{ turnedOn }`.

1. Validate → `400` on `fields.turnedOn`. Ownership check → `404`.
2. `status` must be `live` → `409` "This ability can be turned on or off once it is live."
3. Already as asked: return `200 { data: Ability }` with no change, event or revalidation.
4. One transaction: set `turnedOn` and write `ability.turned_on` or `ability.turned_off`.
5. Return `200 { data: Ability }`, then `revalidate(websiteId, { ability })` after commit.

**Remove — `DELETE /api/siteOwner/abilities/:id`**. No body.

1. Ownership check → `404` (a removed ability included).
2. `posts` → `409` "Posts can't be removed."
3. One transaction, with one time `now`: set `deletedAt = now` on the website's galleries (or staff profiles, or FAQs) that aren't deleted, clearing a gallery's or profile's `publishAt` (FAQs have none) (`gallery.deleted`, `staff_profile.deleted` or `faq.deleted` for each), set the ability's `removedAt = now`, and write `ability.removed`.
4. Return `204`, then `revalidate(websiteId, { ability })` after commit.

### Sign an Upload — `POST /api/siteOwner/uploads/sign`

Body `{ websiteId, kind?, galleryName? }`. Returns what the frontend needs to upload images for one website straight to Cloudinary (API Contract → Notes). The backend never receives the image file and writes nothing to the database. Rate limited per site owner (Middleware Stack → Rate limits).

1. Validate → `400` with `fields.websiteId`, `fields.kind` or `fields.galleryName`. `kind` says what the images are for, `post`, `gallery` or `staffProfile`; `galleryName` is the gallery's name (the one typed on Create a Gallery, the stored one on Edit), required with `gallery` and ignored otherwise.
2. Ownership check on `websiteId` → `404` "Website not found."
3. Build every signed parameter on the backend; none comes from the request:
   - `folder`: the website's folder, `<CLOUDINARY_FOLDER>/<website.mediaFolder>` (`3dwd/steviethedog` in production), plus the subfolder for `kind` (`lib/cloudinary.js` → `uploadSubfolder`): `posts` for a post, `staff` for staff profiles, and `galleries/<gallery name in slug form>` for a gallery (`Our Interior` → `galleries/our-interior`, by the post slug rule; `galleries/gallery` for a name with no letter or digit). Without `kind`, the website's folder itself, as before kinds. One Submit uploads for one kind, so one signature per Submit still covers it. Renaming a gallery doesn't move its images: later uploads go under the new name.
   - `timestamp`: now, in Unix seconds
   - `allowed_formats`: `jpg,jpeg,png,webp`
   - `transformation`: `c_limit,w_2500,h_2500` (applied as the image is stored: scaled down to fit, never up)
4. Sign them with `CLOUDINARY_API_SECRET`, by Cloudinary's signed-upload rule: the parameters sorted by name, joined as `key=value` with `&`, the secret appended, then the SHA-1 hex digest.
5. Return `200 { data: { uploadUrl, fields } }`. `uploadUrl` is `https://api.cloudinary.com/v1_1/<CLOUDINARY_CLOUD_NAME>/image/upload`. `fields` holds the signed parameters, `signature`, and `api_key` (`CLOUDINARY_API_KEY`, which Cloudinary treats as public).

`CLOUDINARY_API_SECRET` is never returned or logged.

---

### Inbox Updates — `/api/siteOwner/notifications`

A site owner reaches an update only through their own `notification_recipient` row, never a withdrawn one, and not one they deleted (`deleted_at` set); anything else is `404` "Update not found."

- `GET /` lists them newest first (`notification_id` descending, the cursor a notification id): `200 { data: Notification[], nextCursor }`.
- `GET /unreadCount` → `200 { data: { updates, threads } }`, counting neither deleted updates nor threads the site owner deleted.
- `POST /:id/read` sets `read_at` if it is still `null` → `200 { data: Notification }`. Not audited.
- Deleting and restoring an update is the bulk routes' (Recently Deleted, below).

### Threads — `/api/siteOwner/threads`

Only threads whose `account_id` is the site owner's and that they haven't deleted (`owner_deleted_at` null); anything else is `404` "Thread not found." `POST /` and `POST /:id/messages` share one rate limit (Middleware Stack).

- `POST /` body `{ subject, message }`: validate → `400`; one transaction: the thread (`owner_read_at` and `last_message_at` now), its first message and `thread.started`. Returns `201 { data: Thread }`.
- `GET /` → `200 { data: ThreadSummary[], nextCursor }`, ordered as the admin's.
- `GET /:id` → `200 { data: Thread }`.
- `POST /:id/messages` body `{ message }`: as the admin's reply, with `owner_read_at`, clearing `admin_deleted_at`. Returns `201 { data: Thread }`.
- `POST /:id/read` sets `owner_read_at` to now → `200 { data: ThreadSummary }`. Not audited.
- Deleting and restoring a thread is the bulk routes' (Recently Deleted, below).

### Recently Deleted — `/api/siteOwner/deleted`

The routes live in `api/siteOwner/deleted.js` and `api/admin/deleted.js`, the list's merge and the bulk runner in `lib/deleted.js`.

**List — `GET /`**, query `limit` and `cursor` (API Contract → Notes).

1. Validate with `validation/deleted.js` → `400` on `fields.limit` / `fields.cursor`.
2. Six sources, each with the account's restorable rows: posts, galleries, staff profiles and FAQs as the bulk restore reads them, the account's `notification_recipient` rows with `deleted_at` in the last 30 days (withdrawn updates excluded; the item's `id` is the `notification_id`), and its threads with `owner_deleted_at` in the last 30 days.
3. With a `cursor`, its item's deletion time is looked up in the sources; if it is in none (restored since), the answer is an empty page with `nextCursor` `null`. Each source then reads `limit` + 1 rows after the cursor in (`deletedAt`, `id`) descending order, the rows are merged and sorted the same way, and the first `limit` are the page. No raw SQL: every source is a plain Prisma query.
4. Return `200 { data: DeletedItem[], nextCursor }`.

**Bulk delete — `POST /`**, body `{ items }`, updates and threads.

1. Validate with `validation/deleted.js` → `mailItemsSchema` → `400` on `fields.items` / `fields.items.N.type` / `fields.items.N.id`.
2. One transaction for the batch, each distinct item in the order sent (`lib/deleted.js` → `runPerItem`): an `update` must be the site owner's own copy in their Inbox (not withdrawn, `deleted_at` null), and gets `deleted_at` now with `notification.deleted`; a `thread` must be theirs with `owner_deleted_at` null, and gets it now with `thread.deleted`. An item that fails its check goes to `failed` with "Update not found." or "Thread not found." and writes nothing; the rest still move. The admin's side is left as it is.
3. Return `200 { data: { deleted, failed } }`.

**Bulk restore — `POST /restore`**, body `{ items }`, any type.

1. Validate with `allItemsSchema` → `400` as above.
2. Each distinct item in its own transaction, so a failure leaves the others restored. A `404` or `409` puts the item in `failed` with its message; any other error is the generic `500`.
   - `post` (`lib/restore.js` → `restorePost`, which Restore a Post also uses): deleted in the last 30 days on an active website of theirs → `post.restored` and `deletedAt` cleared; else "Post not found."
   - `gallery` (`restoreGallery`): deleted in the last 30 days on an active website of theirs that has Photo Galleries (not removed), else "Gallery not found."; then one Serializable transaction, retried on a clash like Create a Gallery (`lib/galleryNames.js`, `lib/retry.js`): no other gallery on the website that isn't deleted has its name, in any case, else "A gallery with this name already exists."; `gallery.restored` and `deletedAt` cleared. It keeps its `status`, `placement` and images; `publishAt` was cleared by the delete.
   - `staffProfile` (`restoreOrderedItem`, shared with FAQs): deleted in the last 30 days on an active website of theirs that has Staff Profiles (not removed), else "Staff profile not found."; then one Serializable transaction, retried on a clash like Create: the website has fewer than 15 profiles that aren't deleted, else "A website can have at most 15 staff profiles."; `staff_profile.restored`, `deletedAt` cleared, and `position` set after the website's last profile, so it comes back last. It keeps its `status`, photo, links and portfolio.
   - `faq` (`restoreOrderedItem`): as a staff profile, on a website that has FAQs (not removed), else "FAQ not found."; fewer than 25 FAQs, else "A website can have at most 25 FAQs."; `faq.restored`, `deletedAt` cleared, and last in the order. It keeps its `status`.
   - `update`: their copy, update not withdrawn, `deleted_at` within the last 30 days → `notification.restored` and `deleted_at` cleared, `read_at` kept; else "Update not found."
   - `thread`: theirs, `owner_deleted_at` within the last 30 days → `thread.restored` and it cleared; else "Thread not found."
3. Return `200 { data: { restored, failed } }`, then, after commit, `revalidate` once per website a post, gallery, staff profile or FAQ was restored on, naming its first one (`{ postId }`, `{ galleryId }`, `{ staffProfileId }` or `{ faqId }`).

The restores and the upload cleanup share the cutoff, so a post, gallery or staff profile that can be restored still has its images.

---

## Public

### Website Fetches Posts — `GET /api/public/posts`

Called **server-side** by a client's website (at build/regeneration time) with `Authorization: Bearer <apiKey>`. The key must never be exposed in the client website's browser code.

`requireApiKey` resolves `req.website`. Return that website's **published** posts (never a deleted one, and none while its posts ability is turned off), newest `createdAt` first, as `PublicPost` (API Contract → Notes), each with its body in order. No cookie, no CSRF header, no CORS needed (server-to-server).

### Website Fetches a Gallery — `GET /api/public/galleries/:slug`

Called server-side by a client's website with its API key, like the posts route. Returns the website's **published** gallery with that slug (never a draft, a deleted one, another website's, or any while its galleries ability is turned off or removed: all `404` "Gallery not found."), as `PublicGallery`, its images in order. A crop's `src` is the stored image's URL with a Cloudinary crop transformation after `/image/upload/` (`lib/cloudinary.js` → `croppedSrc`, `docs/setup.md` → Gallery crops), and its `width` and `height` are the crop's.

### Website Fetches Its Staff Profiles — `GET /api/public/staffProfiles` and `GET /api/public/staffProfiles/:slug`

Called server-side with the API key, like the posts route, and counted in the same rate limit. The list returns the website's **published** staff profiles (never a draft or a deleted one) in the site owner's order, as `PublicStaffProfileSummary`, without portfolios; it is `[]` unless the website's Staff Profiles ability is `live`, turned on and not removed. One profile by its `slug` returns `PublicStaffProfile` with its portfolio in order, or `404` "Staff profile not found." (a draft, a deleted one, another website's, or while the ability isn't live and on). The photo's `src` is cropped to its frame by `croppedSrc`, as a gallery crop is. A website holds at most 15 profiles, so the list is never paged.

### Website Fetches Its FAQs — `GET /api/public/faqs`

Called server-side with the API key, like the posts route, and counted in the same rate limit. Returns the website's **published** FAQs (never a draft or a deleted one) in the site owner's order, as `PublicFaq`, the `answer` as stored for the website to render with its paragraph formatting; it is `[]` unless the website's FAQs ability is `live`, turned on and not removed. A website holds at most 25 FAQs, so the list is never paged.

How the client website uses these is specced in the client guide, `client-kit`'s `docs/cms/` (`posts.md`, `galleries.md`, `staff-profiles.md` and `faqs.md`, on the base `client-website.md`), synced unchanged into each client repo. The end-to-end test against a client website is `docs/client-website-test.md`.

### Website Sends a Contact Message — `POST /api/public/contact`

Called **server-side** by a client's website when a visitor sends its contact form, with its API key and `X-CSRF-Protection: 1` (API Contract → Notes). `requireApiKey` resolves `req.website`.

1. `websiteContactRateLimit` (20 per hour per website), then the body is read, up to 5 MB.
2. Validate with `validation/contact.js` → `websiteContactSchema` → `400` with `fields`. Each photo is checked by its bytes and named by the backend.
3. One transaction: save the `website_inquiry` (its `websiteId` from the key, never the body; `extras` without the blank ones, `null` when none are left; `imageCount`, never the photos), and write `website_inquiry.received` (Audit Log).
4. Return `201 { data: { received: true } }`, then call `sendWebsiteInquiryEmail(inquiryId, images)` (Website Inquiry Emails), not awaited. The photos reach it only in memory.

No revalidation: nothing the website shows has changed.

### Health — `GET /api/health`

Returns `200 { data: { ok: true } }`. No auth. Render's health check (`render.yaml`) uses it to decide when a new deploy can take traffic.

---

## Audit Log

`lib/audit.js` writes one append-only `audit_event` row per sign-in, sign-out and change: who (`actorId`, plus `actorEmail` so a row reads at a glance), what (`action`), to what (`targetType`, `targetId`), from where (`ip`) and when. The schema is in `docs/setup.md`; retention and how it is used are in `docs/security.md`.

- An event for a database change is written with the transaction client, **inside the same `$transaction`** as the change, so a saved change always has its event and a rolled-back one leaves none. Routes that would otherwise do a single write (Link a Website's existing-website path, Draft / Publish, Delete a Post, Restore a Post, their gallery twins, and the ability routes) use a transaction for this.
- The only routes that read audit rows are the admin's Get Audit Events and Get Audit Event Months. Nothing edits or deletes them through the API.
- `metadata` never holds a key, secret, token, Google credential, header or post content, nor an update's or a thread's title, subject, body or message. Reading an update or a thread isn't audited; deleting or restoring one is, with the viewer as the actor, one event per item a bulk delete or restore moved.

| `action`                                            | Written by                                                                         | `actorId`                     | `actorEmail`                                           | Target            | `metadata`                                           |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------ | ----------------- | ---------------------------------------------------- |
| `auth.login_succeeded`                              | Login                                                                              | the account                   | the account's email                                    | —                 | —                                                    |
| `auth.login_failed`                                 | Login                                                                              | the account if found, or null | the Google-verified email, or null for `invalid_token` | —                 | `{ reason }`                                         |
| `auth.logout`                                       | Logout (cookie verified)                                                           | the account                   | the account's email                                    | —                 | —                                                    |
| `account.created`                                   | Create an Account                                                                  | the admin                     | the admin's email                                      | `account`         | `{ websiteId }`                                      |
| `website.created`                                   | Create an Account, Link a Website (new website path)                               | the admin                     | the admin's email                                      | `website`         | —                                                    |
| `website.linked`                                    | Create an Account, Link a Website (both paths)                                     | the admin                     | the admin's email                                      | `account`         | `{ websiteId }`                                      |
| `post.created` / `post.updated`                     | Create a Post, Edit a Post, Set a Post's Publish Date                              | the site owner                | the site owner's email                                 | `post`            | `{ websiteId }`                                      |
| `post.drafted` / `post.published`                   | Draft / Publish; Scheduled Publish (`post.published`)                              | the site owner, or null       | the site owner's email, or null                        | `post`            | `{ websiteId }`, plus `scheduled: true` from the job |
| `post.deleted`                                      | Delete a Post                                                                      | the site owner                | the site owner's email                                 | `post`            | `{ websiteId }`                                      |
| `post.restored`                                     | Restore a Post, bulk restore (a post)                                              | the site owner                | the site owner's email                                 | `post`            | `{ websiteId }`                                      |
| `gallery.created` / `gallery.updated`               | Create a Gallery, Edit a Gallery, Set a Gallery's Publish Date                     | the site owner                | the site owner's email                                 | `gallery`         | `{ websiteId }`                                      |
| `gallery.drafted` / `gallery.published`             | Draft / Publish a Gallery; Scheduled Publish (`gallery.published`)                 | the site owner, or null       | the site owner's email, or null                        | `gallery`         | `{ websiteId }`, plus `scheduled: true` from the job |
| `gallery.deleted`                                   | Delete a Gallery, Remove (Abilities)                                               | the site owner                | the site owner's email                                 | `gallery`         | `{ websiteId }`                                      |
| `gallery.restored`                                  | Bulk restore (a gallery); Add (Abilities), within 30 days of a removal             | the site owner                | the site owner's email                                 | `gallery`         | `{ websiteId }`                                      |
| `gallery.requested`                                 | Request a Gallery                                                                  | the site owner                | the site owner's email                                 | `gallery`         | `{ websiteId }`                                      |
| `gallery.request_updated`                           | Edit a Gallery's Request                                                           | the site owner                | the site owner's email                                 | `gallery`         | `{ websiteId }`                                      |
| `gallery.live`                                      | Set a Gallery Live                                                                 | the admin                     | the admin's email                                      | `gallery`         | `{ websiteId }`                                      |
| `staff_profile.created` / `staff_profile.updated`   | Create, Edit or Set Publish Date (Staff Profiles)                                  | the site owner                | the site owner's email                                 | `staffProfile`    | `{ websiteId }`                                      |
| `staff_profile.drafted` / `staff_profile.published` | Draft / Publish (Staff Profiles); Scheduled Publish (`staff_profile.published`)    | the site owner, or null       | the site owner's email, or null                        | `staffProfile`    | `{ websiteId }`, plus `scheduled: true` from the job |
| `staff_profile.deleted`                             | Delete (Staff Profiles), Remove (Abilities)                                        | the site owner                | the site owner's email                                 | `staffProfile`    | `{ websiteId }`                                      |
| `staff_profile.restored`                            | Bulk restore (a staff profile); Add (Abilities), within 30 days of a removal       | the site owner                | the site owner's email                                 | `staffProfile`    | `{ websiteId }`                                      |
| `staff_profiles.reordered`                          | Order (Staff Profiles)                                                             | the site owner                | the site owner's email                                 | `website`         | `{ websiteId }`                                      |
| `faq.created` / `faq.updated`                       | Create or Edit (FAQs)                                                              | the site owner                | the site owner's email                                 | `faq`             | `{ websiteId }`                                      |
| `faq.drafted` / `faq.published`                     | Draft / Publish (FAQs)                                                             | the site owner                | the site owner's email                                 | `faq`             | `{ websiteId }`                                      |
| `faq.deleted`                                       | Delete (FAQs), Remove (Abilities)                                                  | the site owner                | the site owner's email                                 | `faq`             | `{ websiteId }`                                      |
| `faq.restored`                                      | Bulk restore (an FAQ); Add (Abilities), within 30 days of a removal                | the site owner                | the site owner's email                                 | `faq`             | `{ websiteId }`                                      |
| `faqs.reordered`                                    | Order (FAQs)                                                                       | the site owner                | the site owner's email                                 | `website`         | `{ websiteId }`                                      |
| `ability.added`                                     | Add (Abilities); a new website's posts ability (Create an Account, Link a Website) | the site owner, or the admin  | their email                                            | `ability`         | the state, below                                     |
| `ability.requested`                                 | Request form (posts, staff profiles, FAQs)                                         | the site owner                | the site owner's email                                 | `ability`         | the state                                            |
| `ability.request_updated`                           | Edit the request form                                                              | the site owner                | the site owner's email                                 | `ability`         | the state                                            |
| `ability.request_cleared`                           | No longer written (older rows: Delete a Post cleared a `requested` placement)      | the site owner                | the site owner's email                                 | `ability`         | the state                                            |
| `ability.live`                                      | Set an Ability Live                                                                | the admin                     | the admin's email                                      | `ability`         | the state                                            |
| `ability.turned_on` / `ability.turned_off`          | On / Off                                                                           | the site owner                | the site owner's email                                 | `ability`         | the state                                            |
| `notification.sent`                                 | Send an Update; Set an Ability Live and Set a Gallery Live (automatic)             | the admin                     | the admin's email                                      | `notification`    | `{ recipientCount, kind }`                           |
| `notification.updated` / `notification.withdrawn`   | Edit an Update, Withdraw an Update                                                 | the admin                     | the admin's email                                      | `notification`    | —                                                    |
| `thread.started`                                    | Start a thread (either side)                                                       | the site owner or the admin   | their email                                            | `thread`          | —                                                    |
| `thread.replied`                                    | Reply in a thread (either side)                                                    | the site owner or the admin   | their email                                            | `thread`          | —                                                    |
| `notification.deleted` / `notification.restored`    | Bulk delete or restore (an update, either side's mailbox)                          | the site owner or the admin   | their email                                            | `notification`    | —                                                    |
| `thread.deleted` / `thread.restored`                | Bulk delete or restore (a thread, either side's mailbox)                           | the site owner or the admin   | their email                                            | `thread`          | —                                                    |
| `ability.removed` / `ability.restored`              | Remove, Add (Abilities)                                                            | the site owner                | the site owner's email                                 | `ability`         | the state                                            |
| `inquiry.received`                                  | Contact form                                                                       | null                          | null                                                   | `inquiry`         | —                                                    |
| `website_inquiry.received`                          | A website's contact form                                                           | null                          | null                                                   | `website_inquiry` | `{ websiteId, imageCount }`                          |

An ability event's `metadata` is the ability's whole state after the change: `{ websiteId, kind, status, turnedOn, placement, removed }`. The log alone can then rebuild every ability's history, one row per change, for analytics (issue #83, planned for later). The request note is the site owner's own text and is never in it.

Audit rows are never rewritten, so older rows keep earlier names and shapes: a post's status change may be `post.archived` (now `post.drafted`) or `post.activated` (now `post.published`), an ability event may have no `placement`, and a gallery's request message may have written `ability.requested` with the status `requested`.

An inquiry has no actor: the sender isn't an account, and the email they typed is unverified, so it is never `actorEmail`. Its `ip` is the sender's, and each inquiry shows on the Audit Events page, which is the only place inquiries are listed until a screen exists (the rows are read with SQL). A website's contact message has no actor either, and its `ip` is the website's server, not the visitor's.

A scheduled publish has no actor and no `ip`: the job wrote it, not a person. Its `metadata` carries `scheduled: true`, so the Audit Events page can show it as scheduled.

`actorEmail` is a copy of the email at the time of the event, and only ever a verified one: a Google token that fails verification records none.

## Scheduled Publish

`services/publishScheduled.js`, run by `npm run publish:scheduled` (`scripts/publishScheduled.js`): a Render cron job in production every 15 minutes; locally and on staging, by hand (`docs/deploy.md`). Each run:

1. Finds the drafts whose `publishAt` has passed and that aren't deleted, posts, then galleries, then staff profiles.
2. For each, in its own transaction: sets `status` to `published`, clears `publishAt` and sets `publishedAt` to the run's time, guarded by the same conditions, so an item the site owner published, deleted or rescheduled since it was found is skipped. Then it writes `post.published`, `gallery.published` or `staff_profile.published` with no actor and `{ websiteId, scheduled: true }` (Audit Log).
3. Calls `revalidate` for each published item, `{ postId }`, `{ galleryId }` or `{ staffProfileId }`, and waits for the calls before exiting.

It is safe to re-run or overlap: an item already published no longer matches. A website's ability being off or not yet live, or a gallery not yet placed, doesn't stop the publish; the public routes keep such items hidden as they do any published one.

## Revalidation

`services/revalidate.js` exports `revalidate(websiteId, changed)`, where `changed` is `{ postId }`, `{ galleryId }`, `{ staffProfileId }`, `{ faqId }` or `{ ability }`. It takes ids, not a website object, so the webhook secret is only ever selected inside the service. It tells a client's website to regenerate its page after a post, gallery, staff profile or FAQ changes, the staff profiles or FAQs are reordered, or an ability is turned on or off, removed or restored, so the change appears live within moments.

- Called after a **successful, committed** create, edit, status change, delete or restore of a post, gallery, staff profile or FAQ, after the staff profiles or FAQs are reordered or several are created at once (`{ ability: 'staffProfiles' }` or `{ ability: 'faqs' }`, since the whole team page or FAQ section changes), after a scheduled publish, after an ability is turned on or off, removed or restored, and after the admin sets Staff Profiles or FAQs live. Never inside the transaction.
- After a gallery or staff profile is created or edited (one or a batch), its crops are made in Cloudinary first (`services/createCrops.js`, `docs/setup.md` → Gallery crops), and the website is revalidated once they exist or failed, so the page it regenerates finds them made. A crop Cloudinary fails to make is logged with the website id and reported to Sentry as a warning grouped per website, and revalidation still runs: the crop is then made on its first visit, slower but right.
- Fire-and-forget: the route responds to the site owner without waiting for it. The service catches and logs every error itself and never rejects, so a failure can never throw into the request; routes call it after `res.json(...)` without `await`.
- Skip entirely if `website.active === false`.
- Decrypt `webhook_secret_encrypted` with `lib/crypto.js`, then:
  `POST {website.url}/api/revalidate` with headers `Authorization: Bearer <webhookSecret>` and `Content-Type: application/json`, body `{ "websiteId": "...", "postId": "..." }` for a post, `{ "websiteId": "...", "galleryId": "..." }` for a gallery, `{ "websiteId": "...", "staffProfileId": "..." }` for a staff profile, `{ "websiteId": "...", "faqId": "..." }` for an FAQ, or `{ "websiteId": "...", "ability": "posts" | "galleries" | "staffProfiles" | "faqs" }` for an ability, timeout 5 seconds (`AbortSignal.timeout(5000)`).
- Non-2xx response, timeout or network error → log the website id and status, and report the same line to Sentry as a warning grouped per website (production only, `lib/sentry.js` → `reportWarning`). **Never** log or report the secret, the URL, the Authorization header or the request headers.
- A client website's `/api/revalidate` route must not require `postId` (nor `galleryId`, `staffProfileId` or `faqId`): it revalidates its whole `cms` tag whatever the body names (Stevie The Dog's route ignores the body).
- The client-website side of this call (the `/api/revalidate` route that receives it) is specced in the client guide (`client-kit`'s `docs/cms/client-website.md` → The revalidate route, synced into each client repo).

## Request Emails

`services/requestEmail.js` exports `sendRequestEmail(websiteId, { siteOwnerId, abilityId | galleryId, isUpdate })`. It emails the administrator each time a site owner sends or edits a request message (the posts, Staff Profiles or FAQs request form, or a gallery's message), so the admin hears of it without watching the dashboard. The approval that follows happens outside the Client Portal: the administrator replies with a styling mock-up, the client approves in that thread, and the administrator sets the ability `live` on the dashboard. No email is sent when an ability goes live.

- **Provider:** Resend, `POST https://api.resend.com/emails` with `Authorization: Bearer <RESEND_API_KEY>`, called only from the backend (native `fetch`, no SDK), timeout 5 seconds.
- **From** `3D Web Dev <notifications@3dwebdev.com>`, **to** every active admin account, **Reply-To** the site owner's email, so the administrator's reply goes straight to them. `3dwebdev.com` receives no mail, so the from address is never replied to. Every address is read from the database by id, never from a request.
- **Content, plain text:** the subject `New request: Posts on <website>`, `New request: Staff Profiles on <website>`, `New request: FAQs on <website>` or `Updated request: Photo Galleries "<gallery name>" on <website>` (line breaks replaced by spaces), then who asked, the note under "Where it should go:", "Reply to this email to send <site owner> the mock-up." and `https://3dwebdev.com/admin`. Never an id, post or gallery content, a secret, or any other link.
- **After commit, fire-and-forget**, like Revalidation: the route responds first and doesn't await it, and it catches every error itself, so a failed email never affects the site owner's request. The note stays on the admin dashboard (`GET /api/admin/accounts`), so a lost email loses nothing.
- **Production only:** with `RESEND_API_KEY` empty (locally, in tests and on staging) nothing is sent.
- **Failure** (non-2xx, timeout, network error): log the website id and the status or error name, and report the same line to Sentry as a warning grouped per website (`lib/sentry.js` → `reportWarning`). **Never** log or report the key, an email address or the note.

## Inquiry Emails

`services/inquiryEmail.js` exports `sendInquiryEmails(inquiryId)`, called by the contact form (`POST /api/contact`) once the inquiry is saved. It sends two emails through Resend (`lib/resend.js`, the same call as Request Emails: the key, the URL and the 5 second timeout live there only).

- **To the administrator:** to every active admin account, from `3D Web Dev <notifications@3dwebdev.com>`, **Reply-To the sender's email**, so the administrator answers with Reply. Plain text: the subject `New inquiry: <business>` (line breaks replaced by spaces), then the name, business, email and the starting point as its sentence, the goal under "What they want their site to do:", and "Reply to this email to answer <name>.". Never an id. **HTML** beside the text, in the shared look (Email HTML below): the heading `New inquiry from <business>`, Name, Business, Email and Starting from as rows, the goal under "What they want their site to do", and the same last line.
- **Confirmation to the sender:** from the same address, with **no Reply-To**: `3dwebdev.com` receives no mail, and the text says so. It is fixed text that repeats nothing the sender typed (not even their name), so the form can't be used to send someone else a message. The same words are also sent as HTML in the shared look (Email HTML below), headed "Thanks for getting in touch", with `3dwebdev.com` as a link:

  ```
  Subject: Thanks for getting in touch

  Thanks for reaching out to 3D Web Dev. Your message has been sent, and I'll reply to you soon.

  This address doesn't receive replies.

  Rich
  3D Web Dev
  https://3dwebdev.com
  ```

- **One confirmation per address a day:** when another inquiry from the same email was saved in the 24 hours before this one, no confirmation is sent (the administrator's email still is), so someone sending from many addresses can't fill a stranger's inbox.
- **After commit, fire-and-forget,** like Request Emails: the route answers `201` first and doesn't await it, it catches every error itself, and each email fails on its own. The inquiry row is already saved, so a lost email loses nothing.
- **Production only:** with `RESEND_API_KEY` empty (locally, in tests and on staging) nothing is sent.
- **Failure** (non-2xx, timeout, network error, a database error): log the inquiry id and the status or error name, and report the same line to Sentry as a warning (`lib/sentry.js` → `reportWarning`). **Never** log or report the key, an email address, a name or the message.

## Website Inquiry Emails

`services/websiteInquiryEmail.js` exports `sendWebsiteInquiryEmail(inquiryId, images)`, called by `POST /api/public/contact` once the message is saved. It sends one email through Resend (`lib/resend.js`, as the other emails), with a 15 second timeout when photos are attached.

- **To** every active site owner account linked to the website, from `3D Web Dev <notifications@3dwebdev.com>`, **Reply-To the visitor's email**, so the site owner answers with Reply. Every address but the Reply-To is read from the database by id. No email when the website has no active site owner: the message is still saved.
- **Content, plain text:** the subject `New message for <website> from <name>` (line breaks replaced by spaces), then `Name:`, `Email:`, each extra as `<label>: <value>`, the message under "Message:", "Photos attached: N" when there are any, and "Reply to this email to answer <name>.". Never an id or a link: the site owner answers with Reply.
- **Content, HTML,** sent beside the text, which stays the fallback: the same content in the shared look (Email HTML below), headed `New message for <website>`, with Name, Email and each extra as label and value rows of a table, in the order sent.
- **Photos** are Resend `attachments` (`photo-1.jpg` and so on, base64). They are held in memory from the request to this call only, never written to the database, a log or storage.
- **No email to the visitor.**
- **After commit, fire-and-forget,** like the other emails: the route answers `201` first and doesn't await it, and it catches every error itself.
- **Production only:** with `RESEND_API_KEY` empty (locally, in tests and on staging) nothing is sent.
- **Failure** (non-2xx, timeout, network error, a database error): log the inquiry id and the status or error name, and report the same line to Sentry as a warning (`lib/sentry.js` → `reportWarning`). **Never** log or report the key, an email address, a name, the message, an extra or a photo.

## Email HTML

`lib/emailHtml.js` holds the look the inquiry emails share (both kinds, and the confirmation), styled like the 3D Web Dev landing page. Each email's plain text stays its fallback.

- **Look:** near-black with gold labels, the same in light and dark mode, Syne and Barlow Semi Condensed with Arial as the fallback. Inline styles and a table layout only, since mail apps drop most other CSS.
- **The wordmark** is an image, `https://api.3dwebdev.com/email/wordmark.png?v=2` (Syne Bold, drawn at twice its shown 141 × 54), since most mail apps load no web fonts; its alt text is "3D | WD". It is a padded tile in the card's colour, because Gmail on iPhone inverts an email's colours in dark mode but never an image: there it reads as a badge on a light page, and on the dark email it blends in, its letters where the row's padding puts them. `v` goes up whenever the file changes, since mail apps and Gmail's image proxy cache by address. The API serves it from `assets/email/` at `GET /email/wordmark.png`, outside `/api` and the API Contract, with `Cross-Origin-Resource-Policy: cross-origin` so mail apps can load it. Emails are only sent in production, so the address is production's.
- **Links:** the sender's email is the one link in an inquiry email, a `mailto:` in the text's colour with no underline; the confirmation's one link is `3dwebdev.com`. Mail apps make links of their own from addresses and phone numbers in their default blue, so the page also sets `format-detection` off and recolours those links to the text around them (Apple Mail, the Gmail apps, Samsung). No other link and no other image.
- **Escaping:** every value a sender typed, and a website's name, is HTML-escaped.
