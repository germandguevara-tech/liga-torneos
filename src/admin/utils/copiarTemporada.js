// Copiar una temporada (o parte) a una temporada nueva.
//
// Se copia la ESTRUCTURA, nunca lo jugado: ni partidos, ni resultados, ni goles, tarjetas,
// sanciones, tablas ni llaves. La temporada de origen no se toca.
//
// Todo lo copiado lleva IDs nuevos: el sitio público busca los jugadores de un club por su
// ID, así que si un club de 2027 tuviera el mismo ID que en 2026 mostraría los dos planteles.
// Por eso se arman tablas de "ID viejo -> ID nuevo" y se corrigen las referencias de las zonas.

import { collection, doc, getDocs, query, where, writeBatch } from "firebase/firestore";
import { db } from "../../firebase";
import { leerPrivados, conPrivado, crearEnLote } from "../jugadoresPrivado";

const TOPE_LOTE = 450; // Firestore acepta hasta 500 escrituras por lote

// Escribe muchos documentos en lotes
async function escribirEnLotes(escrituras, avisar) {
  for (let i = 0; i < escrituras.length; i += TOPE_LOTE) {
    const lote = writeBatch(db);
    escrituras.slice(i, i + TOPE_LOTE).forEach(([ref, datos]) => lote.set(ref, datos));
    await lote.commit();
    avisar?.(Math.min(i + TOPE_LOTE, escrituras.length), escrituras.length);
  }
}

const sinId = datos => { const resto = { ...datos }; delete resto.docId; return resto; };

// Lee lo necesario de una competencia para mostrar las opciones de copia
export async function leerCompetencia(ligaId, temporadaId, compId) {
  const compRef = doc(db, "ligas", ligaId, "temporadas", temporadaId, "competencias", compId);
  const [clubes, categorias, zonas, jugadores] = await Promise.all([
    getDocs(collection(compRef, "clubes")),
    getDocs(collection(compRef, "categorias")),
    getDocs(collection(compRef, "zonas")),
    getDocs(query(collection(db, "ligas", ligaId, "jugadores"), where("competenciaId", "==", compId))),
  ]);
  const lista = s => s.docs.map(d => ({ docId: d.id, ...d.data() }));
  return {
    clubes: lista(clubes).sort((a, b) => (a.nombre || "").localeCompare(b.nombre || "")),
    categorias: lista(categorias).sort((a, b) => (a.orden ?? 9999) - (b.orden ?? 9999)),
    zonas: lista(zonas).sort((a, b) => (a.orden ?? a.creadoEn ?? 0) - (b.orden ?? b.creadoEn ?? 0)),
    jugadores: lista(jugadores),
  };
}

// Campos de una zona que son de lo jugado y vuelven a cero
const ZONA_REINICIAR = {
  publicado: false,
  fixtureBase: [],
  gruposFixtureConf: {},
  playoffPublicado: false,
  tablaGeneralSanciones: [],
  tablaAcumuladaSanciones: [],
};

// Arma la zona nueva: config igual, referencias corregidas, lo jugado en cero.
//   conClubes: false = solo la estructura (sin clubes adentro)
export function zonaCopiada(zona, mapas, conClubes) {
  const { clubes, categorias, zonas } = mapas;
  const traducir = (lista, mapa) => (lista || []).map(id => mapa.get(id)).filter(Boolean);
  const z = { ...sinId(zona), ...ZONA_REINICIAR, creadoEn: Date.now() };
  z.clubesParticipantes = conClubes ? traducir(zona.clubesParticipantes, clubes) : [];
  z.categoriasParticipantes = traducir(zona.categoriasParticipantes, categorias);
  z.categoriasVisibilidad = Object.fromEntries(
    Object.entries(zona.categoriasVisibilidad || {})
      .filter(([id]) => categorias.has(id))
      .map(([id, v]) => [categorias.get(id), v]));
  z.tablaGeneralCategorias = traducir(zona.tablaGeneralCategorias, categorias);
  z.tablaAcumuladaZonas = traducir(zona.tablaAcumuladaZonas, zonas);
  if (Array.isArray(zona.grupos)) {
    z.grupos = zona.grupos.map(g => ({ ...g, clubes: conClubes ? traducir(g.clubes, clubes) : [] }));
  }
  return z;
}

// Copia una competencia a la temporada nueva.
//   origen:   { temporadaId, competencia (con docId y datos), datos: leerCompetencia(...) }
//   opciones: { clubes: bool,
//               categorias: [{ docId?: idViejo, nombre }]  // en el orden final; sin docId = nueva
//               zonas: "no" | "estructura" | "completa",
//               jugadores: bool }
// Devuelve cuántas cosas copió.
export async function copiarCompetencia({ ligaId, temporadaNuevaId, origen, opciones, orden, avisar }) {
  const ligaRef = doc(db, "ligas", ligaId);
  const compCol = collection(ligaRef, "temporadas", temporadaNuevaId, "competencias");
  const compNueva = doc(compCol);
  const { datos } = origen;
  const escrituras = [];

  escrituras.push([compNueva, { ...sinId(origen.competencia), creadaEn: Date.now() + orden, orden }]);

  // Clubes (con su logo, que se reutiliza)
  const mapaClubes = new Map();
  if (opciones.clubes) {
    for (const c of datos.clubes) {
      const nuevo = doc(collection(compNueva, "clubes"));
      mapaClubes.set(c.docId, nuevo.id);
      escrituras.push([nuevo, { ...sinId(c), creadoEn: Date.now() }]);
    }
  }

  // Categorías: las elegidas, en el orden elegido, con el nombre elegido
  const mapaCats = new Map();
  const viejas = new Map(datos.categorias.map(c => [c.docId, c]));
  opciones.categorias.forEach((c, i) => {
    const nuevo = doc(collection(compNueva, "categorias"));
    const base = c.docId && viejas.has(c.docId) ? sinId(viejas.get(c.docId)) : {};
    if (c.docId) mapaCats.set(c.docId, nuevo.id);
    escrituras.push([nuevo, { ...base, nombre: c.nombre.trim(), orden: i, creadaEn: Date.now() + i }]);
  });

  // Zonas
  const mapaZonas = new Map();
  if (opciones.zonas !== "no") {
    for (const z of datos.zonas) mapaZonas.set(z.docId, doc(collection(compNueva, "zonas")).id);
    const mapas = { clubes: mapaClubes, categorias: mapaCats, zonas: mapaZonas };
    for (const z of datos.zonas) {
      escrituras.push([doc(compNueva, "zonas", mapaZonas.get(z.docId)), zonaCopiada(z, mapas, opciones.zonas === "completa")]);
    }
  }

  // Jugadores: misma categoría y club (con los IDs nuevos); los de categorías sacadas no pasan
  let jugadores = 0;
  if (opciones.jugadores) {
    // El DNI y el nacimiento están aparte; personaId se conserva: es la misma persona
    const privados = await leerPrivados(ligaId, origen.competencia.docId);
    for (const j of datos.jugadores) {
      if (j.categoriaId && !mapaCats.has(j.categoriaId)) continue;
      if (j.clubId && !mapaClubes.has(j.clubId)) continue;
      crearEnLote({ set: (ref, d) => escrituras.push([ref, d]) }, doc(collection(ligaRef, "jugadores")), ligaId, {
        ...sinId(conPrivado(j, privados)),
        competenciaId: compNueva.id,
        temporadaId: temporadaNuevaId,
        clubId: j.clubId ? mapaClubes.get(j.clubId) : (j.clubId ?? null),
        categoriaId: j.categoriaId ? mapaCats.get(j.categoriaId) : (j.categoriaId ?? ""),
        zonaId: j.zonaId && mapaZonas.has(j.zonaId) ? mapaZonas.get(j.zonaId) : "",
      });
      jugadores++;
    }
  }

  await escribirEnLotes(escrituras, avisar);
  return {
    competenciaId: compNueva.id,
    clubes: mapaClubes.size,
    categorias: opciones.categorias.length,
    zonas: mapaZonas.size,
    jugadores,
  };
}
