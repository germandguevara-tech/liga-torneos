import { initializeApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import { getStorage } from "firebase/storage";
import { getFunctions, connectFunctionsEmulator } from "firebase/functions";

const firebaseConfig = {
  apiKey: "AIzaSyBVf9moMKtRt_HoEEqhFinjjYvEnKf8Qmg",
  authDomain: "lifhur-b12e5.firebaseapp.com",
  projectId: "lifhur-b12e5",
  storageBucket: "lifhur-b12e5.firebasestorage.app",
  messagingSenderId: "1001411308492",
  appId: "1:1001411308492:web:3e553677c22f0294ef4b69"
};

// Para probar en la compu sin tocar datos reales: con los emuladores de Firebase prendidos
// (proyecto de prueba demo-ligas), abrir el servidor de desarrollo con ?emulador
// (ej. http://127.0.0.1:5181/admin?emulador). El servidor les pasa el tráfico (vite.config.js).
const usarEmulador = typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname) &&
  (new URLSearchParams(window.location.search).has("emulador") || sessionStorage.getItem("emulador") === "1");
if (usarEmulador) sessionStorage.setItem("emulador", "1");

const app = initializeApp(usarEmulador ? { ...firebaseConfig, projectId: "demo-ligas" } : firebaseConfig);
export const db      = getFirestore(app);
export const auth    = getAuth(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);

if (usarEmulador) {
  const { hostname, port, origin } = window.location;
  connectFirestoreEmulator(db, hostname, Number(port));
  connectAuthEmulator(auth, origin, { disableWarnings: true });
  connectFunctionsEmulator(functions, hostname, Number(port));
}