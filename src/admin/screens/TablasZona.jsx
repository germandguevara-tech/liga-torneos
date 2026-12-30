// Partes de la pestaña Tablas de una zona:
//   - ElegirTabla: botones en la compu, selector en el celular
//   - TablaPosicionesTablas: la tabla (en la compu con GF, GC, Fair Play y últimos 5)
//   - ListaDescuentos: los descuentos manuales y los automáticos por W.O., juntos
//   - DetalleClubModal: al tocar un club, sus partidos y descuentos
import { useState, useEffect } from "react";
import { Card, Modal, SelectAdmin, Campo } from "../AdminUI";
import { colorDeFila, leyendaColores } from "../../utils/tablaPosiciones";
import { Ic } from "../../Icono";

export function useAncho() {
  const mq = "(min-width: 900px)";
  const [ancho, setAncho] = useState(() => window.matchMedia(mq).matches);
  useEffect(() => {
    const m = window.matchMedia(mq);
    const f = () => setAncho(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return ancho;
}

const iniciales = n => (n || "").split(" ").filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
export function Logo({ club, size = 20 }) {
  if (club?.logoUrl) return <img src={club.logoUrl} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: "1.5px solid #dcfce7" }} />;
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: "#f0fdf4", border: "1.5px solid #dcfce7", display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.36, fontWeight: 700, color: "#1a3a2a", flexShrink: 0 }}>
      {iniciales(club?.nombre)}
    </div>
  );
}

const fechaCorta = iso => { if (!iso) return ""; const [, m, d] = iso.split("-"); return `${d}/${m}`; };

// ── Elegir qué tabla ver ─────────────────────────────────────────────────────────
export function ElegirTabla({ opciones, valor, onChange, ancho }) {
  if (opciones.length <= 1) return null;
  if (!ancho) {
    return (
      <Campo label="Ver tabla de">
        <SelectAdmin value={valor} onChange={e => onChange(e.target.value)}>
          {opciones.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </SelectAdmin>
      </Campo>
    );
  }
  const b = activo => ({ border: activo ? "1px solid #1a3a2a" : "1px solid #d1fae5", background: activo ? "#1a3a2a" : "#fff", color: activo ? "#4ade80" : "#374151", borderRadius: 20, padding: "6px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" });
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      {opciones.map(o => <button key={o.id} style={b(o.id === valor)} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  );
}

// ── Resultados de un club ────────────────────────────────────────────────────────
// Partidos de un club, ordenados por fecha. resultado: "G" | "E" | "P" | null (sin jugar)
export function partidosDelClub(partidos, clubId) {
  return partidos
    .filter(p => !p.esLibre && (p.localId === clubId || p.visitanteId === clubId))
    .map(p => {
      const esLocal = p.localId === clubId;
      const propios = esLocal ? p.golesLocal : p.golesVisitante, ajenos = esLocal ? p.golesVisitante : p.golesLocal;
      let resultado = null;
      if (p.jugado) resultado = p.perdidoAmbos ? "P" : (propios ?? 0) > (ajenos ?? 0) ? "G" : (propios ?? 0) === (ajenos ?? 0) ? "E" : "P";
      return { ...p, esLocal, propios, ajenos, resultado };
    })
    .sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0) || (a.fecha || "").localeCompare(b.fecha || ""));
}

const COLOR_RES = { G: "#16a34a", E: "#9ca3af", P: "#dc2626" };
const TITULO_RES = { G: "Ganó", E: "Empató", P: "Perdió" };

function Ultimos({ lista }) {
  const ult = lista.filter(p => p.resultado).slice(-5);
  return (
    <span style={{ display: "inline-flex", gap: 3, justifyContent: "center" }}>
      {ult.map(p => (
        <span key={(p.catId || "") + p.docId} title={`Fecha ${p.jornada}: ${TITULO_RES[p.resultado]} ${p.propios ?? 0}-${p.ajenos ?? 0}`}
          style={{ width: 9, height: 9, borderRadius: "50%", background: COLOR_RES[p.resultado] }} />
      ))}
      {ult.length === 0 && <span style={{ fontSize: 10, color: "#d1d5db" }}>—</span>}
    </span>
  );
}

// ── Tabla de posiciones ──────────────────────────────────────────────────────────
// partidos: si viene (tabla de una categoría), muestra los últimos 5 en la compu
export function TablaPosicionesTablas({ tabla, colores, ancho, partidos, fairPlay, onClub }) {
  const cols = ancho
    ? ["#", "Club", "Pts", "PJ", "G", "E", "P", "GF", "GC", "DG", ...(fairPlay ? ["FP"] : []), ...(partidos ? ["Últimos"] : [])]
    : ["#", "Club", "Pts", "PJ", "G", "E", "P", "DG"];
  const medida = { "#": "24px", Club: "minmax(0,1fr)", Pts: "48px", Últimos: "84px", FP: "36px" };
  const grid = cols.map(c => medida[c] || (ancho ? "40px" : "26px")).join(" ");
  const titulos = { PJ: "Partidos jugados", G: "Ganados", E: "Empatados", P: "Perdidos", GF: "Goles a favor", GC: "Goles en contra", DG: "Diferencia de gol", FP: "Fair Play: amarilla 1, azul 2, roja 3 (menos es mejor)", Últimos: "Últimos 5 partidos (el último a la derecha)" };
  const fs = ancho ? 13 : 12;

  return (
    <>
      <Card>
        <div style={{ display: "grid", gridTemplateColumns: grid, padding: ancho ? "9px 14px" : "8px 12px", background: "#dcfce7", gap: 2 }}>
          {cols.map(h => (
            <span key={h} title={titulos[h]} style={{ fontSize: ancho ? 11 : 10, color: "#166534", fontWeight: 700, textAlign: h !== "Club" ? "center" : "left" }}>{h}</span>
          ))}
        </div>
        {tabla.length === 0
          ? <div style={{ padding: 16, fontSize: 13, color: "#9ca3af", textAlign: "center" }}>Sin resultados aún</div>
          : tabla.map((r, i) => {
              const dg = r.gf - r.gc;
              const color = colorDeFila(i, colores);
              const celda = (txt, extra = {}) => <span style={{ fontSize: fs, textAlign: "center", color: "#374151", ...extra }}>{txt}</span>;
              return (
                <div key={r.docId} onClick={onClub ? () => onClub(r) : undefined} className={onClub ? "fila-tabla" : undefined}
                  title={onClub ? "Ver partidos y descuentos" : undefined}
                  style={{ display: "grid", gridTemplateColumns: grid, padding: ancho ? "9px 14px" : "9px 12px", borderTop: "1px solid #f0fdf4", gap: 2, alignItems: "center", cursor: onClub ? "pointer" : undefined, background: color?.fondo || "#fff", boxShadow: color ? `inset 4px 0 0 ${color.barra}` : undefined }}>
                  <span style={{ fontSize: 11, color: "#9ca3af", textAlign: "center" }}>{i + 1}</span>
                  <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                    <Logo club={r} size={ancho ? 22 : 20} />
                    <span style={{ fontSize: fs, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.nombre}</span>
                  </div>
                  {celda(<>{r.pts}{r.descuento > 0 && <span style={{ fontSize: 9, color: "#dc2626" }} title={`Se le descuentan ${r.descuento} pts`}> −{r.descuento}</span>}</>, { fontWeight: 800, color: "#111827" })}
                  {celda(r.pj)}
                  {celda(r.g)}
                  {celda(r.e)}
                  {celda(r.p)}
                  {ancho && celda(r.gf)}
                  {ancho && celda(r.gc)}
                  {celda(`${dg > 0 ? "+" : ""}${dg}`, { fontWeight: 700, color: dg > 0 ? "#15803d" : dg < 0 ? "#dc2626" : "#374151" })}
                  {ancho && fairPlay && celda(r.tarjetas || 0, { color: "#6b7280" })}
                  {ancho && partidos && <span style={{ textAlign: "center" }}><Ultimos lista={partidosDelClub(partidos, r.docId)} /></span>}
                </div>
              );
            })}
      </Card>
      {leyendaColores(colores).length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", padding: "6px 4px 0" }}>
          {leyendaColores(colores).map(it => (
            <span key={it.texto} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, color: "#4b5563" }}>
              <span style={{ width: 12, height: 12, borderRadius: 3, background: it.fondo, boxShadow: `inset 3px 0 0 ${it.barra}`, border: "1px solid #e5e7eb" }} />
              {it.texto}
            </span>
          ))}
        </div>
      )}
      {onClub && tabla.length > 0 && <div style={{ fontSize: 11, color: "#9ca3af", padding: "2px 4px 0" }}>Tocá un club para ver sus partidos y descuentos.</div>}
    </>
  );
}

// ── Descuentos ───────────────────────────────────────────────────────────────────
// Los W.O. que descuentan puntos salen del fixture (no se editan acá)
export function descuentosWO(partidos, ids, nombreCat) {
  return partidos
    .filter(p => p.jugado && !p.esLibre && (p.wo === "local" || p.wo === "visitante") && Number(p.woDescuento) > 0)
    .map(p => {
      const local = p.wo === "local";
      return {
        clubId: local ? p.localId : p.visitanteId, clubNombre: local ? p.localNombre : p.visitanteNombre,
        puntos: Number(p.woDescuento), jornada: p.jornada, catNombre: nombreCat?.(p.catId) || "",
        rival: local ? p.visitanteNombre : p.localNombre,
      };
    })
    .filter(d => !ids || ids.has(d.clubId))
    .sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0));
}

export function ListaDescuentos({ sanciones, wo, clubes, puedeSancionar, onAgregar, onEditar, onBorrar }) {
  const nombre = (id, n) => clubes.find(c => c.docId === id)?.nombre || n || "";
  const club = id => clubes.find(c => c.docId === id);
  const vacio = sanciones.length === 0 && wo.length === 0;
  const fila = { display: "flex", alignItems: "center", gap: 8, fontSize: 13, padding: "7px 0", borderTop: "1px solid #f0fdf4" };
  const etiqueta = (txt, fondo, color) => <span style={{ fontSize: 10, fontWeight: 700, background: fondo, color, padding: "2px 7px", borderRadius: 20, whiteSpace: "nowrap" }}>{txt}</span>;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 800, color: "#166534", textTransform: "uppercase", letterSpacing: 0.5 }}>Descuentos de puntos</span>
        {puedeSancionar && (
          <button onClick={onAgregar}
            style={{ background: "none", border: "1px solid #fca5a5", borderRadius: 6, color: "#dc2626", cursor: "pointer", fontSize: 11, fontWeight: 700, padding: "3px 8px" }}>
            + Agregar
          </button>
        )}
      </div>
      <Card>
        <div style={{ padding: "4px 14px" }}>
          {vacio && <div style={{ fontSize: 12, color: "#9ca3af", padding: "8px 0" }}>Sin descuentos.</div>}
          {sanciones.map((s, i) => (
            <div key={"m" + i} style={{ ...fila, borderTop: i === 0 ? "none" : fila.borderTop }}>
              <Logo club={club(s.clubId) || { nombre: s.clubNombre }} size={20} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{nombre(s.clubId, s.clubNombre)}</b> · <span style={{ color: "#dc2626", fontWeight: 700 }}>−{s.puntos ?? s.pts} pts</span>
                {s.motivo && <span style={{ color: "#6b7280" }}> · {s.motivo}</span>}
              </span>
              {etiqueta("Manual", "#fee2e2", "#b91c1c")}
              {puedeSancionar && <>
                <button onClick={() => onEditar(i)} title="Editar" style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", fontSize: 13 }}><Ic n="lapiz" /></button>
                <button onClick={() => onBorrar(i)} title="Borrar" style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 14 }}>✕</button>
              </>}
            </div>
          ))}
          {wo.map((d, i) => (
            <div key={"w" + i} style={{ ...fila, borderTop: i === 0 && sanciones.length === 0 ? "none" : fila.borderTop }}>
              <Logo club={club(d.clubId) || { nombre: d.clubNombre }} size={20} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{nombre(d.clubId, d.clubNombre)}</b> · <span style={{ color: "#dc2626", fontWeight: 700 }}>−{d.puntos} pts</span>
                <span style={{ color: "#6b7280" }}> · W.O. Fecha {d.jornada}{d.catNombre ? ` (${d.catNombre})` : ""} vs {d.rival}</span>
              </span>
              <span title="Sale del fixture: se cambia desde el resultado de ese partido">{etiqueta("Automático", "#f3f4f6", "#4b5563")}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ── Detalle de un club ───────────────────────────────────────────────────────────
export function DetalleClubModal({ fila, posicion, partidos, sanciones, wo, nombreCat, ancho, onClose }) {
  // Los partidos y las fechas en que quedó libre (una sola vez por fecha, aunque haya varias categorías)
  const libres = [...new Map(partidos.filter(p => p.esLibre && p.localId === fila.docId).map(p => [p.jornada, { ...p, libre: true }])).values()];
  const lista = [...partidosDelClub(partidos, fila.docId), ...libres]
    .sort((a, b) => (a.jornada ?? 0) - (b.jornada ?? 0) || (a.libre ? 1 : 0) - (b.libre ? 1 : 0));
  const varias = new Set(lista.map(p => p.catId).filter(Boolean)).size > 1;
  const mios = sanciones.filter(s => s.clubId === fila.docId);
  const misWO = wo.filter(d => d.clubId === fila.docId);
  const dg = fila.gf - fila.gc;
  const dato = (t, v, color) => (
    <div style={{ textAlign: "center", minWidth: 44 }}>
      <div style={{ fontSize: 16, fontWeight: 800, color: color || "#111827" }}>{v}</div>
      <div style={{ fontSize: 10, color: "#6b7280", fontWeight: 600 }}>{t}</div>
    </div>
  );
  return (
    <Modal titulo={`${posicion}º · ${fila.nombre}`} onClose={onClose} ancho={ancho ? 720 : undefined}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-around", background: "#f0fdf4", borderRadius: 12, padding: "10px 6px" }}>
        {dato("Pts", fila.pts)}{dato("PJ", fila.pj)}{dato("G", fila.g)}{dato("E", fila.e)}{dato("P", fila.p)}
        {dato("GF", fila.gf)}{dato("GC", fila.gc)}{dato("DG", `${dg > 0 ? "+" : ""}${dg}`, dg > 0 ? "#15803d" : dg < 0 ? "#dc2626" : undefined)}
        {fila.descuento > 0 && dato("Desc.", `−${fila.descuento}`, "#dc2626")}
      </div>

      <div>
        <div style={{ fontSize: 11, fontWeight: 800, color: "#166534", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Partidos</div>
        {lista.length === 0 && <div style={{ fontSize: 12, color: "#9ca3af" }}>Sin partidos.</div>}
        <div style={{ display: "flex", flexDirection: "column" }}>
          {lista.map(p => {
            if (p.libre) return (
              <div key={"libre" + p.jornada} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 2px", borderTop: "1px solid #f0fdf4", fontSize: 13, color: "#9ca3af" }}>
                <span style={{ width: 62, flexShrink: 0, fontSize: 12 }}>
                  Fecha {p.jornada}{p.fecha ? <span style={{ display: "block", fontSize: 10 }}>{fechaCorta(p.fecha)}</span> : null}
                </span>
                <span style={{ flex: 1, fontStyle: "italic" }}>Libre</span>
              </div>
            );
            const rival = p.esLocal ? p.visitanteNombre : p.localNombre;
            return (
              <div key={(p.catId || "") + p.docId} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 2px", borderTop: "1px solid #f0fdf4", fontSize: 13 }}>
                <span style={{ width: 62, flexShrink: 0, color: "#6b7280", fontSize: 12 }}>
                  Fecha {p.jornada}{p.fecha ? <span style={{ display: "block", fontSize: 10 }}>{fechaCorta(p.fecha)}</span> : null}
                </span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  <span title={p.esLocal ? "Local" : "Visitante"} style={{ display: "inline-block", width: 18, textAlign: "center", fontSize: 10, fontWeight: 800, borderRadius: 4, padding: "1px 0", marginRight: 6, background: p.esLocal ? "#dcfce7" : "#f3f4f6", color: p.esLocal ? "#15803d" : "#6b7280" }}>{p.esLocal ? "L" : "V"}</span><b style={{ fontWeight: 600 }}>{rival}</b>
                  {varias && nombreCat?.(p.catId) && <span style={{ fontSize: 11, color: "#6b7280" }}> · {nombreCat(p.catId)}</span>}
                  {p.esInterzonal && <span style={{ fontSize: 10, color: "#1d4ed8", fontWeight: 700 }}> · Interzonal</span>}
                  {p.wo && <span style={{ fontSize: 10, color: "#b45309", fontWeight: 700 }}> · W.O.</span>}
                  {p.perdidoAmbos && <span style={{ fontSize: 10, color: "#b45309", fontWeight: 700 }}> · Perdido ambos</span>}
                </span>
                {p.resultado ? (
                  <>
                    <span style={{ fontWeight: 800, fontSize: 13, minWidth: 34, textAlign: "center" }}>{p.propios ?? 0}-{p.ajenos ?? 0}</span>
                    <span style={{ width: 22, height: 22, borderRadius: 6, background: COLOR_RES[p.resultado], color: "#fff", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{p.resultado}</span>
                  </>
                ) : (
                  <span style={{ fontSize: 11, color: "#9ca3af", minWidth: 60, textAlign: "right" }}>{p.postergado ? "Postergado" : "Sin jugar"}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {(mios.length > 0 || misWO.length > 0) && (
        <div>
          <div style={{ fontSize: 11, fontWeight: 800, color: "#166534", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Descuentos</div>
          {mios.map((s, i) => (
            <div key={"m" + i} style={{ fontSize: 13, padding: "4px 0" }}>
              <span style={{ color: "#dc2626", fontWeight: 700 }}>−{s.puntos ?? s.pts} pts</span>{s.motivo ? ` · ${s.motivo}` : ""} <span style={{ fontSize: 11, color: "#6b7280" }}>(manual)</span>
            </div>
          ))}
          {misWO.map((d, i) => (
            <div key={"w" + i} style={{ fontSize: 13, padding: "4px 0" }}>
              <span style={{ color: "#dc2626", fontWeight: 700 }}>−{d.puntos} pts</span> · W.O. Fecha {d.jornada}{d.catNombre ? ` (${d.catNombre})` : ""} vs {d.rival} <span style={{ fontSize: 11, color: "#6b7280" }}>(automático)</span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
