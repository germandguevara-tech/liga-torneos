// Flyer de goleadores: los de cada categoría, o los de cada club (la ventana está en FlyerCuadros)
import { useState, useEffect } from "react";
import { Campo, SelectAdmin, InputAdmin } from "../AdminUI";
import { Chip } from "./FixturePorCruce";
import FlyerCuadros from "./FlyerCuadros";
import { datosDelFlyer, chipsFlyer as chips } from "./flyerDatos";
import { cargarImagenes } from "../../flyer";

// Cuántos jugadores por categoría (0: todos). Lo último elegido queda en el dispositivo
const CLAVE = "flyer-goleadores-cantidad", CANTIDADES = [5, 10, 12];
function leerCantidad() {
  try { const n = JSON.parse(localStorage.getItem(CLAVE)); return Number.isInteger(n) && n >= 0 ? n : 12; } catch { return 12; }
}

export default function FlyerGoleadoresModal({ zonaRef, ligaId, clubes, porCategoria, porClub, nota, hasta, vistaInicial, clubInicial, onClose }) {
  const [datos,    setDatos]    = useState(null);
  const [error,    setError]    = useState("");
  const [vista,    setVista]    = useState(vistaInicial);
  const [clubSel,  setClubSel]  = useState(clubInicial);
  const [catSel,   setCatSel]   = useState("todas");
  const [cantidad, setCantidad] = useState(leerCantidad);
  const [otra,     setOtra]     = useState(() => { const n = leerCantidad(); return n && !CANTIDADES.includes(n) ? String(n) : ""; });
  const [titulo,   setTitulo]   = useState("Goleadores");

  useEffect(() => {
    let vivo = true;
    (async () => {
      const comunes = await datosDelFlyer(zonaRef, ligaId);
      const imagenes = await cargarImagenes({ cfg: comunes.cfg, clubes });
      if (vivo) setDatos({ ...comunes, imagenes, hasta });
    })().catch(e => { if (vivo) setError("No se pudo armar el flyer: " + e.message); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function elegirCantidad(n) {
    setCantidad(n);
    try { localStorage.setItem(CLAVE, JSON.stringify(n)); } catch { /* sin almacenamiento, no se recuerda */ }
  }
  function escribir(texto) {
    const limpio = texto.replace(/\D/g, "").slice(0, 3);
    setOtra(limpio);
    if (Number(limpio) > 0) elegirCantidad(Number(limpio));
  }

  const esClub = vista === "club";
  const cat = porCategoria.length === 1 ? porCategoria[0].id : catSel;
  const cuadros = lista => lista.filter(c => cat === "todas" || c.id === cat).map(c => ({ id: c.id, titulo: c.titulo,
    filas: c.goleadores.slice(0, cantidad || undefined).map(g => ({ puesto: g.puesto, nombre: g.nombre, total: g.total, club: clubes.find(x => x.docId === g.clubId) })) }));
  const grupos = (esClub ? porClub.filter(x => clubSel === "todos" || x.club.docId === clubSel).map(x => ({ club: x.club, cuadros: cuadros(x.categorias) }))
    : [{ cuadros: cuadros(porCategoria) }]).filter(g => g.cuadros.length);
  const cuantos = !cantidad ? "" : cantidad === 1 ? "El goleador de cada categoría" : `Los ${cantidad} primeros de cada categoría`;

  return (
    <FlyerCuadros ventana="Flyer de goleadores" datos={datos} error={error} clubes={clubes} tipo={esClub ? "club" : "goleadores"} uno={cat !== "todas"} onClose={onClose}
      grupos={grupos} clave={JSON.stringify([vista, esClub && clubSel, cat, cantidad])} nombre="Goleadores" titulo={titulo} setTitulo={setTitulo}
      detalle={cat === "todas" && !esClub ? cuantos : ""} nota={nota} vacio={esClub ? "Ese club no tiene goles en esa categoría." : "No hay goles en esa categoría."}
      claveDivision={esClub ? "flyer-dividir-club" : "flyer-dividir"} dividirInicial={!esClub}>
      <Campo label="Contenido">
        <div style={chips}>{[["generales", "Generales"], ["club", "Por club"]].map(([id, n]) => <Chip key={id} activo={vista === id} onClick={() => setVista(id)}>{n}</Chip>)}</div>
      </Campo>
      {esClub && (
        <Campo label="Club">
          <SelectAdmin value={clubSel} onChange={e => setClubSel(e.target.value)} aria-label="Club del flyer">
            <option value="todos">Todos los clubes (una tanda)</option>
            {porClub.map(x => <option key={x.club.docId} value={x.club.docId}>{x.club.nombre}</option>)}
          </SelectAdmin>
        </Campo>
      )}
      {porCategoria.length > 1 && (
        <Campo label="Categoría">
          <SelectAdmin value={cat} onChange={e => setCatSel(e.target.value)} aria-label="Categoría del flyer">
            <option value="todas">Todas las categorías</option>
            {porCategoria.map(c => <option key={c.id} value={c.id}>{c.titulo}</option>)}
          </SelectAdmin>
        </Campo>
      )}
      <Campo label="Jugadores por categoría">
        <div style={{ ...chips, alignItems: "center" }}>
          {[...CANTIDADES, 0].map(n => <Chip key={n} activo={cantidad === n} onClick={() => { setOtra(""); elegirCantidad(n); }}>{n || "Todos"}</Chip>)}
          <InputAdmin value={otra} onChange={e => escribir(e.target.value)} inputMode="numeric" placeholder="Otra" aria-label="Otra cantidad de jugadores" style={{ width: 72, padding: "5px 10px", fontSize: 13 }} />
        </div>
      </Campo>
    </FlyerCuadros>
  );
}
