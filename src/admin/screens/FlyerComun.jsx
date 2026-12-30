// Partes que comparten las ventanas de flyers (FlyerModal, FlyerCuadros y FlyerFixtureModal)
import { useState, useRef, useEffect } from "react";
import { BtnPrimary, Campo, Spinner } from "../AdminUI";
import { compartirCanvas, compartirArchivos, archivoDeCanvas, nombreArchivo } from "../../compartir";
import { imprimirHojas } from "../../imprimir";
import { PARTES } from "./flyerDatos";
import { Chip } from "./FixturePorCruce";
import { Ic } from "../../Icono";

const boton = { border: "1px solid #d1fae5", background: "#fff", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 700, color: "#1a3a2a", cursor: "pointer" };

// sin: partes que no aplican. nombres: otro texto para alguna parte
export function QueMostrar({ estado, sin = [], nombres = {} }) {
  return (
    <div role="group" aria-label="Qué mostrar" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: "#374151" }}>Qué mostrar</span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))", gap: "8px 10px" }}>
        {PARTES.filter(([id]) => !sin.includes(id)).map(([id, nombre]) => (
          <label key={id} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, color: "#111827", cursor: "pointer" }}>
            <input type="checkbox" checked={id === "categoria" ? estado.conCat : !estado.ocultos.includes(id)} onChange={e => estado.tildar(id, e.target.checked)}
              style={{ width: 17, height: 17, margin: 0, accentColor: "#1a3a2a", cursor: "pointer" }} />
            {nombres[id] || nombre}
          </label>
        ))}
      </div>
    </div>
  );
}

// Imagen propia de fondo: se usa acá y no se sube a ningún lado
export function FondoFlyer({ fondo, setFondo, oscurecer, setOscurecer, setError }) {
  function elegir(e) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    setError("");
    const url = URL.createObjectURL(archivo), img = new Image();
    img.onload = () => { setFondo({ img, nombre: archivo.name }); URL.revokeObjectURL(url); };
    img.onerror = () => { URL.revokeObjectURL(url); setError("No se pudo abrir esa imagen. Probá con una foto JPG o PNG."); };
    img.src = url;
  }
  return (
    <Campo label="Fondo">
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label style={boton}>
          {fondo ? "Cambiar imagen" : "Usar una imagen mía"}
          <input type="file" accept="image/*" onChange={elegir} style={{ display: "none" }} />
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
  );
}

// Compartir (celular), Copiar imagen (compu) y Descargar.
// hojas: para sacar una o varias imágenes con más definición que la vista previa,
// { cantidad, actual, clave, dibujar(canvas, i), nombre(i)? }; clave cambia cuando cambia lo dibujado.
// Sin hojas, sale lo que está en la vista previa.
// Chrome en Android no comparte más de 10 archivos por vez: si son más, van en tandas
const POR_TANDA = 10;

export function BotonesFlyer({ canvasRef, listo, nombre, titulo, dominio, setError, hojas }) {
  const [copiado, setCopiado] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const relojRef = useRef(null);
  const [preparadas, setPreparadas] = useState(null);   // { clave, archivos }
  const [avance, setAvance] = useState(0);              // cuántas van listas
  const [tanda, setTanda] = useState({ clave: null, desde: 0 });
  const esCelu = window.matchMedia("(pointer: coarse)").matches && !!navigator.canShare;
  const cantidad = hojas?.cantidad || 1, clave = hojas?.clave;

  async function armarHojas(sigue = () => true) {
    const lienzo = document.createElement("canvas"), archivos = [];
    setAvance(0);
    try {
      for (let i = 0; i < cantidad && sigue(); i++) {
        hojas.dibujar(lienzo, i);
        archivos.push(await archivoDeCanvas(lienzo, hojas.nombre ? hojas.nombre(i) : nombreArchivo(nombre) + (cantidad > 1 ? `-${i + 1}-de-${cantidad}` : "")));
        if (sigue()) setAvance(i + 1);
        if (cantidad > 4) await new Promise(r => setTimeout(r, 0));   // deja responder a la pantalla
      }
    } finally { lienzo.width = lienzo.height = 0; }   // libera la memoria enseguida
    return archivos;
  }

  // El celular solo deja compartir apenas se toca el botón: las imágenes se preparan antes
  const preparar = esCelu && listo && !!hojas;
  useEffect(() => {
    if (!preparar) return;
    let vivo = true;
    const reloj = setTimeout(() => {
      armarHojas(() => vivo).then(archivos => { if (vivo) setPreparadas({ clave, archivos }); })
        .catch(e => { if (vivo) setError("No se pudo preparar la imagen: " + e.message); });
    }, 500);
    return () => { vivo = false; clearTimeout(reloj); };
  }, [preparar, clave]); // eslint-disable-line react-hooks/exhaustive-deps
  const preparando = preparar && preparadas?.clave !== clave;
  const quieto = !listo || saliendo || preparando;
  const enTandas = cantidad > POR_TANDA, desde = enTandas && tanda.clave === clave ? tanda.desde : 0, hasta = Math.min(cantidad, desde + POR_TANDA);
  const espera = "Preparando…" + (cantidad > 4 ? ` ${avance} de ${cantidad}` : "");

  async function sacar(soloDescargar) {
    setSaliendo(true); setError("");
    try {
      const opciones = { titulo, url: `https://${dominio}`, soloDescargar };
      if (hojas) {
        const todas = preparar ? preparadas.archivos : await armarHojas();
        const como = await compartirArchivos(soloDescargar ? todas : todas.slice(desde, hasta), opciones);
        if (!soloDescargar && como === "compartido" && enTandas) setTanda({ clave, desde: hasta < cantidad ? hasta : 0 });
      }
      else await compartirCanvas(canvasRef.current, { nombreArchivo: nombreArchivo(nombre), ...opciones });
    }
    catch (e) { setError("No se pudo guardar el flyer: " + e.message); }
    finally { setSaliendo(false); }
  }

  // En la compu: queda en el portapapeles, para pegarla en WhatsApp Web con Ctrl+V
  async function copiar() {
    setError("");
    try {
      const lienzo = hojas ? document.createElement("canvas") : canvasRef.current;
      if (hojas) hojas.dibujar(lienzo, hojas.actual);
      const imagen = new Promise((ok, mal) => lienzo.toBlob(b => b ? ok(b) : mal(new Error("sin imagen")), "image/png"));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": imagen })]);
      setCopiado(true);
      clearTimeout(relojRef.current);
      relojRef.current = setTimeout(() => setCopiado(false), 4000);
    } catch { setError("El navegador no dejó copiar la imagen. Usá Descargar."); }
  }

  const varias = cantidad > 1 ? ` las ${cantidad}` : "";
  const puedeCopiar = !esCelu && !!navigator.clipboard?.write && !!window.ClipboardItem;
  return (
    <>
      <div style={{ display: "flex", gap: 8 }}>
        {esCelu && <div style={{ flex: 1 }}><BtnPrimary fullWidth disabled={quieto} onClick={() => sacar(false)}>{preparando ? espera : enTandas ? `Compartir ${desde + 1} a ${hasta}` : "Compartir" + varias}</BtnPrimary></div>}
        {puedeCopiar && <div style={{ flex: 1 }}><BtnPrimary fullWidth disabled={quieto} onClick={copiar}>{copiado ? "✓ Copiada" : varias ? `Copiar la ${hojas.actual + 1}` : "Copiar imagen"}</BtnPrimary></div>}
        {puedeCopiar
          ? <button style={{ ...boton, borderRadius: 10, fontSize: 13, padding: "10px 16px" }} disabled={quieto} onClick={() => sacar(true)}>{saliendo && !preparar ? espera : "Descargar" + varias}</button>
          : <div style={{ flex: 1 }}><BtnPrimary fullWidth disabled={quieto} onClick={() => sacar(true)}>{saliendo && !preparar ? espera : "Descargar" + varias}</BtnPrimary></div>}
      </div>
      {esCelu && enTandas && <div style={{ fontSize: 12, color: "#6b7280", marginTop: -6 }}>El celular comparte hasta {POR_TANDA} por vez: al volver, el botón pasa a las siguientes.</div>}
      {puedeCopiar && <div role="status" style={{ fontSize: 12, color: "#6b7280", marginTop: -6 }}>{copiado ? "Lista: pegala en WhatsApp Web con Ctrl+V." : varias ? "Se copia la que estás viendo: pasá a la siguiente y copiala también." : "Copiala y pegala en WhatsApp Web, sin descargar."}</div>}
    </>
  );
}

export function ErrorFlyer({ error }) {
  return error ? <div role="alert" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#dc2626", borderRadius: 10, padding: "10px 12px", fontSize: 13 }}>{error}</div> : null;
}

export function VistaFlyer({ canvasRef, listo, error, titulo, ancho }) {
  return (
    <div style={{ background: "#f3f4f6", borderRadius: 12, padding: 10, display: "flex", justifyContent: "center", alignItems: "center", minHeight: 200 }}>
      {!listo && !error && <Spinner />}
      <canvas ref={canvasRef} role="img" aria-label={`Vista previa del flyer: ${titulo}`}
        style={{ display: listo ? "block" : "none", maxWidth: "100%", maxHeight: ancho ? "66vh" : "52vh", borderRadius: 6 }} />
    </div>
  );
}

// Flechas para ver cada imagen, cuando son varias
export function PaginasFlyer({ hoja, cantidad, setHoja, nombre = "Imagen" }) {
  if (cantidad < 2) return null;
  const flecha = (signo, paso, si) => (
    <button aria-label={`${nombre} ${paso < 0 ? "anterior" : "siguiente"}`} disabled={!si} onClick={() => setHoja(hoja + paso)}
      style={{ border: "1px solid #d1fae5", background: "#fff", borderRadius: 8, width: 44, height: 36, fontSize: 18, fontWeight: 700, color: si ? "#1a3a2a" : "#d1d5db", cursor: si ? "pointer" : "default" }}>{signo}</button>
  );
  return (
    <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 14, fontSize: 13, fontWeight: 700, color: "#374151" }}>
      {flecha("‹", -1, hoja > 0)}
      <span aria-live="polite">{nombre} {hoja + 1} de {cantidad}</span>
      {flecha("›", 1, hoja < cantidad - 1)}
    </div>
  );
}

// Cuántos cuadros van a lo ancho y a lo largo. que: "Tablas", "Fechas"
export function ElegirDivision({ que, ancho, largo, maxAncho = 3, maxLargo = 4, onCambio }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 4 }}>
      {[["ancho", ancho, maxAncho], ["largo", largo, maxLargo]].map(([id, valor, max]) => (
        <div key={id} role="group" aria-label={`${que} a lo ${id}`} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <span style={{ fontSize: 12, color: "#374151" }}>{que} a lo {id}</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{Array.from({ length: max }, (_, n) => n + 1).map(n => <Chip key={n} activo={valor === n} onClick={() => onCambio({ [id]: n })}>{n}</Chip>)}</div>
        </div>
      ))}
    </div>
  );
}

// hojas: { cantidad, dibujar(canvas, i) }
export function BotonImprimir({ listo, hojas, vertical, titulo, setError }) {
  const [armando, setArmando] = useState(false);
  async function imprimir() {
    setArmando(true); setError("");
    try { await imprimirHojas({ ...hojas, vertical, titulo }); }
    catch (e) { setError("No se pudo imprimir: " + e.message); }
    finally { setArmando(false); }
  }
  return (
    <>
      <BtnPrimary fullWidth disabled={!listo || armando} onClick={imprimir}>{armando ? "Preparando…" : <><Ic n="impresora" /> Imprimir o guardar PDF</>}</BtnPrimary>
      <div style={{ fontSize: 12, color: "#6b7280", marginTop: -6 }}>En la ventana que se abre elegí tu impresora, o «Guardar como PDF» para mandarlo por WhatsApp.</div>
    </>
  );
}
