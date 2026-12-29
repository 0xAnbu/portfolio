"use client";

// Mechanical key samples from Naresh Khatri's 3d-portfolio (0e969883), MIT.
import { useCallback, useEffect, useRef } from "react";

type Sound = "press" | "release";

function playSample(context: AudioContext, gain: GainNode, buffer: AudioBuffer) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(gain);
  source.onended = () => source.disconnect();
  source.start();
}

export function useKeyboardSounds() {
  const audio = useRef<{
    context: AudioContext; gain: GainNode; buffers: Partial<Record<Sound, AudioBuffer>>;
    pendingPress: boolean; unlock: () => void;
  } | null>(null);

  useEffect(() => {
    if (!window.AudioContext) return;
    const context = new AudioContext();
    const gain = context.createGain();
    gain.gain.value = .4;
    gain.connect(context.destination);
    const controller = new AbortController();
    const buffers: Partial<Record<Sound, AudioBuffer>> = {};
    const state = { context, gain, buffers, pendingPress: false, unlock };
    audio.current = state;

    function flushPress() {
      if (!state.pendingPress || !buffers.press || context.state !== "running") return;
      state.pendingPress = false;
      playSample(context, gain, buffers.press);
    }

    function stopListening() {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("pointerup", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    }

    function unlock(event?: Event) {
      if (event?.type === "pointerdown" && (event as PointerEvent).pointerType !== "mouse") return;
      if (context.state === "running") { stopListening(); flushPress(); }
      else void context.resume().then(() => { stopListening(); flushPress(); }, () => { /* Wait for another browser gesture. */ });
    }

    // A touch or pen becomes an activation on release, not on contact.
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("pointerup", unlock, true);
    window.addEventListener("keydown", unlock, true);
    context.addEventListener("statechange", flushPress);
    if (navigator.userActivation?.hasBeenActive) unlock();

    void Promise.all((["press", "release"] as const).map(async name => {
      const response = await fetch(`/assets/keycap-sounds/${name}.mp3`, { signal: controller.signal });
      if (!response.ok) throw new Error(`Keyboard sound: HTTP ${response.status}`);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (!controller.signal.aborted) {
        buffers[name] = buffer;
        if (name === "press") flushPress();
      }
    })).catch((error: unknown) => {
      if (!controller.signal.aborted) console.warn("Keyboard sounds unavailable", error);
    });

    return () => {
      controller.abort();
      stopListening();
      context.removeEventListener("statechange", flushPress);
      audio.current = null;
      gain.disconnect();
      void context.close();
    };
  }, []);

  return useCallback((sound: Sound) => {
    const state = audio.current;
    if (!state) return;
    if (sound === "release" && state.pendingPress) {
      state.pendingPress = false;
      return;
    }
    const buffer = state.buffers[sound];
    if (buffer && state.context.state === "running") {
      playSample(state.context, state.gain, buffer);
    } else if (sound === "press") {
      state.pendingPress = true;
      if (navigator.userActivation?.isActive) state.unlock();
    }
  }, []);
}
