import { timingSafeEqual } from "node:crypto";
import { readCookie } from "./staff-session";

/** Client actions a team member must never take on a client link. Reading
 * the proposal, downloading the signed copy and confirming a Checkout the
 * client already finished stay open. */
const CLIENT_ACTIONS = new Set([
  "sign",
  "decline",
  "quote",
  "questions",
  "billing",
]);

function same(a: string, b: string) {
  const aa = Buffer.from(a),
    bb = Buffer.from(b);
  return aa.length > 0 && aa.length === bb.length && timingSafeEqual(aa, bb);
}

/** The local test session used by the browser tests on every page. It never
 * exists in production (checkStaff refuses it there too). */
function localTestSession(request: Request, env: NodeJS.ProcessEnv) {
  return (
    env.APP_MODE === "local" &&
    env.NODE_ENV !== "production" &&
    !env.VERCEL &&
    !request.headers.has("authorization") &&
    !readCookie(request, "proposal_refresh") &&
    same(readCookie(request, "proposal_session"), env.DEV_STAFF_TOKEN ?? "")
  );
}

/** A browser signed in to this workspace, or an API caller, is a team member
 * and never the client. Staff cookies are host-only and client links live on
 * the workspace's own address, so any staff cookie here is this workspace's. */
export function teamViewer(request: Request, env = process.env) {
  const signedIn =
    !!readCookie(request, "proposal_session") ||
    !!readCookie(request, "proposal_refresh") ||
    request.headers.has("authorization");
  return signedIn && !localTestSession(request, env);
}

export function clientActionBlocked(
  method: string,
  action: string | undefined,
  sub: string | undefined,
) {
  if (method === "GET" || method === "HEAD" || !action) return false;
  if (action === "checkout") return sub !== "confirm";
  return CLIENT_ACTIONS.has(action);
}
