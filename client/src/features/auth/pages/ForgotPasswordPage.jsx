/**
 * Public password-recovery request form backed by the real authentication API.
 * Styled to match AuthModal's rounded-control inputs, semantic tokens, and
 * tactile press feedback in both Light/Dark themes and EN/AR locales.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { forgotPassword } from '../../../api/auth.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { LockIcon } from '../../../components/ui/Icons.jsx';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('ready');

  async function submit(event) {
    event.preventDefault();
    setStatus('submitting');
    try {
      await forgotPassword(email);
      setStatus('success');
    } catch {
      setStatus('error');
    }
  }

  const message =
    status === 'success'
      ? t('auth.resetRequestSuccess')
      : status === 'error'
        ? t('auth.requestFailed')
        : null;

  return (
    <div className="tf-public-surface tf-page-enter bg-page text-ink">
      <section
        className="mx-auto my-10 w-full max-w-lg px-5 py-4 sm:my-16"
        aria-labelledby="forgot-password-title"
      >
        <div className="tf-reveal overflow-hidden rounded-[20px] border border-border-subtle bg-surface shadow-popover">
          <div className="h-2 w-full bg-[#242E3E]" aria-hidden="true" />
          <div className="p-7 sm:p-10">
          <div
            className="mb-5 inline-flex size-12 items-center justify-center rounded-2xl bg-learning-soft text-learning-strong"
            aria-hidden="true"
          >
            <LockIcon size={22} />
          </div>
          <h1
            id="forgot-password-title"
            className="mb-2.5 font-display text-2xl font-extrabold tracking-tight text-ink"
          >
            {t('auth.forgotPasswordTitle')}
          </h1>
          <p className="mb-7 text-sm leading-relaxed text-muted">
            {t('auth.forgotPasswordDescription')}
          </p>
          {message && (
            <p
              className={`mb-5 rounded-control border border-current/25 p-3.5 text-sm font-medium ${status === 'error' ? 'bg-error-soft text-error-text' : 'bg-success-soft text-success-text'}`}
              role={status === 'error' ? 'alert' : 'status'}
            >
              {message}
            </p>
          )}
          {status !== 'success' && (
            <form onSubmit={submit} className="grid gap-4">
              <div className="grid gap-1.5">
                <label
                  htmlFor="forgot-email"
                  className="text-sm font-bold text-ink"
                >
                  {t('auth.emailLabel')}
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  dir="ltr"
                  required
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="min-h-12 w-full rounded-control border border-border-control bg-surface px-4 text-base text-ink focus-visible:border-focus-ring"
                />
              </div>
              <button
                type="submit"
                disabled={status === 'submitting'}
                className="tf-pressable min-h-12 w-full rounded-control bg-action-primary px-6 font-bold text-action-foreground shadow-primary hover:bg-action-hover disabled:cursor-wait disabled:bg-disabled-bg disabled:text-disabled-text"
              >
                {status === 'submitting'
                  ? t('common.loading')
                  : t('auth.sendResetLink')}
              </button>
            </form>
          )}
          <div className="mt-6 border-t border-border-subtle pt-5">
            <Link
              to="/login"
              className="landing-text-link"
            >
              {t('auth.toLogin')}
            </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
