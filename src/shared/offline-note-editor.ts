import type { OfflineAnnotation, readOfflineReview } from "./offline-review";

// Executed only in the self-contained file. No work lookup, origin storage,
// external links or automatic downloads. Committing here edits a local review,
// not any published data, even if the reviewer reorders the original table.
export function editOfflineNotes(read: typeof readOfflineReview) {
  const get = (id: string) => document.getElementById(id)!;
  const scope = document.querySelector("main")!.dataset;
  const dialog = get("offline-note") as HTMLDialogElement;
  const input = get("note-text") as HTMLTextAreaElement;
  const notice = get("note-issue");
  const list = get("review-items");
  const send = get("review-download") as HTMLButtonElement;
  const saved = new Map<string, { note: OfflineAnnotation; name: string; selected: boolean }>();
  const drafts = new Map<string, string>();
  let opener: HTMLButtonElement | null = null;
  let rowId = "";
  let name = "";
  let accepted = false;

  function envelope(annotations: OfflineAnnotation[]) {
    return read({ schema: "wildbench-review-v1", snapshotSha256: scope.digest,
      version: Number(scope.version), annotations });
  }
  function selected() {
    return Array.from(saved.values()).filter(entry => entry.selected).map(entry => entry.note);
  }
  function count() {
    const n = selected().length;
    send.disabled = n === 0;
    get("review-state").textContent = "已选 " + n + " / " + saved.size + " 条" +
      (drafts.size ? " · " + drafts.size + " 条待编辑，未纳入导出" : "");
  }
  function redraw() {
    list.replaceChildren();
    for (const [key, entry] of saved) {
      const line = document.createElement("label");
      line.dataset.reviewRow = key;
      const field = document.createElement("input");
      field.type = "checkbox";
      field.dataset.reviewSelect = entry.note.id;
      field.checked = entry.selected;
      field.disabled = drafts.has(key);
      field.addEventListener("change", () => { entry.selected = field.checked; count(); });
      const content = document.createElement("span");
      const author = document.createElement("strong");
      author.textContent = entry.name + " · " + key;
      const text = document.createElement("span");
      text.textContent = entry.note.text;
      content.append(author, text);
      if (field.disabled) {
        const info = document.createElement("small");
        info.textContent = "此行有未确认的编辑，请回原行确认。";
        content.append(info);
      }
      line.append(field, content);
      list.append(line);
    }
    count();
  }
  get("offline-body").addEventListener("click", event => {
    if (!(event.target instanceof Element) || dialog.open) return;
    const button = event.target.closest<HTMLButtonElement>("[data-note-open]");
    if (!button) return;
    finish();
    opener = button;
    rowId = button.dataset.noteOpen!;
    name = button.closest("tr")!.querySelector("[data-label]")!.textContent!;
    get("note-who").textContent = name + " · " + rowId;
    input.value = drafts.get(rowId) ?? saved.get(rowId)?.note.text ?? "";
    notice.textContent = "";
    accepted = false;
    dialog.showModal();
    input.focus();
  });
  // HTMLDialogElement dispatches "close" later. Finish the old edit before
  // another row can reuse this dialog, and ignore a late event on a new edit.
  function finish() {
    if (dialog.open || !opener) return;
    const prior = saved.get(rowId);
    if (!accepted && input.value !== (prior?.note.text ?? "")) {
      drafts.set(rowId, input.value);
      if (prior) prior.selected = false;
    } else drafts.delete(rowId);
    redraw();
    if (opener?.isConnected) {
      opener.textContent = drafts.has(rowId) ? "续写批注" : prior ? "编辑批注" : "批注";
      opener.focus();
    }
    input.value = "";
    opener = null;
  }
  function close() {
    if (dialog.open) dialog.close();
    finish();
  }
  get("note-cancel").addEventListener("click", close);
  dialog.addEventListener("close", finish);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("keydown", event => {
    if (event.isComposing && event.key === "Escape") event.preventDefault();
    if (event.target !== input && (event.key === "Enter" || event.key === " ") &&
        (event.isComposing || event.repeat)) event.preventDefault();
  });
  get("note-accept").addEventListener("click", () => {
    if (!dialog.open || !opener || opener.dataset.noteOpen !== rowId) return;
    try {
      const prior = saved.get(rowId);
      if (!prior || prior.note.text !== input.value) {
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
        const note = envelope([{ id, rowId, text: input.value }]).annotations[0];
        saved.set(rowId, { note, name, selected: false });
      }
      accepted = true;
      close();
    } catch (error) {
      notice.textContent = error instanceof Error ? error.message : "请检查这条批注。";
    }
  });
  send.addEventListener("keydown", event => {
    if ((event.key === "Enter" || event.key === " ") && (event.isComposing || event.repeat)) event.preventDefault();
  });
  send.addEventListener("click", event => {
    if (event.detail > 1 || dialog.open || send.disabled) return;
    try {
      const file = envelope(selected());
      const bytes = new Blob([JSON.stringify(file)], { type: "application/json" });
      const url = URL.createObjectURL(bytes);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.download = "review-v" + file.version + "-" + file.snapshotSha256.slice(0, 12) + ".json";
      document.body.append(link);
      try { link.click(); } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      get("review-state").textContent = "已请求导出 " + file.annotations.length + " 条批注。请检查下载文件。";
    } catch (error) {
      get("review-state").textContent = error instanceof Error ? error.message : "无法导出批注。";
    }
  });
  count();
}
