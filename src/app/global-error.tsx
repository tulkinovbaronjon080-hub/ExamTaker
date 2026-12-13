"use client";

import { ErrorScreen } from "@/components/ErrorScreen";
import "./globals.css";

/** The root layout itself failed, so this page brings its own html and body. */
export default function GlobalError(props: { error: unknown; retry: () => void }) {
  return (
    <html lang="uz">
      <body>
        <ErrorScreen {...props} />
      </body>
    </html>
  );
}
