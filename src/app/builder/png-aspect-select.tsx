"use client";

import { useState, useSyncExternalStore } from "react";
import {
  getPngAspectSetting,
  parsePngAspect,
  PNG_ASPECT_PREFERENCE,
  PNG_ASPECT_PRESETS,
  PNG_MAX_EDGE,
} from "./chart-library/png-aspect";
import styles from "./builder.module.css";
import fieldStyles from "./editor-fields.module.css";

const aspectChangeEvent = "wildbench:png-aspect-change";

function subscribe(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === PNG_ASPECT_PREFERENCE || event.key === null) {
      delete document.documentElement.dataset.pngAspect;
      listener();
    }
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(aspectChangeEvent, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(aspectChangeEvent, listener);
  };
}

export function PngAspectSelect({ onPreferenceFailure }: { onPreferenceFailure: () => void }) {
  const setting = useSyncExternalStore(subscribe, getPngAspectSetting, () => "original");
  const [message, setMessage] = useState("");
  const aspect = parsePngAspect(setting);
  const aspectLabel = aspect ? `${aspect.width}:${aspect.height}` : "原比例";
  const preset = setting.startsWith("custom:") ? "custom" : setting;

  function applySetting(value: string) {
    try {
      localStorage.setItem(PNG_ASPECT_PREFERENCE, value);
      delete document.documentElement.dataset.pngAspect;
      setMessage("");
    } catch {
      document.documentElement.dataset.pngAspect = value;
      setMessage("");
      onPreferenceFailure();
    }
    window.dispatchEvent(new Event(aspectChangeEvent));
  }

  return (
    <details className={styles.pngAspectControl}>
      <summary id="png-aspect-settings" title="PNG 导出长宽比" aria-label={`PNG 导出长宽比：${aspectLabel}`}>{aspectLabel}</summary>
      <div className={styles.pngAspectPanel}>
        <label className={fieldStyles.field}>
          PNG 导出长宽比
          <select id="png-aspect-preset" value={preset} onChange={(event) => applySetting(event.currentTarget.value)}>
            <option value="original">原始比例</option>
            {PNG_ASPECT_PRESETS.map((option) => <option key={option} value={option}>{option}</option>)}
            {preset === "custom" && <option value="custom">自定义（{aspectLabel}）</option>}
          </select>
        </label>
        <form key={setting} onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const custom = parsePngAspect(`${values.get("width")}:${values.get("height")}`);
          if (!custom || custom.width > PNG_MAX_EDGE || custom.height > PNG_MAX_EDGE) {
            setMessage("请输入正整数长宽比，约简后的宽和高须各在 1 至 12,000 之间。");
            return;
          }
          applySetting(`custom:${custom.width}:${custom.height}`);
        }}>
          <div className={styles.pngAspectDimensions}>
            <label className={fieldStyles.field}>
              自定义宽
              <input id="png-aspect-width" name="width" type="text" inputMode="numeric" required defaultValue={preset === "custom" ? aspect?.width : undefined} />
            </label>
            <label className={fieldStyles.field}>
              自定义高
              <input id="png-aspect-height" name="height" type="text" inputMode="numeric" required defaultValue={preset === "custom" ? aspect?.height : undefined} />
            </label>
          </div>
          <button type="submit" id="png-aspect-apply-custom">应用自定义比例</button>
        </form>
        <small role="status">{message}</small>
      </div>
    </details>
  );
}
