import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { signIn, type SessionUser } from "./setup/session";
import { SESSION_COOKIE_NAME } from "./setup/constants";

// A fresh user per run: this spec deletes it.
const run = randomUUID().slice(0, 8);
const user: SessionUser = {
  identitySub: `e2e-deleted-${run}`,
  email: `deleted-${run}@example.test`,
  name: "Deleted Account",
};
const listTitle = `Deleted with the account ${run}`;

test("a User deletes their account from Settings and every session ends", async ({
  browser,
}) => {
  const context = await browser.newContext();
  await signIn(context, undefined, user);
  const page = await context.newPage();

  await page.goto("/en");
  await page.getByRole("textbox", { name: "New list title" }).fill(listTitle);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("link", { name: listTitle }).first()).toBeVisible();

  // Another browser, signed in before the deletion.
  const otherContext = await browser.newContext();
  await signIn(otherContext, undefined, user);
  const otherPage = await otherContext.newPage();

  await page.goto("/en/settings");
  await expect(
    page.getByText("None of your lists are shared with anyone."),
  ).toBeVisible();
  page.once("dialog", (dialog) => {
    expect(dialog.type()).toBe("confirm");
    void dialog.accept();
  });
  await page.getByRole("button", { name: "Delete account" }).click();

  await expect(page).toHaveURL(/\/en\?accountDeleted=1$/);
  await expect(page.getByRole("status")).toHaveText("Your account was deleted.");
  const cookies = await context.cookies();
  expect(cookies.some((c) => c.name === SESSION_COOKIE_NAME)).toBe(false);
  await page.goto("/en/settings");
  await expect(page).toHaveURL(/\/en\/login/);

  // The other browser's session is refused rather than recreating the User.
  await otherPage.goto("/en");
  await expect(otherPage).toHaveURL(/\/en\?accountDeleted=1$/);
  await expect(otherPage.getByRole("status")).toHaveText(
    "Your account was deleted.",
  );

  await context.close();
  await otherContext.close();
});
