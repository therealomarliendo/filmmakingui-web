/*
 * Areas de texto con altura automatica.
 *
 * Todas las <textarea> de la app crecen con su contenido (al escribir, al pegar
 * y cuando el codigo les asigna un valor), hasta el 60% del alto de la ventana;
 * a partir de ahi hacen scroll interno. Las grandes (guion, JSON directo, editor
 * de storyboard/guion) nacen con unas 11 lineas; las demas, con la altura que ya
 * tenian. La esquina de arrastre se mantiene: si el usuario agranda un area a
 * mano, esa altura pasa a ser su minimo y el area nunca se encoge por debajo.
 */
(function () {
  "use strict";

  const GRANDES = ".guion-textarea, .storyboard-textarea, .guion-json-editor";
  const FILAS_GRANDES = 11;
  const FRACCION_MAX = 0.6;
  const descValor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  const estado = new WeakMap(); // textarea -> { minimo, ultima }

  function ajustar(t) {
    if (!t.isConnected || !t.offsetParent) return; // oculta (display:none): se ajusta al mostrarse
    let e = estado.get(t);
    const cs = getComputedStyle(t);
    const borde = t.offsetHeight - t.clientHeight;
    if (!e) {
      const linea = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4 || 18;
      const relleno = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const css = parseFloat(cs.minHeight) || 0;
      const inicial = t.matches(GRANDES) ? FILAS_GRANDES * linea + relleno + borde : 0;
      e = { minimo: Math.max(css, inicial, t.offsetHeight), ultima: 0 };
      estado.set(t, e);
    } else if (e.ultima && Math.abs(t.offsetHeight - e.ultima) > 2) {
      // El usuario arrastro la esquina: su altura es ahora el minimo.
      e.minimo = Math.max(e.minimo, t.offsetHeight);
    }
    const y = window.scrollY;
    t.style.height = "auto";
    const contenido = t.scrollHeight + borde;
    const maximo = Math.max(window.innerHeight * FRACCION_MAX, e.minimo);
    const altura = Math.min(Math.max(contenido, e.minimo), maximo);
    t.style.height = `${altura}px`;
    t.style.overflowY = contenido > maximo ? "auto" : "hidden";
    e.ultima = t.offsetHeight;
    if (window.scrollY !== y) window.scrollTo(window.scrollX, y);
  }

  function preparar(t) {
    if (t.dataset.areaAuto) return;
    t.dataset.areaAuto = "1";
    t.addEventListener("input", () => ajustar(t));
    t.addEventListener("paste", () => requestAnimationFrame(() => ajustar(t)));
    t.addEventListener("focus", () => ajustar(t));
    visibilidad.observe(t);
    ajustar(t);
  }

  // Se ajusta cuando el area pasa a ser visible (paneles que se abren con un clic)
  // y cuando cambia el ancho (el texto se reparte en mas o menos lineas).
  const visibilidad = new IntersectionObserver((entradas) => {
    entradas.forEach((en) => { if (en.isIntersecting) ajustar(en.target); });
  });
  const anchos = new WeakMap();
  const cambioAncho = new ResizeObserver((entradas) => {
    entradas.forEach((en) => {
      const w = Math.round(en.contentRect.width);
      if (anchos.get(en.target) !== w) {
        anchos.set(en.target, w);
        ajustar(en.target);
      }
    });
  });

  // El codigo asigna valores a las areas (cargar un guion, restaurar paneles...).
  Object.defineProperty(HTMLTextAreaElement.prototype, "value", {
    configurable: true,
    get() { return descValor.get.call(this); },
    set(v) {
      descValor.set.call(this, v);
      if (this.dataset && this.dataset.areaAuto) ajustar(this);
    },
  });

  window.addEventListener("resize", () => document.querySelectorAll("textarea[data-area-auto]").forEach(ajustar));

  function barrer(raiz) {
    if (raiz.nodeType !== 1) return;
    const lista = raiz.tagName === "TEXTAREA" ? [raiz] : raiz.querySelectorAll ? [...raiz.querySelectorAll("textarea")] : [];
    lista.forEach((t) => { preparar(t); cambioAncho.observe(t); });
  }
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(barrer))).observe(document.documentElement, { childList: true, subtree: true });
  barrer(document.documentElement);
})();
