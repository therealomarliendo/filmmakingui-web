/*
 * Tutoriales «Crear con IA» (Tanda 3, fase 3).
 *
 * Tema + duración + formato + idioma + personaje presentador + voz + material de pantalla (capturas, grabaciones o
 * una web que la app recorre con el navegador local) → guion por bloques con Claude (editable, o pegar el tuyo) →
 * voces, presentador con lip-sync e ilustraciones → montaje en el editor con subtítulos.
 *
 * Coste visible antes de cada paso; «Todo automático» pide una sola confirmación; los fallos se muestran por
 * bloque y paso y no detienen al resto. Lógica: core/tutorial_ia.py.
 */
const TutorialIA = (() => {
  "use strict";

  let raiz = null;
  let opciones = null;
  let lista = [];
  let actual = null;
  let ocupado = false;
  let tokenEst = 0;

  const $ = (s) => raiz?.querySelector(s);
  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => `$${Number(v || 0).toFixed(3)}`;
  const json = (m, c) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(c || {}) });
  const opt = (v, t, sel) => `<option value="${esc(v)}"${String(v) === String(sel) ? " selected" : ""}>${esc(t)}</option>`;

  async function api(url, o = {}) {
    const r = await fetch(url, o);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) {
      const det = d?.detail;
      throw new Error(typeof det === "string" ? det : (Array.isArray(det) ? det.map((x) => x.msg).join("; ") : `${r.status}`));
    }
    return d;
  }

  function msg(t, error = false) {
    const e = $("#ti-estado");
    if (!e) return;
    e.textContent = t || "";
    e.classList.toggle("json-error", !!error);
  }

  // ── Entrada ───────────────────────────────────────────────────
  async function montar(contenedor, id) {
    raiz = contenedor;
    opciones = await api("/api/tutoriales-ia/opciones");
    lista = (await api("/api/tutoriales-ia")).tutoriales;
    actual = null;
    if (id) { try { actual = await api(`/api/tutoriales-ia/${encodeURIComponent(id)}`); } catch (e) { actual = null; } }
    pintar();
  }

  function vozActual() {
    const p = opciones.personajes.find((x) => x.nombre === actual?.personaje);
    return p?.voz || actual?.voz || { modelo: opciones.voz_defecto, voz: "", velocidad: (opciones.voces.find((m) => m.id === opciones.voz_defecto) || {}).velocidad_defecto || 1 };
  }

  function pintar() {
    if (!raiz) return;
    raiz.innerHTML = `
      <div class="gr-layout">
        <aside class="gr-lista panel-crear">
          <h3>${I18N.t("tutorial_ia.mis_tutoriales")}</h3>
          <ul class="gr-items">${lista.map((x) => `
            <li><button type="button" class="mini-btn gr-item${actual?.id === x.id ? " active" : ""}" data-ti-abrir="${esc(x.id)}">${esc(x.titulo)}
              <span class="nota-campo">${I18N.t("tutorial_ia.n_bloques", { n: x.bloques })}</span></button></li>`).join("")
              || `<li class="nota-campo">${I18N.t("tutorial_ia.sin_tutoriales")}</li>`}</ul>
          <h3>${I18N.t("tutorial_ia.nuevo")}</h3>
          <label>${I18N.t("tutorial_ia.tema")}</label>
          <textarea id="ti-nuevo-tema" rows="3" maxlength="2000" placeholder="${esc(I18N.t("tutorial_ia.tema_ejemplo"))}"></textarea>
          <div class="ex-fila">
            <div><label>${I18N.t("tutorial_ia.duracion")}</label><input type="number" id="ti-nuevo-dur" min="20" max="900" value="90"></div>
            <div><label>${I18N.t("tutorial_ia.formato")}</label><select id="ti-nuevo-formato">${opciones.formatos.map((f) => opt(f, f, "16:9")).join("")}</select></div>
            <div><label>${I18N.t("tutorial_ia.idioma")}</label><select id="ti-nuevo-idioma">${opciones.idiomas.map((f) => opt(f, f.toUpperCase(), "es")).join("")}</select></div>
          </div>
          <label>${I18N.t("tutorial_ia.presentador")}</label>
          <select id="ti-nuevo-personaje">${opt("", I18N.t("tutorial_ia.sin_presentador"), "")}${opciones.personajes.map((p) => opt(p.nombre, p.nombre, "")).join("")}</select>
          <button type="button" class="btn-primario" id="ti-crear">${I18N.t("tutorial_ia.crear")}</button>
        </aside>
        <section class="gr-principal" id="ti-principal"></section>
      </div>
      <p class="estado-linea" id="ti-estado" role="status"></p>`;
    raiz.querySelectorAll("[data-ti-abrir]").forEach((b) => b.addEventListener("click", () => abrir(b.dataset.tiAbrir)));
    $("#ti-crear").addEventListener("click", crear);
    pintarActual();
  }

  async function abrir(id) {
    try {
      actual = await api(`/api/tutoriales-ia/${encodeURIComponent(id)}`);
      fijarRutaDe("grabador", ["grabador", `ia-${id}`]);
      pintar();
    } catch (err) { msg(err.message, true); }
  }

  async function crear() {
    const tema = $("#ti-nuevo-tema").value.trim();
    if (!tema) { msg(I18N.t("tutorial_ia.escribe_tema"), true); return; }
    try {
      actual = await api("/api/tutoriales-ia", json("POST", {
        tema, duracion_objetivo: Number($("#ti-nuevo-dur").value) || 90, formato: $("#ti-nuevo-formato").value,
        idioma: $("#ti-nuevo-idioma").value, personaje: $("#ti-nuevo-personaje").value }));
      lista = (await api("/api/tutoriales-ia")).tutoriales;
      fijarRutaDe("grabador", ["grabador", `ia-${actual.id}`]);
      pintar();
    } catch (err) { msg(err.message, true); }
  }

  async function borrar() {
    if (!(await confirmarAccion(I18N.t("tutorial_ia.confirmar_borrar", { titulo: actual.titulo })))) return;
    try {
      await api(`/api/tutoriales-ia/${encodeURIComponent(actual.id)}`, { method: "DELETE" });
      lista = (await api("/api/tutoriales-ia")).tutoriales;
      actual = null;
      pintar();
    } catch (err) { msg(err.message, true); }
  }

  // ── Detalle ───────────────────────────────────────────────────
  function cajaError(err) {
    return `<div class="json-error ex-error" role="alert">${esc(I18N.t("tutorial_ia.error_bloque", {
      n: err.numero, paso: I18N.t(`tutorial_ia.paso_${err.paso}`), mensaje: err.mensaje }))}</div>`;
  }

  function filaBloque(b, i) {
    const comp = opciones.composiciones.map((c) => opt(c, I18N.t(`tutorial_ia.comp_${c}`), b.composicion)).join("");
    const pantallas = [opt("", I18N.t("tutorial_ia.sin_pantalla"), b.pantalla ?? ""),
      ...actual.material.map((m, k) => opt(k, `${k + 1}. ${m.nombre}`, b.pantalla ?? ""))].join("");
    const z = b.zoom || { x: 0.5, y: 0.5, nivel: 1.0 };
    return `
      <div class="ex-escena" data-id="${esc(b.id)}">
        <div class="ex-escena-cab"><strong>${I18N.t("tutorial_ia.bloque_n", { n: i + 1 })}</strong>
          <span class="nota-campo">≈ ${(b.duracion || b.duracion_estimada).toFixed(1)} s</span>
          ${b.audio_url && !b.voz_al_dia ? `<span class="chip-aviso">${I18N.t("tutorial_ia.voz_desactualizada")}</span>` : ""}
          <button type="button" class="mini-btn" data-ti="quitar" aria-label="${I18N.t("tutorial_ia.quitar_bloque")}">&times;</button></div>
        <div class="ex-escena-cuerpo">
          <div class="ex-escena-textos">
            <label>${I18N.t("tutorial_ia.locucion")}</label>
            <textarea rows="3" data-campo="texto" maxlength="1200">${esc(b.texto)}</textarea>
            <div class="ex-fila">
              <div><label>${I18N.t("tutorial_ia.composicion")}</label><select data-campo="composicion">${comp}</select></div>
              <div><label>${I18N.t("tutorial_ia.pantalla")}</label><select data-campo="pantalla">${pantallas}</select></div>
            </div>
            <div class="ex-fila">
              <div><label>${I18N.t("tutorial_ia.zoom_x")}</label><input type="number" data-campo="zoom_x" min="0" max="1" step="0.05" value="${z.x}"></div>
              <div><label>${I18N.t("tutorial_ia.zoom_y")}</label><input type="number" data-campo="zoom_y" min="0" max="1" step="0.05" value="${z.y}"></div>
              <div><label>${I18N.t("tutorial_ia.zoom_nivel")}</label><input type="number" data-campo="zoom_nivel" min="1" max="3" step="0.1" value="${z.nivel}"></div>
            </div>
            <label>${I18N.t("tutorial_ia.visual")}</label>
            <textarea rows="2" data-campo="visual" maxlength="900" placeholder="${esc(I18N.t("tutorial_ia.visual_ejemplo"))}">${esc(b.visual)}</textarea>
            ${b.visual_en_espanol ? `<p class="aviso-mismatch">${I18N.t("explainer.visual_espanol")}</p>` : ""}
          </div>
          <div class="ex-escena-medios">
            ${b.presentador_clip_url ? `<video src="${esc(b.presentador_clip_url)}" controls preload="none"></video>`
              : (b.imagen_url ? `<img src="${esc(b.imagen_url)}" alt="" loading="lazy">` : "")}
            ${b.audio_url ? `<audio src="${esc(b.audio_url)}" controls preload="none"></audio>` : ""}
          </div>
        </div>
        ${b.error ? cajaError(b.error) : ""}
      </div>`;
  }

  function pintarActual() {
    const cont = $("#ti-principal");
    if (!cont) return;
    if (!actual) { cont.innerHTML = `<div class="nota-campo">${I18N.t("tutorial_ia.vacio")}</div>`; return; }
    const a = actual;
    const v = a.voz;
    const modelo = opciones.voces.find((x) => x.id === v.modelo) || opciones.voces[0];
    cont.innerHTML = `
      <div class="ex-cab">
        <input id="ti-titulo" class="ex-titulo" value="${esc(a.titulo)}" maxlength="120" aria-label="${I18N.t("tutorial_ia.titulo")}">
        <span class="nota-campo">${I18N.t("tutorial_ia.gasto_total", { total: usd(a.gasto?.total) })}</span>
        <button type="button" class="mini-btn btn-peligro" id="ti-borrar">${I18N.t("tutorial_ia.borrar")}</button>
      </div>

      <div class="ex-ajustes panel-crear">
        <h3>${I18N.t("tutorial_ia.ajustes")}</h3>
        <label>${I18N.t("tutorial_ia.tema")}</label>
        <textarea id="ti-tema" rows="2" maxlength="2000">${esc(a.tema)}</textarea>
        <div class="ex-fila">
          <div><label>${I18N.t("tutorial_ia.presentador")}</label>
            <select id="ti-personaje">${opt("", I18N.t("tutorial_ia.sin_presentador"), a.personaje)}${opciones.personajes.map((p) => opt(p.nombre, p.nombre, a.personaje)).join("")}</select></div>
          <div><label>${I18N.t("tutorial_ia.modelo_presentador")}</label>
            <select id="ti-avatar">${opciones.avatar_modelos.map((m) => opt(m.id, `${m.nombre} · ${m.precio_texto}`, a.avatar_modelo)).join("")}</select></div>
          <div><label>${I18N.t("tutorial_ia.posicion_burbuja")}</label>
            <select id="ti-posicion">${opciones.posiciones.map((p) => opt(p, p.replace("-", " "), a.posicion_burbuja)).join("")}</select></div>
        </div>
        <div class="ex-fila">
          <div><label>${I18N.t("explainer.voz_modelo")}</label>
            <select id="ti-voz-modelo">${opciones.voces.map((x) => opt(x.id, `${x.nombre} · $${x.precio_1k.toFixed(2)}/1.000`, v.modelo)).join("")}</select></div>
          <div><label>${I18N.t("explainer.voz")}</label>
            <select id="ti-voz">${modelo.voces.map((x) => opt(x, x, v.voz)).join("")}</select></div>
          <div><label>${I18N.t("explainer.velocidad")}</label>${Velocidad.campo({ id: "ti-vel" }, v.velocidad)}</div>
        </div>
        <p class="nota-campo">${I18N.t("tutorial_ia.nota_voz_personaje")}</p>
        <label><input type="checkbox" id="ti-subs" ${a.subtitulos ? "checked" : ""}> ${I18N.t("tutorial_ia.subtitulos")}</label>
      </div>

      <div class="ex-ajustes panel-crear" id="ti-material">
        <h3>${I18N.t("tutorial_ia.material")}</h3>
        <p class="nota-campo">${I18N.t("tutorial_ia.material_ayuda")}</p>
        <div class="ex-fila">
          <label class="mini-btn ls-subir">${I18N.t("tutorial_ia.subir_material")}
            <input type="file" id="ti-archivo" accept="image/*,video/*" multiple hidden></label>
        </div>
        <div class="ex-fila">
          <div style="flex:2"><label>${I18N.t("tutorial_ia.web")}</label>
            <input type="url" id="ti-url" value="${esc(a.url)}" placeholder="https://"></div>
          <div><label>${I18N.t("tutorial_ia.paginas")}</label><input type="number" id="ti-paginas" min="1" max="8" value="4"></div>
          <button type="button" class="mini-btn" id="ti-capturar" ${opciones.navegador ? "" : "disabled"}>${I18N.t("tutorial_ia.capturar_web")}</button>
        </div>
        ${opciones.navegador ? "" : `<p class="aviso-mismatch">${I18N.t("tutorial_ia.sin_navegador")}</p>`}
        <div class="ti-material-lista">${a.material.map((m, k) => `
          <figure class="ti-mat"><span class="nota-campo">${k + 1}.</span>
            ${m.tipo === "video" ? `<video src="${esc(m.url || "")}" muted preload="metadata"></video>` : `<img src="${esc(m.url || "")}" alt="" loading="lazy">`}
            <figcaption>${esc(m.nombre)}</figcaption>
            <button type="button" class="mini-btn" data-ti-mat="${k}" aria-label="${I18N.t("tutorial_ia.quitar_material")}">&times;</button></figure>`).join("")}</div>
      </div>

      <div class="ex-ajustes panel-crear">
        <h3>${I18N.t("tutorial_ia.guion")}</h3>
        <div class="ex-fila">
          <div><label>${I18N.t("explainer.modelo_ia")}</label>
            <select id="ti-modelo-ia">${opciones.modelos_ia.map((m) => opt(m.id, m.nombre, opciones.modelo_ia_defecto)).join("")}</select></div>
        </div>
        <label>${I18N.t("explainer.instrucciones")}</label>
        <input id="ti-instrucciones" type="text" maxlength="600" placeholder="${esc(I18N.t("explainer.instrucciones_ejemplo"))}">
        <button type="button" class="btn-gasto" id="ti-guion"><span>${I18N.t("tutorial_ia.escribir_guion")}</span><span class="coste-boton" id="ti-guion-coste">$ ?</span></button>
        <details><summary>${I18N.t("tutorial_ia.pegar_guion")}</summary>
          <textarea id="ti-guion-propio" rows="6" placeholder="${esc(I18N.t("tutorial_ia.pegar_guion_ejemplo"))}"></textarea>
          <button type="button" class="mini-btn" id="ti-dividir">${I18N.t("tutorial_ia.dividir")}</button>
        </details>
      </div>

      <div class="ex-escenas" id="ti-bloques">
        <h3>${I18N.t("tutorial_ia.bloques")} <span class="nota-campo">${I18N.t("tutorial_ia.n_bloques", { n: a.bloques.length })}</span></h3>
        ${a.bloques.map(filaBloque).join("") || `<p class="nota-campo">${I18N.t("tutorial_ia.sin_bloques")}</p>`}
        <button type="button" class="mini-btn" id="ti-anadir">${I18N.t("tutorial_ia.anadir_bloque")}</button>
        <button type="button" class="mini-btn" id="ti-guardar">${I18N.t("tutorial_ia.guardar_cambios")}</button>
      </div>

      <div class="ex-acciones panel-crear">
        <h3>${I18N.t("tutorial_ia.generar")}</h3>
        <div id="ti-costes" class="nota-campo">${I18N.t("explainer.calculando")}</div>
        <div class="ex-botones">
          <button type="button" class="btn-gasto" data-ti-gen="voces"><span>${I18N.t("tutorial_ia.gen_voces")}</span><span class="coste-boton" data-coste-de="voces">$ ?</span></button>
          <button type="button" class="btn-gasto" data-ti-gen="presentador"><span>${I18N.t("tutorial_ia.gen_presentador")}</span><span class="coste-boton" data-coste-de="presentador">$ ?</span></button>
          <button type="button" class="btn-gasto" data-ti-gen="imagenes"><span>${I18N.t("tutorial_ia.gen_imagenes")}</span><span class="coste-boton" data-coste-de="imagenes">$ ?</span></button>
          <button type="button" class="btn-gasto btn-primario" data-ti-gen="todo"><span>${I18N.t("explainer.todo_automatico")}</span><span class="coste-boton" data-coste-de="todo">$ ?</span></button>
        </div>
        <div id="ti-resultado"></div>
        <label><input type="checkbox" id="ti-regenerar"> ${I18N.t("explainer.regenerar")}</label>
        <div class="ex-botones">
          <button type="button" class="btn-primario" id="ti-montar">${I18N.t("tutorial_ia.montar_editor")}</button>
          ${a.montaje ? `<button type="button" class="mini-btn" id="ti-abrir-editor">${I18N.t("explainer.abrir_editor")}</button>` : ""}
        </div>
        <p class="nota-campo">${I18N.t("tutorial_ia.nota_montar")}</p>
      </div>`;
    enlazar();
    estimar();
    estimarGuion();
  }

  // ── Edición ───────────────────────────────────────────────────
  function leerBloques() {
    return [...raiz.querySelectorAll(".ex-escena")].map((n) => {
      const g = (c) => n.querySelector(`[data-campo="${c}"]`);
      const nivel = Number(g("zoom_nivel").value) || 1;
      const pant = g("pantalla").value;
      return { id: n.dataset.id, texto: g("texto").value, composicion: g("composicion").value, visual: g("visual").value,
        pantalla: pant === "" ? null : Number(pant),
        zoom: nivel > 1.01 ? { x: Number(g("zoom_x").value), y: Number(g("zoom_y").value), nivel } : null };
    });
  }

  function leerCambios() {
    return { titulo: $("#ti-titulo").value, tema: $("#ti-tema").value, personaje: $("#ti-personaje").value,
      avatar_modelo: $("#ti-avatar").value, posicion_burbuja: $("#ti-posicion").value, subtitulos: $("#ti-subs").checked,
      voz: { modelo: $("#ti-voz-modelo").value, voz: $("#ti-voz").value, velocidad: Velocidad.leer($("#ti-vel")) },
      bloques: leerBloques() };
  }

  async function guardar({ repintar = true } = {}) {
    actual = await api(`/api/tutoriales-ia/${encodeURIComponent(actual.id)}`, json("PUT", leerCambios()));
    if (repintar) pintarActual();
  }

  const urlBase = () => `/api/tutoriales-ia/${encodeURIComponent(actual.id)}`;

  function enlazar() {
    $("#ti-borrar").addEventListener("click", borrar);
    $("#ti-guardar").addEventListener("click", async () => {
      try { await guardar(); msg(I18N.t("explainer.guardado")); } catch (err) { msg(err.message, true); }
    });
    $("#ti-anadir").addEventListener("click", async () => {
      try {
        const b = leerBloques();
        b.push({ texto: "", composicion: "pantalla", visual: "" });
        actual = await api(urlBase(), json("PUT", { ...leerCambios(), bloques: b }));
        pintarActual();
      } catch (err) { msg(err.message, true); }
    });
    raiz.querySelectorAll('[data-ti="quitar"]').forEach((bt) => bt.addEventListener("click", async () => {
      const id = bt.closest(".ex-escena").dataset.id;
      try {
        actual = await api(urlBase(), json("PUT", { ...leerCambios(), bloques: leerBloques().filter((x) => x.id !== id) }));
        pintarActual();
      } catch (err) { msg(err.message, true); }
    }));
    ["#ti-personaje", "#ti-avatar", "#ti-posicion", "#ti-voz-modelo", "#ti-voz", "#ti-vel", "#ti-subs"].forEach((s) =>
      $(s).addEventListener("change", async () => {
        try { await guardar({ repintar: ["#ti-voz-modelo", "#ti-personaje"].includes(s) }); estimar(); } catch (err) { msg(err.message, true); }
      }));
    Voz.selector($("#ti-voz-modelo"), $("#ti-voz"), { actual: actual.voz });
    Voz.muestraEn($("#ti-voz-modelo"), $("#ti-voz"), { idioma: actual.idioma });
    raiz.querySelectorAll(".ex-escena textarea, .ex-escena select, .ex-escena input").forEach((c) =>
      c.addEventListener("change", async () => { try { await guardar({ repintar: true }); } catch (err) { msg(err.message, true); } }));
    $("#ti-archivo").addEventListener("change", subirMaterial);
    raiz.querySelectorAll("[data-ti-mat]").forEach((bt) => bt.addEventListener("click", async () => {
      try {
        await guardar({ repintar: false });
        actual = await api(`${urlBase()}/material/${bt.dataset.tiMat}`, { method: "DELETE" });
        pintarActual();
      } catch (err) { msg(err.message, true); }
    }));
    $("#ti-capturar").addEventListener("click", capturarWeb);
    $("#ti-guion").addEventListener("click", escribirGuion);
    $("#ti-dividir").addEventListener("click", dividirGuionPropio);
    $("#ti-modelo-ia").addEventListener("change", estimarGuion);
    raiz.querySelectorAll("[data-ti-gen]").forEach((bt) => bt.addEventListener("click", () => generar(bt.dataset.tiGen)));
    $("#ti-montar").addEventListener("click", montarEditor);
    $("#ti-abrir-editor")?.addEventListener("click", () => abrirEditor(actual.montaje));
    $("#ti-regenerar").addEventListener("change", estimar);
  }

  function abrirEditor(m) {
    if (!m?.id) return;
    const partes = ["montaje", m.proyecto || "_sueltos", m.id];
    fijarRuta(partes);
    abrirRuta(partes);
  }

  async function subirMaterial(e) {
    const archivos = [...e.target.files];
    e.target.value = "";
    try {
      await guardar({ repintar: false });
      for (const f of archivos) {
        const fd = new FormData();
        fd.append("archivo", f);
        msg(I18N.t("tutorial_ia.subiendo", { nombre: f.name }));
        actual = await api(`${urlBase()}/material`, { method: "POST", body: fd });
      }
      pintarActual();
      msg(I18N.t("tutorial_ia.material_listo", { n: archivos.length }));
    } catch (err) { msg(err.message, true); }
  }

  // ── Acciones ──────────────────────────────────────────────────
  async function lanzar(mensajeConfirmar, coste, url, cuerpo, etiqueta) {
    if (ocupado) return null;
    ocupado = true;
    raiz.querySelectorAll("button.btn-gasto, #ti-montar, #ti-capturar").forEach((b) => { b.disabled = true; });
    try {
      if (mensajeConfirmar) {
        const ok = await confirmarGasto(mensajeConfirmar, coste);
        if (!ok) return null;
      }
      msg(I18N.t("explainer.generando"));
      const r = await api(url, json("POST", cuerpo));
      const job = await esperarJob(r.job_id, etiqueta);
      return job.resultado;
    } finally {
      ocupado = false;
      raiz?.querySelectorAll("button.btn-gasto, #ti-montar, #ti-capturar").forEach((b) => { b.disabled = false; });
    }
  }

  async function capturarWeb() {
    try {
      await guardar({ repintar: false });
      const url = $("#ti-url").value.trim();
      if (!url) { msg(I18N.t("tutorial_ia.escribe_url"), true); return; }
      const res = await lanzar(null, 0, `${urlBase()}/web`, { url, paginas: Number($("#ti-paginas").value) || 4 },
        I18N.t("tutorial_ia.etiqueta_web"));
      if (!res) return;
      actual = await api(urlBase());
      pintarActual();
      msg(res.errores.length ? I18N.t("tutorial_ia.web_con_errores", { n: res.capturas, e: res.errores.length, motivo: res.errores[0].mensaje })
        : I18N.t("tutorial_ia.web_lista", { n: res.capturas }), res.capturas === 0);
    } catch (err) { msg(err.message, true); }
  }

  async function estimarGuion() {
    if (!actual || !raiz) return;
    try {
      const e = await api(`${urlBase()}/guion/estimar`, json("POST", { modelo: $("#ti-modelo-ia")?.value }));
      const c = $("#ti-guion-coste");
      if (c) { c.textContent = usd(e.coste); c.dataset.coste = e.coste; c.dataset.maximo = e.maximo; }
    } catch (err) { /* sin estimación */ }
  }

  async function escribirGuion() {
    try {
      await guardar({ repintar: false });
      const m = $("#ti-modelo-ia").value;
      const e = await api(`${urlBase()}/guion/estimar`, json("POST", { modelo: m }));
      if (actual.bloques.some((x) => x.audio_url || x.presentador_clip_url)) {
        if (!(await confirmarAccion(I18N.t("tutorial_ia.confirmar_reemplazar_guion")))) return;
      }
      const res = await lanzar(I18N.t("explainer.confirmar_guion", { modelo: e.modelo_nombre, coste: usd(e.coste) }), e.maximo,
        `${urlBase()}/guion`, { modelo: m, instrucciones: $("#ti-instrucciones").value }, I18N.t("tutorial_ia.etiqueta_guion"));
      if (!res) return;
      actual = await api(urlBase());
      pintarActual();
      msg(I18N.t("tutorial_ia.guion_listo", { n: actual.bloques.length, coste: usd(res.coste_total) }));
    } catch (err) { msg(err.message, true); }
  }

  async function dividirGuionPropio() {
    try {
      await guardar({ repintar: false });
      actual = await api(`${urlBase()}/guion/propio`, json("POST", { guion_propio: $("#ti-guion-propio").value }));
      pintarActual();
      msg(I18N.t("tutorial_ia.guion_listo", { n: actual.bloques.length, coste: usd(0) }));
    } catch (err) { msg(err.message, true); }
  }

  const pasosDe = (c) => (c === "todo" ? ["voces", "imagenes", "presentador"] : [c]);

  async function estimar() {
    if (!actual || !raiz) return;
    const token = ++tokenEst;
    try {
      const regenerar = !!$("#ti-regenerar")?.checked;
      const e = await api(`${urlBase()}/estimar`, json("POST", { pasos: ["voces", "presentador", "imagenes"], regenerar }));
      if (token !== tokenEst || !raiz) return;
      raiz.querySelectorAll("[data-coste-de]").forEach((c) => {
        const k = c.dataset.costeDe;
        c.textContent = usd(k === "todo" ? e.coste_total : e.por_paso[k]);
      });
      const caja = $("#ti-costes");
      if (caja) {
        caja.textContent = I18N.t("tutorial_ia.resumen_costes", { voces: usd(e.por_paso.voces),
          presentador: usd(e.por_paso.presentador), imagenes: usd(e.por_paso.imagenes), total: usd(e.coste_total),
          duracion: e.duracion_estimada });
      }
      const sin = !actual.bloques.length;
      raiz.querySelectorAll("[data-ti-gen]").forEach((b) => { b.disabled = ocupado || sin; });
    } catch (err) {
      const caja = $("#ti-costes");
      if (caja) caja.textContent = err.message;
    }
  }

  async function generar(clave) {
    try {
      await guardar({ repintar: false });
      const regenerar = !!$("#ti-regenerar")?.checked;
      const pasos = pasosDe(clave);
      const e = await api(`${urlBase()}/estimar`, json("POST", { pasos, regenerar }));
      if (e.coste_total === 0 && clave !== "todo") { msg(I18N.t("explainer.nada_pendiente")); return; }
      const res = await lanzar(I18N.t("tutorial_ia.confirmar_generar", {
        pasos: pasos.filter((p) => e.por_paso[p] > 0).map((p) => I18N.t(`tutorial_ia.paso_${p}`)).join(", ") || I18N.t("tutorial_ia.solo_montaje"),
        coste: usd(e.coste_total) }), e.coste_total, `${urlBase()}/generar`, { pasos, regenerar, montar: clave === "todo" },
      I18N.t("tutorial_ia.etiqueta_generar"));
      if (!res) return;
      actual = await api(urlBase());
      pintarActual();
      const n = (res.errores || []).length;
      msg(n ? I18N.t("explainer.generado_con_errores", { n, coste: usd(res.coste_total) })
        : I18N.t("explainer.generado", { coste: usd(res.coste_total) }), n > 0);
      const caja = $("#ti-resultado");
      if (caja) {
        const partes = [];
        if (n) {
          partes.push(`<div class="json-error ex-error" role="alert"><strong>${esc(I18N.t("explainer.errores_titulo", { n }))}</strong><ul>${
            res.errores.map((x) => `<li>${esc(x.numero ? I18N.t("tutorial_ia.error_bloque", { n: x.numero,
              paso: I18N.t(`tutorial_ia.paso_${x.paso}`), mensaje: x.mensaje }) : `${I18N.t(`tutorial_ia.paso_${x.paso}`)}: ${x.mensaje}`)}</li>`).join("")}</ul></div>`);
        }
        if (res.montaje_error) partes.push(`<div class="json-error ex-error" role="alert">${esc(res.montaje_error)}</div>`);
        caja.innerHTML = partes.join("");
      }
      if (clave === "todo" && res.montaje) abrirEditor(actual.montaje);
    } catch (err) { msg(err.message, true); }
  }

  async function montarEditor() {
    if (ocupado) return;
    try {
      await guardar({ repintar: false });
      const res = await lanzar(null, 0, `${urlBase()}/montar`, {}, I18N.t("tutorial_ia.etiqueta_montar"));
      if (!res) return;
      actual = await api(urlBase());
      msg(I18N.t("explainer.montado", { clips: res.clips, duracion: res.duracion.toFixed(1) }));
      abrirEditor(actual.montaje);
    } catch (err) { msg(err.message, true); }
  }

  return { montar };
})();
