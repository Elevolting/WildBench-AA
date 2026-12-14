"use client";

import { useEffect, useState } from "react";
import { joinedHeaders } from "../work-session-headers";
import { readThumbnail, type ThumbnailData, type ThumbnailTarget } from "./work-thumbnail-data";

function shorten(value: string, max: number) {
  const chars = Array.from(value);
  return chars.length <= max ? value : chars.slice(0, max - 1).join("") + "…";
}

function DataPreview({ data }: { data: ThumbnailData }) {
  const { colors, rows, zero, label } = data;
  const origin = 86 + zero * 89;
  if (!rows.length) return <p>没有可预览的数据行。</p>;
  return <svg viewBox={"0 0 240 " + (32 + 20 * rows.length)} role="img"
    aria-label={label + "：" + rows.map(row => row.name + " " + (row.value ?? "缺测")).join("，")}
    style={{ display: "block", width: "100%", background: colors.bg, border: "1px solid var(--line)", borderRadius: 12 }}
    fill={colors.id === "dark" ? "#f4f4f6" : "#141720"} fontSize={11}>
    <title>{label}</title>
    <text x={9} y={17} fontWeight={650}>{shorten(label, 18)}</text>
    <path d={"M" + origin + " 24v" + 20 * rows.length} stroke="currentColor" opacity={0.25} />
    {rows.map(({ name, value, position }, index) => {
      const end = 86 + position * 89;
      const number = value === null ? "—" : String(value);
      return <g key={index} transform={"translate(0 " + (34 + 20 * index) + ")"}
        data-row={index} data-value={value ?? "missing"}>
        <title>{name + "：" + number}</title>
        <text x={9} y={4}>{shorten(name, 6)}</text>
        {value === null ? null : value === 0 ? <circle cx={origin} cy={0} r={3} fill={colors.accent} /> :
          <rect x={Math.min(origin, end)} y={-4} width={Math.abs(end - origin)} height={8} rx={3} fill={colors.accent} />}
        <text x={231} y={4} textAnchor="end" fontSize={10}>
          {value !== null && number.length > 8 ? Number(value.toPrecision(4)).toString() : number}
        </text>
      </g>;
    })}
  </svg>;
}

function ThumbnailView({ library, kind, id, version }: ThumbnailTarget) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ThumbnailData | "loading" | "error">("loading");
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    let active = true;
    readThumbnail({ library, kind, id, version }, controller.signal).then(data => {
      if (active) setResult(!controller.signal.aborted && joinedHeaders()["X-WildBench-Library"] === library ? data : "error");
    }).catch(() => { if (active) setResult("error"); }).finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [library, kind, id, version, attempt]);

  const status = typeof result === "string" ? result : "ready";
  return <div id="center-thumbnail" data-library={library} data-kind={kind} data-id={id} data-version={version}
    data-status={status} style={{ width: 240, minWidth: 0, maxWidth: "100%", marginInline: "auto" }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
      <small>数据缩略图 · v{version}</small>
      <button id="center-thumbnail-regenerate" type="button" aria-disabled={status === "loading"}
        onKeyDown={event => {
          if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
        }}
        onClick={event => {
          if (status === "loading" || event.detail > 1) return;
          setResult("loading");
          setAttempt(n => n + 1);
        }}>重新生成</button>
    </div>
    <div aria-live="polite">
      {result === "loading" ? <p>正在读取已保存版本…</p> : result === "error"
        ? <p>未能核对作品版本，请刷新目录后重试。</p> : <DataPreview data={result} />}
    </div>
  </div>;
}

export function WorkThumbnail(target: ThumbnailTarget) {
  // Unmount even when two libraries contain identical IDs, names and revision numbers.
  return <ThumbnailView key={JSON.stringify([target.library, target.kind, target.id, target.version])} {...target} />;
}
