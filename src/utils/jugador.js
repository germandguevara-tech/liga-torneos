// Goles y tarjetas de un jugador: una sola regla para reconocerlo en toda la app.
import { normalTxt } from "./goleadores";

export const nombreJugador = j => [j.apellido, j.nombre].filter(Boolean).join(", ");

// Un gol o una tarjeta es suyo si tiene su ficha o, en los cargados solo con el nombre
// (sin ficha), si coinciden el nombre y el club
export function esDelJugador(item, p, jugador) {
  if (item.jugadorId && jugador.docId && item.jugadorId === jugador.docId) return true;
  if ((item.equipo === "local" ? p.localId : p.visitanteId) !== jugador.clubId) return false;
  return normalTxt(item.nombre) === normalTxt(nombreJugador(jugador));
}

// fichas: las del mismo jugador (puede tener una por torneo). Totales y detalle por partido:
// { goles, amarilla, azul, roja, detalle: [{ partido, esLocal, goles, amarilla, azul, roja }] }
export function numerosDelJugador(fichas, partidos) {
  const total = { goles: 0, amarilla: 0, azul: 0, roja: 0, detalle: [] };
  const suyo = (x, p) => fichas.some(f => esDelJugador(x, p, f));
  (partidos || []).filter(p => p.jugado).forEach(p => {
    const n = { goles: 0, amarilla: 0, azul: 0, roja: 0 };
    let equipo = null;
    (p.goles || []).forEach(g => { if (!g.enContra && suyo(g, p)) { n.goles += g.cantidad || 1; equipo = g.equipo; } });
    (p.tarjetas || []).forEach(t => { if (n[t.tipo] != null && suyo(t, p)) { n[t.tipo]++; equipo = t.equipo; } });
    if (!equipo) return;
    Object.keys(n).forEach(k => { total[k] += n[k]; });
    total.detalle.push({ partido: p, esLocal: equipo === "local", ...n });
  });
  return total;
}
