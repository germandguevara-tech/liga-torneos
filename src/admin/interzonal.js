// Partidos interzonales: un club de esta zona contra uno de otra zona de la misma competencia.
//
// Cada partido se guarda dos veces con el MISMO id, una en cada zona (cada club suma en la
// tabla de su zona, que solo cuenta a sus clubes). El número de fecha y el día son de cada
// zona. El resultado se copia solo de una zona a la otra (función copiarInterzonal).
//   { esInterzonal: true, interzonal: { zonaId, zonaNombre } }   ← la OTRA zona
//
// Dos formas de armarlos:
//   - Entre libres: el club que queda libre en una fecha juega con uno que queda libre en la
//     misma fecha de otra zona. Se puede deshacer (vuelven a quedar libres).
//   - Fecha interzonal completa: se agrega una fecha en las dos zonas, en el número elegido
//     (las fechas siguientes corren un número), con los cruces que se elijan.
import { collection, doc, getDoc, getDocs, query, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";

const partidosDe = (zRef, catId) => collection(zRef, "categorias", catId, "partidos");

async function enTandas(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach(op => op(b));
    await b.commit();
  }
}

// Las otras zonas de la competencia que son de tipo liga y ya tienen el fixture publicado
export async function zonasHermanas(zonaRef) {
  const snap = await getDocs(zonaRef.parent);
  return snap.docs
    .filter(d => d.id !== zonaRef.id && (d.data().tipo || "liga") === "liga" && d.data().publicado)
    .map(d => ({ id: d.id, ref: d.ref, nombre: d.data().nombre || d.id, data: d.data() }));
}

// Clubes que quedan libres en la fecha j de una zona (se mira la primera categoría)
export async function libresEnFecha(zRef, catId, j) {
  const snap = await getDocs(query(partidosDe(zRef, catId), where("jornada", "==", j), where("esLibre", "==", true)));
  return snap.docs.map(d => ({ id: d.data().localId, nombre: d.data().localNombre || "" })).filter(c => c.id);
}

async function diaDeFecha(zRef, catId, j) {
  const snap = await getDocs(query(partidosDe(zRef, catId), where("jornada", "==", j)));
  return snap.docs.map(d => d.data().fecha).find(Boolean) || "";
}

const partidoNuevo = (cruce, extra) => ({
  esLibre: false, esInterzonal: true,
  localId: cruce.localId, visitanteId: cruce.visitanteId,
  localNombre: cruce.localNombre || "", visitanteNombre: cruce.visitanteNombre || "",
  jugado: false, golesLocal: null, golesVisitante: null, goles: [], tarjetas: [],
  ...extra,
});

// ── Entre libres ──────────────────────────────────────────────────────────────────
// a, b: { ref, id, nombre } de cada zona. clubA / clubB: { id, nombre }. j: la fecha.
export async function crearInterzonalLibres({ a, b, categorias, j, clubA, clubB, localEsA }) {
  const cruce = localEsA
    ? { localId: clubA.id, localNombre: clubA.nombre, visitanteId: clubB.id, visitanteNombre: clubB.nombre }
    : { localId: clubB.id, localNombre: clubB.nombre, visitanteId: clubA.id, visitanteNombre: clubA.nombre };
  const ops = [];
  for (const cat of categorias) {
    const [la, lb] = await Promise.all([
      getDocs(query(partidosDe(a.ref, cat.docId), where("jornada", "==", j), where("esLibre", "==", true), where("localId", "==", clubA.id))),
      getDocs(query(partidosDe(b.ref, cat.docId), where("jornada", "==", j), where("esLibre", "==", true), where("localId", "==", clubB.id))),
    ]);
    const libreA = la.docs[0], libreB = lb.docs[0];
    const id = doc(partidosDe(a.ref, cat.docId)).id;
    const diaA = libreA?.data().fecha ?? await diaDeFecha(a.ref, cat.docId, j);
    const diaB = libreB?.data().fecha ?? await diaDeFecha(b.ref, cat.docId, j);
    la.docs.forEach(d => ops.push(bt => bt.delete(d.ref)));
    lb.docs.forEach(d => ops.push(bt => bt.delete(d.ref)));
    ops.push(bt => bt.set(doc(partidosDe(a.ref, cat.docId), id), partidoNuevo(cruce, {
      jornada: j, fecha: diaA, orden: libreA?.data().orden ?? 999, interzonal: { zonaId: b.id, zonaNombre: b.nombre },
    })));
    ops.push(bt => bt.set(doc(partidosDe(b.ref, cat.docId), id), partidoNuevo(cruce, {
      jornada: j, fecha: diaB, orden: libreB?.data().orden ?? 999, interzonal: { zonaId: a.id, zonaNombre: a.nombre },
    })));
  }
  await enTandas(ops);
}

// Deshace un interzonal sin jugar: se borra en las dos zonas y los dos clubes vuelven a
// quedar libres en su fecha. partidos: [{ catId, docId }] (uno por categoría).
// clubesA: ids de los clubes de esta zona (para saber cuál es cuál).
export async function deshacerInterzonal({ zonaRef, partidos, clubesA }) {
  const ops = [];
  for (const { catId, docId: partidoId } of partidos) {
    const cat = { docId: catId };
    const refA = doc(partidosDe(zonaRef, cat.docId), partidoId);
    const sa = await getDoc(refA);
    if (!sa.exists()) continue;
    const pa = sa.data();
    if (pa.jugado) throw new Error("El partido ya se jugó.");
    const zonaB = doc(zonaRef.parent, pa.interzonal.zonaId);
    const refB = doc(partidosDe(zonaB, cat.docId), partidoId);
    const sb = await getDoc(refB);
    const pb = sb.exists() ? sb.data() : null;
    const deA = clubesA.includes(pa.localId) ? "local" : "visitante";
    const club = lado => ({ id: pa[lado + "Id"], nombre: pa[lado + "Nombre"] || "" });
    const libre = (c, p) => ({ jornada: p.jornada, fecha: p.fecha || "", esLibre: true, localId: c.id, visitanteId: null, localNombre: c.nombre, visitanteNombre: "", orden: p.orden ?? 999 });
    ops.push(bt => bt.delete(refA));
    ops.push(bt => bt.set(doc(partidosDe(zonaRef, cat.docId)), libre(club(deA), pa)));
    if (pb) {
      ops.push(bt => bt.delete(refB));
      ops.push(bt => bt.set(doc(partidosDe(zonaB, cat.docId)), libre(club(deA === "local" ? "visitante" : "local"), pb)));
    }
  }
  await enTandas(ops);
}

// ── Fecha interzonal completa ──────────────────────────────────────────────────────
// Corre un número las fechas desde "desde" (delta +1 para hacer lugar, -1 al quitarla)
async function correrFechas(zRef, categorias, desde, delta, ops) {
  for (const cat of categorias) {
    const snap = await getDocs(query(partidosDe(zRef, cat.docId), where("jornada", ">=", desde)));
    snap.docs.forEach(d => ops.push(bt => bt.update(d.ref, { jornada: d.data().jornada + delta })));
  }
}

// cruces: [{ localId, localNombre, visitanteId, visitanteNombre }] (un club de cada zona)
// libresA / libresB: clubes sin rival, quedan libres esa fecha en su zona.
export async function crearFechaInterzonal({ a, b, categorias, numero, dia, cruces, libresA, libresB }) {
  const ops = [];
  await correrFechas(a.ref, categorias, numero, 1, ops);
  await correrFechas(b.ref, categorias, numero, 1, ops);
  for (const cat of categorias) {
    cruces.forEach((cr, k) => {
      const id = doc(partidosDe(a.ref, cat.docId)).id;
      ops.push(bt => bt.set(doc(partidosDe(a.ref, cat.docId), id), partidoNuevo(cr, { jornada: numero, fecha: dia || "", orden: k, interzonal: { zonaId: b.id, zonaNombre: b.nombre } })));
      ops.push(bt => bt.set(doc(partidosDe(b.ref, cat.docId), id), partidoNuevo(cr, { jornada: numero, fecha: dia || "", orden: k, interzonal: { zonaId: a.id, zonaNombre: a.nombre } })));
    });
    const libre = (c, k) => ({ jornada: numero, fecha: dia || "", esLibre: true, localId: c.id, visitanteId: null, localNombre: c.nombre || "", visitanteNombre: "", orden: cruces.length + k });
    libresA.forEach((c, k) => ops.push(bt => bt.set(doc(partidosDe(a.ref, cat.docId)), libre(c, k))));
    libresB.forEach((c, k) => ops.push(bt => bt.set(doc(partidosDe(b.ref, cat.docId)), libre(c, k))));
  }
  await enTandas(ops);
}

// Quita una fecha interzonal completa sin jugar, en las dos zonas, y vuelve a correr las
// fechas siguientes un número para atrás.
export async function quitarFechaInterzonal({ zonaRef, categorias, numero, zonaBId }) {
  const zonaB = doc(zonaRef.parent, zonaBId);
  const ops = [];
  for (const z of [zonaRef, zonaB]) {
    for (const cat of categorias) {
      const snap = await getDocs(query(partidosDe(z, cat.docId), where("jornada", "==", numero)));
      if (snap.docs.some(d => d.data().jugado)) throw new Error("La fecha ya tiene partidos jugados.");
      snap.docs.forEach(d => ops.push(bt => bt.delete(d.ref)));
    }
  }
  await correrFechas(zonaRef, categorias, numero + 1, -1, ops);
  await correrFechas(zonaB, categorias, numero + 1, -1, ops);
  await enTandas(ops);
}

// Clubes que juegan en una zona (lista vacía de participantes = todos los de la competencia)
export async function clubesDeZona(zona) {
  const snap = await getDocs(collection(zona.ref.parent.parent, "clubes"));
  const todos = snap.docs.map(d => ({ docId: d.id, ...d.data() }));
  const ids = zona.data.clubesParticipantes || [];
  return (ids.length ? todos.filter(c => ids.includes(c.docId)) : todos)
    .sort((x, y) => (x.nombre || "").localeCompare(y.nombre || ""));
}
