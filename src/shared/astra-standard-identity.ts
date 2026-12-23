// Display name, provider model ID, AA page slug and the short family name used by the two dated boards.
// A lookup key is not a new model identity or a promise of API support. Never canonicalize saved names.
const astraAliases = {
  "6.2": ["GPT-6.2 Astra", "GPT 6.2 Astra", "gpt-6.2-astra", "gpt-6-2-astra", "Astra 6.2"],
  "6.3": ["GPT-6.3 Astra", "GPT 6.3 Astra", "gpt-6.3-astra", "gpt-6-3-astra", "Astra 6.3"],
} as const;
type AstraGeneration = keyof typeof astraAliases;
const astraGenerationByName = new Map<string, AstraGeneration>(
  (Object.keys(astraAliases) as AstraGeneration[]).flatMap(g => astraAliases[g].map(n => [n.toLowerCase(), g] as const)));
export function standardAstraGeneration(name: string): AstraGeneration | undefined {
  return astraGenerationByName.get(name.trim().toLowerCase().replace(/\s+/g, " "));
}
export function standardAstraAliases(name: string): readonly string[] {
  const generation = standardAstraGeneration(name);
  return generation ? astraAliases[generation] : [];
}

type MemberView = { kind: "model" | "harness"; name: string; effort: string | null; provider?: string; catalogId?: string };
const knownFixed = new Set(["low","medium","high","xhigh","max"]);

const knownSetting = (gen:AstraGeneration, x:string) => knownFixed.has(x) || (gen==="6.3" && x==="persistent");

// Only exact public names or genuine selected local cards. A similarly named custom card stays independent.
function standardMember(m:MemberView) {
  if (m.kind !== "model" || (m.provider !== undefined && m.provider !== "OpenAI")) return;
  const suffix = /^(.*?)(?:\s+\(([^()]*)\)| · 档位：(.+))$/.exec(m.name.trim());
  const generation = standardAstraGeneration(suffix ? suffix[1] : m.name);
  if (!generation) return;
  const named = (suffix?.[2] ?? suffix?.[3] ?? "").trim().toLowerCase();
  if (named && !knownSetting(generation,named)) return;
  if (m.catalogId !== undefined && (!named || m.catalogId !== (generation === "6.3" ?
        "aa-20261216-gpt-6-3-astra-" + named : "OpenAI:GPT-6.2 Astra (" + named + ")"))) return;
  return {generation,named};
}

/** Short plot labels only. The authored setting is not a new catalogue card or an inherited result. */
export function standardAstraMemberBrief(m:MemberView) {
  const card=standardMember(m);
  if(!card?.named)return;
  const {generation,named}=card, changed=(m.effort?.toLowerCase()??"")!==named;
  const actual=m.effort??"未填";
  return {changed, text:changed?m.name+"〔作者登记："+actual+"〕":m.name,
    compact:changed?"卡"+named+"→设"+actual:"Astra"+generation+(named==="persistent"?"模式":"·")+named};
}

/** Exact vendor identity for configuration scope. A public wire omits identity
 * fields, so its wording is a name-only caution, not a verified source binding. */
export function restrictedMemberSetting(m:MemberView): "fixed" | "tool" | undefined {
  if(m.kind!=="model")return;
  const name=m.name.trim().toLowerCase().replace(/\s+/g," ");
  const isPublic=m.provider===undefined&&m.catalogId===undefined;
  if(["amazon ergo","amazon ergo-1.0","amazon.ergo-1.0"].includes(name)
    && (isPublic || (m.provider==="Amazon" && m.catalogId==="Amazon:Amazon Ergo")))return "fixed";
  if(["glm-5.4","glm 5.4","glm-5.4 (max)","glm 5.4 (max)"].includes(name)
    && (isPublic || (m.provider==="Z AI" && ["Z AI:GLM-5.4","Z AI:GLM-5.4 (max)"].includes(m.catalogId??""))))return "tool";
}

/** Schema 1 calls the slot "effort". Explain its value without changing a card, recipe, wire or measure.
 * A public member has no catalog ID/provider; its qualifier is explicitly only what its visible name says. */
export function participantSettingView(m: MemberView, fallback: "推理档位" | "档位") {
  const unchanged = { fieldTitle: fallback as string, caption: m.effort ? fallback + " " + m.effort : null, notice: "" };
  const scope=restrictedMemberSetting(m);
  if(scope){
    const publicNameOnly=m.provider===undefined&&m.catalogId===undefined;
    const value=m.effort;
    const context=scope==="fixed" ? "固定推理；参数不改变实际思考" : "ZCode 工具档位范围；实际服务未核";
    const title=scope==="fixed" ? "作者登记参数（固定推理）" : "作者登记运行参数（工具范围未核）";
    return {fieldTitle:title,
      caption:(value ? "作者登记参数 "+value : "运行参数未披露")+"（"+(publicNameOnly?"按名称提示，身份未核；":"")+context+"）",
      notice:scope==="fixed" ? "厂商 Bedrock 模型卡说明推理强度固定；接受的档位参数不改变实际思考。保留作者原词，不据参数推断版本、实测或端点。"
        : "厂商 ZCode 的 low/high/max 是工具范围选项；不证明所有 API 协议或本次实际服务，作者登记不自动换算。"};
  }
  const card=standardMember(m);
  if(!card)return unchanged;
  const {generation:gen,named}=card;
  const value = m.effort?.toLowerCase() ?? "";
  const fieldTitle = gen==="6.3" && value==="persistent" ? "运行模式" : fallback;
  if (named && named !== value) {
    const label = value && !knownSetting(gen,value) ? "档位/模式" : fieldTitle;
    return { fieldTitle: "本次作者登记的" + (value ? label : "档位/模式"),
      caption: (m.effort ? "作者登记" + label + " " + m.effort : "本次运行设置未披露") + "（名称标记 " + named + "）",
      notice: "所选卡名称标记为 " + named + "；" + (m.effort ? "本次另行登记 " + m.effort : "本次未填写运行设置") +
        "。不会换绑资料卡，也不引用原卡成绩。" };
  }
  return { fieldTitle, caption: m.effort ? fieldTitle + " " + m.effort : null, notice: "" };
}
