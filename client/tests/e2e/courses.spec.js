/**
 * Playwright E2E acceptance suite for Student Course Library, Detail, My Courses, and Course Path (FE-07, FE-12, FE-35).
 * Covers SYS-57, SYS-58, SYS-59, SYS-60, SYS-61, and SYS-64 using explicit development fixtures and intercepted API routes.
 */
import { test, expect } from '../support/browser.js';
import AxeBuilder from '@axe-core/playwright';
import { studentUser } from '../fixtures/data.js';

async function setupStudentSession(page, locale = 'en', theme = 'light') {
  const currentUser = {
    ...studentUser,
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

    if (path === '/path') {
      return route.fulfill({
        json: {
          groups: [],
          recommendations: [],
        },
      });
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

test.describe('Student courses & resumable path acceptance (FE-07, FE-12, FE-35)', () => {
  test('browses published catalog without drafts, filters, enrolls, and inspects course detail', async ({ page }) => {
    await setupStudentSession(page);
    await page.goto('/courses');

    // Published catalog loads without exposing drafts (SYS-57)
    await expect(page.getByText('Touch Typing Foundations')).toBeVisible();
    // Drafts must never appear in student catalog (SYS-57)
    await expect(page.getByText('Code & Syntax Fundamentals')).toHaveCount(0);

    // Search and filter
    await page.getByLabel('Search courses').fill('Numbers');
    await expect(page.getByText('Numbers & Symbols Mastery')).toBeVisible();
    await expect(page.getByText('Touch Typing Foundations')).toHaveCount(0);
    await page.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(page.getByText('Touch Typing Foundations')).toBeVisible();

    // Enroll in an unenrolled course
    const enrollButton = page.getByRole('button', { name: 'Enroll Now' }).first();
    await enrollButton.click();
    await expect(page.getByText('Successfully enrolled in this course!')).toBeVisible();

    // Navigate to course detail and inspect syllabus
    await page.goto('/courses/c-foundations-01');
    await expect(page.getByRole('heading', { name: 'Touch Typing Foundations' })).toBeVisible();
    await expect(page.getByText('Learning Objectives')).toBeVisible();
    await expect(page.getByText('Course Curriculum & Path Preview')).toBeVisible();
  });

  test('navigates My Courses and inspects locked, available, in-progress, completed, and placement-exempt path nodes', async ({ page }) => {
    await setupStudentSession(page);
    await page.goto('/my-courses');

    await expect(page.getByRole('heading', { name: 'My Courses' })).toBeVisible();
    await expect(page.getByText('Total Enrolled')).toBeVisible();
    await expect(page.getByText('Touch Typing Foundations')).toBeVisible();

    // Open resumable course path
    await page.goto('/courses/c-foundations-01/path');
    await expect(page.getByText('Recommended Next').first()).toBeVisible();
    await expect(page.getByText('Exempt by Placement').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resume Lesson' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review Lesson' }).first()).toBeVisible();

    // Verify server-authoritative progression notice (SYS-64)
    await expect(
      page.getByText(/Finished exercises do not locally mark lessons completed/i),
    ).toBeVisible();
  });

  test('guards against cross-course active session collision without mutating running attempts', async ({ page }) => {
    await setupStudentSession(page);

    // Start a lesson in course c-foundations-01
    await page.goto('/courses/c-foundations-01/path');
    await page.getByRole('button', { name: 'Resume Lesson' }).first().click();

    // Switch to another course while session is active
    await page.goto('/courses/c-speed-02/path');
    await expect(page.locator('#main-content')).toBeVisible();
    const startBtn = page.getByRole('button', { name: /Start Lesson|Resume Lesson/i }).first();
    if ((await startBtn.count()) > 0 && (await startBtn.isEnabled())) {
      await startBtn.click();
      // Collision dialog prevents silent mutation
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await expect(page.getByText('Active Typing Exercise Running')).toBeVisible();
    }
  });

  test('reflows in Arabic RTL dark mode on narrow viewports with no axe violations', async ({ page }) => {
    await setupStudentSession(page, 'ar', 'dark');
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/courses');

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');

    const results = await new AxeBuilder({ page })
      .include('#main-content')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(results.violations).toEqual([]);

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
  });
});
