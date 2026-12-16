import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { NO_DEMO_FRONTEND_URL, SESSION_COOKIE_NAME } from "./setup/constants";

test("a visitor enters the demo from the sign-in page and edits it", async ({
  page,
}) => {
  await page.goto("/en/login");
  await page.getByRole("button", { name: "Try the demo" }).click();

  await expect(page.getByRole("status").first()).toContainText(
    "everyone who opens it sees what you type",
  );
  await page.getByRole("link", { name: "Launch checklist" }).first().click();
  await expect(page).toHaveURL(/\/en\/lists\/[^/]+$/);
  await expect(
    page.getByText("Sharing is turned off in the demo."),
  ).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveCount(0);

  const task = `Visitor task ${randomUUID().slice(0, 8)}`;
  await page.getByRole("textbox", { name: "New task title" }).fill(task);
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText(task)).toBeVisible();
});

test.describe("with the demo turned off", () => {
  test.use({ baseURL: NO_DEMO_FRONTEND_URL });

  test("the sign-in page offers no demo and its route signs nobody in", async ({
    page,
  }) => {
    await page.goto("/en/login");
    await expect(
      page.getByRole("button", { name: "Continue to login.blonskyi.dev" }),
    ).toBeEnabled();
    await expect(page.getByRole("button", { name: "Try the demo" })).toHaveCount(
      0,
    );

    const { csrfToken } = (await (
      await page.request.get("/api/auth/csrf")
    ).json()) as { csrfToken: string };
    await page.request.post("/api/auth/callback/demo", {
      form: { csrfToken },
    });

    const cookies = await page.context().cookies();
    expect(cookies.map((c) => c.name)).not.toContain(SESSION_COOKIE_NAME);
    await page.goto("/en/lists/anything");
    await expect(page).toHaveURL(/\/en\/login\?callbackUrl=/);
  });
});
