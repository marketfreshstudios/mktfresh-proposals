import { expect, test, type APIRequestContext } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { setup, signature } from "../tests/helpers";
import type { Proposal } from "../src/lib/model";

const staff = { Authorization: "Bearer e2e-staff-secret-only" };
const origin = "http://127.0.0.1:3100";
const shots = "docs/screenshots/team-viewer";

async function sent(request: APIRequestContext) {
  const { settings } = await setup();
  const uid = () => crypto.randomUUID();
  const clientId = uid(),
    template = uid(),
    item = uid(),
    scope = uid();
  for (const [path, data] of [
    ["workspace_settings", settings],
    [
      "clients",
      {
        id: clientId,
        company: `Acme ${clientId.slice(0, 6)}`,
        first_name: "Jane",
        last_name: "Doe",
        email: `jane-${clientId}@example.test`,
      },
    ],
    [
      "pricing_items",
      {
        id: item,
        sku: `team-${item}`,
        name: "Project planning",
        amount: 275000,
        interval: "one_time",
        qbo_item_ref: "mock-planning",
      },
    ],
    [
      "templates",
      {
        id: template,
        name: `Team viewer ${template}`,
        active: true,
        content: [
          { id: scope, type: "heading", text: "Scope", level: 1 },
          {
            id: uid(),
            type: "paragraph",
            text: "A plan for the first milestone.",
          },
          { id: uid(), type: "pricing_table" },
          { id: uid(), type: "signature_block", role: "client" },
          { id: uid(), type: "signature_block", role: "company" },
        ],
        default_quote: [
          { pricing_item_id: item, qty: 1, optional: false, selected: true },
        ],
      },
    ],
  ] as const) {
    const response = await request.post(`/api/${path}`, {
      headers: staff,
      data,
    });
    expect(response.ok(), await response.text()).toBe(true);
  }
  const creation = await request.post("/api/proposals", {
    headers: staff,
    data: { client_id: clientId, template_id: template, title: "Website plan" },
  });
  expect(creation.status(), await creation.text()).toBe(201);
  const p: Proposal = await creation.json();
  const response = await request.post(`/api/proposals/${p.id}/send`, {
    headers: staff,
    data: {
      revision: p.revision,
      delivery_method: "manual",
      pagination: {
        format: 1,
        pages: 2,
        starts: [
          {
            page: 2,
            block: scope,
            marker: p.content[0].id,
            explicit: true,
            offset: 0,
          },
        ],
      },
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as Proposal;
}

test("a team member signed in on this browser can read the client link but not sign, choose or decline", async ({
  browser,
  request,
}) => {
  const p = await sent(request);
  // A real staff session, not the local test session every page shares.
  const context = await browser.newContext({
    storageState: {
      origins: [],
      cookies: [
        {
          name: "proposal_session",
          value: "team-member-session",
          domain: "127.0.0.1",
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: false,
          sameSite: "Lax",
        },
      ],
    },
  });
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/p/${p.token}`);
  const banner = page.getByText("You’re viewing this as a team member");
  await expect(banner).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open in Yeswell" }),
  ).toHaveAttribute("href", `/proposals/${p.id}`);
  await expect(
    page.getByRole("button", { name: "Decline this proposal" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Ask a question" }),
  ).toHaveCount(0);
  if (process.env.CAPTURE_TEAM_VIEWER === "1") {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/read-1440.png` });
  }
  await page
    .getByRole("button", { name: /Review and sign|Sign/ })
    .first()
    .click();
  await expect(
    page.getByText("Team members can’t sign for the client."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sign proposal" }),
  ).toBeDisabled();
  if (process.env.CAPTURE_TEAM_VIEWER === "1")
    await page.screenshot({ path: `${shots}/sign-1440.png` });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/p/${p.token}`);
  await expect(banner).toBeVisible();
  if (process.env.CAPTURE_TEAM_VIEWER === "1")
    await page.screenshot({ path: `${shots}/read-375.png` });

  // The server refuses it even if the page is bypassed.
  const state = await (await page.request.get(`/api/public/${p.token}`)).json();
  expect(state.team_viewer).toBe(true);
  for (const [action, data] of [
    ["sign", signature(state.revision, p.client.email)],
    ["decline", { reasons: ["timing"] }],
    ["questions", { id: crypto.randomUUID(), text: "Question" }],
  ] as const) {
    const refused = await page.request.post(
      `/api/public/${p.token}/${action}`,
      { headers: { Origin: origin }, data },
    );
    expect(refused.status(), action).toBe(403);
    expect((await refused.json()).error).toMatch(/not sign or respond for the client/);
  }
  await context.close();

  // The client, in their own browser, sees no notice and can sign.
  const clientContext = await browser.newContext({
    storageState: { origins: [], cookies: [] },
  });
  const client = await clientContext.newPage();
  await client.goto(`/p/${p.token}`);
  await expect(
    client.getByText("You’re viewing this as a team member"),
  ).toHaveCount(0);
  const clientState = await (
    await client.request.get(`/api/public/${p.token}`)
  ).json();
  expect(clientState.team_viewer).toBeUndefined();
  const signed = await client.request.post(`/api/public/${p.token}/sign`, {
    headers: { Origin: origin },
    data: {
      ...signature(clientState.revision, p.client.email),
      reviewed_hash: clientState.reviewed_hash,
    },
  });
  expect(signed.ok(), await signed.text()).toBe(true);
  await clientContext.close();
});
