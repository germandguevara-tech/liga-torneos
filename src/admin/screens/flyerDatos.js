// Datos y opciones que comparten las ventanas de flyers (las piezas visibles están en FlyerComun)
import { useState } from "react";
import { getDoc, getDocs, collection, doc } from "firebase/firestore";
import { db } from "../../firebase";

export const chipsFlyer = { display: "flex", gap: 6, flexWrap: "wrap" };

// Lo que se puede sacar del flyer. Lo destildado se recuerda en el dispositivo, salvo la
// categoría, que cada ventana maneja según lo elegido.
export const PARTES = [["liga", "Logo y liga"], ["categoria", "Categoría"], ["zona", "Zona"], ["torneo", "Torneo"], ["dia", "Día"], ["libre", "Libre"], ["sitio", "Sitio web"]];
const CLAVE = "flyer-ocultar";
function leerOcultos() {
  try { return (JSON.parse(localStorage.getItem(CLAVE)) || []).filter(p => p !== "categoria" && PARTES.some(([id]) => id === p)); }
  catch { return []; }
}

// ocultar: las partes que no van. Lo que devuelve también se le pasa a <QueMostrar>
export function useQueMostrar(conCatInicial) {
  const [conCat, setConCat] = useState(conCatInicial);
  const [ocultos, setOcultos] = useState(leerOcultos);
  function tildar(parte, si) {
    if (parte === "categoria") { setConCat(si); return; }
    const nuevos = si ? ocultos.filter(p => p !== parte) : [...ocultos, parte];
    setOcultos(nuevos);
    try { localStorage.setItem(CLAVE, JSON.stringify(nuevos)); } catch { /* sin almacenamiento, no se recuerda */ }
  }
  return { conCat, setConCat, ocultos, tildar };
}

// Lo que va en todos los flyers: la liga con sus colores, la zona, el torneo y el sitio
export async function datosDelFlyer(zonaRef, ligaId) {
  const [liga, zona, comp] = await Promise.all([getDoc(doc(db, "ligas", ligaId)), getDoc(zonaRef), getDoc(zonaRef.parent.parent)]);
  const d = liga.data() || {}, conf = d.configuracion || {}, z = zona.data() || {};
  return {
    cfg: { nombre: conf.nombre || d.nombre || "Liga", color: conf.colorPrincipal || "#1a3a2a", acento: conf.colorAcento || "#4ade80", logoUrl: conf.logoUrl || d.logoUrl || null },
    z, zona: z.nombre || "", torneo: comp.data()?.nombre || "",
    dominio: (d.sitio?.dominios || [])[0] || window.location.host.replace(/^www\./, ""),
  };
}

// Los clubes que juegan esos partidos. En los interzonales el rival es de otra zona: se busca
// entre los del torneo
export async function clubesDePartidos(zonaRef, clubes, partidos) {
  const ids = new Set(partidos.flatMap(p => [p.localId, p.visitanteId]).filter(Boolean));
  let todos = clubes;
  if ([...ids].some(id => !clubes.some(c => c.docId === id))) {
    const snap = await getDocs(collection(zonaRef.parent.parent, "clubes"));
    todos = snap.docs.map(x => ({ docId: x.id, ...x.data() }));
  }
  return todos.filter(c => ids.has(c.docId));
}
