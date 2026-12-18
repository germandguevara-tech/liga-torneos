// Usuarios de una liga: quién puede cargar datos en el panel y qué puede hacer.
// Lo ven el admin general y quien tiene el permiso "usuarios" en esta liga.
// Todo pasa por la función usuariosLiga (App-Carnet): la app no escribe ligas_usuarios.

import { useState, useEffect, useCallback } from "react";
import { httpsCallable } from "firebase/functions";
import { collection, getDocs } from "firebase/firestore";
import { db, functions } from "../../firebase";
import { PERMISOS, normalizarUsuario, useAlcance } from "../permisos";
import { HeaderAdmin, Card, Modal, ConfirmModal, BtnPrimary, Campo, InputAdmin, EmptyState, Spinner } from "../AdminUI";

const llamar = httpsCallable(functions, "usuariosLiga");
const LABEL = Object.fromEntries(PERMISOS.map(p => [p.id, p.label]));

// Todas las competencias de la liga, de la temporada más nueva a la más vieja
async function cargarCompetencias(ligaId) {
  const temps = await getDocs(collection(db, "ligas", ligaId, "temporadas"));
  const listas = await Promise.all(temps.docs.map(async t => {
    const comps = await getDocs(collection(t.ref, "competencias"));
    const temporada = t.data().nombre || String(t.data().anio || "");
    return comps.docs.map(c => ({ id: c.id, nombre: c.data().nombre || "Sin nombre", temporada, anio: t.data().anio || 0, orden: c.data().creadaEn || 0 }));
  }));
  return listas.flat().sort((a, b) => (b.anio - a.anio) || a.temporada.localeCompare(b.temporada) || (a.orden - b.orden));
}

function mensajeError(e) {
  return e?.message?.replace(/^FirebaseError:\s*/, "") || "No se pudo hacer el cambio";
}

export default function UsuariosLiga({ liga, onBack }) {
  const [usuarios,  setUsuarios]  = useState([]);
  const [cargando,  setCargando]  = useState(true);
  const [error,     setError]     = useState("");
  const [modal,     setModal]     = useState(null); // { tipo: "crear" | "permisos" | "password", usuario? }
  const [quitar,    setQuitar]    = useState(null);
  const [aviso,     setAviso]     = useState(null); // datos para pasarle al usuario nuevo
  const [competencias, setCompetencias] = useState([]);
  const { todaLaLiga, enCompetencia } = useAlcance();
  // Quien está limitado a algunas competencias solo da acceso a esas (nunca a "todas")
  const puedeTodas = todaLaLiga(liga.docId);
  const compsElegibles = competencias.filter(c => enCompetencia(liga.docId, c.id));
  const nombreComp = Object.fromEntries(competencias.map(c => [c.id, `${c.nombre} (${c.temporada})`]));

  useEffect(() => {
    cargarCompetencias(liga.docId).then(setCompetencias).catch(() => setCompetencias([]));
  }, [liga.docId]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      const r = await llamar({ accion: "listar", ligaId: liga.docId });
      setUsuarios(r.data.usuarios);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }, [liga.docId]);

  useEffect(() => { cargar(); }, [cargar]);

  async function confirmarQuitar() {
    const u = quitar;
    setQuitar(null);
    try {
      await llamar({ accion: "permisos", ligaId: liga.docId, uid: u.uid, permisos: [] });
      await cargar();
    } catch (e) {
      setError(mensajeError(e));
    }
  }

  return (
    <div style={{ minHeight: "100vh", background: "#f0fdf4", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <HeaderAdmin titulo="Usuarios" subtitulo={liga.nombre} onBack={onBack} accionLabel="+ Usuario" onAccion={() => setModal({ tipo: "crear" })} />
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10, maxWidth: 600, margin: "0 auto" }}>
        <div style={{ fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>
          Cada usuario entra al panel (<b>{window.location.host}/admin</b>) con su usuario y contraseña,
          y solo ve y carga lo que le permitís en esta liga.
        </div>

        {aviso && (
          <div style={{ background: "#ecfdf5", border: "1px solid #86efac", borderRadius: 12, padding: "12px 14px", fontSize: 13, color: "#14532d" }}>
            {aviso.yaExistia ? (
              <>El usuario <b>{aviso.usuario}</b> ya existía (es de otra liga): le diste permisos en esta. Sigue entrando con su contraseña de siempre.</>
            ) : (
              <>Listo. Pasale estos datos:<br />
                Entra en: <b>{window.location.host}/admin</b><br />
                Usuario: <b>{aviso.usuario}</b><br />
                Contraseña: <b>{aviso.password}</b>
              </>
            )}
            <div><button onClick={() => setAviso(null)} style={{ marginTop: 8, background: "none", border: "none", color: "#166534", textDecoration: "underline", cursor: "pointer", fontSize: 12, padding: 0 }}>Cerrar</button></div>
          </div>
        )}

        {error && (
          <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 12, padding: "12px 16px", color: "#dc2626", fontSize: 13 }}>
            {error}
            <button onClick={cargar} style={{ marginLeft: 10, textDecoration: "underline", background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 13 }}>Reintentar</button>
          </div>
        )}

        {cargando ? <Spinner /> : usuarios.length === 0 && !error ? (
          <EmptyState emoji="👥" titulo="Sin usuarios" descripcion="Creá un usuario para delegar la carga de resultados, goleadores, tarjetas..." />
        ) : usuarios.map(u => {
          const otras = Object.keys(u.permisos).filter(l => l !== liga.docId);
          return (
            <Card key={u.uid}>
              <div style={{ padding: "12px 14px", display: "flex", alignItems: "flex-start", gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>
                    {u.nombre || u.usuario} {u.nombre && <span style={{ fontWeight: 400, fontSize: 12, color: "#6b7280" }}>· {u.usuario}</span>}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                    {(u.permisos[liga.docId] || []).map(p => (
                      <span key={p} style={{ background: "#dcfce7", color: "#166534", borderRadius: 999, padding: "2px 8px", fontSize: 11, fontWeight: 600 }}>{LABEL[p] || p}</span>
                    ))}
                  </div>
                  {(u.competencias?.[liga.docId] || []).length > 0 && (
                    <div style={{ fontSize: 11, color: "#92400e", marginTop: 4 }}>
                      Solo en: {u.competencias[liga.docId].map(id => nombreComp[id] || "competencia borrada").join(", ")}
                    </div>
                  )}
                  {otras.length > 0 && <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 4 }}>También en: {otras.join(", ")}</div>}
                </div>
                <button title="Permisos" onClick={() => setModal({ tipo: "permisos", usuario: u })}
                  style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, padding: "4px" }}>✏️</button>
                <button title="Cambiar contraseña" onClick={() => setModal({ tipo: "password", usuario: u })}
                  style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, padding: "4px" }}>🔑</button>
                <button title="Sacar de la liga" onClick={() => setQuitar(u)}
                  style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 16, padding: "4px" }}>🗑</button>
              </div>
            </Card>
          );
        })}
      </div>

      {modal?.tipo === "crear" && (
        <ModalCrear ligaId={liga.docId} competencias={compsElegibles} puedeTodas={puedeTodas} onClose={() => setModal(null)}
          onListo={async datos => { setModal(null); setAviso(datos); await cargar(); }} />
      )}
      {modal?.tipo === "permisos" && (
        <ModalPermisos ligaId={liga.docId} usuario={modal.usuario} competencias={compsElegibles} puedeTodas={puedeTodas} onClose={() => setModal(null)}
          onListo={async () => { setModal(null); await cargar(); }} />
      )}
      {modal?.tipo === "password" && (
        <ModalPassword usuario={modal.usuario} onClose={() => setModal(null)}
          onListo={password => { setModal(null); setAviso({ usuario: modal.usuario.usuario, password }); }} />
      )}
      {quitar && (
        <ConfirmModal
          textoBoton="Sacar"
          mensaje={Object.keys(quitar.permisos).length > 1
            ? `Sacás a ${quitar.nombre || quitar.usuario} de ${liga.nombre}. Sigue en sus otras ligas.`
            : `Sacás a ${quitar.nombre || quitar.usuario} de ${liga.nombre}. Como no está en otra liga, se borra su usuario.`}
          onConfirmar={confirmarQuitar}
          onCancelar={() => setQuitar(null)}
        />
      )}
    </div>
  );
}

function ElegirPermisos({ valor, onChange }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {PERMISOS.map(p => {
        const marcado = valor.includes(p.id);
        return (
          <label key={p.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer", padding: "8px 10px", borderRadius: 10, border: `1px solid ${marcado ? "#86efac" : "#e5e7eb"}`, background: marcado ? "#f0fdf4" : "#fff" }}>
            <input type="checkbox" checked={marcado} style={{ marginTop: 3 }}
              onChange={() => onChange(marcado ? valor.filter(x => x !== p.id) : [...valor, p.id])} />
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#111827" }}>{p.label}</div>
              <div style={{ fontSize: 11, color: "#6b7280" }}>{p.detalle}</div>
            </div>
          </label>
        );
      })}
    </div>
  );
}

// Competencias: "todas" (lista vacía, también las que se creen después) o algunas tildadas
function ElegirCompetencias({ competencias, puedeTodas, todas, setTodas, valor, onChange }) {
  const opcion = (activo, onClick, titulo, detalle) => (
    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer", padding: "8px 10px", borderRadius: 10, border: `1px solid ${activo ? "#86efac" : "#e5e7eb"}`, background: activo ? "#f0fdf4" : "#fff" }}>
      <input type="radio" checked={activo} onChange={onClick} style={{ marginTop: 3 }} />
      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#111827" }}>{titulo}</div>
        <div style={{ fontSize: 11, color: "#6b7280" }}>{detalle}</div>
      </div>
    </label>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {puedeTodas && opcion(todas, () => setTodas(true), "Todas", "Toda la liga, también las competencias que se creen después")}
      {puedeTodas && opcion(!todas, () => setTodas(false), "Solo algunas", "Ve y carga solo en las que tildes")}
      {!todas && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingLeft: puedeTodas ? 22 : 0 }}>
          {competencias.length === 0 && <div style={{ fontSize: 12, color: "#6b7280" }}>No hay competencias cargadas.</div>}
          {competencias.map(c => {
            const marcado = valor.includes(c.id);
            return (
              <label key={c.id} style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer", fontSize: 13, color: "#111827" }}>
                <input type="checkbox" checked={marcado} onChange={() => onChange(marcado ? valor.filter(x => x !== c.id) : [...valor, c.id])} />
                {c.nombre} <span style={{ color: "#9ca3af", fontSize: 11 }}>{c.temporada}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Valida la elección y devuelve la lista para la función ([] = todas), o null si falta tildar
function competenciasElegidas(todas, valor) {
  return todas ? [] : (valor.length ? valor : null);
}

function ModalCrear({ ligaId, competencias, puedeTodas, onClose, onListo }) {
  const [usuario,   setUsuario]   = useState("");
  const [nombre,    setNombre]    = useState("");
  const [password,  setPassword]  = useState("");
  const [permisos,  setPermisos]  = useState([]);
  const [todas,     setTodas]     = useState(puedeTodas);
  const [comps,     setComps]     = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [error,     setError]     = useState("");
  const usuarioFinal = normalizarUsuario(usuario);

  async function crear() {
    if (usuarioFinal.length < 3) return setError("El usuario tiene que tener al menos 3 letras o números");
    if (permisos.length === 0) return setError("Elegí al menos un permiso");
    const competenciasFinal = competenciasElegidas(todas, comps);
    if (!competenciasFinal) return setError("Tildá al menos una competencia");
    setGuardando(true);
    setError("");
    try {
      const r = await llamar({ accion: "crear", ligaId, usuario: usuarioFinal, nombre: nombre.trim(), password, permisos, competencias: competenciasFinal });
      onListo({ usuario: usuarioFinal, password, yaExistia: r.data.yaExistia });
    } catch (e) {
      setError(mensajeError(e));
      setGuardando(false);
    }
  }

  return (
    <Modal titulo="Nuevo usuario" onClose={onClose}>
      <Campo label="Usuario (para entrar)">
        <InputAdmin value={usuario} onChange={e => setUsuario(e.target.value)} placeholder="juanperez" autoFocus autoCapitalize="none" />
      </Campo>
      {usuario && usuarioFinal !== usuario && (
        <div style={{ fontSize: 11, color: "#6b7280", marginTop: -8 }}>Va a entrar como <b>{usuarioFinal || "—"}</b></div>
      )}
      <Campo label="Nombre (para reconocerlo)">
        <InputAdmin value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Juan Pérez - planillero" />
      </Campo>
      <Campo label="Contraseña (mínimo 6)">
        <InputAdmin value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••" />
      </Campo>
      <div style={{ fontSize: 11, color: "#6b7280", marginTop: -8 }}>Si el usuario ya existe en otra liga, solo se le dan los permisos acá y la contraseña no cambia.</div>
      <Campo label="Permisos en esta liga">
        <ElegirPermisos valor={permisos} onChange={setPermisos} />
      </Campo>
      <Campo label="¿En qué competencias?">
        <ElegirCompetencias competencias={competencias} puedeTodas={puedeTodas} todas={todas} setTodas={setTodas} valor={comps} onChange={setComps} />
      </Campo>
      {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
      <BtnPrimary onClick={crear} disabled={guardando} fullWidth>{guardando ? "Creando..." : "Crear usuario"}</BtnPrimary>
    </Modal>
  );
}

function ModalPermisos({ ligaId, usuario, competencias, puedeTodas, onClose, onListo }) {
  const actuales = usuario.competencias?.[ligaId] || [];
  const [permisos,  setPermisos]  = useState(usuario.permisos[ligaId] || []);
  const [todas,     setTodas]     = useState(actuales.length === 0 && puedeTodas);
  const [comps,     setComps]     = useState(actuales);
  const [guardando, setGuardando] = useState(false);
  const [error,     setError]     = useState("");

  async function guardar() {
    if (permisos.length === 0) return setError("Elegí al menos un permiso (para sacarlo de la liga, usá 🗑)");
    const competenciasFinal = competenciasElegidas(todas, comps);
    if (!competenciasFinal) return setError("Tildá al menos una competencia");
    setGuardando(true);
    setError("");
    try {
      await llamar({ accion: "permisos", ligaId, uid: usuario.uid, permisos, competencias: competenciasFinal });
      onListo();
    } catch (e) {
      setError(mensajeError(e));
      setGuardando(false);
    }
  }

  return (
    <Modal titulo={`Permisos de ${usuario.nombre || usuario.usuario}`} onClose={onClose}>
      <ElegirPermisos valor={permisos} onChange={setPermisos} />
      <Campo label="¿En qué competencias?">
        <ElegirCompetencias competencias={competencias} puedeTodas={puedeTodas} todas={todas} setTodas={setTodas} valor={comps} onChange={setComps} />
      </Campo>
      {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
      <BtnPrimary onClick={guardar} disabled={guardando} fullWidth>{guardando ? "Guardando..." : "Guardar"}</BtnPrimary>
    </Modal>
  );
}

function ModalPassword({ usuario, onClose, onListo }) {
  const [password,  setPassword]  = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error,     setError]     = useState("");

  async function guardar() {
    if (password.length < 6) return setError("Mínimo 6 caracteres");
    setGuardando(true);
    setError("");
    try {
      await llamar({ accion: "password", uid: usuario.uid, password });
      onListo(password);
    } catch (e) {
      setError(mensajeError(e));
      setGuardando(false);
    }
  }

  return (
    <Modal titulo={`Contraseña de ${usuario.nombre || usuario.usuario}`} onClose={onClose}>
      <Campo label="Nueva contraseña">
        <InputAdmin value={password} onChange={e => setPassword(e.target.value)} autoFocus placeholder="••••••" />
      </Campo>
      {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
      <BtnPrimary onClick={guardar} disabled={guardando} fullWidth>{guardando ? "Guardando..." : "Cambiar contraseña"}</BtnPrimary>
    </Modal>
  );
}
