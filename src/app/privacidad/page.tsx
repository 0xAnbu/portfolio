import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import AnalyticsPreference from "@/components/analytics-preference";
import PageVisit from "@/components/portfolio-events";
import { profile } from "@/data/portfolio";
import { analyticsBlocked, visitorFromCookie } from "@/lib/portfolio-telemetry-ingress.mjs";

export const metadata: Metadata = { title: "Privacidad" };
export const dynamic = "force-dynamic";

export default async function Privacy() {
  const request = await headers();
  const days = Number(process.env.INTERACTIONS_RETENTION_DAYS) || 30;
  return (
    <main className="standalone">
      <PageVisit path="/privacidad" />
      <Link className="text-link" href="/" prefetch={false}>← Volver al portfolio</Link>
      <p className="eyebrow">INFORMACIÓN DEL SITIO</p>
      <h1>Privacidad</h1>
      <h2>Qué se registra</h2>
      <p>Si la activas, la analítica registra la IP completa, fecha y hora, ruta pública, sección, interacción, agente de usuario y origen de referencia sin ruta ni parámetros. Una cookie propia guarda únicamente un UUID aleatorio durante 90 días. Identifica un perfil de navegador, no a una persona.</p>
      <h2>Qué se mide</h2>
      <p>En el panel, una visita es una sesión de actividad: empieza con el primer evento o después de 30 minutos sin actividad registrada. Consultar una sección es una visualización automática, no una interacción deliberada. Seleccionar o manipular el mapa, abrir una ficha y seguir un enlace son acciones. No se registran pulsaciones, movimientos del puntero ni texto del formulario.</p>
      <AnalyticsPreference hasCookie={Boolean(visitorFromCookie(request.get("cookie")))} blocked={analyticsBlocked(request)} />
      <p>La analítica no se activa por defecto y respeta las señales Global Privacy Control y Do Not Track. Puedes retirar tu permiso y eliminar la cookie aquí; borrar la cookie en el navegador también impide reutilizar ese UUID. La elección de tema se guarda localmente y el área privada utiliza una cookie administrativa distinta.</p>
      <h2>Conservación y acceso</h2>
      <p>Los eventos dejan de mostrarse al cumplir {days} días y se eliminan durante la siguiente revisión horaria o al volver a arrancar el servicio. La información individual solo está disponible en el panel privado. El formulario, cuando está disponible, utiliza Resend para entregar el nombre, correo y mensaje al responsable del sitio.</p>
      <p>Responsable: {profile.name}. Para consultas sobre el tratamiento de datos, <a href={profile.linkedin} target="_blank" rel="noopener noreferrer">contacta por LinkedIn</a>.</p>
    </main>
  );
}
