/*
 * Ajustes → API (1.31.0): activar la API pública local (/api/v1), crear y revocar tokens, tope de gasto y acceso remoto.
 * El servidor de la API es aparte (otro puerto, solo 127.0.0.1 salvo que se active el acceso remoto). Ver docs/API_DISEÑO.md.
 * El token completo (fui_…) se muestra UNA vez, al crearlo, con la etiqueta de Authorization: Bearer.
 * El secreto del webhook (whsec_…) no sale en ese aviso: solo al generarlo o regenerarlo, con su propio rótulo.
 * Después solo se ve el nombre y el último uso.
 */
(() => {
  "use strict";
  const esc = (s) => escapeHtml(String(s ?? ""));

  async function pedir(url, metodo = "GET", cuerpo = null) {
    const r = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) throw new Error((d && typeof d.detail === "string" && d.detail) || `${r.status}`);
    return d;
  }

  const fecha = (iso) => (iso ? new Date(iso).toLocaleString(I18N.locale, { dateStyle: "medium", timeStyle: "short" }) : null);
  const usd = (n) => `$${Number(n || 0).toFixed(2)}`;

  async function cargar() {
    const cont = document.getElementById("ajustes-api");
    if (!cont) return;
    let e;
    try { e = await pedir("/api/ajustes/api"); } catch (err) { cont.innerHTML = ""; return; }
    let nuevo = null;   // {token, webhook, origen: "token"|"webhook"} recién creado; cada valor se ve una sola vez
    let asistente = 0;  // 0 = cerrado; 1..3 = paso del asistente «Conectar n8n en 3 pasos»
    let avanzadoAbierto = false;

    const estado = (t, error = false) => {
      const el = document.getElementById("api-estado");
      if (el) { el.textContent = t || ""; el.classList.toggle("json-error", !!error); }
    };

    const pintar = () => {
      const filas = e.tokens.map((t) => `<tr>
          <td><strong>${esc(t.nombre)}</strong><br><code class="api-id">fui_${esc(t.id)}_…</code></td>
          <td>${esc(t.alcance === "gasto" ? I18N.t("ajustes.api.alcance_gasto") : I18N.t("ajustes.api.alcance_lectura"))}</td>
          <td>${t.alcance === "gasto" ? `${usd(t.gastado_hoy)} / ${usd(t.tope_diario)}` : "—"}</td>
          <td>${esc(fecha(t.ultimo_uso) || I18N.t("ajustes.api.nunca"))}</td>
          <td>${esc(fecha(t.creado))}${t.caduca ? `<br><small>${I18N.t("ajustes.api.caduca")} ${esc(fecha(t.caduca))}</small>` : ""}</td>
          <td><button type="button" class="mini-btn btn-peligro" data-api-revocar="${esc(t.id)}">${I18N.t("ajustes.api.revocar")}</button></td></tr>`).join("");
      const copiable = (id, valor, etiqueta) => `<div class="fila-botones"><input type="text" readonly id="${id}" value="${esc(valor)}" aria-label="${esc(etiqueta)}">
          <button type="button" class="mini-btn btn-primary" data-api-copiar="${id}">${I18N.t("ajustes.api.copiar")}</button></div>`;
      const avisoToken = (token, conOcultar = true) => `<div class="api-nuevo" data-api-aviso="token" role="alert">
          <p><strong>${I18N.t("ajustes.api.token_nuevo_titulo")}</strong> ${I18N.t("ajustes.api.token_nuevo_nota")}</p>
          <p class="nota-campo">${I18N.t("ajustes.api.token_bearer")}</p>
          ${copiable("api-token-nuevo", token, I18N.t("ajustes.api.token_bearer"))}
          ${conOcultar ? `<button type="button" class="mini-btn" data-api-ocultar="token">${I18N.t("ajustes.api.ya_lo_copie")}</button>` : ""}</div>`;
      const avisoWebhook = (secreto) => `<div class="api-nuevo" data-api-aviso="webhook" role="alert">
          <p><strong>${I18N.t("ajustes.api.webhook_nuevo_titulo")}</strong> ${I18N.t("ajustes.api.webhook_nuevo_nota")}</p>
          <p class="nota-campo">${I18N.t("ajustes.api.webhook_secret")}</p>
          ${copiable("api-webhook-nuevo", secreto, I18N.t("ajustes.api.webhook_secret"))}
          <button type="button" class="mini-btn" data-api-ocultar="webhook">${I18N.t("ajustes.api.ya_lo_copie")}</button></div>`;
      const urlEjemplo = "/static/ejemplos/n8n_videos_virales.json";
      const guia = `https://filmmakingui.com/${I18N.idioma === "en" ? "en/help/connect-n8n" : "ayuda/conectar-n8n"}`;
      const wiz = () => {
        const cortos = [I18N.t("ajustes.api.wiz_p1_corto"), I18N.t("ajustes.api.wiz_p2_corto"), I18N.t("ajustes.api.wiz_p3_corto")];
        const pasos = cortos.map((texto, k) => `<li class="${asistente === k + 1 ? "actual" : (asistente > k + 1 ? "hecho" : "")}"><span>${k + 1}</span> ${texto}</li>`).join("");
        let cuerpo = "";
        if (asistente === 1) {
          cuerpo = `<h4>${I18N.t("ajustes.api.wiz_p1_titulo")}</h4><p>${I18N.t("ajustes.api.wiz_p1_texto")}</p>
            ${nuevo && nuevo.token ? avisoToken(nuevo.token, false)
              : `<button type="button" class="btn-primary api-gran" id="api-wiz-crear">${I18N.t("ajustes.api.wiz_crear")}</button>`}`;
        } else if (asistente === 2) {
          cuerpo = `<h4>${I18N.t("ajustes.api.wiz_p2_titulo")}</h4><p>${I18N.t("ajustes.api.wiz_p2_texto")}</p>
            <a class="btn-primary api-gran" id="api-wiz-descargar" href="${urlEjemplo}" download="n8n_videos_virales.json">${I18N.t("ajustes.api.wiz_descargar")}</a>`;
        } else {
          cuerpo = `<h4>${I18N.t("ajustes.api.wiz_p3_titulo")}</h4>
            <ol class="api-wiz-frases"><li>${I18N.t("ajustes.api.wiz_f1")}</li><li>${I18N.t("ajustes.api.wiz_f2")}</li><li>${I18N.t("ajustes.api.wiz_f3")}</li><li>${I18N.t("ajustes.api.wiz_f4")}</li></ol>
            <div class="api-wiz-capturas"><figure><img src="/static/api_ayuda/n8n-importar.png" alt="${esc(I18N.t("ajustes.api.wiz_img1"))}" loading="lazy"><figcaption>${I18N.t("ajustes.api.wiz_img1")}</figcaption></figure>
              <figure><img src="/static/api_ayuda/n8n-configuracion.png" alt="${esc(I18N.t("ajustes.api.wiz_img2"))}" loading="lazy"><figcaption>${I18N.t("ajustes.api.wiz_img2")}</figcaption></figure></div>
            <p class="nota-campo">${I18N.t("ajustes.api.wiz_coste")} <a href="${guia}" target="_blank" rel="noopener">${I18N.t("ajustes.api.guia_n8n")}</a></p>`;
        }
        const puedeSeguir = asistente === 1 ? !!(nuevo && nuevo.token) : true;
        return `<section class="api-asistente" aria-label="${esc(I18N.t("ajustes.api.conectar_n8n"))}">
          <ol class="api-wiz-pasos">${pasos}</ol>${cuerpo}
          <div class="fila-botones api-wiz-nav">
            ${asistente > 1 ? `<button type="button" class="mini-btn" id="api-wiz-atras">${I18N.t("ajustes.api.wiz_atras")}</button>` : ""}
            ${asistente < 3 ? `<button type="button" class="mini-btn btn-primary" id="api-wiz-sig" ${puedeSeguir ? "" : "disabled"}>${I18N.t("ajustes.api.wiz_siguiente")}</button>`
              : `<button type="button" class="mini-btn btn-primary" id="api-wiz-fin">${I18N.t("ajustes.api.wiz_fin")}</button>`}
            ${asistente < 3 ? `<button type="button" class="mini-btn" id="api-wiz-cerrar">${I18N.t("ajustes.api.wiz_cerrar")}</button>` : ""}
          </div></section>`;
      };
      cont.innerHTML = `
        <div class="panel-crear ajustes-api">
          <div class="api-cabecera">
            <div><strong>${I18N.t("ajustes.api.titulo")}</strong><p class="nota-campo">${I18N.t("ajustes.api.nota")}</p></div>
            <button type="button" class="btn-primary api-gran" id="api-abrir-asistente" ${asistente ? "hidden" : ""}>${I18N.t("ajustes.api.conectar_n8n")}</button>
          </div>
          ${asistente ? wiz() : ""}
          <label class="check-linea"><input type="checkbox" id="api-activo" ${e.activo ? "checked" : ""}>
            <strong>${I18N.t("ajustes.api.activar")}</strong></label>
          ${e.activo && !asistente && nuevo && nuevo.origen !== "webhook" && nuevo.token ? avisoToken(nuevo.token) : ""}
          ${e.activo && !asistente && nuevo && nuevo.origen === "webhook" && nuevo.webhook ? avisoWebhook(nuevo.webhook) : ""}
          ${e.activo ? `<h4>${I18N.t("ajustes.api.tokens")}</h4>
            ${e.tokens.length ? `<div class="api-tabla-caja"><table class="api-tabla"><thead><tr>
                <th>${I18N.t("ajustes.api.col_nombre")}</th><th>${I18N.t("ajustes.api.col_alcance")}</th><th>${I18N.t("ajustes.api.col_hoy")}</th>
                <th>${I18N.t("ajustes.api.col_ultimo_uso")}</th><th>${I18N.t("ajustes.api.col_creado")}</th><th></th></tr></thead><tbody>${filas}</tbody></table></div>`
              : `<p class="nota-campo">${I18N.t("ajustes.api.sin_tokens")}</p>`}` : ""}
          <details class="api-avanzado" id="api-avanzado" ${avanzadoAbierto ? "open" : ""}><summary>${I18N.t("ajustes.api.avanzado")}</summary>
            ${e.activo ? `
            <p class="nota-campo">${I18N.t("ajustes.api.direccion")} <code>${esc(e.url)}</code> ·
              <a href="${esc(e.docs_url)}" target="_blank" rel="noopener">${I18N.t("ajustes.api.documentacion")}</a> ·
              <a href="${guia}" target="_blank" rel="noopener">${I18N.t("ajustes.api.guia_n8n")}</a></p>
            <div class="fila-botones">
              <label class="mt-campo"><span>${I18N.t("ajustes.api.puerto")}</span><input type="number" id="api-puerto" min="1024" max="65535" value="${Number(e.puerto)}"></label>
            </div>
            <label class="check-linea"><input type="checkbox" id="api-gasto" ${e.permitir_gasto ? "checked" : ""}>
              <strong>${I18N.t("ajustes.api.gasto")}</strong></label>
            <p class="nota-campo">${I18N.t("ajustes.api.gasto_nota")}</p>
            ${e.permitir_gasto ? `<label class="mt-campo"><span>${I18N.t("ajustes.api.tope_global")}</span>
              <input type="number" id="api-tope-global" min="0.01" step="0.5" value="${e.tope_global ?? ""}" placeholder="—"></label>
              <p class="nota-campo">${I18N.t("ajustes.api.gasto_hoy", { total: usd(e.gasto_total_hoy) })}</p>` : ""}
            <label class="mt-campo"><span>${I18N.t("ajustes.api.dominio_tunel")}</span>
              <input type="text" id="api-hosts" value="${esc((e.hosts || []).join(", "))}" placeholder="api.midominio.com"></label>
            <p class="nota-campo">${I18N.t("ajustes.api.dominio_tunel_nota")}</p>
            <label class="check-linea"><input type="checkbox" id="api-remoto" ${e.remoto ? "checked" : ""}>
              <strong>${I18N.t("ajustes.api.remoto")}</strong></label>
            <p class="${e.remoto ? "aviso-campo" : "nota-campo"}">${I18N.t("ajustes.api.remoto_aviso")}</p>
            <h4>${I18N.t("ajustes.api.nuevo_token")}</h4>
            <div class="mt-ia-fila">
              <label class="mt-campo"><span>${I18N.t("ajustes.api.nombre")}</span><input type="text" id="api-nuevo-nombre" maxlength="60" placeholder="n8n"></label>
              <label class="mt-campo"><span>${I18N.t("ajustes.api.alcance")}</span><select id="api-nuevo-alcance">
                <option value="lectura">${I18N.t("ajustes.api.alcance_lectura")}</option>
                <option value="gasto">${I18N.t("ajustes.api.alcance_gasto")}</option></select></label>
              <label class="mt-campo"><span>${I18N.t("ajustes.api.tope_diario")}</span><input type="number" id="api-nuevo-tope" min="0" step="0.5" value="2"></label>
              <label class="mt-campo"><span>${I18N.t("ajustes.api.caduca_dias")}</span><input type="number" id="api-nuevo-caduca" min="1" step="1" placeholder="—"></label>
              <label class="mt-campo"><span>${I18N.t("ajustes.api.ips")}</span><input type="text" id="api-nuevo-ips" placeholder="10.0.0.0/8, 203.0.113.5"></label>
            </div>
            <div class="fila-botones"><button type="button" class="mini-btn btn-primary" id="api-crear">${I18N.t("ajustes.api.crear")}</button></div>
            ${e.tokens.length ? `<h4>${I18N.t("ajustes.api.rotar_webhook")}</h4><div class="fila-botones">${e.tokens.map((t) => `<button type="button" class="mini-btn" data-api-webhook="${esc(t.id)}">${esc(t.nombre)}</button>`).join(" ")}</div>` : ""}`
            : `<p class="nota-campo">${I18N.t("ajustes.api.avanzado_inactiva")}</p>`}
          </details>
          <p class="estado-linea" id="api-estado" role="status"></p>
        </div>`;
      enlazar();
    };

    const aplicar = async (cuerpo, texto) => {
      try { e = await pedir("/api/ajustes/api", "POST", cuerpo); pintar(); if (texto) estado(texto); }
      catch (err) { pintar(); estado(err.message, true); }
    };

    const enlazar = () => {
      document.getElementById("api-avanzado")?.addEventListener("toggle", (ev) => { avanzadoAbierto = ev.target.open; });
      document.getElementById("api-abrir-asistente")?.addEventListener("click", () => { asistente = 1; pintar(); });
      document.getElementById("api-wiz-cerrar")?.addEventListener("click", () => { asistente = 0; nuevo = null; pintar(); });
      document.getElementById("api-wiz-fin")?.addEventListener("click", () => { asistente = 0; nuevo = null; pintar(); });
      document.getElementById("api-wiz-sig")?.addEventListener("click", () => { asistente += 1; pintar(); });
      document.getElementById("api-wiz-atras")?.addEventListener("click", () => { asistente -= 1; pintar(); });
      document.getElementById("api-wiz-crear")?.addEventListener("click", async (ev) => {
        // Paso 1: activa la API, permite gasto (con aviso) y crea un token con valores seguros: gasto, $2/día, caduca en 30 días.
        if (!e.permitir_gasto && !(await confirmarAccion(I18N.t("ajustes.api.gasto_confirmar")))) return;
        ev.target.disabled = true;
        try {
          e = await pedir("/api/ajustes/api", "POST", { activo: true, permitir_gasto: true });
          const usados = new Set(e.tokens.map((t) => t.nombre));
          let nombre = "n8n", n = 2;
          while (usados.has(nombre)) nombre = `n8n ${n++}`;
          const r = await pedir("/api/ajustes/api/tokens", "POST", { nombre, alcance: "gasto", tope_diario: 2, caduca_dias: 30, ips: [] });
          nuevo = { token: r.token_nuevo || "", webhook: r.webhook_secret_nuevo || "", origen: "token" };
          e = r;
          pintar();
        } catch (err) { ev.target.disabled = false; estado(err.message, true); }
      });
      document.getElementById("api-activo")?.addEventListener("change", (ev) => aplicar({ activo: ev.target.checked }));
      document.getElementById("api-puerto")?.addEventListener("change", (ev) => aplicar({ activo: true, puerto: Number(ev.target.value) }, I18N.t("ajustes.api.guardado")));
      document.getElementById("api-gasto")?.addEventListener("change", async (ev) => {
        if (ev.target.checked && !(await confirmarAccion(I18N.t("ajustes.api.gasto_confirmar")))) { ev.target.checked = false; return; }
        aplicar({ permitir_gasto: ev.target.checked });
      });
      document.getElementById("api-tope-global")?.addEventListener("change", (ev) => {
        const v = ev.target.value.trim();
        aplicar(v ? { tope_global: Number(v) } : { quitar_tope_global: true }, I18N.t("ajustes.api.guardado"));
      });
      document.getElementById("api-hosts")?.addEventListener("change", (ev) => {
        aplicar({ activo: true, hosts: ev.target.value.split(/[\s,;]+/).filter(Boolean) }, I18N.t("ajustes.api.guardado"));
      });
      document.getElementById("api-remoto")?.addEventListener("change", async (ev) => {
        if (ev.target.checked && !(await confirmarAccion(I18N.t("ajustes.api.remoto_confirmar")))) { ev.target.checked = false; return; }
        aplicar({ remoto: ev.target.checked });
      });
      document.getElementById("api-crear")?.addEventListener("click", async () => {
        const nombre = document.getElementById("api-nuevo-nombre").value.trim();
        if (!nombre) return estado(I18N.t("ajustes.api.pon_nombre"), true);
        const alcance = document.getElementById("api-nuevo-alcance").value;
        if (alcance === "gasto" && !e.permitir_gasto) estado(I18N.t("ajustes.api.recuerda_gasto"));
        const cuerpo = { nombre, alcance, tope_diario: Number(document.getElementById("api-nuevo-tope").value || 0),
          caduca_dias: Number(document.getElementById("api-nuevo-caduca").value) || null,
          ips: document.getElementById("api-nuevo-ips").value.split(/[\s,;]+/).filter(Boolean) };
        try {
          const r = await pedir("/api/ajustes/api/tokens", "POST", cuerpo);
          nuevo = { token: r.token_nuevo || "", webhook: r.webhook_secret_nuevo || "", origen: "token" };
          e = r;
          pintar();
        } catch (err) { estado(err.message, true); }
      });
      cont.querySelectorAll("[data-api-ocultar]").forEach((b) => b.addEventListener("click", () => {
        if (!nuevo) return;
        if (b.dataset.apiOcultar === "webhook") nuevo.webhook = "";
        else nuevo.token = "";
        if (!nuevo.token && !nuevo.webhook) nuevo = null;
        pintar();
      }));
      cont.querySelectorAll("[data-api-copiar]").forEach((b) => b.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(document.getElementById(b.dataset.apiCopiar).value); estado(I18N.t("ajustes.api.copiado")); }
        catch (err) { estado(err.message, true); }
      }));
      cont.querySelectorAll("[data-api-revocar]").forEach((b) => b.addEventListener("click", async () => {
        if (!(await confirmarAccion(I18N.t("ajustes.api.revocar_confirmar")))) return;
        try { e = await pedir(`/api/ajustes/api/tokens/${encodeURIComponent(b.dataset.apiRevocar)}`, "DELETE"); pintar(); estado(I18N.t("ajustes.api.revocado")); }
        catch (err) { estado(err.message, true); }
      }));
      cont.querySelectorAll("[data-api-webhook]").forEach((b) => b.addEventListener("click", async () => {
        if (!(await confirmarAccion(I18N.t("ajustes.api.rotar_confirmar")))) return;
        try {
          const r = await pedir(`/api/ajustes/api/tokens/${encodeURIComponent(b.dataset.apiWebhook)}/webhook`, "POST");
          nuevo = { token: "", webhook: r.webhook_secret_nuevo || "", origen: "webhook" };
          e = r;
          pintar();
        } catch (err) { estado(err.message, true); }
      }));
    };

    pintar();
  }

  window.AjustesApi = { cargar };
})();
