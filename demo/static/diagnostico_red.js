/*
 * Ajustes → «Diagnóstico de conexión» (1.33.2). Llama a /api/diagnostico-red (GET sin credenciales a nuestros servicios y a
 * los proveedores; no gasta crédito) y explica el resultado en lenguaje claro. Cloudflare WARP solo se sugiere si falla
 * algo esencial para generar.
 */
(function () {
  "use strict";
  const t = (clave, vars) => (window.I18N ? window.I18N.t(clave, vars) : clave);
  // Claves literales (el detector de claves de i18n no sigue las construidas con "+").
  const textosPropios = () => ({ web: t("app.red.diag_srv_web"), licencias: t("app.red.diag_srv_licencias"), actualizaciones: t("app.red.diag_srv_actualizaciones") });
  const textosCausa = () => ({
    dns: t("app.red.diag_causa_dns"), tiempo: t("app.red.diag_causa_tiempo"), rechazada: t("app.red.diag_causa_rechazada"),
    reinicio: t("app.red.diag_causa_reinicio"), certificado: t("app.red.diag_causa_certificado"),
    bloqueo_http: t("app.red.diag_causa_bloqueo_http"), otro: t("app.red.diag_causa_otro"),
  });
  const textosVeredicto = () => ({
    todo_bien: t("app.red.diag_v_todo_bien"), sin_internet: t("app.red.diag_v_sin_internet"),
    bloqueo_probable: t("app.red.diag_v_bloqueo_probable"), fallo_parcial: t("app.red.diag_v_fallo_parcial"),
  });

  function nombre(r) {
    const propios = textosPropios();
    if (propios[r.id]) return propios[r.id];
    if (/^respaldo/.test(r.id)) return t("app.red.diag_srv_respaldo") + r.id.replace("respaldo", " ");
    return r.nombre;
  }

  function pintar(cont) {
    if (!cont) return;
    cont.innerHTML = `<div class="panel-crear"><label>${t("app.red.diag_titulo")}</label>
      <p class="nota-campo">${t("app.red.diag_nota")}</p>
      <button type="button" class="mini-btn" id="diag-red-boton">${t("app.red.diag_boton")}</button>
      <ul id="diag-red-lista" class="nota-campo" style="list-style:none;padding:0;margin:8px 0"></ul>
      <p id="diag-red-veredicto" class="nota-campo" role="status"></p>
      <p class="nota-campo"><a id="diag-red-hayahora" href="https://hayahora.futbol" target="_blank" rel="noopener" hidden></a></p></div>`;
    const boton = cont.querySelector("#diag-red-boton");
    const lista = cont.querySelector("#diag-red-lista");
    const veredicto = cont.querySelector("#diag-red-veredicto");
    boton.addEventListener("click", async () => {
      boton.disabled = true;
      lista.innerHTML = "";
      cont.querySelector("#diag-red-hayahora").hidden = true;
      veredicto.textContent = t("app.red.diag_comprobando");
      try {
        const r = await fetch("/api/diagnostico-red", { cache: "no-store" });
        const d = await r.json();
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        for (const x of d.resultados) {
          const li = document.createElement("li");
          const estado = x.ok ? "✓ " + t("app.red.diag_llega") : "✗ " + t("app.red.diag_no_llega") + " (" + (textosCausa()[x.causa] || textosCausa().otro) + ")";
          li.textContent = `${nombre(x)}: ${estado}`;
          if (!x.ok) li.style.color = "var(--danger, #d9534f)";
          lista.appendChild(li);
        }
        veredicto.textContent = (textosVeredicto()[d.veredicto] || "") + (d.sugerir_warp ? " " + t("app.red.diag_warp") : "");
        const enlace = cont.querySelector("#diag-red-hayahora");
        enlace.textContent = t("app.red.diag_hayahora");
        enlace.hidden = d.veredicto !== "bloqueo_probable";
      } catch (err) {
        veredicto.textContent = t("app.red.diag_error", { message: err.message });
      } finally {
        boton.disabled = false;
      }
    });
  }

  window.DiagnosticoRed = { pintar };
})();
