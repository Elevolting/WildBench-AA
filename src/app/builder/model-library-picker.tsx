"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Plus, Search, Trash2, X } from "lucide-react";

import { ProviderMark } from "./chart-tooltip";
import { useCustomProviders } from "./custom-logos";
import { addCustomModel, deleteCustomModel, loadCustomModels } from "./custom-models";
import { MODEL_CATEGORIES } from "./model-preset-catalog";
import type { ModelPreset } from "./model-preset-entries";
import { PROVIDER_CATALOG } from "./provider-catalog";
import styles from "./model-library.module.css";

type ModelLibraryPickerProps = { onClose: () => void } & (
  | { mode: "ranking"; onAdd: (model: ModelPreset, score: number) => void }
  | { mode: "matrix"; onAdd: (model: ModelPreset) => void }
);

export function ModelLibraryPicker(props: ModelLibraryPickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [selected, setSelected] = useState<ModelPreset | null>(null);
  const [editing, setEditing] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customProvider, setCustomProvider] = useState("");
  const [customState, setCustomState] = useState<{ models: ModelPreset[]; error: string }>(() => {
    try {
      return { models: loadCustomModels(), error: "" };
    } catch (issue) {
      return { models: [], error: issue instanceof Error ? issue.message : String(issue) };
    }
  });
  const providerOverrides = useCustomProviders();
  const providerNames = [...new Set([...PROVIDER_CATALOG.map(({ name }) => name), ...Object.keys(providerOverrides)])];
  const categories = [{ id: "custom", label: "我的模型", models: customState.models }, ...MODEL_CATEGORIES];
  const normalizedQuery = query.trim().toLowerCase();
  const sections = categories
    .filter(({ id }) => category === "all" || id === category)
    .map((section) => ({
      ...section,
      models: section.models.filter(({ name, provider, keywords }) =>
        `${name} ${provider} ${keywords ?? ""}`.toLowerCase().includes(normalizedQuery)),
    }))
    .filter(({ models }) => models.length > 0);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);

  function select(model: ModelPreset) {
    if (props.mode === "matrix") {
      props.onAdd(model);
      props.onClose();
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
    props.onClose();
  }

  function saveModel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const models = addCustomModel({ name: customName, provider: customProvider });
      setCustomState({ models, error: "" });
      setCustomName("");
      setCustomProvider("");
      setQuery("");
      setCategory("custom");
      setEditing(false);
    } catch (issue) {
      setCustomState((current) => ({ ...current, error: issue instanceof Error ? issue.message : String(issue) }));
    }
  }

  function removeModel(modelId: string) {
    try {
      setCustomState({ models: deleteCustomModel(modelId), error: "" });
    } catch (issue) {
      setCustomState((current) => ({ ...current, error: issue instanceof Error ? issue.message : String(issue) }));
    }
  }

  return (
    <dialog
      ref={dialogRef}
      id="studio-model-library-dialog"
      aria-labelledby="studio-model-library-title"
      className={styles.dialog}
      onCancel={(event) => { event.preventDefault(); props.onClose(); }}
    >
      <header className={styles.header}>
        <h2 id="studio-model-library-title">模型库</h2>
        <button type="button" id="studio-model-library-close" className={styles.close} aria-label="关闭模型库" onClick={props.onClose}>
          <X size={20} />
        </button>
      </header>
      {selected ? (
        <form className={styles.scoreForm} onSubmit={addRankedModel}>
          <p className={styles.selection}><ProviderMark provider={selected.provider} size={20} /> {selected.name}</p>
          <label htmlFor="studio-model-library-score">分数</label>
          <input id="studio-model-library-score" name="score" type="number" step="any" min={-1e9} max={1e9} required autoFocus />
          <div className={styles.controls}>
            <button type="button" onClick={() => setSelected(null)}>返回模型库</button>
            <button type="submit" id="studio-model-library-submit"><Plus size={15} /> 添加到数据表</button>
          </div>
        </form>
      ) : (
        <>
          <div className={styles.filters}>
            <label className={styles.search}>
              <Search size={17} aria-hidden="true" />
              <input id="studio-model-library-search" aria-label="搜索模型名称或厂商" type="search" value={query}
                placeholder="搜索模型名称或厂商" onChange={(event) => setQuery(event.target.value)} autoFocus />
            </label>
            <select id="studio-model-library-category" aria-label="模型类别" value={category}
              onChange={(event) => setCategory(event.target.value)}>
              <option value="all">全部类别</option>
              {categories.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
            <button type="button" id="studio-model-library-custom-toggle" className={styles.customToggle}
              aria-expanded={editing} aria-controls={editing ? "studio-model-library-custom-form" : undefined}
              onClick={() => setEditing(!editing)}>
              <Plus size={15} aria-hidden="true" /> 新建模型
            </button>
          </div>
          <div className={styles.results}>
            {customState.error && <p className={styles.error} role="alert">{customState.error}</p>}
            {editing && (
              <form id="studio-model-library-custom-form" className={styles.customForm} onSubmit={saveModel}>
                <label htmlFor="studio-model-library-custom-name">模型名称</label>
                <input id="studio-model-library-custom-name" required maxLength={120} value={customName}
                  onChange={(event) => setCustomName(event.target.value)} />
                <label htmlFor="studio-model-library-custom-provider">厂商 / 图标</label>
                <input id="studio-model-library-custom-provider" required maxLength={60} value={customProvider}
                  list="studio-model-library-custom-providers" onChange={(event) => setCustomProvider(event.target.value)} />
                <datalist id="studio-model-library-custom-providers">
                  {providerNames.map((provider) => <option key={provider} value={provider} />)}
                </datalist>
                <div className={styles.controls}>
                  <button type="submit" id="studio-model-library-custom-save">保存到我的模型</button>
                </div>
              </form>
            )}
            {sections.length === 0 && (
              <p className={styles.empty} role="status">
                {category === "custom" && !normalizedQuery ? "还没有自建模型。" : "没有匹配的模型。"}
              </p>
            )}
            {sections.map(({ id, label, models }) => (
              <section key={id} className={styles.section}>
                <h3>{label}</h3>
                <ul>
                  {models.map((model) => (
                    <li key={model.id} className={styles.modelItem}>
                      <button
                        type="button"
                        className={styles.model}
                        data-testid={`studio-model-preset-${model.id}`}
                        onClick={() => select(model)}
                      >
                        <ProviderMark provider={model.provider} size={23} />
                        <span><strong>{model.name}</strong><small>{model.provider}{model.note && ` · ${model.note}`}</small></span>
                        <Plus size={16} aria-hidden="true" />
                      </button>
                      {id === "custom" && (
                        <button type="button" className={styles.remove} data-testid={`studio-model-delete-${model.id}`}
                          aria-label={`删除 ${model.name}`} title={`删除 ${model.name}`} onClick={() => removeModel(model.id)}>
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </dialog>
  );
}
