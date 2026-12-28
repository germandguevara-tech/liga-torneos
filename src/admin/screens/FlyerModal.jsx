import { useState, useEffect, useMemo, useRef } from "react";
import { getDocs, collection } from "firebase/firestore";
import { Modal, Campo, InputAdmin, SelectAdmin } from "../AdminUI";
import { Chip } from "./FixturePorCruce";
import { useAncho } from "./TablasZona";
import { QueMostrar, FondoFlyer, BotonesFlyer, ErrorFlyer, VistaFlyer } from "./FlyerComun";
import { useQueMostrar, datosDelFlyer, chipsFlyer as chips } from "./flyerDatos";
import { cargarImagenes, celdaResultado, dibujarFlyer, DISENOS, TAMANOS } from "../../flyer";

// Arma el flyer de una fecha para las redes. Solo lee los partidos: no guarda ni cambia nada.
// El fondo propio se usa acá y no se sube a ningún lado.

// Con "Todas", un partido por cruce de clubes (el fixture es el mismo en todas las categorías).
// Si en alguna categoría se posterga, manda la que se juega.
function unoPorCruce(partidos, categorias) {
  const mapa = new Map();
  categorias.forEach(c => (partidos[c.docId] || []).forEach(p => {
    const clave = p.esLibre ? "libre|" + (p.localId || p.visitanteId) : p.orden ?? [p.localId, p.visitanteId].sort().join("|");
    const previo = mapa.get(clave);
    if (!previo || (previo.postergado && !p.postergado)) mapa.set(clave, p);
  }));
  return [...mapa.values()];
}

// Cada cruce con lo que pasó en cada categoría. Se busca por los clubes, y si en una categoría
// la localía está al revés, se dan vuelta los goles.
function conCeldas(lista, partidos, categorias) {
  return lista.map(p => p.esLibre ? p : { ...p, celdas: categorias.map(c => {
    const suyos = (partidos[c.docId] || []).filter(x => !x.esLibre);
    const igual = suyos.find(x => x.localId === p.localId && x.visitanteId === p.visitanteId);
    const alReves = !igual && suyos.find(x => x.localId === p.visitanteId && x.visitanteId === p.localId);
    return celdaResultado(igual || alReves, !!alReves);
  }) });
}

// Solo con "Todas las categorías"
const MODOS = [["partidos", "Partidos"], ["cruces", "Resultados por cruce"], ["grilla", "Resultados en grilla"]];

export default function FlyerModal({ zonaRef, ligaId, grupoId, jornada, categorias, clubes, partidos, catInicial, onClose }) {
  const ancho = useAncho();
  const canvasRef = useRef(null);
  const [datos,     setDatos]     = useState(null);   // liga, zona, torneo e imágenes
  const [error,     setError]     = useState("");
  const [diseno,    setDiseno]    = useState("cancha");
  const [tamano,    setTamano]    = useState("post");
  const [cat,       setCat]       = useState(categorias.length === 1 ? categorias[0].docId : catInicial);
  const [modo,      setModo]      = useState("partidos");
  // La categoría arranca tildada con una sola y destildada con todas (la fecha es la misma)
  const mostrar = useQueMostrar(cat !== "todas"), { conCat, ocultos } = mostrar;
  const [titulo,    setTitulo]    = useState(`Fecha ${jornada}`);
  const [texto,     setTexto]     = useState("");
  const [fondo,     setFondo]     = useState(null);   // { img, nombre }
  const [oscurecer, setOscurecer] = useState(55);

  const lista = useMemo(() => (cat === "todas" ? unoPorCruce(partidos, categorias) : [...(partidos[cat] || [])])
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)), [cat, partidos, categorias]);
  const resultados = useMemo(() => cat === "todas" && modo !== "partidos" ? { tipo: modo, cats: categorias.map(c => c.nombre || "") } : null, [cat, modo, categorias]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { z, zona, ...comunes } = await datosDelFlyer(zonaRef, ligaId);
      const grupo = grupoId && (z.grupos || []).length > 1 ? z.grupos.find(g => g.id === grupoId)?.nombre : "";
      // En los interzonales el rival es de otra zona: se busca entre los clubes del torneo
      const deLaFecha = [...new Set(Object.values(partidos).flat().flatMap(p => [p.localId, p.visitanteId]).filter(Boolean))];
      let todos = clubes;
      if (deLaFecha.some(id => !clubes.some(c => c.docId === id))) {
        const snap = await getDocs(collection(zonaRef.parent.parent, "clubes"));
        todos = snap.docs.map(x => ({ docId: x.id, ...x.data() }));
      }
      todos = todos.filter(c => deLaFecha.includes(c.docId));
      const imagenes = await cargarImagenes({ cfg: comunes.cfg, clubes: todos });
      if (vivo) setDatos({ ...comunes, imagenes, clubes: todos, zona: [zona, grupo].filter(Boolean).join(" · ") });
    })().catch(e => { if (vivo) setError("No se pudo armar el flyer: " + e.message); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!datos || !canvasRef.current) return;
    dibujarFlyer(canvasRef.current, { ...datos, diseno, tamano, titulo: titulo.trim(), texto: texto.trim(), resultados,
      partidos: resultados ? conCeldas(lista, partidos, categorias) : lista,
      categoria: cat === "todas" ? "Todas las categorías" : categorias.find(c => c.docId === cat)?.nombre,
      ocultar: conCat ? ocultos : [...ocultos, "categoria"], conResultados: cat !== "todas", fondo: fondo?.img, oscurecer: oscurecer / 100 });
  }, [datos, diseno, tamano, titulo, texto, lista, partidos, resultados, cat, categorias, conCat, ocultos, fondo, oscurecer]);

  function elegirCat(id) { setCat(id); mostrar.setConCat(id !== "todas"); }

  const nombreCat = cat === "todas" ? "" : categorias.find(c => c.docId === cat)?.nombre;
  const tituloImagen = [titulo.trim(), resultados && "Resultados", datos?.zona, nombreCat].filter(Boolean).join(" · ");
  const vista = <VistaFlyer canvasRef={canvasRef} listo={!!datos} error={error} titulo={titulo} ancho={ancho} />;

  return (
    <Modal titulo={`Flyer de la Fecha ${jornada}`} onClose={onClose} ancho={ancho ? 860 : undefined}>
      <div style={{ display: "grid", gridTemplateColumns: ancho ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        {!ancho && vista}
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Campo label="Diseño">
            <div style={chips}>{DISENOS.map(d => <Chip key={d.id} activo={diseno === d.id} onClick={() => setDiseno(d.id)}>{d.nombre}</Chip>)}</div>
          </Campo>
          <Campo label="Tamaño">
            <div style={chips}>{TAMANOS.map(t => <Chip key={t.id} activo={tamano === t.id} onClick={() => setTamano(t.id)}>{t.nombre}</Chip>)}</div>
          </Campo>
          {categorias.length > 1 && (
            <Campo label="Categoría">
              <SelectAdmin value={cat} onChange={e => elegirCat(e.target.value)} aria-label="Categoría del flyer">
                <option value="todas">Todas las categorías</option>
                {categorias.map(c => <option key={c.docId} value={c.docId}>{c.nombre}</option>)}
              </SelectAdmin>
            </Campo>
          )}
          {categorias.length > 1 && cat === "todas" && (
            <Campo label="Contenido">
              <div style={chips}>{MODOS.map(([id, nombre]) => <Chip key={id} activo={modo === id} onClick={() => setModo(id)}>{nombre}</Chip>)}</div>
            </Campo>
          )}
          <QueMostrar estado={mostrar} sin={lista.some(p => p.esLibre) ? [] : ["libre"]} />
          <Campo label="Título"><InputAdmin value={titulo} maxLength={40} onChange={e => setTitulo(e.target.value)} aria-label="Título del flyer" /></Campo>
          <Campo label="Texto de abajo (opcional)">
            <InputAdmin value={texto} maxLength={70} onChange={e => setTexto(e.target.value)} placeholder="Ej.: Desde las 9 hs · Predio Municipal" aria-label="Texto de abajo" />
          </Campo>
          <FondoFlyer fondo={fondo} setFondo={setFondo} oscurecer={oscurecer} setOscurecer={setOscurecer} setError={setError} />
          <ErrorFlyer error={error} />
          <BotonesFlyer canvasRef={canvasRef} listo={!!datos} nombre={["flyer", tituloImagen, tamano].join(" ")} titulo={tituloImagen} dominio={datos?.dominio} setError={setError} />
        </div>
        {ancho && vista}
      </div>
    </Modal>
  );
}
