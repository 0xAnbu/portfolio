"use client";

// ElasticCursor adapted from Naresh Khatri's 3d-portfolio (0e969883), MIT;
// see LICENSE. Keep the magnetic wrap with a shorter, bounded follower.
import { gsap } from "gsap";
import { useEffect, useRef } from "react";

const size = 50;
const clamp = (n: number, max: number) => Math.max(-max, Math.min(n, max));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const controls = "a[href], button:enabled, summary";
const excluded = ".topology, .topology-fallback";
const magneticProperties = "--magnet-x,--magnet-y";
const nativeCursor = "input, textarea, select, [contenteditable], [data-no-custom-cursor]";

export default function ElasticCursor() {
  const blob = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const jellyEl = blob.current!, dotEl = dot.current!;
    const allowed = matchMedia("(min-width: 769px) and (prefers-reduced-motion: no-preference)");
    const body = document.documentElement;
    const cursor = { x: 0, y: 0 };
    const jelly = { x: 0, y: 0, w: size, h: size, radius: size / 2, sx: 1, sy: 1 };
    const target = { element: null as HTMLElement | null, base: null as DOMRect | null, x: 0, y: 0 };
    let visible = false;
    const returning = new Set<HTMLElement>();
    gsap.set([jellyEl, dotEl], { xPercent: -50, yPercent: -50 });
    const paint = {
      x: gsap.quickSetter(jellyEl, "x", "px"), y: gsap.quickSetter(jellyEl, "y", "px"),
      w: gsap.quickSetter(jellyEl, "width", "px"), h: gsap.quickSetter(jellyEl, "height", "px"),
      radius: gsap.quickSetter(jellyEl, "borderRadius", "px"), angle: gsap.quickSetter(jellyEl, "rotate", "deg"),
      sx: gsap.quickSetter(jellyEl, "scaleX"), sy: gsap.quickSetter(jellyEl, "scaleY"),
      dotX: gsap.quickSetter(dotEl, "x", "px"), dotY: gsap.quickSetter(dotEl, "y", "px"),
    };

    function clearPull(element: HTMLElement) {
      element.removeAttribute("data-magnetic-target");
      element.style.removeProperty("--magnet-x");
      element.style.removeProperty("--magnet-y");
    }

    function release() {
      const element = target.element;
      if (!element) return;
      returning.add(element);
      gsap.to(element, { "--magnet-x": "0px", "--magnet-y": "0px", duration: .38, ease: "power2.out", overwrite: "auto",
        onComplete: () => { returning.delete(element); clearPull(element); } });
      target.element = null;
      target.base = null;
      target.x = target.y = 0;
    }

    function render() {
      paint.dotX(cursor.x);
      paint.dotY(cursor.y);
      let angle = 0;
      if (target.element && target.base) {
        const { x, y, width, height } = target.base;
        const cx = x + width / 2, cy = y + height / 2;
        const dx = cursor.x - cx, dy = cursor.y - cy;
        target.x = lerp(target.x, clamp(dx * .254, 7.2), .37);
        target.y = lerp(target.y, clamp(dy * .254, 7.2), .37);
        target.element.style.setProperty("--magnet-x", `${target.x}px`);
        target.element.style.setProperty("--magnet-y", `${target.y}px`);
        jelly.x = lerp(jelly.x, cx + target.x + clamp(dx * .088, 5.2), .36);
        jelly.y = lerp(jelly.y, cy + target.y + clamp(dy * .088, 5.2), .36);
        jelly.w = lerp(jelly.w, width + 13, .36);
        jelly.h = lerp(jelly.h, height + 13, .36);
        jelly.radius = lerp(jelly.radius, 12, .36);
        jelly.sx = lerp(jelly.sx, 1, .5);
        jelly.sy = lerp(jelly.sy, 1, .5);
        dotEl.style.opacity = "0";
      } else {
        const dx = cursor.x - jelly.x, dy = cursor.y - jelly.y;
        const distance = Math.hypot(dx, dy);
        const lag = Math.min(distance * .48, 24);
        const trail = distance ? lag / distance : 0;
        const stretch = lag / 135;
        angle = Math.atan2(dy, dx) * 180 / Math.PI;
        jelly.x = cursor.x - dx * trail;
        jelly.y = cursor.y - dy * trail;
        jelly.w = lerp(jelly.w, size, .6);
        jelly.h = lerp(jelly.h, size, .6);
        jelly.radius = lerp(jelly.radius, size / 2, .6);
        jelly.sx = 1 + stretch;
        jelly.sy = 1 - stretch * .55;
        dotEl.style.opacity = "1";
      }
      paint.x(jelly.x); paint.y(jelly.y); paint.w(jelly.w); paint.h(jelly.h);
      paint.radius(jelly.radius); paint.angle(angle); paint.sx(jelly.sx); paint.sy(jelly.sy);
    }

    function hide() {
      if (!visible) return;
      visible = false;
      body.removeAttribute("data-elastic-pointer");
      gsap.ticker.remove(render);
      release();
    }

    function move(event: PointerEvent) {
      if (!allowed.matches || event.pointerType !== "mouse" || !(event.target instanceof Element) || event.target.closest(nativeCursor)) {
        hide();
        return;
      }
      cursor.x = event.clientX;
      cursor.y = event.clientY;
      if (!visible) {
        visible = true;
        jelly.x = cursor.x;
        jelly.y = cursor.y;
        jelly.w = jelly.h = size;
        jelly.radius = size / 2;
        jelly.sx = jelly.sy = 1;
        body.setAttribute("data-elastic-pointer", "");
        gsap.ticker.add(render);
      }
    }

    function over(event: PointerEvent) {
      if (!allowed.matches || event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
      const source = event.target;
      const candidate = source.closest(nativeCursor) ? null : source.closest<HTMLElement>(controls);
      const element = candidate?.closest(excluded) && !candidate.matches(".topology-reset") ? null : candidate;
      if (element === target.element) return;
      release();
      if (!element) return;
      gsap.killTweensOf(element, magneticProperties);
      returning.delete(element);
      clearPull(element);
      target.element = element;
      target.base = element.getBoundingClientRect();
      element.setAttribute("data-magnetic-target", "");
    }

    function scroll() {
      if (!target.element) return;
      const rect = target.element.getBoundingClientRect();
      rect.x -= target.x;
      rect.y -= target.y;
      target.base = rect;
    }

    window.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerover", over);
    document.documentElement.addEventListener("pointerleave", hide);
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    allowed.addEventListener("change", hide);
    return () => {
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerover", over);
      document.documentElement.removeEventListener("pointerleave", hide);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
      allowed.removeEventListener("change", hide);
      hide();
      release();
      for (const element of returning) {
        gsap.killTweensOf(element, magneticProperties);
        clearPull(element);
      }
    };
  }, []);

  return <div className="elastic-cursor" aria-hidden="true"><div ref={blob} className="elastic-blob" /><div ref={dot} className="elastic-dot" /></div>;
}
