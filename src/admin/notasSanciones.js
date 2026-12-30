// Lo privado de una sanción (observaciones internas y DNI del directivo).
// Todo lo que está dentro de "ligas" se lee sin sesión porque lo usa el sitio, así que esto
// va aparte, en ligas_notas/{id de la sanción}, que solo lee quien carga sanciones.
import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from "firebase/firestore";
import { db } from "../firebase";

// Map: id de la sanción → { observaciones, dni }. null si no se pudieron leer.
export async function leerNotas(ligaId, competenciaId) {
  try {
    const s = await getDocs(query(collection(db, "ligas_notas"), where("ligaId", "==", ligaId), where("competenciaId", "==", competenciaId)));
    return new Map(s.docs.map(d => [d.id, d.data()]));
  } catch { return null; }
}

export async function guardarNota(id, { ligaId, competenciaId, observaciones, dni }, habia) {
  if (!observaciones && !dni) { if (habia) await deleteDoc(doc(db, "ligas_notas", id)); return; }
  await setDoc(doc(db, "ligas_notas", id), { ligaId, competenciaId, observaciones, dni });
}

export const borrarNota = id => deleteDoc(doc(db, "ligas_notas", id));
