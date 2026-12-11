"use client";

import { fmt } from "@/i18n/fmt";

/**
 * The teacher's player for classroom listening, on the Live page next to the students it is played to.
 * A client component with a stable key, so the page's 15-second refresh never interrupts playback.
 */
export function ClassroomPlayer({
  title,
  urls,
  status,
  t,
}: {
  title: string;
  urls: string[];
  /** "3 at the instructions · 12 listening now". */
  status: string;
  t: { classroomAudio: string; classroomHelp: string; recording: string };
}) {
  return (
    <section className="mb-5 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold text-slate-900">
          {t.classroomAudio}: {title}
        </h2>
        <p className="text-sm font-medium text-indigo-800" aria-live="polite">
          {status}
        </p>
      </div>
      <p className="mt-1 text-sm text-slate-600">{t.classroomHelp}</p>
      <ol className="mt-3 space-y-3">
        {urls.map((url, i) => (
          <li key={`${url}-${i}`}>
            {urls.length > 1 && <p className="mb-1 text-xs font-medium text-slate-700">{fmt(t.recording, { n: i + 1 })}</p>}
            <audio controls preload="metadata" src={url} className="w-full" />
          </li>
        ))}
      </ol>
    </section>
  );
}
