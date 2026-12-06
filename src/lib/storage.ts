import "server-only";
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { serveFile } from "./serve-file";

/**
 * Where uploaded test media and speaking recordings are kept.
 *
 * - Local / classroom server: data/uploads and data/recordings on disk.
 * - Vercel (BLOB_READ_WRITE_TOKEN set): a public Vercel Blob store. Every name carries 48 random
 *   bits, so it cannot be guessed. Test media: the browser is redirected to the Blob CDN (audio
 *   can stream and seek). Recordings: streamed through our route after the permission check,
 *   so their storage address never reaches a browser.
 */
export const usesBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

/** imports: Word/PDF files on their way into the test importer (Blob only, deleted once read). */
export type Bucket = "uploads" | "recordings" | "imports";

// Local paths are written out as path.join(process.cwd(), "data", bucket, …) at each call so the
// build's file tracing sees they stay inside data/ (otherwise it would ship the whole project).
/** Blob pathname prefix; test media are uploaded straight from the browser to "media/<name>". */
const PREFIX: Record<Bucket, string> = { uploads: "media/", recordings: "recordings/", imports: "imports/" };

const blob = () => import("@vercel/blob");

/** A file the browser uploaded straight to Blob storage, or null when it is missing or larger than maxBytes. */
export async function readBlobFile(bucket: Bucket, name: string, maxBytes: number): Promise<Buffer | null> {
  const { get } = await blob();
  const file = await get(PREFIX[bucket] + name, { access: "public", useCache: false }).catch(() => null);
  if (!file || file.statusCode !== 200 || file.blob.size > maxBytes) return null;
  return Buffer.from(await new Response(file.stream).arrayBuffer());
}

/** Delete Blob files in `bucket` left over for more than `olderThanMs` (e.g. an import whose tab was closed). */
export async function deleteStaleBlobFiles(bucket: Bucket, olderThanMs: number): Promise<void> {
  const { list, del } = await blob();
  const page = await list({ prefix: PREFIX[bucket], limit: 1000 });
  const cutoff = Date.now() - olderThanMs;
  const stale = page.blobs.filter((b) => new Date(b.uploadedAt).getTime() < cutoff).map((b) => b.pathname);
  if (stale.length) await del(stale);
}

export async function saveFile(bucket: Bucket, name: string, data: Buffer, contentType: string): Promise<void> {
  if (usesBlob()) {
    const { put } = await blob();
    await put(PREFIX[bucket] + name, data, { access: "public", contentType, addRandomSuffix: false });
    return;
  }
  await mkdir(path.join(process.cwd(), "data", bucket), { recursive: true });
  await writeFile(path.join(process.cwd(), "data", bucket, name), data);
}

export async function deleteFiles(bucket: Bucket, names: string[]): Promise<void> {
  if (names.length === 0) return;
  if (usesBlob()) {
    const { del } = await blob();
    await del(names.map((n) => PREFIX[bucket] + n)).catch(() => {});
    return;
  }
  await Promise.all(names.map((n) => unlink(path.join(process.cwd(), "data", bucket, n)).catch(() => {})));
}

/** Names of stored files that start with `prefix` (e.g. every recording of attempt 12: "a12-"). */
export async function listFiles(bucket: Bucket, prefix = ""): Promise<string[]> {
  if (usesBlob()) {
    const { list } = await blob();
    const names: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: PREFIX[bucket] + prefix, cursor, limit: 1000 });
      names.push(...page.blobs.map((b) => b.pathname.slice(PREFIX[bucket].length)));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return names;
  }
  const files = await readdir(path.join(process.cwd(), "data", bucket)).catch(() => [] as string[]);
  return files.filter((f) => f.startsWith(prefix));
}

/** The HTTP response for a stored file (the caller has already checked who may see it). */
export async function fileResponse(
  request: Request,
  bucket: Bucket,
  name: string,
  headers: Record<string, string>,
): Promise<Response> {
  if (!usesBlob()) return serveFile(request, path.join(process.cwd(), "data", bucket, name), headers);

  const { get, head } = await blob();
  if (bucket === "uploads") {
    // Public media: let the browser fetch it from the Blob CDN (supports Range requests).
    const meta = await head(PREFIX.uploads + name).catch(() => null);
    if (!meta) return new Response("Not found", { status: 404 });
    return new Response(null, { status: 302, headers: { Location: meta.url, "Cache-Control": "private, max-age=300" } });
  }
  // Recordings are streamed through this route (a few MB at most).
  const file = await get(PREFIX[bucket] + name, { access: "public", useCache: false }).catch(() => null);
  if (!file || file.statusCode !== 200) return new Response("Not found", { status: 404 });
  return new Response(file.stream, {
    headers: { ...headers, "Content-Length": String(file.blob.size), "Accept-Ranges": "none" },
  });
}
