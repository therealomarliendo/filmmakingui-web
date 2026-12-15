/*
 * «Enviar a la cola» (1.35.2): sube el MP4 a la carpeta de Drive «FUI_Cola» y añade una fila a la pestaña «Cola» de FUI-CRM con estado «pendiente_ok».
 * Publicar lo hace n8n cuando Omar cambia el estado a «aprobado» en la hoja; esta ventana nunca publica ni aprueba.
 * Uso: ColaDrive.abrir({ url: "/media/salidas/…mp4", titulo: "…", texto: "…" }). Ventana modal (static/modal.js).
 */
(() => {
  "use strict";
  const esc = (s) => escapeHtml(String(s ?? ""));
  const T = (k, v) => I18N.t(`publicar.cola_${k}`, v);

  async function pedir(url, metodo = "GET", cuerpo = null) {
    const opciones = { method: metodo };
    if (cuerpo) { opciones.headers = { "Content-Type": "application/json" }; opciones.body = JSON.stringify(cuerpo); }
    const r = await fetch(url, opciones);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) throw new Error((d && typeof d.detail === "string" && d.detail) || `${r.status}`);
    return d;
  }

  const decir = (modal, texto, error = false) => {
    const el = modal.panel.querySelector("#cola-estado");
    if (el) { el.textContent = texto || ""; el.classList.toggle("json-error", !!error); }
  };

  // Mañana a las 13:00 (hora local de la persona, que es la de Madrid): el primer hueco gratis del día.
  function fechaSugerida() {
    const d = new Date(Date.now() + 86400000);
    d.setHours(13, 0, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function formularioCredenciales(modal, alGuardar) {
    const caja = modal.panel.querySelector("[data-credenciales]");
    caja.classList.remove("hidden");
    caja.innerHTML = `<p class="nota-campo">${T("sin_conectar")}</p>
      ${["client_id", "client_secret", "refresh_token", "sheet_id"].map((c) =>
        `<label class="mt-campo"><span>${T("campo_" + c)}</span><input type="password" autocomplete="off" data-campo="${c}"></label>`).join("")}
      <div class="modal-acciones"><button type="button" class="mini-btn" data-guardar-cred>${T("guardar_credenciales")}</button></div>`;
    caja.querySelector("[data-guardar-cred]").addEventListener("click", async () => {
      const cuerpo = {};
      caja.querySelectorAll("[data-campo]").forEach((i) => { cuerpo[i.dataset.campo] = i.value; });
      try { await pedir("/api/cola/credenciales", "POST", cuerpo); caja.classList.add("hidden"); caja.innerHTML = ""; alGuardar(); }
      catch (err) { decir(modal, err.message, true); }
    });
  }

  function abrir({ url, titulo = "", texto = "" }) {
    const redes = ["instagram", "youtube", "tiktok"];
    const modal = Modal.crear({ titulo: T("titulo"), id: "cola-modal", html: `<div class="api-modal cola-envio">
      <p class="nota-campo">${T("explicacion")}</p>
      <div data-credenciales class="hidden"></div>
      <label class="mt-campo"><span>${T("titulo_campo")}</span><input type="text" id="cola-titulo" maxlength="100" value="${esc(titulo)}"></label>
      <label class="mt-campo"><span>${T("texto")}</span><textarea id="cola-caption" rows="5" maxlength="2200">${esc(texto)}</textarea></label>
      <fieldset class="mt-campo"><legend>${T("redes")}</legend>
        ${redes.map((r) => `<label class="cola-red"><input type="checkbox" data-red="${r}" ${r === "tiktok" ? "" : "checked"}> ${T("red_" + r)}</label>`).join(" ")}
        <p class="nota-campo">${T("tiktok_manual")}</p></fieldset>
      <label class="mt-campo"><span>${T("tipo")}</span><select id="cola-tipo"><option value="reel">${T("tipo_reel")}</option>
        <option value="short">${T("tipo_short")}</option><option value="video">${T("tipo_video")}</option></select></label>
      <label class="mt-campo"><span>${T("audio_ig")}</span><input type="text" id="cola-audio" maxlength="100" placeholder="${esc(T("audio_ig_ej"))}">
        <small class="nota-campo">${T("audio_ig_ayuda")}</small></label>
      <label class="mt-campo"><span>${T("cuando")}</span><input type="datetime-local" id="cola-cuando" value="${fechaSugerida()}"></label>
      <p class="nota-campo">${T("hora_madrid")}</p>
      <p class="estado-linea" id="cola-estado" role="status"></p>
      <div class="modal-acciones"><button type="button" class="mini-btn" data-cancelar>${T("cancelar")}</button>
        <button type="button" class="btn-primary" data-enviar>${T("enviar")}</button></div></div>` });
    const q = (s) => modal.panel.querySelector(s);
    q("[data-cancelar]").addEventListener("click", () => modal.cerrar("cancelar"));
    pedir("/api/cola/estado").then((e) => { if (!e.conectada) formularioCredenciales(modal, () => decir(modal, T("guardado"))); }).catch(() => {});
    q("[data-enviar]").addEventListener("click", async (ev) => {
      const elegidas = [...modal.panel.querySelectorAll("[data-red]:checked")].map((c) => c.dataset.red);
      if (!elegidas.length) { decir(modal, T("elige_red"), true); return; }
      if (!q("#cola-cuando").value) { decir(modal, T("falta_fecha"), true); return; }
      ev.target.disabled = true;
      decir(modal, T("enviando"));
      try {
        const d = await pedir("/api/cola/enviar", "POST", { url, redes: elegidas, tipo: q("#cola-tipo").value, titulo: q("#cola-titulo").value,
          caption: q("#cola-caption").value, fecha_hora: q("#cola-cuando").value, audio_ig: q("#cola-audio").value });
        decir(modal, T(d.reutilizado ? "enviado_reutilizado" : "enviado"));
        q("[data-enviar]").classList.add("hidden");
        q("[data-cancelar]").textContent = T("cerrar");
      } catch (err) { ev.target.disabled = false; decir(modal, err.message, true); }
    });
    return modal;
  }

  window.ColaDrive = { abrir, etiqueta: () => T("boton") };
})();
