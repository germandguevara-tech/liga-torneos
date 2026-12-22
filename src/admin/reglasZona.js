import { createContext, useContext } from "react";

// Reglas guardadas de la zona que necesitan las pantallas de carga de resultados
// (el resultado y el castigo por W.O., y si se usa la tarjeta azul). Lo da ZonaAdmin.
export const REGLAS_WO_POR_DEFECTO = { woGoles: 2, woDescuento: 0, usaTarjetaAzul: false };
export const ReglasZonaContext = createContext(REGLAS_WO_POR_DEFECTO);
export const useReglasZona = () => useContext(ReglasZonaContext);
