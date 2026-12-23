/* global Buffer */
// Devuelve el escudo de un club desde Firebase Storage, servido por este mismo sitio.
// Así la imagen para compartir (que se dibuja en el celular) puede usar los escudos:
// el navegador no deja usar en un dibujo las fotos que vienen de otro sitio.
// Solo trae archivos del Storage de las ligas, nada más.
const PERMITIDO = "https://firebasestorage.googleapis.com/v0/b/lifhur-b12e5.firebasestorage.app/o/";

export default async function handler(req, res) {
  const u = String(req.query?.u || "");
  if (!u.startsWith(PERMITIDO)) {
    res.status(400).send("Dirección no permitida");
    return;
  }
  try {
    const r = await fetch(u);
    if (!r.ok) {
      res.status(r.status).send("No se encontró el escudo");
      return;
    }
    const tipo = r.headers.get("content-type") || "image/jpeg";
    if (!tipo.startsWith("image/")) {
      res.status(400).send("No es una imagen");
      return;
    }
    const datos = Buffer.from(await r.arrayBuffer());
    res.setHeader("Content-Type", tipo);
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800");
    res.status(200).send(datos);
  } catch {
    res.status(502).send("No se pudo traer el escudo");
  }
}
