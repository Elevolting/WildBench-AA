import { downloadJson } from "../download-json";
import { onBoardAction, preventRepeatedBoardAction } from "../board-action";
import type { ModelOperation } from "../joined-model-description";
import { forgetPair, readPairs, verifyPair, type PairFile } from "./pair-recovery";
import { forgetPurpose, readPurposes, restorePurpose, type PurposeFile } from "./purpose-recovery";
import type { PurposeIntent, PurposeSource } from "./purpose-intent";
import { descriptionDraft, forgetDescription, verifyDescription, type DescriptionFile } from "./description-recovery";
import { DiscardDraft } from "./discard-draft";
import styles from "../model-library.module.css";

export interface DescriptionRecords {
  library: string;
  cardId: string;
  hash: string;
  files: DescriptionFile[];
  issue: string;
  purposes: ReturnType<typeof readPurposes>;
  pairs: ReturnType<typeof readPairs>;
}

export interface DescriptionSelection {
  file?: DescriptionFile;
  pair?: PairFile;
  source?: PurposeSource;
  purpose?: PurposeIntent;
  purposeFile?: PurposeFile;
  purposeIssue?: string;
}

interface DraftProps {
  scope: DescriptionRecords;
  editing: DescriptionSelection | null;
  catalog: { version: number; models: string };
  busy: boolean;
  storageError: string;
  onChange: (records: DescriptionRecords) => void;
  onOpen: (selection: DescriptionSelection) => void;
  onRetry: () => void;
  onClose: () => void;
  onError: (reason: string) => void;
}

export function DescriptionDrafts({ scope, editing, catalog, busy, storageError,
  onChange, onOpen, onRetry, onClose, onError }: DraftProps) {
  const { library, cardId, hash, pairs, purposes } = scope;

  function draft(prefix: "model" | "pair" | "purpose", operation: ModelOperation, index: number, actions: {
    selected: boolean;
    title: string; note: string;
    download: string; exportFile: () => void;
    open: string; restore: () => void; unavailable: boolean;
    discard: string; confirm: string; forget: () => void;
  }) {
    const { selected } = actions;
    const blocked = busy || (!!editing && !selected);
    const id = `joined-${prefix}`;
    function run(action: () => void) {
      return onBoardAction(() => {
        try { action(); }
        catch (error) { onError(error instanceof Error ? error.message : String(error)); }
      });
    }
    return <div key={operation.operationId} id={`${id}-pending-${index}`}
      data-work-id={operation.id} data-version={operation.baseVersion} data-card-hash={hash} data-operation={operation.operationId}>
      <p>待核对{actions.title} · v{operation.baseVersion} · {hash.slice(0, 10)}。{actions.note}</p>
      <div className={styles.controls} onKeyDown={preventRepeatedBoardAction}>
        <button type="button" className={styles.customToggle} disabled={blocked} id={`${id}-export-unsaved-${index}`}
          onClick={run(actions.exportFile)}>{actions.download}</button>
        {selected && prefix === "model" ?
          <button type="button" className={styles.customToggle} disabled={blocked || !!storageError}
            id={`${id}-retry-unsaved-${index}`} onClick={run(onRetry)}>核对并重试原卡</button> :
          <button type="button" className={styles.customToggle} disabled={blocked || selected || actions.unavailable}
            id={`${id}-open-unsaved-${index}`} onClick={run(actions.restore)}>{actions.open}</button>}
        <DiscardDraft disabled={blocked || (selected && prefix === "purpose")}
          id={`${id}-discard-unsaved-${index}`} message={actions.confirm} onError={onError}
          onDiscard={() => { actions.forget(); if (selected) onClose(); }}>{actions.discard}</DiscardDraft>
      </div>
    </div>;
  }

  return <>
    {pairs.issue && <p role="alert" className={styles.error}>{pairs.issue}</p>}
    {pairs.files.map((file, index) => {
      const { operation, original } = file.entry;
      return draft("pair", operation, index, {
        selected: editing?.pair === file,
        title: "简介与用途", note: file.issue ?? "仅保留在当前浏览器和地址。只核对这次提交，不会套用到新版或同名新卡。",
        download: "下载简介与用途差量", exportFile: () => downloadJson(JSON.stringify(file.entry), "pair-delta.json"),
        open: "查看双项待稿", unavailable: !file.raw, restore: () => {
          verifyPair(file, library, hash);
          onOpen({ pair: file, source: { library, cardId, baseVersion: operation.baseVersion, original: original.purpose } });
        },
        discard: "清除此条双项待稿", confirm: "只清除此条简介与用途待稿，关闭本条编辑，不改工作库。确认清除？",
        forget: () => { forgetPair(file); onChange({ ...scope, pairs: readPairs(library, hash) }); },
      });
    })}
    {purposes.issue && <p role="alert" className={styles.error}>{purposes.issue}</p>}
    {purposes.files.map((file, index) => {
      const { operation } = file.entry;
      const selected = editing?.purposeFile === file;
      return draft("purpose", operation, index, {
        selected,
        title: "用途", note: "仅保留在当前浏览器和地址。",
        download: selected && editing?.purposeIssue ? "下载此前暂存的用途差量" : "下载用途差量",
        exportFile: () => downloadJson(JSON.stringify(file.entry), "purpose-delta.json"),
        open: "恢复用途到编辑区", unavailable: false, restore: () => {
          const purpose = restorePurpose(file, library, hash, cardId);
          onOpen({ purposeFile: file, purpose, source: { library, cardId, baseVersion: operation.baseVersion, original: purpose.original } });
        },
        discard: "清除此条用途", confirm: "只清除本浏览器的这一条用途待稿，不改工作库。确认清除？",
        forget: () => { forgetPurpose(file); onChange({ ...scope, purposes: readPurposes(library, hash) }); },
      });
    })}
    {scope.files.map((file, index) => {
      const { operation, target } = file.entry;
      return draft("model", operation, index, {
        selected: editing?.file === file,
        title: "简介", note: file.issue ?? "仅保留在当前浏览器和地址。保存成功、手动清除或清理浏览器数据后移除。",
        download: "下载待核对稿", exportFile: () => {
          verifyDescription(file);
          if (catalog.version === (operation.previous?.baseVersion ?? operation.baseVersion)) {
            downloadJson(descriptionDraft(catalog.models, cardId, target), "catalog-unsaved.json");
          } else downloadJson(JSON.stringify(file.entry), "description-delta.json");
        },
        open: "恢复到编辑区", unavailable: false, restore: () => { verifyDescription(file); onOpen({ file }); },
        discard: "清除本条暂存", confirm: "清除这条浏览器暂存并关闭本条编辑，不会改写工作库。确认清除？",
        forget: () => { forgetDescription(file); onChange({ ...scope, files: scope.files.filter(item => item !== file) }); },
      });
    })}
  </>;
}
