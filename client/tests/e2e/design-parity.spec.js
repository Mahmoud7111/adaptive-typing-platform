/**
 * FE-26 DESIGN.md visual, responsive, theme, Arabic/RTL, 200% zoom, reduced-motion,
 * forced-colours, and WCAG 2.2 AA accessibility parity checks across all 10 anchor
 * compositions and their named stress states (SYS-53–56, DESIGN.md sections 1–12).
 *
 * Anchor compositions verified:
 *   01 Landing (`/`)
 *   02 Log in (`/login`)
 *   03 Register (`/register`)
 *   04 Dashboard (`/dashboard` at 1440×1024 and 1024×768)
 *   05 Course learning path (`/learning-path` and `/courses/c-foundations-01/path`)
 *   06 Active typing (`/typing` at 1440×1024, 1024×768, and <1024px device guidance)
 *   07 Official result (completed session result at 1440×1024 and 320px unavailable-metric stress)
 *   08 Progress (`/progress` separated trends, heat map, selected-key evidence, tables)
 *   09 Admin overview (`/admin` aggregates, analytics window filter, logical RTL table)
 *   10 Mobile dashboard (`/dashboard` at 390×844 and 320px 200% zoom stress)
 *
 * Uses intercepted HTTP fixtures only; never writes to a developer database.
 */
import { test, expect } from '../support/browser.js';
import AxeBuilder from '@axe-core/playwright';
import {
  completedSessions,
  dashboardResponse,
  keyStats,
  newStudentDashboardResponse,
  pathResponse,
  sessionAssignment,
  sessionResult,
  studentUser,
} from '../fixtures/data.js';

/**
 * Build a deterministic admin analytics payload for `/api/v1/admin/analytics`.
 *
 * @param {string} [win='7d'] Selected analytics window.
 * @returns {object} Mock analytics payload including a zero-denominator key and null AI pass rate.
 */
function buildAnalyticsFixture(win = '7d') {
  return {
    window: win,
    windowStart: '2026-11-19T00:00:00.000Z',
    windowEnd: '2026-11-26T00:00:00.000Z',
    activeUsers: {
      count: 14,
      windowDays: win === '90d' ? 90 : win === '30d' ? 30 : 7,
    },
    sessions: {
      total: 42,
      byMode: { practice: 30, placement: 12 },
      completionRate: 0.905,
    },
    speedByMode: [
      {
        mode: 'practice',
        sessionCount: 30,
        avgNetWpm: 46.4,
        avgGrossWpm: 49.1,
        avgRawAccuracy: 94.2,
        avgFinalAccuracy: 95.5,
      },
    ],
    problemKeys: [
      { key: 'p', errorCount: 18, attemptCount: 120, errorRate: 0.15 },
      { key: 'q', errorCount: 0, attemptCount: 0, errorRate: null },
    ],
    generation: {
      totalAssignments: 42,
      aiPassCount: 0,
      fallbackCount: 42,
      aiPassRate: null,
      fallbackRate: 1,
    },
    pagination: { page: 1, pageSize: 20, total: 2 },
  };
}

/**
 * Intercept `/api/v1/**` traffic for parity tests across public, student, and admin anchors.
 *
 * @param {import('@playwright/test').Page} page Playwright page instance.
 * @param {object} [options] Fixture configuration.
 */
async function mockParityApi(
  page,
  {
    role = null,
    theme = 'light',
    locale = 'en',
    dashboardPayload = dashboardResponse,
    resultOverride = sessionResult,
    assignmentText = 'ab',
  } = {},
) {
  const user = role
    ? {
        ...studentUser,
        role,
        preferences: { themePreference: theme, uiLocale: locale },
      }
    : null;

  const assignment = {
    ...sessionAssignment,
    text: assignmentText,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  };

  await page.addInitScript(
    ({ initialTheme, initialLocale }) => {
      localStorage.setItem('typeflow_theme_pref', initialTheme);
      localStorage.setItem('typeflow_locale_pref', initialLocale);
    },
    { initialTheme: theme, initialLocale: locale },
  );

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');

    if (path === '/auth/me') {
      return route.fulfill({
        status: user ? 200 : 401,
        json: user
          ? { user, csrfToken: 'a'.repeat(64) }
          : { error: { code: 'UNAUTHENTICATED' } },
      });
    }
    if (path === '/auth/login' && request.method() === 'POST') {
      return route.fulfill({
        status: 401,
        json: { error: { code: 'INVALID_CREDENTIALS' } },
      });
    }
    if (path === '/users/me' && request.method() === 'PATCH') {
      const patch = request.postDataJSON();
      if (user && patch?.preferences) {
        user.preferences = { ...user.preferences, ...patch.preferences };
      }
      return route.fulfill({ json: { user } });
    }
    if (path === '/dashboard') {
      return route.fulfill({ json: dashboardPayload });
    }
    if (path === '/path' || path === '/path/keyboard') {
      return route.fulfill({ json: pathResponse });
    }
    if (path === '/progress') {
      return route.fulfill({
        json: {
          sessions: completedSessions,
          keys: keyStats,
        },
      });
    }
    if (path === '/sessions' && request.method() === 'POST') {
      return route.fulfill({ json: assignment });
    }
    if (path === `/sessions/${assignment.sessionId}/submit`) {
      return route.fulfill({ json: resultOverride });
    }
    if (path === `/sessions/${assignment.sessionId}`) {
      return route.fulfill({ json: resultOverride });
    }
    if (path.endsWith('/abandon')) {
      return route.fulfill({ json: { status: 'abandoned' } });
    }
    if (path === '/admin/ping') {
      return route.fulfill({ json: { message: 'Admin access verified' } });
    }
    if (path === '/admin/analytics') {
      const win = url.searchParams.get('window') || '7d';
      return route.fulfill({ json: buildAnalyticsFixture(win) });
    }
    if (
      path.startsWith('/courses') ||
      path === '/users/me/enrollments' ||
      path.startsWith('/enrollments/')
    ) {
      return route.abort('connectionrefused');
    }
    return route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND' } },
    });
  });
}

/**
 * Assert that the page has zero horizontal page overflow at the active viewport.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 */
async function expectNoHorizontalOverflow(page) {
  const metrics = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Expected scrollWidth (${metrics.scrollWidth}) <= clientWidth (${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

/**
 * Run axe-core WCAG 2.0/2.1/2.2 Level A & AA checks on the requested region.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 * @param {string} [selector='#main-content'] CSS selector scope.
 */
async function expectWcagClean(page, selector = '#main-content') {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

test('FE-26 [01 Landing] preserves section 9.3 order, Light/Dark tokens, Arabic RTL, 1440..320 reflow, and 200% zoom stress', async ({
  page,
}) => {
  await mockParityApi(page, { theme: 'light', locale: 'en' });
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto('/');

  // Verify semantic tokens resolve to exact DESIGN.md values in Light mode.
  const lightFocusRing = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--tf-color-focus-ring')
      .trim()
      .toUpperCase(),
  );
  expect(lightFocusRing).toBe('#2858C1');

  // Verify section 9.3 visual top-to-bottom order.
  const sectionOrder = await page.evaluate(() => {
    const selectors = [
      '.landing-hero',
      '#how-it-works',
      '.landing-dashboard-preview',
      '#touch-statement-title',
      '#course-preview',
      '.landing-focus-section',
      '#questions',
      '.landing-closing',
      'footer.landing-footer',
    ];
    return selectors.map(
      (sel) => document.querySelector(sel)?.getBoundingClientRect().top ?? -1,
    );
  });
  for (let index = 1; index < sectionOrder.length; index += 1) {
    expect(sectionOrder[index]).toBeGreaterThan(sectionOrder[index - 1]);
  }
  await expectWcagClean(page);

  for (const [width, height] of [
    [1280, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 740],
  ]) {
    await page.setViewportSize({ width, height });
    await expectNoHorizontalOverflow(page);
  }

  // Stress state: Dark + Arabic RTL + reduced motion + 320px + 200% text zoom.
  await mockParityApi(page, { theme: 'dark', locale: 'ar' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const darkFocusRing = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--tf-color-focus-ring')
      .trim()
      .toUpperCase(),
  );
  expect(darkFocusRing).toBe('#9CB9FF');
  await expect(page.locator('.landing-passage')).toHaveAttribute('dir', 'ltr');
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);
});

test('FE-26 [02 Log in & 03 Register] reference 1440px split modal and 320px Arabic/Dark error stress state', async ({
  page,
}) => {
  await mockParityApi(page, { theme: 'light', locale: 'en' });
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto('/login');

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#auth-email')).toBeFocused();
  await expectWcagClean(page, 'dialog[open]');

  // Switch to Register at 1440px reference width.
  await dialog.locator('.auth-switch button').click();
  await expect(page).toHaveURL(/\/register$/);
  await expectWcagClean(page, 'dialog[open]');

  // Stress state: Dark + Arabic RTL at 320px with error alert and mismatch validation.
  await mockParityApi(page, { theme: 'dark', locale: 'ar' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/login');
  await page.locator('#auth-email').fill('layla@example.test');
  await page.locator('#auth-password').fill('WrongPass123');
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page, 'dialog[open]');

  await dialog.locator('.auth-switch button').click();
  await expect(page).toHaveURL(/\/register$/);
  await page.locator('#auth-email').fill('layla@example.test');
  await page.locator('#auth-password').fill('Example123');
  await page.locator('#auth-confirm-password').fill('Mismatch999');
  await dialog.locator('button[type="submit"]').click();
  await expect(page.locator('#auth-confirm-password')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page, 'dialog[open]');
});

test('FE-26 [04 Dashboard & 10 Mobile dashboard] reference 1440px/1024px/390px and 320px 200% zoom + empty-history stress', async ({
  page,
}) => {
  await mockParityApi(page, { role: 'student', theme: 'light', locale: 'en' });
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto('/dashboard');
  await expect(page.locator('#main-content')).toBeVisible();

  // Verify streak panel uses DESIGN.md product colour pair (#F9E7D5 -> rgb(249, 231, 213)).
  const lightStreakBg = await page
    .locator('.bg-streak-panel')
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(lightStreakBg).toBe('rgb(249, 231, 213)');
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);

  // 1024px stacked rail and 390×844 Mobile dashboard anchor (10 Mobile dashboard).
  for (const [width, height] of [
    [1024, 768],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await expectNoHorizontalOverflow(page);
  }

  // Stress state: Dark + Arabic RTL + new-learner empty history + 320px at 200% font size.
  await mockParityApi(page, {
    role: 'student',
    theme: 'dark',
    locale: 'ar',
    dashboardPayload: newStudentDashboardResponse,
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/dashboard');
  const darkStreakBg = await page
    .locator('.bg-streak-panel')
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(darkStreakBg).toBe('rgb(64, 49, 41)');
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);
});

test('FE-26 [05 Course learning path] reference 1440px hit-targets/tokens and 320px Arabic/Dark prerequisite-locked stress', async ({
  page,
}) => {
  await mockParityApi(page, { role: 'student', theme: 'light', locale: 'en' });
  await page.setViewportSize({ width: 1440, height: 1024 });

  // Global key-group path (/learning-path) hit-target >= 44px check.
  await page.goto('/learning-path');
  const placementPill = page.getByRole('button', {
    name: /Diagnostic Placement/i,
  });
  await expect(placementPill).toBeVisible();
  const pillBox = await placementPill.boundingBox();
  expect(pillBox.height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);

  // Course unit/lesson path (/courses/c-foundations-01/path) at 1440px reference width.
  await page.goto('/courses/c-foundations-01/path');
  await expect(
    page.getByRole('heading', { name: 'Touch Typing Foundations' }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);

  // Stress state: Dark + Arabic RTL + prerequisite warning scenario at 320px.
  await mockParityApi(page, { role: 'student', theme: 'dark', locale: 'ar' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/courses/c-foundations-01/path');
  await page
    .getByRole('button', { name: /متطلبات غير مستوفاة|Unmet Prerequisites/i })
    .click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);
});

test('FE-26 [06 Active typing & 07 Official result] reference 1440px/1024px tokens, <1024px guidance, and unavailable-metric result stress', async ({
  page,
}) => {
  const unavailableMetricResult = {
    ...sessionResult,
    metrics: {
      ...sessionResult.metrics,
      rawAccuracy: null,
    },
  };

  await mockParityApi(page, {
    role: 'student',
    theme: 'light',
    locale: 'en',
    assignmentText: 'ab',
    resultOverride: unavailableMetricResult,
  });
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto('/dashboard');
  await page
    .getByRole('button', { name: 'Start adaptive practice', exact: true })
    .click();

  // Anchor 06 Active typing at 1440×1024: verify pale-blue keyboard case (#E1E9F6 -> rgb(225, 233, 246)).
  const keyboardCase = page.getByRole('group', {
    name: /Physical English QWERTY keyboard guide/i,
  });
  await expect(keyboardCase).toBeVisible();
  const caseBg = await keyboardCase.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  expect(caseBg).toBe('rgb(225, 233, 246)');
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);

  // Minimum supported desktop study viewport (1024×768) + Large text & Reduced pressure stress.
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByRole('button', { name: /Large text:/i }).click();
  await page.getByRole('button', { name: /Reduced pressure:/i }).click();
  await expectNoHorizontalOverflow(page);

  // Sub-1024px phone viewport triggers physical-keyboard guidance without discarding session.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1024 });

  // Complete session to enter Anchor 07 Official result at 1440×1024.
  const input = page.getByRole('textbox', { name: 'Typing input stream' });
  await input.focus();
  await input.press('a');
  await input.press('b');

  await expect(
    page.getByText('These performance metrics were scored and saved by the server.'),
  ).toBeVisible();
  // Null rawAccuracy must render unavailable copy rather than 0%.
  await expect(
    page.getByText('Unavailable', { exact: true }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);

  // Anchor 07 stress state: 320px reflow at 200% text size.
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await expectNoHorizontalOverflow(page);
});

test('FE-26 [08 Progress & 09 Admin overview] reference 1440px chart/evidence tokens and 320px Dark/Arabic stress states', async ({
  page,
}) => {
  // Anchor 08 Progress at 1440×1024 Light.
  await mockParityApi(page, { role: 'student', theme: 'light', locale: 'en' });
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto('/progress');

  await expect(
    page.getByRole('heading', { name: 'Progress & Session Analytics' }),
  ).toBeVisible();
  // Verify DESIGN.md chart speed (#245BC4 -> rgb(36, 91, 196)) and selected-key evidence (#DCE8FF -> rgb(220, 232, 255)).
  const speedColor = await page
    .locator('.text-chart-speed')
    .first()
    .evaluate((el) => getComputedStyle(el).color);
  expect(speedColor).toBe('rgb(36, 91, 196)');
  const evidenceBg = await page
    .locator('.bg-selected-key-evidence')
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(evidenceBg).toBe('rgb(220, 232, 255)');
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);

  // Anchor 08 stress state: Dark + Arabic RTL at 320px with locked/null latency key selected.
  await mockParityApi(page, { role: 'student', theme: 'dark', locale: 'ar' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/progress');
  const darkEvidenceBg = await page
    .locator('.bg-selected-key-evidence')
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(darkEvidenceBg).toBe('rgb(30, 53, 81)');
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);

  // Anchor 09 Admin overview at 1440×1024 Light + 320px Dark/Arabic 200% zoom stress.
  await mockParityApi(page, { role: 'admin', theme: 'light', locale: 'en' });
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto('/admin');
  const windowSelect = page.locator('#analytics-window');
  await expect(windowSelect).toBeVisible();
  const selectBox = await windowSelect.boundingBox();
  expect(selectBox.height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);
  await expectWcagClean(page);

  await mockParityApi(page, { role: 'admin', theme: 'dark', locale: 'ar' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/admin');
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await expectNoHorizontalOverflow(page);
});

test('FE-26 keyboard-only skip-link, 3px focus ring, forced-colours active mode, and dialog focus return work end-to-end', async ({
  page,
}) => {
  await mockParityApi(page, { role: 'student', theme: 'light', locale: 'en' });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/profile');

  // Wait for authenticated shell and profile fields to mount, then test skip-to-content from top of document.
  const displayNameInput = page.locator('#profile-display-name');
  await expect(displayNameInput).toBeVisible();
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Tab');
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();

  // Focus an input that previously stripped outlines and verify 3px solid outline with 2px offset.
  await displayNameInput.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(displayNameInput).toBeFocused();
  const outlineMetrics = await displayNameInput.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineOffset: style.outlineOffset,
    };
  });
  expect(outlineMetrics.outlineStyle).toBe('solid');
  expect(outlineMetrics.outlineWidth).toBe('3px');
  expect(outlineMetrics.outlineOffset).toBe('2px');

  // Dialog Escape restores focus to opener under forced-colours mode.
  const deleteOpener = page.getByRole('button', {
    name: 'Delete account',
    exact: true,
  });
  await deleteOpener.click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(deleteOpener).toBeFocused();
});
