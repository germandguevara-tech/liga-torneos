// Registro de cambios de una liga: todo lo que se cargó o cambió, de lo más nuevo a lo más viejo.
// Lo ven el admin general y quien tiene el permiso "usuarios" en la liga.
// Se puede filtrar por competencia y por usuario. Las entradas se borran solas al año.

import { useState, useEffect, useCallback } from "react";
import { collection, getDocs, query, where, orderBy, limit, startAfter } from "firebase/firestore";
import { db } from "../../firebase";
import { HeaderAdmin, Card, Campo, SelectAdmin, EmptyState, Spinner } from "../AdminUI";
import { useAlcance } from "../permisos";
import { EntradaRegistro, cargarCompetencias } from "../registro";

const POR_PAGINA = 50;

export default function RegistroLiga({ liga, onBack }) {
  const { todaLaLiga, enCompetencia } = useAlcance();
  const puedeTodas = todaLaLiga(liga.docId);
  const [competencias, setCompetencias] = useState(null);
  const [compId,   setCompId]   = useState("");      // "" = todas
  const [quienUid, setQuienUid] = useState("");      // "" = todos
  const [personas, setPersonas] = useState({});      // uid -> nombre (de lo que se va viendo)
  const [entradas, setEntradas] = useState([]);
  const [ultimo,   setUltimo]   = useState(null);
  const [hayMas,   setHayMas]   = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error,    setError]    = useState("");

  // Competencias que puede ver; quien está limitado arranca en la primera de las suyas
  useEffect(() => {
    cargarCompetencias(liga.docId)
      .then(cs => {
        const mias = cs.filter(c => enCompetencia(liga.docId, c.id));
        setCompetencias(mias);
        if (!puedeTodas && mias.length) setCompId(mias[0].id);
      })
      .catch(() => setCompetencias([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liga.docId]);

  const cargar = useCallback(async (desde) => {
    if (!puedeTodas && !compId) return;
    setCargando(true);
    setError("");
    try {
      const filtros = [where("ligaId", "==", liga.docId)];
      if (compId) filtros.push(where("competenciaId", "==", compId));
      if (quienUid) filtros.push(where("quienUid", "==", quienUid));
      const q = query(collection(db, "ligas_registro"), ...filtros, orderBy("cuando", "desc"),
        ...(desde ? [startAfter(desde)] : []), limit(POR_PAGINA));
      const s = await getDocs(q);
      const nuevas = s.docs.map(d => ({ id: d.id, ...d.data() }));
      setEntradas(prev => desde ? [...prev, ...nuevas] : nuevas);
      setUltimo(s.docs[s.docs.length - 1] || null);
      setHayMas(s.docs.length === POR_PAGINA);
      setPersonas(prev => {
        const p = { ...prev };
        for (const e of nuevas) if (e.quienUid) p[e.quienUid] = e.quienNombre;
        return p;
      });
    } catch (e) {
      setError("No se pudo leer el registro: " + e.message);
    } finally {
      setCargando(false);
    }
  }, [liga.docId, compId, quienUid, puedeTodas]);

  useEffect(() => { if (competencias !== null) cargar(null); }, [cargar, competencias]);

  // Agrupar por día para que se lea más fácil
  const porDia = [];
  for (const e of entradas) {
    const d = e.cuando?.toDate ? e.cuando.toDate() : new Date();
    const dia = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    if (!porDia.length || porDia[porDia.length - 1].dia !== dia) porDia.push({ dia, items: [] });
    porDia[porDia.length - 1].items.push(e);
  }

  const nombreComp = Object.fromEntries((competencias || []).map(c => [c.id, `${c.nombre} (${c.temporada})`]));

  return (
    <div style={{ minHeight: "100vh", background: "#f0fdf4", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <HeaderAdmin titulo="Registro de cambios" subtitulo={liga.nombre} onBack={onBack} />
      <div className="admin-ancho" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>
          Quién cargó o cambió cada cosa, y cuándo. Se guarda un año.
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 200px" }}>
            <Campo label="Competencia">
              <SelectAdmin value={compId} onChange={e => setCompId(e.target.value)}>
                {puedeTodas && <option value="">Todas</option>}
                {(competencias || []).map(c => <option key={c.id} value={c.id}>{c.nombre} · {c.temporada}</option>)}
              </SelectAdmin>
            </Campo>
          </div>
          <div style={{ flex: "1 1 200px" }}>
            <Campo label="Usuario">
              <SelectAdmin value={quienUid} onChange={e => setQuienUid(e.target.value)}>
                <option value="">Todos</option>
                {Object.entries(personas).sort((a, b) => a[1].localeCompare(b[1])).map(([uid, nombre]) =>
                  <option key={uid} value={uid}>{nombre}</option>)}
              </SelectAdmin>
            </Campo>
          </div>
        </div>

        {error && (
          <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 12, padding: "12px 16px", color: "#dc2626", fontSize: 13 }}>{error}</div>
        )}

        {!puedeTodas && competencias?.length === 0 ? (
          <EmptyState icono="historial" titulo="Sin competencias" descripcion="No tenés competencias asignadas en esta liga" />
        ) : cargando && entradas.length === 0 ? <Spinner /> : entradas.length === 0 && !error ? (
          <EmptyState icono="historial" titulo="Sin cambios" descripcion="Todavía no hay cambios registrados con estos filtros" />
        ) : (
          <>
            {porDia.map(g => (
              <div key={g.dia}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.5, margin: "6px 2px" }}>{g.dia}</div>
                <Card>
                  {g.items.map(e => (
                    <div key={e.id}>
                      <EntradaRegistro e={e} />
                      {!compId && e.competenciaId && nombreComp[e.competenciaId] && (
                        <div style={{ fontSize: 10, color: "#9ca3af", padding: "0 12px 8px", marginTop: -6 }}>{nombreComp[e.competenciaId]}</div>
                      )}
                    </div>
                  ))}
                </Card>
              </div>
            ))}
            {hayMas && (
              <button onClick={() => cargar(ultimo)} disabled={cargando}
                style={{ background: "#fff", border: "1px solid #dcfce7", borderRadius: 12, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "#166534" }}>
                {cargando ? "Cargando..." : "Ver más"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
