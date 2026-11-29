/*
 * Informes de fallos (1.31.2, tanda 13-nov F):
 *   · botón «Reportar fallo» (barra lateral y cabecera del Asistente): descripción + versión/sección/errores/registro técnico; la
 *     conversación del Asistente y sus prompts SOLO si el usuario marca la casilla. Nunca keys, tokens ni archivos (lo filtra el servidor local).
 *   · errores automáticos (opt-in): una pregunta en la bienvenida (una sola vez) y un interruptor en Ajustes. Desactivado por defecto.
 *   · excepciones de la interfaz (window.onerror) se anotan; solo se envían si el usuario activó los automáticos.
 */
(function () {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  async function api(url, metodo = "GET", cuerpo) {
    const r = await fetch(url, { method: metodo, headers: cuerpo ? { "Content-Type": "application/json" } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    let d = {};
    try { d = await r.json(); } catch (e) { /* sin cuerpo */ }
    if (!r.ok) throw new Error(d.detail || "HTTP " + r.status);
    return d;
  }

  function seccionActual() {
    const h = (location.hash || "").replace(/^#\/?/, "").split("/")[0];
    return h || document.querySelector(".nav-btn.activo, .nav-btn.activa")?.dataset.vista || "";
  }

  function abrirReporte({ conversacionId = "" } = {}) {
    document.querySelector(".fa-velo")?.remove();
    const seccion = seccionActual();
    const velo = document.createElement("div");
    velo.className = "ls-velo fa-velo";
    velo.innerHTML = `
      <div class="ls-dlg" role="dialog" aria-modal="true" aria-labelledby="fa-titulo">
        <div class="ls-cab"><h2 id="fa-titulo">${I18N.t("fallos.titulo")}</h2>
          <button type="button" class="ls-cerrar" data-fa="cerrar" aria-label="${I18N.t("fallos.cerrar")}">&times;</button></div>
        <p class="nota-campo">${I18N.t("fallos.explica")}</p>
        <label class="mt-campo fa-campo"><span>${I18N.t("fallos.descripcion")}</span>
          <textarea id="fa-descripcion" rows="5" maxlength="2000" placeholder="${esc(I18N.t("fallos.descripcion_ejemplo"))}"></textarea></label>
        <p class="nota-campo">${esc(I18N.t("fallos.seccion", { seccion: seccion || "—" }))}</p>
        ${conversacionId ? `<label class="ei-check"><input type="checkbox" id="fa-conversacion"> ${I18N.t("fallos.conversacion")}</label>
          <p class="nota-campo">${I18N.t("fallos.conversacion_nota")}</p>` : ""}
        <p class="estado-linea" id="fa-estado" role="status"></p>
        <div class="ls-acciones">
          <button type="button" class="mini-btn" data-fa="cerrar" id="fa-cancelar">${I18N.t("fallos.cancelar")}</button>
          <button type="button" class="mini-btn btn-primary" id="fa-enviar" data-fa="enviar">${I18N.t("fallos.enviar")}</button>
        </div>
      </div>`;
    document.body.appendChild(velo);
    const $ = (s) => velo.querySelector(s);
    const estado = (txt, error = false) => { const e = $("#fa-estado"); e.textContent = txt || ""; e.classList.toggle("json-error", error); };
    const cerrar = () => velo.remove();
    velo.addEventListener("click", async (e) => {
      if (e.target === velo) return cerrar();
      const accion = e.target.closest("[data-fa]")?.dataset.fa;
      if (accion === "cerrar") return cerrar();
      if (accion !== "enviar") return;
      const descripcion = $("#fa-descripcion").value.trim();
      if (descripcion.length < 5) return estado(I18N.t("fallos.falta_texto"), true);
      const boton = $("#fa-enviar");
      boton.disabled = true;   // y se dice por qué (regla de la app: un botón desactivado explica su motivo)
      boton.title = I18N.t("fallos.enviando");
      estado(I18N.t("fallos.enviando"));
      try {
        const d = await api("/api/fallos/reportar", "POST", { descripcion, seccion, incluir_conversacion: !!$("#fa-conversacion")?.checked, conversacion_id: conversacionId });
        estado(I18N.t("fallos.enviado", { id: d.id }) + " " + I18N.t("fallos.borrar_ayuda"));
        $("#fa-cancelar").textContent = I18N.t("fallos.cerrar");
      } catch (err) {
        estado(I18N.t("fallos.error", { mensaje: err.message }), true);
        boton.disabled = false;
        boton.title = "";
      }
    });
    velo.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrar(); });
    $("#fa-descripcion").focus();
  }

  // ── Pregunta de la bienvenida (una sola vez) ───────────────────────────
  async function preguntarUnaVez() {
    let e;
    try { e = await api("/api/fallos/estado"); } catch (err) { return; }
    if (e.preguntado || !e.disponible) return;
    const ok = await confirmarAccion(I18N.t("fallos.pregunta_texto"), { titulo: I18N.t("fallos.pregunta_titulo"), confirmar: I18N.t("fallos.activar"), cancelar: I18N.t("fallos.ahora_no"), tipo: "neutro" });
    try { await (ok ? api("/api/fallos/auto", "PUT", { activo: true }) : api("/api/fallos/pospuesto", "POST", {})); } catch (err) { /* se volverá a preguntar */ }
  }

  // Los pasos de uso llevan un identificador persistente del equipo: no se activan solos, se preguntan una vez (tras la de los fallos).
  async function preguntarEmbudoUnaVez() {
    let e;
    try { e = await api("/api/embudo/estado"); } catch (err) { return; }
    if (e.preguntado || !e.disponible) return;
    const ok = await confirmarAccion(I18N.t("fallos.embudo_pregunta_texto"), { titulo: I18N.t("fallos.embudo_pregunta_titulo"), confirmar: I18N.t("fallos.activar"), cancelar: I18N.t("fallos.ahora_no"), tipo: "neutro" });
    try { await (ok ? api("/api/embudo/eventos", "PUT", { activo: true }) : api("/api/embudo/pospuesto", "POST", {})); } catch (err) { /* se volverá a preguntar */ }
  }

  // ── Interruptor en Ajustes ─────────────────────────────────────────────
  async function pintarAjustes() {
    const cont = document.getElementById("ajustes-fallos");
    if (!cont) return;
    let e, emb = { activo: false, disponible: false };
    try { e = await api("/api/fallos/estado"); } catch (err) { return; }
    try { emb = await api("/api/embudo/estado"); } catch (err) { /* sin el endpoint: se oculta el interruptor */ }
    cont.innerHTML = `
      <section class="panel-crear ajustes-fallos">
        <h3>${I18N.t("fallos.ajustes_titulo")}</h3>
        <p class="nota-campo">${I18N.t("fallos.ajustes_texto")}</p>
        <label class="ei-check"><input type="checkbox" id="fa-auto" ${e.automaticos ? "checked" : ""} ${e.disponible ? "" : "disabled"}> ${I18N.t("fallos.ajustes_activar")}</label>
        ${e.disponible ? "" : `<p class="nota-campo fa-motivo" role="status">${I18N.t("fallos.ajustes_sin_servicio")}</p>`}
        <p class="nota-campo"><a href="https://filmmakingui.com/legal/privacidad" target="_blank" rel="noopener">${I18N.t("fallos.ajustes_privacidad")}</a>
          · <button type="button" class="mini-btn" id="fa-reportar-ajustes">${I18N.t("fallos.boton")}</button></p>
      </section>
      <section class="panel-crear ajustes-fallos ajustes-embudo">
        <h3>${I18N.t("fallos.embudo_titulo")}</h3>
        <p class="nota-campo">${I18N.t("fallos.embudo_texto")}</p>
        <label class="ei-check"><input type="checkbox" id="fa-embudo" ${emb.activo ? "checked" : ""} ${emb.disponible ? "" : "disabled"}> ${I18N.t("fallos.embudo_activar")}</label>
        ${emb.disponible ? "" : `<p class="nota-campo fa-motivo" role="status">${I18N.t("fallos.ajustes_sin_servicio")}</p>`}
      </section>`;
    cont.querySelector("#fa-auto")?.addEventListener("change", async (ev) => {
      try { await api("/api/fallos/auto", "PUT", { activo: ev.target.checked }); } catch (err) { ev.target.checked = !ev.target.checked; avisar(err.message); }
    });
    cont.querySelector("#fa-embudo")?.addEventListener("change", async (ev) => {
      try { await api("/api/embudo/eventos", "PUT", { activo: ev.target.checked }); } catch (err) { ev.target.checked = !ev.target.checked; avisar(err.message); }
    });
    cont.querySelector("#fa-reportar-ajustes")?.addEventListener("click", () => abrirReporte());
  }

  // ── Excepciones de la interfaz ─────────────────────────────────────────
  let enviadosJs = 0;
  function anotarJs(mensaje) {
    if (enviadosJs++ >= 10) return;   // una página rota no inunda
    fetch("/api/fallos/error-js", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mensaje: String(mensaje || "").slice(0, 600), origen: "js", seccion: seccionActual() }) }).catch(() => {});
  }
  window.addEventListener("error", (e) => anotarJs(`${e.message} (${(e.filename || "").split("/").pop()}:${e.lineno})`));
  window.addEventListener("unhandledrejection", (e) => anotarJs("Promesa rechazada: " + (e.reason?.message || e.reason)));

  function iniciar() {
    document.addEventListener("click", (e) => {
      if (e.target.closest("#nav-reportar, #as-reportar")) abrirReporte({ conversacionId: window.Asistente?.conversacionActual?.() || "" });
    });
    setTimeout(async () => { await preguntarUnaVez(); await preguntarEmbudoUnaVez(); }, 4000);
    new MutationObserver(() => { const c = document.getElementById("ajustes-fallos"); if (c && !c.dataset.listo) { c.dataset.listo = "1"; pintarAjustes(); } })
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();

  window.Fallos = { abrir: abrirReporte, pintarAjustes };
})();
