// The HTML emails' shared look, styled like the 3D Web Dev landing page: the page shell with the
// wordmark, detail rows, text blocks, the sender's email link and the coloured link, all escaped.

// The landing page's colours (3d_wd's cinema theme) as hex, which every mail app reads, and its
// fonts with plain fallbacks for apps that load no web fonts (Gmail, Outlook).
const BACKGROUND = '#0f080b';
const CARD = '#1a1316';
const LINE = '#623440';
const ACCENT = '#c8a668';
const FOREGROUND = '#f6f6fa';
const BODY_TEXT = '#d8d6e0';
const DIM_TEXT = '#bcbac4';
const LABEL_FONT = "Syne, Arial, 'Helvetica Neue', Helvetica, sans-serif";
const COPY_FONT = "'Barlow Semi Condensed', Arial, 'Helvetica Neue', Helvetica, sans-serif";
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
// An image, since most mail apps load no web fonts and the text would fall back to Arial. The API
// serves it (app.js); emails are only sent in production, so the address is production's. The
// file is 2x its shown size, for sharp screens. It is a padded tile in the card's colour because
// Gmail on iPhone inverts an email's colours in dark mode but never an image, so there the tile
// reads as a badge on a light page. Its `v` changes with the file, since mail apps and Gmail's
// image proxy cache by address.
const WORDMARK_URL = 'https://api.3dwebdev.com/email/wordmark.png?v=2';
const WORDMARK_WIDTH = 141;
const WORDMARK_HEIGHT = 54;
// Mail apps turn addresses and phone numbers into links of their own in their default blue. These
// rules give those links the surrounding text's look: Apple Mail's, the Gmail apps' (which put a
// <u> before the body) and Samsung's.
const AUTO_LINK_STYLE = `a[x-apple-data-detectors], u + #body a, #MessageViewBody a {
color: inherit !important; text-decoration: none !important; font-size: inherit !important;
font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important;
}`;

// Every value a sender typed, and a website's name, goes through this before it enters the HTML.
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

function detailRow(label, valueHtml) {
  return `<tr>
<td valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid ${LINE};font-family:${LABEL_FONT};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${ACCENT};width:38%;">${escapeHtml(label)}</td>
<td valign="top" style="padding:10px 0;border-bottom:1px solid ${LINE};font-family:${COPY_FONT};font-size:16px;line-height:1.5;color:${BODY_TEXT};word-break:break-word;">${valueHtml}</td>
</tr>`;
}

function detailTable(rows) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows.join('\n')}
</table>`;
}

// A sender's address as our own link with an inline colour, which every app keeps, so no app
// paints it its default blue.
function emailLink(address) {
  return `<a href="mailto:${escapeHtml(encodeURI(address))}" style="color:${BODY_TEXT};text-decoration:none;">${escapeHtml(address)}</a>`;
}

// A gold label over a paragraph of what was typed, its line breaks kept.
function textBlock(label, text) {
  return `<p style="margin:28px 0 8px;font-family:${LABEL_FONT};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${ACCENT};">${escapeHtml(label)}</p>
<p style="margin:0;font-family:${COPY_FONT};font-size:16px;line-height:1.6;color:${BODY_TEXT};word-break:break-word;">${escapeHtml(text).replace(/\r?\n/g, '<br>')}</p>`;
}

// A paragraph of our own copy, already HTML.
function paragraph(html, { dim = false, top = 16 } = {}) {
  const color = dim ? DIM_TEXT : BODY_TEXT;
  return `<p style="margin:${top}px 0 0;font-family:${COPY_FONT};font-size:${dim ? 15 : 16}px;line-height:1.6;color:${color};">${html}</p>`;
}

function siteLink(url, words) {
  return `<a href="${escapeHtml(url)}" style="color:${ACCENT};text-decoration:none;">${escapeHtml(words)}</a>`;
}

// The whole email: near-black with gold labels in both light and dark mode, a table layout and
// inline styles only, since mail apps drop most other CSS. `heading` is plain text; `bodyHtml` is
// already HTML.
function composePage(heading, bodyHtml) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@400&family=Syne:wght@700&display=swap" rel="stylesheet">
<style>
${AUTO_LINK_STYLE}
</style>
</head>
<body id="body" style="margin:0;padding:0;background-color:${BACKGROUND};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BACKGROUND}" style="background-color:${BACKGROUND};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARD}" style="width:100%;max-width:600px;background-color:${CARD};border:1px solid ${LINE};">
<tr><td style="padding:10px 16px;border-bottom:2px solid ${LINE};"><img src="${WORDMARK_URL}" width="${WORDMARK_WIDTH}" height="${WORDMARK_HEIGHT}" alt="3D | WD" style="display:block;border:0;font-family:${LABEL_FONT};font-size:26px;font-weight:700;color:${FOREGROUND};"></td></tr>
<tr><td style="padding:28px 32px 32px;">
<h1 style="margin:0 0 20px;font-family:${LABEL_FONT};font-size:22px;font-weight:700;letter-spacing:-0.02em;color:${FOREGROUND};">${escapeHtml(heading)}</h1>
${bodyHtml}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

module.exports = {
  escapeHtml,
  detailRow,
  detailTable,
  emailLink,
  textBlock,
  paragraph,
  siteLink,
  composePage,
};
