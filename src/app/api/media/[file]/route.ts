import { getCurrentUser } from "@/lib/auth";
import { MEDIA_TYPES, SAFE_NAME } from "@/lib/media";
import { fileResponse } from "@/lib/storage";

/**
 * Serves uploaded media to signed-in users, with HTTP Range support
 * so browsers can stream audio and resume from a saved position.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/media/[file]">) {
  if (!(await getCurrentUser())) return new Response("Unauthorized", { status: 401 });

  const { file } = await params;
  const match = SAFE_NAME.exec(file);
  if (!match) return new Response("Not found", { status: 404 });

  const type = MEDIA_TYPES[match[1]] ?? "application/octet-stream";
  const headers: Record<string, string> = { "Content-Type": type, "Cache-Control": "private, max-age=3600" };
  // SVGs can carry scripts: never let them run in our origin.
  if (type === "image/svg+xml") headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";

  return fileResponse(request, "uploads", file, headers);
}
