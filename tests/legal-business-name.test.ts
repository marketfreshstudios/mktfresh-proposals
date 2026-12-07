import { it, expect } from "vitest";
import { variables } from "../src/lib/presentation";
import { signatoryVersion } from "../src/lib/company-signatory";
import { workspaceBusinessName } from "../src/lib/business-details";
import { setup } from "./helpers";

it("client-facing names use the legal business name; the workspace name stays for the sidebar", async () => {
  const { draft } = await setup();
  const p = structuredClone(draft);
  p.workspace_settings = {
    ...p.workspace_settings!,
    company_name: "Example Studio",
    business_name: "Example Studio Holdings LLC",
  };
  const map = variables(p);
  expect(map["company.name"]).toBe("Example Studio Holdings LLC");
  expect(map["workspace.name"]).toBe("Example Studio Holdings LLC");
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
