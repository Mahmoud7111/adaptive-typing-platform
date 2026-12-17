/**
 * Nodemailer SMTP transport factory supporting both local Mailpit (port 1025,
 * unauthenticated) and production SMTP providers (implicit TLS on 465 or
 * STARTTLS on 587 with authentication).
 */
import nodemailer from 'nodemailer';

/**
 * Builds Nodemailer transport options from validated environment configuration.
 * Enforces STARTTLS (`requireTLS`) when authenticating against non-465 remote
 * SMTP hosts so credentials are never transmitted in plaintext.
 *
 * @param {object} config Validated server environment configuration.
 * @returns {object} Nodemailer SMTP transport configuration object.
 */
export function buildTransportOptions(config = {}) {
  const host = config.SMTP_HOST ?? 'localhost';
  const port = Number(config.SMTP_PORT ?? 1025);
  const secure =
    config.SMTP_SECURE === 'true'
      ? true
      : config.SMTP_SECURE === 'false'
        ? false
        : port === 465;

  const hasAuth = Boolean(config.SMTP_USER);
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === 'mailpit';

  return {
    host,
    port,
    secure,
    ...(hasAuth
      ? {
          auth: {
            user: config.SMTP_USER,
            pass: config.SMTP_PASSWORD ?? '',
          },
        }
      : {}),
    // Require STARTTLS when sending credentials to an external SMTP server on 587/etc.
    ...(hasAuth && !secure && !isLocalHost ? { requireTLS: true } : {}),
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  };
}

/**
 * Creates a callable `sendMail(message)` function backed by Nodemailer,
 * with a `.verify()` helper attached for SMTP health/configuration checks.
 *
 * @param {object} config Validated server environment configuration.
 * @param {object} [options] Optional test overrides.
 * @param {Function} [options.createTransport=nodemailer.createTransport] Injectable transport factory.
 * @returns {Function} Callable mail sender with `.verify()` and `.close()` helpers.
 */
export function createMailer(config = {}, { createTransport = nodemailer.createTransport } = {}) {
  const transport = createTransport(buildTransportOptions(config));

  const sendMail = (message) =>
    transport.sendMail({
      from: config.MAIL_FROM ?? 'TypeFlow <no-reply@typeflow.local>',
      ...message,
    });

  sendMail.verify = () => transport.verify();
  sendMail.close = () => (typeof transport.close === 'function' ? transport.close() : undefined);

  return sendMail;
}
