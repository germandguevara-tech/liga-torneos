// Compartir la tabla o una fecha como imagen (para WhatsApp, Instagram, etc.).
// Se dibuja en un canvas: arriba la liga con sus colores, después el torneo, la zona y
// la categoría, la tabla o los partidos, y abajo la dirección del sitio.
// Los escudos se piden a /api/escudo (los sirve este mismo sitio; ver api/escudo.js).
import { colorDeFila } from "./utils/tablaPosiciones";

export const ANCHO = 1080;
export const FUENTE = `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
export const dia = iso => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${DIAS[new Date(y, m - 1, d).getDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
};

// ── Escudos ─────────────────────────────────────────────────────────────────
const cache = new Map();
export function cargarEscudo(url) {
  if (!url) return Promise.resolve(null);
  // Solo se guardan los que cargaron: si uno tarda o falla, la próxima vez se vuelve a pedir
  if (cache.has(url)) return Promise.resolve(cache.get(url));
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => { cache.set(url, img); resolve(img); };
    img.onerror = () => resolve(null);
    // Los que son de este mismo sitio (el ícono por defecto) van directo
    img.src = url.startsWith("/") ? url : `/api/escudo?u=${encodeURIComponent(url)}`;
    setTimeout(() => resolve(img.complete && img.naturalWidth ? img : null), 10000);
  });
}
export async function escudosDe(clubes) {
  const m = new Map();
  await Promise.all(clubes.filter(Boolean).map(async c => m.set(c.docId || c.nombre, await cargarEscudo(c.logoUrl))));
  return m;
}
const iniciales = n => (n || "?").split(" ").filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");

export function dibujarEscudo(ctx, club, img, cx, cy, r) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath();
  if (img) {
    // El escudo entero, sin recortar, en el lugar del círculo
    const k = Math.min((r * 2) / img.width, (r * 2) / img.height);
    const w = img.width * k, h = img.height * k;
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    ctx.restore();
    return;
  } else {
    ctx.fillStyle = "#dcfce7"; ctx.fill();
    ctx.fillStyle = "#166534"; ctx.font = `700 ${Math.round(r * 0.75)}px ${FUENTE}`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(iniciales(club?.nombre), cx, cy + 1);
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(0,0,0,0.08)"; ctx.lineWidth = 2; ctx.stroke();
}

// Texto que no pasa de un ancho (le pone "…")
export function recortar(ctx, texto, max) {
  if (ctx.measureText(texto).width <= max) return texto;
  let t = texto;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

// Nombre de la categoría para mostrar en grande: "2014" → "Categoría 2014"
export const textoCategoria = n => /^\d/.test((n || "").trim()) ? `Categoría ${n.trim()}` : (n || "").trim();

// Achica la letra hasta que el texto entre (y si aun así no entra, le pone "…")
export function textoAjustado(ctx, texto, max, peso, tam, minimo) {
  let t = tam;
  do { ctx.font = `${peso} ${t}px ${FUENTE}`; } while (ctx.measureText(texto).width > max && (t -= 2) >= minimo);
  return recortar(ctx, texto, max);
}

// ── Encabezado y pie ───────────────────────────────────────────────────────
// La categoría va en grande; abajo, la zona y el torneo. Sin categoría, la zona en grande.
const ALTO_ENC = 270, ALTO_PIE = 90;
function encabezado(ctx, { cfg, titulo, subtitulo, detalle }) {
  const grande = detalle ? textoCategoria(detalle) : titulo;
  const chico = (detalle ? [titulo, subtitulo] : [subtitulo]).filter(Boolean).join(" · ");
  ctx.fillStyle = cfg.color || "#1a3a2a";
  ctx.fillRect(0, 0, ANCHO, ALTO_ENC);
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillStyle = cfg.acento || "#4ade80";
  ctx.font = `800 34px ${FUENTE}`;
  ctx.fillText((cfg.nombre || "").toUpperCase(), 60, 74);
  ctx.fillStyle = "#fff";
  ctx.fillText(textoAjustado(ctx, grande, ANCHO - 120, 800, 84, 48), 60, 164);
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fillText(textoAjustado(ctx, chico, ANCHO - 120, 600, 38, 28), 60, 226);
}
function pie(ctx, alto, cfg) {
  ctx.fillStyle = "#f0fdf4";
  ctx.fillRect(0, alto - ALTO_PIE, ANCHO, ALTO_PIE);
  ctx.fillStyle = "#166534";
  ctx.font = `600 28px ${FUENTE}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(`Más en ${location.host.replace(/^www\./, "")}`, ANCHO / 2, alto - ALTO_PIE / 2);
  ctx.fillStyle = cfg.acento || "#4ade80";
  ctx.fillRect(0, alto - ALTO_PIE, ANCHO, 4);
}

function nuevoCanvas(alto) {
  const c = document.createElement("canvas");
  c.width = ANCHO; c.height = alto;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, ANCHO, alto);
  return [c, ctx];
}

// ── Tabla de posiciones ────────────────────────────────────────────────────
// tabla: filas de calcularTabla (nombre, pts, pj, g, e, p, gf, gc, dg, descuento, logoUrl)
export async function imagenTabla({ cfg, titulo, subtitulo, detalle, tabla, colores }) {
  const FILA = 76, CAB = 64;
  const alto = ALTO_ENC + 30 + CAB + tabla.length * FILA + 40 + ALTO_PIE;
  const [canvas, ctx] = nuevoCanvas(alto);
  const escudos = await escudosDe(tabla);
  encabezado(ctx, { cfg, titulo, subtitulo, detalle });

  // Centro de cada columna (GF, GC y DG más separadas: entran tres cifras)
  const X = { Pts: 590, PJ: 650, G: 704, E: 756, P: 808, GF: 870, GC: 942, DG: 1012 };
  const cols = Object.entries(X);
  let y = ALTO_ENC + 30;
  ctx.fillStyle = "#dcfce7";
  ctx.fillRect(30, y, ANCHO - 60, CAB);
  ctx.fillStyle = "#166534"; ctx.font = `700 26px ${FUENTE}`; ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("#", 50, y + CAB / 2);
  ctx.fillText("Club", 150, y + CAB / 2);
  ctx.textAlign = "center";
  cols.forEach(([t, x]) => ctx.fillText(t, x, y + CAB / 2));
  y += CAB;

  tabla.forEach((f, i) => {
    const color = colorDeFila(i, colores);
    ctx.fillStyle = color?.fondo || (i % 2 ? "#fafafa" : "#fff");
    ctx.fillRect(30, y, ANCHO - 60, FILA);
    if (color) { ctx.fillStyle = color.barra; ctx.fillRect(30, y, 8, FILA); }
    ctx.fillStyle = "#e5e7eb"; ctx.fillRect(30, y + FILA - 1, ANCHO - 60, 1);
    const cy = y + FILA / 2;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#9ca3af"; ctx.font = `600 28px ${FUENTE}`; ctx.textAlign = "left";
    ctx.fillText(String(i + 1), 52, cy);
    dibujarEscudo(ctx, f, escudos.get(f.docId), 118, cy, 24);
    ctx.fillStyle = "#111827"; ctx.font = `700 29px ${FUENTE}`;
    ctx.fillText(recortar(ctx, f.nombre || "", 395), 152, cy);
    ctx.textAlign = "center";
    // Los puntos; si tiene descuento, va debajo, chiquito y en rojo
    const conDesc = f.descuento > 0;
    ctx.font = `800 31px ${FUENTE}`; ctx.fillStyle = "#111827";
    ctx.fillText(String(f.pts), X.Pts, conDesc ? cy - 9 : cy);
    if (conDesc) {
      ctx.fillStyle = "#dc2626"; ctx.font = `700 17px ${FUENTE}`;
      ctx.fillText(`−${f.descuento} pts`, X.Pts, cy + 20);
    }
    ctx.font = `500 28px ${FUENTE}`; ctx.fillStyle = "#374151";
    [[f.pj, X.PJ], [f.g, X.G], [f.e, X.E], [f.p, X.P], [f.gf, X.GF], [f.gc, X.GC]].forEach(([v, x]) => ctx.fillText(String(v ?? 0), x, cy));
    ctx.font = `700 28px ${FUENTE}`;
    ctx.fillStyle = f.dg > 0 ? "#15803d" : f.dg < 0 ? "#dc2626" : "#374151";
    ctx.fillText(`${f.dg > 0 ? "+" : ""}${f.dg}`, X.DG, cy);
    y += FILA;
  });
  ctx.fillStyle = "#9ca3af"; ctx.font = `500 21px ${FUENTE}`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.fillText(recortar(ctx, "PJ jugados · G ganados · E empatados · P perdidos · GF goles a favor · GC en contra · DG diferencia", ANCHO - 80), 40, y + 22);
  pie(ctx, alto, cfg);
  return canvas;
}

// ── Una fecha ──────────────────────────────────────────────────────────────
// partidos: los de la fecha (con libres); clubes: para nombres y escudos
export async function imagenFecha({ cfg, titulo, subtitulo, detalle, jornada, partidos, clubes }) {
  const reales = partidos.filter(p => !p.esLibre);
  const libres = partidos.filter(p => p.esLibre);
  const FILA = 110, CAB = 80;
  const alto = ALTO_ENC + 30 + CAB + reales.length * FILA + (libres.length ? 80 : 0) + 30 + ALTO_PIE;
  const [canvas, ctx] = nuevoCanvas(alto);
  const club = (id, nombre) => clubes.find(c => c.docId === id) || { docId: id, nombre };
  const lista = reales.flatMap(p => [club(p.localId, p.localNombre), club(p.visitanteId, p.visitanteNombre)]);
  const escudos = await escudosDe(lista);
  encabezado(ctx, { cfg, titulo, subtitulo, detalle });

  // Día más común de la fecha
  const cuenta = {};
  reales.forEach(p => { if (p.fecha) cuenta[p.fecha] = (cuenta[p.fecha] || 0) + 1; });
  const diaFecha = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0]?.[0] || "";

  let y = ALTO_ENC + 30;
  ctx.fillStyle = "#dcfce7"; ctx.fillRect(30, y, ANCHO - 60, CAB);
  ctx.fillStyle = "#111827"; ctx.font = `800 36px ${FUENTE}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(`Fecha ${jornada}${diaFecha ? " · " + dia(diaFecha) : ""}`, ANCHO / 2, y + CAB / 2);
  y += CAB;

  reales.forEach((p, i) => {
    const L = club(p.localId, p.localNombre), V = club(p.visitanteId, p.visitanteNombre);
    ctx.fillStyle = i % 2 ? "#fafafa" : "#fff"; ctx.fillRect(30, y, ANCHO - 60, FILA);
    ctx.fillStyle = "#e5e7eb"; ctx.fillRect(30, y + FILA - 1, ANCHO - 60, 1);
    const cy = y + FILA / 2;
    ctx.textBaseline = "middle";
    // Local: nombre a la derecha, pegado al escudo
    ctx.font = `700 30px ${FUENTE}`; ctx.fillStyle = "#111827";
    ctx.textAlign = "right"; ctx.fillText(recortar(ctx, L.nombre || "", 300), 400, cy);
    dibujarEscudo(ctx, L, escudos.get(L.docId || L.nombre), 444, cy, 26);
    ctx.textAlign = "left"; ctx.fillText(recortar(ctx, V.nombre || "", 300), 680, cy);
    dibujarEscudo(ctx, V, escudos.get(V.docId || V.nombre), 636, cy, 26);
    // Resultado o "vs"
    ctx.textAlign = "center";
    if (p.jugado) {
      ctx.fillStyle = "#f0fdf4"; ctx.fillRect(490, cy - 32, 100, 64);
      ctx.fillStyle = p.perdidoAmbos ? "#dc2626" : "#111827"; ctx.font = `800 36px ${FUENTE}`;
      ctx.fillText(p.perdidoAmbos ? "W-W" : `${p.golesLocal}-${p.golesVisitante}`, 540, cy);
      if (p.wo) { ctx.fillStyle = "#b45309"; ctx.font = `700 18px ${FUENTE}`; ctx.fillText("W.O.", 540, cy + 44); }
    } else {
      const otro = p.postergado ? "Postergado" : p.fechaReprogramada ? dia(p.fechaReprogramada) : (p.fecha && p.fecha !== diaFecha ? dia(p.fecha) : "");
      ctx.fillStyle = "#9ca3af"; ctx.font = `600 28px ${FUENTE}`;
      ctx.fillText("vs", 540, otro ? cy - 12 : cy);
      if (otro) { ctx.fillStyle = "#b45309"; ctx.font = `600 18px ${FUENTE}`; ctx.fillText(otro, 540, cy + 18); }
    }
    if (p.esInterzonal) { ctx.fillStyle = "#6d28d9"; ctx.font = `700 18px ${FUENTE}`; ctx.fillText("Interzonal", 540, y + 14); }
    y += FILA;
  });
  if (libres.length) {
    ctx.fillStyle = "#6b7280"; ctx.font = `600 26px ${FUENTE}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const nombres = libres.map(p => club(p.localId || p.visitanteId, p.localNombre).nombre).filter(Boolean).join(", ");
    ctx.fillText(recortar(ctx, `Libre: ${nombres}`, ANCHO - 120), ANCHO / 2, y + 40);
    y += 80;
  }
  pie(ctx, alto, cfg);
  return canvas;
}

// ── Compartir ──────────────────────────────────────────────────────────────
// Abre el menú de compartir del celular con la imagen; si no se puede, la descarga.
// Devuelve "compartido" | "descargado" | "cancelado".
export async function compartirCanvas(canvas, { nombreArchivo, ...opciones }) {
  return compartirArchivos([await archivoDeCanvas(canvas, nombreArchivo)], opciones);
}

// Cuánto se puede agrandar un dibujo para que salga con la mayor definición: hasta el triple.
// El iPhone no pasa de 16,7 millones de puntos por imagen; en la compu, las largas
// salen más grandes. Más que eso no suma (WhatsApp en HD las lleva a unos 4000 de lado) y tarda.
export function escalaMaxima(ancho, alto) {
  const limite = window.matchMedia?.("(pointer: coarse)").matches ? 16e6 : Math.min(30e6, 16e6 * Math.max(1, alto / ancho));
  return Math.min(3, Math.sqrt(limite / (ancho * alto)));
}

export async function archivoDeCanvas(canvas, nombre) {
  const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
  if (!blob) throw new Error("la imagen es demasiado grande para este dispositivo");
  return new File([blob], `${nombre}.png`, { type: "image/png" });
}

// Una o varias imágenes juntas
export async function compartirArchivos(archivos, { titulo, url = location.origin, soloDescargar = false }) {
  // En el celu (pantalla táctil) abre el menú de compartir; en la compu, descarga
  const esCelu = window.matchMedia?.("(pointer: coarse)").matches;
  if (!soloDescargar && esCelu && navigator.canShare?.({ files: archivos })) {
    try {
      await navigator.share({ files: archivos, title: titulo, text: `${titulo} · ${url}` });
      return "compartido";
    } catch (e) {
      if (e?.name === "AbortError") return "cancelado";
    }
  }
  for (const [i, archivo] of archivos.entries()) {
    if (i) await new Promise(r => setTimeout(r, 400));   // muy seguidas, el navegador pierde alguna
    const a = document.createElement("a");
    a.href = URL.createObjectURL(archivo);
    a.download = archivo.name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  return "descargado";
}

export const nombreArchivo = t => (t || "liga").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60);
