/**
 * Public landing page: implements the Figma "01 Landing" (node 4:2) 9-section
 * visual story following one keystroke from fingertip to saved evidence and an
 * explained next drill, without fetching or fabricating live student records.
 *
 * Preserves DESIGN.md section 9.3 frame order, Light/Dark semantic tokens,
 * bilingual English/Arabic RTL shell with LTR exercise islands, and reduced-motion
 * accessibility.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { BrandLogo } from '../../components/ui/BrandLogo.jsx';
import { AppearanceSelector } from '../../components/controls/AppearanceSelector.jsx';
import { LanguageSelector } from '../../components/controls/LanguageSelector.jsx';

/**
 * Decorative home-row drill card from the Figma opening frame (node 65:356).
 * Static illustration only: never captures keystrokes or starts a session.
 *
 * @param {object} props Component properties.
 * @param {(key: string) => string} props.t Translation lookup function.
 * @returns {import('react').ReactElement} Home-row drill preview card.
 */
function HomeRowDrillCard({ t }) {
  return (
    <figure className="landing-drill" aria-label={t('landing.drillTitle')}>
      <div className="landing-drill-intro">
        <p className="landing-drill-title">{t('landing.drillTitle')}</p>
        <p className="landing-drill-meta">{t('landing.drillMeta')}</p>
      </div>
      <div className="landing-drill-line">
        <p className="landing-drill-label">{t('landing.drillCaret')}</p>
        <div className="landing-passage" lang="en" dir="ltr">
          <span>{'a s d '}</span>
          <span className="landing-drill-caret" aria-hidden="true" />
          <span>{'f   j k l ;'}</span>
        </div>
      </div>
      <div className="landing-drill-next" aria-hidden="true">
        <span className="landing-drill-keycap" lang="en" dir="ltr">
          F
          <span className="landing-drill-keycap-ridge" />
        </span>
        <span className="landing-drill-next-label">{t('landing.drillNext')}</span>
      </div>
    </figure>
  );
}

/**
 * Decorative sculpted 3D keycap node used in the Figma illustrative course path
 * (node 22:432). Renders the switch housing bevel SVG with the semantic key face.
 *
 * @param {object} props Component properties.
 * @param {string} props.keys Lowercase key pair legend (e.g. "a s", "f j").
 * @param {'completed' | 'current' | 'locked'} props.state Lesson state variant.
 * @returns {import('react').ReactElement} Sculpted keycap illustration.
 */
function SculptedPathKey({ keys, state }) {
  const housingSrc =
    state === 'current'
      ? '/brand/figma/dfe241f6e9cfcd33.svg'
      : state === 'locked'
        ? '/brand/figma/50a8b4b05f8e4dce.svg'
        : '/brand/figma/276b5261ed6c79fc.svg';

  return (
    <span
      className={`tf-sculpted-key tf-sculpted-key--${state}`}
      lang="en"
      dir="ltr"
      aria-hidden="true"
    >
      <img
        src={housingSrc}
        alt=""
        width="82"
        height="72"
        decoding="async"
        className="tf-sculpted-key__housing"
      />
      <span className="tf-sculpted-key__face">{keys}</span>
    </span>
  );
}

/**
 * Static sample learner dashboard inset for Figma section "Inside TypeFlow /
 * dashboard showcase" (node 70:328). Marked aria-hidden so assistive technology
 * reads the labelled section summary rather than non-interactive mockup chrome.
 *
 * @returns {import('react').ReactElement} Decorative workspace preview window.
 */
function DashboardWorkspacePreview() {
  const navLabels = [
    'Dashboard',
    'Courses',
    'Learning path',
    'Practice',
    'Review',
    'Tests',
    'Progress',
    'Achievements',
    'Forum',
  ];

  return (
    <div className="tf-showcase-window" aria-hidden="true" lang="en" dir="ltr">
      <div className="tf-showcase-shell">
        <div className="tf-showcase-sidebar">
          <div className="tf-showcase-brand">
            <BrandLogo compact />
          </div>
          <div className="tf-showcase-nav">
            {navLabels.map((label, idx) => (
              <span
                key={label}
                className={
                  idx === 0
                    ? 'tf-showcase-nav-item tf-showcase-nav-item--active'
                    : 'tf-showcase-nav-item'
                }
              >
                {label}
              </span>
            ))}
          </div>
          <div className="tf-showcase-sidebar-foot">
            <span className="tf-showcase-foot-link">Profile &amp; settings</span>
            <span className="tf-showcase-foot-sub">Sample learner account</span>
          </div>
        </div>

        <div className="tf-showcase-main">
          <div className="tf-showcase-topbar">
            <span className="tf-showcase-crumb">
              TYPEFLOW&nbsp;&nbsp;/&nbsp;&nbsp;PRACTICE NOTEBOOK
            </span>
            <div className="tf-showcase-prefs">
              <span>Appearance</span>
              <span>English</span>
              <span className="tf-showcase-avatar">Sam</span>
            </div>
          </div>

          <div className="tf-showcase-body">
            <div className="tf-showcase-greeting">
              <strong>Welcome back, Sam</strong>
              <span>A little focused practice. A clear next step.</span>
            </div>

            <div className="tf-showcase-columns">
              <div className="tf-showcase-primary-col">
                <div className="tf-showcase-rec">
                  <div className="tf-showcase-rec-eyebrow">
                    <img
                      src="/brand/figma/694afef7d1670bab.svg"
                      alt=""
                      width="13"
                      height="10"
                    />
                    <span>Suggested drill</span>
                  </div>
                  <div className="tf-showcase-rec-title">Return to F and J.</div>
                  <div className="tf-showcase-rec-copy">
                    Your recent sessions include fewer F and J keystrokes. This
                    drill gives both keys another turn.
                  </div>
                  <div className="tf-showcase-rec-keys">
                    <span className="tf-showcase-keycap">f</span>
                    <span className="tf-showcase-keycap">j</span>
                  </div>
                  <div className="tf-showcase-rec-actions">
                    <span className="tf-showcase-cta">Practise F and J</span>
                    <span className="tf-showcase-why">Why this practice?</span>
                  </div>
                  <img
                    src="/brand/figma/6a0b6b2146467f54.svg"
                    alt=""
                    width="182"
                    height="100"
                    className="tf-showcase-rec-art"
                  />
                </div>

                <div className="tf-showcase-path">
                  <div className="tf-showcase-subheading">Your learning path</div>
                  <div className="tf-showcase-path-row tf-showcase-path-row--done">
                    <span className="tf-showcase-node tf-showcase-node--done">
                      a
                    </span>
                    <div>
                      <strong>Find the home keys</strong>
                      <span>Completed</span>
                    </div>
                  </div>
                  <div className="tf-showcase-path-row tf-showcase-path-row--current">
                    <span className="tf-showcase-node tf-showcase-node--current">
                      f j
                    </span>
                    <div>
                      <strong>Build a steady rhythm</strong>
                      <span>Next course lesson</span>
                    </div>
                  </div>
                  <div className="tf-showcase-path-row tf-showcase-path-row--locked">
                    <span className="tf-showcase-node tf-showcase-node--locked">
                      g h
                    </span>
                    <div>
                      <strong>Reach beyond the home row</strong>
                      <span>Complete earlier lessons first</span>
                    </div>
                  </div>
                </div>

                <div className="tf-showcase-journal">
                  <div className="tf-showcase-subheading tf-showcase-journal-head">
                    <img
                      src="/brand/figma/d37cbcef45ef4322.svg"
                      alt=""
                      width="12"
                      height="12"
                    />
                    <span>Practice journal</span>
                  </div>
                  <div className="tf-showcase-table-head">
                    <span>Entry / activity</span>
                    <span>Net WPM</span>
                    <span>Raw accuracy</span>
                  </div>
                  <div className="tf-showcase-table-row">
                    <span>Today&nbsp;&nbsp;/&nbsp;&nbsp;Adaptive practice</span>
                    <strong>38.2</strong>
                    <span>96.4%</span>
                  </div>
                  <div className="tf-showcase-table-row">
                    <span>Yesterday&nbsp;&nbsp;/&nbsp;&nbsp;Key drill</span>
                    <strong>36.8</strong>
                    <span>97.1%</span>
                  </div>
                </div>
              </div>

              <div className="tf-showcase-rail">
                <div className="tf-showcase-rail-card">
                  <strong>Your daily goal</strong>
                  <span>Make practice part of your routine.</span>
                  <span className="tf-showcase-rail-btn">Set daily goal</span>
                </div>

                <div className="tf-showcase-rail-card tf-showcase-rail-card--streak">
                  <div className="tf-showcase-streak-head">
                    <img
                      src="/brand/figma/0144eeec1598ee40.svg"
                      alt=""
                      width="18"
                      height="18"
                    />
                    <strong>4-day streak</strong>
                  </div>
                  <span>Keep showing up. Every session adds evidence.</span>
                  <div className="tf-showcase-rail-divider" />
                  <strong className="tf-showcase-xp">Level 2 · 240 XP</strong>
                </div>

                <div className="tf-showcase-rail-card tf-showcase-rail-card--review">
                  <div className="tf-showcase-streak-head">
                    <img
                      src="/brand/figma/56677af56ebc38d1.svg"
                      alt=""
                      width="10"
                      height="11"
                    />
                    <strong>Time for a review</strong>
                  </div>
                  <span>2 keys are ready for another look.</span>
                  <span className="tf-showcase-rail-btn">View review</span>
                </div>

                <span className="tf-showcase-sample-caption">
                  Sample data for design review
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Render the public landing page following Figma frame "01 Landing" (node 4:2).
 *
 * @param {object} props Component properties.
 * @param {() => void} props.onStartLearning Primary account/learning launch handler.
 * @param {() => void} props.onLogin Secondary login launch handler.
 * @returns {import('react').ReactElement} Public landing page.
 */
export function LandingPage({ onStartLearning, onLogin }) {
  const { t, isRTL } = useTranslation();
  const rootRef = useRef(null);
  const [scrollProgress, setScrollProgress] = useState(0);

  // Track smooth reading progress along the top hairline of the landing page.
  useEffect(() => {
    const updateProgress = () => {
      const scrollable =
        document.documentElement.scrollHeight - window.innerHeight;
      if (scrollable <= 0) {
        setScrollProgress(0);
        return;
      }
      setScrollProgress(Math.min(1, Math.max(0, window.scrollY / scrollable)));
    };
    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
    };
  }, []);

  // One-shot scroll reveal for marketing sections; instant under reduced-motion.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return undefined;
    }
    const targets = [...root.querySelectorAll('[data-reveal]')];
    const prefersReduced = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    )?.matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      for (const el of targets) {
        el.setAttribute('data-visible', 'true');
      }
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute('data-visible', 'true');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -40px 0px' },
    );

    for (const el of targets) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  /** Native fragment navigation stays immediate and keeps keyboard focus at the section. */
  function focusExplanation() {
    document.getElementById('how-it-works')?.focus({ preventScroll: true });
  }

  const samplePathLessons = [
    {
      keys: 'a s',
      state: 'completed',
      offsetClass: 'tf-path-offset--1',
      title: t('landing.sampleLesson1Title'),
      statusLabel: t('landing.sampleLesson1State'),
    },
    {
      keys: 'd f',
      state: 'completed',
      offsetClass: 'tf-path-offset--2',
      title: t('landing.sampleLesson2Title'),
      statusLabel: t('landing.sampleLesson2State'),
    },
    {
      keys: 'f j',
      state: 'current',
      offsetClass: 'tf-path-offset--3',
      title: t('landing.sampleLesson3Title'),
      statusLabel: t('landing.sampleLesson3State'),
    },
    {
      keys: 'g h',
      state: 'locked',
      offsetClass: 'tf-path-offset--2',
      title: t('landing.sampleLesson4Title'),
      statusLabel: t('landing.sampleLesson4State'),
    },
  ];

  const faqItems = [
    {
      key: 'keyboard',
      question: t('landing.keyboardQuestion'),
      answer: t('landing.keyboardAnswer'),
    },
    {
      key: 'placement',
      question: t('landing.placementQuestion'),
      answer: t('landing.placementAnswer'),
    },
    {
      key: 'arabicTyping',
      question: t('landing.arabicTypingQuestion'),
      answer: t('landing.arabicTypingAnswer'),
    },
    {
      key: 'certificate',
      question: t('landing.certificateQuestion'),
      answer: t('landing.certificateAnswer'),
    },
  ];

  return (
    <div ref={rootRef} className="landing-page">
      <div
        aria-hidden="true"
        className="tf-scroll-progress"
        style={{ transform: `scaleX(${scrollProgress})` }}
      />

      {/* Section 1: One keystroke / illustrated opening (Figma 22:302) */}
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-art" aria-hidden="true">
          <img
            src="/brand/finger-ridge-reach.svg"
            alt=""
            width="1440"
            height="270"
            decoding="async"
          />
          <span className="landing-hero-art-key" lang="en" dir="ltr">
            F
          </span>
        </div>
        <div className="landing-hero-copy">
          <h1 id="landing-title">{t('landing.title')}</h1>
          <p className="landing-lead">{t('landing.description')}</p>
          <div className="landing-actions">
            <button
              type="button"
              className="landing-primary tf-btn-shine tf-pressable"
              onClick={onStartLearning}
            >
              {t('landing.start')}
            </button>
            <a
              href="#how-it-works"
              className="landing-secondary tf-pressable"
              onClick={focusExplanation}
            >
              {t('landing.seeHow')}
            </a>
          </div>
          <Link to="/practice" className="landing-guest-link">
            {t('landing.guestContinue')}
            <span aria-hidden="true" className="landing-guest-arrow">
              {isRTL ? '←' : '→'}
            </span>
          </Link>
        </div>
        <HomeRowDrillCard t={t} />
      </section>

      {/* Section 2: Adaptive learning / annotated D–F example (Figma 22:386) */}
      <section
        id="how-it-works"
        tabIndex={-1}
        data-reveal
        className="tf-landing-adaptive"
        aria-labelledby="method-title"
      >
        <div className="tf-landing-adaptive__inner">
          <div className="tf-landing-adaptive__copy">
            <p className="tf-landing-adaptive__eyebrow">
              {t('landing.adaptiveEyebrow')}
            </p>
            <h2 id="method-title" className="tf-landing-adaptive__heading">
              <span>{t('landing.methodTitleLine1')}</span>
              <span>{t('landing.methodTitleLine2')}</span>
            </h2>
            <p className="tf-landing-adaptive__lead">
              {t('landing.adaptiveCopy')}
            </p>
            <Link to="/practice" className="tf-landing-adaptive__link">
              {t('landing.previewTypingLink')}
            </Link>
          </div>

          <figure
            className="tf-evidence-sheet"
            aria-label={t('landing.exampleLabel')}
          >
            <div className="tf-evidence-sheet__top">
              <p className="tf-evidence-sheet__title">
                {t('landing.sheetHeading')}
              </p>
              <div className="tf-evidence-sheet__rule" aria-hidden="true" />

              <div className="tf-evidence-sheet__row">
                <span className="tf-evidence-sheet__label">
                  {t('landing.targetLabel')}
                </span>
                <code
                  className="tf-evidence-sheet__code"
                  lang="en"
                  dir="ltr"
                >
                  a s d f
                </code>
              </div>

              <div className="tf-evidence-sheet__row">
                <span className="tf-evidence-sheet__label">
                  {t('landing.typedLabel')}
                </span>
                <code
                  className="tf-evidence-sheet__code"
                  lang="en"
                  dir="ltr"
                >
                  <span>{'a s d '}</span>
                  <span className="tf-evidence-sheet__miss">d</span>
                </code>
              </div>

              <p className="tf-evidence-sheet__caption">
                {t('landing.substitutionCaption')}
              </p>
            </div>

            <div className="tf-evidence-sheet__band">
              <span className="tf-evidence-sheet__label">
                {t('landing.suggestedDrillLabel')}
              </span>
              <code
                className="tf-evidence-sheet__drill"
                lang="en"
                dir="ltr"
              >
                d f d f
              </code>
            </div>

            <img
              src="/brand/figma/4ec0c5853dbc3593.svg"
              alt=""
              width="175"
              height="151"
              decoding="async"
              aria-hidden="true"
              className="tf-evidence-sheet__trace"
            />
          </figure>
        </div>
      </section>

      {/* Section 3: Inside TypeFlow / dashboard showcase (Figma 70:321) */}
      <section data-reveal className="landing-dashboard-preview" aria-labelledby="dashboard-preview-title">
        <div className="tf-showcase-silhouettes" aria-hidden="true">
          <img
            src="/brand/figma/42918b5efb5ca427.svg"
            alt=""
            width="1440"
            height="660"
            decoding="async"
          />
        </div>
        <div className="tf-showcase-inner">
          <h2 id="dashboard-preview-title" className="tf-showcase-title">
            {t('landing.workspaceHeading')}
          </h2>
          <p className="sr-only">{t('landing.showcaseSampleNotice')}</p>
          <DashboardWorkspacePreview />
        </div>
      </section>

      {/* Section 4: Learning by touch / curved statement (Figma 70:479) */}
      <section
        data-reveal
        className="tf-landing-touch"
        aria-labelledby="touch-statement-title"
      >
        <div className="tf-landing-touch__copy">
          <h2 id="touch-statement-title" className="tf-landing-touch__heading">
            <span>{t('landing.touchHeadingLine1')}</span>
            <span>{t('landing.touchHeadingLine2')}</span>
          </h2>
          <p className="tf-landing-touch__lead">{t('landing.touchLead')}</p>
          <a
            href="#course-preview"
            className="landing-secondary tf-pressable tf-landing-touch__btn"
          >
            {t('landing.exploreCourseBtn')}
          </a>
        </div>
        <div className="tf-landing-touch__arc-wrap" aria-hidden="true">
          <img
            src="/brand/figma/090e48b37e734d22.svg"
            alt=""
            width="1440"
            height="192"
            decoding="async"
            className="landing-touch-art"
          />
        </div>
      </section>

      {/* Section 5: A learning path made of keys (Figma 22:408) */}
      <section
        id="course-preview"
        data-reveal
        className="tf-landing-path"
        aria-labelledby="course-title"
      >
        <div className="tf-landing-path__inner">
          <div className="tf-landing-path__intro">
            <div className="tf-landing-path__folded-map" aria-hidden="true">
              <img
                src="/brand/figma/6898d4ec50f61dbc.svg"
                alt=""
                width="460"
                height="180"
                decoding="async"
              />
            </div>
            <h2 id="course-title" className="tf-landing-path__heading">
              {t('landing.pathHeading')}
            </h2>
            <p className="tf-landing-path__lead">{t('landing.pathLead')}</p>
            <p className="landing-course-status">{t('landing.courseStatus')}</p>
            <Link
              to="/practice"
              className="landing-secondary tf-pressable tf-landing-path__btn"
            >
              {t('landing.exploreCoursesBtn')}
            </Link>
          </div>

          <div className="tf-sample-map">
            <img
              src="/brand/figma/ee761f4a3fffaa75.svg"
              alt=""
              width="616"
              height="490"
              decoding="async"
              aria-hidden="true"
              className="tf-sample-map__terraces"
            />
            <img
              src="/brand/figma/12270e50e04af908.svg"
              alt=""
              width="616"
              height="490"
              decoding="async"
              aria-hidden="true"
              className="landing-map-contours tf-sample-map__contours"
            />
            <img
              src="/brand/figma/97318485f474e62c.svg"
              alt=""
              width="616"
              height="490"
              decoding="async"
              aria-hidden="true"
              className="tf-sample-map__route"
            />
            <span className="tf-paper-margin-rule" aria-hidden="true" />

            <div className="tf-sample-map__header">
              <h3 className="tf-sample-map__title">
                {t('landing.samplePathHeading')}
              </h3>
              <p className="tf-sample-map__sub">{t('landing.samplePathSub')}</p>
            </div>

            <div className="tf-sample-map__nodes" dir="ltr">
              {samplePathLessons.map((lesson) => (
                <div
                  key={lesson.keys}
                  className={`tf-sample-map__row ${lesson.offsetClass}`}
                >
                  <SculptedPathKey keys={lesson.keys} state={lesson.state} />
                  <div
                    className="tf-sample-map__text"
                    dir={isRTL ? 'rtl' : 'ltr'}
                  >
                    <p className="tf-sample-map__lesson-title">
                      {lesson.title}
                    </p>
                    <p
                      className={`tf-sample-map__lesson-state tf-sample-map__lesson-state--${lesson.state}`}
                    >
                      {lesson.statusLabel}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 6: Progress you can understand (Figma 22:506) */}
      <section data-reveal className="landing-focus-section" aria-labelledby="focus-section-title">
        <div className="tf-landing-progress__inner">
          <div className="tf-landing-progress__intro">
            <div className="tf-landing-progress__anatomy" aria-hidden="true">
              <img
                src="/brand/figma/7f105b87742420f5.svg"
                alt=""
                width="500"
                height="152"
                decoding="async"
              />
            </div>
            <h2 id="focus-section-title" className="tf-landing-progress__heading">
              {t('landing.personalTitle')}
            </h2>
            <p className="tf-landing-progress__lead">
              {t('landing.historyLead')}
            </p>
            <button
              type="button"
              onClick={onStartLearning}
              className="tf-landing-progress__link tf-link-underline"
            >
              {t('landing.previewProgressLink')}
            </button>
          </div>

          <div className="tf-key-evidence-sheet">
            <span className="tf-paper-margin-rule" aria-hidden="true" />
            <span className="landing-history-label">
              {t('landing.historyExampleLabel')}
            </span>
            <h3 className="tf-key-evidence-sheet__title">
              {t('landing.evidenceHeading')}
            </h3>

            <div className="tf-key-evidence-sheet__key-row">
              <span
                className="tf-key-evidence-sheet__keycap"
                lang="en"
                dir="ltr"
                aria-hidden="true"
              >
                f
              </span>
              <div className="tf-key-evidence-sheet__detail">
                <strong>{t('landing.evidenceStatus')}</strong>
                <p>{t('landing.evidenceCopy')}</p>
              </div>
            </div>

            <div className="tf-key-evidence-sheet__lines" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>

            <div className="tf-speed-plot-card">
              <h4 className="tf-speed-plot-card__title">
                {t('landing.speedChartTitle')}
              </h4>
              <p className="tf-speed-plot-card__sub">
                {t('landing.speedChartSub')}
              </p>
              <div className="tf-speed-plot-card__body" dir="ltr" lang="en">
                <div className="tf-speed-plot-card__yaxis" aria-hidden="true">
                  <span>60</span>
                  <span>40</span>
                  <span>20</span>
                </div>
                <div className="tf-speed-plot-card__svg-wrap">
                  <img
                    src="/brand/figma/7839008fbfc6097b.svg"
                    alt={t('landing.historySpeedDescription')}
                    width="401"
                    height="153"
                    decoding="async"
                    className="landing-history-chart"
                  />
                </div>
              </div>
              <div
                className="tf-speed-plot-card__dates"
                dir="ltr"
                lang="en"
                aria-hidden="true"
              >
                <span>2 Nov</span>
                <span>4 Nov</span>
                <span>7 Nov</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Questions before you start (Figma 22:536) */}
      <section
        id="questions"
        data-reveal
        className="landing-faq tf-landing-faq"
        aria-labelledby="questions-title"
      >
        <div className="tf-landing-faq__inner">
          <div className="tf-landing-faq__intro">
            <h2 id="questions-title" className="tf-landing-faq__heading">
              <span>{t('landing.faqHeadingLine1')}</span>
              <span>{t('landing.faqHeadingLine2')}</span>
            </h2>
            <p className="tf-landing-faq__lead">{t('landing.faqLead')}</p>
          </div>

          <div className="tf-landing-faq__list">
            {faqItems.map((item) => (
              <details key={item.key} className="tf-landing-faq__item">
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Section 8: Start your learning (Figma 22:557) */}
      <section data-reveal className="landing-closing" aria-labelledby="closing-title">
        <div className="tf-closing-inner">
          <h2 id="closing-title" className="tf-closing-heading">
            {t('landing.closingFingersTitle')}
          </h2>
          <p className="tf-closing-lead">{t('landing.closingFingersLead')}</p>
          <div className="landing-actions tf-closing-actions">
            <button
              type="button"
              className="landing-primary tf-btn-shine tf-pressable"
              onClick={onStartLearning}
            >
              {t('landing.start')}
            </button>
            <button
              type="button"
              className="landing-secondary tf-pressable tf-closing-login"
              onClick={onLogin}
            >
              {t('auth.loginAction')}
            </button>
          </div>
        </div>

        <div className="tf-closing-frieze" aria-hidden="true" dir="ltr" lang="en">
          <img
            src="/brand/figma/2e74f453d4c1fe4d.svg"
            alt=""
            width="1440"
            height="222"
            decoding="async"
            className="tf-closing-frieze__svg"
          />
          <span className="tf-closing-key tf-closing-key--f">F</span>
          <span className="tf-closing-key tf-closing-key--d">D</span>
          <span className="tf-closing-key tf-closing-key--j">J</span>
          <span className="tf-closing-key tf-closing-key--k">K</span>
        </div>
      </section>

      {/* Section 9: Footer / product and navigation (Figma 22:565) */}
      <footer className="landing-footer">
        <div className="tf-landing-footer__inner">
          <div className="tf-landing-footer__columns">
            <div className="tf-landing-footer__brand">
              <BrandLogo />
              <p className="tf-landing-footer__tagline">
                <span>{t('landing.footerTaglineLine1')}</span>
                <span>{t('landing.footerTaglineLine2')}</span>
              </p>
            </div>

            <nav
              aria-label={t('landing.exploreTitle')}
              className="tf-landing-footer__nav"
            >
              <h2>{t('landing.exploreTitle')}</h2>
              <a
                href="#how-it-works"
                onClick={focusExplanation}
                className="tf-link-underline"
              >
                {t('landing.howLink')}
              </a>
              <Link to="/practice" className="tf-link-underline">
                {t('landing.footerLearningPath')}
              </Link>
              <a href="#questions" className="tf-link-underline">
                {t('landing.footerQuestionsLink')}
              </a>
              <Link to="/about" className="tf-link-underline">
                {t('nav.about')}
              </Link>
              <Link to="/privacy" className="tf-link-underline">
                {t('nav.privacy')}
              </Link>
            </nav>

            <nav
              aria-label={t('landing.footerAccountHeading')}
              className="tf-landing-footer__nav"
            >
              <h2>{t('landing.footerAccountHeading')}</h2>
              <button
                type="button"
                onClick={onStartLearning}
                className="tf-link-underline"
              >
                {t('landing.footerCreateAccount')}
              </button>
              <button
                type="button"
                onClick={onLogin}
                className="tf-link-underline"
              >
                {t('auth.loginAction')}
              </button>
              <Link to="/practice" className="tf-link-underline">
                {t('landing.guestContinue')}
              </Link>
            </nav>
          </div>

          <div className="tf-landing-footer__divider" />

          <div className="tf-landing-footer__bottom">
            <div className="tf-landing-footer__prefs">
              <div className="tf-landing-footer__pref-item">
                <AppearanceSelector compact />
                <span>{t('preferences.appearance')}</span>
              </div>
              <div className="tf-landing-footer__pref-item">
                <LanguageSelector compact />
                <span>{t('preferences.language')}</span>
              </div>
            </div>
            <p className="tf-landing-footer__status">
              {t('landing.footerBottomStatus')}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
