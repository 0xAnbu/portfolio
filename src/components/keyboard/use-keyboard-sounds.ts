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
  const audio = useRef<{ context: AudioContext; gain: GainNode; buffers: Partial<Record<Sound, AudioBuffer>> } | null>(null);

  useEffect(() => {
    if (!window.AudioContext) return;
    const context = new AudioContext();
    const gain = context.createGain();
    gain.gain.value = .4;
    gain.connect(context.destination);
    const controller = new AbortController();
    const buffers: Partial<Record<Sound, AudioBuffer>> = {};
    audio.current = { context, gain, buffers };

    function stopListening() {
      window.removeEventListener("pointerup", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    }

    function unlock() {
      if (context.state === "running") stopListening();
      else void context.resume().then(stopListening, () => { /* Wait for another browser gesture. */ });
    }

    // A touch or pen becomes an activation on release, not on contact.
    window.addEventListener("pointerup", unlock, true);
    window.addEventListener("keydown", unlock, true);
    if (navigator.userActivation?.hasBeenActive) unlock();

    void Promise.all((["press", "release"] as const).map(async name => {
      const response = await fetch(`/assets/keycap-sounds/${name}.mp3`, { signal: controller.signal });
      if (!response.ok) throw new Error(`Keyboard sound: HTTP ${response.status}`);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (!controller.signal.aborted) buffers[name] = buffer;
    })).catch((error: unknown) => {
      if (!controller.signal.aborted) console.warn("Keyboard sounds unavailable", error);
    });

    return () => {
      controller.abort();
      stopListening();
      audio.current = null;
      gain.disconnect();
      void context.close();
    };
  }, []);

  return useCallback((sound: Sound) => {
    const state = audio.current;
    if (!state) return;
    const buffer = state.buffers[sound];
    if (!buffer) return;
    if (state.context.state === "running") playSample(state.context, state.gain, buffer);
    else if (navigator.userActivation?.isActive) {
      void state.context.resume().then(() => {
        if (audio.current === state) playSample(state.context, state.gain, buffer);
      }, () => { /* Respect audio blocked by the browser. */ });
    }
  }, []);
}
