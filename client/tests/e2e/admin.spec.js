// FE-33 integrated supporting/Admin journey checks.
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

async function routeAdmin(page, role = 'admin', locale = 'en', theme = 'light') {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) {
      return route.fulfill({
        json: {
          user: {
            ...adminUser,
            role,
            preferences: {
              themePreference: theme,
              uiLocale: locale,
            },
          },
          csrfToken: 'a'.repeat(64),
        },
      });
    }
    if (path.endsWith('/admin/ping')) {
      return role === 'admin'
        ? route.fulfill({ json: { message: 'Welcome, admin' } })
        : route.fulfill({
            status: 403,
            json: { error: { code: 'FORBIDDEN' } },
          });
    }
    if (path.endsWith('/admin/audit-logs')) {
      return route.fulfill({
        json: {
          items: [
            {
              id: '20000000-0000-4000-8000-000000000001',
              action: 'settings.activate',
              adminName: 'Admin User',
              adminEmail: 'admin@example.test',
              targetType: 'SettingVersion',
              targetId: 'v1.1.0',
              details: { accuracyGate: 95 },
              createdAt: '2026-12-17T10:00:00.000Z',
            },
          ],
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
        },
      });
    }
    return route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND' } },
    });
  });
}

test.describe('Integrated supporting and Admin flows (FE-33)', () => {
  test('denies the wrong role and keeps the real server ping authoritative', async ({ page }) => {
    await routeAdmin(page, 'student');
    await page.goto('/admin');
    await expect(
      page.getByRole('heading', {
        name: 'You do not have permission to view this page.',
      }),
    ).toBeVisible();
  });

  test('reaches users, content, settings, audit log, and mobile actions via sidebar', async ({ page }) => {
    await routeAdmin(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/admin');

    const sidebar = page.locator('aside nav');
    await sidebar.getByRole('button', { name: 'Users' }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect(page.getByRole('heading', { name: 'User Directory' })).toBeVisible();

    await sidebar.getByRole('button', { name: 'Content & Wordlists' }).click();
    await expect(page).toHaveURL(/\/admin\/content$/);
    await expect(page.getByLabel('English word list')).toBeVisible();

    await sidebar.getByRole('button', { name: 'Learning Settings' }).click();
    await expect(page).toHaveURL(/\/admin\/settings$/);
    await expect(page.getByRole('heading', { name: 'Versioned learning settings' })).toBeVisible();
    await expect(page.getByText(/future sessions only/i)).toBeVisible();

    await sidebar.getByRole('button', { name: 'Audit Log' }).click();
    await expect(page).toHaveURL(/\/admin\/audit$/);
    await expect(page.getByRole('heading', { name: 'Admin Audit Log' })).toBeVisible();
    await expect(page.getByText('settings.activate')).toBeVisible();

    await page.setViewportSize({ width: 320, height: 800 });
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(noOverflow).toBe(true);
  });

  test('passes Admin Arabic Dark axe checks and exposes no private logs', async ({ page }) => {
    await routeAdmin(page, 'admin', 'ar', 'dark');
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { name: 'دليل المستخدمين' })).toBeVisible();

    const results = await new AxeBuilder({ page })
      .include('#main-content')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(results.violations).toEqual([]);

    await expect(page.locator('body')).not.toContainText('keystroke');
    await expect(page.locator('body')).not.toContainText('csrfToken');
  });
});
