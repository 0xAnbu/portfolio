import type { Metadata } from "next";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import ElasticCursor from "@/components/elastic-cursor";
import { profile } from "@/data/portfolio";
import { analyticsBlocked, visitorFromCookie } from "@/lib/portfolio-telemetry-ingress.mjs";
import "./globals.css";

const title = `${profile.name} · Seguridad ofensiva`;
const description = "Pentesting, seguridad de infraestructura e investigación de controles para agentes de IA. Trayectoria, credenciales y proyectos públicos de Javier Palacios Botejara.";

export const metadata: Metadata = {
  title: { default: title, template: `%s · ${profile.name}` },
  description,
  authors: [{ name: profile.name }],
  openGraph: { type: "website", locale: "es_ES", title, description },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const request = await headers();
  const analytics = !analyticsBlocked(request) && visitorFromCookie(request.get("cookie")) ? "on" : "off";
  return (
    <html lang="es" data-analytics={analytics} suppressHydrationWarning>
      <body><ThemeProvider attribute="data-theme" defaultTheme="system" enableSystem><ElasticCursor />{children}</ThemeProvider></body>
    </html>
  );
}
