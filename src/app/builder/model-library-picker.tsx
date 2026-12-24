"use client";

import dynamic from "next/dynamic";
import { type FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";

import { selectedParticipantMember, type PickOrigin } from "./_catalog/participant-member";
import type { BenchmarkMember } from "../../shared/benchmark-participant";
import { useUnsavedWarning } from "./use-unsaved-warning";
import { changedCatalogField, useCatalogEditGuard, useDescriptionGuard } from "./_catalog/catalog-edit-guard";
import { ModelAttributionMark } from "./model-attribution-mark";
import { catalogDisplayName } from "../../shared/catalog/catalog-display-name";
import { closeDialogFromSearch } from "./dialog-search";
import type { ModelPreset } from "../../shared/catalog/model-preset-entries";
import { parseRankingInput, type PresetTarget } from "./_leaderboards/ranking-input";
import styles from "./model-library.module.css";
import motion from "./motion.module.css";
import { retainDialogEntrance } from "./dialog-entry-motion";

const ModelLibraryBrowser = dynamic(() => import("./model-library-browser").then(module => module.ModelLibraryBrowser), {
  loading: () => <p role="status">正在加载模型库…</p>,
});

type ModelLibraryPickerProps = { onClose: () => void } & (
  | { mode: "ranking"; target: PresetTarget; onAdd: (model: ModelPreset, score: number, target: PresetTarget) => Promise<void> }
  | { mode: "participant"; onChoose:(member:BenchmarkMember)=>void }
  | { mode: "matrix"; onAdd: (model: ModelPreset) => void }
);

export function ModelLibraryPicker(props: ModelLibraryPickerProps) {
  const descriptionGuard = useDescriptionGuard();
  const { formRef: scoreForm, leave: leaveScore, confirmation: scoreConfirmation } = useCatalogEditGuard("studio-model-library-score-discard", "分数尚未加入榜单，确定放弃本次输入吗？");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  useUnsavedWarning(dirty || pending);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<ModelPreset | null>(null);
  const [scoreError, setScoreError] = useState("");

  useLayoutEffect(() => {
    const field = scoreForm.current?.elements.namedItem("score");
    if (scoreError && !pending && field instanceof HTMLInputElement) field.focus();
  }, [pending, scoreError, scoreForm]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const releaseEntrance = retainDialogEntrance(dialog);
    dialog.showModal();
    return () => {
      releaseEntrance();
      dialog.close();
    };
  }, []);

  function closePicker() {
    dialogRef.current?.close();
    props.onClose();
  }

  function requestClose() {
    if (selected) leaveScore(closePicker);
    else descriptionGuard.leave(closePicker);
  }

  function select(model: ModelPreset, origin?:PickOrigin) {
    if (props.mode==="participant") {
      try { props.onChoose(selectedParticipantMember(model,origin)); closePicker(); }
      catch(e){ setScoreError(e instanceof Error?e.message:"此卡不能作为参评成员。"); }
      return;
    }
    if (props.mode === "matrix") {
      props.onAdd(model);
      closePicker();
      return;
    }
    setScoreError("");
    setSelected(model);
  }

  async function addRankedModel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (props.mode !== "ranking" || selected === null || pending) return;
    const field = event.currentTarget.elements.namedItem("score");
    if (!(field instanceof HTMLInputElement) || !field.reportValidity()) return;
    const parsed = parseRankingInput("score", field.value, undefined);
    if ("error" in parsed || parsed.value === null) {
      setScoreError("error" in parsed ? parsed.error : "请填写有效分数。");
      field.focus();
      return;
    }
    setScoreError("");
    setPending(true);
    try {
      await props.onAdd(selected, parsed.value, props.target);
      closePicker();
    } catch (issue) {
      setScoreError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setPending(false);
    }
  }

  return <dialog ref={dialogRef} id="studio-model-library-dialog" aria-labelledby="studio-model-library-title"
    className={`${styles.dialog} ${motion.dialogEnter}`} onKeyDown={event => closeDialogFromSearch(event, requestClose)}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); requestClose(); }}>
    <header className={styles.header}>
      <h2 id="studio-model-library-title">模型卡预设库</h2>
      <button type="button" id="studio-model-library-close" disabled={pending} className={styles.close} aria-label="关闭模型库" onClick={requestClose}><X size={20} /></button>
    </header>
    <div className={styles.pickerBrowser} hidden={selected !== null}>
      {props.mode==="participant" && <p>从实体模型或 Harness 库选择成员；有档位的卡请选择具体版本。不会导入这张卡的分数。</p>}
      {props.mode==="participant" && scoreError && <p role="alert">{scoreError}</p>}
      <ModelLibraryBrowser onSelect={select} pickerGuard={descriptionGuard} participantOnly={props.mode==="participant"} />
    </div>
    {selected && props.mode === "ranking" && <form ref={scoreForm} aria-busy={pending}
      onInput={event => setDirty(Boolean(changedCatalogField(event.currentTarget)))} className={`${styles.scoreForm} ${motion.detailReveal}`} onSubmit={addRankedModel}>
      <p className={styles.selection}><ModelAttributionMark model={selected} size={20} /> {catalogDisplayName(selected)}</p>
      <label htmlFor="studio-model-library-score" style={{ overflowWrap: "anywhere" }}>「{props.target.title}」 · 分数 · {props.target.metric}</label>
      <input id="studio-model-library-score" name="score" aria-describedby={scoreError ? "studio-model-library-score-error" : undefined} type="number" step="any" min={-1e9} max={1e9} required autoFocus disabled={pending}
        onChange={() => setScoreError("")} />
      {scoreError && <p id="studio-model-library-score-error" className={styles.error} role="alert">{scoreError}</p>}
      <div className={styles.controls}>
        <button type="button" id="studio-model-library-score-back" disabled={pending}
          onClick={() => leaveScore(() => { setDirty(false); setSelected(null); })}>返回模型库</button>
        <button type="submit" id="studio-model-library-submit" disabled={pending}><Plus size={15} /> 添加到数据表</button>
      </div>
    </form>}
    {scoreConfirmation}
  </dialog>;
}
