// Ventana para cargar goles y tarjetas de un partido.
//
// Cada gol y cada tarjeta se guarda con el nombre ("Apellido, Nombre", que es lo que lee el sitio)
// y con jugadorId. Al abrir se busca al jugador primero por jugadorId y, para los partidos viejos,
// por nombre. Lo que no se encuentra (jugador renombrado, borrado o cambiado de categoría) se
// muestra aparte y se vuelve a guardar tal cual: nunca se pierde en silencio.
// "Gol en contra": equipo = el equipo al que le suma el gol (enContra: true). No es un jugador.
import { useState, useEffect, useContext } from "react";
import { collection, doc, getDocs, updateDoc, query, where, writeBatch } from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "../../firebase";
import { Modal, BtnPrimary, Campo, InputAdmin, Spinner } from "../AdminUI";
import { useReglasZona } from "../reglasZona";
import { buscarPorDni as fichasDelDni, crearEnLote } from "../jugadoresPrivado";
import { usePuedeAca, CompetenciaActualContext } from "../permisos";
import { Ic } from "../../Icono";

const VACIO = { goles: 0, amarilla: false, roja: false, azul: false };
const TARJETAS = [
  { tipo: "amarilla", nombre: "Amarilla" },
  { tipo: "roja",     nombre: "Roja" },
  { tipo: "azul",     nombre: "Azul" },
];
const nombreDe = j => `${j.apellido}, ${j.nombre}`;
const porApellido = (a, b) => (a.apellido || "").localeCompare(b.apellido || "");

function useAnchoModal() {
  const [ancho, setAncho] = useState(() => typeof window !== "undefined" && window.innerWidth >= 900);
  useEffect(() => {
    const f = () => setAncho(window.innerWidth >= 900);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return ancho;
}

export function GolesModal({ partido, clubes, ligaId, catId, onGuardar, onClose }) {
  // Goles con "goleadores", tarjetas con "tarjetas". Lo que no puede tocar se guarda tal como estaba.
  const puedeAca = usePuedeAca();
  const compActual = useContext(CompetenciaActualContext);
  const reglas = useReglasZona();
  const ancho = useAnchoModal();
  const puedeGoles    = puedeAca("goleadores");
  const puedeTarjetas = puedeAca("tarjetas");
  const lClub = clubes.find(c => c.docId === partido.localId);
  const vClub = clubes.find(c => c.docId === partido.visitanteId);
  const nom = { local: lClub?.nombre || partido.localNombre || "Local", visitante: vClub?.nombre || partido.visitanteNombre || "Visitante" };
  const resultado = { local: partido.golesLocal ?? 0, visitante: partido.golesVisitante ?? 0 };

  const [jugs,      setJugs]      = useState({ local: [], visitante: [] });
  const [stats,     setStats]     = useState({});                         // { docId: { goles, amarilla, roja, azul } }
  const [enContra,  setEnContra]  = useState({ local: 0, visitante: 0 });  // goles en contra que le suman a ese equipo
  const [sueltos,   setSueltos]   = useState([]);                         // goles/tarjetas de jugadores que no están en la lista
  const [refuerzos, setRefuerzos] = useState(() => (partido.refuerzos || []).map(r => ({ ...r })));
  const [inicial,   setInicial]   = useState("");
  const [lado,      setLado]      = useState("local");                    // pestaña en el celular
  const [busca,     setBusca]     = useState({ local: "", visitante: "" });
  const [dni,       setDni]       = useState({ local: "", visitante: "" });
  const [errorDni,  setErrorDni]  = useState({ local: "", visitante: "" });
  const [buscando,  setBuscando]  = useState("");
  const [formNuevoJug, setFormNuevoJug] = useState(null);
  const [guardandoJug, setGuardandoJug] = useState(false);
  const [cargando,  setCargando]  = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error,     setError]     = useState("");

  const hayAzul = reglas.usaTarjetaAzul || (partido.tarjetas || []).some(t => t.tipo === "azul");
  const tarjetasVisibles = TARJETAS.filter(t => t.tipo !== "azul" || hayAzul);

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    setCargando(true);
    try {
      const base = collection(db, "ligas", ligaId, "jugadores");
      const deClub = clubId => getDocs(query(base, where("clubId", "==", clubId), ...(catId ? [where("categoriaId", "==", catId)] : [])));
      const [lSnap, vSnap] = await Promise.all([deClub(partido.localId), deClub(partido.visitanteId)]);
      const listas = {
        local:     lSnap.docs.map(d => ({ docId: d.id, ...d.data() })),
        visitante: vSnap.docs.map(d => ({ docId: d.id, ...d.data() })),
      };
      (partido.refuerzos || []).forEach(r => {
        const l = listas[r.side === "local" ? "local" : "visitante"];
        if (!l.some(x => x.docId === r.docId)) l.push({ docId: r.docId, apellido: r.apellido, nombre: r.nombre, esRefuerzo: true });
      });

      const st = {};
      [...listas.local, ...listas.visitante].forEach(j => { st[j.docId] = { ...VACIO }; });
      const buscar = (equipo, item) => {
        const l = listas[equipo] || [];
        return (item.jugadorId && l.find(j => j.docId === item.jugadorId)) || l.find(j => nombreDe(j) === item.nombre);
      };
      const ec = { local: 0, visitante: 0 };
      const fuera = [];
      (partido.goles || []).forEach(g => {
        if (g.enContra) { ec[g.equipo] = (ec[g.equipo] || 0) + (g.cantidad || 1); return; }
        const j = buscar(g.equipo, g);
        if (j) st[j.docId].goles += (g.cantidad || 1);
        else fuera.push({ ...g, clase: "gol" });
      });
      (partido.tarjetas || []).forEach(t => {
        const j = buscar(t.equipo, t);
        if (j && ["amarilla", "roja", "azul"].includes(t.tipo)) st[j.docId][t.tipo] = true;
        else fuera.push({ ...t, clase: "tarjeta" });
      });

      // los que tienen algo cargado, primero (solo al abrir, para que la lista no salte mientras cargás)
      const algo = j => { const s = st[j.docId]; return s.goles > 0 || s.amarilla || s.roja || s.azul; };
      ["local", "visitante"].forEach(k => listas[k].sort((a, b) => (algo(b) - algo(a)) || porApellido(a, b)));

      setJugs(listas);
      setStats(st);
      setEnContra(ec);
      setSueltos(fuera);
      setInicial(JSON.stringify([st, ec, fuera, partido.refuerzos || []]));
    } finally {
      setCargando(false);
    }
  }

  const hayCambios = !cargando && inicial !== JSON.stringify([stats, enContra, sueltos, refuerzos]);
  function cerrar() {
    if (hayCambios && !window.confirm("Tenés goles o tarjetas sin guardar. ¿Cerrar igual?")) return;
    onClose();
  }

  function setStat(docId, campo, valor) {
    setStats(prev => ({ ...prev, [docId]: { ...(prev[docId] || VACIO), [campo]: valor } }));
  }

  const golesCargados = equipo =>
    jugs[equipo].reduce((s, j) => s + (stats[j.docId]?.goles || 0), 0)
    + (enContra[equipo] || 0)
    + sueltos.filter(x => x.clase === "gol" && x.equipo === equipo).reduce((s, g) => s + (g.cantidad || 1), 0);

  async function guardar() {
    if (puedeGoles) {
      for (const e of ["local", "visitante"]) {
        if (golesCargados(e) > resultado[e]) { setError(`Los goles de ${nom[e]} (${golesCargados(e)}) superan el resultado (${resultado[e]}).`); return; }
      }
    }
    setError("");
    setGuardando(true);
    const goles = [], tarjetas = [];
    ["local", "visitante"].forEach(equipo => {
      jugs[equipo].forEach(j => {
        const s = stats[j.docId];
        if (!s) return;
        const base = { nombre: nombreDe(j), equipo, jugadorId: j.docId };
        if (s.goles > 0) goles.push({ ...base, cantidad: s.goles });
        TARJETAS.forEach(t => { if (s[t.tipo]) tarjetas.push({ ...base, tipo: t.tipo }); });
      });
      if (enContra[equipo] > 0) goles.push({ nombre: "Gol en contra", equipo, cantidad: enContra[equipo], enContra: true });
    });
    sueltos.forEach(({ clase, ...x }) => (clase === "gol" ? goles : tarjetas).push(x));
    try {
      await onGuardar({
        goles:    puedeGoles    ? goles    : (partido.goles    || []),
        tarjetas: puedeTarjetas ? tarjetas : (partido.tarjetas || []),
        refuerzos,
      });
    } finally {
      setGuardando(false);
    }
  }

  function agregarALista(equipo, j) {
    setJugs(prev => prev[equipo].some(x => x.docId === j.docId) ? prev : { ...prev, [equipo]: [...prev[equipo], j] });
    setStats(prev => ({ ...prev, [j.docId]: prev[j.docId] || { ...VACIO } }));
  }

  function quitarRefuerzo(equipo, docId) {
    setJugs(prev => ({ ...prev, [equipo]: prev[equipo].filter(j => j.docId !== docId) }));
    setRefuerzos(prev => prev.filter(r => r.docId !== docId));
    setStats(prev => { const n = { ...prev }; delete n[docId]; return n; });
  }

  async function buscarPorDni(equipo) {
    const valor = dni[equipo];
    if (valor.length < 7) return;
    setBuscando(equipo);
    setErrorDni(prev => ({ ...prev, [equipo]: "" }));
    try {
      // Lo busca el servidor: quien carga goles no puede ver los DNI
      const fichas = await fichasDelDni(ligaId, valor);
      setDni(prev => ({ ...prev, [equipo]: "" }));
      if (!fichas.length) {
        setFormNuevoJug({ side: equipo, apellido: "", nombre: "", dni: valor, fechaNac: "", fotoFile: null, fotoPreview: "" });
        return;
      }
      // Puede tener una ficha por torneo: vale la de este club (y si está, la de esta categoría)
      const clubId = equipo === "local" ? partido.localId : partido.visitanteId;
      const delClub = fichas.filter(f => f.clubId === clubId);
      const data = delClub.find(f => f.categoriaId === catId) || delClub[0];
      if (!data) {
        setErrorDni(prev => ({ ...prev, [equipo]: "El jugador pertenece a otro club y no puede agregarse como refuerzo." }));
        return;
      }
      const esRef = catId && data.categoriaId !== catId;
      agregarALista(equipo, { ...data, ...(esRef ? { esRefuerzo: true } : {}) });
      if (esRef) {
        setRefuerzos(prev => prev.some(r => r.docId === data.docId) ? prev
          : [...prev, { docId: data.docId, apellido: data.apellido, nombre: data.nombre, side: equipo }]);
      }
    } catch (e) {
      setErrorDni(prev => ({ ...prev, [equipo]: "No se pudo buscar: " + e.message }));
    } finally {
      setBuscando("");
    }
  }

  async function crearYAgregarJugador() {
    if (!formNuevoJug?.apellido || !formNuevoJug?.nombre) return;
    setGuardandoJug(true);
    try {
      const equipo = formNuevoJug.side;
      const clubId = equipo === "local" ? partido.localId : partido.visitanteId;
      const nuevo = {
        apellido: formNuevoJug.apellido.trim(),
        nombre: formNuevoJug.nombre.trim(),
        dni: formNuevoJug.dni,
        fechaNacimiento: formNuevoJug.fechaNac || "",
        fotoUrl: "",
        clubId,
        categoriaId: catId || "",
        // la competencia del jugador (las reglas la piden a quien está limitado a ciertas competencias)
        ...(compActual ? { competenciaId: compActual.competenciaId, temporadaId: compActual.temporadaId } : {}),
      };
      const newRef = doc(collection(db, "ligas", ligaId, "jugadores"));
      const lote = writeBatch(db);
      crearEnLote(lote, newRef, ligaId, nuevo);
      await lote.commit();
      if (formNuevoJug.fotoFile) {
        try {
          const storRef = ref(storage, `jugadores/${ligaId}/${newRef.id}`);
          await uploadBytes(storRef, formNuevoJug.fotoFile);
          nuevo.fotoUrl = await getDownloadURL(storRef);
          await updateDoc(newRef, { fotoUrl: nuevo.fotoUrl });
        } catch {
          setError("El jugador se creó, pero la foto no se pudo subir. Se puede agregar después desde Jugadores.");
        }
      }
      agregarALista(equipo, { docId: newRef.id, ...nuevo });
      setFormNuevoJug(null);
    } catch (e) {
      setError("No se pudo crear el jugador: " + e.message);
    } finally {
      setGuardandoJug(false);
    }
  }

  const columna = equipo => (
    <ColEquipo key={equipo} equipo={equipo} nombre={nom[equipo]} rival={nom[equipo === "local" ? "visitante" : "local"]}
      jugs={jugs[equipo].filter(j => !busca[equipo] || `${j.apellido} ${j.nombre}`.toLowerCase().includes(busca[equipo].toLowerCase()))}
      cargados={golesCargados(equipo)} resultado={resultado[equipo]}
      stats={stats} setStat={setStat} tarjetas={tarjetasVisibles} puedeGoles={puedeGoles} puedeTarjetas={puedeTarjetas}
      enContra={enContra[equipo]} setEnContra={n => setEnContra(prev => ({ ...prev, [equipo]: n }))}
      sueltos={sueltos.filter(x => x.equipo === equipo)}
      onQuitarSuelto={x => setSueltos(prev => prev.filter(y => y !== x))}
      busca={busca[equipo]} setBusca={v => setBusca(prev => ({ ...prev, [equipo]: v }))}
      dni={dni[equipo]} setDni={v => setDni(prev => ({ ...prev, [equipo]: v }))}
      buscando={buscando === equipo} onBuscarDni={() => buscarPorDni(equipo)} errorDni={errorDni[equipo]}
      onQuitarRefuerzo={docId => quitarRefuerzo(equipo, docId)} />
  );

  return (
    <Modal titulo={`${nom.local} ${resultado.local} - ${resultado.visitante} ${nom.visitante}`} onClose={cerrar} ancho={ancho ? 960 : undefined}>
      {cargando ? <Spinner /> : (
        <>
          {error && <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "8px 12px", color: "#dc2626", fontSize: 12 }}>{error}</div>}

          {ancho ? (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "start" }}>
              {columna("local")}{columna("visitante")}
            </div>
          ) : (
            <>
              <div style={{ display: "flex", gap: 6 }}>
                {["local", "visitante"].map(e => {
                  const ok = golesCargados(e) === resultado[e];
                  return (
                    <button key={e} onClick={() => setLado(e)}
                      style={{ flex: 1, minWidth: 0, border: lado === e ? "1px solid #1a3a2a" : "1px solid #d1fae5", borderRadius: 10, padding: "7px 8px", cursor: "pointer",
                        background: lado === e ? "#1a3a2a" : "#fff", color: lado === e ? "#4ade80" : "#374151", fontSize: 12, fontWeight: 700 }}>
                      <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nom[e]}</span>
                      <span style={{ fontSize: 10, fontWeight: 600, color: lado === e ? "#bbf7d0" : ok ? "#166534" : "#b45309" }}><Ic n="pelota" /> {golesCargados(e)} de {resultado[e]}</span>
                    </button>
                  );
                })}
              </div>
              {columna(lado)}
            </>
          )}

          {formNuevoJug && (
            <FormNuevoJugador form={formNuevoJug} setForm={setFormNuevoJug} club={nom[formNuevoJug.side]}
              guardando={guardandoJug} onCrear={crearYAgregarJugador} />
          )}

          <BtnPrimary onClick={guardar} disabled={guardando} fullWidth>
            {guardando ? "Guardando..." : puedeGoles && puedeTarjetas ? "Guardar goles y tarjetas" : puedeGoles ? "Guardar goles" : "Guardar tarjetas"}
          </BtnPrimary>
        </>
      )}
    </Modal>
  );
}

// ── Una columna (o la pestaña del celular) por equipo ─────────────────────────────────
function ColEquipo({ nombre, rival, jugs, cargados, resultado, stats, setStat, tarjetas, puedeGoles, puedeTarjetas,
  enContra, setEnContra, sueltos, onQuitarSuelto, busca, setBusca, dni, setDni, buscando, onBuscarDni, errorDni, onQuitarRefuerzo }) {
  const ok = cargados === resultado;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#dcfce7", borderRadius: 8, padding: "6px 10px" }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 800, color: "#166534", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nombre}</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: cargados > resultado ? "#dc2626" : ok ? "#166534" : "#b45309", whiteSpace: "nowrap" }}>
          <Ic n="pelota" /> {cargados} de {resultado}{ok ? " ✓" : ""}
        </span>
      </div>
      <input placeholder="Buscar jugador..." value={busca} onChange={e => setBusca(e.target.value)}
        style={{ border: "1px solid #dcfce7", borderRadius: 8, padding: "6px 10px", fontSize: 12, outline: "none", background: "#f9fafb" }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {jugs.length === 0 && <div style={{ fontSize: 11, color: "#9ca3af", textAlign: "center", padding: "12px 4px" }}>Sin jugadores</div>}
        {jugs.map(j => {
          const s = stats[j.docId] || VACIO;
          const algo = s.goles > 0 || s.amarilla || s.roja || s.azul;
          return (
            <FilaJugador key={j.docId} fondo={j.esRefuerzo ? (algo ? "#fef3c7" : "#fffbeb") : (algo ? "#f0fdf4" : "#fff")}
              borde={j.esRefuerzo ? "#fde68a" : (algo ? "#4ade80" : "#f3f4f6")}
              nombre={<>{j.apellido}, {j.nombre}{j.esRefuerzo && <span style={{ fontSize: 9, fontWeight: 700, background: "#fde68a", color: "#92400e", borderRadius: 4, padding: "1px 4px", marginLeft: 4 }}>REF</span>}</>}
              quitar={j.esRefuerzo ? () => onQuitarRefuerzo(j.docId) : null}>
              <Contador valor={s.goles} onChange={n => setStat(j.docId, "goles", n)} deshabilitado={!puedeGoles} />
              {tarjetas.map(t => (
                <BotonTarjeta key={t.tipo} t={t} activa={s[t.tipo]} deshabilitado={!puedeTarjetas} onClick={() => setStat(j.docId, t.tipo, !s[t.tipo])} />
              ))}
            </FilaJugador>
          );
        })}

        {/* Gol en contra: le suma a este equipo, lo hizo un jugador del rival */}
        <FilaJugador fondo={enContra > 0 ? "#f0fdf4" : "#fafafa"} borde={enContra > 0 ? "#4ade80" : "#f3f4f6"}
          nombre={<span style={{ color: "#6b7280" }}>Gol en contra <span style={{ fontWeight: 400 }}>(de {rival})</span></span>}>
          <Contador valor={enContra} onChange={setEnContra} deshabilitado={!puedeGoles} />
          {tarjetas.map(t => <span key={t.tipo} style={{ width: 28 }} />)}
        </FilaJugador>

        {sueltos.length > 0 && (
          <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 8, padding: "6px 8px", marginTop: 4 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: "#9a3412", marginBottom: 3 }}>
              Cargados a jugadores que ya no están en la lista (se guardan igual):
            </div>
            {sueltos.map((x, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#7c2d12", padding: "2px 0" }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  {x.clase === "gol" ? <><Ic n="pelota" /> {x.cantidad || 1}</> : <Ic n={x.tipo} />} {x.nombre}
                </span>
                {(x.clase === "gol" ? puedeGoles : puedeTarjetas) && (
                  <button onClick={() => onQuitarSuelto(x)} title="Quitar" style={{ background: "none", border: "none", cursor: "pointer", color: "#dc2626", fontSize: 12 }}>✕</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Agregar por DNI */}
      <div style={{ display: "flex", gap: 4, marginTop: 2 }}>
        <input placeholder="Agregar por DNI..." value={dni} onChange={e => setDni(e.target.value)} onKeyDown={e => e.key === "Enter" && onBuscarDni()}
          style={{ flex: 1, minWidth: 0, border: `1px solid ${errorDni ? "#fecaca" : "#dcfce7"}`, borderRadius: 8, padding: "5px 8px", fontSize: 11, outline: "none" }} />
        <button onClick={onBuscarDni} disabled={buscando || dni.length < 7}
          style={{ background: "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "5px 8px", cursor: "pointer", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", opacity: dni.length < 7 ? 0.5 : 1 }}>
          {buscando ? "..." : "+ DNI"}
        </button>
      </div>
      {errorDni && <div style={{ fontSize: 10, color: "#dc2626", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 6, padding: "4px 8px" }}>{errorDni}</div>}
    </div>
  );
}

function FilaJugador({ nombre, quitar, fondo, borde, children }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, background: fondo, border: `1px solid ${borde}`, borderRadius: 8, padding: "4px 8px" }}>
      <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nombre}</span>
      {quitar && <button onClick={quitar} title="Quitar refuerzo" style={{ background: "none", border: "none", cursor: "pointer", color: "#dc2626", fontSize: 12, padding: "0 2px" }}>✕</button>}
      {children}
    </div>
  );
}

function Contador({ valor, onChange, deshabilitado }) {
  const btn = { width: 24, height: 24, border: "1px solid #d1fae5", borderRadius: 6, background: "#fff", cursor: deshabilitado ? "default" : "pointer", fontSize: 14, fontWeight: 800, color: "#166534", padding: 0, lineHeight: 1 };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0 }} title="Goles">
      <span style={{ fontSize: 12 }}><Ic n="pelota" /></span>
      <button style={{ ...btn, opacity: deshabilitado || valor <= 0 ? 0.35 : 1 }} disabled={deshabilitado || valor <= 0} onClick={() => onChange(valor - 1)} aria-label="Restar gol">−</button>
      <input type="number" min="0" max="30" value={valor} disabled={deshabilitado} className="gol-celda"
        onChange={e => onChange(Math.min(30, Math.max(0, parseInt(e.target.value) || 0)))} onFocus={e => e.target.select()}
        style={{ width: 28, textAlign: "center", border: "1px solid #dcfce7", borderRadius: 5, padding: "2px", fontSize: 13, fontWeight: 800, outline: "none", color: valor > 0 ? "#111827" : "#9ca3af" }} />
      <button style={{ ...btn, opacity: deshabilitado ? 0.35 : 1 }} disabled={deshabilitado} onClick={() => onChange(Math.min(30, valor + 1))} aria-label="Sumar gol">+</button>
    </div>
  );
}

function BotonTarjeta({ t, activa, deshabilitado, onClick }) {
  return (
    <button onClick={onClick} disabled={deshabilitado} title={`Tarjeta ${t.nombre.toLowerCase()}`} aria-pressed={!!activa}
      style={{ width: 28, height: 26, flexShrink: 0, border: activa ? "2px solid #1a3a2a" : "1px solid #e5e7eb", borderRadius: 6, background: activa ? "#fff" : "#f9fafb",
        cursor: deshabilitado ? "default" : "pointer", fontSize: 14, padding: 0, opacity: activa ? 1 : 0.35, filter: activa ? "none" : "grayscale(0.6)" }}>
      <Ic n={t.tipo} />
    </button>
  );
}

function FormNuevoJugador({ form, setForm, club, guardando, onCrear }) {
  return (
    <div style={{ background: "#fef9c3", border: "1px solid #fde047", borderRadius: 10, padding: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#854d0e", marginBottom: 8 }}>
        DNI {form.dni} no encontrado — Crear jugador ({club})
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        {form.fotoPreview
          ? <img src={form.fotoPreview} alt="foto" style={{ width: 44, height: 44, borderRadius: "50%", objectFit: "cover", border: "1.5px solid #dcfce7", flexShrink: 0 }} />
          : <div style={{ width: 44, height: 44, borderRadius: "50%", background: "#f0fdf4", border: "1.5px dashed #86efac", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}><Ic n="persona" /></div>}
        <label style={{ background: "#f0fdf4", border: "1px solid #dcfce7", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontSize: 11, fontWeight: 600, color: "#166534" }}>
          <Ic n="camara" /> Foto
          <input type="file" accept="image/*" style={{ display: "none" }} onChange={e => {
            const file = e.target.files[0];
            if (file) setForm(f => ({ ...f, fotoFile: file, fotoPreview: URL.createObjectURL(file) }));
          }} />
        </label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <Campo label="Apellido *"><InputAdmin value={form.apellido} onChange={e => setForm(f => ({ ...f, apellido: e.target.value }))} placeholder="García" /></Campo>
        <Campo label="Nombre *"><InputAdmin value={form.nombre} onChange={e => setForm(f => ({ ...f, nombre: e.target.value }))} placeholder="Juan" /></Campo>
      </div>
      <Campo label="Fecha de nacimiento">
        <InputAdmin type="date" value={form.fechaNac} onChange={e => setForm(f => ({ ...f, fechaNac: e.target.value }))} />
      </Campo>
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button onClick={() => setForm(null)} style={{ flex: 1, background: "#f3f4f6", border: "none", borderRadius: 8, padding: 9, cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#374151" }}>Cancelar</button>
        <button onClick={onCrear} disabled={guardando || !form.apellido || !form.nombre}
          style={{ flex: 1, background: guardando ? "#9ca3af" : "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: 9, cursor: guardando ? "not-allowed" : "pointer", fontSize: 12, fontWeight: 700 }}>
          {guardando ? "Creando..." : "Crear y agregar"}
        </button>
      </div>
    </div>
  );
}
