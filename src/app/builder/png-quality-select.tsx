"use client";

import { useEffect, useRef } from "react";
import { parsePngQuality, pngQualityPreference } from "./chart-library/export-chart-png";

export function PngQualitySelect() {
  const control = useRef<HTMLSelectElement>(null);
  const message = useRef<HTMLElement>(null);

  useEffect(() => {
    function apply(value: string | null) {
      const ratio = String(parsePngQuality(value));
      document.documentElement.dataset.pngQuality = ratio;
      if (control.current) control.current.value = ratio;
    }

    function sync(event: StorageEvent) {
      if (event.key === pngQualityPreference || event.key === null) apply(event.newValue);
    }

    try {
      apply(document.documentElement.dataset.pngQuality ?? localStorage.getItem(pngQualityPreference));
    } catch (error) {
      if (message.current) message.current.textContent = `无法读取 PNG 分辨率设置：${String(error)}`;
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  return (
    <label className="chartFontControl">
      <span aria-hidden="true" style={{ fontSize: 12 }}>PNG</span>
      <select ref={control} id="png-quality-preset" aria-label="PNG 导出分辨率" defaultValue="3"
        onChange={event => {
          const ratio = String(parsePngQuality(event.currentTarget.value));
          document.documentElement.dataset.pngQuality = ratio;
          try {
            localStorage.setItem(pngQualityPreference, ratio);
            if (message.current) message.current.textContent = "";
          } catch (error) {
            if (message.current) message.current.textContent = `已切换 PNG 分辨率，保存设置失败：${String(error)}`;
          }
        }}>
        <option value="2">标准 2×</option>
        <option value="3">高清 3×</option>
        <option value="4">超清 4×</option>
      </select>
      <small ref={message} role="status" />
    </label>
  );
}
