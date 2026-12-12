"use client";

import dynamic from "next/dynamic";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";

import { ModelAttributionMark } from "./model-attribution-mark";
import { catalogDisplayName } from "./catalog-display-name";
import { closeDialogFromSearch } from "./dialog-search";
import type { ModelPreset } from "./model-preset-entries";
import styles from "./model-library.module.css";
import motion from "./motion.module.css";

const ModelLibraryBrowser = dynamic(() => import("./model-library-browser").then(module => module.ModelLibraryBrowser), {
  loading: () => <p role="status">正在加载模型库…</p>,
});

type ModelLibraryPickerProps = { onClose: () => void } & (
  | { mode: "ranking"; onAdd: (model: ModelPreset, score: number) => void }
  | { mode: "matrix"; onAdd: (model: ModelPreset) => void }
);

export function ModelLibraryPicker(props: ModelLibraryPickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<ModelPreset | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);

  function closePicker() {
    dialogRef.current?.close();
    props.onClose();
  }

  function select(model: ModelPreset) {
    if (props.mode === "matrix") {
      props.onAdd(model);
      closePicker();
      return;
    }
    setSelected(model);
  }

  function addRankedModel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (props.mode !== "ranking" || selected === null) return;
    const field = event.currentTarget.elements.namedItem("score");
    if (!(field instanceof HTMLInputElement) || !field.checkValidity() || !Number.isFinite(field.valueAsNumber)) return;
    props.onAdd(selected, field.valueAsNumber);
    closePicker();
  }

  return <dialog ref={dialogRef} id="studio-model-library-dialog" aria-labelledby="studio-model-library-title"
    className={`${styles.dialog} ${motion.dialogEnter}`} onKeyDown={event => closeDialogFromSearch(event, closePicker)}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); closePicker(); }}>
    <header className={styles.header}>
      <h2 id="studio-model-library-title">模型卡预设库</h2>
      <button type="button" id="studio-model-library-close" className={styles.close} aria-label="关闭模型库" onClick={closePicker}><X size={20} /></button>
    </header>
    <div className={styles.pickerBrowser} hidden={selected !== null}>
      <ModelLibraryBrowser onSelect={select} />
    </div>
    {selected && <form className={`${styles.scoreForm} ${motion.detailReveal}`} onSubmit={addRankedModel}>
      <p className={styles.selection}><ModelAttributionMark model={selected} size={20} /> {catalogDisplayName(selected)}</p>
      <label htmlFor="studio-model-library-score">分数</label>
      <input id="studio-model-library-score" name="score" type="number" step="any" min={-1e9} max={1e9} required autoFocus />
      <div className={styles.controls}>
        <button type="button" onClick={() => setSelected(null)}>返回模型库</button>
        <button type="submit" id="studio-model-library-submit"><Plus size={15} /> 添加到数据表</button>
      </div>
    </form>}
  </dialog>;
}
