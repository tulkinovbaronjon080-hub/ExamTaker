import { eq } from "drizzle-orm";
import { db } from "@/db";
import { attemptPhotos } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";

/** The photo a student took before the exam. Staff only. */
export async function GET(_request: Request, { params }: RouteContext<"/api/photos/[attemptId]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.role === "student") return new Response("Not found", { status: 404 });

  const id = Number((await params).attemptId);
  const [photo] = Number.isInteger(id)
    ? await db.select({ jpeg: attemptPhotos.jpeg }).from(attemptPhotos).where(eq(attemptPhotos.attemptId, id))
    : [];
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(Buffer.from(photo.jpeg, "base64")), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
