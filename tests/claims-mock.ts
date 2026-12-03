import type { User } from "@supabase/supabase-js";
type GetUser = (
  token: string,
) => Promise<{ data: { user: User | null }; error: unknown }>;
/** Test stand-in for auth.getClaims: a token is valid exactly when the test's
 * getUser accepts it, so revocation and expiry cases keep their meaning. */
export function claimsFrom(getUser: GetUser) {
  return async (token: string) => {
    const { data, error } = await getUser(token);
    if (error || !data.user) return { data: null, error: error ?? {} };
    const u = data.user;
    return {
      data: {
        claims: {
          sub: u.id,
          email: u.email,
          app_metadata: u.app_metadata ?? {},
          user_metadata: u.user_metadata ?? {},
        },
      },
      error: null,
    };
  };
}
