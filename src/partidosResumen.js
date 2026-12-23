import { collection, doc, getDoc, getDocs } from "firebase/firestore";

// Partidos de una categoría de una zona.
//
// Primero lee el resumen (un solo documento con todos los partidos de la categoría,
// que mantiene al día una función de Firebase: 1 lectura en lugar de una por partido).
// Si el resumen no existe o no está completo, lee los partidos uno por uno como antes.
// Devuelve [{ docId, ...datos }] en el mismo orden que la lectura directa (por id).
// directo: saltea el resumen (recién se cambiaron partidos y la función todavía no lo actualizó)
export async function leerPartidosCategoria(zonaRef, catId, directo = false) {
  if (!directo) try {
    const r = await getDoc(doc(collection(zonaRef, "resumenPartidos"), catId));
    if (r.exists() && r.data().completo === true) {
      return Object.entries(r.data().partidos || {})
        .map(([docId, datos]) => ({ docId, ...datos }))
        .sort((a, b) => (a.docId < b.docId ? -1 : a.docId > b.docId ? 1 : 0));
    }
  } catch {
    // Si falla la lectura del resumen, se sigue con la lectura directa
  }
  const snap = await getDocs(collection(doc(collection(zonaRef, "categorias"), catId), "partidos"));
  return snap.docs.map(d => ({ docId: d.id, ...d.data() }));
}
