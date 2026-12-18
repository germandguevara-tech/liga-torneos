// Nueva temporada a partir de una anterior: se elige qué competencias traer y, de cada una,
// clubes, categorías (se pueden agregar, sacar, renombrar y reordenar), zonas y jugadores.
// Lo jugado nunca se copia. La lógica está en utils/copiarTemporada.js.

import { useState, useEffect } from "react";
import { collection, doc, getDocs, setDoc } from "firebase/firestore";
import { db } from "../../firebase";
import { usePuede } from "../permisos";
import { HeaderAdmin, Card, Campo, InputAdmin, SelectAdmin, BtnPrimary, Spinner } from "../AdminUI";
import { leerCompetencia, copiarCompetencia } from "../utils/copiarTemporada";

const ANIO_ACTUAL = new Date().getFullYear();

function nombreTemp(t) {
  return t.nombre || String(t.anio);
}

export default function CopiarTemporada({ liga, onBack, onListo }) {
  const puedeJugadores = usePuede()(liga.docId, "jugadores");
  const [temporadas, setTemporadas] = useState(null);
  const [anio,       setAnio]       = useState(String(ANIO_ACTUAL + 1));
  const [nombre,     setNombre]     = useState("");
  const [origenId,   setOrigenId]   = useState("");
  const [comps,      setComps]      = useState(null);   // [{ competencia, datos, opciones }]
  const [error,      setError]      = useState("");
  const [copiando,   setCopiando]   = useState(false);
  const [progreso,   setProgreso]   = useState([]);     // líneas de avance
  const [resultado,  setResultado]  = useState(null);

  const tempCol = collection(db, "ligas", liga.docId, "temporadas");

  useEffect(() => {
    getDocs(tempCol).then(s => {
      const ts = s.docs.map(d => ({ docId: d.id, ...d.data() }))
        .sort((a, b) => (b.anio || 0) - (a.anio || 0) || (a.orden ?? 0) - (b.orden ?? 0));
      setTemporadas(ts);
      if (ts.length) setOrigenId(ts[0].docId);
    }).catch(e => setError("No se pudieron leer las temporadas: " + e.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Al elegir la temporada de origen, se leen sus competencias con lo que tienen adentro
  useEffect(() => {
    if (!origenId) return;
    setComps(null);
    (async () => {
      try {
        const s = await getDocs(collection(tempCol, origenId, "competencias"));
        const lista = s.docs.map(d => ({ docId: d.id, ...d.data() }))
          .sort((a, b) => (a.orden ?? a.creadaEn ?? 0) - (b.orden ?? b.creadaEn ?? 0));
        const conDatos = await Promise.all(lista.map(async competencia => {
          const datos = await leerCompetencia(liga.docId, origenId, competencia.docId);
          return {
            competencia, datos,
            opciones: {
              copiar: true,
              clubes: true,
              categorias: datos.categorias.map(c => ({ clave: c.docId, docId: c.docId, nombre: c.nombre })),
              zonas: "no",
              jugadores: false,
            },
          };
        }));
        setComps(conDatos);
      } catch (e) {
        setError("No se pudo leer la temporada: " + e.message);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origenId]);

  function cambiar(i, cambios) {
    setComps(cs => cs.map((c, j) => j === i ? { ...c, opciones: { ...c.opciones, ...cambios } } : c));
  }

  function cambiarCats(i, fn) {
    setComps(cs => cs.map((c, j) => j === i ? { ...c, opciones: { ...c.opciones, categorias: fn(c.opciones.categorias) } } : c));
  }

  async function crear() {
    setError("");
    const n = parseInt(anio);
    if (!n || n < 2000 || n > 2100) return setError("Ingresá un año válido");
    const nombreFinal = nombre.trim() || String(n);
    if ((temporadas || []).some(t => nombreTemp(t).toLowerCase() === nombreFinal.toLowerCase())) {
      return setError("Ya existe una temporada con ese nombre");
    }
    const elegidas = (comps || []).filter(c => c.opciones.copiar);
    for (const c of elegidas) {
      const nombres = c.opciones.categorias.map(x => x.nombre.trim().toLowerCase());
      if (nombres.some(x => !x)) return setError(`${c.competencia.nombre}: hay una categoría sin nombre`);
      if (new Set(nombres).size !== nombres.length) return setError(`${c.competencia.nombre}: hay categorías con el mismo nombre`);
    }

    setCopiando(true);
    const lineas = [];
    const avisar = linea => { lineas.push(linea); setProgreso([...lineas]); };
    try {
      const tempRef = doc(tempCol);
      await setDoc(tempRef, { anio: n, nombre: nombreFinal, activa: false, creadaEn: Date.now(), orden: (temporadas || []).length });
      avisar(`Temporada ${nombreFinal} creada`);
      const resumen = [];
      for (let i = 0; i < elegidas.length; i++) {
        const c = elegidas[i];
        avisar(`Copiando ${c.competencia.nombre}...`);
        const r = await copiarCompetencia({
          ligaId: liga.docId,
          temporadaNuevaId: tempRef.id,
          origen: { temporadaId: origenId, competencia: c.competencia, datos: c.datos },
          opciones: { ...c.opciones, jugadores: c.opciones.jugadores && puedeJugadores },
          orden: i,
        });
        resumen.push({ nombre: c.competencia.nombre, ...r });
      }
      avisar("Listo");
      setResultado({ temporada: { docId: tempRef.id, anio: n, nombre: nombreFinal, activa: false }, resumen });
    } catch (e) {
      setError("Se cortó la copia: " + e.message + ". Lo que ya se copió quedó guardado; revisalo en la temporada nueva.");
    } finally {
      setCopiando(false);
    }
  }

  const origen = (temporadas || []).find(t => t.docId === origenId);

  if (resultado) {
    return (
      <Pantalla liga={liga} onBack={onBack}>
        <Card>
          <div style={{ padding: 16 }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: "#14532d" }}>✓ Temporada {resultado.temporada.nombre} creada</div>
            <div style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>Quedó inactiva: activala cuando quieras que se vea en el sitio.</div>
            <ul style={{ margin: "12px 0 0", paddingLeft: 18, fontSize: 13, color: "#374151" }}>
              {resultado.resumen.map(r => (
                <li key={r.competenciaId} style={{ marginBottom: 4 }}>
                  <b>{r.nombre}</b>: {r.clubes} clubes, {r.categorias} categorías, {r.zonas} zonas, {r.jugadores} jugadores
                </li>
              ))}
              {resultado.resumen.length === 0 && <li>Sin competencias (temporada vacía)</li>}
            </ul>
            <div style={{ marginTop: 14 }}>
              <BtnPrimary onClick={() => onListo(resultado.temporada)} fullWidth>Ir a la temporada</BtnPrimary>
            </div>
          </div>
        </Card>
      </Pantalla>
    );
  }

  return (
    <Pantalla liga={liga} onBack={onBack}>
      <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>
        Se copia la estructura, nunca lo jugado: sin partidos, resultados, goles, tarjetas, sanciones ni tablas.
        La temporada de origen no se toca.
      </div>

      <div style={{ display: "flex", gap: 10 }}>
        <div style={{ flex: "0 0 110px" }}>
          <Campo label="Año"><InputAdmin type="number" value={anio} onChange={e => setAnio(e.target.value)} /></Campo>
        </div>
        <div style={{ flex: 1 }}>
          <Campo label="Nombre (opcional)"><InputAdmin value={nombre} onChange={e => setNombre(e.target.value)} placeholder={anio} /></Campo>
        </div>
      </div>

      <Campo label="Copiar de">
        <SelectAdmin value={origenId} onChange={e => setOrigenId(e.target.value)} disabled={copiando}>
          {(temporadas || []).map(t => <option key={t.docId} value={t.docId}>{nombreTemp(t)}</option>)}
        </SelectAdmin>
      </Campo>

      {temporadas?.length === 0 && <div style={{ fontSize: 13, color: "#6b7280" }}>No hay temporadas para copiar.</div>}

      {origenId && comps === null && !error && <Spinner />}

      {comps?.length === 0 && <div style={{ fontSize: 13, color: "#6b7280" }}>{origen ? nombreTemp(origen) : "Esa temporada"} no tiene competencias.</div>}

      {comps?.map((c, i) => (
        <TarjetaCompetencia key={c.competencia.docId} c={c} puedeJugadores={puedeJugadores} deshabilitado={copiando}
          onCambiar={cambios => cambiar(i, cambios)} onCambiarCats={fn => cambiarCats(i, fn)} />
      ))}

      {error && <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 12, padding: "12px 16px", color: "#dc2626", fontSize: 13 }}>{error}</div>}

      {progreso.length > 0 && (
        <div style={{ fontSize: 12, color: "#374151", background: "#fff", borderRadius: 12, padding: "10px 14px", border: "1px solid #dcfce7" }}>
          {progreso.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      )}

      <BtnPrimary onClick={crear} disabled={copiando || comps === null} fullWidth>
        {copiando ? "Copiando..." : `Crear temporada ${nombre.trim() || anio}`}
      </BtnPrimary>
    </Pantalla>
  );
}

function Pantalla({ liga, onBack, children }) {
  return (
    <div style={{ minHeight: "100vh", background: "#f0fdf4", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <HeaderAdmin titulo="Nueva temporada" subtitulo={`${liga.nombre} · copiando de otra`} onBack={onBack} />
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, maxWidth: 600, margin: "0 auto" }}>
        {children}
      </div>
    </div>
  );
}

const estiloCheck = { display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, color: "#111827", cursor: "pointer" };
const botonMini = { background: "none", border: "1px solid #e5e7eb", borderRadius: 6, cursor: "pointer", fontSize: 11, padding: "2px 6px", color: "#6b7280" };

function TarjetaCompetencia({ c, puedeJugadores, deshabilitado, onCambiar, onCambiarCats }) {
  const { competencia, datos, opciones } = c;
  const mover = (idx, dir) => onCambiarCats(cats => {
    const t = idx + dir;
    if (t < 0 || t >= cats.length) return cats;
    const n = [...cats];
    [n[idx], n[t]] = [n[t], n[idx]];
    return n;
  });
  const sacadas = datos.categorias.filter(v => !opciones.categorias.some(x => x.docId === v.docId));

  return (
    <Card>
      <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10, opacity: deshabilitado ? 0.6 : 1 }}>
        <label style={{ ...estiloCheck, fontWeight: 700, fontSize: 14 }}>
          <input type="checkbox" checked={opciones.copiar} disabled={deshabilitado} onChange={e => onCambiar({ copiar: e.target.checked })} />
          {competencia.nombre}
        </label>

        {opciones.copiar && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingLeft: 22 }}>
            <label style={estiloCheck}>
              <input type="checkbox" checked={opciones.clubes} disabled={deshabilitado}
                onChange={e => onCambiar({ clubes: e.target.checked, ...(e.target.checked ? {} : { jugadores: false, zonas: opciones.zonas === "completa" ? "estructura" : opciones.zonas }) })} />
              <span>Clubes ({datos.clubes.length}) <span style={{ color: "#9ca3af", fontSize: 11 }}>con sus logos</span></span>
            </label>

            <div>
              <div style={{ fontSize: 13, color: "#111827", marginBottom: 6 }}>Categorías ({opciones.categorias.length})</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {opciones.categorias.map((cat, idx) => (
                  <div key={cat.clave} style={{ display: "flex", gap: 4, alignItems: "center" }}>
                    <input value={cat.nombre} disabled={deshabilitado}
                      onChange={e => onCambiarCats(cats => cats.map((x, j) => j === idx ? { ...x, nombre: e.target.value } : x))}
                      placeholder="Nombre de la categoría"
                      style={{ flex: 1, minWidth: 0, fontSize: 13, padding: "5px 8px", borderRadius: 8, border: `1px solid ${cat.docId ? "#e5e7eb" : "#86efac"}`, background: cat.docId ? "#fff" : "#f0fdf4" }} />
                    <button style={botonMini} disabled={deshabilitado || idx === 0} onClick={() => mover(idx, -1)}>▲</button>
                    <button style={botonMini} disabled={deshabilitado || idx === opciones.categorias.length - 1} onClick={() => mover(idx, 1)}>▼</button>
                    <button style={{ ...botonMini, color: "#dc2626" }} disabled={deshabilitado} title="No copiar esta categoría"
                      onClick={() => onCambiarCats(cats => cats.filter((_, j) => j !== idx))}>✕</button>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 10, marginTop: 6, flexWrap: "wrap" }}>
                <button style={{ ...botonMini, color: "#166534", borderColor: "#86efac" }} disabled={deshabilitado}
                  onClick={() => onCambiarCats(cats => [{ clave: `nueva-${Date.now()}`, docId: null, nombre: "" }, ...cats])}>
                  + Categoría nueva
                </button>
                {sacadas.map(s => (
                  <button key={s.docId} style={botonMini} disabled={deshabilitado} title="Volver a copiarla"
                    onClick={() => onCambiarCats(cats => [...cats, { clave: s.docId, docId: s.docId, nombre: s.nombre }])}>
                    ↺ {s.nombre}
                  </button>
                ))}
              </div>
            </div>

            <Campo label={`Zonas (${datos.zonas.length})`}>
              <SelectAdmin value={opciones.zonas} disabled={deshabilitado || datos.zonas.length === 0} onChange={e => onCambiar({ zonas: e.target.value })}>
                <option value="no">No copiar (las armo de nuevo)</option>
                <option value="estructura">Copiar solo la estructura (sin clubes adentro)</option>
                <option value="completa" disabled={!opciones.clubes}>Copiar con sus clubes, como estaban</option>
              </SelectAdmin>
            </Campo>

            <label style={{ ...estiloCheck, opacity: opciones.clubes && puedeJugadores ? 1 : 0.5 }}>
              <input type="checkbox" checked={opciones.jugadores} disabled={deshabilitado || !opciones.clubes || !puedeJugadores || datos.jugadores.length === 0}
                onChange={e => onCambiar({ jugadores: e.target.checked })} />
              <span>
                Jugadores ({datos.jugadores.length})
                <div style={{ fontSize: 11, color: "#6b7280" }}>
                  Útil en torneos de equipos que se repiten. Quedan en el mismo club y categoría
                  (los de categorías que no se copian quedan afuera).
                  {!puedeJugadores && " Necesitás el permiso Jugadores."}
                </div>
              </span>
            </label>
          </div>
        )}
      </div>
    </Card>
  );
}
