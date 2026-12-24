"use client";

import { ChoiceSelect } from "./choice-select";
import { useEffect, useState } from "react";

const preference = "wildbench.chart-font.v1";
const choices = [
  ["aa", "AA 榜单"],
  ["editorial", "编辑衬线"],
  ["sans", "现代无衬线"],
] as const;

function readPreset(value: string | null): string {
  return choices.find(([id]) => id === value)?.[0] ?? "aa";
}

export function ChartFontSelect({ onPreferenceFailure }: { onPreferenceFailure: () => void }) {
  const [current, setCurrent] = useState("aa");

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
    } catch {
      onPreferenceFailure();
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [onPreferenceFailure]);

  return <div className="chartFontControl">
    <ChoiceSelect prefix="Aa" id="chart-font-preset" aria-label="榜单字体预设" value={current}
      onChange={next => {
        const preset = readPreset(next);
        document.documentElement.dataset.chartFont = preset;
        setCurrent(preset);
        try {
          localStorage.setItem(preference, preset);
        } catch {
          onPreferenceFailure();
        }
      }} options={choices.map(([value, label]) => ({ value, label }))} />
  </div>;
}
