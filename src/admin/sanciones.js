// Tarjetas y suspensiones de una zona.
//
// Las suspensiones se guardan en zonas/{z}/suspensiones. Las fechas que no juega el
// sancionado se calculan con el fixture de SU club en SU categoría:
//   - se cuentan las fechas siguientes a la de la sanción, en orden;
//   - la fecha en que el club queda libre no cuenta;
//   - si un partido de esas fechas se posterga, sigue siendo de la sanción: cuando se
//     juegue, él no lo juega. La sanción queda cumplida cuando se jugaron todos.
// Las de directivos, público y club valen para TODO el club: cuentan las fechas del club
// en cualquier categoría. La fecha de la expulsión no descuenta (se empieza en la siguiente).
import * as XLSX from "xlsx";
import { collection, doc, getDoc, getDocs, query, where, documentId } from "firebase/firestore";
import { db } from "../firebase";

// A quién se sanciona (campo "clase"; las que no lo tienen son de jugadores)
export const CLASES = {
  jugador:   { nombre: "Jugador",   plural: "Jugadores",  icono: "persona" },
  directivo: { nombre: "Directivo", plural: "Directivos", icono: "directivo" },
  publico:   { nombre: "Público",   plural: "Público",    icono: "personas" },
  club:      { nombre: "Club",      plural: "Club",       icono: "escudo" },
};
export const CARGOS = ["Técnico", "Ayudante técnico", "Delegado", "Subdelegado", "Otro"];
export const claseDe = s => CLASES[s?.clase] ? s.clase : "jugador";
export const esDeTodoElClub = s => claseDe(s) !== "jugador";
// Lo que va debajo del nombre: el cargo del directivo, "Público" o "Club"
export const cargoDe = s => claseDe(s) === "directivo" ? (s.cargo || "Directivo") : CLASES[claseDe(s)].nombre;
// Qué clases se ven en el sitio (se elige en Reglas)
export const VISIBLES_POR_DEFECTO = ["jugador"];

const leCuenta = (p, s) => esDeTodoElClub(s) || p.catId === s.categoriaId;
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// Los partidos de play off van después del fixture: se numeran desde acá (una ronda
// ocupa dos números, ida y vuelta) y se muestran con el nombre de la ronda.
export const JORNADA_PO = 1000;
export const esJornadaPO = j => j >= JORNADA_PO;

// Todos los partidos de la zona, con su categoría. tipoPlayoff ("club" | "categoria")
// suma también los partidos de play off de la zona, uno por categoría y por partido.
// opciones.soloPublicadas: del play off, solo las rondas publicadas (para el sitio)
export async function partidosDeZona(zonaRef, categorias, tipoPlayoff = null, opciones = {}) {
  const listas = await Promise.all(categorias.map(c =>
    getDocs(collection(zonaRef, "categorias", c.docId, "partidos"))
      .then(s => s.docs.map(d => ({ docId: d.id, catId: c.docId, ...d.data() })))
      .catch(() => [])));
  const po = tipoPlayoff ? await partidosPlayOff(zonaRef, categorias, tipoPlayoff, opciones).catch(() => []) : [];
  return [...listas.flat(), ...po];
}

export async function partidosPlayOff(zonaRef, categorias, tipoPlayoff, { soloPublicadas = false } = {}) {
  const out = [];
  async function leer(copasCol, catIds, esModoClub) {
    const copas = await getDocs(copasCol).catch(() => null);
    if (!copas) return;
    await Promise.all(copas.docs.map(async c => {
      const ramas = (await getDocs(collection(c.ref, "ramas"))).docs.map(d => ({ docId: d.id, ...d.data() }))
        .sort((a, b) => (a.orden || 0) - (b.orden || 0));
      ramas.forEach((rama, ri) => (rama.partidos || []).forEach(p => {
        if (!p.localId || !p.visitanteId) return;
        if (soloPublicadas && !rama.publicada) return;
        (p.idaVuelta ? ["ida", "vuelta"] : ["ida"]).forEach(pi => {
          const v = pi === "vuelta", suf = v ? "Vuelta" : "";
          const base = {
            jornada: JORNADA_PO + ri * 2 + (v ? 2 : 1), esPlayoff: true, esLibre: false,
            etiquetaFecha: rama.nombre + (p.idaVuelta ? (v ? " (vuelta)" : " (ida)") : ""),
            fecha: (v ? p.diaVuelta : p.dia) || "",
            localId: v ? p.visitanteId : p.localId, visitanteId: v ? p.localId : p.visitanteId,
            localNombre: v ? p.visitanteNombre : p.localNombre, visitanteNombre: v ? p.localNombre : p.visitanteNombre,
            jugado: !!(v ? p.jugadoVuelta : p.jugado),
          };
          for (const catId of catIds) {
            const r = esModoClub ? p["catResultados" + suf]?.[catId] : null;
            out.push({
              ...base, docId: `po_${c.id}_${p.id}_${pi}`, catId,
              tarjetas: esModoClub ? (r?.tarjetas || []) : (p["tarjetas" + suf] || []),
              goles: esModoClub ? (r?.goles || []) : (p["goles" + suf] || []),
            });
          }
        });
      }));
    }));
  }
  if (tipoPlayoff === "club") await leer(collection(zonaRef, "playoffCopas"), categorias.map(c => c.docId), true);
  else await Promise.all(categorias.map(cat =>
    leer(collection(doc(collection(zonaRef, "playoffCategorias"), cat.docId), "copas"), [cat.docId], false)));
  return out;
}

// Nombre de una fecha del club: "Fecha 7" o la ronda del play off ("Semifinal (ida)")
export function nombreFecha(partidos, s, jornada) {
  const { clubId } = s;
  const p = partidos.find(x => leCuenta(x, s) && x.jornada === jornada && (x.localId === clubId || x.visitanteId === clubId));
  if (p?.etiquetaFecha) return p.etiquetaFecha;
  return esJornadaPO(jornada) ? "el próximo partido" : `Fecha ${jornada}`;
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
        etiqueta: p.etiquetaFecha || `Fecha ${p.jornada}`, esPlayoff: !!p.esPlayoff,
      };
      tj.clave = claveJugador(tj);
      lista.push(tj);
    });
  });
  return lista.sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0) || (a.fecha || "").localeCompare(b.fecha || ""));
}

// Fechas que no juega un sancionado. { fechas, vuelve, cumplida, faltan, completa }
// modo "dia": hasta un día (inclusive). modo "anotada": sin suspensión, queda escrita.
export function calcularSuspension(partidos, s) {
  const { clubId, categoriaId, fechaSancion, cantidadFechas } = s;
  if (s.modo === "dia") return { modo: "dia", fechas: [], faltan: [], vuelve: 0, completa: true, cumplida: !!s.hastaDia && hoyISO() > s.hastaDia };
  if (s.modo === "anotada") return { modo: "anotada", fechas: [], faltan: [], vuelve: 0, completa: true, cumplida: false };
  const cant = Math.max(1, Number(cantidadFechas) || 1);
  const delClub = partidos.filter(p => leCuenta(p, s) && !p.esLibre && (p.localId === clubId || p.visitanteId === clubId));
  if (!clubId || (!categoriaId && !esDeTodoElClub(s)) || delClub.length === 0) {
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

// nombre(j): nombre de esa fecha (ej. la ronda del play off); sin nombre, "Fecha j"
export function textoFechas(lista, nombre) {
  if (lista.length === 0) return "";
  const et = lista.map(j => (nombre ? nombre(j) : null));
  if (et.some(x => x && !/^Fecha \d+$/.test(x))) {
    const partes = lista.map((j, i) => et[i] || `Fecha ${j}`);
    return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
  }
  if (lista.length === 1) return `Fecha ${lista[0]}`;
  return `Fechas ${lista.slice(0, -1).join(", ")} y ${lista[lista.length - 1]}`;
}

// ── Otros torneos (sumar amarillas del Apertura en el Clausura, por ejemplo) ──────
// rutas: [{ ruta: "temporadas/t/competencias/c/zonas/z", nombre }]
export async function datosDeOtrasZonas(ligaId, rutas, opciones = {}) {
  return Promise.all((rutas || []).map(async ({ ruta, nombre }) => {
    try {
      const zonaRef = doc(db, "ligas", ligaId, ...ruta.split("/"));
      const compRef = zonaRef.parent.parent;
      const [zSnap, cSnap, sSnap] = await Promise.all([getDoc(zonaRef), getDocs(collection(compRef, "categorias")), getDocs(collection(zonaRef, "suspensiones"))]);
      const z = zSnap.data() || {};
      const categorias = cSnap.docs.map(d => ({ docId: d.id, ...d.data() }));
      const tipoPlayoff = ["copa_club", "elim_club"].includes(z.tipo) ? (z.tipoPlayoff || "club") : null;
      const partidos = await partidosDeZona(zonaRef, categorias, tipoPlayoff, opciones);
      return { ruta, nombre, zonaRef, categorias, partidos, suspensiones: sSnap.docs.map(d => ({ docId: d.id, ...d.data() })) };
    } catch {
      return { ruta, nombre, error: true, categorias: [], partidos: [], suspensiones: [] };
    }
  }));
}

// Número de persona de cada ficha (por id), para reconocer al jugador en otro torneo
export async function personasDe(ligaId, ids) {
  const unicos = [...new Set(ids.filter(Boolean))];
  const m = new Map();
  for (let i = 0; i < unicos.length; i += 30) {
    const s = await getDocs(query(collection(db, "ligas", ligaId, "jugadores"), where(documentId(), "in", unicos.slice(i, i + 30)))).catch(() => null);
    s?.docs.forEach(d => { if (d.data().personaId) m.set(d.id, d.data().personaId); });
  }
  return m;
}

// Clave para sumar amarillas entre torneos: persona + nombre de la categoría
export const claveAcumulada = (t, persona, nombreCat) => persona ? `persona:${persona}|${normal(nombreCat)}` : `${t.catId}|${t.clave}`;

// Rojas y amarillas acumuladas que todavía no tienen sanción.
// reglas: { usaAcumAmarillas, amarillasCada, amarillasFechas, amarillasPlayoffDeCero }
// externas: amarillas de otros torneos que se suman (con claveAcum y zonaNombre); van antes.
export function pendientesDeSancion(tarjetas, suspensiones, reglas, externas = []) {
  const claves = new Set(suspensiones.map(s => s.origen?.clave).filter(Boolean));
  // Una sanción cargada para ese jugador en esa fecha (a mano, o por amarillas) también vale
  const yaSancionado = (t, jornada, tipo) => suspensiones.some(s =>
    !esDeTodoElClub(s) && (!s.origen || s.origen.tipo === tipo) && s.categoriaId === t.catId && s.fechaSancion === jornada &&
    ((t.jugadorId && s.jugadorDocId === t.jugadorId) || normal(s.jugadorNombre) === normal(t.nombre)));
  const lista = [];

  tarjetas.filter(t => t.tipo === "roja").forEach(t => {
    const clave = `roja|${t.catId}|${t.partidoId}|${t.clave}`;
    if (claves.has(clave) || yaSancionado(t, t.jornada, "roja")) return;
    lista.push({ ...t, claveJugador: t.clave, origenTipo: "roja", clave, fechasSugeridas: 1, texto: `Roja en ${t.etiqueta} vs ${t.rivalNombre}` });
  });

  if (reglas?.usaAcumAmarillas) {
    const cada = Math.max(1, Number(reglas.amarillasCada) || 5);
    const grupos = new Map();
    const propias = tarjetas.filter(t => t.tipo === "amarilla");
    const ajenas = externas.filter(t => t.tipo === "amarilla").map(t => ({ ...t, externa: true }));
    const conAjenas = ajenas.length > 0;
    [...ajenas, ...propias].forEach(t => {
      let k = t.claveAcum || (t.catId + "|" + t.clave);
      if (reglas.amarillasPlayoffDeCero && t.esPlayoff && !t.externa) k += "|po";
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(t);
    });
    grupos.forEach(am => {
      for (let n = 1; n * cada <= am.length; n++) {
        const t = am[n * cada - 1];
        if (t.externa) continue; // llegó al límite en el otro torneo: se sanciona allá
        // Con otros torneos la cuenta cambia: la clave es la tarjeta que llegó al límite
        const clave = conAjenas ? `amarillas|${t.catId}|${t.partidoId}|${t.clave}` : `amarillas|${t.catId}|${t.clave}|${n}`;
        if (claves.has(clave) || yaSancionado(t, t.jornada, "amarillas")) continue;
        const deOtros = am.slice(0, n * cada).filter(x => x.externa);
        const otros = deOtros.length ? ` · ${deOtros.length} de ${[...new Set(deOtros.map(x => x.zonaNombre))].join(", ")}` : "";
        lista.push({ ...t, claveJugador: t.clave, origenTipo: "amarillas", clave, fechasSugeridas: Math.max(1, Number(reglas.amarillasFechas) || 1),
          texto: `Llegó a ${n * cada} amarillas (la ${n * cada}ª en ${t.etiqueta} vs ${t.rivalNombre}${otros})` });
      }
    });
  }
  return lista.sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0));
}

// Sanciones de otros torneos que quedaron sin terminar de cumplir (su club no tenía
// más partidos). faltan = fechas que le quedan.
export function sancionesSinTerminar(otras, propias) {
  const pasadas = new Set(propias.map(s => s.origen?.clave).filter(Boolean));
  const out = [];
  for (const z of otras) {
    for (const s of z.suspensiones) {
      if (s.cumplida || s.descartada) continue;
      const est = calcularSuspension(z.partidos, s);
      if (est.sinFixture || est.completa) continue;
      // Las fechas que todavía tiene allá se cumplen allá; pasan las que no tienen partido
      const faltan = (Number(s.cantidadFechas) || 1) - est.fechas.length;
      const clave = `arrastre|${z.ruta}|${s.docId}`;
      if (faltan > 0 && !pasadas.has(clave)) out.push({ ...s, faltan, clave, zona: z });
    }
  }
  return out;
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
      .map(t => [t.etiqueta || t.jornada, fechaLeg(t.fecha), t.nombre, t.clubNombre, nombreCat(t.catId), t.rivalNombre, TIPO[t.tipo] || t.tipo])];
  const h2 = XLSX.utils.aoa_to_sheet(detalle);
  h2["!cols"] = [{ wch: 16 }, { wch: 11 }, { wch: 28 }, { wch: 22 }, { wch: 14 }, { wch: 22 }, { wch: 9 }];
  XLSX.utils.book_append_sheet(wb, h2, "Detalle");
  XLSX.writeFile(wb, `${titulo.replace(/[\\/:*?"<>|]/g, "-")}.xlsx`);
}

// El libro de sanciones: una fila por sanción
export function exportarSancionesExcel({ filas, titulo }) {
  const wb = XLSX.utils.book_new();
  const h = XLSX.utils.aoa_to_sheet([
    ["Tipo", "Nombre", "Cargo", "DNI", "Club", "Categoría", "Zona", "Sancionado en", "Sanción", "Estado", "Motivo", "Observaciones internas", "Cargada el"],
    ...filas.map(f => [f.tipo, f.nombre, f.cargo, f.dni, f.club, f.categoria, f.zona, f.fecha, f.sancion, f.estado, f.motivo, f.observaciones, f.cargada]),
  ]);
  h["!cols"] = [11, 26, 16, 11, 22, 16, 18, 16, 30, 24, 34, 40, 11].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, h, "Sanciones");
  XLSX.writeFile(wb, `${titulo.replace(/[\\/:*?"<>|]/g, "-")}.xlsx`);
}
