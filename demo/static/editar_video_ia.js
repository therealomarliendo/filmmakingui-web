// ──────────────────────────────────────────────
// Transformar vídeo → «Editar vídeo» (1.33.1): edición de un vídeo con IA vía Higgsfield (Kling O3 / Omni / 4.0 / 4.0 Flash y
// Genjutsu Restyle / Light) con vídeo + prompt + imágenes de referencia. Backend: /api/editar-video/ia* (app.py) y
// editar_video_ia.py, que valida y calcula el coste: este panel solo lo muestra. La API de Higgsfield no da precios: mientras no haya
// una generación real del modelo el coste sale «por medir» y se pide confirmar expresamente. Llamado desde renderPanelEditarVideo.
// ──────────────────────────────────────────────

let evEstado = null;

function evModelo() {
  return evEstado?.modelos.find((m) => m.id === evEstado.modelo);
}

async function renderPanelEditarVideoIA(panel) {
  evEstado = { modelos: [], modelo: null, video: null, validacion: null };
  panel.innerHTML = `<p class="cargando">${I18N.t("app.mostrarEditarVideo.cargando")}</p>`;
  let datos;
  try {
    datos = await fetchJson("/api/editar-video/ia/modelos");
    if (!panel.isConnected || document.querySelector("#editar-video-tabs .tab-btn.active")?.dataset.modo !== "editarIA") return;
  } catch (err) {
    panel.innerHTML = `<p class="vacio">${I18N.t("app.EDITAR_VIDEO_MODOS.ia_error_carga", { message: escapeHtml(err.message) })}</p>`;
    return;
  }
  evEstado.modelos = datos.modelos;
  evEstado.modelo = (datos.modelos.find((m) => m.default) || datos.modelos[0]).id;
  const opcion = (m) => `<option value="${escapeHtml(m.id)}" ${m.id === evEstado.modelo ? "selected" : ""}>${escapeHtml(m.titulo)} — ${
    m.por_medir ? I18N.t("app.EDITAR_VIDEO_MODOS.ia_coste_por_medir") : `${fmtUsd(m.precio_segundo)}/s`}</option>`;
  panel.innerHTML = `
    <p class="nota-orientacion-proyecto">${escapeHtml(EDITAR_VIDEO_MODOS.editarIA.etiqueta)}: ${escapeHtml(EDITAR_VIDEO_MODOS.editarIA.descripcion)}</p>
    ${datos.higgsfield_configurado ? "" : `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("app.renderPanelEditarVideo.aviso")}</span> ${I18N.t("app.EDITAR_VIDEO_MODOS.ia_sin_key")}</p>`}
    <form id="form-editar-ia" class="panel-crear">
      <label for="ev-ia-modelo">${I18N.t("app.EDITAR_VIDEO_MODOS.ia_modelo")}</label>
      <select id="ev-ia-modelo">
        <optgroup label="${I18N.t("app.EDITAR_VIDEO_MODOS.ia_grupo_kling")}">${datos.modelos.filter((m) => m.grupo === "kling").map(opcion).join("")}</optgroup>
        <optgroup label="MAGI-2">${datos.modelos.filter((m) => m.grupo === "magi").map(opcion).join("")}</optgroup>
        <optgroup label="${I18N.t("app.EDITAR_VIDEO_MODOS.ia_grupo_genjutsu")}">${datos.modelos.filter((m) => m.grupo === "genjutsu").map(opcion).join("")}</optgroup>
      </select>
      <p class="ayuda-campo" id="ev-ia-desc"></p>
      <div id="ev-ia-avisos"></div>

      <label for="ev-ia-video">${I18N.t("app.EDITAR_VIDEO_MODOS.ia_video")}</label>
      <input type="file" id="ev-ia-video" accept="video/*,.mp4,.mov,.webm,.m4v">
      <p class="estado-linea" id="ev-ia-duracion"></p>

      <label for="ev-ia-prompt">${I18N.t("app.EDITAR_VIDEO_MODOS.ia_prompt")}</label>
      <textarea id="ev-ia-prompt" placeholder="${I18N.t("app.EDITAR_VIDEO_MODOS.ia_prompt_ejemplo")}"></textarea>

      <div id="ev-ia-campo-refs">
        <label for="ev-ia-refs" id="ev-ia-refs-etiqueta"></label>
        <input type="file" id="ev-ia-refs" accept="image/*" multiple>
      </div>

      <div id="ev-ia-campo-resolucion">
        <label for="ev-ia-resolucion">${I18N.t("app.EDITAR_VIDEO_MODOS.ia_resolucion")}</label>
        <select id="ev-ia-resolucion"></select>
      </div>

      <label class="casilla-sonido hidden" id="ev-ia-campo-sonido"><input type="checkbox" id="ev-ia-sonido" checked> ${I18N.t("app.EDITAR_VIDEO_MODOS.ia_con_sonido")}</label>

      <p class="ayuda-campo" id="ev-ia-sin-confirmar"></p>
      <p class="estado-linea" id="ev-ia-validacion"></p>
      <button type="submit" class="mini-btn btn-gasto btn-primary" id="ev-ia-generar" ${datos.higgsfield_configurado ? "" : "disabled"}>${I18N.t("app.EDITAR_VIDEO_MODOS.ia_generar")}</button>
      <p class="estado-linea" id="ev-ia-estado"></p>
    </form>`;
  document.getElementById("ev-ia-modelo").addEventListener("change", (e) => { evEstado.modelo = e.target.value; evActualizarModelo(); });
  document.getElementById("ev-ia-video").addEventListener("change", evElegirVideo);
  document.getElementById("ev-ia-prompt").addEventListener("input", evValidar);
  document.getElementById("ev-ia-refs").addEventListener("change", evValidar);
  document.getElementById("ev-ia-resolucion").addEventListener("change", evValidar);
  document.getElementById("form-editar-ia").addEventListener("submit", evEnviar);
  evActualizarModelo();
}

function evActualizarModelo() {
  const m = evModelo();
  document.getElementById("ev-ia-desc").textContent = m.descripcion;
  document.getElementById("ev-ia-avisos").innerHTML = (m.avisos || []).filter((a) => !/^Coste por medir/i.test(a)).map((a) => `<p class="nota-campo">${escapeHtml(a)}</p>`).join("");
  const refs = document.getElementById("ev-ia-campo-refs");
  refs.classList.toggle("hidden", m.referencias === "ninguna");
  document.getElementById("ev-ia-refs-etiqueta").textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_referencias") + " "
    + (m.referencias === "obligatorias" ? I18N.t("app.EDITAR_VIDEO_MODOS.ia_obligatorias") : I18N.t("app.EDITAR_VIDEO_MODOS.ia_opcionales"));
  const res = document.getElementById("ev-ia-resolucion");
  // Kling O3: la calidad es un modo (std, pro, 4k), no una resolución; se muestra con su nombre.
  const nombresCalidad = { std: I18N.t("app.EDITAR_VIDEO_MODOS.ia_calidad_std"), pro: I18N.t("app.EDITAR_VIDEO_MODOS.ia_calidad_pro"), "4k": I18N.t("app.EDITAR_VIDEO_MODOS.ia_calidad_4k") };
  document.querySelector('label[for="ev-ia-resolucion"]').textContent = I18N.t(m.calidad_es_modo ? "app.EDITAR_VIDEO_MODOS.ia_calidad" : "app.EDITAR_VIDEO_MODOS.ia_resolucion");
  res.innerHTML = `<option value="">${I18N.t("app.EDITAR_VIDEO_MODOS.ia_resolucion_auto")}</option>` + (m.resoluciones || []).map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(m.calidad_es_modo ? (nombresCalidad[r] || r) : r)}</option>`).join("");
  document.getElementById("ev-ia-campo-resolucion").classList.toggle("hidden", !(m.resoluciones || []).length);
  document.getElementById("ev-ia-campo-sonido").classList.toggle("hidden", !m.sonido);
  document.getElementById("ev-ia-sin-confirmar").textContent = (m.campos_sin_confirmar || []).length
    ? I18N.t("app.EDITAR_VIDEO_MODOS.ia_sin_confirmar", { campos: m.campos_sin_confirmar.join(", ") }) : "";
  evValidar();
}

async function evElegirVideo() {
  const archivo = document.getElementById("ev-ia-video").files[0];
  const dur = document.getElementById("ev-ia-duracion");
  evEstado.video = null;
  if (!archivo) { dur.textContent = ""; evValidar(); return; }
  dur.textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_leyendo");
  try {
    const fd = new FormData();
    fd.append("video", archivo);
    const r = await fetch("/api/videos/info", { method: "POST", body: fd });
    const d = await r.json();
    if (!r.ok) throw new Error(d.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
    evEstado.video = { archivo, info: d.info, tamano: d.tamano, extension: d.extension };
    dur.textContent = d.info?.duracion ? `${archivo.name} · ${d.info.duracion.toFixed(1)} s` : archivo.name;
  } catch (err) {
    dur.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
  }
  evValidar();
}

async function evValidar() {
  const m = evModelo();
  const caja = document.getElementById("ev-ia-validacion");
  const boton = document.getElementById("ev-ia-generar");
  if (!caja || !m) return;
  const v = evEstado.video;
  if (!v?.info?.duracion) { evEstado.validacion = null; caja.textContent = ""; return; }
  const q = new URLSearchParams({
    modelo: m.id, duracion: String(v.info.duracion), tamano: String(v.tamano || 0), extension: v.extension || "",
    referencias: String(document.getElementById("ev-ia-refs").files.length), prompt: document.getElementById("ev-ia-prompt").value,
    resolucion: document.getElementById("ev-ia-resolucion").value,
  });
  try {
    const val = await fetchJson(`/api/editar-video/ia/validar?${q}`);
    evEstado.validacion = val;
    const coste = val.coste == null ? I18N.t("app.EDITAR_VIDEO_MODOS.ia_coste_por_medir") : `≈ ${fmtUsd(val.coste)}${val.coste_detalle?.confirmado ? "" : " *"}`;
    caja.innerHTML = `<strong>${escapeHtml(coste)}</strong>${val.errores.length ? `<br><span class="aviso-mismatch">${val.errores.map(escapeHtml).join("<br>")}</span>` : ""}`
      + (val.avisos.length ? `<br>${val.avisos.map(escapeHtml).join("<br>")}` : "");
  } catch (err) {
    caja.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
  }
}

async function evEnviar(e) {
  e.preventDefault();
  const estado = document.getElementById("ev-ia-estado");
  const m = evModelo();
  const v = evEstado.video;
  if (!v) { estado.textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_falta_video"); return; }
  if (!evEstado.validacion || evEstado.validacion.errores.length) { estado.textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_no_valido"); return; }
  const coste = evEstado.validacion.coste;
  const msg = I18N.t(coste == null ? "app.EDITAR_VIDEO_MODOS.ia_confirmar" : "app.EDITAR_VIDEO_MODOS.ia_confirmar_con_coste",
    { titulo: m.titulo, nombre: v.archivo.name, duracion: v.info.duracion.toFixed(1), coste: coste == null ? "" : fmtUsd(coste) });
  if (!await confirmarGasto(msg, coste)) return;

  const fd = new FormData();
  fd.append("modelo", m.id);
  fd.append("prompt", document.getElementById("ev-ia-prompt").value.trim());
  fd.append("resolucion", document.getElementById("ev-ia-resolucion").value);
  fd.append("confirmar_coste_desconocido", coste == null ? "true" : "false");
  fd.append("video", v.archivo);
  if (m.sonido) fd.append("con_sonido", document.getElementById("ev-ia-sonido").checked ? "true" : "false");
  if (m.referencias !== "ninguna") [...document.getElementById("ev-ia-refs").files].forEach((f) => fd.append("referencias", f));

  const boton = document.getElementById("ev-ia-generar");
  boton.disabled = true;
  estado.textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_subiendo");
  try {
    const r = await fetch("/api/editar-video/ia", { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
    estado.textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_procesando");
    const job = await esperarJob(data.job_id, I18N.t("app.EDITAR_VIDEO_MODOS.ia_etiqueta_job", { titulo: m.titulo }));
    const sinCoste = job.resultado && job.resultado.coste_real == null;
    estado.textContent = I18N.t(sinCoste ? "app.EDITAR_VIDEO_MODOS.ia_listo_anota_coste" : "app.EDITAR_VIDEO_MODOS.ia_listo");
    if (job.resultado?.resultado) {
      estado.insertAdjacentHTML("beforeend", ` <a href="#/higgsfield">${I18N.t("app.EDITAR_VIDEO_MODOS.ia_ver_galeria")}</a>`);
    }
  } catch (err) {
    estado.textContent = I18N.t("app.EDITAR_VIDEO_MODOS.ia_error", { mensaje: err.message });
  } finally {
    boton.disabled = false;
  }
}
