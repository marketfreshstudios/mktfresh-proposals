import { it, expect } from "vitest";
import { variables } from "../src/lib/presentation";
import { signatoryVersion } from "../src/lib/company-signatory";
import {
  workspaceBusinessName,
  workspaceLegalName,
} from "../src/lib/business-details";
import { setup } from "./helpers";

it("legal areas use the legal name; everything else drops the LLC; the workspace name stays for the sidebar", async () => {
  const { draft } = await setup();
  const p = structuredClone(draft);
  p.workspace_settings = {
    ...p.workspace_settings!,
    company_name: "Example Studio",
    business_name: "Example Studio Holdings LLC",
  };
  const map = variables(p);
  expect(map["company.name"]).toBe("Example Studio Holdings");
  expect(map["workspace.name"]).toBe("Example Studio Holdings");
  expect(map["company.legal_name"]).toBe("Example Studio Holdings LLC");
  expect(p.workspace_settings.company_name).toBe("Example Studio");
  // The signatory check changes with the legal name, so an open signing
  // screen reloads before it shows an outdated "on behalf of" line.
  const without = { ...p.workspace_settings, business_name: undefined };
  expect(signatoryVersion(p.workspace_settings)).not.toBe(
    signatoryVersion(without),
  );
  // Without a legal name, the workspace name is used.
  expect(workspaceBusinessName(without)).toBe("Example Studio");
});

it("the business name defaults to the legal name without its ending", () => {
  const base = { company_name: "MF" } as Parameters<
    typeof workspaceBusinessName
  >[0];
  for (const [legal, plain] of [
    ["MarketFresh Studios LLC", "MarketFresh Studios"],
    ["Acme, Inc.", "Acme"],
    ["Blue Co", "Blue Co"],
    ["North L.L.C.", "North"],
    ["Smith & Jones LLP", "Smith & Jones"],
  ])
    expect(workspaceBusinessName({ ...base!, business_name: legal })).toBe(
      plain,
    );
  expect(
    workspaceBusinessName({
      ...base!,
      business_name: "MarketFresh Studios LLC",
      business_display_name: "MarketFresh",
    }),
  ).toBe("MarketFresh");
  expect(workspaceLegalName({ ...base!, business_name: "X LLC" })).toBe(
    "X LLC",
  );
});
