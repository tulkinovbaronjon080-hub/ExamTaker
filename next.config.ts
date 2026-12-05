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
      "./node_modules/tesseract.js-core/*.{js,wasm}",
      "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/*",
      "./node_modules/@napi-rs/canvas-linux-x64-gnu/**/*",
    ],
  },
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
