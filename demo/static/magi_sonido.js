// MAGI-2 (1.36.6): en cualquier selector que ofrezca «magi-2», una sola opción y una casilla «Con sonido» que elige entre
// «magi-2» y «magi-2-mudo». El precio (0,08 $/s, audio incluido) se ve bajo el selector antes de gastar. Nunca se elige solo.
(function () {
  "use strict";
  const PARES = [["magi-2", "magi-2-mudo"], ["magi-2-hf", "magi-2-hf-mudo"]];      // WaveSpeed (defecto) y Higgsfield
  const cajas = new WeakMap();

  function opcion(sel, valor) {
    return [...sel.options].find((o) => o.value === valor);
  }

  const parDe = (valor) => PARES.find((p) => p.includes(valor));

  function preparar(sel) {
    if (!PARES.some(([con, sin]) => opcion(sel, con) && opcion(sel, sin))) return;
    let caja = cajas.get(sel);
    if (!caja) {
      caja = document.createElement("div");
      caja.className = "magi-sonido hidden";
      caja.innerHTML = `<label><input type="checkbox" checked> <span></span></label> <span class="ayuda-campo"></span>`;
      caja.querySelector("label span").textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_con_sonido");
      caja.querySelector(".ayuda-campo").textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_magi_precio");
      const marca = caja.querySelector("input");
      marca.addEventListener("change", (e) => {
        e.stopPropagation();
        const par = parDe(sel.value);
        if (!par) return;
        sel.value = par[marca.checked ? 0 : 1];
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      });
      cajas.set(sel, caja);
      sel.addEventListener("change", () => pintar(sel));
    }
    if (!caja.isConnected) (sel.nextElementSibling?.classList.contains("sel") ? sel.nextElementSibling : sel).after(caja);
    pintar(sel);
  }

  function pintar(sel) {
    const caja = cajas.get(sel);
    if (!caja) return;
    const elegido = sel.value;
    const par = parDe(elegido);
    caja.classList.toggle("hidden", !par);
    if (par) caja.querySelector("input").checked = elegido === par[0];
    // de cada proveedor solo sale una de las dos en la lista: la elegida (o la de sonido)
    for (const [idCon, idSin] of PARES) {
      const con = opcion(sel, idCon), mudo = opcion(sel, idSin);
      if (!con || !mudo) continue;
      const ocultarCon = elegido === idSin;
      if (con.hidden !== ocultarCon) con.hidden = ocultarCon;
      if (mudo.hidden !== !ocultarCon) mudo.hidden = !ocultarCon;
    }
  }

  let pendiente = false;
  function repasar() {
    pendiente = false;
    document.querySelectorAll("select").forEach(preparar);
  }
  new MutationObserver(() => {
    if (!pendiente) { pendiente = true; requestAnimationFrame(repasar); }
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", repasar);
})();
