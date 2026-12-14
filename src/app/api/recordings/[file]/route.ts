import { loadAttemptWithTest } from "@/lib/attempts";
import { getCurrentUser } from "@/lib/auth";
import { RECORDING_NAME, RECORDING_TYPES } from "@/lib/recordings";
import { fileResponse } from "@/lib/storage";
import { mayUseSubject } from "@/lib/subject-rules";

/** Plays back a speaking recording — only to the student who made it and to staff. */
export async function GET(request: Request, { params }: RouteContext<"/api/recordings/[file]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const { file } = await params;
  const match = RECORDING_NAME.exec(file);
  if (!match) return new Response("Not found", { status: 404 });

  const row = await loadAttemptWithTest(Number(match[1]));
  const allowed = row && (mayUseSubject(user, row.test.subject) || row.attempt.userId === user.id);
  // Only the current take of a question is available.
  if (!allowed || row.attempt.answers[`S${match[2]}`] !== file) return new Response("Not found", { status: 404 });

  return fileResponse(request, "recordings", file, {
    "Content-Type": RECORDING_TYPES[match[3]],
    "Cache-Control": "private, no-store",
  });
}
