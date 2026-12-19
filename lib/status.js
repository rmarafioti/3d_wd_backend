// The columns a post's, gallery's or staff profile's status sets, at create and on a draft /
// published change, shared by the routes and the scheduled publish job so the rules can't drift.

// Publishing a draft stamps publishedAt (when it went live) and clears its go-live date; setting
// published again on a published item keeps its publishedAt. Drafting clears publishedAt.
function toStatusData(status, currentStatus, now = new Date()) {
  if (status === 'draft') return { status, publishedAt: null };
  if (currentStatus === 'published') return { status, publishAt: null };
  return { status, publishAt: null, publishedAt: now };
}

// A new item's status columns: published now, or a draft with its go-live date, if any.
function toNewStatusData(status, publishAt, now = new Date()) {
  return { status, publishAt: publishAt ?? null, publishedAt: status === 'published' ? now : null };
}

module.exports = { toStatusData, toNewStatusData };
