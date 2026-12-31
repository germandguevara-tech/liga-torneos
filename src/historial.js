// Historial de un jugador en los torneos de la liga (goles y tarjetas de cada uno).
//
// - Lo reconoce por su personaId (ver admin/jugadoresPrivado.js): puede tener una ficha distinta en cada torneo o temporada.
// - Mira los torneos de sus fichas, solo las zonas publicadas donde está su club y en su
//   categoría. Usa el resumen de partidos (una lectura por categoría), y se busca recién al
//   abrir la ficha.
// - El play off entra en el torneo al que pertenece (solo rondas publicadas).
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { leerPartidosCategoria } from "./partidosResumen";
import { partidosPlayOff } from "./admin/sanciones";
import { numerosDelJugador } from "./utils/jugador";

// El club juega en la zona (si la zona no tiene la lista, puede ser cualquiera)
function estaEnLaZona(zona, clubIds) {
  const lista = zona.tipo === "copa_club" ? (zona.grupos || []).flatMap(g => g.clubes || []) : (zona.clubesParticipantes || []);
  return lista.length === 0 || clubIds.some(id => lista.includes(id));
}
const publicada = z => z.tipo === "elim_club" ? !!z.playoffPublicado : !!z.publicado;

// actual: { temporadaId, competenciaId, zonaId, catId, partidos } de lo que se está mirando
// (zonaId null en las tablas que suman varias zonas). Devuelve las filas con algo cargado:
// [{ id, esActual, torneo, temporada, categoria, club, goles, amarilla, azul, roja }]
export async function historialJugador({ ligaId, jugador, actual }) {
  const fichas = jugador.personaId ? (await getDocs(query(collection(db, "ligas", ligaId, "jugadores"), where("personaId", "==", jugador.personaId)))).docs.map(d => ({ docId: d.id, ...d.data() })) : [];
  if (!fichas.some(f => f.docId === jugador.docId)) fichas.push(jugador);

  const torneos = new Map();   // "temporada/competencia" → fichas
  fichas.forEach(f => {
    const esEsta = f === jugador || f.docId === jugador.docId;
    const t = f.temporadaId || (esEsta ? actual.temporadaId : ""), c = f.competenciaId || (esEsta ? actual.competenciaId : "");
    if (t && c) torneos.set(`${t}/${c}`, [...(torneos.get(`${t}/${c}`) || []), f]);
  });

  const filas = await Promise.all([...torneos.entries()].map(async ([clave, suyas]) => {
    const [temporadaId, competenciaId] = clave.split("/");
    const tempRef = doc(db, "ligas", ligaId, "temporadas", temporadaId), compRef = doc(tempRef, "competencias", competenciaId);
    const esEsta = temporadaId === actual.temporadaId && competenciaId === actual.competenciaId;
    const catIds = [...new Set([...suyas.map(f => f.categoriaId), esEsta ? actual.catId : null].filter(Boolean))];
    const clubIds = [...new Set(suyas.map(f => f.clubId).filter(Boolean))];
    const [temp, comp, zonas, cats, clubes] = await Promise.all([
      getDoc(tempRef), getDoc(compRef), getDocs(collection(compRef, "zonas")),
      Promise.all(catIds.map(id => getDoc(doc(compRef, "categorias", id)))),
      Promise.all(clubIds.map(id => getDoc(doc(compRef, "clubes", id)))),
    ]);
    if (!comp.exists() || comp.data().visible === false) return [];
    const vistos = new Set();   // un interzonal está en las dos zonas: se cuenta una vez
    const lecturas = await Promise.all(zonas.docs.map(d => ({ docId: d.id, ref: d.ref, ...d.data() }))
      .filter(z => publicada(z) && estaEnLaZona(z, clubIds))
      .map(async z => {
        const esActual = esEsta && z.docId === actual.zonaId;
        const participan = z.categoriasParticipantes || [];
        const deLaZona = catIds.filter(id => participan.length === 0 || participan.includes(id));
        const conPlayoff = ["copa_club", "elim_club"].includes(z.tipo) && z.playoffPublicado;
        const listas = await Promise.all(deLaZona.map(async id => {
          if (esActual && id === actual.catId) return { id, partidos: actual.partidos };
          const [fixture, po] = await Promise.all([
            leerPartidosCategoria(z.ref, id).catch(() => []),
            conPlayoff ? partidosPlayOff(z.ref, [{ docId: id }], z.tipoPlayoff || "club", { soloPublicadas: true }).catch(() => []) : [],
          ]);
          return { id, partidos: [...fixture, ...po] };
        }));
        return { z, esActual, listas };
      }));
    lecturas.sort((a, b) => (b.esActual ? 1 : 0) - (a.esActual ? 1 : 0));
    return lecturas.map(({ z, esActual, listas }) => {
      const partidos = listas.flatMap(l => l.partidos.filter(p => {
        if (!p.esInterzonal) return true;
        const k = `${l.id}/${p.docId}`;
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      }).map(p => ({ ...p, catId: l.id })));
      const { detalle, ...n } = numerosDelJugador(suyas, partidos);
      if (!detalle.length) return null;
      const nombreDe = (docs, ids) => docs.filter(d => d.exists() && ids.has(d.id)).map(d => d.data().nombre).join(", ");
      const jugo = new Set(detalle.map(d => d.esLocal ? d.partido.localId : d.partido.visitanteId));
      return {
        id: `${clave}/${z.docId}`, esActual, torneo: comp.data().nombre || "", zona: z.nombre || "",
        temporada: String(temp.data()?.nombre || temp.data()?.anio || ""), anio: Number(temp.data()?.anio) || 0,
        categoria: nombreDe(cats, new Set(detalle.map(d => d.partido.catId))), club: nombreDe(clubes, jugo),
        ultima: detalle.reduce((m, d) => (d.partido.fecha || "") > m ? d.partido.fecha : m, ""), ...n,
      };
    }).filter(Boolean);
  }));
  // El que se está mirando primero; después, del más nuevo al más viejo
  return filas.flat().sort((a, b) => (b.esActual ? 1 : 0) - (a.esActual ? 1 : 0) || b.anio - a.anio || b.ultima.localeCompare(a.ultima));
}
