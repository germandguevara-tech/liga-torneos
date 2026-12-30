// Posiciones, Fair Play y goleadores de TODAS las categorías en una imagen larga de dos columnas, o
// divididas en varias (tantas a lo ancho por tantas a lo largo)
// (se arma desde el panel, ver admin/screens/FlyerCuadros.jsx). Con tantos números va un
// solo diseño, con los colores y el logo de la liga. El flyer de una categoría está en flyer.js.
import { FUENTE, dibujarEscudo, escalaMaxima, recortar, textoAjustado } from "./compartir";
import { colorDeFila, leyendaColores } from "./utils/tablaPosiciones";
import { contraste, mezclar, tarjeta, textoSobre } from "./flyer";

const ENC = 210, MARGEN = 24, SEP = 22, TITULO = 54, CAB = 36, FILA = 40, PIE = 74;
const ANCHOS = { posiciones: 765, goleadores: 765, fairplay: 620, club: 560 };   // de cada cuadro

// Centro de cada columna, desde la izquierda del cuadro
const COLUMNAS = [["Pts", 428], ["PJ", 475], ["G", 515], ["E", 550], ["P", 585], ["GF", 628], ["GC", 676]];

function rectangulo(ctx, x, y, w, h, radios) {
  const [a, b, c, d] = Array.isArray(radios) ? radios : [radios, radios, radios, radios];
  ctx.beginPath(); ctx.moveTo(x + a, y);
  ctx.arcTo(x + w, y, x + w, y + h, b); ctx.arcTo(x + w, y + h, x, y + h, c);
  ctx.arcTo(x, y + h, x, y, d); ctx.arcTo(x, y, x + w, y, a);
  ctx.closePath(); ctx.fill();
}

// tipo: "posiciones" | "fairplay" | "goleadores" | "club" (los goleadores de un club, que va arriba)
// tablas: [{ titulo, filas, resaltada, conAzul }]
// parte: "1 de 3", cuando se divide en varias imágenes
// filas: las de calcularTabla, las de Fair Play con puesto y pts, o { puesto, nombre, club, total } para los goleadores
// Corta en renglones por los " · ", sin partir ningún dato
function enRenglones(ctx, texto, max) {
  return texto.split(" · ").reduce((r, p) => {
    const junto = r.length ? `${r.at(-1)} · ${p}` : p;
    if (r.length && ctx.measureText(junto).width <= max) r[r.length - 1] = junto; else r.push(p);
    return r;
  }, []);
}

// columnas: tablas a lo ancho. grande: con la mayor definición (la vista previa no hace falta)
export function dibujarTodas(canvas, { cfg, tipo, titulo, subtitulo, tablas, colores, imagenes, dominio, nota, parte: parteCruda, club, columnas = 2, grande = false }) {
  const { escudos, logo } = imagenes;
  // Con un club, el escudo y el nombre van en grande y el logo de la liga queda a la derecha
  const parte = club ? "" : parteCruda;
  if (club) { subtitulo = [titulo, subtitulo, parteCruda].filter(Boolean).join(" · "); titulo = club.nombre || ""; }
  const cols = Math.min(columnas, tablas.length), W = cols === 1 ? 765 : ANCHOS[tipo], ANCHO = MARGEN * 2 + cols * W + (cols - 1) * SEP;
  const xTit = logo || club ? 214 : 44, derecha = club && logo ? 184 : 44, medir = canvas.getContext("2d");
  medir.font = `600 32px ${FUENTE}`;
  const subtitulos = enRenglones(medir, subtitulo, ANCHO - xTit - derecha), altoEnc = ENC + (subtitulos.length - 1) * 40;
  const altoTabla = t => TITULO + CAB + Math.max(1, t.filas.length) * FILA;
  const renglones = [];
  for (let i = 0; i < tablas.length; i += cols) renglones.push(tablas.slice(i, i + cols));
  const altoTablas = renglones.reduce((s, r) => s + Math.max(...r.map(altoTabla)) + SEP, 0);
  medir.font = `600 21px ${FUENTE}`;
  // La leyenda pasa al renglón siguiente si no entra (con una sola columna)
  let lx = MARGEN + 6, ly = 0;
  const leyenda = (tipo === "posiciones" ? leyendaColores(colores) : []).map(l => {
    const w = 34 + medir.measureText(l.texto).width;
    if (lx > MARGEN + 6 && lx + w > ANCHO - MARGEN) { lx = MARGEN + 6; ly += 34; }
    const lugar = { ...l, x: lx, y: ly };
    lx += w + 34;
    return lugar;
  });
  medir.font = `500 21px ${FUENTE}`;
  const notas = [tipo === "posiciones" ? "PJ jugados · G ganados · E empatados · P perdidos · GF goles a favor · GC en contra · DG diferencia" : "",
    tipo === "fairplay" ? `Menos puntos, mejor Fair Play · Amarilla 1 pt${tablas.some(t => t.conAzul) ? " · Azul 2 pts" : ""} · Roja 3 pts` : "", nota].filter(Boolean)
    .flatMap(n => enRenglones(medir, n, ANCHO - 60));
  const altoLeyenda = leyenda.length ? ly + 38 : 0;
  const alto = altoEnc + MARGEN + altoTablas + altoLeyenda + notas.length * 34 + 12 + PIE;

  const k = grande ? escalaMaxima(ANCHO, alto) : Math.min(1, Math.sqrt(6e6 / (ANCHO * alto)));
  canvas.width = Math.round(ANCHO * k); canvas.height = Math.round(alto * k);
  const ctx = canvas.getContext("2d");
  ctx.scale(k, k);
  ctx.imageSmoothingQuality = "high";   // escudos y logo nítidos al achicarlos
  ctx.textBaseline = "middle";

  const color = cfg.color || "#1a3a2a", acento = cfg.acento || "#4ade80";
  const letra = textoSobre(color), vivo = contraste(acento, color) >= 3 ? acento : letra;
  ctx.fillStyle = "#eef1f0"; ctx.fillRect(0, 0, ANCHO, alto);

  // ── Encabezado ──
  ctx.fillStyle = color; ctx.fillRect(0, 0, ANCHO, altoEnc);
  let x = 44;
  if (club) {
    dibujarEscudo(ctx, club, escudos.get(club.docId), x + 70, altoEnc / 2, 72);
    ctx.textBaseline = "middle";
    x = xTit;
  }
  if (logo) {
    const lado = club ? 110 : 140, e = Math.min(lado / logo.width, lado / logo.height), w = logo.width * e, h = logo.height * e;
    ctx.drawImage(logo, (club ? ANCHO - 44 - lado : 44) + (lado - w) / 2, (altoEnc - h) / 2, w, h);
    x = xTit;
  }
  if (parte) {
    ctx.fillStyle = letra; ctx.textAlign = "right"; ctx.font = `800 34px ${FUENTE}`;
    ctx.fillText(parte, ANCHO - 44, 48);
  }
  ctx.textAlign = "left";
  ctx.fillStyle = vivo;  ctx.fillText(textoAjustado(ctx, (cfg.nombre || "").toUpperCase(), ANCHO - x - (parte ? 220 : derecha), 900, 34, 22), x, 48);
  ctx.fillStyle = letra; ctx.fillText(textoAjustado(ctx, titulo, ANCHO - x - derecha, 900, 74, 34), x, 108);
  subtitulos.forEach((s, i) => ctx.fillText(textoAjustado(ctx, s, ANCHO - x - derecha, 600, 32, 22), x, 168 + i * 40));

  // ── Tablas ──
  let y = altoEnc + MARGEN;
  renglones.forEach(r => {
    r.forEach((t, i) => cuadro(t, MARGEN + i * (W + SEP), y));
    y += Math.max(...r.map(altoTabla)) + SEP;
  });

  function cuadro(t, x, y) {
    const h = altoTabla(t);
    ctx.fillStyle = "#ffffff"; rectangulo(ctx, x, y, W, h, 12);
    ctx.fillStyle = t.resaltada ? acento : color; rectangulo(ctx, x, y, W, TITULO, [12, 12, 0, 0]);
    ctx.fillStyle = t.resaltada ? textoSobre(acento) : vivo; ctx.textAlign = "left";
    ctx.fillText(textoAjustado(ctx, t.titulo, W - 36, 900, 30, 20), x + 18, y + TITULO / 2 + 1);
    y += TITULO;

    ctx.fillStyle = mezclar(acento, "#ffffff", 0.8); ctx.fillRect(x, y, W, CAB);
    ctx.fillStyle = "#1f2937"; ctx.font = `700 19px ${FUENTE}`;
    const cy = y + CAB / 2 + 1;
    ctx.textAlign = "center"; ctx.fillText("#", x + 28, cy);
    ctx.textAlign = "left";
    if (tipo === "posiciones") {
      ctx.fillText("Club", x + 54, cy);
      ctx.textAlign = "center";
      COLUMNAS.forEach(([n, cx]) => ctx.fillText(n, x + cx, cy));
      ctx.textAlign = "right"; ctx.fillText("DG", x + W - 12, cy);
    } else if (tipo === "fairplay") {
      ctx.fillText("Club", x + 54, cy);
      columnasFairPlay(t).forEach(c => tarjeta(ctx, c.color, x + c.x, cy, 13, 19));
      ctx.fillStyle = "#1f2937"; ctx.textAlign = "center"; ctx.fillText("Pts", x + W - 44, cy);
    } else {
      ctx.fillText("Jugador", x + 54, cy); if (tipo === "goleadores") ctx.fillText("Club", x + 400, cy);
      ctx.textAlign = "center"; ctx.fillText("Goles", x + W - 40, cy);
    }
    y += CAB;
    if (!t.filas.length) {
      ctx.fillStyle = "#6b7280"; ctx.textAlign = "center"; ctx.font = `500 21px ${FUENTE}`;
      ctx.fillText(tipo === "posiciones" || tipo === "fairplay" ? "Sin clubes" : "Sin goles cargados", x + W / 2, y + FILA / 2);
      return;
    }
    t.filas.forEach((f, i) => { (tipo === "posiciones" ? filaPosicion : tipo === "fairplay" ? filaFairPlay : filaGoleador)(f, i, x, y, i === t.filas.length - 1, t); y += FILA; });
  }

  function base(i, x, y, ultima, tono) {
    ctx.fillStyle = tono?.fondo || (i % 2 ? "#f9fafb" : "#ffffff");
    if (ultima) rectangulo(ctx, x, y, W, FILA, [0, 0, 12, 12]); else ctx.fillRect(x, y, W, FILA);
    if (tono) { ctx.fillStyle = tono.barra; ctx.fillRect(x, y, 7, ultima ? FILA - 8 : FILA); }
    if (!ultima) { ctx.fillStyle = "#e5e7eb"; ctx.fillRect(x, y + FILA - 1, W, 1); }
    return y + FILA / 2;
  }
  function numero(n, x, cy) { ctx.fillStyle = "#6b7280"; ctx.font = `600 20px ${FUENTE}`; ctx.textAlign = "center"; ctx.fillText(String(n), x + 28, cy + 1); }

  function filaPosicion(f, i, x, y, ultima) {
    const cy = base(i, x, y, ultima, colorDeFila(i, colores));
    numero(i + 1, x, cy);
    dibujarEscudo(ctx, f, escudos.get(f.docId), x + 66, cy, 15);
    ctx.fillStyle = "#111827"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(textoAjustado(ctx, f.nombre || "", 306, 700, 22, 16), x + 92, cy + 1);
    ctx.textAlign = "center"; ctx.font = `900 25px ${FUENTE}`;
    const [, xPts] = COLUMNAS[0];
    ctx.fillText(String(f.pts), x + xPts, cy + (f.descuento > 0 ? -4 : 1));
    if (f.descuento > 0) { ctx.fillStyle = "#dc2626"; ctx.font = `700 12px ${FUENTE}`; ctx.fillText(`−${f.descuento} pts`, x + xPts, cy + 13); }
    ctx.fillStyle = "#374151"; ctx.font = `500 21px ${FUENTE}`;
    [f.pj, f.g, f.e, f.p, f.gf, f.gc].forEach((v, c) => ctx.fillText(String(v ?? 0), x + COLUMNAS[c + 1][1], cy + 1));
    ctx.font = `700 21px ${FUENTE}`; ctx.textAlign = "right";
    ctx.fillStyle = f.dg > 0 ? "#15803d" : f.dg < 0 ? "#dc2626" : "#374151";
    ctx.fillText(`${f.dg > 0 ? "+" : ""}${f.dg}`, x + W - 10, cy + 1);
  }

  // Amarillas, azules (solo si hubo alguna) y rojas, desde la derecha
  function columnasFairPlay(t) {
    return [["rojas", "#dc2626"], ...(t.conAzul ? [["azules", "#2563eb"]] : []), ["amarillas", "#eab308"]]
      .map(([id, color], i) => ({ id, color, x: W - 118 - i * 66 }));
  }

  function filaFairPlay(f, i, x, y, ultima, t) {
    const cy = base(i, x, y, ultima, f.puesto === 1 ? { fondo: "#dcfce7", barra: "#16a34a" } : null);
    numero(f.puesto, x, cy);
    dibujarEscudo(ctx, f, escudos.get(f.docId), x + 66, cy, 15);
    const cs = columnasFairPlay(t);
    ctx.fillStyle = "#111827"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(textoAjustado(ctx, f.nombre || "", cs.at(-1).x - 24 - 92, 700, 22, 16), x + 92, cy + 1);
    ctx.textAlign = "center"; ctx.font = `600 22px ${FUENTE}`;
    cs.forEach(c => { ctx.fillStyle = f[c.id] ? "#374151" : "#9ca3af"; ctx.fillText(String(f[c.id]), x + c.x, cy + 1); });
    ctx.fillStyle = "#111827"; ctx.font = `900 25px ${FUENTE}`; ctx.fillText(String(f.pts), x + W - 44, cy + 1);
  }

  function filaGoleador(f, i, x, y, ultima) {
    const cy = base(i, x, y, ultima, f.puesto === 1 ? { fondo: "#fef9c3", barra: "#eab308" } : null);
    numero(f.puesto, x, cy);
    ctx.fillStyle = "#111827"; ctx.textAlign = "left";
    const deClub = tipo === "club";
    ctx.fillText(textoAjustado(ctx, f.nombre || "", deClub ? W - 54 - 84 : 326, 700, 22, 15), x + 54, cy + 1);
    if (!deClub) {
      dibujarEscudo(ctx, f.club, escudos.get(f.club?.docId), x + 414, cy, 15);
      ctx.fillStyle = "#374151"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(textoAjustado(ctx, f.club?.nombre || "—", W - 440 - 76, 500, 21, 15), x + 440, cy + 1);
    }
    ctx.fillStyle = "#111827"; ctx.textAlign = "center"; ctx.font = `900 25px ${FUENTE}`;
    ctx.fillText(String(f.total), x + W - 40, cy + 1);
  }

  // ── Leyenda de colores y siglas ──
  ctx.textAlign = "left";
  ctx.font = `600 21px ${FUENTE}`;
  leyenda.forEach(l => {
    ctx.fillStyle = l.fondo; ctx.fillRect(l.x, y + l.y, 24, 24); ctx.fillStyle = l.barra; ctx.fillRect(l.x, y + l.y, 6, 24);
    ctx.fillStyle = "#4b5563"; ctx.fillText(l.texto, l.x + 34, y + l.y + 13);
  });
  y += altoLeyenda;
  ctx.fillStyle = "#4b5563"; ctx.font = `500 21px ${FUENTE}`;
  notas.forEach(n => { ctx.fillText(recortar(ctx, n, ANCHO - 60), MARGEN + 6, y + 12); y += 34; });

  // ── Pie ──
  ctx.fillStyle = color; ctx.fillRect(0, alto - PIE, ANCHO, PIE);
  ctx.fillStyle = letra; ctx.textAlign = "center"; ctx.font = `800 31px ${FUENTE}`;
  ctx.fillText(dominio, ANCHO / 2, alto - PIE / 2 + 1);
}
