/* global process */
// Devuelve la página de la app (index.html) con los datos de la liga del dominio:
// nombre de la pestaña, color, ícono para instalarla en el celular (también en iPhone)
// y la liga ya resuelta (window.__LIGA__), así la app arranca sin buscarla.
// vercel.json manda acá todas las direcciones de la app; los archivos (js, css,
// íconos, index.html) se sirven directo, sin pasar por esta función.
import { readFile } from "fs/promises";
import path from "path";
import { ligaDe } from "./_liga.js";

// index.html va incluido en la función (vercel.json → functions.includeFiles), así no
// se pide por internet (en los sitios de prueba Vercel pediría iniciar sesión).
let htmlGuardado = null;
async function leerIndex(proto, host) {
  if (htmlGuardado) return htmlGuardado;
  try {
    htmlGuardado = await readFile(path.join(process.cwd(), "dist", "index.html"), "utf8");
  } catch {
    const r = await fetch(`${proto}://${host}/index.html`);
    return r.text();
  }
  return htmlGuardado;
}

const DEFECTO = { id: "", nombre: "Liga", color: "#1a3a2a", logoUrl: "/icon-512.png" };

function escaparHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function armarPagina(html, liga) {
  const l = liga || DEFECTO;
  const datos = liga ? JSON.stringify({ id: liga.id, cfg: liga.cfg }).replace(/</g, "\\u003c") : "null";
  return html
    .replaceAll("__LIGA_NOMBRE__", escaparHtml(l.nombre))
    .replaceAll("__LIGA_COLOR__", escaparHtml(l.color))
    .replaceAll("__LIGA_ICONO__", escaparHtml(l.logoUrl || "/icon-512.png"))
    .replace("window.__LIGA__ = null;", `window.__LIGA__ = ${datos};`);
}

export default async function handler(req, res) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const proto = req.headers["x-forwarded-proto"] || "https";
  const url = new URL(req.url, `${proto}://${host}`);

  const html = await leerIndex(proto, host);

  let liga = null;
  try {
    liga = await ligaDe(host, url.searchParams.get("liga"));
  } catch (e) {
    console.error("No se pudo buscar la liga del dominio", host, e.message);
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  // En el borde de Vercel se guarda unos minutos; cada publicación nueva lo renueva
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=600");
  res.status(200).send(armarPagina(html, liga));
}
