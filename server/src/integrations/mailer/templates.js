/**
 * Plain-text and HTML email templates for TypeFlow account verification,
 * password reset, and email-change confirmation flows.
 * All dynamic values are HTML-escaped so user names never inject markup.
 */

/**
 * Escapes HTML special characters for safe interpolation inside email templates.
 *
 * @param {string} value Raw string value.
 * @returns {string} HTML-escaped string.
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function greeting(name) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  return trimmed ? `Hi ${trimmed},` : 'Hi there,';
}

function renderHtmlLayout({ title, intro, actionLabel, url, expiryNote, footerNote }) {
  const safeTitle = escapeHtml(title);
  const safeIntro = escapeHtml(intro);
  const safeAction = escapeHtml(actionLabel);
  const safeUrl = escapeHtml(url);
  const safeExpiry = escapeHtml(expiryNote);
  const safeFooter = escapeHtml(footerNote);

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:Segoe UI,Arial,sans-serif;color:#0f172a;">',
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">',
    '    <tr><td style="background:#1e3a5f;padding:18px 24px;color:#ffffff;font-size:18px;font-weight:700;">TypeFlow</td></tr>',
    '    <tr><td style="padding:24px;">',
    `      <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">${safeTitle}</h1>`,
    `      <p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#334155;">${safeIntro}</p>`,
    `      <p style="margin:0 0 20px;"><a href="${safeUrl}" style="display:inline-block;padding:11px 20px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">${safeAction}</a></p>`,
    `      <p style="margin:0 0 10px;font-size:13px;color:#475569;">${safeExpiry}</p>`,
    `      <p style="margin:0 0 16px;font-size:12px;color:#64748b;word-break:break-all;">If the button does not work, open this link:<br/>${safeUrl}</p>`,
    `      <p style="margin:0;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px;">${safeFooter}</p>`,
    '    </td></tr>',
    '  </table>',
    '</body>',
    '</html>',
  ].join('\n');
}

/**
 * Builds the verification email payload for a newly registered account.
 */
export function verificationEmail({ url, name = null }) {
  const link = String(url);
  return {
    subject: 'Verify your TypeFlow email',
    text: `${greeting(name)}\n\nVerify your email (valid for 24 hours):\n${link}\n\nIf you did not create a TypeFlow account, you can safely ignore this email.`,
    html: renderHtmlLayout({
      title: 'Verify your email address',
      intro: `${greeting(name)} Welcome to TypeFlow! Confirm your email address to activate your account and start practising.`,
      actionLabel: 'Verify email',
      url: link,
      expiryNote: 'This verification link is single-use and expires in 24 hours.',
      footerNote: 'If you did not create a TypeFlow account, you can safely ignore this email.',
    }),
  };
}

/**
 * Builds the password-reset email payload.
 */
export function passwordResetEmail({ url, name = null }) {
  const link = String(url);
  return {
    subject: 'Reset your TypeFlow password',
    text: `${greeting(name)}\n\nReset your password (valid for 1 hour):\n${link}\n\nIf you did not request a password reset, you can safely ignore this email.`,
    html: renderHtmlLayout({
      title: 'Reset your password',
      intro: `${greeting(name)} We received a request to reset your TypeFlow password. Use the button below to choose a new password.`,
      actionLabel: 'Reset password',
      url: link,
      expiryNote: 'This reset link is single-use and expires in 1 hour.',
      footerNote: 'If you did not request a password reset, your password has not been changed.',
    }),
  };
}

/**
 * Builds the confirmation email payload for a requested email-address change.
 */
export function emailChangeEmail({ url, name = null }) {
  const link = String(url);
  return {
    subject: 'Confirm your new TypeFlow email',
    text: `${greeting(name)}\n\nConfirm your new email (valid for 24 hours):\n${link}\n\nIf you did not request this email change, you can safely ignore this message.`,
    html: renderHtmlLayout({
      title: 'Confirm your new email address',
      intro: `${greeting(name)} Confirm this email address to finish updating your TypeFlow account.`,
      actionLabel: 'Confirm new email',
      url: link,
      expiryNote: 'This confirmation link is single-use and expires in 24 hours.',
      footerNote: 'If you did not request this change, your existing email remains active.',
    }),
  };
}
