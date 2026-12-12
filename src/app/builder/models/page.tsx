import type { Metadata } from "next";

import { ModelLibraryBrowser } from "../model-library-browser";
import { WorkspaceHeader, WorkspaceMain } from "../workspace-header";
import builderStyles from "../builder.module.css";
import styles from "../model-library.module.css";

export const metadata: Metadata = {
  title: "模型卡预设库",
  description: "浏览模型和 Agent 预设、查阅版本与来源，管理自己的模型卡。",
};

export default function ModelLibraryPage() {
  return <WorkspaceMain className={builderStyles.workspace}>
    <WorkspaceHeader current="models" actions={null} />
    <section id="studio-model-library-page" className={styles.libraryPage}>
      <h1 className={styles.libraryTitle}>模型卡预设库</h1>
      <ModelLibraryBrowser onSelect={null} />
    </section>
  </WorkspaceMain>;
}
