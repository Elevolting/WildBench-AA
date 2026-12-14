import { useRef, useState } from "react";
import { parseTags, saveMetadata, type WorkMetadata } from "./work-metadata";
import { WorkThumbnail } from "./work-thumbnail";
import ui from "./work-metadata.module.css";

export function WorkMetadataPanel({ library, row, change, saved }: {
  library: string;
  row: WorkMetadata;
  change: (locked: boolean) => void;
  saved: (result: WorkMetadata) => void;
}) {
  const original = row.tags.join("\n");
  const [favorite, setFavorite] = useState(row.favorite);
  const [text, setText] = useState(original);
  const [issue, setIssue] = useState("");
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const dirty = favorite !== row.favorite || text !== original;

  function edit(nextFavorite: boolean, nextText: string) {
    if (sending.current) return;
    setFavorite(nextFavorite);
    setText(nextText);
    setIssue("");
    change(nextFavorite !== row.favorite || nextText !== original);
  }

  async function save() {
    if (!dirty || sending.current) return;
    sending.current = true;
    setPending(true);
    setIssue("");
    try {
      const next = await saveMetadata(library, row, favorite, parseTags(text));
      setText(next.tags.join("\n"));
      saved(next);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "未能核对保存结果，请保留本次输入。");
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return <section className={ui.box} aria-label="收藏与标签" data-id={row.id}
    data-version={row.version} data-metadata-version={row.metadataVersion}>
    <fieldset disabled={pending} className={ui.form}>
      <label><input id="center-favorite" type="checkbox" checked={favorite}
        onChange={event => edit(event.target.checked, text)} /> 收藏作品</label>
      <label htmlFor="center-tags">标签（每行一个）</label>
      <textarea id="center-tags" rows={3} ref={input} value={text} aria-describedby="center-tags-help"
        onChange={event => edit(favorite, event.target.value)} />
      <small id="center-tags-help">最多 24 个，每个最多 40 字。保存标记不改变作品版本。</small>
      <div className={ui.actions}>
        <button type="button" id="center-metadata-save" disabled={!dirty} onClick={save}>保存收藏和标签</button>
        <button type="button" id="center-metadata-cancel" disabled={!dirty} onClick={() => {
          edit(row.favorite, original);
          input.current?.focus();
        }}>取消编辑</button>
      </div>
      <p role="status">{issue || (pending ? "正在核对保存结果…" : dirty ? "标记尚未保存。" :
        row.lastEditedAt ? "最近编辑：" + new Date(row.lastEditedAt).toLocaleString() : "最近编辑：暂无记录")}</p>
    </fieldset>
    <WorkThumbnail library={library} id={row.id} kind={row.kind} version={row.version} />
  </section>;
}
