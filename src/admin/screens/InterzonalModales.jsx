// Ventanas para armar partidos interzonales (ver ../interzonal.js)
import { useState, useEffect } from "react";
import { getDoc } from "firebase/firestore";
import { Modal, BtnPrimary, Spinner } from "../AdminUI";
import { zonasHermanas, libresEnFecha, crearInterzonalLibres, crearFechaInterzonal, clubesDeZona } from "../interzonal";
import { mezclar, BotonAleatorio } from "./FixtureAdmin";
import { Ic } from "../../Icono";

const caja = { background: "#fff", border: "1px solid #d1fae5", borderRadius: 10, padding: "10px 12px" };
const sel = { width: "100%", border: "1px solid #d1fae5", borderRadius: 8, padding: "7px 8px", fontSize: 13, background: "#fff" };
const texto = { fontSize: 12, color: "#6b7280", lineHeight: 1.4 };

async function datosZona(zonaRef) {
  const s = await getDoc(zonaRef);
  return { id: zonaRef.id, ref: zonaRef, nombre: s.data()?.nombre || zonaRef.id };
}

function ElegirLocal({ local, setLocal, nombreA, nombreB }) {
  const b = activo => ({ flex: 1, border: activo ? "1px solid #1a3a2a" : "1px solid #d1fae5", background: activo ? "#1a3a2a" : "#fff", color: activo ? "#4ade80" : "#374151", borderRadius: 8, padding: "6px 8px", fontSize: 12, fontWeight: 700, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
      <span style={{ fontSize: 12, color: "#6b7280" }}>Local:</span>
      <button style={b(local === "A")} onClick={() => setLocal("A")}>{nombreA}</button>
      <button style={b(local === "B")} onClick={() => setLocal("B")}>{nombreB || "el otro"}</button>
    </div>
  );
}

// ── Un club libre juega con uno que queda libre en la misma fecha de otra zona ─────────
export function InterzonalLibreModal({ zonaRef, categorias, jornada, club, onListo, onClose }) {
  const [opciones, setOpciones] = useState(null);   // [{ zona, club }]
  const [elegida, setElegida]   = useState("");
  const [local, setLocal]       = useState("A");
  const [guardando, setGuardando] = useState(false);
  const [error, setError]       = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      const zonas = await zonasHermanas(zonaRef);
      const listas = await Promise.all(zonas.map(async z =>
        (await libresEnFecha(z.ref, categorias[0].docId, jornada)).map(c => ({ zona: z, club: c }))));
      if (vivo) setOpciones(listas.flat());
    })().catch(e => { if (vivo) { setOpciones([]); setError(e.message); } });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const op = opciones?.find(o => `${o.zona.id}|${o.club.id}` === elegida);

  async function crear() {
    if (!op) return;
    setGuardando(true); setError("");
    try {
      await crearInterzonalLibres({
        a: await datosZona(zonaRef), b: op.zona, categorias, j: jornada,
        clubA: { id: club.id, nombre: club.nombre }, clubB: op.club, localEsA: local === "A",
      });
      onListo();
    } catch (e) {
      setError("No se pudo armar: " + e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal titulo={`Interzonal — ${club.nombre} (Fecha ${jornada})`} onClose={onClose}>
      {opciones === null ? <Spinner /> : opciones.length === 0 ? (
        <div style={texto}>En la Fecha {jornada} no queda libre ningún club de otra zona de esta competencia.</div>
      ) : (
        <>
          <div style={texto}>Clubes que quedan libres en la Fecha {jornada} de las otras zonas. El partido aparece en las dos zonas y cada club suma en la tabla de la suya.</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {opciones.map(o => {
              const k = `${o.zona.id}|${o.club.id}`;
              return (
                <label key={k} style={{ ...caja, display: "flex", alignItems: "center", gap: 8, cursor: "pointer", borderColor: elegida === k ? "#1a3a2a" : "#d1fae5" }}>
                  <input type="radio" checked={elegida === k} onChange={() => setElegida(k)} />
                  <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{o.club.nombre}</span>
                  <span style={{ fontSize: 11, color: "#6b7280" }}>{o.zona.nombre}</span>
                </label>
              );
            })}
          </div>
          {op && <ElegirLocal local={local} setLocal={setLocal} nombreA={club.nombre} nombreB={op.club.nombre} />}
          {error && <div style={{ fontSize: 12, color: "#dc2626" }}>{error}</div>}
          <BtnPrimary onClick={crear} disabled={!op || guardando} fullWidth>{guardando ? "Armando..." : "Armar interzonal"}</BtnPrimary>
        </>
      )}
    </Modal>
  );
}

// ── Fecha interzonal completa ──────────────────────────────────────────────────────
export function FechaInterzonalModal({ zonaRef, categorias, clubesA, ultimaFecha, onListo, onClose }) {
  const [zonas, setZonas]       = useState(null);
  const [zonaBId, setZonaBId]   = useState("");
  const [clubesB, setClubesB]   = useState(null);
  const [numero, setNumero]     = useState(ultimaFecha + 1);
  const [dia, setDia]           = useState("");
  const [rival, setRival]       = useState({});     // { clubA: clubB }
  const [local, setLocal]       = useState({});     // { clubA: "A" | "B" }
  const [guardando, setGuardando] = useState(false);
  const [error, setError]       = useState("");

  useEffect(() => { zonasHermanas(zonaRef).then(setZonas).catch(e => { setZonas([]); setError(e.message); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const zonaB = zonas?.find(z => z.id === zonaBId);
  useEffect(() => {
    if (!zonaB) return;
    let vivo = true;
    clubesDeZona(zonaB).then(l => { if (vivo) setClubesB(l); });
    return () => { vivo = false; };
  }, [zonaBId]); // eslint-disable-line react-hooks/exhaustive-deps

  const usados = new Set(Object.values(rival).filter(Boolean));
  const nombreB = id => clubesB?.find(c => c.docId === id)?.nombre || "";

  function aleatorio() {
    const ids = mezclar(clubesB.map(c => c.docId));
    const r = {};
    clubesA.forEach((c, i) => { if (ids[i]) r[c.docId] = ids[i]; });
    setRival(r);
  }

  async function crear() {
    const cruces = clubesA.filter(c => rival[c.docId]).map(c => {
      const b = { id: rival[c.docId], nombre: nombreB(rival[c.docId]) };
      const aLocal = (local[c.docId] || "A") === "A";
      return aLocal
        ? { localId: c.docId, localNombre: c.nombre, visitanteId: b.id, visitanteNombre: b.nombre }
        : { localId: b.id, localNombre: b.nombre, visitanteId: c.docId, visitanteNombre: c.nombre };
    });
    if (!cruces.length) { setError("Elegí al menos un cruce."); return; }
    const texto = numero <= ultimaFecha ? ` Las fechas desde la ${numero} corren un número en las dos zonas.` : "";
    if (!window.confirm(`¿Agregar la Fecha ${numero} interzonal con ${zonaB.nombre}, con ${cruces.length} cruce${cruces.length === 1 ? "" : "s"}?${texto}`)) return;
    setGuardando(true); setError("");
    try {
      await crearFechaInterzonal({
        a: await datosZona(zonaRef), b: zonaB, categorias, numero, dia, cruces,
        libresA: clubesA.filter(c => !rival[c.docId]).map(c => ({ id: c.docId, nombre: c.nombre })),
        libresB: clubesB.filter(c => !usados.has(c.docId)).map(c => ({ id: c.docId, nombre: c.nombre })),
      });
      onListo(numero);
    } catch (e) {
      setError("No se pudo agregar: " + e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal titulo="Fecha interzonal" onClose={onClose} ancho={720}>
      {zonas === null ? <Spinner /> : zonas.length === 0 ? (
        <div style={texto}>No hay otra zona con el fixture publicado en esta competencia.</div>
      ) : (
        <>
          <div style={texto}>Se agrega una fecha en esta zona y en la que elijas, con los mismos cruces. Cada club suma en la tabla de su zona. Los que no tengan rival quedan libres.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: "#6b7280" }}>Con la zona
              <select style={sel} value={zonaBId} onChange={e => { setClubesB(null); setRival({}); setLocal({}); setZonaBId(e.target.value); }}>
                <option value="">Elegí...</option>
                {zonas.map(z => <option key={z.id} value={z.id}>{z.nombre}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 11, fontWeight: 700, color: "#6b7280" }}>Se juega como
              <select style={sel} value={numero} onChange={e => setNumero(Number(e.target.value))}>
                {Array.from({ length: ultimaFecha + 1 }, (_, i) => i + 1).map(n => (
                  <option key={n} value={n}>Fecha {n}{n <= ultimaFecha ? ` (la ${n} pasa a ${n + 1})` : " (al final)"}</option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 11, fontWeight: 700, color: "#6b7280" }}>Día
              <input type="date" style={sel} value={dia} onChange={e => setDia(e.target.value)} />
            </label>
          </div>

          {zonaB && (clubesB === null ? <Spinner /> : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, fontSize: 12, fontWeight: 700, color: "#1a3a2a" }}>Cruces ({Object.values(rival).filter(Boolean).length})</span>
                <BotonAleatorio onClick={aleatorio} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {clubesA.map(c => {
                  const r = rival[c.docId] || "";
                  return (
                    <div key={c.docId} style={{ ...caja, display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr) auto", gap: 8, alignItems: "center", padding: "6px 10px" }}>
                      <span style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</span>
                      <select style={{ ...sel, padding: "5px 6px" }} value={r} onChange={e => setRival(p => ({ ...p, [c.docId]: e.target.value }))}>
                        <option value="">— libre —</option>
                        {clubesB.filter(b => b.docId === r || !usados.has(b.docId)).map(b => <option key={b.docId} value={b.docId}>{b.nombre}</option>)}
                      </select>
                      {r ? (
                        <button onClick={() => setLocal(p => ({ ...p, [c.docId]: (p[c.docId] || "A") === "A" ? "B" : "A" }))}
                          title="Cambiar quién es local"
                          style={{ border: "1px solid #d1fae5", background: "#fff", borderRadius: 8, padding: "4px 8px", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis" }}>
                          <Ic n="casa" /> {(local[c.docId] || "A") === "A" ? c.nombre : nombreB(r)}
                        </button>
                      ) : <span />}
                    </div>
                  );
                })}
              </div>
            </>
          ))}
          {error && <div style={{ fontSize: 12, color: "#dc2626" }}>{error}</div>}
          <BtnPrimary onClick={crear} disabled={!zonaB || !clubesB || guardando} fullWidth>{guardando ? "Agregando..." : "Agregar fecha interzonal"}</BtnPrimary>
        </>
      )}
    </Modal>
  );
}
