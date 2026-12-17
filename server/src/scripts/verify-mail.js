/**
 * Verifies SMTP connectivity (local Mailpit or production SMTP) using the
 * validated server environment without logging credentials.
 *
 * Usage:
 *   node server/src/scripts/verify-mail.js
 *   node server/src/scripts/verify-mail.js --to recipient@example.com
 */
import { loadEnvironment, redactEnvironment } from '../config/env.js';
import { createMailer } from '../integrations/mailer/index.js';
import { verificationEmail } from '../integrations/mailer/templates.js';

function parseRecipient(argv) {
  const index = argv.indexOf('--to');
  if (index === -1) {
    return null;
  }
  const value = argv[index + 1];
  return typeof value === 'string' && value.includes('@') ? value.trim() : null;
}

async function main() {
  const config = loadEnvironment();
  const safe = redactEnvironment(config);
  const recipient = parseRecipient(process.argv.slice(2));
  const mailer = createMailer(config);

  console.log(
    `[mail:verify] host=${safe.SMTP_HOST} port=${safe.SMTP_PORT} secure=${safe.SMTP_SECURE} auth=${safe.SMTP_AUTH_CONFIGURED}`,
  );

  try {
    await mailer.verify();
    console.log('[mail:verify] SMTP connection and handshake verified.');

    if (recipient) {
      const sampleUrl = new URL('/verify-email?token=smoke-test-only', config.CLIENT_URL);
      const info = await mailer({
        to: recipient,
        ...verificationEmail({ url: sampleUrl, name: 'TypeFlow Admin' }),
      });
      console.log(`[mail:verify] Test email accepted (messageId=${info?.messageId ?? 'ok'}).`);
    }
  } finally {
    mailer.close();
  }
}

main().catch((error) => {
  console.error(`[mail:verify] Failed: ${error?.message ?? 'Unknown SMTP error'}`);
  process.exitCode = 1;
});
