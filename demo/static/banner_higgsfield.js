// Banner de la recomendación Higgsfield (1.33.3) dentro de Cine, Secuencia, Marketing y Personajes.
// Regla de producto: con personajes de referencia realistas en modo Pro, la vía Higgsfield pone menos restricciones con caras que ByteDance
// directo. Es una recomendación, nunca un bloqueo. El estado (¿hay key?) sale de /api/recomendacion-via; el texto, de los idiomas (es/en).
(function () {
  const VISTAS = new Set(["cine", "continua", "marketing", "personajes"]);
  let datos = null;
  let pidiendo = false;

  function texto() {
    if (!datos || !datos.aplica) return "";
    return datos.key_higgsfield ? I18N.t("selector.banner_hg_con_key")
      : I18N.t("selector.banner_hg_sin_key", { enlace: datos.enlace_key });
  }

  function pintar() {
    const main = document.getElementById("main");
    const vista = document.querySelector(".nav-btn.active")?.dataset.vista;
    if (!main) return;
    let banner = main.querySelector(":scope > .banner-hg");
    if (!VISTAS.has(vista) || !datos) { if (banner) banner.remove(); return; }
    const msg = texto();
    if (!msg) { if (banner) banner.remove(); return; }
    if (!banner) {
      banner = document.createElement("p");
      banner.className = "aviso-box banner-hg";
      main.prepend(banner);
    }
    if (banner.dataset.msg !== msg) {
      banner.dataset.msg = msg;
      banner.textContent = "";
      const etq = document.createElement("span");
      etq.className = "etq-aviso";
      etq.textContent = I18N.t("selector.banner_hg_etiqueta");
      banner.append(etq, " " + msg);
    }
  }

  function cargar() {
    if (datos || pidiendo) return;
    pidiendo = true;
    fetch("/api/recomendacion-via?tipo=video").then((r) => (r.ok ? r.json() : null)).then((d) => { datos = d; pintar(); })
      .catch(() => {}).finally(() => { pidiendo = false; });
  }

  const main = document.getElementById("main");
  if (!main) return;
  new MutationObserver(() => { cargar(); if (datos) pintar(); }).observe(main, { childList: true });
  cargar();
})();
