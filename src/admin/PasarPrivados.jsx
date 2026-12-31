// Pasa al lugar privado el DNI y el nacimiento de los jugadores que ya estaban cargados.
// Son dos pasos separados: copiar (no borra nada) y, con todo comprobado, sacarlos de lo público.
// Cuando no queda nada expuesto, no se muestra.
import { useState, useEffect } from "react";
import { SeccionLabel } from "./AdminUI";
import { pasarPrivados } from "./jugadoresPrivado";

const boton = (fondo, color, borde) => ({ background: fondo, color, border: `1.5px solid ${borde}`, borderRadius: 10, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" });

export default function PasarPrivados({ ligaId }) {
  const [r, setR] = useState(null);
  const [trabajando, setTrabajando] = useState("");
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    let vigente = true;
    pasarPrivados(ligaId, "revisar").then(x => { if (vigente) setR(x); }).catch(() => {});
    return () => { vigente = false; };
  }, [ligaId]);

  async function hacer(accion) {
    if (accion === "limpiar" && !window.confirm(`¿Sacar de la parte pública el DNI y la fecha de nacimiento de ${r.expuestos} fichas? Quedan guardados en la parte privada. De la pública no se pueden recuperar.`)) return;
    setTrabajando(accion); setAviso("");
    try {
      const x = await pasarPrivados(ligaId, accion);
      setR(x);
      setAviso(accion === "copiar" ? "Copiados. Todavía no se borró nada." : "Listo: ya no queda ningún DNI a la vista.");
    } catch (e) {
      setAviso("No se pudo: " + e.message);
    }
    setTrabajando("");
  }

  if (!r || (!r.expuestos && !aviso)) return null;
  const copiado = !r.sinCopiar && !r.sinIdentificar;
  return (
    <>
      <SeccionLabel>DNI y nacimiento de los jugadores</SeccionLabel>
      <div style={{ border: "1.5px solid #fde68a", background: "#fffbeb", borderRadius: 10, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8, fontSize: 13, color: "#374151" }}>
        <div>
          <b>{r.expuestos}</b> de {r.jugadores} fichas todavía tienen estos datos en la parte pública.
          {" "}{copiado ? "Todas están copiadas en la parte privada." : `Faltan copiar ${Math.max(r.sinCopiar, r.sinIdentificar)}.`}
          {r.distintos > 0 && ` En ${r.distintos} el dato cambió después de copiarlo: vale el privado.`}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!copiado && <button type="button" disabled={!!trabajando} onClick={() => hacer("copiar")} style={boton("#fff", "#166534", "#bbf7d0")}>{trabajando ? "Copiando..." : "1. Copiar a la parte privada"}</button>}
          {copiado && r.expuestos > 0 && <button type="button" disabled={!!trabajando} onClick={() => hacer("limpiar")} style={boton("#fff", "#b91c1c", "#fecaca")}>{trabajando ? "Sacando..." : "2. Sacar de la parte pública"}</button>}
        </div>
        {aviso && <div role="status" style={{ fontSize: 12, color: aviso.startsWith("No") ? "#b91c1c" : "#166534" }}>{aviso}</div>}
      </div>
    </>
  );
}
