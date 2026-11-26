/*
 * Botones desactivados que dicen POR QUÉ (1.31.2, tanda 13-nov I).
 *
 *   Bloqueos.explicar(boton, razon)      razon = texto → el botón se desactiva, con la razón en el title y en una línea visible junto a él
 *                                         (color de aviso); razon vacía/null → el botón se activa y la línea desaparece.
 *   Bloqueos.progreso(actual, minimo, unidad)   «17/30 s» para los avisos de mínimos.
 *
 * Red de seguridad: cualquier botón que se desactive sin explicación recibe un title genérico (en el idioma de la interfaz) mientras siga
 * desactivado, para que nunca quede un botón mudo.
 */
(function () {
  "use strict";

  function lineaDe(boton) {
    if (boton.dataset.motivoId) { const e = document.getElementById(boton.dataset.motivoId); if (e) return e; }   // línea propia a todo el ancho (data-motivo-id)
    const l = boton.nextElementSibling;
    return l && l.classList.contains("motivo-bloqueo") ? l : null;
  }

  function explicar(boton, razon) {
    if (!boton) return;
    const activo = !razon;
    boton.disabled = !activo;
    boton.dataset.explicado = activo ? "" : "1";
    if (activo) {
      if (boton.dataset.tituloOriginal !== undefined) { boton.title = boton.dataset.tituloOriginal; delete boton.dataset.tituloOriginal; }
      else if (boton.dataset.bloqueado) boton.removeAttribute("title");
      boton.removeAttribute("aria-describedby");
      delete boton.dataset.bloqueado;
      const l = lineaDe(boton);
      if (l) { l.textContent = ""; l.hidden = true; }
      return;
    }
    if (boton.dataset.tituloOriginal === undefined && !boton.dataset.bloqueado) boton.dataset.tituloOriginal = boton.getAttribute("title") || "";
    boton.dataset.bloqueado = "1";
    boton.title = razon;
    let l = lineaDe(boton);
    if (!l) {
      l = document.createElement("span");
      l.className = "motivo-bloqueo";
      l.setAttribute("role", "status");
      l.id = "mb-" + Math.random().toString(36).slice(2, 8);
      boton.insertAdjacentElement("afterend", l);
    }
    l.hidden = false;
    l.textContent = razon;
    boton.setAttribute("aria-describedby", l.id);
  }

  function progreso(actual, minimo, unidad = "s") {
    const a = Math.round(actual * 10) / 10;
    return `${a % 1 ? a.toFixed(1) : a}/${minimo} ${unidad}`;
  }

  const observador = new MutationObserver((cambios) => {
    for (const c of cambios) {
      const b = c.target;
      if (c.type !== "attributes" || c.attributeName !== "disabled" || !(b instanceof HTMLButtonElement)) continue;
      if (b.disabled && !b.getAttribute("title") && !b.dataset.explicado) { b.title = I18N.t("bloqueos.generico"); b.dataset.tituloGenerico = "1"; }
      else if (!b.disabled && b.dataset.tituloGenerico) { b.removeAttribute("title"); delete b.dataset.tituloGenerico; }
    }
  });
  function iniciar() { observador.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["disabled"] }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();

  window.Bloqueos = { explicar, progreso };
})();
