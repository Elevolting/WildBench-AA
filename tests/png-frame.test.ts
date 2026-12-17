import { test } from "node:test";
import assert from "node:assert/strict";
import { pngCanvasPlacement } from "../src/app/builder/chart-library/png-aspect";
import { pngFrame, pngFramePixels } from "../src/app/builder/chart-library/png-frame";

const data = { figureFrame: "report", frameBorderWidth: "8", frameRadius: "40", frameBorderColor: "#faaf42", frameRatio: "16:9" };

test("a missing frame still uses legacy settings; an authored aspect is captured with the art", () => {
  assert.equal(pngFrame({}), undefined);
  assert.equal(pngFrame({ ...data, frameRatio: "auto" })?.aspect, null);
  const rendering = { ...data };
  const snapshot = pngFrame(rendering)!;
  rendering.frameRatio = "9:16";
  rendering.frameBorderColor = "#ffffff";
  assert.deepEqual(snapshot, { border: 8, radius: 40, color: "#faaf42", aspect: { width: 16, height: 9 } });
});

test("frame scales once at the final bitmap edge, preserving all art in each orientation", () => {
  for (const frameRatio of ["16:9", "1:1", "9:16"]) {
    const frame = pngFrame({ ...data, frameRatio })!;
    for (const zoom of [2, 3, 4]) {
      const { width, height, x, y } = pngCanvasPlacement(768 * zoom, 515 * zoom, frame.aspect);
      assert.ok(x >= 0 && y >= 0 && x + 768 * zoom <= width && y + 515 * zoom <= height);
      assert.equal(width * frame.aspect!.height, height * frame.aspect!.width);
      assert.deepEqual(pngFramePixels(frame, zoom, width, height), {
        border: 8 * zoom, radius: 40 * zoom, innerRadius: 32 * zoom,
      });
    }
  }
});

test("rounded clips constrain inner and outer edges; broken frame settings never silently substitute a device ratio", () => {
  assert.deepEqual(pngFramePixels(pngFrame({ ...data, frameRadius: "5" })!, 3, 720, 1000),
    { border: 24, radius: 15, innerRadius: 0 });
  assert.equal(pngFramePixels(pngFrame(data)!, 3, 110, 1000).radius, 55);
  assert.throws(() => pngFramePixels(pngFrame(data)!, 3, 48, 160));
  for (const change of [{ frameRatio: "4:3" }, { frameBorderWidth: "-1" }, { frameRadius: "65" },
    { frameBorderColor: "transparent" }, { frameRadius: "Infinity" }]) assert.throws(() => pngFrame({ ...data, ...change }));
});
