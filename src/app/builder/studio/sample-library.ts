import { joinedHeaders, type LibraryIdentity } from "../work-session-headers";
import { workClient } from "./work-client";
import { confirmImport, matchesIntent, type RankingImport } from "./ranking-import";
import { stagePayload } from "./stage-upload";
import { apiPrefix } from "../../../shared/import-api";
import { readDocumentJson, sameDocumentValue } from "../../../shared/document-json";
import { parseSnapshot, workRoute, type WorkSnapshot, type WorkSummary } from "../../../shared/work-library";
import type { RankingDataset } from "../../../shared/ranking";
import { defaultLeaderboardStore, type LeaderboardStoreState, type StoredLeaderboard } from "../leaderboard-store";
import type { LeaderboardStorage } from "../leaderboard-storage";
import { PROVIDER_CATALOG } from "../provider-catalog";

const endpoint = apiPrefix + workRoute;

// Freeze the sample's built-in logos only. Never collect personal assets from browser storage.
function exampleBoard(example: RankingDataset) {
  const board = defaultLeaderboardStore(example, new Date().toISOString()).boards[0];
  const providers = new Set(example.models.map(model => model.provider));
  const logos: string[] = [];
  const entries = PROVIDER_CATALOG.filter(provider => providers.has(provider.name) && provider.logoFile)
    .flatMap(provider => {
      const logo = logos.push("/img/builder-providers/" + provider.logoFile) - 1;
      return ["", ...example.models.filter(row => row.provider === provider.name).map(row => row.name)]
        .map(name => ({ name, provider: provider.name, color: provider.color, logo }));
    });
  return { ...board, artwork: { logos, entries } };
}

async function list(): Promise<WorkSummary[]> {
  const response = await fetch(endpoint, { headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw new Error("无法连接工作库。请检查本机服务及所选目录。");
  const { items } = await response.json();
  return items.filter((item: WorkSummary) => !item.trashed);
}

async function read(id: string): Promise<WorkSnapshot | null> {
  const response = await fetch(endpoint + "/" + encodeURIComponent(id), {
    headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(7000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("读取工作库失败，请保留草稿并重试。");
  const current = parseSnapshot(await response.json());
  if (current.id !== id) throw new Error("工作库返回了其他作品。");
  return current;
}

async function required(id: string) {
  const result = await read(id);
  if (!result) throw new Error("找不到这份作品，请核对工作库、回收站或迁移记录。");
  return result;
}

// Only retry ambiguous transport failures with the *same* operation ID and exact body.
// A CAS miss must re-run the original Studio command against a fresh version instead.
async function put(body: StoredLeaderboard, baseVersion: number): Promise<WorkSnapshot | null> {
  const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
  const request = await stagePayload(JSON.stringify({ body, baseVersion, operationId: crypto.randomUUID() }));
  return send(body.id, request, headers, async saved =>
    saved.version === baseVersion + 1 && sameDocumentValue(saved.body, body));
}

async function send(id: string, request: string, headers: Record<string, string>,
    matches: (saved: WorkSnapshot) => Promise<boolean>): Promise<WorkSnapshot | null> {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    let data;
    try {
      response = await fetch(endpoint + "/" + encodeURIComponent(id), {
        method: "PUT", headers,
        body: request, signal: AbortSignal.timeout(7000),
      });
      data = await response.json();
    } catch (issue) {
      if (!attempt) continue;
      throw new Error("未收到保存回执。请保留草稿并核对工作库。", { cause: issue });
    }
    if (response.status === 409 && data.error === "VERSION_CONFLICT") return null;
    if (!response.ok) throw new Error("工作库拒绝保存：" + data.error);
    const saved = parseSnapshot(data.snapshot);
    if (saved.id !== id || !await matches(saved)) {
      throw new Error("工作库回执与提交不一致，请核对版本和原稿。");
    }
    return saved;
  }
}

type Update = ((state: LeaderboardStoreState) => LeaderboardStoreState) & { rankingImport?: RankingImport };

function stateFor(current: WorkSnapshot, directory: readonly WorkSummary[]): LeaderboardStoreState {
  return { activeId: current.id, boards: [current.body], directory };
}

export class SampleLibrary implements LeaderboardStorage {
  private listeners = new Set<() => void>();
  private tail: Promise<void> = Promise.resolve();
  private state: LeaderboardStoreState;

  private constructor(private current: WorkSnapshot, private directory: WorkSummary[],
      readonly identity: LibraryIdentity, public startup?: Awaited<ReturnType<typeof workClient.directory>>) {
    this.state = stateFor(current, directory);
  }

  finishOpening() { if (this.identity.id) this.startup = undefined; }

  static async join(example: RankingDataset, requested?: string | null, identity: LibraryIdentity = { id: "", name: "" },
      explicit = !identity.id) {
    let directory = await list();
    const ranking = directory.find(item => item.id === requested);
    const startup = explicit && requested && !ranking ? await workClient.directory(requested) : undefined;
    if (explicit && requested && !ranking && startup?.current?.id !== requested) throw new Error("未找到指定作品，请检查工作库与回收站。");
    if (!directory.length) {
      await put(exampleBoard(example), 0);
      directory = await list();
    }
    const id = ranking?.id ?? directory.find(d => d.id === "default-example")?.id ?? directory[0]?.id;
    if (!id) throw new Error("未找到可打开的单榜。");
    return new SampleLibrary(await required(id), directory, identity, startup);
  }

  load = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  snapshot() { return this.current; }

  private publish(current: WorkSnapshot, directory = this.directory) {
    this.current = current;
    this.directory = directory.map(item => item.id !== current.id ? item : {
      ...item, version: current.version, updatedAt: current.body.updatedAt,
      count: current.body.dataset.models.length, title: current.body.dataset.title,
    });
    this.state = stateFor(current, this.directory);
    this.listeners.forEach(listener => listener());
    return this.state;
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work);
    this.tail = result.then(() => {}, () => {});
    return result;
  }

  refresh(id?: string) {
    return this.enqueue(async () => {
      const directory = await list();
      const selected = id ?? this.state.activeId;
      const target = directory.find(item => item.id === selected) ?? directory[0];
      if (!target) throw new Error("工作库中没有可打开的单榜。");
      return this.publish(await required(target.id), directory);
    });
  }

  importSample(text: string) {
    const { id, body } = parseSnapshot(readDocumentJson(text));
    return this.enqueue(async () => {
      const current = await read(id);
      if (current && !sameDocumentValue(current.body, body)) throw new Error("同 ID 的作品已有其他修改，未覆盖。");
      if (!current && !await put(body, 0)) throw new Error("工作库已变化，请核对后重试。");
      this.publish(await required(id), await list());
      return current ? "已打开相同快照，未创建副本。" : "已导入工作库快照。";
    });
  }

  private importFile({ intent, request }: RankingImport) {
    return confirmImport(this.identity.id, intent, async () => {
      const { id } = intent;
      const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
      const mismatch = "作品 " + id + " 已修改、移入回收站或回执不符。请到作品中心核对，未覆盖或另建。";
      const matches = async (snapshot: WorkSnapshot) =>
        snapshot.version === 1 && matchesIntent(snapshot.body, intent);
      const prior = await read(id);
      if (prior && !await matches(prior)) throw new Error(mismatch);
      if (!prior && !request) throw new Error("未查到已写入的作品，请重选原文件继续导入。");
      const saved = prior ?? await send(id, request, headers, matches);
      if (!saved) throw new Error(mismatch);
      // A replay returns the original revision, not necessarily the current head.
      const directory = await list();
      if (!directory.some(row => row.id === id && row.version === 1)) throw new Error(mismatch);
      const head = await required(id);
      if (head.version !== 1 || !sameDocumentValue(head.body, saved.body)) throw new Error(mismatch);
      return this.publish(head, directory);
    });
  }

  update = (_example: RankingDataset, updater: Update) => {
    // Capture before queueing. A delayed edit must never retarget the new selection.
    const target = this.state.activeId;
    return this.enqueue(async () => {
      if (this.state.activeId !== target) throw new Error("已切换作品，原稿未写入新榜。");
      if (updater.rankingImport) return this.importFile(updater.rankingImport);
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = await required(target);
        const previous = stateFor(current, this.directory);
        let next: LeaderboardStoreState;
        try { next = updater(previous); }
        catch (issue) {
          this.publish(current);
          throw issue;
        }
        if (!next.boards.some(board => board.id === target)) throw new Error("请从作品中心移入回收站。");
        const changed = next.boards.filter(board => board.id !== target || !sameDocumentValue(current.body, board));
        if (!changed.length) {
          if (next.activeId === target) return this.publish(current);
          return this.publish(await required(next.activeId));
        }
        if (changed.length !== 1) throw new Error("每次只能保存一份作品。");
        const [body] = changed;
        const creating = body.id !== target;
        const saved = await put(body, creating ? 0 : current.version);
        if (saved) return this.publish(saved, creating ? await list() : this.directory);
      }
      throw new Error("工作库连续发生修改，请保留草稿并重试。");
    });
  };
}
