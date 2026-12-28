"use client";

import { useId, useRef, useState, type FormEvent } from "react";

type PortfolioContactProps = {
  enabled: boolean;
  track: (target: "formulario" | "enviado") => void;
};

const SEND_ERROR = "No se pudo enviar el mensaje. Inténtalo de nuevo más tarde.";

export default function PortfolioContact({ enabled, track }: PortfolioContactProps) {
  const id = useId();
  const started = useRef(false);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");

  if (!enabled) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const fullName = String(fields.get("fullName") ?? "").trim();
    const email = String(fields.get("email") ?? "").trim();
    const message = String(fields.get("message") ?? "").trim();

    if (fullName.length < 2 || message.length < 10) {
      setStatus("Escribe al menos 2 caracteres en el nombre y 10 en el mensaje, sin contar los espacios en los extremos.");
      form.querySelector<HTMLElement>(fullName.length < 2 ? '[name="fullName"]' : '[name="message"]')?.focus();
      return;
    }

    submitting.current = true;
    setPending(true);
    setStatus("Enviando mensaje…");
    try {
      const response = await fetch("/api/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, email, message }),
      });
      if (!response.ok) {
        if (response.status === 429) {
          setStatus("Demasiados intentos. Espera un momento antes de volver a intentarlo.");
        } else if (response.status === 400) {
          setStatus("Revisa el nombre, el correo y el mensaje.");
        } else {
          setStatus(SEND_ERROR);
        }
        return;
      }
    } catch {
      setStatus(SEND_ERROR);
      return;
    } finally {
      submitting.current = false;
      setPending(false);
    }

    form.reset();
    setStatus("Mensaje enviado. ¡Gracias por escribir!");
    track("enviado");
  }

  return (
    <>
      <form
        className="contact-form"
        aria-label="Formulario de contacto"
        aria-busy={pending}
        action="/api/send"
        method="post"
        onChange={() => {
          if (started.current) return;
          started.current = true;
          track("formulario");
        }}
        onSubmit={submit}
      >
        <label htmlFor={`${id}-name`}>Nombre</label>
        <input id={`${id}-name`} name="fullName" autoComplete="name" minLength={2} maxLength={100} required readOnly={pending} />
        <label htmlFor={`${id}-email`}>Correo electrónico</label>
        <input id={`${id}-email`} name="email" type="email" autoComplete="email" maxLength={254} required readOnly={pending} />
        <label htmlFor={`${id}-message`}>Mensaje</label>
        <textarea id={`${id}-message`} name="message" rows={5} minLength={10} maxLength={3000} required readOnly={pending} />
        <button type="submit" disabled={pending}>{pending ? "Enviando…" : "Enviar mensaje"}</button>
      </form>
      <p className="form-status" role="status">{status}</p>
    </>
  );
}
