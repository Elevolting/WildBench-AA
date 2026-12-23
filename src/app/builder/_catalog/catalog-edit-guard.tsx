import { useRef, useState } from "react";
import { DiscardDialog } from "../editor-dialog";

export function changedCatalogField(form: HTMLFormElement | null): HTMLElement | null {
  if (!form) return null;
  for (const field of form.elements) {
    if (field instanceof HTMLSelectElement && field.dataset.initialMode && field.value !== field.dataset.initialMode) return field;
    if (field instanceof HTMLInputElement && (field.validity.badInput || field.dataset.purposePending === "true")) return field;
    if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
      && field.value.trim() !== field.defaultValue.trim()) return field;
  }
  return null;
}

interface PendingExit {
  field: HTMLElement;
  forms: HTMLFormElement[];
  proceed: () => void;
  current?: () => boolean;
}

export type CatalogEditGuard = ReturnType<typeof useCatalogEditGuard>;

export function useCatalogEditGuard(idPrefix: string, message: string) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState<PendingExit | null>(null);

  const colorRef = useRef<HTMLFormElement>(null);
  const scoreRef = useRef<HTMLFormElement>(null);

  function review(forms: (HTMLFormElement | null)[], proceed: () => void, current?:()=>boolean) {
    if(current && !current())return;
    const open = forms.filter(form => form !== null);
    if (open.some(form => form.getAttribute("aria-busy") === "true")) return;
    for (const form of open) {
      const field = changedCatalogField(form);
      if (field) {
        setPending({ field, forms: open, proceed, current });
        return;
      }
    }
    proceed();
  }

  function leave(proceed: () => void, current?:()=>boolean) {
    review([formRef.current, colorRef.current, scoreRef.current], proceed, current);
  }

  function leaveScore(proceed: () => void) {
    review([scoreRef.current], proceed);
  }

  function leaveForm(proceed: () => void) {
    review([formRef.current], proceed);
  }

  const confirmation = pending && <DiscardDialog idPrefix={idPrefix} message={message}
    onContinue={() => {
      setPending(null);
      requestAnimationFrame(() => { if(!pending.current || pending.current())pending.field.focus(); });
    }}
    onDiscard={() => {
      setPending(null);
      if(pending.current && !pending.current())return;
      pending.forms.forEach(form => form.reset());
      pending.proceed();
    }} />;

  return { formRef, colorRef, scoreRef, leave, leaveForm, leaveScore, confirmation };
}

export function useDescriptionGuard() {
  return useCatalogEditGuard("studio-model-library-discard", "模型卡还有未保存的修改。放弃后将恢复已保存的内容。");
}
