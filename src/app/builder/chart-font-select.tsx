"use client";

import { ChoiceSelect } from "./choice-select";
import { useEffect, useRef, useState } from "react";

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
  const [current, setCurrent] = useState("aa");
  const message = useRef<HTMLElement>(null);

  useEffect(() => {
    function apply(value: string | null) {
      const preset = readPreset(value);
      document.documentElement.dataset.chartFont = preset;
      setCurrent(preset);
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

  return <div className="chartFontControl">
    <ChoiceSelect prefix="Aa" id="chart-font-preset" aria-label="榜单字体预设" value={current}
      onChange={next => {
        const preset = readPreset(next);
        document.documentElement.dataset.chartFont = preset;
        setCurrent(preset);
        try {
          localStorage.setItem(preference, preset);
          if (message.current) message.current.textContent = "";
        } catch (cause) {
          if (message.current) message.current.textContent = `已切换本页字体，保存偏好失败：${String(cause)}`;
        }
      }} options={choices.map(([value, label]) => ({ value, label }))} />
    <small ref={message} role="status" />
  </div>;
}
