// Solapa Directivos de un torneo: la lista, el alta a mano y la carga por Excel.
// Los datos y la lectura del Excel están en ../directivos.js
import { useState, useEffect, useMemo } from "react";
import { Card, Modal, ConfirmModal, BtnPrimary, Campo, InputAdmin, SelectAdmin, SeccionLabel, EmptyState, Spinner } from "../AdminUI";
import { Ic } from "../../Icono";
import { CARGOS } from "../sanciones";
import { leerDirectivos, guardarDirectivo, borrarDirectivo, agregarDirectivos, claveDirectivo, leerExcelDirectivos, bajarModelo, norm } from "../directivos";

const btn = { background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "7px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#166534", whiteSpace: "nowrap" };
const pill = (bg, color) => ({ fontSize: 12, background: bg, color, padding: "3px 10px", borderRadius: 20, fontWeight: 600 });
const nDir = n => `${n} directivo${n === 1 ? "" : "s"}`;
const errorCaja = { background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "10px 14px", color: "#dc2626", fontSize: 13 };

export default function DirectivosTorneo({ ligaId, competenciaId, clubes }) {
  const [lista, setLista] = useState(null);
  const [error, setError] = useState("");
  const [buscar, setBuscar] = useState("");
  const [club, setClub] = useState("");
  const [cargo, setCargo] = useState("");
  const [modal, setModal] = useState(null);   // {} nuevo, o el directivo a editar
  const [excel, setExcel] = useState(false);
  const [borrar, setBorrar] = useState(null);

  async function cargar() {
    setError("");
    try { setLista(await leerDirectivos(ligaId, competenciaId)); }
    catch (e) { setError("No se pudo leer la lista de directivos: " + e.message); }
  }
  useEffect(() => {
    leerDirectivos(ligaId, competenciaId).then(setLista).catch(e => setError("No se pudo leer la lista de directivos: " + e.message));
  }, [ligaId, competenciaId]);

  const nombreClub = useMemo(() => new Map(clubes.map(c => [c.docId, c.nombre])), [clubes]);
  const t = norm(buscar);
  const visibles = (lista || []).filter(d => (!club || d.clubId === club) && (!cargo || d.cargo === cargo) && (!t || norm(d.nombre).includes(t) || (d.dni || "").includes(t)));

  async function confirmarBorrar() {
    try { await borrarDirectivo(borrar.docId); await cargar(); }
    catch (e) { setError("No se pudo borrar: " + e.message); }
    setBorrar(null);
  }

  if (error && !lista) return <div style={errorCaja}>{error}</div>;
  if (!lista) return <Spinner />;
  return (
    <>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button onClick={() => setExcel(true)} style={btn}><Ic n="excel" /> Cargar Excel</button>
        <button onClick={() => setModal({})} style={{ ...btn, background: "#1a3a2a", color: "#4ade80", border: "none" }}>+ Directivo</button>
      </div>
      {error && <div style={errorCaja}>{error}</div>}
      {lista.length === 0 ? (
        <EmptyState icono="directivo" titulo="Sin directivos" descripcion="Cargalos con el Excel de Inscriptos de App-Carnet, o de a uno. Después aparecen al cargar una sanción." />
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div style={{ flex: "2 1 200px" }}><InputAdmin aria-label="Buscar directivo" placeholder="Buscar nombre o DNI..." value={buscar} onChange={e => setBuscar(e.target.value)} /></div>
            <div style={{ flex: "1 1 130px" }}><SelectAdmin aria-label="Filtrar por club" value={club} onChange={e => setClub(e.target.value)}>
              <option value="">Todos los clubes</option>
              {clubes.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
            </SelectAdmin></div>
            <div style={{ flex: "1 1 130px" }}><SelectAdmin aria-label="Filtrar por cargo" value={cargo} onChange={e => setCargo(e.target.value)}>
              <option value="">Todos los cargos</option>
              {CARGOS.map(c => <option key={c}>{c}</option>)}
            </SelectAdmin></div>
          </div>
          <SeccionLabel>{nDir(visibles.length)}</SeccionLabel>
          {visibles.length > 0 && <Card>
            {visibles.map((d, i) => (
              <div key={d.docId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i ? "1px solid #f0fdf4" : "none" }}>
                <span style={{ fontSize: 18, color: "#166534" }}><Ic n="directivo" /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, color: "#111827" }}>{d.nombre}</div>
                  <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1 }}>
                    {nombreClub.get(d.clubId) || "Club borrado"} · {d.cargo}{d.dni ? ` · DNI ${d.dni}` : ""}
                  </div>
                </div>
                <button onClick={() => setModal(d)} title="Editar" style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", fontSize: 15, padding: "4px 6px" }}><Ic n="lapiz" /></button>
                <button onClick={() => setBorrar(d)} title="Borrar" style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 16, padding: "4px 6px" }}><Ic n="basura" /></button>
              </div>
            ))}
          </Card>}
        </>
      )}
      <div style={{ fontSize: 11, color: "#9ca3af" }}>Esta lista no se ve en el sitio. La ven quienes cargan jugadores o sanciones.</div>

      {modal && <ModalDirectivo d={modal} clubes={clubes} lista={lista} onClose={() => setModal(null)}
        onGuardar={async x => { await guardarDirectivo(ligaId, competenciaId, x); setModal(null); await cargar(); }} />}
      {excel && <ModalExcel clubes={clubes} lista={lista} onClose={() => setExcel(false)}
        onCargar={async l => { await agregarDirectivos(ligaId, competenciaId, l); setExcel(false); await cargar(); }} />}
      {borrar && <ConfirmModal mensaje={`¿Borrar a ${borrar.nombre} de la lista? Las sanciones que ya tenga no se borran.`} textoBoton="Borrar" onConfirmar={confirmarBorrar} onCancelar={() => setBorrar(null)} />}
    </>
  );
}

function ModalDirectivo({ d, clubes, lista, onGuardar, onClose }) {
  const [f, setF] = useState({ nombre: "", cargo: CARGOS[0], dni: "", clubId: "", ...d });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const pon = k => e => setF({ ...f, [k]: e.target.value });

  async function guardar() {
    if (lista.some(x => x.docId !== f.docId && claveDirectivo(x) === claveDirectivo(f))) { setError("Ya está en la lista, en ese club y con ese cargo."); return; }
    setGuardando(true); setError("");
    try { await onGuardar(f); }
    catch (e) { setError("No se pudo guardar: " + e.message); setGuardando(false); }
  }
  return (
    <Modal titulo={d.docId ? "Editar directivo" : "Nuevo directivo"} onClose={onClose}>
      <Campo label="Club">
        <SelectAdmin aria-label="Club del directivo" value={f.clubId} onChange={pon("clubId")}>
          <option value="">Elegí el club...</option>
          {clubes.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
        </SelectAdmin>
      </Campo>
      <Campo label="Apellido y nombre"><InputAdmin aria-label="Nombre del directivo" placeholder="Ej: Pérez, Juan" value={f.nombre} onChange={pon("nombre")} /></Campo>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <Campo label="Cargo"><SelectAdmin aria-label="Cargo del directivo" value={f.cargo} onChange={pon("cargo")}>{CARGOS.map(c => <option key={c}>{c}</option>)}</SelectAdmin></Campo>
        <Campo label="DNI (opcional)"><InputAdmin aria-label="DNI del directivo" inputMode="numeric" value={f.dni} onChange={pon("dni")} /></Campo>
      </div>
      {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
      <BtnPrimary onClick={guardar} disabled={guardando || !f.clubId || !f.nombre.trim()} fullWidth>{guardando ? "Guardando..." : "Guardar directivo"}</BtnPrimary>
    </Modal>
  );
}

function ModalExcel({ clubes, lista, onCargar, onClose }) {
  const [leido, setLeido] = useState(null);      // { filas, jugadores }
  const [aMano, setAMano] = useState({});        // club del Excel que no coincide → clubId ("no": no cargarlo)
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");

  async function archivo(e) {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    setError(""); setLeido(null); setAMano({});
    try {
      const r = leerExcelDirectivos(await f.arrayBuffer());
      if (r.filas.length) setLeido(r);
      else setError(r.jugadores ? `En ese Excel hay ${r.jugadores} jugadores, pero ningún directivo.` : "No encontré directivos. Fijate que tenga las columnas Club, Apellido y Nombre, Cargo y DNI.");
    } catch (x) { setError("No se pudo leer el archivo: " + x.message); }
  }

  const r = useMemo(() => {
    if (!leido) return null;
    const ids = new Map(clubes.map(c => [norm(c.nombre), c.docId]));
    const vistos = new Set(lista.map(claveDirectivo));
    const sinClub = new Map(), nuevos = [], sinNombre = [];
    let ya = 0;
    for (const f of leido.filas) {
      const directo = ids.get(norm(f.club));
      if (!directo) sinClub.set(f.club, (sinClub.get(f.club) || 0) + 1);
      const clubId = directo || aMano[f.club];
      if (!clubId || clubId === "no") continue;
      if (!f.nombre) { sinNombre.push(f.dni); continue; }
      const d = { ...f, clubId }, k = claveDirectivo(d);
      if (vistos.has(k)) { ya++; continue; }
      vistos.add(k); nuevos.push(d);
    }
    return { sinClub: [...sinClub], nuevos, ya, sinNombre };
  }, [leido, aMano, clubes, lista]);
  const faltaElegir = r?.sinClub.filter(([c]) => !aMano[c]).length || 0;
  const nombreClub = id => clubes.find(c => c.docId === id)?.nombre;

  async function cargar() {
    setCargando(true); setError("");
    try { await onCargar(r.nuevos); }
    catch (e) { setError("No se pudo cargar: " + e.message); setCargando(false); }
  }
  return (
    <Modal titulo="Cargar directivos con Excel" onClose={onClose}>
      <div style={{ background: "#f0fdf4", border: "1px dashed #86efac", borderRadius: 12, padding: "11px 14px", fontSize: 12, color: "#374151", lineHeight: 1.6 }}>
        <b>El Excel de Inscriptos de App-Carnet sirve como está:</b> toma los técnicos y delegados, y saltea los jugadores.<br />
        También podés usar una planilla con <b>Club · Apellido y Nombre · Cargo · DNI</b>.{" "}
        <button onClick={() => bajarModelo(clubes)} style={{ background: "none", border: "none", padding: 0, color: "#166534", fontWeight: 700, textDecoration: "underline", cursor: "pointer", fontSize: 12 }}>Bajar modelo</button>
      </div>
      <label style={{ background: "#1a3a2a", color: "#4ade80", borderRadius: 10, padding: "11px 16px", cursor: "pointer", fontSize: 13, fontWeight: 700, textAlign: "center", display: "block" }}>
        <Ic n="excel" /> {leido ? "Elegir otro archivo" : "Elegir archivo"}
        <input type="file" accept=".xlsx,.xls,.csv" onChange={archivo} style={{ display: "none" }} />
      </label>
      {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
      {r && (
        <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span style={pill("#dcfce7", "#166534")}>{r.nuevos.length} para cargar</span>
            {r.ya > 0 && <span style={pill("#f3f4f6", "#4b5563")}>{r.ya} ya {r.ya === 1 ? "estaba o se repite" : "estaban o se repiten"}</span>}
            {leido.jugadores > 0 && <span style={pill("#f3f4f6", "#4b5563")}>{leido.jugadores} jugador{leido.jugadores === 1 ? "" : "es"}, no se {leido.jugadores === 1 ? "carga" : "cargan"}</span>}
            {r.sinNombre.length > 0 && <span style={pill("#fef2f2", "#dc2626")}>{r.sinNombre.length} sin nombre</span>}
          </div>
          {r.sinClub.length > 0 && (
            <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontSize: 12, color: "#92400e", fontWeight: 600 }}>Estos clubes no figuran con ese nombre en el torneo. Decime cuál es cada uno:</div>
              {r.sinClub.map(([c, n]) => (
                <div key={c} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8, alignItems: "center" }}>
                  <div style={{ fontSize: 12, color: "#111827", overflowWrap: "anywhere" }}><b>{c || "(sin club)"}</b> · {n}</div>
                  <SelectAdmin aria-label={`Club para ${c}`} value={aMano[c] || ""} onChange={e => setAMano({ ...aMano, [c]: e.target.value })}>
                    <option value="">Elegí...</option>
                    <option value="no">No cargar</option>
                    {clubes.map(x => <option key={x.docId} value={x.docId}>{x.nombre}</option>)}
                  </SelectAdmin>
                </div>
              ))}
            </div>
          )}
          {r.nuevos.length > 0 && (
            <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid #dcfce7", borderRadius: 10, flexShrink: 0 }}>
              {r.nuevos.map((f, i) => (
                <div key={i} style={{ padding: "7px 12px", borderTop: i ? "1px solid #f0fdf4" : "none" }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#111827" }}>{f.nombre}</div>
                  <div style={{ fontSize: 11, color: "#6b7280" }}>{nombreClub(f.clubId)} · {f.cargo}{f.dni ? ` · DNI ${f.dni}` : ""}</div>
                </div>
              ))}
            </div>
          )}
          <BtnPrimary onClick={cargar} disabled={cargando || !r.nuevos.length || faltaElegir > 0} fullWidth>
            {cargando ? "Cargando..." : faltaElegir ? `Falta elegir ${faltaElegir} club${faltaElegir === 1 ? "" : "es"}` : r.nuevos.length ? `Cargar ${nDir(r.nuevos.length)}` : "No hay nada nuevo para cargar"}
          </BtnPrimary>
        </>
      )}
    </Modal>
  );
}
