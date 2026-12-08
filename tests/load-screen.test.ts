import { it, expect, vi, beforeEach } from "vitest";
import { loadScreen } from "../src/components/load-screen";

const store = new Map<string, string>();
const reload = vi.fn();
beforeEach(() => {
  store.clear();
  reload.mockReset();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal("window", { location: { reload } });
});

it("retries a failed screen download once", async () => {
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("ChunkLoadError"))
    .mockResolvedValueOnce("screen");
  await expect(loadScreen(load)()).resolves.toBe("screen");
  expect(load).toHaveBeenCalledTimes(2);
  expect(reload).not.toHaveBeenCalled();
});

it("reloads once when the retry fails too, and never loops", async () => {
  const load = vi.fn().mockRejectedValue(new Error("ChunkLoadError"));
  void loadScreen(load)();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  // After that reload the same failure surfaces instead of reloading again.
  await expect(loadScreen(load)()).rejects.toThrow("ChunkLoadError");
  expect(reload).toHaveBeenCalledTimes(1);
});

it("a successful load clears the reload guard", async () => {
  store.set("yeswell-chunk-reload", "1");
  await loadScreen(async () => "ok")();
  expect(store.has("yeswell-chunk-reload")).toBe(false);
});
