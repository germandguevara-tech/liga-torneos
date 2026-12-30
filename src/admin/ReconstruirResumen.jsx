import { useState } from "react";
import { collection, deleteDoc, doc, getDocs, serverTimestamp, setDoc } from "firebase/firestore";
import { Card } from "./AdminUI";
import { Ic } from "../Icono";

// Rearma desde cero el resumen de partidos de cada categoría de la zona
// (zonas/{zona}/resumenPartidos/{categoria}), que es lo que lee la app pública.
// Normalmente no hace falta: una función de Firebase lo actualiza sola cada vez que
// se guarda un partido. Queda como seguro por si algo no coincide.
export default function ReconstruirResumen({ zonaRef, compRef }) {
  const [estado, setEstado] = useState("");
  const [trabajando, setTrabajando] = useState(false);

  async function reconstruir() {
    if (!window.confirm("¿Rearmar el resumen de partidos de todas las categorías de esta zona? No cambia ningún resultado.")) return;
    setTrabajando(true);
    setEstado("Reconstruyendo...");
    try {
      // Las categorías de la zona pueden no tener documento propio: se suman las de la competencia
      const [catsZona, catsComp] = await Promise.all([
        getDocs(collection(zonaRef, "categorias")),
        getDocs(collection(compRef, "categorias")),
      ]);
      const ids = new Set([...catsZona.docs.map(d => d.id), ...catsComp.docs.map(d => d.id)]);
      let categorias = 0, partidos = 0;
      for (const catId of ids) {
        const snap = await getDocs(collection(doc(collection(zonaRef, "categorias"), catId), "partidos"));
        const ref = doc(collection(zonaRef, "resumenPartidos"), catId);
        if (snap.empty) { await deleteDoc(ref); continue; }
        await setDoc(ref, {
          partidos: Object.fromEntries(snap.docs.map(d => [d.id, d.data()])),
          completo: true,
          actualizadoEn: serverTimestamp(),
        });
        categorias++;
        partidos += snap.size;
      }
      setEstado(`Listo: ${categorias} categorías, ${partidos} partidos.`);
    } catch (e) {
      setEstado("No se pudo reconstruir: " + e.message);
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <Card style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "#374151" }}>Resumen para la app pública</div>
      <div style={{ fontSize: 12, color: "#6b7280" }}>
        La app pública lee los partidos de un resumen que se actualiza solo cada vez que guardás un resultado.
        Usá este botón solo si ves algo distinto entre el panel y la app pública.
      </div>
      <button onClick={reconstruir} disabled={trabajando}
        style={{ alignSelf: "flex-start", background: "#fff", color: "#166534", border: "1.5px solid #bbf7d0", borderRadius: 10, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: trabajando ? "default" : "pointer" }}>
        {trabajando ? "Reconstruyendo..." : <><Ic n="actualizar" /> Reconstruir resumen</>}
      </button>
      {estado && <div style={{ fontSize: 12, color: estado.startsWith("No") ? "#b91c1c" : "#166534" }}>{estado}</div>}
    </Card>
  );
}
