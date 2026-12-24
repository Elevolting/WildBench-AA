"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Search, Sparkles, X } from "lucide-react";

import {
  LEADERBOARD_PRESETS,
  PRESET_CATEGORIES,
  type LeaderboardPreset,
  type PresetCategory,
} from "../../shared/catalog/leaderboard-presets";
import styles from "./builder.module.css";
import presetStyles from "./preset-gallery.module.css";
import fieldStyles from "./editor-fields.module.css";
import motion from "./motion.module.css";
import { retainDialogEntrance } from "./dialog-entry-motion";

const groups = PRESET_CATEGORIES.filter((item) => item.id !== "all").map((item) => ({
  ...item,
  presets: LEADERBOARD_PRESETS.filter((preset) => preset.category === item.id),
}));

export function PresetGallery({
  onSelectPreset,
  onCreateBlank,
  onClose,
}: {
  onSelectPreset: (preset: LeaderboardPreset) => void;
  onCreateBlank: () => void;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<"all" | PresetCategory>("all");
  const [query, setQuery] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const keyword = query.trim().toLowerCase();

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    const releaseEntrance = retainDialogEntrance(modal);
    modal.showModal();
    return () => {
      releaseEntrance();
      modal.close();
    };
  }, []);

  useEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [category, keyword]);

  const visible = groups
    .filter((group) => category === "all" || category === group.id)
    .map((group) => ({
      ...group,
      presets: group.presets.filter((preset) => [preset.dataset.title, preset.badge, preset.summary, preset.dataset.metric]
        .some((text) => text.toLowerCase().includes(keyword))),
    }))
    .filter((group) => group.presets.length);

  function dismiss() {
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog ref={dialog} id="preset-gallery" className={`${presetStyles.presetDialog} ${motion.dialogEnter}`} aria-labelledby="preset-gallery-title"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        dismiss();
      }}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}>
      <div className={`${presetStyles.presetModal} ${presetStyles.presetGallery}`}>
        <div className={fieldStyles.editorHead}>
          <div>
            <h2 id="preset-gallery-title">榜单预设</h2>
          </div>
          <button id="preset-close" type="button" className={styles.iconBtn} onClick={dismiss} aria-label="关闭预设库">
            <X size={16} /> 关闭
          </button>
        </div>

        <div className={presetStyles.presetBar}>
          <div className={presetStyles.presetTabs} role="group" aria-label="预设分类">
            {PRESET_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`preset-cat-${item.id}`}
                aria-pressed={category === item.id}
                className={`${styles.tabBtn} ${motion.interactivePill}`}
                onClick={() => setCategory(item.id)}
              >
                {item.label}
                <span>{groups.find((group) => group.id === item.id)?.presets.length ?? LEADERBOARD_PRESETS.length}</span>
              </button>
            ))}
          </div>
          <div className={presetStyles.presetTools}>
            <label className={presetStyles.presetSearch}>
              <Search size={15} aria-hidden="true" />
              <input id="preset-search" type="search" aria-label="搜索榜单预设" placeholder="搜索榜单或指标" value={query}
                onChange={(event) => setQuery(event.target.value)} />
            </label>
            <button type="button" id="preset-create-blank" className={styles.iconBtn} onClick={() => {
              dialog.current?.close();
              onCreateBlank();
            }}>
              <Plus size={14} /> 新建空白榜单
            </button>
          </div>
        </div>

        <div ref={results} className={presetStyles.presetResults}>
          <div key={category} className={motion.gridSwitch}>
          {!visible.length && <p role="status" className={presetStyles.presetEmpty}>当前分类中没有匹配的榜单。</p>}
          {visible.map((group) => (
            <section key={group.id} className={presetStyles.presetSection} aria-labelledby={`preset-group-${group.id}`}>
              <h3 id={`preset-group-${group.id}`}>{group.label}</h3>
              <div className={presetStyles.presetGrid}>
                {group.presets.map((preset) => (
                  <article key={preset.id} className={presetStyles.presetCard}>
                    <div className={presetStyles.presetCardTop}>
                      <span className={presetStyles.presetBadge} style={{ backgroundColor: preset.accent }}>
                        {preset.badge}
                      </span>
                      <span className={presetStyles.presetMeta}>{preset.dataset.models.length} 项 · {preset.dataset.metric}</span>
                    </div>
                    <h4>{preset.dataset.title}</h4>
                    <p>{preset.summary}</p>
                    <div className={presetStyles.presetCardFoot}>
                      <span className={presetStyles.presetSource}>{preset.dataset.costLabel ?? "每任务成本（USD）"}</span>
                      <button
                        type="button"
                        data-testid={`preset-apply-${preset.id}`}
                        className={styles.presetApplyBtn}
                        onClick={() => {
                          dialog.current?.close();
                          onSelectPreset(preset);
                        }}
                      >
                        <Sparkles size={13} /> 套用预设
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
          </div>
        </div>
      </div>
    </dialog>
  );
}
