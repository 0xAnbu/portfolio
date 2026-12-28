import Link from "next/link";

export default function NotFound() {
  return <main className="standalone"><p className="eyebrow">ERROR 404</p><h1>Página no encontrada</h1><p>La dirección solicitada no está disponible.</p><Link className="pill primary" href="/" prefetch={false}>Volver al inicio</Link></main>;
}
