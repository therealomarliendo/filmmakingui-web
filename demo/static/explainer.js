/*
 * Explainer (Tanda 2, fase 5): de un tema a un vídeo explicativo.
 *
 * Explainer.montar(contenedor, id?) pinta la lista de explainers y el flujo
 * guion → voces → imágenes → animación → montaje. Todo lo que gasta muestra
 * antes su coste estimado, pide confirmación según el umbral de Ajustes,
 * desactiva su botón mientras envía y queda registrado en instance/jobs.
 * El montaje automático es local (coste 0) y se abre en el editor de Montaje.
 * Lógica y formato: core/explainer.py.
 */
const Explainer = (() => {
  "use strict";

  // Identificador de protocolo con el backend (no es texto visible).
  const SIN_MUSICA = ["ni", "nguna"].join("");

  let raiz = null;
  let lista = [];
  let actual = null;
  let opciones = null;
  window.addEventListener("voces-clonadas", () => { opciones = null; });  // una voz clonada nueva: se vuelve a pedir el catálogo
  let ocupado = false;
  let tokenEst = 0;

  const $ = (sel) => raiz?.querySelector(sel);
  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => `$${Number(v || 0).toFixed(3)}`;
  const json = (metodo, cuerpo) => ({ method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo || {}) });

  async function api(url, opciones_ = {}) {
    const r = await fetch(url, opciones_);
    let datos = null;
    try { datos = await r.json(); } catch (e) { datos = null; }
    if (!r.ok) {
      const d = datos?.detail;
      throw new Error(typeof d === "string" ? d : (Array.isArray(d) ? d.map((x) => x.msg).join("; ") : `${r.status}`));
    }
    return datos;
  }

  function msg(texto, error = false) {
    const e = $("#ex-estado");
    if (!e) return;
    e.textContent = texto || "";
    e.classList.toggle("json-error", !!error);
  }

  const opt = (valor, texto, sel) => `<option value="${esc(valor)}"${String(valor) === String(sel) ? " selected" : ""}>${esc(texto)}</option>`;

  // ── Lista y creación ─────────────────────────────────────────
  async function montar(contenedor, id) {
    raiz = contenedor;
    if (!opciones) opciones = await api("/api/explainer/opciones");
    lista = (await api("/api/explainer")).explainers;
    actual = null;
    if (id) {
      try { actual = await api(`/api/explainer/${encodeURIComponent(id)}`); } catch (e) { actual = null; }
    }
    pintar();
    window.Tutoriales?.abrirSiNuevo?.("explainer");
  }

  // La locución nueva va por defecto en el idioma de la interfaz (1.28.15: con la app en inglés salía «Spanish»).
  const idiomaPorDefecto = () => (I18N.idioma === "en" ? "en" : "es");

  async function nuevo() {
    progresoVisible = null;
    const tema = $("#ex-nuevo-tema").value.trim();
    const b = $("#ex-crear");
    b.disabled = true;
    try {
      actual = await api("/api/explainer", json("POST", {
        tema, idioma: $("#ex-nuevo-idioma").value, formato: $("#ex-nuevo-formato").value,
        duracion_objetivo: Number($("#ex-nuevo-duracion").value) || 60, estilo_visual: $("#ex-nuevo-estilo").value }));
      lista = (await api("/api/explainer")).explainers;
      fijarRutaDe("explainer", ["explainer", actual.id], { reemplazar: false });
      pintar();
    } catch (err) {
      msg(err.message, true);
    } finally {
      b.disabled = false;
    }
  }

  async function abrirUno(id) {
    progresoVisible = null;
    try {
      actual = await api(`/api/explainer/${encodeURIComponent(id)}`);
      fijarRutaDe("explainer", ["explainer", id]);
      pintar();
    } catch (err) { msg(err.message, true); }
  }

  async function borrar() {
    if (!actual || !(await confirmarAccion(I18N.t("explainer.confirmar_borrar", { titulo: actual.titulo })))) return;
    try {
      await api(`/api/explainer/${encodeURIComponent(actual.id)}`, { method: "DELETE" });
      actual = null;
      lista = (await api("/api/explainer")).explainers;
      fijarRutaDe("explainer", ["explainer"]);
      pintar();
    } catch (err) { msg(err.message, true); }
  }

  // ── Pintado ──────────────────────────────────────────────────
  function pintar() {
    if (!raiz) return;
    const estiloOpts = opciones.estilos.map((e) => opt(e, I18N.t(`explainer.estilo_${e}`), "ilustracion")).join("");
    raiz.innerHTML = `
      <div class="ex-layout">
        <aside class="ex-lista panel-crear">
          <h3>${I18N.t("explainer.mis_explainers")}</h3>
          <ul class="ex-items">${lista.map((x) => `
            <li><button type="button" class="mini-btn ex-item${actual?.id === x.id ? " active" : ""}" data-ex-abrir="${esc(x.id)}">${esc(x.titulo)}
              <span class="nota-campo">${I18N.t("explainer.n_escenas", { n: x.escenas })}</span></button></li>`).join("")
            || `<li class="nota-campo">${I18N.t("explainer.sin_explainers")}</li>`}</ul>
          <h4>${I18N.t("explainer.nuevo")}</h4>
          <label>${I18N.t("explainer.tema")}</label>
          <textarea id="ex-nuevo-tema" rows="3" placeholder="${I18N.t("explainer.tema_ejemplo")}"></textarea>
          <p class="aviso-mismatch hidden" id="ex-nuevo-aviso-manual" role="alert">${I18N.t("explainer.aviso_manual")}</p>
          <label>${I18N.t("explainer.idioma")}</label>
          <select id="ex-nuevo-idioma">${opt("es", I18N.t("explainer.idioma_es"), idiomaPorDefecto())}${opt("en", I18N.t("explainer.idioma_en"), idiomaPorDefecto())}</select>
          <label>${I18N.t("explainer.formato")}</label>
          <select id="ex-nuevo-formato">${opt("16:9", I18N.t("explainer.formato_horizontal"), "16:9")}${opt("9:16", I18N.t("explainer.formato_vertical"), "16:9")}</select>
          <label>${I18N.t("explainer.duracion")}</label>
          <input id="ex-nuevo-duracion" type="number" min="15" max="600" step="any" value="60">
          <label>${I18N.t("explainer.estilo_visual")}</label>
          <select id="ex-nuevo-estilo">${estiloOpts}</select>
          <button type="button" class="btn-primario" id="ex-crear">${I18N.t("explainer.crear")}</button>
        </aside>
        <section class="ex-principal" id="ex-principal"></section>
      </div>
      <p class="estado-linea" id="ex-estado" role="status"></p>`;
    raiz.querySelectorAll("[data-ex-abrir]").forEach((b) => b.addEventListener("click", () => abrirUno(b.dataset.exAbrir)));
    $("#ex-crear").addEventListener("click", nuevo);
    // Aviso de instrucciones manuales precisas (atar una corbata…), mientras se escribe el tema.
    const patron = opciones.patron_instrucciones_manuales ? new RegExp(opciones.patron_instrucciones_manuales) : null;
    const sinTildes = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    $("#ex-nuevo-tema").addEventListener("input", (e) => {
      $("#ex-nuevo-aviso-manual").classList.toggle("hidden", !(patron && patron.test(sinTildes(e.target.value))));
    });
    pintarActual();
  }

  const nombrePaso = (p) => I18N.t(`explainer.paso_${p}`);

  // «Zoom suave» frente a «Imagen a vídeo con IA»: coste, movimiento y dónde se hace, lado a lado.
  function tablaComparar() {
    const fila = (k) => `<tr><th scope="row">${I18N.t(`explainer.comparar_${k}`)}</th><td>${I18N.t(`explainer.comparar_${k}_kenburns`)}</td>
      <td>${I18N.t(`explainer.comparar_${k}_ia`)}</td></tr>`;
    return `<table class="ex-comparar" id="ex-comparar"><caption>${I18N.t("explainer.comparar_titulo")}</caption>
      <thead><tr><th></th><th scope="col">${I18N.t("explainer.anim_kenburns")}</th><th scope="col">${I18N.t("explainer.anim_ia")}</th></tr></thead>
      <tbody>${["coste", "movimiento", "donde"].map(fila).join("")}</tbody></table>`;
  }

  // Fallo de una escena (qué escena, qué paso, por qué) con, si fue el filtro, el reintento con otro modelo.
  function cajaError(err) {
    const alts = (err.alternativas || []).map((m) =>
      `<button type="button" class="btn-gasto" data-reintento="${esc(m.id)}" data-escena="${esc(err.escena)}" data-nombre="${esc(m.nombre)}" data-coste="${m.coste}">${I18N.t("explainer.reintentar_con", { modelo: esc(m.nombre), coste: usd(m.coste) })}</button>`).join("");
    return `<div class="json-error ex-error" role="alert">
      <div>${esc(I18N.t("explainer.error_escena", { n: err.numero, paso: nombrePaso(err.paso), mensaje: err.mensaje || I18N.t("explainer.sin_errores_detalle") }))}</div>
      ${alts ? `<div class="ex-botones">${alts}</div><p class="nota-campo">${I18N.t("explainer.reintentar_nota")}</p>` : ""}
    </div>`;
  }

  function resumenErrores(errores) {
    return `<div class="json-error ex-error" role="alert"><strong>${esc(I18N.t("explainer.errores_titulo", { n: errores.length }))}</strong>
      <ul>${errores.map((x) => `<li>${esc(x.numero
        ? I18N.t("explainer.error_escena", { n: x.numero, paso: nombrePaso(x.paso), mensaje: x.mensaje })
        : I18N.t("explainer.error_global", { paso: nombrePaso(x.paso), mensaje: x.mensaje }))}</li>`).join("")}</ul></div>`;
  }

  // Ajustes propios de la escena, regenerar cada pieza con su coste y versiones anteriores.
  function ajustesEscena(e) {
    const voz = e.voz || actual.voz;
    const modeloVoz = opciones.voces.find((v) => v.id === voz.modelo) || opciones.voces[0];
    const hay = (t) => (e.versiones?.[t]?.lista || []).length;
    const verTipo = (tipo, titulo) => (hay(tipo) ? `
      <div class="ex-versiones"><strong>${titulo}</strong>${e.versiones[tipo].lista.map((v, k) => {
        const activa = v.ruta === e.versiones[tipo].ruta_actual;
        return `<span class="ex-version${activa ? " activa" : ""}">${tipo === "imagen" ? `<img src="${esc(v.url)}" alt="" loading="lazy">`
          : (tipo === "audio" ? `<audio src="${esc(v.url)}" controls preload="none"></audio>` : `<video src="${esc(v.url)}" muted preload="metadata"></video>`)}
          <button type="button" class="mini-btn" data-ex-version="${esc(tipo)}" data-ruta="${esc(v.ruta)}" ${activa ? "disabled" : ""}>${
            activa ? I18N.t("explainer.version_en_uso") : I18N.t("explainer.version_usar", { n: k + 1 })}</button></span>`;
      }).join("")}</div>` : "");
    return `
      <details class="ex-escena-ajustes">
        <summary>${I18N.t("explainer.ajustes_escena")}</summary>
        <div class="ex-fila">
          <div><label>${I18N.t("explainer.imagen_modelo")}</label>
            <select data-campo="imagen_modelo">${opt("", I18N.t("explainer.como_el_explainer"), e.imagen_modelo || "")}${
              (opciones.imagen_modelos || []).map((m) => opt(m.id, `${m.nombre} · $${Number(m.coste).toFixed(3)}`, e.imagen_modelo || "")).join("")}</select></div>
          <div><label>${I18N.t("explainer.video_modelo")}</label>
            <select data-campo="video_modelo">${opt("", I18N.t("explainer.como_el_explainer"), e.video_modelo || "")}${
              opciones.video_modelos.map((m) => opt(m.id, m.nombre || m.id, e.video_modelo || "")).join("")}</select></div>
          <div><label>${I18N.t("explainer.estilo_visual")}</label>
            <select data-campo="estilo_visual">${opt("", I18N.t("explainer.como_el_explainer"), e.estilo_visual || "")}${
              opciones.estilos.map((x) => opt(x, I18N.t(`explainer.estilo_${x}`), e.estilo_visual || "")).join("")}</select></div>
          <div><label>${I18N.t("explainer.duracion_escena")}</label>
            <input type="number" data-campo="duracion_fija" min="0" max="120" step="0.5" value="${e.duracion_fija || 0}"></div>
        </div>
        <div class="ex-fila">
          <div><label>${I18N.t("explainer.voz_modelo")}</label>
            <select data-campo="voz_modelo">${opt("", I18N.t("explainer.como_el_explainer"), e.voz ? e.voz.modelo : "")}${
              opciones.voces.map((v) => opt(v.id, v.nombre, e.voz ? e.voz.modelo : "")).join("")}</select></div>
          <div><label>${I18N.t("explainer.voz")}</label>
            <select data-campo="voz_voz">${modeloVoz.voces.map((x) => opt(x, x, voz.voz)).join("")}</select></div>
          <div><label>${I18N.t("explainer.velocidad")}</label>
            ${Velocidad.campo({ "data-campo": "voz_velocidad" }, voz.velocidad, !e.voz)}</div>
        </div>
        ${e.prompt_final ? `<details><summary>${I18N.t("explainer.prompt_enviado")}</summary><pre class="ex-prompt-final">${esc(e.prompt_final)}</pre></details>` : ""}
        <div class="ex-botones">
          <button type="button" class="btn-gasto" data-ex-regen="voces"><span>${I18N.t("explainer.regenerar_voz")}</span></button>
          <button type="button" class="btn-gasto" data-ex-regen="imagenes"><span>${I18N.t("explainer.regenerar_imagen")}</span></button>
          <button type="button" class="btn-gasto" data-ex-regen="animacion"><span>${I18N.t("explainer.regenerar_animacion")}</span></button>
        </div>
        ${verTipo("imagen", I18N.t("explainer.versiones_imagen"))}${verTipo("audio", I18N.t("explainer.versiones_voz"))}${verTipo("clip", I18N.t("explainer.versiones_clip"))}
      </details>`;
  }

  function filaEscena(e, i) {
    const animSel = [["", I18N.t("explainer.anim_global")], ...opciones.animaciones.map((a) => [a, I18N.t(`explainer.anim_${a}`)])];
    return `
      <div class="ex-escena" data-id="${esc(e.id)}" draggable="true">
        <div class="ex-escena-cab"><span class="ex-asa" title="${esc(I18N.t("explainer.arrastrar"))}" aria-hidden="true">⠿</span>
          <strong>${I18N.t("explainer.escena_n", { n: i + 1 })}</strong>
          <span class="nota-campo">${e.duracion ? `${e.duracion.toFixed(1)} s` : `≈ ${e.duracion_estimada.toFixed(1)} s`}</span>
          ${e.audio && !e.voz_al_dia ? `<span class="chip-aviso">${I18N.t("explainer.voz_desactualizada")}</span>` : ""}
          ${e.imagen && !e.imagen_al_dia ? `<span class="chip-aviso">${I18N.t("explainer.imagen_desactualizada")}</span>` : ""}
          <button type="button" class="mini-btn" data-ex="quitar" aria-label="${I18N.t("explainer.quitar_escena")}" title="${I18N.t("explainer.quitar_escena")}">&times;</button></div>
        <div class="ex-escena-cuerpo">
          <div class="ex-escena-textos">
            <label>${I18N.t("explainer.locucion")}</label>
            <textarea rows="3" data-campo="locucion" maxlength="1200">${esc(e.locucion)}</textarea>
            <label>${I18N.t("explainer.visual")}</label>
            <textarea rows="2" data-campo="visual" maxlength="900">${esc(e.visual)}</textarea>
            <label>${I18N.t("explainer.animacion_escena")}</label>
            <select data-campo="animacion">${animSel.map(([v, t]) => opt(v, t, e.animacion || "")).join("")}</select>
          </div>
          <div class="ex-escena-medios">
            ${e.imagen_url ? `<img src="${esc(e.imagen_url)}" alt="" loading="lazy">` : `<div class="ex-vacio">${I18N.t("explainer.sin_imagen")}</div>`}
            ${e.audio_url ? `<audio src="${esc(e.audio_url)}" controls preload="none"></audio>` : ""}
            ${(e.clip_montaje_url || e.clip_url) ? `<div class="ex-video-escena"><span class="nota-campo">${I18N.t(e.clip_montaje_url ? "explainer.video_escena" : "explainer.video_escena_ia")}</span>
              <video controls playsinline preload="metadata" src="${esc(e.clip_montaje_url || e.clip_url)}"></video></div>` : ""}
          </div>
        </div>
        ${e.visual_en_espanol ? `<p class="aviso-mismatch">${I18N.t("explainer.visual_espanol")}</p>` : ""}
        ${e.error ? cajaError(e.error) : ""}
        ${ajustesEscena(e)}
      </div>`;
  }

  function pintarActual() {
    const cont = $("#ex-principal");
    if (!cont) return;
    if (!actual) {
      cont.innerHTML = `<div class="nota-campo">${I18N.t("explainer.vacio")}</div>`;
      return;
    }
    const a = actual;
    const voz = opciones.voces.find((v) => v.id === a.voz.modelo) || opciones.voces[0];
    const nota = (clave, vars) => `<p class="nota-campo ex-defecto">${I18N.t(clave, vars || {})}</p>`;
    const animIa = opciones.animaciones.includes("ia");
    cont.innerHTML = `
      <div class="ex-cab">
        <input id="ex-titulo" class="ex-titulo" value="${esc(a.titulo)}" maxlength="120" aria-label="${I18N.t("explainer.titulo")}">
        <span class="nota-campo">${I18N.t("explainer.gasto_total", { total: usd(a.gasto?.total) })}</span>
        <button type="button" class="mini-btn" id="ex-borrar">${I18N.t("explainer.borrar")}</button>
      </div>

      <section class="ex-paso panel-crear" id="ex-idea">
        <h3>${I18N.t("explainer.paso_idea")}</h3>
        <label>${I18N.t("explainer.tema")}</label>
        <textarea id="ex-tema" rows="2">${esc(a.tema)}</textarea>
        ${a.aviso_manual ? `<p class="aviso-mismatch" id="ex-aviso-manual" role="alert">${I18N.t("explainer.aviso_manual")}</p>` : ""}
        <div class="ex-fila">
          <div><label>${I18N.t("explainer.formato")}</label>
            <select id="ex-formato">${opciones.formatos.map((f) => opt(f, I18N.t(`explainer.formato_${f === "16:9" ? "horizontal" : "vertical"}`), a.formato)).join("")}</select></div>
          <div><label>${I18N.t("explainer.estilo_visual")}</label>
            <select id="ex-estilo">${opciones.estilos.map((e) => opt(e, I18N.t(`explainer.estilo_${e}`), a.estilo_visual)).join("")}</select></div>
        </div>
        ${nota("explainer.defecto_idea")}
      </section>

      <section class="ex-plan ex-paso panel-crear" id="ex-guion">
        <h3>${I18N.t("explainer.paso_guion")}</h3>
        <p class="nota-campo">${I18N.t("explainer.guion_dos_vias")}</p>
        <div class="ex-fila">
          <label>${I18N.t("explainer.modelo_ia")}</label>
          <select id="ex-modelo-ia">${opciones.modelos_ia.map((m) => opt(m.id, m.nombre, opciones.modelo_ia_defecto)).join("")}</select>
        </div>
        <label>${I18N.t("explainer.instrucciones")}</label>
        <input id="ex-instrucciones" type="text" maxlength="600" placeholder="${I18N.t("explainer.instrucciones_ejemplo")}">
        <button type="button" class="btn-gasto" id="ex-plan"><span>${I18N.t("explainer.escribir_guion")}</span><span class="coste-boton" id="ex-plan-coste">$ ?</span></button>
        <div id="ex-guion-propio">
          <details>
            <summary><strong>${I18N.t("explainer.tengo_guion")}</strong></summary>
            <p class="nota-campo">${I18N.t("explainer.tengo_guion_ayuda")}</p>
            <textarea id="ex-guion-texto" rows="6" placeholder="${esc(I18N.t("explainer.tengo_guion_ejemplo"))}"></textarea>
            <label><input type="checkbox" id="ex-guion-anadir"> ${I18N.t("explainer.tengo_guion_anadir")}</label>
            <div class="ex-botones">
              <button type="button" class="mini-btn" id="ex-guion-dividir">${I18N.t("explainer.dividir_escenas")}</button>
              <button type="button" class="btn-gasto" id="ex-guion-interpretar"><span>${I18N.t("explainer.interpretar_ia")}</span><span class="coste-boton" id="ex-interpretar-coste">$ ?</span></button>
              <button type="button" class="btn-gasto" id="ex-visuales"><span>${I18N.t("explainer.visuales_con_ia")}</span><span class="coste-boton" id="ex-visuales-coste">$ ?</span></button>
            </div>
          </details>
        </div>
      </section>

      <section class="ex-ajustes ex-paso panel-crear" id="ex-ajustes">
        <h3>${I18N.t("explainer.paso_ajustes")}</h3>
        <fieldset class="ex-grupo"><legend>${I18N.t("explainer.grupo_voz")}</legend>
          <div class="ex-fila">
            <div><label>${I18N.t("explainer.voz_modelo")}</label>
              <select id="ex-voz-modelo">${agruparPorGama("voz", opciones.voces.map((v) => ({ id: v.id, html: opt(v.id, `${v.nombre} · $${v.precio_1k.toFixed(2)}/1.000 ${I18N.t("explainer.caracteres")}${v.confirmado ? "" : " *"}`, a.voz.modelo) })))}</select></div>
            <div><label>${I18N.t("explainer.voz")}</label>
              <select id="ex-voz">${voz.voces.map((v) => opt(v, v, a.voz.voz)).join("")}</select></div>
            <div><label>${I18N.t("explainer.velocidad")}</label>
              ${Velocidad.campo({ id: "ex-velocidad" }, a.voz.velocidad)}</div>
          </div>
          ${voz.confirmado ? "" : `<p class="nota-campo">* ${I18N.t("explainer.precio_sin_confirmar")}</p>`}
          ${a.voz.modelo === "elevenlabs-directo" && !opciones.tiene_key_elevenlabs ? `<p class="aviso-mismatch">${I18N.t("explainer.falta_key_elevenlabs")}
            <a href="#" data-guia-key="elevenlabs">${I18N.t("guias.que_es_configurala")}</a></p>` : ""}
          ${nota("explainer.defecto_voz")}
        </fieldset>
        <fieldset class="ex-grupo"><legend>${I18N.t("explainer.grupo_imagenes")}</legend>
          <div class="ex-fila">
            <div><label>${I18N.t("explainer.imagen_modelo")}</label>
              <select id="ex-imagen-modelo">${(opciones.imagen_modelos || []).map((m) =>
                opt(m.id, `${m.nombre} · $${Number(m.coste).toFixed(3)}`, a.imagen_modelo || opciones.modelo_imagen_defecto)).join("")}</select></div>
          </div>
          ${nota("explainer.defecto_imagen")}
        </fieldset>
        <fieldset class="ex-grupo"><legend>${I18N.t("explainer.grupo_animacion")}</legend>
          <div class="ex-fila">
            <div><label>${I18N.t("explainer.animacion")}</label>
              <select id="ex-animacion">${opciones.animaciones.map((m) => opt(m, I18N.t(`explainer.anim_${m}`), a.animacion)).join("")}</select></div>
            <div><label>${I18N.t("explainer.video_modelo")}</label>
              <select id="ex-video-modelo">${opciones.video_modelos.map((m) => opt(m.id, m.nombre || m.id, a.video_modelo)).join("")}</select></div>
            <div><label>${I18N.t("explainer.lipsync_modelo")}</label>
              <select id="ex-lipsync-modelo">${(opciones.lipsync_modelos || []).map((m) => opt(m.id, m.nombre, a.lipsync_modelo)).join("")}</select></div>
          </div>
          <p class="nota-campo">${I18N.t("explainer.nota_animacion_voz")}</p>
          <p class="nota-campo">${I18N.t("explainer.nota_animacion_ia")}</p>
          ${nota("explainer.defecto_animacion")}
        </fieldset>
        <fieldset class="ex-grupo"><legend>${I18N.t("explainer.grupo_musica")}</legend>
          <div class="ex-fila">
            <div><label>${I18N.t("explainer.musica")}</label>
              <select id="ex-musica">${selectorMusica(a.musica)}</select>
              <audio id="ex-musica-prueba" controls preload="none" ${pistaDe(a.musica) ? `src="${esc(pistaDe(a.musica).url)}"` : "hidden"}></audio></div>
            <div><label><input type="checkbox" id="ex-subs" ${a.subtitulos ? "checked" : ""}> ${I18N.t("explainer.subtitulos")}</label></div>
          </div>
          ${nota("explainer.defecto_musica")}
        </fieldset>
      </section>

      <section class="ex-escenas ex-paso" id="ex-escenas">
        <h3>${I18N.t("explainer.paso_escenas")} <span class="nota-campo">${I18N.t("explainer.n_escenas", { n: a.escenas.length })}</span></h3>
        ${a.escenas.map(filaEscena).join("") || `<p class="nota-campo">${I18N.t("explainer.sin_escenas")}</p>`}
        <button type="button" class="mini-btn" id="ex-anadir">${I18N.t("explainer.anadir_escena")}</button>
        <button type="button" class="mini-btn" id="ex-guardar">${I18N.t("explainer.guardar_cambios")}</button>
      </section>

      <section class="ex-acciones ex-paso panel-crear" id="ex-acciones">
        <h3>${I18N.t("explainer.paso_generar")}</h3>
        <fieldset class="ex-grupo ex-anim-eleccion" id="ex-anim-eleccion"><legend>${I18N.t("explainer.anim_elige")}</legend>
          ${opciones.animaciones.map((m) => `<label class="ex-radio"><input type="radio" name="ex-anim" value="${esc(m)}" ${m === a.animacion ? "checked" : ""}>
            <span><strong>${I18N.t(`explainer.anim_${m}`)}</strong> <span class="nota-campo">${I18N.t(`explainer.anim_desc_${m}`)}</span></span></label>`).join("")}
          ${tablaComparar()}
        </fieldset>
        <div id="ex-costes" class="nota-campo">${I18N.t("explainer.calculando")}</div>
        <div class="ex-botones">
          <button type="button" class="btn-gasto" data-gen="voces"><span>${I18N.t("explainer.generar_voces")}</span><span class="coste-boton" data-coste-de="voces">$ ?</span></button>
          <button type="button" class="btn-gasto" data-gen="imagenes"><span>${I18N.t("explainer.generar_imagenes")}</span><span class="coste-boton" data-coste-de="imagenes">$ ?</span></button>
          <button type="button" class="btn-gasto" data-gen="animacion"><span>${I18N.t("explainer.animar_ia")}</span><span class="coste-boton" data-coste-de="animacion">$ ?</span></button>
          <button type="button" class="btn-gasto btn-primario" data-gen="todo"><span>${I18N.t("explainer.todo_automatico")}</span><span class="coste-boton" data-coste-de="todo">$ ?</span></button>
        </div>
        <p class="nota-campo" id="ex-nota-todo">${I18N.t("explainer.nota_todo")}</p>
        <div id="ex-progreso" class="ex-progreso" role="status" aria-live="polite"></div>
        <div id="ex-resultado"></div>
        <label><input type="checkbox" id="ex-regenerar"> ${I18N.t("explainer.regenerar")}</label>
      </section>

      <section class="ex-final ex-paso panel-crear" id="ex-final">
        <h3>${I18N.t("explainer.paso_resultado")}</h3>
        <div class="ex-botones">
          <button type="button" class="btn-primario" id="ex-montar">${I18N.t("explainer.montar_editor")}</button>
          ${a.montaje ? `<button type="button" class="mini-btn" id="ex-abrir-editor">${I18N.t("explainer.abrir_editor")}</button>` : ""}
          ${a.montaje && !a.vista_previa_al_dia ? `<button type="button" class="mini-btn" id="ex-vista-previa">${I18N.t("explainer.ver_montaje_final")}</button>` : ""}
        </div>
        ${a.montaje_desajustado ? `<p class="aviso-mismatch" role="alert">${I18N.t("explainer.montaje_desajustado", { esperado: a.montaje_desajustado.esperado, actual: a.montaje_desajustado.actual })}
          <button type="button" class="mini-btn" id="ex-volver-montar">${I18N.t("explainer.volver_montar")}</button></p>` : ""}
        <p class="nota-campo">${I18N.t("explainer.nota_montar")}</p>
        <div id="ex-montaje-final">${a.vista_previa_url ? `
          <h4>${I18N.t("explainer.montaje_final")}</h4>
          <video class="ex-video-final ${a.formato === "9:16" ? "ex-vertical" : ""}" controls playsinline preload="metadata" src="${esc(a.vista_previa_url)}"></video>
          <p class="nota-campo">${a.vista_previa_al_dia ? I18N.t("explainer.vista_previa_nota") : I18N.t("explainer.vista_previa_vieja")}</p>` : ""}</div>
      </section>`;
    enlazar();
    estimar();
    estimarPlan();
  }

  // ── Música ───────────────────────────────────────────────────
  // Valores del selector: "ninguna", "biblioteca:<id>", "generada:<estilo>" y "archivo" (el subido por el usuario).
  const pistaDe = (m) => (m.fuente === "biblioteca" ? (opciones.biblioteca_musica || []).find((p) => p.id === m.pista) : null);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

  function valorMusica(m) {
    if (m.fuente === "biblioteca" && m.pista) return `biblioteca:${m.pista}`;
    if (m.fuente === "generada") return `generada:${m.estilo}`;
    return m.fuente;
  }

  function selectorMusica(m) {
    const v = valorMusica(m);
    const grupos = (opciones.ambientes_musica || []).map((amb) => {
      const pistas = (opciones.biblioteca_musica || []).filter((p) => p.ambiente === amb);
      return pistas.length
        ? `<optgroup label="${esc(I18N.t(`explainer.musica_amb_${amb}`))}">${pistas.map((p) =>
            opt(`biblioteca:${p.id}`, `${p.titulo} · ${p.autor} (${mmss(p.duracion)})`, v)).join("")}</optgroup>`
        : "";
    }).join("");
    const propio = m.fuente === "archivo" ? opt("archivo", I18N.t("explainer.musica_archivo"), v) : "";
    return `${opt(SIN_MUSICA, I18N.t("explainer.musica_ninguna"), v)}${propio}${grupos}
      <optgroup label="${esc(I18N.t("explainer.musica_grupo_sintetizada"))}">${opciones.musicas.map((e) =>
        opt(`generada:${e}`, I18N.t(`explainer.musica_${e}`), v)).join("")}</optgroup>`;
  }

  function musicaDesdeSelector(valor) {
    if (valor === SIN_MUSICA) return { fuente: SIN_MUSICA };
    if (valor === "archivo") return { fuente: "archivo" };
    const [fuente, resto] = valor.split(/:(.*)/s);
    return fuente === "biblioteca" ? { fuente, pista: resto } : { fuente: "generada", estilo: resto };
  }

  // ── Edición ──────────────────────────────────────────────────
  function leerEscenas() {
    return [...raiz.querySelectorAll(".ex-escena")].map((n) => ({
      id: n.dataset.id,
      locucion: n.querySelector('[data-campo="locucion"]').value,
      visual: n.querySelector('[data-campo="visual"]').value,
      animacion: n.querySelector('[data-campo="animacion"]').value || null,
      imagen_modelo: n.querySelector('[data-campo="imagen_modelo"]')?.value ?? "",
      video_modelo: n.querySelector('[data-campo="video_modelo"]')?.value ?? "",
      estilo_visual: n.querySelector('[data-campo="estilo_visual"]')?.value ?? "",
      duracion_fija: Number(n.querySelector('[data-campo="duracion_fija"]')?.value) || 0,
      voz: n.querySelector('[data-campo="voz_modelo"]')?.value ? {
        modelo: n.querySelector('[data-campo="voz_modelo"]').value,
        voz: n.querySelector('[data-campo="voz_voz"]').value,
        velocidad: Velocidad.leer(n.querySelector('[data-campo="voz_velocidad"]')) } : null,
    }));
  }

  function leerCambios() {
    const m = $("#ex-musica").value;
    return {
      titulo: $("#ex-titulo").value, tema: $("#ex-tema").value, escenas: leerEscenas(),
      voz: { modelo: $("#ex-voz-modelo").value, voz: $("#ex-voz").value, velocidad: Velocidad.leer($("#ex-velocidad")) },
      animacion: $("#ex-animacion").value, subtitulos: $("#ex-subs").checked,
      imagen_modelo: $("#ex-imagen-modelo").value, video_modelo: $("#ex-video-modelo").value,
      lipsync_modelo: $("#ex-lipsync-modelo").value,
      estilo_visual: $("#ex-estilo").value, formato: $("#ex-formato").value,
      musica: musicaDesdeSelector(m),
    };
  }

  // UI-PROMPT: los guardados van de uno en uno (cada uno lee el formulario en el momento de enviar, así lleva lo último escrito) y una pantalla
  // repintada con la respuesta de un guardado anterior no pisa lo que se escribió mientras tanto (antes la escena llegaba como «Fla.» o «A»).
  let colaGuardado = Promise.resolve();
  let versionEdicion = 0;
  async function guardarAhora({ repintar = true } = {}) {
    const v = versionEdicion;
    actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`, json("PUT", leerCambios()));
    if (repintar && v === versionEdicion) pintarActual();
  }
  function guardar(opciones = {}) {
    const turno = colaGuardado.then(() => guardarAhora(opciones));
    colaGuardado = turno.catch(() => {});
    return turno;
  }

  function enlazar() {
    if (!raiz._exEdicion) { raiz._exEdicion = true; raiz.addEventListener("input", () => { versionEdicion++; }); }
    $("#ex-borrar").addEventListener("click", borrar);
    $("#ex-guardar").addEventListener("click", async () => {
      try { await guardar(); msg(I18N.t("explainer.guardado")); } catch (err) { msg(err.message, true); }
    });
    $("#ex-anadir").addEventListener("click", async () => {
      try {
        const e = leerEscenas();
        e.push({ locucion: "", visual: "" });
        actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`, json("PUT", { ...leerCambios(), escenas: e }));
        pintarActual();
      } catch (err) { msg(err.message, true); }
    });
    raiz.querySelectorAll('[data-ex="quitar"]').forEach((b) => b.addEventListener("click", async () => {
      const id = b.closest(".ex-escena").dataset.id;
      try {
        actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`,
          json("PUT", { ...leerCambios(), escenas: leerEscenas().filter((x) => x.id !== id) }));
        pintarActual();
      } catch (err) { msg(err.message, true); }
    }));
    // Cambios de ajustes: se guardan y se vuelve a estimar el coste.
    ["#ex-voz-modelo", "#ex-voz", "#ex-velocidad", "#ex-animacion", "#ex-lipsync-modelo", "#ex-musica", "#ex-subs", "#ex-imagen-modelo",
      "#ex-video-modelo", "#ex-estilo", "#ex-formato"].forEach((s) =>
      $(s).addEventListener("change", async () => {
        try { await guardar({ repintar: ["#ex-voz-modelo", "#ex-estilo", "#ex-formato"].includes(s) }); estimar(); } catch (err) { msg(err.message, true); }
      }));
    raiz.querySelectorAll("[data-guia-key]").forEach((l) => l.addEventListener("click", (ev) => {
      ev.preventDefault();
      abrirGuiaKey(l.dataset.guiaKey);
    }));
    $("#ex-guion-dividir").addEventListener("click", dividirGuionPropio);
    $("#ex-guion-interpretar").addEventListener("click", interpretarGuion);
    $("#ex-guion-texto").addEventListener("input", estimarInterpretar);
    $("#ex-visuales").addEventListener("click", visualesConIa);
    estimarVisuales();
    raiz.querySelectorAll("[data-ex-regen]").forEach((b) => b.addEventListener("click", () =>
      regenerarEscena(b.closest(".ex-escena").dataset.id, b.dataset.exRegen)));
    raiz.querySelectorAll("[data-ex-version]").forEach((b) => b.addEventListener("click", async () => {
      try {
        await guardar({ repintar: false });
        actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}/escenas/${encodeURIComponent(b.closest(".ex-escena").dataset.id)}/version`,
          json("PUT", { tipo: b.dataset.exVersion, ruta: b.dataset.ruta }));
        pintarActual();
        msg(I18N.t("explainer.version_elegida"));
      } catch (err) { msg(err.message, true); }
    }));
    activarArrastre();
    $("#ex-musica").addEventListener("change", () => {  // vista previa de la pista elegida
      const pista = pistaDe(musicaDesdeSelector($("#ex-musica").value));
      const audio = $("#ex-musica-prueba");
      audio.pause();
      if (pista) { audio.src = pista.url; audio.hidden = false; } else { audio.removeAttribute("src"); audio.hidden = true; }
    });
    raiz.querySelectorAll(".ex-escena textarea, .ex-escena select, .ex-escena input").forEach((c) => c.addEventListener("change", async () => {
      try { await guardar({ repintar: true }); } catch (err) { msg(err.message, true); }
    }));
    Voz.selector($("#ex-voz-modelo"), $("#ex-voz"), { actual: actual.voz });
    Voz.muestraEn($("#ex-voz-modelo"), $("#ex-voz"), { idioma: actual.idioma });
    // Voz propia de cada escena: «Escuchar» solo cuando la escena tiene motor propio (si no, usa la del Explainer).
    raiz.querySelectorAll(".ex-escena").forEach((n) => {
      const m = n.querySelector('[data-campo="voz_modelo"]');
      const v = n.querySelector('[data-campo="voz_voz"]');
      const suya = actual.escenas.find((x) => x.id === n.dataset.id)?.voz;
      if (m && v) Voz.selector(m, v, { actual: suya || { modelo: actual.voz.modelo, voz: actual.voz.voz } });
      if (m && v && m.value) Voz.muestraEn(m, v, { idioma: actual.idioma });
    });
    $("#ex-plan").addEventListener("click", escribirGuion);
    $("#ex-modelo-ia").addEventListener("change", estimarPlan);
    raiz.querySelectorAll("[data-gen]").forEach((b) => b.addEventListener("click", () => generar(b.dataset.gen)));
    raiz.querySelectorAll("[data-reintento]").forEach((b) => b.addEventListener("click", () =>
      reintentarImagen(b.dataset.escena, b.dataset.reintento, b.dataset.nombre, Number(b.dataset.coste))));
    $("#ex-montar").addEventListener("click", montarEditor);
    $("#ex-volver-montar")?.addEventListener("click", montarEditor);
    $("#ex-vista-previa")?.addEventListener("click", verMontajeFinal);
    // Elegir la animación antes de lanzar: es el mismo ajuste que el selector de «Ajustes», sin duplicar la lógica.
    raiz.querySelectorAll('input[name="ex-anim"]').forEach((r) => r.addEventListener("change", () => {
      const sel = $("#ex-animacion");
      sel.value = r.value;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }));
    $("#ex-animacion").addEventListener("change", () => {
      raiz.querySelectorAll('input[name="ex-anim"]').forEach((r) => { r.checked = r.value === $("#ex-animacion").value; });
    });
    if (progresoVisible) pintarProgreso(progresoVisible);
    $("#ex-abrir-editor")?.addEventListener("click", () => abrirEditor(actual.montaje));
    $("#ex-regenerar").addEventListener("change", estimar);
  }

  function abrirEditor(m) {
    if (!m?.id) return;
    const partes = ["montaje", m.proyecto || "_sueltos", m.id];
    fijarRuta(partes);
    abrirRuta(partes);
  }

  // ── Costes ───────────────────────────────────────────────────
  let estCache = null;

  function pasosDe(clave) {
    return clave === "todo" ? ["voces", "imagenes", "animacion"] : [clave];
  }

  async function estimar() {
    if (!actual || !raiz) return;
    const token = ++tokenEst;
    try {
      const regenerar = !!$("#ex-regenerar")?.checked;
      const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/estimar`,
        json("POST", { pasos: ["voces", "imagenes", "animacion"], regenerar }));
      if (token !== tokenEst || !raiz) return;
      estCache = e;
      const p = e.por_paso;
      raiz.querySelectorAll("[data-coste-de]").forEach((c) => {
        const k = c.dataset.costeDe;
        c.textContent = usd(k === "todo" ? e.coste_total : p[k]);
      });
      const caja = $("#ex-costes");
      if (caja) {
        caja.textContent = I18N.t("explainer.resumen_costes", {
          voces: usd(p.voces), imagenes: usd(p.imagenes), animacion: usd(p.animacion), total: usd(e.coste_total),
          duracion: e.duracion_estimada });
      }
      const sinEscenas = !actual.escenas.length;
      raiz.querySelectorAll("[data-gen]").forEach((b) => { b.disabled = ocupado || sinEscenas; });
    } catch (err) {
      const caja = $("#ex-costes");
      if (caja) caja.textContent = err.message;
    }
  }

  async function estimarPlan() {
    if (!actual || !raiz) return;
    try {
      const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/plan/estimar`,
        json("POST", { modelo: $("#ex-modelo-ia")?.value }));
      const c = $("#ex-plan-coste");
      if (c) { c.textContent = usd(e.coste); c.dataset.coste = e.coste; c.dataset.maximo = e.maximo; }
    } catch (err) { /* sin estimación */ }
  }

  // ── Acciones que gastan ──────────────────────────────────────
  async function lanzar(boton, mensajeConfirmar, coste, url, cuerpo, etiquetaJob) {
    if (ocupado) return null;
    ocupado = true;
    raiz.querySelectorAll("button.btn-gasto, #ex-montar").forEach((b) => { b.disabled = true; });
    let sondeo = null;
    try {
      const ok = await confirmarGasto(mensajeConfirmar, coste);
      if (!ok) return null;
      msg(I18N.t("explainer.generando"));
      const idExplainer = actual.id;
      const r = await api(url, json("POST", cuerpo));
      if (url.endsWith("/generar")) {
        // Progreso por paso y por escena con tiempo estimado (se consulta mientras trabaja el job).
        const consultar = async () => {
          try {
            const p = await api(`/api/explainer/${encodeURIComponent(idExplainer)}/progreso`);
            if (actual?.id === idExplainer) pintarProgreso(p);
          } catch (e) { /* sin progreso: sigue el aviso general */ }
        };
        consultar();
        sondeo = setInterval(consultar, 1500);
      }
      const job = await esperarJob(r.job_id, etiquetaJob);
      return job.resultado;
    } finally {
      if (sondeo) {
        clearInterval(sondeo);
        try { pintarProgreso(await api(`/api/explainer/${encodeURIComponent(actual.id)}/progreso`)); } catch (e) { /* nada */ }
      }
      ocupado = false;
      raiz?.querySelectorAll("button.btn-gasto, #ex-montar").forEach((b) => { b.disabled = false; });
    }
  }

  // ── Progreso: pasos numerados, escenas hechas/total y tiempo ────────────
  let progresoVisible = null;
  const mmssTiempo = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

  function pintarProgreso(p) {
    progresoVisible = p && p.pasos?.length ? p : null;
    const caja = $("#ex-progreso");
    if (!caja) return;
    if (!progresoVisible) { caja.innerHTML = ""; return; }
    const nombre = (c) => I18N.t(`explainer.prog_${c}`);
    const filas = p.pasos.map((x, i) => {
      const estado = x.estado === "hecho" ? "ok" : x.estado === "en_curso" ? "curso" : x.total === 0 && x.estado !== "pendiente" ? "omitido" : x.estado;
      const detalle = x.total === 0
        ? (x.clave === "animacion" ? I18N.t("explainer.prog_sin_ia") : I18N.t("explainer.prog_nada"))
        : I18N.t("explainer.prog_cuenta", { hechas: x.hechas, total: x.total }) + (x.errores ? ` · ${I18N.t("explainer.prog_errores", { n: x.errores })}` : "");
      const pct = x.total ? Math.round((100 * x.hechas) / x.total) : (estado === "ok" || estado === "omitido" ? 100 : 0);
      return `<li class="ex-prog-paso ex-prog-${estado}"><span class="ex-prog-n">${i + 1}</span>
        <span class="ex-prog-nombre">${esc(nombre(x.clave))}</span><span class="ex-prog-detalle">${esc(detalle)}</span>
        <progress max="100" value="${pct}"></progress></li>`;
    }).join("");
    const zoom = p.animaciones_ia === 0 && p.animaciones_locales > 0
      ? `<p class="aviso-mismatch ex-prog-zoom">${I18N.t("explainer.prog_zoom_local", { n: p.animaciones_locales })}</p>` : "";
    const tiempo = p.activo
      ? I18N.t("explainer.prog_tiempo", { transcurrido: mmssTiempo(p.transcurrido_s), restante: p.restante_s > 90 ? `≈ ${Math.round(p.restante_s / 60)} min` : `≈ ${Math.max(5, Math.round(p.restante_s / 5) * 5)} s` })
      : I18N.t("explainer.prog_total", { transcurrido: mmssTiempo(p.transcurrido_s) });
    caja.innerHTML = `<ol class="ex-prog">${filas}</ol>${zoom}<p class="nota-campo ex-prog-tiempo">${tiempo}</p>`;
  }

  async function escribirGuion() {
    try {
      await guardar({ repintar: false });
      const m = $("#ex-modelo-ia").value;
      const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/plan/estimar`, json("POST", { modelo: m }));
      if (actual.escenas.some((x) => x.audio || x.imagen)) {
        if (!(await confirmarAccion(I18N.t("explainer.confirmar_reemplazar_guion")))) return;
      }
      const res = await lanzar($("#ex-plan"), I18N.t("explainer.confirmar_guion", { modelo: e.modelo_nombre, coste: usd(e.coste) }),
        e.maximo, `/api/explainer/${encodeURIComponent(actual.id)}/plan`,
        { modelo: m, instrucciones: $("#ex-instrucciones").value }, I18N.t("explainer.etiqueta_guion"));
      if (!res) return;
      actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`);
      pintarActual();
      msg(I18N.t("explainer.guion_listo", { n: actual.escenas.length, coste: usd(res.coste_total) }));
    } catch (err) { msg(err.message, true); }
  }

  // ── Guion propio, descripciones visuales y regenerar por escena ──
  async function dividirGuionPropio() {
    try {
      await guardar({ repintar: false });
      if (actual.escenas.some((x) => x.audio || x.imagen) && !$("#ex-guion-anadir").checked) {
        if (!(await confirmarAccion(I18N.t("explainer.confirmar_reemplazar_guion")))) return;
      }
      actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}/guion/propio`,
        json("POST", { texto: $("#ex-guion-texto").value, anadir: $("#ex-guion-anadir").checked }));
      pintarActual();
      const ign = actual.metadatos_ignorados || [];
      msg(I18N.t("explainer.guion_dividido", { n: actual.escenas.length })
        + (ign.length ? " " + I18N.t("explainer.metadatos_no_leidos", { lista: ign.join(", ") }) : ""));
    } catch (err) { msg(err.message, true); }
  }

  let estTimer = null;
  function estimarInterpretar() {
    clearTimeout(estTimer);
    estTimer = setTimeout(async () => {
      const t = $("#ex-guion-texto")?.value || "";
      const c = $("#ex-interpretar-coste");
      if (!c) return;
      if (!t.trim()) { c.textContent = "$ ?"; delete c.dataset.coste; return; }
      try {
        const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/guion/interpretar/estimar`,
          json("POST", { texto: t, modelo: $("#ex-modelo-ia")?.value }));
        c.textContent = usd(e.coste); c.dataset.coste = e.coste; c.dataset.maximo = e.maximo;
      } catch (err) { /* sin estimación */ }
    }, 400);
  }

  // «Tengo mi guion» con IA: separa locución, visual, texto en pantalla y metadatos; pregunta por el idioma si no coincide.
  async function interpretarGuion() {
    try {
      const texto = $("#ex-guion-texto").value;
      if (!texto.trim()) { msg(I18N.t("explainer.pega_guion"), true); return; }
      await guardar({ repintar: false });
      const anadir = $("#ex-guion-anadir").checked;
      if (actual.escenas.some((x) => x.audio || x.imagen) && !anadir) {
        if (!(await confirmarAccion(I18N.t("explainer.confirmar_reemplazar_guion")))) return;
      }
      const m = $("#ex-modelo-ia").value;
      const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/guion/interpretar/estimar`, json("POST", { texto, modelo: m }));
      let traducir = null;
      if (e.difiere) {
        const bajo = (x) => (I18N.idioma === "es" ? x.toLowerCase() : x);  // «español», «inglés» en minúscula en medio de la frase
        const nombres = { es: bajo(I18N.t("explainer.idioma_es")), en: bajo(I18N.t("explainer.idioma_en")) };
        const r = await elegirOpcion({
          titulo: I18N.t("explainer.idioma_difiere_titulo"),
          cuerpo: I18N.t("explainer.idioma_difiere", { guion: nombres[e.idioma_guion], locucion: nombres[e.idioma_locucion] }),
          botones: [
            { texto: I18N.t("explainer.cancelar"), valor: false, clase: "dlg-btn-cancelar" },
            { texto: I18N.t("explainer.mantener_idioma", { idioma: nombres[e.idioma_guion] }), valor: "mantener", clase: "dlg-btn-ok" },
            { texto: I18N.t("explainer.traducir_a", { idioma: nombres[e.idioma_locucion] }), valor: "traducir", clase: "dlg-btn-ok" },
          ], focoInicial: 2,
        });
        if (!r) return;
        traducir = r === "traducir";
      }
      const res = await lanzar($("#ex-guion-interpretar"),
        I18N.t("explainer.confirmar_interpretar", { modelo: e.modelo_nombre, coste: usd(e.coste) }), e.maximo,
        `/api/explainer/${encodeURIComponent(actual.id)}/guion/interpretar`, { texto, modelo: m, anadir, traducir },
        I18N.t("explainer.etiqueta_interpretar"));
      if (!res) return;
      actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`);
      pintarActual();
      msg(I18N.t("explainer.guion_interpretado", { n: actual.escenas.length, coste: usd(res.coste_total) }));
    } catch (err) { msg(err.message, true); }
  }

  // Antes de generar voces: nada vacío, sin marcas de tiempo, etiquetas ni emojis, y en el idioma elegido.
  // Devuelve { seguir, omitir } (omitir = sigue pese a los avisos).
  async function revisarLocucion(pasos, escenas) {
    if (!pasos.includes("voces")) return { seguir: true, omitir: false };
    const v = await api(`/api/explainer/${encodeURIComponent(actual.id)}/validar-voces`);
    const avisos = v.avisos.filter((a) => !escenas || escenas.includes(a.escena));
    if (!avisos.length) return { seguir: true, omitir: false };
    const limpiables = avisos.some((a) => a.problemas.some((p) => p !== "idioma"));
    const hayIdioma = avisos.some((a) => a.problemas.includes("idioma"));
    const lista = avisos.slice(0, 8).map((a) => `• ${I18N.t("explainer.escena")} ${a.numero}: ${a.problemas.map((p) => v.mensajes[p]).join(", ")}`).join("\n")
      + (avisos.length > 8 ? "\n…" : "");
    const cuerpo = `${I18N.t("explainer.revision_voz_intro")}\n\n${lista}\n\n`
      + (limpiables ? I18N.t("explainer.revision_voz_limpiar") : "")
      + (hayIdioma ? ` ${I18N.t("explainer.revision_voz_idioma", { idioma: (I18N.idioma === "es" ? (x) => x.toLowerCase() : (x) => x)(actual.idioma === "es" ? I18N.t("explainer.idioma_es") : I18N.t("explainer.idioma_en")) })}` : "");
    const botones = [{ texto: I18N.t("explainer.cancelar"), valor: false, clase: "dlg-btn-cancelar" },
      { texto: I18N.t("explainer.seguir_sin_limpiar"), valor: "omitir", clase: "dlg-btn-ok" }];
    if (limpiables) botones.push({ texto: I18N.t("explainer.limpiar_y_seguir"), valor: "limpiar", clase: "dlg-btn-ok" });
    const r = await elegirOpcion({ titulo: I18N.t("explainer.revision_voz_titulo"), cuerpo, botones, focoInicial: botones.length - 1 });
    if (!r) return { seguir: false, omitir: false };
    if (r === "limpiar") {
      actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}/locuciones/limpiar`, json("POST", {}));
      pintarActual();
      const resto = (await api(`/api/explainer/${encodeURIComponent(actual.id)}/validar-voces`)).avisos.filter((a) => !escenas || escenas.includes(a.escena));
      return { seguir: true, omitir: resto.length > 0 };  // lo que queda (p. ej. el idioma) ya se avisó
    }
    return { seguir: true, omitir: true };
  }

  async function estimarVisuales() {
    if (!actual || !raiz) return;
    try {
      const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/visuales/estimar`, json("POST", { modelo: $("#ex-modelo-ia")?.value }));
      const c = $("#ex-visuales-coste");
      if (c) { c.textContent = e.escenas ? usd(e.coste) : "—"; c.dataset.coste = e.coste; c.dataset.maximo = e.maximo; }
      const b = $("#ex-visuales");
      if (b) Bloqueos.explicar(b, ocupado ? I18N.t("bloqueos.explainer_ocupado") : !e.escenas ? I18N.t("bloqueos.explainer_sin_escenas") : "");
    } catch (err) { /* sin estimación */ }
  }

  async function visualesConIa() {
    try {
      await guardar({ repintar: false });
      const m = $("#ex-modelo-ia").value;
      const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/visuales/estimar`, json("POST", { modelo: m }));
      if (!e.escenas) { msg(I18N.t("explainer.visuales_ya"), false); return; }
      const res = await lanzar($("#ex-visuales"), I18N.t("explainer.confirmar_visuales", { n: e.escenas, modelo: e.modelo_nombre, coste: usd(e.coste) }),
        e.maximo, `/api/explainer/${encodeURIComponent(actual.id)}/visuales`, { modelo: m }, I18N.t("explainer.etiqueta_visuales"));
      if (!res) return;
      actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`);
      pintarActual();
      msg(I18N.t("explainer.visuales_listos", { coste: usd(res.coste_total) }));
    } catch (err) { msg(err.message, true); }
  }

  // Regenera UNA pieza de UNA escena (versión nueva; la anterior queda en «Versiones»).
  async function regenerarEscena(escenaId, paso) {
    try {
      await guardar({ repintar: false });
      const rev = await revisarLocucion([paso], [escenaId]);
      if (!rev.seguir) return;
      const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/estimar`,
        json("POST", { pasos: [paso], escenas: [escenaId], regenerar: true }));
      if (paso === "animacion" && e.por_paso.animacion === 0) { msg(I18N.t("explainer.nada_que_animar")); return; }
      const res = await lanzar(null, I18N.t("explainer.confirmar_regenerar_escena", {
        paso: I18N.t(`explainer.paso_${paso}`), coste: usd(e.coste_total) }), e.coste_total,
      `/api/explainer/${encodeURIComponent(actual.id)}/generar`, { pasos: [paso], escenas: [escenaId], regenerar: true, omitir_avisos: rev.omitir },
      I18N.t("explainer.etiqueta_generar"));
      if (!res) return;
      actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`);
      pintarActual();
      mostrarResultado(res);
    } catch (err) { msg(err.message, true); }
  }

  // Arrastrar escenas para reordenarlas (se guarda el orden nuevo).
  function activarArrastre() {
    let origen = null;
    raiz.querySelectorAll(".ex-escena").forEach((n) => {
      n.addEventListener("dragstart", (ev) => {
        if (ev.target.closest("textarea, input, select, audio, video")) { ev.preventDefault(); return; }
        origen = n;
        n.classList.add("arrastrando");
        ev.dataTransfer.effectAllowed = "move";
        ev.dataTransfer.setData("text/plain", n.dataset.id);
      });
      n.addEventListener("dragend", () => { n.classList.remove("arrastrando"); raiz.querySelectorAll(".ex-sobre").forEach((x) => x.classList.remove("ex-sobre")); });
      n.addEventListener("dragover", (ev) => { if (origen && origen !== n) { ev.preventDefault(); n.classList.add("ex-sobre"); } });
      n.addEventListener("dragleave", () => n.classList.remove("ex-sobre"));
      n.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        n.classList.remove("ex-sobre");
        if (!origen || origen === n) return;
        const antes = ev.clientY < n.getBoundingClientRect().top + n.offsetHeight / 2;
        n.parentNode.insertBefore(origen, antes ? n : n.nextSibling);
        origen = null;
        try {
          actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`, json("PUT", { ...leerCambios() }));
          pintarActual();
          msg(I18N.t("explainer.orden_guardado"));
        } catch (err) { msg(err.message, true); }
      });
    });
  }

  async function reintentarImagen(escenaId, modelo, nombre, coste) {
    try {
      await guardar({ repintar: false });
      const res = await lanzar(null, I18N.t("explainer.confirmar_reintento", { modelo: nombre }), coste,
        `/api/explainer/${encodeURIComponent(actual.id)}/generar`,
        { pasos: ["imagenes"], escenas: [escenaId], imagen_modelo: modelo }, I18N.t("explainer.etiqueta_generar"));
      if (!res) return;
      actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`);
      pintarActual();
      mostrarResultado(res);
    } catch (err) { msg(err.message, true); }
  }

  function mostrarResultado(res) {
    const n = (res.errores || []).length;
    msg(n ? I18N.t("explainer.generado_con_errores", { n, coste: usd(res.coste_total) })
      : I18N.t("explainer.generado", { coste: usd(res.coste_total) }), n > 0);
    const caja = $("#ex-resultado");
    if (caja) {
      const partes = [];
      if (n) partes.push(resumenErrores(res.errores));
      if (res.montaje_error) partes.push(`<div class="json-error ex-error" role="alert">${esc(res.montaje_error)}</div>`);
      caja.innerHTML = partes.join("");
    }
  }

  async function generar(clave) {
    try {
      await guardar({ repintar: false });
      const regenerar = !!$("#ex-regenerar")?.checked;
      const pasos = pasosDe(clave);
      const rev = await revisarLocucion(pasos, null);
      if (!rev.seguir) return;
      const e = await api(`/api/explainer/${encodeURIComponent(actual.id)}/estimar`, json("POST", { pasos, regenerar }));
      if (clave === "animacion" && e.por_paso.animacion === 0) { msg(I18N.t("explainer.nada_que_animar")); return; }
      if (e.coste_total === 0 && clave !== "todo") { msg(I18N.t("explainer.nada_pendiente")); return; }
      const res = await lanzar(null, I18N.t("explainer.confirmar_generar", {
        pasos: pasos.filter((p) => e.por_paso[p] > 0).map((p) => I18N.t(`explainer.paso_${p}`)).join(", "), coste: usd(e.coste_total) }),
        e.coste_total, `/api/explainer/${encodeURIComponent(actual.id)}/generar`,
        { pasos, regenerar, montar: clave === "todo", omitir_avisos: rev.omitir }, I18N.t("explainer.etiqueta_generar"));
      if (!res) return;
      actual = res.explainer ? await api(`/api/explainer/${encodeURIComponent(actual.id)}`) : actual;
      pintarActual();
      mostrarResultado(res);
      // «Todo automático» deja el resultado a la vista aquí mismo (escenas y montaje final); el editor se abre con su botón.
      if (clave === "todo" && res.montaje) $("#ex-final")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) { msg(err.message, true); }
  }

  async function verMontajeFinal() {
    const b = $("#ex-vista-previa");
    if (ocupado || !b) return;
    b.disabled = true;
    msg(I18N.t("explainer.preparando_vista_previa"));
    try {
      actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}/vista-previa`, json("POST", {}));
      pintarActual();
      msg(I18N.t("explainer.vista_previa_lista"));
    } catch (err) {
      msg(err.message, true);
      b.disabled = false;
    }
  }

  async function montarEditor() {
    if (ocupado) return;
    const b = $("#ex-montar");
    b.disabled = true;
    try {
      await guardar({ repintar: false });
      // 1.32.1: si faltan voces o imágenes se ofrece generarlas (con su coste) en vez de fallar.
      const pasos = ["voces", "imagenes"];
      const falta = await api(`/api/explainer/${encodeURIComponent(actual.id)}/estimar`, json("POST", { pasos, regenerar: false }));
      if (falta.coste_total > 0 || pasos.some((p) => falta.por_paso[p] > 0)) {
        const res = await lanzar(null, I18N.t("explainer.confirmar_montar_generar", { coste: usd(falta.coste_total) }), falta.coste_total,
          `/api/explainer/${encodeURIComponent(actual.id)}/generar`, { pasos, regenerar: false, montar: false, omitir_avisos: true },
          I18N.t("explainer.etiqueta_generar"));
        if (!res) return;
        actual = await api(`/api/explainer/${encodeURIComponent(actual.id)}`);
        pintarActual();
      }
      const r = await api(`/api/explainer/${encodeURIComponent(actual.id)}/montar`, json("POST", {}));
      actual = r.explainer;
      msg(I18N.t("explainer.montado", { clips: r.clips, duracion: r.duracion.toFixed(1) }));
      abrirEditor(actual.montaje);
    } catch (err) {
      msg(err.message, true);
    } finally {
      b.disabled = false;
    }
  }

  return { montar };
})();
