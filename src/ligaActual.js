import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "./firebase";

// Qué liga muestra la app pública, según el dominio (lifhur.com, lifahur.com...).
//
// En Vercel la resuelve api/pagina.js y la deja en window.__LIGA__ (sin lecturas).
// Si no está (en la PC, con "npm run dev"), se busca acá:
//   1. ?liga=<id> en la dirección (para probar otra liga; queda para toda la visita)
//   2. la liga que tiene cargado este dominio en el panel (Ligas → editar → Sitio)
//   3. VITE_LIGA_ID del archivo .env, o LifHur
export async function resolverLiga() {
  const param = new URLSearchParams(location.search).get("liga");
  if (param) sessionStorage.setItem("liga-forzada", param);
  const forzada = param || sessionStorage.getItem("liga-forzada");
  if (forzada) return forzada;

  if (window.__LIGA__?.id) return window.__LIGA__.id;

  const dominio = location.hostname.toLowerCase().replace(/^www\./, "");
  const clave = "liga-del-dominio:" + dominio;
  const guardada = localStorage.getItem(clave);
  const buscar = getDocs(query(collection(db, "ligas"), where("sitio.dominios", "array-contains", dominio), limit(1)))
    .then(s => {
      const id = s.empty ? "" : s.docs[0].id;
      if (id) localStorage.setItem(clave, id); else localStorage.removeItem(clave);
      return id;
    })
    .catch(() => "");
  // Si ya se conoce, arranca sin esperar (y se revisa de fondo para la próxima vez)
  const id = guardada || (await buscar);
  return id || import.meta.env.VITE_LIGA_ID || "lifhur";
}

// Nombre de la pestaña y color del navegador. En Vercel ya vienen en la página;
// esto cubre la PC y el cambio de liga con ?liga=.
export function aplicarCabecera({ nombre, color, logoUrl }) {
  if (nombre) {
    document.title = nombre;
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", nombre);
  }
  if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
  if (logoUrl) document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute("href", logoUrl);
}
