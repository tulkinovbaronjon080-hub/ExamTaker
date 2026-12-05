import "server-only";
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { serveFile } from "./serve-file";

/**
 * Where uploaded test media and speaking recordings are kept.
 *
 * - Local / classroom server: data/uploads and data/recordings on disk.
 * - Vercel (BLOB_READ_WRITE_TOKEN set): Vercel Blob. Test media are public blobs with
 *   unguessable names (the browser is redirected to them, so audio can stream and seek);
 *   recordings are private blobs that only our routes can read.
 */
export const usesBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

export type Bucket = "uploads" | "recordings";

// Local paths are written out as path.join(process.cwd(), "data", bucket, …) at each call so the
// build's file tracing sees they stay inside data/ (otherwise it would ship the whole project).
/** Blob pathname prefix; test media are uploaded straight from the browser to "media/<name>". */
const PREFIX: Record<Bucket, string> = { uploads: "media/", recordings: "recordings/" };
const ACCESS = { uploads: "public", recordings: "private" } as const;

const blob = () => import("@vercel/blob");

export async function saveFile(bucket: Bucket, name: string, data: Buffer, contentType: string): Promise<void> {
  if (usesBlob()) {
    const { put } = await blob();
    await put(PREFIX[bucket] + name, data, { access: ACCESS[bucket], contentType, addRandomSuffix: false });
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
  // Private recordings are streamed through this route.
  const file = await get(PREFIX[bucket] + name, { access: "private" }).catch(() => null);
  if (!file || file.statusCode !== 200) return new Response("Not found", { status: 404 });
  return new Response(file.stream, {
    headers: { ...headers, "Content-Length": String(file.blob.size), "Accept-Ranges": "none" },
  });
}
