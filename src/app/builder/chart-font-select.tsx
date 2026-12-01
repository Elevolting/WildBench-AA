"use client";

import { useEffect, useRef } from "react";

const preference = "wildbench.chart-font.v1";
const choices = [
  ["aa", "AA 榜单"],
  ["editorial", "编辑衬线"],
  ["sans", "现代无衬线"],
] as const;

function readPreset(value: string | null): string {
  return choices.find(([id]) => id === value)?.[0] ?? "aa";
}

export function ChartFontSelect() {
  const control = useRef<HTMLSelectElement>(null);
  const message = useRef<HTMLElement>(null);

  useEffect(() => {
    function apply(value: string | null) {
      const preset = readPreset(value);
      document.documentElement.dataset.chartFont = preset;
      if (control.current) control.current.value = preset;
    }
    function sync(event: StorageEvent) {
      if (event.key === preference || event.key === null) apply(event.newValue);
    }
    try {
      apply(localStorage.getItem(preference));
    } catch (cause) {
      if (message.current) message.current.textContent = `无法读取字体偏好：${String(cause)}`;
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  return <label className="chartFontControl">
    <span aria-hidden="true">Aa</span>
    <select ref={control} id="chart-font-preset" aria-label="榜单字体预设" defaultValue="aa"
      onChange={event => {
        const preset = readPreset(event.currentTarget.value);
        document.documentElement.dataset.chartFont = preset;
        try {
          localStorage.setItem(preference, preset);
          if (message.current) message.current.textContent = "";
        } catch (cause) {
          if (message.current) message.current.textContent = `已切换本页字体，保存偏好失败：${String(cause)}`;
        }
      }}>
      {choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
    <small ref={message} role="status" />
  </label>;
}
