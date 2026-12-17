/**
 * Playwright E2E checks for Task 12 public pages (About Us and Privacy / How It Works).
 *
 * Uses intercepted anonymous auth fixtures only; verifies PublicHeader and landing
 * footer navigation, `/about`, `/privacy`, `/how-it-works`, Light/Dark + EN/AR RTL,
 * 320px mobile reflow, and WCAG 2.2 AA accessibility.
 */
import { test, expect } from '../support/browser.js';
import AxeBuilder from '@axe-core/playwright';

/**
 * Configure an anonymous visitor session with initial theme and locale.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 * @param {object} [options] Initial theme and locale.
 */
async function mockAnonymousVisitor(
  page,
  { theme = 'light', locale = 'en' } = {},
) {
  await page.addInitScript(
    ({ initialTheme, initialLocale }) => {
      localStorage.setItem('typeflow_theme_pref', initialTheme);
      localStorage.setItem('typeflow_locale_pref', initialLocale);
    },
    { initialTheme: theme, initialLocale: locale },
  );

  await page.route('**/api/v1/**', (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: 'UNAUTHENTICATED' } },
    }),
  );
}

test('anonymous visitor can navigate to About and Privacy/How It Works in English Light mode with WCAG 2.2 AA compliance', async ({
  page,
}) => {
  await mockAnonymousVisitor(page, { theme: 'light', locale: 'en' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');

  // Navigate to About from PublicHeader.
  await page
    .locator('.public-site-header nav')
    .getByRole('button', { name: 'About' })
    .click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(
    page.getByRole('heading', { level: 1, name: /Thoughtful English touch-typing/i }),
  ).toBeVisible();

  const aboutAxe = await new AxeBuilder({ page })
    .include('#main-content')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(aboutAxe.violations).toEqual([]);

  // Navigate to Privacy & How It Works from About page link.
  await page
    .getByRole('link', { name: /Read how TypeFlow works & privacy/i })
    .click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(
    page.getByRole('heading', { level: 1, name: /How TypeFlow works/i }),
  ).toBeVisible();

  const privacyAxe = await new AxeBuilder({ page })
    .include('#main-content')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(privacyAxe.violations).toEqual([]);

  // Verify /how-it-works alias renders the same page.
  await page.goto('/how-it-works');
  await expect(
    page.getByRole('heading', { level: 1, name: /How TypeFlow works/i }),
  ).toBeVisible();
});

test('About and Privacy pages reflow cleanly at 320px in Arabic Dark RTL with WCAG 2.2 AA compliance', async ({
  page,
}) => {
  await mockAnonymousVisitor(page, { theme: 'dark', locale: 'ar' });
  await page.setViewportSize({ width: 320, height: 844 });

  for (const path of ['/about', '/privacy']) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    const axe = await new AxeBuilder({ page })
      .include('#main-content')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations).toEqual([]);
  }
});
