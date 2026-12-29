"use client";

import { ChibiScene, type ChibiSceneApi, type ScenePointerEvent } from "@chibi3d/runtime";
import { gsap } from "gsap";
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from "react";
import type { Section } from "@/data/portfolio";
import { cameraPosition, keyboardScale, keyboardScene, resolveAsset, restOrientation } from "./scene";
import { useKeyboardSounds } from "./use-keyboard-sounds";

const viewAxes = new Matrix4().lookAt(new Vector3(...cameraPosition), new Vector3(), new Vector3(0, 1, 0));
const horizontal = new Vector3(0, 1, 0).transformDirection(viewAxes);
const vertical = new Vector3(1, 0, 0).transformDirection(viewAxes);
const turn = 2 * Math.PI;
const canvasStyle = { position: "absolute", inset: 0, width: "100%", height: "100%" } as const;

type Gesture = { id: number; x: number; y: number; key?: Section; moved: boolean };
export type SceneStatus = "loading" | "ready" | "failed";

type Props = {
  active: Section;
  resetRef: Ref<() => boolean>;
  onStatus: (status: SceneStatus) => void;
  onPreview: (section?: Section) => void;
  onChoose: (section: Section) => void;
  onRotate: () => void;
};

export default function Keyboard({ active, resetRef, onStatus, onPreview, onChoose, onRotate }: Props) {
  const [scene] = useState(keyboardScene);
  const [hover, setHover] = useState<Section>();
  const [pressed, setPressed] = useState<Section>();
  const [introKey, setIntroKey] = useState<Section | null>();
  const [ready, setReady] = useState(false);
  const [reduced, setReduced] = useState(false);
  const playSound = useKeyboardSounds();
  const lastSound = useRef<Section | undefined>(undefined);
  const lastGlow = useRef<Partial<Record<Section, number>> | null>(null);
  const api = useRef<ChibiSceneApi>(null);
  const area = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const animation = useRef<gsap.core.Tween | null>(null);
  const intro = useRef<gsap.core.Timeline | null>(null);
  const introStarted = useRef(false);
  const size = useRef({ width: 1, height: 1 });
  const [motion] = useState(() => ({
    current: restOrientation.clone(), origin: new Quaternion(), yaw: new Quaternion(), pitch: new Quaternion(), euler: new Euler(),
  }));

  function applyRotation() {
    const { x, y, z } = motion.euler.setFromQuaternion(motion.current);
    api.current?.setNodeTransform(scene.boardId, { rotation: [x, y, z] });
  }

  function stopIntro(restore = false) {
    if (!intro.current) return;
    intro.current.kill();
    intro.current = null;
    setIntroKey(undefined);
    if (restore) {
      motion.current.copy(restOrientation);
      applyRotation();
    }
  }

  const syncMotion = useEffectEvent((reduce: boolean) => {
    setReduced(reduce);
    if (reduce) stopIntro(true);
  });

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => syncMotion(media.matches);
    // Read the media query on mount and whenever the system setting changes.
    const frame = requestAnimationFrame(sync);
    media.addEventListener("change", sync);
    return () => { cancelAnimationFrame(frame); media.removeEventListener("change", sync); };
  }, []);

  useEffect(() => {
    const element = area.current!;
    function resize() {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      size.current = { width, height };
      const scale = keyboardScale(width / height);
      api.current?.setNodeTransform(scene.boardId, { scale: [scale, scale, scale] });
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, [ready, scene]);

  useEffect(() => () => { animation.current?.kill(); }, []);

  const playIntro = useEffectEvent(() => {
    if (introStarted.current) return;
    introStarted.current = true;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Animate the scene directly: no pointer events, navigation or key sounds.
    const spin = { angle: 0 };
    const timeline = gsap.timeline({
      onComplete: () => {
        intro.current = null;
        motion.current.copy(restOrientation);
        applyRotation();
        setIntroKey(undefined);
      },
    });
    intro.current = timeline;
    setIntroKey(null);
    const spinDuration = 1.15;
    const keyBeat = .085;
    timeline.to(spin, { angle: turn, duration: spinDuration, ease: "power2.inOut", onUpdate: () => {
      motion.yaw.setFromAxisAngle(horizontal, spin.angle);
      motion.current.copy(motion.yaw).multiply(restOrientation);
      applyRotation();
    } });
    scene.keys.forEach(({ id }, index) => {
      timeline.call(() => setIntroKey(id), [], spinDuration + index * keyBeat);
    });
    timeline.call(() => setIntroKey(null), [], spinDuration + scene.keys.length * keyBeat);
  });

  useEffect(() => {
    if (!ready) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      playIntro();
    });
    observer.observe(area.current!);
    return () => { observer.disconnect(); intro.current?.kill(); };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    const current = api.current;
    if (!current) return;
    const previous = lastGlow.current ??= {};
    for (const key of scene.keys) {
      const manual = key.id === pressed || key.id === hover;
      const glow = introKey !== undefined ? (key.id === introKey ? .7 : 0) : manual ? .7 : key.id === active ? .3 : 0;
      const before = previous[key.id] ?? 0;
      if (glow === before) continue;
      if ((glow > 0) !== (before > 0)) {
        current.transitionNodeTo(key.nodeId, glow > 0 ? key.pressedStateId : "base", {
          duration: reduced ? 0 : introKey !== undefined ? .045 : .1, ease: "easeInOut",
        });
      }
      current.setMaterial(key.materialId, { emissive: key.color, emissiveIntensity: glow });
      previous[key.id] = glow;
    }
  }, [active, hover, pressed, ready, reduced, introKey, scene]);

  useEffect(() => {
    if (lastSound.current === hover) return;
    if (lastSound.current) playSound("release");
    if (hover) playSound("press");
    lastSound.current = hover;
  }, [hover, playSound]);

  function preview(id?: Section) {
    setHover(id);
    onPreview(id);
  }

  function finish() {
    const ended = gesture.current;
    gesture.current = null;
    if (ended && area.current?.hasPointerCapture(ended.id)) area.current.releasePointerCapture(ended.id);
    setPressed(undefined);
    return ended;
  }

  useImperativeHandle(resetRef, () => () => {
    finish();
    preview();
    stopIntro();
    animation.current?.kill();
    animation.current = null;
    if (Math.abs(motion.current.dot(restOrientation)) >= 1 - 1e-10) return false;
    if (reduced) {
      motion.current.copy(restOrientation);
      applyRotation();
    } else {
      const origin = motion.current.clone();
      const progress = { t: 0 };
      animation.current = gsap.to(progress, { t: 1, duration: .6, ease: "power2.inOut",
        onUpdate: () => { motion.current.slerpQuaternions(origin, restOrientation, progress.t); applyRotation(); },
        onComplete: () => { animation.current = null; },
      });
    }
    return true;
  });

  function start(event: ReactPointerEvent<HTMLDivElement>) {
    if (!ready || !event.isPrimary || event.button !== 0) return;
    introStarted.current = true;
    stopIntro();
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  }

  function move(event: PointerEvent) {
    const held = gesture.current;
    if (!held || held.id !== event.pointerId) return;
    const dx = event.clientX - held.x, dy = event.clientY - held.y;
    if (!held.moved) {
      if (Math.hypot(dx, dy) < 8) return;
      if (event.pointerType === "touch" && Math.abs(dy) > Math.abs(dx)) { finish(); return; }
      held.moved = true;
      animation.current?.kill();
      animation.current = null;
      motion.origin.copy(motion.current);
      preview();
      setPressed(undefined);
      area.current?.setPointerCapture(event.pointerId);
    }
    const { width, height } = size.current;
    motion.yaw.setFromAxisAngle(horizontal, turn * dx / width);
    motion.pitch.setFromAxisAngle(vertical, turn * dy / height);
    motion.current.copy(motion.yaw).multiply(motion.pitch).multiply(motion.origin);
    applyRotation();
  }

  function release(event: PointerEvent, cancelled: boolean) {
    const pending = gesture.current;
    if (pending?.id !== event.pointerId) return;
    if (pending.moved && !cancelled) move(event);
    const held = finish()!;
    if (cancelled) return;
    if (held.moved) onRotate();
    else if (held.key && Math.hypot(event.clientX - held.x, event.clientY - held.y) < 8) {
      playSound("press");
      preview();
      onChoose(held.key);
    }
  }

  const trackPoint = useEffectEvent(move);
  const endGesture = useEffectEvent(release);
  const interrupt = useEffectEvent(() => { finish(); preview(); });
  useEffect(() => {
    if (!ready) return;
    // Chibi raycasts on the canvas. Track the host gesture even when the
    // pointer crosses the edge of that canvas before release.
    const track = (event: PointerEvent) => trackPoint(event);
    const up = (event: PointerEvent) => endGesture(event, false);
    const cancel = (event: PointerEvent) => endGesture(event, true);
    const blur = () => interrupt();
    window.addEventListener("pointermove", track, { passive: true, capture: true });
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointermove", track, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", blur);
    };
  }, [ready]);

  function keyPointer(event: ScenePointerEvent) {
    if (gesture.current?.moved) return;
    const key = scene.keys.find(key => key.nodeId === event.nodeId);
    if (!key) return;
    if (event.type === "hoverEnter" && event.pointerType === "mouse") preview(key.id);
    else if (event.type === "hoverExit" && event.pointerType === "mouse" && !gesture.current) preview();
    else if (event.type === "pointerDown" && gesture.current?.id === event.pointerId) {
      gesture.current.key = key.id;
      setPressed(key.id);
    }
  }

  return <div ref={area} className="topology-live" aria-hidden="true" data-intro={introKey !== undefined ? introKey ?? "turn" : undefined}
    onPointerDownCapture={start}
    onPointerLeave={() => { if (!gesture.current?.moved) preview(); }}>
    <ChibiScene document={scene.doc} resolveAsset={resolveAsset} api={api} style={canvasStyle}
      transparent orthographic orbit={false} scrollProgress={0} autoStart={false} lazy dpr={1}
      pointerTargets={scene.targets} onPointerEvent={keyPointer}
      onLoad={() => { setReady(true); onStatus("ready"); }}
      onError={() => onStatus("failed")} onEvent={event => { if (event.type === "contextLost") onStatus("failed"); }} />
  </div>;
}
