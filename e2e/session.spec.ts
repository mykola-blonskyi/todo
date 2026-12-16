import { test, expect } from '@playwright/test';
import { signIn } from './setup/session';
import { E2E_USER, E2E_LIST, FRONTEND_URL } from './setup/constants';

test('a minted session renders the signed-in workspace', async ({
  context,
  page,
}) => {
  await signIn(context);
  await page.goto('/en');
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByText(E2E_USER.name)).toBeVisible();
  await expect(page.getByText(E2E_LIST.title)).toBeVisible();
});

test('a signed-out deep link goes to sign-in with its exact callbackUrl', async ({
  page,
}) => {
  await page.goto(`/uk/lists/${E2E_LIST.id}?from=mail`);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/uk/login');
  expect(url.searchParams.get('callbackUrl')).toBe(
    `${FRONTEND_URL}/uk/lists/${E2E_LIST.id}?from=mail`,
  );
});
