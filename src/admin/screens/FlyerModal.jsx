import { useState, useEffect, useMemo, useRef } from "react";
import { getDoc, getDocs, collection, doc } from "firebase/firestore";
import { db } from "../../firebase";
import { Modal, BtnPrimary, Campo, InputAdmin, SelectAdmin, Spinner } from "../AdminUI";
import { Chip } from "./FixturePorCruce";
import { useAncho } from "./TablasZona";
import { compartirCanvas, nombreArchivo } from "../../compartir";
import { cargarImagenes, dibujarFlyer, DISENOS, TAMANOS } from "../../flyer";

// Arma el flyer de una fecha para las redes. Solo lee los partidos: no guarda ni cambia nada.
// El fondo propio se usa acá y no se sube a ningún lado.

// Lo que se puede sacar del flyer. Lo destildado se recuerda en el dispositivo, salvo la
// categoría: arranca tildada con una sola y destildada con todas (la fecha es la misma).
const PARTES = [["liga", "Logo y liga"], ["categoria", "Categoría"], ["zona", "Zona"], ["torneo", "Torneo"], ["dia", "Día"], ["libre", "Libre"], ["sitio", "Sitio web"]];
const CLAVE = "flyer-ocultar";
function leerOcultos() {
  try { return (JSON.parse(localStorage.getItem(CLAVE)) || []).filter(p => p !== "categoria" && PARTES.some(([id]) => id === p)); }
  catch { return []; }
}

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

export default function FlyerModal({ zonaRef, ligaId, grupoId, jornada, categorias, clubes, partidos, catInicial, onClose }) {
  const ancho = useAncho();
  const canvasRef = useRef(null);
  const [datos,     setDatos]     = useState(null);   // liga, zona, torneo e imágenes
  const [error,     setError]     = useState("");
  const [diseno,    setDiseno]    = useState("cancha");
  const [tamano,    setTamano]    = useState("post");
  const [cat,       setCat]       = useState(categorias.length === 1 ? categorias[0].docId : catInicial);
  const [conCat,    setConCat]    = useState(cat !== "todas");
  const [ocultos,   setOcultos]   = useState(leerOcultos);
  const [titulo,    setTitulo]    = useState(`Fecha ${jornada}`);
  const [texto,     setTexto]     = useState("");
  const [fondo,     setFondo]     = useState(null);   // { img, nombre }
  const [oscurecer, setOscurecer] = useState(55);
  const [saliendo,  setSaliendo]  = useState(false);

  const lista = useMemo(() => (cat === "todas" ? unoPorCruce(partidos, categorias) : [...(partidos[cat] || [])])
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)), [cat, partidos, categorias]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [liga, zona, comp] = await Promise.all([getDoc(doc(db, "ligas", ligaId)), getDoc(zonaRef), getDoc(zonaRef.parent.parent)]);
      const d = liga.data() || {}, conf = d.configuracion || {}, z = zona.data() || {};
      const cfg = { nombre: conf.nombre || d.nombre || "Liga", color: conf.colorPrincipal || "#1a3a2a", acento: conf.colorAcento || "#4ade80", logoUrl: conf.logoUrl || d.logoUrl || null };
      const grupo = grupoId && (z.grupos || []).length > 1 ? z.grupos.find(g => g.id === grupoId)?.nombre : "";
      // En los interzonales el rival es de otra zona: se busca entre los clubes del torneo
      const deLaFecha = [...new Set(Object.values(partidos).flat().flatMap(p => [p.localId, p.visitanteId]).filter(Boolean))];
      let todos = clubes;
      if (deLaFecha.some(id => !clubes.some(c => c.docId === id))) {
        const snap = await getDocs(collection(zonaRef.parent.parent, "clubes"));
        todos = snap.docs.map(x => ({ docId: x.id, ...x.data() }));
      }
      todos = todos.filter(c => deLaFecha.includes(c.docId));
      const imagenes = await cargarImagenes({ cfg, clubes: todos });
      if (vivo) setDatos({ cfg, imagenes, clubes: todos, zona: [z.nombre, grupo].filter(Boolean).join(" · "), torneo: comp.data()?.nombre || "",
        dominio: (d.sitio?.dominios || [])[0] || window.location.host.replace(/^www\./, "") });
    })().catch(e => { if (vivo) setError("No se pudo armar el flyer: " + e.message); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!datos || !canvasRef.current) return;
    dibujarFlyer(canvasRef.current, { ...datos, diseno, tamano, titulo: titulo.trim(), texto: texto.trim(), partidos: lista,
      categoria: cat === "todas" ? "Todas las categorías" : categorias.find(c => c.docId === cat)?.nombre,
      ocultar: conCat ? ocultos : [...ocultos, "categoria"], conResultados: cat !== "todas", fondo: fondo?.img, oscurecer: oscurecer / 100 });
  }, [datos, diseno, tamano, titulo, texto, lista, cat, categorias, conCat, ocultos, fondo, oscurecer]);

  function elegirCat(id) { setCat(id); setConCat(id !== "todas"); }
  function tildar(parte, si) {
    if (parte === "categoria") { setConCat(si); return; }
    const nuevos = si ? ocultos.filter(p => p !== parte) : [...ocultos, parte];
    setOcultos(nuevos);
    try { localStorage.setItem(CLAVE, JSON.stringify(nuevos)); } catch { /* sin almacenamiento, no se recuerda */ }
  }

  function elegirFondo(e) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    setError("");
    const url = URL.createObjectURL(archivo), img = new Image();
    img.onload = () => { setFondo({ img, nombre: archivo.name }); URL.revokeObjectURL(url); };
    img.onerror = () => { URL.revokeObjectURL(url); setError("No se pudo abrir esa imagen. Probá con una foto JPG o PNG."); };
    img.src = url;
  }

  async function sacar(soloDescargar) {
    setSaliendo(true); setError("");
    try {
      const nombreCat = cat === "todas" ? "" : categorias.find(c => c.docId === cat)?.nombre;
      const t = [titulo.trim(), datos.zona, nombreCat].filter(Boolean).join(" · ");
      await compartirCanvas(canvasRef.current, { nombreArchivo: nombreArchivo(["flyer", t, tamano].join(" ")), titulo: t, url: `https://${datos.dominio}`, soloDescargar });
    } catch (e) { setError("No se pudo guardar el flyer: " + e.message); }
    finally { setSaliendo(false); }
  }

  const esCelu = window.matchMedia("(pointer: coarse)").matches && !!navigator.canShare;
  const chips = { display: "flex", gap: 6, flexWrap: "wrap" };
  const boton = { border: "1px solid #d1fae5", background: "#fff", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 700, color: "#1a3a2a", cursor: "pointer" };

  const vista = (
    <div style={{ background: "#f3f4f6", borderRadius: 12, padding: 10, display: "flex", justifyContent: "center", alignItems: "center", minHeight: 200 }}>
      {!datos && !error && <Spinner />}
      <canvas ref={canvasRef} role="img" aria-label={`Vista previa del flyer: ${titulo}`}
        style={{ display: datos ? "block" : "none", maxWidth: "100%", maxHeight: ancho ? "66vh" : "52vh", borderRadius: 6 }} />
    </div>
  );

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
          <div role="group" aria-label="Qué mostrar" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#374151" }}>Qué mostrar</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))", gap: "8px 10px" }}>
              {PARTES.filter(([id]) => id !== "libre" || lista.some(p => p.esLibre)).map(([id, nombre]) => (
                <label key={id} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, color: "#111827", cursor: "pointer" }}>
                  <input type="checkbox" checked={id === "categoria" ? conCat : !ocultos.includes(id)} onChange={e => tildar(id, e.target.checked)}
                    style={{ width: 17, height: 17, margin: 0, accentColor: "#1a3a2a", cursor: "pointer" }} />
                  {nombre}
                </label>
              ))}
            </div>
          </div>
          <Campo label="Título"><InputAdmin value={titulo} maxLength={40} onChange={e => setTitulo(e.target.value)} aria-label="Título del flyer" /></Campo>
          <Campo label="Texto de abajo (opcional)">
            <InputAdmin value={texto} maxLength={70} onChange={e => setTexto(e.target.value)} placeholder="Ej.: Desde las 9 hs · Predio Municipal" aria-label="Texto de abajo" />
          </Campo>
          <Campo label="Fondo">
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <label style={boton}>
                {fondo ? "Cambiar imagen" : "Usar una imagen mía"}
                <input type="file" accept="image/*" onChange={elegirFondo} style={{ display: "none" }} />
              </label>
              {fondo && <button style={{ ...boton, color: "#b91c1c", borderColor: "#fecaca" }} onClick={() => setFondo(null)}>Quitar</button>}
              {fondo && <span style={{ fontSize: 11, color: "#6b7280", overflowWrap: "anywhere" }}>{fondo.nombre}</span>}
            </div>
            {fondo && (
              <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "#374151" }}>
                Oscurecer
                <input type="range" min="0" max="80" step="5" value={oscurecer} onChange={e => setOscurecer(Number(e.target.value))} style={{ flex: 1 }} />
                <span style={{ width: 34, textAlign: "right" }}>{oscurecer}%</span>
              </label>
            )}
          </Campo>
          {error && <div role="alert" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#dc2626", borderRadius: 10, padding: "10px 12px", fontSize: 13 }}>{error}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            {esCelu && <div style={{ flex: 1 }}><BtnPrimary fullWidth disabled={!datos || saliendo} onClick={() => sacar(false)}>Compartir</BtnPrimary></div>}
            <div style={{ flex: 1 }}><BtnPrimary fullWidth disabled={!datos || saliendo} onClick={() => sacar(true)}>Descargar</BtnPrimary></div>
          </div>
        </div>
        {ancho && vista}
      </div>
    </Modal>
  );
}
