import { downloadBlob } from "../download-blob";
import { useMemo, useRef, useState } from "react";
import { useEditRevision } from "../use-edit-revision";
import { commitEdit, dismissEdit, pendingEdit } from "./asset-edit";
import { WorkConflict } from "./work-client";
import { readAsset, type Item } from "../../../shared/work-items";
import { readDocumentJson } from "../../../shared/document-json";
import { validId } from "../../../shared/work-library";
import { joinedHeaders, matrixHandoffKey } from "../work-session-headers";
import { readChartDocument, serializeChartDocument } from "../../../shared/charts/chart-document";
import { isProtectedChartWorkText, readChartWorkDocument } from "../../../shared/charts/chart-work-document";
import { canvasRememberKey } from "../saved-work-view";
import { framedNativeWorkCanvas, workCanvasPhase, workNativeCanvasOwner } from "./work-native-chart-canvas-owner";
import { exportMatrixCsv, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-store";
import { defaultMatrixPresentation } from "../../../shared/matrix-presentation";
import { matrixPublication } from "./_matrix/matrix-publication";
import { downloadJson } from "../download-json";
import styles from "./work-hub.module.css";
import { MatrixFields } from "./work-matrix-fields";
import { ChartFields, useWorkChartPng } from "./work-chart-fields";

function openItem({ body }: Item) {
  switch (body.kind) {
    case "asset": return { kind: body.kind, data: readAsset(body.document) };
    case "matrix": return { kind: body.kind, data: readMatrixFile(body.document) };
    case "chart": return { kind: body.kind, data: readChartDocument(body.document) };
  }
}

type Draft = ReturnType<typeof openItem>;
function title(draft: Draft) {
  return draft.kind === "asset" ? draft.data.alias || draft.data.name : draft.data.spec.title;
}

export function workTitle(item: Item) {
  if (item.body.kind === "chart" && isProtectedChartWorkText(item.body.document)) {
    return readChartWorkDocument(item.body.document).visual.spec.title;
  }
  return title(openItem(item));
}

function serialize(draft: Draft) {
  if (draft.kind === "matrix") return serializeMatrixFile(draft.data);
  if (draft.kind === "chart") return serializeChartDocument(draft.data);
  return JSON.stringify(draft.data);
}

function publish(draft: MatrixDraft, filename: string) {
  const { previewSpec, publishedRows, visibleIndices } = matrixPublication(draft, defaultMatrixPresentation("weighted-bar"));
  const csv = exportMatrixCsv(previewSpec, draft.weights, publishedRows,{draft,visibleIndices});
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), publishedRows.some(r=>r.row.participant) ? "参评配置-本地交换.csv" : filename);
}

type WorkEditorProps = {
  figureLibrary: string;
  canvasDirectoryConfirmed?: boolean;
  canvasBinding?:()=>boolean;
  assetLibrary: string;
  acceptEdit: (saved: Item) => string;
  run: (action: () => Promise<string>) => Promise<void>;
  locked?: boolean; pendingCopy?: boolean;
  item: Item; busy: boolean; dirty: boolean; change: (value: boolean) => void; save: (text: string) => void; copy: (text: string) => void;
};

function nativeRawWork(item: Item) {
  if (item.body.kind !== "matrix") return undefined;
  const raw = readDocumentJson(item.body.document);
  if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.spec &&
      typeof raw.spec === "object" && !Array.isArray(raw.spec) &&
      (raw.spec.kind === "baseline" || raw.spec.kind === "cumulative")) {
    return readMatrixFile(item.body.document);
  }
}

function NativeMatrixWork({ props, data }: { props: WorkEditorProps; data: MatrixDraft }) {
  const { item, busy, dirty, locked, pendingCopy, figureLibrary, run } = props;
  const { spec } = data;
  const baseline = spec.kind === "baseline";
  const kind = baseline ? "参考线原值表" : "经验累计分布原值表";
  const lockedActions = busy || dirty || locked || pendingCopy;
  function studio() {
    void run(async () => {
      if (lockedActions || !validId(item.id) || !validId(figureLibrary) ||
          joinedHeaders()["X-WildBench-Library"] !== figureLibrary) throw new WorkConflict("请回原工作库核对后，再到 Studio 打开。");
      sessionStorage.setItem(matrixHandoffKey, JSON.stringify([figureLibrary, item.id]));
      // Reload the work session to consume the same-tab ticket for this exact work.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/builder/studio?open=" + encodeURIComponent(item.id));
      return "正在打开 Studio 的原值表。";
    });
  }
  return <section aria-label={kind}>
    <p>{kind} · {spec.title} · v{item.version}。这份作品不生成综合发布快照，编辑请到 Studio。</p>
    {baseline && spec.reference && <p>作者参考线：{spec.reference.label} · {spec.reference.value}{spec.measures[0].unit && " " + spec.measures[0].unit}</p>}
    <p>{baseline ? "CSV 只含原始观测，不带作者参考线；完整作品 JSON 保留参考线。"
      : "CSV 只含原始观测，不带累计比例；完整作品 JSON 保留累计分布定义。"}</p>
    {!lockedActions && <div className={styles.inline}>
      <button type="button" id="work-native-studio" onClick={studio}>在 Studio 打开这份原值表</button>
      <button type="button" id="work-native-export-csv" onClick={() => publish(data, item.id + "-raw.csv")}>下载原值 CSV</button>
      <button type="button" id="work-document" onClick={() => downloadJson(item.body.document, item.id + "-matrix.json")}>导出完整作品 JSON</button>
    </div>}
  </section>;
}

export function WorkEditor(props: WorkEditorProps) {
  const { item, busy, dirty, locked, pendingCopy } = props;
  if (item.body.kind === "chart" && isProtectedChartWorkText(item.body.document)) {
    return <section aria-label="受保护箱线图">
      <p>受保护箱线图 · {workTitle(item)} · v{item.version}。编辑五数和标题请在图表库打开。</p>
      {!busy && !dirty && !locked && !pendingCopy &&
        <a id="work-protected-box-gallery" href={"/builder/charts?open=" + encodeURIComponent(item.id)}>在图表库打开此图</a>}
    </section>;
  }
  const native = nativeRawWork(item);
  return native ? <NativeMatrixWork props={props} data={native} /> : <OrdinaryWorkEditor {...props} />;
}

function OrdinaryWorkEditor({ item, busy, dirty, change, save, copy, run, locked, pendingCopy, assetLibrary, figureLibrary, canvasDirectoryConfirmed=false, canvasBinding, acceptEdit }: WorkEditorProps) {
  const [draft, setDraft] = useState(() => openItem(item));
  const entryCsv=useMemo(()=>draft.kind==="matrix" && draft.data.spec.rows.some(r=>r.participant) &&
    matrixPublication(draft.data,defaultMatrixPresentation("weighted-bar")).publishedRows.some(r=>r.row.participant),[draft]);
  const [edit, setEdit] = useState(() => pendingEdit(assetLibrary, item.id));
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const { isCurrent, advance } = useEditRevision();
  const png = useWorkChartPng(figureLibrary, item, isCurrent);
  const [undo, setUndo] = useState<Draft[]>([]);
  const [invalid, setInvalid] = useState<string[]>([]);
  const [reset, setReset] = useState(0);
  const nativeCanvas = draft.kind==="chart" && item.body.kind==="chart" && framedNativeWorkCanvas(draft.data.spec,draft.data.appearance.figureStyle?.frame);
  const boundCanvasLibrary = joinedHeaders()["X-WildBench-Library"];
  const {blocked:canvasBlocked,pending:canvasPending} = workCanvasPhase(nativeCanvas,busy,dirty,!!locked,!!pendingCopy,invalid.length!==0);
  const canvasOwner = useMemo(()=>{
    if(!canvasBinding)return;
    const owner = workNativeCanvasOwner(figureLibrary,boundCanvasLibrary,canvasDirectoryConfirmed,item.id,item.body.id,
      item.version,nativeCanvas,canvasBlocked,canvasBinding);
    return owner && { ...owner, stillCurrent: () => canvasBinding() && isCurrent() };
  },[figureLibrary,boundCanvasLibrary,canvasDirectoryConfirmed,item.id,item.body.id,item.version,nativeCanvas,canvasBlocked,canvasBinding,isCurrent]);
  function mark(id: string, bad: boolean) {
    if (bad) change(true);
    setInvalid(ids => bad ? ids.includes(id) ? ids : [...ids, id] : ids.filter(key => key !== id));
  }
  function resetInvalid() {
    if (!invalid.length) return;
    setInvalid([]);
    // Remount even for an originally missing cell: React sees "" before and after undo.
    setReset(n => n + 1);
  }
  function withDraft(action: (text: string) => void) {
    if (invalid.length) {
      document.getElementById(invalid[0])?.focus();
      return;
    }
    action(serialize(draft));
  }
  // Never let an old response retire a later input, including a replacement
  // in the same editor. Rechecks must also match a local draft if present.
  function editorGuard() {
    return () => {
      if (!fieldset.current?.isConnected || !isCurrent()) {
        throw new WorkConflict("素材编辑已变化，请保留当前输入并重新核对。");
      }
    };
  }
  function submitAsset(text: string | undefined, readOnly: boolean) {
    if (busy || locked || pendingCopy) return;
    const verify = editorGuard();
    void run(async () => {
      try {
        const saved = await commitEdit(assetLibrary, edit.intent, item, text, verify, readOnly);
        verify();
        const message = acceptEdit(saved);
        return readOnly ? "已核实素材 " + saved.id + " · v" + saved.version + "。" : message;
      } finally { setEdit(pendingEdit(assetLibrary, item.id)); }
    });
  }
  function submit() {
    withDraft(text => assetLibrary ? submitAsset(text, false) : save(text));
  }
  function update(next: Draft) {
    advance();
    setUndo(previous => [...previous, draft]);
    change(true);
    setDraft(next);
  }
  function rename(value: string) {
    if (draft.kind === "asset") update({ ...draft, data: { ...draft.data, alias: value } });
    else if (draft.kind === "matrix") update({ ...draft, data: { ...draft.data, spec: { ...draft.data.spec, title: value } } });
    else update({ ...draft, data: { ...draft.data, spec: { ...draft.data.spec, title: value } } });
  }
  const fields = <>
    {edit.issue && <p role="alert">{edit.issue}</p>}
    {edit.intent ? <div role="status" key={edit.intent.operationId} id="work-edit-status">
      素材保存待核对 · {edit.intent.id} · 原 v{edit.intent.version}
      <p>{dirty ? "请先核对；若未写入，用原输入重试保存。更改过的待稿可下载或另存。" :
        "核对只读取原库，不自动提交。"}</p>
      <div className={styles.inline}>
        <button type="button" id="work-edit-recheck" disabled={pendingCopy}
          onClick={() => submitAsset(dirty ? serialize(draft) : undefined, true)}>只读核对保存</button>
        <button type="button" id="work-edit-dismiss" disabled={pendingCopy} onClick={() => {
          const prior = edit.intent;
          if (!prior || !window.confirm("仅放弃这条本机保存记录，不撤销工作库修改，也不清空当前输入。继续？")) return;
          const verify = editorGuard();
          void run(async () => {
            try { await dismissEdit(assetLibrary, prior, verify); }
            finally { setEdit(pendingEdit(assetLibrary, item.id)); }
            return "已放弃本机保存记录。请核对原库版本。";
          });
        }}>放弃本机保存记录</button>
      </div>
    </div> : <p>{dirty ? (assetLibrary ? "当前输入待确认" : "试做中 · 尚未写入") : "已保存 · v" + item.version}</p>}
    <label>{draft.kind === "asset" ? draft.data.name + " · 素材别名" : "标题"}
      <input id="work-title" value={draft.kind === "asset" ? draft.data.alias : draft.data.spec.title}
        onChange={e => rename(e.target.value)} />
    </label>
    {draft.kind === "matrix" && <MatrixFields key={reset} data={draft.data} invalid={invalid} mark={mark} update={data => update({ kind: "matrix", data })} />}
    {draft.kind === "chart" && <ChartFields card={png.card} data={draft.data} owner={canvasOwner} ownerPending={canvasPending} remember={canvasRememberKey("work-chart", figureLibrary, item.id)} update={data => update({ kind: "chart", data })} />}
    {draft.kind === "asset" && <div className={styles.inline}>
      {draft.data.modelLibrary && <button type="button" onClick={() =>
        downloadJson(draft.data.modelLibrary!, "custom-models.json")}>下载自建卡、模型配色与说明</button>}
      {draft.data.logo && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img width="42" height="42" src={draft.data.logo} alt={draft.data.name} />
      )}
      <label>替换图标
        <input type="file" id="work-icon" accept="image/png,image/jpeg,image/webp" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void run(async () => {
            if (file.size > 20 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
              throw new TypeError("请选择不超过 20 MiB 的 PNG、JPEG 或 WebP 文件。");
            }
            const logo = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(file);
            });
            const image = new Image();
            image.src = logo;
            try { await image.decode(); }
            catch { throw new TypeError("无法读取图标，原素材未更改。"); }
            update({ ...draft, data: { ...draft.data, logo } });
            return "图标已载入，保存后只修改当前素材。";
          });
        }} />
      </label>
      <input id="work-color" type="color" aria-label="素材颜色" value={draft.data.color}
        onChange={e => update({ ...draft, data: { ...draft.data, color: e.target.value } })} />
      <span>{draft.data.color}</span>
    </div>}
  </>;
  return <fieldset ref={fieldset} disabled={busy} className={styles.fields} onKeyDown={event => {
    if (event.key !== "Enter" || (!event.ctrlKey && !event.metaKey) ||
        event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (!event.repeat && !busy && !locked && dirty) submit();
  }}>
    {locked && !dirty ? <fieldset disabled className={styles.fields}>{fields}</fieldset> : fields}
    <div className={styles.inline}>
      <button type="button" id="work-save" title="输入时按 Ctrl / ⌘ + Enter 保存" disabled={!dirty || locked} onClick={submit}>保存修改</button>
      {dirty && <>
        <button type="button" id="work-undo" disabled={!undo.length && !invalid.length} onClick={() => {
          if (invalid.length) {
            resetInvalid();
            change(undo.length > 0);
            return;
          }
          advance();
          setDraft(undo[undo.length - 1]);
          setUndo(undo.slice(0, -1));
          change(undo.length > 1);
        }}>{invalid.length ? "撤销无效输入" : "撤销操作"}</button>
        <button type="button" id="work-copy-draft" disabled={pendingCopy} onClick={() => withDraft(copy)}>另存副本</button>
        <button type="button" id="work-draft" onClick={() => withDraft(text => downloadJson(text, "unsaved-" + item.id + ".json"))}>下载未保存稿</button>
        <button type="button" id="work-discard" onClick={() => { advance(); resetInvalid(); setDraft(openItem(item)); setUndo([]); change(false); }}>放弃本次输入</button>
      </>}
      {!dirty && <>
        <button type="button" id="work-export" onClick={() => downloadJson(JSON.stringify(item, null, 2), item.id + ".json")}>导出此版快照</button>
        <button type="button" id="work-document" onClick={() => downloadJson(item.body.document, draft.kind + ".json")}>导出完整作品</button>
        {draft.kind === "chart" && <button type="button" id="work-png" onClick={() => run(() => png.download(draft.data))}>导出 PNG</button>}
        {draft.kind === "matrix" && (draft.data.fixedSideOrigin || draft.data.gainOrigin || draft.data.spec.rows.some(row=>row.participant) && !entryCsv ? <small>当前组合来源或参评声明请导出完整作品 JSON；普通 CSV 无法无损保留。</small> : <button type="button" id="work-publish" onClick={() => {
          if (!entryCsv) { publish(draft.data, "weighted-publication.csv"); return; }
          void run(async () => { publish(draft.data, "weighted-publication.csv"); return "已发起参评 CSV 下载（含配置和行标识）。"; });
        }}>{entryCsv?"下载参评 CSV（含配置和行标识）":"发布综合排名 CSV"}</button>)}
      </>}
    </div>
  </fieldset>;
}
