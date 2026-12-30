import { useState, useEffect, useMemo } from "react";
import { collection, getDocs, getDoc, addDoc, deleteDoc, doc, updateDoc, setDoc, query, where, limit } from "firebase/firestore";
import { db } from "../../firebase";
import { HeaderAdmin, Card, Modal, ConfirmModal, Switch, BtnPrimary, Campo, InputAdmin, SelectAdmin, SeccionLabel, EmptyState, Spinner } from "../AdminUI";
import MenuPanel from "../MenuPanel";
import FixtureAdmin    from "./FixtureAdmin";
import { usePuede, usePuedeAca, usePermisos, LigaActualContext, CompetenciaActualContext } from "../permisos";
import FixtureCopaClub from "./FixtureCopaClub";
import BracketAdmin   from "./BracketAdmin";
import ReconstruirResumen from "../ReconstruirResumen";
import { calcularTabla, criteriosDeZona, CRITERIOS, coloresDeZona, colorDeFila, leyendaColores, TONOS } from "../../utils/tablaPosiciones";
import { ReglasZonaContext, REGLAS_WO_POR_DEFECTO, reglasGuardadas } from "../reglasZona";
import { borrarFixture, errorBorrado } from "../borrarFixture";
import { exportarTablasExcel, exportarFechaExcel } from "../utils/exportarExcel";
import { TabSanciones } from "./SancionesZona";
import { CLASES, VISIBLES_POR_DEFECTO } from "../sanciones";
import { TabPlayOff } from "./PlayOffZona";
import { ElegirZonasLiga } from "./ZonasLiga";
import { useAncho, ElegirTabla, TablaPosicionesTablas, ListaDescuentos, DetalleClubModal, descuentosWO } from "./TablasZona";
import FlyerTablasModal from "./FlyerTablasModal";
import { TabGoleadoresZona } from "./GoleadoresZona";
import { Ic } from "../../Icono";

// Pestañas del sitio que se pueden ocultar, y en qué tipos de zona existen
const PESTANAS_OPCIONALES = [
  { id: "Fair Play",   icono: "manos", tipos: ["liga"] },
  { id: "Goleadores",  icono: "pelota", tipos: ["liga", "copa", "copa_club", "elim_club"] },
  { id: "Vallas",      icono: "valla", tipos: ["liga"] },
  { id: "Sancionados", icono: "tarjeta", tipos: ["liga", "copa", "elim", "copa_club"] },
];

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
    usaTarjetaAzul:             zona.usaTarjetaAzul             ?? false,
    usaAcumAmarillas:           zona.usaAcumAmarillas           ?? REGLAS_WO_POR_DEFECTO.usaAcumAmarillas,
    amarillasCada:              zona.amarillasCada              ?? REGLAS_WO_POR_DEFECTO.amarillasCada,
    amarillasFechas:            zona.amarillasFechas            ?? REGLAS_WO_POR_DEFECTO.amarillasFechas,
    amarillasPlayoffDeCero:     zona.amarillasPlayoffDeCero     ?? false,
    amarillasZonas:             zona.amarillasZonas             || [],
    golesZonas:                 zona.golesZonas                 || [],
    pestanasOcultas:            zona.pestanasOcultas            || [],
    sancionesVisibles:          zona.sancionesVisibles          || VISIBLES_POR_DEFECTO,
  });
  const [guardandoConfig, setGuardandoConfig] = useState(false);

  // ── Clubes ────────────────────────────────────────────────────────────────
  const [clubes,         setClubes]         = useState([]);
  const [cargandoClubes, setCargandoClubes] = useState(false);

  // ── Participantes ─────────────────────────────────────────────────────────
  const [participantesIds,       setParticipantesIds]       = useState(zona.clubesParticipantes     || []);
  const [catParticipantes,       setCatParticipantes]       = useState(zona.categoriasParticipantes  || []);
  const [flyerTablas,            setFlyerTablas]            = useState(false);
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
  const [woGuardado, setWoGuardado] = useState(() => reglasGuardadas(config));
  const firmaActual = firmaReglas();
  useEffect(() => { if (firmaGuardada === null) setFirmaGuardada(firmaActual); }, [firmaGuardada, firmaActual]);
  const hayCambios = firmaGuardada !== null && firmaActual !== firmaGuardada;
  // Lo mismo para Participantes (clubes, categorías, tablas visibles y grupos)
  const firmaPart = JSON.stringify({ p: participantesIds, c: catParticipantes, v: catVisibilidad, g: grupos });
  const [firmaPartGuardada, setFirmaPartGuardada] = useState(firmaPart);
  const hayCambiosPart = firmaPart !== firmaPartGuardada;
  useEffect(() => {
    if (!hayCambios && !hayCambiosPart) return;
    const avisar = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [hayCambios, hayCambiosPart]);
  function volver() {
    const donde = [hayCambios && "Reglas", hayCambiosPart && "Participantes"].filter(Boolean).join(" y ");
    if (donde && !window.confirm(`Tenés cambios sin guardar en ${donde}. ¿Salir igual y perderlos?`)) return;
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
      setWoGuardado(reglasGuardadas(reglas));
    } catch (e) {
      window.alert("No se pudo guardar: " + e.message);
    }
    setGuardandoConfig(false);
  }

  async function resetearFixture() {
    // Borra todos los partidos (desde el servidor, queda en el Registro) y despublica el fixture
    await borrarFixture(zonaRef);
    setZonaPublicada(false);
    setGruposFixtureConf({});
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
    try {
      await updateDoc(zonaRef, updates);
      setFirmaPartGuardada(firmaPart);
    } catch (e) {
      window.alert("No se pudo guardar: " + e.message);
    }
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
    .map(c => ({ ...c, visible: catVisibilidad[c.docId] ?? c.visible }));

  const tieneBracket = config.tipo === "copa" || config.tipo === "copa_cat" || config.tipo === "elim_equipos";
  const tieneFixture = config.tipo === "liga" || config.tipo === "copa_club" || config.tipo === "copa";
  const tieneTablas  = config.tipo === "liga" || config.tipo === "copa_club" || config.tipo === "copa";
  const tieneGoleadores = PESTANAS_OPCIONALES.find(x => x.id === "Goleadores").tipos.includes(config.tipo);
  const tienePlayoff = config.tipo === "copa_club" || config.tipo === "elim_club";

  // Cada pestaña se ve con alguno de estos permisos (Tablas, con cualquiera: es para mirar)
  const p = id => puede(liga.docId, id);
  const cargaPartidos = p("armado") || p("resultados") || p("goleadores") || p("tarjetas");
  const TABS = [
    ...(p("armado") ? [{ id: "config", label: "Reglas", icono: "reglas" }] : []),
    ...(config.tipoParticipantes === "clubes" && p("armado") ? [{ id: "participantes", label: "Participantes", corto: "Clubes", icono: "personas" }] : []),
    ...(tieneFixture && cargaPartidos ? [{ id: "fixture", label: "Fixture", icono: "fixture" }] : []),
    ...(tieneTablas  ? [{ id: "tablas", label: "Tablas", icono: "tabla" }] : []),
    ...(tieneGoleadores ? [{ id: "goleadores", label: "Goleadores", corto: "Goles", icono: "pelota" }] : []),
    ...(tieneBracket && (p("armado") || p("resultados")) ? [{ id: "bracket", label: "Llaves", icono: "llaves" }] : []),
    ...(tienePlayoff && (p("armado") || p("resultados")) ? [{ id: "playoff", label: "Play Off", icono: "llaves" }] : []),
    ...(p("tarjetas") ? [{ id: "sanciones", label: "Sanciones", icono: "tarjeta" }] : []),
  ];
  const tabVisible = TABS.some(t => t.id === tab) ? tab : TABS[0]?.id;
  const anchoCompleto = tabVisible === "config" || tabVisible === "participantes" || tabVisible === "tablas" || tabVisible === "goleadores" || tabVisible === "sanciones" || tabVisible === "playoff" || (tabVisible === "fixture" && zonaPublicada);

  return (
    <ReglasZonaContext.Provider value={woGuardado}>
    <div style={{ minHeight: "100vh", background: "#f0fdf4", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <HeaderAdmin
        titulo={zona.nombre}
        subtitulo={competencia.nombre + " · " + String(temporada.anio) + " · " + liga.nombre}
        onBack={volver}
      />

      <MenuPanel tabs={TABS} activo={tabVisible} onElegir={setTab}>

      {/* En Reglas y Participantes se usa todo el ancho en la compu; el resto de las pestañas, por ahora, angostas */}
      <div className={anchoCompleto ? (tabVisible === "tablas" || tabVisible === "goleadores" || tabVisible === "sanciones" || tabVisible === "playoff" ? "admin-ancho medio" : "admin-ancho") : undefined}
        style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, ...(anchoCompleto ? {} : { maxWidth: 600, margin: "0 auto" }) }}>
        {/* Las pestañas eligen la primera categoría al abrirse: esperan a que estén cargadas */}
        {cargandoCats || cargandoClubes ? <Spinner /> : <>
        {tabVisible === "config" && (
          <TabConfig
            config={config} setConfig={setConfig}
            tablaConf={tablaConf} setTablaConf={setTablaConf}
            tablaAcumConf={tablaAcumConf} setTablaAcumConf={setTablaAcumConf}
            zonas={todasZonas} zonaId={zona.docId} zonaRuta={zonaRef.path}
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
            hayCambios={hayCambiosPart}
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
            hayCambios={hayCambiosPart}
          />
        )}
        {tabVisible === "fixture" && config.tipo === "copa_club" && (
          <FixtureCopaClub
            zonaRef={zonaRef} zona={zona} ligaId={liga.docId}
            grupos={grupos} clubes={clubes} categorias={categoriasZona}
            gruposFixtureConf={gruposFixtureConf} setGruposFixtureConf={setGruposFixtureConf}
            publicado={zonaPublicada}
            onPublicado={() => setZonaPublicada(true)}
            onEditarFixture={() => { setZonaPublicada(false); setGruposFixtureConf({}); }}
          />
        )}
        {tabVisible === "fixture" && config.tipo !== "copa_club" && tieneFixture && (
          <FixtureAdmin
            zonaRef={zonaRef} zona={zona} ligaId={liga.docId}
            clubes={clubesZona} categorias={categoriasZona}
            publicado={zonaPublicada}
            onPublicado={() => setZonaPublicada(true)}
            onEditarFixture={() => { setZonaPublicada(false); setGruposFixtureConf({}); }}
          />
        )}
        {tabVisible === "goleadores" && (
          <TabGoleadoresZona zonaRef={zonaRef} ligaId={liga.docId} zona={{ ...zona, ...config }} clubes={config.tipo === "elim_club" ? clubes : clubesZona} categorias={categoriasZona} />
        )}
        {tabVisible === "tablas" && tieneTablas && (
          <>
            {categoriasZona.length > 0 && clubesZona.length > 0 && (
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: -4 }}>
                <button onClick={() => setFlyerTablas(true)} title="Armar una imagen de las posiciones o del Fair Play"
                  style={{ background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12, color: "#374151", fontWeight: 600 }}><Ic n="imagen" /> Flyer</button>
              </div>
            )}
            {flyerTablas && (
              <FlyerTablasModal zonaRef={zonaRef} ligaId={liga.docId} zona={{ ...zona, ...config }} grupos={grupos} clubes={clubesZona} categorias={categoriasZona}
                tablaConf={tablaConf} onClose={() => setFlyerTablas(false)} />
            )}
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
          <TabPlayOff zonaRef={zonaRef} tipoZona={config.tipo} grupos={grupos} clubes={clubesZona} categorias={categoriasZona}
            tipoInicial={zona.tipoPlayoff || "club"} reglas={config} tablaConf={tablaConf} />
        )}
        {tabVisible === "sanciones" && (
          <TabSanciones
            zonaRef={zonaRef}
            ligaId={liga.docId}
            tipoPlayoff={tienePlayoff ? (zona.tipoPlayoff || "club") : null}
            clubes={clubesZona}
            categorias={categoriasZona}
          />
        )}
        </>}
      </div>
      </MenuPanel>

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

function TabConfig({ config, setConfig, tablaConf, setTablaConf, tablaAcumConf, setTablaAcumConf, zonas, zonaId, zonaRuta, categorias, guardar, guardando, moverCriterio, publicado, hayCambios }) {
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
                  <Ic n="candado" /> Fixture publicado: el tipo de zona no se puede cambiar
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

          <SeccionLabel>Pestañas del sitio</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 11, color: "#9ca3af", lineHeight: 1.4 }}>
                Las que apagues no se ven en el sitio. No se borra nada: los datos se siguen cargando y el panel sigue controlando las sanciones.
              </div>
              {PESTANAS_OPCIONALES.filter(p => p.tipos.includes(config.tipo)).map(p => {
                const visible = !config.pestanasOcultas.includes(p.id);
                return (
                  <div key={p.id} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <Switch value={visible} onChange={v => setConfig(c => ({ ...c,
                      pestanasOcultas: v ? c.pestanasOcultas.filter(x => x !== p.id) : [...c.pestanasOcultas, p.id] }))} />
                    <span style={{ flex: 1, fontSize: 13, color: visible ? "#111827" : "#9ca3af" }}><Ic n={p.icono} /> {p.id}</span>
                    {!visible && <span style={{ fontSize: 11, color: "#9ca3af" }}>Oculta</span>}
                  </div>
                  {p.id === "Sancionados" && visible && (
                    <div style={{ marginLeft: 20, paddingLeft: 14, borderLeft: "2px solid #dcfce7", display: "flex", flexDirection: "column", gap: 9 }}>
                      <div style={{ fontSize: 11, color: "#9ca3af", lineHeight: 1.4 }}>Qué sanciones se muestran en el sitio. En el panel las ves siempre todas.</div>
                      {Object.entries(CLASES).map(([id, k]) => {
                        const si = config.sancionesVisibles.includes(id);
                        return (
                          <div key={id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            <Switch value={si} onChange={v => setConfig(c => ({ ...c,
                              sancionesVisibles: Object.keys(CLASES).filter(x => x === id ? v : c.sancionesVisibles.includes(x)) }))} />
                            <span style={{ flex: 1, fontSize: 13, color: si ? "#111827" : "#9ca3af" }}><Ic n={k.icono} /> {k.plural}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  </div>
                );
              })}
            </div>
          </Card>

          <SeccionLabel>Tarjeta azul</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
              <Switch value={config.usaTarjetaAzul} onChange={v => setConfig(c => ({ ...c, usaTarjetaAzul: v }))} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, color: config.usaTarjetaAzul ? "#111827" : "#9ca3af" }}><Ic n="azul" /> Se usa tarjeta azul</div>
                <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 2, lineHeight: 1.4 }}>
                  Expulsa al jugador de ese partido, sin fecha de suspensión. En el Fair Play vale 2 puntos (amarilla 1, roja 3).
                </div>
              </div>
            </div>
          </Card>

          <SeccionLabel>Acumulación de amarillas</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Switch value={config.usaAcumAmarillas} onChange={v => setConfig(c => ({ ...c, usaAcumAmarillas: v }))} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, color: config.usaAcumAmarillas ? "#111827" : "#9ca3af" }}><Ic n="amarilla" /> Las amarillas acumuladas suspenden</div>
                  <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 2, lineHeight: 1.4 }}>
                    Cuando un jugador llega al número de amarillas en su categoría, aparece en Sanciones como pendiente de sanción. Después de sancionarlo, la cuenta vuelve a empezar.
                  </div>
                </div>
              </div>
              {config.usaAcumAmarillas && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Campo label="Cada cuántas amarillas">
                    <InputAdmin type="number" min="1" value={config.amarillasCada} onChange={e => setConfig(c => ({ ...c, amarillasCada: Math.max(1, parseInt(e.target.value) || 1) }))} />
                  </Campo>
                  <Campo label="Fechas de suspensión">
                    <InputAdmin type="number" min="1" value={config.amarillasFechas} onChange={e => setConfig(c => ({ ...c, amarillasFechas: Math.max(1, parseInt(e.target.value) || 1) }))} />
                  </Campo>
                </div>
              )}
              {config.usaAcumAmarillas && ["copa_club", "elim_club"].includes(config.tipo) && (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Switch value={config.amarillasPlayoffDeCero} onChange={v => setConfig(c => ({ ...c, amarillasPlayoffDeCero: v }))} />
                  <div style={{ flex: 1, fontSize: 13, color: "#374151" }}>
                    Las amarillas del play off arrancan de cero
                    <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 2 }}>Si está apagado, las del play off se suman a las de antes.</div>
                  </div>
                </div>
              )}
              {config.usaAcumAmarillas && (
                <div style={{ borderTop: "1px solid #f0fdf4", paddingTop: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>Sumar las amarillas de otros torneos</div>
                  <div style={{ fontSize: 11, color: "#9ca3af", margin: "2px 0 8px", lineHeight: 1.4 }}>
                    Por ejemplo, en el Clausura elegí la zona del Apertura. El jugador se reconoce por su DNI y la categoría por su nombre. Si a un sancionado le quedaron fechas sin cumplir allá, aparece en Sanciones para pasarlas a este torneo.
                  </div>
                  <ElegirZonasLiga valor={config.amarillasZonas} zonaRuta={zonaRuta} titulo="Sumar las amarillas de"
                    onChange={v => setConfig(c => ({ ...c, amarillasZonas: v }))} />
                </div>
              )}
            </div>
          </Card>

          <SeccionLabel>Goleadores</SeccionLabel>
          <Card>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>Sumar los goles de otros torneos</div>
              <div style={{ fontSize: 11, color: "#9ca3af", lineHeight: 1.4 }}>
                La tabla de goleadores de esta zona suma también los goles de las zonas que elijas (el jugador se reconoce por su DNI). Los goles del play off de esta zona se suman siempre.
              </div>
              <ElegirZonasLiga valor={config.golesZonas} zonaRuta={zonaRuta} titulo="Sumar los goles de"
                onChange={v => setConfig(c => ({ ...c, golesZonas: v }))} />
            </div>
          </Card>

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
// ── Listas con tildes ─────────────────────────────────────────────────────────
// Las listas guardadas siguen la regla de siempre: vacía = participan todos.
// Por eso no se puede destildar el último: siempre queda al menos uno.
function alternar(lista, todosIds, id) {
  const base = lista.length ? lista : todosIds;
  const siguiente = base.includes(id) ? base.filter(x => x !== id) : [...base, id];
  if (siguiente.length === 0) return null;                       // no se permite quedar sin ninguno
  if (siguiente.length === todosIds.length) return [];           // todos = lista vacía
  return todosIds.filter(x => siguiente.includes(x));            // en el orden de la competencia
}

function Tilde({ marcado, onClick, bloqueado }) {
  return (
    <button type="button" onClick={onClick} disabled={bloqueado} aria-pressed={marcado}
      style={{ width: 22, height: 22, borderRadius: 6, flexShrink: 0, cursor: bloqueado ? "default" : "pointer", padding: 0,
        border: marcado ? "none" : "1.5px solid #cbd5e1", background: marcado ? "#16a34a" : "#fff", color: "#fff", fontSize: 14, fontWeight: 800, lineHeight: "22px" }}>
      {marcado ? "✓" : ""}
    </button>
  );
}

function EncabezadoLista({ titulo, marcados, total, onTodos, bloqueado }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ flex: 1 }}><SeccionLabel>{titulo}</SeccionLabel></div>
      <span style={{ fontSize: 11, color: "#6b7280" }}>{marcados} de {total}</span>
      {!bloqueado && marcados < total && (
        <button type="button" onClick={onTodos}
          style={{ background: "none", border: "1px solid #bbf7d0", borderRadius: 6, color: "#15803d", cursor: "pointer", fontSize: 11, fontWeight: 700, padding: "3px 8px" }}>
          Marcar todos
        </button>
      )}
    </div>
  );
}

function AvisoUltimo({ mostrar }) {
  if (!mostrar) return null;
  return <div style={{ fontSize: 11, color: "#b45309", padding: "0 4px" }}>Tiene que quedar al menos uno marcado.</div>;
}

// Clubes de una zona tipo liga (o copa de equipos)
function ListaClubes({ clubes, participantesIds, setParticipantesIds, bloqueado }) {
  const [aviso, setAviso] = useState(false);
  const todos = clubes.map(c => c.docId);
  const marcado = id => !participantesIds.length || participantesIds.includes(id);
  const n = participantesIds.length || clubes.length;
  if (clubes.length === 0) return <EmptyState icono="escudo" titulo="Sin clubes" descripcion="Agregá clubes en la competencia primero" />;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <EncabezadoLista titulo="Clubes" marcados={n} total={clubes.length} bloqueado={bloqueado}
        onTodos={() => { setParticipantesIds([]); setAviso(false); }} />
      <Card>
        {clubes.map((club, i) => {
          const m = marcado(club.docId);
          if (bloqueado && !m) return null;
          return (
            <div key={club.docId} onClick={bloqueado ? undefined : () => { const r = alternar(participantesIds, todos, club.docId); setAviso(r === null); if (r) setParticipantesIds(r); }}
              style={{ padding: "8px 14px", display: "flex", alignItems: "center", gap: 10, borderTop: i ? "1px solid #f0fdf4" : "none", cursor: bloqueado ? "default" : "pointer", opacity: m ? 1 : 0.55 }}>
              {!bloqueado && <Tilde marcado={m} />}
              <LogoClub club={club} size={28} />
              <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: "#111827" }}>{club.nombre}</span>
            </div>
          );
        })}
      </Card>
      <AvisoUltimo mostrar={aviso} />
    </div>
  );
}

// Categorías de la zona, con "Tabla visible / oculta" en las que participan.
// soloVisibilidad: con el fixture publicado ya no se agregan ni quitan categorías.
function ListaCategorias({ categorias, catParticipantes, setCatParticipantes, catVisibilidad, setCatVisibilidad, soloVisibilidad }) {
  const [aviso, setAviso] = useState(false);
  const todas = categorias.map(c => c.docId);
  const marcada = id => !catParticipantes.length || catParticipantes.includes(id);
  const n = catParticipantes.length || categorias.length;
  if (categorias.length === 0) return <EmptyState icono="planilla" titulo="Sin categorías" descripcion="Agregá categorías en la competencia primero" />;
  function tocar(id) {
    const r = alternar(catParticipantes, todas, id);
    setAviso(r === null);
    if (!r) return;
    setCatParticipantes(r);
    if (r.length && !r.includes(id)) setCatVisibilidad(prev => { const x = { ...prev }; delete x[id]; return x; });
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <EncabezadoLista titulo="Categorías" marcados={n} total={categorias.length} bloqueado={soloVisibilidad}
        onTodos={() => { setCatParticipantes([]); setAviso(false); }} />
      <Card>
        {categorias.map((cat, i) => {
          const m = marcada(cat.docId);
          if (soloVisibilidad && !m) return null;
          const visible = catVisibilidad[cat.docId] ?? (cat.visible ?? true);
          return (
            <div key={cat.docId} style={{ padding: "8px 14px", display: "flex", alignItems: "center", gap: 10, borderTop: i ? "1px solid #f0fdf4" : "none", opacity: m ? 1 : 0.55 }}>
              {!soloVisibilidad && <Tilde marcado={m} onClick={() => tocar(cat.docId)} />}
              <span onClick={soloVisibilidad ? undefined : () => tocar(cat.docId)}
                style={{ flex: 1, fontSize: 13, fontWeight: 600, color: "#111827", cursor: soloVisibilidad ? "default" : "pointer" }}>{cat.nombre}</span>
              {m && (
                <>
                  <span style={{ fontSize: 11, color: visible ? "#166534" : "#6b7280" }}>{visible ? "Tabla visible" : "Tabla oculta"}</span>
                  <Switch value={visible} onChange={() => setCatVisibilidad(prev => ({ ...prev, [cat.docId]: !visible }))} />
                </>
              )}
            </div>
          );
        })}
      </Card>
      <AvisoUltimo mostrar={aviso} />
      <div style={{ fontSize: 11, color: "#9ca3af", padding: "0 4px", lineHeight: 1.4 }}>
        "Tabla oculta": en el sitio se ven el fixture y los resultados de la categoría, pero no su tabla.
      </div>
    </div>
  );
}

function BotonGuardarParticipantes({ hayCambios, guardando, onClick, texto, deshabilitado }) {
  return (
    <div style={{ position: "sticky", bottom: 0, zIndex: 5, paddingTop: 6, paddingBottom: 10, background: "linear-gradient(transparent, #f0fdf4 30%)" }}>
      {hayCambios && <div style={{ fontSize: 12, fontWeight: 600, color: "#92400e", textAlign: "center", marginBottom: 6 }}>Tenés cambios sin guardar</div>}
      <BtnPrimary onClick={onClick} disabled={guardando || deshabilitado || !hayCambios} fullWidth>
        {guardando ? "Guardando..." : hayCambios ? texto : "✓ Participantes guardados"}
      </BtnPrimary>
    </div>
  );
}

// ¿Hay algún resultado cargado? Una lectura por categoría (antes leía todos los partidos)
async function hayAlgunResultado(zonaRef, catIds) {
  for (const id of catIds) {
    const snap = await getDocs(query(collection(zonaRef, "categorias", id, "partidos"), where("jugado", "==", true), limit(1)));
    if (!snap.empty) return true;
  }
  return false;
}

function TabParticipantes({ clubes, categorias, cargando, participantesIds, setParticipantesIds, catParticipantes, setCatParticipantes, catVisibilidad, setCatVisibilidad, guardando, onGuardar, publicado, zonaRef, onResetFixture, hayCambios }) {
  const [hayResultados, setHayResultados] = useState(null);
  const [reseteando,    setReseteando]    = useState(false);

  useEffect(() => {
    if (!publicado || !zonaRef || cargando) return;
    const ids = catParticipantes.length ? catParticipantes : categorias.map(c => c.docId);
    hayAlgunResultado(zonaRef, ids).then(setHayResultados).catch(() => setHayResultados(true));
  }, [publicado, cargando]);

  async function guardarYResetear() {
    setReseteando(true);
    try {
      await onGuardar();
      await onResetFixture();
    } catch (e) {
      window.alert(errorBorrado(e));
    } finally {
      setReseteando(false);
    }
  }

  if (cargando) return <Spinner />;

  if (publicado && hayResultados === null) {
    return (
      <>
        <div style={{ background: "#fef3c7", border: "1.5px solid #fcd34d", borderRadius: 12, padding: "11px 16px", fontSize: 13, color: "#92400e", fontWeight: 600 }}>
          <Ic n="candado" /> Fixture publicado: revisando si hay resultados...
        </div>
        <Spinner />
      </>
    );
  }

  const nClubes = participantesIds.length || clubes.length;
  const nCats   = catParticipantes.length  || categorias.length;
  const conResultados = publicado && hayResultados === true;
  const sinResultados = publicado && hayResultados === false;

  return (
    <>
      {conResultados && (
        <div style={{ background: "#fef2f2", border: "1.5px solid #fecaca", borderRadius: 12, padding: "11px 16px", fontSize: 13, color: "#991b1b", fontWeight: 600 }}>
          <Ic n="candado" /> Ya hay resultados cargados: los clubes y las categorías no se pueden cambiar. Sí podés mostrar u ocultar las tablas.
        </div>
      )}
      {sinResultados && (
        <div style={{ background: "#fff7ed", border: "1.5px solid #fed7aa", borderRadius: 12, padding: "11px 16px", fontSize: 13, color: "#92400e", fontWeight: 600 }}>
          <Ic n="alerta" /> El fixture está publicado pero sin resultados. Si cambiás los clubes, al guardar se borra el fixture y lo tenés que volver a armar.
        </div>
      )}
      <div className="admin-columnas">
        <ListaClubes clubes={clubes} participantesIds={participantesIds} setParticipantesIds={setParticipantesIds} bloqueado={conResultados} />
        <ListaCategorias categorias={categorias} catParticipantes={catParticipantes} setCatParticipantes={setCatParticipantes}
          catVisibilidad={catVisibilidad} setCatVisibilidad={setCatVisibilidad} soloVisibilidad={publicado} />
      </div>
      <BotonGuardarParticipantes hayCambios={hayCambios} guardando={guardando || reseteando}
        onClick={sinResultados ? guardarYResetear : onGuardar}
        texto={sinResultados ? "Guardar y borrar el fixture" : conResultados ? "Guardar tablas visibles" : `Guardar · ${nClubes} club${nClubes !== 1 ? "es" : ""} · ${nCats} categoría${nCats !== 1 ? "s" : ""}`} />
    </>
  );
}

// ═════════════════════════════════════════════════════════════════════
// TAB PARTICIPANTES – COPA POR CLUB
// ═════════════════════════════════════════════════════════════════════
function TabParticipantesCopaClub({ clubes, categorias, cargando, grupos, setGrupos, catParticipantes, setCatParticipantes, catVisibilidad, setCatVisibilidad, guardando, onGuardar, publicado, hayCambios }) {
  if (cargando) return <Spinner />;

  const clubsEnGrupos = grupos.flatMap(g => g.clubes || []);
  const nCats = catParticipantes.length || categorias.length;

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
  function alternarClub(grupoId, clubId) {
    setGrupos(prev => prev.map(g => {
      if (g.id !== grupoId) return g;
      const ya = (g.clubes || []).includes(clubId);
      // se guardan en el orden de la lista de clubes
      const nuevos = ya ? g.clubes.filter(id => id !== clubId) : clubes.map(c => c.docId).filter(id => id === clubId || (g.clubes || []).includes(id));
      return { ...g, clubes: nuevos };
    }));
  }

  const sinGrupo = clubes.filter(c => !clubsEnGrupos.includes(c.docId));

  return (
    <>
      {publicado && (
        <div style={{ background: "#fef3c7", border: "1.5px solid #fcd34d", borderRadius: 12, padding: "11px 16px", fontSize: 13, color: "#92400e", fontWeight: 600 }}>
          <Ic n="candado" /> Fixture publicado: los grupos y los clubes no se pueden cambiar. Sí podés mostrar u ocultar las tablas de las categorías.
        </div>
      )}
      <div className="admin-columnas">
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ flex: 1 }}><SeccionLabel>Grupos</SeccionLabel></div>
            {!publicado && (
              <button onClick={agregarGrupo}
                style={{ background: "#1a3a2a", color: "#4ade80", border: "none", borderRadius: 8, padding: "5px 12px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                + Agregar grupo
              </button>
            )}
          </div>
          {grupos.length === 0 && (
            <EmptyState icono="copa" titulo="Sin grupos" descripcion="Agregá grupos para organizar los clubes de la copa" />
          )}
          {grupos.map(grupo => {
            const enOtros = grupos.filter(g => g.id !== grupo.id).flatMap(g => g.clubes || []);
            return (
              <GrupoCard
                key={grupo.id}
                grupo={grupo}
                clubes={clubes.filter(c => !enOtros.includes(c.docId))}
                bloqueado={publicado}
                onRenombrar={nombre => renombrarGrupo(grupo.id, nombre)}
                onAlternarClub={clubId => alternarClub(grupo.id, clubId)}
                onEliminar={() => eliminarGrupo(grupo.id)}
              />
            );
          })}
          {!publicado && grupos.length > 0 && sinGrupo.length > 0 && (
            <div style={{ fontSize: 11, color: "#6b7280", padding: "0 4px", lineHeight: 1.4 }}>
              Sin grupo ({sinGrupo.length}): {sinGrupo.map(c => c.nombre).join(", ")}
            </div>
          )}
        </div>
        <ListaCategorias categorias={categorias} catParticipantes={catParticipantes} setCatParticipantes={setCatParticipantes}
          catVisibilidad={catVisibilidad} setCatVisibilidad={setCatVisibilidad} soloVisibilidad={publicado} />
      </div>
      <BotonGuardarParticipantes hayCambios={hayCambios} guardando={guardando} onClick={onGuardar}
        texto={publicado ? "Guardar tablas visibles" : `Guardar · ${grupos.length} grupo${grupos.length !== 1 ? "s" : ""} · ${clubsEnGrupos.length} club${clubsEnGrupos.length !== 1 ? "es" : ""} · ${nCats} categoría${nCats !== 1 ? "s" : ""}`} />
    </>
  );
}

function GrupoCard({ grupo, clubes, bloqueado, onRenombrar, onAlternarClub, onEliminar }) {
  const [editNombre, setEditNombre] = useState(false);
  const [nombre,     setNombre]     = useState(grupo.nombre);
  const [abierto,    setAbierto]    = useState(!bloqueado && (grupo.clubes || []).length === 0);
  const propios = grupo.clubes || [];
  const mostrar = abierto ? clubes : clubes.filter(c => propios.includes(c.docId));

  return (
    <Card>
      <div style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {editNombre ? (
            <input autoFocus value={nombre} onChange={e => setNombre(e.target.value)}
              onBlur={() => { onRenombrar(nombre); setEditNombre(false); }}
              onKeyDown={e => { if (e.key === "Enter") { onRenombrar(nombre); setEditNombre(false); } }}
              style={{ flex: 1, border: "1px solid #d1fae5", borderRadius: 8, padding: "5px 10px", fontSize: 14, fontWeight: 700, outline: "none" }} />
          ) : (
            <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: "#111827" }}>
              {grupo.nombre} <span style={{ fontSize: 11, fontWeight: 500, color: "#6b7280" }}>· {propios.length} club{propios.length !== 1 ? "es" : ""}</span>
            </span>
          )}
          {!bloqueado && (
            <>
              <button onClick={() => setAbierto(a => !a)}
                style={{ background: "none", border: "1px solid #bbf7d0", borderRadius: 6, color: "#15803d", cursor: "pointer", fontSize: 11, fontWeight: 700, padding: "3px 8px" }}>
                {abierto ? "Listo" : "Elegir clubes"}
              </button>
              <button onClick={() => setEditNombre(true)} title="Cambiar nombre"
                style={{ background: "none", border: "none", cursor: "pointer", fontSize: 13 }}><Ic n="lapiz" /></button>
              <button onClick={onEliminar} title="Quitar grupo"
                style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", fontSize: 16 }}>✕</button>
            </>
          )}
        </div>
        {mostrar.length === 0 && (
          <div style={{ fontSize: 12, color: "#9ca3af", padding: "4px 0" }}>{abierto ? "No quedan clubes sin grupo" : "Sin clubes todavía"}</div>
        )}
        {mostrar.map(club => {
          const m = propios.includes(club.docId);
          return (
            <div key={club.docId} onClick={abierto ? () => onAlternarClub(club.docId) : undefined}
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0", cursor: abierto ? "pointer" : "default", opacity: m ? 1 : 0.55 }}>
              {abierto && <Tilde marcado={m} />}
              <LogoClub club={club} size={24} />
              <span style={{ flex: 1, fontSize: 13, color: "#111827", fontWeight: 500 }}>{club.nombre}</span>
            </div>
          );
        })}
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
  const [detalle,           setDetalle]           = useState(null); // { fila, posicion, partidos }
  const ancho = useAncho();
  const nombreCat = id => categorias.find(c => c.docId === id)?.nombre || "";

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
              .then(snap => snap.docs.map(d => ({ docId: d.id, catId, ...d.data() })))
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
        setPartidos(pSnap.docs.map(d => ({ docId: d.id, catId: selId, ...d.data() })));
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

  if (grupos.length === 0) return <EmptyState icono="planilla" titulo="Sin grupos" descripcion="Definí los grupos en la pestaña Participantes" />;
  if (opciones.length === 0) return <EmptyState icono="planilla" titulo="Sin categorías" descripcion="Agregá categorías en la competencia" />;

  return (
    <>
      <ElegirTabla opciones={opciones} valor={selId} ancho={ancho}
        onChange={id => { setSelId(id); setDetalle(null); setModalSancion(null); setPendingDelSancion(null); }} />

      {cargando ? <Spinner /> : (
        <>
          {grupos.map(grupo => {
            const grupoClubs    = (grupo.clubes || []).map(id => clubes.find(c => c.docId === id)).filter(Boolean);
            const grupoPartidos = partidos.filter(p => p.grupoId === grupo.id);
            const tabla         = computarTablaGrupo(grupoClubs, grupoPartidos);
            return (
              <div key={grupo.id}>
                <SeccionLabel>{grupo.nombre}</SeccionLabel>
                <TablaPosicionesTablas tabla={tabla} colores={coloresDeZona(zona)} ancho={ancho}
                  partidos={sel?.tipo === "cat" ? grupoPartidos : null}
                  fairPlay={criteriosDeZona(zona.criteriosDesempate).some(c => c.id === "fairPlay" && c.activo)}
                  onClub={f => setDetalle({ fila: f, posicion: tabla.findIndex(r => r.docId === f.docId) + 1, partidos: grupoPartidos })} />
              </div>
            );
          })}

          <ListaDescuentos sanciones={sanciones} clubes={clubes} puedeSancionar={puedeSancionar}
            wo={descuentosWO(partidos, new Set(grupos.flatMap(g => g.clubes || [])), sel?.tipo === "cat" ? null : nombreCat)}
            onAgregar={() => setModalSancion("nueva")} onEditar={setModalSancion} onBorrar={setPendingDelSancion} />
          {detalle && (
            <DetalleClubModal fila={detalle.fila} posicion={detalle.posicion} partidos={detalle.partidos} sanciones={sanciones}
              wo={descuentosWO(detalle.partidos, null, sel?.tipo === "cat" ? null : nombreCat)} nombreCat={nombreCat} ancho={ancho} onClose={() => setDetalle(null)} />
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
function TabTablas(props) {
  const { zonaRef, zona, grupos, clubes, categorias, tablaConf, setTablaConf } = props;
  // Copa por club: tablas separadas por grupo para cada categoría
  if (zona.tipo === "copa_club") {
    return (
      <TabTablasCopaClub
        zonaRef={zonaRef} zona={zona} grupos={grupos}
        clubes={clubes} categorias={categorias} tablaConf={tablaConf} setTablaConf={setTablaConf}
      />
    );
  }
  return <TabTablasLiga {...props} />;
}

function TabTablasLiga({ zonaRef, zona, clubes, categorias, tablaConf, setTablaConf, tablaAcumConf, setTablaAcumConf, compRef }) {
  const puedeSancionar = usePuedeAca()("tarjetas");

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
  const [detalle,           setDetalle]           = useState(null); // fila del club que se mira
  const ancho = useAncho();
  const nombreCat = id => categorias.find(c => c.docId === id)?.nombre || "";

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
        setPartidos(pSnap.docs.map(d => ({ docId: d.id, catId: selId, ...d.data() })));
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
              .then(snap => snap.docs.map(d => ({ docId: d.id, catId, ...d.data() })))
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
                .then(snap => snap.docs.map(d => ({ docId: d.id, catId: cat.docId, ...d.data() })))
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
  const wo = useMemo(() => descuentosWO(partidos, new Set(clubes.map(c => c.docId)), sel?.tipo === "cat" ? null : nombreCat),
    [partidos, clubes, selId]); // eslint-disable-line react-hooks/exhaustive-deps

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

  if (opciones.length === 0) return <EmptyState icono="planilla" titulo="Sin datos" descripcion="Agregá categorías o activá la tabla acumulada" />;

  return (
    <>
      <ElegirTabla opciones={opciones} valor={selId} ancho={ancho}
        onChange={id => { setSelId(id); setDetalle(null); setModalSancion(null); setPendingDelSancion(null); }} />

      {cargando ? <Spinner /> : (
        <>
          <SeccionLabel>{sel?.label || "Tabla"}</SeccionLabel>
          <TablaPosicionesTablas tabla={tabla} colores={coloresDeZona(zona)} ancho={ancho}
            partidos={sel?.tipo === "cat" ? partidos : null}
            fairPlay={criteriosDeZona(zona.criteriosDesempate).some(c => c.id === "fairPlay" && c.activo)}
            onClub={setDetalle} />

          <ListaDescuentos sanciones={sanciones} wo={wo} clubes={clubes} puedeSancionar={puedeSancionar}
            onAgregar={() => setModalSancion("nueva")} onEditar={setModalSancion} onBorrar={setPendingDelSancion} />
        </>
      )}
      {detalle && (
        <DetalleClubModal fila={detalle} posicion={tabla.findIndex(r => r.docId === detalle.docId) + 1}
          partidos={partidos} sanciones={sanciones} wo={wo} nombreCat={nombreCat} ancho={ancho} onClose={() => setDetalle(null)} />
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
    <button onClick={onClick} style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 16, padding: "4px 6px", flexShrink: 0 }}><Ic n="basura" /></button>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB SANCIONES
// ══════════════════════════════════════════════════════════════════════════════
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
