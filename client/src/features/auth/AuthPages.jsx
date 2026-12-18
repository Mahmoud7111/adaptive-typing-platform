// Existing public screens; authentication modal delegates keyboard and focus behavior to Dialog.
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, registerSchema } from '@typeflow/shared';
import { useTranslation } from '../../i18n/useTranslation.js';
import { BrandLogo } from '../../components/ui/BrandLogo.jsx';
import { AppearanceSelector } from '../../components/controls/AppearanceSelector.jsx';
import { LanguageSelector } from '../../components/controls/LanguageSelector.jsx';
import { XIcon } from '../../components/ui/Icons.jsx';

// Preserve the router's existing import while keeping marketing separate from forms.
export { LandingPage } from './LandingPage.jsx';

/** Resolve the configured API base URL for top-level OAuth redirects. */
function getApiBaseUrl() {
  return (import.meta.env.VITE_API_URL || '/api/v1').replace(/\/+$/, '');
}

/** Detect the browser's IANA timezone, falling back safely to UTC. */
function detectTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Map server failures to safe, translated messages without exposing response details. */
function authMessageFor(error, t) {
  const messages = {
    INVALID_CREDENTIALS: 'invalidCredentials',
    EMAIL_NOT_VERIFIED: 'emailNotVerified',
    EMAIL_REGISTERED: 'emailRegistered',
    USERNAME_TAKEN: 'usernameTaken',
    EMAIL_UNVERIFIED_CONFLICT: 'emailUnverifiedConflict',
    access_denied: 'oauthAccessDenied',
    RATE_LIMITED: 'rateLimited',
    EMAIL_UNAVAILABLE: 'verifyUnavailable',
    ACCOUNT_INACTIVE: 'accountInactive',
  };
  return t(`auth.${messages[error?.code] || 'requestFailed'}`);
}

/** Branded account form; Dialog owns focus/scroll and the route owner performs authentication. */
export function AuthModal({
  mode = 'login',
  onClose,
  onModeChange,
  onSubmit,
  onForgotPassword,
}) {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const oauthError = searchParams.get('oauthError');
  const emailInputRef = useRef(null);
  const isRegister = mode === 'register';
  const [notice, setNotice] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const defaultTimezone = detectTimezone();
  const googleAuthUrl = `${getApiBaseUrl()}/auth/google`;
  const registrationSchema = registerSchema.refine(
    values => values.password === values.confirmPassword,
    {
      path: ['confirmPassword'],
      message: t('auth.passwordMismatch'),
    },
  );
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(isRegister ? registrationSchema : loginSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
      username: '',
      timezone: defaultTimezone,
      experienceLevel: 'beginner',
      targetWpm: 40,
      dailyGoalMinutes: 10,
    },
  });
  const {
    ref: registerEmailRef,
    ...emailField
  } = register('email');

  /** Keep the existing request shape and verification notice; never store credentials. */
  const submit = handleSubmit(async values => {
    setNotice('');
    try {
      await onSubmit(isRegister ? values : {
        email: values.email,
        password: values.password,
      });
      if (isRegister) {
        setNotice(t('auth.registerSuccess'));
        reset({
          name: values.name,
          email: values.email,
          password: '',
          confirmPassword: '',
          username: values.username ?? '',
          timezone: values.timezone || defaultTimezone,
          experienceLevel: values.experienceLevel || 'beginner',
          targetWpm: values.targetWpm ?? 40,
          dailyGoalMinutes: values.dailyGoalMinutes ?? 10,
        });
        setPasswordVisible(false);
      }
    } catch (error) {
      if (error?.code === 'INVALID_REQUEST' && error.details?.field) {
        setError(error.details.field, {
          type: 'server',
          message: authMessageFor(error, t),
        });
      } else {
        setError('root.server', {
          type: 'server',
          message: authMessageFor(error, t),
        });
      }
    }
  });

  /** Clear notices and secret inputs when switching between the existing account routes. */
  function switchMode() {
    setNotice('');
    setPasswordVisible(false);
    reset();
    onModeChange(isRegister ? 'login' : 'register');
  }

  return (
    <Dialog
      open
      onClose={onClose}
      labelledBy="auth-dialog-title"
      describedBy="auth-dialog-description"
      initialFocusRef={emailInputRef}
      className="auth-dialog"
    >
      <aside className="auth-illustration" aria-hidden="true">
        <div className="auth-art-orbit" />
        <div className="auth-art-keyboard" dir="ltr">
          {['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'].map((key, idx) => (
            <span
              className="auth-art-key"
              style={{ '--tf-key-index': idx }}
              key={key}
            >
              {key}
            </span>
          ))}
          {['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'].map((key, idx) => (
            <span
              className={`auth-art-key ${['F', 'J'].includes(key) ? 'auth-art-key-focus' : ''}`}
              style={{ '--tf-key-index': idx + 10 }}
              key={key}
            >
              {key}
            </span>
          ))}
        </div>
        <p className="auth-art-caption">{t('landing.focusTitle')}</p>
      </aside>
      <section className="auth-panel">
        <div className="auth-panel-header">
          <Link to="/" aria-label={t('navigation.homeLabel')} className="auth-dialog-brand">
            <BrandLogo />
          </Link>
          <div className="flex items-center gap-2">
            <LanguageSelector compact />
            <AppearanceSelector compact />
          </div>
        </div>
        <div className="auth-dialog-body">
          <header className="auth-introduction">
            <h2 id="auth-dialog-title">
              {isRegister ? t('auth.registerTitle') : t('auth.loginTitle')}
            </h2>
            <p id="auth-dialog-description">
              {isRegister ? t('auth.registerDescription') : t('auth.loginDescription')}
            </p>
          </header>

          <form onSubmit={submit} className="auth-form" noValidate>
            {isRegister && (
              <div className="auth-field">
                <label htmlFor="auth-name">{t('auth.nameLabel')}</label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? 'auth-name-error' : undefined}
                  placeholder={t('auth.namePlaceholder')}
                  {...register('name')}
                />
                {errors.name && (
                  <p id="auth-name-error" className="auth-field-error" role="alert">
                    {errors.name.type === 'server'
                      ? errors.name.message
                      : t('auth.nameRequired')}
                  </p>
                )}
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="auth-email">{t('auth.emailLabel')}</label>
              <input
                id="auth-email"
                type="email"
                dir="ltr"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'auth-email-error' : undefined}
                {...emailField}
                ref={element => {
                  registerEmailRef(element);
                  emailInputRef.current = element;
                }}
                placeholder="name@example.com"
              />
              {errors.email && (
                <p id="auth-email-error" className="auth-field-error" role="alert">
                  {errors.email.type === 'server'
                    ? errors.email.message
                    : t('auth.invalidEmail')}
                </p>
              )}
            </div>

            <div className="auth-field">
              <div className="auth-field-heading">
                <label htmlFor="auth-password">{t('auth.passwordLabel')}</label>
                <button
                  type="button"
                  className="auth-password-toggle"
                  aria-pressed={passwordVisible}
                  aria-controls={isRegister ? 'auth-password auth-confirm-password' : 'auth-password'}
                  onClick={() => setPasswordVisible(visible => !visible)}
                >
                  {t(passwordVisible ? 'auth.hidePassword' : 'auth.showPassword')}
                </button>
              </div>
              <input
                id="auth-password"
                type={passwordVisible ? 'text' : 'password'}
                dir="ltr"
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={[
                  isRegister && 'auth-password-help',
                  errors.password && 'auth-password-error',
                ].filter(Boolean).join(' ') || undefined}
                {...register('password')}
              />
              {isRegister && (
                <p id="auth-password-help" className="auth-field-help">
                  {t('auth.passwordHelp')}
                </p>
              )}
              {errors.password && (
                <p id="auth-password-error" className="auth-field-error" role="alert">
                  {errors.password.type === 'server'
                    ? errors.password.message
                    : t(isRegister ? 'auth.passwordHelp' : 'auth.passwordRequired')}
                </p>
              )}
            </div>

            {isRegister && (
              <>
                <div className="auth-field">
                  <label htmlFor="auth-confirm-password">
                    {t('auth.confirmPasswordLabel')}
                  </label>
                  <input
                    id="auth-confirm-password"
                    type={passwordVisible ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    aria-invalid={Boolean(errors.confirmPassword)}
                    aria-describedby={errors.confirmPassword ? 'auth-confirm-password-error' : undefined}
                    {...register('confirmPassword')}
                  />
                  {errors.confirmPassword && (
                    <p
                      id="auth-confirm-password-error"
                      className="auth-field-error"
                      role="alert"
                    >
                      {errors.confirmPassword.message}
                    </p>
                  )}
                </div>

                <div className="grid gap-4 rounded-xl border border-border-subtle bg-subtle/40 p-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="auth-field">
                      <label htmlFor="auth-username">{t('auth.usernameLabel')}</label>
                      <input
                        id="auth-username"
                        type="text"
                        dir="ltr"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder={t('auth.usernamePlaceholder')}
                        aria-invalid={Boolean(errors.username)}
                        aria-describedby={errors.username ? 'auth-username-error' : undefined}
                        {...register('username')}
                      />
                      {errors.username && (
                        <p id="auth-username-error" className="auth-field-error" role="alert">
                          {errors.username.type === 'server'
                            ? errors.username.message
                            : t('auth.invalidUsername')}
                        </p>
                      )}
                    </div>

                    <div className="auth-field">
                      <label htmlFor="auth-experience-level">
                        {t('auth.experienceLevelLabel')}
                      </label>
                      <select
                        id="auth-experience-level"
                        className="min-h-12 w-full rounded-control border border-border-control bg-surface px-3.5 text-base text-ink focus-visible:border-focus-ring"
                        {...register('experienceLevel')}
                      >
                        <option value="beginner">{t('auth.experienceBeginner')}</option>
                        <option value="intermediate">{t('auth.experienceIntermediate')}</option>
                        <option value="advanced">{t('auth.experienceAdvanced')}</option>
                      </select>
                    </div>

                    <div className="auth-field">
                      <label htmlFor="auth-target-wpm">{t('auth.targetWpmLabel')}</label>
                      <input
                        id="auth-target-wpm"
                        type="number"
                        min={10}
                        max={250}
                        dir="ltr"
                        aria-invalid={Boolean(errors.targetWpm)}
                        aria-describedby={errors.targetWpm ? 'auth-target-wpm-error' : undefined}
                        {...register('targetWpm', { valueAsNumber: true })}
                      />
                      {errors.targetWpm && (
                        <p id="auth-target-wpm-error" className="auth-field-error" role="alert">
                          {t('auth.invalidTargetWpm')}
                        </p>
                      )}
                    </div>

                    <div className="auth-field">
                      <label htmlFor="auth-daily-goal">{t('auth.dailyGoalLabel')}</label>
                      <input
                        id="auth-daily-goal"
                        type="number"
                        min={1}
                        max={240}
                        dir="ltr"
                        aria-invalid={Boolean(errors.dailyGoalMinutes)}
                        aria-describedby={errors.dailyGoalMinutes ? 'auth-daily-goal-error' : undefined}
                        {...register('dailyGoalMinutes', { valueAsNumber: true })}
                      />
                      {errors.dailyGoalMinutes && (
                        <p id="auth-daily-goal-error" className="auth-field-error" role="alert">
                          {t('auth.invalidDailyGoal')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="auth-field">
                    <label htmlFor="auth-timezone">{t('auth.timezoneLabel')}</label>
                    <input
                      id="auth-timezone"
                      type="text"
                      dir="ltr"
                      aria-invalid={Boolean(errors.timezone)}
                      aria-describedby={errors.timezone ? 'auth-timezone-error' : undefined}
                      {...register('timezone')}
                    />
                    {errors.timezone && (
                      <p id="auth-timezone-error" className="auth-field-error" role="alert">
                        {t('auth.invalidTimezone')}
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}

            {!errors.root?.server && oauthError && (
              <p className="auth-feedback bg-error-soft text-error-text" role="alert">
                {authMessageFor({ code: oauthError }, t)}
              </p>
            )}
            {errors.root?.server && (
              <p className="auth-feedback bg-error-soft text-error-text" role="alert">
                {errors.root.server.message}
              </p>
            )}
            {notice && (
              <p className="auth-feedback bg-success-soft text-success-text" role="status">
                {notice}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="auth-submit tf-btn-shine tf-pressable"
              aria-busy={isSubmitting}
            >
              {isSubmitting
                ? t('common.loading')
                : t(isRegister ? 'auth.registerAction' : 'auth.loginAction')}
            </button>

            <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-wider text-muted" aria-hidden="true">
              <span className="h-px flex-1 bg-border-subtle" />
              <span>{t('auth.orDivider')}</span>
              <span className="h-px flex-1 bg-border-subtle" />
            </div>

            <a
              href={googleAuthUrl}
              className="auth-google-btn tf-pressable inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-control border border-border-control bg-surface px-4 text-sm font-bold text-ink hover:border-learning-accent hover:bg-learning-soft hover:text-learning-strong"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3a7.17 7.17 0 0 1-10.67-3.77H1.4v3.09A12 12 0 0 0 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.39 14.32a7.2 7.2 0 0 1 0-4.64V6.59H1.4a12 12 0 0 0 0 10.82l3.99-3.09Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.4 6.59l3.99 3.09A7.17 7.17 0 0 1 12 4.75Z"
                />
              </svg>
              <span>{t('auth.continueWithGoogle')}</span>
            </a>
          </form>

          {!isRegister && onForgotPassword && (
            <button
              type="button"
              onClick={onForgotPassword}
              className="mt-4 text-sm font-bold text-action-link"
            >
              {t('auth.forgotPassword')}
            </button>
          )}
          {isRegister && (
            <p className="auth-verification-note">
              {t('auth.verificationNote')}
            </p>
          )}
          <div className="auth-switch">
            <button type="button" onClick={switchMode}>
              {t(isRegister ? 'auth.switchToLogin' : 'auth.switchToRegister')}
            </button>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="auth-close tf-pressable">
          <XIcon size={20} />
        </button>
      </section>
    </Dialog>
  );
}
