// Emails a client website's contact message, photos attached, to its site owners through
// lib/resend.js. Fire-and-forget: it never rejects, and sends nothing without RESEND_API_KEY.
const prisma = require('../prisma');
const { failureReason, isEmailOn, sendEmail } = require('../lib/resend');
const { reportWarning } = require('../lib/sentry');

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
const COPY_FONT = "Barlow, Arial, 'Helvetica Neue', Helvetica, sans-serif";
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Logged with the inquiry id only, never an address, a name, the message or a photo.
function emailFailed(inquiryId, reason) {
  const message = `Website inquiry email failed for inquiry ${inquiryId}: ${reason}`;
  console.error(message);
  reportWarning(message, ['website-inquiry-email']);
}

// Plain text, the fallback: who wrote, the form's own extra questions in the order sent, then the
// message.
function composeText(inquiry) {
  const lines = [`Name: ${inquiry.name}`, `Email: ${inquiry.email}`];
  for (const extra of inquiry.extras ?? []) lines.push(`${extra.label}: ${extra.value}`);
  if (inquiry.message) lines.push('', 'Message:', inquiry.message);
  if (inquiry.imageCount > 0) lines.push('', `Photos attached: ${inquiry.imageCount}`);
  lines.push('', `Reply to this email to answer ${inquiry.name}.`, '');
  return lines.join('\n');
}

// Every value the visitor sent, and the website's name, goes through this before it enters the
// HTML.
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

function detailRow(label, valueHtml) {
  return `<tr>
<td valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid ${LINE};font-family:${LABEL_FONT};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${ACCENT};width:38%;">${escapeHtml(label)}</td>
<td valign="top" style="padding:10px 0;border-bottom:1px solid ${LINE};font-family:${COPY_FONT};font-size:16px;line-height:1.5;color:${BODY_TEXT};word-break:break-word;">${valueHtml}</td>
</tr>`;
}

// The same content as the text, styled like the 3D Web Dev landing page: near-black with gold
// labels in both light and dark mode, a table layout and inline styles only, since mail apps drop
// most other CSS. The wordmark is text, so it shows when images are blocked. No links: the site
// owner answers with Reply, which goes to the visitor.
function composeHtml(inquiry, websiteName) {
  const rows = [
    detailRow('Name', escapeHtml(inquiry.name)),
    detailRow('Email', escapeHtml(inquiry.email)),
    ...(inquiry.extras ?? []).map((extra) => detailRow(extra.label, escapeHtml(extra.value))),
  ];
  const message = inquiry.message
    ? `<p style="margin:28px 0 8px;font-family:${LABEL_FONT};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${ACCENT};">Message</p>
<p style="margin:0;font-family:${COPY_FONT};font-size:16px;line-height:1.6;color:${BODY_TEXT};word-break:break-word;">${escapeHtml(inquiry.message).replace(/\r?\n/g, '<br>')}</p>`
    : '';
  const photos =
    inquiry.imageCount > 0
      ? `<p style="margin:24px 0 0;font-family:${COPY_FONT};font-size:15px;color:${DIM_TEXT};">Photos attached: ${inquiry.imageCount}</p>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400&family=Syne:wght@700&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background-color:${BACKGROUND};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BACKGROUND}" style="background-color:${BACKGROUND};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARD}" style="width:100%;max-width:600px;background-color:${CARD};border:1px solid ${LINE};">
<tr><td style="padding:24px 32px;border-bottom:2px solid ${LINE};font-family:${LABEL_FONT};font-size:26px;font-weight:700;word-spacing:-0.12em;color:${FOREGROUND};">3D | WD</td></tr>
<tr><td style="padding:28px 32px 32px;">
<h1 style="margin:0 0 20px;font-family:${LABEL_FONT};font-size:22px;font-weight:700;letter-spacing:-0.02em;color:${FOREGROUND};">New message for ${escapeHtml(websiteName)}</h1>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows.join('\n')}
</table>
${message}
${photos}
<p style="margin:32px 0 0;font-family:${COPY_FONT};font-size:15px;color:${DIM_TEXT};">Reply to this email to answer ${escapeHtml(inquiry.name)}.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

function composeWebsiteInquiryEmail(inquiry, websiteName) {
  return {
    subject: `New message for ${websiteName} from ${inquiry.name}`,
    text: composeText(inquiry),
    html: composeHtml(inquiry, websiteName),
  };
}

// `images` are the photos as the route validated them, [{ filename, content }]: they reach the
// email only from memory and are never stored.
async function sendWebsiteInquiryEmail(inquiryId, images) {
  if (!isEmailOn()) return;
  try {
    const inquiry = await prisma.websiteInquiry.findUnique({
      where: { id: inquiryId },
      select: {
        name: true,
        email: true,
        message: true,
        extras: true,
        imageCount: true,
        website: {
          select: {
            websiteName: true,
            accountWebsites: {
              where: { account: { role: 'site_owner', active: true } },
              select: { account: { select: { email: true } } },
            },
          },
        },
      },
    });
    const owners = inquiry.website.accountWebsites.map((link) => link.account.email);
    if (owners.length === 0) return;

    const response = await sendEmail({
      to: owners,
      replyTo: inquiry.email,
      ...composeWebsiteInquiryEmail(inquiry, inquiry.website.websiteName),
      attachments: images,
    });
    if (!response.ok) emailFailed(inquiryId, `HTTP ${response.status}`);
  } catch (err) {
    // A timeout, a network failure or a database error: its name only for a database error, since
    // its message can quote the visitor's email.
    emailFailed(inquiryId, failureReason(err));
  }
}

module.exports = sendWebsiteInquiryEmail;
