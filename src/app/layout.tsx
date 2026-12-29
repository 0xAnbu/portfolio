import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import ElasticCursor from "@/components/elastic-cursor";
import { profile } from "@/data/portfolio";
import "./globals.css";

const title = `${profile.name} · Seguridad ofensiva`;
const description = "Pentesting, seguridad de infraestructura e investigación de controles para agentes de IA. Trayectoria, credenciales y proyectos públicos de Javier Palacios Botejara.";

export const metadata: Metadata = {
  title: { default: title, template: `%s · ${profile.name}` },
  description,
  authors: [{ name: profile.name }],
  openGraph: { type: "website", locale: "es_ES", title, description },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body><ThemeProvider attribute="data-theme" defaultTheme="system" enableSystem><ElasticCursor />{children}</ThemeProvider></body>
    </html>
  );
}
