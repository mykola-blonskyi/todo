import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { signIn, type SessionUser } from "./setup/session";

// Fresh users per run: the backend creates each on its first request, so a
// warm database never carries an earlier run's invitations, nor its count
// toward the 20-per-24-hours limit (Rule 30).
const run = randomUUID().slice(0, 8);
const owner: SessionUser = {
  identitySub: `e2e-owner-${run}`,
  email: `owner-${run}@example.test`,
  name: "Sharing Owner",
};
const invitee: SessionUser = {
  identitySub: `e2e-invitee-${run}`,
  email: `invitee-${run}@example.test`,
  name: "Sharing Invitee",
};
const listTitle = `Shared by email ${run}`;

test("an owner invites by email and the invitee joins the list", async ({
  browser,
}) => {
  const ownerContext = await browser.newContext();
  await signIn(ownerContext, undefined, owner);
  const ownerPage = await ownerContext.newPage();

  await ownerPage.goto("/en");
  await ownerPage
    .getByRole("textbox", { name: "New list title" })
    .fill(listTitle);
  await ownerPage.getByRole("button", { name: "Create" }).click();
  await ownerPage.getByRole("link", { name: listTitle }).first().click();
  await expect(ownerPage).toHaveURL(/\/en\/lists\/[^/]+$/);
  const listUrl = ownerPage.url();

  // Typed in mixed case before the invitee has ever signed in: the address
  // is normalized, and the invitation waits for whoever claims it.
  const typed = `Invitee-${run}@Example.TEST`;
  await ownerPage.getByLabel("Email address").fill(typed);
  await ownerPage.getByRole("button", { name: "Invite" }).click();
  await expect(
    ownerPage.getByText(`Invitation sent to ${typed}`),
  ).toBeVisible();
  const pendingRow = ownerPage
    .getByRole("listitem")
    .filter({ hasText: invitee.email });
  await expect(pendingRow).toContainText("Pending");

  const inviteeContext = await browser.newContext();
  await signIn(inviteeContext, undefined, invitee);
  const inviteePage = await inviteeContext.newPage();

  await inviteePage.goto("/en");
  await inviteePage
    .getByRole("listitem")
    .filter({ hasText: listTitle })
    .getByRole("button", { name: "Accept" })
    .click();
  await inviteePage.getByRole("link", { name: listTitle }).first().click();
  await expect(inviteePage).toHaveURL(listUrl);
  // Only a collaborator's own row offers Leave.
  await expect(
    inviteePage.getByRole("button", { name: "Leave" }),
  ).toBeVisible();

  await ownerPage.reload();
  await expect(
    ownerPage
      .getByRole("listitem")
      .filter({ hasText: invitee.email })
      .getByText(invitee.name, { exact: true }),
  ).toBeVisible();
  await expect(ownerPage.getByText("Pending", { exact: true })).toHaveCount(0);

  await ownerContext.close();
  await inviteeContext.close();
});
