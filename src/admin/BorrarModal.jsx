// Ventana para borrar una liga, temporada, competencia, zona, club o categoría.
// Primero le pregunta a la función borrarLigas (App-Carnet) qué hay adentro y si se puede;
// muestra lo que se pierde y, si hay partidos jugados o contenido, pide escribir el nombre.
// El borrado lo hace la función, entero y desde el servidor (no deja datos sueltos).

import { useState, useEffect, useRef } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { Spinner } from "./AdminUI";

const llamar = httpsCallable(functions, "borrarLigas", { timeout: 540000 });

const QUE = { liga: "la liga", temporada: "la temporada", competencia: "la competencia", zona: "la zona", club: "el club", categoria: "la categoría" };

function lineas(c = {}) {
  const n = (v, uno, varios) => `${v} ${v === 1 ? uno : varios}`;
  const out = [];
  if (c.temporadas) out.push(n(c.temporadas, "temporada", "temporadas"));
  if (c.competencias) out.push(n(c.competencias, "competencia", "competencias"));
  if (c.zonas) out.push(n(c.zonas, "zona", "zonas"));
  if (c.partidos) out.push(`${n(c.partidos, "partido", "partidos")}${c.jugados ? `, ${c.jugados} ya jugado${c.jugados === 1 ? "" : "s"}` : " (ninguno jugado)"}`);
  if (c.clubes) out.push(n(c.clubes, "club", "clubes"));
  if (c.categorias) out.push(n(c.categorias, "categoría", "categorías"));
  if (c.jugadores) out.push(n(c.jugadores, "jugador", "jugadores"));
  return out;
}

const normalizar = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

const boton = (fondo, color, borde = "none") => ({ flex: 1, padding: "10px", border: borde, borderRadius: 10, background: fondo, cursor: "pointer", fontSize: 13, fontWeight: 700, color });

// datos: { tipo, ligaId, temporadaId?, competenciaId?, id? }   nombre: lo que se ve en pantalla
export default function BorrarModal({ datos, nombre, onCancelar, onBorrado }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [escrito, setEscrito] = useState("");
  const [borrando, setBorrando] = useState(false);
  // La ventana se abre para una sola cosa: se revisa una vez (datos llega nuevo en cada render)
  const pedido = useRef({ ...datos });

  useEffect(() => {
    llamar({ ...pedido.current, accion: "revisar" })
      .then(r => setInfo(r.data))
      .catch(e => setError(e.message));
  }, []);

  async function borrar() {
    setBorrando(true); setError("");
    try {
      await llamar({ ...pedido.current, accion: "borrar", confirmacion: escrito });
      onBorrado();
    } catch (e) {
      setError(e.message);
      setBorrando(false);
    }
  }

  const titulo = `Borrar ${QUE[datos.tipo]} "${info?.nombre || nombre}"`;
  const pierde = lineas(info?.cuenta);
  const bloqueado = info && info.bloqueos.length > 0;
  const nombreOk = !info?.pideNombre || normalizar(escrito) === normalizar(info.nombre);

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 24 }}>
      <div style={{ background: "#fff", borderRadius: 16, padding: 22, maxWidth: 340, width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: "#111827" }}>{titulo}</div>

        {!info && !error && (
          <>
            <Spinner />
            <div style={{ fontSize: 12, color: "#6b7280", textAlign: "center" }}>Revisando qué hay adentro…</div>
          </>
        )}

        {bloqueado && (
          <>
            <div style={{ fontSize: 13, color: "#991b1b", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "10px 12px" }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>No se puede borrar todavía:</div>
              {info.bloqueos.map(b => <div key={b} style={{ marginTop: 2 }}>• {b}</div>)}
            </div>
            <button onClick={onCancelar} style={boton("#fff", "#374151", "1px solid #d1d5db")}>Entendido</button>
          </>
        )}

        {info && !bloqueado && (
          <>
            {pierde.length > 0 ? (
              <div style={{ fontSize: 13, color: "#374151" }}>
                Se borra todo lo que tiene adentro:
                <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
                  {pierde.map(l => <li key={l}>{l}</li>)}
                </ul>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: "#374151" }}>Está vacío: no tiene nada adentro.</div>
            )}
            <div style={{ fontSize: 12, color: "#991b1b" }}>No se puede deshacer. Queda anotado en el registro de cambios.</div>

            {info.pideNombre && (
              <label style={{ fontSize: 12, color: "#374151" }}>
                Para confirmar, escribí <b>{info.nombre}</b>
                <input value={escrito} onChange={e => setEscrito(e.target.value)} autoFocus
                  style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 6, padding: "9px 10px", border: "1px solid #d1d5db", borderRadius: 8, fontSize: 14 }} />
              </label>
            )}
          </>
        )}

        {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}

        {(!info || !bloqueado) && (
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={onCancelar} disabled={borrando} style={boton("#fff", "#374151", "1px solid #d1d5db")}>Cancelar</button>
            {info && (
              <button onClick={borrar} disabled={borrando || !nombreOk}
                style={{ ...boton(nombreOk ? "#dc2626" : "#fca5a5", "#fff"), cursor: nombreOk && !borrando ? "pointer" : "not-allowed" }}>
                {borrando ? "Borrando…" : "Borrar"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
