// Flyers para las redes: una fecha (admin/screens/FlyerModal.jsx) o las posiciones o los goleadores
// de una categoría (admin/screens/FlyerTablasModal.jsx). Los datos salen de la liga; el fondo es uno de los diseños o una imagen elegida por el admin.
import { ANCHO, FUENTE, cargarEscudo, escudosDe, dibujarEscudo, recortar, textoAjustado, textoCategoria, dia, escalaMaxima } from "./compartir";
import { colorDeFila } from "./utils/tablaPosiciones";

export const TAMANOS = [
  { id: "post",     nombre: "Publicación", alto: 1350 },
  { id: "historia", nombre: "Historia",    alto: 1920 },
];

export const DISENOS = [
  { id: "cancha",   nombre: "Cancha" },
  { id: "diagonal", nombre: "Diagonal" },
  { id: "noche",    nombre: "Noche" },
  { id: "claro",    nombre: "Claro" },
];

// ── Colores ─────────────────────────────────────────────────────────────────
const NEGRO = "#0b1220", BLANCO = "#ffffff";
const rgb = hex => {
  const h = /^#[0-9a-f]{3}$/i.test(hex) ? hex.replace(/[0-9a-f]/gi, c => c + c) : /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#1a3a2a";
  return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
};
export const mezclar = (a, b, t) => {
  const A = rgb(a), B = rgb(b);
  return "#" + A.map((v, i) => Math.round(v * (1 - t) + B[i] * t).toString(16).padStart(2, "0")).join("");
};
const conAlfa = (hex, a) => `rgba(${rgb(hex).join(",")},${a})`;
const luz = hex => {
  const [r, g, b] = rgb(hex).map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
export const textoSobre = fondo => contraste(BLANCO, fondo) >= contraste(NEGRO, fondo) ? BLANCO : NEGRO;

// ── Fondos ──────────────────────────────────────────────────────────────────
function luces(ctx, color, alto) {
  [[0, 1], [ANCHO, -1]].forEach(([x, s]) => {
    const g = ctx.createLinearGradient(x, 0, x + s * 420, alto * 0.6);
    g.addColorStop(0, conAlfa(color, 0.28)); g.addColorStop(1, conAlfa(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + s * 160, 0); ctx.lineTo(x + s * 760, alto * 0.6); ctx.lineTo(x + s * 200, alto * 0.6); ctx.closePath(); ctx.fill();
  });
}

function fondoCancha(ctx, alto, { color, acento }) {
  const oscuro = mezclar(color, "#000000", 0.45);
  const g = ctx.createLinearGradient(0, 0, 0, alto);
  g.addColorStop(0, oscuro); g.addColorStop(1, color);
  ctx.fillStyle = g; ctx.fillRect(0, 0, ANCHO, alto);
  luces(ctx, acento, alto);
  // El pasto en perspectiva, con el círculo central
  const y0 = alto * 0.62, franjas = 8;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, y0, ANCHO, alto - y0); ctx.clip();
  for (let i = 0; i < franjas; i++) {
    const a = (i / franjas) ** 1.6, b = ((i + 1) / franjas) ** 1.6;
    ctx.fillStyle = i % 2 ? "#1c7a3e" : "#23894a";
    ctx.fillRect(0, y0 + a * (alto - y0), ANCHO, (b - a) * (alto - y0) + 1);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.16)"; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.ellipse(ANCHO / 2, alto * 0.86, 330, alto * 0.08, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, alto * 0.86); ctx.lineTo(ANCHO, alto * 0.86); ctx.stroke();
  const s = ctx.createLinearGradient(0, y0, 0, alto);
  s.addColorStop(0, conAlfa(color, 0.95)); s.addColorStop(0.45, conAlfa(color, 0.25)); s.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = s; ctx.fillRect(0, y0, ANCHO, alto - y0);
  ctx.restore();
}

// La franja arranca donde termina el encabezado, así no tapa ningún texto
function fondoDiagonal(ctx, alto, { color, acento, corteEnc }) {
  ctx.fillStyle = color; ctx.fillRect(0, 0, ANCHO, alto);
  const banda = (y, h, relleno) => {
    ctx.fillStyle = relleno;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ANCHO, y - 300); ctx.lineTo(ANCHO, y - 300 + h); ctx.lineTo(0, y + h); ctx.closePath(); ctx.fill();
  };
  banda(corteEnc + 330, alto, mezclar(color, "#000000", 0.35));
  banda(corteEnc + 304, 26, acento);
  banda(alto + 210, 60, conAlfa(acento, 0.35));
  // Trama de puntos arriba a la derecha
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9 - y; x++) { ctx.beginPath(); ctx.arc(ANCHO - 30 - x * 34, 30 + y * 34, 6, 0, Math.PI * 2); ctx.fill(); }
}

function fondoNoche(ctx, alto, { color, acento }) {
  ctx.fillStyle = "#070b12"; ctx.fillRect(0, 0, ANCHO, alto);
  const mancha = (x, y, r, c, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, conAlfa(c, a)); g.addColorStop(1, conAlfa(c, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, ANCHO, alto);
  };
  const vivo = luz(color) < 0.03 ? mezclar(color, acento, 0.25) : color;
  mancha(140, alto * 0.12, 800, vivo, 0.8);
  mancha(ANCHO, alto * 0.9, 850, vivo, 0.75);
  mancha(ANCHO * 0.85, alto * 0.05, 420, acento, 0.3);
  ctx.strokeStyle = conAlfa(acento, 0.12); ctx.lineWidth = 3;
  [260, 360, 460, 560].forEach(r => { ctx.beginPath(); ctx.arc(ANCHO, alto * 0.08, r, 0, Math.PI * 2); ctx.stroke(); });
}

function fondoClaro(ctx, alto, { color, acento, corteEnc }) {
  ctx.fillStyle = "#f6f7f9"; ctx.fillRect(0, 0, ANCHO, alto);
  ctx.fillStyle = color; ctx.fillRect(0, 0, ANCHO, corteEnc);
  ctx.fillStyle = acento; ctx.fillRect(0, corteEnc, ANCHO, 12);
}

function fondoImagen(ctx, alto, img, oscurecer) {
  const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
  const k = Math.max(ANCHO / w0, alto / h0);
  ctx.drawImage(img, (ANCHO - w0 * k) / 2, (alto - h0 * k) / 2, w0 * k, h0 * k);
  ctx.fillStyle = `rgba(0,0,0,${oscurecer})`; ctx.fillRect(0, 0, ANCHO, alto);
}

// ── Piezas ──────────────────────────────────────────────────────────────────
function caja(ctx, x, y, w, h, r, sesgo = 0) {
  ctx.beginPath();
  if (sesgo) { ctx.moveTo(x + sesgo, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - sesgo, y + h); ctx.lineTo(x, y + h); }
  else {
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  }
  ctx.closePath(); ctx.fill();
}

// Nombre del club: achica la letra; si sigue sin entrar y hay lugar, lo parte en dos renglones
function nombreClub(ctx, texto, x, cy, max, tam, alto) {
  const minimo = Math.max(20, Math.round(tam * 0.78));
  const mide = (t, n) => { ctx.font = `800 ${t}px ${FUENTE}`; return ctx.measureText(n).width; };
  let t = tam;
  while (t > minimo && mide(t, texto) > max) t--;
  if (mide(t, texto) <= max) { ctx.fillText(texto, x, cy); return; }
  const p = texto.split(" ");
  if (p.length > 1 && alto >= minimo * 2.2) {
    let mejor = null;
    for (let i = 1; i < p.length; i++) {
      const par = [p.slice(0, i).join(" "), p.slice(i).join(" ")];
      const w = Math.max(mide(minimo, par[0]), mide(minimo, par[1]));
      if (!mejor || w < mejor.w) mejor = { par, w };
    }
    mejor.par.forEach((r, i) => ctx.fillText(recortar(ctx, r, max), x, cy + (i ? 0.56 : -0.56) * minimo));
    return;
  }
  ctx.fillText(recortar(ctx, texto, max), x, cy);
}

const DIAS_LARGOS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
function diaLargo(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${DIAS_LARGOS[new Date(y, m - 1, d).getDay()]} ${d} de ${MESES[m - 1]}`;
}

// El día de la fecha: el que más se repite entre sus partidos
export function diaDeLaFecha(partidos) {
  const cuenta = {};
  partidos.forEach(p => { if (!p.esLibre && p.fecha) cuenta[p.fecha] = (cuenta[p.fecha] || 0) + 1; });
  return Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}

// Los escudos y el logo de la liga, para dibujar después sin esperar
export async function cargarImagenes({ cfg, clubes }) {
  const [escudos, logo] = await Promise.all([escudosDe(clubes), cargarEscudo(cfg.logoUrl)]);
  return { escudos, logo };
}

// ── Resultados de todas las categorías ──────────────────────────────────────
// Nombres cortos de las categorías, para que entren en las columnas:
// "FEMENINO PRIMERA" → "1ra F", "MAYORES 30" → "May 30", "2017-2018" → "17-18"
const CORTAS = {
  primera: "1ra", segunda: "2da", tercera: "3ra", cuarta: "4ta", quinta: "5ta", sexta: "6ta", septima: "7ma", octava: "8va", novena: "9na", decima: "10ma",
  reserva: "Res", mayores: "May", menores: "Men", juveniles: "Juv", juvenil: "Juv", infantiles: "Inf", infantil: "Inf",
  veteranos: "Vet", veterano: "Vet", preveteranos: "Prevet", preveterano: "Prevet", seniors: "Sen", senior: "Sen", super: "S", platino: "Plat",
};
const sinTildes = p => p.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\.$/, "").toLowerCase();
export function abreviarCategoria(nombre) {
  const original = (nombre || "").trim();
  const anios = original.match(/^(?:19|20)(\d\d)\s*([-/])\s*(?:19|20)(\d\d)$/);
  if (anios) return anios[1] + anios[2] + anios[3];
  let genero = "", palabras = [];
  original.split(/\s+/).forEach(p => {
    const s = sinTildes(p);
    if (/^(femenin[oa]s?|fem|f)$/.test(s)) genero = "F";
    else if (/^(masculin[oa]s?|masc|m)$/.test(s)) genero = "M";
    else if (s !== "categoria") palabras.push(p);
  });
  // "Serie Dorada" → "Dorada", pero "Serie A" queda igual
  if (palabras.length > 1 && sinTildes(palabras[0]) === "serie" && palabras[1].length > 2) palabras = palabras.slice(1);
  if (!palabras.length) return genero === "F" ? "Fem" : genero === "M" ? "Masc" : original;
  const cortas = palabras.map(p => CORTAS[sinTildes(p)] || (/^[A-ZÁÉÍÓÚÑ]{3,}$/.test(p) ? p[0] + p.slice(1).toLowerCase() : p));
  return [...cortas, genero].filter(Boolean).join(" ");
}
// Si dos quedaran iguales, esas van con el nombre completo
export function abreviarCategorias(nombres) {
  const cortas = nombres.map(abreviarCategoria);
  return cortas.map((c, i) => cortas.filter(x => x === c).length > 1 ? nombres[i] : c);
}

// Lo que va en cada casillero: { gl, gv, wo } si se jugó, o { txt } si no
export function celdaResultado(p, invertido) {
  if (!p) return { txt: "–" };
  if (p.jugado) {
    if (p.perdidoAmbos) return { txt: "W-W" };
    const g = [p.golesLocal ?? 0, p.golesVisitante ?? 0];
    return { gl: g[invertido ? 1 : 0], gv: g[invertido ? 0 : 1], wo: !!p.wo };
  }
  if (p.postergado) return { txt: "Post." };
  if (p.fechaReprogramada) return { txt: p.fechaReprogramada.split("-").slice(1).reverse().join("/") };
  return { txt: "–" };
}

// Una tarjeta por cruce, con el resultado de cada categoría abajo (el que perdió, más apagado)
function dibujarTarjetas(ctx, { filas, cats, y, lugar, historia, club, escudos, e, letraVs, acento, X, W }) {
  const porRenglon = cats.length > 12 ? Math.ceil(cats.length / 2) : cats.length, renglones = Math.ceil(cats.length / porRenglon);
  const paso = Math.min((historia ? 170 : 142) + (renglones - 1) * 62, lugar / Math.max(1, filas.length));
  const fila = paso - Math.min(13, paso * 0.1), aire = fila * 0.07;
  const cabeza = (fila - aire * 2) * (renglones > 1 ? 0.3 : 0.42), sepC = 7;
  const altoC = (fila - aire * 2 - cabeza - sepC * (renglones - 1)) / renglones;
  const r = cabeza * 0.46, x0 = X + 18, w = (W - 36 - sepC * (porRenglon - 1)) / porRenglon, cx = X + W / 2;
  const tono = contraste(acento, e.vs) >= 3 ? acento : letraVs;
  y += Math.max(0, (lugar - paso * filas.length) / 2) * (historia ? 0.6 : 1);
  filas.forEach(p => {
    const L = club(p.localId, p.localNombre), V = club(p.visitanteId, p.visitanteNombre), cy = y + aire + cabeza / 2 - 1;
    ctx.fillStyle = e.fila; caja(ctx, X, y, W, fila, Math.min(16, fila / 4));
    [[L, x0 + r], [V, X + W - 18 - r]].forEach(([c, x]) => {
      if (e.oscura) { ctx.fillStyle = BLANCO; ctx.beginPath(); ctx.arc(x, cy, r + 2, 0, Math.PI * 2); ctx.fill(); }
      dibujarEscudo(ctx, c, escudos.get(c.docId || c.nombre), x, cy, r);
    });
    const tam = Math.round(Math.min(32, cabeza * 0.62)), max = W / 2 - 18 - r * 2 - 14 - 36;
    ctx.textBaseline = "middle"; ctx.fillStyle = e.letra;
    ctx.textAlign = "left";  ctx.fillText(textoAjustado(ctx, L.nombre || "", max, 800, tam, 16), x0 + r * 2 + 14, cy);
    ctx.textAlign = "right"; ctx.fillText(textoAjustado(ctx, V.nombre || "", max, 800, tam, 16), X + W - 18 - r * 2 - 14, cy);
    ctx.textAlign = "center"; ctx.globalAlpha = 0.6; ctx.font = `700 ${Math.round(tam * 0.75)}px ${FUENTE}`; ctx.fillText("vs", cx, cy); ctx.globalAlpha = 1;
    p.celdas.forEach((c, i) => {
      const x = x0 + (i % porRenglon) * (w + sepC), yC = y + aire + cabeza + Math.floor(i / porRenglon) * (altoC + sepC), m = x + w / 2;
      ctx.fillStyle = e.vs; caja(ctx, x, yC, w, altoC, Math.min(9, altoC / 4), e.sesgo ? 7 : 0);
      ctx.fillStyle = tono;
      ctx.fillText(textoAjustado(ctx, cats[i] + (c.wo ? " · W.O." : ""), w - 12, 800, Math.round(altoC * 0.32), 9), m, yC + altoC * 0.24);
      ctx.fillStyle = letraVs;
      const yG = yC + altoC * 0.67;
      if (c.txt) { ctx.fillText(textoAjustado(ctx, c.txt, w - 10, 800, Math.round(altoC * 0.42), 10), m, yG); return; }
      const t = Math.round(Math.min(altoC * 0.54, w * 0.36));
      ctx.font = `900 ${t}px ${FUENTE}`; ctx.fillText("-", m, yG);
      [[c.gl, c.gv, "right", -1], [c.gv, c.gl, "left", 1]].forEach(([g, otro, lado, s]) => {
        ctx.textAlign = lado; ctx.globalAlpha = g < otro ? 0.6 : 1;
        ctx.fillText(String(g), m + s * t * 0.27, yG);
      });
      ctx.textAlign = "center"; ctx.globalAlpha = 1;
    });
    y += paso;
  });
  return y;
}

// Una planilla: dos renglones por cruce y una columna por categoría, con el ganador resaltado
function dibujarGrilla(ctx, { filas, cats, y, lugar, historia, club, escudos, acento, X, W }) {
  const wCat = Math.min(140, (W - (cats.length > 8 ? 300 : 370)) / cats.length), wNom = W - wCat * cats.length;
  const cab = Math.min(56, lugar * 0.07), sep = Math.min(8, lugar * 0.008);
  const h = Math.min(historia ? 68 : 60, (lugar - cab) / Math.max(1, filas.length) / 2 - sep / 2), r = h * 0.36;
  const total = cab + filas.length * (h * 2 + sep);
  y += Math.max(0, (lugar - total) / 2) * (historia ? 0.6 : 1);
  const claro = mezclar(acento, BLANCO, 0.78);
  ctx.textBaseline = "middle"; ctx.textAlign = "center";
  ctx.fillStyle = acento; ctx.fillRect(X, y, W, cab);
  ctx.fillStyle = textoSobre(acento);
  // Todos los títulos del mismo tamaño: el que necesita el más largo (sin bajar de 18)
  let tamCab = Math.round(cab * 0.5);
  const entran = () => { ctx.font = `900 ${tamCab}px ${FUENTE}`; return cats.every(n => ctx.measureText(n).width <= wCat - 10); };
  while (!entran() && tamCab > 18) tamCab--;
  cats.forEach((n, i) => ctx.fillText(textoAjustado(ctx, n, wCat - 8, 900, tamCab, 11), X + wNom + wCat * (i + 0.5), y + cab / 2));
  y += cab;
  filas.forEach(p => {
    ctx.fillStyle = BLANCO; ctx.fillRect(X, y, W, h * 2);
    [[p.localId, p.localNombre], [p.visitanteId, p.visitanteNombre]].forEach(([id, nombre], k) => {
      const c = club(id, nombre), cy = y + h * (k + 0.5);
      dibujarEscudo(ctx, c, escudos.get(c.docId || c.nombre), X + 14 + r, cy, r);
      ctx.fillStyle = "#111827"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(textoAjustado(ctx, c.nombre || "", wNom - r * 2 - 38, 800, Math.round(Math.min(29, h * 0.5)), 15), X + r * 2 + 26, cy);
    });
    ctx.textAlign = "center";
    p.celdas.forEach((c, i) => {
      const x = X + wNom + wCat * i, m = x + wCat / 2;
      if (c.txt) { ctx.fillStyle = "#92400e"; ctx.fillText(textoAjustado(ctx, c.txt, wCat - 8, 800, Math.round(h * 0.42), 11), m, y + h); }
      else [[c.gl, c.gv], [c.gv, c.gl]].forEach(([g, otro], k) => {
        const gana = g > otro, cy = y + h * (k + 0.5);
        if (gana) { ctx.fillStyle = claro; ctx.fillRect(x, y + h * k, wCat, h); }
        ctx.fillStyle = gana ? "#111827" : "#6b7280"; ctx.font = `${gana ? 900 : 600} ${Math.round(h * 0.54)}px ${FUENTE}`;
        const chico = c.wo && g < otro;
        ctx.fillText(String(g), m, cy - (chico ? h * 0.12 : 0));
        if (chico) { ctx.fillStyle = "#92400e"; ctx.font = `800 ${Math.round(h * 0.26)}px ${FUENTE}`; ctx.fillText("W.O.", m, cy + h * 0.31); }
      });
      ctx.fillStyle = "#e5e7eb"; ctx.fillRect(x, y, 1.5, h * 2);
    });
    y += h * 2 + sep;
  });
  return y;
}

// La tarjeta dibujada, para las columnas de Fair Play
export function tarjeta(ctx, color, cx, cy, w, h) {
  ctx.fillStyle = BLANCO; ctx.fillRect(cx - w / 2 - 2, cy - h / 2 - 2, w + 4, h + 4);
  ctx.fillStyle = color; ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
}

// ── Posiciones, Fair Play y goleadores de una categoría ────────────────────────────────
function dibujarTabla(ctx, { tabla, y, lugar, historia, escudos, acento, X, W }) {
  const { tipo, filas, colores, conAzul } = tabla, posiciones = tipo === "posiciones", fair = tipo === "fairplay", conClub = tipo === "goleadores";
  const h = Math.min(historia ? 92 : 74, lugar / (filas.length + 0.85)), cab = h * 0.85;
  y += Math.max(0, (lugar - cab - h * filas.length) / 2) * (historia ? 0.6 : 1);
  const tam = Math.min(30, h * 0.46), r = Math.min(27, h * 0.38), derecha = X + W;
  // Centro de cada columna de números; el club usa lo que queda
  const cols = [["Pts", 500], ["PJ", 566], ["G", 622], ["E", 676], ["P", 730], ["GF", 792], ["GC", 862]].map(([n, x]) => [n, X + x]);
  const tarjetas = [["rojas", "#dc2626"], ...(conAzul ? [["azules", "#2563eb"]] : []), ["amarillas", "#eab308"]].map(([id, color], i) => ({ id, color, x: derecha - 178 - i * 104 }));
  const fuente = (peso, t) => { ctx.font = `${peso} ${Math.round(t)}px ${FUENTE}`; };
  ctx.textBaseline = "middle";
  ctx.fillStyle = acento; ctx.fillRect(X, y, W, cab);
  ctx.fillStyle = textoSobre(acento); fuente(800, tam * 0.86);
  const cc = y + cab / 2 + 1;
  ctx.textAlign = "center"; ctx.fillText("#", X + 36, cc);
  ctx.textAlign = "left";   ctx.fillText(posiciones || fair ? "Club" : "Jugador", X + 70, cc);
  if (conClub) ctx.fillText("Club", X + 480, cc);
  ctx.textAlign = "center";
  if (posiciones) { cols.forEach(([n, x]) => ctx.fillText(n, x, cc)); ctx.fillText("DG", derecha - 44, cc); }
  else if (fair) { ctx.fillText("Pts", derecha - 64, cc); tarjetas.forEach(c => tarjeta(ctx, c.color, c.x, cc, tam * 0.66, tam * 0.92)); }
  else ctx.fillText("Goles", derecha - 64, cc);
  y += cab;
  filas.forEach((f, i) => {
    const tono = posiciones ? colorDeFila(i, colores) : f.puesto !== 1 ? null : fair ? { fondo: "#dcfce7", barra: "#16a34a" } : { fondo: "#fef9c3", barra: "#eab308" };
    const cy = y + h / 2, club = posiciones || fair ? f : f.club;
    ctx.fillStyle = tono?.fondo || (i % 2 ? "#f3f4f6" : BLANCO); ctx.fillRect(X, y, W, h + 0.5);
    if (tono) { ctx.fillStyle = tono.barra; ctx.fillRect(X, y, 9, h + 0.5); }
    ctx.fillStyle = "#6b7280"; ctx.textAlign = "center"; fuente(700, tam * 0.86); ctx.fillText(String(posiciones ? i + 1 : f.puesto), X + 36, cy + 1);
    const xEsc = X + (posiciones || fair ? 70 : 480) + r;
    if (tipo !== "club") dibujarEscudo(ctx, club, escudos.get(club?.docId), xEsc, cy, r);
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = "#111827";
    if (posiciones) nombreClub(ctx, f.nombre || "", xEsc + r + 12, cy + 1, X + 462 - (xEsc + r + 12), tam, h);
    else if (fair) {
      nombreClub(ctx, f.nombre || "", xEsc + r + 12, cy + 1, tarjetas.at(-1).x - 44 - (xEsc + r + 12), tam, h);
      ctx.textAlign = "center"; fuente(700, tam);
      tarjetas.forEach(c => { ctx.fillStyle = f[c.id] ? "#374151" : "#9ca3af"; ctx.fillText(String(f[c.id]), c.x, cy + 1); });
      ctx.fillStyle = "#111827"; fuente(900, tam * 1.2); ctx.fillText(String(f.pts), derecha - 64, cy + 1);
    } else {
      nombreClub(ctx, f.nombre || "", X + 70, cy + 1, conClub ? 396 : W - 70 - 140, tam, h);
      ctx.fillStyle = "#374151";
      if (conClub) ctx.fillText(textoAjustado(ctx, club?.nombre || "—", derecha - 128 - (xEsc + r + 12), 600, Math.round(tam * 0.88), 16), xEsc + r + 12, cy + 1);
      ctx.fillStyle = "#111827"; ctx.textAlign = "center"; fuente(900, tam * 1.2); ctx.fillText(String(f.total), derecha - 64, cy + 1);
    }
    if (posiciones) {
      const conDesc = f.descuento > 0;
      ctx.textAlign = "center"; ctx.fillStyle = "#111827"; fuente(900, tam * 1.12);
      ctx.fillText(String(f.pts), cols[0][1], cy + 1 - (conDesc ? h * 0.12 : 0));
      if (conDesc) { ctx.fillStyle = "#dc2626"; fuente(700, h * 0.24); ctx.fillText(`−${f.descuento} pts`, cols[0][1], cy + h * 0.3); }
      ctx.fillStyle = "#374151"; fuente(600, tam * 0.95);
      [f.pj, f.g, f.e, f.p, f.gf, f.gc].forEach((v, k) => ctx.fillText(String(v ?? 0), cols[k + 1][1], cy + 1));
      ctx.fillStyle = f.dg > 0 ? "#15803d" : f.dg < 0 ? "#dc2626" : "#374151"; fuente(800, tam * 0.95);
      ctx.textAlign = "right"; ctx.fillText(`${f.dg > 0 ? "+" : ""}${f.dg}`, derecha - 14, cy + 1);
    }
    y += h;
  });
  return y;
}

// ── Flyer ───────────────────────────────────────────────────────────────────
// partidos: los de la fecha (con libres). conResultados: muestra el marcador de los jugados.
// ocultar: partes que no van ("liga", "categoria", "zona", "torneo", "dia", "libre", "sitio").
// resultados: { tipo: "cruces" | "grilla", cats } muestra todas las categorías (cada partido trae sus celdas).
// tabla: { tipo: "posiciones" | "fairplay" | "goleadores" | "club", filas, colores, conAzul, hasta } en lugar de los partidos.
// club: su escudo y su nombre en grande, debajo del título (goleadores de un club).
// fondo: imagen propia (opcional) y oscurecer (0 a 0.8), para que se lea lo de arriba.
export function dibujarFlyer(canvas, { cfg, diseno, tamano, titulo, texto, partidos, clubes, imagenes, conResultados, resultados, tabla, club: clubTitular, fondo, oscurecer = 0.55, ocultar = [], grande = false, ...datos }) {
  const va = parte => !ocultar.includes(parte);
  const categoria = va("categoria") && datos.categoria, dominio = va("sitio") && datos.dominio;
  const lugarTorneo = [resultados && "Resultados", va("zona") && datos.zona, va("torneo") && datos.torneo].filter(Boolean).join(" · ");
  const alto = (TAMANOS.find(t => t.id === tamano) || TAMANOS[0]).alto;
  const historia = tamano === "historia";
  const escala = grande ? escalaMaxima(ANCHO, alto) : 1;   // grande: con la mayor definición
  canvas.width = Math.round(ANCHO * escala); canvas.height = Math.round(alto * escala);
  const ctx = canvas.getContext("2d");
  ctx.scale(escala, escala); ctx.imageSmoothingQuality = "high";
  // Con un color de liga muy claro, los fondos oscuros usan ese color más profundo
  const original = cfg.color || "#1a3a2a";
  const color = diseno !== "claro" && luz(original) > 0.22 ? mezclar(original, "#000000", 0.6) : original;
  const acento = cfg.acento || "#4ade80";
  const { escudos, logo } = imagenes;

  const reales = partidos.filter(p => !p.esLibre), libres = va("libre") ? partidos.filter(p => p.esLibre) : [];
  const club = (id, nombre) => clubes.find(c => c.docId === id) || { docId: id, nombre };
  const diaFecha = diaDeLaFecha(partidos), textoDia = tabla ? tabla.hasta : diaLargo(diaFecha), conDia = va("dia") && !!textoDia;

  // Medidas: arriba el encabezado, en el medio los partidos y abajo el sitio.
  // En la historia se deja libre arriba y abajo, donde Instagram pone sus botones.
  const margen = historia ? 190 : 44, pie = historia ? 230 : 84;
  // Con tablas o con todos los resultados el título va más chico, para que entren números más grandes
  const altoTit = (resultados || tabla) && !historia ? 100 : 134;
  const altoEnc = (va("liga") ? 104 : 0) + (titulo ? altoTit : 0) + (clubTitular ? 124 : 0) + (categoria ? 104 : 0) + (lugarTorneo ? 52 : 0) + (conDia ? 58 : 0);
  const yFilas = margen + altoEnc + 34;
  const altoAbajo = (libres.length ? 54 : 0) + (texto ? 62 : 0);
  const lugar = alto - pie - yFilas - altoAbajo - 10;
  const paso = Math.min(historia ? 150 : 136, lugar / Math.max(1, reales.length));
  const sep = Math.min(14, paso * 0.13), fila = paso - sep;

  // Fondo
  const sobreImagen = !!fondo;
  if (sobreImagen) fondoImagen(ctx, alto, fondo, oscurecer);
  else ({ cancha: fondoCancha, diagonal: fondoDiagonal, noche: fondoNoche, claro: fondoClaro }[diseno] || fondoCancha)(ctx, alto, { color, acento, corteEnc: yFilas - 24 });

  // Colores de cada parte según el diseño, siempre legibles sobre lo que tienen atrás
  const base = sobreImagen || diseno === "noche" ? "#070b12" : color;
  const letra = textoSobre(base);
  const vivo = contraste(acento, base) >= 3 ? acento : letra;
  const oscura = diseno === "noche";
  const e = {
    fila:  !oscura ? BLANCO : sobreImagen ? "rgba(7,11,18,0.66)" : "rgba(255,255,255,0.10)",
    letra: oscura ? BLANCO : "#111827",
    vs:    diseno === "claro" || oscura ? vivo : color,
    sesgo: diseno === "diagonal" ? 26 : 0,
    radio: diseno === "claro" ? 14 : 20,
    oscura,
  };
  if (diseno === "claro") e.vs = contraste(color, BLANCO) >= 3 ? color : "#111827";
  const letraVs = textoSobre(e.vs);
  const abajo = sobreImagen ? letra : diseno === "claro" ? "#374151" : diseno === "cancha" ? BLANCO : letra;

  // Sobre una foto, los textos llevan sombra para que se lean aunque sea clara
  const sombra = si => { ctx.shadowColor = si && sobreImagen ? "rgba(0,0,0,0.75)" : "transparent"; ctx.shadowBlur = si && sobreImagen ? 16 * escala : 0; };

  // ── Encabezado ──
  sombra(true);
  let y = margen;
  ctx.textBaseline = "middle";
  if (va("liga")) {
    const nombreLiga = (cfg.nombre || "").toUpperCase();
    ctx.textAlign = "left";
    const txtLiga = textoAjustado(ctx, nombreLiga, ANCHO - 280, 800, 38, 24);
    const wLiga = ctx.measureText(txtLiga).width, wLogo = logo ? 88 + 20 : 0;
    const x0 = (ANCHO - wLiga - wLogo) / 2;
    if (logo) {
      const k = Math.min(88 / logo.width, 88 / logo.height);
      ctx.drawImage(logo, x0 + (88 - logo.width * k) / 2, y + (88 - logo.height * k) / 2, logo.width * k, logo.height * k);
    }
    ctx.fillStyle = vivo; ctx.fillText(txtLiga, x0 + wLogo, y + 46);
    y += 104;
  }

  ctx.textAlign = "center"; ctx.fillStyle = letra;
  if (titulo) {
    ctx.fillText(textoAjustado(ctx, titulo.toUpperCase(), ANCHO - 100, 900, altoTit - 2, 36), ANCHO / 2, y + altoTit / 2 - 1);
    y += altoTit;
  }

  if (clubTitular) {
    const t = textoAjustado(ctx, clubTitular.nombre || "", ANCHO - 120 - 130, 900, 64, 34), w = ctx.measureText(t).width, x0 = (ANCHO - w - 130) / 2;
    ctx.textAlign = "left"; ctx.fillText(t, x0 + 130, y + 56);
    sombra(false);
    ctx.fillStyle = BLANCO; ctx.beginPath(); ctx.arc(x0 + 54, y + 54, 56, 0, Math.PI * 2); ctx.fill();
    dibujarEscudo(ctx, clubTitular, escudos.get(clubTitular.docId), x0 + 54, y + 54, 46);
    sombra(true);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    y += 124;
  }

  if (categoria) {
    const t = textoAjustado(ctx, textoCategoria(categoria), ANCHO - 200, 800, 58, 34);
    const w = ctx.measureText(t).width + 80;
    ctx.fillStyle = vivo; caja(ctx, (ANCHO - w) / 2, y + 4, w, 84, 42, e.sesgo);
    sombra(false);
    ctx.fillStyle = textoSobre(vivo); ctx.fillText(t, ANCHO / 2, y + 48);
    sombra(true);
    y += 104;
  }
  ctx.fillStyle = letra;
  if (lugarTorneo) {
    ctx.fillText(textoAjustado(ctx, lugarTorneo, ANCHO - 120, 600, 36, 24), ANCHO / 2, y + 24);
    y += 52;
  }
  if (conDia) {
    ctx.fillStyle = vivo;
    ctx.fillText(textoAjustado(ctx, textoDia, ANCHO - 120, 800, 44, 30), ANCHO / 2, y + 28);
  }

  sombra(false);

  const X = 46, W = ANCHO - X * 2;
  if (tabla) y = dibujarTabla(ctx, { tabla, y: yFilas, lugar, historia, escudos, acento, X, W });
  else if (resultados) {
    const medidas = { filas: reales, cats: abreviarCategorias(resultados.cats), y: yFilas, lugar, historia, club, escudos, e, letraVs, acento, X, W };
    y = resultados.tipo === "grilla" ? dibujarGrilla(ctx, medidas) : dibujarTarjetas(ctx, medidas);
  } else dibujarPartidos();

  // ── Partidos ── (si son pocos, centrados en el lugar que queda)
  function dibujarPartidos() {
    y = yFilas + Math.max(0, (lugar - paso * reales.length) / 2) * (historia ? 0.6 : 1);
    const r = Math.min(46, fila * 0.4), centro = ANCHO / 2;
    const tamNombre = Math.min(36, Math.max(22, fila * 0.34)), wVs = 124, bordeEsc = X + e.sesgo + 18 + r;
    reales.forEach(p => {
      const L = club(p.localId, p.localNombre), V = club(p.visitanteId, p.visitanteNombre), cy = y + fila / 2;
      ctx.fillStyle = e.fila; caja(ctx, X, y, W, fila, Math.min(e.radio, fila / 3), e.sesgo);
      if (diseno === "claro") { ctx.fillStyle = conAlfa(color, 0.9); ctx.fillRect(X, y + fila - 3, W, 3); }
      [[L, bordeEsc], [V, ANCHO - bordeEsc]].forEach(([c, x]) => {
        if (oscura) { ctx.fillStyle = BLANCO; ctx.beginPath(); ctx.arc(x, cy, r + 4, 0, Math.PI * 2); ctx.fill(); }
        dibujarEscudo(ctx, c, escudos.get(c.docId || c.nombre), x, cy, r);
      });
      const max = centro - wVs / 2 - 14 - (bordeEsc + r + 16);
      ctx.fillStyle = e.letra; ctx.textBaseline = "middle";
      ctx.textAlign = "left";  nombreClub(ctx, L.nombre || "", bordeEsc + r + 16, cy, max, tamNombre, fila);
      ctx.textAlign = "right"; nombreClub(ctx, V.nombre || "", ANCHO - bordeEsc - r - 16, cy, max, tamNombre, fila);

      // Centro: "VS", el resultado o el aviso de que cambió el día
      const jugado = conResultados && p.jugado;
      const aviso = jugado ? (p.wo ? "W.O." : "") : p.postergado ? "Postergado"
        : p.fechaReprogramada ? dia(p.fechaReprogramada) : p.fecha && p.fecha !== diaFecha ? dia(p.fecha) : "";
      const hc = Math.min(64, fila * 0.62);
      ctx.fillStyle = e.vs; caja(ctx, centro - wVs / 2, cy - hc / 2, wVs, hc, 12, e.sesgo ? 14 : 0);
      ctx.fillStyle = letraVs; ctx.textAlign = "center";
      const principal = jugado ? (p.perdidoAmbos ? "W-W" : `${p.golesLocal}-${p.golesVisitante}`) : "VS";
      ctx.font = `900 ${Math.round(hc * (aviso ? 0.44 : jugado ? 0.62 : 0.54))}px ${FUENTE}`;
      ctx.fillText(principal, centro, cy + 1 - (aviso ? hc * 0.2 : 0));
      if (aviso) { ctx.fillText(textoAjustado(ctx, aviso, wVs - 16, 700, Math.round(hc * 0.32), 11), centro, cy + hc * 0.25); }
      y += paso;
    });
  }

  // ── Libre, texto propio y sitio ──
  sombra(true);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  y += 4;
  if (libres.length) {
    const nombres = [...new Set(libres.map(p => club(p.localId || p.visitanteId, p.localNombre).nombre).filter(Boolean))].join(", ");
    ctx.fillStyle = abajo;
    ctx.fillText(textoAjustado(ctx, `Libre: ${nombres}`, ANCHO - 120, 700, 32, 22), ANCHO / 2, y + 27);
    y += 54;
  }
  if (texto) {
    // (en la cancha va en blanco: el color de la liga puede perderse sobre el pasto)
    ctx.fillStyle = sobreImagen ? vivo : diseno === "claro" ? "#111827" : diseno === "cancha" ? BLANCO : vivo;
    ctx.fillText(textoAjustado(ctx, texto, ANCHO - 100, 800, 40, 24), ANCHO / 2, y + 32);
  }
  if (dominio) {
    ctx.fillStyle = abajo; ctx.font = `700 32px ${FUENTE}`;
    ctx.fillText(dominio, ANCHO / 2, alto - pie + 42);
  }
}
