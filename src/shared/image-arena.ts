import type { RankingDataset } from "./ranking";
import { applyMeasurement, sameMeasurementIdentity } from "./score-measurement";

const source = "LMArena 官方榜单导出 (2026-11-29) · lmarena-ai/leaderboard-dataset";
const sourceUrl = "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/87a0ab6f67ddfbb6b85d9c1e5715c4e5ff94501e/text_to_image/latest-00000-of-00001.parquet";
const samples = [
  { name: "GPT-Image-2.5 Sunburst", provider: "OpenAI", score: 1429.7, estimate: 1429.671621399849, low: 1425.1111945742143, high: 1434.2320482254836, ci: 4.56, votes: 83564 },
  { name: "GPT-Image-2.6 Sunburst (Medium)", provider: "OpenAI", score: 1413.8, estimate: 1413.8346881869543, low: 1406.8263564900137, high: 1420.8430198838948, ci: 7.01, votes: 17768 },
  { name: "GPT-Image-2.5 Flare", provider: "OpenAI", score: 1397.5, estimate: 1397.4787981105967, low: 1393.0068713047187, high: 1401.9507249164744, ci: 4.47, votes: 82475 },
  { name: "GPT-Image-2 (Medium)", provider: "OpenAI", score: 1381.8, estimate: 1381.7778588322724, low: 1378.1347763052877, high: 1385.420941359257, ci: 3.64, votes: 117586 },
  { name: "MAI-Image-2.7", provider: "Microsoft AI", score: 1377.9, estimate: 1377.9478675062096, low: 1369.5932344426421, high: 1386.302500569777, ci: 8.35, votes: 8358 },
  { name: "GPT-Image-2.6 Flare (Medium)", provider: "OpenAI", score: 1376.6, estimate: 1376.5594447607416, low: 1369.562398109056, high: 1383.5564914124275, ci: 7, votes: 17485 },
  { name: "MAI-Image-2.6", provider: "Microsoft AI", score: 1328.9, estimate: 1328.862646148872, low: 1323.9457661293125, high: 1333.7795261684314, ci: 4.92, votes: 43560 },
  { name: "Grok Imagine Image 2.0", provider: "SpaceXAI", score: 1317.6, estimate: 1317.5645843011534, low: 1310.1073211820637, high: 1325.0218474202431, ci: 7.46, votes: 9912 },
  { name: "Gemini Nano Banana 2.1", provider: "Google", score: 1305.5, estimate: 1305.4617867640345, low: 1300.7364008073794, high: 1310.1871727206894, ci: 4.73, votes: 56387 },
  { name: "Reve 2.1", provider: "Reve", score: 1301.7, estimate: 1301.7247317516524, low: 1294.1019133978307, high: 1309.3475501054738, ci: 7.62, votes: 7906 },
  { name: "Seedream 5.5", provider: "ByteDance Seed", score: 1296.4, estimate: 1296.395342840122, low: 1288.3205925354935, high: 1304.470093144751, ci: 8.07, votes: 9209 },
  { name: "Grok Imagine Image 2.0 (20260801)", provider: "SpaceXAI", score: 1288.7, estimate: 1288.7411417333415, low: 1284.1011751488204, high: 1293.3811083178625, ci: 4.64, votes: 48148 },
  { name: "Reve 2.0", provider: "Reve", score: 1268.2, estimate: 1268.1901531386416, low: 1261.947514294045, high: 1274.432791983238, ci: 6.24, votes: 15268 },
  { name: "Muse Image", provider: "Meta", score: 1265.2, estimate: 1265.2477423169505, low: 1261.038628533671, high: 1269.45685610023, ci: 4.21, votes: 68888 },
  { name: "Gemini 3.1 Flash Image (nano-banana-2, Web Search)", provider: "Google", score: 1256.8, estimate: 1256.8410992150516, low: 1253.234054315329, high: 1260.4481441147739, ci: 3.61, votes: 93411 },
];

export const imageArenaDataset: RankingDataset = {
  title: "Image Arena Elo", metric: "Arena Elo", source, sourceUrl,
  models: samples.map(({ name, provider, score, ci, votes, estimate, low, high }) => ({
    name, provider, score, cost: null, publicApi: null, featured: true, ci, votes,
    originalMeasurement: { score, cost: null, source, sourceUrl, estimate, low, high, ci, votes },
  })),
};

/** Recover a legacy interval only from unique identities and the exact statistics present in the file. */
export function readLegacyImageMeasurements(dataset: RankingDataset): RankingDataset {
  if (dataset.sourceUrl !== sourceUrl || dataset.source !== source || dataset.metric !== imageArenaDataset.metric ||
      dataset.models.some(row => row.originalMeasurement)) return dataset;
  const matches = dataset.models.map(row => imageArenaDataset.models.find(item => sameMeasurementIdentity(row, item)));
  const verified = matches.map((sample, index) => {
    const row = dataset.models[index];
    if (!sample || matches.indexOf(sample) !== matches.lastIndexOf(sample) ||
        sample.cost !== row.cost || sample.ci !== row.ci || sample.votes !== row.votes) return undefined;
    return sample.originalMeasurement;
  });
  // Older complete copies kept the original interval on a manually edited score.
  const complete = verified.length === imageArenaDataset.models.length && verified.every(Boolean);
  const models = dataset.models.map((row, index) => {
    const origin = verified[index];
    return origin && (complete || row.score === origin.score) ? applyMeasurement(row, { ...origin }) : row;
  });
  return { ...dataset, models };
}
