import { test, expect } from "@playwright/test";
import { setup, staff, companyConsent } from "../tests/helpers";
test("From lists the workspace team, defaults to the current user and submits a different selected staff ID", async ({
  page,
}) => {
  const { repo, service, draft, settings, members } = await setup();
  members.push({
    user_id: "00000000-0000-4000-8000-000000000002",
    name: "Franz",
    display_name: "Franz",
    email: "franz@example.test",
    role: "member",
  });
  let p = draft;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let value: unknown = [];
    if (path === "/api/auth/session")
      value = {
        user: staff,
        settings,
        staff: members,
        app_url: "http://127.0.0.1:3100",
        signatory_version: companyConsent(0, settings).signatory_version,
      };
    else if (path.endsWith("/send")) {
      const input = route.request().postDataJSON();
      expect(input.delivery_method).toBe("email");
      expect(input.cc).toEqual(["ops@acme.test", "lee@acme.test"]);
      expect(
        Object.keys(input)
          .filter((k) => k !== "pagination")
          .sort(),
      ).toEqual([
        "body",
        "cc",
        "confirm_ai_review",
        "delivery_method",
        "password",
        "revision",
        "sender_user_id",
        "subject",
      ]);
      p = await service.send(
        p.id,
        staff,
        input.confirm_ai_review,
        input.sender_user_id,
        {
          delivery_method: input.delivery_method,
          expected_revision: input.revision,
          pagination: input.pagination,
          cc: input.cc,
        },
      );
      value = p;
    } else if (path === `/api/proposals/${p.id}`) value = p;
    else if (path === "/api/proposals") value = { items: [p], total: 1 };
    else if (path === "/api/pricing_items")
      value = await repo.entities("pricing_items");
    await route.fulfill({ json: value });
  });
  await page.addInitScript(
    (actor) =>
      localStorage.setItem(
        `proposal-editor-panels:${actor}`,
        JSON.stringify({ left: false, right: false }),
      ),
    staff.actor,
  );
  const from = page.getByRole("combobox", { name: "From", exact: true });
  for (const width of [1440, 1100, 768, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/proposals/${p.id}/send`);
    await expect(
      page
        .getByRole("tab", { name: "Send", exact: true })
        .filter({ visible: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(from).toHaveValue(staff.actor.slice(6));
    await expect(from.locator("option")).toHaveCount(2);
    await expect(
      page.getByRole("textbox", { name: "To", exact: true }),
    ).toHaveValue(/jane@example.test/);
    await expect(
      page.getByRole("textbox", { name: "Note", exact: true }),
    ).toBeVisible();
    if (width === 1440 && process.env.SEND_CC_CAPTURE === "1") {
      const { mkdirSync } = await import("node:fs");
      mkdirSync("docs/screenshots/send-cc", { recursive: true });
      await page
        .getByRole("textbox", { name: "CC", exact: true })
        .fill("ops@acme.test, lee@acme.test");
      await page.screenshot({
        path: "docs/screenshots/send-cc/send-panel-1440.png",
      });
      await page.emulateMedia({ colorScheme: "dark" });
      await page
        .locator(".send-action-card")
        .filter({ visible: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({
        path: "docs/screenshots/send-cc/send-panel-bottom-dark-1440.png",
      });
      await page.emulateMedia({ colorScheme: "light" });
    }
    await page.getByText("Link settings", { exact: true }).click();
    await page
      .getByRole("switch", { name: "Require a password", exact: true })
      .check();
    await page.getByLabel("Password", { exact: true }).fill("test-password");
    await page
      .getByRole("switch", { name: "Require a password", exact: true })
      .uncheck();
  }
  await from.selectOption(members[1].user_id);
  await page
    .getByRole("textbox", { name: "CC", exact: true })
    .fill("ops@acme.test, lee@acme.test");
  await page
    .getByRole("button", { name: "Send proposal", exact: true })
    .click();
  await expect.poll(() => p.sender?.email).toBe("franz@example.test");
  expect(p.jobs.find((j) => j.id.includes(":send:"))!.payload.cc).toEqual([
    "ops@acme.test",
    "lee@acme.test",
  ]);
});
