// Pestañas del panel: en la compu, un menú a la izquierda (como el de App-Carnet) que se puede
// achicar a solo íconos; en el celular, los íconos arriba con el nombre corto.
// tabs: [{ id, label, corto?, icono }]
import { useState, useEffect } from "react";
import Icono from "../Icono";
import { useAncho } from "./screens/TablasZona";

const CLAVE = "panel-menu-chico";
// En pantallas no muy anchas arranca siempre chico, para no sacarle lugar a las tablas.
// En las demás, como lo dejó la última vez.
const AMPLIA = "(min-width: 1280px)";
function leerChico() {
  if (!window.matchMedia(AMPLIA).matches) return true;
  try { return localStorage.getItem(CLAVE) === "si"; } catch { return false; }
}

export default function MenuPanel({ tabs, activo, onElegir, children }) {
  const ancho = useAncho();
  const [chico, setChico] = useState(leerChico);
  useEffect(() => {
    const m = window.matchMedia(AMPLIA), f = () => setChico(leerChico());
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  function cambiar() {
    setChico(!chico);
    if (window.matchMedia(AMPLIA).matches) try { localStorage.setItem(CLAVE, chico ? "no" : "si"); } catch { /* sin almacenamiento, no se recuerda */ }
  }

  // El contenido va siempre en el mismo lugar del árbol: si no, al girar la tablet o cambiar el
  // ancho de la ventana se reinicia la pantalla y se pierde lo que se estaba cargando.
  const boton = { width: "100%", display: "flex", alignItems: "center", gap: 12, padding: chico ? "12px 0" : "12px 16px", justifyContent: chico ? "center" : "flex-start", border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 14, whiteSpace: "nowrap" };
  const menu = !ancho ? (
      <nav aria-label="Secciones" style={{ background: "#fff", borderBottom: "1px solid #dcfce7", display: "flex", justifyContent: "center", padding: "0 2px" }}>
        {tabs.map(t => (
          <button key={t.id} onClick={() => onElegir(t.id)} aria-label={t.label} aria-current={activo === t.id ? "page" : undefined}
            style={{ flex: 1, minWidth: 0, maxWidth: 110, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "8px 0 7px", border: "none", background: "none", cursor: "pointer", fontFamily: "inherit",
              fontSize: 10.5, fontWeight: activo === t.id ? 700 : 500, color: activo === t.id ? "#1a3a2a" : "#6b7280", borderBottom: activo === t.id ? "2px solid #22c55e" : "2px solid transparent", whiteSpace: "nowrap" }}>
            <Icono nombre={t.icono} tam={21} />{t.corto || t.label}
          </button>
        ))}
      </nav>
  ) : (
      <nav aria-label="Secciones" style={{ width: chico ? 58 : 190, flexShrink: 0, background: "#1a3a2a", borderTop: "1px solid rgba(255,255,255,0.1)" }}>
        <div style={{ position: "sticky", top: 64, padding: "10px 0" }}>
          {tabs.map(t => {
            const si = activo === t.id;
            return (
              <button key={t.id} onClick={() => onElegir(t.id)} title={chico ? t.label : undefined} aria-label={t.label} aria-current={si ? "page" : undefined}
                style={{ ...boton, background: si ? "rgba(255,255,255,0.1)" : "transparent", color: si ? "#4ade80" : "rgba(255,255,255,0.75)", fontWeight: si ? 700 : 500, boxShadow: si ? "inset 3px 0 #4ade80" : "none" }}>
                <Icono nombre={t.icono} tam={21} />{!chico && t.label}
              </button>
            );
          })}
          <button onClick={cambiar} aria-expanded={!chico} aria-label={chico ? "Agrandar el menú" : "Achicar el menú"} title={chico ? "Agrandar el menú" : undefined}
            style={{ ...boton, marginTop: 10, boxShadow: "inset 0 1px rgba(255,255,255,0.1)", background: "transparent", color: "rgba(255,255,255,0.55)", fontSize: 12 }}>
            <Icono nombre={chico ? "agrandar" : "achicar"} tam={19} />{!chico && "Achicar menú"}
          </button>
        </div>
      </nav>
  );
  return (
    <div style={ancho ? { display: "flex", alignItems: "stretch", minHeight: "calc(100vh - 64px)" } : undefined}>
      {menu}
      <div key="contenido" style={ancho ? { flex: 1, minWidth: 0 } : undefined}>{children}</div>
    </div>
  );
}
