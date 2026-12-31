// Goleadores: un solo cálculo para el sitio y para los flyers del panel.
//
// - Cuenta solo a los jugadores de los clubes de la zona (en un interzonal no suma el rival
//   de la otra zona). Los goles en contra no son de nadie.
// - Si en Reglas se eligió "Sumar los goles de otros torneos", a cada jugador (reconocido por
//   su personaId) se le suman sus goles en esos torneos, en la categoría del mismo nombre. Un mismo
//   partido no se cuenta dos veces (los interzonales están en las dos zonas).
import { datosDeOtrasZonas, personasDe } from "../admin/sanciones";

export const normalTxt = t => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Tabla con lugares compartidos: los empatados llevan el mismo número
export const puestos = (lista, valor) => lista.map((x, i) => (i > 0 && valor(x) === valor(lista[i - 1]) ? null : i + 1))
  .reduce((acc, n, i) => [...acc, n ?? acc[i - 1]], []);

// Los goles de otros torneos, en las categorías nombradas (null si no hay torneos elegidos)
// Devuelve { personas: Map, goles: [{ persona, docId, cantidad, zonaNombre, categoria }] }
export async function golesDeOtrosTorneos({ ligaId, rutas, partidos, categorias }) {
  if (!rutas?.length || !ligaId) return null;
  const nombres = new Set(categorias.map(normalTxt));
  const otras = await datosDeOtrasZonas(ligaId, rutas, { soloPublicadas: true });
  const goles = otras.flatMap(z => {
    const nombre = new Map(z.categorias.map(c => [c.docId, normalTxt(c.nombre)]));
    return z.partidos
      .filter(p => p.jugado && nombres.has(normalTxt(nombre.get(p.catId))))
      .flatMap(p => (p.goles || []).filter(g => !g.enContra && g.jugadorId)
        .map(g => ({ jugadorId: g.jugadorId, docId: `${p.catId}/${p.docId}`, cantidad: g.cantidad || 1, zonaNombre: z.nombre, categoria: normalTxt(nombre.get(p.catId)) })));
  });
  const propios = partidos.flatMap(p => (p.goles || []).map(g => g.jugadorId));
  const personas = await personasDe(ligaId, [...propios, ...goles.map(g => g.jugadorId)]);
  return { personas, goles: goles.map(g => ({ ...g, persona: personas.get(g.jugadorId) })).filter(g => g.persona) };
}

// partidos: los de UNA categoría. Devuelve los goleadores ordenados, con aca, otros y total
export function calcularGoleadores({ partidos, clubes, externos, categoria }) {
  const ids = new Set(clubes.map(c => c.docId));
  const mapa = {};
  partidos.filter(p => p.jugado && Array.isArray(p.goles)).forEach(p => {
    p.goles.forEach(g => {
      if (g.enContra) return;   // el gol en contra no es de un jugador
      const clubId = g.equipo === "local" ? p.localId : p.visitanteId;
      if (!ids.has(clubId)) return;   // rival de otra zona en un interzonal
      const key = `${g.jugadorId || normalTxt(g.nombre)}||${clubId}`;
      if (!mapa[key]) mapa[key] = { nombre: g.nombre, jugadorId: g.jugadorId, clubId, aca: 0, otros: 0, deDonde: new Map(), partidos: new Set() };
      mapa[key].aca += (g.cantidad || 1);
      mapa[key].partidos.add(`${p.catId || ""}/${p.docId}`);
      if (g.jugadorId && !mapa[key].jugadorId) mapa[key].jugadorId = g.jugadorId;
    });
  });
  if (externos) {
    const cat = normalTxt(categoria);
    const deLaCategoria = externos.goles.filter(g => g.categoria === cat);
    for (const j of Object.values(mapa)) {
      const persona = j.jugadorId && externos.personas.get(j.jugadorId);
      if (!persona) continue;
      for (const g of deLaCategoria) {
        if (g.persona !== persona || j.partidos.has(g.docId)) continue;
        j.partidos.add(g.docId);
        j.otros += g.cantidad;
        j.deDonde.set(g.zonaNombre, (j.deDonde.get(g.zonaNombre) || 0) + g.cantidad);
      }
    }
  }
  return Object.values(mapa).map(j => ({ ...j, total: j.aca + j.otros })).filter(x => x.total > 0)
    .sort((a, b) => b.total - a.total || (a.nombre || "").localeCompare(b.nombre || ""));
}

// "Hasta la Fecha 7": la última con algún partido jugado
export function hastaLaFecha(partidos) {
  const fechas = partidos.filter(p => p.jugado && !p.esLibre && Number.isFinite(p.jornada)).map(p => p.jornada);
  return fechas.length ? `Hasta la Fecha ${Math.max(...fechas)}` : "";
}
