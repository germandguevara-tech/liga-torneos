// Libro de sanciones: todas las cargadas (activas, cumplidas y anotadas), con filtros y Excel.
// Es el control de la liga: acá se ve todo, se muestre o no en el sitio.
import { useState, useEffect, useMemo } from "react";
import { collection, getDocs, limit, query } from "firebase/firestore";
import { Card, EmptyState, Spinner } from "../AdminUI";
import { CLASES, claseDe, cargoDe, esDeTodoElClub, calcularSuspension, datosDeOtrasZonas, nombreFecha, textoFechas, exportarSancionesExcel } from "../sanciones";
import { privadosDe } from "../jugadoresPrivado";
import { Ic } from "../../Icono";

const dia = iso => { if (!iso) return ""; const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };
const sel = { border: "1px solid #d1fae5", borderRadius: 8, padding: "7px 10px", fontSize: 12, background: "#f0fdf4", outline: "none", minWidth: 0, flex: "1 1 130px" };
const ESTADO = {
  activa:   { nombre: "Activa",   fondo: "#fee2e2", color: "#991b1b" },
  cumplida: { nombre: "Cumplida", fondo: "#dcfce7", color: "#166534" },
  anotada:  { nombre: "Anotada",  fondo: "#e0f2fe", color: "#0369a1" },
};

function filaDe(s, partidos, zona, notas, privados) {
  const est = calcularSuspension(partidos, s);
  const estado = s.cumplida || (!est.sinFixture && est.cumplida) ? "cumplida" : est.modo === "anotada" ? "anotada" : "activa";
  const nom = j => nombreFecha(partidos, s, j);
  const cant = Number(s.cantidadFechas) || 1;
  const sancion = est.modo === "dia" ? `Hasta el ${dia(s.hastaDia)}`
    : est.modo === "anotada" ? "Sin suspensión"
    : `${cant} fecha${cant === 1 ? "" : "s"}${est.fechas.length ? ` (${textoFechas(est.fechas, nom)})` : ""}`;
  const n = notas?.get(s.docId);
  return {
    id: zona.id + s.docId, s, clase: claseDe(s), estadoId: estado, zona: zona.nombre, creadoEn: s.creadoEn || 0,
    tipo: CLASES[claseDe(s)].nombre, nombre: s.jugadorNombre || "", cargo: claseDe(s) === "directivo" ? cargoDe(s) : "",
    dni: n?.dni || privados?.get(s.jugadorDocId)?.dni || s.jugadorDni || "", club: s.clubNombre || "",
    categoria: esDeTodoElClub(s) ? "Todo el club" : (s.categoriaNombre || ""),
    fecha: s.origen?.tipo === "arrastre" ? "Otro torneo" : [nom(s.fechaSancion), s.enCategoriaNombre].filter(Boolean).join(" · "),
    sancion, estado: ESTADO[estado].nombre, motivo: s.motivo || "", observaciones: n?.observaciones || "",
    cargada: s.creadoEn ? new Date(s.creadoEn).toLocaleDateString("es-AR") : "",
  };
}

export default function LibroSanciones({ zonaRef, ligaId, suspensiones, partidos, notas, ancho }) {
  const [zonas,  setZonas]  = useState(null);     // zonas del torneo
  const [otras,  setOtras]  = useState(null);     // sanciones de las demás zonas (se leen al pedirlas)
  const [todo,   setTodo]   = useState(false);
  const [privados, setPrivados] = useState(null); // DNI de los jugadores sancionados
  const [clase,  setClase]  = useState("");
  const [club,   setClub]   = useState("");
  const [estado, setEstado] = useState("");

  useEffect(() => {
    getDocs(zonaRef.parent).then(s => setZonas(s.docs.map(d => ({ id: d.id, ref: d.ref, nombre: d.data().nombre || "" })))).catch(() => setZonas([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let vigente = true;
    privadosDe([...suspensiones, ...(otras || []).flatMap(z => z.suspensiones)].map(s => s.jugadorDocId)).then(m => { if (vigente) setPrivados(m); });
    return () => { vigente = false; };
  }, [suspensiones, otras]);

  async function verTodo(si) {
    setTodo(si);
    if (!si || otras) return;
    // Zonas sin ninguna sanción: ni se leen sus partidos
    const con = (await Promise.all(zonas.filter(z => z.id !== zonaRef.id).map(async z => {
      const s = await getDocs(query(collection(z.ref, "suspensiones"), limit(1))).catch(() => null);
      return s && !s.empty ? z : null;
    }))).filter(Boolean);
    const datos = await datosDeOtrasZonas(ligaId, con.map(z => ({ ruta: z.ref.path.split("/").slice(2).join("/"), nombre: z.nombre })));
    setOtras(datos.map((d, i) => ({ ...d, id: con[i].id })));
  }

  const filas = useMemo(() => {
    const esta = { id: zonaRef.id, nombre: zonas?.find(z => z.id === zonaRef.id)?.nombre || "" };
    return [
      ...suspensiones.filter(s => !s.descartada).map(s => filaDe(s, partidos, esta, notas, privados)),
      ...(todo && otras ? otras.flatMap(z => z.suspensiones.filter(s => !s.descartada).map(s => filaDe(s, z.partidos, z, notas, privados))) : []),
    ].sort((a, b) => b.creadoEn - a.creadoEn);
  }, [suspensiones, partidos, notas, privados, zonas, otras, todo, zonaRef.id]);

  if (!zonas) return <Spinner />;
  const clubes = [...new Set(filas.map(f => f.club).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const vistas = filas.filter(f => (!clase || f.clase === clase) && (!club || f.club === club) && (!estado || f.estadoId === estado));
  const cols = `minmax(0,1.4fr) minmax(0,1fr) minmax(0,1.2fr) minmax(0,1.6fr) 84px`;
  const chip = f => <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 20, whiteSpace: "nowrap", background: ESTADO[f.estadoId].fondo, color: ESTADO[f.estadoId].color }}>{f.estado}</span>;
  const quien = f => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontWeight: 700, fontSize: 13, color: "#111827" }}><Ic n={CLASES[f.clase].icono} /> {f.nombre}</div>
      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1 }}>{f.cargo || (f.clase === "jugador" ? f.tipo : "")}{f.dni ? ` · DNI ${f.dni}` : ""}</div>
    </div>
  );
  const textos = f => <>
    {f.motivo && <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1 }}>{f.motivo}</div>}
    {f.observaciones && <div style={{ fontSize: 11, color: "#92400e", marginTop: 2 }}><Ic n="candado" /> {f.observaciones}</div>}
  </>;

  return (
    <>
      <Card>
        <div style={{ padding: "10px 14px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {zonas.length > 1 && (
            <select aria-label="Zona" value={todo ? "todo" : ""} onChange={e => verTodo(!!e.target.value)} style={sel}>
              <option value="">Esta zona</option>
              <option value="todo">Todo el torneo</option>
            </select>
          )}
          <select aria-label="Tipo" value={clase} onChange={e => setClase(e.target.value)} style={sel}>
            <option value="">Todos los tipos</option>
            {Object.entries(CLASES).map(([id, k]) => <option key={id} value={id}>{k.plural}</option>)}
          </select>
          <select aria-label="Club" value={club} onChange={e => setClub(e.target.value)} style={sel}>
            <option value="">Todos los clubes</option>
            {clubes.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select aria-label="Estado" value={estado} onChange={e => setEstado(e.target.value)} style={sel}>
            <option value="">Activas y cumplidas</option>
            <option value="activa">Activas</option>
            <option value="cumplida">Cumplidas</option>
            <option value="anotada">Anotadas (sin suspensión)</option>
          </select>
          <button disabled={!vistas.length} onClick={() => exportarSancionesExcel({ filas: vistas, titulo: `Sanciones${todo ? "" : ` ${zonas.find(z => z.id === zonaRef.id)?.nombre || ""}`}` })}
            style={{ background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "7px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#374151", opacity: vistas.length ? 1 : 0.5 }}><Ic n="bajar" /> Excel</button>
        </div>
      </Card>
      {todo && !otras ? <Spinner /> : vistas.length === 0 ? <EmptyState icono="planilla" titulo="Sin sanciones" descripcion="No hay sanciones cargadas con estos filtros" /> : (
        <Card>
          <div style={{ padding: "8px 14px", background: "#dcfce7", fontSize: 11, fontWeight: 700, color: "#166534", display: ancho ? "grid" : "block", gridTemplateColumns: cols, gap: 10 }}>
            {ancho ? <><span>Sancionado</span><span>Club</span><span>Cuándo</span><span>Sanción</span><span>Estado</span></> : `${vistas.length} ${vistas.length === 1 ? "sanción" : "sanciones"}`}
          </div>
          {vistas.map(f => ancho ? (
            <div key={f.id} style={{ display: "grid", gridTemplateColumns: cols, gap: 10, padding: "10px 14px", borderTop: "1px solid #f0fdf4", alignItems: "center", fontSize: 12, color: "#374151" }}>
              {quien(f)}
              <div>{f.club}<div style={{ fontSize: 11, color: "#6b7280" }}>{f.categoria}</div></div>
              <div>{f.fecha}{todo && <div style={{ fontSize: 11, color: "#6b7280" }}>{f.zona}</div>}</div>
              <div><b style={{ fontWeight: 600 }}>{f.sancion}</b>{textos(f)}</div>
              <span>{chip(f)}</span>
            </div>
          ) : (
            <div key={f.id} style={{ padding: "11px 14px", borderTop: "1px solid #f0fdf4", fontSize: 12, color: "#374151", display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><div style={{ flex: 1, minWidth: 0 }}>{quien(f)}</div>{chip(f)}</div>
              <div>{f.club} · {f.categoria}</div>
              <div style={{ color: "#6b7280" }}>{f.fecha}{todo ? ` · ${f.zona}` : ""}</div>
              <div><b style={{ fontWeight: 600 }}>{f.sancion}</b>{textos(f)}</div>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
