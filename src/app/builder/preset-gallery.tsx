"use client";

import { useState } from "react";
import { Plus, Sparkles, X } from "lucide-react";

import {
  LEADERBOARD_PRESETS,
  PRESET_CATEGORIES,
  type LeaderboardPreset,
  type PresetCategory,
} from "./leaderboard-presets";
import styles from "./builder.module.css";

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

  const visible =
    category === "all"
      ? LEADERBOARD_PRESETS
      : LEADERBOARD_PRESETS.filter((preset) => preset.category === category);

  return (
    <div className={styles.presetOverlay} role="dialog" aria-modal="true" aria-labelledby="preset-gallery-title">
      <div className={styles.presetModal}>
        <div className={styles.editorHead}>
          <div>
            <h2 id="preset-gallery-title">预设榜单模板库</h2>
            <p className={styles.scoreCaption}>
              涵盖 Artificial Analysis 全模态、LMArena 盲测榜与跨界硬件/数码模板，一键套用后可自由编辑
            </p>
          </div>
          <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="关闭预设库">
            <X size={16} /> 关闭
          </button>
        </div>

        <div className={styles.presetBar}>
          <div className={styles.presetTabs} role="tablist" aria-label="预设分类">
            {PRESET_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                data-testid={`preset-cat-${item.id}`}
                aria-selected={category === item.id}
                className={styles.tabBtn}
                onClick={() => setCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button type="button" id="preset-create-blank" className={styles.iconBtn} onClick={onCreateBlank}>
            <Plus size={14} /> 从空白模板新建
          </button>
        </div>

        <div className={styles.presetGrid}>
          {visible.map((preset) => (
            <article key={preset.id} className={styles.presetCard}>
              <div className={styles.presetCardTop}>
                <span className={styles.presetBadge} style={{ backgroundColor: preset.accent }}>
                  {preset.badge}
                </span>
                <span className={styles.presetMeta}>{preset.dataset.models.length} 项 · {preset.dataset.metric}</span>
              </div>
              <h3>{preset.dataset.title}</h3>
              <p>{preset.summary}</p>
              <div className={styles.presetCardFoot}>
                <span className={styles.presetSource}>{preset.dataset.costLabel ?? "每任务成本（USD）"}</span>
                <button
                  type="button"
                  data-testid={`preset-apply-${preset.id}`}
                  className={styles.presetApplyBtn}
                  onClick={() => onSelectPreset(preset)}
                >
                  <Sparkles size={13} /> 套用预设
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
