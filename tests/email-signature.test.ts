import { expect, it } from "vitest";
import {
  defaultEmailSignature,
  StaffAccountPatchSchema,
} from "../src/lib/staff-account-model";

it("builds a default signature from the profile and keeps a written one", () => {
  expect(
    defaultEmailSignature({
      name: "Franz Herrera",
      title: "Designer",
      company: "Example Studio",
      phone: "(803) 555-0100",
      email: "franz@example.test",
    }),
  ).toBe(
    "Franz Herrera\nDesigner | Example Studio\n(803) 555-0100 | franz@example.test",
  );
  expect(defaultEmailSignature({ name: "Sam" })).toBe("Sam");
  expect(
    StaffAccountPatchSchema.parse({ email_signature: " Thanks,\r\nSam \n" }),
  ).toEqual({ email_signature: "Thanks,\nSam" });
  expect(() =>
    StaffAccountPatchSchema.parse({ email_signature: "x".repeat(601) }),
  ).toThrow();
});
