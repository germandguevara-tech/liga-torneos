// Imprime hojas A4 dibujadas en canvas (o las guarda como PDF, desde la ventana del navegador).
// Va en la misma página y no en otra ventana, porque el iPhone imprime siempre la página entera:
// mientras se imprime, todo lo demás queda oculto.
export async function imprimirHojas({ cantidad, dibujar, vertical, titulo }) {
  document.getElementById("impresion")?.remove();
  const caja = document.createElement("div"), [w, h] = vertical ? [210, 297] : [297, 210];
  caja.id = "impresion";
  const estilo = document.createElement("style");
  estilo.textContent = `
    @page { size: A4 ${vertical ? "portrait" : "landscape"}; margin: 0; }
    @media screen { #impresion { display: none; } }
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; min-height: 0 !important; }
      body > *:not(#impresion) { display: none !important; }
      #impresion img { display: block; width: ${w}mm; height: ${h - 0.5}mm; object-fit: contain; break-after: page; break-inside: avoid; }
      #impresion img:last-child { break-after: auto; }
    }`;
  caja.append(estilo);
  const lienzo = document.createElement("canvas"), urls = [], tituloPagina = document.title;
  const limpiar = () => { caja.remove(); urls.forEach(u => URL.revokeObjectURL(u)); document.title = tituloPagina; };
  try {
    for (let i = 0; i < cantidad; i++) {
      dibujar(lienzo, i);
      const blob = await new Promise(r => lienzo.toBlob(r, "image/png"));
      if (!blob) throw new Error("no se pudo armar la hoja");
      const img = new Image();
      urls.push(img.src = URL.createObjectURL(blob));
      await img.decode();
      caja.append(img);
    }
  } catch (e) { limpiar(); throw e; }
  finally { lienzo.width = lienzo.height = 0; }
  document.body.append(caja);
  document.title = titulo;   // es el nombre que propone al guardar el PDF
  // En el celular, afterprint puede llegar antes de que termine: se limpia recién un rato después
  window.addEventListener("afterprint", () => setTimeout(limpiar, window.matchMedia("(pointer: coarse)").matches ? 60000 : 1000), { once: true });
  window.print();
}
