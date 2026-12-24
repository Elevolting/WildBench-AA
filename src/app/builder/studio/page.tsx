import type { Metadata } from "next";

import { currentExample as example } from "../../../shared/catalog/ranking-snapshot-data";
import { Suspense } from "react";
import { StudioEntry } from "./studio-entry";
import styles from "../builder.module.css";

export const metadata: Metadata = {
  title: "自定义排榜工作台",
  description: "左编右看实时自定义榜单、坐标轴、品牌配色与 Logo，并导出 AA 风格图卡。",
};

function StudioOpening() {
  return <main id="studio-opening" className={styles.workspace}>
    <header className={styles.header}>
      <div className={styles.headerInner}><span className={styles.identity}>WildBench-AA · 野榜</span></div>
    </header>
    <section className={styles.headingBand} aria-labelledby="studio-opening-title">
      <div className={styles.heading}>
        <div>
          <div className={styles.sectionTitleRow}><span className={styles.sectionSquare} aria-hidden="true" />
            <h1 id="studio-opening-title">自定义工作台</h1>
          </div>
          <p role="status">正在打开工作台…</p>
        </div>
      </div>
    </section>
  </main>;
}

export default function StudioPage() {
  return <Suspense fallback={<StudioOpening />}><StudioEntry example={example} /></Suspense>;
}
