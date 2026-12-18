// Quién está en el panel y qué puede hacer en cada liga.
//
// - Admin general: tiene rol "admin" en Usuarios (App-Carnet). Puede todo, en todas las ligas.
// - Usuario de ligas: tiene un registro en ligas_usuarios/{uid} con sus permisos por liga
//   ({ permisos: { lifhur: ["resultados", "goleadores"], ... } }). Se crean desde la
//   pantalla Usuarios de cada liga (función usuariosLiga de App-Carnet).
//
// Esto solo decide qué botones mostrar. Lo que de verdad protege los datos son las reglas
// de la base (firestore.rules en App-Carnet), que revisan lo mismo en cada cambio.

/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebase";

export const PERMISOS = [
  { id: "resultados", label: "Resultados",           detalle: "Carga los resultados de los partidos, del Play Off y del Bracket" },
  { id: "goleadores", label: "Goleadores",           detalle: "Carga quién hizo los goles" },
  { id: "tarjetas",   label: "Tarjetas y sanciones", detalle: "Amarillas, rojas, suspensiones y descuentos de puntos" },
  { id: "jugadores",  label: "Jugadores",            detalle: "Alta, cambios y bajas de jugadores" },
  { id: "armado",     label: "Armado",               detalle: "Temporadas, torneos, zonas, clubes, categorías, fixture y llaves" },
  { id: "usuarios",   label: "Usuarios",             detalle: "Crea usuarios de esta liga y les da permisos" },
];

export const DOMINIO_USUARIOS = "ligas-torneos.com";

// "Juan Pérez 2" -> "juanperez2" (igual que la función usuariosLiga)
export function normalizarUsuario(texto) {
  return String(texto || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Lo que se escribe en "Usuario o email": con @ es un email; si no, un usuario de ligas
export function emailParaIngresar(texto) {
  const t = String(texto || "").trim();
  return t.includes("@") ? t : `${normalizarUsuario(t)}@${DOMINIO_USUARIOS}`;
}

export async function cargarPermisos(user) {
  // ¿Admin general? (su registro en Usuarios; si no existe, las reglas no dejan leerlo)
  try {
    const u = await getDoc(doc(db, "Usuarios", user.uid));
    if (u.exists() && (u.data().rol === "admin" || u.data().Rol === "admin")) {
      return { esAdmin: true, permisos: {}, nombre: user.email };
    }
  } catch { /* no es de App-Carnet */ }

  try {
    const l = await getDoc(doc(db, "ligas_usuarios", user.uid));
    if (l.exists()) {
      const d = l.data();
      return { esAdmin: false, permisos: d.permisos || {}, nombre: d.nombre || d.usuario };
    }
  } catch { /* sin registro */ }

  return { esAdmin: false, permisos: {}, nombre: user.email };
}

export const PermisosContext = createContext({ esAdmin: false, permisos: {}, nombre: "" });

export function usePermisos() {
  return useContext(PermisosContext);
}

// puede(ligaId, "resultados") -> true/false
export function usePuede() {
  const { esAdmin, permisos } = usePermisos();
  return (ligaId, permiso) => esAdmin || (permisos[ligaId] || []).includes(permiso);
}

// ¿Tiene algún permiso en la liga? (para mostrarla en la lista)
export function tieneAlgo(ctx, ligaId) {
  return ctx.esAdmin || (ctx.permisos[ligaId] || []).length > 0;
}

// Liga de la pantalla abierta, para que las partes de adentro (filas de partidos, modales...)
// sepan qué mostrar sin pasarles la liga de mano en mano.
export const LigaActualContext = createContext(null);

// const puedeAca = usePuedeAca(); puedeAca("goleadores")
export function usePuedeAca() {
  const ligaId = useContext(LigaActualContext);
  const puede = usePuede();
  return permiso => puede(ligaId, permiso);
}
