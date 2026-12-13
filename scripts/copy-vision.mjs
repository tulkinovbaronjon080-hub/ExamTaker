/**
 * Runs after `npm install`: puts the face detection library where the exam's camera worker loads it from
 * (public/vision/lib). Copied rather than committed, so it always matches the version in package.json.
 */
import { copyFileSync, mkdirSync } from "node:fs";

const from = "node_modules/@mediapipe/tasks-vision";
const to = "public/vision/lib";
mkdirSync(to, { recursive: true });
copyFileSync(`${from}/vision_bundle.mjs`, `${to}/vision_bundle.mjs`);
for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) copyFileSync(`${from}/wasm/${f}`, `${to}/${f}`);
