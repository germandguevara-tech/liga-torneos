// Tabla de Fair Play: un solo cálculo para el sitio y para los flyers del panel.
// Cuenta solo a los clubes de la zona (en un interzonal no suma el rival de la otra zona).
export const puntosFairPlay = c => c.amarillas + c.azules * 2 + c.rojas * 3;

export function calcularFairPlay({ partidos, clubes }) {
  const mapa = {};
  clubes.forEach(c => { mapa[c.docId] = { ...c, amarillas: 0, azules: 0, rojas: 0 }; });
  partidos.filter(p => p.jugado && Array.isArray(p.tarjetas)).forEach(p => {
    p.tarjetas.forEach(t => {
      const club = mapa[t.equipo === "local" ? p.localId : p.visitanteId];
      if (!club) return;
      if (t.tipo === "amarilla") club.amarillas++;
      else if (t.tipo === "azul") club.azules++;
      else if (t.tipo === "roja") club.rojas++;
    });
  });
  return Object.values(mapa).sort((a, b) => puntosFairPlay(a) - puntosFairPlay(b) || a.nombre.localeCompare(b.nombre));
}
