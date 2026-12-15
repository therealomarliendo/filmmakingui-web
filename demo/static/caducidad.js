/*
 * Aviso de renovación (Tanda 7): cuando a la licencia le quedan 7 días o menos, contador en la barra lateral
 * con el botón «Renovar» (enlace directo a la tienda). No se muestra si la licencia no caduca.
 */
(function () {
  "use strict";

  const AVISAR_DESDE_DIAS = 7;

  async function actualizar() {
    const chip = document.getElementById("nav-caducidad");
    if (!chip || window.Pestana && !window.Pestana.activa()) return;
    try {
      const r = await fetch("/api/licencia");
      if (!r.ok) return;
      const d = await r.json();
      if (d.tienda_store || !d.valida || d.dias_restantes == null || d.dias_restantes > AVISAR_DESDE_DIAS) {   // Store: sin «Renovar»
        chip.classList.add("hidden");
        return;
      }
      document.getElementById("nav-caducidad-dias").textContent = d.dias_restantes === 0
        ? I18N.t("caducidad.hoy") : I18N.t("caducidad.dias", { dias: d.dias_restantes });
      const url = d.url_compra_mensual || d.url_compra;   // «Renovar»: el Mensual (el Anual está al lado en Ajustes)
      if (url) chip.href = url;
      chip.classList.remove("hidden");
    } catch (e) { /* sin red local: el aviso se queda como estaba */ }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", actualizar);
  else actualizar();
  setInterval(actualizar, 30 * 60 * 1000);
})();
