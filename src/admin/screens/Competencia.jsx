import { useState, useEffect } from "react";
import { collection, getDocs, addDoc, doc, updateDoc, setDoc, writeBatch, query, where } from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "../../firebase";
import { usePuede } from "../permisos";
import BorrarModal from "../BorrarModal";
import { HeaderAdmin, Card, Modal, BtnPrimary, Campo, InputAdmin, SeccionLabel, EmptyState, Spinner } from "../AdminUI";
import MenuPanel from "../MenuPanel";
import DirectivosTorneo from "./DirectivosTorneo";
import Icono, { Ic } from "../../Icono";

const TIPO_LABEL = {
  liga:       "Liga",
  copa:       "Copa",
  copa_club:  "Copa",
  elim_club:  "Eliminatorias",
  copa_cat:   "Eliminatorias",
  elim_equipos: "Eliminatorias",
};

const PARTICIPANTES_LABEL = {
  clubes:  "Clubes con categorías",
  equipos: "Equipos independientes",
};

export default function Competencia({ liga, temporada, competencia, onBack, onSeleccionarZona, onIrAJugadores }) {
  const puede = usePuede();
  const puedeArmar = puede(liga.docId, "armado");
  const [tab, setTab] = useState("zonas");

  const ligaRef  = doc(db, "ligas", liga.docId);
  const tempRef  = doc(collection(ligaRef, "temporadas"), temporada.docId);
  const compRef  = doc(collection(tempRef, "competencias"), competencia.docId);
  const zonasCol = collection(compRef, "zonas");
  const clubesCol = collection(compRef, "clubes");
  const catsCol   = collection(compRef, "categorias");

  // ── Zonas ─────────────────────────────────────────────────────────────────
  const [zonas,         setZonas]         = useState([]);
  const [cargandoZ,     setCargandoZ]     = useState(true);
  const [modalZona,     setModalZona]     = useState(false);
  const [nombreZona,    setNombreZona]    = useState("");
  const [guardandoZ,    setGuardandoZ]    = useState(false);
  const [errorZ,        setErrorZ]        = useState("");
  const [pendingDelZona,   setPendingDelZona]   = useState(null);
  const [modalEditZona,    setModalEditZona]    = useState(null);
  const [editNombreZona,   setEditNombreZona]   = useState("");

  // ── Clubes ────────────────────────────────────────────────────────────────
  const [clubes,           setClubes]           = useState([]);
  const [cargandoC,        setCargandoC]        = useState(false);
  const [modalClub,        setModalClub]        = useState(false);
  const [nuevoClub,        setNuevoClub]        = useState("");
  const [logoFile,         setLogoFile]         = useState(null);
  const [logoPreview,      setLogoPreview]      = useState(null);
  const [subiendoLogo,     setSubiendoLogo]     = useState(false);
  const [pendingDelClub,   setPendingDelClub]   = useState(null);
  const [errorC,           setErrorC]           = useState("");
  const [modalEditClub,    setModalEditClub]    = useState(null);
  const [editNombreClub,   setEditNombreClub]   = useState("");
  const [editLogoFile,     setEditLogoFile]     = useState(null);
  const [editLogoPreview,  setEditLogoPreview]  = useState(null);
  const [editandoClub,     setEditandoClub]     = useState(false);

  // ── Categorías ────────────────────────────────────────────────────────────
  const [categorias,       setCategorias]       = useState([]);
  const [cargandoCat,      setCargandoCat]      = useState(false);
  const [modalCat,         setModalCat]         = useState(false);
  const [nuevaCat,         setNuevaCat]         = useState("");
  const [pendingDelCat,    setPendingDelCat]    = useState(null);
  const [errorCat,         setErrorCat]         = useState("");
  const [modalEditCat,     setModalEditCat]     = useState(null);
  const [editNombreCat,    setEditNombreCat]    = useState("");

  // ── Jugadores (solo el resumen; la carga está en Gestión de Jugadores) ────
  const puedeJugadores = puede(liga.docId, "jugadores");
  const [jugadores,        setJugadores]        = useState(null);
  const [errorJ,           setErrorJ]           = useState("");

  // ── Loaders ───────────────────────────────────────────────────────────────
  async function cargarZonas() {
    setCargandoZ(true);
    setErrorZ("");
    try {
      const snap = await getDocs(zonasCol);
      const items = snap.docs.map(d => ({ docId: d.id, ...d.data() }));
      items.sort((a, b) => (a.orden ?? a.creadoEn ?? 0) - (b.orden ?? b.creadoEn ?? 0));
      setZonas(items);
    } catch (e) {
      setErrorZ("Error al cargar zonas: " + e.message);
    } finally {
      setCargandoZ(false);
    }
  }

  async function cargarClubes() {
    setCargandoC(true);
    setErrorC("");
    try {
      const snap = await getDocs(clubesCol);
      setClubes(snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => a.nombre.localeCompare(b.nombre)));
    } catch (e) {
      setErrorC("Error al cargar clubes: " + e.message);
    } finally {
      setCargandoC(false);
    }
  }

  async function cargarCategorias() {
    setCargandoCat(true);
    setErrorCat("");
    try {
      const snap = await getDocs(catsCol);
      const items = snap.docs.map(d => ({ docId: d.id, ...d.data() }));
      items.sort((a, b) => (a.orden ?? 9999) - (b.orden ?? 9999));
      setCategorias(items);
    } catch (e) {
      setErrorCat("Error al cargar categorías: " + e.message);
    } finally {
      setCargandoCat(false);
    }
  }

  async function cargarJugadores() {
    setErrorJ("");
    try {
      const [jug, cl, ca] = await Promise.all([
        getDocs(query(collection(ligaRef, "jugadores"), where("competenciaId", "==", competencia.docId))),
        clubes.length ? null : getDocs(clubesCol),
        categorias.length ? null : getDocs(catsCol),
      ]);
      if (cl) setClubes(cl.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => a.nombre.localeCompare(b.nombre)));
      if (ca) setCategorias(ca.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden ?? 9999) - (b.orden ?? 9999)));
      setJugadores(jug.docs.map(d => d.data()));
    } catch (e) {
      setErrorJ("Error al cargar jugadores: " + e.message);
      setJugadores([]);
    }
  }

  useEffect(() => { cargarZonas(); }, []);

  useEffect(() => {
    if (["clubes", "directivos"].includes(tab) && clubes.length === 0    && !cargandoC)   cargarClubes();
    if (tab === "categorias" && categorias.length === 0 && !cargandoCat) cargarCategorias();
    if (tab === "jugadores"  && jugadores === null) cargarJugadores();
  }, [tab]);

  // ── Helpers ───────────────────────────────────────────────────────────────
  function normNombre(s) {
    return (s || "").trim().toLowerCase();
  }

  // ── Zona actions ──────────────────────────────────────────────────────────
  async function reordenarZona(idx, dir) {
    const t = idx + dir;
    if (t < 0 || t >= zonas.length) return;
    const nuevas = [...zonas];
    [nuevas[idx], nuevas[t]] = [nuevas[t], nuevas[idx]];
    setZonas(nuevas);
    const batch = writeBatch(db);
    nuevas.forEach((z, i) => batch.update(doc(zonasCol, z.docId), { orden: i }));
    await batch.commit();
  }

  async function reordenarCategoria(idx, dir) {
    const t = idx + dir;
    if (t < 0 || t >= categorias.length) return;
    const nuevas = [...categorias];
    [nuevas[idx], nuevas[t]] = [nuevas[t], nuevas[idx]];
    setCategorias(nuevas);
    const batch = writeBatch(db);
    nuevas.forEach((c, i) => batch.update(doc(catsCol, c.docId), { orden: i }));
    await batch.commit();
  }

  async function crearZona() {
    if (!nombreZona.trim()) { setErrorZ("El nombre es requerido"); return; }
    if (zonas.some(z => normNombre(z.nombre) === normNombre(nombreZona))) {
      setErrorZ("Ya existe una zona con ese nombre"); return;
    }
    setGuardandoZ(true);
    try {
      await addDoc(zonasCol, { nombre: nombreZona.trim(), creadoEn: Date.now(), orden: zonas.length });
      setModalZona(false);
      setNombreZona("");
      setErrorZ("");
      await cargarZonas();
    } catch (e) {
      setErrorZ("Error: " + e.message);
    }
    setGuardandoZ(false);
  }

  async function editarZona() {
    if (!editNombreZona.trim()) return;
    if (zonas.some(z => z.docId !== modalEditZona.docId && normNombre(z.nombre) === normNombre(editNombreZona))) {
      setErrorZ("Ya existe una zona con ese nombre");
      setModalEditZona(null);
      return;
    }
    await updateDoc(doc(zonasCol, modalEditZona.docId), { nombre: editNombreZona.trim() });
    setModalEditZona(null);
    await cargarZonas();
  }

  // ── Club actions ──────────────────────────────────────────────────────────
  async function editarClub() {
    if (!editNombreClub.trim()) return;
    if (clubes.some(c => c.docId !== modalEditClub.docId && normNombre(c.nombre) === normNombre(editNombreClub))) {
      setErrorC("Ya existe un club con ese nombre");
      setModalEditClub(null);
      return;
    }
    setEditandoClub(true);
    try {
      const updates = { nombre: editNombreClub.trim() };
      if (editLogoFile) {
        const storageRef = ref(storage, `logos/${liga.docId}/${modalEditClub.docId}`);
        await uploadBytes(storageRef, editLogoFile);
        updates.logoUrl = await getDownloadURL(storageRef);
      }
      await updateDoc(doc(clubesCol, modalEditClub.docId), updates);
      setModalEditClub(null);
      setEditLogoFile(null); setEditLogoPreview(null);
      await cargarClubes();
    } finally {
      setEditandoClub(false);
    }
  }

  async function agregarClub() {
    if (!nuevoClub.trim()) return;
    if (clubes.some(c => normNombre(c.nombre) === normNombre(nuevoClub))) {
      setErrorC("Ya existe un club con ese nombre");
      return;
    }
    setSubiendoLogo(true);
    try {
      const newRef = doc(clubesCol);
      let logoUrl = null;
      if (logoFile) {
        const storageRef = ref(storage, `logos/${liga.docId}/${newRef.id}`);
        await uploadBytes(storageRef, logoFile);
        logoUrl = await getDownloadURL(storageRef);
      }
      await setDoc(newRef, { nombre: nuevoClub.trim(), ...(logoUrl ? { logoUrl } : {}), creadoEn: Date.now() });
    } catch (e) {
      setErrorC("Error al agregar club: " + e.message);
    } finally {
      setSubiendoLogo(false);
    }
    setNuevoClub(""); setLogoFile(null); setLogoPreview(null); setModalClub(false);
    await cargarClubes();
  }

  // ── Categoría actions ─────────────────────────────────────────────────────
  async function agregarCategoria() {
    if (!nuevaCat.trim()) return;
    if (categorias.some(c => normNombre(c.nombre) === normNombre(nuevaCat))) {
      setErrorCat("Ya existe una categoría con ese nombre");
      return;
    }
    await addDoc(catsCol, { nombre: nuevaCat.trim(), orden: categorias.length, creadaEn: Date.now() });
    setNuevaCat(""); setModalCat(false);
    await cargarCategorias();
  }

  async function editarCategoria() {
    if (!editNombreCat.trim()) return;
    if (categorias.some(c => c.docId !== modalEditCat.docId && normNombre(c.nombre) === normNombre(editNombreCat))) {
      setErrorCat("Ya existe una categoría con ese nombre");
      setModalEditCat(null);
      return;
    }
    await updateDoc(doc(catsCol, modalEditCat.docId), { nombre: editNombreCat.trim() });
    setModalEditCat(null);
    await cargarCategorias();
  }

  return (
    <div style={{ minHeight: "100vh", background: "#f0fdf4", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <HeaderAdmin
        titulo={competencia.nombre}
        subtitulo={String(temporada.anio) + " · " + liga.nombre}
        onBack={onBack}
      />

      <MenuPanel activo={tab} onElegir={setTab} tabs={[
        { id: "zonas", label: "Zonas", icono: "capas" }, { id: "clubes", label: "Clubes", icono: "escudo" }, { id: "categorias", label: "Categorías", icono: "lista" },
        ...(puedeJugadores ? [{ id: "jugadores", label: "Jugadores", icono: "personas" }, { id: "directivos", label: "Directivos", icono: "directivo" }] : []),
      ]}>

      <div className="admin-ancho" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>

        {/* ── ZONAS ── */}
        {tab === "zonas" && (
          <>
            {puedeArmar && <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button onClick={() => { setModalZona(true); setNombreZona(""); setErrorZ(""); }}
                style={{ background: "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "7px 13px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                + Zona
              </button>
            </div>}

            {errorZ && !cargandoZ && (
              <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 12, padding: "12px 16px", color: "#dc2626", fontSize: 13 }}>
                {errorZ}
              </div>
            )}
            {cargandoZ ? <Spinner /> : zonas.length === 0 && !errorZ ? (
              <EmptyState icono="capas" titulo="Sin zonas" descripcion="Creá la primera zona de esta competencia" />
            ) : (
              <>
                <SeccionLabel>Zonas</SeccionLabel>
                <div className="admin-grilla">
                {zonas.map((zona, idx) => (
                  <ZonaCard key={zona.docId} zona={zona} editable={puedeArmar} onSeleccionar={onSeleccionarZona} onEliminar={setPendingDelZona}
                    onEditar={z => { setModalEditZona(z); setEditNombreZona(z.nombre); }}
                    onSubir={idx > 0 ? () => reordenarZona(idx, -1) : null}
                    onBajar={idx < zonas.length - 1 ? () => reordenarZona(idx, 1) : null}
                  />
                ))}
                </div>
              </>
            )}
          </>
        )}

        {/* ── CLUBES ── */}
        {tab === "clubes" && (
          <>
            {puedeArmar && <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button onClick={() => { setModalClub(true); setErrorC(""); }}
                style={{ background: "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "7px 13px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                + Club
              </button>
            </div>}
            {errorC && <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "10px 14px", color: "#dc2626", fontSize: 13 }}>{errorC}</div>}
            {cargandoC ? <Spinner /> : clubes.length === 0 ? (
              <EmptyState icono="escudo" titulo="Sin clubes" descripcion="Agregá los clubes de esta competencia" />
            ) : <div className="admin-grilla">{clubes.map(club => (
              <Card key={club.docId}>
                <div style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                  <LogoClub club={club} size={40} />
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{club.nombre}</div>
                  {puedeArmar && <>
                  <button onClick={() => { setModalEditClub(club); setEditNombreClub(club.nombre); setEditLogoPreview(club.logoUrl || null); setEditLogoFile(null); setErrorC(""); }}
                    style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", fontSize: 15, padding: "4px 6px" }}><Ic n="lapiz" /></button>
                  <button onClick={() => setPendingDelClub(club)}
                    style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 16, padding: "4px 6px" }}><Ic n="basura" /></button>
                  </>}
                </div>
              </Card>
            ))}</div>}
          </>
        )}

        {/* ── JUGADORES ── */}
        {tab === "jugadores" && (
          <>
            <div onClick={onIrAJugadores} style={{ background: "#1a3a2a", borderRadius: 14, padding: "13px 16px", display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
              <div style={{ fontSize: 22, color: "#4ade80" }}><Ic n="personas" /></div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: "#4ade80" }}>Cargar y editar jugadores</div>
                <div style={{ fontSize: 12, color: "#bbf7d0", marginTop: 2 }}>Carga masiva con Excel, manual y duplicados</div>
              </div>
              <span style={{ fontSize: 18, color: "#4ade80" }}>›</span>
            </div>
            {errorJ && <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "10px 14px", color: "#dc2626", fontSize: 13 }}>{errorJ}</div>}
            {jugadores === null ? <Spinner /> : jugadores.length === 0 ? (
              <EmptyState icono="personas" titulo="Sin jugadores" descripcion="Todavía no hay jugadores cargados en esta competencia" />
            ) : <ResumenJugadores jugadores={jugadores} clubes={clubes} categorias={categorias} />}
          </>
        )}

        {/* ── DIRECTIVOS ── */}
        {tab === "directivos" && (cargandoC ? <Spinner /> : errorC
          ? <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "10px 14px", color: "#dc2626", fontSize: 13 }}>{errorC}</div>
          : <DirectivosTorneo ligaId={liga.docId} competenciaId={competencia.docId} clubes={clubes} />)}

        {/* ── CATEGORÍAS ── */}
        {tab === "categorias" && (
          <>
            {puedeArmar && <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button onClick={() => { setModalCat(true); setErrorCat(""); }}
                style={{ background: "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "7px 13px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                + Categoría
              </button>
            </div>}
            {errorCat && <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "10px 14px", color: "#dc2626", fontSize: 13 }}>{errorCat}</div>}
            {cargandoCat ? <Spinner /> : categorias.length === 0 ? (
              <EmptyState icono="planilla" titulo="Sin categorías" descripcion="Agregá las categorías de esta competencia" />
            ) : <div className="admin-grilla">{categorias.map((cat, idx) => (
              <Card key={cat.docId}>
                <div style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                  {puedeArmar && <Flechas
                    onSubir={idx > 0 ? () => reordenarCategoria(idx, -1) : null}
                    onBajar={idx < categorias.length - 1 ? () => reordenarCategoria(idx, 1) : null} />}
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{cat.nombre}</div>
                  {puedeArmar && <>
                  <button onClick={() => { setModalEditCat(cat); setEditNombreCat(cat.nombre); setErrorCat(""); }}
                    style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", fontSize: 15, padding: "4px 6px" }}><Ic n="lapiz" /></button>
                  <button onClick={() => setPendingDelCat(cat)}
                    style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 16, padding: "4px 6px" }}><Ic n="basura" /></button>
                  </>}
                </div>
              </Card>
            ))}</div>}
          </>
        )}
      </div>

      {/* Modales Zona */}
      {modalZona && (
        <Modal titulo="Nueva Zona" onClose={() => { setModalZona(false); setNombreZona(""); setErrorZ(""); }}>
          <Campo label="Nombre de la zona (ej: Zona A, Liga Infantil)">
            <InputAdmin placeholder="Zona A" value={nombreZona} onChange={e => setNombreZona(e.target.value)} autoFocus onKeyDown={e => e.key === "Enter" && crearZona()} />
          </Campo>
          {errorZ && <div style={{ color: "#dc2626", fontSize: 13 }}>{errorZ}</div>}
          <BtnPrimary onClick={crearZona} disabled={guardandoZ} fullWidth>{guardandoZ ? "Creando..." : "Crear Zona"}</BtnPrimary>
        </Modal>
      )}
      {pendingDelZona && (
        <BorrarModal
          datos={{ tipo: "zona", ligaId: liga.docId, temporadaId: temporada.docId, competenciaId: competencia.docId, id: pendingDelZona.docId }}
          nombre={pendingDelZona.nombre}
          onBorrado={() => { setPendingDelZona(null); cargarZonas(); }}
          onCancelar={() => setPendingDelZona(null)}
        />
      )}

      {/* Modal Club */}
      {modalClub && (
        <Modal titulo="Agregar Club" onClose={() => { setModalClub(false); setNuevoClub(""); setLogoFile(null); setLogoPreview(null); setErrorC(""); }}>
          <Campo label="Nombre del club">
            <InputAdmin placeholder="Club Atlético..." value={nuevoClub} onChange={e => { setNuevoClub(e.target.value); setErrorC(""); }} autoFocus onKeyDown={e => !logoFile && e.key === "Enter" && agregarClub()} />
          </Campo>
          <Campo label="Logo (opcional)">
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <label style={{ cursor: "pointer", flexShrink: 0 }}>
                {logoPreview ? (
                  <img src={logoPreview} alt="preview"
                    style={{ width: 60, height: 60, borderRadius: "50%", objectFit: "cover", border: "2px solid #4ade80", display: "block" }} />
                ) : (
                  <div style={{ width: 60, height: 60, borderRadius: "50%", background: "#f0fdf4", border: "2px dashed #86efac", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24 }}><Ic n="camara" /></div>
                )}
                <input type="file" accept="image/*" style={{ display: "none" }} onChange={e => {
                  const file = e.target.files[0];
                  if (!file) return;
                  setLogoFile(file);
                  setLogoPreview(URL.createObjectURL(file));
                }} />
              </label>
              <div style={{ flex: 1 }}>
                {logoFile ? (
                  <>
                    <div style={{ fontSize: 12, color: "#166534", fontWeight: 600 }}>✓ {logoFile.name}</div>
                    <button onClick={() => { setLogoFile(null); setLogoPreview(null); }}
                      style={{ marginTop: 4, background: "none", border: "none", color: "#dc2626", fontSize: 12, cursor: "pointer", padding: 0 }}>
                      Quitar imagen
                    </button>
                  </>
                ) : (
                  <span style={{ fontSize: 12, color: "#9ca3af" }}>Toca la imagen para elegir</span>
                )}
              </div>
            </div>
          </Campo>
          {errorC && <div style={{ color: "#dc2626", fontSize: 13 }}>{errorC}</div>}
          <BtnPrimary onClick={agregarClub} disabled={subiendoLogo} fullWidth>
            {subiendoLogo ? "Subiendo..." : "Agregar"}
          </BtnPrimary>
        </Modal>
      )}
      {pendingDelClub && (
        <BorrarModal
          datos={{ tipo: "club", ligaId: liga.docId, temporadaId: temporada.docId, competenciaId: competencia.docId, id: pendingDelClub.docId }}
          nombre={pendingDelClub.nombre}
          onBorrado={() => { setPendingDelClub(null); cargarClubes(); }}
          onCancelar={() => setPendingDelClub(null)}
        />
      )}

      {/* Modal Categoría */}
      {modalCat && (
        <Modal titulo="Agregar Categoría" onClose={() => { setModalCat(false); setNuevaCat(""); setErrorCat(""); }}>
          <Campo label="Nombre de la categoría">
            <InputAdmin placeholder="Sub 13, Primera División..." value={nuevaCat} onChange={e => { setNuevaCat(e.target.value); setErrorCat(""); }} autoFocus onKeyDown={e => e.key === "Enter" && agregarCategoria()} />
          </Campo>
          {errorCat && <div style={{ color: "#dc2626", fontSize: 13 }}>{errorCat}</div>}
          <BtnPrimary onClick={agregarCategoria} fullWidth>Agregar</BtnPrimary>
        </Modal>
      )}
      {pendingDelCat && (
        <BorrarModal
          datos={{ tipo: "categoria", ligaId: liga.docId, temporadaId: temporada.docId, competenciaId: competencia.docId, id: pendingDelCat.docId }}
          nombre={pendingDelCat.nombre}
          onBorrado={() => { setPendingDelCat(null); cargarCategorias(); }}
          onCancelar={() => setPendingDelCat(null)}
        />
      )}

      {/* Modal Editar Zona */}
      {modalEditZona && (
        <Modal titulo="Editar Zona" onClose={() => setModalEditZona(null)}>
          <Campo label="Nombre">
            <InputAdmin value={editNombreZona} onChange={e => setEditNombreZona(e.target.value)} autoFocus onKeyDown={e => e.key === "Enter" && editarZona()} />
          </Campo>
          <BtnPrimary onClick={editarZona} fullWidth>Guardar</BtnPrimary>
        </Modal>
      )}

      {/* Modal Editar Club */}
      {modalEditClub && (
        <Modal titulo="Editar Club" onClose={() => { setModalEditClub(null); setEditLogoFile(null); setEditLogoPreview(null); }}>
          <Campo label="Nombre">
            <InputAdmin value={editNombreClub} onChange={e => setEditNombreClub(e.target.value)} autoFocus onKeyDown={e => !editLogoFile && e.key === "Enter" && editarClub()} />
          </Campo>
          <Campo label="Logo">
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <label style={{ cursor: "pointer", flexShrink: 0 }}>
                {editLogoPreview
                  ? <img src={editLogoPreview} alt="preview" style={{ width: 60, height: 60, borderRadius: "50%", objectFit: "cover", border: "2px solid #4ade80", display: "block" }} />
                  : <div style={{ width: 60, height: 60, borderRadius: "50%", background: "#f0fdf4", border: "2px dashed #86efac", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24 }}><Ic n="camara" /></div>
                }
                <input type="file" accept="image/*" style={{ display: "none" }} onChange={e => {
                  const file = e.target.files[0]; if (!file) return;
                  setEditLogoFile(file); setEditLogoPreview(URL.createObjectURL(file));
                }} />
              </label>
              <div style={{ flex: 1 }}>
                {editLogoFile
                  ? <button onClick={() => { setEditLogoFile(null); setEditLogoPreview(modalEditClub.logoUrl || null); }}
                      style={{ background: "none", border: "none", color: "#dc2626", fontSize: 12, cursor: "pointer", padding: 0 }}>Quitar cambio</button>
                  : <span style={{ fontSize: 12, color: "#9ca3af" }}>Toca para cambiar logo</span>
                }
              </div>
            </div>
          </Campo>
          <BtnPrimary onClick={editarClub} disabled={editandoClub} fullWidth>
            {editandoClub ? "Guardando..." : "Guardar"}
          </BtnPrimary>
        </Modal>
      )}

      {/* Modal Editar Categoría */}
      {modalEditCat && (
        <Modal titulo="Editar Categoría" onClose={() => setModalEditCat(null)}>
          <Campo label="Nombre">
            <InputAdmin value={editNombreCat} onChange={e => setEditNombreCat(e.target.value)} autoFocus onKeyDown={e => e.key === "Enter" && editarCategoria()} />
          </Campo>
          <BtnPrimary onClick={editarCategoria} fullWidth>Guardar</BtnPrimary>
        </Modal>
      )}
      </MenuPanel>
    </div>
  );
}

function ZonaCard({ zona, editable, onSeleccionar, onEliminar, onEditar, onSubir, onBajar }) {
  const tipoLabel          = TIPO_LABEL[zona.tipo]                        || "";
  const participantesLabel = PARTICIPANTES_LABEL[zona.tipoParticipantes] || "";
  // En las copas por clubes, los clubes están en los grupos
  const nClubes = zona.tipo === "copa_club"
    ? new Set((zona.grupos || []).flatMap(g => g.clubes || [])).size
    : (zona.clubesParticipantes || []).length;
  const nCats   = (zona.categoriasParticipantes || []).length;
  const deQue   = zona.tipoParticipantes === "equipos" ? ["equipo", "equipos"] : ["club", "clubes"];
  // Sin elegidos en Participantes, la zona usa todos los de la competencia
  const cuenta  = [
    nClubes ? `${nClubes} ${nClubes === 1 ? deQue[0] : deQue[1]}` : `Todos los ${deQue[1]}`,
    ...(zona.tipoParticipantes === "equipos" ? [] : [nCats ? `${nCats} categoría${nCats === 1 ? "" : "s"}` : "todas las categorías"]),
  ].join(" · ");

  return (
    <div
      onClick={() => onSeleccionar(zona)}
      style={{ background: "#fff", borderRadius: 14, border: "1px solid #dcfce7", boxShadow: "0 1px 6px rgba(0,0,0,0.06)", overflow: "hidden", cursor: "pointer" }}
    >
      <div style={{ padding: "14px 16px", display: "flex", alignItems: "center", gap: 10 }}>
        {editable && <Flechas onSubir={onSubir} onBajar={onBajar} />}
        <div style={{ width: 42, height: 42, borderRadius: 12, background: "#f0fdf4", display: "flex", alignItems: "center", justifyContent: "center", color: "#1a3a2a", flexShrink: 0 }}><Icono nombre={/^(copa|elim)/.test(zona.tipo || "") ? "llaves" : "tabla"} tam={24} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{zona.nombre}</div>
          {(tipoLabel || participantesLabel) && <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>{[tipoLabel, participantesLabel].filter(Boolean).join(" · ")}</div>}
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 5, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, color: "#374151" }}>{cuenta}</span>
            <span style={{ fontSize: 10, fontWeight: 700, borderRadius: 20, padding: "2px 8px", background: zona.publicado ? "#dcfce7" : "#f3f4f6", color: zona.publicado ? "#166534" : "#6b7280" }}>
              {zona.publicado ? "Fixture publicado" : "Sin fixture publicado"}
            </span>
          </div>
        </div>
        {editable && <>
        <button onClick={e => { e.stopPropagation(); onEditar(zona); }} title="Cambiar nombre" aria-label="Cambiar nombre"
          style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", padding: 6, flexShrink: 0 }}><Icono nombre="lapiz" tam={18} /></button>
        <button onClick={e => { e.stopPropagation(); onEliminar(zona); }} title="Borrar zona" aria-label="Borrar zona"
          style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", padding: 6, flexShrink: 0 }}><Icono nombre="basura" tam={18} /></button>
        </>}
        <span style={{ fontSize: 18, color: "#9ca3af" }}>›</span>
      </div>
    </div>
  );
}

function Flechas({ onSubir, onBajar }) {
  const estilo = activo => ({ background: "none", border: "none", cursor: activo ? "pointer" : "default", color: activo ? "#6b7280" : "#d1fae5", fontSize: 13, padding: "1px 4px", lineHeight: 1 });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, flexShrink: 0 }}>
      <button onClick={e => { e.stopPropagation(); onSubir?.(); }} disabled={!onSubir} title="Subir" style={estilo(onSubir)}>▲</button>
      <button onClick={e => { e.stopPropagation(); onBajar?.(); }} disabled={!onBajar} title="Bajar" style={estilo(onBajar)}>▼</button>
    </div>
  );
}

// Cuántos jugadores hay por club y categoría (los de un club o categoría que ya no existe van aparte)
function ResumenJugadores({ jugadores, clubes, categorias }) {
  const cats = categorias.filter(c => jugadores.some(j => j.categoriaId === c.docId));
  const filas = clubes.map(cl => ({ club: cl, porCat: cats.map(c => jugadores.filter(j => j.clubId === cl.docId && j.categoriaId === c.docId).length) }))
    .filter(f => f.porCat.some(n => n > 0));
  const ubicados = filas.reduce((s, f) => s + f.porCat.reduce((a, b) => a + b, 0), 0);
  const sueltos = jugadores.length - ubicados;
  const celda = { padding: "7px 6px", textAlign: "center", fontSize: 12, borderTop: "1px solid #f0fdf4" };
  return (
    <>
      <SeccionLabel>{jugadores.length} jugador{jugadores.length === 1 ? "" : "es"} cargado{jugadores.length === 1 ? "" : "s"}</SeccionLabel>
      <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #dcfce7", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...celda, textAlign: "left", color: "#6b7280", fontWeight: 600, borderTop: "none" }}>Club</th>
              {cats.map(c => <th key={c.docId} style={{ ...celda, color: "#6b7280", fontWeight: 600, borderTop: "none", whiteSpace: "nowrap" }}>{c.nombre}</th>)}
              <th style={{ ...celda, color: "#111827", fontWeight: 700, borderTop: "none" }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(f => (
              <tr key={f.club.docId}>
                <td style={{ ...celda, textAlign: "left", fontWeight: 600, color: "#111827" }}>{f.club.nombre}</td>
                {f.porCat.map((n, i) => <td key={cats[i].docId} style={{ ...celda, color: n ? "#111827" : "#d1d5db" }}>{n || "–"}</td>)}
                <td style={{ ...celda, fontWeight: 700 }}>{f.porCat.reduce((a, b) => a + b, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sueltos > 0 && (
        <div style={{ fontSize: 12, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "9px 12px" }}>
          {sueltos} jugador{sueltos === 1 ? "" : "es"} con un club o categoría que ya no está en esta competencia. Revisalos en "Cargar y editar jugadores".
        </div>
      )}
    </>
  );
}

function iniciales(nombre) {
  return (nombre || "").split(" ").filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
}

function LogoClub({ club, size = 40 }) {
  if (club.logoUrl) {
    return (
      <img src={club.logoUrl} alt={club.nombre}
        style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: "1.5px solid #dcfce7" }} />
    );
  }
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: "#f0fdf4", border: "1.5px solid #dcfce7", display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.32, fontWeight: 700, color: "#1a3a2a", flexShrink: 0 }}>
      {iniciales(club.nombre)}
    </div>
  );
}
