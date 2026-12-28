"use client";

import { ChevronDown, CircleDot, Fingerprint, Layers3, Network, Radio, RotateCcw, Waypoints } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { sections, type Section } from "@/data/portfolio";
import { record } from "./portfolio-events";

const icons = [CircleDot, Fingerprint, Network, Layers3, Waypoints, Radio] as const;
const points = [[17,30],[50,30],[83,30],[83,70],[50,70],[17,70]] as const;
const edges = [[0,1],[1,2],[2,3],[3,4],[4,5],[5,0],[0,4],[1,3],[1,4]] as const;
const initialView = { pitch: 18, yaw: 0 };
const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type Gesture = { id: number; x: number; y: number; pitch: number; yaw: number; moved: boolean };

export default function Topology({ active }: { active: Section }) {
  const [opened, setOpened] = useState(false);
  const [hovered, setHovered] = useState<Section>();
  const [focused, setFocused] = useState<Section>();
  const toggle = useRef<HTMLButtonElement>(null);
  const stage = useRef<HTMLElement>(null);
  const schedule = useRef<() => void>(() => {});
  const motion = useRef({ view: { ...initialView }, parallax: { pitch: 0, yaw: 0 }, gesture: null as Gesture | null, suppressClick: false, reduced: false });
  const current = focused ?? hovered ?? active;
  const currentIndex = sections.findIndex(({ id }) => id === current);
  const activeIndex = sections.findIndex(({ id }) => id === active);

  useEffect(() => {
    const area = stage.current!;
    const plane = area.querySelector<HTMLElement>(".topology-plane")!;
    const pins = area.querySelectorAll<HTMLElement>(".plane-pin");
    const nodes = area.querySelectorAll<HTMLAnchorElement>(".topology-node");
    const lines = area.querySelectorAll<SVGLineElement>(".plane-trace");
    const state = motion.current;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    function draw() {
      frame = 0;
      if (!area.clientWidth) return;
      plane.style.setProperty("--pitch", `${limit(state.view.pitch + state.parallax.pitch, 10, 26)}deg`);
      plane.style.setProperty("--yaw", `${limit(state.view.yaw + state.parallax.yaw, -12, 12)}deg`);
      const areaRect = area.getBoundingClientRect();
      const cellWidth = areaRect.width / 3, cellHeight = areaRect.height / 2;
      // Project the anchors, not the controls: labels and hit areas stay in screen space.
      const projected = Array.from(pins, (pin, i) => {
        const rect = pin.getBoundingClientRect();
        const halfWidth = nodes[i].offsetWidth / 2 + 5;
        const halfHeight = nodes[i].offsetHeight / 2 + 5;
        // Reserve disjoint screen-space cells even at the combined rotation limits.
        const col = i < 3 ? i : 5 - i, row = i < 3 ? 0 : 1;
        return [limit(rect.x - areaRect.x, col * cellWidth + halfWidth, (col + 1) * cellWidth - halfWidth),
          limit(rect.y - areaRect.y, row * cellHeight + halfHeight, (row + 1) * cellHeight - halfHeight)];
      });
      nodes.forEach((node, i) => {
        const [x,y] = projected[i];
        node.style.left = `${x}px`;
        node.style.top = `${y}px`;
      });
      lines.forEach((line, i) => {
        const [a,b] = edges[i];
        line.setAttribute("x1", String(projected[a][0])); line.setAttribute("y1", String(projected[a][1]));
        line.setAttribute("x2", String(projected[b][0])); line.setAttribute("y2", String(projected[b][1]));
      });
    }
    function queue() { if (!frame) frame = requestAnimationFrame(draw); }
    function preferences() {
      state.reduced = preference.matches;
      if (state.reduced) state.parallax = { pitch: 0, yaw: 0 };
      queue();
    }
    schedule.current = queue;
    preferences();
    preference.addEventListener("change", preferences);
    const resize = new ResizeObserver(queue);
    resize.observe(area);
    return () => { resize.disconnect(); preference.removeEventListener("change", preferences); cancelAnimationFrame(frame); };
  }, []);

  function start(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const state = motion.current;
    state.suppressClick = false;
    state.gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, ...state.view, moved: false };
  }
  function move(event: PointerEvent<HTMLElement>) {
    const state = motion.current;
    const gesture = state.gesture;
    if (gesture?.id === event.pointerId) {
      if (event.pointerType === "mouse" && !event.buttons) { state.gesture = null; return; }
      const x = event.clientX - gesture.x, y = event.clientY - gesture.y;
      if (!gesture.moved) {
        if (event.pointerType === "touch" && Math.abs(y) > Math.abs(x) && Math.abs(y) > 8) { state.gesture = null; return; }
        if (Math.hypot(x, y) < 8) return;
        gesture.moved = true;
        state.suppressClick = true;
        state.parallax = { pitch: 0, yaw: 0 };
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      state.view.pitch = limit(gesture.pitch - (event.pointerType === "touch" ? 0 : y / 12), 10, 26);
      state.view.yaw = limit(gesture.yaw + x / 12, -12, 12);
      schedule.current();
    } else if (event.pointerType === "mouse" && !event.buttons && !state.reduced) {
      const rect = event.currentTarget.getBoundingClientRect();
      state.parallax.pitch = 2 - 4 * (event.clientY - rect.top) / rect.height;
      state.parallax.yaw = 3 * (2 * (event.clientX - rect.left) / rect.width - 1);
      schedule.current();
    }
  }
  function end(event: PointerEvent<HTMLElement>, complete: boolean) {
    const state = motion.current;
    const gesture = state.gesture;
    if (gesture?.id !== event.pointerId) return;
    state.gesture = null;
    if (!gesture.moved) return;
    if (complete) record("topology", active, "arrastre");
    else { state.view = { pitch: gesture.pitch, yaw: gesture.yaw }; schedule.current(); }
  }
  function reset() {
    const { view } = motion.current;
    if (view.pitch !== initialView.pitch || view.yaw !== initialView.yaw) record("topology", active, "restaurar");
    motion.current.view = { ...initialView };
    motion.current.parallax = { pitch: 0, yaw: 0 };
    schedule.current();
  }

  return (
    <aside className="topology" data-expanded={opened} aria-label="Mapa del recorrido" onKeyDown={(event) => {
      if (event.key === "Escape" && opened && toggle.current?.offsetWidth) {
        setOpened(false);
        toggle.current.focus();
      }
    }}>
      <button ref={toggle} className="topology-toggle" type="button" aria-expanded={opened} aria-controls="topology-body" onClick={() => {
        if (!opened) record("topology", active, "mapa");
        setOpened(!opened);
      }}>
        <Waypoints size={18} aria-hidden="true" /><span>Mapa 3D</span><strong>{sections[activeIndex].label}</strong><ChevronDown size={16} aria-hidden="true" />
      </button>
      <div className="topology-body" id="topology-body">
        <header className="topology-header"><h2>Mapa de recorrido</h2><button className="topology-reset" type="button" onClick={reset}><RotateCcw size={16} aria-hidden="true" /> Restaurar vista</button></header>
        <nav ref={stage} className="topology-space" aria-label="Navegación por nodos" onPointerDown={start} onPointerMove={move}
          onPointerUp={event => end(event, true)} onPointerCancel={event => end(event, false)}
          onLostPointerCapture={event => { if (event.target === event.currentTarget) end(event, false); }}
          onDragStart={event => event.preventDefault()} onPointerLeave={() => {
            setHovered(undefined);
            motion.current.parallax = { pitch: 0, yaw: 0 };
            schedule.current();
          }} onClickCapture={event => {
            if (event.detail && motion.current.suppressClick) { event.preventDefault(); event.stopPropagation(); }
          }}>
          <div className="topology-plane" aria-hidden="true">
            <div className="plane-base" /><div className="plane-rim" />
            {points.map(([x,y]) => <i key={`${x}-${y}`} className="plane-pin" style={{ left: `${x}%`, top: `${y}%` }} />)}
          </div>
          <svg className="plane-paths" aria-hidden="true">
            {edges.map(([a,b]) => <line key={`${a}-${b}`} className="plane-trace" data-related={a === activeIndex || b === activeIndex || a === currentIndex || b === currentIndex}
              x1={`${points[a][0]}%`} y1={`${points[a][1]}%`} x2={`${points[b][0]}%`} y2={`${points[b][1]}%`} />)}
          </svg>
          {sections.map(({ id, label }, i) => {
            const Icon = icons[i];
            return <a key={id} href={`#${id}`} className="topology-node" style={{ left: `${points[i][0]}%`, top: `${points[i][1]}%` }} aria-current={active === id ? "location" : undefined}
              onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(id); }}
              onFocus={() => setFocused(id)} onBlur={() => setFocused(undefined)}
              onClick={() => { record("topology", id, "nodo"); setOpened(false); setHovered(undefined); }}>
              <span className="node-glyph"><Icon size={20} aria-hidden="true" /></span>
              <span className="node-label">{label}</span>
            </a>;
          })}
        </nav>
        <div className="topology-status"><strong>{sections[currentIndex].label}</strong><p>{sections[currentIndex].context}</p></div>
      </div>
    </aside>
  );
}
