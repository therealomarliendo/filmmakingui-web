/* Tema del editor embebido (1.30.0): sigue el tema de la app que lo contiene (claro, oscuro o automático). El editor se abre
 * dentro de un iframe del mismo origen, así que se lee <html data-tema> del documento padre y se vigila su cambio. Fuera de
 * un iframe (o si el padre no se puede leer) se queda en oscuro. */
(function () {
  "use strict";
  var raiz = document.documentElement;
  var consulta = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

  function temaPadre() {
    try {
      if (window.parent && window.parent !== window) return window.parent.document.documentElement.getAttribute("data-tema") || "";
    } catch (e) { /* otro origen: oscuro */ }
    return "";
  }

  function aplicar() {
    var t = temaPadre();
    var claro = t === "claro" || (t === "auto" && !!consulta && consulta.matches);
    if (claro) raiz.setAttribute("data-fui-tema", "claro"); else raiz.removeAttribute("data-fui-tema");
  }

  aplicar();
  try {
    if (window.parent && window.parent !== window) {
      new MutationObserver(aplicar).observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    }
  } catch (e) { /* sin vigilancia */ }
  if (consulta && consulta.addEventListener) consulta.addEventListener("change", aplicar);
})();
