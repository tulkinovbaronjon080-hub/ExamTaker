import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { attemptPhotos, attempts, tests } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { subjectScope } from "@/lib/subjects";

/** The photo a student took before the exam. Staff only. */
export async function GET(_request: Request, { params }: RouteContext<"/api/photos/[attemptId]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.role === "student") return new Response("Not found", { status: 404 });

  const id = Number((await params).attemptId);
  const [photo] = Number.isInteger(id)
    ? await db.select({ jpeg: attemptPhotos.jpeg })
        .from(attemptPhotos)
        .innerJoin(attempts, eq(attemptPhotos.attemptId, attempts.id))
        .innerJoin(tests, eq(attempts.testId, tests.id))
        .where(and(eq(attemptPhotos.attemptId, id), subjectScope(user)))
    : [];
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(Buffer.from(photo.jpeg, "base64")), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
