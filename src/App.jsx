import { useState, useEffect, useMemo, useRef, createContext, useContext } from "react";
import { db } from "./firebase";
import { collection, doc, getDocs, getDoc, query, where } from "firebase/firestore";
import { leerPartidosCategoria } from "./partidosResumen";
import { aplicarCabecera } from "./ligaActual";
import { partidosDeZona, calcularSuspension, nombreFecha, CLASES, VISIBLES_POR_DEFECTO, claseDe, cargoDe, esDeTodoElClub } from "./admin/sanciones";
import { puestos, golesDeOtrosTorneos, calcularGoleadores } from "./utils/goleadores";
import { nombreJugador, numerosDelJugador } from "./utils/jugador";
import { historialJugador } from "./historial";
import { calcularFairPlay, puntosFairPlay } from "./utils/fairPlay";
import { resultadoCruce, puntosPierna, nombreCruce, textoOrigen, textoDia, clubDeOrigen } from "./admin/playoff";
import { calcularTabla, coloresDeZona, colorDeFila, leyendaColores, criteriosDeZona } from "./utils/tablaPosiciones";
import Icono, { Ic } from "./Icono";
import { imagenTabla, imagenFecha, compartirCanvas, nombreArchivo } from "./compartir";


// Liga que muestra la app: la fija main.jsx antes de mostrarla, según el dominio (ver ligaActual.js)
let LIGA_ID = import.meta.env.VITE_LIGA_ID || "lifhur";
// eslint-disable-next-line react-refresh/only-export-components
export function fijarLiga(id) { LIGA_ID = id; }
const CFG_DEFAULT = { nombre: "LifHur", color: "#1a3a2a", acento: "#4ade80", suave: "#f0fdf4", logoUrl: null };
const CfgCtx = createContext(CFG_DEFAULT);
// Qué se ve de los jugadores (panel: editar liga → Sitio): "no" | "nombre" | "foto".
// Con "no", los partidos muestran cuántos goles y tarjetas hubo, sin nombres. Goleadores
// y Sancionados no dependen de esto: se prenden y apagan en Reglas.
const jugadoresEnSitio = cfg => ["no", "foto"].includes(cfg.jugadores) ? cfg.jugadores : "nombre";
// Lo que va arriba en la imagen para compartir: zona, torneo y categoría (lo pone VistaZona)
const CompartirCtx = createContext(null);
const sombra = "0 1px 6px rgba(0,0,0,0.06)";

// ── Utilidades ────────────────────────────────────────────────────────────────
// Partido sin jugar que se movió: "Postergado" o el día nuevo; si no, null
function cambioDeDia(p) {
  if (p.jugado || p.esLibre) return null;
  if (p.postergado) return "Postergado";
  if (p.fechaReprogramada) { const [, m, d] = p.fechaReprogramada.split("-"); return `Se juega el ${d}/${m}`; }
  return null;
}
// "2026-05-10" → "Sáb 10/05"
const DIAS_SEM = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
function diaCorto(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${DIAS_SEM[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}
// Pantalla de computadora (en el celular se usan selectores, en la compu botones)
const MQ_ANCHO = "(min-width: 900px)";
function useAncho() {
  const [ancho, setAncho] = useState(() => window.matchMedia(MQ_ANCHO).matches);
  useEffect(() => {
    const m = window.matchMedia(MQ_ANCHO);
    const f = () => setAncho(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return ancho;
}
// Pestañas que ya tienen su versión para la computadora, con su ancho
const ANCHO_PESTANA = { Fixture: 820, Posiciones: 820, Tablas: 820, Sancionados: 900, "Play Off": 900, Goleadores: 820, "Fair Play": 720, Vallas: 720 };
// Fecha que se muestra al entrar: la primera con partidos por jugar (sin contar los
// postergados o reprogramados, que quedan colgados); si están todas jugadas, la última
function fechaActual(partidos, jornadas) {
  const pendiente = jornadas.find(j => partidos.some(p => p.jornada === j && !p.esLibre && !p.jugado && !p.postergado && !p.fechaReprogramada));
  return pendiente ?? jornadas[jornadas.length - 1] ?? null;
}
// Día de una fecha: el que más se repite entre sus partidos
function diaDeFecha(ps) {
  const c = {};
  ps.forEach(p => { if (p.fecha) c[p.fecha] = (c[p.fecha] || 0) + 1; });
  return Object.entries(c).sort((x, y) => y[1] - x[1])[0]?.[0] || "";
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
  return jugados > 0 ? "parcial" : "pendiente";
}
const estiloCambioDia = { fontSize: 11, fontWeight: 700, color: "#b45309", background: "#fff7ed", padding: "3px 10px", borderRadius: 8, whiteSpace: "nowrap" };
function iniciales(nombre) {
  if (!nombre) return "?";
  const p = nombre.trim().split(/\s+/);
  return p.length === 1 ? p[0].slice(0, 2).toUpperCase() : (p[0][0] + p[1][0]).toUpperCase();
}

// ── Componentes base ──────────────────────────────────────────────────────────
function Escudo({ club, size = 28 }) {
  if (!club) return <div style={{ width: size, height: size, borderRadius: "50%", background: "#f0fdf4", flexShrink: 0 }} />;
  if (club.logoUrl) return <img src={club.logoUrl} alt={club.nombre} style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: "1.5px solid #4ade8070" }} />;
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: "#4ade8035", border: "1.5px solid #4ade8070", display: "flex", alignItems: "center", justifyContent: "center", color: "#1a1a1a", fontWeight: 700, fontSize: size * 0.3, flexShrink: 0 }}>
      {iniciales(club.nombre)}
    </div>
  );
}

function Badge({ color, bg, children }) {
  return <span style={{ background: bg, color, fontSize: 11, padding: "2px 9px", borderRadius: 20, fontWeight: 600 }}>{children}</span>;
}

// Botón "Compartir": arma la imagen (armar devuelve { canvas, titulo }) y abre el menú
// de compartir del celular; en la compu la descarga.
function BotonCompartir({ armar, tam = 26 }) {
  const cfg = useContext(CfgCtx);
  const [estado, setEstado] = useState("");
  const clic = async e => {
    e.stopPropagation();
    if (estado === "armando") return;
    setEstado("armando");
    try {
      const { canvas, titulo } = await armar();
      const r = await compartirCanvas(canvas, { nombreArchivo: nombreArchivo(titulo), titulo });
      setEstado(r === "descargado" ? "listo" : "");
      if (r === "descargado") setTimeout(() => setEstado(""), 2000);
    } catch {
      setEstado("error");
      setTimeout(() => setEstado(""), 2000);
    }
  };
  const ayuda = estado === "armando" ? "Armando la imagen…" : estado === "listo" ? "Imagen descargada" : estado === "error" ? "No se pudo armar la imagen" : "Compartir como imagen";
  const ic = Math.round(tam * 0.5);
  return (
    <button onClick={clic} title={ayuda} aria-label={ayuda}
      style={{ width: tam, height: tam, padding: 0, borderRadius: "50%", border: "none", flexShrink: 0,
        background: estado === "error" ? "#fee2e2" : cfg.color, color: estado === "error" ? "#dc2626" : "#fff",
        display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: estado === "armando" ? "wait" : "pointer",
        opacity: estado === "armando" ? 0.6 : 1 }}>
      {estado === "listo" ? <span style={{ fontSize: ic + 2, fontWeight: 800, lineHeight: 1 }}>✓</span>
        : estado === "error" ? <span style={{ fontSize: ic + 2, fontWeight: 800, lineHeight: 1 }}>!</span>
        : <svg width={ic} height={ic} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"
            style={estado === "armando" ? { animation: "girar 1s linear infinite" } : undefined}>
            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
            <line x1="8.6" y1="13.5" x2="15.4" y2="17.5" /><line x1="15.4" y1="6.5" x2="8.6" y2="10.5" />
          </svg>}
      {estado === "armando" && <style>{"@keyframes girar { to { transform: rotate(360deg) } }"}</style>}
    </button>
  );
}

function Card({ children, style = {} }) {
  return <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #dcfce7", boxShadow: sombra, overflow: "hidden", ...style }}>{children}</div>;
}

function FilaHeader({ cols, children }) {
  return <div style={{ display: "grid", gridTemplateColumns: cols, padding: "9px 14px", background: "#dcfce7", gap: 2 }}>{children}</div>;
}

function FilaData({ cols, bg, barra, onClick, children }) {
  return <div onClick={onClick} style={{ display: "grid", gridTemplateColumns: cols, padding: "10px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center", gap: 2, background: bg || "#fff", boxShadow: barra ? `inset 4px 0 0 ${barra}` : undefined, cursor: onClick ? "pointer" : "default" }}>{children}</div>;
}

// Leyenda de colores debajo de la tabla de posiciones
function LeyendaColores({ colores }) {
  const items = leyendaColores(colores);
  if (!items.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", padding: "8px 4px 0" }}>
      {items.map(it => (
        <span key={it.texto} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, color: "#4b5563" }}>
          <span style={{ width: 12, height: 12, borderRadius: 3, background: it.fondo, boxShadow: `inset 3px 0 0 ${it.barra}`, border: "1px solid #e5e7eb" }} />
          {it.texto}
        </span>
      ))}
    </div>
  );
}

function Th({ children, center }) {
  return <span style={{ fontSize: 10, color: "#166534", fontWeight: 700, textAlign: center ? "center" : "left" }}>{children}</span>;
}

function Td({ children, center, bold, color }) {
  return <span style={{ fontSize: 12, color: color || "#111827", fontWeight: bold ? 700 : 400, textAlign: center ? "center" : "left" }}>{children}</span>;
}

function Spinner() {
  const { acento } = useContext(CfgCtx);
  return (
    <div style={{ display: "flex", justifyContent: "center", padding: 32 }}>
      <div style={{ width: 28, height: 28, borderRadius: "50%", border: "3px solid #dcfce7", borderTopColor: acento, animation: "spin 0.8s linear infinite" }} />
    </div>
  );
}

// ── Orden de categorías ───────────────────────────────────────────────────────
const JERARQUIA = ["cuarta", "quinta", "reserva", "primera", "senior"];
function sortCategorias(cats) {
  return [...cats].sort((a, b) => {
    const aN = parseInt(a.nombre), bN = parseInt(b.nombre);
    const aAnio = !isNaN(aN) && aN > 1000, bAnio = !isNaN(bN) && bN > 1000;
    if (aAnio && bAnio) return aN - bN;
    const aJ = JERARQUIA.indexOf(a.nombre.toLowerCase());
    const bJ = JERARQUIA.indexOf(b.nombre.toLowerCase());
    if (aJ !== -1 && bJ !== -1) return aJ - bJ;
    return a.nombre.localeCompare(b.nombre);
  });
}

// ── Lógica de tabla: src/utils/tablaPosiciones.js (la misma que usa el panel) ──

// Lo que se lee al abrir un club o un jugador se guarda mientras se miran los mismos partidos,
// así al volver no se lee de nuevo
const leido = new WeakMap();
function unaVez(partidos, clave, leer) {
  if (!leido.has(partidos)) leido.set(partidos, new Map());
  const m = leido.get(partidos);
  if (!m.has(clave)) m.set(clave, leer().catch(e => { m.delete(clave); throw e; }));
  return m.get(clave);
}

// ── Perfil desde goleadores: busca la ficha del jugador y delega a VistaJugador ──
function VistaGoleadorPerfil({ nombre, clubId, jugadorId, ligaId, ...resto }) {
  const [jugador, setJugador] = useState(null);
  const { onBack, arriba, ancho } = resto;

  useEffect(() => {
    let cancelado = false;
    const partes = nombre.split(", ");
    // Si la ficha se borró, igual se muestran sus goles
    const sinFicha = { docId: jugadorId, apellido: partes[0] || nombre, nombre: partes.slice(1).join(", "), clubId, fotoUrl: null };
    getDoc(doc(db, "ligas", ligaId, "jugadores", jugadorId))
      .then(d => { if (!cancelado) setJugador(d.exists() ? { docId: d.id, ...d.data() } : sinFicha); })
      .catch(() => { if (!cancelado) setJugador(sinFicha); });
    return () => { cancelado = true; };
  }, [nombre, clubId, jugadorId, ligaId]);

  if (!jugador) return <div><Portada onBack={onBack} arriba={arriba} ancho={ancho}><div style={{ fontSize: 21, fontWeight: 800, marginTop: 14 }}>{nombre}</div></Portada><Spinner /></div>;
  return <VistaJugador jugador={jugador} ligaId={ligaId} {...resto} />;
}

// ── Ficha del jugador ─────────────────────────────────────────────────────────
// Arriba y en "Partido a partido", lo del torneo que se está mirando; abajo, el historial.
// actual: dónde estamos parados (ver historial.js). onVerPartido: abre el detalle
function VistaJugador({ jugador, partidos, clubes, onBack, ancho, arriba, ligaId, actual, onVerPartido }) {
  const cfg = useContext(CfgCtx);
  const [historial, setHistorial] = useState(null);
  const n = useMemo(() => numerosDelJugador([jugador], partidos), [jugador, partidos]);
  const club = (clubes || []).find(c => c.docId === jugador.clubId);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  useEffect(() => {
    let cancelado = false;
    unaVez(partidos, `historial|${jugador.docId || nombreJugador(jugador) + jugador.clubId}`, () => historialJugador({ ligaId, jugador, actual }))
      .then(h => { if (!cancelado) setHistorial(h); }).catch(() => {});
    return () => { cancelado = true; };
  }, [jugador, partidos, ligaId]); // eslint-disable-line react-hooks/exhaustive-deps

  const detalle = [...n.detalle].sort((a, b) => (b.partido.jornada ?? 0) - (a.partido.jornada ?? 0));
  const otros = (historial || []).filter(h => !h.esActual);
  const conAzul = (historial || []).some(h => h.azul > 0);
  const columnas = ["goles", "amarilla", ...(conAzul ? ["azul"] : []), "roja"];
  const icono = (c, tam) => c === "goles" ? <Icono nombre="pelota" tam={tam} /> : <Tarjetita tipo={c} tam={tam * 0.8} />;
  const foto = ancho ? 112 : 92;
  const celda = { width: conAzul ? 30 : 34, textAlign: "center", flexShrink: 0, display: "inline-flex", justifyContent: "center" };

  return (
    <div>
      <Portada onBack={onBack} arriba={arriba} ancho={ancho}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 14 }}>
          {jugador.fotoUrl && jugadoresEnSitio(cfg) === "foto"
            ? <img src={jugador.fotoUrl} alt="" style={{ width: foto, height: foto, borderRadius: "50%", objectFit: "cover", border: `3px solid ${cfg.acento}`, background: "#fff", flexShrink: 0 }} />
            : <div style={{ width: foto, height: foto, borderRadius: "50%", background: "#fff", border: `3px solid ${cfg.acento}`, color: cfg.color, fontSize: foto * 0.33, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                {((jugador.apellido?.[0] || "") + (jugador.nombre?.[0] || "")).toUpperCase()}
              </div>}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: ancho ? 25 : 21, fontWeight: 800, lineHeight: 1.15, overflowWrap: "anywhere" }}>{nombreJugador(jugador)}</div>
            {club && <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 8, fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,0.88)" }}><EscudoPortada club={club} size={24} />{club.nombre}</div>}
          </div>
        </div>
        <div style={{ display: "flex", marginTop: 16, background: "rgba(255,255,255,0.09)", borderRadius: 12, padding: "11px 0" }}>
          {[["goles", "Goles"], ["amarilla", "Amarillas"], ...(n.azul ? [["azul", "Azules"]] : []), ["roja", "Rojas"]].map(([c, t]) => (
            <div key={c} style={{ flex: 1, textAlign: "center" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 7, fontSize: 22, fontWeight: 800, lineHeight: 1.2 }}><span style={{ color: cfg.acento, display: "inline-flex" }}>{icono(c, 20)}</span>{n[c]}</div>
              <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.65)", marginTop: 3 }}>{t}</div>
            </div>
          ))}
        </div>
      </Portada>

      <div style={{ padding: "14px 14px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
        {detalle.length === 0 && <Card style={{ padding: 22, textAlign: "center", fontSize: 13, color: "#6b7280" }}>{otros.length ? "En este torneo no tiene goles ni tarjetas" : "Todavía no tiene goles ni tarjetas"}</Card>}
        {detalle.length > 0 && (
          <div>
            <TituloSeccion>Partido a partido</TituloSeccion>
            <Card>
              {detalle.map((d, i) => {
                const p = d.partido;
                const rival = (clubes || []).find(c => c.docId === (d.esLocal ? p.visitanteId : p.localId)) || { nombre: (d.esLocal ? p.visitanteNombre : p.localNombre) || "—" };
                const abrir = onVerPartido && !p.esPlayoff ? () => onVerPartido(p) : undefined;
                return (
                  <div key={(p.catId || "") + p.docId} onClick={abrir} title={abrir ? "Ver el partido" : undefined}
                    style={{ display: "flex", alignItems: "center", gap: 11, padding: "10px 14px", borderTop: i > 0 ? "1px solid #f0fdf4" : "none", cursor: abrir ? "pointer" : "default" }}>
                    <Escudo club={rival} size={32} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{rival.nombre}</div>
                      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>{[p.etiquetaFecha || `Fecha ${p.jornada}`, diaCorto(p.fecha), d.esLocal ? "Local" : "Visitante"].filter(Boolean).join(" · ")}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, fontSize: 14, fontWeight: 800, color: "#166534" }}>
                      {d.goles > 0 && <span title="Goles" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Icono nombre="pelota" tam={17} />{d.goles}</span>}
                      {["amarilla", "azul", "roja"].flatMap(t => Array.from({ length: d[t] }, (_x, k) => <Tarjetita key={t + k} tipo={t} tam={15} />))}
                    </div>
                    {abrir && <span style={{ fontSize: 16, color: "#cbd5e1", flexShrink: 0 }}>›</span>}
                  </div>
                );
              })}
            </Card>
          </div>
        )}
        {otros.length > 0 && (
          <div>
            <TituloSeccion>Historial en la liga</TituloSeccion>
            <Card>
              <div style={{ display: "flex", alignItems: "center", padding: "8px 14px", background: "#dcfce7", fontSize: 11, fontWeight: 700, color: "#166534" }}>
                <span style={{ flex: 1 }}>Torneo</span>
                {columnas.map(c => <span key={c} style={celda}>{icono(c, 16)}</span>)}
              </div>
              {historial.map(h => (
                <div key={h.id} style={{ display: "flex", alignItems: "center", padding: "10px 14px", borderTop: "1px solid #f0fdf4", color: "#111827" }}>
                  <div style={{ flex: 1, minWidth: 0, paddingRight: 6 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.3, overflowWrap: "anywhere" }}>
                      {[h.torneo, h.zona].filter(Boolean).join(" · ")}
                      {h.esActual && <span style={{ background: "#dcfce7", color: "#166534", borderRadius: 20, padding: "1px 8px", fontSize: 10, marginLeft: 6, whiteSpace: "nowrap" }}>Este</span>}
                    </div>
                    <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>{[h.temporada.replace(/^temporada\s+/i, ""), h.categoria && `Cat. ${h.categoria}`, h.club].filter(Boolean).join(" · ")}</div>
                  </div>
                  {columnas.map(c => <span key={c} style={{ ...celda, fontSize: 14, fontWeight: h[c] ? 700 : 500, color: h[c] ? "#111827" : "#cbd5e1" }}>{h[c]}</span>)}
                </div>
              ))}
              <div style={{ display: "flex", alignItems: "center", padding: "11px 14px", borderTop: "1px solid #dcfce7", background: "#f0fdf4", color: "#1a3a2a", fontWeight: 800 }}>
                <span style={{ flex: 1, fontSize: 13 }}>Total</span>
                {columnas.map(c => <span key={c} style={{ ...celda, fontSize: 15 }}>{historial.reduce((s, h) => s + h[c], 0)}</span>)}
              </div>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Piezas de las vistas de equipo y de partido ───────────────────────────────
// Encabezado con el color de la liga; en la compu va como una tarjeta redondeada abajo
function Portada({ onBack, arriba, ancho, children }) {
  const cfg = useContext(CfgCtx);
  return (
    <div style={{ background: `radial-gradient(120% 90% at 50% 0, rgba(255,255,255,0.15) 0, rgba(255,255,255,0) 65%), ${cfg.color}`, color: "#fff",
      padding: ancho ? "16px 24px 22px" : "13px 16px 16px", borderRadius: ancho ? "0 0 18px 18px" : 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button onClick={onBack} aria-label="Volver" style={{ background: "rgba(255,255,255,0.12)", border: "none", color: "#fff", borderRadius: 10, width: 34, height: 34, cursor: "pointer", fontSize: 15, lineHeight: 1, flexShrink: 0 }}>←</button>
        <span style={{ fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,0.75)", minWidth: 0 }}>{arriba}</span>
      </div>
      {children}
    </div>
  );
}
// Escudo sobre fondo de color: el círculo blanco hace que se vean bien los que son transparentes
function EscudoPortada({ club, size }) {
  return <span style={{ display: "inline-flex", borderRadius: "50%", background: "#fff", flexShrink: 0 }}><Escudo club={club} size={size} /></span>;
}
function TituloSeccion({ children }) {
  return <div style={{ fontSize: 11, fontWeight: 700, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.5, margin: "0 2px 7px" }}>{children}</div>;
}
function LetraRes({ r, tam = 22 }) {
  return <span title={TITULO_RES[r]} style={{ width: tam, height: tam, borderRadius: 6, background: COLOR_RES[r], color: "#fff", fontSize: tam * 0.52, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{r}</span>;
}
function Tarjetita({ tipo, tam = 12 }) {
  return <span role="img" aria-label={tipo} style={{ display: "inline-block", width: tam * 0.75, height: tam, borderRadius: 2, background: COLOR_TARJETA[tipo] || COLOR_TARJETA.amarilla, flexShrink: 0 }} />;
}
const COLOR_TARJETA = { amarilla: "#facc15", azul: "#2563eb", roja: "#dc2626" };

// ── Vista equipo: campaña arriba y dos botones, Partidos y Jugadores ──────────
// tabla: la de su categoría (null si no tiene o si está oculta). onVerPartido: abre el detalle
function VistaEquipo({ club, ligaId, catId, partidos, clubes, onBack, ancho, arriba, tabla, onVerPartido, onVerJugador, seccion, setSeccion, posicion }) {
  const cfg = useContext(CfgCtx);
  const [jugadores, setJugadores] = useState([]);
  const verJugadores = jugadoresEnSitio(cfg) !== "no", verFotos = jugadoresEnSitio(cfg) === "foto";
  const [cargando, setCargando] = useState(verJugadores);

  useEffect(() => {
    if (!verJugadores) return;
    unaVez(partidos, `equipo|${club.docId}`, () => getDocs(query(collection(db, "ligas", ligaId, "jugadores"), where("clubId", "==", club.docId))))
      .then(snap => {
        const todos = snap.docs.map(d => ({ docId: d.id, ...d.data() }));
        const lista = (catId ? todos.filter(j => j.categoriaId === catId) : todos)
          .sort((a, b) => (a.apellido || "").localeCompare(b.apellido || "") || (a.nombre || "").localeCompare(b.nombre || ""));
        setJugadores(lista);
        setCargando(false);
      })
      .catch(() => setCargando(false));
  }, [club.docId, catId, ligaId, partidos, verJugadores]);
  // Al volver de un jugador o de un partido, queda donde estaba
  useEffect(() => { window.scrollTo(0, posicion.current); }, [club.docId, cargando]); // eslint-disable-line react-hooks/exhaustive-deps

  const numeros = useMemo(() => new Map(jugadores.map(j => [j.docId, numerosDelJugador([j], partidos)])), [jugadores, partidos]);

  const suyos   = partidosDelClub(partidos || [], club.docId);
  const jugados = suyos.filter(p => p.resultado).reverse();   // el más nuevo primero
  const faltan  = suyos.filter(p => !p.resultado);
  const proximo = faltan.find(p => !p.postergado && !p.fechaReprogramada) || faltan.find(p => !p.postergado) || null;
  const resto   = faltan.filter(p => p !== proximo);
  const libres  = [...new Set((partidos || []).filter(p => p.esLibre && p.localId === club.docId && p.jornada != null).map(p => p.jornada))].sort((a, b) => a - b);
  const puesto  = tabla ? tabla.findIndex(f => f.docId === club.docId) : -1;
  const fila    = puesto >= 0 ? tabla[puesto] : null;

  const renglon = (p, i, destacado) => {
    const rivalId = p.esLocal ? p.visitanteId : p.localId;
    const rival = (clubes || []).find(c => c.docId === rivalId) || { nombre: (p.esLocal ? p.visitanteNombre : p.localNombre) || "—" };
    const cambio = cambioDeDia(p);
    return (
      <div key={(p.catId || "") + p.docId} onClick={() => onVerPartido(p)} title="Ver el partido"
        style={{ display: "flex", alignItems: "center", gap: 11, padding: destacado ? "13px 14px" : "10px 14px", borderTop: i > 0 ? "1px solid #f0fdf4" : "none", cursor: "pointer",
          boxShadow: destacado ? `inset 4px 0 0 ${cfg.acento}` : undefined }}>
        <Escudo club={rival} size={destacado ? 40 : 32} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: destacado ? 14 : 13, fontWeight: 700, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{rival.nombre}</div>
          <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>
            Fecha {p.jornada}{p.resultado && p.fecha ? ` · ${diaCorto(p.fecha)}` : ""} · {p.esLocal ? "Local" : "Visitante"}
            {p.esInterzonal && <span style={{ color: "#6d28d9", fontWeight: 700 }}> · Interzonal</span>}
            {p.wo && <span style={{ color: "#b45309", fontWeight: 700 }}> · W.O.</span>}
          </div>
        </div>
        {p.resultado ? (
          <>
            <span style={{ fontSize: 15, fontWeight: 800, color: p.perdidoAmbos ? "#dc2626" : "#111827", whiteSpace: "nowrap" }}>{p.perdidoAmbos ? "W - W" : `${p.propios ?? 0} - ${p.ajenos ?? 0}`}</span>
            <LetraRes r={p.resultado} />
          </>
        ) : cambio ? <span style={estiloCambioDia}>{cambio}</span>
          : <span style={{ fontSize: 12, fontWeight: destacado ? 700 : 500, color: destacado ? "#166534" : "#6b7280", whiteSpace: "nowrap" }}>{diaCorto(p.fecha) || "Por jugar"}</span>}
        <span style={{ fontSize: 16, color: "#cbd5e1", flexShrink: 0 }}>›</span>
      </div>
    );
  };

  const boton = (id, icono, cantidad) => (
    <button key={id} onClick={() => setSeccion(id)} aria-pressed={seccion === id}
      style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "10px 0", border: "none", borderRadius: 9, cursor: "pointer", fontSize: 13, fontWeight: 700,
        background: seccion === id ? cfg.color : "transparent", color: seccion === id ? cfg.acento : "#374151" }}>
      <Icono nombre={icono} tam={17} />{id}{cantidad != null && <span style={{ fontWeight: 500, opacity: 0.8 }}>{cantidad}</span>}
    </button>
  );
  const vacio = texto => <div style={{ textAlign: "center", padding: 24, color: "#6b7280", fontSize: 13 }}>{texto}</div>;

  return (
    <div>
      <Portada onBack={onBack} arriba={arriba} ancho={ancho}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 14 }}>
          <EscudoPortada club={club} size={ancho ? 84 : 68} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: ancho ? 24 : 20, fontWeight: 800, lineHeight: 1.15, overflowWrap: "anywhere" }}>{club.nombre}</div>
            {fila && fila.pj > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 7 }}>
                <span style={{ background: cfg.acento, color: cfg.color, borderRadius: 20, padding: "2px 10px", fontSize: 12, fontWeight: 800 }}>{puesto + 1}° puesto</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,0.85)" }}>{fila.pts} pts</span>
              </div>
            )}
          </div>
        </div>
        {fila && fila.pj > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", marginTop: 15, background: "rgba(255,255,255,0.09)", borderRadius: 12, padding: "9px 0" }}>
            {[["PJ", fila.pj, "Partidos jugados"], ["G", fila.g, "Ganados"], ["E", fila.e, "Empatados"], ["P", fila.p, "Perdidos"], ["GF", fila.gf, "Goles a favor"], ["GC", fila.gc, "Goles en contra"]].map(([l, v, t]) => (
              <div key={l} title={t} style={{ textAlign: "center" }}>
                <div style={{ fontSize: 17, fontWeight: 800 }}>{v}</div>
                <div style={{ fontSize: 10, fontWeight: 600, color: "rgba(255,255,255,0.65)" }}>{l}</div>
              </div>
            ))}
          </div>
        )}
      </Portada>

      <div style={{ padding: "12px 14px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
        {verJugadores && (
          <div style={{ display: "flex", background: "rgba(0,0,0,0.06)", borderRadius: 12, padding: 4 }}>
            {boton("Partidos", "fixture", suyos.length)}
            {boton("Jugadores", "personas", cargando ? null : jugadores.length)}
          </div>
        )}

        {(seccion === "Partidos" || !verJugadores) && (
          <>
            {proximo && <div><TituloSeccion>Próximo partido</TituloSeccion><Card>{renglon(proximo, 0, true)}</Card></div>}
            {jugados.length > 0 && <div><TituloSeccion>Jugados</TituloSeccion><Card>{jugados.map((p, i) => renglon(p, i))}</Card></div>}
            {resto.length > 0 && <div><TituloSeccion>Por jugar</TituloSeccion><Card>{resto.map((p, i) => renglon(p, i))}</Card></div>}
            {libres.length > 0 && (
              <div style={{ fontSize: 12, color: "#6b7280", textAlign: "center" }}>
                {libres.length === 1 ? "Fecha libre: " : "Fechas libres: "}{libres.length === 1 ? libres[0] : `${libres.slice(0, -1).join(", ")} y ${libres[libres.length - 1]}`}
              </div>
            )}
            {suyos.length === 0 && libres.length === 0 && vacio("Todavía no hay partidos")}
          </>
        )}

        {seccion === "Jugadores" && verJugadores && (cargando ? <Spinner /> : jugadores.length === 0 ? vacio("Sin jugadores registrados") : (
          <Card style={ancho ? { display: "grid", gridTemplateColumns: "1fr 1fr" } : {}}>
            {jugadores.map((j, i) => {
              const n = numeros.get(j.docId);
              return (
                <div key={j.docId} onClick={() => onVerJugador(j)}
                  style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 14px", borderTop: i >= (ancho ? 2 : 1) ? "1px solid #f0fdf4" : "none", cursor: "pointer", minWidth: 0 }}>
                  {j.fotoUrl && verFotos
                    ? <img src={j.fotoUrl} alt="" loading="lazy" style={{ width: 42, height: 42, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: "1.5px solid #dcfce7" }} />
                    : <div style={{ width: 42, height: 42, borderRadius: "50%", background: "#4ade8035", border: "1.5px solid #4ade8070", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13, color: "#1a3a2a", flexShrink: 0 }}>
                        {(j.apellido?.[0] || "").toUpperCase()}{(j.nombre?.[0] || "").toUpperCase()}
                      </div>
                  }
                  <div style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 600, color: "#111827", overflowWrap: "anywhere" }}>{j.apellido}, {j.nombre}</div>
                  <div style={{ display: "flex", gap: 9, flexShrink: 0, fontSize: 13, fontWeight: 700, color: "#374151" }}>
                    {n?.goles > 0 && <span title="Goles" style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "#166534" }}><Icono nombre="pelota" tam={16} />{n.goles}</span>}
                    {["amarilla", "azul", "roja"].map(t => n?.[t] > 0 && <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Tarjetita tipo={t} />{n[t]}</span>)}
                  </div>
                  <span style={{ fontSize: 16, color: "#cbd5e1", flexShrink: 0 }}>›</span>
                </div>
              );
            })}
          </Card>
        ))}
      </div>
    </div>
  );
}

// ── Tabs de contenido ─────────────────────────────────────────────────────────
// Partidos de un club, por fecha. resultado: "G" | "E" | "P" | null (sin jugar)
function partidosDelClub(partidos, clubId) {
  return partidos
    .filter(p => !p.esLibre && (p.localId === clubId || p.visitanteId === clubId))
    .map(p => {
      const esLocal = p.localId === clubId;
      const propios = esLocal ? p.golesLocal : p.golesVisitante, ajenos = esLocal ? p.golesVisitante : p.golesLocal;
      let resultado = null;
      if (p.jugado) resultado = p.perdidoAmbos ? "P" : (propios ?? 0) > (ajenos ?? 0) ? "G" : (propios ?? 0) === (ajenos ?? 0) ? "E" : "P";
      return { ...p, esLocal, propios, ajenos, resultado };
    })
    .sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0) || (a.fecha || "").localeCompare(b.fecha || ""));
}
const COLOR_RES = { G: "#16a34a", E: "#9ca3af", P: "#dc2626" };
const TITULO_RES = { G: "Ganó", E: "Empató", P: "Perdió" };

// Últimos 5 resultados (el último a la derecha)
function Ultimos({ lista }) {
  const ult = lista.filter(p => p.resultado).slice(-5);
  return (
    <span style={{ display: "inline-flex", gap: 3, justifyContent: "center" }}>
      {ult.map(p => (
        <span key={p.docId} title={`Fecha ${p.jornada}: ${TITULO_RES[p.resultado]} ${p.propios ?? 0}-${p.ajenos ?? 0}`}
          style={{ width: 9, height: 9, borderRadius: "50%", background: COLOR_RES[p.resultado] }} />
      ))}
      {ult.length === 0 && <span style={{ fontSize: 10, color: "#d1d5db" }}>—</span>}
    </span>
  );
}

// Lista de partidos de una fecha (para "Última fecha jugada" y "Próxima fecha")
function FechaResumen({ titulo, jornada, partidos, lista, centrado }) {
  const dia = diaDeFecha(partidos.filter(p => !p.esLibre));
  const club = id => lista.find(c => c.docId === id);
  return (
    <Card style={{ flex: 1, minWidth: 0 }}>
      <div style={{ padding: "10px 14px 8px", borderBottom: "1px solid #f0fdf4", textAlign: centrado ? "center" : "left" }}>
        <div style={{ fontSize: 10, fontWeight: 700, color: "#15803d", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 2 }}>{titulo}</div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#111827" }}>Fecha {jornada}{dia ? ` · ${diaCorto(dia)}` : ""}</div>
      </div>
      {partidos.filter(p => !p.esLibre).map(p => {
        const local = club(p.localId) || (p.localNombre ? { nombre: p.localNombre } : null);
        const visitante = club(p.visitanteId) || (p.visitanteNombre ? { nombre: p.visitanteNombre } : null);
        if (!local || !visitante) return null;
        const otroDia = !p.jugado && p.fecha && p.fecha !== dia && !cambioDeDia(p);
        return (
          <div key={p.docId} style={{ display: "flex", alignItems: "center", padding: "9px 14px", borderTop: "1px solid #f9fafb", gap: 8 }}>
            <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", overflow: "hidden", minWidth: 0 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: "#111827", textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{local.nombre}</span>
              <Escudo club={local} size={20} />
            </div>
            <div style={{ flexShrink: 0, minWidth: 76, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
              {p.jugado
                ? p.perdidoAmbos
                  ? <span style={{ fontSize: 12, fontWeight: 700, color: "#dc2626", background: "#fef2f2", padding: "3px 10px", borderRadius: 8, letterSpacing: 1 }}>W - W</span>
                  : <span style={{ fontSize: 13, fontWeight: 700, color: "#111827", background: "#f0fdf4", padding: "3px 10px", borderRadius: 8, letterSpacing: 1 }}>{p.golesLocal} - {p.golesVisitante}</span>
                : cambioDeDia(p) ? <span style={estiloCambioDia}>{cambioDeDia(p)}</span>
                : <span style={{ fontSize: 12, color: "#6b7280", background: "#f9fafb", padding: "3px 10px", borderRadius: 8 }}>vs</span>
              }
              {p.jugado && p.wo && <span style={{ fontSize: 9, fontWeight: 700, color: "#b45309" }}>W.O.</span>}
              {otroDia && <span style={{ fontSize: 10, color: "#6b7280" }}>{diaCorto(p.fecha)}</span>}
              {p.esInterzonal && <span style={{ fontSize: 9, fontWeight: 700, color: "#6d28d9" }}>Interzonal</span>}
            </div>
            <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, overflow: "hidden", minWidth: 0 }}>
              <Escudo club={visitante} size={20} />
              <span style={{ fontSize: 12, fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{visitante.nombre}</span>
            </div>
          </div>
        );
      })}
      {partidos.filter(p => p.esLibre).map(p => (
        <div key={p.docId} style={{ padding: "8px 14px", borderTop: "1px solid #f9fafb", fontSize: 12, color: "#6b7280", textAlign: "center" }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: "#854d0e", background: "#fef9c3", border: "1px solid #fde047", padding: "1px 8px", borderRadius: 20, marginRight: 6 }}>LIBRE</span>
          {club(p.localId)?.nombre || p.localNombre}
        </div>
      ))}
    </Card>
  );
}

// Tabla en el celular: el club queda fijo a la izquierda y los números se deslizan
// (sin barra de desplazamiento). Una sombra al lado del club avisa que hay más columnas.
function TablaCelu({ tabla, colores, onVerEquipo, compartir }) {
  const [corrido, setCorrido] = useState(false);
  const [hayMas, setHayMas] = useState(false);
  const caja = useRef(null);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => setHayMas(el.scrollWidth - el.clientWidth - el.scrollLeft > 2);
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [tabla]);
  // Pts..DG entran en la pantalla (como antes) y GF y GC quedan a la derecha, para deslizar
  const nums = ["Pts", "PJ", "G", "E", "P", "DG", "GF", "GC"];
  const medida = { Pts: 32, PJ: 26, DG: 32, GF: 32, GC: 32 };
  const anchoNums = nums.reduce((s, n) => s + (medida[n] || 22), 0);
  // El club tiene un ancho fijo (entra "QUINTA DE LOS PIBES" y algo más); los números
  // que no entran en la pantalla se deslizan
  const ANCHO_CLUB = 210;
  const grid = `${ANCHO_CLUB}px ${nums.map(n => (medida[n] || 22) + "px").join(" ")} 8px`;
  const fijo = (bg, extra = {}) => ({ position: "sticky", left: 0, zIndex: 1, background: bg, ...extra,
    boxShadow: [extra.boxShadow, corrido ? "6px 0 6px -4px rgba(0,0,0,0.15)" : null].filter(Boolean).join(", ") || undefined });
  return (
    <Card style={{ position: "relative" }}>
      <div ref={caja} className="tabs-scroll" onScroll={e => { const el = e.currentTarget; setCorrido(el.scrollLeft > 2); setHayMas(el.scrollWidth - el.clientWidth - el.scrollLeft > 2); }}
        style={{ overflowX: "auto", scrollbarWidth: "none", msOverflowStyle: "none" }}>
        <div style={{ width: ANCHO_CLUB + anchoNums + 8, minWidth: "100%" }}>
          <div style={{ display: "grid", gridTemplateColumns: grid, background: "#dcfce7", alignItems: "center" }}>
            <span style={{ ...fijo("#dcfce7"), padding: compartir ? "5px 8px 5px 12px" : "9px 0 9px 12px", fontSize: 10, color: "#166534", fontWeight: 700,
              display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <span>#&nbsp;&nbsp;&nbsp;Club</span>{compartir}
            </span>
            {nums.map(h => <span key={h} style={{ fontSize: 10, color: "#166534", fontWeight: 700, textAlign: "center" }}>{h}</span>)}
            <span />
          </div>
          {tabla.map((club, i) => {
            const color = colorDeFila(i, colores);
            const bg = color?.fondo || "#fff";
            const celda = (txt, extra = {}) => <span style={{ fontSize: 12, textAlign: "center", color: "#374151", ...extra }}>{txt}</span>;
            return (
              <div key={club.docId} onClick={onVerEquipo ? () => onVerEquipo(club) : undefined}
                style={{ display: "grid", gridTemplateColumns: grid, borderTop: "1px solid #f0fdf4", alignItems: "center", background: bg, cursor: onVerEquipo ? "pointer" : "default" }}>
                <div style={{ ...fijo(bg, { boxShadow: color ? `inset 4px 0 0 ${color.barra}` : undefined }), display: "flex", alignItems: "center", gap: 6, padding: "10px 4px 10px 12px", minWidth: 0, overflow: "hidden" }}>
                  <span style={{ fontSize: 12, color: "#9ca3af", width: 14, flexShrink: 0 }}>{i + 1}</span>
                  <Escudo club={club} size={22} />
                  <span style={{ fontWeight: 600, fontSize: 12, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{club.nombre}</span>
                </div>
                {celda(<>{club.pts}{club.descuento > 0 && <span style={{ fontSize: 9, color: "#dc2626" }}> −{club.descuento}</span>}</>, { fontWeight: 700, color: "#111827" })}
                {celda(club.pj)}
                {celda(club.g)}
                {celda(club.e)}
                {celda(club.p)}
                {celda(`${club.dg > 0 ? "+" : ""}${club.dg}`, { fontWeight: 700, color: club.dg > 0 ? "#15803d" : club.dg < 0 ? "#dc2626" : "#374151" })}
                {celda(club.gf)}
                {celda(club.gc)}
                <span />
              </div>
            );
          })}
        </div>
      </div>
      {hayMas && <div style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: 8, pointerEvents: "none", background: "linear-gradient(to right, rgba(255,255,255,0), rgba(255,255,255,0.9))" }} />}
    </Card>
  );
}

// todos: clubes de toda la competencia, para nombrar al rival de un interzonal
function TabPosiciones({ clubes, partidos, sanciones, pV, pE, criterios, colores, onVerEquipo, esResumen, todos, ancho, detalle }) {
  const cfg = useContext(CfgCtx);
  const datosCompartir = useContext(CompartirCtx);
  const tabla = useMemo(() => calcularTabla({ clubes, partidos, sanciones, pV, pE, criterios }), [clubes, partidos, sanciones, pV, pE, criterios]);
  const conFP = criteriosDeZona(criterios).some(c => c.id === "fairPlay" && c.activo);
  const conUltimos = ancho && !esResumen;
  const cols = ancho
    ? ["#", "Club", "Pts", "PJ", "G", "E", "P", "GF", "GC", "DG", ...(conFP ? ["FP"] : []), ...(conUltimos ? ["Últimos"] : [])]
    : ["#", "Club", "Pts", "PJ", "G", "E", "P", "DG"];
  const medida = { "#": ancho ? "26px" : "20px", Club: "minmax(0,1fr)", Pts: ancho ? "52px" : "36px", PJ: ancho ? "40px" : "28px", Últimos: "84px", FP: "38px" };
  const grid = cols.map(c => medida[c] || (ancho ? "40px" : "24px")).join(" ");
  const titulos = { PJ: "Partidos jugados", G: "Ganados", E: "Empatados", P: "Perdidos", GF: "Goles a favor", GC: "Goles en contra", DG: "Diferencia de gol", FP: "Fair Play: amarilla 1, azul 2, roja 3 (menos es mejor)", Últimos: "Últimos 5 partidos (el último a la derecha)" };
  const lista = todos?.length ? todos : clubes;

  // Última fecha con algún partido jugado y la próxima con partidos por jugar
  const { ultima, proxima } = useMemo(() => {
    const reales = partidos.filter(p => !p.esLibre);
    const jugados = reales.filter(p => p.jugado);
    if (reales.length === 0) return {};
    const deFecha = j => partidos.filter(p => p.jornada === j).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
    const maxJ = jugados.length ? Math.max(...jugados.map(p => p.jornada)) : null;
    const pendientes = reales.filter(p => !p.jugado && !p.postergado && (maxJ == null || p.jornada > maxJ)).map(p => p.jornada);
    const proxJ = pendientes.length ? Math.min(...pendientes) : null;
    return {
      ultima: maxJ != null ? { jornada: maxJ, partidos: deFecha(maxJ) } : null,
      proxima: proxJ != null ? { jornada: proxJ, partidos: deFecha(proxJ) } : null,
    };
  }, [partidos]);

  // Descuentos de puntos: los cargados a mano y los W.O.
  const descuentos = useMemo(() => {
    const ids = new Set(clubes.map(c => c.docId));
    const nombre = id => clubes.find(c => c.docId === id)?.nombre || "";
    const manuales = (sanciones || []).filter(s => ids.has(s.clubId) && Number(s.puntos ?? s.pts) > 0)
      .map(s => ({ clubId: s.clubId, nombre: nombre(s.clubId) || s.clubNombre, puntos: Number(s.puntos ?? s.pts), motivo: s.motivo || "" }));
    const wo = esResumen ? [] : partidos.filter(p => p.jugado && !p.esLibre && (p.wo === "local" || p.wo === "visitante") && Number(p.woDescuento) > 0)
      .map(p => {
        const id = p.wo === "local" ? p.localId : p.visitanteId;
        const rival = p.wo === "local" ? (lista.find(c => c.docId === p.visitanteId)?.nombre || p.visitanteNombre) : (lista.find(c => c.docId === p.localId)?.nombre || p.localNombre);
        return { clubId: id, nombre: nombre(id), puntos: Number(p.woDescuento), motivo: `W.O. en la Fecha ${p.jornada} vs ${rival}` };
      }).filter(d => ids.has(d.clubId));
    return [...manuales, ...wo];
  }, [clubes, sanciones, partidos, esResumen, lista]);

  if (clubes.length === 0) return <div style={{ textAlign: "center", padding: 24, color: "#9ca3af", fontSize: 13 }}>Sin clubes registrados</div>;

  const fs = ancho ? 13 : 12;
  const armarTabla = async () => {
    const d = datosCompartir || {};
    const det = detalle ?? d.detalle;
    const canvas = await imagenTabla({ cfg, titulo: d.titulo || "Posiciones", subtitulo: d.subtitulo, detalle: det, tabla, colores });
    return { canvas, titulo: ["Posiciones", d.titulo, det].filter(Boolean).join(" · ") };
  };
  return (
    <>
      {!ancho ? <TablaCelu tabla={tabla} colores={colores} onVerEquipo={onVerEquipo} compartir={datosCompartir && <BotonCompartir armar={armarTabla} tam={24} />} /> : <Card>
        <div style={{ display: "grid", gridTemplateColumns: grid, padding: ancho ? (datosCompartir ? "6px 16px" : "10px 16px") : "9px 14px", background: "#dcfce7", gap: 2, alignItems: "center" }}>
          {cols.map(h => (
            h === "Club" && datosCompartir
              ? <span key={h} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingRight: 10, fontSize: 11, color: "#166534", fontWeight: 700 }}>{h}<BotonCompartir armar={armarTabla} tam={26} /></span>
              : <span key={h} title={titulos[h]} style={{ fontSize: ancho ? 11 : 10, color: "#166534", fontWeight: 700, textAlign: h === "Club" || h === "#" ? "left" : "center" }}>{h}</span>
          ))}
        </div>
        {tabla.map((club, i) => {
          const color = colorDeFila(i, colores);
          const celda = (txt, extra = {}) => <span style={{ fontSize: fs, textAlign: "center", color: "#374151", ...extra }}>{txt}</span>;
          return (
            <div key={club.docId} onClick={onVerEquipo ? () => onVerEquipo(club) : undefined}
              style={{ display: "grid", gridTemplateColumns: grid, padding: ancho ? "10px 16px" : "10px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center", gap: 2,
                background: color?.fondo || "#fff", boxShadow: color ? `inset 4px 0 0 ${color.barra}` : undefined, cursor: onVerEquipo ? "pointer" : "default" }}>
              <span style={{ fontSize: fs, color: "#9ca3af" }}>{i + 1}</span>
              <div style={{ display: "flex", alignItems: "center", gap: ancho ? 9 : 7, overflow: "hidden", minWidth: 0 }}>
                <Escudo club={club} size={ancho ? 26 : 22} />
                <span style={{ fontWeight: 600, fontSize: fs, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{club.nombre}</span>
              </div>
              {celda(<>{club.pts}{club.descuento > 0 && <span style={{ fontSize: 9, color: "#dc2626" }} title={`Se le descuentan ${club.descuento} pts`}> −{club.descuento}</span>}</>, { fontWeight: 700, color: "#111827" })}
              {celda(club.pj)}
              {celda(club.g)}
              {celda(club.e)}
              {celda(club.p)}
              {ancho && celda(club.gf)}
              {ancho && celda(club.gc)}
              {celda(`${club.dg > 0 ? "+" : ""}${club.dg}`, { fontWeight: 700, color: club.dg > 0 ? "#15803d" : club.dg < 0 ? "#dc2626" : "#374151" })}
              {ancho && conFP && celda(club.tarjetas || 0, { color: "#6b7280" })}
              {conUltimos && <span style={{ textAlign: "center" }}><Ultimos lista={partidosDelClub(partidos, club.docId)} /></span>}
            </div>
          );
        })}
      </Card>}
      <LeyendaColores colores={colores} />
      {descuentos.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 11, color: "#6b7280", lineHeight: 1.6, padding: "0 4px" }}>
          <b style={{ color: "#991b1b" }}>Descuentos de puntos:</b>{" "}
          {descuentos.map((d, i) => (
            <span key={i}>{i > 0 && " · "}{d.nombre} <b style={{ color: "#dc2626" }}>−{d.puntos}</b>{d.motivo ? ` (${d.motivo})` : ""}</span>
          ))}
        </div>
      )}
      {!esResumen && (ultima || proxima) && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: ancho ? "row" : "column", gap: 12, alignItems: ancho ? "flex-start" : "stretch" }}>
          {ultima && <FechaResumen titulo="Última fecha jugada" {...ultima} lista={lista} centrado={!ancho} />}
          {proxima && <FechaResumen titulo="Próxima fecha" {...proxima} lista={lista} centrado={!ancho} />}
        </div>
      )}
    </>
  );
}

// diaFecha: el día de la fecha (si el partido se juega otro día, lo muestra)
function PartidoLineal({ partido, clubes, onClick, diaFecha, ancho }) {
  const local     = clubes.find(c => c.docId === partido.localId) || (partido.localNombre ? { nombre: partido.localNombre } : null);
  const visitante = clubes.find(c => c.docId === partido.visitanteId) || (partido.visitanteNombre ? { nombre: partido.visitanteNombre } : null);
  if (!local || !visitante) return null;
  const otroDia = !partido.jugado && partido.fecha && partido.fecha !== diaFecha && !cambioDeDia(partido);
  return (
    <div onClick={() => onClick(partido)} style={{ display: "flex", alignItems: "center", padding: ancho ? "11px 18px" : "10px 14px", borderTop: "1px solid #f0fdf4", gap: ancho ? 14 : 8, cursor: "pointer" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, justifyContent: "flex-end", overflow: "hidden", minWidth: 0 }}>
        <span style={{ fontSize: ancho ? 14 : 12, fontWeight: 600, color: "#111827", textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{local.nombre}</span>
        <Escudo club={local} size={ancho ? 28 : 22} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, flexShrink: 0, minWidth: ancho ? 96 : 76 }}>
        {partido.jugado
          ? partido.perdidoAmbos
            ? <span style={{ fontSize: 12, fontWeight: 700, color: "#dc2626", background: "#fef2f2", padding: "3px 10px", borderRadius: 8, letterSpacing: 1 }}>W - W</span>
            : <span style={{ fontSize: 13, fontWeight: 700, color: "#111827", background: "#f0fdf4", padding: "3px 10px", borderRadius: 8, letterSpacing: 1 }}>{partido.golesLocal} - {partido.golesVisitante}</span>
          : cambioDeDia(partido) ? <span style={estiloCambioDia}>{cambioDeDia(partido)}</span>
          : <span style={{ fontSize: 12, color: "#6b7280", background: "#f9fafb", padding: "3px 10px", borderRadius: 8 }}>vs</span>
        }
        {partido.jugado && partido.wo && <div style={{ fontSize: 9, fontWeight: 700, color: "#b45309", marginTop: 2 }}>W.O.</div>}
        {otroDia && <span style={{ fontSize: 10, fontWeight: 600, color: "#6b7280", background: "#f3f4f6", padding: "1px 7px", borderRadius: 20 }}>{diaCorto(partido.fecha)}</span>}
        {partido.esInterzonal && (
          <span style={{ fontSize: 9, fontWeight: 700, color: "#6d28d9", background: "#f5f3ff", border: "1px solid #ddd6fe", padding: "1px 6px", borderRadius: 20, whiteSpace: "nowrap" }}>
            Interzonal{partido.interzonal?.zonaNombre ? ` · ${partido.interzonal.zonaNombre}` : ""}
          </span>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, overflow: "hidden", minWidth: 0 }}>
        <Escudo club={visitante} size={ancho ? 28 : 22} />
        <span style={{ fontSize: ancho ? 14 : 12, fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{visitante.nombre}</span>
      </div>
    </div>
  );
}

// Fila de botones (compu): etiqueta a la izquierda y botones que bajan de renglón
function FilaBotones({ etiqueta, children }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
      <span style={{ width: 74, flexShrink: 0, fontSize: 11, fontWeight: 700, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.4, paddingTop: 7 }}>{etiqueta}</span>
      <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap", flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  );
}
function Chip({ activo, onClick, children }) {
  const cfg = useContext(CfgCtx);
  return (
    <button onClick={onClick} style={{ flexShrink: 0, whiteSpace: "nowrap", border: activo ? `1px solid ${cfg.color}` : "1px solid #dcfce7", borderRadius: 20, padding: "5px 12px", cursor: "pointer", fontSize: 12, fontWeight: 700,
      background: activo ? cfg.color : "#fff", color: activo ? cfg.acento : "#374151" }}>
      {children}
    </button>
  );
}
const selectArrowVerde = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23166534' stroke-width='1.8' fill='none' stroke-linecap='round'/%3E%3C/svg%3E")`;
const estiloSelect = {
  width: "100%", background: "#fff", color: "#111827", border: "1.5px solid #dcfce7", borderRadius: 10,
  padding: "8px 36px 8px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer", outline: "none", appearance: "none",
  backgroundImage: selectArrowVerde, backgroundRepeat: "no-repeat", backgroundPosition: "right 12px center", boxShadow: "0 1px 4px rgba(0,0,0,0.05)",
};

// Fechas de un fixture: selector (celular) o botones por fecha (compu) y los partidos de la fecha.
// arriba: filas de botones de la compu que van antes de las fechas (grupo, categoría)
function FechasFixture({ partidos, clubes, onVerPartido, ancho, arriba, detalle }) {
  const cfg = useContext(CfgCtx);
  const datosCompartir = useContext(CompartirCtx);
  const jornadas = useMemo(() =>
    [...new Set(partidos.filter(p => !p.esLibre).map(p => p.jornada))]
      .filter(v => v != null).sort((a, b) => a - b),
    [partidos]
  );
  const [jornadaSel, setJornadaSel] = useState(null);

  useEffect(() => {
    setJornadaSel(prev => (prev != null && jornadas.includes(prev)) ? prev : fechaActual(partidos, jornadas));
  }, [jornadas]); // eslint-disable-line react-hooks/exhaustive-deps

  const vacio = jornadas.length === 0;
  const grupo   = partidos.filter(p => p.jornada === jornadaSel && !p.esLibre).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  const libres  = partidos.filter(p => p.jornada === jornadaSel && p.esLibre);
  const jugados = grupo.filter(p => p.jugado).length;
  const dia     = diaDeFecha(grupo);
  const actual  = fechaActual(partidos, jornadas);
  const deFecha = j => partidos.filter(p => p.jornada === j);
  const armarFecha = async () => {
    const d = datosCompartir || {};
    const det = detalle ?? d.detalle;
    const canvas = await imagenFecha({ cfg, titulo: d.titulo || `Fecha ${jornadaSel}`, subtitulo: d.subtitulo, detalle: det,
      jornada: jornadaSel, partidos: [...grupo, ...libres], clubes });
    return { canvas, titulo: [`Fecha ${jornadaSel}`, d.titulo, det].filter(Boolean).join(" · ") };
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {ancho ? (
        <Card style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          {arriba}
          {!vacio && (
            <FilaBotones etiqueta="Fecha">
              {jornadas.map(j => {
                const sel = j === jornadaSel;
                const d = diaDeFecha(deFecha(j).filter(p => !p.esLibre));
                return (
                  <button key={j} onClick={() => setJornadaSel(j)} title={`Fecha ${j}${d ? " · " + diaCorto(d) : ""}${j === actual ? " · próxima" : ""}`}
                    style={{ ...TONO_FECHA[estadoFecha(deFecha(j))], flexShrink: 0, width: 30, height: 30, padding: 0, borderRadius: "50%", cursor: "pointer", fontSize: 12, fontWeight: 800,
                      outline: sel ? "2px solid #111827" : "none", outlineOffset: 1, margin: 1 }}>
                    {j}
                  </button>
                );
              })}
            </FilaBotones>
          )}
        </Card>
      ) : (
        <>
          {arriba}
          {!vacio && (
            <select value={jornadaSel ?? ""} onChange={e => setJornadaSel(Number(e.target.value))} style={estiloSelect}>
              {jornadas.map(j => {
                const gr = deFecha(j).filter(p => !p.esLibre);
                const d = diaDeFecha(gr);
                return <option key={j} value={j}>Fecha {j}{d ? ` · ${diaCorto(d)}` : ""} · {gr.filter(p => p.jugado).length}/{gr.length} jugados</option>;
              })}
            </select>
          )}
        </>
      )}
      {vacio && <div style={{ textAlign: "center", padding: 24, color: "#9ca3af", fontSize: 13 }}>Sin partidos cargados</div>}
      {!vacio && jornadaSel != null && (
        <Card>
          <div style={{ padding: ancho ? "11px 18px" : "9px 14px", background: "#dcfce7", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span style={{ fontWeight: 700, fontSize: ancho ? 15 : 13, color: "#111827", whiteSpace: "nowrap" }}>
              Fecha {jornadaSel}{dia && <span style={{ fontWeight: 600, color: "#166534" }}> · {diaCorto(dia)}</span>}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {/* En el celu el "jugados" ya está en el selector de fecha */}
              {(ancho || !datosCompartir) && <span style={{ fontSize: 11, color: "#166534", background: "#bbf7d0", padding: "2px 8px", borderRadius: 20, whiteSpace: "nowrap" }}>
                {jugados}/{grupo.length} jugados
              </span>}
              {datosCompartir && <BotonCompartir armar={armarFecha} tam={ancho ? 28 : 26} />}
            </span>
          </div>
          {grupo.map(p => <PartidoLineal key={p.docId} partido={p} clubes={clubes} onClick={onVerPartido} diaFecha={dia} ancho={ancho} />)}
          {libres.map(p => {
            const club = clubes.find(c => c.docId === (p.localId || p.visitanteId));
            return (
              <div key={p.docId} style={{ display: "flex", alignItems: "center", padding: ancho ? "11px 18px" : "10px 14px", borderTop: "1px solid #f0fdf4", gap: ancho ? 14 : 8 }}>
                <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", overflow: "hidden", minWidth: 0 }}>
                  <span style={{ fontSize: ancho ? 14 : 12, fontWeight: 600, color: "#9ca3af", textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{club?.nombre || p.localNombre || "—"}</span>
                  <Escudo club={club} size={ancho ? 28 : 22} />
                </div>
                <div style={{ flexShrink: 0, minWidth: ancho ? 96 : 76, textAlign: "center" }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#854d0e", background: "#fef9c3", border: "1px solid #fde047", padding: "2px 10px", borderRadius: 20 }}>LIBRE</span>
                </div>
                <div style={{ flex: 1 }} />
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}

function TabFixture({ partidos, clubes, onVerPartido, ancho }) {
  return <FechasFixture partidos={partidos} clubes={clubes} onVerPartido={onVerPartido} ancho={ancho} />;
}

// Celda de club (escudo + nombre) para las tablas simples
function CeldaClub({ club, ancho }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: ancho ? 9 : 7, overflow: "hidden", minWidth: 0 }}>
      <Escudo club={club} size={ancho ? 26 : 22} />
      <span style={{ fontWeight: 600, fontSize: ancho ? 13 : 12, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{club.nombre}</span>
    </div>
  );
}

function TabFairPlay({ partidos, clubes, ancho }) {
  const tabla = useMemo(() => calcularFairPlay({ partidos, clubes }), [partidos, clubes]);

  // la columna azul aparece solo si en la zona hubo alguna tarjeta azul
  const conAzul = tabla.some(c => c.azules > 0);
  const n = ancho ? "64px" : "40px";
  const cols = `${ancho ? "28px" : "20px"} minmax(0,1fr) ${n} ${conAzul ? n + " " : ""}${n} ${ancho ? "64px" : "44px"}`;
  const nros = puestos(tabla, puntosFairPlay);
  const num = (v, color, bold) => <span style={{ fontSize: ancho ? 13 : 12, textAlign: "center", color: v === 0 ? "#d1d5db" : color, fontWeight: bold ? 700 : 600 }}>{v}</span>;
  return (
    <Card>
      <div style={{ display: "grid", gridTemplateColumns: cols, padding: ancho ? "10px 16px" : "9px 14px", background: "#dcfce7", gap: 2 }}>
        <Th>#</Th><Th>Club</Th>
        {(conAzul ? ["🟡", "🔵", "🔴", "Pts"] : ["🟡", "🔴", "Pts"]).map(h => <Th key={h} center>{h}</Th>)}
      </div>
      {tabla.map((club, i) => {
        const pts = puntosFairPlay(club);
        return (
          <div key={club.docId} style={{ display: "grid", gridTemplateColumns: cols, padding: ancho ? "10px 16px" : "10px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center", gap: 2,
            background: nros[i] === 1 ? "#f0fdf4" : "#fff" }}>
            <span style={{ fontSize: ancho ? 13 : 12, color: "#9ca3af" }}>{nros[i]}</span>
            <CeldaClub club={club} ancho={ancho} />
            {num(club.amarillas, "#d97706")}
            {conAzul && num(club.azules, "#1d4ed8")}
            {num(club.rojas, "#dc2626")}
            <span style={{ fontSize: ancho ? 14 : 12, textAlign: "center", fontWeight: 800, color: pts === 0 ? "#15803d" : "#111827" }}>{pts}</span>
          </div>
        );
      })}
      <div style={{ padding: ancho ? "9px 16px" : "7px 14px", fontSize: 11, color: "#6b7280", background: "#f0fdf4" }}>
        Menor puntaje = mejor fair play · Amarilla 1 pt{conAzul ? " · Azul 2 pts" : ""} · Roja 3 pts
      </div>
    </Card>
  );
}

// Goleadores (el cálculo está en utils/goleadores.js, compartido con los flyers del panel)
function TabGoleadores({ partidos, clubes, zona, ligaId, catNombre, ancho, onVerJugador }) {
  const [externos, setExternos] = useState(null); // goles de otros torneos (ver golesDeOtrosTorneos)
  const rutas = zona?.golesZonas || [];

  useEffect(() => {
    if (!rutas.length || !ligaId) { setExternos(null); return; }
    let cancelado = false;
    golesDeOtrosTorneos({ ligaId, rutas, partidos, categorias: [catNombre] })
      .then(x => { if (!cancelado) setExternos(x); }).catch(() => {});
    return () => { cancelado = true; };
  }, [partidos, catNombre]); // eslint-disable-line react-hooks/exhaustive-deps

  const lista = useMemo(() => calcularGoleadores({ partidos, clubes, externos, categoria: catNombre }), [partidos, clubes, externos, catNombre]);

  if (lista.length === 0) return <div style={{ textAlign: "center", padding: 24, color: "#9ca3af", fontSize: 13 }}>Sin goles registrados</div>;
  const conOtros = lista.some(g => g.otros > 0);
  const nros = puestos(lista, g => g.total);
  const color = n => n === 1 ? "#d97706" : n === 2 ? "#6b7280" : n === 3 ? "#b45309" : "#9ca3af";
  const textoOtros = g => [...g.deDonde.entries()].map(([z, c]) => `${c} en ${z}`).join(" · ");
  const cols = conOtros ? "32px minmax(0,1.4fr) minmax(0,1fr) 80px 80px 70px" : "32px minmax(0,1.4fr) minmax(0,1fr) 70px";
  return (
    <Card>
      {ancho ? (
        <div style={{ display: "grid", gridTemplateColumns: cols, gap: 8, padding: "10px 16px", background: "#dcfce7", alignItems: "center" }}>
          <Th>#</Th><Th>Jugador</Th><Th>Club</Th>
          {conOtros && <><Th center>Este torneo</Th><Th center>Otros</Th></>}
          <Th center>Goles</Th>
        </div>
      ) : (
        <div style={{ padding: "9px 14px", background: "#dcfce7" }}>
          <span style={{ fontWeight: 700, fontSize: 13, color: "#111827" }}>Tabla de goleadores</span>
        </div>
      )}
      {lista.map((g, i) => {
        const club = clubes.find(c => c.docId === g.clubId);
        const click = onVerJugador && g.jugadorId ? () => onVerJugador({ nombre: g.nombre, clubId: g.clubId, jugadorId: g.jugadorId }) : undefined;
        if (ancho) return (
          <div key={i} onClick={click} style={{ display: "grid", gridTemplateColumns: cols, gap: 8, padding: "10px 16px", borderTop: "1px solid #f0fdf4", alignItems: "center", cursor: click ? "pointer" : "default" }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: color(nros[i]) }}>{nros[i]}</span>
            <span style={{ fontSize: 13, fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.nombre}</span>
            {club ? <CeldaClub club={club} ancho /> : <span style={{ fontSize: 12, color: "#9ca3af" }}>—</span>}
            {conOtros && <>
              <span style={{ fontSize: 13, textAlign: "center", color: "#374151" }}>{g.aca}</span>
              <span title={textoOtros(g)} style={{ fontSize: 13, textAlign: "center", color: g.otros ? "#374151" : "#d1d5db" }}>{g.otros}</span>
            </>}
            <span style={{ textAlign: "center" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "#f0fdf4", borderRadius: 20, padding: "3px 11px" }}>
                <span style={{ fontSize: 12 }}>⚽</span><span style={{ fontSize: 14, fontWeight: 800, color: "#111827" }}>{g.total}</span>
              </span>
            </span>
          </div>
        );
        return (
          <div key={i} onClick={click}
            style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i > 0 ? "1px solid #f0fdf4" : "none", cursor: click ? "pointer" : "default" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: color(nros[i]), width: 16, textAlign: "center" }}>{nros[i]}</span>
            <Escudo club={club} size={28} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.nombre}</div>
              <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {club?.nombre || "—"}{g.otros > 0 && <span> · {g.aca} acá + {textoOtros(g)}</span>}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4, background: "#f0fdf4", borderRadius: 20, padding: "3px 10px", flexShrink: 0 }}>
              <span style={{ fontSize: 12 }}>⚽</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#111827" }}>{g.total}</span>
            </div>
            {click && <span style={{ fontSize: 12, color: "#9ca3af" }}>›</span>}
          </div>
        );
      })}
      {conOtros && (
        <div style={{ padding: ancho ? "9px 16px" : "7px 14px", fontSize: 11, color: "#6b7280", background: "#f0fdf4" }}>
          Se suman los goles de: {rutas.map(r => r.nombre).join(", ")}.
        </div>
      )}
    </Card>
  );
}

// Goleadores de una copa por club: los goles de los grupos y del play off (rondas publicadas)
function TabGoleadoresCopaClub({ zonaRef, zona, categorias, clubes, ligaId, ancho, onVerJugador }) {
  const [partidos, setPartidos] = useState(null);
  const [catSel, setCatSel] = useState("");
  useEffect(() => {
    if (!categorias.length) return;
    const tipoPlayoff = zona.tipoPlayoff || "club";
    partidosDeZona(zonaRef, categorias, tipoPlayoff, { soloPublicadas: true })
      .then(setPartidos).catch(() => setPartidos([]));
    setCatSel(prev => prev || categorias[0].docId);
  }, [categorias]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!partidos) return <Spinner />;
  const deCat = partidos.filter(p => p.catId === catSel);
  const cat = categorias.find(c => c.docId === catSel);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {categorias.length > 1 && (ancho ? (
        <Card style={{ padding: "10px 14px" }}>
          <FilaBotones etiqueta="Categoría">
            {categorias.map(c => <Chip key={c.docId} activo={catSel === c.docId} onClick={() => setCatSel(c.docId)}>{c.nombre}</Chip>)}
          </FilaBotones>
        </Card>
      ) : (
        <select value={catSel} onChange={e => setCatSel(e.target.value)} style={{ ...estiloSelect, width: "100%" }}>
          {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
        </select>
      ))}
      <TabGoleadores key={catSel} partidos={deCat} clubes={clubes} zona={zona} ligaId={ligaId} catNombre={cat?.nombre || ""} ancho={ancho}
        onVerJugador={onVerJugador ? j => onVerJugador({ ...j, partidos: deCat }) : undefined} />
      <div style={{ fontSize: 11, color: "#9ca3af", padding: "0 4px" }}>Incluye los goles de los grupos y del play off.</div>
    </div>
  );
}

function TabVallas({ partidos, clubes, ancho }) {
  const tabla = useMemo(() => {
    return clubes.map(club => {
      const jugados = partidos.filter(p => p.jugado && !p.esLibre && (p.localId === club.docId || p.visitanteId === club.docId));
      let gc = 0, enCero = 0;
      jugados.forEach(p => {
        const recibidos = p.localId === club.docId ? (p.golesVisitante ?? 0) : (p.golesLocal ?? 0);
        gc += recibidos;
        if (recibidos === 0) enCero++;
      });
      return { ...club, pj: jugados.length, gc, enCero };
    }).sort((a, b) => a.gc - b.gc || b.pj - a.pj || a.nombre.localeCompare(b.nombre));
  }, [partidos, clubes]);

  if (clubes.length === 0) return null;
  const n = ancho ? "72px" : "40px";
  const cols = `${ancho ? "28px" : "20px"} minmax(0,1fr) ${n} ${n} ${ancho ? n + " " : ""}${ancho ? "72px" : "46px"}`;
  const nros = puestos(tabla, c => `${c.gc}|${c.pj}`);
  return (
    <Card>
      <div style={{ display: "grid", gridTemplateColumns: cols, padding: ancho ? "10px 16px" : "9px 14px", background: "#dcfce7", gap: 2 }}>
        <Th>#</Th><Th>Club</Th>
        {(ancho ? ["PJ", "GC", "Valla invicta", "Prom"] : ["PJ", "GC", "Prom"]).map(h => <Th key={h} center>{h}</Th>)}
      </div>
      {tabla.map((club, i) => {
        const prom = club.pj > 0 ? (club.gc / club.pj).toFixed(1) : "—";
        const fs = ancho ? 13 : 12;
        return (
          <div key={club.docId} style={{ display: "grid", gridTemplateColumns: cols, padding: ancho ? "10px 16px" : "10px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center", gap: 2,
            background: nros[i] === 1 ? "#f0fdf4" : "#fff" }}>
            <span style={{ fontSize: fs, color: "#9ca3af" }}>{nros[i]}</span>
            <CeldaClub club={club} ancho={ancho} />
            <span style={{ fontSize: fs, textAlign: "center", color: "#374151" }}>{club.pj}</span>
            <span style={{ fontSize: ancho ? 14 : 12, textAlign: "center", fontWeight: 800, color: nros[i] === 1 ? "#15803d" : "#111827" }}>{club.gc}</span>
            {ancho && <span style={{ fontSize: fs, textAlign: "center", color: "#374151" }}>{club.enCero}</span>}
            <span style={{ fontSize: fs, textAlign: "center", color: "#374151" }}>{prom}</span>
          </div>
        );
      })}
      <div style={{ padding: ancho ? "9px 16px" : "7px 14px", fontSize: 11, color: "#6b7280", background: "#f0fdf4" }}>
        GC = goles recibidos{ancho ? " · Valla invicta = partidos sin recibir goles" : ""} · Prom = promedio por partido
      </div>
    </Card>
  );
}

// Sancionados: se calcula con el fixture al día (la fecha libre no cuenta; la postergada
// sí, y hasta que se juegue no se cumple). Los partidos de play off cuentan como fechas
// siguientes y se nombran por su ronda ("Semifinal (ida)").
const TIPO_SANCION = {
  roja:      { texto: "Roja",                      icono: "🟥" },
  amarillas: { texto: "Acumulación de amarillas",  icono: "🟨" },
  arrastre:  { texto: "Viene de otro torneo",      icono: "⏭️" },
};
function TabSancionados({ zonaRef, zona, categorias, clubes, ancho }) {
  const [partidos,  setPartidos]  = useState([]);
  const [lista,     setLista]     = useState([]);
  const [cargando,  setCargando]  = useState(true);
  const [filtroClub, setFiltroClub] = useState("");
  const [filtroCat,  setFiltroCat]  = useState("");

  useEffect(() => {
    if (!categorias.length) return;
    const tipoPlayoff = ["copa_club", "elim_club"].includes(zona.tipo) ? (zona.tipoPlayoff || "club") : null;
    Promise.all([partidosDeZona(zonaRef, categorias, tipoPlayoff), getDocs(collection(zonaRef, "suspensiones"))])
      .then(([ps, snap]) => {
        const visibles = zona.sancionesVisibles || VISIBLES_POR_DEFECTO;   // se elige en Reglas
        const items = snap.docs.map(d => ({ docId: d.id, ...d.data() }))
          .filter(s => visibles.includes(claseDe(s)))
          // Las descartadas y las que se dieron por cumplidas a mano no se muestran
          .filter(s => !s.descartada && !(s.cumplida && s.modoCumplida !== "auto"))
          .map(s => ({ ...s, est: calcularSuspension(ps, s) }))
          .filter(s => s.est.sinFixture ? !s.cumplida : !s.est.cumplida)
          .sort((a, b) => (a.est.vuelve ?? 0) - (b.est.vuelve ?? 0) || (a.jugadorNombre || "").localeCompare(b.jugadorNombre || ""));
        setPartidos(ps);
        setLista(items);
      })
      .catch(() => {})
      .finally(() => setCargando(false));
  }, [categorias]); // eslint-disable-line react-hooks/exhaustive-deps

  if (cargando) return <Spinner />;
  if (lista.length === 0) return <div style={{ textAlign: "center", padding: 28, color: "#9ca3af", fontSize: 13 }}>Sin sancionados</div>;

  const club = s => clubes.find(c => c.docId === s.clubId) || { nombre: s.clubNombre };
  const clubesCon = [...new Map(lista.map(s => [s.clubId, club(s).nombre || s.clubNombre])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const conOtros = lista.some(s => esDeTodoElClub(s) || s.modo);   // hay algo más que jugadores por fechas
  const nomCat = s => esDeTodoElClub(s) ? "Todo el club" : categorias.find(c => c.docId === s.categoriaId)?.nombre || s.categoriaNombre || "";
  const catsCon = [...new Map(lista.filter(s => !esDeTodoElClub(s)).map(s => [s.categoriaId, nomCat(s)])).entries()];
  const filtrada = lista.filter(s => (!filtroClub || s.clubId === filtroClub) && (!filtroCat || esDeTodoElClub(s) || s.categoriaId === filtroCat));

  // Qué fechas no juega (tachadas las que ya cumplió) y cuándo vuelve
  function datos(s) {
    const nom = j => nombreFecha(partidos, s, j);
    const faltan = new Set((s.est.faltan || []).map(f => f.jornada));
    const fechas = (s.est.fechas || []).map(j => ({ j, texto: nom(j), cumplida: !s.est.sinFixture && !faltan.has(j), postergada: (s.est.faltan || []).some(f => f.jornada === j && f.postergado) }));
    const sinMas = !s.est.sinFixture && !s.est.completa ? (Number(s.cantidadFechas) || 1) - fechas.length : 0;
    const vuelve = sinMas > 0 ? null : nom(s.est.vuelve);
    const p = partidos.find(x => (esDeTodoElClub(s) || x.catId === s.categoriaId) && x.jornada === s.est.vuelve && (x.localId === s.clubId || x.visitanteId === s.clubId));
    const dia = sinMas > 0 ? "" : ((!esDeTodoElClub(s) && p?.fechaReprogramada) || p?.fecha || "");
    return { fechas, sinMas, vuelve, dia };
  }
  const tipo = s => esDeTodoElClub(s) ? { texto: claseDe(s) === "directivo" ? cargoDe(s) : "", icono: <Ic n={CLASES[claseDe(s)].icono} /> } : TIPO_SANCION[s.origen?.tipo] || { texto: "Sanción", icono: "🚫" };
  // El motivo se muestra solo en directivos, público y club
  const motivo = s => esDeTodoElClub(s) && s.motivo ? <div style={{ fontSize: 11, color: "#6b7280", lineHeight: 1.4 }}>{s.motivo}</div> : null;
  const sancion = (s, d) => s.modo === "dia" ? "Suspensión por tiempo" : s.modo === "anotada" ? "Sin suspensión" : noJuega(d);
  const cuando = (s, d) => s.modo === "anotada" ? null : s.modo === "dia"
    ? <span style={{ fontSize: 11, fontWeight: 700, color: "#92400e", background: "#fef3c7", padding: "3px 9px", borderRadius: 20, whiteSpace: "nowrap" }}>Hasta el {s.hastaDia.split("-").reverse().join("/")}</span>
    : vuelveChip(d);
  // "Fechas 2 y 4" si son todas fechas comunes; si hay play off, cada una con su nombre
  const noJuega = ({ fechas, sinMas }) => {
    const comunes = fechas.length > 0 && fechas.every(f => /^Fecha \d+$/.test(f.texto));
    return (
    <>
      {comunes && (fechas.length > 1 ? "Fechas " : "Fecha ")}
      {fechas.map((f, i) => (
        <span key={f.j}>
          {i > 0 && (i === fechas.length - 1 && !sinMas ? " y " : ", ")}
          <span style={f.cumplida ? { textDecoration: "line-through", color: "#9ca3af" } : { fontWeight: 600, color: "#111827" }}
            title={f.cumplida ? "Ya la cumplió" : f.postergada ? "Partido postergado: la cumple cuando se juegue" : undefined}>
            {comunes ? f.j : f.texto}{f.postergada ? " (postergada)" : ""}
          </span>
        </span>
      ))}
      {sinMas > 0 && <span style={{ color: "#b45309", fontWeight: 600 }}>{fechas.length ? " y " : ""}{sinMas === 1 ? "1 fecha más" : `${sinMas} fechas más`}</span>}
    </>
    );
  };
  const vuelveChip = d => (
    <span style={{ fontSize: 11, fontWeight: 700, color: d.vuelve ? "#166534" : "#92400e", background: d.vuelve ? "#dcfce7" : "#fef3c7", padding: "3px 9px", borderRadius: 20, whiteSpace: "nowrap" }}>
      {d.vuelve ? <>Vuelve: {d.vuelve}{d.dia ? ` · ${diaCorto(d.dia)}` : ""}</> : "Sin fecha todavía"}
    </span>
  );

  const filtros = (clubesCon.length > 1 || catsCon.length > 1) && (ancho ? (
    <Card style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
      {clubesCon.length > 1 && (
        <FilaBotones etiqueta="Club">
          <Chip activo={!filtroClub} onClick={() => setFiltroClub("")}>Todos</Chip>
          {clubesCon.map(([id, n]) => <Chip key={id} activo={filtroClub === id} onClick={() => setFiltroClub(id)}>{n}</Chip>)}
        </FilaBotones>
      )}
      {catsCon.length > 1 && (
        <FilaBotones etiqueta="Categoría">
          <Chip activo={!filtroCat} onClick={() => setFiltroCat("")}>Todas</Chip>
          {catsCon.map(([id, n]) => <Chip key={id} activo={filtroCat === id} onClick={() => setFiltroCat(id)}>{n}</Chip>)}
        </FilaBotones>
      )}
    </Card>
  ) : (
    <div style={{ display: "flex", gap: 8 }}>
      {clubesCon.length > 1 && (
        <select value={filtroClub} onChange={e => setFiltroClub(e.target.value)} style={{ ...estiloSelect, flex: 1, minWidth: 0 }}>
          <option value="">Todos los clubes</option>
          {clubesCon.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
      )}
      {catsCon.length > 1 && (
        <select value={filtroCat} onChange={e => setFiltroCat(e.target.value)} style={{ ...estiloSelect, flex: 1, minWidth: 0 }}>
          <option value="">Todas las categorías</option>
          {catsCon.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
      )}
    </div>
  ));

  const cols = "minmax(0,1.3fr) minmax(0,1fr) 90px minmax(0,1.6fr) 170px";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {filtros}
      <Card>
        <div style={{ padding: ancho ? "11px 18px" : "9px 14px", background: "#dcfce7", display: "flex", alignItems: "center", gap: 6 }}>
          <span>🚫</span>
          <span style={{ fontWeight: 700, fontSize: 13, color: "#111827", flex: 1 }}>Sancionados</span>
          <span style={{ fontSize: 11, color: "#166534", background: "#bbf7d0", padding: "2px 8px", borderRadius: 20 }}>{filtrada.length}</span>
        </div>
        {ancho && (
          <div style={{ display: "grid", gridTemplateColumns: cols, gap: 10, padding: "8px 18px", fontSize: 10, fontWeight: 700, color: "#166534", textTransform: "uppercase", letterSpacing: 0.4, borderBottom: "1px solid #f0fdf4" }}>
            <span>{conOtros ? "Sancionado" : "Jugador"}</span><span>Club</span><span>Categoría</span><span>{conOtros ? "Sanción" : "No juega"}</span><span>Vuelve</span>
          </div>
        )}
        {filtrada.length === 0 && <div style={{ padding: 18, textAlign: "center", color: "#9ca3af", fontSize: 13 }}>Sin sancionados con este filtro</div>}
        {filtrada.map((s, i) => {
          const d = datos(s), t = tipo(s), c = club(s);
          if (ancho) return (
            <div key={s.docId} style={{ display: "grid", gridTemplateColumns: cols, gap: 10, alignItems: "center", padding: "11px 18px", borderTop: i > 0 ? "1px solid #f0fdf4" : "none" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.jugadorNombre}</div>
                <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1 }}>{t.icono} {t.texto}</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                <Escudo club={c} size={22} />
                <span style={{ fontSize: 12, color: "#374151", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</span>
              </div>
              <span style={{ fontSize: 12, color: "#374151" }}>{nomCat(s)}</span>
              <span style={{ fontSize: 12, color: "#374151", lineHeight: 1.5 }}>{sancion(s, d)}{motivo(s)}</span>
              <span>{cuando(s, d)}</span>
            </div>
          );
          return (
            <div key={s.docId} style={{ padding: "11px 14px", borderTop: i > 0 ? "1px solid #f0fdf4" : "none", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Escudo club={c} size={28} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.jugadorNombre}</div>
                  <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {c.nombre}{nomCat(s) ? ` · ${nomCat(s)}` : ""}
                  </div>
                </div>
                <span style={{ fontSize: 10, color: "#6b7280", whiteSpace: "nowrap" }}>{t.icono} {t.texto}</span>
              </div>
              <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>{!s.modo && (claseDe(s) === "directivo" ? "No dirige: " : esDeTodoElClub(s) ? "Cumple en: " : "No juega: ")}{sancion(s, d)}{motivo(s)}</div>
              {s.modo !== "anotada" && <div>{cuando(s, d)}</div>}
            </div>
          );
        })}
      </Card>
      <div style={{ fontSize: 11, color: "#9ca3af", padding: "0 4px", lineHeight: 1.5 }}>
        La fecha libre no cuenta. Si un partido se posterga, {conOtros ? "se cumple" : "el jugador lo cumple"} cuando se juegue. Las fechas tachadas ya las cumplió.
      </div>
    </div>
  );
}

// ── Vista partido ─────────────────────────────────────────────────────────────
// Goles y tarjetas de un equipo, ordenados: el que hizo más goles arriba; tarjetas rojas,
// azules y amarillas. El refuerzo se marca; el gol en contra no es de un jugador.
const ORDEN_TARJETA = { roja: 0, azul: 1, amarilla: 2 };
function esRefuerzo(item, refuerzos) {
  return !!item.jugadorId && (refuerzos || []).some(r => r.docId === item.jugadorId);
}
const hayEventosDe = (lista, equipo) => (lista || []).some(x => x.equipo === equipo);

// Goleadores debajo del resultado: los del local a la izquierda, los del visitante a la derecha.
// total: { local, visitante } del resultado, para cuando no se muestran los nombres
function GolesPartido({ goles, refuerzos, claro, fs = 13, total }) {
  const cfg = useContext(CfgCtx);
  if (!(goles || []).length) return null;
  const sinNombres = jugadoresEnSitio(cfg) === "no";
  const cuantos = n => n > 0 ? <div style={{ padding: "2px 0" }}>{n} {n === 1 ? "gol" : "goles"}</div> : null;
  const lado = equipo => sinNombres ? cuantos(total[equipo]) : goles.filter(g => g.equipo === equipo)
    .sort((a, b) => (a.enContra ? 1 : 0) - (b.enContra ? 1 : 0) || (b.cantidad || 1) - (a.cantidad || 1))
    .map((g, i) => (
      <div key={i} style={{ padding: "2px 0", fontStyle: g.enContra ? "italic" : "normal", opacity: g.enContra ? 0.8 : 1 }}>
        {g.enContra ? "Gol en contra" : g.nombre}{(g.cantidad || 1) > 1 && <b> x{g.cantidad}</b>}
        {esRefuerzo(g, refuerzos) && <span style={{ fontSize: 10, opacity: 0.75 }}> (refuerzo)</span>}
      </div>
    ));
  return (
    <div style={{ display: "flex", gap: 10, fontSize: fs, lineHeight: 1.35, color: claro ? "#111827" : "rgba(255,255,255,0.94)", overflowWrap: "anywhere" }}>
      <div style={{ flex: 1, minWidth: 0, textAlign: "right" }}>{lado("local")}</div>
      <span title="Goles" style={{ color: claro ? "#166534" : cfg.acento, paddingTop: 2, flexShrink: 0 }}><Icono nombre="pelota" tam={18} /></span>
      <div style={{ flex: 1, minWidth: 0 }}>{lado("visitante")}</div>
    </div>
  );
}
// Tarjetas: igual que los goles, con la tarjeta del lado del medio
function TarjetasPartido({ tarjetas, refuerzos, fs = 13 }) {
  const sinNombres = jugadoresEnSitio(useContext(CfgCtx)) === "no";
  const cuantas = equipo => Object.keys(ORDEN_TARJETA).map(tipo => {
    const n = tarjetas.filter(t => t.equipo === equipo && t.tipo === tipo).length;
    return n > 0 && (
      <div key={tipo} style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0", flexDirection: equipo === "local" ? "row-reverse" : "row" }}>
        <Tarjetita tipo={tipo} tam={14} /><span>{n} {tipo}{n > 1 && (tipo === "azul" ? "es" : "s")}</span>
      </div>
    );
  });
  const lado = equipo => sinNombres ? cuantas(equipo) : tarjetas.filter(t => t.equipo === equipo)
    .sort((a, b) => (ORDEN_TARJETA[a.tipo] ?? 3) - (ORDEN_TARJETA[b.tipo] ?? 3))
    .map((t, i) => (
      <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0", flexDirection: equipo === "local" ? "row-reverse" : "row" }}>
        <Tarjetita tipo={t.tipo} tam={14} />
        <span style={{ minWidth: 0 }}>{t.nombre}{esRefuerzo(t, refuerzos) && <span style={{ fontSize: 10, color: "#6b7280" }}> (refuerzo)</span>}</span>
      </div>
    ));
  return (
    <div style={{ display: "flex", fontSize: fs, lineHeight: 1.35, color: "#111827", overflowWrap: "anywhere" }}>
      <div style={{ flex: 1, minWidth: 0, textAlign: "right", paddingRight: 13, borderRight: "1px solid #dcfce7" }}>{lado("local")}</div>
      <div style={{ flex: 1, minWidth: 0, paddingLeft: 13 }}>{lado("visitante")}</div>
    </div>
  );
}
// Los dos escudos con el resultado (o el día) en el medio
function Enfrentados({ local, visitante, ancho, onVer, children }) {
  const lado = club => {
    const click = onVer && club?.docId ? onVer(club) : null;
    return (
      <div onClick={click || undefined} title={click ? "Ver los partidos del club" : undefined}
        style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center", cursor: click ? "pointer" : "default" }}>
        <EscudoPortada club={club} size={ancho ? 80 : 62} />
        <span style={{ fontSize: ancho ? 16 : 14, fontWeight: 700, lineHeight: 1.2, maxWidth: "100%", overflowWrap: "break-word" }}>{club?.nombre}</span>
        {click && <span style={{ fontSize: 11, color: "rgba(255,255,255,0.6)", marginTop: -3 }}>Ver club ›</span>}
      </div>
    );
  };
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 6, marginTop: 14 }}>
      {lado(local)}
      <div style={{ flexShrink: 0, maxWidth: "36%", textAlign: "center", paddingTop: ancho ? 14 : 7 }}>{children}</div>
      {lado(visitante)}
    </div>
  );
}
const estiloMarcador = ancho => ({ fontSize: ancho ? 52 : 42, fontWeight: 800, lineHeight: 1, whiteSpace: "nowrap" });

// Detalle de un partido. verClub(club): devuelve qué hacer al tocar el escudo, o null si no se puede.
// tabla: la de la categoría (null si no tiene o está oculta). partidos: los de la categoría, para la racha
function VistaPartido({ partido, clubes, onBack, ancho, verClub, arriba, tabla, partidos }) {
  const cfg = useContext(CfgCtx);
  const local     = clubes.find(c => c.docId === partido.localId) || { nombre: partido.localNombre };
  const visitante = clubes.find(c => c.docId === partido.visitanteId) || { nombre: partido.visitanteNombre };
  const cambio = cambioDeDia(partido);
  const normal = partido.jugado && !partido.wo && !partido.perdidoAmbos;
  const hayTarjetas = (partido.tarjetas || []).length > 0;
  useEffect(() => { window.scrollTo(0, 0); }, [partido.docId]);

  // En un interzonal, del rival de la otra zona no están todos los partidos: no se muestra su racha
  const rachas = (partido.esInterzonal ? [local, visitante].filter(c => tabla?.some(f => f.docId === c.docId)) : [local, visitante])
    .filter(c => c.docId).map(c => ({ club: c, ult: partidosDelClub(partidos || [], c.docId).filter(p => p.resultado).slice(-5) })).filter(x => x.ult.length > 0);
  const puestoDe = c => (tabla || []).findIndex(f => f.docId === c.docId);
  const pL = puestoDe(local), pV = puestoDe(visitante);
  const comparar = !partido.jugado && pL >= 0 && pV >= 0 && (tabla[pL].pj > 0 || tabla[pV].pj > 0)
    ? [["Puesto", `${pL + 1}°`, `${pV + 1}°`], ["Puntos", tabla[pL].pts, tabla[pV].pts], ["Partidos jugados", tabla[pL].pj, tabla[pV].pj], ["Goles a favor", tabla[pL].gf, tabla[pV].gf], ["Goles en contra", tabla[pL].gc, tabla[pV].gc]] : null;

  return (
    <div>
      <Portada onBack={onBack} ancho={ancho}
        arriba={[`Fecha ${partido.jornada}`, arriba, partido.esInterzonal ? `Interzonal${partido.interzonal?.zonaNombre ? " · " + partido.interzonal.zonaNombre : ""}` : ""].filter(Boolean).join(" · ")}>
        <Enfrentados local={local} visitante={visitante} ancho={ancho} onVer={verClub}>
          {partido.jugado ? (
            <>
              <div style={estiloMarcador(ancho)}>{partido.perdidoAmbos ? <span style={{ fontSize: "0.72em" }}>W - W</span> : `${partido.golesLocal ?? 0} - ${partido.golesVisitante ?? 0}`}</div>
              <span style={{ display: "inline-block", marginTop: 9, background: "rgba(255,255,255,0.14)", color: cfg.acento, borderRadius: 20, padding: "2px 11px", fontSize: 11, fontWeight: 700 }}>
                {partido.perdidoAmbos ? "Perdido para los dos" : partido.wo ? "W.O." : "Final"}
              </span>
              {partido.fecha && <div style={{ fontSize: 11, color: "rgba(255,255,255,0.65)", marginTop: 6 }}>{diaCorto(partido.fecha)}</div>}
            </>
          ) : (
            <div style={{ paddingTop: 8 }}>
              <div style={{ fontSize: cambio ? 15 : 19, fontWeight: 800, color: cfg.acento, lineHeight: 1.25 }}>{cambio || diaCorto(partido.fecha) || "vs"}</div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,0.65)", marginTop: 4 }}>Por jugar</div>
            </div>
          )}
        </Enfrentados>
        {partido.jugado && partido.wo && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid rgba(255,255,255,0.14)", fontSize: 13, textAlign: "center" }}>
            No se presentó {partido.wo === "local" ? (local?.nombre || "el local") : (visitante?.nombre || "el visitante")}
          </div>
        )}
        {normal && (partido.goles || []).length > 0 && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid rgba(255,255,255,0.14)" }}>
            <GolesPartido goles={partido.goles} refuerzos={partido.refuerzos} fs={ancho ? 14 : 13} total={{ local: partido.golesLocal, visitante: partido.golesVisitante }} />
          </div>
        )}
      </Portada>

      <div style={{ padding: "14px 14px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
        {partido.jugado && hayTarjetas && (
          <div><TituloSeccion>Tarjetas</TituloSeccion><Card style={{ padding: "9px 14px" }}><TarjetasPartido tarjetas={partido.tarjetas} refuerzos={partido.refuerzos} /></Card></div>
        )}
        {normal && !hayTarjetas && <Card style={{ padding: "12px 14px", fontSize: 13, color: "#6b7280", textAlign: "center" }}>Sin tarjetas en este partido</Card>}
        {comparar && (
          <div>
            <TituloSeccion>Cómo llegan</TituloSeccion>
            <Card style={{ padding: "4px 0" }}>
              {comparar.map(([t, a, b]) => (
                <div key={t} style={{ display: "grid", gridTemplateColumns: "1fr 112px 1fr", alignItems: "center", textAlign: "center", padding: "8px 0" }}>
                  <span style={{ fontSize: 16, fontWeight: 800, color: "#111827" }}>{a}</span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: "#6b7280" }}>{t}</span>
                  <span style={{ fontSize: 16, fontWeight: 800, color: "#111827" }}>{b}</span>
                </div>
              ))}
            </Card>
          </div>
        )}
        {rachas.length > 0 && (
          <div>
            <TituloSeccion>Últimos partidos</TituloSeccion>
            <Card>
              {rachas.map(({ club, ult }, i) => (
                <div key={club.docId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i > 0 ? "1px solid #f0fdf4" : "none" }}>
                  <Escudo club={club} size={28} />
                  <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{club.nombre}</span>
                  <span style={{ display: "flex", gap: 4 }}>{ult.map(p => <LetraRes key={p.docId} r={p.resultado} tam={20} />)}</span>
                </div>
              ))}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Bracket público ───────────────────────────────────────────────────────────
function TabBracket({ zonaRef, zona, clubes, categorias }) {
  if (zona.tipo === "copa_club")    return <BracketPorRama zonaRef={zonaRef} clubes={clubes} tipo={zona.tipo} categorias={categorias} />;
  if (zona.tipo === "copa")         return <BracketPorRama zonaRef={zonaRef} clubes={clubes} tipo={zona.tipo} />;
  if (zona.tipo === "copa_cat")     return <BracketPorCat  zonaRef={zonaRef} clubes={clubes} categorias={categorias} />;
  if (zona.tipo === "elim_equipos") return <BracketSimplePublico zonaRef={zonaRef} clubes={clubes} />;
  return null;
}

function BracketPorRama({ zonaRef, clubes, tipo, categorias }) {
  const [ramas,     setRamas]     = useState([]);
  const [ramaSelId, setRamaSelId] = useState(null);
  const [cargando,  setCargando]  = useState(true);

  useEffect(() => {
    getDocs(collection(zonaRef, "ramas"))
      .then(snap => {
        const items = snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
        setRamas(items);
        if (items.length > 0) setRamaSelId(items[0].docId);
      })
      .catch(() => {})
      .finally(() => setCargando(false));
  }, []);

  if (cargando) return <Spinner />;
  if (ramas.length === 0) return <div style={{ textAlign: "center", padding: 24, color: "#9ca3af", fontSize: 13 }}>Sin ramas configuradas</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {ramas.length > 1 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {ramas.map(r => (
            <button key={r.docId} onClick={() => setRamaSelId(r.docId)}
              style={{ padding: "6px 14px", borderRadius: 20, border: ramaSelId === r.docId ? "2px solid #4ade80" : "1.5px solid #dcfce7", background: ramaSelId === r.docId ? "#1a3a2a" : "#fff", color: ramaSelId === r.docId ? "#4ade80" : "#374151", cursor: "pointer", fontSize: 12, fontWeight: ramaSelId === r.docId ? 700 : 500 }}>
              {r.nombre}
            </button>
          ))}
        </div>
      )}
      {ramaSelId && (
        <FasesColumnas
          key={ramaSelId}
          parentRef={doc(collection(zonaRef, "ramas"), ramaSelId)}
          clubes={clubes}
          tipo={tipo}
          categorias={categorias}
        />
      )}
    </div>
  );
}

function BracketSimplePublico({ zonaRef, clubes }) {
  return (
    <FasesColumnas parentRef={zonaRef} clubes={clubes} />
  );
}

function BracketPorCat({ zonaRef, clubes, categorias }) {
  const [catSelId, setCatSelId] = useState(categorias[0]?.docId || "");
  const cfg = useContext(CfgCtx);

  if (categorias.length === 0) return <div style={{ textAlign: "center", padding: 24, color: "#9ca3af", fontSize: 13 }}>Sin categorías</div>;

  const selectArrow = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23166534' stroke-width='1.8' fill='none' stroke-linecap='round'/%3E%3C/svg%3E")`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {categorias.length > 1 && (
        <select value={catSelId} onChange={e => setCatSelId(e.target.value)}
          style={{ width: "100%", background: "#fff", color: "#111827", border: "1.5px solid #dcfce7", borderRadius: 10, padding: "8px 36px 8px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer", outline: "none", appearance: "none", backgroundImage: selectArrow, backgroundRepeat: "no-repeat", backgroundPosition: "right 12px center" }}>
          {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
        </select>
      )}
      {catSelId && (
        <FasesColumnas
          key={catSelId}
          parentRef={doc(collection(zonaRef, "categorias"), catSelId)}
          clubes={clubes}
        />
      )}
    </div>
  );
}

function FasesColumnas({ parentRef, clubes, tipo, categorias }) {
  const [fases,     setFases]     = useState([]);
  const [crucesMap, setCrucesMap] = useState({});
  const [cargando,  setCargando]  = useState(true);

  useEffect(() => {
    async function cargar() {
      try {
        const fasesCol  = collection(parentRef, "fases");
        const fasesSnap = await getDocs(fasesCol);
        const fasesData = fasesSnap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
        const results   = await Promise.all(
          fasesData.map(f =>
            getDocs(collection(doc(fasesCol, f.docId), "cruces"))
              .then(snap => [f.docId, snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))])
          )
        );
        const mapa = {};
        results.forEach(([id, cruces]) => { mapa[id] = cruces; });
        setFases(fasesData);
        setCrucesMap(mapa);
      } catch {}
      setCargando(false);
    }
    cargar();
  }, []);

  if (cargando) return <Spinner />;
  if (fases.length === 0) return <div style={{ textAlign: "center", padding: 24, color: "#9ca3af", fontSize: 13 }}>Sin fases configuradas</div>;

  return (
    <div style={{ overflowX: "auto", paddingBottom: 4 }}>
      <div style={{ display: "flex", gap: 10, minWidth: fases.length * 190 }}>
        {fases.map(fase => (
          <div key={fase.docId} style={{ flex: 1, minWidth: 180, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ background: "#1a3a2a", color: "#4ade80", borderRadius: 10, padding: "8px 12px", textAlign: "center", fontWeight: 700, fontSize: 13 }}>
              {fase.nombre}
            </div>
            {(crucesMap[fase.docId] || []).length === 0 ? (
              <div style={{ background: "#f9fafb", borderRadius: 10, padding: "16px 8px", textAlign: "center", color: "#d1d5db", fontSize: 12 }}>Sin cruces</div>
            ) : (
              (crucesMap[fase.docId] || []).map(cruce => (
                <CruceCardPublico key={cruce.docId} cruce={cruce} fase={fase} clubes={clubes} tipo={tipo} categorias={categorias} />
              ))
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function calcGanadorClub(cruce) {
  let ptL = 0, ptV = 0, gfL = 0, gfV = 0;
  for (const r of Object.values(cruce.catResultados || {})) {
    const gl = r.golL ?? 0, gv = r.golV ?? 0;
    gfL += gl; gfV += gv;
    if (gl > gv) ptL += 3;
    else if (gl < gv) ptV += 3;
    else { ptL += 1; ptV += 1; }
  }
  if (ptL > ptV) return { ganadorId: cruce.localId, ptL, ptV, gfL, gfV };
  if (ptV > ptL) return { ganadorId: cruce.visitanteId, ptL, ptV, gfL, gfV };
  if (gfL > gfV) return { ganadorId: cruce.localId, ptL, ptV, gfL, gfV };
  if (gfV > gfL) return { ganadorId: cruce.visitanteId, ptL, ptV, gfL, gfV };
  if (cruce.catPenalesId) {
    const r = (cruce.catResultados || {})[cruce.catPenalesId];
    if (r) {
      const pl = r.penL ?? 0, pv = r.penV ?? 0;
      if (pl > pv) return { ganadorId: cruce.localId, ptL, ptV, gfL, gfV, pen: { l: pl, v: pv } };
      if (pv > pl) return { ganadorId: cruce.visitanteId, ptL, ptV, gfL, gfV, pen: { l: pl, v: pv } };
    }
  }
  return { ganadorId: null, ptL, ptV, gfL, gfV };
}

function CruceCardPublico({ cruce, fase, clubes, tipo, categorias }) {
  const lClub = clubes.find(c => c.docId === cruce.localId);
  const vClub = clubes.find(c => c.docId === cruce.visitanteId);

  if (tipo === "copa_club") {
    const { ganadorId, ptL, ptV, gfL, gfV, pen } = cruce.jugado ? calcGanadorClub(cruce) : { ganadorId: null, ptL: 0, ptV: 0, gfL: 0, gfV: 0 };
    return (
      <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #dcfce7", overflow: "hidden", boxShadow: sombra }}>
        <ClubFilaBracket club={lClub} nombre={cruce.localNombre} ganador={ganadorId === cruce.localId}
          extra={cruce.jugado ? `${ptL}pts · ${gfL}gf` : null} />
        <div style={{ padding: "3px 10px", background: "#f9fafb", display: "flex", alignItems: "center", gap: 6 }}>
          {cruce.jugado ? (
            <>
              <span style={{ fontSize: 10, color: "#6b7280", flex: 1, textAlign: "center" }}>Puntos totales</span>
              {pen && (
                <span style={{ fontSize: 10, fontWeight: 700, color: "#854d0e", background: "#fef9c3", border: "1px solid #fde047", padding: "1px 5px", borderRadius: 20 }}>
                  Pen {pen.l}–{pen.v}
                </span>
              )}
            </>
          ) : (
            <span style={{ fontSize: 11, color: "#9ca3af", flex: 1, textAlign: "center" }}>Pendiente</span>
          )}
        </div>
        <ClubFilaBracket club={vClub} nombre={cruce.visitanteNombre} ganador={ganadorId === cruce.visitanteId}
          extra={cruce.jugado ? `${ptV}pts · ${gfV}gf` : null} />
      </div>
    );
  }

  let ganadorId = null;
  if (cruce.jugado) {
    if (cruce.hayPenales) {
      ganadorId = (cruce.penalesLocal ?? 0) > (cruce.penalesVisitante ?? 0) ? cruce.localId : cruce.visitanteId;
    } else if (fase.idaYVuelta) {
      const tL = (cruce.golesLocal ?? 0) + (cruce.golesLocalVuelta ?? 0);
      const tV = (cruce.golesVisitante ?? 0) + (cruce.golesVisitanteVuelta ?? 0);
      if (tL > tV) ganadorId = cruce.localId;
      else if (tV > tL) ganadorId = cruce.visitanteId;
    } else {
      if ((cruce.golesLocal ?? 0) > (cruce.golesVisitante ?? 0)) ganadorId = cruce.localId;
      else if ((cruce.golesVisitante ?? 0) > (cruce.golesLocal ?? 0)) ganadorId = cruce.visitanteId;
    }
  }

  return (
    <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #dcfce7", overflow: "hidden", boxShadow: sombra }}>
      <ClubFilaBracket club={lClub} nombre={cruce.localNombre} ganador={ganadorId === cruce.localId} />
      <div style={{ padding: "3px 10px", background: "#f9fafb", display: "flex", alignItems: "center", gap: 6 }}>
        {cruce.jugado ? (
          <>
            {fase.idaYVuelta ? (
              <span style={{ fontSize: 10, color: "#6b7280", flex: 1 }}>
                {cruce.golesLocal ?? "—"}–{cruce.golesVisitante ?? "—"} · {cruce.golesLocalVuelta ?? "—"}–{cruce.golesVisitanteVuelta ?? "—"}
              </span>
            ) : cruce.perdidoAmbos ? (
              <span style={{ fontSize: 12, fontWeight: 700, color: "#dc2626", flex: 1, textAlign: "center", letterSpacing: 1 }}>
                W - W
              </span>
            ) : (
              <span style={{ fontSize: 12, fontWeight: 700, color: "#111827", flex: 1, textAlign: "center", letterSpacing: 1 }}>
                {cruce.golesLocal} — {cruce.golesVisitante}
              </span>
            )}
            {cruce.hayPenales && (
              <span style={{ fontSize: 10, fontWeight: 700, color: "#854d0e", background: "#fef9c3", border: "1px solid #fde047", padding: "1px 5px", borderRadius: 20, flexShrink: 0 }}>
                Pen {cruce.penalesLocal}–{cruce.penalesVisitante}
              </span>
            )}
          </>
        ) : (
          <span style={{ fontSize: 11, color: "#9ca3af", flex: 1, textAlign: "center" }}>Pendiente</span>
        )}
      </div>
      <ClubFilaBracket club={vClub} nombre={cruce.visitanteNombre} ganador={ganadorId === cruce.visitanteId} />
    </div>
  );
}

function ClubFilaBracket({ club, nombre, ganador, extra }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 10px", background: ganador ? "#f0fdf4" : "#fff" }}>
      <Escudo club={club} size={18} />
      <span style={{ fontSize: 11, fontWeight: ganador ? 700 : 400, color: ganador ? "#166534" : "#374151", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {club?.nombre || nombre}
      </span>
      {extra && <span style={{ fontSize: 10, color: "#6b7280", flexShrink: 0 }}>{extra}</span>}
      {ganador && <span style={{ fontSize: 10, color: "#166534" }}>✓</span>}
    </div>
  );
}

// ── Fixture Copa Clubs: Grupo → Categoría → Fecha ────────────────────────────
function TabFixtureCopaClub({ zonaRef, grupos, clubes, categorias, onVerPartido, ancho }) {
  const [grupoSelId, setGrupoSelId] = useState(grupos[0]?.id || "");
  const [catSelId,   setCatSelId]   = useState(categorias[0]?.docId || "");
  const [partidos,   setPartidos]   = useState([]);
  const [sanciones,  setSanciones]  = useState([]);
  const [cargando,   setCargando]   = useState(false);

  // Si los props llegan vacíos al montar (carga async), inicializar los selectores cuando lleguen
  useEffect(() => {
    if (!catSelId && categorias.length > 0) setCatSelId(categorias[0].docId);
  }, [categorias]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!grupoSelId && grupos.length > 0) setGrupoSelId(grupos[0].id);
  }, [grupos]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!catSelId || !grupoSelId) return;
    setCargando(true);
    Promise.all([
      leerPartidosCategoria(zonaRef, catSelId),
      getDoc(doc(collection(zonaRef, "categorias"), catSelId)).then(d => d.data()?.sanciones || []).catch(() => []),
    ])
      .then(([todos, sanc]) => { setPartidos(todos.filter(p => p.grupoId === grupoSelId)); setSanciones(sanc); })
      .finally(() => setCargando(false));
  }, [catSelId, grupoSelId]); // eslint-disable-line react-hooks/exhaustive-deps

  const arriba = ancho ? (
    <>
      {grupos.length > 1 && (
        <FilaBotones etiqueta="Grupo">
          {grupos.map(g => <Chip key={g.id} activo={g.id === grupoSelId} onClick={() => setGrupoSelId(g.id)}>{g.nombre}</Chip>)}
        </FilaBotones>
      )}
      {categorias.length > 1 && (
        <FilaBotones etiqueta="Categoría">
          {categorias.map(c => <Chip key={c.docId} activo={c.docId === catSelId} onClick={() => setCatSelId(c.docId)}>{c.nombre}</Chip>)}
        </FilaBotones>
      )}
    </>
  ) : (
    <>
      {grupos.length > 1 && (
        <select value={grupoSelId} onChange={e => setGrupoSelId(e.target.value)} style={estiloSelect}>
          {grupos.map(g => <option key={g.id} value={g.id}>{g.nombre}</option>)}
        </select>
      )}
      {categorias.length > 1 && (
        <select value={catSelId} onChange={e => setCatSelId(e.target.value)} style={estiloSelect}>
          {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
        </select>
      )}
    </>
  );

  if (cargando) return <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>{ancho ? <Card style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8 }}>{arriba}</Card> : arriba}<Spinner /></div>;
  const detalleCopa = [categorias.find(c => c.docId === catSelId)?.nombre, grupos.length > 1 ? grupos.find(g => g.id === grupoSelId)?.nombre : ""].filter(Boolean).join(" · ");
  return <FechasFixture key={grupoSelId + "|" + catSelId} partidos={partidos} clubes={clubes} onVerPartido={p => onVerPartido(p, { catId: catSelId, grupoId: grupoSelId, partidos, sanciones })} ancho={ancho} arriba={arriba} detalle={detalleCopa} />;
}

// ── Tablas Copa Clubs: Categoría → Tabla por Grupo ────────────────────────────
function TabTablasCopaClub({ zonaRef, zona, grupos, clubes, categorias, ancho, todos }) {
  const mostrarGeneral = zona.tablaGeneralActiva && zona.tablaGeneralVisible;
  const opciones = [
    ...categorias.map(c => ({ id: c.docId, tipo: "cat", label: c.nombre })),
    ...(mostrarGeneral ? [{ id: "__general__", tipo: "general", label: "Tabla General" }] : []),
  ];
  const [selId,    setSelId]    = useState(opciones[0]?.id || "");
  const [partidos, setPartidos] = useState([]);
  const [sanciones, setSanciones] = useState([]);
  const [cargando, setCargando] = useState(false);

  const pV    = zona.puntosPorVictoria ?? 3;
  const pVGen = zona.tablaGeneralPuntosVictoria ?? 3;

  const selectArrow = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23166534' stroke-width='1.8' fill='none' stroke-linecap='round'/%3E%3C/svg%3E")`;
  const selStyle = { width: "100%", background: "#fff", color: "#111827", border: "1.5px solid #dcfce7", borderRadius: 10, padding: "8px 36px 8px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer", outline: "none", appearance: "none", backgroundImage: selectArrow, backgroundRepeat: "no-repeat", backgroundPosition: "right 12px center" };

  useEffect(() => { if (selId) cargarPartidos(); }, [selId]);

  async function cargarPartidos() {
    setCargando(true);
    try {
      if (selId === "__general__") {
        const catIds = zona.tablaGeneralCategorias || [];
        const results = await Promise.all(
          catIds.map(catId =>
            leerPartidosCategoria(zonaRef, catId)
          )
        );
        setPartidos(results.flat());
        setSanciones(zona.tablaGeneralSanciones || []);
      } else {
        const catRef = doc(collection(zonaRef, "categorias"), selId);
        const [lista, catSnap] = await Promise.all([
            leerPartidosCategoria(zonaRef, catRef.id),
            getDoc(catRef),
          ]);
          setPartidos(lista);
        setSanciones(catSnap.data()?.sanciones || []);
      }
    } finally {
      setCargando(false);
    }
  }

  const pVActivo = selId === "__general__" ? pVGen : pV;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {opciones.length > 1 && (ancho ? (
        <Card style={{ padding: "10px 14px" }}>
          <FilaBotones etiqueta="Categoría">
            {opciones.map(o => <Chip key={o.id} activo={o.id === selId} onClick={() => setSelId(o.id)}>{o.label}</Chip>)}
          </FilaBotones>
        </Card>
      ) : (
        <select value={selId} onChange={e => setSelId(e.target.value)} style={selStyle}>
          {opciones.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      ))}
      {cargando ? <Spinner /> : grupos.map(grupo => {
        const grupoClubs    = (grupo.clubes || []).map(id => clubes.find(c => c.docId === id)).filter(Boolean);
        const grupoPartidos = partidos.filter(p => p.grupoId === grupo.id);
        return (
          <div key={grupo.id}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>{grupo.nombre}</div>
            <TabPosiciones clubes={grupoClubs} partidos={grupoPartidos} sanciones={sanciones} pV={pVActivo} pE={zona.puntosPorEmpate ?? 1} criterios={zona.criteriosDesempate} colores={coloresDeZona(zona)} esResumen={selId === "__general__"} ancho={ancho} todos={todos}
              detalle={[opciones.find(o => o.id === selId)?.label, grupos.length > 1 ? grupo.nombre : ""].filter(Boolean).join(" · ")} />
          </div>
        );
      })}
    </div>
  );
}

// ── Vista zona ────────────────────────────────────────────────────────────────
// Ícono de cada pestaña (y nombre corto, para que en el celular entren todas)
const ICONO_TAB = { Posiciones: "tabla", Tablas: "tabla", Fixture: "fixture", "Fair Play": "manos", Goleadores: "pelota", Vallas: "valla", Sancionados: "tarjeta", Llaves: "llaves", "Play Off": "llaves" };
const CORTO_TAB = { Sancionados: "Sanciones" };
const TABS_LIGA      = ["Posiciones", "Fixture", "Fair Play", "Goleadores", "Vallas", "Sancionados"];
const TABS_COPA      = ["Llaves", "Posiciones", "Fixture", "Goleadores", "Sancionados"];
const TABS_COPA_CLUB = ["Fixture", "Tablas", "Play Off", "Goleadores", "Sancionados"];
const TABS_ELIM      = ["Llaves", "Sancionados"];
const TABS_ELIM_CLUB = ["Play Off", "Goleadores"];

function VistaZona({ liga, temporada, competencia, zona, onBack }) {
  const cfg       = useContext(CfgCtx);
  const esCopa     = zona.tipo !== "liga";
  const esElim     = zona.tipo === "copa_cat" || zona.tipo === "elim_equipos";
  const esCopaClub = zona.tipo === "copa_club";
  const esElimClub = zona.tipo === "elim_club";
  const [clubes,             setClubes]             = useState([]);
  const [clubesTodos,        setClubesTodos]        = useState([]);   // de toda la competencia (rivales interzonales)
  const [categorias,         setCategorias]         = useState([]);   // con tabla visible, para Tablas/Posiciones
  const [categoriasFixture,  setCategoriasFixture]  = useState([]);   // todas las participantes, para Fixture
  // "Tabla oculta" (categoriasVisibilidad = false) esconde solo la tabla: el fixture y los resultados se ven igual
  const [catSel,             setCatSel]             = useState(null);
  const [partidos,   setPartidos]   = useState([]);
  const [sanciones,  setSanciones]  = useState([]);
  const [cargando,   setCargando]   = useState(false);
  const [tab,          setTab]          = useState(esElimClub ? "Play Off" : esCopaClub ? "Fixture" : esCopa ? "Llaves" : "Posiciones");
  const [partidoSel,   setPartidoSel]   = useState(null);
  const [clubSel,      setClubSel]      = useState(null);
  const [seccionClub,  setSeccionClub]  = useState("Partidos"); // qué botón está abierto en la vista del club
  const [datosCopa,    setDatosCopa]    = useState(null);       // copa por clubes: { catId, grupoId, partidos, sanciones } del partido abierto
  const [goleadorSel,  setGoleadorSel]  = useState(null); // { nombre, clubId, jugadorId, partidos }
  const [jugadorSel,   setJugadorSel]   = useState(null); // desde la vista del club
  const posicionClub = useRef(0);
  const ancho = useAncho();

  const zonaRef = doc(db, "ligas", liga.docId, "temporadas", temporada.docId, "competencias", competencia.docId, "zonas", zona.docId);
  const compRef = doc(db, "ligas", liga.docId, "temporadas", temporada.docId, "competencias", competencia.docId);

  useEffect(() => {
    async function cargar() {
      const [cs, cats] = await Promise.all([
        getDocs(collection(compRef, "clubes")),
        getDocs(collection(compRef, "categorias")),
      ]);
      const allClubes = cs.docs.map(d => ({ docId: d.id, ...d.data() }));
      setClubesTodos(allClubes);
      // Para copa_club mostrar todos los clubes que están en algún grupo
      const grupos = zona.grupos || [];
      if (esCopaClub) {
        const gruposClubIds = new Set(grupos.flatMap(g => g.clubes || []));
        setClubes(allClubes.filter(c => gruposClubIds.has(c.docId)));
      } else {
        const partIds = zona.clubesParticipantes;
        setClubes(partIds?.length ? allClubes.filter(c => partIds.includes(c.docId)) : allClubes);
      }

      const allCats  = cats.docs.map(d => ({ docId: d.id, ...d.data() }));
      const catPart  = zona.categoriasParticipantes;
      const catVis   = zona.categoriasVisibilidad || {};
      const catsZona = catPart?.length ? allCats.filter(c => catPart.includes(c.docId)) : allCats;
      const catsConVis = sortCategorias(catsZona.map(c => ({ ...c, visible: catVis[c.docId] ?? (c.visible ?? true) })));
      const catsData   = catsConVis.filter(c => c.visible);
      setCategoriasFixture(catsConVis); // todas las participantes (para el fixture)
      setCategorias(catsData);          // solo con tabla visible (para Tablas/Posiciones)

      if (!esCopaClub && !esElimClub) {
        // En liga y copa de equipos se elige entre todas las categorías (las de tabla oculta muestran solo resultados)
        const elegibles = esElim ? catsData : catsConVis;
        if (elegibles.length > 0) {
          setCatSel(elegibles[0].docId);
          if (!elegibles[0].visible && !esCopa) setTab("Fixture");
        } else if (zona.tablaGeneralActiva && zona.tablaGeneralVisible) {
          setCatSel("__general__");
        } else if (zona.tablaAcumuladaActiva && zona.tablaAcumuladaVisible) {
          setCatSel("__acumulada__");
        }
      }
    }
    cargar();
  }, []);

  // Carga de partidos (solo para no copa_club / no elim_club)
  useEffect(() => {
    if (!catSel || esCopaClub || esElimClub) return;
    async function cargarPartidos() {
      setCargando(true);
      try {
        if (catSel === "__general__") {
          const catIds = zona.tablaGeneralCategorias || [];
          const results = await Promise.all(
            catIds.map(catId =>
              leerPartidosCategoria(zonaRef, catId)
            )
          );
          setPartidos(results.flat());
          setSanciones(zona.tablaGeneralSanciones || []);
        } else if (catSel === "__acumulada__") {
          const zonaIds = zona.tablaAcumuladaZonas || [];
          const results = await Promise.all(
            zonaIds.flatMap(zId =>
              categorias.map(cat => {
                const zRef   = doc(collection(compRef, "zonas"), zId);
                return leerPartidosCategoria(zRef, cat.docId).catch(() => []);
              })
            )
          );
          setPartidos(results.flat());
          setSanciones(zona.tablaAcumuladaSanciones || []);
        } else {
          const catRef = doc(collection(zonaRef, "categorias"), catSel);
          const [lista, catSnap] = await Promise.all([
            leerPartidosCategoria(zonaRef, catRef.id),
            getDoc(catRef),
          ]);
          setPartidos(lista);
          setSanciones(catSnap.data()?.sanciones || []);
        }
      } finally {
        setCargando(false);
      }
    }
    cargarPartidos();
  }, [catSel]);

  const mostrarGeneral   = zona.tablaGeneralActiva   && zona.tablaGeneralVisible;
  const mostrarAcumulada = zona.tablaAcumuladaActiva && zona.tablaAcumuladaVisible;
  const catsSelector = esElim ? categorias : categoriasFixture;
  const opciones = [
    ...sortCategorias(catsSelector).map(c => ({ id: c.docId, label: c.nombre })),
    ...(mostrarGeneral   ? [{ id: "__general__",  label: "Tabla General"   }] : []),
    ...(mostrarAcumulada ? [{ id: "__acumulada__", label: "Tabla Acumulada" }] : []),
  ];
  const esResumen    = catSel === "__general__" || catSel === "__acumulada__";
  const ocultas      = zona.pestanasOcultas || [];   // las que se apagaron en Reglas
  const tabsBase     = (esElimClub ? TABS_ELIM_CLUB
    : esCopaClub ? TABS_COPA_CLUB.filter(t => t !== "Play Off" || zona.playoffPublicado)
    : esElim ? TABS_ELIM : esCopa ? TABS_COPA : TABS_LIGA).filter(t => !ocultas.includes(t));
  const sinTabla     = !esCopaClub && !esElimClub && !esResumen && categoriasFixture.some(c => c.docId === catSel && !c.visible);
  const tabsVisibles = (!esCopaClub && !esElimClub && esResumen) ? ["Posiciones"]
    : sinTabla ? tabsBase.filter(t => t !== "Posiciones") : tabsBase;
  const pV = catSel === "__general__" ? (zona.tablaGeneralPuntosVictoria ?? 3) : (zona.puntosPorVictoria ?? 3);
  // Ancho: en la compu, las pestañas que ya tienen su versión para la computadora se ensanchan
  const anchoMax = !ancho ? 480 : partidoSel || clubSel || goleadorSel ? 820 : ANCHO_PESTANA[tab] ? ANCHO_PESTANA[tab] : 480;
  const enCaja = hijo => <div style={{ maxWidth: anchoMax, width: "100%", margin: "0 auto" }}>{hijo}</div>;

  const irAClub = c => { posicionClub.current = 0; setSeccionClub("Partidos"); setPartidoSel(null); setGoleadorSel(null); setJugadorSel(null); setClubSel(c); };
  const desdeClub = abrir => x => { posicionClub.current = window.scrollY; abrir(x); };
  const nombreCat = id => categoriasFixture.find(c => c.docId === id)?.nombre || "";
  // Desde Goleadores se abre la tarjeta del jugador, salvo que la liga no muestre a los jugadores
  const verGoleador = jugadoresEnSitio(cfg) === "no" ? undefined : setGoleadorSel;
  // La tabla para el puesto y los puntos. Con "Tabla oculta" no se calcula: tampoco se cuentan acá.
  const tablaDe = () => {
    const comun = { pV, pE: zona.puntosPorEmpate ?? 1, criterios: zona.criteriosDesempate };
    if (esCopaClub) {
      const grupo = (zona.grupos || []).find(g => g.id === datosCopa?.grupoId);
      if (!grupo || !categorias.some(c => c.docId === datosCopa.catId)) return null;
      return calcularTabla({ clubes: clubes.filter(c => (grupo.clubes || []).includes(c.docId)), partidos: datosCopa.partidos, sanciones: datosCopa.sanciones, ...comun });
    }
    if (esElim || esElimClub || sinTabla) return null;
    return calcularTabla({ clubes, partidos, sanciones, ...comun });
  };
  // Desde el partido se puede ir a la vista de un club de la zona (no en las copas por club)
  const verClub = !esCopaClub && !esElimClub && !esResumen
    ? c => clubes.some(x => x.docId === c.docId) ? () => irAClub(c) : null : undefined;
  if (partidoSel) return enCaja(<VistaPartido partido={partidoSel} clubes={clubesTodos.length ? clubesTodos : clubes} onBack={() => setPartidoSel(null)}
    ancho={ancho} verClub={verClub} tabla={esResumen ? null : tablaDe()} partidos={esResumen ? [] : esCopaClub ? datosCopa?.partidos : partidos}
    arriba={nombreCat(esCopaClub ? datosCopa?.catId : esResumen ? partidoSel.catId : catSel)} />);
  if (goleadorSel || jugadorSel) {
    const suyos = goleadorSel?.partidos || partidos;
    const catId = esResumen ? null : esCopaClub || esElimClub ? suyos[0]?.catId : catSel;
    const comun = {
      partidos: suyos, clubes: clubesTodos.length ? clubesTodos : clubes, ligaId: liga.docId, ancho,
      arriba: [esResumen ? opciones.find(o => o.id === catSel)?.label : nombreCat(catId), zona.nombre].filter(Boolean).join(" · "),
      actual: { temporadaId: temporada.docId, competenciaId: competencia.docId, zonaId: esResumen ? null : zona.docId, catId, partidos: suyos },
      onVerPartido: p => { setDatosCopa(esCopaClub ? { catId, grupoId: p.grupoId, partidos: suyos.filter(x => !x.esPlayoff && x.grupoId === p.grupoId), sanciones: [] } : null); setPartidoSel(p); },
    };
    return enCaja(goleadorSel
      ? <VistaGoleadorPerfil nombre={goleadorSel.nombre} clubId={goleadorSel.clubId} jugadorId={goleadorSel.jugadorId} onBack={() => setGoleadorSel(null)} {...comun} />
      : <VistaJugador jugador={jugadorSel} onBack={() => setJugadorSel(null)} {...comun} />);
  }
  if (clubSel) {
    return enCaja(
      <VistaEquipo
        club={clubSel} ligaId={liga.docId}
        catId={esResumen ? null : catSel}
        partidos={partidos} clubes={clubesTodos.length ? clubesTodos : clubes}
        onBack={() => setClubSel(null)} ancho={ancho} tabla={tablaDe()} onVerPartido={desdeClub(setPartidoSel)} onVerJugador={desdeClub(setJugadorSel)} posicion={posicionClub}
        seccion={seccionClub} setSeccion={setSeccionClub}
        arriba={[opciones.find(o => o.id === catSel)?.label, zona.nombre].filter(Boolean).join(" · ")}
      />
    );
  }

  // La franja de color de arriba ocupa todo el ancho; el contenido va centrado
  const datosCompartir = { titulo: zona.nombre, subtitulo: competencia.nombre,
    detalle: esCopaClub || esElimClub ? "" : (opciones.find(o => o.id === catSel)?.label || "") };
  return (
    <CompartirCtx.Provider value={datosCompartir}>
    <div style={{ maxWidth: anchoMax > 480 ? "none" : 480, margin: "0 auto" }}>
      <div style={{ background: cfg.color, position: "sticky", top: 0, zIndex: 10 }}>
        <div style={{ padding: "13px 16px 0", maxWidth: anchoMax, margin: "0 auto", boxSizing: "border-box" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <button onClick={onBack} style={{ background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)", color: "#bbf7d0", borderRadius: 10, padding: "5px 11px", cursor: "pointer", fontSize: 14 }}>←</button>
            <div>
              <div style={{ color: "#fff", fontSize: 14, fontWeight: 700 }}>{zona.nombre}</div>
              <div style={{ color: "rgba(255,255,255,0.55)", fontSize: 11, marginTop: 1 }}>{competencia.nombre}</div>
            </div>
          </div>
          {/* Selector de categoría en header — solo para no copa_club / no elim_club */}
          {!esCopaClub && !esElimClub && opciones.length > 1 && !esElim && (ancho && anchoMax > 480 ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, paddingBottom: 10 }}>
              {opciones.map(o => {
                const sel = o.id === catSel;
                return (
                  <button key={o.id} onClick={() => {
                    const oculta = categoriasFixture.some(c => c.docId === o.id && !c.visible);
                    setCatSel(o.id);
                    if (oculta || (o.id === "__general__" || o.id === "__acumulada__")) setTab(oculta ? "Fixture" : "Posiciones");
                  }} style={{ padding: "5px 13px", borderRadius: 20, cursor: "pointer", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap",
                    border: sel ? `1px solid ${cfg.acento}` : "1px solid rgba(255,255,255,0.25)",
                    background: sel ? cfg.acento : "rgba(255,255,255,0.08)", color: sel ? cfg.color : "#fff" }}>
                    {o.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div style={{ paddingBottom: 8 }}>
              <select
                value={catSel || ""}
                onChange={e => {
                  const id = e.target.value;
                  const oculta = categoriasFixture.some(c => c.docId === id && !c.visible);
                  setCatSel(id);
                  // Se queda en la pestaña en la que estaba (la tabla oculta muestra solo el fixture)
                  if (oculta || id === "__general__" || id === "__acumulada__") setTab(oculta ? "Fixture" : "Posiciones");
                }}
                style={{
                  width: "100%", background: "rgba(255,255,255,0.12)", color: "#fff",
                  border: "1.5px solid rgba(255,255,255,0.25)", borderRadius: 10,
                  padding: "7px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer",
                  outline: "none", appearance: "none",
                  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='${encodeURIComponent(cfg.acento)}' stroke-width='1.8' fill='none' stroke-linecap='round'/%3E%3C/svg%3E")`,
                  backgroundRepeat: "no-repeat", backgroundPosition: "right 12px center",
                  paddingRight: 36,
                }}
              >
                {opciones.map(o => (
                  <option key={o.id} value={o.id} style={{ background: cfg.color, color: "#fff" }}>{o.label}</option>
                ))}
              </select>
            </div>
          ))}
          {/* En la compu, el ícono al lado del nombre; en el celular, el nombre abajo y entran todas */}
          <div style={{ display: "flex", margin: ancho ? 0 : "0 -12px" }}>
            {tabsVisibles.map(t => (
              <button key={t} onClick={() => setTab(t)} aria-label={t} aria-current={tab === t ? "page" : undefined} style={{
                display: "flex", alignItems: "center", justifyContent: "center", border: "none", cursor: "pointer", whiteSpace: "nowrap",
                ...(ancho ? { gap: 6, padding: "8px 11px", fontSize: 12 } : { flex: 1, minWidth: 0, flexDirection: "column", gap: 3, padding: "4px 0 7px", fontSize: 10.5 }),
                fontWeight: tab === t ? 700 : 500, background: "transparent",
                color: tab === t ? cfg.acento : "rgba(255,255,255,0.7)",
                borderBottom: tab === t ? `2px solid ${cfg.acento}` : "2px solid transparent",
              }}><Icono nombre={ICONO_TAB[t]} tam={ancho ? 18 : 21} />{(!ancho && CORTO_TAB[t]) || t}</button>
            ))}
          </div>
        </div>
      </div>
      <div style={{ padding: anchoMax > 480 ? "18px 14px" : 14, maxWidth: anchoMax, margin: "0 auto", boxSizing: "border-box" }}>
        {/* Copa por club: tabs manejados internamente */}
        {esCopaClub && tab === "Fixture" && (
          <TabFixtureCopaClub
            zonaRef={zonaRef}
            grupos={zona.grupos || []}
            clubes={clubesTodos.length ? clubesTodos : clubes}
            categorias={categoriasFixture.length ? categoriasFixture : categorias}
            onVerPartido={(p, datos) => { setDatosCopa(datos); setPartidoSel(p); }}
            ancho={ancho}
          />
        )}
        {esCopaClub && tab === "Tablas" && (
          <TabTablasCopaClub
            zonaRef={zonaRef}
            zona={zona}
            grupos={zona.grupos || []}
            clubes={clubes}
            categorias={categorias}
            ancho={ancho}
            todos={clubesTodos}
          />
        )}
        {(esCopaClub || esElimClub) && tab === "Play Off" && (
          <TabPlayOffCopaClub zonaRef={zonaRef} zona={zona} clubes={clubesTodos.length ? clubesTodos : clubes} categorias={categorias} ancho={ancho} />
        )}
        {(esCopaClub || esElimClub) && tab === "Goleadores" && (
          <TabGoleadoresCopaClub zonaRef={zonaRef} zona={zona} categorias={categoriasFixture} ligaId={liga.docId} ancho={ancho}
            clubes={esCopaClub ? clubes : (clubesTodos.length ? clubesTodos : clubes)} onVerJugador={verGoleador} />
        )}
        {esCopaClub && tab === "Sancionados" && <TabSancionados zonaRef={zonaRef} zona={zona} categorias={categoriasFixture} clubes={clubesTodos.length ? clubesTodos : clubes} ancho={ancho} />}

        {/* Todos los demás tipos */}
        {!esCopaClub && !esElimClub && (cargando ? <Spinner /> : (
          <>
            {tab === "Posiciones" && (
              <TabPosiciones
                clubes={clubes} todos={clubesTodos} partidos={partidos} sanciones={sanciones} pV={pV} ancho={ancho}
                pE={zona.puntosPorEmpate ?? 1} criterios={zona.criteriosDesempate} colores={coloresDeZona(zona)}
                onVerEquipo={catSel !== "__general__" ? irAClub : undefined}
                esResumen={esResumen}
              />
            )}
            {tab === "Llaves" && <TabBracket zonaRef={zonaRef} zona={zona} clubes={clubes} categorias={categorias} />}
            {tab === "Fixture" && <TabFixture partidos={partidos} clubes={clubesTodos.length ? clubesTodos : clubes} onVerPartido={setPartidoSel} ancho={ancho} />}
            {tab === "Fair Play"   && <TabFairPlay partidos={partidos} clubes={clubes} ancho={ancho} />}
            {tab === "Goleadores"  && <TabGoleadores partidos={partidos} clubes={clubes} zona={zona} ligaId={liga.docId} catNombre={categoriasFixture.find(c => c.docId === catSel)?.nombre || ""} ancho={ancho} onVerJugador={verGoleador} />}
            {tab === "Vallas"      && <TabVallas partidos={partidos} clubes={clubes} ancho={ancho} />}
            {tab === "Sancionados" && <TabSancionados zonaRef={zonaRef} zona={zona} categorias={categoriasFixture} clubes={clubesTodos.length ? clubesTodos : clubes} ancho={ancho} />}
          </>
        ))}
      </div>
    </div>
    </CompartirCtx.Provider>
  );
}

// ── Play Off Copa Club (público) ──────────────────────────────────────────────
// Usa las mismas cuentas que el panel (admin/playoff.js): quién pasa, global,
// goles a favor y penales. Cada copa se ve en Lista o en Llave; arranca en la
// vista que eligió el panel y la gente la puede cambiar.
function TabPlayOffCopaClub({ zonaRef, zona, clubes, categorias, ancho }) {
  const [tieneClub, setTieneClub]       = useState(false);
  const [catIds, setCatIds]             = useState([]);
  const [vistaActiva, setVistaActiva]   = useState(null); // "club" | "categoria"
  const [catSelId, setCatSelId]         = useState("");
  const [verificado, setVerificado]     = useState(false);

  useEffect(() => {
    // Re-verificar cuando cambia la lista de categorías (el primer render puede
    // ocurrir con categorias=[] si la pestaña Play Off es la inicial, como en elim_club)
    setVerificado(false);
    let cancelado = false;
    const conRamaPublicada = async copasRef => {
      const copasSnap = await getDocs(copasRef);
      for (const copaDoc of copasSnap.docs) {
        const ramasSnap = await getDocs(collection(copaDoc.ref, "ramas"));
        if (ramasSnap.docs.some(r => r.data().publicada)) return true;
      }
      return false;
    };
    (async () => {
      const hayClub = await conRamaPublicada(collection(zonaRef, "playoffCopas")).catch(() => false);
      // Se itera sobre las categorías conocidas (los documentos de playoffCategorias son implícitos)
      const ids = (await Promise.all(categorias.map(async cat =>
        (await conRamaPublicada(collection(doc(collection(zonaRef, "playoffCategorias"), cat.docId), "copas")).catch(() => false)) ? cat.docId : null
      ))).filter(Boolean);
      if (cancelado) return;
      setTieneClub(hayClub);
      setCatIds(ids);
      if (ids.length > 0) setCatSelId(prev => prev || ids[0]);
      setVistaActiva(prev => prev || (hayClub ? "club" : ids.length ? "categoria" : null));
      setVerificado(true);
    })();
    return () => { cancelado = true; };
  }, [categorias]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!verificado) return <Spinner />;
  if (!tieneClub && !catIds.length) {
    return <div style={{ padding: 24, textAlign: "center", color: "#9ca3af", fontSize: 14 }}>Sin play off publicado aún</div>;
  }
  const nombreCat = id => categorias.find(c => c.docId === id)?.nombre || id;
  const pE = zona.puntosPorEmpate ?? 1;
  const grupos = zona.tipo === "copa_club" ? (zona.grupos || []) : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {(tieneClub && catIds.length > 0 || (vistaActiva === "categoria" && catIds.length > 1)) && (
        <Card style={{ padding: ancho ? "10px 14px" : "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          {tieneClub && catIds.length > 0 && (
            <FilaBotones etiqueta="Play off">
              <Chip activo={vistaActiva === "club"} onClick={() => setVistaActiva("club")}>Por club</Chip>
              <Chip activo={vistaActiva === "categoria"} onClick={() => setVistaActiva("categoria")}>Por categoría</Chip>
            </FilaBotones>
          )}
          {vistaActiva === "categoria" && catIds.length > 1 && (ancho ? (
            <FilaBotones etiqueta="Categoría">
              {catIds.map(id => <Chip key={id} activo={catSelId === id} onClick={() => setCatSelId(id)}>{nombreCat(id)}</Chip>)}
            </FilaBotones>
          ) : (
            <select value={catSelId} onChange={e => setCatSelId(e.target.value)} style={{ ...estiloSelect, width: "100%" }}>
              {catIds.map(id => <option key={id} value={id}>{nombreCat(id)}</option>)}
            </select>
          ))}
        </Card>
      )}

      {vistaActiva === "club" && (
        <CopasPlayOffPublico key="club" copasRef={collection(zonaRef, "playoffCopas")} clubes={clubes} grupos={grupos} ancho={ancho}
          modo={{ esModoClub: true, pV: zona.puntosPorVictoria ?? 3, pE }} />
      )}
      {vistaActiva === "categoria" && catSelId && (
        <CopasPlayOffPublico key={catSelId} copasRef={collection(doc(collection(zonaRef, "playoffCategorias"), catSelId), "copas")}
          clubes={clubes} grupos={grupos} ancho={ancho} modo={{ esModoClub: false }} />
      )}
    </div>
  );
}

const origenPO = (p, lado) => p[lado === "local" ? "origenLocal" : "origenVisitante"] || null;

function CopasPlayOffPublico({ copasRef, clubes, grupos, modo, ancho }) {
  const [copas, setCopas]               = useState([]);
  const [ramasPorCopa, setRamasPorCopa] = useState({});
  const [cargando, setCargando]         = useState(true);
  const [detalle, setDetalle]           = useState(null); // { partido, pierna, clubLocal, clubVisitante }

  useEffect(() => {
    (async () => {
      try {
        const copasSnap = await getDocs(copasRef);
        const copasData = copasSnap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden || 0) - (b.orden || 0));
        const mapa = {};
        await Promise.all(copasData.map(async copa => {
          const ramasSnap = await getDocs(collection(doc(copasRef, copa.docId), "ramas"));
          mapa[copa.docId] = ramasSnap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden || 0) - (b.orden || 0));
        }));
        setCopas(copasData);
        setRamasPorCopa(mapa);
      } catch (_) { /* colección vacía */ }
      setCargando(false);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (cargando) return <Spinner />;
  const publicadas = id => (ramasPorCopa[id] || []).filter(r => r.publicada);
  const copasConRamas = copas.filter(c => publicadas(c.docId).length > 0);
  if (copasConRamas.length === 0) return <div style={{ padding: 24, textAlign: "center", color: "#9ca3af", fontSize: 14 }}>Sin play off publicado aún</div>;

  const abrir = (p, pierna, nombre) => {
    const vuelta = pierna === "vuelta";
    const cL = clubes.find(c => c.docId === (vuelta ? p.visitanteId : p.localId));
    const cV = clubes.find(c => c.docId === (vuelta ? p.localId : p.visitanteId));
    setDetalle({ partido: p, pierna, clubLocal: cL, clubVisitante: cV, nombre });
  };

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {copasConRamas.map(copa => (
          <CopaPublica key={copa.docId} copa={copa} ramas={publicadas(copa.docId)} todas={ramasPorCopa[copa.docId] || []}
            clubes={clubes} grupos={grupos} modo={modo} ancho={ancho} onAbrir={abrir} />
        ))}
      </div>
      {detalle && (
        <DetallePartidoClubModal partido={detalle.partido} pierna={detalle.pierna}
          clubLocal={detalle.clubLocal} clubVisitante={detalle.clubVisitante} nombre={detalle.nombre} pV={modo.pV} pE={modo.pE} onCerrar={() => setDetalle(null)} />
      )}
    </>
  );
}

function CopaPublica({ copa, ramas, todas, clubes, grupos, modo, ancho, onAbrir }) {
  const cfg = useContext(CfgCtx);
  const [vista, setVista] = useState(copa.vista === "llave" ? "llave" : "lista");
  const [enLlave, setEnLlave] = useState(null); // { rama, p }
  const ctx = { ...modo, grupos, ramas: todas };
  const nombre = (rama, p) => nombreCruce(todas, rama.docId, p.id);
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
        <div style={{ flex: 1, fontWeight: 800, fontSize: ancho ? 17 : 15, color: cfg.color }}>🏆 {copa.nombre}</div>
        <div style={{ display: "flex", background: "#fff", border: "1px solid #dcfce7", borderRadius: 10, padding: 2 }}>
          {[["lista", "Lista"], ["llave", "Llave"]].map(([v, t]) => (
            <button key={v} onClick={() => setVista(v)}
              style={{ border: "none", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer",
                background: vista === v ? cfg.color : "transparent", color: vista === v ? "#fff" : cfg.color }}>{t}</button>
          ))}
        </div>
      </div>

      {vista === "llave" ? (
        <Card style={{ padding: ancho ? "14px 16px" : "12px 10px" }}>
          <LlavePublica ramas={ramas} ctx={ctx} clubes={clubes} ancho={ancho} onAbrir={(rama, p) => setEnLlave({ rama, p })} />
          <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 8 }}>Tocá un cruce para ver los partidos.</div>
        </Card>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {ramas.map(rama => (
            <Card key={rama.docId}>
              <div style={{ padding: ancho ? "10px 16px" : "9px 14px", background: "#dcfce7", fontWeight: 700, fontSize: 13, color: "#166534" }}>{rama.nombre}</div>
              <div style={{ padding: ancho ? 12 : 10, display: "grid", gridTemplateColumns: ancho && (rama.partidos || []).length > 1 ? "1fr 1fr" : "1fr", gap: 10 }}>
                {(rama.partidos || []).map(p => (
                  <CrucePublico key={p.id} p={p} nombre={nombre(rama, p)} ctx={ctx} clubes={clubes} ancho={ancho} onAbrir={onAbrir} />
                ))}
                {!(rama.partidos || []).length && <div style={{ fontSize: 12, color: "#9ca3af" }}>Sin cruces todavía</div>}
              </div>
            </Card>
          ))}
        </div>
      )}

      {enLlave && (
        <div onClick={() => setEnLlave(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 150, display: "flex", alignItems: ancho ? "center" : "flex-end", justifyContent: "center" }}>
          <div onClick={e => e.stopPropagation()} style={{ background: "#f9fafb", borderRadius: ancho ? 16 : "16px 16px 0 0", width: "100%", maxWidth: 480, maxHeight: "85vh", overflow: "auto", padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 6 }}>
              <button onClick={() => setEnLlave(null)} style={{ background: "none", border: "none", fontSize: 18, color: "#9ca3af", cursor: "pointer" }}>✕</button>
            </div>
            <CrucePublico p={enLlave.p} nombre={nombre(enLlave.rama, enLlave.p)} ctx={ctx} clubes={clubes} ancho={false} onAbrir={onAbrir} />
          </div>
        </div>
      )}
    </div>
  );
}

// Nombre de un lado del cruce: el club, o de dónde sale ("Ganador Semifinal 1", "2º Grupo B")
// Si el panel todavía no completó el cruce, el ganador/perdedor se calcula acá.
function ladoPO(p, lado, ctx, clubes) {
  const o = origenPO(p, lado);
  const id = p[lado + "Id"] || (o && (o.tipo === "ganador" || o.tipo === "perdedor") ? clubDeOrigen(o, ctx) : null) || "";
  const club = id ? clubes.find(c => c.docId === id) : null;
  const nom = club?.nombre || (id && p[lado + "Nombre"]) || textoOrigen(origenPO(p, lado), ctx) || p[lado + "Nombre"] || "A definir";
  return { id, club, nom };
}

function CrucePublico({ p, nombre, ctx, clubes, ancho, onAbrir }) {
  const r = resultadoCruce(p, ctx);
  const L = ladoPO(p, "local", ctx, clubes), V = ladoPO(p, "visitante", ctx, clubes);
  const ganador = r.completo && r.ganadorId ? (r.ganadorId === L.id ? L : V) : null;
  let detalle = "";
  if (ganador) {
    if (r.pen) detalle = `por penales ${r.pen.l}-${r.pen.v}${r.pen.cat ? ` en ${r.pen.cat}` : ""}`;
    else if (ctx.esModoClub && r.l === r.v) detalle = `por goles a favor (${r.gfL}-${r.gfV})`;
    else if (p.idaVuelta) detalle = ctx.esModoClub ? `global ${r.l}-${r.v} pts` : `global ${r.l}-${r.v}`;
  }
  return (
    <div style={{ background: "#fff", borderRadius: 10, border: "1px solid #e5e7eb", overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "6px 10px", background: "#f9fafb", borderBottom: "1px solid #f3f4f6", fontSize: 10, fontWeight: 700, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.4 }}>
        {nombre}{p.idaVuelta ? " · ida y vuelta" : ""}
      </div>
      <PiernaPublica p={p} pierna="ida" L={L} V={V} ctx={ctx} ganadorId={ganador?.id} ancho={ancho}
        onClick={p.jugado ? () => onAbrir(p, "ida", nombre) : null} />
      {p.idaVuelta && <>
        <div style={{ height: 1, background: "#f3f4f6" }} />
        <PiernaPublica p={p} pierna="vuelta" L={L} V={V} ctx={ctx} ganadorId={ganador?.id} ancho={ancho}
          onClick={p.jugadoVuelta ? () => onAbrir(p, "vuelta", nombre) : null} />
      </>}
      {ganador && (
        <div style={{ padding: "7px 10px", fontSize: 12, fontWeight: 700, color: "#166534", background: "#f0fdf4", borderTop: "1px solid #dcfce7" }}>
          ✓ Pasa {ganador.nom}{detalle && <span style={{ fontWeight: 500, color: "#4b5563" }}> · {detalle}</span>}
        </div>
      )}
      {p.idaVuelta && r.empezado && !r.completo && (
        <div style={{ padding: "6px 10px", fontSize: 11, color: "#6b7280", borderTop: "1px solid #f3f4f6" }}>
          Global: {L.nom} {r.l} - {r.v} {V.nom}{ctx.esModoClub ? " (pts)" : ""}
        </div>
      )}
    </div>
  );
}

function PiernaPublica({ p, pierna, L, V, ctx, ganadorId, ancho, onClick }) {
  const vuelta = pierna === "vuelta";
  const [A, B] = vuelta ? [V, L] : [L, V];   // A juega de local en esta pierna
  const jugado = vuelta ? p.jugadoVuelta : p.jugado;
  const fecha = textoDia(vuelta ? p.diaVuelta : p.dia, vuelta ? p.horaVuelta : p.hora, vuelta ? p.canchaVuelta : p.cancha);

  // Marcador de cada lado: [principal, abajo/costado]
  let mA = null, mB = null, nota = "";
  if (jugado && ctx.esModoClub) {
    const cr = vuelta ? p.catResultadosVuelta : p.catResultados;
    const t = puntosPierna(cr, ctx.pV, ctx.pE);
    const pen = Object.values(cr || {}).find(x => x.tienePenales && x.penalesLocal != null);
    mA = { v: t.a, gf: t.gfA, pen: pen?.penalesLocal };
    mB = { v: t.b, gf: t.gfB, pen: pen?.penalesVisitante };
    if (pen) nota = `penales en ${pen.nombre || "una categoría"}`;
  } else if (jugado) {
    const conPen = vuelta ? p.tienePenalesVuelta : p.tienePenales;
    mA = { v: vuelta ? p.golesLocalVuelta : p.golesLocal, pen: conPen ? (vuelta ? p.penalesLocalVuelta : p.penalesLocal) : null };
    mB = { v: vuelta ? p.golesVisitanteVuelta : p.golesVisitante, pen: conPen ? (vuelta ? p.penalesVisitanteVuelta : p.penalesVisitante) : null };
  }
  const estiloNom = lado => ({
    fontSize: 13, fontWeight: ganadorId && ganadorId === lado.id ? 800 : 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
    color: !lado.id ? "#9ca3af" : ganadorId && ganadorId === lado.id ? "#166534" : ganadorId ? "#6b7280" : "#111827", fontStyle: lado.id ? "normal" : "italic",
  });
  const pie = (p.idaVuelta || fecha || nota) && (
    <div style={{ fontSize: 11, color: "#6b7280", marginTop: 5 }}>
      {p.idaVuelta && <b style={{ fontWeight: 600 }}>{vuelta ? "Vuelta" : "Ida"}</b>}
      {p.idaVuelta && fecha && " · "}{fecha}
      {nota && <span style={{ color: "#9ca3af" }}>{(p.idaVuelta || fecha) ? " · " : ""}{nota}</span>}
    </div>
  );
  const flecha = onClick && <span style={{ fontSize: 13, color: "#9ca3af", flexShrink: 0 }}>›</span>;

  // Celular (y modal de la llave): un club por renglón con su resultado a la derecha
  if (!ancho) {
    const marcador = m => m && (
      <span style={{ display: "flex", alignItems: "baseline", gap: 6, flexShrink: 0 }}>
        {m.pen != null && <span style={{ fontSize: 10, color: "#6b7280" }}>pen {m.pen}</span>}
        {m.gf != null && <span style={{ fontSize: 10, color: "#6b7280" }}>GF {m.gf}</span>}
        <span style={{ fontWeight: 800, fontSize: 15, minWidth: 20, textAlign: "right", color: "#111827" }}>{m.v}</span>
      </span>
    );
    return (
      <div onClick={onClick || undefined} style={{ padding: "9px 10px", cursor: onClick ? "pointer" : "default", display: "flex", gap: 6, alignItems: "center" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          {[[A, mA], [B, mB]].map(([lado, m], i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Escudo club={lado.club} size={24} />
              <div style={{ ...estiloNom(lado), flex: 1, minWidth: 0 }}>{lado.nom}</div>
              {marcador(m)}
            </div>
          ))}
          {!jugado && !fecha && <div style={{ fontSize: 11, color: "#9ca3af" }}>Por jugar</div>}
          {jugado && ctx.esModoClub && <div style={{ fontSize: 10, color: "#9ca3af", textAlign: "right" }}>puntos</div>}
          {pie}
        </div>
        {flecha}
      </div>
    );
  }

  const centro = !jugado ? <span style={{ fontSize: 12, color: "#9ca3af" }}>vs</span> : (
    <div style={{ textAlign: "center", lineHeight: 1.25 }}>
      <div style={{ fontWeight: 800, fontSize: 16, color: "#111827" }}>{mA.v} - {mB.v}{ctx.esModoClub && <span style={{ fontSize: 10, fontWeight: 600, color: "#6b7280" }}> pts</span>}</div>
      {ctx.esModoClub && <div style={{ fontSize: 10, color: "#6b7280" }}>GF {mA.gf} - {mB.gf}</div>}
      {mA.pen != null && <div style={{ fontSize: 10, color: "#6b7280" }}>({mA.pen}-{mB.pen} pen)</div>}
    </div>
  );
  return (
    <div onClick={onClick || undefined} style={{ padding: "9px 12px", cursor: onClick ? "pointer" : "default" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Escudo club={A.club} size={28} />
        <div style={{ ...estiloNom(A), flex: 1, minWidth: 0 }}>{A.nom}</div>
        <div style={{ minWidth: 70, display: "flex", justifyContent: "center" }}>{centro}</div>
        <div style={{ ...estiloNom(B), flex: 1, minWidth: 0, textAlign: "right" }}>{B.nom}</div>
        <Escudo club={B.club} size={28} />
        {flecha}
      </div>
      {pie && <div style={{ textAlign: "center" }}>{pie}</div>}
    </div>
  );
}

// Llave: una columna por ronda; cada cruce a la altura de los que le dan sus clubes.
const LLP = { W: 186, H: 66, GX: 40, GY: 14, TOP: 26 };
function LlavePublica({ ramas, ctx, clubes, ancho, onAbrir }) {
  const W = ancho ? LLP.W : 156;
  const pos = {};
  const cajas = [];
  let previa = [];
  ramas.forEach((rama, c) => {
    let libre = LLP.TOP;
    const actual = rama.partidos || [];
    const ys = [];
    actual.forEach((p, i) => {
      const feeders = [p.origenLocal, p.origenVisitante].filter(o => o?.tipo === "ganador").map(o => pos[o.partidoId]).filter(Boolean);
      const par = previa.length === actual.length * 2 ? [previa[2 * i], previa[2 * i + 1]] : null;
      let y = feeders.length ? feeders.reduce((s, f) => s + f.y, 0) / feeders.length : par ? (par[0] + par[1]) / 2 : libre;
      if (y < libre) y = libre;
      ys.push(y);
      pos[p.id] = { x: c * (W + LLP.GX), y };
      cajas.push({ p, rama, x: c * (W + LLP.GX), y });
      libre = y + LLP.H + LLP.GY;
    });
    previa = ys;
  });
  const lineas = [];
  for (const { p, x, y } of cajas) {
    for (const o of [p.origenLocal, p.origenVisitante]) {
      const f = o?.tipo === "ganador" && pos[o.partidoId];
      if (!f) continue;
      const x1 = f.x + W, y1 = f.y + LLP.H / 2, y2 = y + LLP.H / 2, xm = x1 + LLP.GX / 2;
      lineas.push(`M${x1} ${y1} H${xm} V${y2} H${x}`);
    }
  }
  if (!cajas.length) return <div style={{ fontSize: 13, color: "#9ca3af" }}>Todavía no hay cruces.</div>;
  const alto = Math.max(...cajas.map(c => c.y + LLP.H)) + 4;
  const largo = Math.max(W, ramas.length * (W + LLP.GX) - LLP.GX);
  return (
    <div className="tabs-scroll" style={{ overflowX: "auto", scrollbarWidth: "none", msOverflowStyle: "none" }}>
      <div style={{ position: "relative", width: largo, height: alto, margin: ancho ? "0 auto" : 0 }}>
        <svg width={largo} height={alto} style={{ position: "absolute", left: 0, top: 0 }}>
          {lineas.map((d, i) => <path key={i} d={d} fill="none" stroke="#86b9a0" strokeWidth="2" />)}
        </svg>
        {ramas.map((rama, c) => (
          <div key={rama.docId} style={{ position: "absolute", left: c * (W + LLP.GX), top: 0, width: W, fontSize: 12, fontWeight: 700, color: "#166534",
            whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textAlign: "center" }}>{rama.nombre}</div>
        ))}
        {cajas.map(({ p, rama, x, y }) => {
          const r = resultadoCruce(p, ctx);
          const final = r.completo && r.ganadorId;
          return (
            <div key={p.id} onClick={() => onAbrir(rama, p)}
              style={{ position: "absolute", left: x, top: y, width: W, height: LLP.H, background: "#fff", borderRadius: 10, cursor: "pointer", boxSizing: "border-box",
                border: final ? "1.5px solid #86efac" : "1px solid #e5e7eb", boxShadow: "0 1px 4px rgba(0,0,0,0.07)",
                display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 8px" }}>
              {[["local", r.l, r.pen?.l], ["visitante", r.v, r.pen?.v]].map(([lado, valor, pen], i) => {
                const { id, club, nom } = ladoPO(p, lado, ctx, clubes);
                const gana = final && r.ganadorId === id, pierde = final && r.ganadorId !== id;
                return (
                  <div key={lado} style={{ display: "flex", alignItems: "center", gap: 6, height: 28, borderTop: i ? "1px solid #f3f4f6" : "none" }}>
                    <Escudo club={club} size={20} />
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12,
                      fontWeight: gana ? 800 : 600, color: !id || pierde ? "#9ca3af" : "#111827", fontStyle: id ? "normal" : "italic" }}>{nom}</span>
                    {pen != null && <span style={{ fontSize: 10, color: "#6b7280" }}>({pen})</span>}
                    {r.empezado && <span style={{ fontSize: 14, fontWeight: 800, color: pierde ? "#9ca3af" : "#111827", minWidth: 14, textAlign: "right" }}>{valor}</span>}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Detalle de una ida o vuelta del play off: resultado, goles y tarjetas (por categoría en el modo club)
function DetallePartidoClubModal({ partido, pierna, clubLocal, clubVisitante, nombre, onCerrar, pV, pE }) {
  const cfg = useContext(CfgCtx);
  const vuelta = pierna === "vuelta";
  const suf = vuelta ? "Vuelta" : "";
  const catRes = partido["catResultados" + suf];
  const L = clubLocal     || { nombre: vuelta ? partido.visitanteNombre : partido.localNombre };
  const V = clubVisitante || { nombre: vuelta ? partido.localNombre : partido.visitanteNombre };
  const entries  = catRes ? Object.entries(catRes).sort(([, a], [, b]) => (a.nombre || "").localeCompare(b.nombre || "", "es", { numeric: true })) : [];
  const refuerzosModo = partido["refuerzos" + suf];
  const esModoCat = entries.length === 0 && partido["golesLocal" + suf] != null;
  const dia = textoDia(vuelta ? partido.diaVuelta : partido.dia, vuelta ? partido.horaVuelta : partido.hora, vuelta ? partido.canchaVuelta : partido.cancha);
  const sub = [nombre, partido.idaVuelta ? (vuelta ? "Vuelta" : "Ida") : "", dia].filter(Boolean).join(" · ");
  const pts = entries.length ? puntosPierna(catRes, pV, pE) : null;
  const goles = partido["goles" + suf], tarjetas = partido["tarjetas" + suf];
  const nota = texto => <div style={{ fontSize: 11, color: "rgba(255,255,255,0.75)", marginTop: 6 }}>{texto}</div>;

  return (
    <div onClick={onCerrar} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 200, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Detalle del partido" style={{ background: "#f0f4f8", borderRadius: "18px 18px 0 0", width: "100%", maxWidth: 520, maxHeight: "88vh", overflow: "auto" }}>
        <div style={{ background: `radial-gradient(120% 90% at 50% 0, rgba(255,255,255,0.15) 0, rgba(255,255,255,0) 65%), ${cfg.color}`, color: "#fff", padding: "13px 16px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,0.75)" }}>{sub}</span>
            <button onClick={onCerrar} aria-label="Cerrar" style={{ background: "rgba(255,255,255,0.12)", border: "none", color: "#fff", borderRadius: 10, width: 34, height: 34, fontSize: 14, cursor: "pointer", lineHeight: 1, flexShrink: 0 }}>✕</button>
          </div>
          <Enfrentados local={L} visitante={V}>
            {partido.perdidoAmbos && !vuelta ? <div style={{ ...estiloMarcador(false), fontSize: 30 }}>W - W</div>
              : esModoCat ? (
                <>
                  <div style={estiloMarcador(false)}>{partido["golesLocal" + suf] ?? 0} - {partido["golesVisitante" + suf] ?? 0}</div>
                  {partido["tienePenales" + suf] && nota(`Penales ${partido["penalesLocal" + suf]}-${partido["penalesVisitante" + suf]}`)}
                </>
              ) : pts ? (
                <>
                  <div style={estiloMarcador(false)}>{pts.a} - {pts.b}</div>
                  {nota("puntos")}
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,0.65)", marginTop: 2 }}>Goles {pts.gfA} - {pts.gfB}</div>
                </>
              ) : <div style={{ fontSize: 19, fontWeight: 800, color: cfg.acento, paddingTop: 10 }}>vs</div>}
            {partido.jugado && partido.wo && !vuelta && <span style={{ display: "inline-block", marginTop: 8, background: "rgba(255,255,255,0.14)", color: cfg.acento, borderRadius: 20, padding: "2px 11px", fontSize: 11, fontWeight: 700 }}>W.O.</span>}
          </Enfrentados>
          {esModoCat && (goles || []).length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid rgba(255,255,255,0.14)" }}><GolesPartido goles={goles} refuerzos={refuerzosModo} total={{ local: partido["golesLocal" + suf], visitante: partido["golesVisitante" + suf] }} /></div>
          )}
        </div>
        <div style={{ padding: "14px 14px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
          {esModoCat ? ((tarjetas || []).length > 0
            ? <div><TituloSeccion>Tarjetas</TituloSeccion><Card style={{ padding: "9px 14px" }}><TarjetasPartido tarjetas={tarjetas} refuerzos={refuerzosModo} /></Card></div>
            : <div style={{ fontSize: 13, color: "#6b7280", textAlign: "center" }}>Sin tarjetas en este partido</div>
          ) : entries.length === 0 ? (
            <div style={{ padding: "8px 0", color: "#6b7280", fontSize: 13, textAlign: "center" }}>Sin resultados cargados</div>
          ) : entries.map(([catId, r]) => {
            const conGoles = hayEventosDe(r.goles, "local") || hayEventosDe(r.goles, "visitante");
            return (
              <Card key={catId} style={{ padding: "10px 14px", flexShrink: 0 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "#374151" }}>{r.nombre || catId}</span>
                  <span style={{ fontSize: 20, fontWeight: 800, color: "#111827", whiteSpace: "nowrap" }}>{r.golesLocal ?? 0} - {r.golesVisitante ?? 0}</span>
                  <span style={{ fontSize: 11, color: "#6b7280", textAlign: "right" }}>{r.tienePenales ? `Penales ${r.penalesLocal}-${r.penalesVisitante}` : ""}</span>
                </div>
                {conGoles && <div style={{ marginTop: 7 }}><GolesPartido goles={r.goles} refuerzos={r.refuerzos} claro fs={12} total={{ local: r.golesLocal, visitante: r.golesVisitante }} /></div>}
                {(r.tarjetas || []).length > 0 && <div style={{ marginTop: 7 }}><TarjetasPartido tarjetas={r.tarjetas} refuerzos={r.refuerzos} fs={12} /></div>}
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── Banner instalar ───────────────────────────────────────────────────────────
function BannerInstalar() {
  const cfg = useContext(CfgCtx);
  const [visible, setVisible] = useState(() => localStorage.getItem(`${LIGA_ID}-banner-cerrado`) !== "1");
  if (!visible) return null;
  function cerrar() { localStorage.setItem(`${LIGA_ID}-banner-cerrado`, "1"); setVisible(false); }
  const esIOS     = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const esAndroid = /android/i.test(navigator.userAgent);
  return (
    <div style={{ background: cfg.color, border: `1px solid ${cfg.acento}40`, borderRadius: 14, padding: "13px 14px", display: "flex", gap: 12, alignItems: "flex-start" }}>
      <div style={{ fontSize: 22, flexShrink: 0 }}>📲</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: cfg.acento, marginBottom: 5 }}>Instalá {cfg.nombre} en tu celu</div>
        {esIOS ? (
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)", lineHeight: 1.5 }}>
            Tocá <span style={{ color: cfg.acento, fontWeight: 600 }}>Compartir</span> y elegí <span style={{ color: cfg.acento, fontWeight: 600 }}>"Agregar a pantalla de inicio"</span>
          </div>
        ) : esAndroid ? (
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)", lineHeight: 1.5 }}>
            Tocá los <span style={{ color: cfg.acento, fontWeight: 600 }}>3 puntitos</span> y elegí <span style={{ color: cfg.acento, fontWeight: 600 }}>"Agregar a pantalla de inicio"</span>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)", lineHeight: 1.5 }}>
            <div>📱 <span style={{ fontWeight: 600, color: cfg.acento }}>Android:</span> 3 puntitos → "Agregar a pantalla de inicio"</div>
            <div style={{ marginTop: 3 }}>🍎 <span style={{ fontWeight: 600, color: cfg.acento }}>iPhone:</span> Compartir → "Agregar a pantalla de inicio"</div>
          </div>
        )}
      </div>
      <button onClick={cerrar} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.4)", fontSize: 18, cursor: "pointer", padding: "0 2px", flexShrink: 0, lineHeight: 1 }}>✕</button>
    </div>
  );
}

// ── Banner de actualización SW ────────────────────────────────────────────────
function UpdateBanner() {
  const [reg, setReg] = useState(null);

  useEffect(() => {
    // Si el SW detectó actualización antes de que React montara, leerlo del global
    if (window.__swPendingReg) setReg(window.__swPendingReg);

    function onUpdate(e) { setReg(e.detail); }
    window.addEventListener('swUpdateAvailable', onUpdate);
    return () => window.removeEventListener('swUpdateAvailable', onUpdate);
  }, []);

  if (!reg) return null;

  function actualizar() {
    if (reg.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    // controllerchange en index.html se encarga del reload
  }

  return (
    <div
      onClick={actualizar}
      style={{
        position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 9999,
        background: "#1a3a2a", color: "#fff",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "12px 16px", gap: 12,
        boxShadow: "0 -2px 12px rgba(0,0,0,0.25)",
        cursor: "pointer",
      }}
    >
      <span style={{ fontSize: 13, fontWeight: 500 }}>Nueva versión disponible — Tocar para actualizar</span>
      <span style={{
        background: "#4ade80", color: "#1a3a2a",
        borderRadius: 8, padding: "7px 16px",
        fontSize: 13, fontWeight: 700, flexShrink: 0,
      }}>
        Actualizar
      </span>
    </div>
  );
}

// ── App principal ─────────────────────────────────────────────────────────────
export default function App() {
  // Colores: los que mandó el servidor o los de la última visita, para que no parpadee
  const [cfg,          setCfg]          = useState(() => {
    if (window.__LIGA__?.id === LIGA_ID && window.__LIGA__.cfg) return window.__LIGA__.cfg;
    try { return JSON.parse(localStorage.getItem(`${LIGA_ID}-cfg`)) || CFG_DEFAULT; } catch { return CFG_DEFAULT; }
  });
  const [pantalla,     setPantalla]     = useState("competencias");
  const [temporadas,   setTemporadas]   = useState([]);   // activas (para selección)
  const [tempSel,      setTempSel]      = useState(null);
  const [competencias, setCompetencias] = useState([]);
  const [compSel,      setCompSel]      = useState(null);
  const [zonas,        setZonas]        = useState([]);
  const [zonaSel,      setZonaSel]      = useState(null);
  const [cargando,     setCargando]     = useState(true);
  const [error,        setError]        = useState("");

  useEffect(() => {
    async function cargar() {
      try {
        const [ligaSnap, tempsSnap] = await Promise.all([
          getDoc(doc(db, "ligas", LIGA_ID)),
          getDocs(collection(db, "ligas", LIGA_ID, "temporadas")),
        ]);

        if (ligaSnap.exists()) {
          const d    = ligaSnap.data();
          const conf = d.configuracion || {};
          const nuevo = {
            nombre:  conf.nombre         || d.nombre  || CFG_DEFAULT.nombre,
            color:   conf.colorPrincipal              || CFG_DEFAULT.color,
            acento:  conf.colorAcento                 || CFG_DEFAULT.acento,
            suave:   conf.colorFondo                  || CFG_DEFAULT.suave,
            logoUrl: conf.logoUrl        || d.logoUrl || null,
            jugadores: d.sitio?.jugadores             || "nombre",
          };
          setCfg(nuevo);
          localStorage.setItem(`${LIGA_ID}-cfg`, JSON.stringify(nuevo));
          // Pestaña del navegador: los mismos datos que usa api/pagina.js en Vercel
          const sitio = d.sitio || {};
          aplicarCabecera({ nombre: sitio.nombreCorto || conf.nombre || d.nombre, color: conf.colorPrincipal, logoUrl: nuevo.logoUrl });
        }

        // Solo temporadas activas
        const activas = tempsSnap.docs
          .map(d => ({ docId: d.id, ...d.data() }))
          .filter(t => t.activa === true)
          .sort((a, b) => (a.orden ?? 9999) - (b.orden ?? 9999) || (b.anio || 0) - (a.anio || 0));

        if (activas.length === 0) {
          // Sin temporadas activas — mostrar mensaje
          setCargando(false);
          return;
        }

        if (activas.length === 1) {
          // Una sola activa — ir directo a competencias
          const temp = activas[0];
          setTempSel(temp);
          const compsSnap = await getDocs(
            collection(db, "ligas", LIGA_ID, "temporadas", temp.docId, "competencias")
          );
          const comps = compsSnap.docs
            .map(d => ({ docId: d.id, ...d.data() }))
            .filter(c => c.visible !== false)
            .sort((a, b) => (a.orden ?? a.creadaEn ?? a.creadoEn ?? 0) - (b.orden ?? b.creadaEn ?? b.creadoEn ?? 0));
          setCompetencias(comps);
          setPantalla("competencias");
        } else {
          // Varias activas — mostrar pantalla de selección
          setTemporadas(activas);
          setPantalla("temporadas");
        }
      } catch (e) {
        setError(e.message);
      } finally {
        setCargando(false);
      }
    }
    cargar();
  }, []);

  async function seleccionarTemporada(temp) {
    setCargando(true);
    try {
      setTempSel(temp);
      const compsSnap = await getDocs(
        collection(db, "ligas", LIGA_ID, "temporadas", temp.docId, "competencias")
      );
      const comps = compsSnap.docs
        .map(d => ({ docId: d.id, ...d.data() }))
        .filter(c => c.visible !== false)
        .sort((a, b) => (a.orden ?? a.creadaEn ?? a.creadoEn ?? 0) - (b.orden ?? b.creadaEn ?? b.creadoEn ?? 0));
      setCompetencias(comps);
      setPantalla("competencias");
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  }

  async function cargarZonas(temp, comp) {
    const snap = await getDocs(
      collection(db, "ligas", LIGA_ID, "temporadas", temp.docId, "competencias", comp.docId, "zonas")
    );
    setZonas(snap.docs.map(d => ({ docId: d.id, ...d.data() })).sort((a, b) => (a.orden ?? a.creadoEn ?? 0) - (b.orden ?? b.creadoEn ?? 0)));
  }

  async function seleccionarComp(comp) {
    setCompSel(comp);
    await cargarZonas(tempSel, comp);
    setPantalla("zonas");
  }

  // ── Spinner inicial ──
  if (cargando) {
    return (
      <>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "100vh" }}>
          <div style={{ width: 40, height: 40, borderRadius: "50%", border: "3px solid #dcfce7", borderTopColor: "#4ade80", animation: "spin 0.8s linear infinite" }} />
        </div>
      </>
    );
  }

  // ── Render zona ──
  if (pantalla === "zona" && zonaSel) {
    return (
      <CfgCtx.Provider value={cfg}>
        <div style={{ width: "100%", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
          <VistaZona
            liga={{ docId: LIGA_ID }}
            temporada={tempSel}
            competencia={compSel}
            zona={zonaSel}
            onBack={() => { setZonaSel(null); setPantalla("zonas"); }}
          />
          <style>{`@keyframes spin { to { transform: rotate(360deg); } } .tabs-scroll::-webkit-scrollbar { display: none; }`}</style>
        </div>
        <UpdateBanner />
      </CfgCtx.Provider>
    );
  }

  const subtitulo =
    pantalla === "zonas"        ? compSel?.nombre :
    pantalla === "competencias" && tempSel ? (tempSel.nombre || String(tempSel.anio)) :
    "";

  const backDesdeZonas = () => {
    setZonaSel(null);
    setZonas([]);
    setCompSel(null);
    setPantalla("competencias");
  };

  const backDesdeCompetencias = () => {
    setCompetencias([]);
    setTempSel(null);
    setPantalla("temporadas");
  };

  return (
    <CfgCtx.Provider value={cfg}>
      <div style={{ maxWidth: 480, width: "100%", margin: "0 auto", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
        <div style={{ background: cfg.color, padding: "26px 16px 22px" }}>
          {(pantalla === "zonas" || (pantalla === "competencias" && temporadas.length > 1)) && (
            <button
              onClick={pantalla === "zonas" ? backDesdeZonas : backDesdeCompetencias}
              style={{ background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)", color: "#bbf7d0", borderRadius: 10, padding: "5px 11px", cursor: "pointer", fontSize: 14, marginBottom: 10, display: "block" }}>←</button>
          )}
          <h1 style={{ color: "#fff", fontSize: 26, fontWeight: 800, margin: 0 }}>{cfg.nombre}</h1>
          <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 13, margin: "4px 0 0" }}>{subtitulo}</p>
        </div>

        <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          {pantalla === "competencias" && <BannerInstalar />}

          {error && <div style={{ textAlign: "center", padding: 24, color: "#dc2626", fontSize: 13 }}>{error}</div>}

          {/* Sin temporadas activas */}
          {pantalla === "competencias" && !tempSel && !error && (
            <div style={{ textAlign: "center", padding: 32, color: "#9ca3af", fontSize: 13 }}>
              No hay temporadas activas en este momento.
            </div>
          )}

          {/* Selección de temporada (2+ activas) */}
          {pantalla === "temporadas" && (
            <>
              <div style={{ fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 4 }}>Seleccioná una temporada</div>
              {temporadas.map(temp => (
                <div key={temp.docId} onClick={() => seleccionarTemporada(temp)}
                  style={{ background: "#fff", borderRadius: 14, padding: "16px 14px", border: "1px solid #dcfce7", boxShadow: sombra, display: "flex", alignItems: "center", gap: 14, cursor: "pointer" }}>
                  <div style={{ width: 44, height: 44, borderRadius: 12, background: cfg.suave, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, flexShrink: 0 }}>📅</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 15, color: "#111827" }}>{temp.nombre || String(temp.anio)}</div>
                    {temp.nombre && <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 2 }}>{temp.anio}</div>}
                  </div>
                  <span style={{ fontSize: 16, color: "#d1d5db" }}>›</span>
                </div>
              ))}
            </>
          )}

          {/* Competencias */}
          {pantalla === "competencias" && tempSel && (
            competencias.length === 0
              ? <div style={{ textAlign: "center", padding: 32, color: "#9ca3af", fontSize: 13 }}>No hay competencias disponibles</div>
              : competencias.map(comp => (
                  <div key={comp.docId} onClick={() => seleccionarComp(comp)}
                    style={{ background: "#fff", borderRadius: 14, padding: "13px 14px", border: "1px solid #dcfce7", boxShadow: sombra, display: "flex", alignItems: "center", gap: 14, cursor: "pointer" }}>
                    <div style={{ width: 44, height: 44, borderRadius: 12, background: cfg.suave, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0, overflow: "hidden" }}>
                      {comp.logoUrl
                        ? <img src={comp.logoUrl} alt={comp.nombre} style={{ width: 44, height: 44, objectFit: "cover" }} />
                        : "🏆"
                      }
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{comp.nombre}</div>
                      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>{tempSel.nombre || String(tempSel.anio)}</div>
                    </div>
                    <span style={{ fontSize: 16, color: "#d1d5db" }}>›</span>
                  </div>
                ))
          )}

          {/* Zonas */}
          {pantalla === "zonas" && zonas.map(zona => {
            const estaPublicada = zona.tipo === "elim_club" ? !!zona.playoffPublicado : !!zona.publicado;
            return (
              <div key={zona.docId}
                onClick={() => { if (!estaPublicada) return; setZonaSel(zona); setPantalla("zona"); }}
                style={{ background: "#fff", borderRadius: 14, padding: "13px 14px", border: "1px solid #dcfce7", boxShadow: sombra, display: "flex", alignItems: "center", justifyContent: "space-between", cursor: estaPublicada ? "pointer" : "default", opacity: estaPublicada ? 1 : 0.6 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{zona.nombre}</div>
                  <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>
                    {estaPublicada ? compSel?.nombre : "Próximamente"}
                  </div>
                </div>
                {estaPublicada
                  ? <span style={{ fontSize: 16, color: "#d1d5db" }}>›</span>
                  : <span style={{ fontSize: 11, color: "#9ca3af", background: "#f3f4f6", padding: "3px 8px", borderRadius: 20 }}>Próximamente</span>
                }
              </div>
            );
          })}
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } } .tabs-scroll::-webkit-scrollbar { display: none; }`}</style>
      </div>
      <UpdateBanner />
    </CfgCtx.Provider>
  );
}
