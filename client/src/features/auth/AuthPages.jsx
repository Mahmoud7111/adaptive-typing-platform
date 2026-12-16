// Existing public screens; authentication modal delegates keyboard and focus behavior to Dialog.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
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

/** Map server failures to safe, translated messages without exposing response details. */
function authMessageFor(error, t) {
  const messages = {
    INVALID_CREDENTIALS: 'invalidCredentials',
    EMAIL_NOT_VERIFIED: 'emailNotVerified',
    EMAIL_REGISTERED: 'emailRegistered',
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
  const emailInputRef = useRef(null);
  const isRegister = mode === 'register';
  const [notice, setNotice] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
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
      email: '',
      password: '',
      confirmPassword: '',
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
        reset({ email: values.email, password: '', confirmPassword: '' });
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
          {['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'].map(key => (
            <span className="auth-art-key" key={key}>{key}</span>
          ))}
          {['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'].map(key => (
            <span
              className={`auth-art-key ${['F', 'J'].includes(key) ? 'auth-art-key-focus' : ''}`}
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
              className="auth-submit"
              aria-busy={isSubmitting}
            >
              {isSubmitting
                ? t('common.loading')
                : t(isRegister ? 'auth.registerAction' : 'auth.loginAction')}
            </button>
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
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="auth-close">
          <XIcon size={20} />
        </button>
      </section>
    </Dialog>
  );
}
