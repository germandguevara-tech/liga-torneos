import { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { collection, doc, getDocs, writeBatch, query, where, limit } from "firebase/firestore";
import { db } from "../../firebase";
import { Card, Spinner, EmptyState } from "../AdminUI";
import { HistorialModal } from "../registro";
import { usePuedeAca } from "../permisos";
import { useReglasZona } from "../reglasZona";
import { leerPartidosCategoria } from "../../partidosResumen";
import { GolesModal, PartidoRowInline, LibreRow } from "./FixtureAdmin";
import { InterzonalLibreModal, FechaInterzonalModal } from "./InterzonalModales";
import { deshacerInterzonal, quitarFechaInterzonal } from "../interzonal";
import FlyerModal from "./FlyerModal";
import FlyerFixtureModal from "./FlyerFixtureModal";
import { Ic } from "../../Icono";

// Fixture publicado: arriba tres filas de botones (categoría, rueda, fecha) y abajo la fecha
// entera. "Todas" muestra cada cruce de clubes con todas sus categorías (en la compu, una
// planilla: cruces en filas, categorías en columnas) y se guarda una vez por fecha.
// También: cambiar el día de una fecha, postergar o reprogramar un cruce e invertir la
// localía de un cruce sin jugar. Nada de esto cambia cómo se armó el fixture.

// ── Utilidades ──────────────────────────────────────────────────────────────────────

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

function useAncho() {
  const mq = "(min-width: 900px)";
  const [ancho, setAncho] = useState(() => window.matchMedia(mq).matches);
  useEffect(() => {
    const m = window.matchMedia(mq);
    const f = () => setAncho(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return ancho;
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

// ── Filas de botones ────────────────────────────────────────────────────────────────

// envolver: en la compu los botones pasan a otra línea si no entran (en el celular se desplazan)
// fijo: botones que quedan quietos a la izquierda (las ruedas) y no se desplazan con el resto
export function FilaBotones({ etiqueta, children, envolver, fijo }) {
  return (
    <div style={{ display: "flex", alignItems: envolver ? "flex-start" : "center", gap: 8, minWidth: 0 }}>
      <span style={{ width: 66, flexShrink: 0, fontSize: 11, fontWeight: 700, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.4, paddingTop: envolver ? 6 : 0 }}>{etiqueta}</span>
      {fijo && <div style={{ display: "flex", gap: 4, flexShrink: 0, alignItems: "center", paddingRight: 8, borderRight: "1px solid #e5e7eb" }}>{fijo}</div>}
      <div style={{ display: "flex", gap: 5, alignItems: "center", minWidth: 0, flex: 1, ...(envolver ? { flexWrap: "wrap" } : { overflowX: "auto", paddingBottom: 2 }) }}>{children}</div>
    </div>
  );
}

export function Chip({ activo, onClick, children, title }) {
  return (
    <button onClick={onClick} title={title}
      style={{ flexShrink: 0, whiteSpace: "nowrap", border: activo ? "1px solid #1a3a2a" : "1px solid #d1fae5", borderRadius: 20, padding: "4px 10px", cursor: "pointer", fontSize: 11, fontWeight: 700,
        background: activo ? "#1a3a2a" : "#fff", color: activo ? "#4ade80" : "#374151" }}>
      {children}
    </button>
  );
}

const TONO_FECHA = {
  completa:  { background: "#dcfce7", color: "#166534", border: "1px solid #86efac" },
  parcial:   { background: "#fef9c3", color: "#854d0e", border: "1px solid #fde047" },
  pendiente: { background: "#f3f4f6", color: "#6b7280", border: "1px solid #e5e7eb" },
};

function estadoFecha(ps) {
  const reales = ps.filter(p => !p.esLibre);
  const jugados = reales.filter(p => p.jugado).length;
  if (reales.length && jugados === reales.length) return "completa";
  if (jugados > 0 || reales.some(p => p.postergado || p.fechaReprogramada)) return "parcial";
  return "pendiente";
}

// ── Vista principal ─────────────────────────────────────────────────────────────────
export default function FixtureFechas({ zonaRef, categorias, clubes, ligaId, grupoId, idaYVuelta }) {
  const puedeArmar = usePuedeAca()("armado");
  const ancho = useAncho();

  const [resumen,    setResumen]    = useState(null);   // partidos de todas las categorías (para los botones de fecha)
  const [catSel,     setCatSel]     = useState("todas");
  const [jornadaSel, setJornadaSel] = useState(null);
  const [partidos,   setPartidos]   = useState(null);   // { catId: [partidos de la fecha] }, leídos directo de la base
  const [cargando,   setCargando]   = useState(false);
  const [sinGuardar, setSinGuardar] = useState(0);
  const [editDia,    setEditDia]    = useState(null);
  const [guardandoDia, setGuardandoDia] = useState(false);
  const [moverAbierto, setMoverAbierto] = useState(false);
  const [version,      setVersion]      = useState(0);      // sube para volver a leer todo
  const [libreIZ,      setLibreIZ]      = useState(null);   // club libre para armar un interzonal
  const [fechaIZ,      setFechaIZ]      = useState(false);  // ventana de fecha interzonal
  const conInterzonal = puedeArmar && !grupoId;             // solo en zonas de liga
  const [moviendo,     setMoviendo]     = useState(false);
  const [flyer,        setFlyer]        = useState("");     // ventana de flyers: "fecha" o "completo"

  const filtrar = lista => grupoId ? lista.filter(p => p.grupoId === grupoId) : lista;

  useEffect(() => {
    let vivo = true;
    Promise.all(categorias.map(c => leerPartidosCategoria(zonaRef, c.docId, version > 0).then(ps => filtrar(ps).map(p => ({ ...p, catId: c.docId })))))
      .then(listas => {
        if (!vivo) return;
        const todos = listas.flat();
        setResumen(todos);
        setJornadaSel(prev => prev ?? proximaFecha(todos));
      })
      .catch(() => { if (vivo) { setResumen([]); setJornadaSel(1); } });
    return () => { vivo = false; };
  }, [zonaRef.path, grupoId, categorias.map(c => c.docId).join(","), version]); // eslint-disable-line react-hooks/exhaustive-deps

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
  useEffect(() => { if (jornadaSel != null) { setEditDia(null); setSinGuardar(0); cargarFecha(jornadaSel); } }, [jornadaSel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Aviso al cerrar o recargar la página con resultados sin guardar
  useEffect(() => {
    if (!sinGuardar) return;
    const f = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [sinGuardar]);

  function puedeSalir() {
    return !sinGuardar || window.confirm(`Tenés ${sinGuardar} resultado${sinGuardar !== 1 ? "s" : ""} sin guardar. ¿Salir sin guardar?`);
  }

  function aplicar(cambios) {
    const porId = Object.fromEntries(cambios.map(([ref, datos]) => [ref.path, datos]));
    setPartidos(prev => Object.fromEntries(Object.entries(prev).map(([cat, ps]) => [cat, ps.map(p => porId[p.ref.path] ? { ...p, ...porId[p.ref.path] } : p)])));
    setResumen(prev => prev && prev.map(p => {
      const k = `${zonaRef.path}/categorias/${p.catId}/partidos/${p.docId}`;
      return porId[k] ? { ...p, ...porId[k] } : p;
    }));
  }

  // Fechas y ruedas
  const jornadas = useMemo(() => resumen ? [...new Set(resumen.filter(p => !p.esLibre).map(p => p.jornada))].sort((a, b) => a - b) : [], [resumen]);
  // Fecha interzonal completa: todos sus partidos son interzonales. No cuenta para partir las
  // ruedas (queda en la rueda de la fecha anterior) ni tiene "vuelta".
  const fechaInterzonal = j => { const ps = (resumen || []).filter(p => p.jornada === j && !p.esLibre); return ps.length > 0 && ps.every(p => p.esInterzonal); };
  const normales = jornadas.filter(j => !fechaInterzonal(j));
  const hayRuedas = idaYVuelta && normales.length > 1;
  const mitad = Math.ceil(normales.length / 2);
  const ruedaDe = j => (hayRuedas && normales.filter(x => x <= j).length > mitad) ? 2 : 1;
  const ruedaSel = jornadaSel != null ? ruedaDe(jornadaSel) : 1;
  const deRueda = r => jornadas.filter(j => ruedaDe(j) === r);
  const jornadasRueda = hayRuedas ? deRueda(ruedaSel) : jornadas;

  const delaCat = ps => catSel === "todas" ? ps : ps.filter(p => p.catId === catSel);
  // "Fecha 9 — 14/03 (4/4)" para el selector del celular
  function textoFecha(j) {
    const ps = delaCat(resumen || []).filter(p => p.jornada === j && !p.esLibre);
    const dia = (resumen || []).find(p => p.jornada === j && p.fecha)?.fecha;
    return `Fecha ${j}${dia ? " — " + fechaLeg(dia).slice(0, 5) : ""} (${ps.filter(p => p.jugado).length}/${ps.length})`;
  }
  const selCel = { flex: 1, minWidth: 0, border: "1px solid #d1fae5", borderRadius: 8, padding: "7px 8px", fontSize: 14, fontWeight: 700, width: "100%", color: "#1a3a2a", background: "#fff" };
  const flecha = { flexShrink: 0, width: 34, height: 34, border: "1px solid #d1fae5", borderRadius: 8, background: "#fff", fontSize: 18, fontWeight: 800, color: "#1a3a2a", cursor: "pointer", padding: 0 };

  function elegirRueda(r) {
    if (r === ruedaSel || !puedeSalir()) return;
    const lista = deRueda(r);
    const prox = proximaFecha(delaCat(resumen).filter(p => lista.includes(p.jornada)));
    setJornadaSel(lista.includes(prox) ? prox : lista[0]);
  }
  function elegirFecha(j) { if (j !== jornadaSel && puedeSalir()) setJornadaSel(j); }
  function elegirCat(c) { if (c !== catSel && puedeSalir()) { setCatSel(c); setSinGuardar(0); } }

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

  const todosDeLaFecha = partidos ? Object.values(partidos).flat() : [];
  const diaFecha = todosDeLaFecha.find(p => p.fecha)?.fecha || "";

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

  // ── Intercambiar dos fechas (solo si ninguna tiene partidos jugados) ──
  // Se cambian los partidos de una fecha a la otra; el día queda en su número.
  // Con ida y vuelta se intercambian también las vueltas, si tampoco tienen jugados.
  const jugadaJ = j => (resumen || []).some(p => p.jornada === j && !p.esLibre && p.jugado);
  const diaJ = j => (resumen || []).find(p => p.jornada === j && p.fecha)?.fecha || "";
  function paresIntercambio(a, b) {
    const pares = [[a, b]];
    if (hayRuedas) {
      const ia = normales.indexOf(a), ib = normales.indexOf(b), d = ia < mitad ? mitad : -mitad;
      const va = ia < 0 || ib < 0 ? null : normales[ia + d], vb = ia < 0 || ib < 0 ? null : normales[ib + d];
      if (va != null && vb != null && !jugadaJ(va) && !jugadaJ(vb)) pares.push([va, vb]);
    }
    return pares;
  }
  async function intercambiar(b) {
    const a = jornadaSel;
    const pares = paresIntercambio(a, b);
    const texto = pares.map(([x, y]) => `Fecha ${x} ⇄ Fecha ${y}`).join(" y ");
    if (!window.confirm(`¿Intercambiar ${texto}? Los partidos pasan de una fecha a la otra en todas las categorías. El día de cada fecha queda igual.`)) return;
    setMoviendo(true);
    try {
      const cambios = [];
      pares.forEach(([x, y]) => {
        const dx = diaJ(x), dy = diaJ(y);
        resumen.forEach(p => {
          const ref = doc(zonaRef, "categorias", p.catId, "partidos", p.docId);
          if (p.jornada === x) cambios.push([ref, { jornada: y, fecha: dy }, p]);
          else if (p.jornada === y) cambios.push([ref, { jornada: x, fecha: dx }, p]);
        });
      });
      await escribir(cambios.map(([ref, datos]) => [ref, datos]));
      const porId = new Map(cambios.map(([, datos, p]) => [p.catId + "/" + p.docId, datos]));
      setResumen(prev => prev.map(p => ({ ...p, ...(porId.get(p.catId + "/" + p.docId) || {}) })));
      setMoverAbierto(false);
      await cargarFecha(a);
    } catch (e) {
      window.alert("No se pudo intercambiar: " + e.message);
    } finally {
      setMoviendo(false);
    }
  }

  function recargar(j) {
    setVersion(v => v + 1);
    if (j != null && j !== jornadaSel) setJornadaSel(j); else cargarFecha(jornadaSel);
  }
  async function deshacerIZ(cruce) {
    if (!window.confirm(`¿Deshacer el interzonal ${cruce.localNombre} vs ${cruce.visitanteNombre}? Se borra en las dos zonas y los dos clubes vuelven a quedar libres.`)) return;
    try {
      await deshacerInterzonal({ zonaRef, partidos: Object.entries(cruce.porCat).map(([catId, p]) => ({ catId, docId: p.docId })), clubesA: clubes.map(c => c.docId) });
      recargar();
    } catch (e) { window.alert("No se pudo deshacer: " + e.message); }
  }
  async function quitarFechaIZ() {
    const p = (resumen || []).find(x => x.jornada === jornadaSel && x.esInterzonal);
    if (!p) return;
    if (!window.confirm(`¿Quitar la Fecha ${jornadaSel} interzonal? Se borra en esta zona y en ${p.interzonal?.zonaNombre || "la otra"}, y las fechas siguientes vuelven un número.`)) return;
    try {
      await quitarFechaInterzonal({ zonaRef, categorias, numero: jornadaSel, zonaBId: p.interzonal.zonaId });
      recargar(Math.max(1, jornadaSel - 1));
    } catch (e) { window.alert("No se pudo quitar: " + e.message); }
  }

  if (!resumen || jornadaSel == null) return <Spinner />;
  const solapasFlyer = (
    <div role="group" aria-label="Qué flyer" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {[["fecha", `Fecha ${jornadaSel}`], ["completo", "Fixture completo"]].map(([id, nombre]) => <Chip key={id} activo={flyer === id} onClick={() => setFlyer(id)}>{nombre}</Chip>)}
    </div>
  );
  if (jornadas.length === 0) return <EmptyState icono="planilla" titulo="Sin partidos" descripcion="Todavía no hay partidos en este fixture" />;

  const delaFechaCat = delaCat(todosDeLaFecha).filter(p => !p.esLibre);
  const cargados = delaFechaCat.filter(p => p.jugado).length;

  return (
    <>
      {/* Filas de botones (compu) o selectores (celular) */}
      {ancho ? <div style={{ display: "flex", flexDirection: "column", gap: 6, background: "#fff", border: "1px solid #d1fae5", borderRadius: 12, padding: "8px 12px" }}>
        {categorias.length > 1 && (
          <FilaBotones etiqueta="Categoría" envolver={ancho}>
            <Chip activo={catSel === "todas"} onClick={() => elegirCat("todas")} title="Todas las categorías, por cruce de clubes">Todas</Chip>
            {categorias.map(c => <Chip key={c.docId} activo={catSel === c.docId} onClick={() => elegirCat(c.docId)}>{c.nombre}</Chip>)}
          </FilaBotones>
        )}
        <FilaBotones etiqueta="Fecha" envolver={ancho} fijo={hayRuedas && <>
            <Chip activo={ruedaSel === 1} onClick={() => elegirRueda(1)} title="1ª rueda (ida)">1ª rueda</Chip>
            <Chip activo={ruedaSel === 2} onClick={() => elegirRueda(2)} title="2ª rueda (vuelta)">2ª rueda</Chip>
          </>}>
          {jornadasRueda.map(j => {
            const ps = delaCat(resumen).filter(p => p.jornada === j);
            const tono = TONO_FECHA[estadoFecha(ps)];
            const dia = resumen.find(p => p.jornada === j && p.fecha)?.fecha;
            const sel = j === jornadaSel;
            return (
              <button key={j} onClick={() => elegirFecha(j)} title={`Fecha ${j}${dia ? " — " + fechaLeg(dia) : ""}`}
                style={{ ...tono, flexShrink: 0, width: 28, height: 28, padding: 0, borderRadius: "50%", cursor: "pointer", fontSize: 12, fontWeight: 800,
                  outline: sel ? "2px solid #1a3a2a" : "none", outlineOffset: 1, margin: 2 }}>
                {j}
              </button>
            );
          })}
        </FilaBotones>
      </div> : (
        // En el celular: selectores (el teléfono abre la lista completa, grande y fácil de elegir)
        <div style={{ display: "flex", flexDirection: "column", gap: 6, background: "#fff", border: "1px solid #d1fae5", borderRadius: 12, padding: "8px 12px" }}>
          {categorias.length > 1 && (
            <select value={catSel} onChange={e => elegirCat(e.target.value)} style={selCel} aria-label="Categoría">
              <option value="todas">Todas las categorías</option>
              {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
            </select>
          )}
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button style={flecha} disabled={jornadas.indexOf(jornadaSel) <= 0}
              onClick={() => elegirFecha(jornadas[jornadas.indexOf(jornadaSel) - 1])} aria-label="Fecha anterior">‹</button>
            <select value={jornadaSel ?? ""} onChange={e => elegirFecha(Number(e.target.value))} style={selCel} aria-label="Fecha">
              {(hayRuedas ? [[1, deRueda(1)], [2, deRueda(2)]] : [[0, jornadas]]).map(([r, lista]) => {
                const ops = lista.map(j => <option key={j} value={j}>{textoFecha(j)}</option>);
                return r ? <optgroup key={r} label={r === 1 ? "1ª rueda" : "2ª rueda"}>{ops}</optgroup> : ops;
              })}
            </select>
            <button style={flecha} disabled={jornadas.indexOf(jornadaSel) >= jornadas.length - 1}
              onClick={() => elegirFecha(jornadas[jornadas.indexOf(jornadaSel) + 1])} aria-label="Fecha siguiente">›</button>
          </div>
        </div>
      )}

      {/* Encabezado de la fecha */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 14, fontWeight: 800, color: "#1a3a2a" }}>
          Fecha {jornadaSel}{diaFecha ? ` — ${fechaLeg(diaFecha)}` : " — sin día"}
        </span>
        <span style={{ fontSize: 12, color: "#6b7280" }}>· {cargados}/{delaFechaCat.length} cargados ·</span>
        {puedeArmar && editDia === null && (
          <button style={btnChico} onClick={() => setEditDia(diaFecha)}><Ic n="fixture" /> Cambiar día</button>
        )}
        {conInterzonal && editDia === null && (
          fechaInterzonal(jornadaSel) && !jugadaJ(jornadaSel)
            ? <button style={{ ...btnChico, color: "#b91c1c", borderColor: "#fecaca" }} onClick={quitarFechaIZ}><Ic n="cruz" /> Quitar fecha interzonal</button>
            : <button style={btnChico} onClick={() => setFechaIZ(true)} title="Agregar una fecha con cruces contra otra zona"><Ic n="cruzar" /> Fecha interzonal</button>
        )}
        {puedeArmar && editDia === null && (
          <div style={{ position: "relative" }}>
            <button style={btnChico} onClick={() => setMoverAbierto(v => !v)} disabled={moviendo}
              title={jugadaJ(jornadaSel) ? "Esta fecha ya tiene partidos jugados" : "Intercambiar esta fecha con otra"}>
              {moviendo ? "..." : <><Ic n="mover" /> Mover fecha</>}
            </button>
            {moverAbierto && (
              <>
                <div onClick={() => setMoverAbierto(false)} style={{ position: "fixed", inset: 0, zIndex: 19 }} />
                <div style={{ position: "absolute", left: 0, top: "110%", zIndex: 20, background: "#fff", border: "1px solid #d1fae5", borderRadius: 10, boxShadow: "0 6px 18px rgba(0,0,0,0.12)", padding: 8, minWidth: 240, maxHeight: 320, overflowY: "auto" }}>
                  {jugadaJ(jornadaSel) ? (
                    <div style={{ fontSize: 12, color: "#6b7280", padding: 4 }}>Esta fecha ya tiene partidos jugados: no se puede mover.</div>
                  ) : fechaInterzonal(jornadaSel) ? (
                    <div style={{ fontSize: 12, color: "#6b7280", padding: 4 }}>Es una fecha interzonal: para cambiarla de lugar, quitala y volvé a agregarla en otro número.</div>
                  ) : (
                    <>
                      <div style={{ fontSize: 11, color: "#6b7280", padding: "2px 4px 6px" }}>
                        Intercambiar la Fecha {jornadaSel} con:{hayRuedas ? " (también se intercambian sus vueltas)" : ""}
                      </div>
                      {jornadasRueda.filter(j => j !== jornadaSel).map(j => (
                        <MenuItem key={j} onClick={() => intercambiar(j)} deshabilitado={jugadaJ(j) || fechaInterzonal(j)} ayuda={jugadaJ(j) ? "Tiene partidos jugados" : fechaInterzonal(j) ? "Es una fecha interzonal" : ""}>
                          Fecha {j}{diaJ(j) ? ` — ${fechaLeg(diaJ(j)).slice(0, 5)}` : ""}
                        </MenuItem>
                      ))}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}
        {editDia === null && partidos && !cargando && (
          <button style={btnChico} onClick={() => setFlyer("fecha")} title="Armar una imagen de esta fecha, o el fixture completo para imprimir o compartir"><Ic n="imagen" /> Flyer</button>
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

      {cargando || !partidos ? <Spinner /> : catSel === "todas" ? (
        <FechaTodas key={jornadaSel} cruces={cruces} libres={libres} categorias={categorias} clubes={clubes} ligaId={ligaId}
          onInterzonal={conInterzonal ? (id, nombre) => setLibreIZ({ id, nombre }) : null}
          onDeshacerInterzonal={conInterzonal ? deshacerIZ : null}
          onAplicar={aplicar} ancho={ancho} onSinGuardar={setSinGuardar} />
      ) : (
        <FechaCategoria partidos={partidos[catSel] || []} catId={catSel} clubes={clubes} ligaId={ligaId}
          zonaRef={zonaRef} onAplicar={aplicar} ancho={ancho} />
      )}

      {flyer === "completo" && (
        <FlyerFixtureModal zonaRef={zonaRef} ligaId={ligaId} grupoId={grupoId} categorias={categorias} clubes={clubes}
          partidos={resumen} catInicial={catSel} solapas={solapasFlyer} onClose={() => setFlyer("")} />
      )}
      {flyer === "fecha" && partidos && (
        <FlyerModal zonaRef={zonaRef} ligaId={ligaId} grupoId={grupoId} jornada={jornadaSel} categorias={categorias} clubes={clubes}
          partidos={partidos} catInicial={catSel} solapas={solapasFlyer} onClose={() => setFlyer("")} />
      )}
      {libreIZ && (
        <InterzonalLibreModal zonaRef={zonaRef} categorias={categorias} jornada={jornadaSel} club={libreIZ}
          onClose={() => setLibreIZ(null)} onListo={() => { setLibreIZ(null); recargar(); }} />
      )}
      {fechaIZ && (
        <FechaInterzonalModal zonaRef={zonaRef} categorias={categorias} clubesA={clubes} ultimaFecha={jornadas.length ? Math.max(...jornadas) : 0}
          onClose={() => setFechaIZ(false)} onListo={n => { setFechaIZ(false); recargar(n); }} />
      )}
    </>
  );
}

// ── Una categoría: las filas de siempre ──────────────────────────────────────────────
function FechaCategoria({ partidos, catId, clubes, ligaId, zonaRef, onAplicar, ancho }) {
  const [goles, setGoles] = useState(null);
  const lista = [...partidos].sort((a, b) => (a.esLibre ? 1 : 0) - (b.esLibre ? 1 : 0) || (a.orden ?? 0) - (b.orden ?? 0));
  async function guardar(p, datos) {
    const cambios = [[p.ref, datos]];
    await escribir(cambios);
    onAplicar(cambios);
  }
  if (!lista.length) return <EmptyState icono="planilla" titulo="Sin partidos" descripcion="Esta categoría no tiene partidos en esta fecha" />;
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {lista.map(p => p.esLibre
          ? <LibreRow key={p.docId} partido={p} clubes={clubes} />
          : <PartidoRowInline key={p.docId} partido={p} clubes={clubes} fila={ancho}
              onGuardar={datos => guardar(p, datos)}
              onAbrirGoles={() => setGoles(p.docId)}
              ruta={`${zonaRef.path}/categorias/${catId}/partidos/${p.docId}`} />
        )}
      </div>
      {goles && (
        <GolesModal partido={partidos.find(p => p.docId === goles)} clubes={clubes} ligaId={ligaId} catId={catId}
          onGuardar={async d => { await guardar(partidos.find(p => p.docId === goles), d); setGoles(null); }}
          onClose={() => setGoles(null)} />
      )}
    </>
  );
}

// ── Todas: cruces con todas sus categorías, un solo Guardar ───────────────────────────
function estadoInicial(p) {
  return {
    gl:   p.jugado && !p.perdidoAmbos && p.golesLocal     != null ? String(p.golesLocal)     : "",
    gv:   p.jugado && !p.perdidoAmbos && p.golesVisitante != null ? String(p.golesVisitante) : "",
    modo: p.jugado ? (p.perdidoAmbos ? "ambos" : p.wo === "local" ? "wo-local" : p.wo === "visitante" ? "wo-visitante" : "") : "",
  };
}
const igual = (a, b) => a.gl === b.gl && a.gv === b.gv && a.modo === b.modo;

function FechaTodas({ cruces, libres, categorias, clubes, ligaId, onAplicar, ancho, onSinGuardar, onInterzonal, onDeshacerInterzonal }) {
  const puedeAca       = usePuedeAca();
  const puedeResultado = puedeAca("resultados");
  const reglas         = useReglasZona();

  const todos = cruces.flatMap(cr => Object.values(cr.porCat));
  const [filas, setFilas] = useState(() => Object.fromEntries(todos.map(p => [p.ref.path, estadoInicial(p)])));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [goles, setGoles] = useState(null);       // partido con el modal de goles abierto
  const [historial, setHistorial] = useState(null);

  const fila = p => filas[p.ref.path] || estadoInicial(p);
  const cambiados = todos.filter(p => !igual(fila(p), estadoInicial(p)));
  const esCambiado = p => cambiados.includes(p);
  useEffect(() => { onSinGuardar(cambiados.length); }, [cambiados.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const catsUsadas = categorias.filter(c => cruces.some(cr => cr.porCat[c.docId]));
  const nombreCat = id => categorias.find(c => c.docId === id)?.nombre || "";

  function setFila(p, cambio) {
    setError("");
    setFilas(prev => ({ ...prev, [p.ref.path]: { ...(prev[p.ref.path] || estadoInicial(p)), ...cambio } }));
  }
  function elegirModo(p, modo) {
    const g = String(reglas.woGoles ?? 2);
    if (modo === "wo-local")          setFila(p, { modo, gl: "0", gv: g });
    else if (modo === "wo-visitante") setFila(p, { modo, gl: g, gv: "0" });
    else if (modo === "ambos")        setFila(p, { modo, gl: "", gv: "" });
    else                              setFila(p, { modo });
  }

  function datosDe(p) {
    const f = fila(p);
    if (f.modo === "ambos") return { jugado: true, golesLocal: 0, golesVisitante: 0, perdidoAmbos: true, wo: null, woDescuento: null, postergado: false };
    const llenos = f.gl !== "" && f.gv !== "";
    if (!llenos && (f.gl !== "" || f.gv !== "")) throw new Error(`Falta un resultado: ${p.localNombre} vs ${p.visitanteNombre}, ${nombreCat(p.catId)}.`);
    if (!llenos) return { jugado: false, golesLocal: null, golesVisitante: null, perdidoAmbos: false, wo: null, woDescuento: null, goles: [], tarjetas: [] };
    const wo = f.modo === "wo-local" ? "local" : f.modo === "wo-visitante" ? "visitante" : null;
    return {
      jugado: true, golesLocal: parseInt(f.gl), golesVisitante: parseInt(f.gv), perdidoAmbos: false, postergado: false,
      wo, woDescuento: wo ? (p.wo === wo && p.woDescuento != null ? p.woDescuento : (reglas.woDescuento ?? 0)) : null,
    };
  }

  async function guardar() {
    let cambios;
    try { cambios = cambiados.map(p => [p.ref, datosDe(p)]); }
    catch (e) { setError(e.message); return; }
    const pierde = cambiados.filter((p, i) => cambios[i][1].jugado === false && ((p.goles || []).length || (p.tarjetas || []).length));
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

  const props = { fila, setFila, elegirModo, esCambiado, puedeResultado, clubes, onGoles: setGoles, onHistorial: setHistorial, onAplicar, hayCambios: cambiados.length > 0, onDeshacerInterzonal };

  return (
    <>
      {ancho ? (
        <TablaCruces cruces={cruces} cats={catsUsadas} {...props} />
      ) : (
        cruces.map(cr => <CruceCard key={cr.clave} cruce={cr} cats={catsUsadas.filter(c => cr.porCat[c.docId])} {...props} />)
      )}

      {libres.map(([id, nombre]) => {
        const club = clubes.find(c => c.docId === id);
        return (
          <div key={id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 6px" }}>
            <LogoMini club={club} size={20} />
            <span style={{ fontSize: 12, color: "#374151" }}>{club?.nombre || nombre}</span>
            <span style={{ fontSize: 11, fontWeight: 700, background: "#fef9c3", color: "#854d0e", padding: "2px 8px", borderRadius: 20 }}>LIBRE</span>
            {onInterzonal && (
              <button onClick={() => onInterzonal(id, club?.nombre || nombre)} title="Que juegue con un club libre de otra zona"
                style={{ ...btnChico, padding: "2px 8px" }}><Ic n="invertir" /> Interzonal</button>
            )}
          </div>
        );
      })}

      {(cambiados.length > 0 || error) && puedeResultado && (
        <div style={{ position: "sticky", bottom: 8, zIndex: 5, background: "#fff", border: "1px solid #d1fae5", borderRadius: 12, padding: 8, boxShadow: "0 4px 14px rgba(0,0,0,0.10)" }}>
          {error && <div style={{ fontSize: 12, color: "#dc2626", marginBottom: 6 }}>{error}</div>}
          {cambiados.length > 0 && (
            <button onClick={guardar} disabled={guardando}
              style={{ width: "100%", background: guardando ? "#6b7280" : "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
              {guardando ? "Guardando..." : `✓ Guardar fecha (${cambiados.length} resultado${cambiados.length !== 1 ? "s" : ""})`}
            </button>
          )}
        </div>
      )}

      {goles && (
        <GolesModal partido={goles} clubes={clubes} ligaId={ligaId} catId={goles.catId}
          onGuardar={async d => {
            const cambios = [[goles.ref, d]];
            await escribir(cambios);
            onAplicar(cambios);
            setGoles(null);
          }}
          onClose={() => setGoles(null)} />
      )}
      {historial && (
        <HistorialModal ruta={historial.ref.path} onClose={() => setHistorial(null)}
          titulo={`${historial.localNombre} vs ${historial.visitanteNombre} · ${nombreCat(historial.catId)}`} />
      )}
    </>
  );
}

// Casillero de resultado (dos números y el menú de W.O. / perdido ambos)
function Resultado({ p, fila, setFila, elegirModo, puedeResultado, clubes, compacto }) {
  const f = fila(p);
  const deshab = !puedeResultado || f.modo === "ambos" || f.modo.startsWith("wo");
  const lClub = clubes.find(c => c.docId === p.localId);
  const vClub = clubes.find(c => c.docId === p.visitanteId);
  const inp = { display: "inline-block", width: compacto ? 36 : 38, textAlign: "center", border: "1px solid #dcfce7", borderRadius: 6, padding: "4px 2px", fontSize: 14, fontWeight: 700, color: "#111827", background: deshab ? "#f9fafb" : "#fff", outline: "none" };
  const menu = puedeResultado && (
    <select value={f.modo} onChange={e => elegirModo(p, e.target.value)} title="Perdido para ambos o W.O."
      style={{ width: compacto ? "100%" : 78, maxWidth: compacto ? 96 : undefined, border: "1px solid #e5e7eb", borderRadius: 6, padding: "2px", fontSize: 10, color: f.modo ? "#b45309" : "#9ca3af", background: "#fff" }}>
      <option value="">Normal</option>
      <option value="ambos">Perdido ambos</option>
      <option value="wo-local">W.O. {lClub?.nombre || p.localNombre || "local"} (no vino)</option>
      <option value="wo-visitante">W.O. {vClub?.nombre || p.visitanteNombre || "visitante"} (no vino)</option>
    </select>
  );
  const numeros = f.modo === "ambos"
    ? <span style={{ fontSize: 11, fontWeight: 700, color: "#dc2626", whiteSpace: "nowrap" }}>Perdido ambos</span>
    : <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
        <input type="number" min="0" value={f.gl} disabled={deshab} onChange={e => setFila(p, { gl: e.target.value })} style={inp} className="gol-celda" aria-label="Goles local" />
        <span style={{ color: "#9ca3af", fontWeight: 700 }}>-</span>
        <input type="number" min="0" value={f.gv} disabled={deshab} onChange={e => setFila(p, { gv: e.target.value })} style={inp} className="gol-celda" aria-label="Goles visitante" />
      </span>;
  if (compacto) {
    const woDe = f.modo === "wo-local" ? (lClub?.nombre || p.localNombre) : f.modo === "wo-visitante" ? (vClub?.nombre || p.visitanteNombre) : "";
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
        {numeros}
        {woDe && <span title={`W.O.: no vino ${woDe}`} style={{ fontSize: 9, fontWeight: 800, color: "#b45309", background: "#fef3c7", borderRadius: 4, padding: "0 5px" }}>W.O.</span>}
      </div>
    );
  }
  return <>{numeros}{menu}</>;
}

function BotonGoles({ p, esCambiado, onGoles }) {
  const puedeAca = usePuedeAca();
  if (!p.jugado || esCambiado(p) || !(puedeAca("goleadores") || puedeAca("tarjetas"))) return null;
  const total = (p.goles || []).reduce((s, g) => s + (g.cantidad || 1), 0);
  const faltan = !p.perdidoAmbos && !p.wo && total !== (p.golesLocal ?? 0) + (p.golesVisitante ?? 0);
  return <button style={{ ...btnChico, padding: "2px 6px" }} title="Goles y tarjetas" onClick={() => onGoles(p)}><Ic n="pelota" />{faltan && <Ic n="alerta" />}</button>;
}

// En la compu: cruces en filas, categorías en columnas
function TablaCruces({ cruces, cats, ...props }) {
  const { clubes, esCambiado } = props;
  // Si no entra al lado del menú, se desliza la planilla y no toda la pantalla
  const necesita = 240 + cats.length * 104;
  const cajaRef = useRef(null);
  const [lugar, setLugar] = useState(Infinity);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setLugar(e.contentRect.width));
    o.observe(cajaRef.current);
    return () => o.disconnect();
  }, []);
  return (
    <div ref={cajaRef} style={{ background: "#fff", border: "1px solid #d1fae5", borderRadius: 12, overflowX: lugar < necesita ? "auto" : "visible" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", minWidth: necesita }}>
        <thead>
          <tr>
            <th style={{ width: 240, textAlign: "left", padding: "9px 12px", fontSize: 11, color: "#6b7280", borderBottom: "1px solid #d1fae5" }}>Cruce</th>
            {cats.map(c => (
              <th key={c.docId} style={{ padding: "9px 4px", fontSize: 11, color: "#374151", borderBottom: "1px solid #d1fae5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.nombre}>{c.nombre}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cruces.map(cr => {
            const lClub = clubes.find(c => c.docId === cr.localId);
            const vClub = clubes.find(c => c.docId === cr.visitanteId);
            return (
              <tr key={cr.clave} style={{ borderBottom: "1px solid #f0fdf4" }}>
                <td style={{ padding: "8px 12px", verticalAlign: "middle" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 700 }}>
                        <LogoMini club={lClub} size={18} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{lClub?.nombre || cr.localNombre}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 700, marginTop: 3 }}>
                        <LogoMini club={vClub} size={18} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{vClub?.nombre || cr.visitanteNombre}</span>
                      </div>
                    </div>
                    <MenuCalendario cruce={cr} {...props} />
                  </div>
                  <EstadoCruce cruce={cr} />
                </td>
                {cats.map(c => {
                  const p = cr.porCat[c.docId];
                  if (!p) return <td key={c.docId} style={{ textAlign: "center", color: "#d1d5db" }}>—</td>;
                  return (
                    <td key={c.docId} style={{ padding: "6px 4px", textAlign: "center", verticalAlign: "middle", background: esCambiado(p) ? "#fffbeb" : undefined }}>
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "center", gap: 1 }}>
                        <Resultado p={p} compacto {...props} />
                        <MenuCelda p={p} {...props} />
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// En el celular: una tarjeta por cruce
function CruceCard({ cruce, cats, ...props }) {
  const { clubes, esCambiado, onGoles, onHistorial } = props;
  const lClub = clubes.find(c => c.docId === cruce.localId);
  const vClub = clubes.find(c => c.docId === cruce.visitanteId);
  return (
    <Card>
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
        <MenuCalendario cruce={cruce} {...props} />
      </div>
      <EstadoCruce cruce={cruce} relleno />
      <div style={{ padding: "4px 12px 8px" }}>
        {cats.map(c => {
          const p = cruce.porCat[c.docId];
          return (
            <div key={c.docId} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 0", borderTop: "1px solid #f9fafb" }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: esCambiado(p) ? "#b45309" : "#374151", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {c.nombre}{p.postergado && !p.jugado && <> <Ic n="pausa" /></>}
              </span>
              <Resultado p={p} {...props} />
              <BotonGoles p={p} esCambiado={esCambiado} onGoles={onGoles} />
              <button style={{ ...btnChico, padding: "3px 6px", border: "1px solid #e5e7eb" }} title="Historial de cambios" onClick={() => onHistorial(p)}><Ic n="historial" /></button>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function EstadoCruce({ cruce, relleno }) {
  const ps = Object.values(cruce.porCat);
  const postergado = ps.some(p => p.postergado && !p.jugado);
  const reprog = ps.find(p => p.fechaReprogramada && !p.jugado)?.fechaReprogramada;
  const iz = ps.find(p => p.esInterzonal)?.interzonal;
  const etiquetaIZ = iz && (
    <div style={{ marginTop: relleno ? 0 : 5, padding: relleno ? "5px 12px" : "2px 6px", background: "#eff6ff", borderRadius: relleno ? 0 : 6, fontSize: 11, fontWeight: 700, color: "#1d4ed8" }}>
      <Ic n="cruzar" /> Interzonal · {iz.zonaNombre}
    </div>
  );
  if (!postergado && !reprog) return etiquetaIZ || null;
  return (<>{etiquetaIZ}
    <div style={{ marginTop: relleno ? 0 : 5, padding: relleno ? "6px 12px" : "2px 6px", background: "#fff7ed", borderRadius: relleno ? 0 : 6, fontSize: 11, fontWeight: 600, color: "#b45309" }}>
      {postergado ? <><Ic n="pausa" /> Postergado — sin día</> : <><Ic n="fixture" /> Se juega el {fechaLeg(reprog)}</>}
      {ps.some(p => p.jugado) && <span style={{ fontWeight: 400 }}> (las sin jugar)</span>}
    </div>
  </>);
}

// Menú que se abre al lado de su botón, por encima de todo: no queda encerrado en la tabla
// cuando esta se desliza. Si abajo no entra, se abre para arriba. ancla: ref del contenedor del botón
function MenuFlotante({ ancla, onCerrar, children, style }) {
  const caja = useRef(null);
  useLayoutEffect(() => {
    const ubicar = () => {
      const m = caja.current, b = ancla.current?.getBoundingClientRect();
      if (!m || !b) return;
      const W = document.documentElement.clientWidth, H = window.innerHeight;
      const abajo = b.bottom + 4, arriba = b.top - 4 - m.offsetHeight;
      const y = abajo + m.offsetHeight <= H - 8 || (arriba < 8 && H - b.bottom >= b.top) ? abajo : arriba;
      m.style.top = Math.max(8, Math.min(y, H - 8 - m.offsetHeight)) + "px";
      m.style.left = Math.max(8, Math.min(b.right - m.offsetWidth, W - 8 - m.offsetWidth)) + "px";
    };
    const tecla = e => { if (e.key === "Escape") onCerrar(); };
    ubicar();
    window.addEventListener("scroll", ubicar, true);
    window.addEventListener("resize", ubicar);
    window.addEventListener("keydown", tecla);
    return () => {
      window.removeEventListener("scroll", ubicar, true);
      window.removeEventListener("resize", ubicar);
      window.removeEventListener("keydown", tecla);
    };
  });
  return createPortal(
    <>
      <div onClick={onCerrar} style={{ position: "fixed", inset: 0, zIndex: 89 }} />
      <div ref={caja} style={{ position: "fixed", top: 0, left: 0, zIndex: 90, background: "#fff", border: "1px solid #d1fae5", borderRadius: 10, boxShadow: "0 6px 18px rgba(0,0,0,0.16)", display: "flex", flexDirection: "column",
        boxSizing: "border-box", maxWidth: "calc(100vw - 16px)", maxHeight: "calc(100vh - 16px)", overflowY: "auto", textAlign: "left", ...style }}>
        {children}
      </div>
    </>, document.body);
}

// ⋮ de cada celda de la planilla: W.O., goles y tarjetas, historial
function MenuCelda({ p, fila, elegirModo, puedeResultado, clubes, esCambiado, onGoles, onHistorial }) {
  const puedeAca = usePuedeAca();
  const [abierto, setAbierto] = useState(false);
  const ancla = useRef(null);
  const f = fila(p);
  const nomL = clubes.find(c => c.docId === p.localId)?.nombre || p.localNombre || "el local";
  const nomV = clubes.find(c => c.docId === p.visitanteId)?.nombre || p.visitanteNombre || "el visitante";
  const verGoles = p.jugado && !esCambiado(p) && (puedeAca("goleadores") || puedeAca("tarjetas"));
  const total = (p.goles || []).reduce((s, g) => s + (g.cantidad || 1), 0);
  const faltan = verGoles && !p.perdidoAmbos && !p.wo && total !== (p.golesLocal ?? 0) + (p.golesVisitante ?? 0);
  const elegir = v => { setAbierto(false); elegirModo(p, v); };
  const op = (v, txt) => (
    <MenuItem onClick={() => elegir(v)}><span style={{ display: "inline-block", width: 14, color: "#166534" }}>{f.modo === v ? "✓" : ""}</span>{txt}</MenuItem>
  );
  return (
    <div ref={ancla} style={{ position: "relative", flexShrink: 0 }}>
      <button onClick={() => setAbierto(a => !a)} title={faltan ? "Más opciones (faltan goles o tarjetas)" : "Más opciones"}
        style={{ position: "relative", background: "none", border: "none", cursor: "pointer", padding: "4px 3px", fontSize: 16, lineHeight: 1, color: "#6b7280", fontWeight: 900 }}>
        ⋮
        {faltan && <span style={{ position: "absolute", top: 2, right: 0, width: 7, height: 7, borderRadius: "50%", background: "#f59e0b" }} />}
      </button>
      {abierto && (
          <MenuFlotante ancla={ancla} onCerrar={() => setAbierto(false)} style={{ minWidth: 220, padding: 6, gap: 2 }}>
            {puedeResultado && <>
              {op("", "Resultado normal")}
              {op("ambos", "Perdido para ambos")}
              {op("wo-local", `W.O.: no vino ${nomL}`)}
              {op("wo-visitante", `W.O.: no vino ${nomV}`)}
              <div style={{ borderTop: "1px solid #f0fdf4", margin: "3px 0" }} />
            </>}
            {verGoles && <MenuItem onClick={() => { setAbierto(false); onGoles(p); }}><Ic n="pelota" /> Goles y tarjetas{faltan && <> <Ic n="alerta" /></>}</MenuItem>}
            <MenuItem onClick={() => { setAbierto(false); onHistorial(p); }}><Ic n="historial" /> Historial de cambios</MenuItem>
          </MenuFlotante>
      )}
    </div>
  );
}

// Calendario de un cruce: postergar, reprogramar, volver al día de la fecha, invertir localía
function MenuCalendario({ cruce, onAplicar, hayCambios, onDeshacerInterzonal }) {
  const puedeArmar = usePuedeAca()("armado");
  const [abierto, setAbierto] = useState(false);
  const [reprogramar, setReprogramar] = useState(null);
  const ancla = useRef(null);
  if (!puedeArmar) return null;

  const ps = Object.values(cruce.porCat);
  const algunoJugado = ps.some(p => p.jugado);
  const postergado = ps.some(p => p.postergado && !p.jugado);
  const reprog = ps.find(p => p.fechaReprogramada && !p.jugado)?.fechaReprogramada;

  async function cambiar(datos) {
    setAbierto(false);
    const cambios = ps.filter(p => !p.jugado).map(p => [p.ref, datos(p)]);
    if (!cambios.length) return;
    try {
      await escribir(cambios);
      onAplicar(cambios);
    } catch (e) { window.alert("No se pudo cambiar: " + e.message); }
  }
  async function invertir() {
    if (algunoJugado) return;
    if (hayCambios) { window.alert("Primero guardá los resultados cargados de esta fecha."); return; }
    if (!window.confirm(`¿Invertir la localía? Va a quedar ${cruce.visitanteNombre} de local en todas las categorías de este cruce.`)) return;
    await cambiar(p => ({ localId: p.visitanteId, visitanteId: p.localId, localNombre: p.visitanteNombre ?? "", visitanteNombre: p.localNombre ?? "" }));
  }

  return (
    <div ref={ancla} style={{ position: "relative", flexShrink: 0 }}>
      <button style={{ ...btnChico, padding: "3px 8px" }} onClick={() => setAbierto(a => !a)} title="Calendario de este cruce"><Ic n="fixture" /></button>
      {abierto && (
        <MenuFlotante ancla={ancla} onCerrar={() => setAbierto(false)} style={{ minWidth: 210, padding: 6, gap: 2 }}>
          {!postergado && <MenuItem onClick={() => cambiar(() => ({ postergado: true, fechaReprogramada: "" }))}><Ic n="pausa" /> Postergar (sin día)</MenuItem>}
          <MenuItem onClick={() => { setAbierto(false); setReprogramar(reprog || ""); }}><Ic n="fixture" /> Reprogramar (poner día)</MenuItem>
          {(postergado || reprog) && <MenuItem onClick={() => cambiar(() => ({ postergado: false, fechaReprogramada: "" }))}><Ic n="volver" /> Vuelve al día de la fecha</MenuItem>}
          <MenuItem onClick={invertir} deshabilitado={algunoJugado} ayuda={algunoJugado ? "Ya hay categorías jugadas" : ""}><Ic n="invertir" /> Invertir localía</MenuItem>
          {onDeshacerInterzonal && ps.some(p => p.esInterzonal) && (
            <MenuItem onClick={() => { setAbierto(false); onDeshacerInterzonal(cruce); }} deshabilitado={algunoJugado} ayuda={algunoJugado ? "Ya hay categorías jugadas" : "Los dos clubes vuelven a quedar libres"}><Ic n="cruz" /> Deshacer interzonal</MenuItem>
          )}
        </MenuFlotante>
      )}
      {reprogramar !== null && (
        <MenuFlotante ancla={ancla} onCerrar={() => setReprogramar(null)} style={{ minWidth: 210, padding: 10, gap: 8 }}>
          <span style={{ fontSize: 12, color: "#374151" }}>Se juega el</span>
          <input type="date" value={reprogramar} onChange={e => setReprogramar(e.target.value)}
            style={{ border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 8px", fontSize: 12 }} />
          <div style={{ display: "flex", gap: 6 }}>
            <button style={{ ...btnChico, flex: 1, background: "#1a3a2a", color: "#4ade80", border: "none" }} disabled={!reprogramar}
              onClick={async () => { await cambiar(() => ({ postergado: false, fechaReprogramada: reprogramar })); setReprogramar(null); }}>Guardar</button>
            <button style={{ ...btnChico, flex: 1 }} onClick={() => setReprogramar(null)}>Cancelar</button>
          </div>
        </MenuFlotante>
      )}
    </div>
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

// ── Armado: completar los días de todas las fechas de una vez ─────────────────────────
// Suma días a una fecha "aaaa-mm-dd" (en UTC, para que no la corra el huso horario)
export function sumarDias(iso, dias) {
  const [y, m, d] = iso.split("-").map(Number);
  const f = new Date(Date.UTC(y, m - 1, d + dias));
  return f.toISOString().slice(0, 10);
}

// "Primera fecha el [día], cada [7] días → Completar": llama a onCompletar(inicio, dias)
export function CompletarFechas({ onCompletar, hayDias }) {
  const [inicio, setInicio] = useState("");
  const [dias, setDias] = useState("7");
  const n = parseInt(dias);
  const valido = !!inicio && n >= 1 && n <= 60;
  function completar() {
    if (!valido) return;
    if (hayDias && !window.confirm("Ya hay días cargados en algunas fechas. ¿Reemplazarlos?")) return;
    onCompletar(inicio, n);
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", background: "#fff", border: "1px solid #d1fae5", borderRadius: 10, padding: "8px 12px", fontSize: 12, color: "#374151" }}>
      <span style={{ fontWeight: 700 }}><Ic n="fixture" /> Completar días:</span>
      <span>primera fecha el</span>
      <input type="date" value={inicio} onChange={e => setInicio(e.target.value)}
        style={{ border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 8px", fontSize: 12 }} />
      <span>cada</span>
      <input type="number" min="1" max="60" value={dias} onChange={e => setDias(e.target.value)} aria-label="Días entre fechas"
        style={{ display: "inline-block", width: 52, border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 6px", fontSize: 12, textAlign: "center" }} />
      <span>días</span>
      <button onClick={completar} disabled={!valido}
        style={{ background: valido ? "#1a3a2a" : "#e5e7eb", color: valido ? "#4ade80" : "#9ca3af", border: "none", borderRadius: 8, padding: "5px 12px", cursor: valido ? "pointer" : "default", fontSize: 12, fontWeight: 700 }}>
        Completar
      </button>
    </div>
  );
}

// ── Barra fina de arriba: Excel y Editar fixture ──────────────────────────────────────
export function BarraFixture({ exportando, onExportar, errorExport, puedeArmar, hayResultados, onEditar }) {
  const btn = { background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "5px 11px", cursor: "pointer", fontSize: 12, fontWeight: 700, color: "#166534", whiteSpace: "nowrap" };
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: 11, color: "#9ca3af" }}>
          {puedeArmar && hayResultados === true ? <><Ic n="candado" /> Con resultados: no se puede editar el fixture</> : ""}
        </span>
        <button onClick={onExportar} disabled={exportando} style={{ ...btn, cursor: exportando ? "not-allowed" : "pointer" }}>
          {exportando ? "Exportando..." : <><Ic n="bajar" /> Excel</>}
        </button>
        {puedeArmar && hayResultados === false && (
          <button onClick={onEditar} style={{ ...btn, color: "#c2410c", border: "1px solid #fed7aa" }}><Ic n="lapiz" /> Editar fixture</button>
        )}
      </div>
      {errorExport && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "6px 10px", fontSize: 12, color: "#dc2626" }}>{errorExport}</div>
      )}
    </>
  );
}

// ── Armado: mover fechas (cambia el orden de las rondas, no cómo se calculan) ─────────
// orden[posición] = índice de la ronda que se juega en esa fecha. Las flechas intercambian
// con la fecha visible de al lado, dentro de la misma rueda. Con ida y vuelta, la vuelta se
// mueve igual (así la segunda rueda queda en el mismo orden). El día queda en su número.
export function useOrdenFechas(total, idaYVuelta, reinicio, setFechas) {
  const identidad = () => [...Array(total).keys()];
  // si cambian los clubes o la cantidad de fechas, vuelve al orden de siempre
  const clave = `${total}|${reinicio}|${idaYVuelta}`;
  const [estado, setEstado] = useState(() => ({ clave, orden: identidad() }));
  const o = estado.clave === clave ? estado.orden : identidad();
  const mitad = idaYVuelta ? total / 2 : total;

  function destino(pos, dir, visible) {
    const ini = pos < mitad ? 0 : mitad, fin = pos < mitad ? mitad : total;
    for (let q = pos + dir; q >= ini && q < fin; q += dir) if (visible(o[q])) return q;
    return -1;
  }
  function mover(pos, dir, visible) {
    const q = destino(pos, dir, visible);
    if (q < 0) return;
    const pares = [[pos, q]];
    if (idaYVuelta) {
      const d = pos < mitad ? mitad : -mitad;
      if (visible(o[pos + d]) && visible(o[q + d])) pares.push([pos + d, q + d]);
    }
    const nuevo = [...o];
    pares.forEach(([a, b]) => { [nuevo[a], nuevo[b]] = [nuevo[b], nuevo[a]]; });
    // el día queda en la posición: se intercambian los días de las rondas movidas
    setFechas(prev => {
      const f = [...prev];
      pares.forEach(([a, b]) => { [f[o[a]], f[o[b]]] = [f[o[b]], f[o[a]]]; });
      return f;
    });
    setEstado({ clave, orden: nuevo });
  }
  return { orden: o, mover, puede: (pos, dir, visible) => destino(pos, dir, visible) >= 0 };
}

export function FlechasFecha({ onSubir, onBajar, puedeSubir, puedeBajar }) {
  const b = activo => ({ background: "#fff", border: "1px solid #d1fae5", borderRadius: 6, width: 26, height: 24, padding: 0, cursor: activo ? "pointer" : "default", fontSize: 12, fontWeight: 800, color: "#166534", opacity: activo ? 1 : 0.3, flexShrink: 0 });
  return (
    <>
      <button style={b(puedeSubir)} disabled={!puedeSubir} onClick={onSubir} title="Mover esta fecha una antes">↑</button>
      <button style={b(puedeBajar)} disabled={!puedeBajar} onClick={onBajar} title="Mover esta fecha una después">↓</button>
    </>
  );
}
