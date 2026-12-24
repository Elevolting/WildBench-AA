import controls from "../builder.module.css";
import styles from "./library.module.css";

type Props = {
  prefix: string;
  cancel: () => void;
  apply: () => void;
  locked: boolean;
  canApply: boolean;
  label: string;
};

export function ChartEditorActions({ prefix, cancel, apply, locked, canApply, label }: Props) {
  return <div className={styles.jsonEditorActions}>
    <button type="button" id={prefix + "-cancel"} className={controls.chipBtn} disabled={locked} onClick={cancel}>取消</button>
    <button type="button" id={prefix + "-apply"} className={controls.presetApplyBtn}
      disabled={locked || !canApply} onClick={apply}>{label}</button>
  </div>;
}
