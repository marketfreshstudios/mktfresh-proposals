import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
export interface Storage {
  put(path: string, bytes: Uint8Array): Promise<void>;
  get(path: string): Promise<Uint8Array>;
  /** A one-time URL the browser can PUT a large file to directly. */
  uploadTarget?(path: string): Promise<{
    url: string;
    method: "PUT";
  } | null>;
}
export class LocalStorage implements Storage {
  constructor(private root: string) {}
  private path(path: string) {
    if (!/^[\w/-]+\.(pdf|png|woff2|ttf)$/.test(path) || path.includes(".."))
      throw new Error("Invalid storage path");
    return join(this.root, path);
  }
  async put(path: string, bytes: Uint8Array) {
    const file = this.path(path);
    await mkdir(dirname(file), { recursive: true });
    try {
      await writeFile(file, bytes, { flag: "wx", mode: 0o600 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  async get(path: string) {
    return readFile(this.path(path));
  }
}
export class SupabaseStorage implements Storage {
  constructor(
    private db: SupabaseClient,
    private bucket = process.env.STORAGE_BUCKET ?? "proposal-files",
  ) {}
  async put(path: string, bytes: Uint8Array) {
    const { error } = await this.db.storage
      .from(this.bucket)
      .upload(path, bytes, {
        contentType: path.endsWith(".png")
          ? "image/png"
          : path.endsWith(".woff2")
            ? "font/woff2"
            : path.endsWith(".ttf")
              ? "font/ttf"
              : "application/pdf",
        upsert: false,
      });
    if (error && !/already exists|duplicate/i.test(error.message)) throw error;
  }
  async uploadTarget(path: string) {
    const { data, error } = await this.db.storage
      .from(this.bucket)
      .createSignedUploadUrl(path);
    // Uploaded before (an earlier try): nothing to send.
    if (error && /already exists|duplicate/i.test(error.message)) return null;
    if (error) throw error;
    return { url: data.signedUrl, method: "PUT" as const };
  }
  async get(path: string) {
    const { data, error } = await this.db.storage
      .from(this.bucket)
      .download(path);
    if (error) throw error;
    return new Uint8Array(await data.arrayBuffer());
  }
}
