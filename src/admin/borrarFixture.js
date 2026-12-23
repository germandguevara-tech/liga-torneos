// Borra el fixture de una zona (todos sus partidos, que no tienen que estar jugados) y la deja
// sin publicar, para volver a armarlo. Lo hace la función borrarLigas (App-Carnet) desde el
// servidor: no deja partidos sueltos y queda una sola entrada en el Registro de cambios.

import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";

const llamar = httpsCallable(functions, "borrarLigas", { timeout: 540000 });

export async function borrarFixture(zonaRef) {
  // zonaRef.path = ligas/{liga}/temporadas/{t}/competencias/{c}/zonas/{z}
  const s = zonaRef.path.split("/");
  const res = await llamar({ tipo: "fixture", accion: "borrar", ligaId: s[1], temporadaId: s[3], competenciaId: s[5], id: s[7] });
  return res.data;
}

// Mensaje de error entendible (la función ya los manda en castellano)
export function errorBorrado(e) {
  return e?.message?.replace(/^(FirebaseError|Error):\s*/, "") || "No se pudo borrar el fixture";
}
