"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import styles from "./model-library.module.css";

interface SectionLink {
  id: string;
  label: string;
}

export function modelLibrarySectionId(id: string): string {
  return `studio-model-library-section-${id}`;
}

function scrollBoundary(root: HTMLElement | null): number {
  if (root) return root.getBoundingClientRect().top + 8;
  const header = document.getElementById("studio-model-library-page")?.previousElementSibling;
  return (header?.getBoundingClientRect().bottom ?? 0) + 12;
}

export function ModelLibraryNavigator({ sections, scrollRoot }: {
  sections: readonly SectionLink[];
  scrollRoot: RefObject<HTMLDivElement | null> | null;
}) {
  const [active, setActive] = useState("");
  const [scrubbing, setScrubbing] = useState("");
  const scrubController = useRef<AbortController | null>(null);
  const rail = useRef<HTMLElement>(null);

  useEffect(() => () => scrubController.current?.abort(), []);

  useEffect(() => {
    const root = scrollRoot?.current ?? null;
    const scrollTarget = root ?? window;
    let queued = 0;
    function updateActiveSection() {
      queued = 0;
      const border = scrollBoundary(root) + 2;
      let closest = sections[0]?.id ?? "";
      for (const { id } of sections) {
        const heading = document.getElementById(modelLibrarySectionId(id));
        if (!heading || heading.getBoundingClientRect().top > border) break;
        closest = id;
      }
      setActive(closest);
    }
    function scheduleUpdate() {
      if (!queued) queued = window.requestAnimationFrame(updateActiveSection);
    }
    scheduleUpdate();
    scrollTarget.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      scrollTarget.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.cancelAnimationFrame(queued);
    };
  }, [scrollRoot, sections]);

  function jumpTo(id: string) {
    const heading = document.getElementById(modelLibrarySectionId(id));
    if (!heading) return;
    const root = scrollRoot?.current ?? null;
    const distance = heading.getBoundingClientRect().top - scrollBoundary(root);
    if (root) root.scrollBy({ top: distance, behavior: "instant" });
    else window.scrollBy({ top: distance, behavior: "instant" });
    setActive(id);
  }

  function startScrub(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    const button = event.target instanceof Element && event.target.closest<HTMLButtonElement>("[data-section-jump]");
    if (!button) return;
    const id = button.dataset.sectionJump;
    if (!id) return;
    event.preventDefault();
    button.focus({ preventScroll: true });
    setScrubbing(id);
    jumpTo(id);
    const { pointerId, currentTarget } = event;
    const buttons = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>("[data-section-jump]"));
    let selected = id;
    scrubController.current?.abort();
    const controller = new AbortController();
    scrubController.current = controller;
    const options = { signal: controller.signal };
    window.addEventListener("pointermove", pointer => {
      if (pointer.pointerId !== pointerId) return;
      const target = buttons.find(item => item.getBoundingClientRect().bottom >= pointer.clientY) ?? buttons.at(-1);
      const destination = target?.dataset.sectionJump;
      if (!target || !destination || selected === destination) return;
      selected = destination;
      target.focus({ preventScroll: true });
      setScrubbing(destination);
      jumpTo(destination);
    }, options);
    function finish() {
      controller.abort();
      scrubController.current = null;
      setScrubbing("");
    }
    window.addEventListener("pointerup", pointer => { if (pointer.pointerId === pointerId) finish(); }, options);
    window.addEventListener("pointercancel", pointer => { if (pointer.pointerId === pointerId) finish(); }, options);
    window.addEventListener("blur", finish, options);
  }

  function step(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const offset = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!offset && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? sections.length - 1 : Math.min(sections.length - 1, Math.max(0, index + offset));
    const target = sections[next];
    rail.current?.querySelectorAll<HTMLButtonElement>("[data-section-jump]")[next]?.focus({ preventScroll: true });
    jumpTo(target.id);
  }

  return <nav ref={rail} id="studio-model-library-section-nav" aria-label="模型库分类导航" className={styles.sectionRail}
    onPointerDown={startScrub}>
    {sections.map(({ id, label }, index) => <button key={id} id={`studio-model-library-jump-${id}`} type="button"
      aria-label={label} aria-controls={modelLibrarySectionId(id)} aria-current={active === id ? "location" : undefined}
      data-section-jump={id} data-scrubbing={scrubbing === id ? "" : undefined}
      onKeyDown={event => step(event, index)} onClick={event => { if (event.detail === 0) jumpTo(id); }}>
      <span className={styles.railTick} aria-hidden="true" />
      <span className={styles.railLabel} aria-hidden="true">{label}</span>
    </button>)}
  </nav>;
}
