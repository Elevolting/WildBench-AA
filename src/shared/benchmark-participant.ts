/** An explicitly authored entrant, not a measurement, PK selection, or model-card alias.
 * Library IDs and execution settings are frozen by value; opening a file performs no catalog lookup. */
export type ParticipantMode = "solo" | "sequence" | "router" | "parallel";
export interface BenchmarkMember {
  kind: "model" | "harness";
  catalogId: string;
  name: string;
  provider: string;
  role: string;
  version: string | null;
  endpoint: string | null;
  effort: string | null;
  serviceTier: string | null;
  configuration: string | null;
}
export interface BenchmarkParticipant {
  schema: 1;
  id: string;
  displayName: string;
  mode: ParticipantMode;
  members: BenchmarkMember[];
}

const settings = ["version", "endpoint", "effort", "serviceTier", "configuration"] as const;
const participantFields = ["schema", "id", "displayName", "mode", "members"];
const memberFields = ["kind", "catalogId", "name", "provider", "role", ...settings];

function exactRecord(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) {
    throw new TypeError(path + " 须仅含该版本规定的字段；未披露的运行设置请明确填 null。");
  }
  return value as Record<string, unknown>;
}

function literal(value: unknown, path: string, max: number): string {
  if (typeof value !== "string" || !value || value.trim() !== value || value.length > max || /\p{Cc}/u.test(value)) {
    throw new TypeError(path + " 应为不含控制符及首尾空白的 1–" + max + " 字文本。");
  }
  return value;
}
function member(value: unknown, path: string): BenchmarkMember {
  const r = exactRecord(value, path, memberFields);
  if (r.kind !== "model" && r.kind !== "harness") throw new TypeError(path + ".kind 须为 model 或 harness。");
  const setting = (key: typeof settings[number], max: number) =>
    r[key] === null ? null : literal(r[key], path + "." + key, max);
  return {
    kind:r.kind, catalogId:literal(r.catalogId,path+".catalogId",512), name:literal(r.name,path+".name",160),
    provider:literal(r.provider,path+".provider",120), role:literal(r.role,path+".role",64),
    version:setting("version",160), endpoint:setting("endpoint",240), effort:setting("effort",80),
    serviceTier:setting("serviceTier",80), configuration:setting("configuration",512),
  };
}

export function readBenchmarkParticipant(value: unknown, path = "participant"): BenchmarkParticipant {
  const r = exactRecord(value, path, participantFields);
  if (r.schema !== 1) throw new TypeError(path + " 的参评配置版本不支持。");
  const id = literal(r.id, path + ".id", 120);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(id)) throw new TypeError(path + ".id 须为独立稳定标识。");
  const displayName = literal(r.displayName, path + ".displayName", 160);
  if (r.mode !== "solo" && r.mode !== "sequence" && r.mode !== "router" && r.mode !== "parallel") {
    throw new TypeError(path + ".mode 不支持。");
  }
  if (!Array.isArray(r.members) || r.members.length !== (r.mode === "solo" ? 1 : 2)) {
    throw new RangeError(path + " 的单项须有一名成员，协作配置须有两名成员。");
  }
  const members = Array.from(r.members, (v,i) => member(v,path+".members["+i+"]"));
  if (members.length === 2 && members.every(m => m.kind === "harness")) {
    throw new TypeError(path + " 的协作配置至少须包含一名模型成员。");
  }
  return {schema:1, id, displayName, mode:r.mode, members};
}

export function benchmarkParticipantKind(p: BenchmarkParticipant): "model" | "harness" | "harness-model" | "model-model" {
  if (p.mode === "solo") return p.members[0].kind;
  return p.members.some(m => m.kind === "harness") ? "harness-model" : "model-model";
}

/** Structural equality, not an object ID or a displayed label. Never split or concatenate user text. */
export function benchmarkParticipantKey(p: BenchmarkParticipant): string {
  return JSON.stringify([p.schema, p.mode, p.members.map(m => [
    m.kind, m.catalogId, m.role, m.version, m.endpoint, m.effort, m.serviceTier, m.configuration,
  ])]);
}

/** A score belongs to the specifically chosen object as well as its frozen recipe. */
export function sameBenchmarkParticipant(a?: BenchmarkParticipant, b?: BenchmarkParticipant): boolean {
  return a === undefined || b === undefined ? a === b : a.id === b.id && benchmarkParticipantKey(a) === benchmarkParticipantKey(b);
}

/** A repeated observation can use the same entrant, but one entrant ID cannot denote two recipes on one board. */
export function readParticipantField(value: unknown, path: string, seen: Map<string,string>): {participant?: BenchmarkParticipant} {
  if (value === undefined) return {};
  const participant = readBenchmarkParticipant(value, path);
  const key = benchmarkParticipantKey(participant), previous = seen.get(participant.id);
  if (previous !== undefined && previous !== key) throw new TypeError(path + " 的稳定标识被分配给两套不同参评配置。");
  seen.set(participant.id,key);
  return {participant};
}
