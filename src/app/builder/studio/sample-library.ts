import { CURRENT_EXAMPLE_WORK, HISTORICAL_EXAMPLE_WORK } from "../../../shared/catalog/ranking-snapshot-data";
import { joinedHeaders, pinWorkVisit, type LibraryIdentity } from "../work-session-headers";
import { mergeLeaderboardColors, mergeLeaderboardDataset } from "../ranking-merge";
import { confirmRankingCreate, rankingCreatePending, verifyRankingCreate, type RankingCreateIntent } from "./ranking-create";
import { workClient } from "./work-client";
import { confirmImport, matchesIntent, type RankingImport } from "./ranking-import";
import { stagePayload } from "./stage-upload";
import { apiPrefix } from "../../../shared/import-api";
import { readUniqueDocumentJson, sameDocumentValue } from "../../../shared/document-json";
import { readDocumentFile } from "../../../shared/document-text";
import { parseSnapshot, validId, workRoute, type WorkSnapshot, type WorkSummary } from "../../../shared/work-library";
import type { RankingDataset, RankingProject } from "../../../shared/ranking";
import { assignLegacyRowIds, createRankingCopy, createRankingProject, defaultLeaderboardStore, duplicateBoard, type LeaderboardStoreState, type StoredLeaderboard } from "../leaderboard-store";
import type { LeaderboardStorage } from "../leaderboard-storage";
import { PROVIDER_CATALOG } from "../../../shared/catalog/provider-catalog";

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

async function list(includeTrashed = false): Promise<WorkSummary[]> {
  const response = await fetch(endpoint, { headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw new Error("无法连接工作库。请检查本机服务及所选目录。");
  const { items } = await response.json();
  return includeTrashed ? items : items.filter((item: WorkSummary) => !item.trashed);
}

function exactVersion(rows: WorkSummary[], id: string) {
  const matches = rows.filter(row => row.id === id);
  if (!matches.length) throw new Error("未找到目标单榜。");
  const [row] = matches;
  if (matches.length !== 1 || row.kind !== "ranking" || !Number.isSafeInteger(row.version) || row.version < 1) {
    throw new Error("无法核实目标单榜。");
  }
  if (row.trashed === true) throw new Error("目标单榜已移入回收站。");
  if (row.trashed !== false) throw new Error("无法核实目标单榜。");
  return row.version;
}

async function required(id: string): Promise<WorkSnapshot> {
  const response = await fetch(endpoint + "/" + encodeURIComponent(id), {
    headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(7000),
  });
  if (response.status === 404) throw new Error("找不到这份作品，请核对工作库、回收站或迁移记录。");
  if (!response.ok) throw new Error(`读取单榜失败（HTTP ${response.status}），请保留草稿并核对工作库。`);
  const current = parseSnapshot(await response.json());
  if (current.id !== id) throw new Error("工作库返回了其他作品。");
  return current;
}

// A detail GET can succeed after trash. Verify membership again after reading the body.
async function activeRanking(id: string, version: number, verify: (() => void) | undefined) {
  const head = await required(id);
  verify?.();
  const directory = await list(true);
  verify?.();
  // A concurrent trash also advances the version. Report that specific state first.
  const active = exactVersion(directory, id);
  if ("kind" in head.body) throw new Error("无法核实目标单榜。");
  if (active !== version || head.version !== version) {
    throw new Error("目标单榜版本已变化，未打开其他版本。");
  }
  return { head, directory: directory.filter(row => !row.trashed) };
}

// Only retry ambiguous transport failures with the *same* operation ID and exact body.
// A CAS miss must re-run the original Studio command against a fresh version instead.
type CheckReceipt = () => Promise<WorkSnapshot>;

async function put(body: StoredLeaderboard, baseVersion: number, operationId: string = crypto.randomUUID(),
    check?: CheckReceipt, verify?: () => void): Promise<WorkSnapshot | null> {
  const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
  const text = JSON.stringify({ body, baseVersion, operationId });
  const request = await stagePayload(text);
  return send(body.id, request, headers, async saved =>
    saved.version === baseVersion + 1 && sameDocumentValue(saved.body, body), request === text ? check : undefined, verify);
}

async function send(id: string, request: string, headers: Record<string, string>,
    matches: (saved: WorkSnapshot) => Promise<boolean>, check?: CheckReceipt, verify?: () => void): Promise<WorkSnapshot | null> {
  for (let attempt = 0; ; attempt++) {
    verify?.();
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
      if (check) return check();
      throw new Error("未收到保存回执。请保留草稿并核对工作库。", { cause: issue });
    }
    if (response.status === 409 && data.error === "VERSION_CONFLICT") return null;
    if (!response.ok) throw new Error("工作库拒绝保存：" + data.error);
    const saved = parseSnapshot(data.snapshot);
    if (saved.id !== id || !await matches(saved)) {
      throw new Error("工作库回执与提交不一致，请核对版本和原稿。");
    }
    // Idempotent replay acknowledges an old command, not necessarily the current version.
    if (check && (attempt || data.replayed)) return check();
    return saved;
  }
}

export interface RankingOperation {
  operationId: string;
  library: string;
  id: string;
  baseVersion: number;
  updatedAt: string;
  previous?: { operationId: string; baseVersion: number };
}

// Session-only metadata for one explicitly selected Studio undo. Never sent
// to browser storage; the original edit owns its attempt across a retry.
export interface RankingUndo {
  id: string;
  strictBaseVersion?: number;
  attempt?: { op: RankingOperation; body: StoredLeaderboard };
  unproven?: boolean;
  newer?: boolean;
}

type Update = ((state: LeaderboardStoreState, accepted?: boolean) => LeaderboardStoreState) & {
  rankingImport?: RankingImport;
  rankingVerify?: RankingCreateIntent;
  rankingUndoCopy?: boolean;
  rankingCreate?: { action: "duplicate" } | { action: "draft-copy"; sourceId: string; project: RankingProject } |
    { action: "blank" | "preset" | "archive"; project: RankingProject };
  rankingUndo?: RankingUndo;
  rankingOperation?: RankingOperation;
  verifyFigure?: (head: WorkSnapshot) => void;
};

function requireBinding(op: RankingOperation, library: string, target: string) {
  if (!library || op.library !== library || op.id !== target || joinedHeaders()["X-WildBench-Library"] !== library) {
    throw new Error("工作库或榜单已切换，请回到原库核对未保存稿。");
  }
}

// GET by ID alone also returns recycled works. Check the active catalog before treating a
// retry as a no-op, publishing a late receipt, or attempting a three-way merge.
async function checkActive(op: RankingOperation, library: string, head: WorkSnapshot) {
  requireBinding(op, library, head.id);
  const directory = await list();
  requireBinding(op, library, head.id);
  if (head.version < op.baseVersion || !directory.some(row => row.id === head.id && row.version === head.version)) {
    throw new Error("活动目录与作品版本不符，请保留草稿，核对最新版本和回收站。");
  }
  return head;
}

async function acceptedVersion(op: RankingOperation, library: string, head: WorkSnapshot, token: string) {
  const message = "未能核对前次操作与活动版本，请保留草稿并检查工作库与回收站。";
  requireBinding(op, library, head.id);
  if (!validId(token)) throw new Error(message);
  try {
    const response = await fetch(endpoint + "/" + encodeURIComponent(head.id) + "/receipt", {
      headers: { ...joinedHeaders(), "X-WildBench-Operation": token },
      cache: "no-store", signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new Error(message);
    const data = await response.json();
    requireBinding(op, library, head.id);
    const recorded = data.acceptedVersion;
    if (data.version !== head.version || (recorded !== null &&
        (!Number.isSafeInteger(recorded) || recorded < 2 || recorded > data.version))) throw new Error(message);
    return recorded as number | null;
  } catch (issue) { throw new Error(message, { cause: issue }); }
}

async function priorAccepted(op: RankingOperation, library: string, head: WorkSnapshot) {
  const prior = op.previous;
  if (!prior) return;
  if (prior.operationId === op.operationId || !Number.isSafeInteger(prior.baseVersion) ||
      prior.baseVersion < 1 || prior.baseVersion > head.version) throw new Error("前次操作与版本不符，请保留草稿。");
  const version = await acceptedVersion(op, library, head, prior.operationId);
  if (version === prior.baseVersion + 1) return true;
  // Absence applies only at the observed head. Later versions may contain a
  // CAS rebase with a fresh token which cannot be attributed to this editor.
  if (version === null && head.version <= prior.baseVersion + 1) return false;
  throw new Error("未能核对前次操作的版本，请保留草稿并核对最新榜单。");
}

async function checkRankingSave(op: RankingOperation, library: string, before: WorkSnapshot,
    draft: StoredLeaderboard, token: string) {
  requireBinding(op, library, before.id);
  const head = await required(before.id).then(current => checkActive(op, library, current)).catch(issue => {
    throw new Error("未收到保存回执或回执过期，无法核对活动版本，请保留草稿并检查工作库与回收站。", { cause: issue });
  });
  if (head.version === before.version) {
    throw new Error("未收到保存回执，核对时工作库仍为 v" + head.version + "，请保留草稿并重试。");
  }
  if (head.version > before.version) {
    if (await acceptedVersion(op, library, head, token) !== before.version + 1) {
      throw new Error("未找到本次操作的保存凭据，请保留草稿并核对最新榜单。");
    }
    if (sameDocumentValue(head.body, draft)) return head;
    // Read-only inclusion check. Never rerun the original updater (it may mutate undo state).
    const base = before.body;
    const edited = { ...base, dataset: draft.dataset, customColors: draft.customColors, updatedAt: draft.updatedAt };
    if (sameDocumentValue(edited, draft) &&
        sameDocumentValue(mergeLeaderboardDataset(base.dataset, draft.dataset, head.body.dataset), head.body.dataset) &&
        sameDocumentValue(mergeLeaderboardColors(base.customColors, draft.customColors, head.body.customColors), head.body.customColors)) {
      return head;
    }
  }
  throw new Error("当前版本未能确认本次修改，请保留草稿并核对最新榜单。");
}

function stateFor(current: WorkSnapshot, directory: readonly WorkSummary[]): LeaderboardStoreState {
  return { activeId: current.id, boards: [current.body], directory };
}

export class SampleLibrary implements LeaderboardStorage {
  private listeners = new Set<() => void>();
  private activity = 0;
  private tail: Promise<void> = Promise.resolve();
  private state: LeaderboardStoreState;

  private constructor(private current: WorkSnapshot, private directory: WorkSummary[],
      readonly identity: LibraryIdentity, public startup?: Awaited<ReturnType<typeof workClient.directory>>) {
    this.state = stateFor(current, directory);
  }

  finishOpening() { if (this.identity.id) this.startup = undefined; }

  static async join(example: RankingDataset, requested?: string | null, identity: LibraryIdentity = { id: "", name: "" },
      explicit = !identity.id) {
    const check = pinWorkVisit(identity.id || undefined);
    check();
    let directory = await list();
    check();
    const ranking = directory.find(item => item.id === requested);
    const startup = explicit && requested && !ranking ? await workClient.directory(requested, identity.id ? "studio-exact" : undefined) : undefined;
    check();
    if (explicit && requested && !ranking && startup?.current?.id !== requested) throw new Error("未找到指定作品，请检查工作库与回收站。");
    if (!directory.length) {
      await put(exampleBoard(example), 0, undefined, undefined, check);
      check();
      directory = await list();
      check();
    }
    // Never implicitly adopt an unconfirmed copy as "the first board" on
    // cold join. Explicit opens and the known built-in retain precedence.
    const preferred = ranking?.id ?? directory.find(d => d.id === HISTORICAL_EXAMPLE_WORK)?.id ??
      directory.find(d => d.id === CURRENT_EXAMPLE_WORK)?.id;
    const pending = !preferred && identity.id && typeof window !== "undefined"
      ? new Set(rankingCreatePending(identity.id).map(item => item.id)) : undefined;
    const id = preferred ?? directory.find(row => !pending?.has(row.id))?.id;
    if (!id) throw new Error("未找到可打开的单榜。");
    const head = await required(id);
    check();
    return new SampleLibrary(head, directory, identity, startup);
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

  private enqueue<T>(work: (check: () => void) => Promise<T>): Promise<T> {
    const check = pinWorkVisit(this.identity.id || undefined);
    this.activity++;
    const result = this.tail.then(() => {
      check();
      return work(check);
    });
    this.tail = result.then(() => {}, () => {});
    return result;
  }

  // Called inside one existing queue slot. A picker change must use the same
  // active-head checks as an explicit open, without enqueuing itself again.
  private async openExact(id: string | undefined, mode: "exact" | { ifBehind: number }, checkLibrary: () => void) {
    if (!validId(id)) throw new Error("无效的目标单榜。");
    checkLibrary();
    // A receipt can arrive while a user-selected board is still opening.
    // Test ownership inside the queue, after preceding selections publish.
    if (mode !== "exact" && (this.current.id !== id || this.current.version >= mode.ifBehind)) return this.state;
    const before = await list(true);
    checkLibrary();
    const version = exactVersion(before, id);
    if (mode !== "exact" && version < mode.ifBehind) throw new Error("目标单榜版本早于已核实的回执。");
    const { head, directory } = await activeRanking(id, version, checkLibrary);
    checkLibrary();
    return this.publish(head, directory);
  }

  refresh(id?: string, mode?: "exact" | { ifBehind: number }) {
    return this.enqueue(async check => {
      if (mode) return this.openExact(id, mode, check);
      const directory = await list();
      check();
      const selected = id ?? this.state.activeId;
      const target = directory.find(item => item.id === selected) ?? directory[0];
      if (!target) throw new Error("工作库中没有可打开的单榜。");
      const head = await required(target.id);
      check();
      return this.publish(head, directory);
    });
  }

  async importSnapshotFile(file: File, attached: () => boolean) {
    // Invalidate even on A → B → A, and as soon as a selection is queued:
    // waiting until B publishes lets a delayed import overtake that selection.
    const initial = this.current;
    const generation = this.activity;
    const check = pinWorkVisit(this.identity.id || undefined);
    const text = await readDocumentFile(file);
    check();
    const current = () => attached() && initial === this.current;
    if (!current() || generation !== this.activity) throw new Error("榜单已切换，未提交导入。");
    return this.importSample(text, false, undefined, () => {
      if (!current() || this.activity !== generation + 1) {
        throw new Error("榜单已切换，未打开快照。请到原工作库核对导入结果。");
      }
    });
  }

  importSample(text: string, pack = false, apply?: (rows: WorkSummary[]) => void, checkSelection?: () => void) {
    const { id, body } = parseSnapshot(readUniqueDocumentJson(text, "榜单快照中存在重复字段。"));
    return this.enqueue(async check => {
      const verify = () => { check(); checkSelection?.(); };
      if (pack && this.identity.id) {
        const source = { ...body, id: undefined, updatedAt: undefined };
        await confirmRankingCreate(this.identity.id, "pack", source, (id, updatedAt) => ({ ...body, id, updatedAt }),
          (saved, rows) => {
            apply?.(rows);
            this.publish(saved, rows.filter(row => !row.trashed));
          });
        return "已用资料包创建单榜。";
      }
      verify();
      const before = await list(true);
      verify();
      const existing = before.some(row => row.id === id);
      const version = existing ? exactVersion(before, id) : 1;
      if (!existing && !await put(body, 0, undefined, undefined, verify)) throw new Error("工作库已变化，请核对后重试。");
      verify();
      const { head, directory } = await activeRanking(id, version, verify);
      verify();
      if (!sameDocumentValue(head.body, body)) throw new Error("同 ID 的作品已有其他修改，未覆盖。");
      this.publish(head, directory);
      return existing ? "已打开相同快照，未创建副本。" : "已导入工作库快照。";
    });
  }

  private importFile({ intent, request }: RankingImport) {
    return confirmImport(this.identity.id, intent, async check => {
      const { id } = intent;
      const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
      const mismatch = "作品 " + id + " 已修改、移入回收站或回执不符。请到作品中心核对，未覆盖或另建。";
      const matches = async (snapshot: WorkSnapshot) =>
        snapshot.version === 1 && matchesIntent(snapshot.body, intent);
      const prior = (await list(true)).find(row => row.id === id);
      check();
      if (prior && (prior.trashed || prior.version !== 1)) throw new Error(mismatch);
      if (!prior && !request) throw new Error("未查到已写入的作品，请重选原文件继续导入。");
      const saved = prior ? undefined : await send(id, request, headers, matches, undefined, check);
      check();
      if (saved === null) throw new Error(mismatch);
      const { head, directory } = await activeRanking(id, 1, check);
      if (saved ? !sameDocumentValue(head.body, saved.body) : !await matches(head)) throw new Error(mismatch);
      check();
      return this.publish(head, directory);
    });
  }

  private async undo(target: string, update: Update, undo: RankingUndo, check: () => void) {
    const library = this.identity.id;
    const action = undo.strictBaseVersion === undefined ? "撤销" : "批量覆盖";
    if (undo.id !== target || joinedHeaders()["X-WildBench-Library"] !== library) {
      throw new Error(`工作库或榜单已切换，请回到原库核对${action}。`);
    }
    // An old replay is evidence of this operation, not proof of the current
    // head. Never run the updater again once its exact receipt is confirmed.
    const reconcile = async (op: RankingOperation, head: WorkSnapshot) => {
      await checkActive(op, library, head);
      const version = await acceptedVersion(op, library, head, op.operationId);
      if (version === null) return null;
      if (version !== op.baseVersion + 1) throw new Error(`${action}回执版本不符，请核对工作库。`);
      if (head.version === version && !sameDocumentValue(head.body, undo.attempt?.body)) {
        throw new Error(`${action}回执与当前内容不符，请核对工作库。`);
      }
      undo.newer = head.version > version;
      return head;
    };
    for (let retry = 0; retry < 3; retry++) {
      const current = await required(target);
      check();
      const prior = undo.attempt;
      if (prior) {
        requireBinding(prior.op, library, target);
        const confirmed = await reconcile(prior.op, current);
        check();
        requireBinding(prior.op, library, target);
        if (confirmed) return this.publish(confirmed);
      }
      if (undo.strictBaseVersion !== undefined && current.version !== undo.strictBaseVersion) {
        this.publish(current);
        throw new Error("榜单版本已变化，本次操作没有写入。请在原榜单重新打开操作。");
      }
      const previous = stateFor(current, this.directory);
      const next = update(previous);
      const [body] = next.boards;
      if (next.activeId !== target || next.boards.length !== 1 || body?.id !== target) {
        throw new Error(`${action}目标不符，未另建或覆盖。`);
      }
      const sameBase = prior && current.version === prior.op.baseVersion;
      const op = sameBase ? prior.op : { id: target, library, baseVersion: current.version,
        operationId: crypto.randomUUID(), updatedAt: body.updatedAt };
      requireBinding(op, library, target);
      if (sameDocumentValue(current.body, { ...body, updatedAt: current.body.updatedAt })) {
        if (!prior) await checkActive(op, library, current);
        check();
        // A peer may already have supplied this value. No time-only write
        // and no consumption of our undo without a matching receipt.
        undo.unproven = true;
        return this.publish(current);
      }
      if (sameBase && !sameDocumentValue(body, { ...prior.body, updatedAt: body.updatedAt })) {
        throw new Error(`${action}内容已变化，请先核对原操作。`);
      }
      const request = sameBase ? prior.body : body;
      undo.attempt = { op, body: request };
      const saved = await put(request, current.version, op.operationId, async () => {
        const verified = await reconcile(op, await required(target));
        if (!verified) throw new Error(undo.strictBaseVersion === undefined
          ? "未收到撤销回执，未能核实本次操作，请再次点击撤销核对。" : "未收到批量覆盖回执，请保留原预览并再次确认核对。");
        return verified;
      }, check);
      check();
      if (saved) {
        requireBinding(op, library, target);
        return this.publish(saved);
      }
      undo.attempt = undefined; // Explicit CAS conflict: recompute against a new active head.
    }
    throw new Error(`工作库连续发生修改，请核对后重新${action}。`);
  }

  update = (_example: RankingDataset, updater: Update) => {
    // Capture before queueing. A delayed edit must never retarget the new selection.
    const target = this.state.activeId;
    return this.enqueue(async check => {
      if (this.state.activeId !== target) throw new Error("已切换作品，原稿未写入新榜。");
      if (updater.rankingImport) return this.importFile(updater.rankingImport);
      if (updater.rankingVerify) {
        if (this.identity.id !== updater.rankingVerify.library) throw new Error("请回到原库核对。");
        await verifyRankingCreate(updater.rankingVerify, (saved, rows) => {
          this.publish(saved, rows.filter(row => !row.trashed));
        });
        return this.state;
      }
      if (updater.rankingCreate && this.identity.id) {
        const command = updater.rankingCreate;
        const library = this.identity.id;
        const current = await required(target);
        check();
        const finish = (saved: WorkSnapshot, rows: WorkSummary[]) => {
          this.publish(saved, rows.filter(row => !row.trashed));
        };
        if (command.action === "duplicate") {
          if (current.version !== this.current.version || !sameDocumentValue(current.body, this.current.body)) {
            throw new Error("原榜已变化，请刷新后核对再复制。");
          }
          await confirmRankingCreate(library, command.action, current, (id, updatedAt) =>
            duplicateBoard(stateFor(current, this.directory), target, id, updatedAt).boards[1], finish);
        } else if (command.action === "draft-copy") {
          // Preserve the draft's identity even if the visible board has
          // changed. Do not rebase its contents onto the latest head.
          const project = { ...command.project, dataset: assignLegacyRowIds(command.project.dataset) };
          const source = { id: command.sourceId, version: this.directory.find(row => row.id === command.sourceId)?.version, project };
          await confirmRankingCreate(library, command.action, source, (id, updatedAt) =>
            createRankingCopy(stateFor(current, this.directory), project, id, updatedAt).boards[1], finish);
        } else {
          const project = { ...command.project, dataset: assignLegacyRowIds(command.project.dataset) };
          // The suggested ordinal changes after a committed but unacknowledged
          // create. It is not an input; the stored full-body digest still pins it.
          const source = command.action === "blank" ? { ...project, dataset: { ...project.dataset, title: "" } } : project;
          await confirmRankingCreate(library, command.action, source, (id, updatedAt) =>
            createRankingProject({ activeId: "", boards: [] }, project, id, updatedAt).boards[0], finish);
        }
        return this.state;
      }
      if (updater.rankingUndo && this.identity.id) return this.undo(target, updater, updater.rankingUndo, check);
      const op = updater.rankingOperation;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (op) requireBinding(op, this.identity.id, target);
        const current = await required(target);
        check();
        if (op) {
          requireBinding(op, this.identity.id, target);
          // Same-base writes already have an active/version guard in the SQLite transaction.
          if (current.version !== op.baseVersion) await checkActive(op, this.identity.id, current);
        }
        updater.verifyFigure?.(current);
        if (op && updater.verifyFigure && current.version !== op.baseVersion) {
          // Equal colors alone cannot acknowledge a write. This precise operation
          // must own the currently active successor before granting undo rights.
          if (current.version !== op.baseVersion + 1 ||
              await acceptedVersion(op, this.identity.id, current, op.operationId) !== current.version) {
            throw new Error("未找到本次样式的保存凭据，不能认领其他页面的修改。请先核对待稿。");
          }
          check();
          updater.verifyFigure(current);
          return this.publish(current);
        }
        const accepted = op?.previous ? await priorAccepted(op, this.identity.id, current) : undefined;
        check();
        if (op) requireBinding(op, this.identity.id, target);
        const previous = stateFor(current, this.directory);
        let next: LeaderboardStoreState;
        try { next = updater(previous, accepted); }
        catch (issue) {
          this.publish(current);
          throw issue;
        }
        if (!next.boards.some(board => board.id === target)) throw new Error("请从作品中心移入回收站。");
        if (op && (next.activeId !== target || next.boards.length !== 1)) {
          throw new Error("未保存稿与目标作品不符，未另建或覆盖。");
        }
        const changed = next.boards.filter(board => board.id !== target || !sameDocumentValue(current.body, board));
        if (!changed.length) {
          if (op && current.version === op.baseVersion) await checkActive(op, this.identity.id, current);
          check();
          if (next.activeId === target) return this.publish(current);
          if (this.identity.id) return this.openExact(next.activeId, "exact", check);
          const head = await required(next.activeId);
          check();
          return this.publish(head);
        }
        if (changed.length !== 1) throw new Error("每次只能保存一份作品。");
        const [body] = changed;
        const creating = body.id !== target;
        if (updater.rankingUndoCopy && this.identity.id) {
          if (!creating) throw new Error("未能核对撤销副本。");
          const proposal = { ...body, id: undefined, updatedAt: undefined };
          await confirmRankingCreate(this.identity.id, "undo-copy", { id: target, version: current.version, proposal },
            (id, updatedAt) => ({ ...body, id, updatedAt }), (saved, rows) => {
              this.publish(saved, rows.filter(row => !row.trashed));
            });
          return this.state;
        }
        if (op && sameDocumentValue(current.body, { ...body, updatedAt: current.body.updatedAt })) {
          if (current.version === op.baseVersion) await checkActive(op, this.identity.id, current);
          check();
          return this.publish(current);
        }
        // Reuse the persisted attempt only at its original base. A CAS rebase is a new request.
        const token = op && op.baseVersion === current.version && body.updatedAt === op.updatedAt
          ? op.operationId : crypto.randomUUID();
        let checked = false;
        const verify = op ? () => {
          checked = true;
          return checkRankingSave(op, this.identity.id, current, body, token);
        } : undefined;
        const saved = await put(body, creating ? 0 : current.version, token, verify,
          () => { check(); updater.verifyFigure?.(current); });
        check();
        // A delayed success for a style application must not downgrade a newer head.
        if (saved) {
          const head = updater.verifyFigure && verify && !checked ? await verify() : saved;
          const directory = creating ? await list() : this.directory;
          check();
          return this.publish(head, directory);
        }
      }
      throw new Error("工作库连续发生修改，请保留草稿并重试。");
    });
  };
}
