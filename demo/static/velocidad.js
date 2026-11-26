/*
 * Campo de velocidad de voz (1.33.1): un solo componente para todos los selectores de voz (Personajes → Voz, Cine, Voz, Explainer,
 * Tutoriales, doblaje). Antes era <input type="number" step="any">: en una página es-ES el navegador muestra «0,7» con coma, las
 * flechas con step="any" saltaban de 1 en 1 contra el mínimo y el campo parecía bloqueado.
 *
 * Ahora es texto con teclado decimal: acepta «0,8» y «0.8», limita a 0,7–1,2 con paso de 0,05 (flechas del teclado y botones − / +),
 * y al salir del campo lo normaliza (con coma en español y con punto en inglés). Lo que se envía al servidor siempre es un número.
 */
(function () {
  "use strict";
  const MIN = 0.7, MAX = 1.2, PASO = 0.05;
  const coma = () => !(window.I18N && window.I18N.idioma === "en");

  const redondear = (n) => Math.round(n * 100) / 100;
  const acotar = (n) => redondear(Math.min(MAX, Math.max(MIN, n)));

  // «0,8», «0.8», « 1 » -> número, o null si no es un número.
  function analizar(texto) {
    const limpio = String(texto == null ? "" : texto).trim().replace(",", ".");
    if (!/^\d*\.?\d*$/.test(limpio) || limpio === "" || limpio === ".") return null;
    const n = parseFloat(limpio);
    return Number.isFinite(n) ? n : null;
  }

  function texto(n) {
    const s = String(acotar(Number(n) || 1));
    return coma() ? s.replace(".", ",") : s;
  }

  function leer(el, defecto) {
    const n = analizar(el && el.value);
    return n === null ? (defecto || 1) : acotar(n);
  }

  function poner(el, n) {
    if (el) el.value = texto(n);
  }

  // Los atributos son los del <input> (clase, id, data-campo...). disabled opcional.
  function campo(atributos, valor, deshabilitado) {
    const a = Object.entries(atributos || {}).map(([k, v]) => `${k}="${String(v).replace(/"/g, "&quot;")}"`).join(" ");
    const off = deshabilitado ? " disabled" : "";
    return `<span class="vel-campo" style="display:inline-flex;gap:2px;align-items:center">`
      + `<button type="button" class="mini-btn" data-vel-paso="-1" tabindex="-1" aria-label="−"${off}>−</button>`
      + `<input type="text" inputmode="decimal" autocomplete="off" data-velocidad ${a} value="${texto(valor)}" size="4" style="text-align:center;min-width:3.6em"${off}>`
      + `<button type="button" class="mini-btn" data-vel-paso="1" tabindex="-1" aria-label="+"${off}>+</button></span>`;
  }

  function mover(el, signo) {
    const actual = analizar(el.value);
    poner(el, (actual === null ? 1 : actual) + signo * PASO);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  document.addEventListener("keydown", (e) => {
    const el = e.target;
    if (!el || !el.matches || !el.matches("input[data-velocidad]")) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); mover(el, e.key === "ArrowUp" ? 1 : -1); }
  });
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("button[data-vel-paso]") : null;
    if (!b || b.disabled) return;
    const el = b.parentElement.querySelector("input[data-velocidad]");
    if (el) mover(el, Number(b.dataset.velPaso));
  });
  // Al salir del campo se normaliza (coma o punto según el idioma, dentro de 0,7–1,2). Mientras se escribe no se toca nada.
  document.addEventListener("focusout", (e) => {
    const el = e.target;
    if (!el || !el.matches || !el.matches("input[data-velocidad]")) return;
    const n = analizar(el.value);
    poner(el, n === null ? 1 : n);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });

  window.Velocidad = { MIN, MAX, PASO, analizar, acotar, texto, leer, poner, campo };
})();
