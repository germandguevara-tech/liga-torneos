// Lista de directivos de un torneo (técnicos, delegados...), aparte de los jugadores.
// Tiene DNI, así que no va dentro de "ligas" (eso se lee sin sesión porque lo usa el sitio)
// sino en ligas_directivos: la leen quienes cargan jugadores o sanciones, y la cambian los primeros.
import { addDoc, collection, deleteDoc, doc, getDocs, query, updateDoc, where, writeBatch } from "firebase/firestore";
import * as XLSX from "xlsx";
import { db } from "../firebase";
import { CARGOS } from "./sanciones";

const col = () => collection(db, "ligas_directivos");
export const norm = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const soloNumeros = s => String(s ?? "").replace(/\D/g, "");
const porNombre = (a, b) => (a.nombre || "").localeCompare(b.nombre || "");

export async function leerDirectivos(ligaId, competenciaId) {
  const s = await getDocs(query(col(), where("ligaId", "==", ligaId), where("competenciaId", "==", competenciaId)));
  return s.docs.map(d => ({ docId: d.id, ...d.data() })).sort(porNombre);
}

const limpio = d => ({ clubId: d.clubId, nombre: d.nombre.trim(), cargo: d.cargo, dni: soloNumeros(d.dni) });

export async function guardarDirectivo(ligaId, competenciaId, d) {
  if (d.docId) await updateDoc(doc(col(), d.docId), limpio(d));
  else await addDoc(col(), { ligaId, competenciaId, ...limpio(d) });
}
export const borrarDirectivo = id => deleteDoc(doc(col(), id));

export async function agregarDirectivos(ligaId, competenciaId, lista) {
  for (let i = 0; i < lista.length; i += 400) {
    const lote = writeBatch(db);
    lista.slice(i, i + 400).forEach(d => lote.set(doc(col()), { ligaId, competenciaId, ...limpio(d) }));
    await lote.commit();
  }
}

// La misma persona, en el mismo club y con el mismo cargo, va una sola vez
export const claveDirectivo = d => [d.clubId, soloNumeros(d.dni) || norm(d.nombre), d.cargo].join("|");

// "TECNICO", "DEL. GENERAL", "Sub-delegado"... → uno de CARGOS. "" si no es de un directivo
export function cargoDeTexto(texto) {
  const t = norm(texto).replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(ayud|asist|sub ?tec)/.test(t)) return CARGOS[1];
  if (/^sub ?del/.test(t)) return CARGOS[3];
  if (/^(tec|dt\b|d t\b|director tec|entrenador)/.test(t)) return CARGOS[0];
  if (/^del/.test(t)) return CARGOS[2];
  if (/^(directiv|dirigent|president|coordinador|prof|cuerpo|utiler|medic|kinesiolog)/.test(t)) return CARGOS[4];
  return "";
}

// Lee el Excel. Sirve la planilla modelo (Club, Apellido y Nombre, Cargo, DNI) y también el
// Excel de Inscriptos de App-Carnet, donde el cargo está en Categoría y vienen los jugadores.
// Devuelve { filas: [{ nombre, club, cargo, dni }], jugadores: cuántas filas se saltearon }
export function leerExcelDirectivos(datos) {
  const wb = XLSX.read(datos, { type: "array" });
  const hoja = wb.SheetNames.find(n => norm(n).startsWith("directivo")) || wb.SheetNames[0];
  const filas = [];
  let jugadores = 0;
  for (const row of XLSX.utils.sheet_to_json(wb.Sheets[hoja], { defval: "" })) {
    const campos = new Map(Object.keys(row).map(k => [norm(k), String(row[k]).trim()]));
    const de = (...ks) => ks.map(k => campos.get(k)).find(Boolean) || "";
    let nombre = de("apellido y nombre", "nombre y apellido", "apellidonombre");
    if (!nombre) nombre = [de("apellido", "apellidos"), de("nombre", "nombres")].filter(Boolean).join(", ");
    const dni = soloNumeros(de("dni", "documento"));
    if (!nombre && !dni) continue;
    const propio = de("cargo", "rol", "funcion");
    const cargo = propio ? cargoDeTexto(propio) || CARGOS[4] : cargoDeTexto(de("categoria"));
    if (!cargo && de("categoria")) { jugadores++; continue; }
    filas.push({ nombre, dni, club: de("club", "equipo"), cargo: cargo || CARGOS[4] });
  }
  return { filas, jugadores };
}

export function bajarModelo(clubes) {
  const h = XLSX.utils.aoa_to_sheet([["Club", "Apellido y Nombre", "Cargo", "DNI"], [clubes[0]?.nombre || "Club Ejemplo", "Pérez, Juan (borrar esta fila)", "Técnico", "12345678"]]);
  h["!cols"] = [26, 32, 18, 12].map(wch => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, h, "Directivos");
  const ayuda = XLSX.utils.aoa_to_sheet([["Cargos"], ...CARGOS.map(c => [c]), [], ["Clubes de este torneo"], ...clubes.map(c => [c.nombre])]);
  ayuda["!cols"] = [{ wch: 30 }];
  XLSX.utils.book_append_sheet(wb, ayuda, "Cargos y clubes");
  XLSX.writeFile(wb, "Modelo directivos.xlsx");
}
