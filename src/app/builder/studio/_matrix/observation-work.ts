import type { CalibrationSnapshot } from "../../../../shared/charts/calibration-snapshot";
import type { QuarterSnapshot } from "../../../../shared/charts/quarter-snapshot";
import type { JsonValue } from "../../../../shared/document-json";
import { apiPrefix } from "../../../../shared/import-api";
import { intervalMatrixWorkHeader } from "../../../../shared/matrix-interval-work";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { object, validId } from "../../../../shared/work-library";
import { joinedHeaders, pinWorkDestination } from "../../work-session-headers";
import { verifyExportHead } from "../../live-export-head";
import { WorkConflict } from "../work-conflict";

export type Observation = CalibrationSnapshot | QuarterSnapshot;
type Current = () => boolean;

interface Protocol<S extends Observation> {
  name: "quarter" | "calibration";
  label: string;
  mode: "quarter-v1" | "calibration-v1";
  selection: string;
  parse: (document: string) => S;
  serialize: (snapshot: S) => string;
  assertUpdate: (before: S, after: S) => void;
  Refused: typeof WorkConflict;
  Unconfirmed: typeof WorkConflict;
}

function matches(item: Item, version: number, document: string) {
  return item.version === version && item.body.document === document;
}

/** A missing response may follow a committed write. Only a read of its own receipt can resolve it. */
export async function submitObservation<T>(
  submit: () => Promise<void>, confirm: () => Promise<T>, refused: (error: Error) => boolean,
  Unconfirmed: typeof WorkConflict,
) {
  try {
    await submit();
  } catch (error) {
    if (error instanceof Error && refused(error)) throw error;
    try {
      return await confirm();
    } catch (verification) {
      if (!(verification instanceof Unconfirmed)) throw verification;
      throw new Unconfirmed(verification.message, { cause: new AggregateError([error, verification]) });
    }
  }
  return confirm();
}

/** Each operation owns a single visit, including all reads before and after its one allowed PUT. */
export function observationWork<S extends Observation>(protocol: Protocol<S>) {
  const { label, parse, serialize, Refused, Unconfirmed } = protocol;

  function scope(library: string, id: string, current: Current | undefined) {
    const visit = pinWorkDestination(library);
    const check = () => {
      if (!validId(library) || !validId(id) || !visit() || current?.() === false) {
        throw new WorkConflict(`工作库、原${label}副本或当前操作已变化，请回原库核对。`);
      }
    };
    check();
    const headers = { ...joinedHeaders(), [intervalMatrixWorkHeader]: protocol.mode };
    const path = apiPrefix + itemsRoute + "/" + encodeURIComponent(id);

    async function read(): Promise<Item> {
      check();
      const response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
      const item: JsonValue = await response.json();
      check();
      if (!response.ok || !object(item) || item.id !== id || !object(item.body) || item.body.id !== id ||
          item.body.kind !== "matrix" || typeof item.body.document !== "string" ||
          typeof item.version !== "number" || !Number.isSafeInteger(item.version) || item.version < 1) {
        throw new WorkConflict(`无法核对${label}副本 ${id} 及版本（HTTP ${response.status}）。`);
      }
      const { document } = item.body;
      if (parse(document).origin.source.library !== library) throw new WorkConflict(label + "副本尚未核对原库归属。");
      return { id, version: item.version, body: { id, kind: "matrix", document } };
    }

    async function receipt(head: number, accepted: number, operationId: string) {
      check();
      if (!validId(operationId) || !Number.isSafeInteger(head) || !Number.isSafeInteger(accepted) ||
          accepted < 1 || head < accepted) return false;
      const response = await fetch(path + "/receipt", {
        headers: { ...headers, "X-WildBench-Operation": operationId },
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      const result: JsonValue = await response.json();
      check();
      return response.ok && object(result) && result.version === head && result.acceptedVersion === accepted;
    }

    async function submit({ body, version }: Item, operationId: string) {
      if (body.id !== id || body.kind !== "matrix" || !validId(operationId) || !Number.isSafeInteger(version) ||
          version < 0 || version >= Number.MAX_SAFE_INTEGER) throw new Refused(label + "副本提交标识无效。");
      const next = parse(body.document);
      if (next.origin.source.library !== library) throw new Refused(label + "副本必须留在已核对的原工作库。");
      const document = serialize(next);
      check();
      const response = await fetch(path, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
        cache: "no-store", signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ baseVersion: version, operationId, body: { id, kind: "matrix", document } }),
      });
      check();
      if (response.ok) return;
      const issue: JsonValue = await response.json();
      check();
      const code = object(issue) ? issue.error : null;
      if (code === protocol.name.toUpperCase() + "_MATRIX_SOURCE_CONFLICT") {
        throw new Refused(`原图、原始观测或${protocol.selection}已变化；没有写入，请重新核对。`);
      }
      if (response.status === 403 || code === "LIBRARY_CHANGED") throw new Refused(label + "副本的原工作库未加入或已切换；没有写入。");
      if (response.status === 400 || response.status === 422) throw new Refused(label + "观测未通过格式核对；没有写入。");
      throw new WorkConflict(`未收到${label}副本 ${id} v${version} 的保存回执（HTTP ${response.status}，${code}）。`);
    }

    async function confirm(base: Item, document: string, operationId: string) {
      try {
        const head = await read();
        if (!matches(head, base.version + 1, document) || !await receipt(head.version, head.version, operationId)) {
          throw new WorkConflict(label + "副本的版本、内容或操作回执不一致。");
        }
        check();
        return head;
      } catch (error) {
        check();
        throw new Unconfirmed(`未能核实本次${label}编辑，请保留输入并只读核对回执。`, { cause: error });
      }
    }
    return { check, read, receipt, submit, confirm };
  }

  function checkedEdit(base: Item, next: S, operationId: string) {
    if (base.body.id !== base.id || base.body.kind !== "matrix" || !validId(operationId) ||
        !Number.isSafeInteger(base.version) || base.version < 1 || base.version >= Number.MAX_SAFE_INTEGER) {
      throw new WorkConflict("当前" + label + "副本版本无效。");
    }
    const checked = parse(serialize(next));
    protocol.assertUpdate(parse(base.body.document), checked);
    return serialize(checked);
  }

  async function save(library: string, base: Item, next: S, operationId: string, current?: Current) {
    const owner = scope(library, base.id, current);
    const document = checkedEdit(base, next, operationId);
    const head = await owner.read();
    owner.check();
    if (matches(head, base.version + 1, document)) return owner.confirm(base, document, operationId);
    if (!matches(head, base.version, base.body.document)) {
      throw new WorkConflict("已保存版本不是本次" + label + "编辑的回执，请保留输入后核对。");
    }
    await verifyExportHead({ library, kind: "matrix", id: head.id, version: head.version });
    owner.check();
    if (document === base.body.document) return head;
    return submitObservation(
      () => owner.submit({ ...base, body: { ...base.body, document } }, operationId),
      () => owner.confirm(base, document, operationId),
      error => { owner.check(); return error instanceof Refused; },
      Unconfirmed,
    );
  }

  return {
    name: protocol.name, label, parse, serialize, assertUpdate: protocol.assertUpdate, Refused, Unconfirmed, save,
    async read(library: string, id: string, current?: Current) {
      return scope(library, id, current).read();
    },
    async receipt(library: string, id: string, head: number, accepted: number, operationId: string, current?: Current) {
      return scope(library, id, current).receipt(head, accepted, operationId);
    },
    async submit(library: string, pending: Item, operationId: string, current: Current) {
      return scope(library, pending.id, current).submit(pending, operationId);
    },
    async verify(library: string, base: Item, next: S, operationId: string, current?: Current) {
      return scope(library, base.id, current).confirm(base, checkedEdit(base, next, operationId), operationId);
    },
  };
}
