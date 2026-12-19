// FE-03 behavior checks use explicit HTTP fixtures; no account or scored session is created.
import { test, expect } from '../support/browser.js';
import { mockPracticeSession } from '../support/typing-session.js';
import AxeBuilder from '@axe-core/playwright';

const student = {
  id: '00000000-0000-4000-8000-000000000003',
  email: 'fe03@example.test',
  name: 'FE-03',
  role: 'student',
  timezone: 'Africa/Cairo',
  targetWpm: 40,
  dailyGoalMinutes: 15,
  largeText: false,
  reducedPressure: false,
  xp: 120,
  level: 1,
  streak: 2,
  preferences: {
    themePreference: 'light',
    uiLocale: 'en',
  },
};

/** Intercept all API traffic so tests cannot write to a developer's database. */
async function mockApi(page, { role, theme = 'light', locale = 'en' } = {}) {
  const user = {
    ...student,
    role,
    preferences: {
      themePreference: theme,
      uiLocale: locale,
    },
  };
  await page.addInitScript(({ theme, locale }) => {
    localStorage.setItem('typeflow_theme_pref', theme);
    localStorage.setItem('typeflow_locale_pref', locale);
  }, { theme, locale });

  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) {
      return route.fulfill({
        status: role ? 200 : 401,
        json: role
          ? { user, csrfToken: 'a'.repeat(64) }
          : { error: { code: 'UNAUTHENTICATED' } },
      });
    }
    if (path.endsWith('/users/me') && route.request().method() === 'PATCH') {
      const patch = route.request().postDataJSON();
      user.preferences = {
        ...user.preferences,
        ...patch.preferences,
      };
      return route.fulfill({ json: { user } });
    }
    if (path.endsWith('/admin/ping')) {
      return route.fulfill({ json: { message: 'Fixture access check' } });
    }
    if (path.endsWith('/gamification')) {
      return route.fulfill({
        json: {
          xp: 120,
          level: 1,
          streak: 2,
          dailyGoal: {
            goalMinutes: 15,
            minutesToday: 5,
            done: false,
          },
        },
      });
    }
    return route.fulfill({
      status: 503,
      json: { error: { code: 'SERVICE_UNAVAILABLE' } },
    });
  });
}

/** Assert reflow instead of masking overflow with body overflow-x:hidden. */
async function expectReflow(page) {
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
    overflowing: [...document.querySelectorAll('body *')]
      .filter(element => element.scrollWidth > element.clientWidth + 1)
      .map(element => ({
        tag: element.tagName.toLowerCase(),
        className: typeof element.className === 'string' ? element.className : '',
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        right: Math.round(element.getBoundingClientRect().right),
        text: element.textContent.trim().slice(0, 60),
      }))
      .sort((first, second) => (second.scrollWidth - second.clientWidth) - (first.scrollWidth - first.clientWidth))
      .slice(0, 5),
  }));
  expect(
    dimensions.scroll,
    `Horizontal overflow at ${dimensions.width}px: ${JSON.stringify(dimensions.overflowing)}`,
  ).toBeLessThanOrEqual(dimensions.width + 1);
}

/** Restrict automated accessibility review to the FE-03 shared interface. */
async function expectAccessible(page, selector) {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

for (const locale of ['en', 'ar']) {
  for (const theme of ['light', 'dark']) {
    for (const role of ['public', 'student', 'admin']) {
      test(`${role} navigation reflows at 320px in ${locale}/${theme}`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width: 320, height: 740 });
        await mockApi(page, {
          role: role === 'public' ? undefined : role,
          theme,
          locale,
        });
        await page.goto(role === 'public' ? '/' : role === 'admin' ? '/admin' : '/practice');
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expectReflow(page);

        const trigger = page.getByRole('button', {
          name: locale === 'ar' ? 'فتح قائمة التنقل' : 'Open navigation menu',
        });
        await trigger.focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await expectAccessible(page, 'dialog[open]');
        await page.screenshot({ path: testInfo.outputPath('mobile-drawer.png') });

        // Exercise forward/backward traversal while the background is inert.
        for (let index = 0; index < 16; index += 1) {
          await page.keyboard.press(index % 2 ? 'Shift+Tab' : 'Tab');
          expect(await page.evaluate(() => Boolean(document.activeElement.closest('dialog[open]')))).toBe(true);
        }
        await page.keyboard.press('Escape');
        await expect(dialog).not.toBeVisible();
        await expect(trigger).toBeFocused();
        await expectReflow(page);
        await expectAccessible(page, 'header');
        await page.screenshot({
          path: testInfo.outputPath('mobile-page.png'),
          fullPage: true,
        });
        await page.setViewportSize({ width: 1280, height: 900 });
        await expectReflow(page);
        await expectAccessible(page, role === 'public' ? 'header' : 'aside');
      });
    }
  }
}

test('account menus navigate by keyboard, with the same admin actions on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await mockApi(page, { role: 'admin' });
  await page.goto('/admin');
  const desktopActions = await page.locator('aside nav button').allTextContents();
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  expect(await page.locator('dialog nav button').allTextContents()).toEqual(desktopActions);
  const profile = page.getByRole('dialog').getByRole('button', { name: 'Profile & Settings' });
  await profile.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.locator('#main-content')).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('aside nav').getByRole('button', { name: 'Admin Panel' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin$/);
});

test('public mobile header stays compact and puts labeled preferences in its navigation drawer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await mockApi(page, { theme: 'light' });
  await page.goto('/');

  const header = page.locator('.public-site-header');
  await expect(header.getByRole('button', { name: 'Get Started' })).toBeVisible();
  const menuButton = header.getByRole('button', { name: 'Open navigation menu' });
  expect(
    await menuButton.evaluate((element) => getComputedStyle(element).color),
  ).toBe('rgb(245, 243, 240)');
  await expect(
    header.getByRole('button', { name: /^Appearance:/ }),
  ).toHaveCount(0);
  expect(
    await header.evaluate((element) => element.getBoundingClientRect().height),
  ).toBeLessThanOrEqual(66);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(321);

  await header.getByRole('button', { name: 'Open navigation menu' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('Language', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Appearance', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: 'Appearance: Light' }).click();
  await drawer.getByRole('menuitemradio', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(header.getByText('Language', { exact: true })).toBeVisible();
  await expect(header.getByText('Appearance', { exact: true })).toBeVisible();
});

test('public keyboard navigation reaches every destination and returns focus from authentication', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await page.getByRole('button', { name: 'Open navigation menu' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: 'Log In', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel('Email Address')).toBeFocused();
  await expectAccessible(page, 'dialog[open]');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.locator('#main-content')).toBeFocused();
});

test('typing assignment and entered characters survive theme, RTL and viewport changes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const flow = await mockPracticeSession(page);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /^Appearance:/ }).click();
  await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).click();
  await page.getByRole('button', { name: 'Language: English' }).click();
  await page.getByRole('menuitemradio', { name: 'العربية', exact: true }).click();
  await page.getByRole('button', { name: 'ابدأ تدريبًا تكيفيًا' }).click();
  const input = page.getByRole('textbox', {
    name: 'حقل إدخال تمرين الكتابة',
  });
  await input.pressSequentially(flow.assignment.text.slice(0, 3));
  const passage = input.locator('..').locator('.select-none');
  const text = await passage.textContent();
  const correctCount = await passage.locator('span.text-success-text').count();
  expect(correctCount).toBe(3);

  // Motion and viewport changes preserve the active assignment and typed feedback.
  const caret = passage.locator('span.relative').last();
  expect(await caret.evaluate(element => getComputedStyle(element, '::before').animationName)).toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(passage).toHaveText(text);
  expect(await passage.locator('span.text-success-text').count()).toBe(correctCount);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(passage).toHaveText(text);
  expect(await passage.evaluate(element => getComputedStyle(element).direction)).toBe('ltr');
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(passage).toHaveText(text);
  expect(await passage.locator('span.text-success-text').count()).toBe(correctCount);
  await expectReflow(page);
});

test('live review queue shows only the worst 3 keys and sends selected focusKeys when starting practice', async ({ page }) => {
  const flow = await mockPracticeSession(page);
  await page.route('**/api/v1/path', (route) =>
    route.fulfill({
      json: {
        groups: [{ id: 1, name: 'Home row', keys: 'asdfjkl;', prerequisiteId: null, isActive: true }],
        keys: [
          { key: 'a', status: 'mastered', accuracy: 99, avgMs: 180, attempts: 40, latencySamples: 35, sessions: 3, reviewDue: false },
          { key: 's', status: 'mastered', accuracy: 97, avgMs: 210, attempts: 30, latencySamples: 28, sessions: 2, reviewDue: false },
          { key: 'f', status: 'in_progress', accuracy: 91, avgMs: 280, attempts: 12, latencySamples: 10, sessions: 1, reviewDue: false },
          { key: 'q', status: 'in_progress', accuracy: 84, avgMs: 340, attempts: 8, latencySamples: 7, sessions: 1, reviewDue: false },
          { key: 'z', status: 'in_progress', accuracy: 78, avgMs: 410, attempts: 6, latencySamples: 5, sessions: 1, reviewDue: false },
        ],
        recommendation: { activity: 'practice', reason: 'Focus on your weakest keys.' },
      },
    }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto('/review');
  await expect(page.getByRole('heading', { name: 'Spaced Memory Review' })).toBeVisible();
  await expect(page.getByLabel('Select review queue state scenario')).toHaveCount(0);

  // Only the worst 3 keys (Z, Q, F) are displayed; stronger keys (A, S) are excluded.
  await expect(page.getByText('Key Z', { exact: true })).toBeVisible();
  await expect(page.getByText('Key Q', { exact: true })).toBeVisible();
  await expect(page.getByText('Key F', { exact: true })).toBeVisible();
  await expect(page.getByText('Key A', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Key S', { exact: true })).toHaveCount(0);

  // Clicking "Review This Key" on the first card (Key Z) sends focusKeys: ['z'].
  await page.getByRole('button', { name: 'Review This Key' }).first().click();
  await expect(page).toHaveURL(/\/typing$/);
  expect(flow.startBodies).toEqual([{ mode: 'practice', focusKeys: ['z'] }]);
});

test('admin sections and table remain reachable at 320px and increased text size', async ({ page }) => {
  await mockApi(page, { role: 'admin', theme: 'dark', locale: 'ar' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/admin');
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  const sections = page.getByRole('navigation', { name: 'أقسام الإدارة' });
  for (const button of await sections.getByRole('button').all()) {
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expectReflow(page);
  }
  await sections.getByRole('button', { name: 'المستخدمون' }).click();
  await expect(page.getByRole('region', { name: /دليل المستخدمين/ })).toBeVisible();
});

test('preference menus support arrows, Home/End, Escape and focus return', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await mockApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Appearance: Light' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'Light' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Appearance: Dark' })).toBeFocused();
  await page.getByRole('button', { name: 'Language: English' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByRole('button', { name: /اللغة/ }).click();
  await expectReflow(page);
  await page.keyboard.press('Home');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /اللغة/ })).toBeFocused();
});

test('mobile guidance never creates an assignment', async ({ page }) => {
  let assignments = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && /\/sessions(?:\/start)?$/.test(new URL(request.url()).pathname)) {
      assignments += 1;
    }
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await mockApi(page, { role: 'student' });
  await page.goto('/practice');
  const start = page.getByRole('button', { name: 'Start practice' });
  await start.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(assignments).toBe(0);
  await page.keyboard.press('Escape');
  await expect(start).toBeFocused();
  await expect(page).toHaveURL(/\/practice$/);
});

for (const locale of ['en', 'ar']) {
  for (const theme of ['light', 'dark']) {
    test(`shared states and confirmation recovery in ${locale}/${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 740 });
      await page.goto(`/tests/fixtures/shared-ui.html?locale=${locale}&theme=${theme}`);
      await expect(page.locator('[role="status"]')).toBeVisible();
      await expect(page.getByText('private-error-must-not-render')).toHaveCount(0);
      const retry = page.getByRole('button', {
        name: locale === 'ar' ? 'إعادة المحاولة' : 'Retry',
      });
      await expect(retry).toHaveCount(1);
      await retry.click();
      await expect(page.getByTestId('retries')).toHaveText('1');
      await expectReflow(page);
      await expectAccessible(page, 'main');

      const opener = page.getByRole('button', { name: 'Open confirmation' });
      await opener.click();
      const cancel = page.getByRole('button', {
        name: locale === 'ar' ? 'إلغاء' : 'Cancel',
        exact: true,
      });
      await expect(cancel).toBeFocused();
      await expectAccessible(page, 'dialog[open]');
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate(() => document.activeElement.closest('dialog') !== null)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
      await opener.click();

      const confirm = page.getByRole('button', {
        name: locale === 'ar' ? 'تأكيد' : 'Confirm',
        exact: true,
      });
      await confirm.click();
      await expect(cancel).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await expect(page.getByRole('alertdialog').getByRole('alert')).toHaveCount(1);
      await expect(page.getByText('private-error-must-not-render')).toHaveCount(0);
      await confirm.click();
      await expect(page.getByRole('alertdialog')).not.toBeVisible();
      await expect(opener).toBeFocused();
      await expect(page.getByTestId('confirmed')).toHaveText('true');
    });
  }
}

test('supporting pages and role denial retain 320px reflow', async ({ page, browser }) => {
  console.log(`FE-03 browser: Chrome ${browser.version()}`);
  await mockApi(page, { role: 'student' });
  await page.setViewportSize({ width: 320, height: 740 });
  for (const path of ['/dashboard', '/courses', '/profile', '/admin']) {
    await page.goto(path);
    await expect(page.locator('#main-content')).toBeVisible();
    await expectReflow(page);
  }
  await expect(page.getByRole('alert')).toContainText('You do not have permission');
  await expect(page.getByRole('button', { name: 'Admin Panel' })).toHaveCount(0);
});

test('profile dialog contains focus and restores its opener', async ({ page }) => {
  await mockApi(page, { role: 'student' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/profile');
  const deleteButton = page.getByRole('button', { name: 'Delete account', exact: true });
  await deleteButton.click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await expectAccessible(page, 'dialog[open]');
  await page.keyboard.press('Escape');
  await expect(deleteButton).toBeFocused();
});

test('achievement page never presents sample rewards as account data', async ({ page }) => {
  await mockApi(page, { role: 'student' });
  await page.setViewportSize({ width: 320, height: 740 });

  await page.goto('/achievements');
  await expect(page.getByRole('heading', { name: 'Achievements' })).toBeVisible();
  await expect(page.getByText('120 XP', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Badges and their award criteria are not available yet.');
  await expect(page.getByText('First Touch')).toHaveCount(0);
  await expectReflow(page);
});

// Shared foundations are exercised through the actual page, with API fixtures above.
for (const theme of ['light', 'dark']) {
  test(`typography and motion foundations preserve control geometry in ${theme}`, async ({ page }) => {
    await mockApi(page, { theme });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const hero = page.locator('.landing-hero');
    await expect(hero).toBeVisible();
    const action = hero.getByRole('button').first();
    const bounds = await action.boundingBox();

    // Hover and press may change colour, but cannot move the target under the pointer.
    await action.hover();
    expect(await action.boundingBox()).toEqual(bounds);
    await page.mouse.down();
    expect(await action.boundingBox()).toEqual(bounds);
    await page.mouse.move(0, 0);
    await page.mouse.up();

    // Keyboard feedback is instant even when pointer colour feedback has a duration.
    await action.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(action).toBeFocused();
    expect(await action.evaluate(element => getComputedStyle(element).transitionDuration)).toBe('0s');
    expect(await page.locator('html').evaluate(element => getComputedStyle(element).fontFamily)).toContain('Open Sans');

    // Changing the OS preference while mounted also disables decorative animation.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await action.evaluate(element => getComputedStyle(element).transitionDuration)).toBe('0s');
    expect(await hero.evaluate(element => getComputedStyle(element).backgroundImage)).toBe('none');
    await expectReflow(page);
  });
}
// Starter landing uses anonymous HTTP fixtures; these checks never create an account.
for (const locale of ['en', 'ar']) {
  for (const theme of ['light', 'dark']) {
    test(`starter landing works in ${locale}/${theme}`, async ({ page }, testInfo) => {
      await mockApi(page, { locale, theme });
      await page.goto('/');
      const main = page.locator('#main-content');
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(
        locale === 'ar' ? 'اعثر على F دون أن تنظر.' : 'Find F without looking.',
      );
      await expect(main.locator('.landing-passage')).toHaveAttribute('dir', 'ltr');
      await expect(main.locator('.landing-drill-keycap')).toHaveAttribute('dir', 'ltr');
      await expect(main.locator('.landing-hero-art img')).toBeAttached();
      await expect(main.locator('.landing-touch-art')).toBeVisible();
      await expect(main.locator('.landing-map-contours')).toBeVisible();
      await expect(main.locator('.landing-history-chart')).toBeVisible();
      await expect(main.locator('.landing-history-label')).toContainText(
        locale === 'ar' ? 'ليس بيانات متعلّم' : 'not learner data',
      );
      await expect(main.locator('.landing-course-status')).toContainText(
        locale === 'ar' ? 'ليست قائمة دورات' : 'not a live course listing',
      );

      const firstQuestion = main.locator('.landing-faq summary').first();
      await firstQuestion.focus();
      await page.keyboard.press('Enter');
      await expect(main.locator('.landing-faq details').first()).toHaveAttribute('open', '');
      await expect(main.locator('.landing-faq details').first().locator('p')).toBeVisible();
      await expect(main.locator('footer nav')).toHaveCount(2);

      // Real section navigation moves keyboard focus without a scripted scroll animation.
      await main.locator('.landing-hero a[href="#how-it-works"]').click();
      await expect(page.locator('#how-it-works')).toBeFocused();
      await expectAccessible(page, '#main-content');
      // Reset the viewport so sticky navigation is captured at its real page-top position.
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: testInfo.outputPath('desktop-landing.png'), fullPage: true });

      await page.emulateMedia({ reducedMotion: 'reduce' });
      for (const width of [320, 768]) {
        await page.setViewportSize({ width, height: 900 });
        await expectReflow(page);
        await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
      }
      await page.setViewportSize({ width: 320, height: 900 });
      await expectAccessible(page, '#main-content');
      // Reset the viewport so sticky navigation is captured at its real page-top position.
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: testInfo.outputPath('mobile-landing.png'), fullPage: true });

      await main.locator('.landing-hero').getByRole('button').click();
      await expect(page).toHaveURL(/\/register$/);
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/\/$/);
      await main.locator('.landing-closing').getByRole('button').last().click();
      await expect(page).toHaveURL(/\/login$/);
      await page.keyboard.press('Escape');
    });
  }
}

// Account presentation checks use intercepted responses, never real account writes.
for (const locale of ['en', 'ar']) {
  for (const theme of ['light', 'dark']) {
    test(`account design supports ${locale}/${theme}`, async ({ page }, testInfo) => {
      await mockApi(page, { locale, theme });
      await page.route('**/api/v1/auth/login', route => route.fulfill({
        status: 401,
        json: { error: { code: 'INVALID_CREDENTIALS' } },
      }));
      await page.route('**/api/v1/auth/register', route => route.fulfill({
        status: 201,
        json: { message: 'Account created. Check your email.' },
      }));
      await page.goto('/login');
      const dialog = page.getByRole('dialog');
      const email = page.locator('#auth-email');
      const password = page.locator('#auth-password');
      await expect(email).toBeFocused();
      await email.fill('design@example.test');
      await password.fill('Example123');
      await dialog.locator('.auth-password-toggle').click();
      await expect(password).toHaveAttribute('type', 'text');
      await dialog.locator('.auth-password-toggle').click();
      await expect(password).toHaveAttribute('type', 'password');
      await dialog.locator('button[type="submit"]').click();
      await expect(dialog.getByRole('alert')).toContainText(
        locale === 'en' ? 'Email or password is incorrect.' : 'البريد الإلكتروني أو كلمة المرور',
      );
      await expectAccessible(page, 'dialog[open]');
      await page.screenshot({ path: testInfo.outputPath('login-desktop.png') });

      await dialog.locator('.auth-switch button').click();
      await expect(page).toHaveURL(/\/register$/);
      await expect(password).toHaveValue('');
      await page.locator('#auth-name').fill('Design Learner');
      await email.fill('design@example.test');
      await password.fill('Example123');
      const confirmation = page.locator('#auth-confirm-password');
      await confirmation.fill('Example456');
      await dialog.locator('button[type="submit"]').click();
      await expect(confirmation).toHaveAttribute('aria-invalid', 'true');
      await expect(confirmation).toBeFocused();
      await confirmation.fill('Example123');
      await expectAccessible(page, 'dialog[open]');
      await page.screenshot({ path: testInfo.outputPath('register-desktop.png') });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 320, height: 640 });
      await expectReflow(page);
      await expectAccessible(page, 'dialog[open]');
      await page.screenshot({ path: testInfo.outputPath('register-mobile.png') });
      await dialog.locator('button[type="submit"]').click();
      await expect(dialog.getByRole('status')).toBeVisible();
      await expect(password).toHaveValue('');
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/\/$/);
    });
  }
}
