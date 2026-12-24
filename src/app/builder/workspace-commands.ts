export const destinations = [
  { page: "builder", label: "榜单总览", id: "library-back", href: "/builder", terms: "首页 排名 overview ranking" },
  { page: "charts", label: "图表库", id: "builder-chart-library", href: "/builder/charts", terms: "图形 charts" },
  { page: "studio", label: "自定义工作台", id: "builder-studio-nav", href: "/builder/studio", terms: "单榜 矩阵 studio" },
  { page: "models", label: "模型卡库", id: "builder-model-library-nav", href: "/builder/models", terms: "厂商 图标 models" },
] as const;

export type Destination = typeof destinations[number];

export function commandsFor(query: string) {
  const terms = query.trim().normalize("NFKC").toLowerCase().split(/\s+/);
  return destinations.filter(({ label, terms: aliases }) =>
    terms.every(term => (label + " " + aliases).includes(term)));
}

export function commandBlocked(busy: boolean, dirty: boolean, editing: boolean, modal: boolean) {
  if (modal) return "请先关闭当前对话框。";
  if (busy) return "正在处理修改或跳转，请稍后再试。";
  if (dirty) return "请先保存或处理未完成的编辑。";
  if (editing) return "请先结束当前输入，再打开命令。";
  return "";
}

export function commandKey(key: string, composing: boolean, repeat: boolean, inSearch: boolean) {
  if (composing) return "compose";
  if (key === "Escape") return repeat ? "ignore" : "close";
  if (inSearch && key === "ArrowDown") return repeat ? "ignore" : "results";
  if (key === "Enter" && (repeat || inSearch)) return "ignore";
  if (key === " " && repeat && !inSearch) return "ignore";
  return "native";
}
