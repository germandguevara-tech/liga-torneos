// Pestaña Sanciones de una zona: dos hojas.
//   Suspensiones: pendientes de sanción (rojas y amarillas acumuladas), activas y cumplidas.
//   Tarjetas: cuántas amarillas, rojas y azules tiene cada jugador, con filtros y Excel.
// El cálculo (fechas que no juega, pendientes, resumen) está en ../sanciones.js
import { useState, useEffect, useMemo } from "react";
import { collection, getDocs, addDoc, deleteDoc, doc, updateDoc, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { Card, Modal, ConfirmModal, BtnPrimary, Campo, InputAdmin, SelectAdmin, SeccionLabel, EmptyState, Spinner } from "../AdminUI";
import { useReglasZona } from "../reglasZona";
import { useAncho } from "./TablasZona";
import {
  partidosDeZona, tarjetasDe, calcularSuspension, textoFechas, pendientesDeSancion,
  resumenPorJugador, exportarTarjetasExcel,
} from "../sanciones";

const fechaCorta = iso => { if (!iso) return ""; const [, m, d] = iso.split("-"); return `${d}/${m}`; };
const normal = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const sel = { border: "1px solid #d1fae5", borderRadius: 8, padding: "6px 10px", fontSize: 12, background: "#f0fdf4", outline: "none", minWidth: 0 };
const chip = (bg, color) => ({ fontSize: 11, background: bg, color, padding: "2px 8px", borderRadius: 20, fontWeight: 600, whiteSpace: "nowrap" });
const btnChico = { background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#374151", whiteSpace: "nowrap" };
const ICONO = { amarilla: "🟨", roja: "🟥", azul: "🟦" };
const ahora = () => Date.now();   // hora de carga (se llama al guardar)

// Día de una fecha del club (para "Vuelve Fecha 7 (21/03)")
function diaDe(partidos, s, jornada) {
  const p = partidos.find(x => x.catId === s.categoriaId && x.jornada === jornada && (x.localId === s.clubId || x.visitanteId === s.clubId))
    || partidos.find(x => x.catId === s.categoriaId && x.jornada === jornada);
  return p?.fechaReprogramada || p?.fecha || "";
}

export function TabSanciones({ zonaRef, ligaId, clubes, categorias }) {
  const reglas = useReglasZona();
  const ancho = useAncho();
  const susCol = collection(zonaRef, "suspensiones");
  const [vista,        setVista]        = useState("susp");
  const [partidos,     setPartidos]     = useState([]);
  const [suspensiones, setSuspensiones] = useState([]);
  const [cargando,     setCargando]     = useState(true);
  const [modal,        setModal]        = useState(null);   // { inicial?, editar? }
  const [pendingDel,   setPendingDel]   = useState(null);
  const [filtroClub,   setFiltroClub]   = useState("");
  const [filtroCat,    setFiltroCat]    = useState("");
  const nombreCat = id => categorias.find(c => c.docId === id)?.nombre || "";

  async function cargar() {
    setCargando(true);
    try {
      const [ps, snap] = await Promise.all([partidosDeZona(zonaRef, categorias), getDocs(susCol)]);
      let items = snap.docs.map(d => ({ docId: d.id, ...d.data() }));
      // Con el fixture al día: se marcan cumplidas (o se vuelven a activar) y se corrige la fecha de vuelta
      const cambios = [];
      items = items.map(s => {
        if (s.descartada) return s;
        const est = calcularSuspension(ps, s);
        if (est.sinFixture) return { ...s, est };
        const c = {};
        if (!s.cumplida && est.cumplida) Object.assign(c, { cumplida: true, modoCumplida: "auto" });
        if (s.cumplida && s.modoCumplida === "auto" && !est.cumplida) Object.assign(c, { cumplida: false, modoCumplida: null });
        if (est.vuelve !== s.fechaVuelve) c.fechaVuelve = est.vuelve;
        if (Object.keys(c).length) cambios.push(updateDoc(doc(susCol, s.docId), c));
        return { ...s, ...c, est };
      });
      await Promise.all(cambios).catch(() => {});
      items.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
      setPartidos(ps);
      setSuspensiones(items);
    } finally {
      setCargando(false);
    }
  }
  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tarjetas = useMemo(() => tarjetasDe(partidos), [partidos]);
  const pendientes = useMemo(() => pendientesDeSancion(tarjetas, suspensiones, reglas), [tarjetas, suspensiones, reglas]);

  async function marcarCumplida(s, si) {
    const c = si ? { cumplida: true, modoCumplida: "manual" } : { cumplida: false, modoCumplida: null };
    await updateDoc(doc(susCol, s.docId), c);
    setSuspensiones(prev => prev.map(x => x.docId === s.docId ? { ...x, ...c } : x));
  }
  async function noSancionar(p) {
    if (!window.confirm(`¿No sancionar a ${p.nombre}? Sale de pendientes (se puede deshacer más abajo).`)) return;
    await addDoc(susCol, {
      descartada: true, cumplida: true, modoCumplida: "descartada",
      origen: { clave: p.clave, tipo: p.origenTipo },
      jugadorDocId: p.jugadorId || "", jugadorNombre: p.nombre,
      clubId: p.clubId, clubNombre: p.clubNombre, categoriaId: p.catId, categoriaNombre: nombreCat(p.catId),
      fechaSancion: p.jornada, cantidadFechas: 0, fechaVuelve: p.jornada, motivo: p.texto, creadoEn: ahora(),
    });
    cargar();
  }
  async function confirmarEliminar() {
    await deleteDoc(doc(susCol, pendingDel.docId));
    setSuspensiones(prev => prev.filter(s => s.docId !== pendingDel.docId));
    setPendingDel(null);
  }

  const filtrar = l => l.filter(s => (!filtroClub || s.clubId === filtroClub) && (!filtroCat || (s.categoriaId ?? s.catId) === filtroCat));
  const pendVis    = filtrar(pendientes.map(p => ({ ...p, categoriaId: p.catId })));
  const activos    = filtrar(suspensiones.filter(s => !s.cumplida && !s.descartada));
  const cumplidas  = filtrar(suspensiones.filter(s => s.cumplida && !s.descartada));
  const descartadas = filtrar(suspensiones.filter(s => s.descartada));

  const clubesOpc = [...clubes].sort((a, b) => (a.nombre || "").localeCompare(b.nombre || ""));
  const filtros = (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", flex: 1 }}>
      <select value={filtroClub} onChange={e => setFiltroClub(e.target.value)} style={{ ...sel, flex: 1, minWidth: 130 }}>
        <option value="">Todos los clubes</option>
        {clubesOpc.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
      </select>
      <select value={filtroCat} onChange={e => setFiltroCat(e.target.value)} style={{ ...sel, flex: 1, minWidth: 110 }}>
        <option value="">Todas las categorías</option>
        {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
      </select>
    </div>
  );
  const pestana = activo => ({ border: activo ? "1px solid #1a3a2a" : "1px solid #d1fae5", background: activo ? "#1a3a2a" : "#fff", color: activo ? "#4ade80" : "#374151", borderRadius: 20, padding: "6px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer" });

  return (
    <>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <button style={pestana(vista === "susp")} onClick={() => setVista("susp")}>Suspensiones{pendientes.length ? ` · ${pendientes.length} pendiente${pendientes.length === 1 ? "" : "s"}` : ""}</button>
        <button style={pestana(vista === "tarj")} onClick={() => setVista("tarj")}>Tarjetas</button>
        <span style={{ flex: 1 }} />
        {vista === "susp" && <button onClick={() => setModal({})} style={{ ...btnChico, background: "#1a3a2a", color: "#4ade80", border: "none", padding: "7px 14px" }}>+ Sanción</button>}
      </div>

      {cargando ? <Spinner /> : vista === "tarj" ? (
        <VistaTarjetas tarjetas={tarjetas} clubes={clubesOpc} categorias={categorias} nombreCat={nombreCat}
          pendientes={pendientes} reglas={reglas} ancho={ancho} onSancionar={p => setModal({ inicial: p })} />
      ) : (
        <>
          <Card><div style={{ padding: "10px 14px", display: "flex" }}>{filtros}</div></Card>

          {pendVis.length > 0 && (
            <>
              <SeccionLabel>Pendientes de sanción</SeccionLabel>
              <Card>
                {pendVis.map((p, i) => (
                  <div key={p.clave} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i ? "1px solid #fef3c7" : "none", background: "#fffbeb", flexWrap: ancho ? "nowrap" : "wrap" }}>
                    <span style={{ fontSize: 18 }}>{p.origenTipo === "roja" ? "🟥" : "🟨"}</span>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: "#111827" }}>{p.nombre}</div>
                      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1 }}>{p.clubNombre} · {nombreCat(p.catId)} — {p.texto}</div>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button onClick={() => setModal({ inicial: p })} style={{ ...btnChico, background: "#dc2626", color: "#fff", border: "none" }}>Sancionar</button>
                      <button onClick={() => noSancionar(p)} style={btnChico}>No sancionar</button>
                    </div>
                  </div>
                ))}
              </Card>
            </>
          )}

          <SeccionLabel>Activos</SeccionLabel>
          {activos.length === 0
            ? <EmptyState emoji="✅" titulo="Sin sancionados activos" descripcion="No hay jugadores con suspensiones pendientes" />
            : <ListaSuspensiones lista={activos} partidos={partidos} ancho={ancho}
                acciones={s => <>
                  <button onClick={() => setModal({ editar: s })} title="Editar" style={btnChico}>✏️</button>
                  <button onClick={() => marcarCumplida(s, true)} style={{ ...btnChico, background: "#dcfce7", border: "none", color: "#166534" }}>✓ Cumplida</button>
                  <button onClick={() => setPendingDel(s)} title="Borrar" style={{ ...btnChico, color: "#dc2626", borderColor: "#fecaca" }}>✕</button>
                </>} />}

          {cumplidas.length > 0 && (
            <>
              <SeccionLabel>Cumplidas</SeccionLabel>
              <ListaSuspensiones lista={cumplidas} partidos={partidos} ancho={ancho} apagada
                acciones={s => <>
                  <span style={chip(s.modoCumplida === "auto" ? "#e0f2fe" : "#f0fdf4", s.modoCumplida === "auto" ? "#0369a1" : "#166534")}>{s.modoCumplida === "auto" ? "Auto ✓" : "Manual ✓"}</span>
                  <button onClick={() => marcarCumplida(s, false)} title="Volver a activa" style={btnChico}>↩ Deshacer</button>
                  <button onClick={() => setPendingDel(s)} title="Borrar" style={{ ...btnChico, color: "#dc2626", borderColor: "#fecaca" }}>✕</button>
                </>} />
            </>
          )}

          {descartadas.length > 0 && (
            <>
              <SeccionLabel>No sancionadas</SeccionLabel>
              <Card>
                {descartadas.map((s, i) => (
                  <div key={s.docId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px", borderTop: i ? "1px solid #f0fdf4" : "none", opacity: 0.8 }}>
                    <span>{s.origen?.tipo === "roja" ? "🟥" : "🟨"}</span>
                    <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: "#374151" }}>
                      <b>{s.jugadorNombre}</b> · {s.clubNombre} · {s.categoriaNombre} <span style={{ color: "#9ca3af" }}>— {s.motivo}</span>
                    </div>
                    <button onClick={() => setPendingDel({ ...s, deshacer: true })} style={btnChico}>↩ Volver a pendientes</button>
                  </div>
                ))}
              </Card>
            </>
          )}
        </>
      )}

      {modal && (
        <ModalSancion zonaRef={zonaRef} ligaId={ligaId} clubes={clubes} categorias={categorias} partidos={partidos}
          inicial={modal.inicial} editar={modal.editar}
          onGuardar={() => { setModal(null); cargar(); }} onClose={() => setModal(null)} />
      )}
      {pendingDel && (
        <ConfirmModal
          mensaje={pendingDel.deshacer ? `${pendingDel.jugadorNombre} vuelve a pendientes de sanción.` : `Eliminás la sanción de "${pendingDel.jugadorNombre}".`}
          onConfirmar={confirmarEliminar} onCancelar={() => setPendingDel(null)} />
      )}
    </>
  );
}

// ── Lista de suspensiones: filas en la compu, tarjetas en el celular ─────────────
function ListaSuspensiones({ lista, partidos, ancho, acciones, apagada }) {
  const datos = s => {
    const est = s.est || {};
    const fechas = est.fechas || [];
    const dia = diaDe(partidos, s, s.fechaVuelve);
    const falta = (est.faltan || []).filter(f => f.postergado);
    return { fechas, dia, falta };
  };
  if (ancho) {
    const grid = "minmax(0,1.5fr) minmax(0,1fr) 90px 92px minmax(0,1.3fr) 118px auto";
    return (
      <Card style={apagada ? { opacity: 0.8 } : undefined}>
        <div style={{ display: "grid", gridTemplateColumns: grid, gap: 8, padding: "8px 14px", background: "#dcfce7", fontSize: 11, fontWeight: 700, color: "#166534" }}>
          <span>Jugador</span><span>Club</span><span>Categoría</span><span>Sancionado</span><span>No juega</span><span>Vuelve</span><span />
        </div>
        {lista.map(s => {
          const { fechas, dia, falta } = datos(s);
          return (
            <div key={s.docId} style={{ display: "grid", gridTemplateColumns: grid, gap: 8, padding: "9px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center", fontSize: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.jugadorNombre}</div>
                {s.motivo && <div style={{ fontSize: 11, color: "#9ca3af", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s.motivo}>{s.motivo}</div>}
              </div>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#374151" }}>{s.clubNombre}</span>
              <span style={{ color: "#6b7280" }}>{s.categoriaNombre}</span>
              <span style={{ color: "#6b7280" }}>Fecha {s.fechaSancion}</span>
              <div style={{ minWidth: 0 }}>
                <span style={{ color: "#991b1b", fontWeight: 600 }}>{plural(s.cantidadFechas, "fecha", "fechas")}</span>
                {fechas.length > 0 && <span style={{ color: "#6b7280" }}> ({fechas.join(", ")})</span>}
                {falta.length > 0 && !s.cumplida && <div style={{ fontSize: 10, color: "#b45309", fontWeight: 600 }}>Le falta la {textoFechas(falta.map(f => f.jornada))} (postergada)</div>}
              </div>
              <span style={chip("#dcfce7", "#166534")}>Fecha {s.fechaVuelve}{dia ? ` · ${fechaCorta(dia)}` : ""}</span>
              <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>{acciones(s)}</div>
            </div>
          );
        })}
      </Card>
    );
  }
  return lista.map(s => {
    const { fechas, dia, falta } = datos(s);
    return (
      <Card key={s.docId} style={apagada ? { opacity: 0.8 } : undefined}>
        <div style={{ padding: "12px 14px" }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{s.jugadorNombre}</div>
          <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>{s.clubNombre}{s.categoriaNombre ? ` · ${s.categoriaNombre}` : ""}</div>
          {s.motivo && <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 2 }}>{s.motivo}</div>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            <span style={chip("#fef3c7", "#92400e")}>Sancionado F{s.fechaSancion}</span>
            <span style={chip("#fee2e2", "#991b1b")}>{plural(s.cantidadFechas, "fecha", "fechas")}{fechas.length ? ` (${fechas.join(", ")})` : ""}</span>
            <span style={chip("#dcfce7", "#166534")}>Vuelve F{s.fechaVuelve}{dia ? ` · ${fechaCorta(dia)}` : ""}</span>
          </div>
          {falta.length > 0 && !s.cumplida && <div style={{ fontSize: 11, color: "#b45309", fontWeight: 600, marginTop: 6 }}>Le falta cumplir la {textoFechas(falta.map(f => f.jornada))} (postergada)</div>}
          <div style={{ display: "flex", gap: 6, marginTop: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>{acciones(s)}</div>
        </div>
      </Card>
    );
  });
}

// ── Cargar o editar una sanción ──────────────────────────────────────────────────
// inicial: un pendiente (roja o amarillas) con el jugador ya elegido. editar: una suspensión.
function ModalSancion({ zonaRef, ligaId, clubes, categorias, partidos, inicial, editar, onGuardar, onClose }) {
  const desde = editar
    ? { docId: editar.jugadorDocId, nombre: editar.jugadorNombre, clubId: editar.clubId, clubNombre: editar.clubNombre, catId: editar.categoriaId }
    : inicial ? { docId: inicial.jugadorId, nombre: inicial.nombre, clubId: inicial.clubId, clubNombre: inicial.clubNombre, catId: inicial.catId } : null;
  const [jugador,   setJugador]   = useState(desde);
  const [catId,     setCatId]     = useState(desde?.catId || categorias[0]?.docId || "");
  const [fechaSan,  setFechaSan]  = useState(String(editar?.fechaSancion ?? inicial?.jornada ?? 1));
  const [cant,      setCant]      = useState(String(editar?.cantidadFechas ?? inicial?.fechasSugeridas ?? 1));
  const [motivo,    setMotivo]    = useState(editar?.motivo ?? (inicial ? inicial.texto : ""));
  const [buscar,    setBuscar]    = useState("");
  const [jugadores, setJugadores] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error,     setError]     = useState("");
  const fijo = !!(editar || inicial);

  useEffect(() => {
    if (fijo) return;
    const compId = zonaRef.parent.parent.id;
    const ids = new Set(clubes.map(c => c.docId));
    getDocs(query(collection(db, "ligas", ligaId, "jugadores"), where("competenciaId", "==", compId)))
      .then(s => setJugadores(s.docs.map(d => ({ docId: d.id, ...d.data() })).filter(j => ids.has(j.clubId))))
      .catch(e => { setJugadores([]); setError("No se pudieron leer los jugadores: " + e.message); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const encontrados = useMemo(() => {
    const t = normal(buscar.trim());
    if (!jugadores || t.length < 2) return [];
    return jugadores.filter(j => normal(`${j.apellido} ${j.nombre} ${j.nombre} ${j.apellido}`).includes(t) || (j.dni || "").includes(t)).slice(0, 8);
  }, [buscar, jugadores]);

  const fs = Math.max(0, parseInt(fechaSan) || 0), cn = Math.max(1, parseInt(cant) || 1);
  const est = jugador ? calcularSuspension(partidos, { clubId: jugador.clubId, categoriaId: catId, fechaSancion: fs, cantidadFechas: cn }) : null;
  const diaVuelve = est && jugador ? diaDe(partidos, { clubId: jugador.clubId, categoriaId: catId }, est.vuelve) : "";
  const club = id => clubes.find(c => c.docId === id)?.nombre || "";

  async function guardar() {
    if (!jugador) return;
    setGuardando(true); setError("");
    try {
      const datos = {
        categoriaId: catId, categoriaNombre: categorias.find(c => c.docId === catId)?.nombre || "",
        fechaSancion: fs, cantidadFechas: cn, fechaVuelve: est.vuelve, motivo: motivo.trim(),
      };
      if (editar) {
        await updateDoc(doc(zonaRef, "suspensiones", editar.docId), datos);
      } else {
        await addDoc(collection(zonaRef, "suspensiones"), {
          ...datos,
          jugadorDocId: jugador.docId || "", jugadorDni: jugador.dni || "", jugadorNombre: jugador.nombre,
          clubId: jugador.clubId || "", clubNombre: jugador.clubNombre || club(jugador.clubId),
          cumplida: false, creadoEn: ahora(),
          ...(inicial ? { origen: { clave: inicial.clave, tipo: inicial.origenTipo } } : {}),
        });
      }
      onGuardar();
    } catch (e) {
      setError("No se pudo guardar: " + e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal titulo={editar ? "Editar sanción" : "Nueva sanción"} onClose={onClose}>
      {jugador ? (
        <div style={{ background: "#f0fdf4", borderRadius: 10, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{jugador.nombre}</div>
            <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>{jugador.clubNombre || club(jugador.clubId)}{jugador.dni ? ` · DNI ${jugador.dni}` : ""}</div>
          </div>
          {!fijo && <button onClick={() => setJugador(null)} style={btnChico}>Cambiar</button>}
        </div>
      ) : (
        <Campo label="Jugador (apellido, nombre o DNI)">
          <InputAdmin autoFocus placeholder="Escribí para buscar..." value={buscar} onChange={e => setBuscar(e.target.value)} />
          {jugadores === null ? <div style={{ fontSize: 12, color: "#9ca3af", marginTop: 6 }}>Cargando jugadores...</div> : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
              {encontrados.map(j => (
                <button key={j.docId} onClick={() => { setJugador({ docId: j.docId, nombre: `${j.apellido}, ${j.nombre}`, clubId: j.clubId, dni: j.dni || "" }); if (j.categoriaId) setCatId(j.categoriaId); }}
                  style={{ textAlign: "left", background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "7px 10px", cursor: "pointer", fontSize: 13 }}>
                  <b>{j.apellido}, {j.nombre}</b> <span style={{ fontSize: 11, color: "#6b7280" }}>· {club(j.clubId)}{j.categoriaId ? ` · ${categorias.find(c => c.docId === j.categoriaId)?.nombre || ""}` : ""}{j.dni ? ` · ${j.dni}` : ""}</span>
                </button>
              ))}
              {buscar.trim().length >= 2 && encontrados.length === 0 && <div style={{ fontSize: 12, color: "#9ca3af" }}>No hay jugadores de esta zona con ese nombre o DNI.</div>}
            </div>
          )}
        </Campo>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
        <Campo label="Categoría">
          <SelectAdmin value={catId} onChange={e => setCatId(e.target.value)} disabled={!!inicial}>
            {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
          </SelectAdmin>
        </Campo>
        <Campo label="Sancionado en la fecha">
          <InputAdmin type="number" min="1" value={fechaSan} onChange={e => setFechaSan(e.target.value)} />
        </Campo>
        <Campo label="Fechas de suspensión">
          <InputAdmin type="number" min="1" value={cant} onChange={e => setCant(e.target.value)} />
        </Campo>
      </div>
      <Campo label="Motivo (opcional)">
        <InputAdmin placeholder="Ej: agresión al árbitro" value={motivo} onChange={e => setMotivo(e.target.value)} />
      </Campo>

      {est && (
        <div style={{ background: "#f0fdf4", borderRadius: 8, padding: "8px 12px", fontSize: 12, color: "#166534", lineHeight: 1.5 }}>
          {est.fechas.length > 0 && <div>No juega: <b>{textoFechas(est.fechas)}</b>{!est.sinFixture && est.fechas[est.fechas.length - 1] - fs > est.fechas.length ? " (se saltea la fecha libre)" : ""}</div>}
          <div>Vuelve a jugar en la <b>Fecha {est.vuelve}</b>{diaVuelve ? ` (${fechaCorta(diaVuelve)})` : ""}</div>
          {!est.completa && !est.sinFixture && <div style={{ color: "#b45309" }}>El fixture no tiene tantas fechas: le quedan para lo que se juegue después.</div>}
        </div>
      )}
      {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
      <BtnPrimary onClick={guardar} disabled={!jugador || guardando} fullWidth>{guardando ? "Guardando..." : editar ? "Guardar cambios" : "Guardar sanción"}</BtnPrimary>
    </Modal>
  );
}

// ── Hoja Tarjetas ────────────────────────────────────────────────────────────────
function VistaTarjetas({ tarjetas, clubes, categorias, nombreCat, pendientes, reglas, ancho, onSancionar }) {
  const maxJ = Math.max(1, ...tarjetas.map(t => t.jornada || 0));
  const [club, setClub]   = useState("");
  const [cat, setCat]     = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [detalle, setDetalle] = useState(null);
  const d = parseInt(desde) || 1, h = parseInt(hasta) || maxJ;
  const filtradas = tarjetas.filter(t => (!club || t.clubId === club) && (!cat || t.catId === cat) && (t.jornada ?? 0) >= d && (t.jornada ?? 0) <= h);
  const filas = resumenPorJugador(filtradas);
  const conAzul = reglas.usaTarjetaAzul || tarjetas.some(t => t.tipo === "azul");
  const pendAm = new Map(pendientes.filter(p => p.origenTipo === "amarillas").map(p => [p.catId + "|" + p.claveJugador, p]));
  const cols = ancho ? `minmax(0,1.6fr) minmax(0,1.1fr) 100px 46px 46px ${conAzul ? "46px " : ""}auto` : `minmax(0,1fr) 34px 34px ${conAzul ? "34px" : ""}`;

  function exportar() {
    const partes = ["Tarjetas", club ? clubes.find(c => c.docId === club)?.nombre : "Todos los clubes", cat ? nombreCat(cat) : "Todas las categorías", `Fechas ${d} a ${h}`];
    exportarTarjetasExcel({ filas, nombreCat, conAzul, titulo: partes.join(" - ") });
  }

  return (
    <>
      <Card>
        <div style={{ padding: "10px 14px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select value={club} onChange={e => setClub(e.target.value)} style={{ ...sel, flex: 1, minWidth: 130 }}>
            <option value="">Todos los clubes</option>
            {clubes.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
          </select>
          <select value={cat} onChange={e => setCat(e.target.value)} style={{ ...sel, flex: 1, minWidth: 110 }}>
            <option value="">Todas las categorías</option>
            {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
          </select>
          <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, color: "#6b7280" }}>
            Fechas <input type="number" min="1" placeholder="1" value={desde} onChange={e => setDesde(e.target.value)} style={{ ...sel, width: 54 }} />
            a <input type="number" min="1" placeholder={String(maxJ)} value={hasta} onChange={e => setHasta(e.target.value)} style={{ ...sel, width: 54 }} />
          </span>
          <button onClick={exportar} disabled={filas.length === 0} style={{ ...btnChico, opacity: filas.length ? 1 : 0.5 }}>📥 Exportar a Excel</button>
        </div>
      </Card>

      {filas.length === 0 ? <EmptyState emoji="🟨" titulo="Sin tarjetas" descripcion="No hay tarjetas cargadas con estos filtros" /> : (
        <Card>
          <div style={{ display: "grid", gridTemplateColumns: cols, gap: 6, padding: "8px 14px", background: "#dcfce7", fontSize: 11, fontWeight: 700, color: "#166534", alignItems: "center" }}>
            <span>Jugador</span>
            {ancho && <><span>Club</span><span>Categoría</span></>}
            <span style={{ textAlign: "center" }} title="Amarillas">🟨</span>
            <span style={{ textAlign: "center" }} title="Rojas">🟥</span>
            {conAzul && <span style={{ textAlign: "center" }} title="Azules">🟦</span>}
            {ancho && <span />}
          </div>
          {filas.map(f => {
            const p = pendAm.get(f.clave);
            return (
              <div key={f.clave} onClick={() => setDetalle(f)} className="fila-tabla" title="Ver en qué fecha vio cada tarjeta"
                style={{ display: "grid", gridTemplateColumns: cols, gap: 6, padding: "8px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center", fontSize: 12, cursor: "pointer", background: p ? "#fffbeb" : "#fff" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.nombre}</div>
                  {!ancho && <div style={{ fontSize: 11, color: "#6b7280" }}>{f.clubNombre} · {nombreCat(f.catId)}</div>}
                  {!ancho && p && <button onClick={e => { e.stopPropagation(); onSancionar(p); }} style={{ ...btnChico, marginTop: 4, background: "#dc2626", color: "#fff", border: "none" }}>Llegó al límite · Sancionar</button>}
                </div>
                {ancho && <><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#374151" }}>{f.clubNombre}</span><span style={{ color: "#6b7280" }}>{nombreCat(f.catId)}</span></>}
                <span style={{ textAlign: "center", fontWeight: 700 }}>{f.amarilla || "–"}</span>
                <span style={{ textAlign: "center", fontWeight: 700, color: f.roja ? "#dc2626" : undefined }}>{f.roja || "–"}</span>
                {conAzul && <span style={{ textAlign: "center", fontWeight: 700 }}>{f.azul || "–"}</span>}
                {ancho && <span style={{ textAlign: "right" }}>{p && <button onClick={e => { e.stopPropagation(); onSancionar(p); }} style={{ ...btnChico, background: "#dc2626", color: "#fff", border: "none" }}>Llegó al límite · Sancionar</button>}</span>}
              </div>
            );
          })}
        </Card>
      )}
      {reglas.usaAcumAmarillas && <div style={{ fontSize: 11, color: "#9ca3af" }}>Regla de la zona: cada {reglas.amarillasCada} amarillas, {plural(reglas.amarillasFechas, "fecha", "fechas")} de suspensión.</div>}

      {detalle && (
        <Modal titulo={detalle.nombre} onClose={() => setDetalle(null)}>
          <div style={{ fontSize: 12, color: "#6b7280" }}>{detalle.clubNombre} · {nombreCat(detalle.catId)}</div>
          <div>
            {detalle.tarjetas.map((t, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: i ? "1px solid #f0fdf4" : "none", fontSize: 13 }}>
                <span>{ICONO[t.tipo]}</span>
                <span style={{ width: 70, color: "#6b7280", fontSize: 12 }}>Fecha {t.jornada}{t.fecha ? <span style={{ display: "block", fontSize: 10 }}>{fechaCorta(t.fecha)}</span> : null}</span>
                <span style={{ flex: 1 }}>vs <b style={{ fontWeight: 600 }}>{t.rivalNombre}</b></span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
