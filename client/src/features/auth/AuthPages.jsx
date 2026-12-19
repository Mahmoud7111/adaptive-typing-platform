/**
 * Public authentication dialog: implements the Figma "02 Log in" (node 4:3) and
 * "03 Register" (node 4:4) 50/50 split-screen editorial illustrations, right-half
 * preference header, paper-ruled form sheet, and "Continue as a guest" entry,
 * while delegating focus containment and Escape dismissal to the shared Dialog.
 */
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

const LOGIN_KEY_LEGENDS = [
  ['Q', 2.23, 508.28],
  ['W', 78.65, 490.63],
  ['E', 155.06, 472.99],
  ['R', 231.48, 455.35],
  ['T', 307.9, 437.71],
  ['Y', 384.32, 420.06],
  ['U', 460.74, 402.42],
  ['I', 537.16, 384.78],
  ['O', 613.58, 367.13],
  ['P', 689.99, 349.49],
  ['A', 37.12, 579.39],
  ['S', 113.54, 561.75],
  ['D', 189.96, 544.11],
  ['G', 342.79, 508.82],
  ['H', 419.21, 491.18],
  ['K', 572.05, 455.89],
  ['L', 648.47, 438.25],
  ['Z', 72.01, 650.51],
  ['X', 148.43, 632.87],
  ['C', 224.85, 615.22],
  ['V', 301.27, 597.58],
  ['B', 377.69, 579.94],
  ['N', 454.1, 562.3],
  ['M', 530.52, 544.65],
];

const REGISTER_KEY_LEGENDS = [
  ['W', 32.42, 430.41],
  ['E', 110.08, 441.33],
  ['R', 187.75, 452.24],
  ['T', 265.42, 463.16],
  ['Y', 343.08, 474.07],
  ['U', 420.75, 484.99],
  ['I', 498.41, 495.9],
  ['O', 576.08, 506.82],
  ['P', 653.74, 517.73],
  ['S', 39.51, 509.31],
  ['D', 117.17, 520.22],
  ['G', 272.5, 542.05],
  ['H', 350.17, 552.97],
  ['K', 505.5, 574.8],
  ['L', 583.17, 585.71],
  [';', 660.83, 596.63],
  ['X', 46.6, 588.2],
  ['C', 124.26, 599.12],
  ['V', 201.93, 610.03],
  ['B', 279.59, 620.95],
  ['N', 357.26, 631.87],
  ['M', 434.92, 642.78],
];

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

/**
 * Render the Figma left-half editorial scene for either "02 Log in" (node 6:140)
 * or "03 Register" (node 6:193). Uses a fixed 720x1024 SVG coordinate space so
 * rotated QWERTY legends stay locked to their engraved keycaps at every size.
 *
 * @param {object} props Component properties.
 * @param {boolean} props.isRegister Whether to render the registration hands scene.
 * @param {string} props.caption Localized editorial serif caption.
 * @returns {import('react').ReactElement} Decorative illustration panel.
 */
function AuthEditorialIllustration({ isRegister, caption }) {
  return (
    <aside className="auth-illustration" aria-hidden="true">
      {isRegister ? (
        <svg
          viewBox="0 0 720 1024"
          preserveAspectRatio="xMidYMid slice"
          className="tf-auth-scene-svg"
        >
          <image
            href="/brand/figma/95c1eccfceb8abad.svg"
            x="122"
            y="200"
            width="459"
            height="259"
          />
          <image
            href="/brand/figma/fea56550be0a8dfe.svg"
            x="44"
            y="53"
            width="616"
            height="281"
          />
          <g transform="translate(323.5 586.4) rotate(8) translate(-420.4 -147.2)">
            <image
              href="/brand/figma/85b846e1e39d0e71.svg"
              width="840.86"
              height="294.43"
            />
          </g>
          {REGISTER_KEY_LEGENDS.map(([char, x, y]) => (
            <text
              key={char}
              x={x + 8}
              y={y + 20}
              fill="#515B68"
              fontFamily="var(--tf-font-mono)"
              fontSize="20"
              fontWeight="500"
              textAnchor="middle"
              transform={`rotate(8 ${x + 8} ${y + 13})`}
            >
              {char}
            </text>
          ))}
          <text
            x={202}
            y={553}
            fill="#FFFFFF"
            fontFamily="var(--tf-font-mono)"
            fontSize="24.5"
            fontWeight="500"
            textAnchor="middle"
            transform="rotate(8 202 545)"
          >
            F
          </text>
          <text
            x={435}
            y={586}
            fill="#FFFFFF"
            fontFamily="var(--tf-font-mono)"
            fontSize="24.5"
            fontWeight="500"
            textAnchor="middle"
            transform="rotate(8 435 578)"
          >
            J
          </text>
          <image
            href="/brand/figma/6f10dd2c0d590a30.svg"
            x="0"
            y="764"
            width="720"
            height="260"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 720 1024"
          preserveAspectRatio="xMidYMid slice"
          className="tf-auth-scene-svg"
        >
          <image
            href="/brand/figma/182b22f101b53d97.svg"
            x="0"
            y="68"
            width="720"
            height="810"
          />
          {LOGIN_KEY_LEGENDS.map(([char, x, y]) => (
            <text
              key={char}
              x={x + 9}
              y={y + 20}
              fill="#515B68"
              fontFamily="var(--tf-font-mono)"
              fontSize="20"
              fontWeight="500"
              textAnchor="middle"
              transform={`rotate(-13 ${x + 9} ${y + 13})`}
            >
              {char}
            </text>
          ))}
          <text
            x={276}
            y={549}
            fill="#FFFFFF"
            fontFamily="var(--tf-font-mono)"
            fontSize="24.5"
            fontWeight="500"
            textAnchor="middle"
            transform="rotate(-13 276 541)"
          >
            F
          </text>
          <text
            x={505}
            y={496}
            fill="#242E3E"
            fontFamily="var(--tf-font-mono)"
            fontSize="24.5"
            fontWeight="500"
            textAnchor="middle"
            transform="rotate(-13 505 488)"
          >
            J
          </text>
          <image
            href="/brand/figma/ba607d327924318b.svg"
            x="0"
            y="764"
            width="720"
            height="260"
          />
        </svg>
      )}

      <div className="tf-auth-caption-wrap">
        {isRegister && <span className="tf-auth-tangerine-bar" />}
        <p className="auth-art-caption">{caption}</p>
      </div>
    </aside>
  );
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
    (values) => values.password === values.confirmPassword,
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

  const { ref: registerEmailRef, ...emailField } = register('email');

  /** Keep the existing request shape and verification notice; never store credentials. */
  const submit = handleSubmit(async (values) => {
    setNotice('');
    try {
      await onSubmit(
        isRegister
          ? values
          : {
              email: values.email,
              password: values.password,
            },
      );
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
      <AuthEditorialIllustration
        isRegister={isRegister}
        caption={
          isRegister
            ? t('landing.authRegisterCaption')
            : t('landing.authLoginCaption')
        }
      />

      <section className="auth-panel">
        <div className="auth-panel-header">
          <Link
            to="/"
            aria-label={t('navigation.homeLabel')}
            className="auth-dialog-brand"
          >
            <BrandLogo />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-sm text-ink">
              <span className="hidden sm:inline">
                {t('preferences.appearance')}
              </span>
              <AppearanceSelector compact />
            </div>
            <div className="flex items-center gap-1.5 text-sm text-ink">
              <span className="hidden sm:inline">
                {t('preferences.language')}
              </span>
              <LanguageSelector compact />
            </div>
          </div>
        </div>

        <div className="tf-auth-scroll-area">
          <div className="auth-dialog-body tf-auth-sheet">
            <span className="tf-auth-paper-rule" aria-hidden="true" />

            <header className="auth-introduction">
              <h2 id="auth-dialog-title">
                {isRegister ? t('auth.registerTitle') : t('auth.loginTitle')}
              </h2>
              <p id="auth-dialog-description">
                {isRegister
                  ? t('auth.registerDescription')
                  : t('auth.loginDescription')}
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
                    aria-describedby={
                      errors.name ? 'auth-name-error' : undefined
                    }
                    placeholder={t('auth.namePlaceholder')}
                    {...register('name')}
                  />
                  {errors.name && (
                    <p
                      id="auth-name-error"
                      className="auth-field-error"
                      role="alert"
                    >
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
                  aria-describedby={
                    errors.email ? 'auth-email-error' : undefined
                  }
                  {...emailField}
                  ref={(element) => {
                    registerEmailRef(element);
                    emailInputRef.current = element;
                  }}
                  placeholder="you@example.com"
                />
                {errors.email && (
                  <p
                    id="auth-email-error"
                    className="auth-field-error"
                    role="alert"
                  >
                    {errors.email.type === 'server'
                      ? errors.email.message
                      : t('auth.invalidEmail')}
                  </p>
                )}
              </div>

              <div className="auth-field">
                <div className="auth-field-heading">
                  <label htmlFor="auth-password">
                    {t('auth.passwordLabel')}
                  </label>
                  <button
                    type="button"
                    className="auth-password-toggle"
                    aria-pressed={passwordVisible}
                    aria-controls={
                      isRegister
                        ? 'auth-password auth-confirm-password'
                        : 'auth-password'
                    }
                    onClick={() => setPasswordVisible((visible) => !visible)}
                  >
                    {t(
                      passwordVisible
                        ? 'auth.hidePassword'
                        : 'auth.showPassword',
                    )}
                  </button>
                </div>
                <input
                  id="auth-password"
                  type={passwordVisible ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete={
                    isRegister ? 'new-password' : 'current-password'
                  }
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={
                    [
                      isRegister && 'auth-password-help',
                      errors.password && 'auth-password-error',
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  {...register('password')}
                />
                {isRegister && (
                  <p id="auth-password-help" className="auth-field-help">
                    {t('auth.passwordHelp')}
                  </p>
                )}
                {errors.password && (
                  <p
                    id="auth-password-error"
                    className="auth-field-error"
                    role="alert"
                  >
                    {errors.password.type === 'server'
                      ? errors.password.message
                      : t(
                          isRegister
                            ? 'auth.passwordHelp'
                            : 'auth.passwordRequired',
                        )}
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
                      aria-describedby={
                        errors.confirmPassword
                          ? 'auth-confirm-password-error'
                          : undefined
                      }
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
                        <label htmlFor="auth-username">
                          {t('auth.usernameLabel')}
                        </label>
                        <input
                          id="auth-username"
                          type="text"
                          dir="ltr"
                          autoComplete="username"
                          autoCapitalize="none"
                          spellCheck={false}
                          placeholder={t('auth.usernamePlaceholder')}
                          aria-invalid={Boolean(errors.username)}
                          aria-describedby={
                            errors.username ? 'auth-username-error' : undefined
                          }
                          {...register('username')}
                        />
                        {errors.username && (
                          <p
                            id="auth-username-error"
                            className="auth-field-error"
                            role="alert"
                          >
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
                          <option value="beginner">
                            {t('auth.experienceBeginner')}
                          </option>
                          <option value="intermediate">
                            {t('auth.experienceIntermediate')}
                          </option>
                          <option value="advanced">
                            {t('auth.experienceAdvanced')}
                          </option>
                        </select>
                      </div>

                      <div className="auth-field">
                        <label htmlFor="auth-target-wpm">
                          {t('auth.targetWpmLabel')}
                        </label>
                        <input
                          id="auth-target-wpm"
                          type="number"
                          min={10}
                          max={250}
                          dir="ltr"
                          aria-invalid={Boolean(errors.targetWpm)}
                          aria-describedby={
                            errors.targetWpm
                              ? 'auth-target-wpm-error'
                              : undefined
                          }
                          {...register('targetWpm', { valueAsNumber: true })}
                        />
                        {errors.targetWpm && (
                          <p
                            id="auth-target-wpm-error"
                            className="auth-field-error"
                            role="alert"
                          >
                            {t('auth.invalidTargetWpm')}
                          </p>
                        )}
                      </div>

                      <div className="auth-field">
                        <label htmlFor="auth-daily-goal">
                          {t('auth.dailyGoalLabel')}
                        </label>
                        <input
                          id="auth-daily-goal"
                          type="number"
                          min={1}
                          max={240}
                          dir="ltr"
                          aria-invalid={Boolean(errors.dailyGoalMinutes)}
                          aria-describedby={
                            errors.dailyGoalMinutes
                              ? 'auth-daily-goal-error'
                              : undefined
                          }
                          {...register('dailyGoalMinutes', {
                            valueAsNumber: true,
                          })}
                        />
                        {errors.dailyGoalMinutes && (
                          <p
                            id="auth-daily-goal-error"
                            className="auth-field-error"
                            role="alert"
                          >
                            {t('auth.invalidDailyGoal')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="auth-field">
                      <label htmlFor="auth-timezone">
                        {t('auth.timezoneLabel')}
                      </label>
                      <input
                        id="auth-timezone"
                        type="text"
                        dir="ltr"
                        aria-invalid={Boolean(errors.timezone)}
                        aria-describedby={
                          errors.timezone ? 'auth-timezone-error' : undefined
                        }
                        {...register('timezone')}
                      />
                      {errors.timezone && (
                        <p
                          id="auth-timezone-error"
                          className="auth-field-error"
                          role="alert"
                        >
                          {t('auth.invalidTimezone')}
                        </p>
                      )}
                    </div>
                  </div>
                </>
              )}

              {!isRegister && onForgotPassword && (
                <div>
                  <button
                    type="button"
                    onClick={onForgotPassword}
                    className="min-h-11 text-sm font-bold text-action-link hover:underline underline-offset-4"
                  >
                    {t('auth.forgotPassword')}
                  </button>
                </div>
              )}

              {isRegister && (
                <p className="auth-verification-note m-0">
                  {t('auth.verificationNote')}
                </p>
              )}

              {!errors.root?.server && oauthError && (
                <p
                  className="auth-feedback bg-error-soft text-error-text"
                  role="alert"
                >
                  {authMessageFor({ code: oauthError }, t)}
                </p>
              )}
              {errors.root?.server && (
                <p
                  className="auth-feedback bg-error-soft text-error-text"
                  role="alert"
                >
                  {errors.root.server.message}
                </p>
              )}
              {notice && (
                <p
                  className="auth-feedback bg-success-soft text-success-text"
                  role="status"
                >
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

              <div
                className="flex items-center gap-3 text-xs font-bold uppercase tracking-wider text-muted"
                aria-hidden="true"
              >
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

            <div className="auth-switch">
              <button type="button" onClick={switchMode}>
                {t(isRegister ? 'auth.switchToLogin' : 'auth.switchToRegister')}
              </button>
            </div>
          </div>

          <Link
            to="/practice"
            onClick={onClose}
            className="tf-auth-guest-btn tf-pressable"
          >
            {t('landing.guestContinue')}
          </Link>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="auth-close tf-pressable"
        >
          <XIcon size={20} />
        </button>
      </section>
    </Dialog>
  );
}
