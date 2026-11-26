/*
 * Grabador de tutoriales (Tanda 2, fase 6): graba la pantalla (y la cámara) en el navegador y deja un vídeo
 * listo para publicar. Grabar y componer son locales (coste 0); los subtítulos y el avatar gastan y piden
 * confirmación con su coste (umbral de Ajustes), con el botón desactivado mientras envía.
 *
 * - Grabador.montar(contenedor, id?): lista, grabación y detalle.
 * - Captura: getDisplayMedia (pantalla, con audio del sistema si el navegador lo da) + getUserMedia (micrófono y
 *   cámara) + MediaRecorder. La voz va dentro del archivo de pantalla; la cámara se graba aparte.
 * - Las «marcas de zoom» se ponen mientras grabas (botón o tecla Z; en una mini ventana flotante si el navegador
 *   la ofrece) y el montaje las convierte en tramos con zoom.
 * Lógica y formato: core/grabacion.py.
 */
const Grabador = (() => {
  "use strict";

  let raiz = null;
  let opciones = null;
  let lista = [];
  let actual = null;
  let ocupado = false;
  let sesion = null; // { grabadores, flujos, inicio, marcas, temporizador, pip }

  const $ = (sel) => raiz?.querySelector(sel);
  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => `$${Number(v || 0).toFixed(3)}`;
  const json = (metodo, cuerpo) => ({ method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo || {}) });
  const opt = (v, t, sel) => `<option value="${esc(v)}"${String(v) === String(sel) ? " selected" : ""}>${esc(t)}</option>`;

  async function api(url, o = {}) {
    const r = await fetch(url, o);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) {
      // UI-TUT: nunca un número suelto («400»): el detalle del servidor, la lista de errores de validación o una frase con el código.
      const det = d?.detail;
      const texto = typeof det === "string" ? det
        : Array.isArray(det) ? det.map((x) => (x && x.msg) || String(x)).join("; ") : "";
      throw new Error(texto || I18N.t("grabador.error_http", { status: r.status }));
    }
    return d;
  }

  function msg(t, error = false) {
    const e = $("#gr-estado");
    if (!e) return;
    e.textContent = t || "";
    e.classList.toggle("json-error", !!error);
  }

  function fmt(s) {
    s = Math.max(0, s || 0);
    const m = Math.floor(s / 60);
    return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
  }

  // ── Entrada ───────────────────────────────────────────────────
  // Tutoriales tiene dos modos: «Crear con IA» (principal, todo automático) y «Grabar mi tutorial».
  let general = null;

  function guardarModo(modo) { try { localStorage.setItem("tutoriales.modo", modo); } catch (e) { /* sin almacenamiento */ } }
  function leerModo() { try { return localStorage.getItem("tutoriales.modo"); } catch (e) { return null; } }

  async function montar(contenedor, id) {
    general = contenedor;
    const idIa = id && String(id).startsWith("ia-") ? String(id).slice(3) : null;
    let modo = idIa ? "ia" : (id ? "grabar" : (leerModo() === "grabar" ? "grabar" : "ia"));
    general.innerHTML = `
      <div class="modo-toggle gr-modos" role="tablist">
        <button type="button" class="tab-btn${modo === "ia" ? " active" : ""}" data-gr-modo="ia" role="tab">${I18N.t("tutorial_ia.modo_ia")}</button>
        <button type="button" class="tab-btn${modo === "grabar" ? " active" : ""}" data-gr-modo="grabar" role="tab">${I18N.t("tutorial_ia.modo_grabar")}</button>
      </div>
      <div id="gr-modo-cont"></div>`;
    general.querySelectorAll("[data-gr-modo]").forEach((b) => b.addEventListener("click", async () => {
      const nuevo = b.dataset.grModo;
      if (nuevo === modo) return;
      modo = nuevo;
      guardarModo(modo);
      general.querySelectorAll("[data-gr-modo]").forEach((x) => x.classList.toggle("active", x.dataset.grModo === modo));
      fijarRutaDe("grabador", ["grabador"]);
      await montarModo(modo, null);
    }));
    await montarModo(modo, idIa || id);
  }

  async function montarModo(modo, id) {
    const cont = general.querySelector("#gr-modo-cont");
    if (!cont) return;
    if (modo === "ia") {
      raiz = null;
      await TutorialIA.montar(cont, id);
      return;
    }
    raiz = cont;
    opciones = await api("/api/grabaciones");
    lista = opciones.grabaciones;
    actual = null;
    if (id) { try { actual = await api(`/api/grabaciones/${encodeURIComponent(id)}`); } catch (e) { actual = null; } }
    pintar();
    window.Tutoriales?.abrirSiNuevo?.("grabador");
  }

  function pintar() {
    if (!raiz) return;
    const sinSoporte = !navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined";
    raiz.innerHTML = `
      <div class="gr-layout">
        <aside class="gr-lista panel-crear">
          <h3>${I18N.t("grabador.mis_grabaciones")}</h3>
          <ul class="gr-items">${lista.map((x) => `
            <li><button type="button" class="mini-btn gr-item${actual?.id === x.id ? " active" : ""}" data-gr-abrir="${esc(x.id)}">${esc(x.titulo)}
              <span class="nota-campo">${fmt(x.duracion)}</span></button></li>`).join("")
              || `<li class="nota-campo">${I18N.t("grabador.sin_grabaciones")}</li>`}</ul>
        </aside>
        <section class="gr-principal">
          <div class="panel-crear" id="gr-grabar">
            <h3>${I18N.t("grabador.grabar")}</h3>
            ${sinSoporte ? `<p class="aviso-mismatch">${I18N.t("grabador.sin_soporte")}</p>` : ""}
            <div class="gr-fila">
              <label><input type="checkbox" id="gr-micro" checked> ${I18N.t("grabador.microfono")}</label>
              <label><input type="checkbox" id="gr-camara" checked> ${I18N.t("grabador.camara")}</label>
              <label><input type="checkbox" id="gr-sistema"> ${I18N.t("grabador.audio_sistema")}</label>
            </div>
            <label>${I18N.t("grabador.titulo")}</label>
            <input type="text" id="gr-titulo" maxlength="120" placeholder="${I18N.t("grabador.titulo_ejemplo")}">
            <div class="gr-botones">
              <button type="button" class="btn-primario" id="gr-empezar" ${sinSoporte ? "disabled" : ""}>${I18N.t("grabador.empezar")}</button>
              <button type="button" class="mini-btn" id="gr-marcar" disabled>${I18N.t("grabador.marcar_zoom")}</button>
              <button type="button" class="mini-btn" id="gr-parar" disabled>${I18N.t("grabador.parar")}</button>
              <span class="gr-reloj" id="gr-reloj" aria-live="polite"></span>
            </div>
            <p class="nota-campo">${I18N.t("grabador.nota_grabar")}</p>
          </div>
          <div id="gr-detalle"></div>
        </section>
      </div>
      <p class="estado-linea" id="gr-estado" role="status"></p>`;
    raiz.querySelectorAll("[data-gr-abrir]").forEach((b) => b.addEventListener("click", () => abrirUna(b.dataset.grAbrir)));
    $("#gr-empezar").addEventListener("click", empezar);
    $("#gr-marcar").addEventListener("click", marcar);
    $("#gr-parar").addEventListener("click", parar);
    pintarDetalle();
  }

  async function abrirUna(id) {
    try {
      actual = await api(`/api/grabaciones/${encodeURIComponent(id)}`);
      fijarRutaDe("grabador", ["grabador", id]);
      pintar();
    } catch (err) { msg(err.message, true); }
  }

  // ── Grabación ─────────────────────────────────────────────────
  function mimeSoportado() {
    const candidatos = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
    return candidatos.find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
  }

  function grabar(stream, mime) {
    const trozos = [];
    const g = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4_000_000 } : {});
    g.ondataavailable = (e) => { if (e.data && e.data.size) trozos.push(e.data); };
    const fin = new Promise((res) => { g.onstop = () => res(new Blob(trozos, { type: g.mimeType || mime || "video/webm" })); });
    g.start(1000);
    return { g, fin };
  }

  async function empezar() {
    if (sesion || ocupado) return;
    const boton = $("#gr-empezar");
    boton.disabled = true;
    const flujos = [];
    try {
      const pantalla = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: $("#gr-sistema").checked });
      flujos.push(pantalla);
      let micro = null;
      if ($("#gr-micro").checked) {
        micro = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        flujos.push(micro);
      }
      let camara = null;
      if ($("#gr-camara").checked) {
        camara = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
        flujos.push(camara);
      }
      // Una sola pista de audio en el archivo de pantalla: voz + audio del sistema mezclados.
      const pistas = [...pantalla.getVideoTracks()];
      const fuentes = [micro, pantalla].filter((s) => s && s.getAudioTracks().length);
      let ctx = null;
      if (fuentes.length) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const destino = ctx.createMediaStreamDestination();
        fuentes.forEach((s) => ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(destino));
        pistas.push(...destino.stream.getAudioTracks());
      }
      const mime = mimeSoportado();
      const gP = grabar(new MediaStream(pistas), mime);
      let gC = null;
      let avisoCamara = "";
      if (camara) {
        try {
          gC = grabar(new MediaStream(camara.getVideoTracks()), mime);
        } catch (e) {
          // La cámara no se pudo grabar: se sigue con la pantalla sola.
          camara.getTracks().forEach((t) => t.stop());
          avisoCamara = I18N.t("grabador.camara_no_graba");
        }
      }
      sesion = { gP, gC, flujos, ctx, inicio: performance.now(), marcas: [], mime, temporizador: null, pip: null };
      pantalla.getVideoTracks()[0].addEventListener("ended", parar);  // «Dejar de compartir» del navegador
      $("#gr-marcar").disabled = false;
      $("#gr-parar").disabled = false;
      sesion.temporizador = setInterval(() => {
        const r = $("#gr-reloj");
        if (r) r.textContent = `● ${fmt((performance.now() - sesion.inicio) / 1000)} · ${I18N.t("grabador.n_marcas", { n: sesion.marcas.length })}`;
      }, 250);
      document.addEventListener("keydown", teclaMarca);
      abrirFlotante();
      msg(avisoCamara || I18N.t("grabador.grabando"));
    } catch (err) {
      flujos.forEach((f) => f.getTracks().forEach((t) => t.stop()));
      boton.disabled = false;
      msg(err.name === "NotAllowedError" ? I18N.t("grabador.permiso_denegado") : err.message, true);
    }
  }

  function teclaMarca(e) {
    if ((e.key === "z" || e.key === "Z") && !/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || "")) marcar();
  }

  function marcar() {
    if (!sesion) return;
    sesion.marcas.push({ t: +((performance.now() - sesion.inicio) / 1000).toFixed(2), tipo: "zoom" });
  }

  async function abrirFlotante() {
    // Mini ventana siempre visible (Chrome/Edge): botones para marcar y parar sin volver a esta pestaña.
    if (!window.documentPictureInPicture?.requestWindow) return;
    try {
      const w = await window.documentPictureInPicture.requestWindow({ width: 260, height: 90 });
      w.document.body.style.cssText = "margin:0;display:flex;gap:8px;align-items:center;justify-content:center;font:14px sans-serif;background:#111;";
      const crear = (texto, fn) => {
        const b = w.document.createElement("button");
        b.textContent = texto;
        b.style.cssText = "padding:8px 12px;font-size:14px;cursor:pointer;";
        b.addEventListener("click", fn);
        w.document.body.appendChild(b);
      };
      crear(I18N.t("grabador.marcar_zoom"), marcar);
      crear(I18N.t("grabador.parar"), parar);
      sesion.pip = w;
    } catch (e) { /* sin ventana flotante: quedan los botones de la página */ }
  }

  async function parar() {
    const s = sesion;
    if (!s) return;
    sesion = null;
    clearInterval(s.temporizador);
    document.removeEventListener("keydown", teclaMarca);
    try { s.pip?.close(); } catch (e) { /* nada */ }
    $("#gr-marcar") && ($("#gr-marcar").disabled = true);
    $("#gr-parar") && ($("#gr-parar").disabled = true);
    if ($("#gr-reloj")) $("#gr-reloj").textContent = "";
    const duracion = (performance.now() - s.inicio) / 1000;
    s.gP.g.state !== "inactive" && s.gP.g.stop();
    s.gC && s.gC.g.state !== "inactive" && s.gC.g.stop();
    const [bp, bc] = await Promise.all([s.gP.fin, s.gC ? s.gC.fin : Promise.resolve(null)]);
    s.flujos.forEach((f) => f.getTracks().forEach((t) => t.stop()));
    try { await s.ctx?.close(); } catch (e) { /* nada */ }
    await subir(bp, bc, s.marcas, duracion);
    const b = $("#gr-empezar");
    if (b) b.disabled = false;
  }

  async function subir(bp, bc, marcas, duracion) {
    msg(I18N.t("grabador.subiendo"));
    const ext = (b) => (/mp4/.test(b.type) ? "mp4" : "webm");
    const fd = new FormData();
    fd.append("pantalla", bp, `pantalla.${ext(bp)}`);
    if (bc) fd.append("camara", bc, `camara.${ext(bc)}`);
    fd.append("meta", JSON.stringify({ titulo: $("#gr-titulo")?.value || I18N.t("grabador.titulo_defecto"), marcas, duracion }));
    try {
      actual = await api("/api/grabaciones", { method: "POST", body: fd });
      lista = (await api("/api/grabaciones")).grabaciones;
      fijarRutaDe("grabador", ["grabador", actual.id]);
      pintar();
      msg(I18N.t("grabador.guardada", { duracion: fmt(actual.duracion) }));
    } catch (err) { msg(err.message, true); }
  }

  // ── Detalle ───────────────────────────────────────────────────
  function pintarDetalle() {
    const c = $("#gr-detalle");
    if (!c) return;
    if (!actual) { c.innerHTML = `<p class="nota-campo">${I18N.t("grabador.vacio")}</p>`; return; }
    const a = actual, aj = a.ajustes;
    const modos = opciones.modos.filter((m) => m !== "avatar" || a.avatar_url);
    c.innerHTML = `
      <div class="panel-crear" id="gr-ajustes">
        <div class="gr-fila"><input id="gr-d-titulo" class="ex-titulo" value="${esc(a.titulo)}" maxlength="120" aria-label="${I18N.t("grabador.titulo")}">
          <span class="nota-campo">${I18N.t("grabador.gasto_total", { total: usd(a.gasto?.total) })}</span>
          <button type="button" class="mini-btn" id="gr-borrar">${I18N.t("grabador.borrar")}</button></div>
        <video src="${esc(a.pantalla_url)}" controls playsinline preload="metadata" id="gr-video" data-sin-compartir></video>
        <h4>${I18N.t("grabador.composicion")}</h4>
        <div class="gr-fila">
          <div><label>${I18N.t("grabador.modo")}</label>
            <select id="gr-modo">${modos.map((m) => opt(m, I18N.t(`grabador.modo_${m}`), aj.modo)).join("")}</select></div>
          <div><label>${I18N.t("grabador.formato")}</label>
            <select id="gr-formato">${opciones.formatos.map((f) => opt(f, I18N.t(`grabador.formato_${f === "16:9" ? "h" : "v"}`), aj.formato)).join("")}</select></div>
          <div><label>${I18N.t("grabador.posicion")}</label>
            <select id="gr-posicion">${opciones.posiciones.map((p) => opt(p, I18N.t(`grabador.pos_${p}`), aj.posicion)).join("")}</select></div>
          <div><label>${I18N.t("grabador.tamano")}</label>
            <input id="gr-tamano" type="number" min="0.12" max="0.45" step="any" value="${aj.tamano}"></div>
        </div>
        ${a.camara_url ? "" : `<p class="nota-campo">${I18N.t("grabador.sin_camara")}</p>`}
        <label><input type="checkbox" id="gr-zoom" ${aj.zoom_marcas ? "checked" : ""}> ${I18N.t("grabador.zoom_marcas", { n: a.marcas.length })}</label>
        <div class="gr-marcas" id="gr-marcas">${a.marcas.map((m, i) => `
          <span class="gr-marca">${fmt(m.t)} <button type="button" class="mini-btn" data-marca-quitar="${i}" aria-label="${I18N.t("grabador.quitar_marca")}">&times;</button></span>`).join("")}
          <button type="button" class="mini-btn" id="gr-marca-aqui">${I18N.t("grabador.marca_aqui")}</button></div>
        <label><input type="checkbox" id="gr-subs" ${aj.subtitulos ? "checked" : ""}> ${I18N.t("grabador.subtitulos")}</label>
        <p class="aviso-mismatch" id="gr-aviso-componer">${I18N.t("grabador.aviso_componer")}</p>
        <div class="gr-botones">
          <button type="button" class="btn-primario" id="gr-componer">${I18N.t("grabador.componer")}</button>
          <button type="button" class="btn-gasto" id="gr-subtitular"><span>${I18N.t("grabador.generar_subtitulos")}</span><span class="coste-boton" id="gr-subs-coste">$ ?</span></button>
          <button type="button" class="btn-primario" id="gr-montar">${I18N.t("grabador.montar")}</button>
          ${a.montaje ? `<button type="button" class="mini-btn" id="gr-abrir-montaje">${I18N.t("grabador.abrir_montaje")}</button>` : ""}
        </div>
      </div>
      <div class="panel-crear" id="gr-avatar">
        <h4>${I18N.t("grabador.avatar")}</h4>
        <p class="aviso-mismatch">${esc(a.aviso_avatar)}</p>
        <label>${I18N.t("grabador.avatar_foto")}</label>
        <input type="file" id="gr-avatar-foto" accept="image/png,image/jpeg,image/webp">
        <label>${I18N.t("grabador.avatar_modelo")}</label>
        <select id="gr-avatar-modelo">${opciones.avatar_modelos.map((m) => opt(m.id, m.nombre, opciones.avatar_defecto)).join("")}</select>
        <label><input type="checkbox" id="gr-avatar-ok"> ${I18N.t("grabador.avatar_consentimiento")}</label>
        <button type="button" class="btn-gasto" id="gr-avatar-generar" disabled><span>${I18N.t("grabador.avatar_generar")}</span><span class="coste-boton" id="gr-avatar-coste">$ ?</span></button>
        ${a.avatar_url ? `<video src="${esc(a.avatar_url)}" controls playsinline preload="metadata" data-sin-compartir class="gr-avatar-video"></video>` : ""}
      </div>
      <div class="panel-crear" id="gr-camara-ia">
        <h4>${I18N.t("grabador.camara_ia")}</h4>
        <p class="nota-campo">${I18N.t("grabador.camara_ia_ayuda")}</p>
        ${a.camara_url ? `
        <div class="gr-fila">
          <div><label>${I18N.t("grabador.camara_personaje")}</label>
            <select id="gr-cam-personaje">${(opciones.personajes || []).map((p) => opt(p, p, "")).join("")}</select></div>
          <button type="button" class="btn-gasto" id="gr-cam-swap" ${(opciones.personajes || []).length ? "" : "disabled"}>
            <span>${I18N.t("grabador.camara_reemplazar")}</span><span class="coste-boton" id="gr-cam-swap-coste">$ ?</span></button>
          <button type="button" class="btn-gasto" id="gr-cam-fondo"><span>${I18N.t("grabador.camara_quitar_fondo")}</span>
            <span class="coste-boton" id="gr-cam-fondo-coste">$ ?</span></button>
        </div>
        <div class="gr-fila">
          <div><label>${I18N.t("grabador.camara_fuente")}</label>
            <select id="gr-cam-fuente">${opt("original", I18N.t("grabador.camara_original"), a.ajustes.camara_fuente)}${
              (a.camaras_ia || []).map((c, i) => opt(c.ruta, `${i + 1}. ${I18N.t(`grabador.camara_tipo_${c.tipo}`)}${c.detalle ? ` · ${c.detalle}` : ""}`,
                a.ajustes.camara_fuente)).join("")}</select></div>
          <div><label>${I18N.t("grabador.fondo")}</label>
            <select id="gr-cam-fondo-tipo">${(opciones.fondos || []).map((f) => opt(f, I18N.t(`grabador.fondo_${f}`), a.ajustes.fondo)).join("")}</select></div>
          <div><label>${I18N.t("grabador.fondo_valor")}</label>
            <input type="text" id="gr-cam-fondo-valor" value="${esc(a.ajustes.fondo_valor)}" placeholder="#1d2230"></div>
        </div>
        <p class="nota-campo">${I18N.t("grabador.fondo_nota")}</p>
        ` : `<p class="nota-campo">${I18N.t("grabador.sin_camara")}</p>`}
      </div>
      <div class="panel-crear" id="gr-versiones">
        <h4>${I18N.t("grabador.versiones")}</h4>
        ${a.versiones_url.length ? a.versiones_url.map((v, i) => `
          <div class="gr-version"><strong>${I18N.t("grabador.version_n", { n: i + 1 })}</strong>
            <video src="${esc(v.url)}" controls playsinline preload="metadata" data-sin-compartir></video>
            <div>${Compartir.botonHtml(v.url)}</div></div>`).join("") : `<p class="nota-campo">${I18N.t("grabador.sin_versiones")}</p>`}
      </div>`;
    enlazar();
    estimarSubtitulos();
    estimarAvatar();
  }

  function ajustesActuales() {
    return {
      modo: $("#gr-modo").value, formato: $("#gr-formato").value, posicion: $("#gr-posicion").value,
      tamano: Number($("#gr-tamano").value) || 0.22, zoom_marcas: $("#gr-zoom").checked, subtitulos: $("#gr-subs").checked,
      ...($("#gr-cam-fuente") ? { camara_fuente: $("#gr-cam-fuente").value, fondo: $("#gr-cam-fondo-tipo").value,
        fondo_valor: $("#gr-cam-fondo-valor").value } : {}),
    };
  }

  async function guardarAjustes(extra = {}) {
    actual = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}`, json("PUT", {
      titulo: $("#gr-d-titulo").value, ajustes: ajustesActuales(), ...extra }));
  }

  function enlazar() {
    $("#gr-borrar").addEventListener("click", async () => {
      if (!(await confirmarAccion(I18N.t("grabador.confirmar_borrar", { titulo: actual.titulo })))) return;
      try {
        await api(`/api/grabaciones/${encodeURIComponent(actual.id)}`, { method: "DELETE" });
        actual = null;
        lista = (await api("/api/grabaciones")).grabaciones;
        fijarRutaDe("grabador", ["grabador"]);
        pintar();
      } catch (err) { msg(err.message, true); }
    });
    ["#gr-modo", "#gr-formato", "#gr-posicion", "#gr-tamano", "#gr-zoom", "#gr-subs", "#gr-d-titulo"].forEach((s) =>
      $(s).addEventListener("change", async () => {
        try { await guardarAjustes(); } catch (err) { msg(err.message, true); }
      }));
    raiz.querySelectorAll("[data-marca-quitar]").forEach((b) => b.addEventListener("click", async () => {
      const marcas = actual.marcas.filter((_, i) => i !== Number(b.dataset.marcaQuitar));
      try { await guardarAjustes({ marcas }); pintarDetalle(); } catch (err) { msg(err.message, true); }
    }));
    $("#gr-marca-aqui").addEventListener("click", async () => {
      const t = $("#gr-video").currentTime || 0;
      try { await guardarAjustes({ marcas: [...actual.marcas, { t, tipo: "zoom" }] }); pintarDetalle(); } catch (err) { msg(err.message, true); }
    });
    $("#gr-componer").addEventListener("click", componer);
    $("#gr-montar").addEventListener("click", montarEditor);
    $("#gr-abrir-montaje")?.addEventListener("click", () => abrirMontaje(actual.montaje));
    $("#gr-subtitular").addEventListener("click", subtitular);
    ["#gr-cam-fuente", "#gr-cam-fondo-tipo", "#gr-cam-fondo-valor"].forEach((id) => $(id)?.addEventListener("change", async () => {
      try { await guardarAjustes(); } catch (err) { msg(err.message, true); }
    }));
    $("#gr-cam-swap")?.addEventListener("click", () => camaraIa("personaje"));
    $("#gr-cam-fondo")?.addEventListener("click", () => camaraIa("sin_fondo"));
    estimarCamaraIa();
    $("#gr-avatar-ok").addEventListener("change", habilitarAvatar);
    $("#gr-avatar-foto").addEventListener("change", subirFoto);
    $("#gr-avatar-modelo").addEventListener("change", estimarAvatar);
    $("#gr-avatar-generar").addEventListener("click", generarAvatar);
  }

  function abrirMontaje(m) {
    if (!m?.id) return;
    const partes = ["montaje", m.proyecto || "_sueltos", m.id];
    fijarRuta(partes);
    abrirRuta(partes);
  }

  // ── Acciones locales ──────────────────────────────────────────
  async function conBoton(id, fn) {
    const b = $(id);
    if (!b || ocupado) return;
    ocupado = true;
    b.disabled = true;
    try { await fn(); } catch (err) { msg(err.message, true); } finally { ocupado = false; b.disabled = false; }
  }

  function componer() {
    return conBoton("#gr-componer", async () => {
      msg(I18N.t("grabador.componiendo"));
      await guardarAjustes();
      const r = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/componer`, json("POST", { ajustes: ajustesActuales() }));
      actual = r.grabacion;
      pintarDetalle();
      msg(I18N.t("grabador.compuesto", { ancho: r.ancho, alto: r.alto, duracion: fmt(r.duracion) }));
    });
  }

  function montarEditor() {
    return conBoton("#gr-montar", async () => {
      await guardarAjustes();
      const r = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/montar`, json("POST", {}));
      actual = r.grabacion;
      msg(I18N.t("grabador.montado", { n: r.clips }));
      abrirMontaje(actual.montaje);
    });
  }

  // ── Gastos: subtítulos y avatar ───────────────────────────────
  async function estimarSubtitulos() {
    const b = $("#gr-subs-coste");
    if (!b || !actual) return;
    if (!actual.versiones.length) { b.textContent = "$ ?"; $("#gr-subtitular").disabled = true; return; }
    try {
      const e = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/subtitulos/estimar`, json("POST", {}));
      b.textContent = e.en_cache ? I18N.t("grabador.en_cache") : usd(e.coste);
      b.dataset.coste = e.coste;
      $("#gr-subtitular").dataset.enCache = e.en_cache ? "1" : "";
    } catch (err) { /* nada */ }
  }

  function subtitular() {
    return conBoton("#gr-subtitular", async () => {
      const e = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/subtitulos/estimar`, json("POST", {}));
      const ok = await confirmarGasto(I18N.t("grabador.confirmar_subtitulos", { minutos: e.minutos, coste: usd(e.coste) }), e.coste);
      if (!ok) return;
      msg(I18N.t("grabador.transcribiendo"));
      const r = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/subtitulos`, json("POST", {}));
      const job = await esperarJob(r.job_id, I18N.t("grabador.etiqueta_subtitulos"));
      actual = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}`);
      pintarDetalle();
      msg(I18N.t("grabador.subtitulos_listos", { n: job.resultado.segmentos, coste: usd(job.resultado.coste_total) }));
    });
  }

  async function estimarCamaraIa() {
    if (!actual?.camara_url) return;
    for (const [tipo, id] of [["personaje", "#gr-cam-swap-coste"], ["sin_fondo", "#gr-cam-fondo-coste"]]) {
      try {
        const e = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/camara-ia/estimar`, json("POST", { tipo }));
        $(id).textContent = usd(e.coste);
      } catch (err) {
        $(id).textContent = "$ ?";
        $(id).parentElement.title = err.message;
      }
    }
  }

  function camaraIa(tipo) {
    const id = tipo === "personaje" ? "#gr-cam-swap" : "#gr-cam-fondo";
    return conBoton(id, async () => {
      const personaje = tipo === "personaje" ? $("#gr-cam-personaje").value : "";
      const e = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/camara-ia/estimar`, json("POST", { tipo }));
      const ok = await confirmarGasto(I18N.t("grabador.confirmar_camara_ia", { que: I18N.t(`grabador.camara_tipo_${tipo}`),
        segundos: e.segundos, coste: usd(e.coste) }) + (e.aviso ? `\n\n${e.aviso}` : ""), e.coste);
      if (!ok) return;
      msg(I18N.t("grabador.camara_ia_generando"));
      const r = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/camara-ia`, json("POST", { tipo, personaje }));
      const job = await esperarJob(r.job_id, I18N.t("grabador.etiqueta_camara_ia"));
      actual = job.resultado.grabacion;
      await guardarAjustes({}).catch(() => {});
      pintarDetalle();
      msg(I18N.t("grabador.camara_ia_lista", { coste: usd(job.resultado.coste_total) }));
    });
  }

  function habilitarAvatar() {
    const ok = $("#gr-avatar-ok").checked && $("#gr-avatar-foto").files.length > 0;
    $("#gr-avatar-generar").disabled = ocupado || !ok || !actual.pantalla_url;
  }

  async function subirFoto() {
    const f = $("#gr-avatar-foto").files[0];
    if (!f) { habilitarAvatar(); return; }
    try {
      const fd = new FormData();
      fd.append("foto", f, f.name);
      await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/avatar/foto`, { method: "POST", body: fd });
      msg(I18N.t("grabador.foto_subida"));
    } catch (err) { msg(err.message, true); }
    habilitarAvatar();
  }

  async function estimarAvatar() {
    if (!actual || !$("#gr-avatar-coste")) return;
    try {
      const e = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/avatar/estimar`,
        json("POST", { modelo: $("#gr-avatar-modelo").value }));
      $("#gr-avatar-coste").textContent = usd(e.coste);
      $("#gr-avatar-coste").dataset.coste = e.coste;
      $("#gr-avatar-coste").dataset.tramos = e.tramos;
    } catch (err) { /* nada */ }
  }

  function generarAvatar() {
    return conBoton("#gr-avatar-generar", async () => {
      const modelo = $("#gr-avatar-modelo").value;
      const e = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/avatar/estimar`, json("POST", { modelo }));
      const ok = await confirmarGasto(I18N.t("grabador.confirmar_avatar", {
        modelo: e.modelo_nombre, segundos: e.segundos, tramos: e.tramos, coste: usd(e.coste) }), e.coste);
      if (!ok) return;
      msg(I18N.t("grabador.generando_avatar"));
      const r = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}/avatar`,
        json("POST", { modelo, consentimiento: $("#gr-avatar-ok").checked }));
      const job = await esperarJob(r.job_id, I18N.t("grabador.etiqueta_avatar"));
      actual = await api(`/api/grabaciones/${encodeURIComponent(actual.id)}`);
      pintarDetalle();
      msg(I18N.t("grabador.avatar_listo", { coste: usd(job.resultado.coste_total) }));
    });
  }

  return { montar };
})();
