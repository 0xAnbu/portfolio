"use client";

import dynamic from "next/dynamic";
import { ChevronDown, Keyboard as KeyboardIcon, RotateCcw, Waypoints } from "lucide-react";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { sections, type Section } from "@/data/portfolio";
import { record } from "./portfolio-events";
import type { SceneStatus } from "./keyboard/keyboard";

const Keyboard = dynamic(() => import("./keyboard/keyboard"), { ssr: false });

class SceneBoundary extends Component<{ children: ReactNode; onFailure: () => void }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function Topology({ active }: { active: Section }) {
  const [opened, setOpened] = useState(false);
  const [status, setStatus] = useState<SceneStatus>("loading");
  const [preview, setPreview] = useState<Section>();
  const toggle = useRef<HTMLButtonElement>(null);
  const reset = useRef<() => boolean>(null);
  const stopNavigation = useRef<(() => void) | null>(null);
  const section = sections.find(({ id }) => id === active)!;
  const info = sections.find(({ id }) => id === preview) ?? section;

  useEffect(() => () => { stopNavigation.current?.(); }, []);

  function close() {
    setPreview(undefined);
    setOpened(false);
  }

  function choose(id: Section) {
    record("topology", id, "nodo");
    close();
    stopNavigation.current?.();
    // Measure after the mobile card closes and update the fragment once
    // aligned, so native anchor scrolling cannot interrupt the animation.
    const frame = requestAnimationFrame(() => {
      stopNavigation.current = null;
      const target = document.getElementById(id);
      if (!target) return;
      const root = document.documentElement;
      const from = window.scrollY;
      const padding = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
      const to = Math.max(0, Math.min(root.scrollHeight - window.innerHeight, from + target.getBoundingClientRect().top - padding));
      const jump = (top: number) => window.scrollTo({ top, behavior: "instant" });
      const finish = () => {
        target.focus({ preventScroll: true });
        if (location.hash !== `#${id}`) location.hash = id;
      };
      if (Math.abs(to - from) < 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        jump(to);
        finish();
        return;
      }

      let previous: number | undefined;
      let elapsed = 0;
      let frameId = requestAnimationFrame(step);
      function step(now: number) {
        // A slow frame must not turn the rest of the animation into a jump.
        if (previous !== undefined) elapsed += Math.min(now - previous, 64);
        previous = now;
        const progress = Math.min(1, elapsed / 550);
        if (progress) jump(from + (to - from) * progress * progress * (3 - 2 * progress));
        if (progress === 1) { cleanup(); finish(); }
        else frameId = requestAnimationFrame(step);
      }
      function cleanup() {
        window.removeEventListener("wheel", cancel, true);
        window.removeEventListener("pointerdown", cancel, true);
        window.removeEventListener("popstate", cancel);
        window.removeEventListener("hashchange", cancel);
        window.removeEventListener("keydown", cancelOnKey);
        stopNavigation.current = null;
      }
      function cancel() { cancelAnimationFrame(frameId); cleanup(); }
      function cancelOnKey(event: KeyboardEvent) {
        if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " ", "Escape"].includes(event.key)) cancel();
      }
      window.addEventListener("wheel", cancel, { capture: true, passive: true });
      window.addEventListener("pointerdown", cancel, true);
      window.addEventListener("popstate", cancel);
      window.addEventListener("hashchange", cancel);
      window.addEventListener("keydown", cancelOnKey);
      stopNavigation.current = cancel;
    });
    stopNavigation.current = () => cancelAnimationFrame(frame);
  }

  return <aside className="topology" data-expanded={opened} aria-label="Mapa del recorrido" onKeyDown={event => {
    if (event.key === "Escape" && opened && toggle.current?.offsetWidth) {
      close();
      toggle.current.focus();
    }
  }}>
    <button ref={toggle} className="topology-toggle" type="button" aria-expanded={opened} aria-controls="topology-body" onClick={() => {
      if (opened) close();
      else { record("topology", active, "mapa"); setOpened(true); }
    }}>
      <Waypoints size={18} aria-hidden="true" /><span>Mapa 3D</span><strong>{section.label}</strong><ChevronDown size={16} aria-hidden="true" />
    </button>
    <div className="topology-body" id="topology-body">
      <header className="topology-header"><h2>Mapa de recorrido</h2>
        <button className="topology-reset" type="button" disabled={status !== "ready"} onClick={() => {
          if (reset.current?.()) record("topology", active, "restaurar");
        }}><RotateCcw size={16} aria-hidden="true" /> Restablecer vista</button>
      </header>
      <div className="topology-space" data-scene={status} aria-label="Teclado 3D del portfolio">
        {status === "loading" && <div className="topology-loader" role="status">
          <span className="topology-loader-mark"><KeyboardIcon size={28} aria-hidden="true" /></span>
          <span>Cargando teclado 3D…</span>
        </div>}
        {status !== "failed" && <SceneBoundary onFailure={() => setStatus("failed")}>
          <Keyboard active={active} onStatus={setStatus} resetRef={reset} onPreview={setPreview}
            onRotate={() => record("topology", active, "arrastre")}
            onChoose={choose} />
        </SceneBoundary>}
        <nav className="topology-links" aria-label="Secciones del portfolio">
          {sections.map(({ id, label }) => <a key={id} href={`#${id}`} className="topology-node"
            aria-current={active === id ? "location" : undefined} onFocus={() => setPreview(id)} onBlur={() => setPreview(undefined)}
            onClick={() => { record("topology", id, "nodo"); close(); }}>{label}</a>)}
        </nav>
      </div>
      <div className="topology-status"><strong>{info.label}</strong><p>{info.context}</p></div>
    </div>
  </aside>;
}
