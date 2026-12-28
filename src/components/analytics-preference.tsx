"use client";

import { useState } from "react";
import { record } from "./portfolio-events";

export default function AnalyticsPreference({ hasCookie, blocked }: { hasCookie: boolean; blocked: boolean }) {
  const [allowed, setAllowed] = useState(hasCookie);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function change(choice: "on" | "off") {
    setBusy(true);
    try {
      const save = () => fetch("/api/interactions", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ choice }),
      });
      // Serialize preference changes across tabs of the same origin when supported.
      const response = await (navigator.locks ? navigator.locks.request("portfolio-analytics-choice", save) : save());
      if (!response.ok) throw new Error("Preferencia no guardada");
      const enabled = choice === "on";
      setAllowed(enabled);
      document.documentElement.dataset.analytics = choice;
      if (enabled) record("visit", undefined, undefined, "/privacidad");
      setNotice(enabled ? "Analítica activada." : "Analítica desactivada y cookie eliminada.");
    } catch { setNotice("No se pudo guardar la preferencia. Inténtalo de nuevo."); }
    finally { setBusy(false); }
  }

  return <section className="analytics-preference" id="preferencias" aria-labelledby="analytics-preference-heading">
    <h2 id="analytics-preference-heading">Tu preferencia</h2>
    <p>{blocked ? "La analítica no está disponible en esta sesión por su configuración de privacidad o administración." : allowed ? "La analítica está activada en este navegador." : "La analítica está desactivada. Activarla es opcional."}</p>
    <div><button type="button" className="pill primary" disabled={blocked || allowed || busy} onClick={() => void change("on")}>Permitir analítica</button>
      <button type="button" className="pill" disabled={!allowed || busy} onClick={() => void change("off")}>Desactivar y quitar cookie</button></div>
    <p role="status">{notice}</p>
  </section>;
}
