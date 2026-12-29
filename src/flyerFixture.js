// El fixture completo de una zona, un cuadro por fecha (se arma desde el panel, ver
// admin/screens/FlyerFixtureModal.jsx). Dos salidas: hojas A4 con fondo blanco para imprimir,
// o imágenes con los colores de la liga para compartir.
import { FUENTE, dia, dibujarEscudo, escalaMaxima, recortar, textoAjustado } from "./compartir";
import { celdaResultado, contraste, diaDeLaFecha, mezclar, textoSobre } from "./flyer";

const SEP = 18, PIE = 56, OSCURO = "#111827";
const A4 = [1240, 1754];   // a 150 puntos por pulgada; al imprimir se dibuja al doble

// Ordena los partidos en fechas: [{ jornada, dia, partidos, libres }]
export function armarFechas(partidos) {
  const mapa = new Map();
  partidos.forEach(p => { if (p.jornada != null) mapa.set(p.jornada, [...(mapa.get(p.jornada) || []), p]); });
  return [...mapa].sort((a, b) => a[0] - b[0]).map(([jornada, lista]) => ({
    jornada, dia: dia(diaDeLaFecha(lista)),
    partidos: lista.filter(p => !p.esLibre).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)),
    libres: lista.filter(p => p.esLibre),
  }));
}

// Medidas de la hoja. a4: "vertical" | "horizontal" | null (imagen para compartir).
// Los renglones se achican para que entren las fechas elegidas; letra es el tamaño que queda.
export function medidasFixture({ fechas, columnas, filas, a4 }) {
  const renglones = Math.max(1, ...fechas.map(f => f.partidos.length + (f.libres.length ? 1 : 0)));
  if (!a4) {
    const cols = Math.min(columnas, fechas.length) || 1, margen = 24, W = 660;
    return { margen, W, ancho: margen * 2 + cols * W + (cols - 1) * SEP, enc: 190, fila: 46, letra: 22, cols };
  }
  const [ancho, alto] = a4 === "vertical" ? A4 : [...A4].reverse(), margen = 56, enc = 188;
  const cuadro = (alto - margen - enc - PIE - SEP * filas) / filas;
  const fila = Math.min(54, cuadro / (renglones + 1));
  return { margen, W: (ancho - margen * 2 - (columnas - 1) * SEP) / columnas, ancho, alto, enc, fila, letra: Math.min(24, fila * 0.5), cols: columnas };
}
// Menos de 7 puntos de letra en el papel ya cuesta leerlo
export const letraChica = m => m.alto && m.letra * 72 / 150 < 7;

// fechas: las de esta hoja. medidas: calculadas con TODAS las fechas, para que las hojas salgan iguales
export function dibujarFixture(canvas, { cfg, imagenes, clubes, titulo, subtitulo, texto, fechas, medidas, conResultados, dominio, parte, grande }) {
  const { escudos, logo } = imagenes, { margen, W, ancho, enc, fila, letra, cols } = medidas, papel = !!medidas.alto;
  const altoCuadro = f => fila * (1 + f.partidos.length + (f.libres.length ? 1 : 0));
  const grupos = [];
  for (let i = 0; i < fechas.length; i += cols) grupos.push(fechas.slice(i, i + cols));
  const altoTexto = !papel && texto ? 44 : 0;
  const alto = medidas.alto || Math.ceil(enc + margen + grupos.reduce((s, g) => s + Math.max(...g.map(altoCuadro)) + SEP, 0) + altoTexto + 10 + 70);

  const k = !grande ? 1 : papel ? 2 : escalaMaxima(ancho, alto);
  canvas.width = Math.round(ancho * k); canvas.height = Math.round(alto * k);
  const ctx = canvas.getContext("2d");
  ctx.scale(k, k); ctx.imageSmoothingQuality = "high"; ctx.textBaseline = "middle";

  const color = cfg.color || "#1a3a2a", acento = cfg.acento || "#4ade80", sobre = textoSobre(color);
  const vivo = contraste(acento, color) >= 3 ? acento : sobre;
  // En el papel solo hay letras y líneas: el color de la liga, si se lee sobre blanco
  const tinta = contraste(color, "#ffffff") >= 4.5 ? color : contraste(acento, "#ffffff") >= 4.5 ? acento : OSCURO;
  ctx.fillStyle = papel ? "#ffffff" : "#eef1f0"; ctx.fillRect(0, 0, ancho, alto);

  // ── Encabezado ──
  const lado = papel ? 104 : 126, arriba = papel ? margen - 8 : (enc - lado) / 2;
  let x = papel ? margen : 40;
  if (!papel) { ctx.fillStyle = color; ctx.fillRect(0, 0, ancho, enc); }
  if (logo) {
    const e = Math.min(lado / logo.width, lado / logo.height), w = logo.width * e, h = logo.height * e;
    ctx.drawImage(logo, x + (lado - w) / 2, arriba + (lado - h) / 2, w, h);
    x += lado + 24;
  }
  const der = ancho - (papel ? margen : 40), cy = arriba + lado / 2;
  if (parte) {
    ctx.fillStyle = papel ? "#4b5563" : sobre; ctx.textAlign = "right"; ctx.font = `800 ${papel ? 22 : 32}px ${FUENTE}`;
    ctx.fillText(parte, der, cy - 42);
  }
  ctx.textAlign = "left";
  ctx.fillStyle = papel ? tinta : vivo;    ctx.fillText(textoAjustado(ctx, (cfg.nombre || "").toUpperCase(), der - x - (parte ? 150 : 0), 900, papel ? 26 : 32, 18), x, cy - 42);
  ctx.fillStyle = papel ? OSCURO : sobre;  ctx.fillText(textoAjustado(ctx, titulo, der - x, 900, papel ? 50 : 64, 30), x, cy + 4);
  ctx.fillText(textoAjustado(ctx, subtitulo, der - x, 600, papel ? 25 : 29, 17), x, cy + (papel ? 46 : 54));
  if (papel) { ctx.fillStyle = tinta; ctx.fillRect(margen, enc - 16, ancho - margen * 2, 4); }

  // ── Fechas ──
  let y = enc + (papel ? 4 : margen);
  grupos.forEach(g => {
    g.forEach((f, i) => cuadro(f, margen + i * (W + SEP), y));
    y += Math.max(...g.map(altoCuadro)) + SEP;
  });

  function cuadro(f, x, y) {
    const h = altoCuadro(f), cab = y + fila / 2 + 1;
    if (!papel) { ctx.fillStyle = "#ffffff"; ctx.fillRect(x, y, W, h); ctx.fillStyle = color; ctx.fillRect(x, y, W, fila); }
    ctx.textAlign = "right"; ctx.fillStyle = papel ? OSCURO : sobre; ctx.font = `700 ${letra}px ${FUENTE}`;
    ctx.fillText(f.dia, x + W - 14, cab);
    ctx.textAlign = "left"; ctx.fillStyle = papel ? tinta : vivo; ctx.font = `900 ${letra * 1.2}px ${FUENTE}`;
    ctx.fillText(`Fecha ${f.jornada}`, x + 14, cab);
    if (papel) { ctx.fillStyle = tinta; ctx.fillRect(x, y + fila - 2, W, 2); }
    f.partidos.forEach((p, i) => partido(p, i, x, y + fila * (i + 1)));
    if (f.libres.length) {
      const nombres = f.libres.map(p => club(p.localId || p.visitanteId, p.localNombre || p.visitanteNombre).nombre).filter(Boolean).join(", ");
      const yL = y + fila * (f.partidos.length + 1);
      if (!papel) { ctx.fillStyle = mezclar(acento, "#ffffff", 0.85); ctx.fillRect(x, yL, W, fila); }
      ctx.fillStyle = "#4b5563"; ctx.textAlign = "center";
      ctx.font = `600 ${letra * 0.92}px ${FUENTE}`;
      ctx.fillText(recortar(ctx, `Libre: ${nombres}`, W - 28), x + W / 2, yL + fila / 2);
    }
    if (papel) { ctx.strokeStyle = "#9ca3af"; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, W, h); }
  }

  function club(id, nombre) { return clubes.find(c => c.docId === id) || { docId: id, nombre: nombre || "" }; }

  function partido(p, i, x, y) {
    if (!papel && i % 2) { ctx.fillStyle = "#f5f7f6"; ctx.fillRect(x, y, W, fila); }
    if (i) { ctx.fillStyle = papel ? "#d1d5db" : "#e5e7eb"; ctx.fillRect(x, y, W, 1); }
    const cy = y + fila / 2 + 1, r = fila * 0.36, centro = letra * 3, max = W / 2 - centro / 2 - r * 2 - 24;
    const L = club(p.localId, p.localNombre), V = club(p.visitanteId, p.visitanteNombre);
    dibujarEscudo(ctx, L, escudos.get(L.docId), x + 10 + r, cy, r);
    dibujarEscudo(ctx, V, escudos.get(V.docId), x + W - 10 - r, cy, r);
    ctx.textBaseline = "middle"; ctx.fillStyle = OSCURO;
    ctx.textAlign = "left";  nombre(L.nombre, x + 18 + r * 2, cy, max);
    ctx.textAlign = "right"; nombre(V.nombre, x + W - 18 - r * 2, cy, max);
    // En el medio: el resultado, el día nuevo si se reprogramó, o "vs"
    const c = celdaResultado(p), jugado = c.gl != null || (p.jugado && c.txt);
    const t = jugado ? (conResultados ? c.txt || `${c.gl} - ${c.gv}` : "vs") : c.txt === "–" ? "vs" : c.txt;
    ctx.textAlign = "center"; ctx.fillStyle = t === "vs" ? "#6b7280" : jugado ? OSCURO : "#b45309";
    ctx.font = `${t === "vs" ? 600 : 800} ${letra * (t === "vs" ? 0.85 : jugado ? 1.1 : 0.85)}px ${FUENTE}`;
    ctx.fillText(t, x + W / 2, cy);
  }

  // Achica un poco la letra; si sigue sin entrar, lo parte en dos renglones
  function nombre(n, x, cy, max) {
    const mide = (t, s) => { ctx.font = `700 ${t}px ${FUENTE}`; return ctx.measureText(s).width; };
    let t = letra;
    while (t > letra * 0.8 && mide(t, n) > max) t -= 0.5;
    if (mide(t, n) <= max) { ctx.fillText(n, x, cy); return; }
    const p = n.split(" ");
    let mejor = { par: [n], w: Infinity };
    for (let i = 1; i < p.length; i++) {
      const par = [p.slice(0, i).join(" "), p.slice(i).join(" ")], w = Math.max(...par.map(s => mide(10, s)));
      if (w < mejor.w) mejor = { par, w };
    }
    t = letra * 0.8;
    while (t > letra * 0.6 && Math.max(...mejor.par.map(s => mide(t, s))) > max) t -= 0.5;
    ctx.font = `700 ${t}px ${FUENTE}`;
    mejor.par.forEach((s, i) => ctx.fillText(recortar(ctx, s, max), x, cy + (mejor.par.length > 1 ? (i ? 0.55 : -0.55) * t : 0)));
  }

  // ── Pie ──
  ctx.textAlign = "center";
  if (papel) {
    ctx.fillStyle = "#4b5563";
    ctx.fillText(textoAjustado(ctx, [texto, dominio].filter(Boolean).join(" · "), ancho - margen * 2, 600, 21, 14), ancho / 2, alto - margen + 6);
    return;
  }
  if (texto) { ctx.fillStyle = OSCURO; ctx.fillText(textoAjustado(ctx, texto, ancho - 60, 700, 27, 17), ancho / 2, y + 18); }
  ctx.fillStyle = color; ctx.fillRect(0, alto - 70, ancho, 70);
  ctx.fillStyle = sobre; ctx.font = `800 30px ${FUENTE}`;
  ctx.fillText(dominio, ancho / 2, alto - 34);
}
