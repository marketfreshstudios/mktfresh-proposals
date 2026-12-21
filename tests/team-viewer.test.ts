import { describe, expect, it } from "vitest";
import { clientActionBlocked, teamViewer } from "../src/lib/team-viewer";

const link = "https://studio.yeswell.co/api/public/abc123abc123/sign";
const req = (headers: Record<string, string> = {}) =>
  new Request(link, { method: "POST", headers });
const production = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
const local = {
  APP_MODE: "local",
  NODE_ENV: "development",
  DEV_STAFF_TOKEN: "local-test-token",
} as NodeJS.ProcessEnv;

describe("team members on a client link", () => {
  it("treats a client browser as the client", () => {
    expect(teamViewer(req(), production)).toBe(false);
    expect(teamViewer(req({ cookie: "theme=dark" }), production)).toBe(false);
  });

  it("treats any staff sign-in or API caller as a team member", () => {
    expect(
      teamViewer(req({ cookie: "proposal_session=jwt" }), production),
    ).toBe(true);
    expect(
      teamViewer(req({ cookie: "proposal_refresh=refresh" }), production),
    ).toBe(true);
    expect(teamViewer(req({ authorization: "Bearer token" }), production)).toBe(
      true,
    );
  });

  it("exempts only the local browser-test session, never in production", () => {
    const cookie = "proposal_session=local-test-token";
    expect(teamViewer(req({ cookie }), local)).toBe(false);
    expect(
      teamViewer(req({ cookie }), {
        ...production,
        DEV_STAFF_TOKEN: "local-test-token",
        APP_MODE: "local",
      }),
    ).toBe(true);
    expect(teamViewer(req({ cookie }), { ...local, VERCEL: "1" })).toBe(true);
    expect(teamViewer(req({ cookie: "proposal_session=other" }), local)).toBe(
      true,
    );
    expect(
      teamViewer(req({ cookie: `${cookie}; proposal_refresh=refresh` }), local),
    ).toBe(true);
  });

  it("blocks every client action but reading and finishing a paid Checkout", () => {
    for (const action of ["sign", "decline", "quote", "questions", "billing"])
      expect(clientActionBlocked("POST", action, undefined)).toBe(true);
    expect(clientActionBlocked("PATCH", "questions", "id")).toBe(true);
    expect(clientActionBlocked("DELETE", "questions", "id")).toBe(true);
    expect(clientActionBlocked("POST", "checkout", undefined)).toBe(true);
    expect(clientActionBlocked("POST", "checkout", "confirm")).toBe(false);
    expect(clientActionBlocked("POST", "engagement", "start")).toBe(false);
    expect(clientActionBlocked("GET", "sign", undefined)).toBe(false);
    expect(clientActionBlocked("GET", undefined, undefined)).toBe(false);
    expect(clientActionBlocked("GET", "files", "id")).toBe(false);
  });
});
