/*
 * Aviso discreto de licencia sin comprobar (1.33.2, bloqueos de LaLiga).
 * Si la última comprobación de la licencia falló por red (timeout, DNS, conexión rechazada, página de bloqueo), el backend
 * devuelve aviso_red + dias_margen en /api/licencia y la app sigue funcionando con normalidad (margen sin conexión).
 * Aquí solo se muestra una franja fina, que se puede cerrar; no bloquea nada y no aparece si la licencia no tiene el fallo.
 * Una licencia revocada o caducada de verdad NO pasa por aquí: tiene su propia pantalla.
 */
(function () {
  "use strict";
  const INTERVALO_MS = 30 * 60 * 1000;
  let cerradoHasta = 0;

  function texto(clave, vars) {
    const t = window.I18N && typeof window.I18N.t === "function" ? window.I18N.t(clave, vars) : clave;
    return String(t).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));
  }

  function quitar() {
    const el = document.getElementById("aviso-red-licencia");
    if (el) el.remove();
  }

  function mostrar(dias) {
    if (Date.now() < cerradoHasta || document.getElementById("aviso-red-licencia")) return;
    const barra = document.createElement("div");
    barra.id = "aviso-red-licencia";
    barra.setAttribute("role", "status");
    barra.style.cssText = "position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2500;max-width:min(720px,94vw);"
      + "display:flex;gap:10px;align-items:center;padding:8px 12px;border-radius:8px;font-size:13px;line-height:1.35;"
      + "background:var(--panel, #2a2118);color:var(--text, #f6f0e4);border:1px solid var(--border, #5a4a35);box-shadow:0 2px 10px rgba(0,0,0,.35)";
    const msg = document.createElement("span");
    msg.textContent = dias === 1 ? texto("app.red.aviso_licencia_uno") : texto("app.red.aviso_licencia", { dias });
    const cerrar = document.createElement("button");
    cerrar.type = "button";
    cerrar.textContent = "×";
    cerrar.setAttribute("aria-label", texto("app.red.aviso_cerrar"));
    cerrar.style.cssText = "background:none;border:0;color:inherit;font-size:18px;cursor:pointer;padding:0 4px";
    cerrar.addEventListener("click", () => { cerradoHasta = Date.now() + 6 * 3600 * 1000; quitar(); });
    barra.append(msg, cerrar);
    document.body.appendChild(barra);
  }

  async function comprobar() {
    if (window.Pestana && !window.Pestana.activa()) return;
    try {
      const r = await fetch("/api/licencia", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      if (d && d.valida !== false && d.aviso_red) mostrar(Number(d.dias_margen) || 0);
      else quitar();
    } catch (e) { /* sin servidor local o sin licencias: nada que avisar */ }
  }

  window.AvisoRed = { comprobar };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", comprobar);
  else setTimeout(comprobar, 1500);
  setInterval(comprobar, INTERVALO_MS);
})();
