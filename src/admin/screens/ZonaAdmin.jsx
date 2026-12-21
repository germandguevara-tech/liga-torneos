import { useState, useEffect, useMemo } from "react";
import { collection, getDocs, getDoc, addDoc, deleteDoc, doc, updateDoc, setDoc, writeBatch, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { HeaderAdmin, Card, Modal, ConfirmModal, Switch, BtnPrimary, Campo, InputAdmin, SelectAdmin, SeccionLabel, EmptyState, Spinner } from "../AdminUI";
import FixtureAdmin    from "./FixtureAdmin";
import { usePuede, usePuedeAca, usePermisos, LigaActualContext, CompetenciaActualContext } from "../permisos";
import FixtureCopaClub from "./FixtureCopaClub";
import BracketAdmin   from "./BracketAdmin";
import ReconstruirResumen from "../ReconstruirResumen";
import { calcularTabla, criteriosDeZona, CRITERIOS, coloresDeZona, colorDeFila, leyendaColores, TONOS } from "../../utils/tablaPosiciones";
import { ReglasZonaContext, REGLAS_WO_POR_DEFECTO } from "../reglasZona";
import { exportarTablasExcel, exportarFechaExcel } from "../utils/exportarExcel";

export default function ZonaAdmin(props) {
  // Las partes de adentro de la zona preguntan los permisos de esta liga
  return (
    <LigaActualContext.Provider value={props.liga.docId}>
      <CompetenciaActualContext.Provider value={{ competenciaId: props.competencia.docId, temporadaId: props.temporada.docId }}>
        <ZonaAdminContenido {...props} />
      </CompetenciaActualContext.Provider>
    </LigaActualContext.Provider>
  );
}

function ZonaAdminContenido({ liga, temporada, competencia, zona, onBack }) {
  const puede = usePuede();
  const { esAdmin } = usePermisos();
  const puedeArmar = puede(liga.docId, "armado");
  const [tab, setTab] = useState(puedeArmar ? "config" : "fixture");
  // Persiste el estado publicado entre cambios de pestaña (evita que el fixture se resetee)
  const [zonaPublicada, setZonaPublicada] = useState(zona.publicado ?? false);

  const ligaRef   = doc(db, "ligas", liga.docId);
  const tempRef   = doc(collection(ligaRef, "temporadas"), temporada.docId);
  const compRef   = doc(collection(tempRef, "competencias"), competencia.docId);
  const zonaRef   = doc(collection(compRef, "zonas"), zona.docId);
  const clubesCol = collection(compRef, "clubes");
  const catsCol   = collection(compRef, "categorias");

  // ── Config ────────────────────────────────────────────────────────────────
  const [config, setConfig] = useState({
    tipo:                       zona.tipo                       || "liga",
    tipoParticipantes:          zona.tipoParticipantes          || "clubes",
    idaYVuelta:                 zona.idaYVuelta                 ?? true,
    puntosPorVictoria:          zona.puntosPorVictoria          ?? 3,
    puntosPorEmpate:            zona.puntosPorEmpate            ?? 1,
    criteriosDesempate:         criteriosDeZona(zona.criteriosDesempate),
    colorPrimero:               zona.colorPrimero               ?? true,
    clasificanHasta:            zona.clasificanHasta            ?? 0,
    colorPrimeroTono:           zona.colorPrimeroTono           ?? "amarillo",
    colorClasificaTono:         zona.colorClasificaTono         ?? "verde",
    mostrarLeyenda:             zona.mostrarLeyenda             ?? true,
    woGoles:                    zona.woGoles                    ?? REGLAS_WO_POR_DEFECTO.woGoles,
    woDescuento:                zona.woDescuento                ?? REGLAS_WO_POR_DEFECTO.woDescuento,
    amarillasParaSuspension:    zona.amarillasParaSuspension    ?? 3,
    advertenciaFaltanAmarillas: zona.advertenciaFaltanAmarillas ?? 1,
  });
  const [guardandoConfig, setGuardandoConfig] = useState(false);

  // ── Clubes ────────────────────────────────────────────────────────────────
  const [clubes,         setClubes]         = useState([]);
  const [cargandoClubes, setCargandoClubes] = useState(false);

  // ── Participantes ─────────────────────────────────────────────────────────
  const [participantesIds,       setParticipantesIds]       = useState(zona.clubesParticipantes     || []);
  const [catParticipantes,       setCatParticipantes]       = useState(zona.categoriasParticipantes  || []);
  const [catVisibilidad,         setCatVisibilidad]         = useState(zona.categoriasVisibilidad    || {});
  const [guardandoParticipantes, setGuardandoParticipantes] = useState(false);
  const [grupos,                 setGrupos]                 = useState(zona.grupos || []);
  const [gruposFixtureConf,      setGruposFixtureConf]      = useState(zona.gruposFixtureConf || {});

  // ── Categorías ────────────────────────────────────────────────────────────
  const [categorias,   setCategorias]   = useState([]);
  const [cargandoCats, setCargandoCats] = useState(true);

  // ── Tabla General config ───────────────────────────────────────────────────
  const [tablaConf, setTablaConf] = useState({
    tablaGeneralActiva:         zona.tablaGeneralActiva         ?? false,
    tablaGeneralVisible:        zona.tablaGeneralVisible        ?? false,
    tablaGeneralPuntosVictoria: zona.tablaGeneralPuntosVictoria ?? 3,
    tablaGeneralCategorias:     zona.tablaGeneralCategorias     || [],
    tablaGeneralSanciones:      zona.tablaGeneralSanciones      || [],
  });

  // ── Tabla Acumulada config ─────────────────────────────────────────────────
  const [tablaAcumConf, setTablaAcumConf] = useState({
    tablaAcumuladaActiva:     zona.tablaAcumuladaActiva     ?? false,
    tablaAcumuladaVisible:    zona.tablaAcumuladaVisible    ?? false,
    tablaAcumuladaZonas:      zona.tablaAcumuladaZonas      || [],
    tablaAcumuladaSanciones:  zona.tablaAcumuladaSanciones  || [],
  });

  // ── Cambios sin guardar en Reglas (las sanciones se guardan aparte, al momento) ──
  const firmaReglas = () => {
    const { idaYVuelta: _i, ...reglas } = config;
    const { tablaGeneralSanciones: _g, ...general } = tablaConf;
    const { tablaAcumuladaSanciones: _a, ...acumulada } = tablaAcumConf;
    return JSON.stringify({ reglas, general, acumulada });
  };
  const [firmaGuardada, setFirmaGuardada] = useState(null);
  // Reglas de W.O. ya guardadas (las usa la carga de resultados del fixture)
  const [woGuardado, setWoGuardado] = useState({ woGoles: config.woGoles, woDescuento: config.woDescuento });
  const firmaActual = firmaReglas();
  useEffect(() => { if (firmaGuardada === null) setFirmaGuardada(firmaActual); }, [firmaGuardada, firmaActual]);
  const hayCambios = firmaGuardada !== null && firmaActual !== firmaGuardada;
  useEffect(() => {
    if (!hayCambios) return;
    const avisar = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [hayCambios]);
  function volver() {
    if (hayCambios && !window.confirm("Tenés cambios sin guardar en Reglas. ¿Salir igual y perderlos?")) return;
    onBack();
  }

  // ── Todas las zonas de la competencia (para selector acumulada) ────────────
  const [todasZonas, setTodasZonas] = useState([]);

  // ── Loaders ───────────────────────────────────────────────────────────────
  useEffect(() => {
    cargarCategorias();
    if (zona.tipoParticipantes === "clubes") cargarClubes();
    getDocs(collection(compRef, "zonas"))
      .then(snap => setTodasZonas(snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden ?? a.creadoEn ?? 0) - (b.orden ?? b.creadoEn ?? 0))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (tab === "participantes" && config.tipoParticipantes === "clubes" && clubes.length === 0) cargarClubes();
  }, [tab]);

  async function cargarClubes() {
    setCargandoClubes(true);
    try {
      const snap = await getDocs(clubesCol);
      setClubes(snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => a.nombre.localeCompare(b.nombre)));
    } catch (e) {
      console.error("Error cargando clubes:", e);
    } finally {
      setCargandoClubes(false);
    }
  }

  async function cargarCategorias() {
    setCargandoCats(true);
    try {
      const snap = await getDocs(catsCol);
      const items = snap.docs.map(d => ({ docId: d.id, ...d.data() }));
      items.sort((a, b) => (a.orden ?? 9999) - (b.orden ?? 9999));
      setCategorias(items);
    } catch (e) {
      console.error("Error cargando categorías:", e);
    } finally {
      setCargandoCats(false);
    }
  }

  // ── Actions ───────────────────────────────────────────────────────────────
  async function guardarConfig() {
    setGuardandoConfig(true);
    // idaYVuelta la define el fixture y las sanciones se guardan al cargarlas: no se pisan acá
    const { idaYVuelta: _i, ...reglas } = config;
    const { tablaGeneralSanciones: _g, ...general } = tablaConf;
    const { tablaAcumuladaSanciones: _a, ...acumulada } = tablaAcumConf;
    try {
      await updateDoc(zonaRef, { ...reglas, ...general, ...acumulada });
      setFirmaGuardada(firmaReglas());
      setWoGuardado({ woGoles: reglas.woGoles, woDescuento: reglas.woDescuento });
    } catch (e) {
      window.alert("No se pudo guardar: " + e.message);
    }
    setGuardandoConfig(false);
  }

  async function resetearFixture() {
    // Borra todos los partidos de todas las categorías y despublica el fixture
    const catsSnap = await getDocs(collection(zonaRef, "categorias"));
    for (const catDoc of catsSnap.docs) {
      const snap = await getDocs(collection(catDoc.ref, "partidos"));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await updateDoc(zonaRef, { publicado: false, fixtureBase: [] });
    setZonaPublicada(false);
  }

  async function guardarParticipantes() {
    setGuardandoParticipantes(true);
    const updates = {
      categoriasParticipantes: catParticipantes,
      categoriasVisibilidad:   catVisibilidad,
    };
    if (config.tipo === "copa_club") {
      updates.grupos = grupos;
    } else {
      updates.clubesParticipantes = participantesIds;
    }
    await updateDoc(zonaRef, updates);
    setGuardandoParticipantes(false);
  }

  function moverCriterio(idx, dir) {
    const arr = [...config.criteriosDesempate];
    const t = idx + dir;
    if (t < 0 || t >= arr.length) return;
    [arr[idx], arr[t]] = [arr[t], arr[idx]];
    setConfig(c => ({ ...c, criteriosDesempate: arr }));
  }

  // ── Tabs ──────────────────────────────────────────────────────────────────
  const clubesZona = config.tipo === "copa_club"
    ? clubes.filter(c => grupos.some(g => (g.clubes || []).includes(c.docId)))
    : (participantesIds.length ? clubes.filter(c => participantesIds.includes(c.docId)) : clubes);

  // Categorías de esta zona (filtradas + visibilidad por zona aplicada)
  const categoriasZona = (catParticipantes.length ? categorias.filter(c => catParticipantes.includes(c.docId)) : categorias)
    .map(c => ({ ...c, visible: catParticipantes.length ? (catVisibilidad[c.docId] ?? c.visible) : c.visible }));

  const tieneBracket = config.tipo === "copa" || config.tipo === "copa_cat" || config.tipo === "elim_equipos";
  const tieneFixture = config.tipo === "liga" || config.tipo === "copa_club" || config.tipo === "copa";
  const tieneTablas  = config.tipo === "liga" || config.tipo === "copa_club" || config.tipo === "copa";
  const tienePlayoff = config.tipo === "copa_club" || config.tipo === "elim_club";

  // Cada pestaña se ve con alguno de estos permisos (Tablas, con cualquiera: es para mirar)
  const p = id => puede(liga.docId, id);
  const cargaPartidos = p("armado") || p("resultados") || p("goleadores") || p("tarjetas");
  const TABS = [
    ...(p("armado") ? [{ id: "config", label: "Reglas" }] : []),
    ...(config.tipoParticipantes === "clubes" && p("armado") ? [{ id: "participantes", label: "Participantes" }] : []),
    ...(tieneFixture && cargaPartidos ? [{ id: "fixture",  label: "Fixture"  }] : []),
    ...(tieneTablas  ? [{ id: "tablas",   label: "Tablas"   }] : []),
    ...(tieneBracket && (p("armado") || p("resultados")) ? [{ id: "bracket",  label: "Llaves"  }] : []),
    ...(tienePlayoff && (p("armado") || p("resultados")) ? [{ id: "playoff",  label: "Play Off" }] : []),
    ...(p("tarjetas") ? [{ id: "sanciones", label: "Sanciones" }] : []),
  ];
  const tabVisible = TABS.some(t => t.id === tab) ? tab : TABS[0]?.id;

  return (
    <ReglasZonaContext.Provider value={woGuardado}>
    <div style={{ minHeight: "100vh", background: "#f0fdf4", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <HeaderAdmin
        titulo={zona.nombre}
        subtitulo={competencia.nombre + " · " + String(temporada.anio) + " · " + liga.nombre}
        onBack={volver}
      />

      {/* Tab bar */}
      <div style={{ background: "#fff", borderBottom: "1px solid #dcfce7", overflowX: "auto" }}>
        <div className="admin-ancho" style={{ display: "flex", padding: "0 8px" }}>
          {TABS.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              style={{ padding: "10px 14px", border: "none", background: "none", cursor: "pointer", fontSize: 13, fontWeight: tabVisible === t.id ? 700 : 500, color: tabVisible === t.id ? "#1a3a2a" : "#6b7280", borderBottom: tabVisible === t.id ? "2px solid #4ade80" : "2px solid transparent", whiteSpace: "nowrap" }}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* En Reglas se usa todo el ancho en la compu; el resto de las pestañas, por ahora, angostas */}
      <div className={tabVisible === "config" ? "admin-ancho" : undefined}
        style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, ...(tabVisible === "config" ? {} : { maxWidth: 600, margin: "0 auto" }) }}>
        {/* Las pestañas eligen la primera categoría al abrirse: esperan a que estén cargadas */}
        {cargandoCats || cargandoClubes ? <Spinner /> : <>
        {tabVisible === "config" && (
          <TabConfig
            config={config} setConfig={setConfig}
            tablaConf={tablaConf} setTablaConf={setTablaConf}
            tablaAcumConf={tablaAcumConf} setTablaAcumConf={setTablaAcumConf}
            zonas={todasZonas} zonaId={zona.docId}
            categorias={categorias}
            guardar={guardarConfig} guardando={guardandoConfig}
            moverCriterio={moverCriterio}
            publicado={zonaPublicada}
            hayCambios={hayCambios}
          />
        )}
        {tabVisible === "config" && esAdmin && (
          <>
            <SeccionLabel>Herramientas (solo admin)</SeccionLabel>
            <ReconstruirResumen zonaRef={zonaRef} compRef={compRef} />
          </>
        )}
        {tabVisible === "participantes" && config.tipo === "copa_club" && (
          <TabParticipantesCopaClub
            clubes={clubes}
            categorias={categorias}
            cargando={cargandoClubes || cargandoCats}
            grupos={grupos}
            setGrupos={setGrupos}
            catParticipantes={catParticipantes}
            setCatParticipantes={setCatParticipantes}
            catVisibilidad={catVisibilidad}
            setCatVisibilidad={setCatVisibilidad}
            guardando={guardandoParticipantes}
            onGuardar={guardarParticipantes}
            publicado={zona.publicado ?? false}
          />
        )}
        {tabVisible === "participantes" && config.tipo !== "copa_club" && (
          <TabParticipantes
            clubes={clubes} categorias={categorias} cargando={cargandoClubes || cargandoCats}
            participantesIds={participantesIds} setParticipantesIds={setParticipantesIds}
            catParticipantes={catParticipantes} setCatParticipantes={setCatParticipantes}
            catVisibilidad={catVisibilidad} setCatVisibilidad={setCatVisibilidad}
            guardando={guardandoParticipantes} onGuardar={guardarParticipantes}
            publicado={zonaPublicada}
            zonaRef={zonaRef}
            onResetFixture={resetearFixture}
          />
        )}
        {tabVisible === "fixture" && config.tipo === "copa_club" && (
          <FixtureCopaClub
            zonaRef={zonaRef} zona={zona} ligaId={liga.docId}
            grupos={grupos} clubes={clubes} categorias={categoriasZona}
            gruposFixtureConf={gruposFixtureConf} setGruposFixtureConf={setGruposFixtureConf}
            publicado={zonaPublicada}
            onPublicado={() => setZonaPublicada(true)}
            onEditarFixture={() => setZonaPublicada(false)}
          />
        )}
        {tabVisible === "fixture" && config.tipo !== "copa_club" && tieneFixture && (
          <FixtureAdmin
            zonaRef={zonaRef} zona={zona} ligaId={liga.docId}
            clubes={clubesZona} categorias={categoriasZona}
            publicado={zonaPublicada}
            onPublicado={() => setZonaPublicada(true)}
            onEditarFixture={() => setZonaPublicada(false)}
          />
        )}
        {tabVisible === "tablas" && tieneTablas && (
          <>
            <TabTablas
              zonaRef={zonaRef} zona={{ ...zona, tipo: config.tipo, puntosPorVictoria: config.puntosPorVictoria, puntosPorEmpate: config.puntosPorEmpate, criteriosDesempate: config.criteriosDesempate, colorPrimero: config.colorPrimero, clasificanHasta: config.clasificanHasta, colorPrimeroTono: config.colorPrimeroTono, colorClasificaTono: config.colorClasificaTono, mostrarLeyenda: config.mostrarLeyenda }} grupos={grupos}
              clubes={clubesZona} categorias={categoriasZona}
              tablaConf={tablaConf} setTablaConf={setTablaConf}
              tablaAcumConf={tablaAcumConf} setTablaAcumConf={setTablaAcumConf}
              compRef={compRef}
            />
            <ExportarSection
              zonaRef={zonaRef} zona={{ ...zona, criteriosDesempate: config.criteriosDesempate }}
              tipo={config.tipo}
              categorias={categoriasZona}
              clubes={clubesZona}
              grupos={grupos}
              tablaConf={tablaConf}
              tablaAcumConf={tablaAcumConf}
              compRef={compRef}
              pV={config.puntosPorVictoria ?? 3}
              pE={config.puntosPorEmpate ?? 1}
            />
          </>
        )}
        {tabVisible === "bracket" && (
          <BracketAdmin zonaRef={zonaRef} zona={zona} clubes={clubesZona} categorias={categoriasZona} />
        )}
        {tabVisible === "playoff" && tienePlayoff && (
          <TabPlayOff zonaRef={zonaRef} clubes={clubesZona} categorias={categoriasZona} tipoInicial={zona.tipoPlayoff || "club"} puntosPorVictoria={config.puntosPorVictoria} />
        )}
        {tabVisible === "sanciones" && (
          <TabSanciones
            zonaRef={zonaRef}
            ligaId={liga.docId}
            clubes={clubesZona}
            categorias={categoriasZona}
          />
        )}
        </>}
      </div>

    </div>
    </ReglasZonaContext.Provider>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB CONFIG
// ══════════════════════════════════════════════════════════════════════════════
function derivarTipo(formato, participantes) {
  if (formato === "copa" && participantes === "clubes") return "copa_club";
  if (formato === "copa" && participantes === "equipos") return "copa";
  if (formato === "eliminatorias" && participantes === "clubes") return "elim_club";
  if (formato === "eliminatorias" && participantes === "equipos") return "elim_equipos";
  return "liga";
}
const tipoToFormato       = { copa_club: "copa", copa: "copa", copa_cat: "eliminatorias", elim_equipos: "eliminatorias", liga: "liga", elim_club: "eliminatorias" };
const tipoToParticipantes = { copa_club: "clubes", copa: "equipos", copa_cat: "clubes", elim_equipos: "equipos", liga: "clubes", elim_club: "clubes" };

// Qué es cada tipo de zona y qué pestañas trae (las mismas reglas que arman las pestañas)
const FORMATOS = [
  { id: "liga",          label: "Liga",        linea: "Todos contra todos." },
  { id: "copa",          label: "Copa",        linea: "Grupos + eliminatorias." },
  { id: "eliminatorias", label: "Eliminatoria", linea: "Solo cruces de eliminación directa." },
];
const PARTICIPANTES = [
  { id: "clubes",  label: "Clubes con categorías", linea: "Cada club juega con todas sus categorías." },
  { id: "equipos", label: "Equipos sueltos",       linea: "Sin categorías, por ejemplo torneos de cancha." },
];
const DESCRIPCION_TIPO = {
  liga_clubes:  ["Liga por clubes", "Todos contra todos. Cada club juega con todas sus categorías y hay tabla por categoría (y general, si querés)."],
  liga_equipos: ["Liga de equipos", "Todos contra todos entre equipos sueltos, sin categorías."],
  copa_club:    ["Copa por clubes: grupos + eliminatorias", "Los clubes se reparten en grupos y los mejores pasan a un play off que se define sumando las categorías."],
  copa:         ["Copa de equipos: grupos + eliminatorias", "Los equipos juegan una fase de grupos y después llaves de eliminación."],
  elim_club:    ["Play off por clubes", "Solo cruces de eliminación entre clubes, sin fase previa. Cada cruce se define sumando las categorías."],
  elim_equipos: ["Llaves de equipos", "Solo llaves de eliminación directa entre equipos."],
  copa_cat:     ["Llaves por categoría", "Tipo viejo: llaves de eliminación por categoría. Ya no se puede elegir, pero sigue funcionando."],
};
function pestanasDeTipo(tipo, participantes) {
  return [
    participantes === "clubes" && "Participantes",
    ["liga", "copa_club", "copa"].includes(tipo) && "Fixture",
    ["liga", "copa_club", "copa"].includes(tipo) && "Tablas",
    ["copa", "copa_cat", "elim_equipos"].includes(tipo) && "Llaves",
    ["copa_club", "elim_club"].includes(tipo) && "Play Off",
    "Sanciones",
  ].filter(Boolean);
}

// Tabla general / acumulada: activa + visible como una sola elección
const USO_TABLA = [
  { id: "no",     label: "No usar" },
  { id: "panel",  label: "Solo en el panel", linea: "La ves y la exportás; no aparece en el sitio." },
  { id: "sitio",  label: "En el panel y en el sitio" },
];
const usoDe = (activa, visible) => !activa ? "no" : visible ? "sitio" : "panel";
const desdeUso = uso => ({ activa: uso !== "no", visible: uso === "sitio" });

function Opciones({ opciones, valor, onChange, bloqueado, columnas }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${columnas || opciones.length}, 1fr)`, gap: 8 }}>
      {opciones.map(o => {
        const sel = o.id === valor;
        return (
          <button key={o.id} type="button" disabled={bloqueado} onClick={() => onChange(o.id)}
            style={{ textAlign: "left", padding: "10px 12px", borderRadius: 10, cursor: bloqueado ? "default" : "pointer",
              border: sel ? "2px solid #4ade80" : "1px solid #d1fae5", background: sel ? "#f0fdf4" : "#fff", opacity: bloqueado && !sel ? 0.45 : 1 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: sel ? "#14532d" : "#374151" }}>{o.label}</div>
            {o.linea && <div style={{ fontSize: 11, color: "#6b7280", marginTop: 3, lineHeight: 1.35 }}>{o.linea}</div>}
          </button>
        );
      })}
    </div>
  );
}

// Fila de colores para elegir con un toque
function ElegirTono({ valor, onChange }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, paddingLeft: 2 }}>
      {TONOS.map(t => {
        const sel = t.id === valor;
        return (
          <button key={t.id} type="button" title={t.nombre} onClick={() => onChange(t.id)}
            style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 9px 4px 5px", borderRadius: 999, cursor: "pointer", fontSize: 11,
              border: sel ? `2px solid ${t.barra}` : "1px solid #e5e7eb", background: "#fff", color: sel ? "#111827" : "#6b7280", fontWeight: sel ? 700 : 500 }}>
            <span style={{ width: 16, height: 16, borderRadius: 4, background: t.fondo, boxShadow: `inset 4px 0 0 ${t.barra}`, border: "1px solid #e5e7eb" }} />
            {t.nombre}
          </button>
        );
      })}
    </div>
  );
}

function TabConfig({ config, setConfig, tablaConf, setTablaConf, tablaAcumConf, setTablaAcumConf, zonas, zonaId, categorias, guardar, guardando, moverCriterio, publicado, hayCambios }) {
  const catsSelIds   = tablaConf.tablaGeneralCategorias || [];
  const formato      = tipoToFormato[config.tipo] || "liga";
  const participantes = config.tipoParticipantes || tipoToParticipantes[config.tipo] || "clubes";
  const claveTipo    = config.tipo === "liga" ? `liga_${participantes}` : config.tipo;
  const [tituloTipo, lineaTipo] = DESCRIPCION_TIPO[claveTipo] || ["", ""];
  const labelCriterio = Object.fromEntries(CRITERIOS.map(c => [c.id, c.label]));
  const conTabla      = ["liga", "copa_club", "copa"].includes(config.tipo);

  function elegir(fmt, parts) {
    const nuevoTipo = derivarTipo(fmt, parts);
    setConfig(c => ({ ...c, tipo: nuevoTipo, tipoParticipantes: parts }));
  }

  const usoGeneral   = usoDe(tablaConf.tablaGeneralActiva, tablaConf.tablaGeneralVisible);
  const usoAcumulada = usoDe(tablaAcumConf.tablaAcumuladaActiva, tablaAcumConf.tablaAcumuladaVisible);

  return (
    <>
      <div className="admin-columnas">
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <SeccionLabel>Tipo de zona</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
              {publicado && (
                <div style={{ background: "#fef3c7", border: "1px solid #fcd34d", borderRadius: 8, padding: "7px 12px", fontSize: 12, color: "#92400e", fontWeight: 600 }}>
                  🔒 Fixture publicado: el tipo de zona no se puede cambiar
                </div>
              )}
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 6 }}>1. Formato</div>
                <Opciones opciones={FORMATOS} valor={formato} bloqueado={publicado} onChange={f => elegir(f, participantes)} />
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 6 }}>2. Quiénes participan</div>
                <Opciones opciones={PARTICIPANTES} valor={participantes} bloqueado={publicado} onChange={p => elegir(formato, p)} />
              </div>
              {tituloTipo && (
                <div style={{ background: "#1a3a2a", borderRadius: 10, padding: "11px 13px" }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#4ade80" }}>{tituloTipo}</div>
                  <div style={{ fontSize: 12, color: "#d1fae5", marginTop: 3, lineHeight: 1.4 }}>{lineaTipo}</div>
                  <div style={{ fontSize: 11, color: "#86efac", marginTop: 6 }}>Pestañas: {pestanasDeTipo(config.tipo, participantes).join(", ")}</div>
                </div>
              )}
            </div>
          </Card>

          <SeccionLabel>Puntos</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Campo label="Por victoria">
                <InputAdmin type="number" min="0" value={config.puntosPorVictoria} onChange={e => setConfig(c => ({ ...c, puntosPorVictoria: parseInt(e.target.value) || 0 }))} />
              </Campo>
              <Campo label="Por empate">
                <InputAdmin type="number" min="0" value={config.puntosPorEmpate} onChange={e => setConfig(c => ({ ...c, puntosPorEmpate: parseInt(e.target.value) || 0 }))} />
              </Campo>
            </div>
          </Card>

          {conTabla && (
            <>
              <SeccionLabel>W.O. (no se presenta un equipo)</SeccionLabel>
              <Card>
                <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.4 }}>
                    Al cargar el resultado marcás qué equipo no se presentó y se carga solo este resultado.
                    "Perdido para ambos" sigue igual.
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <Campo label="Goles para el que se presentó">
                      <InputAdmin type="number" min="0" value={config.woGoles} onChange={e => setConfig(c => ({ ...c, woGoles: parseInt(e.target.value) || 0 }))} />
                    </Campo>
                    <Campo label="Puntos que se le restan al que faltó">
                      <InputAdmin type="number" min="0" value={config.woDescuento} onChange={e => setConfig(c => ({ ...c, woDescuento: parseInt(e.target.value) || 0 }))} />
                    </Campo>
                  </div>
                  <div style={{ fontSize: 11, color: "#9ca3af" }}>
                    Queda {config.woGoles} a 0 para el que se presentó{config.woDescuento > 0 ? ` y al que faltó se le restan ${config.woDescuento} punto${config.woDescuento === 1 ? "" : "s"}` : ""}.
                    Los W.O. ya cargados no cambian si después modificás esto.
                  </div>
                </div>
              </Card>
            </>
          )}

          <SeccionLabel>Desempate</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.4 }}>
                La tabla se ordena primero por <b>puntos</b>. Si hay empate, se usan los criterios prendidos, de arriba hacia abajo.
              </div>
              {config.criteriosDesempate.map((cr, i) => (
                <div key={cr.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Switch value={cr.activo} onChange={() => {
                    const arr = [...config.criteriosDesempate];
                    arr[i] = { ...arr[i], activo: !arr[i].activo };
                    setConfig(c => ({ ...c, criteriosDesempate: arr }));
                  }} />
                  <span style={{ flex: 1, fontSize: 13, color: cr.activo ? "#111827" : "#9ca3af" }}>{labelCriterio[cr.id] || cr.id}</span>
                  <div style={{ display: "flex", gap: 4 }}>
                    <BtnFlecha onClick={() => moverCriterio(i, -1)} label="↑" disabled={i === 0} />
                    <BtnFlecha onClick={() => moverCriterio(i, 1)}  label="↓" disabled={i === config.criteriosDesempate.length - 1} />
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {conTabla && (
            <>
              <SeccionLabel>Colores de la tabla</SeccionLabel>
              <Card>
                <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <Switch value={config.colorPrimero} onChange={() => setConfig(c => ({ ...c, colorPrimero: !c.colorPrimero }))} />
                      <span style={{ flex: 1, fontSize: 13, color: "#374151" }}>Pintar al 1º</span>
                    </div>
                    {config.colorPrimero && <ElegirTono valor={config.colorPrimeroTono} onChange={id => setConfig(c => ({ ...c, colorPrimeroTono: id }))} />}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ flex: 1, fontSize: 13, color: "#374151" }}>Clasifican hasta el puesto</span>
                      <div style={{ width: 80 }}>
                        <InputAdmin type="number" min="0" value={config.clasificanHasta} onChange={e => setConfig(c => ({ ...c, clasificanHasta: Math.max(0, parseInt(e.target.value) || 0) }))} />
                      </div>
                    </div>
                    {config.clasificanHasta > 0 && <ElegirTono valor={config.colorClasificaTono} onChange={id => setConfig(c => ({ ...c, colorClasificaTono: id }))} />}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <Switch value={config.mostrarLeyenda} onChange={() => setConfig(c => ({ ...c, mostrarLeyenda: !c.mostrarLeyenda }))} />
                    <span style={{ flex: 1, fontSize: 13, color: "#374151" }}>Mostrar leyenda debajo de la tabla</span>
                  </div>
                  {(() => {
                    const cols = coloresDeZona(config);
                    const ley = leyendaColores(cols, { aunqueEsteApagada: true });
                    if (!ley.length) return null;
                    return (
                      <div style={{ border: "1px solid #e5e7eb", borderRadius: 8, overflow: "hidden" }}>
                        {[0, 1, 2].map(i => {
                          const c = colorDeFila(i, cols);
                          return (
                            <div key={i} style={{ padding: "5px 10px", fontSize: 12, color: "#374151", background: c?.fondo || "#fff", boxShadow: c ? `inset 4px 0 0 ${c.barra}` : undefined, borderTop: i ? "1px solid #f3f4f6" : "none" }}>
                              {i + 1}º · Club de ejemplo
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                  <div style={{ fontSize: 11, color: "#9ca3af", lineHeight: 1.4 }}>
                    {(() => {
                      const ley = leyendaColores(coloresDeZona(config), { aunqueEsteApagada: true });
                      if (!ley.length) return "La tabla se ve sin colores. Poné 0 para no pintar clasificados.";
                      return (config.mostrarLeyenda ? "Leyenda: " : "Sin leyenda (los colores se ven igual): ") + ley.map(x => x.texto).join(" · ") + ". Vale para todas las tablas de esta zona.";
                    })()}
                  </div>
                </div>
              </Card>
            </>
          )}

          <SeccionLabel>Tabla general</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.4 }}>Suma los partidos de varias categorías en una sola tabla de clubes.</div>
              <Opciones opciones={USO_TABLA} valor={usoGeneral} columnas={3}
                onChange={u => { const d = desdeUso(u); setTablaConf(c => ({ ...c, tablaGeneralActiva: d.activa, tablaGeneralVisible: d.visible })); }} />
              {tablaConf.tablaGeneralActiva && (
                <>
                  <Campo label="Puntos por victoria (tabla general)">
                    <InputAdmin type="number" min="0" value={tablaConf.tablaGeneralPuntosVictoria}
                      onChange={e => setTablaConf(c => ({ ...c, tablaGeneralPuntosVictoria: parseInt(e.target.value) || 0 }))} />
                  </Campo>
                  {categorias.length > 0 && (
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 8 }}>Categorías que suman</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {categorias.map(cat => {
                          const checked = catsSelIds.includes(cat.docId);
                          return (
                            <div key={cat.docId} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <Switch value={checked} onChange={() => setTablaConf(c => ({
                                ...c,
                                tablaGeneralCategorias: checked
                                  ? c.tablaGeneralCategorias.filter(id => id !== cat.docId)
                                  : [...(c.tablaGeneralCategorias || []), cat.docId],
                              }))} />
                              <span style={{ fontSize: 13, color: "#374151" }}>{cat.nombre}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </Card>

          {config.tipo !== "copa_club" && (
            <>
              <SeccionLabel>Tabla acumulada entre zonas</SeccionLabel>
              <Card>
                <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.4 }}>Suma los partidos de esta zona con los de otras zonas de la competencia.</div>
                  <Opciones opciones={USO_TABLA} valor={usoAcumulada} columnas={3}
                    onChange={u => { const d = desdeUso(u); setTablaAcumConf(c => ({ ...c, tablaAcumuladaActiva: d.activa, tablaAcumuladaVisible: d.visible })); }} />
                  {tablaAcumConf.tablaAcumuladaActiva && zonas.length > 0 && (
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 8 }}>Zonas que suman</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {zonas.map(z => {
                          const checked = (tablaAcumConf.tablaAcumuladaZonas || []).includes(z.docId);
                          return (
                            <div key={z.docId} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <Switch value={checked} onChange={() => setTablaAcumConf(c => ({
                                ...c,
                                tablaAcumuladaZonas: checked
                                  ? (c.tablaAcumuladaZonas || []).filter(id => id !== z.docId)
                                  : [...(c.tablaAcumuladaZonas || []), z.docId],
                              }))} />
                              <span style={{ fontSize: 13, color: "#374151" }}>
                                {z.nombre}{z.docId === zonaId ? <span style={{ fontSize: 11, color: "#9ca3af" }}> (esta zona)</span> : ""}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>

      <div style={{ position: "sticky", bottom: 0, zIndex: 5, paddingTop: 6, paddingBottom: 10, background: "linear-gradient(transparent, #f0fdf4 30%)" }}>
        {hayCambios && (
          <div style={{ fontSize: 12, fontWeight: 600, color: "#92400e", textAlign: "center", marginBottom: 6 }}>Tenés cambios sin guardar</div>
        )}
        <BtnPrimary onClick={guardar} disabled={guardando || !hayCambios} fullWidth>
          {guardando ? "Guardando..." : hayCambios ? "Guardar reglas" : "✓ Reglas guardadas"}
        </BtnPrimary>
      </div>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB PARTICIPANTES
// ══════════════════════════════════════════════════════════════════════════════
function TabParticipantes({ clubes, categorias, cargando, participantesIds, setParticipantesIds, catParticipantes, setCatParticipantes, catVisibilidad, setCatVisibilidad, guardando, onGuardar, publicado, zonaRef, onResetFixture }) {
  const [clubSel,        setClubSel]        = useState("");
  const [catSel,         setCatSel]         = useState("");
  const [hayResultados,  setHayResultados]  = useState(null);
  const [reseteando,     setReseteando]     = useState(false);

  useEffect(() => {
    if (publicado && zonaRef) {
      verificarResultados();
    }
  }, [publicado]);

  async function verificarResultados() {
    try {
      const catsSnap = await getDocs(collection(zonaRef, "categorias"));
      for (const catDoc of catsSnap.docs) {
        const pSnap = await getDocs(collection(catDoc.ref, "partidos"));
        if (pSnap.docs.some(d => d.data().jugado === true)) {
          setHayResultados(true);
          return;
        }
      }
      setHayResultados(false);
    } catch { setHayResultados(false); }
  }

  async function guardarYResetear() {
    setReseteando(true);
    try {
      await onGuardar();
      await onResetFixture();
    } finally {
      setReseteando(false);
    }
  }

  if (cargando) return <Spinner />;

  if (publicado) {
    const clubesMostrar = participantesIds.length
      ? participantesIds.map(id => clubes.find(c => c.docId === id)).filter(Boolean)
      : clubes;
    const catsMostrar = catParticipantes.length
      ? catParticipantes.map(id => categorias.find(c => c.docId === id)).filter(Boolean)
      : categorias;

    // Fixture publicado con resultados cargados → solo visibilidad
    if (hayResultados === true) {
      return (
        <>
          <div style={{ background: "#fef2f2", border: "1.5px solid #fecaca", borderRadius: 12, padding: "11px 16px", fontSize: 13, color: "#991b1b", fontWeight: 600 }}>
            ⚠️ No se pueden eliminar equipos porque ya hay resultados cargados en el fixture.
          </div>
          <SeccionLabel>Clubes participantes</SeccionLabel>
          {clubesMostrar.map(club => (
            <Card key={club.docId}>
              <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                <LogoClub club={club} size={34} />
                <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{club.nombre}</div>
              </div>
            </Card>
          ))}
          <SeccionLabel>Categorías participantes</SeccionLabel>
          {catsMostrar.map(cat => {
            const visible = catVisibilidad[cat.docId] ?? (cat.visible ?? true);
            return (
              <Card key={cat.docId}>
                <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{cat.nombre}</div>
                  <span style={{ fontSize: 11, color: visible ? "#166534" : "#6b7280" }}>{visible ? "Tabla visible" : "Tabla oculta"}</span>
                  <Switch value={visible} onChange={() => setCatVisibilidad(prev => ({ ...prev, [cat.docId]: !visible }))} />
                </div>
              </Card>
            );
          })}
          <BtnPrimary onClick={onGuardar} disabled={guardando} fullWidth>
            {guardando ? "Guardando..." : "Guardar visibilidad"}
          </BtnPrimary>
        </>
      );
    }

    // Fixture publicado sin resultados → permitir eliminar (con reset de fixture)
    if (hayResultados === false) {
      const clubesDisp = clubes.filter(c => !participantesIds.includes(c.docId));
      const clubesAgreg = participantesIds.map(id => clubes.find(c => c.docId === id)).filter(Boolean);
      return (
        <>
          <div style={{ background: "#fff7ed", border: "1.5px solid #fed7aa", borderRadius: 12, padding: "11px 16px", fontSize: 13, color: "#92400e", fontWeight: 600 }}>
            ⚠️ El fixture está publicado pero sin resultados. Podés modificar participantes — al guardar el fixture se reseteará y tendrás que volver a configurarlo.
          </div>
          <SeccionLabel>Clubes que participan en esta zona</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", gap: 8 }}>
              <select
                value={clubSel}
                onChange={e => setClubSel(e.target.value)}
                style={{ flex: 1, border: "1px solid #d1fae5", borderRadius: 10, padding: "9px 10px", fontSize: 13, color: clubSel ? "#111827" : "#9ca3af", background: "#f0fdf4", outline: "none" }}
              >
                <option value="">— Seleccioná un club —</option>
                {clubesDisp.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </select>
              <button
                onClick={() => { if (!clubSel) return; setParticipantesIds(prev => [...prev, clubSel]); setClubSel(""); }}
                disabled={!clubSel}
                style={{ background: clubSel ? "#1a3a2a" : "#d1fae5", color: clubSel ? "#4ade80" : "#9ca3af", border: "none", borderRadius: 10, padding: "9px 16px", cursor: clubSel ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 700, flexShrink: 0 }}
              >
                Agregar
              </button>
            </div>
          </Card>
          {clubesAgreg.map(club => (
            <Card key={club.docId}>
              <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                <LogoClub club={club} size={34} />
                <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{club.nombre}</div>
                <button onClick={() => setParticipantesIds(prev => prev.filter(x => x !== club.docId))} style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", fontSize: 20, lineHeight: 1, padding: "2px 6px" }}>×</button>
              </div>
            </Card>
          ))}
          <SeccionLabel>Categorías participantes</SeccionLabel>
          {catsMostrar.map(cat => {
            const visible = catVisibilidad[cat.docId] ?? (cat.visible ?? true);
            return (
              <Card key={cat.docId}>
                <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{cat.nombre}</div>
                  <span style={{ fontSize: 11, color: visible ? "#166534" : "#6b7280" }}>{visible ? "Tabla visible" : "Tabla oculta"}</span>
                  <Switch value={visible} onChange={() => setCatVisibilidad(prev => ({ ...prev, [cat.docId]: !visible }))} />
                </div>
              </Card>
            );
          })}
          <BtnPrimary onClick={guardarYResetear} disabled={reseteando} fullWidth>
            {reseteando ? "Guardando y reseteando fixture..." : "Guardar y resetear fixture"}
          </BtnPrimary>
        </>
      );
    }

    // Verificando resultados (hayResultados === null)
    return (
      <>
        <div style={{ background: "#fef3c7", border: "1.5px solid #fcd34d", borderRadius: 12, padding: "11px 16px", fontSize: 13, color: "#92400e", fontWeight: 600 }}>
          🔒 Torneo publicado — verificando si hay resultados...
        </div>
        <Spinner />
      </>
    );
  }

  const clubesDisponibles = clubes.filter(c => !participantesIds.includes(c.docId));
  const clubesAgregados   = participantesIds.map(id => clubes.find(c => c.docId === id)).filter(Boolean);
  const catsDisponibles   = categorias.filter(c => !catParticipantes.includes(c.docId));
  const catsAgregadas     = catParticipantes.map(id => categorias.find(c => c.docId === id)).filter(Boolean);

  function agregarClub() {
    if (!clubSel) return;
    setParticipantesIds(prev => [...prev, clubSel]);
    setClubSel("");
  }

  function quitarClub(id) {
    setParticipantesIds(prev => prev.filter(x => x !== id));
  }

  function agregarCat() {
    if (!catSel) return;
    setCatParticipantes(prev => [...prev, catSel]);
    setCatSel("");
  }

  function quitarCat(id) {
    setCatParticipantes(prev => prev.filter(x => x !== id));
    setCatVisibilidad(prev => { const n = { ...prev }; delete n[id]; return n; });
  }

  function toggleVisibleCat(catId, currentVisible) {
    setCatVisibilidad(prev => ({ ...prev, [catId]: !currentVisible }));
  }

  const nClubes = participantesIds.length || clubes.length;
  const nCats   = catParticipantes.length  || categorias.length;

  return (
    <>
      {/* ── Clubes ── */}
      <SeccionLabel>Clubes que participan en esta zona</SeccionLabel>
      {clubes.length === 0 ? (
        <EmptyState emoji="🏟" titulo="Sin clubes" descripcion="Agregá clubes en la competencia primero" />
      ) : (
        <>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", gap: 8 }}>
              <select
                value={clubSel}
                onChange={e => setClubSel(e.target.value)}
                style={{ flex: 1, border: "1px solid #d1fae5", borderRadius: 10, padding: "9px 10px", fontSize: 13, color: clubSel ? "#111827" : "#9ca3af", background: "#f0fdf4", outline: "none" }}
              >
                <option value="">— Seleccioná un club —</option>
                {clubesDisponibles.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </select>
              <button
                onClick={agregarClub}
                disabled={!clubSel}
                style={{ background: clubSel ? "#1a3a2a" : "#d1fae5", color: clubSel ? "#4ade80" : "#9ca3af", border: "none", borderRadius: 10, padding: "9px 16px", cursor: clubSel ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 700, flexShrink: 0 }}
              >
                Agregar
              </button>
            </div>
          </Card>
          {clubesAgregados.length === 0 && (
            <div style={{ fontSize: 12, color: "#9ca3af", textAlign: "center", padding: "6px 0" }}>
              Sin restricción — todos los clubes de la competencia participan
            </div>
          )}
          {clubesAgregados.map(club => (
            <Card key={club.docId}>
              <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                <LogoClub club={club} size={34} />
                <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{club.nombre}</div>
                <button onClick={() => quitarClub(club.docId)} style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", fontSize: 20, lineHeight: 1, padding: "2px 6px" }}>×</button>
              </div>
            </Card>
          ))}
        </>
      )}

      {/* ── Categorías ── */}
      <SeccionLabel>Categorías que participan en esta zona</SeccionLabel>
      {categorias.length === 0 ? (
        <EmptyState emoji="📋" titulo="Sin categorías" descripcion="Agregá categorías en la competencia primero" />
      ) : (
        <>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", gap: 8 }}>
              <select
                value={catSel}
                onChange={e => setCatSel(e.target.value)}
                style={{ flex: 1, border: "1px solid #d1fae5", borderRadius: 10, padding: "9px 10px", fontSize: 13, color: catSel ? "#111827" : "#9ca3af", background: "#f0fdf4", outline: "none" }}
              >
                <option value="">— Seleccioná una categoría —</option>
                {catsDisponibles.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </select>
              <button
                onClick={agregarCat}
                disabled={!catSel}
                style={{ background: catSel ? "#1a3a2a" : "#d1fae5", color: catSel ? "#4ade80" : "#9ca3af", border: "none", borderRadius: 10, padding: "9px 16px", cursor: catSel ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 700, flexShrink: 0 }}
              >
                Agregar
              </button>
            </div>
          </Card>
          {catsAgregadas.length === 0 && (
            <div style={{ fontSize: 12, color: "#9ca3af", textAlign: "center", padding: "6px 0" }}>
              Sin restricción — todas las categorías de la competencia participan
            </div>
          )}
          {catsAgregadas.map(cat => {
            const visible = catVisibilidad[cat.docId] ?? (cat.visible ?? true);
            return (
              <Card key={cat.docId}>
                <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{cat.nombre}</div>
                  <span style={{ fontSize: 11, color: visible ? "#166534" : "#6b7280" }}>{visible ? "Tabla visible" : "Tabla oculta"}</span>
                  <Switch value={visible} onChange={() => toggleVisibleCat(cat.docId, visible)} />
                  <button onClick={() => quitarCat(cat.docId)} style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", fontSize: 20, lineHeight: 1, padding: "2px 6px" }}>×</button>
                </div>
              </Card>
            );
          })}
        </>
      )}

      <BtnPrimary onClick={onGuardar} disabled={guardando} fullWidth>
        {guardando ? "Guardando..." : `Guardar · ${nClubes} club${nClubes !== 1 ? "es" : ""} · ${nCats} categoría${nCats !== 1 ? "s" : ""}`}
      </BtnPrimary>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB PARTICIPANTES – COPA POR CLUB
// ══════════════════════════════════════════════════════════════════════════════
function TabParticipantesCopaClub({ clubes, categorias, cargando, grupos, setGrupos, catParticipantes, setCatParticipantes, catVisibilidad, setCatVisibilidad, guardando, onGuardar, publicado }) {
  const [catSel, setCatSel] = useState("");

  if (cargando) return <Spinner />;

  if (publicado) {
    const catsMostrar = catParticipantes.length
      ? catParticipantes.map(id => categorias.find(c => c.docId === id)).filter(Boolean)
      : categorias;
    return (
      <>
        <div style={{ background: "#fef3c7", border: "1.5px solid #fcd34d", borderRadius: 12, padding: "11px 16px", fontSize: 13, color: "#92400e", fontWeight: 600 }}>
          🔒 Torneo publicado — grupos y clubes bloqueados. Solo podés cambiar la visibilidad de categorías.
        </div>
        {grupos.map(g => (
          <div key={g.id}>
            <SeccionLabel>{g.nombre}</SeccionLabel>
            {(g.clubes || []).map(clubId => {
              const club = clubes.find(c => c.docId === clubId);
              if (!club) return null;
              return (
                <Card key={clubId}>
                  <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                    <LogoClub club={club} size={34} />
                    <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{club.nombre}</div>
                  </div>
                </Card>
              );
            })}
          </div>
        ))}
        <SeccionLabel>Categorías participantes</SeccionLabel>
        {catsMostrar.map(cat => {
          const visible = catVisibilidad[cat.docId] ?? (cat.visible ?? true);
          return (
            <Card key={cat.docId}>
              <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{cat.nombre}</div>
                <span style={{ fontSize: 11, color: visible ? "#166534" : "#6b7280" }}>{visible ? "Tabla visible" : "Tabla oculta"}</span>
                <Switch value={visible} onChange={() => setCatVisibilidad(prev => ({ ...prev, [cat.docId]: !visible }))} />
              </div>
            </Card>
          );
        })}
        <BtnPrimary onClick={onGuardar} disabled={guardando} fullWidth>
          {guardando ? "Guardando..." : "Guardar visibilidad"}
        </BtnPrimary>
      </>
    );
  }

  // Todos los clubes ya asignados a algún grupo
  const clubsEnGrupos = grupos.flatMap(g => g.clubes || []);

  function agregarGrupo() {
    const n = grupos.length + 1;
    setGrupos(prev => [...prev, { id: Date.now().toString(), nombre: `Grupo ${n}`, clubes: [] }]);
  }
  function eliminarGrupo(grupoId) {
    setGrupos(prev => prev.filter(g => g.id !== grupoId));
  }
  function renombrarGrupo(grupoId, nombre) {
    setGrupos(prev => prev.map(g => g.id === grupoId ? { ...g, nombre } : g));
  }
  function agregarClubAGrupo(grupoId, clubId) {
    setGrupos(prev => prev.map(g => g.id === grupoId ? { ...g, clubes: [...(g.clubes || []), clubId] } : g));
  }
  function quitarClubDeGrupo(grupoId, clubId) {
    setGrupos(prev => prev.map(g => g.id === grupoId ? { ...g, clubes: (g.clubes || []).filter(id => id !== clubId) } : g));
  }

  function agregarCat() {
    if (!catSel) return;
    setCatParticipantes(prev => [...prev, catSel]);
    setCatSel("");
  }
  function quitarCat(id) {
    setCatParticipantes(prev => prev.filter(x => x !== id));
    setCatVisibilidad(prev => { const n = { ...prev }; delete n[id]; return n; });
  }
  function toggleVisibleCat(catId, currentVisible) {
    setCatVisibilidad(prev => ({ ...prev, [catId]: !currentVisible }));
  }

  const catsDisponibles = categorias.filter(c => !catParticipantes.includes(c.docId));
  const catsAgregadas   = catParticipantes.map(id => categorias.find(c => c.docId === id)).filter(Boolean);
  const nCats = catParticipantes.length || categorias.length;

  return (
    <>
      {/* Grupos */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <SeccionLabel>Grupos</SeccionLabel>
        <button onClick={agregarGrupo}
          style={{ background: "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "7px 13px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
          + Agregar grupo
        </button>
      </div>

      {grupos.length === 0 && (
        <EmptyState emoji="🏆" titulo="Sin grupos" descripcion="Agregá grupos para organizar los equipos de la copa" />
      )}

      {grupos.map(grupo => {
        const clubsEnOtros     = grupos.filter(g => g.id !== grupo.id).flatMap(g => g.clubes || []);
        const clubsDisponibles = clubes.filter(c => !clubsEnOtros.includes(c.docId) && !(grupo.clubes || []).includes(c.docId));
        return (
          <GrupoCard
            key={grupo.id}
            grupo={grupo}
            clubes={clubes}
            clubsDisponibles={clubsDisponibles}
            onRenombrar={nombre => renombrarGrupo(grupo.id, nombre)}
            onAgregarClub={clubId => agregarClubAGrupo(grupo.id, clubId)}
            onQuitarClub={clubId => quitarClubDeGrupo(grupo.id, clubId)}
            onEliminar={() => eliminarGrupo(grupo.id)}
          />
        );
      })}

      {/* Categorías */}
      <SeccionLabel>Categorías que participan</SeccionLabel>
      {categorias.length === 0 ? (
        <EmptyState emoji="📋" titulo="Sin categorías" descripcion="Agregá categorías en la competencia primero" />
      ) : (
        <>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", gap: 8 }}>
              <select value={catSel} onChange={e => setCatSel(e.target.value)}
                style={{ flex: 1, border: "1px solid #d1fae5", borderRadius: 10, padding: "9px 10px", fontSize: 13, color: catSel ? "#111827" : "#9ca3af", background: "#f0fdf4", outline: "none" }}>
                <option value="">— Seleccioná una categoría —</option>
                {catsDisponibles.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </select>
              <button onClick={agregarCat} disabled={!catSel}
                style={{ background: catSel ? "#1a3a2a" : "#d1fae5", color: catSel ? "#4ade80" : "#9ca3af", border: "none", borderRadius: 10, padding: "9px 16px", cursor: catSel ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
                Agregar
              </button>
            </div>
          </Card>
          {catsAgregadas.length === 0 && (
            <div style={{ fontSize: 12, color: "#9ca3af", textAlign: "center", padding: "6px 0" }}>
              Sin restricción — todas las categorías de la competencia participan
            </div>
          )}
          {catsAgregadas.map(cat => {
            const visible = catVisibilidad[cat.docId] ?? (cat.visible ?? true);
            return (
              <Card key={cat.docId}>
                <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: "#111827" }}>{cat.nombre}</div>
                  <span style={{ fontSize: 11, color: visible ? "#166534" : "#6b7280" }}>{visible ? "Tabla visible" : "Tabla oculta"}</span>
                  <Switch value={visible} onChange={() => toggleVisibleCat(cat.docId, visible)} />
                  <button onClick={() => quitarCat(cat.docId)} style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", fontSize: 20, lineHeight: 1, padding: "2px 6px" }}>×</button>
                </div>
              </Card>
            );
          })}
        </>
      )}

      <BtnPrimary onClick={onGuardar} disabled={guardando} fullWidth>
        {guardando ? "Guardando..." : `Guardar · ${grupos.length} grupo${grupos.length !== 1 ? "s" : ""} · ${clubsEnGrupos.length} club${clubsEnGrupos.length !== 1 ? "es" : ""} · ${nCats} categoría${nCats !== 1 ? "s" : ""}`}
      </BtnPrimary>
    </>
  );
}

function GrupoCard({ grupo, clubes, clubsDisponibles, onRenombrar, onAgregarClub, onQuitarClub, onEliminar }) {
  const [clubSel,    setClubSel]    = useState("");
  const [editNombre, setEditNombre] = useState(false);
  const [nombre,     setNombre]     = useState(grupo.nombre);

  return (
    <Card>
      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        {/* Encabezado */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {editNombre ? (
            <input
              autoFocus
              value={nombre}
              onChange={e => setNombre(e.target.value)}
              onBlur={() => { onRenombrar(nombre); setEditNombre(false); }}
              onKeyDown={e => { if (e.key === "Enter") { onRenombrar(nombre); setEditNombre(false); } }}
              style={{ flex: 1, border: "1px solid #d1fae5", borderRadius: 8, padding: "6px 10px", fontSize: 13, fontWeight: 700, outline: "none", background: "#f0fdf4" }}
            />
          ) : (
            <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: "#111827" }}>{grupo.nombre}</span>
          )}
          <button onClick={() => setEditNombre(true)}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 13, color: "#6b7280", padding: "2px 4px" }} title="Renombrar">✏️</button>
          <button onClick={onEliminar}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 14, color: "#dc2626", padding: "2px 4px" }} title="Eliminar grupo">🗑</button>
        </div>

        {/* Clubes del grupo */}
        {(grupo.clubes || []).map(clubId => {
          const club = clubes.find(c => c.docId === clubId);
          if (!club) return null;
          return (
            <div key={clubId} style={{ display: "flex", alignItems: "center", gap: 8, paddingLeft: 4 }}>
              <LogoClub club={club} size={28} />
              <span style={{ flex: 1, fontSize: 13, color: "#111827", fontWeight: 500 }}>{club.nombre}</span>
              <button onClick={() => onQuitarClub(clubId)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", fontSize: 16, lineHeight: 1, padding: "2px 4px" }}>×</button>
            </div>
          );
        })}

        {/* Selector para agregar club */}
        <div style={{ display: "flex", gap: 6 }}>
          <select value={clubSel} onChange={e => setClubSel(e.target.value)}
            style={{ flex: 1, border: "1px solid #d1fae5", borderRadius: 8, padding: "7px 10px", fontSize: 12, color: clubSel ? "#111827" : "#9ca3af", background: "#f0fdf4", outline: "none" }}>
            <option value="">— Agregar club —</option>
            {clubsDisponibles.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
          </select>
          <button
            onClick={() => { if (clubSel) { onAgregarClub(clubSel); setClubSel(""); } }}
            disabled={!clubSel}
            style={{ background: clubSel ? "#1a3a2a" : "#d1fae5", color: clubSel ? "#4ade80" : "#9ca3af", border: "none", borderRadius: 8, padding: "7px 12px", cursor: clubSel ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 700 }}>
            +
          </button>
        </div>
      </div>
    </Card>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB TABLAS – COPA POR CLUB: una tabla por grupo para cada categoría
// ══════════════════════════════════════════════════════════════════════════════
function TabTablasCopaClub({ zonaRef, zona, grupos, clubes, categorias, tablaConf, setTablaConf }) {
  const puedeSancionar = usePuedeAca()("tarjetas");
  const mostrarGeneral = tablaConf?.tablaGeneralActiva;
  const opciones = [
    ...categorias.map(c => ({ id: c.docId, tipo: "cat", label: c.nombre })),
    ...(mostrarGeneral ? [{ id: "__general__", tipo: "general", label: "Tabla General" }] : []),
  ];
  const [selId,             setSelId]             = useState(opciones[0]?.id || "");
  const [partidos,          setPartidos]          = useState([]);
  const [sanciones,         setSanciones]         = useState([]);
  const [cargando,          setCargando]          = useState(false);
  const [modalSancion,      setModalSancion]      = useState(null);
  const [pendingDelSancion, setPendingDelSancion] = useState(null);

  const sel   = opciones.find(o => o.id === selId);
  const pV    = zona.puntosPorVictoria ?? 3;
  const pE    = zona.puntosPorEmpate ?? 1;
  const pVGen = tablaConf?.tablaGeneralPuntosVictoria ?? 3;
  const pEact = pE;
  const pVact = selId === "__general__" ? pVGen : pV;

  useEffect(() => {
    if (opciones.length > 0 && !opciones.find(o => o.id === selId)) setSelId(opciones[0].id);
  }, [opciones.length]);

  useEffect(() => { if (selId) cargarDatos(); }, [selId]);

  async function cargarDatos() {
    setCargando(true);
    try {
      if (selId === "__general__") {
        const catIds = tablaConf?.tablaGeneralCategorias || [];
        const results = await Promise.all(
          catIds.map(catId =>
            getDocs(collection(doc(collection(zonaRef, "categorias"), catId), "partidos"))
              .then(snap => snap.docs.map(d => ({ docId: d.id, ...d.data() })))
          )
        );
        setPartidos(results.flat());
        setSanciones(tablaConf?.tablaGeneralSanciones || []);
      } else {
        const catRef = doc(collection(zonaRef, "categorias"), selId);
        const [pSnap, catSnap] = await Promise.all([
          getDocs(collection(catRef, "partidos")),
          getDoc(catRef),
        ]);
        setPartidos(pSnap.docs.map(d => ({ docId: d.id, ...d.data() })));
        setSanciones(catSnap.data()?.sanciones || []);
      }
    } finally {
      setCargando(false);
    }
  }

  function computarTablaGrupo(grupoClubs, grupoPartidos) {
    // m solo tiene los clubes del grupo: las sanciones de otros grupos no cuentan
    return calcularTabla({ clubes: grupoClubs, partidos: grupoPartidos, sanciones, pV: pVact, pE: pEact, criterios: zona.criteriosDesempate });
  }

  async function guardarSancion(san) {
    const nuevas = typeof modalSancion === "number"
      ? sanciones.map((s, i) => i === modalSancion ? san : s)
      : [...sanciones, san];

    let afectaGeneralNuevas;
    if (sel.tipo === "cat") {
      const generales = tablaConf?.tablaGeneralSanciones || [];
      const clubIdAnterior = typeof modalSancion === "number" ? sanciones[modalSancion]?.clubId : null;
      let sinActual = generales.filter(g => !(g.fromCatId === selId && (!clubIdAnterior || g.clubId === clubIdAnterior)));
      if (san.afectaGeneral) {
        sinActual = [...sinActual, { clubId: san.clubId, clubNombre: san.clubNombre, puntos: san.puntos, motivo: san.motivo, fromCatId: selId }];
      }
      afectaGeneralNuevas = sinActual;
    }

    await persistirSanciones(nuevas, afectaGeneralNuevas);
    setSanciones(nuevas);
    setModalSancion(null);
  }

  async function persistirSanciones(nuevas, afectaGeneralNuevas) {
    if (sel.tipo === "general") {
      setTablaConf(c => ({ ...c, tablaGeneralSanciones: nuevas }));
      await updateDoc(zonaRef, { tablaGeneralSanciones: nuevas });
    } else {
      await setDoc(doc(collection(zonaRef, "categorias"), selId), { sanciones: nuevas }, { merge: true });
      if (afectaGeneralNuevas !== undefined) {
        setTablaConf(c => ({ ...c, tablaGeneralSanciones: afectaGeneralNuevas }));
        await updateDoc(zonaRef, { tablaGeneralSanciones: afectaGeneralNuevas });
      }
    }
  }

  async function eliminarSancion() {
    const sancion = sanciones[pendingDelSancion];
    const nuevas  = sanciones.filter((_, i) => i !== pendingDelSancion);

    let afectaGeneralNuevas;
    if (sel.tipo === "cat" && sancion) {
      const generales = tablaConf?.tablaGeneralSanciones || [];
      afectaGeneralNuevas = generales.filter(g => !(g.fromCatId === selId && g.clubId === sancion.clubId));
    }

    await persistirSanciones(nuevas, afectaGeneralNuevas);
    setSanciones(nuevas);
    setPendingDelSancion(null);
  }

  if (grupos.length === 0) return <EmptyState emoji="📋" titulo="Sin grupos" descripcion="Definí los grupos en la pestaña Participantes" />;
  if (opciones.length === 0) return <EmptyState emoji="📋" titulo="Sin categorías" descripcion="Agregá categorías en la competencia" />;

  return (
    <>
      {opciones.length > 1 && (
        <Campo label="Ver tabla de">
          <SelectAdmin value={selId} onChange={e => setSelId(e.target.value)}>
            {opciones.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          </SelectAdmin>
        </Campo>
      )}

      {cargando ? <Spinner /> : (
        <>
          {grupos.map(grupo => {
            const grupoClubs    = (grupo.clubes || []).map(id => clubes.find(c => c.docId === id)).filter(Boolean);
            const grupoPartidos = partidos.filter(p => p.grupoId === grupo.id);
            const tabla         = computarTablaGrupo(grupoClubs, grupoPartidos);
            return (
              <div key={grupo.id}>
                <SeccionLabel>{grupo.nombre}</SeccionLabel>
                <TablaPosicionesTablas tabla={tabla} colores={coloresDeZona(zona)} />
              </div>
            );
          })}

          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
            <SeccionLabel>Descuentos de puntos</SeccionLabel>
            {puedeSancionar && <button onClick={() => setModalSancion("nueva")}
              style={{ background: "none", border: "1px solid #fca5a5", borderRadius: 6, color: "#dc2626", cursor: "pointer", fontSize: 11, fontWeight: 700, padding: "3px 8px" }}>
              + Agregar
            </button>}
          </div>
          {sanciones.length > 0 && (
            <Card>
              <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
                {sanciones.map((s, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <span style={{ flex: 1 }}>
                      <b>{s.clubNombre}</b> · <span style={{ color: "#dc2626", fontWeight: 700 }}>−{s.puntos} pts</span>
                      {s.motivo && <span style={{ color: "#6b7280" }}> · {s.motivo}</span>}
                    </span>
                    {puedeSancionar && <>
                    <button onClick={() => setModalSancion(i)}
                      style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", fontSize: 13 }}>✏️</button>
                    <button onClick={() => setPendingDelSancion(i)}
                      style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 14 }}>✕</button>
                    </>}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      {modalSancion !== null && (
        <SancionModal
          clubes={clubes}
          sancionInicial={typeof modalSancion === "number" ? sanciones[modalSancion] : undefined}
          onGuardar={guardarSancion}
          onClose={() => setModalSancion(null)}
          showAfectaGeneral={sel?.tipo === "cat" && (tablaConf?.tablaGeneralActiva ?? false)}
        />
      )}
      {pendingDelSancion !== null && (
        <ConfirmModal
          mensaje={`Eliminás la sanción de ${sanciones[pendingDelSancion]?.puntos} pts a ${sanciones[pendingDelSancion]?.clubNombre}.`}
          onConfirmar={eliminarSancion} onCancelar={() => setPendingDelSancion(null)} />
      )}
    </>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB TABLAS
// ══════════════════════════════════════════════════════════════════════════════
function TabTablas({ zonaRef, zona, grupos, clubes, categorias, tablaConf, setTablaConf, tablaAcumConf, setTablaAcumConf, compRef }) {
  const puedeSancionar = usePuedeAca()("tarjetas");
  // Copa por club: tablas separadas por grupo para cada categoría
  if (zona.tipo === "copa_club") {
    return (
      <TabTablasCopaClub
        zonaRef={zonaRef} zona={zona} grupos={grupos}
        clubes={clubes} categorias={categorias} tablaConf={tablaConf} setTablaConf={setTablaConf}
      />
    );
  }

  const opciones = [
    ...categorias.map(c => ({ id: c.docId, label: c.nombre, tipo: "cat" })),
    ...(tablaConf.tablaGeneralActiva    ? [{ id: "__general__",  label: "Tabla General",   tipo: "general"   }] : []),
    ...(tablaAcumConf?.tablaAcumuladaActiva ? [{ id: "__acumulada__", label: "Tabla Acumulada", tipo: "acumulada" }] : []),
  ];

  const [selId,             setSelId]             = useState(opciones[0]?.id || "");
  const [partidos,          setPartidos]          = useState([]);
  const [sanciones,         setSanciones]         = useState([]);
  const [cargando,          setCargando]          = useState(false);
  const [modalSancion,      setModalSancion]      = useState(null); // null | "nueva" | index (editar)
  const [pendingDelSancion, setPendingDelSancion] = useState(null);

  const sel = opciones.find(o => o.id === selId);

  // Si el selId queda inválido (ej: general desactivada), resetear
  useEffect(() => {
    if (opciones.length > 0 && !opciones.find(o => o.id === selId)) {
      setSelId(opciones[0].id);
    }
  }, [opciones.length]);

  useEffect(() => {
    if (selId && sel) cargarDatos();
  }, [selId]);

  async function cargarDatos() {
    setCargando(true);
    try {
      if (sel.tipo === "cat") {
        const catRef = doc(collection(zonaRef, "categorias"), selId);
        const [pSnap, catSnap] = await Promise.all([
          getDocs(collection(catRef, "partidos")),
          getDoc(catRef),
        ]);
        setPartidos(pSnap.docs.map(d => ({ docId: d.id, ...d.data() })));
        setSanciones(catSnap.data()?.sanciones || []);
      } else if (sel.tipo === "general") {
        const catsSelIds = tablaConf.tablaGeneralCategorias || [];
        if (catsSelIds.length === 0) {
          setPartidos([]);
          setSanciones(tablaConf.tablaGeneralSanciones || []);
          return;
        }
        const results = await Promise.all(
          catsSelIds.map(catId =>
            getDocs(collection(doc(collection(zonaRef, "categorias"), catId), "partidos"))
              .then(snap => snap.docs.map(d => ({ docId: d.id, ...d.data() })))
          )
        );
        setPartidos(results.flat());
        setSanciones(tablaConf.tablaGeneralSanciones || []);
      } else {
        // Acumulada: sumar partidos de todas las zonas seleccionadas × todas las categorías
        const zonaIds = tablaAcumConf?.tablaAcumuladaZonas || [];
        if (zonaIds.length === 0 || categorias.length === 0) {
          setPartidos([]);
          setSanciones(tablaAcumConf?.tablaAcumuladaSanciones || []);
          return;
        }
        const results = await Promise.all(
          zonaIds.flatMap(zId =>
            categorias.map(cat => {
              const zRef   = doc(collection(compRef, "zonas"), zId);
              const catRef = doc(collection(zRef, "categorias"), cat.docId);
              return getDocs(collection(catRef, "partidos"))
                .then(snap => snap.docs.map(d => ({ docId: d.id, ...d.data() })))
                .catch(() => []);
            })
          )
        );
        setPartidos(results.flat());
        setSanciones(tablaAcumConf?.tablaAcumuladaSanciones || []);
      }
    } finally {
      setCargando(false);
    }
  }

  const pV = sel?.tipo === "general" ? (tablaConf.tablaGeneralPuntosVictoria ?? 3) : (zona.puntosPorVictoria ?? 3);
  // Para acumulada se usan los puntos de esta zona
  const pE = zona.puntosPorEmpate ?? 1;

  const tabla = useMemo(
    () => calcularTabla({ clubes, partidos, sanciones, pV, pE, criterios: zona.criteriosDesempate }),
    [partidos, sanciones, pV, pE, clubes, zona.criteriosDesempate]);

  async function guardarSancion(san) {
    const nuevas = typeof modalSancion === "number"
      ? sanciones.map((s, i) => i === modalSancion ? san : s)
      : [...sanciones, san];

    let afectaGeneralNuevas;
    if (sel.tipo === "cat") {
      // Recalcular tablaGeneralSanciones: quitar entradas previas de esta cat+club y agregar si afecta general
      const generales = tablaConf.tablaGeneralSanciones || [];
      // Si editando, determinar el clubId anterior
      const clubIdAnterior = typeof modalSancion === "number" ? sanciones[modalSancion]?.clubId : null;
      let sinActual = generales.filter(g => !(g.fromCatId === selId && (!clubIdAnterior || g.clubId === clubIdAnterior)));
      if (san.afectaGeneral) {
        sinActual = [...sinActual, { clubId: san.clubId, clubNombre: san.clubNombre, puntos: san.puntos, motivo: san.motivo, fromCatId: selId }];
      }
      afectaGeneralNuevas = sinActual;
    }

    await persistirSanciones(nuevas, afectaGeneralNuevas);
    setSanciones(nuevas);
    setModalSancion(null);
  }

  async function persistirSanciones(nuevas, afectaGeneralNuevas) {
    if (sel.tipo === "general") {
      setTablaConf(c => ({ ...c, tablaGeneralSanciones: nuevas }));
      await updateDoc(zonaRef, { tablaGeneralSanciones: nuevas });
    } else if (sel.tipo === "acumulada") {
      setTablaAcumConf(c => ({ ...c, tablaAcumuladaSanciones: nuevas }));
      await updateDoc(zonaRef, { tablaAcumuladaSanciones: nuevas });
    } else {
      // Usar setDoc con merge para que funcione aunque el documento no exista
      await setDoc(doc(collection(zonaRef, "categorias"), selId), { sanciones: nuevas }, { merge: true });
      // Si hay sanciones que afectan la tabla general, actualizar tablaGeneralSanciones
      if (afectaGeneralNuevas !== undefined) {
        setTablaConf(c => ({ ...c, tablaGeneralSanciones: afectaGeneralNuevas }));
        await updateDoc(zonaRef, { tablaGeneralSanciones: afectaGeneralNuevas });
      }
    }
  }

  async function eliminarSancion() {
    const sancion = sanciones[pendingDelSancion];
    const nuevas = sanciones.filter((_, i) => i !== pendingDelSancion);

    let afectaGeneralNuevas;
    if (sel.tipo === "cat" && sancion) {
      // Quitar de tablaGeneralSanciones si estaba ahí
      const generales = tablaConf.tablaGeneralSanciones || [];
      afectaGeneralNuevas = generales.filter(g => !(g.fromCatId === selId && g.clubId === sancion.clubId));
    }

    await persistirSanciones(nuevas, afectaGeneralNuevas);
    setSanciones(nuevas);
    setPendingDelSancion(null);
  }

  if (opciones.length === 0) return <EmptyState emoji="📋" titulo="Sin datos" descripcion="Agregá categorías o activá la tabla acumulada" />;

  return (
    <>
      {/* Selector */}
      {opciones.length > 1 && (
        <Campo label="Ver tabla de">
          <SelectAdmin value={selId} onChange={e => setSelId(e.target.value)}>
            {opciones.map(o => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </SelectAdmin>
        </Campo>
      )}

      {cargando ? <Spinner /> : (
        <>
          <SeccionLabel>{sel?.label || "Tabla"}</SeccionLabel>
          <TablaPosicionesTablas tabla={tabla} colores={coloresDeZona(zona)} />

          {/* Sanciones */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
            <SeccionLabel>Descuentos de puntos</SeccionLabel>
            {puedeSancionar && <button onClick={() => setModalSancion("nueva")}
              style={{ background: "none", border: "1px solid #fca5a5", borderRadius: 6, color: "#dc2626", cursor: "pointer", fontSize: 11, fontWeight: 700, padding: "3px 8px" }}>
              + Agregar
            </button>}
          </div>
          {sanciones.length > 0 && (
            <Card>
              <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
                {sanciones.map((s, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <span style={{ flex: 1 }}>
                      <b>{s.clubNombre}</b> · <span style={{ color: "#dc2626", fontWeight: 700 }}>−{s.puntos} pts</span>
                      {s.motivo && <span style={{ color: "#6b7280" }}> · {s.motivo}</span>}
                    </span>
                    {puedeSancionar && <>
                    <button onClick={() => setModalSancion(i)}
                      style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", fontSize: 13 }}>✏️</button>
                    <button onClick={() => setPendingDelSancion(i)}
                      style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 14 }}>✕</button>
                    </>}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      {modalSancion !== null && (
        <SancionModal
          clubes={clubes}
          sancionInicial={typeof modalSancion === "number" ? sanciones[modalSancion] : undefined}
          onGuardar={guardarSancion}
          onClose={() => setModalSancion(null)}
          showAfectaGeneral={sel?.tipo === "cat" && (tablaConf.tablaGeneralActiva ?? false)}
        />
      )}
      {pendingDelSancion !== null && (
        <ConfirmModal
          mensaje={`Eliminás la sanción de ${sanciones[pendingDelSancion]?.puntos} pts a ${sanciones[pendingDelSancion]?.clubNombre}.`}
          onConfirmar={eliminarSancion} onCancelar={() => setPendingDelSancion(null)} />
      )}
    </>
  );
}

// ── Tabla de posiciones ────────────────────────────────────────────────────────
function TablaPosicionesTablas({ tabla, colores }) {
  const cols = "20px 1fr 36px 28px 24px 24px 24px 32px";
  return (
    <>
    <Card>
      <div style={{ display: "grid", gridTemplateColumns: cols, padding: "8px 12px", background: "#dcfce7", gap: 2 }}>
        {["#", "Club", "Pts", "PJ", "G", "E", "P", "DG"].map(h => (
          <span key={h} style={{ fontSize: 10, color: "#166534", fontWeight: 700, textAlign: h !== "Club" ? "center" : "left" }}>{h}</span>
        ))}
      </div>
      {tabla.length === 0
        ? <div style={{ padding: 16, fontSize: 13, color: "#9ca3af", textAlign: "center" }}>Sin resultados aún</div>
        : tabla.map((r, i) => {
            const dg = r.gf - r.gc;
            return (
              <div key={r.docId} style={{ display: "grid", gridTemplateColumns: cols, padding: "9px 12px", borderTop: "1px solid #f0fdf4", gap: 2, alignItems: "center", background: colorDeFila(i, colores)?.fondo || "#fff", boxShadow: colorDeFila(i, colores) ? `inset 4px 0 0 ${colorDeFila(i, colores).barra}` : undefined }}>
                <span style={{ fontSize: 11, color: "#9ca3af" }}>{i + 1}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <LogoClub club={r} size={20} />
                  <span style={{ fontSize: 12, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.nombre}</span>
                </div>
                <Cel b center>
                  {r.pts}{r.descuento > 0 && <span style={{ fontSize: 9, color: "#dc2626" }}> −{r.descuento}</span>}
                </Cel>
                <Cel center>{r.pj}</Cel>
                <Cel center>{r.g}</Cel>
                <Cel center>{r.e}</Cel>
                <Cel center>{r.p}</Cel>
                <Cel b center color={dg > 0 ? "#15803d" : dg < 0 ? "#dc2626" : "#374151"}>{dg > 0 ? "+" : ""}{dg}</Cel>
              </div>
            );
          })
      }
    </Card>
    {leyendaColores(colores).length > 0 && (
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", padding: "6px 4px 0" }}>
        {leyendaColores(colores).map(it => (
          <span key={it.texto} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, color: "#4b5563" }}>
            <span style={{ width: 12, height: 12, borderRadius: 3, background: it.fondo, boxShadow: `inset 3px 0 0 ${it.barra}`, border: "1px solid #e5e7eb" }} />
            {it.texto}
          </span>
        ))}
      </div>
    )}
    </>
  );
}

// ── Modal sanción ─────────────────────────────────────────────────────────────
function SancionModal({ clubes, sancionInicial, onGuardar, onClose, showAfectaGeneral }) {
  const [clubId,        setClubId]        = useState(sancionInicial?.clubId || clubes[0]?.docId || "");
  const [puntos,        setPuntos]        = useState(sancionInicial ? String(sancionInicial.puntos) : "3");
  const [motivo,        setMotivo]        = useState(sancionInicial?.motivo || "");
  const [afectaGeneral, setAfectaGeneral] = useState(sancionInicial?.afectaGeneral ?? false);
  const esEdicion = !!sancionInicial;
  return (
    <Modal titulo={esEdicion ? "Editar descuento" : "Descontar Puntos"} onClose={onClose}>
      <Campo label="Club">
        <SelectAdmin value={clubId} onChange={e => setClubId(e.target.value)} disabled={esEdicion}>
          {clubes.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
        </SelectAdmin>
      </Campo>
      <Campo label="Puntos a descontar">
        <InputAdmin type="number" min="1" value={puntos} onChange={e => setPuntos(e.target.value)} />
      </Campo>
      <Campo label="Motivo (opcional)">
        <InputAdmin value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="W.O., infracción..." />
      </Campo>
      {showAfectaGeneral && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 0" }}>
          <Switch value={afectaGeneral} onChange={setAfectaGeneral} />
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#111827" }}>Afecta tabla general</div>
            <div style={{ fontSize: 11, color: "#6b7280" }}>
              {afectaGeneral ? "El descuento también se refleja en la tabla general" : "Solo afecta la tabla de esta categoría"}
            </div>
          </div>
        </div>
      )}
      <BtnPrimary
        onClick={() => onGuardar({ clubId, clubNombre: clubes.find(c => c.docId === clubId)?.nombre || "", puntos: Math.max(1, parseInt(puntos) || 1), motivo: motivo.trim(), afectaGeneral: showAfectaGeneral ? afectaGeneral : false })}
        fullWidth>
        {esEdicion ? "Guardar cambios" : "Aplicar sanción"}
      </BtnPrimary>
    </Modal>
  );
}

// ── Micro-components ──────────────────────────────────────────────────────────
function Cel({ children, center, b, color }) {
  return <span style={{ fontSize: 12, color: color || "#374151", fontWeight: b ? 700 : 400, textAlign: center ? "center" : "left" }}>{children}</span>;
}

function BtnAccion({ children, onClick }) {
  return (
    <button onClick={onClick} style={{ background: "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "7px 13px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
      {children}
    </button>
  );
}

function BtnFlecha({ onClick, label, disabled }) {
  return (
    <button onClick={onClick} disabled={disabled}
      style={{ background: "none", border: "1px solid #d1fae5", borderRadius: 6, width: 26, height: 26, cursor: disabled ? "not-allowed" : "pointer", fontSize: 12, color: "#374151", opacity: disabled ? 0.3 : 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
      {label}
    </button>
  );
}

function BtnDel({ onClick }) {
  return (
    <button onClick={onClick} style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 16, padding: "4px 6px", flexShrink: 0 }}>🗑</button>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB SANCIONES
// ══════════════════════════════════════════════════════════════════════════════
function TabSanciones({ zonaRef, ligaId, clubes, categorias }) {
  const susCol = collection(zonaRef, "suspensiones");
  const [suspensiones, setSuspensiones] = useState([]);
  const [cargando,     setCargando]     = useState(true);
  const [modal,        setModal]        = useState(false);
  const [pendingDel,   setPendingDel]   = useState(null);
  const [filtroClub,   setFiltroClub]   = useState("");
  const [filtroCat,    setFiltroCat]    = useState("");

  async function obtenerJornadaActual() {
    if (categorias.length === 0) return 0;
    const maxPorCat = await Promise.all(
      categorias.map(cat =>
        getDocs(collection(doc(collection(zonaRef, "categorias"), cat.docId), "partidos"))
          .then(snap =>
            snap.docs
              .map(d => d.data())
              .filter(p => p.jugado)
              .reduce((m, p) => Math.max(m, p.jornada || 0), 0)
          )
          .catch(() => 0)
      )
    );
    return Math.max(0, ...maxPorCat);
  }

  async function cargar() {
    setCargando(true);
    try {
      const [snap, jornadaActual] = await Promise.all([
        getDocs(susCol),
        obtenerJornadaActual(),
      ]);

      let items = snap.docs.map(d => ({ docId: d.id, ...d.data() }));

      // Auto-marcar cumplidas cuando la fecha en que vuelve ya pasó
      const aAutoMarcar = items.filter(
        s => !s.cumplida && jornadaActual > 0 && s.fechaVuelve <= jornadaActual
      );
      if (aAutoMarcar.length > 0) {
        await Promise.all(
          aAutoMarcar.map(s =>
            updateDoc(doc(susCol, s.docId), { cumplida: true, modoCumplida: "auto" })
          )
        );
        items = items.map(s =>
          aAutoMarcar.find(a => a.docId === s.docId)
            ? { ...s, cumplida: true, modoCumplida: "auto" }
            : s
        );
      }

      items.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
      setSuspensiones(items);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  async function marcarCumplida(sus) {
    await updateDoc(doc(susCol, sus.docId), { cumplida: true, modoCumplida: "manual" });
    setSuspensiones(prev =>
      prev.map(s => s.docId === sus.docId ? { ...s, cumplida: true, modoCumplida: "manual" } : s)
    );
  }

  async function deshacerCumplida(sus) {
    await updateDoc(doc(susCol, sus.docId), { cumplida: false, modoCumplida: null });
    setSuspensiones(prev =>
      prev.map(s => s.docId === sus.docId ? { ...s, cumplida: false, modoCumplida: null } : s)
    );
  }

  async function confirmarEliminar() {
    await deleteDoc(doc(susCol, pendingDel.docId));
    setPendingDel(null);
    setSuspensiones(prev => prev.filter(s => s.docId !== pendingDel.docId));
  }

  function aplicarFiltros(lista) {
    return lista.filter(s =>
      (!filtroClub || s.clubId === filtroClub) &&
      (!filtroCat  || s.categoriaId === filtroCat)
    );
  }

  const activos      = aplicarFiltros(suspensiones.filter(s => !s.cumplida));
  const cumplAuto    = aplicarFiltros(suspensiones.filter(s => s.cumplida && s.modoCumplida === "auto"));
  const cumplManual  = aplicarFiltros(suspensiones.filter(s => s.cumplida && s.modoCumplida !== "auto"));

  const clubesConSancion = [...new Map(
    suspensiones.filter(s => s.clubId).map(s => [s.clubId, { id: s.clubId, nombre: s.clubNombre }])
  ).values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const catsConSancion = [...new Map(
    suspensiones.filter(s => s.categoriaId).map(s => [s.categoriaId, { id: s.categoriaId, nombre: s.categoriaNombre }])
  ).values()].sort((a, b) => a.nombre.localeCompare(b.nombre));

  function ChipsSancion({ s }) {
    return (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
        <span style={{ fontSize: 11, background: "#fef3c7", color: "#92400e", padding: "2px 8px", borderRadius: 20, fontWeight: 600 }}>
          Sancionado F{s.fechaSancion}
        </span>
        <span style={{ fontSize: 11, background: "#fee2e2", color: "#991b1b", padding: "2px 8px", borderRadius: 20, fontWeight: 600 }}>
          {s.cantidadFechas} fecha{s.cantidadFechas !== 1 ? "s" : ""}
        </span>
        <span style={{ fontSize: 11, background: "#dcfce7", color: "#166534", padding: "2px 8px", borderRadius: 20, fontWeight: 600 }}>
          Vuelve F{s.fechaVuelve}
        </span>
      </div>
    );
  }

  function FilaHistorial({ s, badge, badgeBg, badgeColor }) {
    return (
      <Card key={s.docId} style={{ opacity: 0.75 }}>
        <div style={{ padding: "11px 16px", display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: "#374151" }}>{s.jugadorNombre}</div>
            <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 1 }}>
              {s.clubNombre}{s.categoriaNombre ? ` · ${s.categoriaNombre}` : ""}
              {" · "}F{s.fechaSancion} · {s.cantidadFechas} fecha{s.cantidadFechas !== 1 ? "s" : ""} · Vuelve F{s.fechaVuelve}
            </div>
          </div>
          <span style={{ fontSize: 11, background: badgeBg, color: badgeColor, padding: "2px 8px", borderRadius: 20, fontWeight: 600, flexShrink: 0 }}>{badge}</span>
          <button
            onClick={() => deshacerCumplida(s)}
            title="Deshacer — volver a activa"
            style={{ background: "none", border: "1px solid #d1d5db", borderRadius: 6, color: "#6b7280", cursor: "pointer", fontSize: 11, fontWeight: 600, padding: "3px 8px", flexShrink: 0 }}>
            ↩ Deshacer
          </button>
          <BtnDel onClick={() => setPendingDel(s)} />
        </div>
      </Card>
    );
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <BtnAccion onClick={() => setModal(true)}>+ Sanción</BtnAccion>
      </div>

      {!cargando && (clubesConSancion.length > 0 || catsConSancion.length > 0) && (
        <Card>
          <div style={{ padding: "10px 14px", display: "flex", gap: 8, flexWrap: "wrap" }}>
            {clubesConSancion.length > 0 && (
              <select value={filtroClub} onChange={e => setFiltroClub(e.target.value)}
                style={{ flex: 1, minWidth: 120, border: "1px solid #d1fae5", borderRadius: 8, padding: "6px 10px", fontSize: 12, color: filtroClub ? "#111827" : "#9ca3af", background: "#f0fdf4", outline: "none" }}>
                <option value="">Todos los clubes</option>
                {clubesConSancion.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            )}
            {catsConSancion.length > 0 && (
              <select value={filtroCat} onChange={e => setFiltroCat(e.target.value)}
                style={{ flex: 1, minWidth: 120, border: "1px solid #d1fae5", borderRadius: 8, padding: "6px 10px", fontSize: 12, color: filtroCat ? "#111827" : "#9ca3af", background: "#f0fdf4", outline: "none" }}>
                <option value="">Todas las categorías</option>
                {catsConSancion.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            )}
          </div>
        </Card>
      )}

      {cargando ? <Spinner /> : (
        <>
          {/* ── Activos ── */}
          <SeccionLabel>Activos</SeccionLabel>
          {activos.length === 0
            ? <EmptyState emoji="✅" titulo="Sin sancionados activos" descripcion="No hay jugadores con suspensiones pendientes" />
            : activos.map(s => (
              <Card key={s.docId}>
                <div style={{ padding: "13px 16px" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{s.jugadorNombre}</div>
                      <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>
                        {s.clubNombre}{s.categoriaNombre ? ` · ${s.categoriaNombre}` : ""}
                      </div>
                      <ChipsSancion s={s} />
                    </div>
                    <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                      <button
                        onClick={() => marcarCumplida(s)}
                        style={{ background: "#dcfce7", border: "none", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#166534" }}>
                        ✓ Cumplida
                      </button>
                      <BtnDel onClick={() => setPendingDel(s)} />
                    </div>
                  </div>
                </div>
              </Card>
            ))
          }

          {/* ── Cumplidas automáticamente ── */}
          {cumplAuto.length > 0 && (
            <>
              <SeccionLabel>Cumplidas automáticamente</SeccionLabel>
              {cumplAuto.map(s => (
                <FilaHistorial key={s.docId} s={s} badge="Auto ✓" badgeBg="#e0f2fe" badgeColor="#0369a1" />
              ))}
            </>
          )}

          {/* ── Cumplidas manualmente ── */}
          {cumplManual.length > 0 && (
            <>
              <SeccionLabel>Cumplidas manualmente</SeccionLabel>
              {cumplManual.map(s => (
                <FilaHistorial key={s.docId} s={s} badge="Manual ✓" badgeBg="#f0fdf4" badgeColor="#166534" />
              ))}
            </>
          )}
        </>
      )}

      {modal && (
        <ModalNuevaSancion
          zonaRef={zonaRef}
          ligaId={ligaId}
          clubes={clubes}
          categorias={categorias}
          onGuardar={() => { setModal(false); cargar(); }}
          onClose={() => setModal(false)}
        />
      )}
      {pendingDel && (
        <ConfirmModal
          mensaje={`Eliminás la sanción de "${pendingDel.jugadorNombre}".`}
          onConfirmar={confirmarEliminar}
          onCancelar={() => setPendingDel(null)}
        />
      )}
    </>
  );
}

function ModalNuevaSancion({ zonaRef, ligaId, clubes, categorias, onGuardar, onClose }) {
  const [dni,           setDni]           = useState("");
  const [jugador,       setJugador]       = useState(null);
  const [buscando,      setBuscando]      = useState(false);
  const [errBusqueda,   setErrBusqueda]   = useState("");
  const [cantFechas,    setCantFechas]    = useState("1");
  const [fechaSancion,  setFechaSancion]  = useState("1");
  const [guardando,     setGuardando]     = useState(false);

  async function buscarJugador() {
    const dniBuscar = dni.trim();
    if (!dniBuscar) return;
    setBuscando(true);
    setErrBusqueda("");
    setJugador(null);
    try {
      const q    = query(collection(db, "ligas", ligaId, "jugadores"), where("dni", "==", dniBuscar));
      const snap = await getDocs(q);
      if (snap.empty) {
        setErrBusqueda("No se encontró ningún jugador con ese DNI");
      } else {
        setJugador({ docId: snap.docs[0].id, ...snap.docs[0].data() });
      }
    } catch (e) {
      setErrBusqueda("Error al buscar: " + e.message);
    } finally {
      setBuscando(false);
    }
  }

  async function guardar() {
    if (!jugador) return;
    setGuardando(true);
    try {
      const club = clubes.find(c => c.docId === jugador.clubId);
      const cat  = categorias.find(c => c.docId === jugador.categoriaId);
      const cant = Math.max(1, parseInt(cantFechas) || 1);
      const fsan = Math.max(1, parseInt(fechaSancion) || 1);
      await addDoc(collection(zonaRef, "suspensiones"), {
        jugadorDocId:   jugador.docId,
        jugadorDni:     dni.trim(),
        jugadorNombre:  `${jugador.apellido}, ${jugador.nombre}`,
        clubId:         jugador.clubId   || "",
        clubNombre:     club?.nombre     || "",
        categoriaId:    jugador.categoriaId || "",
        categoriaNombre: cat?.nombre    || "",
        cantidadFechas: cant,
        fechaSancion:   fsan,
        fechaVuelve:    fsan + cant + 1,
        cumplida:       false,
        creadoEn:       Date.now(),
      });
      onGuardar();
    } catch (e) {
      setErrBusqueda("Error al guardar: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  const fechaVuelvePreview = (Math.max(1, parseInt(fechaSancion) || 1)) + (Math.max(1, parseInt(cantFechas) || 1)) + 1;

  return (
    <Modal titulo="Nueva Sanción" onClose={onClose}>
      <Campo label="DNI del jugador">
        <div style={{ display: "flex", gap: 8 }}>
          <InputAdmin
            placeholder="12345678"
            value={dni}
            onChange={e => { setDni(e.target.value); setJugador(null); setErrBusqueda(""); }}
            onKeyDown={e => e.key === "Enter" && buscarJugador()}
            style={{ flex: 1 }}
          />
          <button
            onClick={buscarJugador}
            disabled={buscando || !dni.trim()}
            style={{ background: "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "0 14px", cursor: "pointer", fontSize: 13, fontWeight: 700, flexShrink: 0, opacity: buscando || !dni.trim() ? 0.5 : 1 }}>
            {buscando ? "..." : "Buscar"}
          </button>
        </div>
      </Campo>

      {errBusqueda && <div style={{ color: "#dc2626", fontSize: 13 }}>{errBusqueda}</div>}

      {jugador && (
        <div style={{ background: "#f0fdf4", borderRadius: 10, padding: "10px 14px" }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{jugador.apellido}, {jugador.nombre}</div>
          <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>
            {clubes.find(c => c.docId === jugador.clubId)?.nombre || "—"}
            {categorias.find(c => c.docId === jugador.categoriaId)?.nombre ? ` · ${categorias.find(c => c.docId === jugador.categoriaId)?.nombre}` : ""}
          </div>
        </div>
      )}

      <Campo label="Fecha del fixture en que fue sancionado">
        <InputAdmin
          type="number" min="1"
          value={fechaSancion}
          onChange={e => setFechaSancion(e.target.value)}
        />
      </Campo>

      <Campo label="Fechas de suspensión">
        <InputAdmin
          type="number" min="1"
          value={cantFechas}
          onChange={e => setCantFechas(e.target.value)}
        />
      </Campo>

      <div style={{ background: "#f0fdf4", borderRadius: 8, padding: "8px 12px", fontSize: 12, color: "#166534", fontWeight: 600 }}>
        Vuelve a jugar en la fecha {fechaVuelvePreview}
      </div>

      <BtnPrimary onClick={guardar} disabled={!jugador || guardando} fullWidth>
        {guardando ? "Guardando..." : "Guardar sanción"}
      </BtnPrimary>
    </Modal>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// ── Play Off ─────────────────────────────────────────────────────────────────

const btnIconStylePO = { background: "none", border: "1px solid #dcfce7", borderRadius: 8, padding: "4px 9px", cursor: "pointer", fontSize: 13, color: "#6b7280" };

function TabPlayOff({ zonaRef, clubes, categorias, tipoInicial, puntosPorVictoria }) {
  const puedeArmar = usePuedeAca()("armado");
  const [tipoPlayoff, setTipoPlayoff] = useState(tipoInicial);
  const [catSelId, setCatSelId] = useState(categorias[0]?.docId || "");

  async function cambiarTipo(t) {
    setTipoPlayoff(t);
    await updateDoc(zonaRef, { tipoPlayoff: t });
  }

  const copasRefClub = collection(zonaRef, "playoffCopas");
  const copasRefCat  = catSelId
    ? collection(doc(collection(zonaRef, "playoffCategorias"), catSelId), "copas")
    : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Card>
        <div style={{ padding: "12px 16px" }}>
          <SeccionLabel>Tipo de Play Off</SeccionLabel>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            {["club", "categoria"].map(t => (
              <button key={t} onClick={() => puedeArmar && cambiarTipo(t)} disabled={!puedeArmar && tipoPlayoff !== t}
                style={{ flex: 1, padding: "9px 0", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600, fontSize: 13,
                  background: tipoPlayoff === t ? "#1a3a2a" : "#f0fdf4",
                  color: tipoPlayoff === t ? "#fff" : "#1a3a2a" }}>
                {t === "club" ? "Club" : "Categoría"}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {tipoPlayoff === "club" && (
        <GestorCopas key="club" copasRef={copasRefClub} zonaRef={zonaRef} clubes={clubes}
          categorias={categorias} puntosPorVictoria={puntosPorVictoria} />
      )}

      {tipoPlayoff === "categoria" && (
        categorias.length === 0 ? (
          <EmptyState icono="⚠️" texto="No hay categorías configuradas en Participantes." />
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
            {catSelId && copasRefCat && (
              <GestorCopas key={catSelId} copasRef={copasRefCat} zonaRef={zonaRef} clubes={clubes} />
            )}
          </>
        )
      )}
    </div>
  );
}

function GestorCopas({ copasRef, zonaRef, clubes, categorias, puntosPorVictoria }) {
  const puedeArmar = usePuedeAca()("armado");
  const [copas, setCopas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [creando, setCreando] = useState(false);
  const [nuevaCopa, setNuevaCopa] = useState("");

  useEffect(() => { cargarCopas(); }, []);

  async function cargarCopas() {
    setCargando(true);
    try {
      const snap = await getDocs(copasRef);
      setCopas(snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden || 0) - (b.orden || 0)));
    } catch (_) { /* colección vacía o inexistente */ }
    setCargando(false);
  }

  async function crearCopa() {
    if (!nuevaCopa.trim()) return;
    setCreando(true);
    const ref = await addDoc(copasRef, { nombre: nuevaCopa.trim(), orden: copas.length });
    setCopas(prev => [...prev, { docId: ref.id, nombre: nuevaCopa.trim(), orden: copas.length }]);
    setNuevaCopa("");
    setCreando(false);
  }

  async function eliminarCopa(copaId) {
    try {
      const copaDocRef = doc(copasRef, copaId);
      const ramasSnap  = await getDocs(collection(copaDocRef, "ramas"));
      await Promise.all(ramasSnap.docs.map(d => deleteDoc(d.ref)));
      await deleteDoc(copaDocRef);
      setCopas(prev => prev.filter(c => c.docId !== copaId));
    } catch (e) {
      console.error("Error eliminando copa:", e);
    }
  }

  if (cargando) return <Spinner />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {copas.map(copa => (
        <CopaPlayOffCard
          key={copa.docId}
          copa={copa}
          copaDocRef={doc(copasRef, copa.docId)}
          zonaRef={zonaRef}
          clubes={clubes}
          categorias={categorias}
          puntosPorVictoria={puntosPorVictoria}
          onEliminar={() => eliminarCopa(copa.docId)}
          onRenombrar={(nombre) => {
            updateDoc(doc(copasRef, copa.docId), { nombre });
            setCopas(prev => prev.map(c => c.docId === copa.docId ? { ...c, nombre } : c));
          }}
        />
      ))}
      {puedeArmar && <Card>
        <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          <SeccionLabel>Nueva Copa</SeccionLabel>
          <div style={{ display: "flex", gap: 8 }}>
            <InputAdmin placeholder="Nombre (ej: Copa de Oro)" value={nuevaCopa}
              onChange={e => setNuevaCopa(e.target.value)}
              onKeyDown={e => e.key === "Enter" && crearCopa()} style={{ flex: 1 }} />
            <BtnPrimary onClick={crearCopa} disabled={creando || !nuevaCopa.trim()}>
              {creando ? "..." : "Crear"}
            </BtnPrimary>
          </div>
        </div>
      </Card>}
    </div>
  );
}

function CopaPlayOffCard({ copa, copaDocRef, zonaRef, clubes, categorias, puntosPorVictoria, onEliminar, onRenombrar }) {
  const puedeArmar = usePuedeAca()("armado");
  const [ramas, setRamas]               = useState([]);
  const [cargando, setCargando]         = useState(true);
  const [editandoNombre, setEditandoNombre] = useState(false);
  const [nombre, setNombre]             = useState(copa.nombre);
  const [nuevaRama, setNuevaRama]       = useState("");
  const [creandoRama, setCreandoRama]   = useState(false);
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  const ramasRef = collection(copaDocRef, "ramas");

  useEffect(() => { cargarRamas(); }, []);

  async function cargarRamas() {
    const snap = await getDocs(ramasRef);
    setRamas(snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden || 0) - (b.orden || 0)));
    setCargando(false);
  }

  async function crearRama() {
    if (!nuevaRama.trim()) return;
    setCreandoRama(true);
    const ref = await addDoc(ramasRef, { nombre: nuevaRama.trim(), publicada: false, orden: ramas.length, partidos: [] });
    setRamas(prev => [...prev, { docId: ref.id, nombre: nuevaRama.trim(), publicada: false, orden: ramas.length, partidos: [] }]);
    setNuevaRama("");
    setCreandoRama(false);
  }

  async function eliminarRama(ramaId) {
    await deleteDoc(doc(ramasRef, ramaId));
    setRamas(prev => prev.filter(r => r.docId !== ramaId));
  }

  function guardarNombre() {
    if (nombre.trim()) onRenombrar(nombre.trim());
    setEditandoNombre(false);
  }

  return (
    <Card>
      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {editandoNombre ? (
            <>
              <InputAdmin value={nombre} onChange={e => setNombre(e.target.value)} style={{ flex: 1 }}
                onKeyDown={e => e.key === "Enter" && guardarNombre()} autoFocus />
              <BtnPrimary onClick={guardarNombre}>OK</BtnPrimary>
            </>
          ) : (
            <>
              <div style={{ flex: 1, fontWeight: 700, fontSize: 15, color: "#1a3a2a" }}>🏆 {copa.nombre}</div>
              {puedeArmar && <>
              <button onClick={() => setEditandoNombre(true)} style={btnIconStylePO}>✏️</button>
              <button onClick={() => setConfirmarEliminar(true)} style={btnIconStylePO}>🗑️</button>
              </>}
            </>
          )}
        </div>

        {/* Ramas */}
        {cargando ? <Spinner /> : (
          <>
            {ramas.map(rama => (
              <RamaPlayOffCard
                key={rama.docId}
                rama={rama}
                ramaDocRef={doc(ramasRef, rama.docId)}
                zonaRef={zonaRef}
                clubes={clubes}
                categorias={categorias}
                puntosPorVictoria={puntosPorVictoria}
                onEliminar={() => eliminarRama(rama.docId)}
                onActualizar={(data) => setRamas(prev => prev.map(r => r.docId === rama.docId ? { ...r, ...data } : r))}
              />
            ))}
            {puedeArmar && <div style={{ display: "flex", gap: 8 }}>
              <InputAdmin placeholder="Nueva rama (ej: Final, Semifinal...)" value={nuevaRama}
                onChange={e => setNuevaRama(e.target.value)}
                onKeyDown={e => e.key === "Enter" && crearRama()} style={{ flex: 1 }} />
              <BtnPrimary onClick={crearRama} disabled={creandoRama || !nuevaRama.trim()}>
                {creandoRama ? "..." : "+ Rama"}
              </BtnPrimary>
            </div>}
          </>
        )}
      </div>

      {confirmarEliminar && (
        <ConfirmModal
          mensaje={`¿Eliminar la copa "${copa.nombre}" y todas sus ramas?`}
          onConfirmar={() => { setConfirmarEliminar(false); onEliminar(); }}
          onCancelar={() => setConfirmarEliminar(false)}
        />
      )}
    </Card>
  );
}

function RamaPlayOffCard({ rama, ramaDocRef, zonaRef, clubes, categorias, puntosPorVictoria, onEliminar, onActualizar }) {
  const puedeAca = usePuedeAca();
  const puedeArmar = puedeAca("armado");
  const puedeResultados = puedeAca("resultados");
  const esModoClub = !!(categorias && categorias.length > 0);
  const tieneResultados = (rama.partidos || []).some(p =>
    esModoClub ? (p.ptsLocal != null || p.ptsLocalVuelta != null) : (p.jugado || p.jugadoVuelta)
  );
  const [modoEdicion, setModoEdicion]         = useState(!rama.publicada && puedeArmar);
  const [partidos, setPartidos]               = useState(rama.partidos || []);
  const [guardando, setGuardando]             = useState(false);
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  const [modalResultado, setModalResultado]   = useState(null);
  const [formLocal, setFormLocal]             = useState("");
  const [formVisitante, setFormVisitante]     = useState("");
  const [formIdaVuelta, setFormIdaVuelta]     = useState(false);
  const [editandoNombre, setEditandoNombre]   = useState(false);
  const [nombreEdit, setNombreEdit]           = useState(rama.nombre);

  async function guardarYPublicar() {
    setGuardando(true);
    await updateDoc(ramaDocRef, { partidos, publicada: true });
    if (zonaRef) await updateDoc(zonaRef, { playoffPublicado: true });
    onActualizar({ partidos, publicada: true });
    setModoEdicion(false);
    setGuardando(false);
  }

  async function sincPartidos(nuevos) {
    setPartidos(nuevos);
    await updateDoc(ramaDocRef, { partidos: nuevos });
    onActualizar({ partidos: nuevos });
  }

  function agregarPartido() {
    if (!formLocal || !formVisitante || formLocal === formVisitante) return;
    const clubLocal     = clubes.find(c => c.docId === formLocal);
    const clubVisitante = clubes.find(c => c.docId === formVisitante);
    const nuevo = {
      id: crypto.randomUUID(),
      localId: formLocal,       localNombre: clubLocal?.nombre || "",
      visitanteId: formVisitante, visitanteNombre: clubVisitante?.nombre || "",
      idaVuelta: formIdaVuelta,
      jugado: false, golesLocal: null, golesVisitante: null,
      jugadoVuelta: false, golesLocalVuelta: null, golesVisitanteVuelta: null,
    };
    setPartidos(prev => [...prev, nuevo]);
    setFormLocal(""); setFormVisitante(""); setFormIdaVuelta(false);
  }

  // Desmarcar resultado modo Club
  async function desmarcarResultadoClub(partidoId, pierna) {
    const nuevos = partidos.map(p => {
      if (p.id !== partidoId) return p;
      return pierna === "ida"
        ? { ...p, jugado: false, catResultados: null, ptsLocal: null, ptsVis: null, gfLocal: null, gfVis: null }
        : { ...p, jugadoVuelta: false, catResultadosVuelta: null, ptsLocalVuelta: null, ptsVisVuelta: null, gfLocalVuelta: null, gfVisVuelta: null };
    });
    await sincPartidos(nuevos);
    setModalResultado(null);
  }

  // Desmarcar resultado modo Categoría
  async function desmarcarResultadoCat(partidoId, pierna) {
    const nuevos = partidos.map(p => {
      if (p.id !== partidoId) return p;
      return pierna === "ida"
        ? { ...p, jugado: false, golesLocal: null, golesVisitante: null, tienePenales: false, penalesLocal: null, penalesVisitante: null }
        : { ...p, jugadoVuelta: false, golesLocalVuelta: null, golesVisitanteVuelta: null, tienePenalesVuelta: false, penalesLocalVuelta: null, penalesVisitanteVuelta: null };
    });
    await sincPartidos(nuevos);
    setModalResultado(null);
  }

  // Guardar resultado modo Club (por categoría → calcular pts y GF totales)
  async function guardarResultadoClub(partidoId, pierna, catResultados) {
    let ptsLocal = 0, ptsVis = 0, gfLocal = 0, gfVis = 0;
    for (const cat of categorias) {
      const r = catResultados[cat.docId];
      if (!r) continue;
      const gL = r.golesLocal, gV = r.golesVisitante;
      gfLocal += gL; gfVis += gV;
      if (gL > gV) { ptsLocal += puntosPorVictoria; }
      else if (gL < gV) { ptsVis += puntosPorVictoria; }
      else if (r.tienePenales && r.penalesLocal != null && r.penalesVisitante != null) {
        if (r.penalesLocal > r.penalesVisitante) ptsLocal += puntosPorVictoria;
        else ptsVis += puntosPorVictoria;
      } else {
        ptsLocal += 1; ptsVis += 1;
      }
    }
    const nuevos = partidos.map(p => {
      if (p.id !== partidoId) return p;
      return pierna === "ida"
        ? { ...p, jugado: true, catResultados, ptsLocal, ptsVis, gfLocal, gfVis }
        : { ...p, jugadoVuelta: true, catResultadosVuelta: catResultados, ptsLocalVuelta: ptsLocal, ptsVisVuelta: ptsVis, gfLocalVuelta: gfLocal, gfVisVuelta: gfVis };
    });
    await sincPartidos(nuevos);
    setModalResultado(null);
  }

  // Guardar resultado modo Categoría (con penales opcionales)
  async function guardarResultadoCat(partidoId, pierna, gL, gV, tienePenales, penL, penV) {
    const nuevos = partidos.map(p => {
      if (p.id !== partidoId) return p;
      return pierna === "ida"
        ? { ...p, jugado: true, golesLocal: gL, golesVisitante: gV, tienePenales, penalesLocal: penL, penalesVisitante: penV }
        : { ...p, jugadoVuelta: true, golesLocalVuelta: gL, golesVisitanteVuelta: gV, tienePenalesVuelta: tienePenales, penalesLocalVuelta: penL, penalesVisitanteVuelta: penV };
    });
    await sincPartidos(nuevos);
    setModalResultado(null);
  }

  const clubLocalForm     = formLocal     ? clubes.find(c => c.docId === formLocal)     : null;
  const clubVisitanteForm = formVisitante ? clubes.find(c => c.docId === formVisitante) : null;
  // Clubs ya usados en otros partidos de esta rama (no se pueden repetir)
  const clubsUsados = useMemo(() => new Set(partidos.flatMap(p => [p.localId, p.visitanteId])), [partidos]);
  const clubsDisponibles = clubes.filter(c => !clubsUsados.has(c.docId));

  return (
    <div style={{ background: "#f9fafb", borderRadius: 10, border: "1px solid #dcfce7", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {editandoNombre ? (
          <input
            value={nombreEdit}
            onChange={e => setNombreEdit(e.target.value)}
            onBlur={async () => {
              const nuevo = nombreEdit.trim();
              if (nuevo && nuevo !== rama.nombre) {
                await updateDoc(ramaDocRef, { nombre: nuevo });
                onActualizar({ nombre: nuevo });
              }
              setEditandoNombre(false);
            }}
            onKeyDown={async e => {
              if (e.key === "Enter") e.target.blur();
              if (e.key === "Escape") { setNombreEdit(rama.nombre); setEditandoNombre(false); }
            }}
            autoFocus
            style={{ flex: 1, fontWeight: 600, fontSize: 13, border: "1px solid #6ee7b7", borderRadius: 6, padding: "2px 6px", outline: "none" }}
          />
        ) : (
          <div style={{ flex: 1, fontWeight: 600, fontSize: 13, color: "#1a3a2a" }}>
            {nombreEdit}
            {rama.publicada && <span style={{ marginLeft: 8, fontSize: 10, background: "#dcfce7", color: "#166534", borderRadius: 10, padding: "2px 7px", fontWeight: 600 }}>Publicada</span>}
          </div>
        )}
        {puedeArmar && <button onClick={() => { setNombreEdit(rama.nombre); setEditandoNombre(v => !v); }} style={btnIconStylePO} title="Renombrar rama">✏️</button>}
        {puedeArmar && !tieneResultados && (
          <button onClick={() => setModoEdicion(v => !v)} style={btnIconStylePO}>
            {modoEdicion ? "Ver" : "Editar"}
          </button>
        )}
        {puedeArmar && <button onClick={() => setConfirmarEliminar(true)} style={{ ...btnIconStylePO, color: "#ef4444" }} title="Eliminar rama">🗑️</button>}
      </div>

      {/* Modo edición */}
      {modoEdicion && (
        <>
          {partidos.map(p => {
            const lc = clubes.find(c => c.docId === p.localId);
            const vc = clubes.find(c => c.docId === p.visitanteId);
            return (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 6, background: "#fff", borderRadius: 8, padding: "6px 10px", border: "1px solid #f0fdf4" }}>
                <LogoClub club={lc || { nombre: p.localNombre }} size={26} />
                <span style={{ fontSize: 12, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.localNombre}</span>
                <span style={{ fontSize: 11, color: "#9ca3af", flexShrink: 0 }}>vs</span>
                <span style={{ fontSize: 12, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "right" }}>{p.visitanteNombre}</span>
                <LogoClub club={vc || { nombre: p.visitanteNombre }} size={26} />
                {p.idaVuelta && <span style={{ fontSize: 10, color: "#9ca3af", flexShrink: 0 }}>↕</span>}
                <button onClick={() => sincPartidos(partidos.filter(x => x.id !== p.id))}
                  style={{ background: "none", border: "none", cursor: "pointer", fontSize: 14, color: "#ef4444", padding: "0 2px", flexShrink: 0 }}>✕</button>
              </div>
            );
          })}

          {/* Form nuevo partido */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6, background: "#fff", borderRadius: 8, padding: 8, border: "1px solid #e5e7eb" }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <div style={{ width: 24, flexShrink: 0 }}>
                {clubLocalForm && <LogoClub club={clubLocalForm} size={24} />}
              </div>
              <SelectAdmin value={formLocal} onChange={e => setFormLocal(e.target.value)} style={{ flex: 1 }}>
                <option value="">Local...</option>
                {clubsDisponibles.filter(c => c.docId !== formVisitante).map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </SelectAdmin>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <div style={{ width: 24, flexShrink: 0 }}>
                {clubVisitanteForm && <LogoClub club={clubVisitanteForm} size={24} />}
              </div>
              <SelectAdmin value={formVisitante} onChange={e => setFormVisitante(e.target.value)} style={{ flex: 1 }}>
                <option value="">Visitante...</option>
                {clubsDisponibles.filter(c => c.docId !== formLocal).map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </SelectAdmin>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Switch value={formIdaVuelta} onChange={() => setFormIdaVuelta(v => !v)} />
              <span style={{ fontSize: 12, color: "#6b7280" }}>Ida y vuelta</span>
              <div style={{ flex: 1 }} />
              <BtnPrimary onClick={agregarPartido} disabled={!formLocal || !formVisitante || formLocal === formVisitante}>
                + Partido
              </BtnPrimary>
            </div>
          </div>

          {!rama.publicada && partidos.length > 0 && (
            <BtnPrimary onClick={guardarYPublicar} disabled={guardando} fullWidth>
              {guardando ? "Publicando..." : "Publicar rama"}
            </BtnPrimary>
          )}
        </>
      )}

      {/* Modo vista / resultados */}
      {!modoEdicion && partidos.map(p => {
        const lc = clubes.find(c => c.docId === p.localId);
        const vc = clubes.find(c => c.docId === p.visitanteId);
        const btnEliminar = puedeArmar && (
          <button
            onClick={e => { e.stopPropagation(); sincPartidos(partidos.filter(x => x.id !== p.id)); }}
            style={{ background: "none", border: "none", borderLeft: "1px solid #e5e7eb", padding: "0 10px", cursor: "pointer", color: "#ef4444", fontSize: 14, flexShrink: 0, alignSelf: "stretch", display: "flex", alignItems: "center" }}
          >✕</button>
        );
        if (p.idaVuelta) {
          return (
            <div key={p.id} style={{ border: "1px solid #dcfce7", borderRadius: 10, overflow: "hidden", display: "flex", alignItems: "stretch" }}>
              <div style={{ flex: 1 }}>
                <PartidoPlayOffRow partido={p} clubLocal={lc} clubVisitante={vc} pierna="ida"
                  esModoClub={esModoClub} sinBorde
                  onClick={() => puedeResultados && setModalResultado({ partidoId: p.id, pierna: "ida" })} />
                <div style={{ height: 1, background: "#e5e7eb" }} />
                <PartidoPlayOffRow partido={p} clubLocal={vc} clubVisitante={lc} pierna="vuelta"
                  esModoClub={esModoClub} sinBorde
                  onClick={() => puedeResultados && setModalResultado({ partidoId: p.id, pierna: "vuelta" })} />
              </div>
              {btnEliminar}
            </div>
          );
        }
        return (
          <div key={p.id} style={{ border: "1px solid #f0fdf4", borderRadius: 8, overflow: "hidden", display: "flex", alignItems: "stretch" }}>
            <div style={{ flex: 1 }}>
              <PartidoPlayOffRow partido={p} clubLocal={lc} clubVisitante={vc} pierna="ida"
                esModoClub={esModoClub} sinBorde
                onClick={() => puedeResultados && setModalResultado({ partidoId: p.id, pierna: "ida" })} />
            </div>
            {btnEliminar}
          </div>
        );
      })}

      {confirmarEliminar && (
        <ConfirmModal
          mensaje={`¿Eliminar la rama "${rama.nombre}"?`}
          onConfirmar={() => { setConfirmarEliminar(false); onEliminar(); }}
          onCancelar={() => setConfirmarEliminar(false)}
        />
      )}

      {modalResultado && (() => {
        const p = partidos.find(x => x.id === modalResultado.partidoId);
        if (!p) return null;
        if (esModoClub) {
          return (
            <ResultadoClubesModal
              partido={p} pierna={modalResultado.pierna} clubes={clubes}
              categorias={categorias} puntosPorVictoria={puntosPorVictoria}
              onGuardar={(catRes) => guardarResultadoClub(modalResultado.partidoId, modalResultado.pierna, catRes)}
              onDesmarcar={() => desmarcarResultadoClub(modalResultado.partidoId, modalResultado.pierna)}
              onCerrar={() => setModalResultado(null)}
            />
          );
        }
        return (
          <ResultadoPlayOffModal
            partido={p} pierna={modalResultado.pierna} clubes={clubes}
            onGuardar={(gL, gV, tienePen, penL, penV) => guardarResultadoCat(modalResultado.partidoId, modalResultado.pierna, gL, gV, tienePen, penL, penV)}
            onDesmarcar={() => desmarcarResultadoCat(modalResultado.partidoId, modalResultado.pierna)}
            onCerrar={() => setModalResultado(null)}
          />
        );
      })()}
    </div>
  );
}

function PartidoPlayOffRow({ partido, clubLocal, clubVisitante, pierna, esModoClub, sinBorde, onClick }) {
  const jugado   = pierna === "ida" ? partido.jugado : partido.jugadoVuelta;
  const nomLocal = clubLocal?.nombre  || partido.localNombre;
  const nomVis   = clubVisitante?.nombre || partido.visitanteNombre;

  let resultNode;
  if (jugado && esModoClub) {
    const ptsL   = pierna === "ida" ? partido.ptsLocal    : partido.ptsLocalVuelta;
    const ptsV   = pierna === "ida" ? partido.ptsVis      : partido.ptsVisVuelta;
    const gfL    = pierna === "ida" ? partido.gfLocal     : partido.gfLocalVuelta;
    const gfV    = pierna === "ida" ? partido.gfVis       : partido.gfVisVuelta;
    const catRes = pierna === "ida" ? partido.catResultados : partido.catResultadosVuelta;
    const penCats = catRes ? Object.values(catRes).filter(r => r.tienePenales) : [];
    resultNode = (
      <div style={{ minWidth: 68, textAlign: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 13 }}>{ptsL ?? 0}pt - {ptsV ?? 0}pt</div>
        <div style={{ fontSize: 10, color: "#9ca3af" }}>{gfL ?? 0}GF - {gfV ?? 0}GF</div>
        {penCats.map((r, i) => (
          <div key={i} style={{ fontSize: 9, color: "#6b7280" }}>Pen {r.penalesLocal}-{r.penalesVisitante}{r.nombre ? ` en ${r.nombre}` : ""}</div>
        ))}
      </div>
    );
  } else if (jugado) {
    const gL  = pierna === "ida" ? partido.golesLocal       : partido.golesLocalVuelta;
    const gV  = pierna === "ida" ? partido.golesVisitante   : partido.golesVisitanteVuelta;
    const pen = pierna === "ida" ? partido.tienePenales     : partido.tienePenalesVuelta;
    const pL  = pierna === "ida" ? partido.penalesLocal     : partido.penalesLocalVuelta;
    const pV  = pierna === "ida" ? partido.penalesVisitante : partido.penalesVisitanteVuelta;
    resultNode = (
      <div style={{ minWidth: 64, textAlign: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>{gL} - {gV}</div>
        {pen && <div style={{ fontSize: 10, color: "#9ca3af" }}>({pL}-{pV} pen)</div>}
      </div>
    );
  } else {
    resultNode = <div style={{ minWidth: 64, textAlign: "center", fontSize: 12, color: "#9ca3af" }}>vs</div>;
  }

  return (
    <div onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 8, background: "#fff", borderRadius: sinBorde ? 0 : 8, padding: "8px 10px", border: sinBorde ? "none" : "1px solid #f0fdf4", cursor: "pointer" }}>
      <LogoClub club={clubLocal || { nombre: nomLocal }} size={28} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nomLocal}</div>
        {partido.idaVuelta && <div style={{ fontSize: 10, color: "#9ca3af" }}>{pierna === "ida" ? "Ida" : "Vuelta"}</div>}
      </div>
      {resultNode}
      <div style={{ flex: 1, minWidth: 0, textAlign: "right" }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nomVis}</div>
      </div>
      <LogoClub club={clubVisitante || { nombre: nomVis }} size={28} />
      <span style={{ fontSize: 12, color: "#9ca3af", flexShrink: 0 }}>›</span>
    </div>
  );
}

function ResultadoClubesModal({ partido, pierna, clubes, categorias, puntosPorVictoria, onGuardar, onDesmarcar, onCerrar }) {
  const clubL    = clubes.find(c => c.docId === partido.localId);
  const clubV    = clubes.find(c => c.docId === partido.visitanteId);
  const esVuelta = pierna === "vuelta";
  const clubA    = esVuelta ? clubV : clubL;
  const clubB    = esVuelta ? clubL : clubV;
  const nomA     = clubA?.nombre || (esVuelta ? partido.visitanteNombre : partido.localNombre);
  const nomB     = clubB?.nombre || (esVuelta ? partido.localNombre     : partido.visitanteNombre);

  const existing = esVuelta ? partido.catResultadosVuelta : partido.catResultados;
  const jugadoInicial = esVuelta ? !!partido.jugadoVuelta : !!partido.jugado;
  const [jugado, setJugado]     = useState(jugadoInicial);
  const [resCats, setResCats] = useState(() => {
    const init = {};
    categorias.forEach(cat => {
      const ex = existing?.[cat.docId];
      init[cat.docId] = {
        gL: ex?.golesLocal    != null ? String(ex.golesLocal)    : "",
        gV: ex?.golesVisitante != null ? String(ex.golesVisitante) : "",
        tienePenales: ex?.tienePenales || false,
        penL: ex?.penalesLocal    != null ? String(ex.penalesLocal)    : "",
        penV: ex?.penalesVisitante != null ? String(ex.penalesVisitante) : "",
      };
    });
    return init;
  });
  const [guardando, setGuardando] = useState(false);

  function setField(catId, field, value) {
    setResCats(prev => ({ ...prev, [catId]: { ...prev[catId], [field]: value } }));
  }

  async function toggleJugado() {
    if (guardando) return;
    setGuardando(true);
    if (!jugado) {
      const catResultados = {};
      for (const cat of categorias) {
        const r = resCats[cat.docId];
        if (r.gL === "" || r.gV === "") continue;
        catResultados[cat.docId] = {
          nombre: cat.nombre,
          golesLocal: Number(r.gL), golesVisitante: Number(r.gV),
          tienePenales: r.tienePenales,
          penalesLocal:      r.tienePenales && r.penL !== "" ? Number(r.penL) : null,
          penalesVisitante:  r.tienePenales && r.penV !== "" ? Number(r.penV) : null,
        };
      }
      if (Object.keys(catResultados).length > 0) {
        await onGuardar(catResultados); // cierra el modal vía sincPartidos
      } else {
        setGuardando(false);
      }
    } else {
      await onDesmarcar(); // cierra el modal vía sincPartidos
    }
  }

  return (
    <Modal titulo={partido.idaVuelta ? `Resultado – ${pierna === "ida" ? "Ida" : "Vuelta"}` : "Resultado"} onClose={onCerrar}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {/* Clubs header */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 8, borderBottom: "1px solid #f0fdf4" }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
            <LogoClub club={clubA || { nombre: nomA }} size={36} />
            <div style={{ fontSize: 12, fontWeight: 700, color: "#1a3a2a", textAlign: "center", maxWidth: 100, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nomA}</div>
          </div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#9ca3af" }}>vs</div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
            <LogoClub club={clubB || { nombre: nomB }} size={36} />
            <div style={{ fontSize: 12, fontWeight: 700, color: "#1a3a2a", textAlign: "center", maxWidth: 100, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nomB}</div>
          </div>
        </div>

        {/* Fila por categoría */}
        {categorias.map(cat => {
          const r = resCats[cat.docId];
          return (
            <div key={cat.docId} style={{ borderTop: "1px solid #f0fdf4", paddingTop: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#16a34a", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>{cat.nombre}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <InputAdmin type="number" min="0" value={r.gL}
                  onChange={e => setField(cat.docId, "gL", e.target.value)}
                  style={{ width: 60, textAlign: "center", fontSize: 22, fontWeight: 700, padding: "4px 0" }} />
                <span style={{ fontSize: 18, color: "#9ca3af", fontWeight: 700 }}>-</span>
                <InputAdmin type="number" min="0" value={r.gV}
                  onChange={e => setField(cat.docId, "gV", e.target.value)}
                  style={{ width: 60, textAlign: "center", fontSize: 22, fontWeight: 700, padding: "4px 0" }} />
                <div style={{ display: "flex", alignItems: "center", gap: 4, marginLeft: 4 }}>
                  <Switch value={r.tienePenales} onChange={() => setField(cat.docId, "tienePenales", !r.tienePenales)} />
                  <span style={{ fontSize: 11, color: "#9ca3af" }}>Pen</span>
                  {r.tienePenales && (
                    <>
                      <InputAdmin type="number" min="0" value={r.penL}
                        onChange={e => setField(cat.docId, "penL", e.target.value)}
                        style={{ width: 60, textAlign: "center", fontSize: 20, fontWeight: 700, padding: "4px 0" }} />
                      <span style={{ fontSize: 16, color: "#9ca3af", fontWeight: 700 }}>-</span>
                      <InputAdmin type="number" min="0" value={r.penV}
                        onChange={e => setField(cat.docId, "penV", e.target.value)}
                        style={{ width: 60, textAlign: "center", fontSize: 20, fontWeight: 700, padding: "4px 0" }} />
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: "#f9fafb", borderRadius: 8, marginTop: 4 }}>
          <Switch value={jugado} onChange={toggleJugado} />
          <span style={{ fontSize: 14, fontWeight: 600, color: guardando ? "#9ca3af" : "#374151" }}>
            {guardando ? "Guardando..." : "Jugado"}
          </span>
        </div>
      </div>
    </Modal>
  );
}

function ResultadoPlayOffModal({ partido, pierna, clubes, onGuardar, onDesmarcar, onCerrar }) {
  const jugadoInicial = pierna === "ida" ? !!partido.jugado          : !!partido.jugadoVuelta;
  const gLInicial     = pierna === "ida" ? partido.golesLocal         : partido.golesLocalVuelta;
  const gVInicial     = pierna === "ida" ? partido.golesVisitante     : partido.golesVisitanteVuelta;
  const penInicial    = pierna === "ida" ? partido.tienePenales       : partido.tienePenalesVuelta;
  const penLIn        = pierna === "ida" ? partido.penalesLocal        : partido.penalesLocalVuelta;
  const penVIn        = pierna === "ida" ? partido.penalesVisitante   : partido.penalesVisitanteVuelta;

  const [jugado,       setJugado]       = useState(jugadoInicial);
  const [gLocal,       setGLocal]       = useState(jugadoInicial ? String(gLInicial ?? "") : "");
  const [gVis,         setGVis]         = useState(jugadoInicial ? String(gVInicial ?? "") : "");
  const [tienePenales, setTienePenales] = useState(jugadoInicial ? (penInicial || false) : false);
  const [penL,         setPenL]         = useState(jugadoInicial && penInicial ? String(penLIn ?? "") : "");
  const [penV,         setPenV]         = useState(jugadoInicial && penInicial ? String(penVIn ?? "") : "");
  const [guardando,    setGuardando]    = useState(false);

  const clubL    = clubes.find(c => c.docId === partido.localId);
  const clubV    = clubes.find(c => c.docId === partido.visitanteId);
  const esVuelta = pierna === "vuelta";
  const clubA    = esVuelta ? clubV : clubL;
  const clubB    = esVuelta ? clubL : clubV;
  const nomA     = clubA?.nombre || (esVuelta ? partido.visitanteNombre : partido.localNombre);
  const nomB     = clubB?.nombre || (esVuelta ? partido.localNombre     : partido.visitanteNombre);

  async function toggleJugado() {
    if (guardando) return;
    if (!jugado) {
      if (gLocal === "" || gVis === "") return;
      if (tienePenales && (penL === "" || penV === "")) return;
      setGuardando(true);
      await onGuardar(
        Number(gLocal), Number(gVis),
        tienePenales,
        tienePenales ? Number(penL) : null,
        tienePenales ? Number(penV) : null,
      ); // cierra el modal vía sincPartidos
    } else {
      setGuardando(true);
      await onDesmarcar(); // cierra el modal vía sincPartidos
    }
  }

  return (
    <Modal titulo={partido.idaVuelta ? `Resultado – ${pierna === "ida" ? "Ida" : "Vuelta"}` : "Resultado"} onClose={onCerrar}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ textAlign: "center", flex: 1 }}>
            <LogoClub club={clubA || { nombre: nomA }} size={40} />
            <div style={{ fontSize: 12, fontWeight: 600, marginTop: 5, color: "#1a3a2a" }}>{nomA}</div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <InputAdmin type="number" min="0" value={gLocal} onChange={e => setGLocal(e.target.value)}
              style={{ width: 54, textAlign: "center", fontSize: 20, fontWeight: 700 }} />
            <span style={{ fontWeight: 700, color: "#9ca3af" }}>-</span>
            <InputAdmin type="number" min="0" value={gVis} onChange={e => setGVis(e.target.value)}
              style={{ width: 54, textAlign: "center", fontSize: 20, fontWeight: 700 }} />
          </div>
          <div style={{ textAlign: "center", flex: 1 }}>
            <LogoClub club={clubB || { nombre: nomB }} size={40} />
            <div style={{ fontSize: 12, fontWeight: 600, marginTop: 5, color: "#1a3a2a" }}>{nomB}</div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "#f9fafb", borderRadius: 8 }}>
          <Switch value={tienePenales} onChange={() => { setTienePenales(v => !v); setPenL(""); setPenV(""); }} />
          <span style={{ fontSize: 13, color: "#374151" }}>Definición por penales</span>
        </div>
        {tienePenales && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "center" }}>
            <span style={{ fontSize: 12, color: "#6b7280" }}>Penales:</span>
            <InputAdmin type="number" min="0" value={penL} onChange={e => setPenL(e.target.value)}
              style={{ width: 46, textAlign: "center", fontSize: 16, fontWeight: 700 }} />
            <span style={{ fontWeight: 700, color: "#9ca3af" }}>-</span>
            <InputAdmin type="number" min="0" value={penV} onChange={e => setPenV(e.target.value)}
              style={{ width: 46, textAlign: "center", fontSize: 16, fontWeight: 700 }} />
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: "#f9fafb", borderRadius: 8 }}>
          <Switch value={jugado} onChange={toggleJugado} />
          <span style={{ fontSize: 14, fontWeight: 600, color: guardando ? "#9ca3af" : "#374151" }}>
            {guardando ? "Guardando..." : "Jugado"}
          </span>
        </div>
      </div>
    </Modal>
  );
}

// ══════════════════════════════════════════════════════════════════════════════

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

// ══════════════════════════════════════════════════════════════════════════════
// EXPORTAR A EXCEL
// ══════════════════════════════════════════════════════════════════════════════
function ExportarSection({ zonaRef, zona, tipo, categorias, clubes, grupos, tablaConf, tablaAcumConf, compRef, pV, pE }) {
  const [exportandoTablas, setExportandoTablas] = useState(false);
  const [exportandoFecha,  setExportandoFecha]  = useState(false);
  const [jornada,          setJornada]          = useState("1");
  const [error,            setError]            = useState("");

  const ocupado = exportandoTablas || exportandoFecha;

  async function handleTablas() {
    setError("");
    setExportandoTablas(true);
    try {
      await exportarTablasExcel({ zonaRef, zona, tipo, categorias, clubes, grupos, tablaConf, tablaAcumConf, compRef, pV, pE });
    } catch (e) {
      setError("Error al exportar tablas: " + e.message);
    } finally {
      setExportandoTablas(false);
    }
  }

  async function handleFecha() {
    const num = parseInt(jornada, 10);
    if (!num || num < 1) { setError("Ingresá un número de fecha válido"); return; }
    setError("");
    setExportandoFecha(true);
    try {
      await exportarFechaExcel({ zonaRef, zona, categorias, clubes, jornada: num });
    } catch (e) {
      setError("Error al exportar fecha: " + e.message);
    } finally {
      setExportandoFecha(false);
    }
  }

  return (
    <Card>
      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <SeccionLabel>Exportar a Excel</SeccionLabel>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <BtnPrimary onClick={handleTablas} disabled={ocupado}>
            {exportandoTablas ? "Exportando…" : "Exportar tablas a Excel"}
          </BtnPrimary>
          <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: "#374151" }}>Fecha Nº</label>
              <input
                type="number" min="1" value={jornada}
                onChange={e => setJornada(e.target.value)}
                disabled={ocupado}
                style={{ border: "1px solid #d1fae5", borderRadius: 10, padding: "10px 12px", fontSize: 14,
                  color: "#111827", outline: "none", background: "#f0fdf4", width: 72 }}
              />
            </div>
            <BtnPrimary onClick={handleFecha} disabled={ocupado}>
              {exportandoFecha ? "Exportando…" : "Exportar fecha"}
            </BtnPrimary>
          </div>
        </div>
        {error && <p style={{ color: "#dc2626", fontSize: 12, margin: 0 }}>{error}</p>}
      </div>
    </Card>
  );
}
