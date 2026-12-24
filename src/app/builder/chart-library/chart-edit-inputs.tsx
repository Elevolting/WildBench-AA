"use client";

import { useState } from "react";
import { parseChartDateInput as dateInput } from "../../../shared/charts/chart-date-input";
import { parseNumeric, scoreNumberText } from "../../../shared/ranking-number";
import type { ValueFormat } from "../../../shared/charts/chart-spec";

function showNumber(value: number): string {
  return Number.isFinite(value) ? String(value) : "";
}

function showDate(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "";
  if (!Number.isInteger(value)) return showNumber(value);

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return showNumber(value);
  const iso = date.toISOString();
  if (iso[0] === "+" || iso[0] === "-") return showNumber(value);
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
}

export function DateField({ value, label, required, onChange, parseInput = dateInput }: {
  value: number | null;
  label: string;
  required: boolean;
  parseInput?: (raw: string) => number | null;
  onChange: (value: number | null) => void;
}) {
  const [text, setText] = useState(() => showDate(value));
  const [previousValue, setPreviousValue] = useState(value);
  if (!Object.is(previousValue, value)) {
    setPreviousValue(value);
    if (!Object.is(parseInput(text), value)) setText(showDate(value));
  }
  return <input type="text" aria-label={label} placeholder="YYYY-MM-DD、ISO 时间或毫秒（UTC）" required={required} value={text}
    onChange={event => {
      const input = event.currentTarget;
      setText(input.value);
      const parsed = parseInput(input.value);
      const invalid = parsed !== null && (!Number.isFinite(parsed) || Math.abs(parsed) > 1e15);
      // Native required text rejects "", not a string of spaces. Keep that
      // unfinished UTC edit visible on blur and in the parent :invalid gate.
      const blankRequired = required && parsed === null && input.value !== "";
      input.setCustomValidity(blankRequired ? "必填的 UTC 日期或毫秒时间戳不能只含空白。" :
        invalid ? "请输入有效的 UTC 日期、ISO 时间或时间戳（毫秒）。" : "");
      if (!invalid && (parsed !== null || !required)) onChange(parsed);
    }}
    onBlur={event => {
      if (event.currentTarget.validity.valid) setText(showDate(value));
    }} />;
}

export function NumericTextInput({ value, label, format, onChange }: {
  value: number | null; label: string; format: ValueFormat; onChange: (value: number | null) => void;
}) {
  const display = (next: number | null) => next === null ? "" : showNumber(next);
  const [text, setText] = useState(() => display(value));
  const [focused, setFocused] = useState(false);
  const [previousValue, setPreviousValue] = useState(value);
  if (!Object.is(previousValue, value)) {
    setPreviousValue(value);
    if (!focused) setText(display(value));
  }
  return <input type="text" inputMode="decimal" aria-label={label} value={text}
    onFocus={() => setFocused(true)}
    onChange={event => {
      const next = event.target.value;
      setText(next);
      const parsed = parseNumeric(format === "percent" ? scoreNumberText(next) : next, "decimal-point");
      const invalid = next.trim() !== "" && (parsed === null || Math.abs(parsed) > 1e15);
      event.currentTarget.setCustomValidity(invalid ? "请输入绝对值不超过 10¹⁵ 的有效数字，请检查指数和小数点。" : "");
      if (!invalid) onChange(parsed);
    }}
    onBlur={event => {
      setFocused(false);
      if (event.currentTarget.validity.valid) setText(display(value));
    }} />;
}
