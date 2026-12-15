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
          <td>${esc(tk.alcance === "gasto" ? I18N.t("ajustes.api.alcance_gasto") : I18N.t("ajustes.api.alcance_lectura"))}${tk.borrar_vacios ? `<br><small>${I18N.t("ajustes.api.puede_borrar")}</small>` : ""}${tk.galeria_gestionar ? `<br><small>${I18N.t("ajustes.api.gestiona_galeria")}</small>` : ""}</td>
          <td>${tk.alcance === "gasto" ? `${usd(tk.gastado_hoy)} / ${usd(tk.tope_diario)}` : "—"}</td>
          <td>${esc(fecha(tk.ultimo_uso) || I18N.t("ajustes.api.nunca"))}</td>
          <td>${caducado(tk) ? `<strong>${I18N.t("ajustes.api.caducado")}</strong><br><small>${esc(fecha(tk.caduca))}</small>` : esc(fecha(tk.caduca) || I18N.t("ajustes.api.sin_caducidad"))}</td>
          <td><div class="api-acciones"><button type="button" class="mini-btn" data-api-editar="${esc(tk.id)}">${I18N.t("ajustes.api.editar")}</button>
            <button type="button" class="mini-btn btn-peligro" data-api-revocar="${esc(tk.id)}">${I18N.t("ajustes.api.revocar")}</button></div></td></tr>`).join("");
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
            <button type="button" class="api-enlace" id="api-abrir-claude">${I18N.t("ajustes.api.claude_boton")}</button>
            <button type="button" class="api-enlace" id="api-abrir-avanzado">${I18N.t("ajustes.api.avanzado")}</button>
          </div>
          <p class="estado-linea" id="api-estado" role="status"></p>
          <div id="api-remoto" class="api-remoto"></div>
        </div>`;
      pintarRemoto();
      document.getElementById("api-activo")?.addEventListener("change", (ev) => aplicar({ activo: ev.target.checked }));
      cont.querySelectorAll("[data-api-nuevo]").forEach((b) => b.addEventListener("click", modalCrear));
      cont.querySelectorAll("[data-api-revocar]").forEach((b) => b.addEventListener("click", () => modalRevocar(b.dataset.apiRevocar)));
      cont.querySelectorAll("[data-api-editar]").forEach((b) => b.addEventListener("click", () => modalEditar(b.dataset.apiEditar)));
      document.getElementById("api-abrir-asistente")?.addEventListener("click", modalAsistente);
      document.getElementById("api-abrir-avanzado")?.addEventListener("click", modalAvanzado);
      document.getElementById("api-abrir-claude")?.addEventListener("click", modalClaude);
    };

    // ── «Acceso remoto» (Tailscale): una vía que no pasa por Cloudflare ──
    async function pintarRemoto(cuerpo = null) {
      let d, fallo = "";
      try { d = await pedir("/api/ajustes/acceso-remoto", cuerpo ? "POST" : "GET", cuerpo); }
      catch (err) {
        if (!cuerpo) return;
        fallo = err.message;
        try { d = await pedir("/api/ajustes/acceso-remoto"); } catch (e2) { return; }
      }
      const caja = document.getElementById("api-remoto");
      if (!caja) return;
      const motivo = fallo || (!d.instalado ? I18N.t("ajustes.api.remoto_sin_instalar") : !d.ip ? I18N.t("ajustes.api.remoto_sin_sesion")
        : d.activo && !d.escuchando ? I18N.t(d.motivo === "puerto_ocupado" ? "ajustes.api.remoto_puerto_ocupado" : "ajustes.api.remoto_abriendo") : "");
      caja.innerHTML = `<h4>${I18N.t("ajustes.api.remoto_titulo")}</h4>
        <p class="nota-campo">${I18N.t("ajustes.api.remoto_nota")}</p>
        <label class="check-linea"><input type="checkbox" id="api-remoto-activo" ${d.activo ? "checked" : ""}><strong>${I18N.t("ajustes.api.remoto_activar")}</strong></label>
        ${d.url ? `<p><code id="api-remoto-url">${esc(d.url)}</code> <button type="button" class="mini-btn" id="api-remoto-copiar">${I18N.t("ajustes.api.copiar")}</button></p>
        ${d.url_api ? `<p class="nota-campo">${I18N.t("ajustes.api.remoto_url_api")} <code>${esc(d.url_api)}</code></p>` : ""}
        <p class="aviso-campo">${I18N.t("ajustes.api.remoto_aviso")}</p>` : ""}
        <p class="estado-linea ${fallo ? "json-error" : ""}" role="status">${esc(motivo)}</p>`;
      caja.querySelector("#api-remoto-activo").addEventListener("change", (ev) => pintarRemoto({ activo: ev.target.checked }));
      caja.querySelector("#api-remoto-copiar")?.addEventListener("click", async (ev) => {
        try { await navigator.clipboard.writeText(d.url); ev.target.textContent = I18N.t("ajustes.api.copiado"); }
        catch (err) { getSelection().selectAllChildren(caja.querySelector("#api-remoto-url")); }
      });
    }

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
        <label class="check-linea"><input type="checkbox" id="api-nuevo-galeria"><strong>${I18N.t("ajustes.api.galeria_gestionar")}</strong></label>
        <p class="nota-campo">${I18N.t("ajustes.api.galeria_gestionar_nota")}</p>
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
          borrar_vacios: $("api-nuevo-borrar").checked, galeria_gestionar: $("api-nuevo-galeria").checked, ips: $("api-nuevo-ips").value.split(/[\s,;]+/).filter(Boolean) };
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

    // ── «Editar»: nombre, gasto, tope y caducidad de un token que ya existe. Su valor ni cambia ni se enseña ──
    function modalEditar(id) {
      const tk = e.tokens.find((x) => x.id === id);
      if (!tk) return;
      const manana = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      const dia = tk.caduca ? tk.caduca.slice(0, 10) : "";                       // se guarda en hora de Madrid: el día es el del texto
      const gasta = tk.alcance === "gasto";
      const modal = Modal.crear({ titulo: I18N.t("ajustes.api.editar_titulo", { nombre: tk.nombre }), id: "api-modal-editar", estrecho: true, html: `<div class="api-modal">
        <p class="nota-campo">${I18N.t("ajustes.api.editar_nota")}</p>
        ${caducado(tk) ? `<p class="aviso-campo">${I18N.t("ajustes.api.editar_caducado")}</p>` : ""}
        <label class="mt-campo"><span>${I18N.t("ajustes.api.nombre")}</span><input type="text" id="api-editar-nombre" maxlength="60"></label>
        <label class="check-linea"><input type="checkbox" id="api-editar-gasta" ${gasta ? "checked" : ""}><strong>${I18N.t("ajustes.api.puede_gastar")}</strong></label>
        <p class="nota-campo${gasta && !e.permitir_gasto ? "" : " hidden"}" id="api-editar-recuerda">${I18N.t("ajustes.api.recuerda_gasto")}</p>
        <label class="mt-campo"><span>${I18N.t("ajustes.api.tope_diario")}</span><input type="number" id="api-editar-tope" min="0" max="10000" step="0.5" ${gasta ? "" : "disabled"}></label>
        <label class="mt-campo"><span>${I18N.t("ajustes.api.caducidad")}</span><select id="api-editar-caduca">
          <option value="">${I18N.t("ajustes.api.cad_nunca")}</option><option value="fecha" ${dia ? "selected" : ""}>${I18N.t("ajustes.api.cad_fecha")}</option></select></label>
        <label class="mt-campo${dia ? "" : " hidden"}" id="api-editar-fecha-caja"><span>${I18N.t("ajustes.api.cad_fecha_etq")}</span><input type="date" id="api-editar-fecha"></label>
        <label class="check-linea"><input type="checkbox" id="api-editar-galeria" ${tk.galeria_gestionar ? "checked" : ""}><strong>${I18N.t("ajustes.api.galeria_gestionar")}</strong></label>
        <p class="nota-campo">${I18N.t("ajustes.api.galeria_gestionar_nota")}</p>
        <p class="estado-linea" id="api-modal-estado" role="status"></p>
        <div class="modal-acciones"><button type="button" class="mini-btn" data-cancelar>${I18N.t("ajustes.api.cancelar")}</button>
          <button type="button" class="btn-primary" id="api-editar-guardar">${I18N.t("ajustes.api.guardar_cambios")}</button></div></div>` });
      const caja = modal.panel.querySelector(".api-modal");
      const $ = (x) => caja.querySelector(`#${x}`);
      $("api-editar-nombre").value = tk.nombre;
      $("api-editar-tope").value = tk.tope_diario;
      $("api-editar-fecha").value = dia;
      $("api-editar-gasta").addEventListener("change", (ev) => {
        $("api-editar-tope").disabled = !ev.target.checked;
        $("api-editar-recuerda").classList.toggle("hidden", !ev.target.checked || e.permitir_gasto);
      });
      $("api-editar-caduca").addEventListener("change", (ev) => $("api-editar-fecha-caja").classList.toggle("hidden", ev.target.value !== "fecha"));
      caja.addEventListener("input", () => estado("", false, "api-modal-estado"));     // el aviso se va al corregir
      caja.querySelector("[data-cancelar]").addEventListener("click", () => modal.cerrar("cancelar"));
      $("api-editar-guardar").addEventListener("click", async (ev) => {
        const nombre = $("api-editar-nombre").value.trim();
        if (!nombre) return estado(I18N.t("ajustes.api.pon_nombre"), true, "api-modal-estado");
        const cuerpo = {};                                                       // solo lo que cambia
        if (nombre !== tk.nombre) cuerpo.nombre = nombre;
        const puede = $("api-editar-gasta").checked;
        if (puede !== gasta) cuerpo.alcance = puede ? "gasto" : "lectura";
        if ($("api-editar-galeria").checked !== !!tk.galeria_gestionar) cuerpo.galeria_gestionar = $("api-editar-galeria").checked;
        if (puede) {
          const texto = $("api-editar-tope").value.trim(), tope = Number(texto);
          if (!texto || !(tope >= 0 && tope <= 10000)) return estado(I18N.t("ajustes.api.pon_tope"), true, "api-modal-estado");
          if (tope !== Number(tk.tope_diario)) cuerpo.tope_diario = tope;
        }
        if ($("api-editar-caduca").value === "fecha") {
          const nueva = $("api-editar-fecha").value;
          if (nueva !== dia) {
            if (!(nueva >= manana)) return estado(I18N.t("ajustes.api.pon_fecha"), true, "api-modal-estado");
            cuerpo.caduca_fecha = nueva;
          }
        } else if (tk.caduca) cuerpo.sin_caducidad = true;
        ev.target.disabled = true;
        try {
          e = await pedir(`/api/ajustes/api/tokens/${encodeURIComponent(id)}`, "PATCH", cuerpo);
          modal.cerrar("listo"); pintar(); estado(I18N.t("ajustes.api.guardado"));
        } catch (err) { ev.target.disabled = false; estado(err.message, true, "api-modal-estado"); }
      });
      $("api-editar-nombre").focus({ preventScroll: true });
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

    // ── Conector de Claude (1.35.1) ──
    async function modalClaude() {
      const modal = Modal.crear({ titulo: I18N.t("ajustes.api.claude_titulo"), id: "api-modal-claude", html: `<div class="api-modal"></div>` });
      const caja = modal.panel.querySelector(".api-modal");
      const usd = (n) => `$${Number(n || 0).toFixed(2)}`;
      let c;
      const llamar = async (url, metodo = "GET", cuerpo) => {
        const r = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || r.status);
        return d;
      };
      const dibujar = () => {
        const tk = c.token_claude;
        caja.innerHTML = `<p>${I18N.t("ajustes.api.claude_intro")}</p>
          <label class="check-linea"><input type="checkbox" id="cl-activo" ${c.activo ? "checked" : ""}><strong>${I18N.t("ajustes.api.claude_activar")}</strong></label>
          <label class="mt-campo"><span>${I18N.t("ajustes.api.claude_url")}</span><div class="fila-botones"><input type="text" id="cl-url" value="${esc(c.url)}" readonly>
            <button type="button" class="mini-btn" id="cl-copiar">${I18N.t("ajustes.api.claude_copiar")}</button></div></label>
          <h4>${I18N.t("ajustes.api.claude_token")}</h4>
          <p class="nota-campo">${tk ? I18N.t("ajustes.api.claude_token_ok", { alcance: esc(tk.alcance), tope: usd(tk.tope_diario), hoy: usd(tk.gastado_hoy) }) : I18N.t("ajustes.api.claude_token_no")}</p>
          ${tk ? "" : `<button type="button" class="mini-btn" id="cl-crear">${I18N.t("ajustes.api.claude_crear_token", { tope: usd(c.tope_sugerido) })}</button>`}
          ${c.gasto_api_permitido ? "" : `<p class="nota-campo">${I18N.t("ajustes.api.claude_gasto_off")}</p>`}
          <p class="nota-campo">${I18N.t("ajustes.api.claude_reglas", { tope: usd(c.tope_comparacion) })}</p>
          <h4>${I18N.t("ajustes.api.claude_conexiones")}</h4>
          ${c.conexiones.length ? c.conexiones.map((x) => `<div class="fila-botones"><span>${esc(x.token)} · ${x.ultimo_uso ? I18N.t("ajustes.api.claude_ultimo_uso", { cuando: esc(x.ultimo_uso.replace("T", " ")) }) : I18N.t("ajustes.api.claude_nunca")}</span>
            <button type="button" class="mini-btn btn-peligro" data-quitar="${esc(x.id)}">${I18N.t("ajustes.api.claude_quitar")}</button></div>`).join("") : `<p class="nota-campo">${I18N.t("ajustes.api.claude_sin_conexiones")}</p>`}
          <div class="fila-botones"><button type="button" class="mini-btn" id="cl-enlaces">${I18N.t("ajustes.api.claude_revocar_enlaces")}</button></div>
          <details><summary>${I18N.t("ajustes.api.claude_guia")}</summary><ol><li>${I18N.t("ajustes.api.claude_paso1")}</li><li>${I18N.t("ajustes.api.claude_paso2")}</li>
            <li>${I18N.t("ajustes.api.claude_paso3")}</li><li>${I18N.t("ajustes.api.claude_paso4")}</li><li>${I18N.t("ajustes.api.claude_paso5")}</li></ol></details>
          <p class="estado-linea" id="cl-estado" role="status"></p>`;
        const dice = (txt) => { caja.querySelector("#cl-estado").textContent = txt; };
        const accion = (fn) => async (ev) => { try { c = await fn(ev); dibujar(); } catch (err) { dice(I18N.t("ajustes.api.claude_error", { message: err.message })); } };
        caja.querySelector("#cl-activo").addEventListener("change", accion((ev) => llamar("/api/ajustes/conector-claude", "POST", { activo: ev.target.checked })));
        caja.querySelector("#cl-crear")?.addEventListener("click", accion(() => llamar("/api/ajustes/conector-claude/token", "POST")));
        caja.querySelector("#cl-enlaces").addEventListener("click", accion(() => llamar("/api/ajustes/conector-claude/revocar-enlaces", "POST")));
        caja.querySelectorAll("[data-quitar]").forEach((b) => b.addEventListener("click", accion(() => llamar(`/api/ajustes/conector-claude/conexiones/${encodeURIComponent(b.dataset.quitar)}`, "DELETE"))));
        caja.querySelector("#cl-copiar").addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(c.url); dice(I18N.t("ajustes.api.claude_copiado")); } catch (err) { caja.querySelector("#cl-url").select(); }
        });
      };
      try { c = await llamar("/api/ajustes/conector-claude"); dibujar(); } catch (err) { caja.textContent = I18N.t("ajustes.api.claude_error", { message: err.message }); }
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
