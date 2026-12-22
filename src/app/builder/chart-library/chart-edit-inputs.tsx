"use client";

import { useState } from "react";
import { numericText, parseDecimalNumber, parseNumeric, scoreNumberText } from "../../../shared/ranking-number";
import type { ValueFormat } from "./chart-spec";

function dateInput(value: string): number | null {
  const input = value.trim();
  if (input === "") return null;
  const iso = /^(\d{4}-\d{2}-\d{2})(?:T((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?)(Z|[+-]\d{2}:\d{2})?)?$/i.exec(input);
  if (!iso) return parseDecimalNumber(numericText(input)) ?? Number.NaN;

  const [, day, time, zone] = iso;
  const midnight = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== day) return Number.NaN;
  return time === undefined ? midnight.getTime() : Date.parse(`${day}T${time}${zone ?? "Z"}`);
}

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

export function DateField({ value, label, required, onChange }: {
  value: number | null;
  label: string;
  required: boolean;
  onChange: (value: number | null) => void;
}) {
  const [text, setText] = useState(() => showDate(value));
  const [previousValue, setPreviousValue] = useState(value);
  if (!Object.is(previousValue, value)) {
    setPreviousValue(value);
    if (!Object.is(dateInput(text), value)) setText(showDate(value));
  }
  return <input type="text" aria-label={label} placeholder="YYYY-MM-DD、ISO 时间或毫秒（UTC）" required={required} value={text}
    onChange={event => {
      const input = event.currentTarget;
      setText(input.value);
      const parsed = dateInput(input.value);
      const invalid = parsed !== null && (!Number.isFinite(parsed) || Math.abs(parsed) > 1e15);
      input.setCustomValidity(invalid ? "请输入有效的 UTC 日期、ISO 时间或时间戳（毫秒）。" : "");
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
