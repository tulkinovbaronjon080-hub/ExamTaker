import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Loaded from node_modules at runtime: OCR workers, native canvas and the .doc reader don't bundle.
  serverExternalPackages: ["tesseract.js", "@napi-rs/canvas", "word-extractor", "exceljs"],
  // Files the OCR loads by path at runtime, which the bundler cannot see. Needed on Vercel,
  // where each route only gets the files traced for it.
  outputFileTracingIncludes: {
    "/api/import": [
      "./node_modules/tesseract.js/src/**/*",
      // The OCR worker thread's own dependencies (it is started from a file path, so nothing traces them).
      "./node_modules/{bmp-js,idb-keyval,is-url,node-fetch,regenerator-runtime,wasm-feature-detect,zlibjs}/**/*",
      "./node_modules/{whatwg-url,tr46,webidl-conversions}/**/*",
      "./node_modules/tesseract.js-core/*.{js,wasm}",
      "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/*",
      "./node_modules/@napi-rs/canvas-linux-x64-gnu/**/*",
    ],
  },
  // The camera check's files are large: keep them for a day instead of asking again in every section.
  headers: async () => [
    {
      source: "/vision/:path((?!worker).*)",
      headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
    },
  ],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
