import styles from "../builder.module.css";
import { useState } from "react";
import { downloadJson } from "../download-json";
import { DiscardDraft } from "./discard-draft";
import { forgetPair, readPairs, type PairFile } from "./pair-recovery";
import { forgetPurpose, readPurposes, type PurposeFile } from "./purpose-recovery";
import { forgetDescription, readDescriptions, type DescriptionFile } from "./description-recovery";

function DraftList<T extends PairFile | PurposeFile | DescriptionFile>({ id, name, read, forget, children }: {
  id: string;
  name: string;
  read: () => { files: T[]; issue: string };
  forget: (file: T) => void;
  children: string;
}) {
  const [records, setRecords] = useState(read);
  if (!records.files.length && !records.issue) return null;
  return <details id={`joined-${id}-backups`}>
    <summary>待核对的模型{name}（{records.files.length}）</summary>
    <p>{children}</p>
    {records.issue && <p role="alert">{records.issue}</p>}
    {records.files.map(file => {
      const { operation, cardHash } = file.entry;
      return <div key={operation.operationId} data-operation={operation.operationId}>
        <span>{name} · v{operation.baseVersion} · {cardHash.slice(0, 10)}</span>
        <button type="button" className={styles.iconBtn} id={`joined-${id}-download-${operation.operationId}`}
          onClick={() => downloadJson(JSON.stringify(file.entry), id + "-delta.json")}>下载{name}差量</button>{" "}
        <DiscardDraft id={`joined-${id}-discard-${operation.operationId}`}
          message={`只清除本浏览器的这一条${name}待稿，不改工作库。确认清除？`}
          onDiscard={() => { forget(file); setRecords(read()); }}
          onError={issue => setRecords({ ...records, issue })}>{`清除此条${name}待稿`}</DiscardDraft>
      </div>;
    })}
  </details>;
}

// A renamed or removed card must never be matched to a new one by name.
export function DescriptionFallback({ library }: { library: string }) {
  return <>
    <DraftList id="pair" name="简介与用途" read={() => readPairs(library)} forget={forgetPair}>
      在原自建卡中核对。若原卡已改名或移除，可下载这两项修改。
    </DraftList>
    <DraftList id="purpose" name="用途" read={() => readPurposes(library)} forget={forgetPurpose}>
      在原自建卡中恢复。若原卡已改名或移除，可下载单条差量。
    </DraftList>
    <DraftList id="description" name="简介" read={() => readDescriptions(library)} forget={forgetDescription}>
      打开原自建卡核对。原卡已改名或移除时，可单独下载简介差量。清理浏览器数据会删除待稿。
    </DraftList>
  </>;
}
