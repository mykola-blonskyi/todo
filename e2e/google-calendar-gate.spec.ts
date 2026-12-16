import { test, expect } from '@playwright/test';
import { signIn } from './setup/session';

// playwright.config.ts leaves GOOGLE_CALENDAR_VERIFIED unset, so the gate is
// closed and the fixture User has no connection (Rule 33).
test('a User without a connection is told Calendar is not available yet', async ({
  context,
  page,
}) => {
  await signIn(context);

  await page.goto('/en/settings');
  await expect(
    page.getByText("Connecting Google Calendar isn't available yet."),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Connect Google Calendar' }),
  ).toHaveCount(0);

  await page.goto('/api/google/calendar/connect');
  expect(new URL(page.url()).pathname).toBe('/en/settings');
});
