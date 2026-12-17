/**
 * Unit tests for Nodemailer SMTP transport configuration, HTML/text email
 * templates, XSS escaping, and real SMTP wire delivery against a loopback mock.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { buildTransportOptions, createMailer } from '../../src/integrations/mailer/index.js';
import {
  emailChangeEmail,
  passwordResetEmail,
  verificationEmail,
} from '../../src/integrations/mailer/templates.js';

test('buildTransportOptions configures local Mailpit, STARTTLS 587, and implicit TLS 465', () => {
  const mailpit = buildTransportOptions({
    SMTP_HOST: 'localhost',
    SMTP_PORT: 1025,
    SMTP_SECURE: 'auto',
    SMTP_USER: '',
    SMTP_PASSWORD: '',
  });
  assert.equal(mailpit.secure, false);
  assert.equal(mailpit.auth, undefined);
  assert.equal(mailpit.requireTLS, undefined);

  const remoteStartTls = buildTransportOptions({
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: 587,
    SMTP_SECURE: 'auto',
    SMTP_USER: 'mailer@typeflow.app',
    SMTP_PASSWORD: 'app-password',
  });
  assert.equal(remoteStartTls.secure, false);
  assert.equal(remoteStartTls.requireTLS, true);
  assert.deepEqual(remoteStartTls.auth, {
    user: 'mailer@typeflow.app',
    pass: 'app-password',
  });

  const implicitTls = buildTransportOptions({
    SMTP_HOST: 'smtp.resend.com',
    SMTP_PORT: 465,
    SMTP_SECURE: 'auto',
    SMTP_USER: 'resend',
    SMTP_PASSWORD: 're_secret',
  });
  assert.equal(implicitTls.secure, true);
  assert.equal(implicitTls.requireTLS, undefined);
});

test('email templates render text + HTML with exact links and escape untrusted user names', () => {
  const url = 'https://typeflow.example/verify-email?token=abcdef123456';
  const maliciousName = '<script>alert("xss")</script>';

  const verify = verificationEmail({ url, name: maliciousName });
  assert.equal(verify.subject, 'Verify your TypeFlow email');
  assert.ok(verify.text.includes(url));
  assert.ok(verify.html.includes(url));
  assert.equal(verify.html.includes('<script>'), false);
  assert.ok(verify.html.includes('&lt;script&gt;'));

  const reset = passwordResetEmail({ url: 'https://typeflow.example/reset-password?token=123', name: 'Ada' });
  assert.equal(reset.subject, 'Reset your TypeFlow password');
  assert.ok(reset.text.includes('Hi Ada,'));
  assert.ok(reset.html.includes('Reset password'));

  const change = emailChangeEmail({ url, name: null });
  assert.equal(change.subject, 'Confirm your new TypeFlow email');
  assert.ok(change.text.includes('Hi there,'));
  assert.ok(change.html.includes('Confirm new email'));
});

test('createMailer verifies and delivers real SMTP messages over loopback', async () => {
  const receivedData = [];
  const server = net.createServer((socket) => {
    let readingData = false;
    let buffer = '';
    socket.write('220 localhost ESMTP Mock\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (readingData) {
        if (buffer.includes('\r\n.\r\n')) {
          receivedData.push(buffer);
          buffer = '';
          readingData = false;
          socket.write('250 2.0.0 Ok: queued\r\n');
        }
        return;
      }
      const lines = buffer.split('\r\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250 SIZE 10485760\r\n');
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper === 'DATA') {
          readingData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const mailer = createMailer({
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: port,
    SMTP_SECURE: 'false',
    SMTP_USER: '',
    SMTP_PASSWORD: '',
    MAIL_FROM: 'TypeFlow <no-reply@typeflow.local>',
  });

  try {
    const verified = await mailer.verify();
    assert.equal(verified, true);

    const info = await mailer({
      to: 'student@example.test',
      ...verificationEmail({
        url: 'http://localhost:5173/verify-email?token=0123456789abcdef',
        name: 'Student',
      }),
    });
    assert.ok(info.messageId);
    assert.equal(receivedData.length, 1);
    assert.ok(receivedData[0].includes('Verify your TypeFlow email'));
    assert.ok(receivedData[0].includes('http://localhost:5173/verify-email?token=0123456789abcdef'));
  } finally {
    mailer.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
