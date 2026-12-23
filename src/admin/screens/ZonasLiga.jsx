// Elegir otras zonas de la liga (de cualquier temporada y competencia), por ejemplo para
// sumar las amarillas o los goles del Apertura en el Clausura.
// Se guarda una lista de { ruta, nombre } con la ruta desde la liga:
//   "temporadas/{t}/competencias/{c}/zonas/{z}"
import { useState } from "react";
import { collection, doc, getDocs } from "firebase/firestore";
import { db } from "../../firebase";
import { Modal, BtnPrimary, Spinner } from "../AdminUI";

const porOrden = (a, b) => (a.orden ?? 0) - (b.orden ?? 0) || (a.nombre || "").localeCompare(b.nombre || "");

async function zonasDeLaLiga(ligaId) {
  const ligaRef = doc(db, "ligas", ligaId);
  const temps = (await getDocs(collection(ligaRef, "temporadas"))).docs.map(d => ({ id: d.id, ref: d.ref, ...d.data() }));
  temps.sort((a, b) => (b.anio ?? 0) - (a.anio ?? 0) || porOrden(a, b));
  const grupos = [];
  for (const t of temps) {
    const comps = (await getDocs(collection(t.ref, "competencias"))).docs.map(d => ({ id: d.id, ref: d.ref, ...d.data() })).sort(porOrden);
    for (const c of comps) {
      const zonas = (await getDocs(collection(c.ref, "zonas"))).docs.map(d => ({ id: d.id, ...d.data() })).sort(porOrden);
      if (!zonas.length) continue;
      grupos.push({
        titulo: `${t.nombre || t.anio || "Temporada"} · ${c.nombre || "Competencia"}`,
        zonas: zonas.map(z => ({
          ruta: `temporadas/${t.id}/competencias/${c.id}/zonas/${z.id}`,
          nombre: `${t.nombre || t.anio || ""} · ${c.nombre || ""} · ${z.nombre || "Zona"}`,
          corto: z.nombre || "Zona",
        })),
      });
    }
  }
  return grupos;
}

// valor: [{ ruta, nombre }]; zonaRuta: la ruta completa de esta zona (se excluye)
export function ElegirZonasLiga({ valor = [], onChange, zonaRuta, titulo }) {
  const ligaId = zonaRuta.split("/")[1];
  const propia = zonaRuta.split("/").slice(2).join("/");
  const [abierto, setAbierto] = useState(false);
  const [grupos, setGrupos] = useState(null);
  const [error, setError] = useState("");
  const [elegidas, setElegidas] = useState([]);

  function abrir() {
    setElegidas(valor.map(v => v.ruta));
    setAbierto(true);
    if (!grupos) zonasDeLaLiga(ligaId).then(setGrupos).catch(e => { setGrupos([]); setError(e.message); });
  }
  function aceptar() {
    const todas = (grupos || []).flatMap(g => g.zonas);
    onChange(elegidas.map(r => todas.find(z => z.ruta === r) || valor.find(v => v.ruta === r)).filter(Boolean)
      .map(z => ({ ruta: z.ruta, nombre: z.nombre })));
    setAbierto(false);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {valor.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {valor.map(v => (
            <span key={v.ruta} style={{ fontSize: 12, background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#166534", borderRadius: 20, padding: "3px 10px", fontWeight: 600 }}>
              {v.nombre}
            </span>
          ))}
        </div>
      ) : <div style={{ fontSize: 12, color: "#9ca3af" }}>Solo esta zona.</div>}
      <button onClick={abrir} style={{ alignSelf: "flex-start", background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 600, color: "#166534", cursor: "pointer" }}>
        {valor.length ? "Cambiar" : "Elegir otros torneos…"}
      </button>

      {abierto && (
        <Modal titulo={titulo} onClose={() => setAbierto(false)}>
          {grupos === null ? <Spinner /> : (
            <>
              {error && <div style={{ color: "#dc2626", fontSize: 12 }}>No se pudieron leer las zonas: {error}</div>}
              {grupos.map(g => {
                const zonas = g.zonas.filter(z => z.ruta !== propia);
                if (!zonas.length) return null;
                return (
                  <div key={g.titulo}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#166534", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 4 }}>{g.titulo}</div>
                    {zonas.map(z => {
                      const si = elegidas.includes(z.ruta);
                      return (
                        <label key={z.ruta} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 2px", fontSize: 13, cursor: "pointer" }}>
                          <input type="checkbox" checked={si}
                            onChange={() => setElegidas(prev => si ? prev.filter(r => r !== z.ruta) : [...prev, z.ruta])} />
                          {z.corto}
                        </label>
                      );
                    })}
                  </div>
                );
              })}
              <BtnPrimary onClick={aceptar} fullWidth>Listo</BtnPrimary>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
