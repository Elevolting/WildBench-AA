import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { figureLayoutSnapshot, type FigureFrame, type FigureLayoutSlot } from "../../shared/figure-frame";
import { exportChartPng } from "./chart-library/export-chart-png";
import { verifyExportHead, type ExportHead } from "./live-export-head";

type Props = {
  slot: FigureLayoutSlot;
  head: ExportHead;
  frame: FigureFrame;
  draft: FigureFrame | null;
  preview: RefObject<HTMLDivElement | null>;
  appliedCard?: () => HTMLElement | null;
  onNotice: (text: string) => void;
};

/** Download only a saved, unchanged layout from the same live work. */
export function FrameSlotDownload({ slot, head: slotExportHead, frame: value, draft, preview: previewRoot,
  appliedCard: readAppliedSlotCard, onNotice: setNotice }: Props) {
  const [exporting, setExporting] = useState(false);
  const exportRunning = useRef(false);
  const savedSlot = value.layouts?.[slot];
  const exportKey = draft && savedSlot && JSON.stringify(draft) === JSON.stringify(savedSlot)
    ? JSON.stringify([slotExportHead, slot, savedSlot]) : "";
  const activeExport = useRef("");
  useLayoutEffect(() => {
    activeExport.current = exportKey;
    return () => { activeExport.current = ""; };
  }, [exportKey]);
  async function downloadSlot() {
    if (!exportKey || exportRunning.current) return;
    const root = previewRoot.current;
    const previewCard = root?.querySelector<HTMLElement>("[data-figure-frame]");
    // If this slot is exactly the applied sheet, use the same authored card
    // as the ordinary PNG path. Dialog geometry is not the artwork geometry.
    const applied = readAppliedSlotCard && savedSlot &&
      JSON.stringify(figureLayoutSnapshot(value)) === JSON.stringify(savedSlot);
    const card = applied ? readAppliedSlotCard() : previewCard;
    if (!root || !previewCard || !card || card.dataset.frameRatio !== slot) {
      setNotice("当前版式未完成预览，请稍后重试。");
      return;
    }
    const head = { ...slotExportHead };
    const verify = async () => {
      await verifyExportHead(head);
      if (activeExport.current !== exportKey ||
          root !== previewRoot.current || !card.isConnected || card.dataset.frameRatio !== slot ||
          (applied && readAppliedSlotCard?.() !== card)) {
        throw new Error("版式或作品已变化，未导出图片。");
      }
    };
    exportRunning.current = true;
    setExporting(true);
    setNotice("");
    try {
      await verify();
      await exportChartPng(card, `版式-${slot.replace(":", "x")}.png`, undefined, verify);
      if (activeExport.current === exportKey) setNotice("已导出保存的版式，作品未修改。");
    } catch (error) {
      if (activeExport.current === exportKey) setNotice(error instanceof Error ? error.message : "未能导出版式。");
    } finally {
      exportRunning.current = false;
      setExporting(false);
    }
  }
  return <button type="button" data-testid="frame-slot-download" disabled={!exportKey || exporting}
    aria-busy={exporting || undefined} onClick={() => void downloadSlot()}>
    {exporting ? "正在导出版式…" : "导出已保存版式 PNG"}
  </button>;
}
