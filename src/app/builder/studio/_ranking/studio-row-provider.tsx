import { RANKING_TEXT_LIMITS } from "../../../../shared/ranking";
import { useLabelField, providerIssue, type LabelField } from "../../_leaderboards/model-label-drafts";
import { ProviderCapsuleField } from "../../provider-capsule-picker";
import styles from "../../builder.module.css";

interface ProviderProps {
  id: string;
  ariaLabel?: string;
  compact?: boolean;
  field: LabelField;
  onCommit: (provider: string) => void;
}

export function StudioRowProvider({ id, ariaLabel, compact, field, onCommit }: ProviderProps) {
  const { value, original, draft, change, discard } = useLabelField(field, "provider");
  const error = draft && providerIssue(draft.text, original, value);
  const errorId = `${id}-error`;

  function submit(input: string) {
    if (providerIssue(input, original, value)) return;
    if (input.trim() !== value) onCommit(input.trim());
    discard();
  }

  return <>
    <ProviderCapsuleField id={id} ariaLabel={ariaLabel} compact={compact}
      value={draft?.text ?? value} maxLength={RANKING_TEXT_LIMITS.provider}
      errorId={error ? errorId : undefined} onChange={change} onCommit={submit}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape" && draft) {
          event.preventDefault();
          event.stopPropagation();
          discard();
        }
      }} />
    {error && <small id={errorId} className={styles.error}>{error}</small>}
  </>;
}
