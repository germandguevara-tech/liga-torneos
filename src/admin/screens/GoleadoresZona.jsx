// Pestaña Goleadores de una zona: los de cada categoría y los de cada club. Solo para mirar y
// armar los flyers (los goles se cargan desde el fixture). El cálculo es el mismo del sitio.
import { useState, useEffect } from "react";
import { Card, SelectAdmin, Campo, EmptyState, Spinner } from "../AdminUI";
import { Logo, useAncho, ElegirTabla } from "./TablasZona";
import FlyerGoleadoresModal from "./FlyerGoleadoresModal";
import { partidosDeZona } from "../sanciones";
import { textoCategoria } from "../../compartir";
import { calcularGoleadores, golesDeOtrosTorneos, puestos, hastaLaFecha } from "../../utils/goleadores";
import { Ic } from "../../Icono";

const TONOS = { 1: "#d97706", 2: "#6b7280", 3: "#b45309" };
const conPuesto = lista => { const n = puestos(lista, g => g.total); return lista.map((g, i) => ({ ...g, puesto: n[i] })); };
const deOtros = g => [...g.deDonde.entries()].map(([z, c]) => `${c} en ${z}`).join(" · ");

function Lista({ titulo, filas, ancho, conClub, clubes }) {
  const conOtros = conClub && ancho && filas.some(g => g.otros > 0);
  const cols = `30px minmax(0,1.4fr) ${conClub && ancho ? "minmax(0,1fr) " : ""}${conOtros ? "84px 64px " : ""}56px`;
  const th = { fontSize: 11, fontWeight: 700, color: "#374151" }, num = { fontSize: 13, textAlign: "center", color: "#374151" };
  return (
    <Card style={{ padding: 0, overflow: "hidden" }}>
      {titulo && <div style={{ background: "#1a3a2a", color: "#4ade80", fontSize: 13, fontWeight: 700, padding: "8px 14px" }}>{titulo}</div>}
      <div style={{ display: "grid", gridTemplateColumns: cols, gap: 8, padding: "8px 14px", background: "#dcfce7", alignItems: "center" }}>
        <span style={th}>#</span><span style={th}>Jugador</span>{conClub && ancho && <span style={th}>Club</span>}
        {conOtros && <><span style={{ ...th, textAlign: "center" }}>Este torneo</span><span style={{ ...th, textAlign: "center" }}>Otros</span></>}
        <span style={{ ...th, textAlign: "center" }}>Goles</span>
      </div>
      {filas.map((g, i) => {
        const club = clubes.find(c => c.docId === g.clubId);
        return (
          <div key={i} style={{ display: "grid", gridTemplateColumns: cols, gap: 8, padding: "8px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center" }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: TONOS[g.puesto] || "#6b7280" }}>{g.puesto}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: "#111827", overflowWrap: "anywhere" }}>{g.nombre}</div>
              {conClub && !ancho && <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3, fontSize: 12, color: "#6b7280" }}><Logo club={club} size={18} />{club?.nombre || "—"}</div>}
              {!conOtros && g.otros > 0 && <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>{g.aca} acá + {deOtros(g)}</div>}
            </div>
            {conClub && ancho && <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, fontSize: 13, color: "#374151" }}><Logo club={club} size={24} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{club?.nombre || "—"}</span></div>}
            {conOtros && <><span style={num}>{g.aca}</span><span style={num} title={deOtros(g)}>{g.otros}</span></>}
            <span style={{ fontSize: 15, fontWeight: 800, textAlign: "center", color: "#111827" }}>{g.total}</span>
          </div>
        );
      })}
    </Card>
  );
}

// porCategoria: solo las que tienen goles. porClub: en orden alfabético, los de cada categoría
function ordenar({ partidos, externos, clubes, categorias }) {
  const porCategoria = categorias.map(c => ({ id: c.docId, titulo: textoCategoria(c.nombre), nombre: c.nombre,
    goleadores: conPuesto(calcularGoleadores({ partidos: partidos.filter(p => p.catId === c.docId), clubes, externos, categoria: c.nombre })) })).filter(c => c.goleadores.length);
  const porClub = clubes.map(club => ({ club, categorias: porCategoria
    .map(c => ({ ...c, goleadores: conPuesto(c.goleadores.filter(g => g.clubId === club.docId)) })).filter(c => c.goleadores.length) }))
    .filter(x => x.categorias.length).sort((a, b) => a.club.nombre.localeCompare(b.club.nombre));
  return { porCategoria, porClub, conOtros: !!externos, hasta: hastaLaFecha(partidos.filter(p => !p.esPlayoff)) };
}

// zona: con las reglas como están en pantalla. clubes: los de la zona
export function TabGoleadoresZona({ zonaRef, ligaId, zona, clubes, categorias }) {
  const ancho = useAncho();
  const [datos,   setDatos]   = useState(null);   // lo de ordenar()
  const [error,   setError]   = useState("");
  const [vista,   setVista]   = useState("generales");
  const [catSel,  setCatSel]  = useState("");
  const [clubSel, setClubSel] = useState("");
  const [flyer,   setFlyer]   = useState(false);
  const conPlayoff = zona.tipo === "copa_club" || zona.tipo === "elim_club";

  useEffect(() => {
    let vivo = true;
    (async () => {
      // En las copas por club, los goles del play off también cuentan (rondas publicadas)
      const partidos = await partidosDeZona(zonaRef, categorias, conPlayoff ? zona.tipoPlayoff || "club" : null, { soloPublicadas: true });
      const externos = await golesDeOtrosTorneos({ ligaId, rutas: zona.golesZonas, partidos, categorias: categorias.map(c => c.nombre) });
      if (vivo) setDatos(ordenar({ partidos, externos, clubes, categorias }));
    })().catch(e => { if (vivo) setError("No se pudieron cargar los goleadores: " + e.message); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div role="alert" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#dc2626", borderRadius: 10, padding: "10px 12px", fontSize: 13 }}>{error}</div>;
  if (!datos) return <Spinner />;
  const { porCategoria, porClub, conOtros, hasta } = datos;
  if (!porCategoria.length) return <EmptyState icono="pelota" titulo="Sin goles cargados" descripcion="Los goles se cargan en la pestaña Fixture, en cada partido" />;

  const cat = porCategoria.find(c => c.id === catSel) || porCategoria[0];
  const deClub = porClub.find(x => x.club.docId === clubSel) || porClub[0];
  const nota = conOtros ? `Se suman los goles de: ${zona.golesZonas.map(r => r.nombre).join(", ")}` : "";
  const boton = activo => ({ border: "none", background: activo ? "#1a3a2a" : "transparent", color: activo ? "#4ade80" : "#374151", borderRadius: 8, padding: "7px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer" });
  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div role="group" aria-label="Qué goleadores ver" style={{ display: "flex", background: "#fff", border: "1px solid #d1fae5", borderRadius: 10, padding: 3 }}>
          {[["generales", "Generales"], ["club", "Por club"]].map(([id, n]) => <button key={id} aria-pressed={vista === id} style={boton(vista === id)} onClick={() => setVista(id)}>{n}</button>)}
        </div>
        <button onClick={() => setFlyer(true)} title="Armar una imagen de los goleadores"
          style={{ background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12, color: "#374151", fontWeight: 600 }}><Ic n="imagen" /> Flyer</button>
      </div>
      {vista === "generales" ? <>
        <ElegirTabla opciones={porCategoria.map(c => ({ id: c.id, label: c.nombre }))} valor={cat.id} onChange={setCatSel} ancho={ancho} />
        <Lista filas={cat.goleadores} ancho={ancho} conClub clubes={clubes} />
      </> : <>
        <div style={{ maxWidth: ancho ? 360 : undefined }}>
          <Campo label="Club">
            <SelectAdmin value={deClub.club.docId} onChange={e => setClubSel(e.target.value)} aria-label="Club">
              {porClub.map(x => <option key={x.club.docId} value={x.club.docId}>{x.club.nombre}</option>)}
            </SelectAdmin>
          </Campo>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: ancho ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)", gap: 12, alignItems: "start" }}>
          {deClub.categorias.map(c => <Lista key={c.id} titulo={c.titulo} filas={c.goleadores} ancho={ancho} clubes={clubes} />)}
        </div>
      </>}
      {nota && <div style={{ fontSize: 12, color: "#6b7280" }}>{nota}.</div>}
      {flyer && (
        <FlyerGoleadoresModal zonaRef={zonaRef} ligaId={ligaId} clubes={clubes} porCategoria={porCategoria} porClub={porClub} nota={nota}
          hasta={hasta} vistaInicial={vista} clubInicial={vista === "club" ? deClub.club.docId : "todos"} onClose={() => setFlyer(false)} />
      )}
    </>
  );
}
