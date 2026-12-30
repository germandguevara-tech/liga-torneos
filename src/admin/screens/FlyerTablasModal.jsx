// Flyer de posiciones o de Fair Play de una zona (la ventana está en FlyerCuadros)
import { useState, useEffect } from "react";
import { getDoc, collection, doc } from "firebase/firestore";
import { Campo, SelectAdmin } from "../AdminUI";
import { Chip } from "./FixturePorCruce";
import FlyerCuadros from "./FlyerCuadros";
import { datosDelFlyer, chipsFlyer as chips } from "./flyerDatos";
import { partidosDeZona } from "../sanciones";
import { textoCategoria } from "../../compartir";
import { calcularTabla, coloresDeZona } from "../../utils/tablaPosiciones";
import { calcularFairPlay, puntosFairPlay } from "../../utils/fairPlay";
import { puestos, hastaLaFecha } from "../../utils/goleadores";
import { cargarImagenes } from "../../flyer";

const TITULOS = { posiciones: "Tabla de posiciones", fairplay: "Fair Play" }, ZONA = "__zona__";

// Los cuadros: por categoría (y por grupo, en la copa por club) y al final el que junta todas
function armarCuadros({ zona, grupos, clubes, categorias, tablaConf, partidos: todos, sanciones: porCategoria }) {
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
  const fairPlay = (id, titulo, partidos, resaltada) => {
    const filas = calcularFairPlay({ partidos, clubes }), nros = puestos(filas, puntosFairPlay);
    return { id, titulo, resaltada, conAzul: filas.some(f => f.azules > 0), filas: filas.map((f, i) => ({ ...f, puesto: nros[i], pts: puntosFairPlay(f) })) };
  };
  const fairplay = !clubes.length ? [] : [
    ...categorias.map(c => fairPlay(c.docId, textoCategoria(c.nombre), deZona.filter(p => p.catId === c.docId))),
    ...(categorias.length > 1 ? [fairPlay(ZONA, "Todas las categorías", deZona, true)] : []),
  ];
  return { posiciones, fairplay, hasta: hastaLaFecha(deZona) };
}

// zona: con las reglas como están en pantalla (igual que la pestaña Tablas).
// categorias: las de la zona, con visible (las de tabla oculta en el sitio no salen en Posiciones)
export default function FlyerTablasModal({ zonaRef, ligaId, zona, grupos, clubes, categorias, tablaConf, onClose }) {
  const [datos,   setDatos]   = useState(null);
  const [error,   setError]   = useState("");
  const [tipo,    setTipo]    = useState("posiciones");
  const [sel,     setSel]     = useState("todas");
  const [titulos, setTitulos] = useState(TITULOS);
  // Fair Play, donde también está en el sitio
  const conFairPlay = zona.tipo === "liga" && !(zona.pestanasOcultas || []).includes("Fair Play");

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [comunes, partidos, sanciones] = await Promise.all([
        datosDelFlyer(zonaRef, ligaId),
        partidosDeZona(zonaRef, categorias),
        Promise.all(categorias.map(c => getDoc(doc(collection(zonaRef, "categorias"), c.docId)).then(s => [c.docId, s.data()?.sanciones || []]))),
      ]);
      const imagenes = await cargarImagenes({ cfg: comunes.cfg, clubes });
      if (vivo) setDatos({ ...comunes, imagenes, colores: coloresDeZona(zona),
        ...armarCuadros({ zona, grupos, clubes, categorias, tablaConf, partidos, sanciones: Object.fromEntries(sanciones) }) });
    })().catch(e => { if (vivo) setError("No se pudo armar el flyer: " + e.message); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const lista = datos?.[tipo] || [], fair = tipo === "fairplay";
  // Con un solo cuadro no hay "todas"
  const actual = lista.length === 1 ? lista[0] : lista.find(c => c.id === sel) || null;
  const conAzul = lista.some(c => c.conAzul);
  const cuadros = actual ? [actual] : fair ? lista.map(c => ({ ...c, conAzul })) : lista;

  return (
    <FlyerCuadros ventana="Flyer de la zona" datos={datos} error={error} clubes={clubes} tipo={tipo} uno={!!actual} onClose={onClose}
      grupos={lista.length ? [{ cuadros }] : []} clave={actual?.id || "todas"} nombre={TITULOS[tipo]}
      titulo={titulos[tipo]} setTitulo={t => setTitulos(x => ({ ...x, [tipo]: t }))}
      textoInicial={fair ? "Menos puntos, mejor Fair Play" : ""} vacio="No hay tablas para mostrar en esta zona.">
      {conFairPlay && (
        <Campo label="Contenido">
          <div style={chips}>{[["posiciones", "Posiciones"], ["fairplay", "Fair Play"]].map(([id, n]) => <Chip key={id} activo={tipo === id} onClick={() => { setTipo(id); setSel(id === "fairplay" ? ZONA : "todas"); }}>{n}</Chip>)}</div>
        </Campo>
      )}
      {lista.length > 1 && (
        <Campo label="Categoría">
          <SelectAdmin value={actual?.id || "todas"} onChange={e => setSel(e.target.value)} aria-label="Categoría del flyer">
            {fair && <option value={ZONA}>Toda la zona junta (una tabla)</option>}
            <option value="todas">{fair ? "Una tabla por categoría" : "Todas las categorías"}</option>
            {lista.filter(c => c.id !== ZONA).map(c => <option key={c.id} value={c.id}>{c.titulo}</option>)}
          </SelectAdmin>
        </Campo>
      )}
    </FlyerCuadros>
  );
}
