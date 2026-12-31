// DNI y fecha de nacimiento de los jugadores.
// Todo lo que está dentro de "ligas" se lee sin sesión porque lo usa el sitio, así que esto va
// aparte, en ligas_jugadores/{mismo id que la ficha}: lo leen quienes manejan jugadores o
// sanciones. La ficha pública lleva personaId (un número al azar por persona, lo pone el
// servidor: functions/jugadoresLigas.js), que sirve para reconocerla en otro torneo.
import { collection, deleteField, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";

const refPrivada = id => doc(db, "ligas_jugadores", id);
const llamar = httpsCallable(functions, "jugadoresLigas", { timeout: 540000 });

// Los de una competencia: Map id de la ficha → { dni, fechaNacimiento }
export async function leerPrivados(ligaId, competenciaId) {
  const s = await getDocs(query(collection(db, "ligas_jugadores"), where("ligaId", "==", ligaId), where("competenciaId", "==", competenciaId)));
  return new Map(s.docs.map(d => [d.id, d.data()]));
}

// Los de algunas fichas (las que no se pueden leer no vienen)
export async function privadosDe(ids) {
  const unicos = [...new Set(ids.filter(Boolean))];
  const docs = await Promise.all(unicos.map(id => getDoc(refPrivada(id)).catch(() => null)));
  return new Map(docs.filter(d => d?.exists()).map(d => [d.id, d.data()]));
}

// La ficha pública con lo privado puesto (una ficha vieja sin pasar todavía lo tiene adentro)
export function conPrivado(ficha, privados) {
  const p = privados?.get(ficha.docId);
  return { ...ficha, dni: p?.dni ?? ficha.dni ?? "", fechaNacimiento: p?.fechaNacimiento ?? ficha.fechaNacimiento ?? "" };
}

// Separa los datos de un jugador: { publico, privado }
export function separar({ dni, fechaNacimiento, ...publico }) {
  return { publico, privado: { dni: String(dni ?? "").trim(), fechaNacimiento: fechaNacimiento || "" } };
}

// Escrituras en un lote: la ficha y su parte privada se guardan juntas o no se guarda ninguna
export function crearEnLote(lote, fichaRef, ligaId, datos) {
  const { publico, privado } = separar(datos);
  lote.set(fichaRef, publico);
  lote.set(refPrivada(fichaRef.id), { ligaId, competenciaId: publico.competenciaId || "", ...privado });
}
export function cambiarEnLote(lote, fichaRef, ligaId, competenciaId, datos) {
  const { publico, privado } = separar(datos);
  lote.update(fichaRef, { ...publico, dni: deleteField(), fechaNacimiento: deleteField() });
  lote.set(refPrivada(fichaRef.id), { ligaId, competenciaId: competenciaId || "", ...privado }, { merge: true });
}

// Fichas de un DNI en la liga (sin el DNI): la usa quien carga la planilla
export const buscarPorDni = async (ligaId, dni) => (await llamar({ accion: "buscarDni", ligaId, dni })).data.fichas;

// Paso de los datos que ya estaban cargados: "revisar", "copiar" o "limpiar" (solo el admin)
export const pasarPrivados = async (ligaId, accion) => (await llamar({ accion, ligaId })).data;
