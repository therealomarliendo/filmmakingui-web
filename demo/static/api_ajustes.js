/*
 * Ajustes → API (1.31.0; rehecho en 1.33.9). La tarjeta solo enseña el título, qué es, «Activar la API», «+ Crear token» y la tabla; el resto (conectar
 * n8n y las opciones avanzadas) son enlaces que abren la ventana modal de la app (static/modal.js).
 * El token completo (fui_…) existe SOLO dentro de la ventana en la que se crea: oculto, con «Mostrar» y «Copiar», y la ventana no se cierra hasta
 * pulsar «Ya lo he copiado». Se escribe como propiedad del campo (nunca en el HTML) y al cerrar se borra. En la tabla solo queda el prefijo.
 * El secreto del webhook (whsec_…) sigue la misma regla y solo sale al generarlo desde las opciones avanzadas.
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
  const caducado = (tk) => !!tk.caduca && new Date(tk.caduca).getTime() < Date.now();
  const guia = () => `https://filmmakingui.com/${I18N.idioma === "en" ? "en/help/connect-n8n" : "ayuda/conectar-n8n"}`;

  async function cargar() {
    const cont = document.getElementById("ajustes-api");
    if (!cont) return;
    let e;
    try { e = await pedir("/api/ajustes/api"); } catch (err) { cont.innerHTML = ""; return; }

    const estado = (texto, error = false, id = "api-estado") => {
      const el = document.getElementById(id);
      if (el) { el.textContent = texto || ""; el.classList.toggle("json-error", !!error); }
    };

    // ── La tarjeta ──
    const tabla = () => {
      if (!e.tokens.length) {
        return `<div class="api-vacio"><p class="nota-campo">${I18N.t("ajustes.api.vacio")}</p><button type="button" class="mini-btn btn-primary" data-api-nuevo>${I18N.t("ajustes.api.vacio_boton")}</button></div>`;
      }
      const filas = e.tokens.map((tk) => `<tr class="${caducado(tk) ? "api-caducado" : ""}">
          <td><strong>${esc(tk.nombre)}</strong><br><code class="api-id">fui_${esc(tk.id)}_…</code></td>
          <td>${esc(tk.alcance === "gasto" ? I18N.t("ajustes.api.alcance_gasto") : I18N.t("ajustes.api.alcance_lectura"))}${tk.borrar_vacios ? `<br><small>${I18N.t("ajustes.api.puede_borrar")}</small>` : ""}</td>
          <td>${tk.alcance === "gasto" ? `${usd(tk.gastado_hoy)} / ${usd(tk.tope_diario)}` : "—"}</td>
          <td>${esc(fecha(tk.ultimo_uso) || I18N.t("ajustes.api.nunca"))}</td>
          <td>${caducado(tk) ? `<strong>${I18N.t("ajustes.api.caducado")}</strong><br><small>${esc(fecha(tk.caduca))}</small>` : esc(fecha(tk.caduca) || I18N.t("ajustes.api.sin_caducidad"))}</td>
          <td><button type="button" class="mini-btn btn-peligro" data-api-revocar="${esc(tk.id)}">${I18N.t("ajustes.api.revocar")}</button></td></tr>`).join("");
      return `<div class="api-tabla-caja"><table class="api-tabla"><thead><tr><th>${I18N.t("ajustes.api.col_nombre")}</th><th>${I18N.t("ajustes.api.col_alcance")}</th><th>${I18N.t("ajustes.api.col_hoy")}</th>
          <th>${I18N.t("ajustes.api.col_ultimo_uso")}</th><th>${I18N.t("ajustes.api.col_caduca")}</th><th></th></tr></thead><tbody>${filas}</tbody></table></div>`;
    };

    const pintar = () => {
      cont.innerHTML = `
        <div class="panel-crear ajustes-api">
          <div class="api-cabecera"><div><strong>${I18N.t("ajustes.api.titulo")}</strong><p class="nota-campo">${I18N.t("ajustes.api.nota")}</p></div></div>
          <label class="check-linea"><input type="checkbox" id="api-activo" ${e.activo ? "checked" : ""}><strong>${I18N.t("ajustes.api.activar")}</strong></label>
          <div class="fila-botones"><button type="button" class="btn-primary api-gran" id="api-crear-token" data-api-nuevo>${I18N.t("ajustes.api.crear_token")}</button></div>
          ${tabla()}
          <div class="api-enlaces">
            <button type="button" class="api-enlace" id="api-abrir-asistente">${I18N.t("ajustes.api.conectar_n8n")}</button>
            <button type="button" class="api-enlace" id="api-abrir-avanzado">${I18N.t("ajustes.api.avanzado")}</button>
          </div>
          <p class="estado-linea" id="api-estado" role="status"></p>
        </div>`;
      document.getElementById("api-activo")?.addEventListener("change", (ev) => aplicar({ activo: ev.target.checked }));
      cont.querySelectorAll("[data-api-nuevo]").forEach((b) => b.addEventListener("click", modalCrear));
      cont.querySelectorAll("[data-api-revocar]").forEach((b) => b.addEventListener("click", () => modalRevocar(b.dataset.apiRevocar)));
      document.getElementById("api-abrir-asistente")?.addEventListener("click", modalAsistente);
      document.getElementById("api-abrir-avanzado")?.addEventListener("click", modalAvanzado);
    };

    const aplicar = async (cuerpo, texto, id) => {
      try { e = await pedir("/api/ajustes/api", "POST", cuerpo); pintar(); if (texto) estado(texto, false, id); return true; }
      catch (err) { pintar(); estado(err.message, true, id); return false; }
    };

    // ── Un secreto recién creado: se ve una vez, dentro de la ventana ──
    function mostrarSecreto(modal, caja, { valor, id, titulo, ejemplo, alAceptar }) {
      modal.titular(titulo);
      modal.obligar(true);
      caja.innerHTML = `<p class="aviso-campo" role="alert"><strong>${I18N.t("ajustes.api.token_aviso")}</strong></p>
        <div class="fila-botones api-secreto"><input type="password" readonly id="${id}" autocomplete="off" aria-label="${esc(titulo)}">
          <button type="button" class="mini-btn" data-ver>${I18N.t("ajustes.api.mostrar")}</button>
          <button type="button" class="mini-btn btn-primary" data-api-copiar="${id}">${I18N.t("ajustes.api.copiar")}</button></div>
        ${ejemplo ? `<p class="nota-campo">${I18N.t("ajustes.api.ejemplo")}</p><p><code>Authorization: Bearer …</code></p>` : `<p class="nota-campo">${I18N.t("ajustes.api.webhook_secret")}</p>`}
        <p class="estado-linea" data-estado role="status"></p>
        <div class="modal-acciones"><button type="button" class="btn-primary" data-listo>${I18N.t("ajustes.api.ya_lo_copie")}</button></div>`;
      const campo = caja.querySelector("input");
      campo.value = valor;                                      // propiedad: no queda en el HTML de la página
      const ver = caja.querySelector("[data-ver]");
      ver.addEventListener("click", () => {
        const oculto = campo.type === "password";
        campo.type = oculto ? "text" : "password";
        ver.textContent = oculto ? I18N.t("ajustes.api.ocultar") : I18N.t("ajustes.api.mostrar");
      });
      caja.querySelector("[data-api-copiar]").addEventListener("click", async () => {
        const dice = caja.querySelector("[data-estado]");
        try { await navigator.clipboard.writeText(campo.value); dice.textContent = I18N.t("ajustes.api.copiado"); }
        catch (err) { campo.type = "text"; campo.select(); dice.textContent = I18N.t("ajustes.api.copia_a_mano"); }
      });
      caja.querySelector("[data-listo]").addEventListener("click", () => { campo.value = ""; caja.innerHTML = ""; modal.obligar(false); alAceptar(); });
      campo.focus({ preventScroll: true });
    }

    // ── «+ Crear token» ──
    function modalCrear() {
      const manana = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      const modal = Modal.crear({ titulo: I18N.t("ajustes.api.modal_titulo"), id: "api-modal-crear", estrecho: true, html: `<div class="api-modal">
        <label class="mt-campo"><span>${I18N.t("ajustes.api.nombre")}</span><input type="text" id="api-nuevo-nombre" maxlength="60" placeholder="n8n"></label>
        <label class="check-linea"><input type="checkbox" id="api-nuevo-gasta"><strong>${I18N.t("ajustes.api.puede_gastar")}</strong></label>
        <p class="nota-campo hidden" id="api-nuevo-recuerda">${I18N.t("ajustes.api.recuerda_gasto")}</p>
        <label class="mt-campo"><span>${I18N.t("ajustes.api.tope_diario")}</span><input type="number" id="api-nuevo-tope" min="0" step="0.5" value="2" disabled></label>
        <label class="mt-campo"><span>${I18N.t("ajustes.api.caducidad")}</span><select id="api-nuevo-caduca">
          <option value="">${I18N.t("ajustes.api.cad_nunca")}</option><option value="7">${I18N.t("ajustes.api.cad_7")}</option><option value="30">${I18N.t("ajustes.api.cad_30")}</option><option value="fecha">${I18N.t("ajustes.api.cad_fecha")}</option></select></label>
        <label class="mt-campo hidden" id="api-nuevo-fecha-caja"><span>${I18N.t("ajustes.api.cad_fecha_etq")}</span><input type="date" id="api-nuevo-fecha" min="${manana}"></label>
        <label class="check-linea"><input type="checkbox" id="api-nuevo-borrar"><strong>${I18N.t("ajustes.api.borrar_vacios")}</strong></label>
        <p class="nota-campo">${I18N.t("ajustes.api.borrar_vacios_nota")}</p>
        <details><summary>${I18N.t("ajustes.api.ips")}</summary><input type="text" id="api-nuevo-ips" placeholder="10.0.0.0/8, 203.0.113.5"></details>
        <p class="estado-linea" id="api-modal-estado" role="status"></p>
        <div class="modal-acciones"><button type="button" class="mini-btn" data-cancelar>${I18N.t("ajustes.api.cancelar")}</button>
          <button type="button" class="btn-primary" id="api-crear">${I18N.t("ajustes.api.crear_boton")}</button></div></div>` });
      const caja = modal.panel.querySelector(".api-modal");
      const $ = (id) => caja.querySelector(`#${id}`);
      $("api-nuevo-gasta").addEventListener("change", (ev) => {
        $("api-nuevo-tope").disabled = !ev.target.checked;
        $("api-nuevo-recuerda").classList.toggle("hidden", !ev.target.checked || e.permitir_gasto);
      });
      $("api-nuevo-caduca").addEventListener("change", (ev) => $("api-nuevo-fecha-caja").classList.toggle("hidden", ev.target.value !== "fecha"));
      caja.querySelector("[data-cancelar]").addEventListener("click", () => modal.cerrar("cancelar"));
      $("api-crear").addEventListener("click", async (ev) => {
        const nombre = $("api-nuevo-nombre").value.trim();
        if (!nombre) return estado(I18N.t("ajustes.api.pon_nombre"), true, "api-modal-estado");
        const caduca = $("api-nuevo-caduca").value;
        if (caduca === "fecha" && !($("api-nuevo-fecha").value >= manana)) return estado(I18N.t("ajustes.api.pon_fecha"), true, "api-modal-estado");
        const cuerpo = { nombre, alcance: $("api-nuevo-gasta").checked ? "gasto" : "lectura", tope_diario: Number($("api-nuevo-tope").value || 0),
          caduca_dias: caduca && caduca !== "fecha" ? Number(caduca) : null, caduca_fecha: caduca === "fecha" ? $("api-nuevo-fecha").value : null,
          borrar_vacios: $("api-nuevo-borrar").checked, ips: $("api-nuevo-ips").value.split(/[\s,;]+/).filter(Boolean) };
        ev.target.disabled = true;
        try {
          const r = await pedir("/api/ajustes/api/tokens", "POST", cuerpo);
          const { token_nuevo: token, webhook_secret_nuevo: _w, token_meta: _m, ...resto } = r;
          e = resto;
          pintar();
          mostrarSecreto(modal, caja, { valor: token || "", id: "api-token-nuevo", titulo: I18N.t("ajustes.api.token_titulo"), ejemplo: true, alAceptar: () => modal.cerrar("listo") });
        } catch (err) { ev.target.disabled = false; estado(err.message, true, "api-modal-estado"); }
      });
      $("api-nuevo-nombre").focus({ preventScroll: true });
    }

    function modalRevocar(id) {
      const tk = e.tokens.find((x) => x.id === id);
      const modal = Modal.crear({ titulo: I18N.t("ajustes.api.revocar_titulo", { nombre: tk?.nombre || id }), id: "api-modal-revocar", estrecho: true, html: `<div class="api-modal">
        <p>${I18N.t("ajustes.api.revocar_confirmar")}</p><p class="estado-linea" id="api-modal-estado" role="status"></p>
        <div class="modal-acciones"><button type="button" class="mini-btn" data-cancelar>${I18N.t("ajustes.api.cancelar")}</button>
          <button type="button" class="mini-btn btn-peligro" data-confirmar>${I18N.t("ajustes.api.revocar")}</button></div></div>` });
      modal.panel.querySelector("[data-cancelar]").addEventListener("click", () => modal.cerrar("cancelar"));
      modal.panel.querySelector("[data-confirmar]").addEventListener("click", async (ev) => {
        ev.target.disabled = true;
        try { e = await pedir(`/api/ajustes/api/tokens/${encodeURIComponent(id)}`, "DELETE"); modal.cerrar("listo"); pintar(); estado(I18N.t("ajustes.api.revocado")); }
        catch (err) { ev.target.disabled = false; estado(err.message, true, "api-modal-estado"); }
      });
    }

    // ── «Conectar n8n en 3 pasos» ──
    function modalAsistente() {
      const modal = Modal.crear({ titulo: I18N.t("ajustes.api.conectar_n8n"), id: "api-modal-n8n", html: `<div class="api-modal"></div>` });
      const caja = modal.panel.querySelector(".api-modal");
      let paso = 1, creado = false;
      const dibujar = () => {
        const cortos = [I18N.t("ajustes.api.wiz_p1_corto"), I18N.t("ajustes.api.wiz_p2_corto"), I18N.t("ajustes.api.wiz_p3_corto")];
        const pasos = cortos.map((texto, k) => `<li class="${paso === k + 1 ? "actual" : (paso > k + 1 ? "hecho" : "")}"><span>${k + 1}</span> ${texto}</li>`).join("");
        let cuerpo;
        if (paso === 1) {
          cuerpo = `<h4>${I18N.t("ajustes.api.wiz_p1_titulo")}</h4><p>${I18N.t("ajustes.api.wiz_p1_texto")}</p>${creado ? `<p class="nota-campo">${I18N.t("ajustes.api.wiz_creado")}</p>`
            : `<button type="button" class="btn-primary api-gran" id="api-wiz-crear">${I18N.t("ajustes.api.wiz_crear")}</button>`}`;
        } else if (paso === 2) {
          cuerpo = `<h4>${I18N.t("ajustes.api.wiz_p2_titulo")}</h4><p>${I18N.t("ajustes.api.wiz_p2_texto")}</p>
            <a class="btn-primary api-gran" id="api-wiz-descargar" href="/static/ejemplos/n8n_videos_virales.json" download="n8n_videos_virales.json">${I18N.t("ajustes.api.wiz_descargar")}</a>`;
        } else {
          cuerpo = `<h4>${I18N.t("ajustes.api.wiz_p3_titulo")}</h4>
            <ol class="api-wiz-frases"><li>${I18N.t("ajustes.api.wiz_f1")}</li><li>${I18N.t("ajustes.api.wiz_f2")}</li><li>${I18N.t("ajustes.api.wiz_f3")}</li><li>${I18N.t("ajustes.api.wiz_f4")}</li></ol>
            <div class="api-wiz-capturas"><figure><img src="/static/api_ayuda/n8n-importar.png" alt="${esc(I18N.t("ajustes.api.wiz_img1"))}" loading="lazy"><figcaption>${I18N.t("ajustes.api.wiz_img1")}</figcaption></figure>
              <figure><img src="/static/api_ayuda/n8n-configuracion.png" alt="${esc(I18N.t("ajustes.api.wiz_img2"))}" loading="lazy"><figcaption>${I18N.t("ajustes.api.wiz_img2")}</figcaption></figure></div>
            <p class="nota-campo">${I18N.t("ajustes.api.wiz_coste")} <a href="${guia()}" target="_blank" rel="noopener">${I18N.t("ajustes.api.guia_n8n")}</a></p>`;
        }
        caja.innerHTML = `<section class="api-asistente"><ol class="api-wiz-pasos">${pasos}</ol>${cuerpo}<p class="estado-linea" id="api-modal-estado" role="status"></p>
          <div class="modal-acciones">${paso > 1 ? `<button type="button" class="mini-btn" id="api-wiz-atras">${I18N.t("ajustes.api.wiz_atras")}</button>` : ""}
            ${paso < 3 ? `<button type="button" class="mini-btn btn-primary" id="api-wiz-sig" ${paso === 1 && !creado ? "disabled" : ""}>${I18N.t("ajustes.api.wiz_siguiente")}</button>`
              : `<button type="button" class="mini-btn btn-primary" id="api-wiz-fin">${I18N.t("ajustes.api.wiz_fin")}</button>`}</div></section>`;
        caja.querySelector("#api-wiz-sig")?.addEventListener("click", () => { paso += 1; dibujar(); });
        caja.querySelector("#api-wiz-atras")?.addEventListener("click", () => { paso -= 1; dibujar(); });
        caja.querySelector("#api-wiz-fin")?.addEventListener("click", () => modal.cerrar("listo"));
        caja.querySelector("#api-wiz-crear")?.addEventListener("click", async (ev) => {
          // Paso 1: activa la API, permite gasto (con aviso) y crea un token con valores seguros: gasto, $2/día, caduca en 30 días.
          if (!e.permitir_gasto && !(await confirmarAccion(I18N.t("ajustes.api.gasto_confirmar")))) return;
          ev.target.disabled = true;
          try {
            e = await pedir("/api/ajustes/api", "POST", { activo: true, permitir_gasto: true });
            const usados = new Set(e.tokens.map((x) => x.nombre));
            let nombre = "n8n", n = 2;
            while (usados.has(nombre)) nombre = `n8n ${n++}`;
            const r = await pedir("/api/ajustes/api/tokens", "POST", { nombre, alcance: "gasto", tope_diario: 2, caduca_dias: 30, ips: [] });
            const { token_nuevo: token, webhook_secret_nuevo: _w, token_meta: _m, ...resto } = r;
            e = resto;
            creado = true;
            pintar();
            mostrarSecreto(modal, caja, { valor: token || "", id: "api-token-nuevo", titulo: I18N.t("ajustes.api.token_titulo"), ejemplo: true,
              alAceptar: () => { paso = 2; modal.titular(I18N.t("ajustes.api.conectar_n8n")); dibujar(); } });
          } catch (err) { ev.target.disabled = false; estado(err.message, true, "api-modal-estado"); }
        });
      };
      dibujar();
    }

    // ── Opciones avanzadas ──
    function modalAvanzado() {
      const modal = Modal.crear({ titulo: I18N.t("ajustes.api.avanzado"), id: "api-modal-avanzado", html: `<div class="api-modal"></div>` });
      const caja = modal.panel.querySelector(".api-modal");
      const dibujar = () => {
        caja.innerHTML = e.activo ? `
          <p class="nota-campo">${I18N.t("ajustes.api.direccion")} <code>${esc(e.url)}</code> · <a href="${esc(e.docs_url)}" target="_blank" rel="noopener">${I18N.t("ajustes.api.documentacion")}</a> ·
            <a href="${guia()}" target="_blank" rel="noopener">${I18N.t("ajustes.api.guia_n8n")}</a></p>
          <label class="mt-campo"><span>${I18N.t("ajustes.api.puerto")}</span><input type="number" id="api-puerto" min="1024" max="65535" value="${Number(e.puerto)}"></label>
          <label class="check-linea"><input type="checkbox" id="api-gasto" ${e.permitir_gasto ? "checked" : ""}><strong>${I18N.t("ajustes.api.gasto")}</strong></label>
          <p class="nota-campo">${I18N.t("ajustes.api.gasto_nota")}</p>
          ${e.permitir_gasto ? `<label class="mt-campo"><span>${I18N.t("ajustes.api.tope_global")}</span><input type="number" id="api-tope-global" min="0.01" step="0.5" value="${e.tope_global ?? ""}" placeholder="—"></label>
            <p class="nota-campo">${I18N.t("ajustes.api.gasto_hoy", { total: usd(e.gasto_total_hoy) })}</p>` : ""}
          <label class="mt-campo"><span>${I18N.t("ajustes.api.dominio_tunel")}</span><input type="text" id="api-hosts" value="${esc((e.hosts || []).join(", "))}" placeholder="api.midominio.com"></label>
          <p class="nota-campo">${I18N.t("ajustes.api.dominio_tunel_nota")}</p>
          <label class="check-linea"><input type="checkbox" id="api-remoto" ${e.remoto ? "checked" : ""}><strong>${I18N.t("ajustes.api.remoto")}</strong></label>
          <p class="${e.remoto ? "aviso-campo" : "nota-campo"}">${I18N.t("ajustes.api.remoto_aviso")}</p>
          ${e.tokens.length ? `<h4>${I18N.t("ajustes.api.rotar_webhook")}</h4><div class="fila-botones">${e.tokens.map((x) => `<button type="button" class="mini-btn" data-api-webhook="${esc(x.id)}">${esc(x.nombre)}</button>`).join(" ")}</div>` : ""}
          <p class="estado-linea" id="api-modal-estado" role="status"></p>` : `<p class="nota-campo">${I18N.t("ajustes.api.avanzado_inactiva")}</p>`;
        const $ = (id) => caja.querySelector(`#${id}`);
        const guardar = async (cuerpo, texto) => { const ok = await aplicar(cuerpo, null); dibujar(); estado(ok ? (texto || "") : document.getElementById("api-estado")?.textContent, !ok, "api-modal-estado"); };
        $("api-puerto")?.addEventListener("change", (ev) => guardar({ activo: true, puerto: Number(ev.target.value) }, I18N.t("ajustes.api.guardado")));
        $("api-gasto")?.addEventListener("change", async (ev) => {
          if (ev.target.checked && !(await confirmarAccion(I18N.t("ajustes.api.gasto_confirmar")))) { ev.target.checked = false; return; }
          guardar({ permitir_gasto: ev.target.checked });
        });
        $("api-tope-global")?.addEventListener("change", (ev) => {
          const v = ev.target.value.trim();
          guardar(v ? { tope_global: Number(v) } : { quitar_tope_global: true }, I18N.t("ajustes.api.guardado"));
        });
        $("api-hosts")?.addEventListener("change", (ev) => guardar({ activo: true, hosts: ev.target.value.split(/[\s,;]+/).filter(Boolean) }, I18N.t("ajustes.api.guardado")));
        $("api-remoto")?.addEventListener("change", async (ev) => {
          if (ev.target.checked && !(await confirmarAccion(I18N.t("ajustes.api.remoto_confirmar")))) { ev.target.checked = false; return; }
          guardar({ remoto: ev.target.checked });
        });
        caja.querySelectorAll("[data-api-webhook]").forEach((b) => b.addEventListener("click", async () => {
          if (!(await confirmarAccion(I18N.t("ajustes.api.rotar_confirmar")))) return;
          try {
            const r = await pedir(`/api/ajustes/api/tokens/${encodeURIComponent(b.dataset.apiWebhook)}/webhook`, "POST");
            const { webhook_secret_nuevo: secreto, ...resto } = r;
            e = resto;
            mostrarSecreto(modal, caja, { valor: secreto || "", id: "api-webhook-nuevo", titulo: I18N.t("ajustes.api.webhook_nuevo_titulo"), ejemplo: false,
              alAceptar: () => { modal.titular(I18N.t("ajustes.api.avanzado")); dibujar(); } });
          } catch (err) { estado(err.message, true, "api-modal-estado"); }
        }));
      };
      dibujar();
    }

    pintar();
  }

  window.AjustesApi = { cargar };
})();
