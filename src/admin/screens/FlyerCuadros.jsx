// Ventana de flyers hechos de cuadros (posiciones, Fair Play, goleadores): varios cuadros por
// imagen, o uno solo con los mismos diseños que el flyer de la fecha. Qué cuadros van lo decide
// quien la usa (FlyerTablasModal y FlyerGoleadoresModal). Solo lee: no guarda ni cambia nada.
import { useState, useEffect, useRef } from "react";
import { Modal, Campo, InputAdmin } from "../AdminUI";
import { Chip } from "./FixturePorCruce";
import { useAncho } from "./TablasZona";
import { QueMostrar, FondoFlyer, BotonesFlyer, ErrorFlyer, VistaFlyer, PaginasFlyer, ElegirDivision } from "./FlyerComun";
import { useQueMostrar, chipsFlyer as chips } from "./flyerDatos";
import { nombreArchivo } from "../../compartir";
import { dibujarFlyer, DISENOS, TAMANOS } from "../../flyer";
import { dibujarTodas } from "../../flyerTablas";

// Con más filas que estas, un cuadro solo no se lee en los diseños: sale como imagen larga
const MAX_FILAS = 20;

// Cómo se dividen los cuadros: lo último elegido queda en el dispositivo
function leerDivision(clave, dividir) {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(clave)) || {}; } catch { /* arranca con lo de siempre */ }
  return { dividir: typeof d.dividir === "boolean" ? d.dividir : dividir, ancho: [1, 2, 3].includes(d.ancho) ? d.ancho : 2, largo: [1, 2, 3, 4].includes(d.largo) ? d.largo : 2 };
}

// datos: lo de datosDelFlyer con imagenes, colores y hasta (null mientras carga)
// grupos: [{ club?, cuadros: [{ id, titulo, filas, ... }] }]; cada grupo empieza en otra imagen
// uno: cada grupo tiene un solo cuadro y va con los diseños
// tipo: "posiciones" | "fairplay" | "goleadores" | "club"
// clave: cambia cuando cambian los cuadros
export default function FlyerCuadros({ ventana, datos, error: errorCarga, clubes, tipo, grupos, uno, clave, titulo: tituloCrudo, setTitulo, textoInicial = "", detalle, nota, vacio,
  claveDivision = "flyer-dividir", dividirInicial = true, nombre, children, onClose }) {
  const ancho = useAncho();
  const canvasRef = useRef(null);
  const [errorPropio, setError] = useState("");
  const [divisiones, setDivisiones] = useState({});
  const [hoja,      setHoja]      = useState(0);
  const [diseno,    setDiseno]    = useState("cancha");
  const [tamano,    setTamano]    = useState("post");
  const [textos,    setTextos]    = useState({});
  const [fondo,     setFondo]     = useState(null);
  const [oscurecer, setOscurecer] = useState(55);
  const mostrar = useQueMostrar(true), { conCat, ocultos } = mostrar;
  const error = errorCarga || errorPropio;
  const texto = textos[tipo] ?? textoInicial;

  const titulo = tituloCrudo.trim();
  const listo = !!datos && grupos.length > 0;
  const division = divisiones[claveDivision] || leerDivision(claveDivision, dividirInicial), { dividir } = division;
  const larga = uno && grupos.some(g => g.cuadros[0].filas.length > MAX_FILAS);   // un cuadro solo, pero muy largo
  const conDiseno = uno && !larga;
  const porHoja = uno || !dividir ? Infinity : division.ancho * division.largo;
  const paginas = !listo ? [] : grupos.flatMap(g => {
    const partes = Math.max(1, Math.ceil(g.cuadros.length / porHoja));
    return Array.from({ length: partes }, (_, i) => ({ club: g.club, cuadros: partes > 1 ? g.cuadros.slice(i * porHoja, (i + 1) * porHoja) : g.cuadros, parte: partes > 1 ? `${i + 1} de ${partes}` : "" }));
  });
  const cantidad = Math.max(1, paginas.length), nroHoja = Math.min(hoja, cantidad - 1);
  const totalCuadros = grupos.reduce((s, g) => s + g.cuadros.length, 0), variosClubes = grupos.length > 1;

  function cambiarDivision(cambio) {
    const nueva = { ...division, ...cambio };
    setDivisiones(d => ({ ...d, [claveDivision]: nueva })); setHoja(0);
    try { localStorage.setItem(claveDivision, JSON.stringify(nueva)); } catch { /* sin almacenamiento, no se recuerda */ }
  }

  // grande: con la mayor definición, para compartir o descargar
  function dibujar(canvas, i, grande) {
    const { cfg, imagenes, zona, torneo, dominio, colores, hasta } = datos, { club, cuadros, parte } = paginas[i];
    if (conDiseno) {
      const [c] = cuadros;
      dibujarFlyer(canvas, { cfg, imagenes, zona, torneo, dominio, diseno, tamano, titulo, texto: texto.trim(), categoria: c.titulo, club,
        partidos: [], clubes, tabla: { tipo, filas: c.filas, conAzul: c.conAzul, colores, hasta }, ocultar: conCat ? ocultos : [...ocultos, "categoria"],
        fondo: fondo?.img, oscurecer: oscurecer / 100, grande });
      return;
    }
    dibujarTodas(canvas, { cfg, imagenes, dominio, tipo, titulo, colores, grande, columnas: dividir ? division.ancho : 2, tablas: cuadros, parte, club, nota,
      subtitulo: [detalle, zona, torneo, hasta].filter(Boolean).join(" · ") });
  }

  const claveImagen = JSON.stringify([clave, tipo, titulo, conDiseno ? [diseno, tamano, texto, conCat, ocultos, fondo?.img.src, oscurecer] : [division, detalle]]);
  useEffect(() => {
    if (listo && canvasRef.current) dibujar(canvasRef.current, nroHoja, false);
  }, [datos, listo, claveImagen, nroHoja]); // eslint-disable-line react-hooks/exhaustive-deps

  const unClub = grupos.length === 1 ? grupos[0].club : null;
  const partesNombre = [titulo || nombre, unClub?.nombre || datos?.zona, uno && grupos[0]?.cuadros[0].titulo].filter(Boolean);
  const tituloImagen = partesNombre.join(" · ");
  const archivo = nombreArchivo(["flyer", tituloImagen, conDiseno ? tamano : "todas"].join(" "));
  const nombreHoja = i => nombreArchivo(["flyer", titulo || nombre, paginas[i].club.nombre, uno && paginas[i].cuadros[0].titulo].filter(Boolean).join(" "))
    + (paginas[i].parte ? "-" + paginas[i].parte.replaceAll(" ", "-") : "") + `-n${i + 1}`;
  const cuantas = cantidad === 1 ? "1 imagen" : `${cantidad} imágenes`;
  const vista = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <VistaFlyer canvasRef={canvasRef} listo={listo} error={error || (datos && !listo)} titulo={tituloImagen} ancho={ancho} />
      <PaginasFlyer hoja={nroHoja} cantidad={cantidad} setHoja={setHoja} />
    </div>
  );

  return (
    <Modal titulo={ventana} onClose={onClose} ancho={ancho ? 860 : undefined}>
      <div style={{ display: "grid", gridTemplateColumns: ancho ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        {!ancho && vista}
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {children}
          {datos && !listo && <div style={{ fontSize: 13, color: "#6b7280" }}>{vacio}</div>}
          {listo && !uno && (
            <Campo label="Imagen">
              <div style={chips}>{[[true, "Dividir en varias"], [false, variosClubes ? "Una por club" : "Una sola"]].map(([v, n]) => <Chip key={n} activo={dividir === v} onClick={() => cambiarDivision({ dividir: v })}>{n}</Chip>)}</div>
              {dividir && <ElegirDivision que="Tablas" ancho={division.ancho} largo={division.largo} onCambio={cambiarDivision} />}
              <div aria-live="polite" style={{ fontSize: 12, color: "#6b7280" }}>
                {variosClubes ? `${grupos.length} clubes en ${cuantas}.`
                  : dividir ? `${totalCuadros} ${totalCuadros === 1 ? "tabla" : "tablas"} en ${cuantas}. Con menos tablas por imagen, se lee mejor en WhatsApp.` : "Va todo en una imagen. Mandala en HD o como documento para que se lea bien."}
              </div>
            </Campo>
          )}
          {listo && uno && variosClubes && <div aria-live="polite" style={{ fontSize: 12, color: "#6b7280" }}>{grupos.length} clubes en {cuantas}.</div>}
          {listo && larga && <div style={{ fontSize: 12, color: "#6b7280" }}>Son más de {MAX_FILAS} filas: sale como imagen larga, para que se lea. Con menos, podés elegir el diseño.</div>}
          {listo && conDiseno && <>
            <Campo label="Diseño"><div style={chips}>{DISENOS.map(d => <Chip key={d.id} activo={diseno === d.id} onClick={() => setDiseno(d.id)}>{d.nombre}</Chip>)}</div></Campo>
            <Campo label="Tamaño"><div style={chips}>{TAMANOS.map(t => <Chip key={t.id} activo={tamano === t.id} onClick={() => setTamano(t.id)}>{t.nombre}</Chip>)}</div></Campo>
            <QueMostrar estado={mostrar} sin={["libre"]} nombres={{ dia: "Hasta la fecha" }} />
          </>}
          <Campo label="Título"><InputAdmin value={tituloCrudo} maxLength={40} onChange={e => setTitulo(e.target.value)} aria-label="Título del flyer" /></Campo>
          {listo && conDiseno && <>
            <Campo label="Texto de abajo (opcional)"><InputAdmin value={texto} maxLength={70} onChange={e => setTextos(t => ({ ...t, [tipo]: e.target.value }))} placeholder="Ej.: Quedan 3 fechas" aria-label="Texto de abajo" /></Campo>
            <FondoFlyer fondo={fondo} setFondo={setFondo} oscurecer={oscurecer} setOscurecer={setOscurecer} setError={setError} />
          </>}
          <ErrorFlyer error={error} />
          <BotonesFlyer canvasRef={canvasRef} listo={listo} nombre={archivo} titulo={tituloImagen} dominio={datos?.dominio} setError={setError}
            hojas={listo ? { cantidad, actual: nroHoja, clave: claveImagen, dibujar: (canvas, i) => dibujar(canvas, i, true), ...(variosClubes ? { nombre: nombreHoja } : {}) } : null} />
        </div>
        {ancho && vista}
      </div>
    </Modal>
  );
}
