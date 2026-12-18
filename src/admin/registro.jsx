// Registro de cambios: quién cambió qué y cuándo.
// Lo arma la función registrarCambioLigas (App-Carnet) en ligas_registro; acá solo se lee.
// Las consultas filtran siempre por liga (y por competencia cuando hace falta), porque así
// lo piden las reglas para los usuarios limitados a ciertas competencias.

/* eslint-disable react-refresh/only-export-components */
import { useState, useEffect, useContext } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { Modal, Spinner } from "./AdminUI";
import { LigaActualContext, CompetenciaActualContext } from "./permisos";

// Todas las competencias de la liga, de la temporada más nueva a la más vieja
export async function cargarCompetencias(ligaId) {
  const temps = await getDocs(collection(db, "ligas", ligaId, "temporadas"));
  const listas = await Promise.all(temps.docs.map(async t => {
    const comps = await getDocs(collection(t.ref, "competencias"));
    const temporada = t.data().nombre || String(t.data().anio || "");
    return comps.docs.map(c => ({ id: c.id, nombre: c.data().nombre || "Sin nombre", temporada, anio: t.data().anio || 0, orden: c.data().creadaEn || 0 }));
  }));
  return listas.flat().sort((a, b) => (b.anio - a.anio) || a.temporada.localeCompare(b.temporada) || (a.orden - b.orden));
}

const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

export function horaDe(e) {
  const d = e.cuando?.toDate ? e.cuando.toDate() : null;
  if (!d) return "recién";
  const p = n => String(n).padStart(2, "0");
  return `${DIAS[d.getDay()]} ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const COLOR_ACCION = { "creó": "#166534", "cambió": "#1e40af", "borró": "#b91c1c" };

function valorLegible(v) {
  if (v === null || v === undefined) return "—";
  return typeof v === "string" ? v : JSON.stringify(v, null, 1);
}

// Una entrada: cuándo, quién, qué hizo y el detalle en palabras
export function EntradaRegistro({ e, mostrarTitulo = true }) {
  const [detalle, setDetalle] = useState(false);
  const campos = Object.keys({ ...(e.antes || {}), ...(e.despues || {}) });
  return (
    <div style={{ padding: "10px 12px", borderBottom: "1px solid #f3f4f6" }}>
      <div style={{ fontSize: 11, color: "#6b7280" }}>
        {horaDe(e)} · <b style={{ color: "#111827" }}>{e.quienNombre || "No se sabe"}</b>
      </div>
      <div style={{ fontSize: 13, color: "#111827", marginTop: 2 }}>
        <span style={{ color: COLOR_ACCION[e.accion] || "#111827", fontWeight: 700 }}>{e.accion[0].toUpperCase() + e.accion.slice(1)}</span>
        {" "}{e.tipo}{mostrarTitulo && e.titulo ? <>: <b>{e.titulo}</b></> : null}
      </div>
      {(e.cambios || []).length > 0 && (
        <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 12, color: "#374151" }}>
          {e.cambios.map((c, i) => <li key={i}>{c}</li>)}
        </ul>
      )}
      {campos.length > 0 && (
        <button onClick={() => setDetalle(v => !v)}
          style={{ background: "none", border: "none", color: "#6b7280", fontSize: 11, textDecoration: "underline", cursor: "pointer", padding: 0, marginTop: 4 }}>
          {detalle ? "Ocultar detalle" : "Ver antes y después"}
        </button>
      )}
      {detalle && (
        <div style={{ marginTop: 6, fontSize: 11, display: "flex", flexDirection: "column", gap: 6 }}>
          {campos.map(k => (
            <div key={k} style={{ background: "#f9fafb", borderRadius: 8, padding: "6px 8px" }}>
              <div style={{ fontWeight: 700, color: "#374151" }}>{k}</div>
              <div style={{ color: "#b91c1c", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>antes: {valorLegible(e.antes?.[k])}</div>
              <div style={{ color: "#166534", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>después: {valorLegible(e.despues?.[k])}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Historia de un documento (un partido), dentro de una zona
export function HistorialModal({ ruta, titulo, onClose }) {
  const ligaId = useContext(LigaActualContext);
  const comp = useContext(CompetenciaActualContext);
  const [entradas, setEntradas] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const filtros = [where("ligaId", "==", ligaId), where("ruta", "==", ruta)];
    if (comp?.competenciaId) filtros.push(where("competenciaId", "==", comp.competenciaId));
    getDocs(query(collection(db, "ligas_registro"), ...filtros))
      .then(s => setEntradas(s.docs.map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.cuando?.toMillis?.() || 0) - (a.cuando?.toMillis?.() || 0))))
      .catch(e => setError(e.message));
  }, [ligaId, ruta, comp?.competenciaId]);

  return (
    <Modal titulo={titulo || "Historial"} onClose={onClose}>
      {error ? <div style={{ color: "#dc2626", fontSize: 13 }}>No se pudo leer el historial: {error}</div>
        : entradas === null ? <Spinner />
        : entradas.length === 0 ? <div style={{ fontSize: 13, color: "#6b7280" }}>Todavía no hay cambios registrados para este partido.</div>
        : <div style={{ border: "1px solid #e5e7eb", borderRadius: 12, overflow: "hidden" }}>
            {entradas.map(e => <EntradaRegistro key={e.id} e={e} mostrarTitulo={false} />)}
          </div>}
    </Modal>
  );
}
