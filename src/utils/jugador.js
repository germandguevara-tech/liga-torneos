// Goles y tarjetas de un jugador: una sola regla para reconocerlo en toda la app.

export const nombreJugador = j => [j.apellido, j.nombre].filter(Boolean).join(", ");

// Un gol o una tarjeta es suyo solo si se cargó a su ficha. Los viejos, guardados solo con el
// nombre, no cuentan (decisión de la liga): dos jugadores pueden llamarse igual.
export const esDelJugador = (item, jugador) => !!item.jugadorId && item.jugadorId === jugador.docId;

// fichas: las del mismo jugador (puede tener una por torneo). Totales y detalle por partido:
// { goles, amarilla, azul, roja, detalle: [{ partido, esLocal, goles, amarilla, azul, roja }] }
export function numerosDelJugador(fichas, partidos) {
  const total = { goles: 0, amarilla: 0, azul: 0, roja: 0, detalle: [] };
  const suyo = x => fichas.some(f => esDelJugador(x, f));
  (partidos || []).filter(p => p.jugado).forEach(p => {
    const n = { goles: 0, amarilla: 0, azul: 0, roja: 0 };
    let equipo = null;
    (p.goles || []).forEach(g => { if (!g.enContra && suyo(g)) { n.goles += g.cantidad || 1; equipo = g.equipo; } });
    (p.tarjetas || []).forEach(t => { if (n[t.tipo] != null && suyo(t)) { n[t.tipo]++; equipo = t.equipo; } });
    if (!equipo) return;
    Object.keys(n).forEach(k => { total[k] += n[k]; });
    total.detalle.push({ partido: p, esLocal: equipo === "local", ...n });
  });
  return total;
}
