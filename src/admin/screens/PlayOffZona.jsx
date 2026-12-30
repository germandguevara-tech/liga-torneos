import { useState, useEffect } from "react";
import { collection, getDocs, addDoc, deleteDoc, doc, updateDoc, setDoc } from "firebase/firestore";
import { Card, Modal, ConfirmModal, Switch, BtnPrimary, Campo, InputAdmin, SelectAdmin, SeccionLabel, EmptyState, Spinner } from "../AdminUI";
import { usePuedeAca } from "../permisos";
import { useAncho } from "./TablasZona";
import { GolesModal } from "./GolesModal";
import {
  puntosPierna, resultadoCruce, tieneResultado, textoOrigen, clubDeOrigen, aplicarOrigenes,
  quienesDependen, nombreCruce, cargarTablasGrupos, textoDia, armarLlave,
} from "../playoff";
import { Ic } from "../../Icono";

const btnIcono = { background: "none", border: "1px solid #dcfce7", borderRadius: 8, padding: "4px 9px", cursor: "pointer", fontSize: 13, color: "#6b7280" };

// ── Claves del selector de Local / Visitante ───────────────────────────────
const claveOrigen = o => !o ? ""
  : o.tipo === "club" ? `c:${o.clubId}`
  : o.tipo === "pendiente" ? `p:${o.texto || "A sortear"}`
  : o.tipo === "grupo" ? `g:${o.grupoId}:${o.puesto}`
  : `${o.tipo === "ganador" ? "w" : "l"}:${o.ramaId}:${o.partidoId}`;
function origenDeClave(k) {
  const [t, a, b] = k.split(":");
  if (t === "c") return { tipo: "club", clubId: a };
  if (t === "p") return { tipo: "pendiente", texto: a };
  if (t === "g") return { tipo: "grupo", grupoId: a, puesto: Number(b) };
  return { tipo: t === "w" ? "ganador" : "perdedor", ramaId: a, partidoId: b };
}
const origenDe = (p, lado) => p[lado === "local" ? "origenLocal" : "origenVisitante"]
  || (p[lado + "Id"] ? { tipo: "club", clubId: p[lado + "Id"] } : null);

// ═════════════════════════════════════════════════════════════════════════════
export function TabPlayOff({ zonaRef, tipoZona, grupos, clubes, categorias, tipoInicial, reglas, tablaConf }) {
  const puedeArmar = usePuedeAca()("armado");
  const [tipoPlayoff, setTipoPlayoff] = useState(tipoInicial);
  const [catSelId, setCatSelId] = useState(categorias[0]?.docId || "");

  async function cambiarTipo(t) {
    setTipoPlayoff(t);
    await updateDoc(zonaRef, { tipoPlayoff: t });
  }

  const conGrupos = tipoZona === "copa_club" ? grupos : [];
  const pE = reglas.puntosPorEmpate ?? 1;
  const tablasClub = {
    catIds: tablaConf?.tablaGeneralCategorias?.length ? tablaConf.tablaGeneralCategorias : categorias.map(c => c.docId),
    pV: tablaConf?.tablaGeneralPuntosVictoria ?? 3, pE, criterios: reglas.criteriosDesempate,
    sancionesGeneral: tablaConf?.tablaGeneralSanciones || [], porCategoria: false,
  };
  const tablasCat = { catIds: catSelId ? [catSelId] : [], pV: reglas.puntosPorVictoria ?? 3, pE, criterios: reglas.criteriosDesempate, porCategoria: true };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Card>
        <div style={{ padding: "12px 16px" }}>
          <SeccionLabel>Tipo de Play Off</SeccionLabel>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            {["club", "categoria"].map(t => (
              <button key={t} onClick={() => puedeArmar && cambiarTipo(t)} disabled={!puedeArmar && tipoPlayoff !== t}
                style={{ flex: 1, padding: "9px 0", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600, fontSize: 13,
                  background: tipoPlayoff === t ? "#1a3a2a" : "#f0fdf4", color: tipoPlayoff === t ? "#fff" : "#1a3a2a" }}>
                {t === "club" ? "Club (suman las categorías)" : "Categoría"}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {tipoPlayoff === "club" && (
        <GestorCopas key="club" copasRef={collection(zonaRef, "playoffCopas")} zonaRef={zonaRef} clubes={clubes}
          categorias={categorias} grupos={conGrupos} tablasArgs={tablasClub}
          modo={{ esModoClub: true, pV: reglas.puntosPorVictoria ?? 3, pE }} />
      )}

      {tipoPlayoff === "categoria" && (categorias.length === 0 ? (
        <EmptyState icono="alerta" titulo="Sin categorías" descripcion="No hay categorías configuradas en Participantes." />
      ) : (
        <>
          <Card>
            <div style={{ padding: "12px 16px" }}>
              <SeccionLabel>Categoría</SeccionLabel>
              <SelectAdmin value={catSelId} onChange={e => setCatSelId(e.target.value)} style={{ marginTop: 8, width: "100%" }}>
                {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </SelectAdmin>
            </div>
          </Card>
          {catSelId && (
            <GestorCopas key={catSelId} zonaRef={zonaRef} clubes={clubes} grupos={conGrupos} tablasArgs={tablasCat}
              copasRef={collection(doc(collection(zonaRef, "playoffCategorias"), catSelId), "copas")}
              modo={{ esModoClub: false, catId: catSelId }} />
          )}
        </>
      ))}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
function GestorCopas({ copasRef, zonaRef, clubes, categorias, grupos, tablasArgs, modo }) {
  const puedeArmar = usePuedeAca()("armado");
  const [copas, setCopas] = useState([]);
  const [tablasGrupo, setTablasGrupo] = useState({});
  const [cargando, setCargando] = useState(true);
  const [creando, setCreando] = useState(false);
  const [nuevaCopa, setNuevaCopa] = useState("");

  useEffect(() => {
    (async () => {
      const [snap, tablas] = await Promise.all([
        getDocs(copasRef).catch(() => null),
        grupos.length ? cargarTablasGrupos({ zonaRef, grupos, clubes, ...tablasArgs }).catch(() => ({})) : {},
      ]);
      setCopas(snap ? snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden || 0) - (b.orden || 0)) : []);
      setTablasGrupo(tablas);
      setCargando(false);
    })();
  }, []);

  async function crearCopa() {
    const nombre = nuevaCopa.trim();
    if (!nombre) return;
    setCreando(true);
    const ref = await addDoc(copasRef, { nombre, orden: copas.length });
    setCopas(prev => [...prev, { docId: ref.id, nombre, orden: copas.length }]);
    setNuevaCopa("");
    setCreando(false);
  }

  async function eliminarCopa(copaId) {
    const copaDocRef = doc(copasRef, copaId);
    const ramasSnap = await getDocs(collection(copaDocRef, "ramas"));
    await Promise.all(ramasSnap.docs.map(d => deleteDoc(d.ref)));
    await deleteDoc(copaDocRef);
    setCopas(prev => prev.filter(c => c.docId !== copaId));
  }

  if (cargando) return <Spinner />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {copas.length === 0 && !puedeArmar && <EmptyState icono="copa" titulo="Sin copas" descripcion="Todavía no se armó el play off." />}
      {copas.map(copa => (
        <CopaPlayOff key={copa.docId} copa={copa} copaDocRef={doc(copasRef, copa.docId)} zonaRef={zonaRef}
          clubes={clubes} categorias={categorias} grupos={grupos} tablasGrupo={tablasGrupo} modo={modo}
          onEliminar={() => eliminarCopa(copa.docId)}
          onRenombrar={nombre => {
            updateDoc(doc(copasRef, copa.docId), { nombre });
            setCopas(prev => prev.map(c => c.docId === copa.docId ? { ...c, nombre } : c));
          }} />
      ))}
      {puedeArmar && (
        <Card>
          <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
            <SeccionLabel>Nueva copa</SeccionLabel>
            <div style={{ display: "flex", gap: 8 }}>
              <InputAdmin placeholder="Nombre (ej: Copa de Oro)" value={nuevaCopa} onChange={e => setNuevaCopa(e.target.value)}
                onKeyDown={e => e.key === "Enter" && crearCopa()} style={{ flex: 1 }} />
              <BtnPrimary onClick={crearCopa} disabled={creando || !nuevaCopa.trim()}>{creando ? "..." : "Crear"}</BtnPrimary>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
function CopaPlayOff({ copa, copaDocRef, zonaRef, clubes, categorias, grupos, tablasGrupo, modo, onEliminar, onRenombrar }) {
  const puedeAca = usePuedeAca();
  const puedeArmar = puedeAca("armado");
  const puedeResultados = puedeAca("resultados");
  const [ramas, setRamas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [editandoNombre, setEditandoNombre] = useState(false);
  const [nombre, setNombre] = useState(copa.nombre);
  const [nuevaRama, setNuevaRama] = useState("");
  const [confirmar, setConfirmar] = useState(null); // { mensaje, accion, texto }
  const [aviso, setAviso] = useState("");
  const [vista, setVista] = useState(copa.vista || "lista");
  const [armando, setArmando] = useState(false);
  const [enLlave, setEnLlave] = useState(null);    // { ramaId, partidoId } cruce abierto desde la llave
  const [resLlave, setResLlave] = useState(null);  // { ramaId, partidoId, pierna }
  const ramasRef = collection(copaDocRef, "ramas");

  function cambiarVista(v) {
    setVista(v);
    if (puedeArmar) updateDoc(copaDocRef, { vista: v });
  }
  const buscar = (s) => s && ramas.find(r => r.docId === s.ramaId)?.partidos?.find(p => p.id === s.partidoId);
  const ctx = { ...modo, grupos, tablasGrupo, ligaId: zonaRef.path.split("/")[1] };

  // Completa los cruces predefinidos (ganadores, puestos de grupo) y guarda lo que cambió.
  async function aplicar(lista) {
    let nuevas = lista;
    for (const c of aplicarOrigenes(lista, ctx, clubes)) {
      await updateDoc(doc(ramasRef, c.docId), { partidos: c.partidos });
      nuevas = nuevas.map(r => r.docId === c.docId ? { ...r, partidos: c.partidos } : r);
    }
    setRamas(nuevas);
  }

  useEffect(() => {
    (async () => {
      const snap = await getDocs(ramasRef);
      await aplicar(snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden || 0) - (b.orden || 0)));
      setCargando(false);
    })();
  }, []);

  async function guardarPartidos(ramaId, partidos) {
    const conGanador = partidos.map(p => ({ ...p, ganadorId: resultadoCruce(p, modo).ganadorId || null }));
    await updateDoc(doc(ramasRef, ramaId), { partidos: conGanador });
    await aplicar(ramas.map(r => r.docId === ramaId ? { ...r, partidos: conGanador } : r));
  }

  async function armarTodo(opciones) {
    const nuevas = armarLlave({ ...opciones, nuevoId: () => doc(ramasRef).id })
      .map((r, i) => ({ ...r, orden: ramas.length + i, publicada: false }));
    for (const { docId, ...datos } of nuevas) await setDoc(doc(ramasRef, docId), datos);
    await aplicar([...ramas, ...nuevas]);
    setArmando(false);
  }

  async function crearRama() {
    const n = nuevaRama.trim();
    if (!n) return;
    const datos = { nombre: n, publicada: false, orden: ramas.length, partidos: [] };
    const ref = await addDoc(ramasRef, datos);
    setRamas(prev => [...prev, { docId: ref.id, ...datos }]);
    setNuevaRama("");
  }

  function pedirBorrarRama(rama) {
    const dep = quienesDependen(ramas, rama.docId);
    if (dep.length) { setAviso(`No se puede borrar "${rama.nombre}": ${dep.join(", ")} espera a sus ganadores. Primero cambiá ese cruce.`); return; }
    const conRes = (rama.partidos || []).some(tieneResultado);
    setConfirmar({
      mensaje: `¿Borrar la ronda "${rama.nombre}"${conRes ? " con sus resultados cargados" : ""}?`,
      accion: async () => { await deleteDoc(doc(ramasRef, rama.docId)); setRamas(prev => prev.filter(r => r.docId !== rama.docId)); },
    });
  }

  async function actualizarRama(ramaId, datos) {
    await updateDoc(doc(ramasRef, ramaId), datos);
    if (datos.publicada) await updateDoc(zonaRef, { playoffPublicado: true });
    setRamas(prev => prev.map(r => r.docId === ramaId ? { ...r, ...datos } : r));
  }

  async function moverRama(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= ramas.length) return;
    const arr = [...ramas];
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setRamas(arr.map((r, k) => ({ ...r, orden: k })));
    await Promise.all(arr.map((r, k) => updateDoc(doc(ramasRef, r.docId), { orden: k })));
  }

  function guardarNombre() {
    if (nombre.trim()) onRenombrar(nombre.trim());
    setEditandoNombre(false);
  }

  return (
    <Card>
      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {editandoNombre ? (
            <>
              <InputAdmin value={nombre} onChange={e => setNombre(e.target.value)} style={{ flex: 1 }}
                onKeyDown={e => e.key === "Enter" && guardarNombre()} autoFocus />
              <BtnPrimary onClick={guardarNombre}>OK</BtnPrimary>
            </>
          ) : (
            <>
              <div style={{ flex: 1, fontWeight: 700, fontSize: 16, color: "#1a3a2a" }}><Ic n="copa" /> {copa.nombre}</div>
              <div style={{ display: "flex", background: "#f0fdf4", borderRadius: 10, padding: 2 }}>
                {[["lista", "Lista"], ["llave", "Llave"]].map(([v, t]) => (
                  <button key={v} onClick={() => cambiarVista(v)}
                    style={{ border: "none", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer",
                      background: vista === v ? "#1a3a2a" : "transparent", color: vista === v ? "#fff" : "#1a3a2a" }}>{t}</button>
                ))}
              </div>
              {puedeArmar && <>
                <button onClick={() => setEditandoNombre(true)} style={btnIcono} title="Cambiar nombre"><Ic n="lapiz" /></button>
                <button onClick={() => setConfirmar({ mensaje: `¿Borrar la copa "${copa.nombre}" con todas sus rondas y resultados?`, accion: onEliminar })}
                  style={{ ...btnIcono, color: "#ef4444" }} title="Borrar copa"><Ic n="basura" /></button>
              </>}
            </>
          )}
        </div>

        {!cargando && vista === "llave" && (
          <>
            <VistaLlave ramas={ramas} ctx={ctx} clubes={clubes} onAbrir={(ramaId, partidoId) => setEnLlave({ ramaId, partidoId })} />
            {puedeArmar && <div style={{ fontSize: 12, color: "#9ca3af" }}>Para agregar rondas o cruces, pasá a Lista.</div>}
          </>
        )}
        {cargando ? <Spinner /> : vista === "lista" && (
          <>
            {ramas.map((rama, i) => (
              <RamaPlayOff key={rama.docId} rama={rama} ramas={ramas} ctx={ctx} clubes={clubes} categorias={categorias}
                grupos={grupos} tablasGrupo={tablasGrupo}
                primera={i === 0} ultima={i === ramas.length - 1} onMover={dir => moverRama(i, dir)}
                onGuardarPartidos={ps => guardarPartidos(rama.docId, ps)}
                onActualizar={datos => actualizarRama(rama.docId, datos)}
                onBorrar={() => pedirBorrarRama(rama)}
                onAviso={setAviso} onConfirmar={setConfirmar} />
            ))}
            {ramas.length === 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 13, color: "#6b7280" }}>Armá toda la llave de una vez, o agregá las rondas de a una.</div>
                {puedeArmar && <BtnPrimary onClick={() => setArmando(true)} fullWidth><Ic n="copa" /> Armar llave completa</BtnPrimary>}
              </div>
            )}
            {puedeArmar && (
              <div style={{ display: "flex", gap: 8 }}>
                <InputAdmin placeholder="Nueva ronda (ej: Cuartos, Semifinal, Final)" value={nuevaRama}
                  onChange={e => setNuevaRama(e.target.value)} onKeyDown={e => e.key === "Enter" && crearRama()} style={{ flex: 1 }} />
                <BtnPrimary onClick={crearRama} disabled={!nuevaRama.trim()}>+ Ronda</BtnPrimary>
              </div>
            )}
          </>
        )}
      </div>

      {confirmar && (
        <ConfirmModal mensaje={confirmar.mensaje} textoBoton={confirmar.texto || "Borrar"}
          onConfirmar={async () => { const a = confirmar.accion; setConfirmar(null); await a(); }}
          onCancelar={() => setConfirmar(null)} />
      )}
      {armando && <ModalArmarLlave onCerrar={() => setArmando(false)} onArmar={armarTodo} />}
      {buscar(enLlave) && (
        <Modal titulo={nombreCruce(ramas, enLlave.ramaId, enLlave.partidoId)} onClose={() => setEnLlave(null)}>
          <CruceCard p={buscar(enLlave)} nombre={nombreCruce(ramas, enLlave.ramaId, enLlave.partidoId)} ramas={ramas} ctx={ctx} clubes={clubes}
            puedeArmar={false} puedeResultados={puedeResultados}
            onResultado={pierna => { setResLlave({ ...enLlave, pierna }); setEnLlave(null); }} />
          {puedeArmar && <div style={{ fontSize: 12, color: "#9ca3af" }}>Para cambiar los clubes, el día o borrar el cruce, usá la vista Lista.</div>}
        </Modal>
      )}
      {buscar(resLlave) && (
        <ModalResultado partido={buscar(resLlave)} pierna={resLlave.pierna} clubes={clubes} categorias={categorias} ctx={ctx}
          onCerrar={() => setResLlave(null)}
          onGuardarSinCerrar={async nuevo => {
            const rama = ramas.find(r => r.docId === resLlave.ramaId);
            await guardarPartidos(rama.docId, rama.partidos.map(x => x.id === nuevo.id ? nuevo : x));
          }}
          onGuardar={async nuevo => {
            const rama = ramas.find(r => r.docId === resLlave.ramaId);
            await guardarPartidos(rama.docId, rama.partidos.map(x => x.id === nuevo.id ? nuevo : x));
            setResLlave(null);
          }} />
      )}
      {aviso && (
        <Modal titulo="No se puede" onClose={() => setAviso("")}>
          <div style={{ fontSize: 14, color: "#374151", lineHeight: 1.5 }}>{aviso}</div>
          <BtnPrimary onClick={() => setAviso("")} fullWidth>Entendido</BtnPrimary>
        </Modal>
      )}
    </Card>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
function RamaPlayOff({ rama, ramas, ctx, clubes, categorias, grupos, tablasGrupo, primera, ultima, onMover, onGuardarPartidos, onActualizar, onBorrar, onAviso, onConfirmar }) {
  const puedeAca = usePuedeAca();
  const puedeArmar = puedeAca("armado");
  const puedeResultados = puedeAca("resultados");
  const ancho = useAncho();
  const [editandoNombre, setEditandoNombre] = useState(false);
  const [nombreEdit, setNombreEdit] = useState(rama.nombre);
  const [modalCruce, setModalCruce] = useState(null); // "nuevo" | partido
  const [modalResultado, setModalResultado] = useState(null); // { id, pierna }
  const partidos = rama.partidos || [];

  function pedirBorrarCruce(p) {
    const dep = quienesDependen(ramas, rama.docId, p.id);
    const nom = nombreCruce(ramas, rama.docId, p.id);
    if (dep.length) { onAviso(`No se puede borrar ${nom}: ${dep.join(", ")} espera a su ganador. Primero cambiá ese cruce.`); return; }
    onConfirmar({
      mensaje: `¿Borrar el cruce ${p.localNombre || "?"} vs ${p.visitanteNombre || "?"}${tieneResultado(p) ? " con su resultado cargado" : ""}?`,
      accion: () => onGuardarPartidos(partidos.filter(x => x.id !== p.id)),
    });
  }

  async function guardarNombre() {
    const n = nombreEdit.trim();
    if (n && n !== rama.nombre) await onActualizar({ nombre: n });
    setEditandoNombre(false);
  }

  const pResultado = modalResultado && partidos.find(x => x.id === modalResultado.id);

  return (
    <div style={{ background: "#f9fafb", borderRadius: 12, border: "1px solid #dcfce7", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        {editandoNombre ? (
          <>
            <InputAdmin value={nombreEdit} onChange={e => setNombreEdit(e.target.value)} autoFocus style={{ flex: 1 }}
              onKeyDown={e => { if (e.key === "Enter") guardarNombre(); if (e.key === "Escape") { setNombreEdit(rama.nombre); setEditandoNombre(false); } }} />
            <BtnPrimary onClick={guardarNombre}>OK</BtnPrimary>
          </>
        ) : (
          <div style={{ flex: 1, fontWeight: 700, fontSize: 14, color: "#1a3a2a", minWidth: 120 }}>
            {rama.nombre}
            <span style={{ marginLeft: 8, fontSize: 10, borderRadius: 10, padding: "2px 8px", fontWeight: 600,
              background: rama.publicada ? "#dcfce7" : "#f3f4f6", color: rama.publicada ? "#166534" : "#6b7280" }}>
              {rama.publicada ? "Publicada" : "Sin publicar"}
            </span>
          </div>
        )}
        {puedeArmar && !editandoNombre && <>
          <button onClick={() => onMover(-1)} disabled={primera} style={{ ...btnIcono, opacity: primera ? 0.3 : 1 }} title="Subir">↑</button>
          <button onClick={() => onMover(1)} disabled={ultima} style={{ ...btnIcono, opacity: ultima ? 0.3 : 1 }} title="Bajar">↓</button>
          <button onClick={() => { setNombreEdit(rama.nombre); setEditandoNombre(true); }} style={btnIcono} title="Cambiar nombre"><Ic n="lapiz" /></button>
          <button onClick={onBorrar} style={{ ...btnIcono, color: "#ef4444" }} title="Borrar ronda"><Ic n="basura" /></button>
        </>}
      </div>

      {partidos.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: ancho && partidos.length > 1 ? "1fr 1fr" : "1fr", gap: 10 }}>
          {partidos.map(p => (
            <CruceCard key={p.id} p={p} nombre={nombreCruce(ramas, rama.docId, p.id)} ramas={ramas} ctx={ctx} clubes={clubes}
              puedeArmar={puedeArmar} puedeResultados={puedeResultados}
              onResultado={pierna => setModalResultado({ id: p.id, pierna })}
              onEditar={() => setModalCruce(p)} onBorrar={() => pedirBorrarCruce(p)} />
          ))}
        </div>
      )}

      {puedeArmar && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={() => setModalCruce("nuevo")}
            style={{ flex: 1, padding: "9px 12px", border: "1.5px dashed #86efac", borderRadius: 10, background: "#fff", color: "#166534", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
            + Cruce
          </button>
          {!rama.publicada && partidos.length > 0 && (
            <BtnPrimary onClick={() => onActualizar({ publicada: true })}>Publicar ronda</BtnPrimary>
          )}
          {rama.publicada && (
            <button onClick={() => onActualizar({ publicada: false })} style={{ ...btnIcono, padding: "8px 12px" }}>Ocultar en el sitio</button>
          )}
        </div>
      )}

      {modalCruce && (
        <ModalCruce inicial={modalCruce === "nuevo" ? null : modalCruce} rama={rama} ramas={ramas} clubes={clubes}
          grupos={grupos} tablasGrupo={tablasGrupo} ctx={ctx}
          onCerrar={() => setModalCruce(null)}
          onGuardar={async p => {
            const existe = partidos.some(x => x.id === p.id);
            await onGuardarPartidos(existe ? partidos.map(x => x.id === p.id ? p : x) : [...partidos, p]);
            setModalCruce(null);
          }} />
      )}

      {pResultado && (
        <ModalResultado partido={pResultado} pierna={modalResultado.pierna} clubes={clubes} categorias={categorias} ctx={ctx}
          onCerrar={() => setModalResultado(null)}
          onGuardarSinCerrar={nuevo => onGuardarPartidos(partidos.map(x => x.id === nuevo.id ? nuevo : x))}
          onGuardar={async nuevo => {
            await onGuardarPartidos(partidos.map(x => x.id === nuevo.id ? nuevo : x));
            setModalResultado(null);
          }} />
      )}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
function CruceCard({ p, nombre, ramas, ctx, clubes, puedeArmar, puedeResultados, onResultado, onEditar, onBorrar }) {
  const r = resultadoCruce(p, ctx);
  const club = id => clubes.find(c => c.docId === id);
  const nomGanador = r.ganadorId ? (club(r.ganadorId)?.nombre || (r.ganadorId === p.localId ? p.localNombre : p.visitanteNombre)) : "";
  const listos = !!(p.localId && p.visitanteId);

  // Si un cruce ya jugado no coincide con lo que dice su origen (ej: se corrigió la semi)
  const avisos = [];
  if (tieneResultado(p)) {
    for (const lado of ["local", "visitante"]) {
      const o = origenDe(p, lado);
      if (!o || o.tipo === "club") continue;
      const debe = clubDeOrigen(o, { ...ctx, ramas });
      if (debe && debe !== p[lado + "Id"]) avisos.push(`Según ${textoOrigen(o, { ...ctx, ramas })}, acá va ${club(debe)?.nombre || "otro club"}.`);
    }
  }

  let detalle = "";
  if (r.completo && r.ganadorId) {
    if (r.pen) detalle = `por penales ${r.pen.l}-${r.pen.v}${r.pen.cat ? ` (${r.pen.cat})` : ""}`;
    else if (ctx.esModoClub && r.l === r.v) detalle = `por goles a favor (${r.gfL}-${r.gfV})`;
    else if (p.idaVuelta) detalle = ctx.esModoClub ? `global ${r.l}-${r.v} pts` : `global ${r.l}-${r.v}`;
  }

  return (
    <div style={{ background: "#fff", borderRadius: 10, border: "1px solid #e5e7eb", overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 10px", background: "#f0fdf4", borderBottom: "1px solid #dcfce7" }}>
        <span style={{ flex: 1, fontSize: 11, fontWeight: 700, color: "#166534", textTransform: "uppercase", letterSpacing: 0.4 }}>
          {nombre}{p.idaVuelta ? " · ida y vuelta" : ""}
        </span>
        {puedeArmar && <>
          <button onClick={onEditar} style={{ ...btnIcono, padding: "2px 7px", fontSize: 12 }} title="Editar cruce"><Ic n="lapiz" /></button>
          <button onClick={onBorrar} style={{ ...btnIcono, padding: "2px 7px", fontSize: 12, color: "#ef4444" }} title="Borrar cruce">✕</button>
        </>}
      </div>
      <FilaPierna p={p} pierna="ida" clubes={clubes} ctx={ctx} ganadorId={r.ganadorId}
        onClick={listos && puedeResultados ? () => onResultado("ida") : null} />
      {p.idaVuelta && <>
        <div style={{ height: 1, background: "#f3f4f6" }} />
        <FilaPierna p={p} pierna="vuelta" clubes={clubes} ctx={ctx} ganadorId={r.ganadorId}
          onClick={listos && puedeResultados ? () => onResultado("vuelta") : null} />
      </>}
      {!listos && (
        <div style={{ padding: "6px 10px", fontSize: 11, color: "#9ca3af", borderTop: "1px solid #f3f4f6" }}>
          {[origenDe(p, "local"), origenDe(p, "visitante")].some(o => !o || o.tipo === "pendiente")
            ? <>Falta elegir los clubes: tocá <Ic n="lapiz" /> cuando se sepa o se sortee.</>
            : "Los clubes se completan solos cuando se sepa quién juega."}
        </div>
      )}
      {r.completo && r.ganadorId && (
        <div style={{ padding: "7px 10px", fontSize: 12, fontWeight: 700, color: "#166534", background: "#f0fdf4", borderTop: "1px solid #dcfce7" }}>
          ✓ Pasa {nomGanador}{detalle && <span style={{ fontWeight: 500, color: "#4b5563" }}> · {detalle}</span>}
        </div>
      )}
      {r.falta && (
        <div style={{ padding: "7px 10px", fontSize: 12, fontWeight: 600, color: "#92400e", background: "#fffbeb", borderTop: "1px solid #fde68a" }}><Ic n="alerta" /> {r.falta}</div>
      )}
      {avisos.map(a => (
        <div key={a} style={{ padding: "7px 10px", fontSize: 12, color: "#991b1b", background: "#fef2f2", borderTop: "1px solid #fecaca" }}><Ic n="alerta" /> {a}</div>
      ))}
    </div>
  );
}

function FilaPierna({ p, pierna, clubes, ctx, ganadorId, onClick }) {
  const ancho = useAncho();
  const vuelta = pierna === "vuelta";
  const ladoA = vuelta ? "visitante" : "local";   // el que juega de local en esta pierna
  const ladoB = vuelta ? "local" : "visitante";
  const idA = p[ladoA + "Id"], idB = p[ladoB + "Id"];
  const clubA = clubes.find(c => c.docId === idA), clubB = clubes.find(c => c.docId === idB);
  const nomA = clubA?.nombre || p[ladoA + "Nombre"] || "A definir";
  const nomB = clubB?.nombre || p[ladoB + "Nombre"] || "A definir";
  const jugado = vuelta ? p.jugadoVuelta : p.jugado;
  const fecha = textoDia(vuelta ? p.diaVuelta : p.dia, vuelta ? p.horaVuelta : p.hora, vuelta ? p.canchaVuelta : p.cancha);

  let centro;
  if (!jugado) centro = <span style={{ fontSize: 12, color: "#9ca3af" }}>vs</span>;
  else if (ctx.esModoClub) {
    const cr = vuelta ? p.catResultadosVuelta : p.catResultados;
    const { a, b, gfA, gfB } = puntosPierna(cr, ctx.pV, ctx.pE);
    const pen = Object.values(cr || {}).find(x => x.tienePenales && x.penalesLocal != null);
    centro = (
      <div style={{ textAlign: "center", lineHeight: 1.2 }}>
        <div style={{ fontWeight: 800, fontSize: 15 }}>{a} - {b}<span style={{ fontSize: 10, fontWeight: 600, color: "#6b7280" }}> pts</span></div>
        <div style={{ fontSize: 10, color: "#6b7280" }}>GF {gfA} - {gfB}</div>
        {pen && <div style={{ fontSize: 10, color: "#6b7280" }}>Pen {pen.penalesLocal}-{pen.penalesVisitante} {pen.nombre}</div>}
      </div>
    );
  } else {
    const gA = vuelta ? p.golesLocalVuelta : p.golesLocal, gB = vuelta ? p.golesVisitanteVuelta : p.golesVisitante;
    const pen = vuelta ? p.tienePenalesVuelta : p.tienePenales;
    centro = (
      <div style={{ textAlign: "center", lineHeight: 1.2 }}>
        <div style={{ fontWeight: 800, fontSize: 16 }}>{gA} - {gB}</div>
        {pen && <div style={{ fontSize: 10, color: "#6b7280" }}>({vuelta ? p.penalesLocalVuelta : p.penalesLocal}-{vuelta ? p.penalesVisitanteVuelta : p.penalesVisitante} pen)</div>}
      </div>
    );
  }

  const nombreEstilo = (id, club) => ({
    fontSize: 13, fontWeight: ganadorId && ganadorId === id ? 800 : 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
    color: !id ? "#9ca3af" : ganadorId && ganadorId === id ? "#166534" : "#111827", fontStyle: !club && !id ? "italic" : "normal",
  });

  const pie = (p.idaVuelta || fecha) && (
    <div style={{ fontSize: 11, color: "#6b7280", marginTop: 4, paddingLeft: ancho ? 36 : 32 }}>
      {p.idaVuelta && <b style={{ fontWeight: 600 }}>{vuelta ? "Vuelta" : "Ida"}</b>}
      {p.idaVuelta && fecha && " · "}{fecha}
    </div>
  );

  // Celular: un club por renglón con su resultado a la derecha
  if (!ancho) {
    let marcador = [null, null];
    if (jugado && ctx.esModoClub) {
      const cr = vuelta ? p.catResultadosVuelta : p.catResultados;
      const t = puntosPierna(cr, ctx.pV, ctx.pE);
      const pen = Object.values(cr || {}).find(x => x.tienePenales && x.penalesLocal != null);
      marcador = [[t.a, t.gfA, pen?.penalesLocal], [t.b, t.gfB, pen?.penalesVisitante]].map(([pts, gf, pe]) => (
        <span style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
          {pe != null && <span style={{ fontSize: 10, color: "#6b7280" }}>pen {pe}</span>}
          <span style={{ fontSize: 10, color: "#6b7280" }}>GF {gf}</span>
          <span style={{ fontWeight: 800, fontSize: 15, minWidth: 20, textAlign: "right" }}>{pts}</span>
        </span>
      ));
    } else if (jugado) {
      const gs = vuelta ? [p.golesLocalVuelta, p.golesVisitanteVuelta] : [p.golesLocal, p.golesVisitante];
      const ps = (vuelta ? p.tienePenalesVuelta : p.tienePenales) ? (vuelta ? [p.penalesLocalVuelta, p.penalesVisitanteVuelta] : [p.penalesLocal, p.penalesVisitante]) : [null, null];
      marcador = gs.map((g, i) => (
        <span style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
          {ps[i] != null && <span style={{ fontSize: 10, color: "#6b7280" }}>pen {ps[i]}</span>}
          <span style={{ fontWeight: 800, fontSize: 15, minWidth: 20, textAlign: "right" }}>{g}</span>
        </span>
      ));
    }
    return (
      <div onClick={onClick || undefined} style={{ padding: "8px 10px", cursor: onClick ? "pointer" : "default", display: "flex", gap: 6, alignItems: "center" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 5 }}>
          {[[idA, clubA, nomA, marcador[0]], [idB, clubB, nomB, marcador[1]]].map(([id, club, nom, m], i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <LogoClub club={club} nombre={nom} size={24} />
              <div style={{ ...nombreEstilo(id, club), flex: 1, minWidth: 0 }}>{nom}</div>
              {m}
            </div>
          ))}
          {jugado && ctx.esModoClub && <div style={{ fontSize: 10, color: "#9ca3af", textAlign: "right" }}>puntos</div>}
          {pie}
        </div>
        {onClick && <span style={{ fontSize: 13, color: "#9ca3af" }}>›</span>}
      </div>
    );
  }

  return (
    <div onClick={onClick || undefined} style={{ padding: "8px 10px", cursor: onClick ? "pointer" : "default" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <LogoClub club={clubA} nombre={nomA} size={28} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={nombreEstilo(idA, clubA)}>{nomA}</div>
        </div>
        <div style={{ minWidth: 64, display: "flex", justifyContent: "center" }}>{centro}</div>
        <div style={{ flex: 1, minWidth: 0, textAlign: "right" }}>
          <div style={nombreEstilo(idB, clubB)}>{nomB}</div>
        </div>
        <LogoClub club={clubB} nombre={nomB} size={28} />
        {onClick && <span style={{ fontSize: 13, color: "#9ca3af" }}>›</span>}
      </div>
      {pie}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Vista Llave: una columna por ronda; cada cruce se ubica a la altura de los
// cruces que le dan sus clubes ("Ganador …") y una línea los une.
const LL = { W: 176, H: 66, GX: 44, GY: 14, TOP: 26 };

function VistaLlave({ ramas, ctx, clubes, onAbrir }) {
  const ancho = useAncho();
  const W = ancho ? LL.W : 150;
  const pos = {};
  const cajas = [];
  let previa = [];
  ramas.forEach((rama, c) => {
    let libre = LL.TOP;
    const actual = rama.partidos || [];
    const ys = [];
    actual.forEach((p, i) => {
      const feeders = [p.origenLocal, p.origenVisitante].filter(o => o?.tipo === "ganador").map(o => pos[o.partidoId]).filter(Boolean);
      // Sin ganadores predefinidos (ronda que se sortea): a la altura del par de la ronda anterior
      const par = previa.length === actual.length * 2 ? [previa[2 * i], previa[2 * i + 1]] : null;
      let y = feeders.length ? feeders.reduce((s, f) => s + f.y, 0) / feeders.length
        : par ? (par[0] + par[1]) / 2 : libre;
      ys.push(y);
      if (y < libre) y = libre;
      pos[p.id] = { x: c * (W + LL.GX), y };
      cajas.push({ p, rama, x: c * (W + LL.GX), y });
      libre = y + LL.H + LL.GY;
      ys[ys.length - 1] = y;
    });
    previa = ys;
  });
  const lineas = [];
  for (const { p, x, y } of cajas) {
    for (const o of [p.origenLocal, p.origenVisitante]) {
      const f = o?.tipo === "ganador" && pos[o.partidoId];
      if (!f) continue;
      const x1 = f.x + W, y1 = f.y + LL.H / 2, y2 = y + LL.H / 2, xm = x1 + LL.GX / 2;
      lineas.push(`M${x1} ${y1} H${xm} V${y2} H${x}`);
    }
  }
  const alto = Math.max(LL.TOP + LL.H, ...cajas.map(c => c.y + LL.H)) + 4;
  const largo = Math.max(W, ramas.length * (W + LL.GX) - LL.GX);

  if (!cajas.length) return <div style={{ fontSize: 13, color: "#9ca3af" }}>Todavía no hay cruces para dibujar la llave.</div>;

  return (
    <div style={{ overflowX: "auto", paddingBottom: 4 }}>
      <div style={{ position: "relative", width: largo, height: alto }}>
        <svg width={largo} height={alto} style={{ position: "absolute", left: 0, top: 0 }}>
          {lineas.map((d, i) => <path key={i} d={d} fill="none" stroke="#86b9a0" strokeWidth="2" />)}
        </svg>
        {ramas.map((rama, c) => (
          <div key={rama.docId} style={{ position: "absolute", left: c * (W + LL.GX), top: 0, width: W, fontSize: 12, fontWeight: 700, color: "#166534",
            whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{rama.nombre}</div>
        ))}
        {cajas.map(({ p, rama, x, y }) => (
          <CajaLlave key={p.id} p={p} ctx={ctx} clubes={clubes} style={{ left: x, top: y, width: W, height: LL.H }}
            onClick={() => onAbrir(rama.docId, p.id)} />
        ))}
      </div>
    </div>
  );
}

function CajaLlave({ p, ctx, clubes, style, onClick }) {
  const r = resultadoCruce(p, ctx);
  const filas = [["local", r.l, r.pen?.l], ["visitante", r.v, r.pen?.v]];
  const final = r.completo && r.ganadorId;
  return (
    <div onClick={onClick} title={p.idaVuelta ? "Ida y vuelta (global)" : ""}
      style={{ position: "absolute", ...style, background: "#fff", borderRadius: 10, cursor: "pointer", boxSizing: "border-box",
        border: final ? "1.5px solid #86efac" : "1px solid #e5e7eb", boxShadow: "0 1px 4px rgba(0,0,0,0.07)",
        display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 8px" }}>
      {filas.map(([lado, valor, pen], i) => {
        const id = p[lado + "Id"];
        const club = clubes.find(c => c.docId === id);
        const nom = club?.nombre || p[lado + "Nombre"] || "A definir";
        const gana = final && r.ganadorId === id;
        const pierde = final && r.ganadorId !== id;
        return (
          <div key={lado} style={{ display: "flex", alignItems: "center", gap: 6, height: 28, borderTop: i ? "1px solid #f3f4f6" : "none" }}>
            <LogoClub club={club} nombre={nom} size={20} />
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12,
              fontWeight: gana ? 800 : 600, color: !id ? "#9ca3af" : pierde ? "#9ca3af" : "#111827", fontStyle: id ? "normal" : "italic" }}>{nom}</span>
            {pen != null && <span style={{ fontSize: 10, color: "#6b7280" }}>({pen})</span>}
            {r.empezado && <span style={{ fontSize: 14, fontWeight: 800, color: pierde ? "#9ca3af" : "#111827", minWidth: 14, textAlign: "right" }}>{valor}</span>}
          </div>
        );
      })}
    </div>
  );
}

function LogoClub({ club, nombre, size = 28 }) {
  if (club?.logoUrl) {
    return <img src={club.logoUrl} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: "1.5px solid #dcfce7" }} />;
  }
  const ini = club ? (nombre || "").split(" ").filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("") : "?";
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.36, fontWeight: 700, background: club ? "#f0fdf4" : "#f3f4f6", color: club ? "#166534" : "#9ca3af",
      border: club ? "1.5px solid #dcfce7" : "1.5px dashed #d1d5db" }}>
      {ini}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
function ModalArmarLlave({ onArmar, onCerrar }) {
  const [n, setN] = useState(8);
  const [tercer, setTercer] = useState(false);
  const [sorteo, setSorteo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const rondas = { 32: "16avos → Octavos → Cuartos → Semifinal → Final", 16: "Octavos → Cuartos → Semifinal → Final", 8: "Cuartos → Semifinal → Final", 4: "Semifinal → Final", 2: "Final" };
  const opcion = (activo, titulo, texto, onClick) => (
    <button onClick={onClick} style={{ textAlign: "left", border: activo ? "2px solid #16a34a" : "1px solid #e5e7eb", background: activo ? "#f0fdf4" : "#fff",
      borderRadius: 10, padding: "10px 12px", cursor: "pointer" }}>
      <div style={{ fontWeight: 700, fontSize: 13, color: "#1a3a2a" }}>{titulo}</div>
      <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>{texto}</div>
    </button>
  );
  return (
    <Modal titulo="Armar llave completa" onClose={onCerrar}>
      <Campo label="¿Cuántos clubes empiezan?">
        <div style={{ display: "flex", gap: 6 }}>
          {[32, 16, 8, 4, 2].map(k => (
            <button key={k} onClick={() => setN(k)} style={{ flex: 1, padding: "9px 0", borderRadius: 10, border: "none", cursor: "pointer", fontWeight: 700,
              background: n === k ? "#1a3a2a" : "#f0fdf4", color: n === k ? "#fff" : "#1a3a2a" }}>{k}</button>
          ))}
        </div>
        <div style={{ fontSize: 12, color: "#6b7280", marginTop: 6 }}>{rondas[n]}</div>
      </Campo>
      {n > 2 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {opcion(!sorteo, "Cruces armados de entrada", "Cada ronda junta a los ganadores: Ganador 1 vs Ganador 2, y así. La llave dibuja el camino.", () => setSorteo(false))}
          {opcion(sorteo, "Se sortea en cada ronda", "Las rondas siguientes quedan \"A sortear\", sin líneas, y después del sorteo editás cada cruce. La Final queda armada con los ganadores de las semis.", () => setSorteo(true))}
        </div>
      )}
      {n > 2 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Switch value={tercer} onChange={() => setTercer(v => !v)} />
          <span style={{ fontSize: 13, color: "#374151" }}>Partido por el tercer puesto (perdedores de las semis)</span>
        </div>
      )}
      <div style={{ fontSize: 12, color: "#6b7280" }}>
        Los cruces de la primera ronda quedan "A definir": los completás con <Ic n="lapiz" /> (a mano, por sorteo o con el puesto de cada grupo).
        Después podés cambiar cualquier cruce, o agregar a mano una ronda antes (un repechaje) y subirla con ↑.
      </div>
      <BtnPrimary disabled={guardando} fullWidth onClick={async () => { setGuardando(true); await onArmar({ n, tercerPuesto: n > 2 && tercer, sorteo: n > 2 && sorteo }); }}>
        {guardando ? "Armando..." : "Armar llave"}
      </BtnPrimary>
    </Modal>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Crear / editar un cruce: clubes elegidos a mano o predefinidos
function ModalCruce({ inicial, rama, ramas, clubes, grupos, tablasGrupo, ctx, onGuardar, onCerrar }) {
  const conResultado = inicial ? tieneResultado(inicial) : false;
  const [kL, setKL] = useState(inicial ? claveOrigen(origenDe(inicial, "local")) : "");
  const [kV, setKV] = useState(inicial ? claveOrigen(origenDe(inicial, "visitante")) : "");
  const [idaVuelta, setIdaVuelta] = useState(inicial?.idaVuelta || false);
  const [f, setF] = useState({
    dia: inicial?.dia || "", hora: inicial?.hora || "", cancha: inicial?.cancha || "",
    diaVuelta: inicial?.diaVuelta || "", horaVuelta: inicial?.horaVuelta || "", canchaVuelta: inicial?.canchaVuelta || "",
  });
  const [guardando, setGuardando] = useState(false);
  const campo = k => e => setF(prev => ({ ...prev, [k]: e.target.value }));

  // Lo que ya usan los otros cruces de esta ronda
  const usadas = new Set((rama.partidos || []).filter(p => p.id !== inicial?.id)
    .flatMap(p => [claveOrigen(origenDe(p, "local")), claveOrigen(origenDe(p, "visitante"))]));
  const otrasRamas = ramas.filter(r => r.docId !== rama.docId && (r.partidos || []).length);
  // Los que ganaron la ronda anterior van primero, marcados
  const iRama = ramas.findIndex(r => r.docId === rama.docId);
  const pasaron = new Set(iRama > 0 ? (ramas[iRama - 1].partidos || []).map(p => resultadoCruce(p, ctx).ganadorId).filter(Boolean) : []);
  const clubesOrden = [...clubes.filter(c => pasaron.has(c.docId)), ...clubes.filter(c => !pasaron.has(c.docId))];

  function opciones(otra) {
    const ok = k => k.startsWith("p:") || (k !== otra && !usadas.has(k));
    return (
      <>
        <option value="">Elegí…</option>
        <optgroup label="Club (a mano o por sorteo)">
          {clubesOrden.filter(c => ok(`c:${c.docId}`)).map(c => <option key={c.docId} value={`c:${c.docId}`}>{c.nombre}{pasaron.has(c.docId) ? " ✓ pasó" : ""}</option>)}
        </optgroup>
        <optgroup label="Todavía sin definir">
          <option value="p:A sortear">A sortear</option>
          <option value="p:A definir">A definir</option>
        </optgroup>
        {grupos.map(g => (
          <optgroup key={g.id} label={`Puesto en ${g.nombre}`}>
            {(g.clubes || []).map((_, i) => `g:${g.id}:${i + 1}`).filter(ok).map(k => (
              <option key={k} value={k}>{k.split(":")[2]}º {g.nombre}</option>
            ))}
          </optgroup>
        ))}
        {otrasRamas.map(r => (
          <optgroup key={r.docId} label={`De ${r.nombre}`}>
            {(r.partidos || []).flatMap(p => [
              { k: `w:${r.docId}:${p.id}`, t: `Ganador ${nombreCruce(ramas, r.docId, p.id)}` },
              { k: `l:${r.docId}:${p.id}`, t: `Perdedor ${nombreCruce(ramas, r.docId, p.id)}` },
            ]).filter(x => ok(x.k)).map(x => <option key={x.k} value={x.k}>{x.t}</option>)}
          </optgroup>
        ))}
      </>
    );
  }

  const ayuda = k => {
    if (!k || k.startsWith("c:")) return "";
    if (k.startsWith("p:")) return "Cuando se sepa, editá el cruce y elegí el club.";
    const o = origenDeClave(k);
    const id = clubDeOrigen(o, { ...ctx, grupos, tablasGrupo, ramas });
    if (id) return `Hoy: ${clubes.find(c => c.docId === id)?.nombre || "?"}`;
    return o.tipo === "grupo" ? "Se completa cuando termine el grupo." : "Se completa cuando se cargue ese resultado.";
  };

  async function guardar() {
    if (!kL || !kV || (kL === kV && !kL.startsWith("p:"))) return;
    setGuardando(true);
    const base = inicial || {
      id: crypto.randomUUID(),
      jugado: false, golesLocal: null, golesVisitante: null,
      jugadoVuelta: false, golesLocalVuelta: null, golesVisitanteVuelta: null,
    };
    const p = { ...base, idaVuelta, ...f };
    if (!idaVuelta) { p.diaVuelta = ""; p.horaVuelta = ""; p.canchaVuelta = ""; }
    if (!conResultado) {
      for (const [lado, k] of [["local", kL], ["visitante", kV]]) {
        const o = origenDeClave(k);
        p[lado === "local" ? "origenLocal" : "origenVisitante"] = o;
        if (o.tipo === "club") {
          p[lado + "Id"] = o.clubId;
          p[lado + "Nombre"] = clubes.find(c => c.docId === o.clubId)?.nombre || "";
        } else {
          p[lado + "Id"] = "";
          p[lado + "Nombre"] = textoOrigen(o, { grupos, ramas });
        }
      }
    }
    await onGuardar(p);
  }

  const fila = { display: "grid", gridTemplateColumns: "1.3fr 1fr 1.3fr", gap: 8 };

  return (
    <Modal titulo={inicial ? "Editar cruce" : "Nuevo cruce"} onClose={onCerrar}>
      {conResultado && (
        <div style={{ fontSize: 12, color: "#92400e", background: "#fffbeb", borderRadius: 8, padding: "8px 10px" }}>
          Este cruce tiene resultado: para cambiar los clubes, primero sacá el resultado. Sí podés cambiar día, hora y cancha.
        </div>
      )}
      <Campo label="Local">
        <SelectAdmin value={kL} onChange={e => setKL(e.target.value)} disabled={conResultado} style={{ width: "100%" }}>{opciones(kV)}</SelectAdmin>
        {ayuda(kL) && <div style={{ fontSize: 11, color: "#6b7280", marginTop: 4 }}>{ayuda(kL)}</div>}
      </Campo>
      <Campo label="Visitante">
        <SelectAdmin value={kV} onChange={e => setKV(e.target.value)} disabled={conResultado} style={{ width: "100%" }}>{opciones(kL)}</SelectAdmin>
        {ayuda(kV) && <div style={{ fontSize: 11, color: "#6b7280", marginTop: 4 }}>{ayuda(kV)}</div>}
      </Campo>
      <div style={{ display: "flex", alignItems: "center", gap: 8, opacity: conResultado ? 0.5 : 1 }}>
        <Switch value={idaVuelta} onChange={() => !conResultado && setIdaVuelta(v => !v)} />
        <span style={{ fontSize: 13, color: "#374151" }}>Ida y vuelta</span>
      </div>
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: "#374151", marginBottom: 6 }}>{idaVuelta ? "Ida" : "Cuándo y dónde"} <span style={{ fontWeight: 400, color: "#9ca3af" }}>(opcional)</span></div>
        <div style={fila}>
          <InputAdmin type="date" value={f.dia} onChange={campo("dia")} />
          <InputAdmin type="time" value={f.hora} onChange={campo("hora")} />
          <InputAdmin placeholder="Cancha" value={f.cancha} onChange={campo("cancha")} />
        </div>
      </div>
      {idaVuelta && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#374151", marginBottom: 6 }}>Vuelta <span style={{ fontWeight: 400, color: "#9ca3af" }}>(opcional)</span></div>
          <div style={fila}>
            <InputAdmin type="date" value={f.diaVuelta} onChange={campo("diaVuelta")} />
            <InputAdmin type="time" value={f.horaVuelta} onChange={campo("horaVuelta")} />
            <InputAdmin placeholder="Cancha" value={f.canchaVuelta} onChange={campo("canchaVuelta")} />
          </div>
        </div>
      )}
      <BtnPrimary onClick={guardar} disabled={guardando || !kL || !kV || (kL === kV && !kL.startsWith("p:"))} fullWidth>
        {guardando ? "Guardando..." : inicial ? "Guardar cambios" : "Agregar cruce"}
      </BtnPrimary>
    </Modal>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Resultado de una pierna. En modo Club se carga por categoría.
function ModalResultado({ partido, pierna, clubes, categorias, ctx, onGuardar, onGuardarSinCerrar, onCerrar }) {
  const vuelta = pierna === "vuelta";
  const sufijo = vuelta ? "Vuelta" : "";
  const jugadoInicial = !!(vuelta ? partido.jugadoVuelta : partido.jugado);
  const idA = vuelta ? partido.visitanteId : partido.localId;
  const idB = vuelta ? partido.localId : partido.visitanteId;
  const clubA = clubes.find(c => c.docId === idA), clubB = clubes.find(c => c.docId === idB);
  const nomA = clubA?.nombre || (vuelta ? partido.visitanteNombre : partido.localNombre);
  const nomB = clubB?.nombre || (vuelta ? partido.localNombre : partido.visitanteNombre);
  const s = v => (v == null ? "" : String(v));

  const [filas, setFilas] = useState(() => {
    if (ctx.esModoClub) {
      const ex = vuelta ? partido.catResultadosVuelta : partido.catResultados;
      return Object.fromEntries(categorias.map(c => {
        const r = ex?.[c.docId];
        return [c.docId, { gL: s(r?.golesLocal), gV: s(r?.golesVisitante), pen: !!r?.tienePenales, pL: s(r?.penalesLocal), pV: s(r?.penalesVisitante) }];
      }));
    }
    return { unica: {
      gL: s(partido["golesLocal" + sufijo]), gV: s(partido["golesVisitante" + sufijo]),
      pen: !!partido["tienePenales" + sufijo], pL: s(partido["penalesLocal" + sufijo]), pV: s(partido["penalesVisitante" + sufijo]),
    } };
  });
  const [guardando, setGuardando] = useState(false);
  const [golesDe, setGolesDe] = useState(null); // categoría (o "unica") cuya ventana de goles y tarjetas está abierta
  const set = (id, k, v) => setFilas(prev => ({ ...prev, [id]: { ...prev[id], [k]: v } }));
  const claveCat = vuelta ? "catResultadosVuelta" : "catResultados";

  // Goles, tarjetas y refuerzos guardados de una categoría (o del partido en modo Categoría)
  function extrasDe(id) {
    if (ctx.esModoClub) {
      const r = partido[claveCat]?.[id];
      return r ? { goles: r.goles || [], tarjetas: r.tarjetas || [], refuerzos: r.refuerzos || [], gL: r.golesLocal, gV: r.golesVisitante } : null;
    }
    if (!jugadoInicial) return null;
    return { goles: partido["goles" + sufijo] || [], tarjetas: partido["tarjetas" + sufijo] || [], refuerzos: partido["refuerzos" + sufijo] || [],
      gL: partido["golesLocal" + sufijo], gV: partido["golesVisitante" + sufijo] };
  }

  async function guardarExtras(id, extras) {
    const p = { ...partido };
    if (ctx.esModoClub) p[claveCat] = { ...(p[claveCat] || {}), [id]: { ...(p[claveCat]?.[id] || {}), ...extras } };
    else Object.assign(p, { ["goles" + sufijo]: extras.goles, ["tarjetas" + sufijo]: extras.tarjetas, ["refuerzos" + sufijo]: extras.refuerzos });
    await onGuardarSinCerrar(p);
    setGolesDe(null);
  }

  // Arma el partido con lo cargado en esta pierna
  function armar(jugado) {
    const p = { ...partido };
    if (!jugado) {
      p["jugado" + sufijo] = false;
      if (ctx.esModoClub) {
        p[vuelta ? "catResultadosVuelta" : "catResultados"] = null;
        Object.assign(p, vuelta ? { ptsLocalVuelta: null, ptsVisVuelta: null, gfLocalVuelta: null, gfVisVuelta: null } : { ptsLocal: null, ptsVis: null, gfLocal: null, gfVis: null });
      } else {
        Object.assign(p, { ["golesLocal" + sufijo]: null, ["golesVisitante" + sufijo]: null, ["tienePenales" + sufijo]: false, ["penalesLocal" + sufijo]: null, ["penalesVisitante" + sufijo]: null });
      }
      return p;
    }
    p["jugado" + sufijo] = true;
    if (ctx.esModoClub) {
      const catRes = {};
      for (const c of categorias) {
        const r = filas[c.docId];
        if (r.gL === "" || r.gV === "") continue;
        const conPen = r.pen && r.pL !== "" && r.pV !== "";
        const ex = partido[claveCat]?.[c.docId];
        catRes[c.docId] = { goles: ex?.goles || [], tarjetas: ex?.tarjetas || [], refuerzos: ex?.refuerzos || [], nombre: c.nombre, golesLocal: Number(r.gL), golesVisitante: Number(r.gV), tienePenales: conPen,
          penalesLocal: conPen ? Number(r.pL) : null, penalesVisitante: conPen ? Number(r.pV) : null };
      }
      const t = puntosPierna(catRes, ctx.pV, ctx.pE);
      p[vuelta ? "catResultadosVuelta" : "catResultados"] = catRes;
      Object.assign(p, vuelta ? { ptsLocalVuelta: t.a, ptsVisVuelta: t.b, gfLocalVuelta: t.gfA, gfVisVuelta: t.gfB } : { ptsLocal: t.a, ptsVis: t.b, gfLocal: t.gfA, gfVis: t.gfB });
    } else {
      const r = filas.unica;
      const conPen = r.pen && r.pL !== "" && r.pV !== "";
      Object.assign(p, { ["golesLocal" + sufijo]: Number(r.gL), ["golesVisitante" + sufijo]: Number(r.gV), ["tienePenales" + sufijo]: conPen,
        ["penalesLocal" + sufijo]: conPen ? Number(r.pL) : null, ["penalesVisitante" + sufijo]: conPen ? Number(r.pV) : null });
    }
    return p;
  }

  const ids = ctx.esModoClub ? categorias.map(c => c.docId) : ["unica"];
  const algunaCargada = ids.some(id => filas[id].gL !== "" && filas[id].gV !== "");
  const incompleta = ids.some(id => (filas[id].gL === "") !== (filas[id].gV === ""));
  const vista = algunaCargada && !incompleta ? resultadoCruce(armar(true), ctx) : null;
  const nomDe = id => clubes.find(c => c.docId === id)?.nombre || (id === partido.localId ? partido.localNombre : partido.visitanteNombre);

  async function toggleJugado() {
    if (guardando) return;
    if (!jugadoInicial && (!algunaCargada || incompleta)) return;
    setGuardando(true);
    await onGuardar(armar(!jugadoInicial));
  }

  const inputGol = { width: 56, textAlign: "center", fontSize: 20, fontWeight: 700, padding: "4px 0" };
  const inputPen = { width: 48, textAlign: "center", fontSize: 16, fontWeight: 700, padding: "4px 0" };

  return (
    <Modal titulo={partido.idaVuelta ? `Resultado – ${vuelta ? "Vuelta" : "Ida"}` : "Resultado"} onClose={onCerrar}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 8, borderBottom: "1px solid #f0fdf4" }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
          <LogoClub club={clubA} nombre={nomA} size={36} />
          <div style={{ fontSize: 12, fontWeight: 700, color: "#1a3a2a", textAlign: "center" }}>{nomA}</div>
        </div>
        <div style={{ fontSize: 13, fontWeight: 600, color: "#9ca3af" }}>vs</div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
          <LogoClub club={clubB} nombre={nomB} size={36} />
          <div style={{ fontSize: 12, fontWeight: 700, color: "#1a3a2a", textAlign: "center" }}>{nomB}</div>
        </div>
      </div>

      {ids.map(id => {
        const r = filas[id];
        const cat = categorias?.find(c => c.docId === id);
        return (
          <div key={id} style={{ borderTop: ctx.esModoClub ? "1px solid #f0fdf4" : "none", paddingTop: ctx.esModoClub ? 8 : 0 }}>
            {cat && <div style={{ fontSize: 11, fontWeight: 700, color: "#16a34a", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{cat.nombre}</div>}
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: ctx.esModoClub ? "flex-start" : "center" }}>
              <InputAdmin type="number" min="0" value={r.gL} onChange={e => set(id, "gL", e.target.value)} style={inputGol} />
              <span style={{ fontSize: 18, color: "#9ca3af", fontWeight: 700 }}>-</span>
              <InputAdmin type="number" min="0" value={r.gV} onChange={e => set(id, "gV", e.target.value)} style={inputGol} />
              <div style={{ display: "flex", alignItems: "center", gap: 5, marginLeft: 6 }}>
                <Switch value={r.pen} onChange={() => set(id, "pen", !r.pen)} />
                <span style={{ fontSize: 11, color: "#6b7280" }}>Penales</span>
                {r.pen && <>
                  <InputAdmin type="number" min="0" value={r.pL} onChange={e => set(id, "pL", e.target.value)} style={inputPen} />
                  <span style={{ color: "#9ca3af", fontWeight: 700 }}>-</span>
                  <InputAdmin type="number" min="0" value={r.pV} onChange={e => set(id, "pV", e.target.value)} style={inputPen} />
                </>}
              </div>
            </div>
            {jugadoInicial && extrasDe(id) && (() => {
              const x = extrasDe(id);
              const n = t => x.tarjetas.filter(y => y.tipo === t).length;
              const goles = x.goles.filter(g => !g.enContra).reduce((s, g) => s + (g.cantidad || 1), 0);
              return (
                <button onClick={() => setGolesDe(id)} style={{ marginTop: 6, background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "5px 10px", fontSize: 12, fontWeight: 600, color: "#166534", cursor: "pointer" }}>
                  <Ic n="pelota" /> <Ic n="amarilla" /> Goles y tarjetas
                  {(goles || x.tarjetas.length) ? <span style={{ fontWeight: 500, color: "#6b7280" }}> · {goles > 0 && <><Ic n="pelota" /> {goles}</>}{["amarilla", "roja", "azul"].map(t => n(t) > 0 && <span key={t}> <Ic n={t} /> {n(t)}</span>)}</span> : null}
                </button>
              );
            })()}
          </div>
        );
      })}

      {ctx.esModoClub && (
        <div style={{ fontSize: 11, color: "#9ca3af" }}>
          Los penales no suman puntos: solo definen el cruce si quedan iguales en puntos y goles a favor.
        </div>
      )}

      {vista && (
        <div style={{ fontSize: 13, background: "#f9fafb", borderRadius: 8, padding: "8px 12px", display: "flex", flexDirection: "column", gap: 3 }}>
          {ctx.esModoClub && (
            <div style={{ color: "#374151" }}>
              {partido.idaVuelta ? "Global" : "Total"}: <b>{nomDe(partido.localId)} {vista.l}</b> - <b>{vista.v} {nomDe(partido.visitanteId)}</b> pts · GF {vista.gfL}-{vista.gfV}
            </div>
          )}
          {!ctx.esModoClub && partido.idaVuelta && (
            <div style={{ color: "#374151" }}>Global: <b>{nomDe(partido.localId)} {vista.l}</b> - <b>{vista.v} {nomDe(partido.visitanteId)}</b></div>
          )}
          {vista.completo && vista.ganadorId && <div style={{ color: "#166534", fontWeight: 700 }}>✓ Pasa {nomDe(vista.ganadorId)}{vista.pen ? " por penales" : ""}</div>}
          {vista.completo && vista.falta && <div style={{ color: "#92400e", fontWeight: 600 }}><Ic n="alerta" /> {vista.falta}</div>}
          {!vista.completo && <div style={{ color: "#6b7280" }}>Falta la {vuelta ? "ida" : "vuelta"} para saber quién pasa.</div>}
        </div>
      )}

      {!jugadoInicial && <div style={{ fontSize: 11, color: "#9ca3af" }}>Cuando lo marques como jugado vas a poder cargar los goles y las tarjetas.</div>}
      {golesDe && (() => {
        const x = extrasDe(golesDe);
        const virtual = { localId: idA, visitanteId: idB, localNombre: nomA, visitanteNombre: nomB,
          golesLocal: Number(x.gL) || 0, golesVisitante: Number(x.gV) || 0, goles: x.goles, tarjetas: x.tarjetas, refuerzos: x.refuerzos };
        return (
          <GolesModal partido={virtual} clubes={clubes} ligaId={ctx.ligaId} catId={ctx.esModoClub ? golesDe : ctx.catId}
            onGuardar={extras => guardarExtras(golesDe, extras)} onClose={() => setGolesDe(null)} />
        );
      })()}
      {jugadoInicial && (
        <BtnPrimary onClick={async () => { if (!algunaCargada || incompleta) return; setGuardando(true); await onGuardar(armar(true)); }}
          disabled={guardando || !algunaCargada || incompleta} fullWidth>Guardar corrección</BtnPrimary>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: "#f9fafb", borderRadius: 8 }}>
        <Switch value={jugadoInicial} onChange={toggleJugado} />
        <span style={{ fontSize: 14, fontWeight: 600, color: guardando ? "#9ca3af" : "#374151" }}>{guardando ? "Guardando..." : "Jugado"}</span>
      </div>
    </Modal>
  );
}
