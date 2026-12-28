// Posiciones y goleadores de TODAS las categorías en una sola imagen larga, en dos columnas
// (se arma desde el panel, ver admin/screens/FlyerTablasModal.jsx). Con tantos números va un
// solo diseño, con los colores y el logo de la liga. El flyer de una categoría está en flyer.js.
import { FUENTE, dibujarEscudo, recortar, textoAjustado } from "./compartir";
import { colorDeFila, leyendaColores } from "./utils/tablaPosiciones";
import { contraste, mezclar, textoSobre } from "./flyer";

const ANCHO = 1600, ENC = 210, MARGEN = 24, SEP = 22, TITULO = 54, CAB = 36, FILA = 40, PIE = 74;
const W = (ANCHO - MARGEN * 2 - SEP) / 2;

// Centro de cada columna, desde la izquierda del cuadro
const COLUMNAS = [["Pts", 428], ["PJ", 475], ["G", 515], ["E", 550], ["P", 585], ["GF", 628], ["GC", 676]];

function rectangulo(ctx, x, y, w, h, radios) {
  const [a, b, c, d] = Array.isArray(radios) ? radios : [radios, radios, radios, radios];
  ctx.beginPath(); ctx.moveTo(x + a, y);
  ctx.arcTo(x + w, y, x + w, y + h, b); ctx.arcTo(x + w, y + h, x, y + h, c);
  ctx.arcTo(x, y + h, x, y, d); ctx.arcTo(x, y, x + w, y, a);
  ctx.closePath(); ctx.fill();
}

// tipo: "posiciones" | "goleadores". tablas: [{ titulo, filas, resaltada }]
// filas: las de calcularTabla, o { puesto, nombre, club, total } para los goleadores
export function dibujarTodas(canvas, { cfg, tipo, titulo, subtitulo, tablas, colores, imagenes, dominio, nota }) {
  const { escudos, logo } = imagenes;
  const altoTabla = t => TITULO + CAB + Math.max(1, t.filas.length) * FILA;
  const renglones = [];
  for (let i = 0; i < tablas.length; i += 2) renglones.push(tablas.slice(i, i + 2));
  const altoTablas = renglones.reduce((s, r) => s + Math.max(...r.map(altoTabla)) + SEP, 0);
  const leyenda = tipo === "posiciones" ? leyendaColores(colores) : [];
  const notas = [tipo === "posiciones" ? "PJ jugados · G ganados · E empatados · P perdidos · GF goles a favor · GC en contra · DG diferencia" : "", nota].filter(Boolean);
  const altoNotas = (leyenda.length ? 38 : 0) + notas.length * 34;
  const alto = ENC + MARGEN + altoTablas + altoNotas + 12 + PIE;

  // El celular no puede con imágenes enormes: si hiciera falta, se achica toda junta
  const k = Math.min(1, Math.sqrt(14e6 / (ANCHO * alto)));
  canvas.width = Math.round(ANCHO * k); canvas.height = Math.round(alto * k);
  const ctx = canvas.getContext("2d");
  ctx.scale(k, k);
  ctx.textBaseline = "middle";

  const color = cfg.color || "#1a3a2a", acento = cfg.acento || "#4ade80";
  const letra = textoSobre(color), vivo = contraste(acento, color) >= 3 ? acento : letra;
  ctx.fillStyle = "#eef1f0"; ctx.fillRect(0, 0, ANCHO, alto);

  // ── Encabezado ──
  ctx.fillStyle = color; ctx.fillRect(0, 0, ANCHO, ENC);
  let x = 44;
  if (logo) {
    const e = Math.min(140 / logo.width, 140 / logo.height), w = logo.width * e, h = logo.height * e;
    ctx.drawImage(logo, x + (140 - w) / 2, (ENC - h) / 2, w, h);
    x += 170;
  }
  ctx.textAlign = "left";
  ctx.fillStyle = vivo;  ctx.fillText(textoAjustado(ctx, (cfg.nombre || "").toUpperCase(), ANCHO - x - 44, 900, 34, 22), x, 48);
  ctx.fillStyle = letra; ctx.fillText(textoAjustado(ctx, titulo, ANCHO - x - 44, 900, 74, 40), x, 108);
  ctx.fillText(textoAjustado(ctx, subtitulo, ANCHO - x - 44, 600, 32, 22), x, 168);

  // ── Tablas ──
  let y = ENC + MARGEN;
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
    } else {
      ctx.fillText("Jugador", x + 54, cy); ctx.fillText("Club", x + 400, cy);
      ctx.textAlign = "center"; ctx.fillText("Goles", x + W - 40, cy);
    }
    y += CAB;
    if (!t.filas.length) {
      ctx.fillStyle = "#6b7280"; ctx.textAlign = "center"; ctx.font = `500 21px ${FUENTE}`;
      ctx.fillText(tipo === "posiciones" ? "Sin clubes" : "Sin goles cargados", x + W / 2, y + FILA / 2);
      return;
    }
    t.filas.forEach((f, i) => { (tipo === "posiciones" ? filaPosicion : filaGoleador)(f, i, x, y, i === t.filas.length - 1); y += FILA; });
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

  function filaGoleador(f, i, x, y, ultima) {
    const cy = base(i, x, y, ultima, f.puesto === 1 ? { fondo: "#fef9c3", barra: "#eab308" } : null);
    numero(f.puesto, x, cy);
    ctx.fillStyle = "#111827"; ctx.textAlign = "left";
    ctx.fillText(textoAjustado(ctx, f.nombre || "", 326, 700, 22, 15), x + 54, cy + 1);
    dibujarEscudo(ctx, f.club, escudos.get(f.club?.docId), x + 414, cy, 15);
    ctx.fillStyle = "#374151"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(textoAjustado(ctx, f.club?.nombre || "—", W - 440 - 76, 500, 21, 15), x + 440, cy + 1);
    ctx.fillStyle = "#111827"; ctx.textAlign = "center"; ctx.font = `900 25px ${FUENTE}`;
    ctx.fillText(String(f.total), x + W - 40, cy + 1);
  }

  // ── Leyenda de colores y siglas ──
  ctx.textAlign = "left";
  if (leyenda.length) {
    let lx = MARGEN + 6;
    ctx.font = `600 21px ${FUENTE}`;
    leyenda.forEach(l => {
      ctx.fillStyle = l.fondo; ctx.fillRect(lx, y, 24, 24); ctx.fillStyle = l.barra; ctx.fillRect(lx, y, 6, 24);
      ctx.fillStyle = "#4b5563"; ctx.fillText(l.texto, lx + 34, y + 13);
      lx += 34 + ctx.measureText(l.texto).width + 34;
    });
    y += 38;
  }
  ctx.fillStyle = "#4b5563"; ctx.font = `500 21px ${FUENTE}`;
  notas.forEach(n => { ctx.fillText(recortar(ctx, n, ANCHO - 60), MARGEN + 6, y + 12); y += 34; });

  // ── Pie ──
  ctx.fillStyle = color; ctx.fillRect(0, alto - PIE, ANCHO, PIE);
  ctx.fillStyle = letra; ctx.textAlign = "center"; ctx.font = `800 31px ${FUENTE}`;
  ctx.fillText(dominio, ANCHO / 2, alto - PIE / 2 + 1);
}
