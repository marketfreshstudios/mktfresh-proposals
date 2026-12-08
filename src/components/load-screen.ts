"use client";
// On-demand screens fetch their code the first time they open. A fetch can
// fail on a flaky connection, or after a deploy when an open tab asks for a
// file from the previous version. Retry once; if it still fails, reload once
// so the page picks up the current version. The session flag stops a loop.
const RELOAD_FLAG = "yeswell-chunk-reload";

export function loadScreen<T>(load: () => Promise<T>): () => Promise<T> {
  return async () => {
    try {
      const mod = await load();
      try {
        sessionStorage.removeItem(RELOAD_FLAG);
      } catch {}
      return mod;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
      try {
        return await load();
      } catch (error) {
        let reloaded = false;
        try {
          reloaded = sessionStorage.getItem(RELOAD_FLAG) === "1";
          if (!reloaded) sessionStorage.setItem(RELOAD_FLAG, "1");
        } catch {}
        if (!reloaded && typeof window !== "undefined") {
          window.location.reload();
          return new Promise<T>(() => {});
        }
        throw error;
      }
    }
  };
}
