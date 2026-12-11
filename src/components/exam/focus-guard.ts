/**
 * The browser's own permission prompts (the microphone, for example) take focus away from the page.
 * That is not the student leaving the exam, so the leave counter ignores it while one is open.
 */
let open = 0;

export async function duringSystemPrompt<T>(work: () => Promise<T>): Promise<T> {
  open++;
  try {
    return await work();
  } finally {
    // Focus comes back a moment after the prompt closes.
    setTimeout(() => {
      open = Math.max(0, open - 1);
    }, 1500);
  }
}

export function inSystemPrompt(): boolean {
  return open > 0;
}
