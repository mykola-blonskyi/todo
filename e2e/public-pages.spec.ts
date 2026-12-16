import { test, expect } from '@playwright/test';
import { signIn } from './setup/session';
import { E2E_LIST } from './setup/constants';

const locales = ['en', 'ru', 'uk', 'es'] as const;

test('a signed-out visitor at the home page sees what todolist is, with sign-in and the legal links', async ({
  page,
}) => {
  await page.goto('/en');

  await expect(page).toHaveURL(/\/en$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'todolist' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Google Calendar, if you want it' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Continue to login.blonskyi.dev' }),
  ).toBeEnabled();
  const legal = page.getByRole('navigation', { name: 'Legal' });
  await expect(legal.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
    'href',
    '/en/privacy',
  );
  await expect(page).toHaveTitle('todolist');
});

test('the bare domain lands a signed-out visitor on the home page, not sign-in', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/en$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'todolist' }),
  ).toBeVisible();
});

test('a signed-in user at the home page still gets their lists', async ({
  context,
  page,
}) => {
  await signIn(context);
  await page.goto('/en');
  await expect(page.getByText(E2E_LIST.title)).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'todolist' }),
  ).toHaveCount(0);
});

for (const locale of locales) {
  for (const doc of ['terms', 'privacy'] as const) {
    test(`/${locale}/${doc} opens signed out`, async ({ page }) => {
      const response = await page.goto(`/${locale}/${doc}`);

      expect(response?.status()).toBe(200);
      await expect(page).toHaveURL(new RegExp(`/${locale}/${doc}$`));
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
    });
  }
}

test('the Privacy Policy carries Google’s Limited Use statement', async ({
  page,
}) => {
  await page.goto('/en/privacy');
  await expect(
    page.getByRole('link', {
      name: 'https://developers.google.com/terms/api-services-user-data-policy',
    }),
  ).toBeVisible();
  await expect(page).toHaveTitle('Privacy Policy · todolist');
});

for (const path of ['/en/settings', '/en/templates', '/en/categories']) {
  test(`${path} still requires sign-in`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/en\/login\?callbackUrl=/);
  });
}
