import { useState } from "react";

const OJO = ["M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0", "M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6"];
const TACHADO = ["M10.585 10.587a2 2 0 0 0 2.829 2.828", "M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87", "M3 3l18 18"];

// Casillero de contraseña con un ojito para ver lo que se está escribiendo. Arranca oculta.
export default function CampoClave({ style, ...props }) {
  const [ver, setVer] = useState(false);
  const texto = ver ? "Ocultar contraseña" : "Mostrar contraseña";
  return (
    <div style={{ position:"relative" }}>
      <input {...props} type={ver ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        style={{ ...style, width:"100%", boxSizing:"border-box", paddingRight:44 }} />
      <button type="button" onClick={() => setVer(v => !v)} aria-label={texto} title={texto} aria-pressed={ver}
        style={{ position:"absolute", top:0, right:0, bottom:0, width:42, display:"flex", alignItems:"center", justifyContent:"center", background:"none", border:"none", padding:0, cursor:"pointer" }}>
        <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {(ver ? TACHADO : OJO).map(d => <path key={d} d={d} />)}
        </svg>
      </button>
    </div>
  );
}
