// manifest.json (instalar la app en el celular) armado según el dominio de la liga.
// Antes se generaba al publicar, con las variables de cada proyecto de Vercel.
import { ligaDe } from "./_liga.js";

export function armarManifest(liga) {
  const nombre = liga?.nombre || "Liga";
  const color = liga?.color || "#1a3a2a";
  const icons = liga?.logoUrl
    ? [{ src: liga.logoUrl, sizes: "any", type: "image/png", purpose: "any maskable" }]
    : [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
      ];
  return {
    name: `${nombre} - Liga de Fútbol`,
    short_name: nombre,
    description: "Seguimiento de torneos, posiciones y estadísticas",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    theme_color: color,
    background_color: color,
    icons,
  };
}

export default async function handler(req, res) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  let liga = null;
  try {
    liga = await ligaDe(host, null);
  } catch (e) {
    console.error("No se pudo buscar la liga del dominio", host, e.message);
  }
  res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=600");
  res.status(200).send(JSON.stringify(armarManifest(liga), null, 2));
}
