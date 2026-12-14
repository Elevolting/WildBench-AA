import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { rasterPublicationPdf, publicationPngToRasterPdf } from "../src/shared/publication-raster-pdf";

test("raster PDF preserves exact RGB, validates object offsets and has no synthetic selectable text", async () => {
  const rgb = new Uint8Array([255, 0, 1, 0, 20, 255, 31, 73, 82, 255, 252, 241]);
  const pdf = await rasterPublicationPdf(rgb, 2, 2);
  assert.equal(pdf.type, "application/pdf");
  const bytes = Buffer.from(await pdf.arrayBuffer());
  const source = bytes.toString("latin1");
  const [, index] = source.match(/startxref\n(\d+)\n%%EOF/) ?? [];
  assert.ok(index);
  assert.equal(bytes.subarray(+index,+index+5).toString(), "xref\n");
  const offsets = source.slice(+index).split("\n").slice(3,8);
  offsets.forEach((offset, i) => assert.equal(bytes.subarray(Number(offset.slice(0,10)), Number(offset.slice(0,10))+7)
    .toString(), (i + 1) + " 0 obj"));
  const start = source.indexOf("/Subtype /Image");
  const [, length] = source.slice(start).match(/\/Length (\d+)/) ?? [];
  assert.ok(length);
  const payload = source.indexOf("stream\n", start)+7;
  assert.deepEqual(new Uint8Array(inflateSync(bytes.subarray(payload, payload+Number(length)))), rgb);
  assert.doesNotMatch(source, /\/Font\b|\/Metadata\b|\/URI\b|\/JavaScript\b/);
});

test("raster PDF rejects corrupt PNG and unsafe dimensions before creating a canvas", async () => {
  await assert.rejects(rasterPublicationPdf(new Uint8Array(0),32768,4),/尺寸/);
  await assert.rejects(rasterPublicationPdf(new Uint8Array(0),8192,8192),/尺寸/);
  await assert.rejects(rasterPublicationPdf(new Uint8Array(4),2,2),/长度/);
  await assert.rejects(publicationPngToRasterPdf(new Blob([new Uint8Array(24)],{type:"image/png"})),/头无效/);
});
