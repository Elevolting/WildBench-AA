import type { RankedModel, RankingDataset } from "./model-ranking";

export interface SourceMeasurement {
  score: number;
  cost: number | null;
  source: string;
  sourceUrl: string;
  ci?: number;
  votes?: number;
  estimate?: number;
  low?: number;
  high?: number;
}

type ArenaMeasurement = Required<Pick<SourceMeasurement, "score" | "estimate" | "low" | "high" | "ci" | "votes">>;
const imageArenaSnapshot = "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/87a0ab6f67ddfbb6b85d9c1e5715c4e5ff94501e/text_to_image/latest-00000-of-00001.parquet";
const imageArena = new Map<string, ArenaMeasurement>([
  ["GPT-Image-2.5 Sunburst", { score: 1429.7, estimate: 1429.671621399849, low: 1425.1111945742143, high: 1434.2320482254836, ci: 4.56, votes: 83564 }],
  ["GPT-Image-2.6 Sunburst (Medium)", { score: 1413.8, estimate: 1413.8346881869543, low: 1406.8263564900137, high: 1420.8430198838948, ci: 7.01, votes: 17768 }],
  ["GPT-Image-2.5 Flare", { score: 1397.5, estimate: 1397.4787981105967, low: 1393.0068713047187, high: 1401.9507249164744, ci: 4.47, votes: 82475 }],
  ["GPT-Image-2 (Medium)", { score: 1381.8, estimate: 1381.7778588322724, low: 1378.1347763052877, high: 1385.420941359257, ci: 3.64, votes: 117586 }],
  ["MAI-Image-2.7", { score: 1377.9, estimate: 1377.9478675062096, low: 1369.5932344426421, high: 1386.302500569777, ci: 8.35, votes: 8358 }],
  ["GPT-Image-2.6 Flare (Medium)", { score: 1376.6, estimate: 1376.5594447607416, low: 1369.562398109056, high: 1383.5564914124275, ci: 7, votes: 17485 }],
  ["MAI-Image-2.6", { score: 1328.9, estimate: 1328.862646148872, low: 1323.9457661293125, high: 1333.7795261684314, ci: 4.92, votes: 43560 }],
  ["Grok Imagine Image 2.0", { score: 1317.6, estimate: 1317.5645843011534, low: 1310.1073211820637, high: 1325.0218474202431, ci: 7.46, votes: 9912 }],
  ["Gemini Nano Banana 2.1", { score: 1305.5, estimate: 1305.4617867640345, low: 1300.7364008073794, high: 1310.1871727206894, ci: 4.73, votes: 56387 }],
  ["Reve 2.1", { score: 1301.7, estimate: 1301.7247317516524, low: 1294.1019133978307, high: 1309.3475501054738, ci: 7.62, votes: 7906 }],
  ["Seedream 5.5", { score: 1296.4, estimate: 1296.395342840122, low: 1288.3205925354935, high: 1304.470093144751, ci: 8.07, votes: 9209 }],
  ["Grok Imagine Image 2.0 (20260801)", { score: 1288.7, estimate: 1288.7411417333415, low: 1284.1011751488204, high: 1293.3811083178625, ci: 4.64, votes: 48148 }],
  ["Reve 2.0", { score: 1268.2, estimate: 1268.1901531386416, low: 1261.947514294045, high: 1274.432791983238, ci: 6.24, votes: 15268 }],
  ["Muse Image", { score: 1265.2, estimate: 1265.2477423169505, low: 1261.038628533671, high: 1269.45685610023, ci: 4.21, votes: 68888 }],
  ["Gemini 3.1 Flash Image (nano-banana-2, Web Search)", { score: 1256.8, estimate: 1256.8410992150516, low: 1253.234054315329, high: 1260.4481441147739, ci: 3.61, votes: 93411 }],
]);

export function snapshotMeasurement(row: RankedModel, source: string, sourceUrl: string): SourceMeasurement | undefined {
  if (sourceUrl !== imageArenaSnapshot) return undefined;
  const sample = imageArena.get(row.name);
  return sample && { ...sample, cost: null, source, sourceUrl };
}

export function hasMeasurementEdit(row: RankedModel): boolean {
  const origin = row.originalMeasurement;
  return origin !== undefined && (row.score !== origin.score || row.cost !== origin.cost);
}

export function applyMeasurement(row: RankedModel, origin: SourceMeasurement): RankedModel {
  const current = { ...row, originalMeasurement: origin };
  delete current.ci;
  delete current.votes;
  if (row.score === origin.score) {
    if (origin.ci !== undefined) current.ci = origin.ci;
    if (origin.votes !== undefined) current.votes = origin.votes;
  }
  return current;
}

function currentMeasurement(row: RankedModel, source: string, sourceUrl: string): SourceMeasurement {
  return {
    score: row.score, cost: row.cost, source, sourceUrl,
    ...(row.ci === undefined ? {} : { ci: row.ci }),
    ...(row.votes === undefined ? {} : { votes: row.votes }),
  };
}

export function retainMeasurement(row: RankedModel, source: string, sourceUrl: string): RankedModel {
  if (row.originalMeasurement) return row;
  return applyMeasurement(row, snapshotMeasurement(row, source, sourceUrl) ?? currentMeasurement(row, source, sourceUrl));
}

export function preserveMeasurement(before: RankedModel, next: RankedModel, dataset: RankingDataset): RankedModel {
  const origin = before.originalMeasurement ?? snapshotMeasurement(before, dataset.source, dataset.sourceUrl);
  if (origin) return applyMeasurement(next, origin);
  if (before.score === next.score && before.cost === next.cost) return next;
  return applyMeasurement(next, currentMeasurement(before, dataset.source, dataset.sourceUrl));
}
