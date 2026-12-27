import { expect, test } from '@playwright/test';

test.describe('Employee Attendance smoke tests', () => {
  test('renders login screen cleanly without disallowed signup/reset controls', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Employee Attendance' })).toBeVisible();
    await expect(page.getByLabel('Username')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

    // Non-goals NG-013, NG-014: no self-signup or forgot password controls
    await expect(page.getByText(/sign up|create account|forgot password|reset password/i)).toHaveCount(0);
  });

  test('shows Connection needed when submitting login offline', async ({ page, context }) => {
    await page.goto('/login');
    await context.setOffline(true);
    await expect(page.getByText(/Connection needed/i)).toBeVisible();
    await context.setOffline(false);
  });
});
