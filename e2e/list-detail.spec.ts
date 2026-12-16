import { test, expect } from '@playwright/test';
import { signIn } from './setup/session';

// Only a production build fails when a Server Component hands a Client
// Component something that cannot be serialized, so no unit test catches it.
test('a List with a Task opens and its Task can be edited', async ({
  context,
  page,
}) => {
  await signIn(context);
  await page.goto('/en');
  const title = `List with a task ${Date.now()}`;
  await page.getByRole('textbox', { name: 'New list title' }).fill(title);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: title }).first().click();

  await page.getByPlaceholder('New task title').fill('Milk');
  await page.getByPlaceholder('New task title').press('Enter');
  await expect(page.getByText('Milk')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Milk')).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('input[name="title"][value="Milk"]')).toBeVisible();
});
