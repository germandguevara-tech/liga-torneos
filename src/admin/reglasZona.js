import { createContext, useContext } from "react";

// Reglas guardadas de la zona que necesitan las pantallas de carga de resultados
// (hoy: el resultado y el castigo por W.O.). Lo da ZonaAdmin.
export const REGLAS_WO_POR_DEFECTO = { woGoles: 2, woDescuento: 0 };
export const ReglasZonaContext = createContext(REGLAS_WO_POR_DEFECTO);
export const useReglasZona = () => useContext(ReglasZonaContext);
