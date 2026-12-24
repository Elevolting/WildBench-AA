import { verifyOfflineScores } from "./offline-analysis";
import { selectOfflineRows } from "./offline-view";

import { editOfflineNotes } from "./offline-note-editor";
import { readOfflineReview } from "./offline-review";

// Only fixed controllers and pure helpers can enter the hash-pinned script.
// None closes over bundler state or interpolates publication or review text.
function initOffline(select: typeof selectOfflineRows) {
  const get = (id: string) => document.getElementById(id)!;
  const provider = get("offline-provider") as HTMLSelectElement;
  const sort = get("offline-sort") as HTMLSelectElement;
  const body = get("offline-body");
  const analysis = get("offline-analysis");
  const explanations = new Map(Array.from(analysis.querySelectorAll<HTMLElement>("[data-analysis-row]"),
    item => [item.dataset.analysisRow!, item] as const));
  const columns = Array.from(sort.options).slice(1).map(option => ({
    id: option.value, better: option.dataset.better as "higher" | "lower",
  }));
  const published = Array.from(body.querySelectorAll<HTMLTableRowElement>("tr[data-row-id]"), element => ({
    element, position: Number(element.dataset.position), rank: Number(element.dataset.rank),
    row: { id: element.dataset.rowId!, provider: element.dataset.provider!,
      values: Array.from(element.querySelectorAll<HTMLTableCellElement>("td[data-raw]"), cell =>
        cell.dataset.raw === "" ? null : Number(cell.dataset.raw)) },
  }));
  const byId = new Map(published.map(entry => [entry.row.id, entry]));
  const dialog = get("offline-pk") as HTMLDialogElement;
  const close = get("pk-close");
  const pairs = get("pk-pair");
  const issue = get("pk-issue");
  let trigger: HTMLElement | null = null;

  function apply() {
    const visible = select(published, columns, {
      provider: provider.selectedIndex > 0 ? provider.value : null,
      columnId: sort.selectedIndex > 0 ? sort.value : null,
    });
    body.replaceChildren(...visible.map(entry => entry.element));
    analysis.replaceChildren(...visible.map(entry => explanations.get(entry.row.id)!));
    const index = sort.selectedIndex - 1;
    const missing = index < 0 ? 0 : visible.filter(entry => entry.row.values[index] === null).length;
    get("offline-count").textContent = "显示 " + visible.length + " / " + published.length + " 项" +
      (index < 0 ? " · 发布顺序" : " · 有效 " + (visible.length - missing) + " 项，缺测 " + missing + " 项排末尾");
    get("offline-table").scrollTop = 0;
  }

  provider.addEventListener("change", apply);
  sort.addEventListener("change", apply);
  get("offline-clear").addEventListener("click", () => {
    provider.selectedIndex = 0;
    sort.selectedIndex = 0;
    apply();
    get("offline-table").scrollLeft = 0;
  });

  body.addEventListener("click", event => {
    if (!(event.target instanceof Element) || dialog.open) return;
    const button = event.target.closest<HTMLButtonElement>("[data-pk-open]");
    if (!button) return;
    trigger = button;
    const first = byId.get(button.dataset.pkOpen!);
    const other = byId.get(button.dataset.partner!);
    pairs.replaceChildren();
    issue.hidden = Boolean(first && other);
    issue.textContent = "";
    if (!first || !other) {
      issue.textContent = button.dataset.issue || "本期未发布对应档位。";
    } else {
      for (const entry of [first, other]) {
        const item = document.createElement("article");
        item.dataset.pkRow = entry.row.id;
        const name = document.createElement("strong");
        name.textContent = entry.element.querySelector("[data-label]")!.textContent;
        const identity = document.createElement("code");
        identity.textContent = entry.row.id;
        const score = document.createElement("p");
        score.dataset.raw = entry.element.dataset.score!;
        score.textContent = "第 " + entry.rank + " 名 · " + entry.element.dataset.score;
        item.append(name, identity, score);
        pairs.append(item);
      }
    }
    dialog.showModal();
    close.focus();
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (dialog.open) return; // A later PK already owns this dialog.
    pairs.replaceChildren();
    if (trigger && trigger.isConnected) trigger.focus();
    trigger = null;
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing || dialog.open || !(event.target instanceof Element)) return;
    const item = event.target.closest("details");
    if (item?.open) {
      event.preventDefault();
      item.open = false;
      item.querySelector("summary")?.focus();
    }
  });
  apply();
  document.documentElement.classList.add("interactive");
}

export const offlineScript = "(" + verifyOfflineScores.toString() + ")();(" + initOffline.toString() + ")(" + selectOfflineRows.toString() + ");" +
  "(" + editOfflineNotes.toString() + ")(" + readOfflineReview.toString() + ");";
