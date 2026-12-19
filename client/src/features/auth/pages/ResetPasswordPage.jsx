/**
 * One-use password reset form that clears any active client session after
 * success. Styled consistently with AuthModal and ForgotPasswordPage.
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { resetPassword } from '../../../api/auth.js';
import { useAuth } from '../../../hooks/useAuth.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { LockIcon } from '../../../components/ui/Icons.jsx';

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const { clearSession } = useAuth();
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [status, setStatus] = useState('ready');
  const token = params.get('token') || '';

  async function submit(event) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setStatus('mismatch');
      return;
    }
    setStatus('submitting');
    try {
      await resetPassword({ token, password, confirmPassword });
      await clearSession();
      setStatus('success');
    } catch (error) {
      setStatus(
        error?.code === 'INVALID_TOKEN' || error?.code === 'INVALID_REQUEST'
          ? 'invalid'
          : 'error',
      );
    }
  }

  const message =
    status === 'success'
      ? t('auth.resetSuccess')
      : status === 'invalid'
        ? t('auth.resetInvalid')
        : status === 'mismatch'
          ? t('auth.passwordMismatch')
          : status === 'error'
            ? t('auth.requestFailed')
            : !token
              ? t('auth.resetMissing')
              : null;

  const isError = ['invalid', 'mismatch', 'error'].includes(status);

  return (
    <div className="tf-public-surface tf-page-enter bg-page text-ink">
      <section
        className="mx-auto my-10 w-full max-w-lg px-5 py-4 sm:my-16"
        aria-labelledby="reset-password-title"
      >
        <div className="tf-reveal overflow-hidden rounded-[20px] border border-border-subtle bg-surface shadow-popover">
          <div className="h-2 w-full bg-[#242E3E]" aria-hidden="true" />
          <div className="p-7 sm:p-10">
          <div
            className={`mb-5 inline-flex size-12 items-center justify-center rounded-2xl ${status === 'success' ? 'bg-success-soft text-success-text' : 'bg-learning-soft text-learning-strong'}`}
            aria-hidden="true"
          >
            <LockIcon size={22} />
          </div>
          <h1
            id="reset-password-title"
            className="mb-2.5 font-display text-2xl font-extrabold tracking-tight text-ink"
          >
            {t('auth.resetPasswordTitle')}
          </h1>
          <p className="mb-7 text-sm leading-relaxed text-muted">
            {t('auth.resetPasswordDescription')}
          </p>
          {message && (
            <p
              className={`mb-5 rounded-control border border-current/25 p-3.5 text-sm font-medium ${isError ? 'bg-error-soft text-error-text' : 'bg-success-soft text-success-text'}`}
              role={status === 'success' || isError ? 'alert' : 'status'}
            >
              {message}
            </p>
          )}
          {status !== 'success' && token && (
            <form onSubmit={submit} className="grid gap-4">
              <div className="grid gap-1.5">
                <label
                  htmlFor="reset-password"
                  className="text-sm font-bold text-ink"
                >
                  {t('auth.passwordLabel')}
                </label>
                <input
                  id="reset-password"
                  type="password"
                  dir="ltr"
                  required
                  minLength="8"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="min-h-12 w-full rounded-control border border-border-control bg-surface px-4 text-base text-ink focus-visible:border-focus-ring"
                />
              </div>
              <div className="grid gap-1.5">
                <label
                  htmlFor="reset-confirm-password"
                  className="text-sm font-bold text-ink"
                >
                  {t('auth.confirmPasswordLabel')}
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  dir="ltr"
                  required
                  minLength="8"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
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
                  : t('auth.resetPasswordAction')}
              </button>
            </form>
          )}
          <div className="mt-6 border-t border-border-subtle pt-5">
            <Link to="/login" className="landing-text-link">
              {t('auth.toLogin')}
            </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
