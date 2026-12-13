"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { savePhoto } from "@/app/exam/actions";
import { Icon } from "@/components/icons";
import { cx, ui } from "@/components/ui";
import type { Messages } from "@/i18n";

type Step = "start" | "asking" | "live" | "taken";
type Problem = "blocked" | "none" | "busy" | "insecure" | "dark" | "failed";

const WIDTH = 640;

/** Covered lens, dark room or a blank picture: too dark overall, or nothing in it to see. */
function nothingToSee(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const { data } = ctx.getImageData(0, 0, w, h);
  let sum = 0;
  let squares = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4 * 16) {
    const light = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
    sum += light;
    squares += light * light;
    n++;
  }
  const mean = sum / n;
  return mean < 30 || Math.sqrt(squares / n - mean * mean) < 10;
}

/**
 * Before the first section: the student takes a photo of themselves, so the teacher can see who sat the exam.
 * There is no way round it here, and beginSection() checks it again on the server. No timer is running yet.
 */
export function PhotoGate({
  attemptId,
  testTitle,
  candidate,
  t,
  privacy,
}: {
  attemptId: number;
  testTitle: string;
  candidate: string;
  t: Messages["examPhoto"];
  /** What happens with the picture, and whether the camera stays on. */
  privacy: string;
}) {
  const [step, setStep] = useState<Step>("start");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [saving, save] = useTransition();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);

  const stop = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };
  // The camera goes off when the student leaves this step.
  useEffect(() => stop, []);

  async function openCamera() {
    setProblem(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return setProblem("insecure");
    setStep("asking");
    stop();
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: WIDTH }, height: { ideal: 480 } },
      });
      stream.current = s;
      // Unplugged, or taken away in the browser's settings.
      s.getVideoTracks()[0]?.addEventListener("ended", () => {
        setStep("start");
        setProblem("busy");
      });
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => {});
      }
      setStep("live");
    } catch (e) {
      const name = (e as DOMException).name;
      setStep("start");
      setProblem(name === "NotAllowedError" ? "blocked" : name === "NotFoundError" || name === "OverconstrainedError" ? "none" : "busy");
    }
  }

  function takePhoto() {
    const v = video.current;
    if (!v?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(WIDTH, v.videoWidth);
    canvas.height = Math.round((canvas.width * v.videoHeight) / v.videoWidth);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return setProblem("failed");
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    if (nothingToSee(ctx, canvas.width, canvas.height)) return setProblem("dark");
    setProblem(null);
    setShot(canvas.toDataURL("image/jpeg", 0.8));
    setStep("taken");
  }

  function sendPhoto() {
    if (!shot) return;
    setProblem(null);
    save(async () => {
      // On success the page comes back with the first section's instructions in place of this step.
      const r = await savePhoto(attemptId, shot).catch(() => ({ ok: false }));
      if (!r.ok) setProblem("failed");
    });
  }

  const primary = cx(ui.btn, ui.btnPrimary, "min-h-12 w-full text-base sm:w-auto sm:px-8");
  return (
    <main className="grid min-h-dvh place-items-center bg-[#eef0f3] p-4 sm:p-6">
      <div className="w-full max-w-xl">
        <Link
          href="/student"
          className="mb-3 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-200/60 hover:text-slate-900"
        >
          <Icon name="arrowLeft" className="size-4" />
          {t.back}
        </Link>
        <div className={cx(ui.card, "p-6 sm:p-8")}>
          <p className="text-sm text-slate-600">
            {testTitle} · {candidate}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{t.title}</h1>
          <p className="mt-2 leading-relaxed text-slate-700">{t.why}</p>

          <div className="relative mt-5 aspect-[4/3] overflow-hidden rounded-xl bg-slate-900">
            {/* Mirrored, as people expect of themselves; the saved photo is not. */}
            <video ref={video} muted playsInline aria-label={t.title} className={cx("size-full -scale-x-100 object-cover", step !== "live" && "invisible")} />
            {step === "taken" && shot && (
              // eslint-disable-next-line @next/next/no-img-element -- a picture made in the browser, nothing to optimise
              <img src={shot} alt={t.yourPhoto} className="absolute inset-0 size-full -scale-x-100 object-cover" />
            )}
            {(step === "start" || step === "asking") && (
              <p className="absolute inset-0 grid place-items-center p-6 text-center text-slate-200">{step === "asking" ? t.asking : t.off}</p>
            )}
          </div>

          <p aria-live="polite" className="mt-4 text-sm text-slate-600">
            {step === "live" ? t.look : step === "taken" ? t.check : ""}
          </p>
          {problem && (
            <p role="alert" className="mt-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
              {t[problem]}
            </p>
          )}

          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            {step === "live" ? (
              <button type="button" onClick={takePhoto} className={primary}>
                {t.take}
              </button>
            ) : step === "taken" ? (
              <>
                <button type="button" onClick={sendPhoto} disabled={saving} className={primary}>
                  {saving ? t.saving : t.use}
                </button>
                <button type="button" onClick={() => setStep("live")} disabled={saving} className={cx(ui.btn, ui.btnSecondary, "min-h-12")}>
                  {t.retake}
                </button>
              </>
            ) : (
              <button type="button" onClick={openCamera} disabled={step === "asking"} className={primary}>
                {problem ? t.tryAgain : t.allow}
              </button>
            )}
          </div>
          <p className="mt-5 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-600">{privacy}</p>
        </div>
      </div>
    </main>
  );
}
