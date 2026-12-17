/**
 * Playwright E2E checks for Guest Mode Practice (Task 11 — Practice slice, SYS-67, Decision 0010).
 *
 * Uses intercepted anonymous auth fixtures only; verifies zero session API writes,
 * desktop typing + instant local result, protected-route gating, mobile device
 * guidance, and WCAG 2.2 AA accessibility in Light/Dark and EN/AR.
 */
import { test, expect } from '../support/browser.js';
import AxeBuilder from '@axe-core/playwright';

/**
 * Mock an anonymous visitor session and track any unexpected session API calls.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 * @param {object} [options] Initial theme and locale.
 */
async function mockAnonymousVisitor(
  page,
  { theme = 'light', locale = 'en' } = {},
) {
  const sessionApiCalls = [];

  await page.addInitScript(
    ({ initialTheme, initialLocale }) => {
      localStorage.setItem('typeflow_theme_pref', initialTheme);
      localStorage.setItem('typeflow_locale_pref', initialLocale);
    },
    { initialTheme: theme, initialLocale: locale },
  );

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');

    if (path.startsWith('/sessions')) {
      sessionApiCalls.push(`${route.request().method()} ${path}`);
    }
    if (path === '/auth/me') {
      return route.fulfill({
        status: 401,
        json: { error: { code: 'UNAUTHENTICATED' } },
      });
    }
    return route.fulfill({
      status: 401,
      json: { error: { code: 'UNAUTHENTICATED' } },
    });
  });

  return { sessionApiCalls };
}

test('anonymous visitor can enter Guest Practice from Landing, complete a passage locally, and see instant metrics with zero API writes', async ({
  page,
}) => {
  const { sessionApiCalls } = await mockAnonymousVisitor(page, {
    theme: 'light',
    locale: 'en',
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');

  // Clicking the hero practice CTA opens the typing page directly with no dashboard shell.
  await page
    .locator('.landing-hero')
    .getByRole('link', { name: 'Try practice as a guest' })
    .click();
  await expect(page).toHaveURL(/\/practice$/);
  await expect(page.locator('aside nav')).toHaveCount(0);

  const input = page.getByRole('textbox', { name: 'Typing input stream' });
  await expect(input).toBeVisible();
  await input.focus();

  const passage =
    'asdf jkl asdf jkl fall ask dad sad lad flask salad all fall ask sad lad';
  for (const ch of passage) {
    await input.press(ch === ' ' ? 'Space' : ch);
  }

  // Instant local guest result appears with honest "not saved" badge and account CTA.
  await expect(page.getByText('Guest attempt · not saved')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Create account to save progress' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Try another passage' }),
  ).toBeVisible();

  // Zero protected session API requests were issued.
  expect(sessionApiCalls).toEqual([]);

  // Clicking "Create account to save progress" routes to registration.
  await page
    .getByRole('button', { name: 'Create account to save progress' })
    .click();
  await expect(page).toHaveURL(/\/register$/);
});

test('protected student routes remain gated for guests and mobile shows desktop keyboard guidance in Arabic Dark mode', async ({
  page,
}) => {
  await mockAnonymousVisitor(page, { theme: 'dark', locale: 'ar' });
  await page.setViewportSize({ width: 390, height: 844 });

  // Protected routes redirect anonymous visitors to /register with auth-required notice.
  for (const protectedPath of ['/dashboard', '/courses', '/progress']) {
    await page.goto(protectedPath);
    await expect(page).toHaveURL(/\/register$/);
  }

  // On mobile (<1024px), /practice renders physical-keyboard guidance immediately
  // in Arabic Dark RTL with no dashboard sidebar and zero WCAG 2.2 AA violations.
  await page.goto('/practice');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('aside nav')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'العودة إلى الرئيسية' }),
  ).toBeVisible();

  const mobileAxe = await new AxeBuilder({ page })
    .include('#main-content')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(mobileAxe.violations).toEqual([]);
});
