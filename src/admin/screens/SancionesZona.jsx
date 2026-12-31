// Pestaña Sanciones de una zona: tres hojas.
//   Libro: todas las sanciones, para el control de la liga (LibroSanciones.jsx).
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
  resumenPorJugador, exportarTarjetasExcel, nombreFecha, esJornadaPO,
  datosDeOtrasZonas, personasDe, claveAcumulada, sancionesSinTerminar,
  CLASES, CARGOS, claseDe, cargoDe, esDeTodoElClub,
} from "../sanciones";
import { leerNotas, guardarNota, borrarNota } from "../notasSanciones";
import { leerPrivados, conPrivado } from "../jugadoresPrivado";
import { leerDirectivos, norm as normDir } from "../directivos";
import LibroSanciones from "./LibroSanciones";
import { Ic } from "../../Icono";

const fechaCorta = iso => { if (!iso) return ""; const [, m, d] = iso.split("-"); return `${d}/${m}`; };
const normal = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const sel = { border: "1px solid #d1fae5", borderRadius: 8, padding: "6px 10px", fontSize: 12, background: "#f0fdf4", outline: "none", minWidth: 0 };
const chip = (bg, color) => ({ fontSize: 11, background: bg, color, padding: "2px 8px", borderRadius: 20, fontWeight: 600, whiteSpace: "nowrap" });
const btnChico = { background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#374151", whiteSpace: "nowrap" };
const ahora = () => Date.now();   // hora de carga (se llama al guardar)

// Día de una fecha del club (para "Vuelve Fecha 7 (21/03)")
function diaDe(partidos, s, jornada) {
  const mia = x => x.jornada === jornada && (esDeTodoElClub(s) || x.catId === s.categoriaId);
  const p = partidos.find(x => mia(x) && (x.localId === s.clubId || x.visitanteId === s.clubId)) || partidos.find(mia);
  if (esDeTodoElClub(s)) return p?.fecha || "";   // una categoría reprogramada no cambia el día de la fecha
  return p?.fechaReprogramada || p?.fecha || "";
}

// "F7" en el celular, o la ronda del play off
const corto = (partidos, s, j) => esJornadaPO(j) ? nombreFecha(partidos, s, j) : `F${j}`;
const nombresDe = (partidos, s) => j => nombreFecha(partidos, s, j);

export function TabSanciones({ zonaRef, ligaId, clubes, categorias, tipoPlayoff }) {
  const reglas = useReglasZona();
  const ancho = useAncho();
  const susCol = collection(zonaRef, "suspensiones");
  const [vista,        setVista]        = useState("susp");
  const [partidos,     setPartidos]     = useState([]);
  const [suspensiones, setSuspensiones] = useState([]);
  const [otras,        setOtras]        = useState([]);        // otros torneos que suman amarillas
  const [personas,     setPersonas]     = useState(new Map());
  const [pasando,      setPasando]      = useState("");
  const [cargando,     setCargando]     = useState(true);
  const [modal,        setModal]        = useState(null);   // { inicial?, editar? }
  const [pendingDel,   setPendingDel]   = useState(null);
  const [filtroClub,   setFiltroClub]   = useState("");
  const [filtroCat,    setFiltroCat]    = useState("");
  const [filtroClase,  setFiltroClase]  = useState("");
  const [notas,        setNotas]        = useState(null);     // observaciones internas (null: no se pudieron leer)
  const competenciaId = zonaRef.parent.parent.id;
  const nombreCat = id => categorias.find(c => c.docId === id)?.nombre || "";

  async function cargar() {
    setCargando(true);
    try {
      const [ps, snap, nts] = await Promise.all([partidosDeZona(zonaRef, categorias, tipoPlayoff), getDocs(susCol), leerNotas(ligaId, competenciaId)]);
      setNotas(nts);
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
        const texto = est.completa && !est.modo ? nombreFecha(ps, s, est.vuelve) : "";
        if (texto !== (s.fechaVuelveTexto || "")) c.fechaVuelveTexto = texto;
        if (Object.keys(c).length) cambios.push(updateDoc(doc(susCol, s.docId), c));
        return { ...s, ...c, est };
      });
      await Promise.all(cambios).catch(() => {});
      items.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
      // Otros torneos elegidos en Reglas
      const oz = reglas.amarillasZonas?.length ? await datosDeOtrasZonas(ligaId, reglas.amarillasZonas) : [];
      const ids = oz.length ? [...ps, ...oz.flatMap(z => z.partidos)].flatMap(p => (p.tarjetas || []).map(t => t.jugadorId))
        .concat(oz.flatMap(z => z.suspensiones.map(s => s.jugadorDocId))) : [];
      setPersonas(oz.length ? await personasDe(ligaId, ids) : new Map());
      setOtras(oz);
      setPartidos(ps);
      setSuspensiones(items);
    } finally {
      setCargando(false);
    }
  }
  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tarjetas = useMemo(() => {
    const ts = tarjetasDe(partidos);
    return otras.length ? ts.map(t => ({ ...t, claveAcum: claveAcumulada(t, personas.get(t.jugadorId), nombreCat(t.catId)) })) : ts;
  }, [partidos, otras, personas]); // eslint-disable-line react-hooks/exhaustive-deps
  const externas = useMemo(() => otras.flatMap(z => tarjetasDe(z.partidos).map(t => ({
    ...t, zonaNombre: z.nombre,
    claveAcum: claveAcumulada(t, personas.get(t.jugadorId), z.categorias.find(c => c.docId === t.catId)?.nombre || ""),
  }))), [otras, personas]);
  const pendientes = useMemo(() => pendientesDeSancion(tarjetas, suspensiones, reglas, reglas.usaAcumAmarillas ? externas : []), [tarjetas, suspensiones, reglas, externas]);
  const arrastres = useMemo(() => sancionesSinTerminar(otras, suspensiones), [otras, suspensiones]);
  const amOtras = useMemo(() => {
    const m = new Map();
    externas.filter(t => t.tipo === "amarilla").forEach(t => m.set(t.claveAcum, (m.get(t.claveAcum) || 0) + 1));
    return m;
  }, [externas]);

  // Pasa a este torneo las fechas que le quedaron sin cumplir en otro
  async function pasarAca(s) {
    setPasando(s.clave);
    try {
      const club = clubes.find(c => c.docId === s.clubId) || clubes.find(c => normal(c.nombre) === normal(s.clubNombre));
      const cat = categorias.find(c => normal(c.nombre) === normal(s.categoriaNombre)) || categorias.find(c => c.docId === s.categoriaId);
      const propio = !esDeTodoElClub(s);
      const persona = !propio ? "" : s.jugadorPersona || personas.get(s.jugadorDocId) || "";
      let jugadorDocId = "";
      if (persona) {
        const q = await getDocs(query(collection(db, "ligas", ligaId, "jugadores"), where("personaId", "==", persona), where("competenciaId", "==", zonaRef.parent.parent.id))).catch(() => null);
        // Si juega en más de una categoría, la ficha de la categoría de la sanción
        jugadorDocId = (q?.docs.find(d => d.data().categoriaId === cat?.docId) || q?.docs[0])?.id || "";
      }
      await addDoc(susCol, {
        jugadorDocId, jugadorPersona: persona, jugadorNombre: s.jugadorNombre,
        clubId: club?.docId || "", clubNombre: club?.nombre || s.clubNombre,
        categoriaId: propio ? cat?.docId || "" : "", categoriaNombre: propio ? cat?.nombre || s.categoriaNombre : "",
        ...(propio ? {} : { clase: claseDe(s), cargo: s.cargo || "" }),
        fechaSancion: 0, cantidadFechas: s.faltan, fechaVuelve: s.faltan + 1,
        motivo: `Viene de ${s.zona.nombre}${s.motivo ? `: ${s.motivo}` : ""}`,
        cumplida: false, creadoEn: ahora(), origen: { clave: s.clave, tipo: "arrastre" },
      });
      await updateDoc(doc(s.zona.zonaRef, "suspensiones", s.docId), { cumplida: true, modoCumplida: "pasada", pasadaA: zonaRef.path });
      await cargar();
    } catch (e) {
      window.alert("No se pudo pasar la sanción: " + e.message);
    }
    setPasando("");
  }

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
    if (notas?.has(pendingDel.docId)) await borrarNota(pendingDel.docId).catch(() => {});
    setSuspensiones(prev => prev.filter(s => s.docId !== pendingDel.docId));
    setPendingDel(null);
  }

  const filtrar = l => l.filter(s => (!filtroClub || s.clubId === filtroClub) && (!filtroClase || claseDe(s) === filtroClase)
    && (!filtroCat || esDeTodoElClub(s) || (s.categoriaId ?? s.catId) === filtroCat));
  const pendVis    = filtrar(pendientes.map(p => ({ ...p, categoriaId: p.catId })));
  const activos    = filtrar(suspensiones.filter(s => !s.cumplida && !s.descartada && s.modo !== "anotada"));
  const anotadas   = filtrar(suspensiones.filter(s => !s.cumplida && !s.descartada && s.modo === "anotada"));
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
      <select aria-label="Tipo" value={filtroClase} onChange={e => setFiltroClase(e.target.value)} style={{ ...sel, flex: 1, minWidth: 110 }}>
        <option value="">Todos los tipos</option>
        {Object.entries(CLASES).map(([id, k]) => <option key={id} value={id}>{k.plural}</option>)}
      </select>
    </div>
  );
  const pestana = activo => ({ border: activo ? "1px solid #1a3a2a" : "1px solid #d1fae5", background: activo ? "#1a3a2a" : "#fff", color: activo ? "#4ade80" : "#374151", borderRadius: 20, padding: "6px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer" });

  return (
    <>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <button style={pestana(vista === "susp")} onClick={() => setVista("susp")}>Suspensiones{pendientes.length ? ` · ${pendientes.length} pendiente${pendientes.length === 1 ? "" : "s"}` : ""}</button>
        <button style={pestana(vista === "tarj")} onClick={() => setVista("tarj")}>Tarjetas</button>
        <button style={pestana(vista === "libro")} onClick={() => setVista("libro")}>Libro</button>
        <span style={{ flex: 1 }} />
        {vista !== "tarj" && <button onClick={() => setModal({})} style={{ ...btnChico, background: "#1a3a2a", color: "#4ade80", border: "none", padding: "7px 14px" }}>+ Sanción</button>}
      </div>

      {cargando ? <Spinner /> : vista === "libro" ? (
        <LibroSanciones zonaRef={zonaRef} ligaId={ligaId} suspensiones={suspensiones} partidos={partidos} notas={notas} ancho={ancho} />
      ) : vista === "tarj" ? (
        <VistaTarjetas tarjetas={tarjetas} clubes={clubesOpc} categorias={categorias} nombreCat={nombreCat}
          pendientes={pendientes} reglas={reglas} ancho={ancho} onSancionar={p => setModal({ inicial: p })}
          amOtras={amOtras} otrasNombres={otras.map(z => z.nombre)} />
      ) : (
        <>
          <Card><div style={{ padding: "10px 14px", display: "flex" }}>{filtros}</div></Card>

          {pendVis.length > 0 && (
            <>
              <SeccionLabel>Pendientes de sanción</SeccionLabel>
              <Card>
                {pendVis.map((p, i) => (
                  <div key={p.clave} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i ? "1px solid #fef3c7" : "none", background: "#fffbeb", flexWrap: ancho ? "nowrap" : "wrap" }}>
                    <span style={{ fontSize: 18 }}><Ic n={p.origenTipo === "roja" ? "roja" : "amarilla"} /></span>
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

          {arrastres.length > 0 && (
            <>
              <SeccionLabel>Vienen de otros torneos</SeccionLabel>
              <Card>
                {arrastres.map((s, i) => (
                  <div key={s.clave} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i ? "1px solid #fee2e2" : "none", background: "#fef2f2", flexWrap: ancho ? "nowrap" : "wrap" }}>
                    <span style={{ fontSize: 18 }}><Ic n="siguiente" /></span>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: "#111827" }}>{s.jugadorNombre}</div>
                      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1 }}>
                        {s.clubNombre} · {esDeTodoElClub(s) ? cargoDe(s) : s.categoriaNombre} — le {s.faltan === 1 ? "falta 1 fecha" : `faltan ${s.faltan} fechas`} de {s.zona.nombre}{s.motivo ? ` (${s.motivo})` : ""}
                      </div>
                    </div>
                    <button onClick={() => pasarAca(s)} disabled={!!pasando} style={{ ...btnChico, background: "#dc2626", color: "#fff", border: "none" }}>
                      {pasando === s.clave ? "Pasando..." : "Pasar a este torneo"}
                    </button>
                  </div>
                ))}
              </Card>
            </>
          )}

          <SeccionLabel>Activos</SeccionLabel>
          {activos.length === 0
            ? <EmptyState icono="listo" titulo="Sin sancionados activos" descripcion="No hay suspensiones pendientes" />
            : <ListaSuspensiones lista={activos} partidos={partidos} ancho={ancho} notas={notas}
                acciones={s => <>
                  <button onClick={() => setModal({ editar: s })} title="Editar" style={btnChico}><Ic n="lapiz" /></button>
                  <button onClick={() => marcarCumplida(s, true)} style={{ ...btnChico, background: "#dcfce7", border: "none", color: "#166534" }}>✓ Cumplida</button>
                  <button onClick={() => setPendingDel(s)} title="Borrar" style={{ ...btnChico, color: "#dc2626", borderColor: "#fecaca" }}>✕</button>
                </>} />}

          {anotadas.length > 0 && (
            <>
              <SeccionLabel>Anotadas (sin suspensión)</SeccionLabel>
              <ListaSuspensiones lista={anotadas} partidos={partidos} ancho={ancho} notas={notas}
                acciones={s => <>
                  <button onClick={() => setModal({ editar: s })} title="Editar" style={btnChico}><Ic n="lapiz" /></button>
                  <button onClick={() => marcarCumplida(s, true)} title="Pasa a Cumplidas" style={{ ...btnChico, background: "#dcfce7", border: "none", color: "#166534" }}>✓ Cerrar</button>
                  <button onClick={() => setPendingDel(s)} title="Borrar" style={{ ...btnChico, color: "#dc2626", borderColor: "#fecaca" }}>✕</button>
                </>} />
            </>
          )}

          {cumplidas.length > 0 && (
            <>
              <SeccionLabel>Cumplidas</SeccionLabel>
              <ListaSuspensiones lista={cumplidas} partidos={partidos} ancho={ancho} notas={notas} apagada
                acciones={s => <>
                  <span style={chip(s.modoCumplida === "auto" ? "#e0f2fe" : "#f0fdf4", s.modoCumplida === "auto" ? "#0369a1" : "#166534")}>{s.modoCumplida === "auto" ? "Auto ✓" : s.modoCumplida === "pasada" ? "Pasó a otro torneo" : "Manual ✓"}</span>
                  <button onClick={() => marcarCumplida(s, false)} title="Volver a activa" style={btnChico}><Ic n="volver" /> Deshacer</button>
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
                    <span><Ic n={s.origen?.tipo === "roja" ? "roja" : "amarilla"} /></span>
                    <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: "#374151" }}>
                      <b>{s.jugadorNombre}</b> · {s.clubNombre} · {s.categoriaNombre} <span style={{ color: "#9ca3af" }}>— {s.motivo}</span>
                    </div>
                    <button onClick={() => setPendingDel({ ...s, deshacer: true })} style={btnChico}><Ic n="volver" /> Volver a pendientes</button>
                  </div>
                ))}
              </Card>
            </>
          )}
        </>
      )}

      {modal && (
        <ModalSancion zonaRef={zonaRef} ligaId={ligaId} clubes={clubes} categorias={categorias} partidos={partidos}
          inicial={modal.inicial} editar={modal.editar} notas={notas} nota={modal.editar && notas?.get(modal.editar.docId)}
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
function ListaSuspensiones({ lista, partidos, ancho, notas, acciones, apagada }) {
  const debajo = s => {
    const obs = notas?.get(s.docId)?.observaciones;
    return <>
      {claseDe(s) === "directivo" && <div style={{ fontSize: 11, color: "#6b7280" }}>{cargoDe(s)}</div>}
      {s.motivo && <div style={{ fontSize: 11, color: "#9ca3af", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: ancho ? "nowrap" : "normal" }} title={s.motivo}>{s.motivo}</div>}
      {obs && <div style={{ fontSize: 11, color: "#92400e", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: ancho ? "nowrap" : "normal" }} title={"Interno: " + obs}><Ic n="candado" /> {obs}</div>}
    </>;
  };
  const nombre = s => <>{esDeTodoElClub(s) && <><Ic n={CLASES[claseDe(s)].icono} /> </>}{s.jugadorNombre}</>;
  const dondeFue = s => s.enCategoriaNombre ? ` · ${s.enCategoriaNombre}` : "";
  const deModo = s => s.modo === "dia" ? `Hasta el ${fechaCorta(s.hastaDia)}/${(s.hastaDia || "").slice(2, 4)}` : s.modo === "anotada" ? "Sin suspensión" : "";
  const datos = s => {
    const est = s.est || {};
    const fechas = est.fechas || [];
    const dia = diaDe(partidos, s, s.fechaVuelve);
    const falta = (est.faltan || []).filter(f => f.postergado);
    const nom = nombresDe(partidos, s);
    const conPO = fechas.some(esJornadaPO);
    const textoNoJuega = conPO ? textoFechas(fechas, nom) : fechas.join(", ");
    const sinMas = est.completa === false && !est.sinFixture ? s.cantidadFechas - fechas.length : 0;
    const vuelve = sinMas > 0 ? "Sin partido todavía" : nombreFecha(partidos, s, s.fechaVuelve);
    return { fechas, dia, falta, nom, textoNoJuega, sinMas, vuelve };
  };
  if (ancho) {
    const grid = `minmax(0,1.5fr) minmax(0,1fr) 86px 92px minmax(0,1.3fr) 118px ${apagada ? 236 : 166}px`;
    return (
      <Card style={apagada ? { opacity: 0.8 } : undefined}>
        <div style={{ display: "grid", gridTemplateColumns: grid, gap: 8, padding: "8px 14px", background: "#dcfce7", fontSize: 11, fontWeight: 700, color: "#166534" }}>
          <span>{lista.some(esDeTodoElClub) ? "Sancionado" : "Jugador"}</span><span>Club</span><span>Categoría</span><span>{lista.some(esDeTodoElClub) ? "Cuándo" : "Sancionado"}</span><span>{lista.some(esDeTodoElClub) ? "Sanción" : "No juega"}</span><span>Vuelve</span><span />
        </div>
        {lista.map(s => {
          const { fechas, dia, falta, nom, textoNoJuega, sinMas, vuelve } = datos(s);
          return (
            <div key={s.docId} style={{ display: "grid", gridTemplateColumns: grid, gap: 8, padding: "9px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center", fontSize: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nombre(s)}</div>
                {debajo(s)}
              </div>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#374151" }}>{s.clubNombre}</span>
              <span style={{ color: "#6b7280" }}>{esDeTodoElClub(s) ? "Todo el club" : s.categoriaNombre}</span>
              <span style={{ color: "#6b7280" }}>{s.origen?.tipo === "arrastre" ? "Otro torneo" : nombreFecha(partidos, s, s.fechaSancion)}{dondeFue(s)}</span>
              <div style={{ minWidth: 0 }}>
                <span style={{ color: "#991b1b", fontWeight: 600 }}>{deModo(s) || plural(s.cantidadFechas, "fecha", "fechas")}</span>
                {fechas.length > 0 && <span style={{ color: "#6b7280" }}> ({textoNoJuega})</span>}
                {falta.length > 0 && !s.cumplida && <div style={{ fontSize: 10, color: "#b45309", fontWeight: 600 }}>Le falta la {textoFechas(falta.map(f => f.jornada), nom)} (postergada)</div>}
                {sinMas > 0 && !s.cumplida && <div style={{ fontSize: 10, color: "#b45309", fontWeight: 600 }}>Le {sinMas === 1 ? "falta 1 fecha" : `faltan ${sinMas} fechas`}: su club no tiene más partidos cargados</div>}
              </div>
              {s.modo ? <span /> : <span style={chip("#dcfce7", "#166534")}>{vuelve}{dia && !sinMas ? ` · ${fechaCorta(dia)}` : ""}</span>}
              <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>{acciones(s)}</div>
            </div>
          );
        })}
      </Card>
    );
  }
  return lista.map(s => {
    const { fechas, dia, falta, nom, textoNoJuega, sinMas, vuelve } = datos(s);
    return (
      <Card key={s.docId} style={apagada ? { opacity: 0.8 } : undefined}>
        <div style={{ padding: "12px 14px" }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{nombre(s)}</div>
          <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>{s.clubNombre}{esDeTodoElClub(s) ? " · Todo el club" : s.categoriaNombre ? ` · ${s.categoriaNombre}` : ""}</div>
          {debajo(s)}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            <span style={chip("#fef3c7", "#92400e")}>Sancionado {s.origen?.tipo === "arrastre" ? "en otro torneo" : corto(partidos, s, s.fechaSancion)}{dondeFue(s)}</span>
            <span style={chip("#fee2e2", "#991b1b")}>{deModo(s) || plural(s.cantidadFechas, "fecha", "fechas")}{fechas.length ? ` (${textoNoJuega})` : ""}</span>
            {!s.modo && <span style={chip("#dcfce7", "#166534")}>Vuelve {sinMas ? "– sin partido todavía" : esJornadaPO(s.fechaVuelve) ? `en ${vuelve}` : `F${s.fechaVuelve}`}{dia && !sinMas ? ` · ${fechaCorta(dia)}` : ""}</span>}
          </div>
          {falta.length > 0 && !s.cumplida && <div style={{ fontSize: 11, color: "#b45309", fontWeight: 600, marginTop: 6 }}>Le falta cumplir la {textoFechas(falta.map(f => f.jornada), nom)} (postergada)</div>}
          {sinMas > 0 && !s.cumplida && <div style={{ fontSize: 11, color: "#b45309", fontWeight: 600, marginTop: 6 }}>Le {sinMas === 1 ? "falta 1 fecha" : `faltan ${sinMas} fechas`}: su club no tiene más partidos cargados</div>}
          <div style={{ display: "flex", gap: 6, marginTop: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>{acciones(s)}</div>
        </div>
      </Card>
    );
  });
}

// ── Cargar o editar una sanción ──────────────────────────────────────────────────
// inicial: un pendiente (roja o amarillas) con el jugador ya elegido. editar: una suspensión.
const FORMAS = [["fechas", "Por fechas"], ["dia", "Hasta un día"], ["anotada", "Sin suspensión"]];
const AYUDA_CLASE = {
  directivo: "Vale para todo el club. El día de la expulsión ya no puede dirigir ninguna otra categoría, y esa fecha no descuenta: se cuentan desde la siguiente.",
  publico: "Vale para todo el club. Se cuenta desde la fecha siguiente.",
  club: "Vale para todo el club. Se cuenta desde la fecha siguiente. Los puntos se descuentan aparte, en Tablas.",
};
function ModalSancion({ zonaRef, ligaId, clubes, categorias, partidos, inicial, editar, notas, nota, onGuardar, onClose }) {
  const [clase,     setClase]     = useState(claseDe(editar));
  const [nombreD,   setNombreD]   = useState(claseDe(editar) === "directivo" ? editar.jugadorNombre : "");
  const [cargo,     setCargo]     = useState(editar?.cargo || CARGOS[0]);
  const [dniD,      setDniD]      = useState(nota?.dni || "");
  const [directivos, setDirectivos] = useState(null);     // lista del torneo (null: sin leer o sin permiso)
  const [aMano,     setAMano]     = useState(claseDe(editar) === "directivo");
  const [clubSel,   setClubSel]   = useState(editar?.clubId || "");
  const [enCat,     setEnCat]     = useState(editar?.enCategoriaId || "");
  const [modo,      setModo]      = useState(editar?.modo || "fechas");
  const [hastaDia,  setHastaDia]  = useState(editar?.hastaDia || "");
  const [obs,       setObs]       = useState(nota?.observaciones || "");
  const delClub = clase !== "jugador";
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
    Promise.all([
      getDocs(query(collection(db, "ligas", ligaId, "jugadores"), where("competenciaId", "==", compId))),
      leerPrivados(ligaId, compId).catch(() => null),
    ])
      .then(([s, privados]) => setJugadores(s.docs.map(d => conPrivado({ docId: d.id, ...d.data() }, privados)).filter(j => ids.has(j.clubId))))
      .catch(e => { setJugadores([]); setError("No se pudieron leer los jugadores: " + e.message); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (clase !== "directivo" || editar || directivos) return;
    leerDirectivos(ligaId, zonaRef.parent.parent.id).then(setDirectivos).catch(() => setDirectivos([]));
  }, [clase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Directivos del club elegido: se elige uno y se completan nombre, cargo y DNI
  const delClubSel = (directivos || []).filter(d => d.clubId === clubSel);
  const eligeDeLista = clase === "directivo" && !aMano && delClubSel.length > 0;
  const elegido = delClubSel.find(d => normDir(d.nombre) === normDir(nombreD) && d.cargo === cargo);
  function elegirDirectivo(id) {
    const d = delClubSel.find(x => x.docId === id);
    if (id === "otro") setAMano(true);
    setNombreD(d?.nombre || ""); setCargo(d?.cargo || CARGOS[0]); setDniD(d?.dni || "");
  }
  function elegirClub(id) {
    // Lo elegido de la lista es de ese club; lo escrito a mano se conserva
    if (eligeDeLista) { setNombreD(""); setDniD(""); }
    setClubSel(id);
  }

  const encontrados = useMemo(() => {
    const t = normal(buscar.trim());
    if (!jugadores || t.length < 2) return [];
    return jugadores.filter(j => normal(`${j.apellido} ${j.nombre} ${j.nombre} ${j.apellido}`).includes(t) || (j.dni || "").includes(t)).slice(0, 8);
  }, [buscar, jugadores]);

  const fs = Math.max(0, parseInt(fechaSan) || 0), cn = Math.max(1, parseInt(cant) || 1);
  const quien = { clase, clubId: delClub ? clubSel : jugador?.clubId, categoriaId: delClub ? "" : catId };
  const listo = (delClub ? !!clubSel && (clase !== "directivo" || (eligeDeLista ? !!elegido : !!nombreD.trim())) : !!jugador) && (modo !== "dia" || !!hastaDia);
  const est = quien.clubId ? calcularSuspension(partidos, { ...quien, fechaSancion: fs, cantidadFechas: cn, ...(modo === "fechas" ? {} : { modo, hastaDia }) }) : null;
  const diaVuelve = est && !est.modo ? diaDe(partidos, quien, est.vuelve) : "";
  const club = id => clubes.find(c => c.docId === id)?.nombre || "";

  async function guardar() {
    if (!listo) return;
    setGuardando(true); setError("");
    try {
      const datos = {
        categoriaId: quien.categoriaId, categoriaNombre: categorias.find(c => c.docId === quien.categoriaId)?.nombre || "",
        fechaSancion: fs, cantidadFechas: modo === "fechas" ? cn : 0, fechaVuelve: est.vuelve, motivo: motivo.trim(),
        ...(modo !== "fechas" || editar?.modo ? { modo: modo === "fechas" ? "" : modo, hastaDia: modo === "dia" ? hastaDia : "" } : {}),
        ...(delClub ? {
          clase, cargo: clase === "directivo" ? cargo : "",
          jugadorNombre: clase === "directivo" ? nombreD.trim() : CLASES[clase].nombre,
          clubId: clubSel, clubNombre: club(clubSel) || editar?.clubNombre || "",
          enCategoriaId: enCat, enCategoriaNombre: categorias.find(c => c.docId === enCat)?.nombre || "",
        } : {}),
      };
      let id = editar?.docId;
      if (editar) {
        await updateDoc(doc(zonaRef, "suspensiones", editar.docId), datos);
      } else {
        ({ id } = await addDoc(collection(zonaRef, "suspensiones"), {
          ...(delClub ? {} : {
            jugadorDocId: jugador.docId || "", jugadorNombre: jugador.nombre,
            clubId: jugador.clubId || "", clubNombre: jugador.clubNombre || club(jugador.clubId),
          }),
          ...datos,
          cumplida: false, creadoEn: ahora(),
          ...(inicial ? { origen: { clave: inicial.clave, tipo: inicial.origenTipo } } : {}),
        }));
      }
      const privado = { ligaId, competenciaId: zonaRef.parent.parent.id, observaciones: obs.trim(), dni: clase === "directivo" ? dniD.trim() : "" };
      if (privado.observaciones || privado.dni || nota) {
        await guardarNota(id, privado, !!nota).catch(() => window.alert("La sanción se guardó, pero no las observaciones internas ni el DNI. Probá de nuevo editándola."));
      }
      onGuardar();
    } catch (e) {
      setError("No se pudo guardar: " + e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal titulo={editar ? "Editar sanción" : "Nueva sanción"} onClose={onClose}>
      {!fijo && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
          {Object.entries(CLASES).map(([id, k]) => (
            <button key={id} onClick={() => setClase(id)} style={{ background: clase === id ? "#1a3a2a" : "#f0fdf4", color: clase === id ? "#4ade80" : "#374151", border: clase === id ? "1px solid #1a3a2a" : "1px solid #d1fae5", borderRadius: 10, padding: "8px 2px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
              <div style={{ fontSize: 16, lineHeight: 1.3 }}><Ic n={k.icono} /></div>{k.nombre}
            </button>
          ))}
        </div>
      )}
      {delClub ? (
        <>
          <Campo label="Club">
            <SelectAdmin aria-label="Club sancionado" value={clubSel} onChange={e => elegirClub(e.target.value)}>
              <option value="">Elegí el club...</option>
              {[...clubes].sort((a, b) => (a.nombre || "").localeCompare(b.nombre || "")).map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
            </SelectAdmin>
          </Campo>
          {eligeDeLista ? (
            <Campo label="Directivo">
              <SelectAdmin aria-label="Directivo sancionado" value={elegido?.docId || ""} onChange={e => elegirDirectivo(e.target.value)}>
                <option value="">Elegí el directivo...</option>
                {delClubSel.map(d => <option key={d.docId} value={d.docId}>{d.nombre} · {d.cargo}{d.dni ? ` · ${d.dni}` : ""}</option>)}
                <option value="otro">No está en la lista: escribirlo</option>
              </SelectAdmin>
            </Campo>
          ) : clase === "directivo" && clubSel && (
            <>
              <Campo label="Apellido y nombre"><InputAdmin placeholder="Ej: Pérez, Juan" value={nombreD} onChange={e => { setNombreD(e.target.value); setAMano(true); }} /></Campo>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Campo label="Cargo"><SelectAdmin value={cargo} onChange={e => setCargo(e.target.value)}>{CARGOS.map(x => <option key={x}>{x}</option>)}</SelectAdmin></Campo>
                <Campo label="DNI (opcional)"><InputAdmin inputMode="numeric" value={dniD} disabled={!notas} onChange={e => setDniD(e.target.value)} /></Campo>
              </div>
              {!editar && delClubSel.length > 0 && <button onClick={() => { setAMano(false); setNombreD(""); setDniD(""); }} style={{ ...btnChico, alignSelf: "flex-start" }}>Elegir de la lista</button>}
              {!editar && directivos && delClubSel.length === 0 && <div style={{ fontSize: 11, color: "#6b7280" }}>Este club no tiene directivos cargados. Se cargan en el torneo, en Directivos.</div>}
            </>
          )}
        </>
      ) : jugador ? (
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

      <div style={{ display: "flex", gap: 6 }}>
        {FORMAS.map(([id, txt]) => (
          <button key={id} onClick={() => setModo(id)} style={{ flex: 1, background: modo === id ? "#1a3a2a" : "#f0fdf4", color: modo === id ? "#4ade80" : "#374151", border: modo === id ? "1px solid #1a3a2a" : "1px solid #d1fae5", borderRadius: 10, padding: "8px 4px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{txt}</button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: modo === "anotada" ? "1fr 1fr" : "1fr 1fr 1fr", gap: 10, alignItems: "end" }}>
        <Campo label={delClub ? "En qué categoría fue" : "Categoría"}>
          <SelectAdmin aria-label="Categoría de la sanción" value={delClub ? enCat : catId} onChange={e => (delClub ? setEnCat : setCatId)(e.target.value)} disabled={!!inicial}>
            {delClub && <option value="">Sin especificar</option>}
            {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
          </SelectAdmin>
        </Campo>
        <Campo label="Sancionado en la fecha">
          {esJornadaPO(fs) && quien.clubId
            ? <div style={{ padding: "10px 4px", fontSize: 13, fontWeight: 600, color: "#374151" }}>{nombreFecha(partidos, quien, fs)}</div>
            : <InputAdmin type="number" min="1" value={fechaSan} onChange={e => setFechaSan(e.target.value)} />}
        </Campo>
        {modo === "fechas" && <Campo label="Fechas de suspensión">
          <InputAdmin type="number" min="1" value={cant} onChange={e => setCant(e.target.value)} />
        </Campo>}
        {modo === "dia" && <Campo label="Hasta el día (inclusive)">
          <InputAdmin type="date" aria-label="Hasta el día" value={hastaDia} onChange={e => setHastaDia(e.target.value)} style={{ padding: "9px 6px" }} />
        </Campo>}
      </div>
      <Campo label={delClub ? "Motivo (se ve en el sitio si mostrás este tipo)" : "Motivo (opcional)"}>
        <InputAdmin aria-label="Motivo" placeholder={clase === "publico" ? "Ej: público expulsado por insultos" : "Ej: agresión al árbitro"} value={motivo} onChange={e => setMotivo(e.target.value)} />
      </Campo>
      <Campo label="Observaciones internas (nunca se ven en el sitio)">
        {notas ? <textarea aria-label="Observaciones internas" rows={2} value={obs} onChange={e => setObs(e.target.value)} style={{ border: "1px solid #d1fae5", borderRadius: 10, padding: "10px 12px", fontSize: 14, fontFamily: "inherit", color: "#111827", outline: "none", background: "#f0fdf4", width: "100%", boxSizing: "border-box", resize: "vertical" }} />
          : <div style={{ fontSize: 12, color: "#b45309" }}>No se pudieron leer las observaciones. Recargá la página para cargarlas.</div>}
      </Campo>
      {delClub && <div style={{ fontSize: 11, color: "#6b7280", lineHeight: 1.5 }}>{AYUDA_CLASE[clase]}</div>}

      {est && !est.modo && (
        <div style={{ background: "#f0fdf4", borderRadius: 8, padding: "8px 12px", fontSize: 12, color: "#166534", lineHeight: 1.5 }}>
          {est.fechas.length > 0 && <div>{clase === "directivo" ? "No dirige" : delClub ? "Cumple en" : "No juega"}: <b>{textoFechas(est.fechas, j => nombreFecha(partidos, quien, j))}</b>{!est.sinFixture && !est.fechas.some(esJornadaPO) && est.fechas[est.fechas.length - 1] - fs > est.fechas.length ? " (se saltea la fecha libre)" : ""}</div>}
          {est.completa || est.sinFixture
            ? <div>{clase === "directivo" ? "Vuelve a dirigir" : delClub ? "Ya no corre" : "Vuelve a jugar"} en {esJornadaPO(est.vuelve) ? "" : "la "}<b>{nombreFecha(partidos, quien, est.vuelve)}</b>{diaVuelve ? ` (${fechaCorta(diaVuelve)})` : ""}</div>
            : <div style={{ color: "#b45309" }}>Su club no tiene más partidos cargados: le {est.fechas.length === cn - 1 ? "queda 1 fecha" : `quedan ${cn - est.fechas.length} fechas`} para lo que juegue después.</div>}
        </div>
      )}
      {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
      <BtnPrimary onClick={guardar} disabled={!listo || guardando} fullWidth>{guardando ? "Guardando..." : editar ? "Guardar cambios" : "Guardar sanción"}</BtnPrimary>
    </Modal>
  );
}

// ── Hoja Tarjetas ────────────────────────────────────────────────────────────────
function VistaTarjetas({ tarjetas, clubes, categorias, nombreCat, pendientes, reglas, ancho, onSancionar, amOtras, otrasNombres }) {
  const maxJ = Math.max(1, ...tarjetas.filter(t => !t.esPlayoff).map(t => t.jornada || 0));
  const hayPO = tarjetas.some(t => t.esPlayoff);
  const [fase, setFase] = useState("");
  const [club, setClub]   = useState("");
  const [cat, setCat]     = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [detalle, setDetalle] = useState(null);
  const d = parseInt(desde) || 1, h = parseInt(hasta) || maxJ;
  const filtradas = tarjetas.filter(t => (!club || t.clubId === club) && (!cat || t.catId === cat)
    && (fase === "po" ? t.esPlayoff : fase === "torneo" ? !t.esPlayoff : true)
    && (t.esPlayoff ? !hasta : (t.jornada ?? 0) >= d && (t.jornada ?? 0) <= h));
  const filas = resumenPorJugador(filtradas);
  const conAzul = reglas.usaTarjetaAzul || tarjetas.some(t => t.tipo === "azul");
  const pendAm = new Map(pendientes.filter(p => p.origenTipo === "amarillas").map(p => [p.catId + "|" + p.claveJugador, p]));
  const cols = ancho ? `minmax(0,1.6fr) minmax(0,1.1fr) 100px 46px 46px ${conAzul ? "46px " : ""}auto` : `minmax(0,1fr) 34px 34px ${conAzul ? "34px" : ""}`;

  function exportar() {
    const partes = ["Tarjetas", club ? clubes.find(c => c.docId === club)?.nombre : "Todos los clubes", cat ? nombreCat(cat) : "Todas las categorías", fase === "po" ? "Play off" : `Fechas ${d} a ${h}${hayPO && fase !== "torneo" && !hasta ? " y play off" : ""}`];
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
          {hayPO && (
            <select value={fase} onChange={e => setFase(e.target.value)} style={{ ...sel, minWidth: 110 }}>
              <option value="">Torneo y play off</option>
              <option value="torneo">Solo el torneo</option>
              <option value="po">Solo el play off</option>
            </select>
          )}
          {fase !== "po" && <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, color: "#6b7280" }}>
            Fechas <input type="number" min="1" placeholder="1" value={desde} onChange={e => setDesde(e.target.value)} style={{ ...sel, width: 54 }} />
            a <input type="number" min="1" placeholder={String(maxJ)} value={hasta} onChange={e => setHasta(e.target.value)} style={{ ...sel, width: 54 }} />
          </span>}
          <button onClick={exportar} disabled={filas.length === 0} style={{ ...btnChico, opacity: filas.length ? 1 : 0.5 }}><Ic n="bajar" /> Exportar a Excel</button>
        </div>
      </Card>

      {filas.length === 0 ? <EmptyState icono="amarilla" titulo="Sin tarjetas" descripcion="No hay tarjetas cargadas con estos filtros" /> : (
        <Card>
          <div style={{ display: "grid", gridTemplateColumns: cols, gap: 6, padding: "8px 14px", background: "#dcfce7", fontSize: 11, fontWeight: 700, color: "#166534", alignItems: "center" }}>
            <span>Jugador</span>
            {ancho && <><span>Club</span><span>Categoría</span></>}
            <span style={{ textAlign: "center" }} title="Amarillas"><Ic n="amarilla" /></span>
            <span style={{ textAlign: "center" }} title="Rojas"><Ic n="roja" /></span>
            {conAzul && <span style={{ textAlign: "center" }} title="Azules"><Ic n="azul" /></span>}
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
                <span style={{ textAlign: "center", fontWeight: 700 }} title={amOtras.get(f.tarjetas[0]?.claveAcum) ? `Más ${amOtras.get(f.tarjetas[0].claveAcum)} de otros torneos` : undefined}>
                  {f.amarilla || "–"}{amOtras.get(f.tarjetas[0]?.claveAcum) ? <span style={{ fontSize: 10, color: "#b45309", fontWeight: 600 }}> +{amOtras.get(f.tarjetas[0].claveAcum)}</span> : null}
                </span>
                <span style={{ textAlign: "center", fontWeight: 700, color: f.roja ? "#dc2626" : undefined }}>{f.roja || "–"}</span>
                {conAzul && <span style={{ textAlign: "center", fontWeight: 700 }}>{f.azul || "–"}</span>}
                {ancho && <span style={{ textAlign: "right" }}>{p && <button onClick={e => { e.stopPropagation(); onSancionar(p); }} style={{ ...btnChico, background: "#dc2626", color: "#fff", border: "none" }}>Llegó al límite · Sancionar</button>}</span>}
              </div>
            );
          })}
        </Card>
      )}
      {reglas.usaAcumAmarillas && <div style={{ fontSize: 11, color: "#9ca3af" }}>
        Regla de la zona: cada {reglas.amarillasCada} amarillas, {plural(reglas.amarillasFechas, "fecha", "fechas")} de suspensión.
        {otrasNombres.length > 0 && <> Se suman las de {otrasNombres.join(", ")} (el +N al lado de las amarillas).</>}
        {reglas.amarillasPlayoffDeCero && <> Las del play off arrancan de cero.</>}
      </div>}

      {detalle && (
        <Modal titulo={detalle.nombre} onClose={() => setDetalle(null)}>
          <div style={{ fontSize: 12, color: "#6b7280" }}>{detalle.clubNombre} · {nombreCat(detalle.catId)}</div>
          <div>
            {detalle.tarjetas.map((t, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: i ? "1px solid #f0fdf4" : "none", fontSize: 13 }}>
                <span><Ic n={t.tipo} /></span>
                <span style={{ width: 96, color: "#6b7280", fontSize: 12 }}>{t.etiqueta}{t.fecha ? <span style={{ display: "block", fontSize: 10 }}>{fechaCorta(t.fecha)}</span> : null}</span>
                <span style={{ flex: 1 }}>vs <b style={{ fontWeight: 600 }}>{t.rivalNombre}</b></span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
