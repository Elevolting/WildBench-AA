import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { z } from "zod";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { normalizeDocument } from "../src/shared/work-items";
import { defaultMatrixAppearance, serializeMatrixFile } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import type {} from "./mcp-stdio";

export function records(store: WorkStore) {
  const library = libraryIdentity(store).id;
  const team = (id: string, effort: string) => {
    const model = { name: "A", kind: "model", catalogId: "A", provider: "Lab", role: "生成", version: "1",
      endpoint: "internal-endpoint", configuration: "private-recipe", effort, serviceTier: null };
    const harness = { ...model, name: "H", kind: "harness", catalogId: "H", role: "工具", effort: null };
    return readBenchmarkParticipant({ schema: 1, id, displayName: id === "single" ? "A" : "H + A",
      mode: id === "single" ? "solo" : "sequence", members: id === "single" ? [model] : [harness, model] });
  };
  const row = (rowId: string, score: number, cost: number | null, taskMinutes: number | null, publicApi: boolean | null) => {
    const participant = team(rowId, rowId === "low" ? "low" : "max");
    return { rowId, name: participant.displayName, participant, provider: "Lab", score, cost, taskMinutes, publicApi,
      originalMeasurement: { participant, score, cost, source: "合成测试", sourceUrl: "https://example.org/qa",
        evaluation: { dataset: "Synthetic", datasetVersion: "v1", task: "QA", date: "2026-01-01", sampleCount: 3, modelVersion: "1" } } };
  };
  const models = [row("single", 0, 0, 1, true), row("max", 17, null, null, null), row("low", 7, 2, 0, false)];
  const dataset = { title: "合成组合榜", source: "QA", sourceUrl: "#", metric: "正确率", models };
  const body = { id: "board", updatedAt: new Date().toISOString(), customColors: {}, dataset };
  store.save({ id: body.id, baseVersion: 0, operationId: "seed", body });
  store.save({ id: "rate", baseVersion: 0, operationId: "seed-rate", body: { ...body, id: "rate",
    dataset: { ...dataset, costLabel: "每百万 Token 成本（USD）" } } });
  const document = normalizeDocument("matrix", serializeMatrixFile({
    presetId: "custom-saved", rowIds: models.map(m => m.rowId), columnIds: ["quality", "elapsed"],
    spec: { kind: "matrix", title: "合成矩阵", source: "QA", referenceUrl: "#", description: "合成测试",
      measures: [{ label: "正确率", unit: "%", format: "number", better: "higher", scale: "linear", reversed: false },
        { label: "耗时", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: false }],
      rows: models.map((m, i) => ({ participant: m.participant, name: m.name, provider: m.provider, group: "测试",
        values: [m.score, [0, null, 42][i]] })) },
    weights: [1, 1], sortByWeighted: false, appearance: { ...defaultMatrixAppearance, participation: { 1: [0, 1] } },
    presentation: defaultMatrixPresentation("table"), artwork: { logos: [], entries: [] },
  }));
  store.save({ id: "matrix", operationId: "seed-matrix", baseVersion: 0, body: { id: "matrix", kind: "matrix", document } });
  return { library, body, pin: { library, id: "board", version: 1 } };
}

export type Decision = "accept" | "decline" | "cancel";
export async function connect(store: WorkStore, flags: string[], mode: "modern" | "legacy",
  decide: ((message: string) => Decision | Promise<Decision>) | null) {
  const client = new Client({ name: "wildbench-test", version: "1.0.0" }, {
    capabilities: decide ? { elicitation: { form: {} } } : {},
    versionNegotiation: { mode: mode === "modern" ? { pin: "2026-07-28" } : "legacy" },
  });
  if (decide) client.setRequestHandler("elicitation/create", async request => {
    const action = await decide(request.params.message);
    return action === "accept" ? { action, content: { confirm: true } } : { action };
  });
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [join(__dirname, "mcp-stdio.js"), "--library", store.rootDirectory, "--id", libraryIdentity(store).id, ...flags] });
  await client.connect(transport);
  async function call(name: string, input: object) {
    const response = await client.callTool({ name, arguments: { ...input } });
    assert.ok(!response.isError, JSON.stringify(response.content));
    assert.ok(response.structuredContent);
    return z.record(z.string(), z.json()).parse(response.structuredContent);
  }
  async function denied(name: string, args: object, code: string) {
    const reply = await client.callTool({ name, arguments: { ...args } });
    assert.ok(reply.isError);
    assert.equal(z.object({ code: z.string(), message: z.string().min(1) }).parse(reply.structuredContent).code, code);
  }
  return { client, call, denied };
}
