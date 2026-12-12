import { useMemo, useRef, useState } from "react";
import { fileToLogoDataUrl, removeCustomLogo, setCustomLogo, type CustomProviderEntry } from "./custom-logos";
import { useUnsavedWarning } from "./use-unsaved-warning";
import styles from "./builder.module.css";

interface LogoStatus {
  state: "pending" | "saved" | "failed";
  message: string;
}

export function useProviderLogoWrites() {
  const writing = useRef<Promise<boolean> | null>(null);
  const [status, setStatus] = useState<LogoStatus | null>(null);
  const pending = status?.state === "pending";
  useUnsavedWarning(pending);

  const actions = useMemo(() => {
    function submit(provider: string, operation: string, save: () => Promise<void>) {
      if (writing.current) return;
      const target = `${operation}「${provider}」的 Logo`;
      setStatus({ state: "pending", message: `正在${target}…` });
      // Track the whole operation, including file reading before the storage lock is requested.
      writing.current = save().then(() => {
        setStatus({ state: "saved", message: `已${target}。` });
        return true;
      }).catch((issue: unknown) => {
        const reason = issue instanceof Error ? issue.message : String(issue);
        setStatus({ state: "failed", message: `${target} 失败。${reason}` });
        return false;
      }).finally(() => {
        writing.current = null;
      });
    }

    return {
      upload(provider: string, entry: CustomProviderEntry | null, input: HTMLInputElement) {
        const file = input.files?.[0];
        input.value = "";
        if (file) submit(provider, "更新", async () => setCustomLogo(provider, await fileToLogoDataUrl(file), entry));
      },
      remove(provider: string, entry: CustomProviderEntry) {
        submit(provider, "移除", () => removeCustomLogo(provider, entry));
      },
      pendingSaves: () => writing.current ? [writing.current] : [],
      dismiss: () => setStatus(null),
    };
  }, []);
  return useMemo(() => ({ ...actions, status, pending }), [actions, status, pending]);
}

export type ProviderLogoWrites = ReturnType<typeof useProviderLogoWrites>;

export function LogoWriteFeedback({ writes }: { writes: ProviderLogoWrites }) {
  const { status, pending } = writes;
  if (!status) return null;
  const failed = status.state === "failed";
  return <div data-testid="provider-logo-feedback" data-state={status.state}
    className={failed ? styles.error : styles.notice} role={failed ? "alert" : "status"}>
    <span>{status.message}</span>
    {!pending && <button type="button" className={styles.chipBtn} style={{ marginInlineStart: 8 }} onClick={writes.dismiss}>知道了</button>}
  </div>;
}
