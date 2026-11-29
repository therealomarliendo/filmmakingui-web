/*
 * Ajustes → «Diagnóstico» → «Exportar diagnóstico» (1.33.8): descarga un .zip con el registro del motor, la versión, el sistema, la
 * memoria, el estado de los trabajos y los errores recientes. Sin claves ni proyectos. Muestra también la ruta exacta del registro.
 */
(function () {
  "use strict";
  const t = (clave, vars) => (window.I18N ? window.I18N.t(clave, vars) : clave);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  async function pintar(cont) {
    if (!cont) return;
    let ruta = "";
    try { ruta = (await (await fetch("/api/motor")).json()).registro || ""; } catch (e) { /* sin ruta: el botón sigue valiendo */ }
    cont.innerHTML = `<section class="panel-crear diag-motor">
      <h3>${esc(t("app.red.diag_titulo"))}</h3>
      <span class="nota-campo">${esc(t("app.red.diag_texto"))}</span>
      <button type="button" class="mini-btn" id="btn-diag-exportar">${esc(t("app.red.diag_boton"))}</button>
      ${ruta ? `<span class="nota-campo diag-motor-ruta">${esc(t("app.red.diag_ruta", { ruta }))}</span>` : ""}
      <span class="nota-campo" id="diag-estado" role="status"></span></section>`;
    cont.querySelector("#btn-diag-exportar").addEventListener("click", async () => {
      const estado = cont.querySelector("#diag-estado");
      try {
        const r = await fetch("/api/diagnostico/exportar", { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const url = URL.createObjectURL(await r.blob());
        const a = document.createElement("a");
        a.href = url;
        a.download = (/filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "") || [])[1] || "diagnostico_filmmakingui.zip";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        estado.textContent = a.download;
      } catch (e) {
        estado.textContent = t("app.red.diag_error");
      }
    });
  }

  window.DiagnosticoMotor = { pintar };
})();
