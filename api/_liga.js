/* global process */
// Busca qué liga corresponde a un dominio (lifhur.com, lifahur.com...).
// Lo usan las funciones de Vercel (api/pagina.js y api/manifest.js): así un solo
// proyecto de Vercel sirve todas las ligas, y sumar una liga nueva es cargarle
// su dominio en el panel (Ligas → editar → Sitio) y agregar el dominio en Vercel.
//
// Los datos de las ligas son de lectura pública, así que se leen con la API REST
// de Firestore sin usuario. El resultado queda guardado unos minutos en memoria.

const PROYECTO = "lifhur-b12e5";
const API_KEY = "AIzaSyBVf9moMKtRt_HoEEqhFinjjYvEnKf8Qmg"; // clave pública de la app web (la misma de src/firebase.js)
const BASE = `https://firestore.googleapis.com/v1/projects/${PROYECTO}/databases/(default)/documents`;
const MINUTOS_CACHE = 5;
const cache = new Map();

export function limpiarDominio(host) {
  return String(host || "").toLowerCase().split(":")[0].replace(/^www\./, "");
}

// Valores de Firestore REST → valores comunes
function valor(v) {
  if (!v) return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(valor);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, valor(x)]));
  return undefined;
}

function aLiga(docRest) {
  const d = Object.fromEntries(Object.entries(docRest.fields || {}).map(([k, x]) => [k, valor(x)]));
  const id = docRest.name.split("/").pop();
  const conf = d.configuracion || {};
  const sitio = d.sitio || {};
  const nombre = sitio.nombreCorto || conf.nombre || d.nombre || "Liga";
  return {
    id,
    nombre,
    nombreCompleto: d.nombre || nombre,
    color: conf.colorPrincipal || "#1a3a2a", // barra del celular = color Principal (header)
    logoUrl: conf.logoUrl || d.logoUrl || "",
    // Colores de adentro de la app (los mismos que arma App.jsx), para que arranque sin parpadeo
    cfg: {
      nombre: conf.nombre || d.nombre || "LifHur",
      color: conf.colorPrincipal || "#1a3a2a",
      acento: conf.colorAcento || "#4ade80",
      suave: conf.colorFondo || "#f0fdf4",
      logoUrl: conf.logoUrl || d.logoUrl || null,
      jugadores: sitio.jugadores || "nombre",
    },
  };
}

async function porDominio(dominio) {
  const r = await fetch(`${BASE}:runQuery?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "ligas" }],
        where: { fieldFilter: { field: { fieldPath: "sitio.dominios" }, op: "ARRAY_CONTAINS", value: { stringValue: dominio } } },
        limit: 1,
      },
    }),
  });
  if (!r.ok) throw new Error("Firestore " + r.status);
  const filas = await r.json();
  const fila = filas.find(f => f.document);
  return fila ? aLiga(fila.document) : null;
}

async function porId(id) {
  const r = await fetch(`${BASE}/ligas/${encodeURIComponent(id)}?key=${API_KEY}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Firestore " + r.status);
  return aLiga(await r.json());
}

// Liga del dominio. Si el dominio no está cargado en ninguna liga (por ejemplo, el
// sitio de prueba de Vercel), usa VITE_LIGA_ID de las variables del proyecto, o LifHur.
// ?liga=<id> en la dirección fuerza una liga (sirve para probar en el sitio de prueba).
export async function ligaDe(host, ligaForzada) {
  const dominio = limpiarDominio(host);
  const clave = (ligaForzada || "") + "|" + dominio;
  const guardada = cache.get(clave);
  if (guardada && guardada.vence > Date.now()) return guardada.liga;

  let liga = null;
  if (ligaForzada) liga = await porId(ligaForzada);
  if (!liga && dominio) liga = await porDominio(dominio);
  if (!liga) liga = await porId(process.env.VITE_LIGA_ID || "lifhur");
  cache.set(clave, { liga, vence: Date.now() + MINUTOS_CACHE * 60 * 1000 });
  return liga;
}
