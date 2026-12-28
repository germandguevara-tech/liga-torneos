import { useState, useEffect, useMemo, useRef } from "react";
import { getDoc, getDocs, collection, doc } from "firebase/firestore";
import { db } from "../../firebase";
import { Modal, BtnPrimary, Campo, InputAdmin, SelectAdmin, Spinner } from "../AdminUI";
import { Chip } from "./FixturePorCruce";
import { useAncho } from "./TablasZona";
import { compartirCanvas, nombreArchivo } from "../../compartir";
import { cargarImagenes, celdaResultado, dibujarFlyer, DISENOS, TAMANOS } from "../../flyer";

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
  const relojRef = useRef(null);
  const [copiado, setCopiado] = useState(false);
  const [datos,     setDatos]     = useState(null);   // liga, zona, torneo e imágenes
  const [error,     setError]     = useState("");
  const [diseno,    setDiseno]    = useState("cancha");
  const [tamano,    setTamano]    = useState("post");
  const [cat,       setCat]       = useState(categorias.length === 1 ? categorias[0].docId : catInicial);
  const [modo,      setModo]      = useState("partidos");
  const [conCat,    setConCat]    = useState(cat !== "todas");
  const [ocultos,   setOcultos]   = useState(leerOcultos);
  const [titulo,    setTitulo]    = useState(`Fecha ${jornada}`);
  const [texto,     setTexto]     = useState("");
  const [fondo,     setFondo]     = useState(null);   // { img, nombre }
  const [oscurecer, setOscurecer] = useState(55);
  const [saliendo,  setSaliendo]  = useState(false);

  const lista = useMemo(() => (cat === "todas" ? unoPorCruce(partidos, categorias) : [...(partidos[cat] || [])])
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)), [cat, partidos, categorias]);
  const resultados = useMemo(() => cat === "todas" && modo !== "partidos" ? { tipo: modo, cats: categorias.map(c => c.nombre || "") } : null, [cat, modo, categorias]);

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
    dibujarFlyer(canvasRef.current, { ...datos, diseno, tamano, titulo: titulo.trim(), texto: texto.trim(), resultados,
      partidos: resultados ? conCeldas(lista, partidos, categorias) : lista,
      categoria: cat === "todas" ? "Todas las categorías" : categorias.find(c => c.docId === cat)?.nombre,
      ocultar: conCat ? ocultos : [...ocultos, "categoria"], conResultados: cat !== "todas", fondo: fondo?.img, oscurecer: oscurecer / 100 });
  }, [datos, diseno, tamano, titulo, texto, lista, partidos, resultados, cat, categorias, conCat, ocultos, fondo, oscurecer]);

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
      const t = [titulo.trim(), resultados && "Resultados", datos.zona, nombreCat].filter(Boolean).join(" · ");
      await compartirCanvas(canvasRef.current, { nombreArchivo: nombreArchivo(["flyer", t, tamano].join(" ")), titulo: t, url: `https://${datos.dominio}`, soloDescargar });
    } catch (e) { setError("No se pudo guardar el flyer: " + e.message); }
    finally { setSaliendo(false); }
  }

  // En la compu: queda en el portapapeles, para pegarla en WhatsApp Web con Ctrl+V
  async function copiar() {
    setError("");
    try {
      const imagen = new Promise((ok, mal) => canvasRef.current.toBlob(b => b ? ok(b) : mal(new Error("sin imagen")), "image/png"));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": imagen })]);
      setCopiado(true);
      clearTimeout(relojRef.current);
      relojRef.current = setTimeout(() => setCopiado(false), 4000);
    } catch { setError("El navegador no dejó copiar la imagen. Usá Descargar."); }
  }

  const esCelu = window.matchMedia("(pointer: coarse)").matches && !!navigator.canShare;
  const puedeCopiar = !esCelu && !!navigator.clipboard?.write && !!window.ClipboardItem;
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
          {categorias.length > 1 && cat === "todas" && (
            <Campo label="Contenido">
              <div style={chips}>{MODOS.map(([id, nombre]) => <Chip key={id} activo={modo === id} onClick={() => setModo(id)}>{nombre}</Chip>)}</div>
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
            {puedeCopiar && <div style={{ flex: 1 }}><BtnPrimary fullWidth disabled={!datos || saliendo} onClick={copiar}>{copiado ? "✓ Copiada" : "Copiar imagen"}</BtnPrimary></div>}
            {puedeCopiar
              ? <button style={{ ...boton, borderRadius: 10, fontSize: 13, padding: "10px 16px" }} disabled={!datos || saliendo} onClick={() => sacar(true)}>Descargar</button>
              : <div style={{ flex: 1 }}><BtnPrimary fullWidth disabled={!datos || saliendo} onClick={() => sacar(true)}>Descargar</BtnPrimary></div>}
          </div>
          {puedeCopiar && <div role="status" style={{ fontSize: 12, color: "#6b7280", marginTop: -6 }}>{copiado ? "Lista: pegala en WhatsApp Web con Ctrl+V." : "Copiala y pegala en WhatsApp Web, sin descargar."}</div>}
        </div>
        {ancho && vista}
      </div>
    </Modal>
  );
}
