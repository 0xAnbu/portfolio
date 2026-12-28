"use client";

import { ChevronDown, CircleDot, Fingerprint, Layers3, Network, Radio, RotateCcw, Waypoints } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { sections, type Section } from "@/data/portfolio";
import { record } from "./portfolio-events";

const icons = [CircleDot, Fingerprint, Network, Layers3, Waypoints, Radio] as const;
const anchors = [[-116,-49],[0,-49],[116,-49],[116,49],[0,49],[-116,49]] as const;
const edges = [[0,1],[1,2],[2,3],[3,4],[4,5],[5,0],[0,4],[1,3],[1,4]] as const;
const sceneWidth = 360, sceneHeight = 240, depth = 8;
const initialView = { pitch: 30, yaw: 0 } as const;
const radians = Math.PI / 180;
const rollCos = Math.cos(-5 * radians), rollSin = Math.sin(-5 * radians);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type View = { pitch: number; yaw: number };

function project({ pitch, yaw }: View) {
  const pitchCos = Math.cos(pitch * radians), pitchSin = Math.sin(pitch * radians);
  const yawCos = Math.cos(yaw * radians), yawSin = Math.sin(yaw * radians);
  // Orthographic: no perspective divide. At pitch 24–36° and yaw ±12°, the
  // 300×144 face projects within ±159 horizontally and ±101 vertically.
  // Center the face and its 8-unit extrusion together within the SVG viewport.
  function point([x,y]: readonly [number, number]) {
    const u = x * yawCos, v = y * pitchCos + x * yawSin * pitchSin;
    return [sceneWidth / 2 + u * rollCos - v * rollSin,
      (sceneHeight - depth) / 2 + u * rollSin + v * rollCos] as const;
  }
  const corners = ([[-150,-72],[150,-72],[150,72],[-150,72]] as const).map(point);
  const [a,b,c,d] = corners;
  const base = [a,b,c,[c[0],c[1]+depth],[d[0],d[1]+depth],d];
  return { face: corners.join(" "), base: base.join(" "), nodes: anchors.map(point) };
}

export default function Topology({ active }: { active: Section }) {
  const [opened, setOpened] = useState(false);
  const [hovered, setHovered] = useState<string>();
  const [focused, setFocused] = useState<Section>();
  const [view, setView] = useState<View>(initialView);
  const drawing = useMemo(() => project(view), [view]);
  const toggle = useRef<HTMLButtonElement>(null);
  const scene = useRef<HTMLElement>(null);
  const activeIndex = sections.findIndex(({ id }) => id === active);
  const previewIndex = sections.findIndex(({ id }) => id === (hovered ?? focused));

  useEffect(() => {
    const area = scene.current!;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    let lastX = NaN, lastY = NaN, inside = false;

    function leave() {
      if (!inside) return;
      inside = false;
      setHovered(undefined);
      setView(initialView);
    }

    function move({ clientX: x, clientY: y, pointerType, buttons, target }: PointerEvent) {
      if (pointerType !== "mouse" || buttons || (x === lastX && y === lastY)) return;
      lastX = x;
      lastY = y;
      // Only a new cursor position changes the preview, not layout moving under it.
      if (!(target instanceof Element) || !area.contains(target)) {
        leave();
        return;
      }
      inside = true;
      setHovered(target.closest<HTMLAnchorElement>(".topology-node")?.hash.slice(1));
      if (preference.matches) return;
      const { left, top, width, height } = area.getBoundingClientRect();
      const u = clamp((x - left) / width, 0, 1);
      const v = clamp((y - top) / height, 0, 1);
      setView({ pitch: initialView.pitch + 6 * (1 - 2 * v), yaw: 12 * (2 * u - 1) });
    }

    function updatePreference() {
      if (preference.matches) setView(initialView);
    }

    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);
    preference.addEventListener("change", updatePreference);
    return () => {
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
      preference.removeEventListener("change", updatePreference);
    };
  }, []);

  function reset() {
    setHovered(undefined);
    if (view.pitch !== initialView.pitch || view.yaw !== initialView.yaw) record("topology", active, "restaurar");
    setView(initialView);
  }

  function close() {
    setView(initialView);
    setHovered(undefined);
    setOpened(false);
  }

  return (
    <aside className="topology" data-expanded={opened} aria-label="Mapa del recorrido" onKeyDown={(event) => {
      if (event.key === "Escape" && opened && toggle.current?.offsetWidth) {
        close();
        toggle.current.focus();
      }
    }}>
      <button ref={toggle} className="topology-toggle" type="button" aria-expanded={opened} aria-controls="topology-body" onClick={() => {
        if (opened) close();
        else { record("topology", active, "mapa"); setOpened(true); }
      }}>
        <Waypoints size={18} aria-hidden="true" /><span>Mapa 3D</span><strong>{sections[activeIndex].label}</strong><ChevronDown size={16} aria-hidden="true" />
      </button>
      <div className="topology-body" id="topology-body">
        <header className="topology-header"><h2>Mapa de recorrido</h2></header>
        <nav ref={scene} className="topology-space" aria-label="Navegación por nodos">
          <svg className="topology-drawing" viewBox={`0 0 ${sceneWidth} ${sceneHeight}`} preserveAspectRatio="none" aria-hidden="true">
            <polygon className="plane-base" points={drawing.base} />
            <polygon className="topology-plane" points={drawing.face} />
            {edges.map(([a,b]) => <line key={`${a}-${b}`} className="plane-trace" data-related={a === activeIndex || b === activeIndex || a === previewIndex || b === previewIndex}
              x1={drawing.nodes[a][0]} y1={drawing.nodes[a][1]} x2={drawing.nodes[b][0]} y2={drawing.nodes[b][1]} />)}
          </svg>
          {sections.map(({ id, label }, i) => {
            const Icon = icons[i], [x,y] = drawing.nodes[i];
            return <a key={id} href={`#${id}`} className="topology-node" style={{ left: `${x / sceneWidth * 100}%`, top: `${y / sceneHeight * 100}%` }}
              aria-current={active === id ? "location" : undefined} data-hovered={hovered === id}
              onFocus={() => setFocused(id)} onBlur={() => setFocused(undefined)}
              onClick={() => { record("topology", id, "nodo"); close(); }}>
              <span className="node-glyph"><Icon size={20} aria-hidden="true" /></span>
              <span className="node-label">{label}</span>
            </a>;
          })}
        </nav>
        <div className="topology-status"><strong>{sections[activeIndex].label}</strong><p>{sections[activeIndex].context}</p></div>
      </div>
    </aside>
  );
}
