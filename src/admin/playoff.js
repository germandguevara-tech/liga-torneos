// Play Off por clubes: quién pasa en cada cruce y cruces predefinidos.
//
// Regla de German para el modo Club (se suman las categorías):
//   1) más puntos, 2) más goles a favor, 3) los penales que se hayan cargado
//   (en la categoría que se jugó última, que puede ser cualquiera).
// Los penales NO suman puntos: una categoría empatada es empate.
// En ida y vuelta se suman las dos piernas; los penales son los de la vuelta.
//
// Ojo con la vuelta: ahí "Local" es el que juega de local en la vuelta,
// o sea el visitante de la ida.
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { calcularTabla } from "../utils/tablaPosiciones";

const num = v => (v === "" || v == null ? null : Number(v));

// Puntos y goles de una pierna por clubes; a = el local de esa pierna.
export function puntosPierna(catRes, pV = 3, pE = 1) {
  let a = 0, b = 0, gfA = 0, gfB = 0;
  for (const r of Object.values(catRes || {})) {
    const gA = num(r.golesLocal), gB = num(r.golesVisitante);
    if (gA == null || gB == null) continue;
    gfA += gA; gfB += gB;
    if (gA > gB) a += pV;
    else if (gB > gA) b += pV;
    else { a += pE; b += pE; }
  }
  return { a, b, gfA, gfB };
}

function penalesClub(catRes) {
  const r = Object.values(catRes || {}).find(x => x.tienePenales && num(x.penalesLocal) != null && num(x.penalesVisitante) != null);
  return r ? { a: num(r.penalesLocal), b: num(r.penalesVisitante), cat: r.nombre || "" } : null;
}

// Resultado global del cruce, visto desde el local de la ida.
export function resultadoCruce(p, { esModoClub, pV = 3, pE = 1 }) {
  const piernas = p.idaVuelta ? ["ida", "vuelta"] : ["ida"];
  const jugadas = piernas.filter(x => (x === "ida" ? p.jugado : p.jugadoVuelta));
  const r = {
    completo: jugadas.length === piernas.length, empezado: jugadas.length > 0,
    l: 0, v: 0, gfL: 0, gfV: 0, pen: null, ganadorId: null, perdedorId: null, falta: "",
  };
  for (const pi of jugadas) {
    const vuelta = pi === "vuelta";
    let a, b, gfA, gfB;
    if (esModoClub) {
      ({ a, b, gfA, gfB } = puntosPierna(vuelta ? p.catResultadosVuelta : p.catResultados, pV, pE));
    } else {
      gfA = num(vuelta ? p.golesLocalVuelta : p.golesLocal) ?? 0;
      gfB = num(vuelta ? p.golesVisitanteVuelta : p.golesVisitante) ?? 0;
      a = gfA; b = gfB;
    }
    if (vuelta) { r.l += b; r.v += a; r.gfL += gfB; r.gfV += gfA; }
    else        { r.l += a; r.v += b; r.gfL += gfA; r.gfV += gfB; }
  }
  if (!r.completo) return r;

  let gana = 0; // 1 local de la ida, -1 visitante de la ida
  if (r.l !== r.v) gana = r.l > r.v ? 1 : -1;
  else if (r.gfL !== r.gfV) gana = r.gfL > r.gfV ? 1 : -1;
  else {
    const ultima = p.idaVuelta ? "vuelta" : "ida";
    const vuelta = ultima === "vuelta";
    let pen = null;
    if (esModoClub) pen = penalesClub(vuelta ? p.catResultadosVuelta : p.catResultados);
    else if (vuelta ? p.tienePenalesVuelta : p.tienePenales) {
      const a = num(vuelta ? p.penalesLocalVuelta : p.penalesLocal);
      const b = num(vuelta ? p.penalesVisitanteVuelta : p.penalesVisitante);
      if (a != null && b != null) pen = { a, b, cat: "" };
    }
    if (pen) {
      r.pen = vuelta ? { l: pen.b, v: pen.a, cat: pen.cat } : { l: pen.a, v: pen.b, cat: pen.cat };
      if (r.pen.l !== r.pen.v) gana = r.pen.l > r.pen.v ? 1 : -1;
      else r.falta = "Los penales quedaron iguales: revisá la tanda.";
    } else {
      r.falta = esModoClub
        ? "Empatados en puntos y goles a favor: cargá los penales en la categoría que se jugó última."
        : "Empatados: cargá los penales.";
    }
  }
  if (gana && p.localId && p.visitanteId) {
    r.ganadorId  = gana === 1 ? p.localId : p.visitanteId;
    r.perdedorId = gana === 1 ? p.visitanteId : p.localId;
  }
  return r;
}

export const tieneResultado = p => !!(p.jugado || p.jugadoVuelta);

// ── Cruces predefinidos ─────────────────────────────────────────────────────
// origen: { tipo: "club", clubId } | { tipo: "grupo", grupoId, puesto }
//       | { tipo: "ganador" | "perdedor", ramaId, partidoId }
//       | { tipo: "pendiente", texto } (todavía sin elegir: "A definir", "A sortear")

export function nombreCruce(ramas, ramaId, partidoId) {
  const rama = ramas.find(r => r.docId === ramaId);
  if (!rama) return "cruce borrado";
  const i = (rama.partidos || []).findIndex(p => p.id === partidoId);
  if (i < 0) return `${rama.nombre} (cruce borrado)`;
  return (rama.partidos || []).length > 1 ? `${rama.nombre} ${i + 1}` : rama.nombre;
}

export function textoOrigen(o, { grupos = [], ramas = [] }) {
  if (!o || o.tipo === "club") return "";
  if (o.tipo === "pendiente") return o.texto || "A sortear";
  if (o.tipo === "grupo") {
    const g = grupos.find(x => x.id === o.grupoId);
    return `${o.puesto}º ${g?.nombre || "grupo"}`;
  }
  return `${o.tipo === "ganador" ? "Ganador" : "Perdedor"} ${nombreCruce(ramas, o.ramaId, o.partidoId)}`;
}

// A qué club apunta hoy un origen (null si todavía no se sabe).
export function clubDeOrigen(o, ctx) {
  if (!o || o.tipo === "club" || o.tipo === "pendiente") return null;
  if (o.tipo === "grupo") {
    const t = ctx.tablasGrupo?.[o.grupoId];
    return t?.completa ? (t.orden[o.puesto - 1] || null) : null;
  }
  const rama = ctx.ramas.find(r => r.docId === o.ramaId);
  const p = rama?.partidos?.find(x => x.id === o.partidoId);
  if (!p) return null;
  const r = resultadoCruce(p, ctx);
  return o.tipo === "ganador" ? r.ganadorId : r.perdedorId;
}

// Completa los clubes de los cruces predefinidos. Un cruce que ya tiene resultado no se toca.
// Devuelve las ramas que cambiaron: [{ docId, partidos }].
export function aplicarOrigenes(ramas, ctx, clubes) {
  const nombre = id => clubes.find(c => c.docId === id)?.nombre || "";
  const cambios = [];
  for (const rama of ramas) {
    let cambio = false;
    const partidos = (rama.partidos || []).map(p => {
      if (tieneResultado(p)) return p;
      const q = { ...p };
      for (const lado of ["local", "visitante"]) {
        const o = p[lado === "local" ? "origenLocal" : "origenVisitante"];
        if (!o || o.tipo === "club") continue;
        const id = clubDeOrigen(o, { ...ctx, ramas }) || "";
        const nom = id ? nombre(id) : textoOrigen(o, { ...ctx, ramas });
        if (q[lado + "Id"] !== id || q[lado + "Nombre"] !== nom) {
          q[lado + "Id"] = id; q[lado + "Nombre"] = nom; cambio = true;
        }
      }
      return q;
    });
    if (cambio) cambios.push({ docId: rama.docId, partidos });
  }
  return cambios;
}

// Cruces que esperan al ganador o perdedor de este cruce (o de los de una rama).
export function quienesDependen(ramas, ramaId, partidoId) {
  const out = [];
  for (const r of ramas) for (const p of r.partidos || []) {
    for (const o of [p.origenLocal, p.origenVisitante]) {
      if (o && (o.tipo === "ganador" || o.tipo === "perdedor") && o.ramaId === ramaId && (!partidoId || o.partidoId === partidoId) && r.docId !== ramaId) {
        out.push(nombreCruce(ramas, r.docId, p.id));
      }
    }
  }
  return [...new Set(out)];
}

// Tablas de los grupos de una copa por clubes, para saber quién quedó 1º, 2º…
// Modo Club: la tabla general del grupo. Modo Categoría: la tabla de esa categoría.
export async function cargarTablasGrupos({ zonaRef, grupos, clubes, catIds, pV, pE, criterios, sancionesGeneral, porCategoria }) {
  if (!grupos?.length || !catIds.length) return {};
  const porCat = await Promise.all(catIds.map(async catId => {
    const catRef = doc(collection(zonaRef, "categorias"), catId);
    const [ps, cd] = await Promise.all([getDocs(collection(catRef, "partidos")), porCategoria ? getDoc(catRef) : null]);
    return { partidos: ps.docs.map(d => ({ docId: d.id, catId, ...d.data() })), sanciones: cd?.data()?.sanciones || [] };
  }));
  const partidos = porCat.flatMap(x => x.partidos);
  const sanciones = porCategoria ? porCat[0].sanciones : (sancionesGeneral || []);
  const out = {};
  for (const g of grupos) {
    const ids = g.clubes || [];
    const grupoClubs = ids.map(id => clubes.find(c => c.docId === id)).filter(Boolean);
    const ps = partidos.filter(p => p.grupoId === g.id && !p.esLibre);
    const tabla = calcularTabla({ clubes: grupoClubs, partidos: ps, sanciones, pV, pE, criterios });
    out[g.id] = { completa: ps.length > 0 && ps.every(p => p.jugado), orden: tabla.map(f => f.docId), tamanio: ids.length };
  }
  return out;
}

// Arma todas las rondas de una llave. n = clubes de la primera ronda (2, 4, 8, 16, 32).
// sorteo: las rondas siguientes quedan "A sortear" (sin unir a los ganadores).
export function armarLlave({ n, tercerPuesto, sorteo, nuevoId }) {
  const nombres = { 32: "16avos", 16: "Octavos", 8: "Cuartos", 4: "Semifinal", 2: "Final" };
  const vacio = () => ({
    jugado: false, golesLocal: null, golesVisitante: null,
    jugadoVuelta: false, golesLocalVuelta: null, golesVisitanteVuelta: null, idaVuelta: false,
  });
  const lado = (o, texto) => ({ origen: o, id: "", nombre: texto });
  const cruce = (l, v) => ({
    id: nuevoId(), ...vacio(),
    origenLocal: l.origen, localId: "", localNombre: l.nombre,
    origenVisitante: v.origen, visitanteId: "", visitanteNombre: v.nombre,
  });
  const ramas = [];
  let k = n, anterior = null;
  while (k >= 2) {
    const ramaId = nuevoId();
    const partidos = [];
    for (let i = 0; i < k / 2; i++) {
      if (!anterior) {
        const o = { tipo: "pendiente", texto: "A definir" };
        partidos.push(cruce(lado(o, "A definir"), lado(o, "A definir")));
      } else if (sorteo && k > 2) { // la Final siempre es Ganador Semi 1 vs Ganador Semi 2
        const o = { tipo: "pendiente", texto: "A sortear" };
        partidos.push(cruce(lado(o, "A sortear"), lado(o, "A sortear")));
      } else {
        const a = anterior.partidos[2 * i], b = anterior.partidos[2 * i + 1];
        const g = p => ({ tipo: "ganador", ramaId: anterior.docId, partidoId: p.id });
        partidos.push(cruce(lado(g(a), ""), lado(g(b), "")));
      }
    }
    const rama = { docId: ramaId, nombre: nombres[k] || `Ronda de ${k}`, partidos };
    ramas.push(rama);
    if (k === 2 && tercerPuesto && anterior?.partidos.length === 2) {
      const [a, b] = anterior.partidos;
      const pe = p => ({ tipo: "perdedor", ramaId: anterior.docId, partidoId: p.id });
      ramas.push({ docId: nuevoId(), nombre: "Tercer puesto", partidos: [cruce(lado(pe(a), ""), lado(pe(b), ""))] });
    }
    anterior = rama;
    k /= 2;
  }
  return ramas;
}

const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
export function textoDia(dia, hora, cancha) {
  const partes = [];
  if (dia) {
    const [y, m, d] = dia.split("-").map(Number);
    partes.push(`${DIAS[new Date(y, m - 1, d).getDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`);
  }
  if (hora) partes.push(hora);
  if (cancha) partes.push(cancha);
  return partes.join(" · ");
}
