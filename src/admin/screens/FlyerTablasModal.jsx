// Flyer de posiciones o goleadores: todas las categorías en una imagen larga, o una sola con los
// mismos diseños que el flyer de la fecha. Solo lee: no guarda ni cambia nada.
import { useState, useEffect, useRef } from "react";
import { getDoc, collection, doc } from "firebase/firestore";
import { Modal, Campo, InputAdmin, SelectAdmin } from "../AdminUI";
import { Chip } from "./FixturePorCruce";
import { useAncho } from "./TablasZona";
import { QueMostrar, FondoFlyer, BotonesFlyer, ErrorFlyer, VistaFlyer } from "./FlyerComun";
import { useQueMostrar, datosDelFlyer, chipsFlyer as chips } from "./flyerDatos";
import { partidosDeZona } from "../sanciones";
import { textoCategoria } from "../../compartir";
import { calcularTabla, coloresDeZona } from "../../utils/tablaPosiciones";
import { calcularGoleadores, golesDeOtrosTorneos, puestos } from "../../utils/goleadores";
import { cargarImagenes, dibujarFlyer, DISENOS, TAMANOS } from "../../flyer";
import { dibujarTodas } from "../../flyerTablas";

const MAX_GOLEADORES = 12, SIN_CUADROS = [];

// Cómo se dividen todas las tablas: lo último elegido queda en el dispositivo
const CLAVE_DIVIDIR = "flyer-dividir";
function leerDivision() {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(CLAVE_DIVIDIR)) || {}; } catch { /* arranca en 2 × 2 */ }
  return { dividir: d.dividir !== false, ancho: [1, 2, 3].includes(d.ancho) ? d.ancho : 2, largo: [1, 2, 3, 4].includes(d.largo) ? d.largo : 2 };
}
const TITULOS = { posiciones: "Tabla de posiciones", goleadores: "Goleadores" };

// Todos los cuadros: por categoría (y por grupo, en la copa por club) y la General al final
function armarCuadros({ zona, grupos, clubes, categorias, tablaConf, partidos: todos, sanciones: porCategoria, externos }) {
  const deZona = todos.filter(p => !p.esPlayoff);
  const pE = zona.puntosPorEmpate ?? 1, criterios = zona.criteriosDesempate;
  const partes = zona.tipo === "copa_club"
    ? grupos.map(g => ({ id: g.id, nombre: grupos.length > 1 ? g.nombre : "", clubes: (g.clubes || []).map(id => clubes.find(c => c.docId === id)).filter(Boolean), sirve: p => p.grupoId === g.id }))
    : [{ id: "", nombre: "", clubes, sirve: () => true }];
  const tablas = (id, nombre, partidos, sanciones, pV, resaltada) => partes.map(g => ({
    id: id + "|" + g.id, titulo: [textoCategoria(nombre), g.nombre].filter(Boolean).join(" · "), resaltada,
    filas: calcularTabla({ clubes: g.clubes, partidos: partidos.filter(g.sirve), sanciones, pV, pE, criterios }),
  }));
  const posiciones = categorias.filter(c => c.visible ?? true)
    .flatMap(c => tablas(c.docId, c.nombre, deZona.filter(p => p.catId === c.docId), porCategoria[c.docId] || [], zona.puntosPorVictoria ?? 3));
  if (tablaConf?.tablaGeneralActiva && tablaConf.tablaGeneralVisible) {
    const suman = new Set(tablaConf.tablaGeneralCategorias || []);
    posiciones.push(...tablas("__general__", "General", deZona.filter(p => suman.has(p.catId)), tablaConf.tablaGeneralSanciones || [], tablaConf.tablaGeneralPuntosVictoria ?? 3, true));
  }
  const goleadores = categorias.map(c => {
    const lista = calcularGoleadores({ partidos: todos.filter(p => p.catId === c.docId), clubes, externos, categoria: c.nombre });
    const nros = puestos(lista, g => g.total);
    return { id: c.docId, titulo: textoCategoria(c.nombre), filas: lista.slice(0, MAX_GOLEADORES).map((g, i) => ({ puesto: nros[i], nombre: g.nombre, total: g.total, club: clubes.find(x => x.docId === g.clubId) })) };
  }).filter(c => c.filas.length);
  const fechas = deZona.filter(p => p.jugado && !p.esLibre && Number.isFinite(p.jornada)).map(p => p.jornada);
  return { posiciones, goleadores, hasta: fechas.length ? `Hasta la Fecha ${Math.max(...fechas)}` : "" };
}

// zona: con las reglas como están en pantalla (igual que la pestaña Tablas).
// categorias: las de la zona, con visible (las de tabla oculta en el sitio no salen en Posiciones)
export default function FlyerTablasModal({ zonaRef, ligaId, zona, grupos, clubes, categorias, tablaConf, onClose }) {
  const ancho = useAncho();
  const canvasRef = useRef(null);
  const [datos,     setDatos]     = useState(null);
  const [error,     setError]     = useState("");
  const [tipo,      setTipo]      = useState("posiciones");
  const [sel,       setSel]       = useState("todas");
  const [division,  setDivision]  = useState(leerDivision);
  const [hoja,      setHoja]      = useState(0);
  const [diseno,    setDiseno]    = useState("cancha");
  const [tamano,    setTamano]    = useState("post");
  const [titulos,   setTitulos]   = useState(TITULOS);
  const [texto,     setTexto]     = useState("");
  const [fondo,     setFondo]     = useState(null);
  const [oscurecer, setOscurecer] = useState(55);
  const mostrar = useQueMostrar(true), { conCat, ocultos } = mostrar;
  const conGoleadores = !(zona.pestanasOcultas || []).includes("Goleadores");
  const esCopaClub = zona.tipo === "copa_club";

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [comunes, partidos, sanciones] = await Promise.all([
        datosDelFlyer(zonaRef, ligaId),
        // En la copa por club, los goles del play off también cuentan (rondas publicadas)
        partidosDeZona(zonaRef, categorias, esCopaClub ? zona.tipoPlayoff || "club" : null, { soloPublicadas: true }),
        Promise.all(categorias.map(c => getDoc(doc(collection(zonaRef, "categorias"), c.docId)).then(s => [c.docId, s.data()?.sanciones || []]))),
      ]);
      const [imagenes, externos] = await Promise.all([
        cargarImagenes({ cfg: comunes.cfg, clubes }),
        conGoleadores ? golesDeOtrosTorneos({ ligaId, rutas: zona.golesZonas, partidos, categorias: categorias.map(c => c.nombre) }) : null,
      ]);
      if (vivo) setDatos({ ...comunes, imagenes, conOtros: !!externos, colores: coloresDeZona(zona),
        ...armarCuadros({ zona, grupos, clubes, categorias, tablaConf, partidos, externos, sanciones: Object.fromEntries(sanciones) }) });
    })().catch(e => { if (vivo) setError("No se pudo armar el flyer: " + e.message); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const lista = datos?.[tipo] || SIN_CUADROS;
  // Con un solo cuadro no hay "todas"
  const actual = lista.length === 1 ? lista[0] : lista.find(c => c.id === sel) || null;
  const titulo = titulos[tipo].trim();
  const listo = !!datos && lista.length > 0;
  const { dividir } = division, porHoja = division.ancho * division.largo;
  const cantidad = !actual && dividir ? Math.max(1, Math.ceil(lista.length / porHoja)) : 1;
  const nroHoja = Math.min(hoja, cantidad - 1);

  function cambiarDivision(cambio) {
    const nueva = { ...division, ...cambio };
    setDivision(nueva); setHoja(0);
    try { localStorage.setItem(CLAVE_DIVIDIR, JSON.stringify(nueva)); } catch { /* sin almacenamiento, no se recuerda */ }
  }

  // Una categoría, o todas: la imagen entera o la parte i de las que se dividió.
  // grande: con la mayor definición, para compartir o descargar
  function dibujar(canvas, i, grande) {
    const { cfg, imagenes, zona: nombreZona, torneo, dominio, colores, hasta } = datos;
    if (actual) {
      dibujarFlyer(canvas, { cfg, imagenes, zona: nombreZona, torneo, dominio, diseno, tamano, titulo, texto: texto.trim(), categoria: actual.titulo,
        partidos: [], clubes, tabla: { tipo, filas: actual.filas, colores, hasta }, ocultar: conCat ? ocultos : [...ocultos, "categoria"],
        fondo: fondo?.img, oscurecer: oscurecer / 100, grande });
      return;
    }
    dibujarTodas(canvas, { cfg, imagenes, dominio, tipo, titulo, colores,
      grande, columnas: dividir ? division.ancho : 2,
      tablas: cantidad > 1 ? lista.slice(i * porHoja, (i + 1) * porHoja) : lista, parte: cantidad > 1 ? `${i + 1} de ${cantidad}` : "",
      subtitulo: [tipo === "goleadores" && `Los ${MAX_GOLEADORES} primeros de cada categoría`, nombreZona, torneo, hasta].filter(Boolean).join(" · "),
      nota: tipo === "goleadores" && datos.conOtros ? `Se suman los goles de: ${zona.golesZonas.map(r => r.nombre).join(", ")}` : "" });
  }

  useEffect(() => {
    if (!listo || !canvasRef.current) return;
    dibujar(canvasRef.current, nroHoja, false);
  }, [datos, listo, tipo, lista, actual, diseno, tamano, titulo, texto, conCat, ocultos, fondo, oscurecer, division, nroHoja]); // eslint-disable-line react-hooks/exhaustive-deps

  const tituloImagen = [titulo || TITULOS[tipo], datos?.zona, actual?.titulo].filter(Boolean).join(" · ");
  const claveImagen = JSON.stringify([tipo, titulo, actual ? [actual.id, diseno, tamano, texto, conCat, ocultos, fondo?.img.src, oscurecer] : division]);
  const flecha = (nombre, signo, paso, si) => <button aria-label={nombre} disabled={!si} onClick={() => setHoja(nroHoja + paso)}
    style={{ border: "1px solid #d1fae5", background: "#fff", borderRadius: 8, width: 44, height: 36, fontSize: 18, fontWeight: 700, color: si ? "#1a3a2a" : "#d1d5db", cursor: si ? "pointer" : "default" }}>{signo}</button>;
  const vista = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <VistaFlyer canvasRef={canvasRef} listo={listo} error={error || (datos && !lista.length)} titulo={tituloImagen} ancho={ancho} />
      {cantidad > 1 && (
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 14, fontSize: 13, fontWeight: 700, color: "#374151" }}>
          {flecha("Imagen anterior", "‹", -1, nroHoja > 0)}
          <span aria-live="polite">Imagen {nroHoja + 1} de {cantidad}</span>
          {flecha("Imagen siguiente", "›", 1, nroHoja < cantidad - 1)}
        </div>
      )}
    </div>
  );

  return (
    <Modal titulo="Flyer de la zona" onClose={onClose} ancho={ancho ? 860 : undefined}>
      <div style={{ display: "grid", gridTemplateColumns: ancho ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        {!ancho && vista}
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {conGoleadores && (
            <Campo label="Contenido">
              <div style={chips}>{[["posiciones", "Posiciones"], ["goleadores", "Goleadores"]].map(([id, nombre]) => <Chip key={id} activo={tipo === id} onClick={() => { setTipo(id); setSel("todas"); setHoja(0); }}>{nombre}</Chip>)}</div>
            </Campo>
          )}
          {datos && !lista.length && <div style={{ fontSize: 13, color: "#6b7280" }}>{tipo === "goleadores" ? "Todavía no hay goles cargados en esta zona." : "No hay tablas para mostrar en esta zona."}</div>}
          {lista.length > 1 && (
            <Campo label="Categoría">
              <SelectAdmin value={actual?.id || "todas"} onChange={e => setSel(e.target.value)} aria-label="Categoría del flyer">
                <option value="todas">Todas las categorías</option>
                {lista.map(c => <option key={c.id} value={c.id}>{c.titulo}</option>)}
              </SelectAdmin>
            </Campo>
          )}
          {listo && !actual && (
            <Campo label="Imagen">
              <div style={chips}>{[[true, "Dividir en varias"], [false, "Una sola"]].map(([v, nombre]) => <Chip key={nombre} activo={dividir === v} onClick={() => cambiarDivision({ dividir: v })}>{nombre}</Chip>)}</div>
              {dividir && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 4 }}>
                  {[["ancho", "Tablas a lo ancho", 3], ["largo", "Tablas a lo largo", 4]].map(([id, nombre, max]) => (
                    <div key={id} role="group" aria-label={nombre} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      <span style={{ fontSize: 12, color: "#374151" }}>{nombre}</span>
                      <div style={chips}>{Array.from({ length: max }, (_, n) => n + 1).map(n => <Chip key={n} activo={division[id] === n} onClick={() => cambiarDivision({ [id]: n })}>{n}</Chip>)}</div>
                    </div>
                  ))}
                </div>
              )}
              <div aria-live="polite" style={{ fontSize: 12, color: "#6b7280" }}>
                {dividir ? `${lista.length} tablas en ${cantidad === 1 ? "1 imagen" : `${cantidad} imágenes`}. Con menos tablas por imagen, se lee mejor en WhatsApp.` : "Es una imagen larga. Mandala en HD o como documento para que se lea bien."}
              </div>
            </Campo>
          )}
          {actual && <>
            <Campo label="Diseño"><div style={chips}>{DISENOS.map(d => <Chip key={d.id} activo={diseno === d.id} onClick={() => setDiseno(d.id)}>{d.nombre}</Chip>)}</div></Campo>
            <Campo label="Tamaño"><div style={chips}>{TAMANOS.map(t => <Chip key={t.id} activo={tamano === t.id} onClick={() => setTamano(t.id)}>{t.nombre}</Chip>)}</div></Campo>
            <QueMostrar estado={mostrar} sin={["libre"]} nombres={{ dia: "Hasta la fecha" }} />
          </>}
          <Campo label="Título"><InputAdmin value={titulos[tipo]} maxLength={40} onChange={e => setTitulos(t => ({ ...t, [tipo]: e.target.value }))} aria-label="Título del flyer" /></Campo>
          {actual && <>
            <Campo label="Texto de abajo (opcional)"><InputAdmin value={texto} maxLength={70} onChange={e => setTexto(e.target.value)} placeholder="Ej.: Quedan 3 fechas" aria-label="Texto de abajo" /></Campo>
            <FondoFlyer fondo={fondo} setFondo={setFondo} oscurecer={oscurecer} setOscurecer={setOscurecer} setError={setError} />
          </>}
          <ErrorFlyer error={error} />
          <BotonesFlyer canvasRef={canvasRef} listo={listo} nombre={["flyer", tituloImagen, actual ? tamano : "todas"].join(" ")} titulo={tituloImagen} dominio={datos?.dominio} setError={setError}
            hojas={listo ? { cantidad, actual: nroHoja, clave: claveImagen, dibujar: (canvas, i) => dibujar(canvas, i, true) } : null} />
        </div>
        {ancho && vista}
      </div>
    </Modal>
  );
}
