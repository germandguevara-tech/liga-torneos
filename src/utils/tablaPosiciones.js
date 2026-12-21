// Tabla de posiciones: un solo cálculo para el sitio, el panel y el Excel.
//
// - Cuenta los partidos jugados (no los libres). Goles vacíos cuentan como 0.
//   "perdidoAmbos": los dos pierden.
// - Puntos: victoria y empate según la zona; se restan los descuentos; nunca baja de 0.
// - Orden: primero los puntos y después los criterios de desempate de la zona, en su
//   orden y solo los activos. Si la zona nunca guardó criterios, se usan los de siempre
//   (diferencia de gol y goles a favor), así ninguna tabla vieja cambia sola.
// - Enfrentamiento directo: entre los que siguen empatados, una mini tabla con los
//   partidos que jugaron entre ellos (puntos, después diferencia de gol entre ellos).
// - Fair play: menos tarjetas (amarilla 1, roja 3), como la pestaña Fair Play del sitio.

export const CRITERIOS = [
  { id: "diferencia",     label: "Diferencia de gol" },
  { id: "golesFavor",     label: "Goles a favor" },
  { id: "golesContra",    label: "Goles en contra (menos es mejor)" },
  { id: "enfrentamiento", label: "Enfrentamiento directo" },
  { id: "fairPlay",       label: "Fair play (menos tarjetas)" },
];

// Lo que se usó siempre, para zonas sin criterios guardados (y lo que trae una zona nueva)
export const CRITERIOS_POR_DEFECTO = [
  { id: "diferencia",     activo: true  },
  { id: "golesFavor",     activo: true  },
  { id: "golesContra",    activo: false },
  { id: "enfrentamiento", activo: false },
  { id: "fairPlay",       activo: false },
];

// Lista completa (las 5), en el orden guardado; "puntos" ya no es un criterio: va siempre primero
export function criteriosDeZona(guardados) {
  const lista = (guardados || CRITERIOS_POR_DEFECTO).filter(c => c.id !== "puntos" && CRITERIOS.some(x => x.id === c.id));
  const faltan = CRITERIOS.filter(x => !lista.some(c => c.id === x.id)).map(x => ({ id: x.id, activo: false }));
  return [...lista.map(c => ({ id: c.id, activo: !!c.activo })), ...faltan];
}

function jugadoValido(p) {
  return p.jugado && !p.esLibre;
}

function goles(p) {
  return [p.golesLocal ?? 0, p.golesVisitante ?? 0];
}

export function calcularTabla({ clubes, partidos, sanciones = [], pV = 3, pE = 1, criterios }) {
  const ids = new Set(clubes.map(c => c.docId));
  const jugados = partidos.filter(p => jugadoValido(p) && ids.has(p.localId) && ids.has(p.visitanteId));

  const filas = clubes.map(club => {
    let g = 0, e = 0, p = 0, gf = 0, gc = 0, tarjetas = 0, pj = 0;
    jugados.forEach(par => {
      const esLocal = par.localId === club.docId;
      if (!esLocal && par.visitanteId !== club.docId) return;
      pj++;
      const [gl, gv] = goles(par);
      const propios = esLocal ? gl : gv, ajenos = esLocal ? gv : gl;
      gf += propios; gc += ajenos;
      if (par.perdidoAmbos) p++;
      else if (propios > ajenos) g++;
      else if (propios === ajenos) e++;
      else p++;
      (par.tarjetas || []).forEach(t => {
        if ((t.equipo === "local") !== esLocal) return;
        if (t.tipo === "amarilla") tarjetas += 1;
        else if (t.tipo === "roja") tarjetas += 3;
      });
    });
    const descuento = sanciones.filter(s => s.clubId === club.docId).reduce((sum, s) => sum + (Number(s.puntos ?? s.pts) || 0), 0);
    const pts = Math.max(0, g * pV + e * pE - descuento);
    return { ...club, pj, g, e, p, gf, gc, dg: gf - gc, descuento, pts, tarjetas };
  });

  const activos = criteriosDeZona(criterios).filter(c => c.activo).map(c => c.id);
  return ordenar(filas, ["puntos", ...activos], jugados, pV, pE);
}

// Mini tabla entre los clubes de un grupo empatado
function directo(grupo, jugados, pV, pE) {
  const ids = new Set(grupo.map(f => f.docId));
  const m = Object.fromEntries(grupo.map(f => [f.docId, { pts: 0, dg: 0 }]));
  jugados.filter(p => ids.has(p.localId) && ids.has(p.visitanteId)).forEach(p => {
    const [gl, gv] = goles(p);
    m[p.localId].dg += gl - gv; m[p.visitanteId].dg += gv - gl;
    if (p.perdidoAmbos) return;
    if (gl > gv) m[p.localId].pts += pV;
    else if (gl < gv) m[p.visitanteId].pts += pV;
    else { m[p.localId].pts += pE; m[p.visitanteId].pts += pE; }
  });
  return f => m[f.docId].pts * 100000 + m[f.docId].dg;
}

// Valor de cada criterio: más alto es mejor
function valor(criterio, grupo, jugados, pV, pE) {
  switch (criterio) {
    case "puntos":         return f => f.pts;
    case "diferencia":     return f => f.dg;
    case "golesFavor":     return f => f.gf;
    case "golesContra":    return f => -f.gc;
    case "fairPlay":       return f => -f.tarjetas;
    case "enfrentamiento": return directo(grupo, jugados, pV, pE);
    default:               return () => 0;
  }
}

// Ordena por el primer criterio; los que quedan empatados se desempatan con el siguiente
function ordenar(grupo, criterios, jugados, pV, pE) {
  if (grupo.length < 2 || criterios.length === 0) return grupo;
  const [actual, ...resto] = criterios;
  const v = valor(actual, grupo, jugados, pV, pE);
  const ordenado = [...grupo].sort((a, b) => v(b) - v(a));
  const salida = [];
  for (let i = 0; i < ordenado.length;) {
    let j = i;
    while (j < ordenado.length && v(ordenado[j]) === v(ordenado[i])) j++;
    salida.push(...ordenar(ordenado.slice(i, j), resto, jugados, pV, pE));
    i = j;
  }
  return salida;
}
