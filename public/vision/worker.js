/**
 * Looks at camera frames during an exam (see src/components/exam/CameraWatch.tsx). Everything stays in this browser:
 * a frame comes in, only "how many faces, which way they look, is there a phone" goes out, and the frame is dropped.
 * A classic worker on purpose: the library loads its WebAssembly with importScripts().
 */
let faces;
let objects;

async function load() {
  const { FaceLandmarker, FilesetResolver, ObjectDetector } = await import("/vision/lib/vision_bundle.mjs");
  const files = await FilesetResolver.forVisionTasks("/vision/lib");
  faces = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: "/vision/face_landmarker.task", delegate: "CPU" },
    runningMode: "IMAGE",
    numFaces: 3,
    outputFacialTransformationMatrixes: true,
  });
  objects = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: "/vision/efficientdet_lite0.tflite", delegate: "CPU" },
    runningMode: "IMAGE",
    categoryAllowlist: ["cell phone"],
    // Low, so a phone held in front of a webcam is found; it must be there in several frames to count.
    scoreThreshold: 0.35,
    maxResults: 1,
  });
}

const ready = load().then(
  () => postMessage({ type: "ready" }),
  (e) => postMessage({ type: "failed", reason: String(e) }),
);

onmessage = async ({ data: { frame, phones } }) => {
  await ready;
  try {
    const found = faces.detect(frame);
    postMessage({
      type: "seen",
      faces: found.faceLandmarks.map((points, i) => {
        const xs = points.map((p) => p.x);
        // The third column of the pose matrix is where the face points; its angle from the camera, left or right.
        const m = found.facialTransformationMatrixes[i].data;
        return { size: Math.max(...xs) - Math.min(...xs), turn: (Math.atan2(m[8], m[10]) * 180) / Math.PI };
      }),
      // null: not looked for in this frame.
      phone: phones ? objects.detect(frame).detections.length > 0 : null,
    });
  } catch (e) {
    postMessage({ type: "failed", reason: String(e) });
  } finally {
    frame.close();
  }
};
