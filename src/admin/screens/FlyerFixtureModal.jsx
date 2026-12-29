// El fixture completo de la zona (o del grupo, en la copa por club): para imprimir en A4 o para
// compartir como imagen. Solo lee: no guarda ni cambia nada del fixture.
import { useState, useEffect, useMemo, useRef } from "react";
import { Modal, Campo, InputAdmin, SelectAdmin } from "../AdminUI";
import { Chip } from "./FixturePorCruce";
import { useAncho } from "./TablasZona";
import { BotonesFlyer, BotonImprimir, ErrorFlyer, VistaFlyer, PaginasFlyer, ElegirDivision } from "./FlyerComun";
import { datosDelFlyer, clubesDePartidos, chipsFlyer as chips } from "./flyerDatos";
import { textoCategoria } from "../../compartir";
import { cargarImagenes } from "../../flyer";
import { armarFechas, dibujarFixture, letraChica, medidasFixture } from "../../flyerFixture";

// Lo último elegido queda en el dispositivo. Cada salida tiene su propia división
const CLAVE = "flyer-fixture";
const INICIAL = { salida: "vertical", vertical: { ancho: 2, largo: 4 }, horizontal: { ancho: 3, largo: 2 }, imagen: { ancho: 2, largo: 3 } };
const MAX_LARGO = 6;
function leerOpciones() {
  let g = {};
  try { g = JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { /* arranca con lo inicial */ }
  const division = id => {
    const d = { ...INICIAL[id], ...g[id] };
    return d.ancho >= 1 && d.ancho <= 3 && d.largo >= 1 && d.largo <= MAX_LARGO ? d : INICIAL[id];
  };
  return { salida: INICIAL[g.salida] ? g.salida : INICIAL.salida, vertical: division("vertical"), horizontal: division("horizontal"), imagen: division("imagen") };
}

// Las categorías que tienen exactamente los mismos partidos van juntas (la más numerosa primero).
// Que se postergue o reprograme un partido no las separa.
function agruparIguales(categorias, porCat) {
  const grupos = new Map();
  categorias.forEach(c => {
    const firma = porCat[c.docId].map(p => p.esLibre ? `${p.jornada}|libre|${p.localId || p.visitanteId}` : `${p.jornada}|${p.localId}|${p.visitanteId}`).sort().join(",");
    if (firma) grupos.set(firma, [...(grupos.get(firma) || []), c]);
  });
  return [...grupos.values()].sort((a, b) => b.length - a.length);
}

// Los partidos que valen para todas las del grupo. Un partido postergado o reprogramado se marca
// solo si está igual en todas; si es cosa de una categoría, va como uno común.
function partidosDelGrupo(grupo, porCat) {
  const [primera, ...otras] = grupo;
  const clave = p => `${p.jornada}|${p.localId}|${p.visitanteId}`;
  const estado = p => p.jugado ? "" : p.postergado ? "post" : p.fechaReprogramada || "";
  const estados = otras.map(c => new Map(porCat[c.docId].map(p => [clave(p), estado(p)])));
  return porCat[primera.docId].map(p => estados.every(m => m.get(clave(p)) === estado(p)) ? p : { ...p, postergado: false, fechaReprogramada: null });
}

export default function FlyerFixtureModal({ zonaRef, ligaId, grupoId, categorias, clubes, partidos, catInicial, solapas, onClose }) {
  const ancho = useAncho();
  const canvasRef = useRef(null);
  const porCat = useMemo(() => Object.fromEntries(categorias.map(c => [c.docId, partidos.filter(p => p.catId === c.docId)])), [categorias, partidos]);
  const iguales = useMemo(() => agruparIguales(categorias, porCat), [categorias, porCat]);
  const juntas = iguales.filter(g => g.length > 1);
  const conPartidos = categorias.filter(c => porCat[c.docId].length);

  const [datos,    setDatos]    = useState(null);
  const [error,    setError]    = useState("");
  // "g0", "g1"… un grupo de categorías iguales, o el id de una categoría
  const [sel,      setSel]      = useState(() => porCat[catInicial]?.length ? catInicial : juntas.length ? "g0" : conPartidos[0]?.docId || "");
  const [conRes,   setConRes]   = useState(false);
  const [opciones, setOpciones] = useState(leerOpciones);
  const [hoja,     setHoja]     = useState(0);
  const [titulo,   setTitulo]   = useState("Fixture");
  const [texto,    setTexto]    = useState("");

  const { salida } = opciones, division = opciones[salida], papel = salida !== "imagen";
  const grupoSel = juntas[Number(sel.match(/^g(\d+)$/)?.[1] ?? -1)] || null, unaCat = grupoSel ? null : categorias.find(c => c.docId === sel);
  const fechas = useMemo(() => armarFechas(grupoSel ? partidosDelGrupo(grupoSel, porCat) : porCat[unaCat?.docId] || []), [porCat, grupoSel, unaCat]);
  const medidas = medidasFixture({ fechas, columnas: division.ancho, filas: division.largo, a4: papel ? salida : null });
  const porHoja = division.ancho * division.largo, cantidad = Math.max(1, Math.ceil(fechas.length / porHoja)), nroHoja = Math.min(hoja, cantidad - 1);
  const listo = !!datos && fechas.length > 0;

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [{ z, zona, ...comunes }, suyos] = await Promise.all([datosDelFlyer(zonaRef, ligaId), clubesDePartidos(zonaRef, clubes, partidos)]);
      const grupo = grupoId && (z.grupos || []).length > 1 ? z.grupos.find(g => g.id === grupoId)?.nombre : "";
      const imagenes = await cargarImagenes({ cfg: comunes.cfg, clubes: suyos });
      if (vivo) setDatos({ ...comunes, imagenes, clubes: suyos, zona: [zona, grupo].filter(Boolean).join(" · ") });
    })().catch(e => { if (vivo) setError("No se pudo armar el fixture: " + e.message); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Si es el mismo para todas las categorías, no hace falta nombrarlas
  const categoria = unaCat ? (categorias.length > 1 ? textoCategoria(unaCat.nombre) : "") : grupoSel && grupoSel.length < conPartidos.length ? grupoSel.map(c => c.nombre).join(", ") : "";

  function dibujar(canvas, i, grande) {
    const { cfg, imagenes, clubes: suyos, dominio, torneo, zona } = datos;
    dibujarFixture(canvas, { cfg, imagenes, clubes: suyos, dominio, medidas, grande, titulo: titulo.trim(), texto: texto.trim(), conResultados: conRes && !!unaCat,
      subtitulo: [categoria, zona, torneo].filter(Boolean).join(" · "), fechas: fechas.slice(i * porHoja, (i + 1) * porHoja), parte: cantidad > 1 ? `${i + 1} de ${cantidad}` : "" });
  }
  const clave = JSON.stringify([sel, conRes, salida, division, titulo, texto]);
  useEffect(() => { if (listo && canvasRef.current) dibujar(canvasRef.current, nroHoja, false); }, [listo, clave, nroHoja, fechas]); // eslint-disable-line react-hooks/exhaustive-deps

  function cambiar(cambio) {
    const nuevas = { ...opciones, ...cambio };
    setOpciones(nuevas); setHoja(0);
    try { localStorage.setItem(CLAVE, JSON.stringify(nuevas)); } catch { /* sin almacenamiento, no se recuerda */ }
  }
  const elegirCat = id => { setSel(id); setHoja(0); };

  const tituloImagen = [titulo.trim() || "Fixture", datos?.zona, categoria].filter(Boolean).join(" · ");
  const hojas = { cantidad, actual: nroHoja, clave, dibujar: (canvas, i) => dibujar(canvas, i, true) };
  const nombreHoja = papel ? "Hoja" : "Imagen";
  const vista = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <VistaFlyer canvasRef={canvasRef} listo={listo} error={error || !fechas.length} titulo={tituloImagen} ancho={ancho} />
      <PaginasFlyer hoja={nroHoja} cantidad={cantidad} setHoja={setHoja} nombre={nombreHoja} />
    </div>
  );
  const nombresDe = g => g.map(c => c.nombre).join(", ");

  return (
    <Modal titulo="Fixture completo" onClose={onClose} ancho={ancho ? 860 : undefined}>
      <div style={{ display: "grid", gridTemplateColumns: ancho ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        {!ancho && vista}
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {solapas}
          <Campo label="Para qué es">
            <div style={chips}>{[["vertical", "Imprimir A4 vertical"], ["horizontal", "Imprimir A4 horizontal"], ["imagen", "Compartir"]].map(([id, nombre]) => <Chip key={id} activo={salida === id} onClick={() => cambiar({ salida: id })}>{nombre}</Chip>)}</div>
            <ElegirDivision que="Fechas" ancho={division.ancho} largo={division.largo} maxLargo={MAX_LARGO} onCambio={c => cambiar({ [salida]: { ...division, ...c } })} />
            <div aria-live="polite" style={{ fontSize: 12, color: papel && letraChica(medidas) ? "#b45309" : "#6b7280" }}>
              {fechas.length} {fechas.length === 1 ? "fecha" : "fechas"} en {cantidad} {(cantidad === 1 ? nombreHoja : papel ? "Hojas" : "Imágenes").toLowerCase()}.
              {papel && letraChica(medidas) ? " La letra queda muy chica: poné menos fechas a lo largo." : ""}
            </div>
          </Campo>
          {conPartidos.length > 1 && (
            <Campo label="Categoría">
              <SelectAdmin value={sel} onChange={e => elegirCat(e.target.value)} aria-label="Categoría del fixture">
                {juntas.map((g, i) => <option key={i} value={`g${i}`}>{g.length === conPartidos.length ? "Todas las categorías" : `Iguales: ${nombresDe(g)}`}</option>)}
                {conPartidos.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </SelectAdmin>
              {iguales.length > 1 && (
                <div role="status" style={{ fontSize: 12, color: "#b45309" }}>
                  {juntas.length ? `No todas las categorías tienen los mismos partidos. Son distintas: ${nombresDe(iguales.slice(1).flat())}.` : "Cada categoría tiene partidos distintos: elegí cuál mostrar."}
                </div>
              )}
            </Campo>
          )}
          <Campo label="Contenido">
            {unaCat
              ? <div style={chips}>{[[false, "Solo partidos"], [true, "Con resultados"]].map(([v, nombre]) => <Chip key={nombre} activo={conRes === v} onClick={() => setConRes(v)}>{nombre}</Chip>)}</div>
              : <div style={{ fontSize: 12, color: "#6b7280" }}>Solo partidos. Para ponerle los resultados, elegí una categoría.</div>}
          </Campo>
          <Campo label="Título"><InputAdmin value={titulo} maxLength={40} onChange={e => setTitulo(e.target.value)} aria-label="Título del fixture" /></Campo>
          <Campo label="Texto de abajo (opcional)">
            <InputAdmin value={texto} maxLength={70} onChange={e => setTexto(e.target.value)} placeholder="Ej.: Desde las 9 hs · Predio Municipal" aria-label="Texto de abajo" />
          </Campo>
          <ErrorFlyer error={error} />
          {papel
            ? <BotonImprimir listo={listo} hojas={hojas} vertical={salida === "vertical"} titulo={tituloImagen} setError={setError} />
            : <BotonesFlyer canvasRef={canvasRef} listo={listo} nombre={tituloImagen} titulo={tituloImagen} dominio={datos?.dominio} setError={setError} hojas={hojas} />}
        </div>
        {ancho && vista}
      </div>
    </Modal>
  );
}
