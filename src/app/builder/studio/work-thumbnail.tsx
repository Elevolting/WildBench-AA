"use client";

import { useEffect, useRef, useState } from "react";
import { pinWorkDestination } from "../work-session-headers";
import { readThumbnail, RestrictedThumbnail, type ThumbnailData, type ThumbnailTarget } from "./work-thumbnail-data";
import styles from "./work-metadata.module.css";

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
  const host = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ThumbnailData | "loading" | "error" | RestrictedThumbnail>("loading");
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const current = pinWorkDestination(library);
    const controller = new AbortController();
    // Directory selection alone should not load an offscreen document.
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting) || controller.signal.aborted) return;
      observer.disconnect();
      if (!current()) return setResult("error");
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
      readThumbnail({ library, kind, id, version }, signal).then(data => {
        if (!controller.signal.aborted) setResult(current() ? data : "error");
      }, error => {
        if (!controller.signal.aborted) setResult(current() && error instanceof RestrictedThumbnail ? error : "error");
      });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [library, kind, id, version, attempt]);

  const status = result instanceof RestrictedThumbnail ? "protected" : typeof result === "string" ? result : "ready";
  return <div ref={host} id="center-thumbnail" data-library={library} data-kind={kind} data-id={id} data-version={version}
    data-status={status} className={styles.thumbnail}>
    <div className={styles.thumbnailTitle}>
      <small>数据缩略图 · v{version}</small>
      {status !== "protected" && <button id="center-thumbnail-regenerate" type="button" aria-disabled={status === "loading"}
        onKeyDown={event => {
          if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
        }}
        onClick={event => {
          if (status === "loading" || event.detail > 1) return;
          setResult("loading");
          setAttempt(n => n + 1);
        }}>重新生成</button>}
    </div>
    <div aria-live="polite">
      {result instanceof RestrictedThumbnail ? <p>{result.message}</p> :
        result === "loading" ? <p>正在读取已保存版本…</p> : result === "error"
        ? <p>未能核对作品版本，请刷新目录后重试。</p> : <DataPreview data={result} />}
    </div>
  </div>;
}

export function WorkThumbnail(target: ThumbnailTarget) {
  // Unmount even when two libraries contain identical IDs, names and revision numbers.
  return <ThumbnailView key={JSON.stringify([target.library, target.kind, target.id, target.version])} {...target} />;
}
