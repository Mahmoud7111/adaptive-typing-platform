/**
 * Public email verification confirmation page. Matches AuthModal and
 * ForgotPasswordPage surface craft, control radii, and accessible status alerts.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { verifyEmail } from '../../../api/auth.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { ShieldIcon } from '../../../components/ui/Icons.jsx';

export function VerifyEmailPage({ token, onVerified }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState('ready');
  const [email, setEmail] = useState('');

  const verify = async (event) => {
    event.preventDefault();
    if (!token || status === 'verifying') return;
    setStatus('verifying');
    try {
      await verifyEmail({ email, token });
      setStatus('success');
      onVerified?.();
    } catch (error) {
      setStatus(
        error?.code === 'INVALID_TOKEN' || error?.code === 'INVALID_REQUEST'
          ? 'invalid'
          : 'unavailable',
      );
    }
  };

  const message =
    status === 'success'
      ? t('auth.verifySuccess')
      : status === 'invalid'
        ? t('auth.verifyFailure')
        : status === 'unavailable'
          ? t('auth.verifyUnavailable')
          : !token
            ? t('auth.verifyMissing')
            : t('auth.verifyDescription');

  const isError = status === 'invalid' || status === 'unavailable';

  return (
    <div className="tf-public-surface tf-page-enter bg-page text-ink">
      <section
        className="mx-auto my-10 w-full max-w-lg px-5 py-4 sm:my-16"
        aria-labelledby="verify-email-title"
      >
        <div className="tf-reveal overflow-hidden rounded-[20px] border border-border-subtle bg-surface text-center shadow-popover">
          <div className="h-2 w-full bg-[#242E3E]" aria-hidden="true" />
          <div className="p-7 sm:p-10">
          <div
            className={`mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl ${status === 'success' ? 'bg-success-soft text-success-text' : 'bg-learning-soft text-learning-strong'}`}
            aria-hidden="true"
          >
            <ShieldIcon size={26} />
          </div>
          <h1
            id="verify-email-title"
            className="mb-2.5 font-display text-2xl font-extrabold tracking-tight text-ink"
          >
            {t('auth.verifyTitle')}
          </h1>
          <p
            className={`mb-7 text-sm leading-relaxed ${isError ? 'text-error-text' : status === 'success' ? 'text-success-text' : 'text-muted'}`}
            role={
              isError
                ? 'alert'
                : status === 'success' || !token
                  ? 'status'
                  : undefined
            }
          >
            {message}
          </p>

          {status === 'success' ? (
            <Link
              to="/login"
              className="tf-pressable inline-flex min-h-12 items-center justify-center rounded-control bg-action-primary px-6 font-bold text-action-foreground shadow-primary hover:bg-action-hover"
            >
              {t('auth.toLogin')}
            </Link>
          ) : token ? (
            <form
              onSubmit={verify}
              className="mx-auto grid max-w-sm gap-4 text-start"
            >
              <div className="grid gap-1.5">
                <label
                  htmlFor="verification-email"
                  className="text-sm font-bold text-ink"
                >
                  {t('auth.emailLabel')}
                </label>
                <input
                  id="verification-email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  required
                  placeholder="name@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="min-h-12 w-full rounded-control border border-border-control bg-surface px-4 text-base text-ink focus-visible:border-focus-ring"
                />
              </div>
              <button
                type="submit"
                disabled={status === 'verifying'}
                className="tf-pressable inline-flex min-h-12 w-full items-center justify-center rounded-control bg-action-primary px-6 font-bold text-action-foreground shadow-primary hover:bg-action-hover disabled:cursor-wait disabled:bg-disabled-bg disabled:text-disabled-text"
              >
                {status === 'verifying'
                  ? t('auth.verifyWorking')
                  : t('auth.verifyAction')}
              </button>
            </form>
          ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
