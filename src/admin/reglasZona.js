import { createContext, useContext } from "react";

// Reglas guardadas de la zona que necesitan las pantallas de carga de resultados
// (el resultado y el castigo por W.O., si se usa la tarjeta azul y la acumulación de
// amarillas). Lo da ZonaAdmin.
export const REGLAS_WO_POR_DEFECTO = {
  woGoles: 2, woDescuento: 0, usaTarjetaAzul: false,
  usaAcumAmarillas: false, amarillasCada: 5, amarillasFechas: 1,
  amarillasPlayoffDeCero: false, amarillasZonas: [], golesZonas: [],
};
export const reglasGuardadas = c => ({
  woGoles: c.woGoles, woDescuento: c.woDescuento, usaTarjetaAzul: c.usaTarjetaAzul,
  usaAcumAmarillas: c.usaAcumAmarillas, amarillasCada: c.amarillasCada, amarillasFechas: c.amarillasFechas,
  amarillasPlayoffDeCero: c.amarillasPlayoffDeCero, amarillasZonas: c.amarillasZonas || [], golesZonas: c.golesZonas || [],
});
export const ReglasZonaContext = createContext(REGLAS_WO_POR_DEFECTO);
export const useReglasZona = () => useContext(ReglasZonaContext);
