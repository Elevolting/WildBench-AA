import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { acceptedContent, CLIENT_CAPABILITIES_META_KEY, inputRequired, type McpServer, type ServerContext } from "@modelcontextprotocol/server";
import { target, type Session, type Pin } from "./access";
import { fail } from "./diagnostics";
import { change, checked, read, readOnly, result } from "./protocol";
import { type Snapshot, WorkStore } from "../work-library/store";
import { editableHead, editInput, fieldChange, restoreChange, restoreInput, undoChange, undoInput } from "./changes";

type Action = "edit" | "undo" | "restore" | "chart";
interface Preview {
  action: Action;
  source: Pin;
  summary: string;
  effect: object;
  chartProof?: string;
  write: (store: WorkStore, operationId: string, targetId: string) => Snapshot;
}

interface Pending extends Preview {
  operationId: string;
  expires: number;
  challenge?: string;
}

export const chartReceipt = z.string().regex(/^mcp-chart-[a-f0-9-]{36}-[a-f0-9]{64}$/);
const identify = z.strictObject({ ...target, operationId: z.union([
  z.string().regex(/^mcp-(edit|undo|restore)-[a-f0-9-]{36}$/), chartReceipt,
]) });
type Request = z.infer<typeof identify>;
const confirmation = z.object({ confirm: z.boolean().describe("确认仅执行上述操作") });
const capabilities = z.object({ [CLIENT_CAPABILITIES_META_KEY]: z.object({
  elicitation: z.object({ form: z.object({}).optional(), url: z.object({}).optional() }).optional(),
}) });
const actionNames: Record<Action, string> = { edit: "修改一个字段", undo: "撤销一个字段", restore: "恢复整份作品", chart: "新建图表副本" };

export function supportsConfirmation(server: McpServer, ctx: ServerContext) {
  const envelope = ctx.mcpReq.envelope;
  const support = envelope ? capabilities.safeParse(envelope).data?.[CLIENT_CAPABILITIES_META_KEY].elicitation
    : server.server.getClientCapabilities()?.elicitation;
  return !!support && (!!support.form || !("url" in support));
}

export function destination({ id, operationId }: Request) {
  return operationId.startsWith("mcp-chart-")
    ? "mcp-chart-" + createHash("sha256").update(JSON.stringify([id, operationId])).digest("hex") : id;
}

function receipt(session: Session, args: Request) {
  const { id, operationId } = args;
  const targetId = destination(args);
  const create = targetId !== id;
  if (!(create ? session.create : session.edit).has(id)) fail("NOT_AUTHORIZED", "本次启动未授权此作品或操作。");
  const work = create ? session.find(targetId) : session.work(id);
  const prior = work && session.store.workReceipt(targetId, operationId, work.kind);
  return { library: args.library, id, targetId, operationId, head: prior?.version ?? null,
    acceptedVersion: prior?.acceptedVersion ?? null };
}

export function approvals(server: McpServer, session: Session) {
  const pending = new Map<string, Pending>();

  function preview(item: Preview) {
    const { action, source, effect, summary } = item;
    const now = Date.now();
    for (const [key, prior] of pending) {
      if (prior.expires <= now || prior.source.id === source.id && prior.action !== "chart" && action !== "chart") {
        pending.delete(key);
      }
    }
    if (pending.size >= 16) fail("TOO_MANY", "请先提交或取消部分预览，每次最多保留 16 项。");
    const operationId = "mcp-" + action + "-" + randomUUID() + (item.chartProof ? "-" + item.chartProof : "");
    const expires = now + session.ttl;
    pending.set(operationId, { ...item, operationId, expires });
    const { id, version, library } = source;
    return result({ library, id, baseVersion: version, operationId, action, summary, effect, expiresAt: new Date(expires).toISOString(),
      targetId: destination({ id, library, operationId }), status: "preview" });
  }

  function lookup(args: Request) {
    const item = pending.get(args.operationId);
    if (!item || item.source.id !== args.id || item.source.library !== args.library) {
      fail("NO_PREVIEW", "没有匹配的有效预览。请在当前连接重新预览。");
    }
    if (Date.now() >= item.expires) {
      pending.delete(item.operationId);
      fail("EXPIRED", "本次预览已过期，请重新预览。");
    }
    return item;
  }

  function commit(args: Request, ctx: ServerContext) {
    const previous = receipt(session, args);
    if (previous.acceptedVersion !== null) return result({ ...previous, status: "committed", replayed: true });
    const item = lookup(args);
    if (item.action !== "chart") editableHead(session, item.source);
    const req = ctx.mcpReq;
    const state = req.requestState();
    if (state === undefined) {
      if (req.inputResponses || item.challenge) fail("PENDING", "等待本次预览对应的客户端确认，或先取消原预览。");
      if (!supportsConfirmation(server, ctx)) fail("CONFIRM_REQUIRED", "客户端未声明 MCP 表单确认能力。请切换支持表单确认的客户端并重新预览。");
      const challenge = randomUUID();
      pending.set(item.operationId, { ...item, challenge });
      const message = ["WildBench-AA · " + actionNames[item.action], "工作库 " + args.library,
        "作品 " + args.id + " · v" + item.source.version, item.summary, "仅本次生效，取消不会写入。"].join("\n");
      return inputRequired({ requestState: challenge, inputRequests: {
        approval: inputRequired.elicit({ message, requestedSchema: confirmation }),
      } });
    }
    if (!item.challenge || state !== item.challenge) fail("WRONG_CONFIRMATION", "确认和预览不匹配，请重新核对。");
    pending.delete(item.operationId);
    if (req.signal.aborted || acceptedContent(req.inputResponses, "approval", confirmation)?.confirm !== true) {
      return result({ ...previous, status: "cancelled" });
    }
    session.check(args.library);
    const writer = new WorkStore(session.store.rootDirectory, { access: "current" });
    try {
      session.check(args.library);
      if (Date.now() >= item.expires) fail("EXPIRED", "本次预览已过期，请重新预览。");
      const saved = item.write(writer, item.operationId, previous.targetId);
      return result({ ...previous, status: "committed", acceptedVersion: saved.version, head: saved.version, replayed: false });
    } finally { writer.close(); }
  }

  server.registerTool("get_receipt", {
    description: "按原作品 ID 和操作 ID 核对提交，断开后重连仍可查询已保存修订。",
    inputSchema: identify, annotations: readOnly,
  }, args => read(session, args.library, () => receipt(session, args)));
  server.registerTool("cancel_change", {
    description: "撤销未确认的预览，已保存的版本不受影响。", inputSchema: identify, annotations: change,
  }, args => checked(session, args.library, () => {
    const item = lookup(args);
    pending.delete(item.operationId);
    return result({ operationId: item.operationId, status: "cancelled" });
  }));
  server.registerTool("commit_change", {
    description: "请求用户在 MCP 客户端确认指定预览，接受后才写入。重复调用返回原回执。",
    inputSchema: identify, annotations: { ...change, destructiveHint: true, idempotentHint: true },
  }, (args, ctx) => checked(session, args.library, () => commit(args, ctx)));

  return preview;
}

export type Offer = ReturnType<typeof approvals>;

export function registerEdits(server: McpServer, session: Session, offer: Offer) {
  function saveField(source: Pin, action: "edit" | "undo", plan: ReturnType<typeof fieldChange>) {
    const { id, version: baseVersion, library } = source;
    return offer({ action, source, summary: plan.summary, effect: plan.effect,
      write: (store, operationId) => store.save({ id, baseVersion, operationId, body: plan.body },
        undefined, undefined, library).snapshot });
  }
  server.registerTool("preview_edit", {
    description: "按确切版本和行列 ID 预览一个单榜 score、cost 或普通矩阵指标值的修改。新预览替代同作品的旧编辑预览。",
    inputSchema: editInput, annotations: change,
  }, args => checked(session, args.library, () => saveField(args, "edit", fieldChange(session, args))));
  server.registerTool("preview_undo", {
    description: "从已保存编辑回执找回原值，只预览撤销该字段。后来的异字段编辑保留。", inputSchema: undoInput, annotations: change,
  }, args => checked(session, args.library, () => saveField(args, "undo", undoChange(session, args))));
  server.registerTool("preview_restore", {
    description: "预览把历史版的整份数据和样式恢复为一个新修订。不会覆盖历史。", inputSchema: restoreInput, annotations: change,
  }, args => checked(session, args.library, () => {
    const plan = restoreChange(session, args);
    return offer({ ...plan, action: "restore", source: args,
      write: (store, operationId) => store.recover(args.id, args.version, args.restoreVersion, operationId, args.library).snapshot });
  }));
}
