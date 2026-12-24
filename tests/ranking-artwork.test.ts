import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import example from "../src/shared/catalog/example.json";
import {
  createRankingCopy, createRankingProject, defaultLeaderboardStore, duplicateBoard, parseLeaderboardStore, readableLeaderboards,
} from "../src/app/builder/leaderboard-store";
import { collectMatrixArtwork, localArtworkBrand, selectArtwork } from "../src/app/builder/matrix-artwork";
import { modelIdentityKey } from "../src/app/builder/_catalog/model-card-records";
import { appearanceProject, originalAppearance } from "../src/app/builder/studio/_ranking/ranking-appearance";
import { rankingFieldColor, rankingProviderColors } from "../src/app/builder/_leaderboards/ranking-artwork";
import { readLeaderboardBackup, serializeRankingProject } from "../src/shared/ranking";

const now = "2026-12-12T08:00:00.000Z";
const store = defaultLeaderboardStore(example, now);
const [claude, astra] = store.boards[0].dataset.models;
const standard = { ...astra, rowId: "endpoint-standard", endpoint: "standard-v2", serviceTier: "标准" };
const fast = { ...astra, rowId: "endpoint-fast", endpoint: "fast", serviceTier: "加速", customColor: "#1C89D3" };
const dataset = { ...store.boards[0].dataset, models: [standard, fast, claude] };
const logo = `data:image/png;base64,${readFileSync("public/img/builder-providers/jd-official.png", "base64")}`;
const image = { provider: astra.provider, name: astra.name, color: "#11996E", cardColor: "#9146CC", logo: 0 };
const provider = { provider: astra.provider, name: "", color: image.color, logo: 0 };
const artwork = { logos: [logo], entries: [image, provider] };
const project = { dataset, customColors: {}, artwork };

test("project images and effort colors survive storage, duplicate and unsaved appearance copies", () => {
  const imported = readLeaderboardBackup(serializeRankingProject(project));
  const created = createRankingProject(store, imported, "imported", now);
  const reopened = parseLeaderboardStore(example, now, JSON.stringify(created));
  const board = reopened.boards[1];
  const copy = duplicateBoard(reopened, board.id, "copy", now);
  const draft = appearanceProject(board, { ...originalAppearance(board), watermarkPosition: "left" });
  const rescue = createRankingCopy(copy, draft, "rescue", now);
  assert.equal(rescue.boards[0].artwork, undefined);
  assert.equal(rescue.boards[3].watermarkPosition, "left");
  for (const saved of rescue.boards.slice(1)) {
    assert.deepEqual(saved.artwork, artwork);
    assert.deepEqual(saved.dataset.models, dataset.models);
  }
  assert.notEqual(copy.boards[2].artwork, board.artwork);
  assert.equal(readLeaderboardBackup(JSON.stringify(example)).artwork, undefined);
});

test("publishing one endpoint keeps its row override without exporting other images, aliases or unused colors", () => {
  const other = { name: claude.name, provider: claude.provider, color: "#A97724", logo: 0 };
  const current = readLeaderboardBackup(JSON.stringify({
    ...dataset, artwork: { logos: ["/img/builder-providers/lobe-openai.svg", logo],
      entries: [other, { ...image, logo: 1, alias: "private" }, { ...provider, logo: 1 }] },
  })).artwork!;
  const files = selectArtwork([standard, fast], current, model => [model.provider]);
  assert.deepEqual(files, artwork);
  const colors = { [modelIdentityKey(astra)]: "#FFFFFF" };
  assert.equal(rankingFieldColor(standard, files, colors, "#223344"), image.cardColor);
  assert.equal(rankingFieldColor(fast, files, colors, "#223344"), fast.customColor);
  assert.equal(rankingFieldColor(standard, undefined, colors, "#223344"), "#FFFFFF");
  const embedded = collectMatrixArtwork([fast], current, row => colors[modelIdentityKey(row)], row => [row.provider]);
  assert.deepEqual(embedded, artwork);
  const publication = serializeRankingProject({ ...project, dataset: { ...dataset, models: [fast] }, artwork: embedded });
  assert.equal(publication.includes("private") || publication.includes("lobe-openai") || publication.includes(claude.name), false);
  assert.deepEqual(readLeaderboardBackup(publication).dataset.models, [fast]);
  assert.equal(localArtworkBrand(files, astra, { color: "#111111", logo: null }).logo, logo);
});

test("an imported provider uses the project's palette ahead of the recipient's card library", () => {
  const colors = { [modelIdentityKey(astra)]: "#FFFFFF" };
  const plain = { ...artwork, entries: [{ ...provider, name: astra.name }, provider] };
  assert.equal(rankingFieldColor(standard, plain, colors, undefined), image.color);
  assert.equal(rankingFieldColor(standard, plain, colors, "#223344"), "#223344");
  assert.deepEqual(rankingProviderColors(plain, {}), { OpenAI: image.color });
  assert.deepEqual(rankingProviderColors(plain, { OpenAI: "#223344" }), { OpenAI: "#223344" });
});

test("invalid artwork cannot introduce remote image requests or discard healthy boards during recovery", () => {
  for (const invalid of [
    { logos: ["https://example.org/logo.png"], entries: [image] },
    { logos: ["/img/builder-providers/../icon.svg"], entries: [image] },
    { logos: [], entries: [image] }, { logos: [logo], entries: [image, image] },
    { logos: [logo], entries: [{ ...image, cardColor: "invalid" }] },
  ]) {
    assert.throws(() => readLeaderboardBackup(JSON.stringify({ ...dataset, artwork: invalid })), TypeError);
  }
  const valid = createRankingProject(store, project, "valid", now);
  const raw = JSON.stringify({ ...valid, boards: [...valid.boards, { ...project, id: "bad", artwork: { logos: [] } }] });
  const reopened = parseLeaderboardStore(example, now, raw);
  assert.equal(reopened.recovery?.raw, raw);
  assert.deepEqual(reopened.recovery?.counts, { readable: 2, damaged: 1 });
  assert.deepEqual(readableLeaderboards(reopened, raw).boards[1].artwork, artwork);
});
