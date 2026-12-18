// FE-01 routes and session ownership; shared shells supply presentation and focus behavior.
import { useEffect, useState } from 'react';
import {
  BrowserRouter,
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
  useSearchParams,
} from 'react-router-dom';
import { RequireAuth } from '../components/RequireAuth.jsx';
import { RequireRole } from '../components/RequireRole.jsx';
import { PublicHeader } from '../components/layout/PublicHeader.jsx';
import { StudentShell } from '../components/layout/StudentShell.jsx';
import { AdminShell } from '../components/layout/AdminShell.jsx';
import { Loading } from '../components/Loading.jsx';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { Dialog } from '../components/ui/Dialog.jsx';
import { DeviceGuidance } from '../components/layout/DeviceGuidance.jsx';
import {
  LandingPage,
  AuthModal,
} from '../features/auth/AuthPages.jsx';
import { VerifyEmailPage } from '../features/auth/pages/VerifyEmailPage.jsx';
import { ForgotPasswordPage } from '../features/auth/pages/ForgotPasswordPage.jsx';
import { ResetPasswordPage } from '../features/auth/pages/ResetPasswordPage.jsx';
import { Dashboard } from '../features/dashboard/Dashboard.jsx';
import { TypingSessionPage } from '../features/typing/pages/TypingSessionPage.jsx';
import { ProgressView } from '../features/progress/ProgressView.jsx';
import { AchievementsView } from '../features/achievements/AchievementsView.jsx';
import { AdminView } from '../features/admin/AdminView.jsx';
import { AdminCoursesPage } from '../features/admin/courses/pages/AdminCoursesPage.jsx';
import { CourseEditorPage } from '../features/admin/courses/pages/CourseEditorPage.jsx';
import { CoursePreviewPage } from '../features/admin/courses/pages/CoursePreviewPage.jsx';
import { ProfileView } from '../features/profile/ProfileView.jsx';
import { CourseLibraryPage } from '../features/courses/pages/CourseLibraryPage.jsx';
import { CourseDetailPage } from '../features/courses/pages/CourseDetailPage.jsx';
import { MyCoursesPage } from '../features/courses/pages/MyCoursesPage.jsx';
import { CoursePathPage } from '../features/courses/pages/CoursePathPage.jsx';
import { PlacementPage } from '../features/placement/PlacementPage.jsx';
import { ReviewPage } from '../features/review/ReviewPage.jsx';
import {
  GUEST_PASSAGES,
  getNextGuestPassage,
} from '../features/guest/guestPassages.js';
import { AboutPage } from '../features/public/AboutPage.jsx';
import { PrivacyHowItWorksPage } from '../features/public/PrivacyHowItWorksPage.jsx';

import { idSchema } from '@typeflow/shared';
import { useAuth } from '../hooks/useAuth.js';
import { useTranslation } from '../i18n/useTranslation.js';
import { useTypingSession } from '../features/typing/hooks/useTypingSession.js';
import { SessionRecovery } from '../features/typing/components/SessionRecovery.jsx';

const VIEW_PATHS = {
  landing: '/',
  dashboard: '/dashboard',
  path: '/courses',
  placement: '/placement',
  practice: '/practice',
  review: '/review',
  progress: '/progress',
  achievements: '/achievements',
  admin: '/admin',
  'admin-courses': '/admin/courses',
  adminCourses: '/admin/courses',
  'admin-users': '/admin/users',
  'admin-content': '/admin/content',
  'admin-settings': '/admin/settings',
  'admin-audit': '/admin/audit',
  profile: '/profile',
  courses: '/courses',
  'my-courses': '/my-courses',
  myCourses: '/my-courses',
  typing: '/typing',
  login: '/login',
  register: '/register',
  guestPractice: '/practice',
  about: '/about',
  privacy: '/privacy',
};

function routeForView(view) {
  return VIEW_PATHS[view] ?? '/';
}

function routeForSession(config) {
  if (!config) return '/dashboard';
  if (config.courseId && config.lessonId) {
    return `/courses/${config.courseId}/lessons/${config.lessonId}`;
  }
  if (config.mode === 'review' || config.serverReview) {
    return '/review/session';
  }
  if (config.mode === 'placement' || config.serverPlacement) {
    return '/placement/session';
  }
  return '/practice/session';
}

function isSessionRoutePath(pathname) {
  return (
    pathname === '/typing' ||
    pathname === '/practice/session' ||
    pathname === '/review/session' ||
    pathname === '/placement/session' ||
    /^\/courses\/[^/]+\/lessons\/[^/]+$/.test(pathname)
  );
}

function PublicLayout({ activeTab, children }) {
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const { pathname } = useLocation();

  useEffect(() => {
    // A route can replace the dialog opener. Give the destination a meaningful
    // focus target, while leaving initial page loads in normal keyboard order.
    if (navigationType !== 'POP') {
      document.getElementById('main-content')?.focus({ preventScroll: true });
    }
  }, [navigationType, pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader
        activeTab={activeTab}
        onNavigate={(view) => navigate(routeForView(view))}
      />
      <main id="main-content" tabIndex={-1} className="min-w-0 flex-1">
        {children}
      </main>
    </div>
  );
}

function LandingRoute() {
  const navigate = useNavigate();
  const { status, user } = useAuth();
  const destination = status === 'authenticated'
    ? user?.role === 'admin'
      ? '/admin'
      : '/dashboard'
    : '/register';
  return (
    <PublicLayout activeTab="landing">
      <LandingPage
        onStartLearning={() => navigate(destination)}
        onLogin={() => navigate(status === 'authenticated' ? destination : '/login')}
      />
    </PublicLayout>
  );
}

/**
 * Shared Practice route accessible to both signed-in Students and anonymous Guests.
 * Students see PracticeSetup inside StudentShell and run real server-assigned adaptive
 * practice; Guests launch directly into the TypingSessionPage on desktop viewports
 * (or see physical-keyboard DeviceGuidance on narrow/touch devices) with zero API writes.
 */
function PracticeEntryRoute({
  onStartStudentPractice,
  onNavigate,
  onLogout,
  viewportWidth,
}) {
  const { status, user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [guestAttempt, setGuestAttempt] = useState(() => ({
    attemptKey: `${GUEST_PASSAGES[0].id}-initial`,
    passage: GUEST_PASSAGES[0],
  }));

  if (status === 'loading') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-page p-6 text-ink">
        <Loading labelKey="auth.sessionLoading" />
      </main>
    );
  }
  if (status === 'error') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-page p-6 text-ink">
        <SessionError />
      </main>
    );
  }
  if (status === 'authenticated') {
    if (user?.role?.toLowerCase() !== 'student') {
      return <Navigate to="/admin" replace />;
    }
    return (
      <StudentShell
        activeTab="practice"
        onNavigate={onNavigate}
        onLogout={onLogout}
        user={user}
      >
        <PracticeSetup onStart={onStartStudentPractice} />
      </StudentShell>
    );
  }

  const isTouchPrimary =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const isDesktopEligible = viewportWidth >= 1024 && !isTouchPrimary;

  if (!isDesktopEligible) {
    return (
      <PublicLayout activeTab="guestPractice">
        <div className="mx-auto w-full max-w-[var(--content-max)] px-4 py-8 sm:px-6 sm:py-12 xl:px-8">
          <DeviceGuidance
            onBack={() => navigate('/')}
            backLabel={t('guest.backHome')}
          />
        </div>
      </PublicLayout>
    );
  }

  return (
    <TypingSessionPage
      key={guestAttempt.attemptKey}
      sessionId={guestAttempt.attemptKey}
      mode={t('guest.modeLabel')}
      assignedText={guestAttempt.passage.text}
      isFixture
      isGuest
      onExit={() => navigate('/')}
      onGuestRegister={() => navigate('/register')}
      onNextPassage={() => {
        const nextPassage = getNextGuestPassage(guestAttempt.passage.id);
        setGuestAttempt({
          attemptKey: `${nextPassage.id}-${Date.now()}`,
          passage: nextPassage,
        });
      }}
    />
  );
}

function EmailVerificationRoute() {
  const [params, setParams] = useSearchParams();
  return (
    <PublicLayout activeTab="landing">
      <VerifyEmailPage
        token={params.get('token') || ''}
        onVerified={() => setParams({}, { replace: true })}
      />
    </PublicLayout>
  );
}

function SessionError() {
  const { retrySession } = useAuth();
  const { t } = useTranslation();
  return (
    <div className="mx-auto my-6 max-w-xl">
      <ErrorMessage
        message={t('auth.sessionFailed')}
        onRetry={() => retrySession()}
      />
    </div>
  );
}

function AuthRoute({ mode }) {
  const { status, user, signIn, signUp } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  if (status === 'loading') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-page p-6">
        <Loading label={t('auth.sessionLoading')} />
      </main>
    );
  }
  if (status === 'authenticated')
    return (
      <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />
    );

  const submit = async (credentials) => {
    if (mode === 'register') return signUp(credentials);
    const session = await signIn(credentials);
    const destination = location.state?.from;
    const safeDestination = destination?.pathname?.startsWith('/')
      ? `${destination.pathname}${destination.search || ''}${destination.hash || ''}`
      : null;
    navigate(
      safeDestination
        ? safeDestination
        : session.user.role === 'admin'
          ? '/admin'
          : session.user.placementDone === false
            ? '/placement'
            : '/dashboard',
      { replace: true },
    );
    return session;
  };

  return (
    <PublicLayout activeTab="landing">
      <LandingPage
        onStartLearning={() => navigate('/register')}
        onLogin={() => navigate('/login')}
      />
      {location.state?.reason === 'auth-required' && (
        <p
          className="mx-auto mb-4 max-w-xl rounded-control border border-warning-accent/40 bg-warning-soft px-4 py-3 text-center text-warning-text"
          role="status"
        >
          {t('auth.authRequired')}
        </p>
      )}
      {status === 'error' && <SessionError />}
      <AuthModal
        mode={mode}
        onClose={() => navigate('/')}
        onForgotPassword={() => navigate('/forgot-password')}
        onModeChange={(nextMode) =>
          navigate(routeForView(nextMode), { replace: true })
        }
        onSubmit={submit}
      />
    </PublicLayout>
  );
}

function PracticeSetup({ onStart, isGuest = false }) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-195">
      {isGuest && (
        <p
          role="note"
          className="mb-5 rounded-control border border-learning-accent/25 bg-learning-soft px-4 py-3 text-sm font-medium text-learning-strong"
        >
          {t('guest.localOnlyNote')}
        </p>
      )}
      <h1 className="mb-2 font-display text-[32px] font-bold leading-[44px] max-md:text-[24px] max-md:leading-[32px]">
        {t('practice.title')}
      </h1>
      <p className="mb-6 text-muted">
        {isGuest ? t('guest.description') : t('practice.description')}
      </p>
      <div className="tf-card-interactive relative overflow-hidden rounded-card border border-border-subtle bg-surface p-7 shadow-card">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-learning-accent via-learning-accent/60 to-transparent"
        />
        <h2 className="mb-2 font-display text-xl font-bold">
          {t('practice.cardTitle')}
        </h2>
        <p className="mb-6 text-sm leading-relaxed text-muted">
          {isGuest ? t('guest.choosePassageDescription') : t('practice.cardDescription')}
        </p>
        <button
          type="button"
          onClick={onStart}
          className="min-h-12 cursor-pointer rounded-full bg-action-primary px-7 py-2 font-bold text-action-foreground shadow-primary transition hover:bg-action-hover active:translate-y-[1px]"
        >
          {t('practice.start')}
        </button>
      </div>
    </div>
  );
}

function AuthenticatedLayout({
  activeSessionConfig,
  session,
  onClearSession,
  onNavigate,
  onLogout,
  onRetrySession,
  onNextLesson,
  viewportWidth,
}) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();
  const isTypingRoute = isSessionRoutePath(location.pathname);
  const fixtureRoutes = [];
  const usesFixtureData = fixtureRoutes.includes(location.pathname);
  const showDeviceGuidance = isTypingRoute && viewportWidth < 1024;
  const Shell = user?.role === 'admin' ? AdminShell : StudentShell;
  /** Preserve an uncertain/failed attempt until abandonment is confirmed. */
  const leaveSessionFor = async (destination) => {
    if (
      (activeSessionConfig?.source === 'server' || session.status !== 'idle') &&
      !(await session.controller.abandon())
    ) {
      return;
    }
    onClearSession();
    onNavigate(destination);
  };
  const exitSession = () => {
    const courseId =
      session.result?.courseEffect?.courseId ?? activeSessionConfig?.courseId;
    return leaveSessionFor(courseId ? `/courses/${courseId}/path` : 'dashboard');
  };
  const recovering = session.status === 'recovering';
  const needsRecovery =
    session.lostProgress ||
    (session.status === 'error' && !activeSessionConfig);
  if (isTypingRoute && !activeSessionConfig && !recovering && !needsRecovery) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/typing' && activeSessionConfig) {
    return <Navigate to={routeForSession(activeSessionConfig)} replace />;
  }

  const resolveActiveTab = (pathname) => {
    if (pathname.startsWith('/admin/courses')) return 'admin-courses';
    if (pathname === '/admin/users') return 'admin-users';
    if (pathname === '/admin/content') return 'admin-content';
    if (pathname === '/admin/settings') return 'admin-settings';
    if (pathname === '/admin/audit') return 'admin-audit';
    return pathname.slice(1);
  };

  return (
    <>
      <div hidden={isTypingRoute} aria-hidden={isTypingRoute}>
        {session.error && (
          <div className="mx-auto my-4 max-w-4xl">
            <ErrorMessage error={session.error} />
          </div>
        )}
        {session.status === 'start-error' && (
          <p className="mx-auto max-w-4xl px-4 text-muted" role="note">
            {t('sessionFlow.startUncertain')}
          </p>
        )}
        {(recovering || needsRecovery) && !isTypingRoute && (
          <SessionRecovery
            session={session}
            onRestart={onRetrySession}
            onExit={exitSession}
          />
        )}
        <Shell
          activeTab={resolveActiveTab(location.pathname)}
          onNavigate={onNavigate}
          onLogout={onLogout}
          user={user}
        >
          <>
            {usesFixtureData && (
              <p
                className="mb-5 rounded-control border border-warning-accent/40 bg-warning-soft p-3 text-sm text-warning-text"
                role="note"
              >
                {t(
                  location.pathname === '/admin'
                    ? 'common.adminFixtureNotice'
                    : 'common.fixtureNotice',
                )}
              </p>
            )}
            <Outlet />
          </>
        </Shell>
      </div>
      {isTypingRoute && (recovering || needsRecovery) && (
        <SessionRecovery
          session={session}
          onRestart={onRetrySession}
          onExit={exitSession}
        />
      )}
      {activeSessionConfig && !needsRecovery && !recovering && (
        <div
          hidden={!isTypingRoute || showDeviceGuidance}
          aria-hidden={!isTypingRoute || showDeviceGuidance}
        >
          <TypingSessionPage
            key={activeSessionConfig.sessionId}
            sessionId={activeSessionConfig.sessionId}
            mode={activeSessionConfig.mode}
            assignedText={activeSessionConfig.assignedText}
            durationMs={activeSessionConfig.durationMs ?? null}
            isFixture={activeSessionConfig.source !== 'server'}
            isActive={isTypingRoute && !showDeviceGuidance}
            controller={session.controller}
            onRetrySession={onRetrySession}
            onNextLesson={onNextLesson}
            onExit={exitSession}
            onViewProgress={() => leaveSessionFor('progress')}
          />
        </div>
      )}
      {showDeviceGuidance && (
        <Dialog
          open
          onClose={exitSession}
          dismissible={false}
          label={t('typing.deviceGuidanceTitle')}
          className="m-auto w-[calc(100%_-_2rem)] max-w-xl rounded-dialog p-4"
        >
          <DeviceGuidance onBack={exitSession} />
        </Dialog>
      )}
    </>
  );
}

function NotFoundRoute() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-screen items-center justify-center bg-page p-6 text-ink">
      <section className="rounded-card border border-border-subtle bg-surface p-8 text-center shadow-card">
        <h1 className="mb-2 font-display text-2xl font-bold">
          {t('auth.notFoundTitle')}
        </h1>
        <p className="mb-5 text-muted">{t('auth.notFoundDescription')}</p>
        <Link to="/" className="font-bold text-action-link">
          {t('common.back')}
        </Link>
      </section>
    </main>
  );
}

function AppRoutes() {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const session = useTypingSession();
  const { t } = useTranslation();
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 1200 : window.innerWidth,
  );
  const [fixtureSession, setFixtureSession] = useState(null);
  const assignment = session.assignment;
  const activeSessionConfig =
    assignment || session.result
      ? {
          sessionId: assignment?.sessionId ?? session.result.sessionId,
          mode: assignment?.mode ?? 'Adaptive Practice',
          assignedText: assignment?.text ?? '',
          durationMs: assignment?.rules?.durationMs ?? null,
          source: 'server',
          courseId:
            session.result?.courseEffect?.courseId ??
            session.courseContext?.courseId ??
            assignment?.rules?.courseContext?.courseId ??
            assignment?.courseId ??
            fixtureSession?.courseId,
          lessonId:
            session.result?.courseEffect?.lessonId ??
            session.courseContext?.lessonId ??
            assignment?.rules?.lessonId ??
            assignment?.lessonId ??
            fixtureSession?.lessonId,
          enrollmentId:
            session.result?.courseEffect?.enrollmentId ??
            session.courseContext?.enrollmentId ??
            assignment?.rules?.enrollmentId ??
            assignment?.enrollmentId ??
            fixtureSession?.enrollmentId,
        }
      : fixtureSession?.ownerId === user?.id
        ? fixtureSession
        : null;
  const [deviceGuidanceOpen, setDeviceGuidanceOpen] = useState(false);

  useEffect(() => {
    const updateViewportWidth = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', updateViewportWidth);
    return () => window.removeEventListener('resize', updateViewportWidth);
  }, []);

  const onNavigate = (view) => {
    const path = typeof view === 'string' && view.startsWith('/') ? view : routeForView(view);
    navigate(path);
  };

  /** Launch one desktop attempt; phone guidance returns without API or fixture creation. */
  const launchTyping = async (config = {}) => {
    // Check the live viewport before any request. A guidance-only visit must not
    // allocate a server assignment; resizing an existing attempt keeps its state.
    if (window.innerWidth < 1024) {
      setDeviceGuidanceOpen(true);
      return;
    }
    if (config?.resume && activeSessionConfig) {
      navigate(routeForSession(activeSessionConfig));
      return;
    }
    if (
      config?.enrollmentId &&
      config?.lessonId &&
      idSchema.safeParse(config.enrollmentId).success
    ) {
      if (
        await session.controller.startCourse({
          enrollmentId: config.enrollmentId,
          lessonId: config.lessonId,
          courseId: config.courseId,
        })
      ) {
        navigate(
          config.courseId
            ? `/courses/${config.courseId}/lessons/${config.lessonId}`
            : '/practice/session',
        );
      }
      return;
    }
    if (config?.serverReview || config?.mode === 'review') {
      if (
        await session.controller.startReview({
          focusKeys: config?.focusKeys,
        })
      ) {
        navigate('/review/session');
      }
      return;
    }
    if (config?.serverPlacement || config?.mode === 'placement') {
      if (await session.controller.startPlacement()) {
        navigate('/placement/session');
      }
      return;
    }
    if (config?.serverPractice) {
      if (
        await session.controller.startPractice({
          focusKeys: config?.focusKeys,
        })
      ) {
        navigate('/practice/session');
      }
      return;
    }
    if (config?.courseId || config?.mode || config?.assignedText) {
      const nextFixture = {
        ownerId: user?.id,
        sessionId: `fixture-${Date.now()}`,
        mode: config.mode || 'Sample Practice',
        assignedText:
          config.assignedText ||
          'asdf jkl; asdf jkl; fdsa ;lkj asdf jkl; reed feed seek keel free',
        source: 'development-fixture',
        courseId: config.courseId,
        lessonId: config.lessonId,
        enrollmentId: config.enrollmentId,
      };
      setFixtureSession(nextFixture);
      navigate(routeForSession(nextFixture));
      return;
    }
    if (await session.controller.startPractice()) {
      navigate('/practice/session');
    }
  };


  /** Local logout always clears private state, even if server revocation fails. */
  const handleLogout = async () => {
    session.controller.clear();
    setFixtureSession(null);
    navigate('/', { replace: true });
    try {
      await signOut();
    } catch {
      // AuthProvider clears protected cache in its finally block.
    }
  };

  /** Launch the newly unlocked next course lesson directly from the result screen. */
  const startNextCourseLesson = async ({ enrollmentId, lessonId, courseId }) => {
    if (!enrollmentId || !lessonId) {
      return;
    }
    await launchTyping({
      enrollmentId,
      lessonId,
      courseId: courseId ?? activeSessionConfig?.courseId,
    });
  };

  /** Replacement is explicit; a failed abandon must not create a new attempt. */
  const restartSession = async () => {
    if (window.innerWidth < 1024) {
      setDeviceGuidanceOpen(true);
      return;
    }
    const targetRoute = routeForSession(activeSessionConfig);
    if (await session.controller.restart()) {
      navigate(targetRoute);
    }
  };

  return (
    <>
      <Dialog
        open={deviceGuidanceOpen}
        onClose={() => setDeviceGuidanceOpen(false)}
        label={t('typing.deviceGuidanceTitle')}
        className="m-auto w-[calc(100%_-_2rem)] max-w-xl rounded-dialog p-4"
      >
        <DeviceGuidance
          onBack={() => setDeviceGuidanceOpen(false)}
          backLabel={t('common.back')}
        />
      </Dialog>
      <Routes>
        <Route path="/" element={<LandingRoute />} />
        <Route
          path="/practice"
          element={
            <PracticeEntryRoute
              onStartStudentPractice={() =>
                launchTyping({
                  mode: 'Adaptive Practice',
                  serverPractice: true,
                })
              }
              onNavigate={onNavigate}
              onLogout={handleLogout}
              viewportWidth={viewportWidth}
            />
          }
        />
        <Route
          path="/guest/practice"
          element={<Navigate to="/practice" replace />}
        />
        <Route
          path="/about"
          element={
            <PublicLayout activeTab="about">
              <AboutPage />
            </PublicLayout>
          }
        />
        <Route
          path="/privacy"
          element={
            <PublicLayout activeTab="privacy">
              <PrivacyHowItWorksPage />
            </PublicLayout>
          }
        />
        <Route
          path="/how-it-works"
          element={
            <PublicLayout activeTab="privacy">
              <PrivacyHowItWorksPage />
            </PublicLayout>
          }
        />
        <Route path="/verify-email" element={<EmailVerificationRoute />} />
        <Route
          path="/forgot-password"
          element={
            <PublicLayout activeTab="landing">
              <ForgotPasswordPage />
            </PublicLayout>
          }
        />
        <Route
          path="/reset-password"
          element={
            <PublicLayout activeTab="landing">
              <ResetPasswordPage />
            </PublicLayout>
          }
        />
        <Route path="/login" element={<AuthRoute mode="login" />} />
        <Route path="/register" element={<AuthRoute mode="register" />} />

        <Route element={<RequireAuth />}>
          <Route
            element={
              <AuthenticatedLayout
                activeSessionConfig={activeSessionConfig}
                session={session}
                onClearSession={session.controller.clear}
                onNavigate={onNavigate}
                onLogout={handleLogout}
                onRetrySession={restartSession}
                onNextLesson={startNextCourseLesson}
                viewportWidth={viewportWidth}
              />
            }
          >
            <Route element={<RequireRole role="student" />}>
              <Route
                path="/dashboard"
                element={
                  <Dashboard
                    launchPending={['starting', 'recovering'].includes(
                      session.status,
                    )}
                    hasActiveSession={Boolean(activeSessionConfig)}
                    onResumeSession={() =>
                      navigate(routeForSession(activeSessionConfig))
                    }
                    onStartPractice={() =>
                      launchTyping({
                        mode: 'Adaptive Practice',
                        serverPractice: true,
                      })
                    }
                    onNavigate={onNavigate}
                  />
                }
              />
              <Route
                path="/learning-path"
                element={<Navigate to="/courses" replace />}
              />
              <Route
                path="/path"
                element={<Navigate to="/courses" replace />}
              />
              <Route
                path="/placement"
                element={
                  <PlacementPage
                    onStartPlacement={(config) => launchTyping(config)}
                  />
                }
              />
              <Route
                path="/review"
                element={
                  <ReviewPage
                    onStartReview={(config) => launchTyping(config)}
                  />
                }
              />
              <Route path="/progress" element={<ProgressView />} />
              <Route path="/achievements" element={<AchievementsView />} />
              <Route path="/courses" element={<CourseLibraryPage />} />
              <Route path="/courses/:courseId" element={<CourseDetailPage />} />
              <Route
                path="/courses/:courseId/path"
                element={
                  <CoursePathPage
                    onStartLesson={(lesson, context) =>
                      launchTyping({
                        mode: lesson.title,
                        courseId: context.courseId,
                        lessonId: lesson.id,
                        enrollmentId: context.enrollmentId,
                        type: lesson.type,
                      })
                    }
                    activeSession={activeSessionConfig}
                    onAbandonActiveSession={() => {
                      session.controller.clear();
                      setFixtureSession(null);
                    }}
                  />
                }
              />
              <Route path="/my-courses" element={<MyCoursesPage />} />
              <Route path="/practice/session" element={null} />
              <Route path="/review/session" element={null} />
              <Route path="/placement/session" element={null} />
              <Route path="/courses/:courseId/lessons/:lessonId" element={null} />
              <Route path="/typing" element={null} />
            </Route>
            <Route element={<RequireRole role="admin" />}>
              <Route path="/admin" element={<AdminView section="overview" />} />
              <Route path="/admin/users" element={<AdminView section="users" />} />
              <Route path="/admin/content" element={<AdminView section="content" />} />
              <Route path="/admin/settings" element={<AdminView section="settings" />} />
              <Route path="/admin/audit" element={<AdminView section="audit" />} />
              <Route path="/admin/courses" element={<AdminCoursesPage />} />
              <Route path="/admin/courses/new" element={<CourseEditorPage />} />
              <Route
                path="/admin/courses/:courseId/edit"
                element={<CourseEditorPage />}
              />
              <Route
                path="/admin/courses/:courseId/preview"
                element={<CoursePreviewPage />}
              />
            </Route>
            <Route element={<RequireRole role={['student', 'admin']} />}>
              <Route
                path="/profile"
                element={
                  <ProfileView
                    user={user}
                    onAccountDeleted={() => navigate('/', { replace: true })}
                    onPasswordChanged={() =>
                      navigate('/login', { replace: true })
                    }
                  />
                }
              />
            </Route>
            <Route
              path="/app"
              element={
                <Navigate
                  to={user?.role === 'admin' ? '/admin' : '/dashboard'}
                  replace
                />
              }
            />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundRoute />} />
      </Routes>
    </>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
