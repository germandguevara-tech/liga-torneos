import { useState, useEffect, useMemo } from "react";
import { collection, getDocs, writeBatch, query, where, limit } from "firebase/firestore";
import { db } from "../../firebase";
import { Card, Spinner, EmptyState, SeccionLabel } from "../AdminUI";
import { HistorialModal } from "../registro";
import { usePuedeAca } from "../permisos";
import { useReglasZona } from "../reglasZona";
import { leerPartidosCategoria } from "../../partidosResumen";
import { GolesModal } from "./FixtureAdmin";

// Carga de resultados "por cruce": se elige la fecha y se ve cada partido entre dos
// clubes con todas sus categorías juntas (todas las categorías comparten el fixture).
// También: cambiar el día de una fecha, postergar o reprogramar un cruce e invertir la
// localía de un cruce sin jugar. Nada de esto cambia cómo se armó el fixture.

// ── Utilidades (también las usa la vista por categoría) ─────────────────────────────

// ¿Hay algún resultado cargado? Una lectura por categoría.
export async function hayAlgunResultado(zonaRef, catIds) {
  for (const id of catIds) {
    const snap = await getDocs(query(collection(zonaRef, "categorias", id, "partidos"), where("jugado", "==", true), limit(1)));
    if (!snap.empty) return true;
  }
  return false;
}

const pendiente = p => !p.esLibre && !p.jugado && !p.postergado;

// La fecha a mostrar al abrir: la primera con algún partido pendiente; si no hay, la última
export function proximaFecha(partidos) {
  const js = [...new Set(partidos.filter(p => !p.esLibre).map(p => p.jornada))].sort((a, b) => a - b);
  const conPendientes = js.find(j => partidos.some(p => p.jornada === j && pendiente(p)));
  return conPendientes ?? js[js.length - 1] ?? 1;
}

export function fechaLeg(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function LogoMini({ club, size = 22 }) {
  if (!club) return <div style={{ width: size, height: size, borderRadius: "50%", background: "#f0fdf4", flexShrink: 0 }} />;
  if (club.logoUrl) return <img src={club.logoUrl} alt={club.nombre} style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: "1px solid #dcfce7" }} />;
  const ini = (club.nombre || "").split(" ").filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: "#f0fdf4", border: "1px solid #dcfce7", display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.36, fontWeight: 700, color: "#1a3a2a", flexShrink: 0 }}>
      {ini}
    </div>
  );
}

const btnChico = { background: "none", border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 9px", cursor: "pointer", fontSize: 11, color: "#374151", fontWeight: 600 };

// Escribe en tandas (Firestore acepta hasta 500 cambios por tanda)
async function escribir(cambios) {
  for (let i = 0; i < cambios.length; i += 400) {
    const batch = writeBatch(db);
    cambios.slice(i, i + 400).forEach(([ref, datos]) => batch.update(ref, datos));
    await batch.commit();
  }
}

// ── Vista principal ─────────────────────────────────────────────────────────────────
export default function FixturePorCruce({ zonaRef, categorias, clubes, ligaId, grupoId }) {
  const puedeAca   = usePuedeAca();
  const puedeArmar = puedeAca("armado");

  const [resumen,    setResumen]    = useState(null);   // partidos de todas las categorías (para la lista de fechas)
  const [jornadaSel, setJornadaSel] = useState(null);
  const [partidos,   setPartidos]   = useState(null);   // { catId: [partidos de la fecha] }, leídos directo de la base
  const [cargando,   setCargando]   = useState(false);
  const [editDia,    setEditDia]    = useState(null);   // fecha nueva de la jornada (texto) o null
  const [guardandoDia, setGuardandoDia] = useState(false);

  const filtrar = lista => grupoId ? lista.filter(p => p.grupoId === grupoId) : lista;

  // Lista de fechas: del resumen (una lectura por categoría)
  useEffect(() => {
    let vivo = true;
    Promise.all(categorias.map(c => leerPartidosCategoria(zonaRef, c.docId).then(ps => filtrar(ps).map(p => ({ ...p, catId: c.docId })))))
      .then(listas => {
        if (!vivo) return;
        const todos = listas.flat();
        setResumen(todos);
        setJornadaSel(prev => prev ?? proximaFecha(todos));
      })
      .catch(() => { if (vivo) { setResumen([]); setJornadaSel(1); } });
    return () => { vivo = false; };
  }, [zonaRef.path, grupoId, categorias.map(c => c.docId).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Partidos de la fecha elegida: directo de la base (para editar siempre lo último)
  async function cargarFecha(j) {
    setCargando(true);
    try {
      const listas = await Promise.all(categorias.map(async c => {
        const snap = await getDocs(query(collection(zonaRef, "categorias", c.docId, "partidos"), where("jornada", "==", j)));
        return [c.docId, filtrar(snap.docs.map(d => ({ docId: d.id, ref: d.ref, catId: c.docId, ...d.data() })))];
      }));
      setPartidos(Object.fromEntries(listas));
    } finally {
      setCargando(false);
    }
  }
  useEffect(() => { if (jornadaSel != null) { setEditDia(null); cargarFecha(jornadaSel); } }, [jornadaSel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cambios guardados: se reflejan en la fecha y en el resumen (para la lista de fechas)
  function aplicar(cambios) {
    const porId = Object.fromEntries(cambios.map(([ref, datos]) => [ref.path, datos]));
    setPartidos(prev => Object.fromEntries(Object.entries(prev).map(([cat, ps]) => [cat, ps.map(p => porId[p.ref.path] ? { ...p, ...porId[p.ref.path] } : p)])));
    setResumen(prev => prev && prev.map(p => {
      const k = `${zonaRef.path}/categorias/${p.catId}/partidos/${p.docId}`;
      return porId[k] ? { ...p, ...porId[k] } : p;
    }));
  }

  const jornadas = useMemo(() => {
    if (!resumen) return [];
    const js = [...new Set(resumen.filter(p => !p.esLibre).map(p => p.jornada))].sort((a, b) => a - b);
    return js.map(j => {
      const ps = resumen.filter(p => p.jornada === j && !p.esLibre);
      return { j, fecha: resumen.find(p => p.jornada === j && p.fecha)?.fecha || "", jugados: ps.filter(p => p.jugado).length, total: ps.length, postergados: new Set(ps.filter(p => p.postergado && !p.jugado).map(p => p.orden ?? p.docId)).size };
    });
  }, [resumen]);

  // Cruces de la fecha: el mismo partido de clubes en cada categoría (mismo "orden" del fixture)
  const { cruces, libres } = useMemo(() => {
    if (!partidos) return { cruces: [], libres: [] };
    const mapa = new Map(), libres = new Map();
    categorias.forEach(c => (partidos[c.docId] || []).forEach(p => {
      if (p.esLibre) { if (p.localId) libres.set(p.localId, p.localNombre); return; }
      const clave = p.orden ?? [p.localId, p.visitanteId].sort().join("|");
      if (!mapa.has(clave)) mapa.set(clave, { clave, orden: p.orden ?? 0, porCat: {} });
      mapa.get(clave).porCat[c.docId] = p;
    }));
    const lista = [...mapa.values()].sort((a, b) => a.orden - b.orden).map(cr => {
      const uno = Object.values(cr.porCat)[0];
      return { ...cr, localId: uno.localId, visitanteId: uno.visitanteId, localNombre: uno.localNombre, visitanteNombre: uno.visitanteNombre };
    });
    return { cruces: lista, libres: [...libres.entries()] };
  }, [partidos, categorias]);

  const infoFecha = jornadas.find(x => x.j === jornadaSel);
  const todosDeLaFecha = partidos ? Object.values(partidos).flat() : [];

  async function guardarDia() {
    setGuardandoDia(true);
    try {
      const cambios = todosDeLaFecha.map(p => [p.ref, { fecha: editDia || "" }]);
      await escribir(cambios);
      aplicar(cambios);
      setEditDia(null);
    } catch (e) {
      window.alert("No se pudo cambiar el día: " + e.message);
    } finally {
      setGuardandoDia(false);
    }
  }

  if (!resumen || jornadaSel == null) return <Spinner />;
  if (jornadas.length === 0) return <EmptyState emoji="📋" titulo="Sin partidos" descripcion="Todavía no hay partidos en este fixture" />;

  const idx = jornadas.findIndex(x => x.j === jornadaSel);

  return (
    <>
      {/* Elegir fecha */}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <button style={{ ...btnChico, fontSize: 14, padding: "6px 11px" }} disabled={idx <= 0} onClick={() => setJornadaSel(jornadas[idx - 1].j)}>‹</button>
        <select value={jornadaSel} onChange={e => setJornadaSel(Number(e.target.value))}
          style={{ flex: 1, border: "1.5px solid #d1fae5", borderRadius: 10, padding: "9px 12px", fontSize: 13, fontWeight: 600, color: "#111827", background: "#fff", outline: "none" }}>
          {jornadas.map(x => (
            <option key={x.j} value={x.j}>
              Fecha {x.j}{x.fecha ? ` — ${fechaLeg(x.fecha)}` : ""} ({x.jugados}/{x.total}){x.postergados ? ` · ${x.postergados} postergado${x.postergados !== 1 ? "s" : ""}` : ""}
            </option>
          ))}
        </select>
        <button style={{ ...btnChico, fontSize: 14, padding: "6px 11px" }} disabled={idx >= jornadas.length - 1} onClick={() => setJornadaSel(jornadas[idx + 1].j)}>›</button>
      </div>

      {/* Día de la fecha */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <SeccionLabel>Fecha {jornadaSel}{infoFecha?.fecha ? ` — ${fechaLeg(infoFecha.fecha)}` : " — sin día"}</SeccionLabel>
        {puedeArmar && editDia === null && (
          <button style={btnChico} onClick={() => setEditDia(infoFecha?.fecha || "")}>📅 Cambiar día</button>
        )}
        {editDia !== null && (
          <>
            <input type="date" value={editDia} onChange={e => setEditDia(e.target.value)}
              style={{ border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 8px", fontSize: 12 }} />
            <button style={{ ...btnChico, background: "#1a3a2a", color: "#4ade80", border: "none" }} disabled={guardandoDia} onClick={guardarDia}>
              {guardandoDia ? "..." : "Guardar"}
            </button>
            <button style={btnChico} onClick={() => setEditDia(null)}>Cancelar</button>
            <span style={{ fontSize: 11, color: "#6b7280", width: "100%" }}>Cambia el día de todos los partidos de esta fecha, en todas las categorías.</span>
          </>
        )}
      </div>

      {cargando || !partidos ? <Spinner /> : (
        <>
          {cruces.map(cr => (
            <CruceCard key={`${jornadaSel}-${cr.clave}`} cruce={cr} categorias={categorias} clubes={clubes} ligaId={ligaId} zonaRef={zonaRef} onAplicar={aplicar} />
          ))}
          {libres.map(([id, nombre]) => {
            const club = clubes.find(c => c.docId === id);
            return (
              <div key={id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 6px" }}>
                <LogoMini club={club} size={20} />
                <span style={{ fontSize: 12, color: "#374151" }}>{club?.nombre || nombre}</span>
                <span style={{ fontSize: 11, fontWeight: 700, background: "#fef9c3", color: "#854d0e", padding: "2px 8px", borderRadius: 20 }}>LIBRE</span>
              </div>
            );
          })}
        </>
      )}
    </>
  );
}

// ── Un cruce: los dos clubes y una fila por categoría ─────────────────────────────────
function estadoInicial(p) {
  if (!p) return null;
  return {
    gl:   p.jugado && !p.perdidoAmbos && p.golesLocal     != null ? String(p.golesLocal)     : "",
    gv:   p.jugado && !p.perdidoAmbos && p.golesVisitante != null ? String(p.golesVisitante) : "",
    modo: p.jugado ? (p.perdidoAmbos ? "ambos" : p.wo === "local" ? "wo-local" : p.wo === "visitante" ? "wo-visitante" : "") : "",
  };
}

function CruceCard({ cruce, categorias, clubes, ligaId, zonaRef, onAplicar }) {
  const puedeAca       = usePuedeAca();
  const puedeResultado = puedeAca("resultados");
  const puedePlanilla  = puedeAca("goleadores") || puedeAca("tarjetas");
  const puedeArmar     = puedeAca("armado");
  const reglas         = useReglasZona();

  const cats = categorias.filter(c => cruce.porCat[c.docId]);
  const [filas, setFilas] = useState(() => Object.fromEntries(cats.map(c => [c.docId, estadoInicial(cruce.porCat[c.docId])])));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [goles, setGoles] = useState(null);       // catId con el modal de goles abierto
  const [historial, setHistorial] = useState(null);
  const [menu, setMenu] = useState(false);
  const [reprogramar, setReprogramar] = useState(null); // texto de fecha o null

  const lClub = clubes.find(c => c.docId === cruce.localId);
  const vClub = clubes.find(c => c.docId === cruce.visitanteId);
  const partidosCruce = cats.map(c => cruce.porCat[c.docId]);
  const algunoJugado  = partidosCruce.some(p => p.jugado);
  const postergado    = partidosCruce.some(p => p.postergado && !p.jugado);
  const reprog        = partidosCruce.find(p => p.fechaReprogramada && !p.jugado)?.fechaReprogramada;

  const cambiadas = cats.filter(c => JSON.stringify(filas[c.docId]) !== JSON.stringify(estadoInicial(cruce.porCat[c.docId])));

  function setFila(catId, cambio) {
    setError("");
    setFilas(prev => ({ ...prev, [catId]: { ...prev[catId], ...cambio } }));
  }
  function elegirModo(catId, modo) {
    const g = String(reglas.woGoles ?? 2);
    if (modo === "wo-local")     setFila(catId, { modo, gl: "0", gv: g });
    else if (modo === "wo-visitante") setFila(catId, { modo, gl: g, gv: "0" });
    else if (modo === "ambos")   setFila(catId, { modo, gl: "", gv: "" });
    else setFila(catId, { modo });
  }

  // Lo que se guarda en cada partido según la fila
  function datosDe(catId) {
    const f = filas[catId], p = cruce.porCat[catId];
    if (f.modo === "ambos") return { jugado: true, golesLocal: 0, golesVisitante: 0, perdidoAmbos: true, wo: null, woDescuento: null, postergado: false };
    const llenos = f.gl !== "" && f.gv !== "";
    if (!llenos && (f.gl !== "" || f.gv !== "")) throw new Error(`Falta un resultado en ${categorias.find(c => c.docId === catId)?.nombre}.`);
    if (!llenos) return { jugado: false, golesLocal: null, golesVisitante: null, perdidoAmbos: false, wo: null, woDescuento: null, goles: [], tarjetas: [] };
    const wo = f.modo === "wo-local" ? "local" : f.modo === "wo-visitante" ? "visitante" : null;
    return {
      jugado: true, golesLocal: parseInt(f.gl), golesVisitante: parseInt(f.gv), perdidoAmbos: false, postergado: false,
      wo, woDescuento: wo ? (p.wo === wo && p.woDescuento != null ? p.woDescuento : (reglas.woDescuento ?? 0)) : null,
    };
  }

  async function guardar() {
    let cambios;
    try {
      cambios = cambiadas.map(c => [cruce.porCat[c.docId].ref, datosDe(c.docId)]);
    } catch (e) { setError(e.message); return; }
    // Si se borra un resultado que tenía goles o tarjetas cargados, se pregunta
    const pierde = cambios.filter(([, d], i) => d.jugado === false && ((cruce.porCat[cambiadas[i].docId].goles || []).length || (cruce.porCat[cambiadas[i].docId].tarjetas || []).length));
    if (pierde.length && !window.confirm("Vas a borrar resultados que tienen goles o tarjetas cargados. ¿Seguir?")) return;
    setGuardando(true);
    try {
      await escribir(cambios);
      onAplicar(cambios);
    } catch (e) {
      setError("No se pudo guardar: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  // Calendario del cruce (solo los partidos sin jugar)
  async function cambiarCalendario(datos) {
    setMenu(false);
    const cambios = partidosCruce.filter(p => !p.jugado).map(p => [p.ref, datos(p)]);
    if (!cambios.length) return;
    try {
      await escribir(cambios);
      onAplicar(cambios);
    } catch (e) { setError("No se pudo cambiar: " + e.message); }
  }
  const postergar     = () => cambiarCalendario(() => ({ postergado: true, fechaReprogramada: "" }));
  const quitarPostergacion = () => cambiarCalendario(() => ({ postergado: false, fechaReprogramada: "" }));
  async function guardarReprogramacion() {
    await cambiarCalendario(() => ({ postergado: false, fechaReprogramada: reprogramar || "" }));
    setReprogramar(null);
  }
  async function invertir() {
    if (algunoJugado) return;
    if (!window.confirm(`¿Invertir la localía? Va a quedar ${cruce.visitanteNombre || vClub?.nombre} de local en todas las categorías de este cruce.`)) return;
    await cambiarCalendario(p => ({ localId: p.visitanteId, visitanteId: p.localId, localNombre: p.visitanteNombre ?? "", visitanteNombre: p.localNombre ?? "" }));
  }

  const inp = { width: 38, textAlign: "center", border: "1px solid #dcfce7", borderRadius: 6, padding: "4px 2px", fontSize: 14, fontWeight: 700, color: "#111827", background: "#fff", outline: "none" };

  return (
    <Card>
      {/* Encabezado: los dos clubes */}
      <div style={{ padding: "10px 12px 8px", borderBottom: "1px solid #f0fdf4", display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", minWidth: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 700, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{lClub?.nombre || cruce.localNombre}</span>
          <LogoMini club={lClub} size={24} />
        </div>
        <span style={{ fontSize: 11, color: "#9ca3af", fontWeight: 700 }}>vs</span>
        <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <LogoMini club={vClub} size={24} />
          <span style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{vClub?.nombre || cruce.visitanteNombre}</span>
        </div>
        {puedeArmar && (
          <div style={{ position: "relative" }}>
            <button style={{ ...btnChico, padding: "3px 8px" }} onClick={() => setMenu(m => !m)} title="Calendario de este cruce">📅</button>
            {menu && (
              <div style={{ position: "absolute", right: 0, top: "110%", zIndex: 20, background: "#fff", border: "1px solid #d1fae5", borderRadius: 10, boxShadow: "0 6px 18px rgba(0,0,0,0.12)", padding: 6, display: "flex", flexDirection: "column", gap: 2, minWidth: 200 }}>
                {!postergado && <MenuItem onClick={postergar}>⏸ Postergar (sin día)</MenuItem>}
                <MenuItem onClick={() => { setMenu(false); setReprogramar(reprog || ""); }}>📅 Reprogramar (poner día)</MenuItem>
                {(postergado || reprog) && <MenuItem onClick={quitarPostergacion}>↩ Vuelve al día de la fecha</MenuItem>}
                <MenuItem onClick={invertir} deshabilitado={algunoJugado} ayuda={algunoJugado ? "Ya hay categorías jugadas" : ""}>⇄ Invertir localía</MenuItem>
              </div>
            )}
          </div>
        )}
      </div>

      {(postergado || reprog) && (
        <div style={{ padding: "6px 12px", background: "#fff7ed", fontSize: 12, fontWeight: 600, color: "#b45309" }}>
          {postergado ? "⏸ Postergado — sin día todavía" : `📅 Reprogramado para el ${fechaLeg(reprog)}`}
          {algunoJugado && <span style={{ fontWeight: 400 }}> (solo las categorías sin jugar)</span>}
        </div>
      )}
      {reprogramar !== null && (
        <div style={{ padding: "8px 12px", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", background: "#f0fdf4" }}>
          <span style={{ fontSize: 12, color: "#374151" }}>Se juega el</span>
          <input type="date" value={reprogramar} onChange={e => setReprogramar(e.target.value)}
            style={{ border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 8px", fontSize: 12 }} />
          <button style={{ ...btnChico, background: "#1a3a2a", color: "#4ade80", border: "none" }} disabled={!reprogramar} onClick={guardarReprogramacion}>Guardar</button>
          <button style={btnChico} onClick={() => setReprogramar(null)}>Cancelar</button>
        </div>
      )}

      {/* Una fila por categoría */}
      <div style={{ padding: "4px 12px 8px" }}>
        {cats.map(c => {
          const p = cruce.porCat[c.docId], f = filas[c.docId];
          const deshab = !puedeResultado || f.modo === "ambos" || f.modo.startsWith("wo");
          const totalGoles = (p.goles || []).reduce((s, g) => s + (g.cantidad || 1), 0);
          const faltanGoles = p.jugado && !p.perdidoAmbos && !p.wo && totalGoles !== (p.golesLocal ?? 0) + (p.golesVisitante ?? 0);
          const cambiada = cambiadas.some(x => x.docId === c.docId);
          return (
            <div key={c.docId} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 0", borderTop: "1px solid #f9fafb" }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: cambiada ? "#b45309" : "#374151", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {c.nombre}{p.postergado && !p.jugado ? " ⏸" : ""}
              </span>
              {f.modo === "ambos" ? (
                <span style={{ width: 86, textAlign: "center", fontSize: 12, fontWeight: 700, color: "#dc2626" }}>Perdido ambos</span>
              ) : (
                <>
                  <input type="number" min="0" value={f.gl} disabled={deshab} onChange={e => setFila(c.docId, { gl: e.target.value })} style={inp} />
                  <span style={{ color: "#9ca3af", fontWeight: 700 }}>-</span>
                  <input type="number" min="0" value={f.gv} disabled={deshab} onChange={e => setFila(c.docId, { gv: e.target.value })} style={inp} />
                </>
              )}
              {puedeResultado && (
                <select value={f.modo} onChange={e => elegirModo(c.docId, e.target.value)} title="Perdido para ambos o W.O."
                  style={{ width: 78, border: "1px solid #e5e7eb", borderRadius: 6, padding: "4px 2px", fontSize: 11, color: f.modo ? "#b45309" : "#9ca3af", background: "#fff" }}>
                  <option value="">Normal</option>
                  <option value="ambos">Perdido ambos</option>
                  <option value="wo-local">W.O. {lClub?.nombre || "local"} (no vino)</option>
                  <option value="wo-visitante">W.O. {vClub?.nombre || "visitante"} (no vino)</option>
                </select>
              )}
              {p.jugado && puedePlanilla && !cambiada ? (
                <button style={{ ...btnChico, padding: "3px 6px" }} title="Goles y tarjetas" onClick={() => setGoles(c.docId)}>⚽{faltanGoles ? "⚠️" : ""}</button>
              ) : <span style={{ width: 30 }} />}
              <button style={{ ...btnChico, padding: "3px 6px", border: "1px solid #e5e7eb" }} title="Historial de cambios" onClick={() => setHistorial(c.docId)}>🕓</button>
            </div>
          );
        })}
        {error && <div style={{ fontSize: 11, color: "#dc2626", marginTop: 4 }}>{error}</div>}
        {cambiadas.length > 0 && puedeResultado && (
          <button onClick={guardar} disabled={guardando}
            style={{ marginTop: 8, width: "100%", background: guardando ? "#6b7280" : "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
            {guardando ? "Guardando..." : `✓ Guardar ${cambiadas.length} resultado${cambiadas.length !== 1 ? "s" : ""}`}
          </button>
        )}
      </div>

      {goles && (
        <GolesModal
          partido={cruce.porCat[goles]} clubes={clubes} ligaId={ligaId} catId={goles}
          onGuardar={async d => {
            const cambios = [[cruce.porCat[goles].ref, d]];
            await escribir(cambios);
            onAplicar(cambios);
            setGoles(null);
          }}
          onClose={() => setGoles(null)}
        />
      )}
      {historial && (
        <HistorialModal ruta={`${zonaRef.path}/categorias/${historial}/partidos/${cruce.porCat[historial].docId}`} onClose={() => setHistorial(null)}
          titulo={`${lClub?.nombre || cruce.localNombre} vs ${vClub?.nombre || cruce.visitanteNombre} · ${categorias.find(c => c.docId === historial)?.nombre || ""}`} />
      )}
    </Card>
  );
}

function MenuItem({ children, onClick, deshabilitado, ayuda }) {
  return (
    <button onClick={deshabilitado ? undefined : onClick} disabled={deshabilitado} title={ayuda}
      style={{ textAlign: "left", background: "none", border: "none", borderRadius: 6, padding: "7px 9px", cursor: deshabilitado ? "default" : "pointer", fontSize: 12, color: deshabilitado ? "#9ca3af" : "#111827" }}>
      {children}{ayuda ? <span style={{ display: "block", fontSize: 10, color: "#9ca3af" }}>{ayuda}</span> : null}
    </button>
  );
}
