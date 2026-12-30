import { useState, useEffect } from "react";
import { collection, getDocs, addDoc, doc, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "../../firebase";
import { usePuede, useAlcance } from "../permisos";
import BorrarModal from "../BorrarModal";
import { HeaderAdmin, Card, Modal, Switch, BtnPrimary, Campo, InputAdmin, SeccionLabel, EmptyState, Spinner } from "../AdminUI";
import { Ic } from "../../Icono";

const ANIO_ACTUAL = new Date().getFullYear();

export default function Liga({ liga, onBack, onSeleccionarTemporada, onIrAUsuarios, onIrARegistro, onCopiarTemporada }) {
  const puede = usePuede();
  // Temporadas: solo quien arma y no está limitado a ciertas competencias
  const { todaLaLiga } = useAlcance();
  const puedeArmar = puede(liga.docId, "armado") && todaLaLiga(liga.docId);
  const [temporadas, setTemporadas] = useState([]);
  const [cargando,   setCargando]   = useState(true);
  const [modal,      setModal]      = useState(false);
  const [form,       setForm]       = useState({ anio: ANIO_ACTUAL.toString(), nombre: "" });
  const [guardando,  setGuardando]  = useState(false);
  const [error,      setError]      = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [editModal,  setEditModal]  = useState(null);
  const [editNombre, setEditNombre] = useState("");
  const [editError,  setEditError]  = useState("");

  const ligaRef = doc(db, "ligas", liga.docId);
  const tempCol = collection(ligaRef, "temporadas");

  async function cargar() {
    setCargando(true);
    setError("");
    try {
      const snap = await getDocs(tempCol);
      const items = snap.docs.map(d => ({ docId: d.id, ...d.data() }));
      items.sort((a, b) => (a.orden ?? 9999) - (b.orden ?? 9999) || (b.anio || 0) - (a.anio || 0));
      setTemporadas(items);
    } catch (e) {
      setError("Error al cargar temporadas: " + e.message);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  function nombreDisplay(t) {
    return t.nombre || String(t.anio);
  }

  function validarNombreDuplicado(nombre, excludeId = null) {
    const n = nombre.toLowerCase();
    return temporadas.some(t => t.docId !== excludeId && nombreDisplay(t).toLowerCase() === n);
  }

  async function crear() {
    const anio = parseInt(form.anio);
    if (!anio || anio < 2000 || anio > 2100) { setError("Ingresá un año válido"); return; }
    const nombre = form.nombre.trim() || String(anio);
    if (validarNombreDuplicado(nombre)) { setError("Ya existe una temporada con ese nombre"); return; }
    setGuardando(true);
    try {
      await addDoc(tempCol, { anio, nombre, activa: false, creadaEn: Date.now(), orden: temporadas.length });
      setModal(false);
      setForm({ anio: ANIO_ACTUAL.toString(), nombre: "" });
      setError("");
      await cargar();
    } catch (e) {
      setError("Error: " + e.message);
    }
    setGuardando(false);
  }

  async function toggleActiva(temp) {
    await updateDoc(doc(tempCol, temp.docId), { activa: !temp.activa });
    setTemporadas(ts => ts.map(t => t.docId === temp.docId ? { ...t, activa: !t.activa } : t));
  }

  async function editarNombre() {
    const nombre = editNombre.trim();
    if (!nombre) { setEditError("El nombre es requerido"); return; }
    if (validarNombreDuplicado(nombre, editModal.docId)) { setEditError("Ya existe una temporada con ese nombre"); return; }
    await updateDoc(doc(tempCol, editModal.docId), { nombre });
    setTemporadas(ts => ts.map(t => t.docId === editModal.docId ? { ...t, nombre } : t));
    setEditModal(null);
  }

  async function reordenar(idx, dir) {
    const t = idx + dir;
    if (t < 0 || t >= temporadas.length) return;
    const nuevas = [...temporadas];
    [nuevas[idx], nuevas[t]] = [nuevas[t], nuevas[idx]];
    setTemporadas(nuevas);
    const batch = writeBatch(db);
    nuevas.forEach((temp, i) => batch.update(doc(tempCol, temp.docId), { orden: i }));
    await batch.commit();
  }

  const activas   = temporadas.filter(t =>  t.activa);
  const inactivas = temporadas.filter(t => !t.activa);

  return (
    <div style={{ minHeight: "100vh", background: "#f0fdf4", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <HeaderAdmin titulo={liga.nombre} subtitulo="Temporadas" onBack={onBack} accionLabel={puedeArmar ? "+ Temporada" : null} onAccion={() => { setModal(true); setError(""); }} />
      <div className="admin-ancho" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        {error && !cargando && (
          <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 12, padding: "12px 16px", color: "#dc2626", fontSize: 13 }}>
            {error}
            <button onClick={cargar} style={{ marginLeft: 10, textDecoration: "underline", background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 13 }}>Reintentar</button>
          </div>
        )}
        {puede(liga.docId, "usuarios") && <div className="admin-grilla">
          <Card onClick={onIrAUsuarios}>
            <div style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 20 }}><Ic n="personas" /></span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>Usuarios</div>
                <div style={{ fontSize: 11, color: "#6b7280" }}>Quién puede cargar datos en esta liga</div>
              </div>
              <span style={{ fontSize: 18, color: "#9ca3af" }}>›</span>
            </div>
          </Card>
          <Card onClick={onIrARegistro}>
            <div style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 20 }}><Ic n="historial" /></span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>Registro de cambios</div>
                <div style={{ fontSize: 11, color: "#6b7280" }}>Quién cargó o cambió cada cosa, y cuándo</div>
              </div>
              <span style={{ fontSize: 18, color: "#9ca3af" }}>›</span>
            </div>
          </Card>
        </div>}
        {cargando ? <Spinner /> : temporadas.length === 0 && !error ? (
          <EmptyState icono="fixture" titulo="Sin temporadas" descripcion="Creá la primera temporada" />
        ) : (
          <>
            {activas.length > 0 && (
              <>
                <SeccionLabel>Activas</SeccionLabel>
                <div className="admin-grilla">
                {activas.map(t => {
                  const idx = temporadas.indexOf(t);
                  return (
                    <TemporadaCard
                      key={t.docId}
                      temp={t}
                      onSeleccionar={onSeleccionarTemporada}
                      editable={puedeArmar}
                      onToggle={toggleActiva}
                      onEliminar={setPendingDelete}
                      onEditar={temp => { setEditModal(temp); setEditNombre(nombreDisplay(temp)); setEditError(""); }}
                      onSubir={idx > 0 ? () => reordenar(idx, -1) : null}
                      onBajar={idx < temporadas.length - 1 ? () => reordenar(idx, 1) : null}
                    />
                  );
                })}
                </div>
              </>
            )}
            {inactivas.length > 0 && (
              <>
                <SeccionLabel>Inactivas</SeccionLabel>
                <div className="admin-grilla">
                {inactivas.map(t => {
                  const idx = temporadas.indexOf(t);
                  return (
                    <TemporadaCard
                      key={t.docId}
                      temp={t}
                      onSeleccionar={onSeleccionarTemporada}
                      editable={puedeArmar}
                      onToggle={toggleActiva}
                      onEliminar={setPendingDelete}
                      onEditar={temp => { setEditModal(temp); setEditNombre(nombreDisplay(temp)); setEditError(""); }}
                      onSubir={idx > 0 ? () => reordenar(idx, -1) : null}
                      onBajar={idx < temporadas.length - 1 ? () => reordenar(idx, 1) : null}
                    />
                  );
                })}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {modal && (
        <Modal titulo="Nueva Temporada" onClose={() => { setModal(false); setError(""); setForm({ anio: ANIO_ACTUAL.toString(), nombre: "" }); }}>
          <Campo label="Año">
            <InputAdmin type="number" placeholder={ANIO_ACTUAL} value={form.anio} onChange={e => setForm(f => ({ ...f, anio: e.target.value }))} autoFocus />
          </Campo>
          <Campo label="Nombre (opcional, ej: Apertura 2025)">
            <InputAdmin placeholder="Apertura 2025" value={form.nombre} onChange={e => setForm(f => ({ ...f, nombre: e.target.value }))} onKeyDown={e => e.key === "Enter" && crear()} />
          </Campo>
          {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
          <BtnPrimary onClick={crear} disabled={guardando} fullWidth>{guardando ? "Creando..." : "Crear Temporada vacía"}</BtnPrimary>
          {temporadas.length > 0 && (
            <button onClick={() => { setModal(false); onCopiarTemporada(); }}
              style={{ width: "100%", background: "#fff", border: "1px solid #86efac", borderRadius: 12, padding: "11px", cursor: "pointer", fontSize: 13, fontWeight: 700, color: "#166534" }}>
              <Ic n="planilla" /> Copiar de otra temporada
              <div style={{ fontSize: 11, fontWeight: 400, color: "#6b7280", marginTop: 2 }}>Competencias, clubes, categorías y, si querés, zonas y jugadores</div>
            </button>
          )}
        </Modal>
      )}

      {editModal && (
        <Modal titulo="Editar Temporada" onClose={() => setEditModal(null)}>
          <Campo label="Nombre">
            <InputAdmin value={editNombre} onChange={e => { setEditNombre(e.target.value); setEditError(""); }} autoFocus onKeyDown={e => e.key === "Enter" && editarNombre()} />
          </Campo>
          {editError && <div style={{ color: "#dc2626", fontSize: 13 }}>{editError}</div>}
          <BtnPrimary onClick={editarNombre} fullWidth>Guardar</BtnPrimary>
        </Modal>
      )}

      {pendingDelete && (
        <BorrarModal
          datos={{ tipo: "temporada", ligaId: liga.docId, temporadaId: pendingDelete.docId }}
          nombre={nombreDisplay(pendingDelete)}
          onBorrado={() => { setPendingDelete(null); cargar(); }}
          onCancelar={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}

function TemporadaCard({ temp, editable, onSeleccionar, onToggle, onEliminar, onEditar, onSubir, onBajar }) {
  const nombre = temp.nombre || String(temp.anio);
  return (
    <Card>
      <div style={{ padding: "14px 16px", display: "flex", alignItems: "center", gap: 8 }}>
        {/* Reorder */}
        {editable && <div style={{ display: "flex", flexDirection: "column", gap: 2, flexShrink: 0 }}>
          <button onClick={e => { e.stopPropagation(); onSubir?.(); }} disabled={!onSubir}
            style={{ background: "none", border: "none", cursor: onSubir ? "pointer" : "default", color: onSubir ? "#6b7280" : "#d1fae5", fontSize: 13, padding: "1px 4px", lineHeight: 1 }}>▲</button>
          <button onClick={e => { e.stopPropagation(); onBajar?.(); }} disabled={!onBajar}
            style={{ background: "none", border: "none", cursor: onBajar ? "pointer" : "default", color: onBajar ? "#6b7280" : "#d1fae5", fontSize: 13, padding: "1px 4px", lineHeight: 1 }}>▼</button>
        </div>}
        {/* Name */}
        <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => onSeleccionar(temp)}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{nombre}</div>
          {temp.nombre && <div style={{ fontSize: 11, color: "#9ca3af" }}>{temp.anio}</div>}
        </div>
        {/* Controls */}
        <span style={{ fontSize: 11, color: temp.activa ? "#166534" : "#6b7280" }}>{temp.activa ? "Activa" : "Inactiva"}</span>
        {editable && <>
        <Switch value={temp.activa} onChange={() => onToggle(temp)} />
        <button onClick={e => { e.stopPropagation(); onEditar(temp); }}
          style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", fontSize: 15, padding: "4px 4px" }}><Ic n="lapiz" /></button>
        <button onClick={e => { e.stopPropagation(); onEliminar(temp); }}
          style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 16, padding: "4px 4px" }}><Ic n="basura" /></button>
        </>}
        <span style={{ fontSize: 18, color: "#9ca3af", cursor: "pointer" }} onClick={() => onSeleccionar(temp)}>›</span>
      </div>
    </Card>
  );
}
