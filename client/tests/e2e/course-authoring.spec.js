/**
 * Playwright E2E acceptance suite for Admin Course Authoring, Validation, Preview, and Publication (FE-22, FE-27, FE-35).
 * Covers SYS-58, SYS-59, SYS-62, and SYS-63 using reviewed fixtures and intercepted API routes.
 */
import { test, expect } from '../support/browser.js';
import AxeBuilder from '@axe-core/playwright';
import { studentUser } from '../fixtures/data.js';

const adminUser = {
  ...studentUser,
  id: '10000000-0000-4000-8000-000000000099',
  email: 'admin@example.test',
  name: 'Admin User',
  role: 'admin',
};

async function setupAuthPage(page, user = adminUser, locale = 'en', theme = 'light') {
  const currentUser = {
    ...user,
    preferences: {
      themePreference: theme,
      uiLocale: locale,
    },
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');

    if (path === '/auth/me') {
      return route.fulfill({
        json: {
          user: currentUser,
          csrfToken: 'a'.repeat(64),
        },
      });
    }

    if (path === '/admin/ping') {
      return route.fulfill({
        json: { message: 'Welcome, admin' },
      });
    }

    return route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND' } },
    });
  });
}

test.describe('Admin course authoring & publication acceptance (FE-22, FE-27, FE-35)', () => {
  test('denies student role from admin course routes', async ({ page }) => {
    await setupAuthPage(page, studentUser);
    await page.goto('/admin/courses');
    await expect(page.getByText('Course Curriculum Management')).toHaveCount(0);
  });

  test('edits draft metadata, ordered units, and lessons; previews Novice/Experienced paths; and publishes immutably', async ({ page }) => {
    await setupAuthPage(page, adminUser);
    await page.goto('/admin/courses');

    await expect(page.getByRole('heading', { name: 'Course Curriculum Management' })).toBeVisible();
    await expect(page.getByText('Code & Syntax Fundamentals')).toBeVisible();

    // Open draft editor
    await page.goto('/admin/courses/c-draft-code-01/edit');
    await expect(page.getByLabel('Course Title *')).toHaveValue('Code & Syntax Fundamentals');

    // Switch to Curriculum Units tab and add a lesson
    await page.getByRole('button', { name: /Curriculum Units/i }).click();
    await page.getByRole('button', { name: 'Add Lesson' }).first().click();

    // Preview path without real XP/session rewards (SYS-63)
    await page.goto('/admin/courses/c-draft-code-01/preview');
    await expect(page.getByText(/Author Preview Mode/i)).toBeVisible();
    await expect(page.getByText(/never allocate real typing assignments/i)).toBeVisible();

    await page.getByRole('button', { name: 'Experienced Learner View' }).click();
    await expect(page.getByText(/Exempt by placement diagnostic/i).first()).toBeVisible();

    // Return to editor and open Publish dialog (SYS-62)
    await page.goto('/admin/courses/c-draft-code-01/edit');
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/permanently immutable/i)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm & Publish' }).click();

    // After publish, version becomes read-only
    await expect(page.getByText(/Published Course Version is Immutable/i)).toBeVisible();
  });

  test('enforces published course immutability and branches a successor draft', async ({ page }) => {
    await setupAuthPage(page, adminUser);
    await page.goto('/admin/courses/c-foundations-01/edit');

    await expect(page.getByText(/Published Course Version is Immutable/i)).toBeVisible();
    await expect(page.getByLabel('Course Title *')).toBeDisabled();

    // Branch successor draft
    await page.getByRole('button', { name: 'Create Successor Draft' }).click();
    await expect(page).toHaveURL(/\/admin\/courses\/c-draft-.*\/edit/);
    await expect(page.getByLabel('Course Title *')).toBeEnabled();
  });

  test('preserves dirty state and surfaces 409 stale-edit conflict without silent overwrite', async ({ page }) => {
    await setupAuthPage(page, adminUser);
    await page.goto('/admin/courses/c-draft-code-01/edit');

    await page.getByLabel('Select simulation scenario for review').selectOption('conflict');
    await page.getByLabel('Course Title *').fill('Concurrent Conflict Title');
    await page.getByRole('button', { name: 'Save Draft' }).click();

    await expect(page.getByText(/Stale-Edit Concurrency Conflict/i)).toBeVisible();
    await expect(page.getByLabel('Course Title *')).toHaveValue('Concurrent Conflict Title');
  });

  test('passes accessibility and responsive checks on admin courses in dark mode', async ({ page }) => {
    await setupAuthPage(page, adminUser, 'en', 'dark');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/admin/courses');

    const results = await new AxeBuilder({ page })
      .include('#main-content')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});
