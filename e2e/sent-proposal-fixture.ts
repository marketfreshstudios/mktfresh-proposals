import { expect, type APIRequestContext } from "@playwright/test";
import { setup } from "../tests/helpers";
import type { Proposal } from "../src/lib/model";

const staff = { Authorization: "Bearer e2e-staff-secret-only" };

/** A sent proposal (manual delivery) with one required one-time item. */
export async function sentProposal(request: APIRequestContext) {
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
