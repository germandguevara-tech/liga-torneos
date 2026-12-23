// Tarjetas y suspensiones de una zona.
//
// Las suspensiones se guardan en zonas/{z}/suspensiones. Las fechas que no juega el
// sancionado se calculan con el fixture de SU club en SU categoría:
//   - se cuentan las fechas siguientes a la de la sanción, en orden;
//   - la fecha en que el club queda libre no cuenta;
//   - si un partido de esas fechas se posterga, sigue siendo de la sanción: cuando se
//     juegue, él no lo juega. La sanción queda cumplida cuando se jugaron todos.
import * as XLSX from "xlsx";
import { collection, getDocs } from "firebase/firestore";

// Todos los partidos de la zona, con su categoría
export async function partidosDeZona(zonaRef, categorias) {
  const listas = await Promise.all(categorias.map(c =>
    getDocs(collection(zonaRef, "categorias", c.docId, "partidos"))
      .then(s => s.docs.map(d => ({ docId: d.id, catId: c.docId, ...d.data() })))
      .catch(() => [])));
  return listas.flat();
}

const normal = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
// El mismo jugador: por id, o por nombre dentro del club si la tarjeta es vieja (sin id)
export const claveJugador = t => t.jugadorId ? "id:" + t.jugadorId : "n:" + normal(t.nombre) + "|" + t.clubId;

// Cada tarjeta cargada en el fixture, con su jugador, club, categoría y fecha
export function tarjetasDe(partidos) {
  const lista = [];
  partidos.forEach(p => {
    if (p.esLibre) return;
    (p.tarjetas || []).forEach(t => {
      if (!t || !t.tipo || !t.nombre) return;
      const local = t.equipo === "local";
      const tj = {
        tipo: t.tipo, nombre: t.nombre, jugadorId: t.jugadorId || "",
        clubId: local ? p.localId : p.visitanteId, clubNombre: local ? p.localNombre : p.visitanteNombre,
        rivalNombre: local ? p.visitanteNombre : p.localNombre,
        catId: p.catId, jornada: p.jornada, fecha: p.fecha || "", partidoId: p.docId,
      };
      tj.clave = claveJugador(tj);
      lista.push(tj);
    });
  });
  return lista.sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0) || (a.fecha || "").localeCompare(b.fecha || ""));
}

// Fechas que no juega un sancionado. { fechas, vuelve, cumplida, faltan, completa }
export function calcularSuspension(partidos, { clubId, categoriaId, fechaSancion, cantidadFechas }) {
  const cant = Math.max(1, Number(cantidadFechas) || 1);
  const delClub = partidos.filter(p => p.catId === categoriaId && !p.esLibre && (p.localId === clubId || p.visitanteId === clubId));
  if (!clubId || !categoriaId || delClub.length === 0) {
    // Sin fixture para calcular (por ejemplo una sanción vieja): números de fecha seguidos
    const fechas = Array.from({ length: cant }, (_, i) => fechaSancion + 1 + i);
    return { fechas, vuelve: fechaSancion + cant + 1, cumplida: false, faltan: [], completa: false, sinFixture: true };
  }
  const jornadas = [...new Set(delClub.map(p => p.jornada))].sort((a, b) => a - b);
  const siguientes = jornadas.filter(j => j > fechaSancion);
  const fechas = siguientes.slice(0, cant);
  const completa = fechas.length === cant;
  const despues = siguientes.slice(cant);
  const ultima = fechas.length ? fechas[fechas.length - 1] : fechaSancion;
  const vuelve = despues.length ? despues[0] : ultima + (cant - fechas.length) + 1;
  const faltan = fechas
    .map(j => ({ jornada: j, partidos: delClub.filter(p => p.jornada === j) }))
    .filter(f => f.partidos.some(p => !p.jugado))
    .map(f => ({ jornada: f.jornada, postergado: f.partidos.some(p => p.postergado && !p.jugado) }));
  return { fechas, vuelve, cumplida: completa && faltan.length === 0, faltan, completa };
}

export function textoFechas(lista) {
  if (lista.length === 0) return "";
  if (lista.length === 1) return `Fecha ${lista[0]}`;
  return `Fechas ${lista.slice(0, -1).join(", ")} y ${lista[lista.length - 1]}`;
}

// Rojas y amarillas acumuladas que todavía no tienen sanción.
// reglas: { usaAcumAmarillas, amarillasCada, amarillasFechas }
export function pendientesDeSancion(tarjetas, suspensiones, reglas) {
  const claves = new Set(suspensiones.map(s => s.origen?.clave).filter(Boolean));
  // Una sanción cargada a mano (antes de esto) para ese jugador en esa fecha también vale
  const yaSancionado = (t, jornada) => suspensiones.some(s =>
    !s.origen && s.categoriaId === t.catId && s.fechaSancion === jornada &&
    ((t.jugadorId && s.jugadorDocId === t.jugadorId) || normal(s.jugadorNombre) === normal(t.nombre)));
  const lista = [];

  tarjetas.filter(t => t.tipo === "roja").forEach(t => {
    const clave = `roja|${t.catId}|${t.partidoId}|${t.clave}`;
    if (claves.has(clave) || yaSancionado(t, t.jornada)) return;
    lista.push({ ...t, claveJugador: t.clave, origenTipo: "roja", clave, fechasSugeridas: 1, texto: `Roja en Fecha ${t.jornada} vs ${t.rivalNombre}` });
  });

  if (reglas?.usaAcumAmarillas) {
    const cada = Math.max(1, Number(reglas.amarillasCada) || 5);
    const grupos = new Map();
    tarjetas.filter(t => t.tipo === "amarilla").forEach(t => {
      const k = t.catId + "|" + t.clave;
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(t);
    });
    grupos.forEach(am => {
      for (let n = 1; n * cada <= am.length; n++) {
        const t = am[n * cada - 1];
        const clave = `amarillas|${t.catId}|${t.clave}|${n}`;
        if (claves.has(clave) || yaSancionado(t, t.jornada)) continue;
        lista.push({ ...t, claveJugador: t.clave, origenTipo: "amarillas", clave, fechasSugeridas: Math.max(1, Number(reglas.amarillasFechas) || 1),
          texto: `Llegó a ${n * cada} amarillas (la ${n * cada}ª en Fecha ${t.jornada} vs ${t.rivalNombre})` });
      }
    });
  }
  return lista.sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0));
}

// Resumen por jugador: amarillas, rojas y azules (con filtros ya aplicados a las tarjetas)
export function resumenPorJugador(tarjetas) {
  const m = new Map();
  tarjetas.forEach(t => {
    const k = t.catId + "|" + t.clave;
    if (!m.has(k)) m.set(k, { clave: k, nombre: t.nombre, jugadorId: t.jugadorId, clubId: t.clubId, clubNombre: t.clubNombre, catId: t.catId, amarilla: 0, roja: 0, azul: 0, tarjetas: [] });
    const r = m.get(k);
    r[t.tipo] = (r[t.tipo] || 0) + 1;
    r.tarjetas.push(t);
  });
  return [...m.values()].sort((a, b) => b.roja - a.roja || b.amarilla - a.amarilla || b.azul - a.azul || a.nombre.localeCompare(b.nombre));
}

const TIPO = { amarilla: "Amarilla", roja: "Roja", azul: "Azul" };
const fechaLeg = iso => { if (!iso) return ""; const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };

export function exportarTarjetasExcel({ filas, nombreCat, conAzul, titulo }) {
  const wb = XLSX.utils.book_new();
  const resumen = [["Jugador", "Club", "Categoría", "Amarillas", "Rojas", ...(conAzul ? ["Azules"] : [])],
    ...filas.map(f => [f.nombre, f.clubNombre, nombreCat(f.catId), f.amarilla, f.roja, ...(conAzul ? [f.azul] : [])])];
  const h1 = XLSX.utils.aoa_to_sheet(resumen);
  h1["!cols"] = [{ wch: 28 }, { wch: 22 }, { wch: 14 }, { wch: 10 }, { wch: 8 }, { wch: 8 }];
  XLSX.utils.book_append_sheet(wb, h1, "Resumen");
  const detalle = [["Fecha", "Día", "Jugador", "Club", "Categoría", "Rival", "Tarjeta"],
    ...filas.flatMap(f => f.tarjetas).sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0))
      .map(t => [t.jornada, fechaLeg(t.fecha), t.nombre, t.clubNombre, nombreCat(t.catId), t.rivalNombre, TIPO[t.tipo] || t.tipo])];
  const h2 = XLSX.utils.aoa_to_sheet(detalle);
  h2["!cols"] = [{ wch: 7 }, { wch: 11 }, { wch: 28 }, { wch: 22 }, { wch: 14 }, { wch: 22 }, { wch: 9 }];
  XLSX.utils.book_append_sheet(wb, h2, "Detalle");
  XLSX.writeFile(wb, `${titulo.replace(/[\\/:*?"<>|]/g, "-")}.xlsx`);
}
