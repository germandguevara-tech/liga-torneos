import { useState, useEffect } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "../firebase";
import { Navigate } from "react-router-dom";
import { cargarPermisos, PermisosContext } from "./permisos";
import { Ic } from "../Icono";

export default function RutaProtegida({ children }) {
  const [estado, setEstado] = useState("cargando"); // "cargando" | "autenticado" | "noAutenticado" | "sinPermisos"
  const [permisos, setPermisos] = useState(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async user => {
      if (!user) { setEstado("noAutenticado"); return; }
      setEstado("cargando");
      const p = await cargarPermisos(user);
      const algo = p.esAdmin || Object.values(p.permisos).some(l => l.length > 0);
      setPermisos(p);
      setEstado(algo ? "autenticado" : "sinPermisos");
    });
    return unsub;
  }, []);

  if (estado === "cargando") {
    return (
      <div style={{ minHeight: "100vh", background: "#1a3a2a", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ width: 32, height: 32, borderRadius: "50%", border: "3px solid #dcfce7", borderTopColor: "#4ade80", animation: "spin 0.8s linear infinite" }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (estado === "noAutenticado") return <Navigate to="/admin/login" replace />;

  if (estado === "sinPermisos") {
    return (
      <div style={{ minHeight: "100vh", background: "#1a3a2a", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
        <div style={{ background: "#fff", borderRadius: 16, padding: 24, maxWidth: 360, textAlign: "center" }}>
          <div style={{ fontSize: 32, color: "#1a3a2a" }}><Ic n="candado" /></div>
          <div style={{ fontWeight: 800, fontSize: 16, marginTop: 8, color: "#111827" }}>Sin permisos en el panel</div>
          <div style={{ fontSize: 13, color: "#6b7280", marginTop: 6 }}>
            Tu usuario no tiene permisos en ninguna liga. Pedile al administrador que te los dé.
          </div>
          <button onClick={() => signOut(auth)}
            style={{ marginTop: 16, background: "#1a3a2a", color: "#fff", border: "none", borderRadius: 10, padding: "10px 20px", fontWeight: 700, cursor: "pointer" }}>
            Salir
          </button>
        </div>
      </div>
    );
  }

  return <PermisosContext.Provider value={permisos}>{children}</PermisosContext.Provider>;
}
