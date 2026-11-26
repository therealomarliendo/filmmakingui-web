// ──────────────────────────────────────────────
// "Editar video", modo "Motion control" (brief "Editar imagen + Motion
// control", Fase 2). Anima un fotograma -- el que llega desde "Editar imagen"
// con "Usar como fotograma", o uno subido -- copiando el movimiento de un
// video; o reinterpreta el video con el (Kling O3). Backend:
// /api/editar-video/motion-control* (app.py) y motion_control.py, que es
// quien valida duracion/resolucion y calcula el coste: este panel solo
// muestra lo que devuelve. Llamado desde renderPanelEditarVideo (app.js).
// ──────────────────────────────────────────────

let mcEstado = null;

function mcModelo() {
  return mcEstado?.modelos.find((m) => m.id === mcEstado.modelo);
}

async function renderPanelMotionControl(panel) {
  mcEstado = { modelos: [], modelo: null, orientacion: "video", imagen: null, video: null, origen: null, validacion: null };
  panel.innerHTML = `<p class="cargando">${I18N.t("motion_control.renderPanelMotionControl.cargando")}</p><div id="motion-resultado"></div>`;
  let datos;
  try {
    datos = await fetchJson("/api/editar-video/motion-control/modelos");
    // Se cambió de sección, o de pestaña (otro modo de Transformar vídeo), mientras cargaba: no pisar el panel nuevo.
    if (!panel.isConnected || document.querySelector("#editar-video-tabs .tab-btn.active")?.dataset.modo !== "motionControl") return;
  } catch (err) {
    panel.innerHTML = `<p class="vacio">${I18N.t("motion_control.renderPanelMotionControl.no_se_pudieron_cargar_los", { message: escapeHtml(err.message) })}</p><div id="motion-resultado"></div>`;
    return;
  }
  mcEstado.modelos = datos.modelos;
  mcEstado.modelo = (datos.modelos.find((m) => m.default) || datos.modelos[0]).id;
  mcEstado.orientacion = datos.orientacion_default;

  const opcion = (m) => `<option value="${escapeHtml(m.id)}" ${m.id === mcEstado.modelo ? "selected" : ""}>${escapeHtml(m.titulo)} — ${m.precio_segundo == null ? I18N.t("motion_control.opcion.coste_desconocido") : `${fmtUsd(m.precio_segundo)}/s${m.precios_resolucion ? ` a ${m.resoluciones[m.resoluciones.length - 1]}` : ""}`}${m.etiqueta_selector ? ` · ${escapeHtml(m.etiqueta_selector)}` : ""}</option>`;
  panel.innerHTML = `
    <p class="nota-orientacion-proyecto">${I18N.t("motion_control.renderPanelMotionControl.motion_control", { descripcion: escapeHtml(EDITAR_VIDEO_MODOS.motionControl.descripcion) })}</p>
    ${datos.ffprobe ? "" : `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("motion_control.renderPanelMotionControl.aviso")}</span> ${I18N.t("motion_control.renderPanelMotionControl.ffprobe_no_esta_disponible_no")}</p>`}
    <form id="form-motion-control" class="panel-crear">
      <label for="mc-modelo">${I18N.t("motion_control.renderPanelMotionControl.modelo")}</label>
      <select id="mc-modelo">
        <optgroup label="${I18N.t("motion_control.renderPanelMotionControl.animar_el_fotograma_con_el")}">${datos.modelos.filter((m) => m.grupo === "animar").map(opcion).join("")}</optgroup>
        <optgroup label="${I18N.t("motion_control.renderPanelMotionControl.reinterpretar_el_video")}">${datos.modelos.filter((m) => m.grupo === "reinterpretar").map(opcion).join("")}</optgroup>
      </select>
      <details class="mc-guia" open>
        <summary><strong>${I18N.t("motion_control.renderPanelMotionControl.guia_titulo")}</strong></summary>
        <ul>
          <li>${I18N.t("motion_control.renderPanelMotionControl.guia_encuadre")}</li>
          <li>${I18N.t("motion_control.renderPanelMotionControl.guia_clips")}</li>
          <li>${I18N.t("motion_control.renderPanelMotionControl.guia_persona")}</li>
        </ul>
      </details>
      <p class="ayuda-campo" id="mc-modelo-desc"></p>
      <div id="mc-modelo-avisos"></div>

      <div id="mc-campo-orientacion">
        <label for="mc-orientacion">${I18N.t("motion_control.renderPanelMotionControl.orientacion_del_personaje")}</label>
        <select id="mc-orientacion">
          <option value="video">${I18N.t("motion_control.renderPanelMotionControl.video_copia_el_movimiento_y")}</option>
          <option value="image">${I18N.t("motion_control.renderPanelMotionControl.imagen_respeta_el_encuadre_del")}</option>
        </select>
      </div>

      <label>${I18N.t("motion_control.renderPanelMotionControl.fotograma")}</label>
      <div id="mc-fotograma"></div>
      ${fuenteImagenHtml()}
      <div id="mc-subir-campo"><input type="file" id="mc-imagen" accept="image/*"></div>

      <label>${I18N.t("motion_control.renderPanelMotionControl.video_de_movimiento")}</label>
      <div id="mc-video-origen"></div>
      <input type="file" id="mc-video" accept="video/*">
      <div id="mc-video-elegido" class="mc-video-elegido"></div>
      <p class="estado-linea" id="mc-video-info"></p>
      <div id="mc-validacion"></div>

      <label for="mc-prompt" id="mc-prompt-label">${I18N.t("motion_control.renderPanelMotionControl.prompt_opcional_en_ingles")}</label>
      <textarea id="mc-prompt" placeholder="${I18N.t("motion_control.renderPanelMotionControl.opcional_guia_adicional_para_la")}"></textarea>

      <div id="mc-campo-resolucion" class="hidden">
        <label for="mc-resolucion">${I18N.t("motion_control.renderPanelMotionControl.resolucion")}</label>
        <select id="mc-resolucion"></select>
      </div>

      <label class="ei-check"><input type="checkbox" id="mc-recortar" checked> ${I18N.t("motion_control.renderPanelMotionControl.recortar_auto")}
        <input type="number" id="mc-recorte-s" min="2" max="30" step="1" value="5" class="mc-recorte-s" aria-label="${I18N.t("motion_control.renderPanelMotionControl.recorte_segundos")}"> s</label>
      <p class="ayuda-campo">${I18N.t("motion_control.renderPanelMotionControl.recortar_auto_ayuda")}</p>
      <label class="ei-check"><input type="checkbox" id="mc-audio" checked> ${I18N.t("motion_control.renderPanelMotionControl.conservar_el_audio_original_del")}</label>
      <p class="ayuda-campo" id="mc-audio-nota"></p>

      <span class="costo-estimado" id="mc-costo"></span>
      <button type="submit" class="mini-btn btn-gasto" id="mc-btn-generar" disabled>${I18N.t("motion_control.renderPanelMotionControl.generar")}</button>
      <p class="estado-linea" id="mc-estado"></p>
    </form>
    <div id="motion-resultado"></div>`;

  document.getElementById("mc-modelo").addEventListener("change", (e) => { mcEstado.modelo = e.target.value; mcActualizarModelo(); });
  document.getElementById("mc-orientacion").addEventListener("change", (e) => { mcEstado.orientacion = e.target.value; mcValidar(); });
  document.getElementById("mc-recortar").addEventListener("change", mcValidar);
  document.getElementById("mc-recorte-s").addEventListener("input", mcValidar);
  document.getElementById("mc-resolucion").addEventListener("change", mcValidar);
  document.getElementById("mc-imagen").addEventListener("change", (e) => {
    const archivo = e.target.files[0];
    mcElegirImagen(archivo ? { tipo: "subida", archivo, url: URL.createObjectURL(archivo), etiqueta: archivo.name } : null);
  });
  document.getElementById("mc-video").addEventListener("change", (e) => mcElegirVideoSubido(e.target.files[0]));
  document.getElementById("form-motion-control").addEventListener("submit", mcEnviar);
  // Fotograma: subido, de una galeria o generado (1.0.8). Galeria y generada
  // van como ruta de salidas/ (imagen_ruta), igual que el que llega de Editar imagen.
  conectarFuenteImagen(document.querySelector("#form-motion-control .fuente-imagen"), {
    pestanas: [{ clave: "subir", titulo: I18N.t("motion_control.renderPanelMotionControl.subir"), nodos: [document.getElementById("mc-subir-campo")] }],
    alCambiar: (f) => {
      if (f && (f.tipo === "galeria" || f.tipo === "generada")) {
        mcElegirImagen({ tipo: "ruta", ruta: f.ruta, url: f.url, etiqueta: f.etiqueta || I18N.t("motion_control.alCambiar.imagen_generada"),
                         desde: f.tipo === "galeria" ? I18N.t("motion_control.alCambiar.de_la_galeria") : I18N.t("motion_control.alCambiar.generada") });
      } else if (f && f.tipo === "subir") {
        const archivo = document.getElementById("mc-imagen").files[0];
        if (archivo) mcElegirImagen({ tipo: "subida", archivo, url: URL.createObjectURL(archivo), etiqueta: archivo.name });
      } else if (mcEstado.imagen && mcEstado.imagen.tipo === "ruta") {
        mcElegirImagen(null);
      }
    },
  });

  mcActualizarModelo();
  // Fotograma enviado desde "Editar imagen" ("Usar como fotograma").
  if (fotogramaParaEditarVideo) {
    const f = fotogramaParaEditarVideo;
    mcElegirImagen(f.ruta ? { tipo: "ruta", ruta: f.ruta, url: f.url, etiqueta: f.etiqueta } : null);
    if (!f.ruta) await aplicarFotogramaPendienteEditarVideo(document.getElementById("mc-imagen"), null);
  } else {
    mcElegirImagen(null);
  }
}

function mcActualizarModelo() {
  const m = mcModelo();
  if (!m) return;
  document.getElementById("mc-modelo-desc").textContent = m.descripcion || "";
  document.getElementById("mc-modelo-avisos").innerHTML = (m.avisos || []).map((a) =>
    `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("motion_control.mcActualizarModelo.aviso")}</span> ${escapeHtml(a)}</p>`).join("");
  document.getElementById("mc-campo-orientacion").classList.toggle("hidden", !m.orientacion);

  const prompt = document.getElementById("mc-prompt");
  const obligatorio = m.prompt === "obligatorio";
  document.getElementById("mc-prompt-label").textContent = obligatorio ? I18N.t("motion_control.mcActualizarModelo.prompt_obligatorio_en_ingles") : I18N.t("motion_control.mcActualizarModelo.prompt_opcional_en_ingles");
  if (obligatorio && !prompt.value.trim()) prompt.value = m.prompt_default || "";
  if (!obligatorio && mcEstado.modelos.some((x) => x.prompt_default && x.prompt_default === prompt.value)) prompt.value = "";

  const campoRes = document.getElementById("mc-campo-resolucion");
  campoRes.classList.toggle("hidden", !m.resoluciones);
  if (m.resoluciones) {
    document.getElementById("mc-resolucion").innerHTML = m.resoluciones.map((r, i) =>
      `<option value="${r}" ${i === m.resoluciones.length - 1 ? "selected" : ""}>${r}</option>`).join("");
  }
  document.getElementById("mc-audio-nota").textContent = m.audio === "nativo"
    ? I18N.t("motion_control.mcActualizarModelo.el_modelo_conserva_el_audio")
    : I18N.t("motion_control.mcActualizarModelo.este_modelo_no_documenta_el");
  mcValidar();
}

// ── Fotograma y vídeo ─────────────────────────────────────────────────────

async function mcElegirImagen(imagen) {
  mcEstado.imagen = imagen;
  const cont = document.getElementById("mc-fotograma");
  const input = document.getElementById("mc-imagen");
  if (imagen?.tipo === "ruta") {
    input.value = "";
    cont.innerHTML = `
      <div class="ei-origen-card">
        <img class="card-thumb lightbox-trigger" data-lightbox-url="${imagen.url}" data-lightbox-tipo="imagen" src="${imagen.url}" alt="fotograma">
        <p class="ayuda-campo">${escapeHtml(imagen.desde || I18N.t("motion_control.mcElegirImagen.desde_editar_imagen"))}: ${escapeHtml(imagen.etiqueta || imagen.ruta)}
          <button type="button" class="mini-btn" id="mc-quitar-fotograma">${I18N.t("motion_control.mcElegirImagen.no_usarlo")}</button></p>
      </div>`;
    document.getElementById("mc-quitar-fotograma").addEventListener("click", () => {
      fotogramaParaEditarVideo = null;
      mcElegirImagen(null);
    });
  } else if (imagen?.tipo === "subida") {
    cont.innerHTML = `<div class="ei-origen-card"><img class="card-thumb" src="${imagen.url}" alt="fotograma"></div>`;
  } else {
    cont.innerHTML = `<p class="ayuda-campo">${I18N.t("motion_control.mcElegirImagen.sube_el_fotograma_eligelo_de")}</p>`;
  }
  input.classList.toggle("hidden", imagen?.tipo === "ruta");
  await mcCargarVideoOrigen();
}

// Si el fotograma viene de un vídeo (extraído en Editar imagen), ese vídeo
// es el de movimiento natural: se ofrece y se marca por defecto.
async function mcCargarVideoOrigen() {
  const cont = document.getElementById("mc-video-origen");
  mcEstado.origen = null;
  cont.innerHTML = "";
  if (mcEstado.video?.tipo === "origen") mcEstado.video = null;
  if (mcEstado.imagen?.tipo === "ruta") {
    try {
      const d = await fetchJson(`/api/editar-video/motion-control/video-origen?imagen_ruta=${encodeURIComponent(mcEstado.imagen.ruta)}`);
      if (d.disponible) mcEstado.origen = d;
    } catch (err) { /* sin video de origen: se sube uno */ }
  }
  if (mcEstado.origen) {
    const o = mcEstado.origen;
    cont.innerHTML = `
      <label class="ei-check"><input type="checkbox" id="mc-usar-origen" checked>
        ${I18N.t("motion_control.mcCargarVideoOrigen.usar_el_video_del_que")}</label>`;
    document.getElementById("mc-usar-origen").addEventListener("change", (e) => {
      if (e.target.checked) mcUsarOrigen();
      else { mcEstado.video = null; mcPintarInfoVideo(); mcValidar(); }
      document.getElementById("mc-video").classList.toggle("hidden", e.target.checked);
    });
    document.getElementById("mc-video").classList.add("hidden");
    mcUsarOrigen();
  } else {
    document.getElementById("mc-video").classList.remove("hidden");
    mcPintarInfoVideo();
    mcValidar();
  }
}

function mcUsarOrigen() {
  const o = mcEstado.origen;
  document.getElementById("mc-video").value = "";
  mcEstado.video = {
    tipo: "origen", info: o.info, tamano: o.tamano, extension: o.extension, nombre: o.nombre,
    url: `/api/editar-video/motion-control/video-origen/archivo?imagen_ruta=${encodeURIComponent(mcEstado.imagen.ruta)}`,
    procedencia: I18N.t("motion_control.mcUsarOrigen.video_del_que_salio_el", { fotograma: o.fotograma, v: o.segundo != null ? (" " + I18N.t("motion_control.mcUsarOrigen.extraido_en_s", { v: Number(o.segundo).toFixed(2) }) + "") : "", v2: o.subido ? I18N.t("motion_control.mcUsarOrigen.lo_subiste_desde_tu_equipo") : "" }),
  };
  mcPintarInfoVideo();
  mcValidar();
}

async function mcElegirVideoSubido(archivo) {
  if (!archivo) { mcEstado.video = null; mcPintarInfoVideo(); mcValidar(); return; }
  const usarOrigen = document.getElementById("mc-usar-origen");
  if (usarOrigen) usarOrigen.checked = false;
  mcEstado.video = {
    tipo: "subida", archivo, info: null, tamano: archivo.size,
    extension: (archivo.name.match(/\.[^.]+$/) || [""])[0].toLowerCase(), nombre: archivo.name,
    url: URL.createObjectURL(archivo), procedencia: I18N.t("motion_control.mcElegirVideoSubido.subido_ahora_desde_tu_equipo"),
  };
  document.getElementById("mc-video-info").textContent = I18N.t("motion_control.mcElegirVideoSubido.leyendo_el_video_ffprobe");
  try {
    const fd = new FormData();
    fd.append("video", archivo);
    const r = await fetch("/api/videos/info", { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("motion_control.mcElegirVideoSubido.http", { status: r.status }));
    if (mcEstado.video?.archivo !== archivo) return; // eligio otro mientras tanto
    mcEstado.video.info = data.info;
  } catch (err) { /* sin info: la validacion lo dira */ }
  mcPintarInfoVideo();
  mcValidar();
}

// Bloque fijo "Vídeo de movimiento seleccionado": miniatura, nombre y de
// donde sale, para ver cual se va a usar ANTES de generar.
function mcPintarVideoElegido() {
  const cont = document.getElementById("mc-video-elegido");
  const v = mcEstado.video;
  if (!v) {
    cont.innerHTML = `<p class="ayuda-campo">${I18N.t("motion_control.mcPintarVideoElegido.ningun_video_de_movimiento_seleccionado")}</p>`;
    return;
  }
  cont.innerHTML = `
    <div class="ei-origen-card">
      <video class="mc-video-mini" src="${v.url}#t=0.1" preload="metadata" muted playsinline controls></video>
      <div>
        <p class="visor-dato-k">${I18N.t("motion_control.mcPintarVideoElegido.video_de_movimiento_seleccionado")}</p>
        <p class="mc-video-nombre">${escapeHtml(v.nombre)}</p>
        <p class="ayuda-campo">${escapeHtml(v.procedencia || "")}</p>
      </div>
    </div>`;
}

function mcPintarInfoVideo() {
  mcPintarVideoElegido();
  const el = document.getElementById("mc-video-info");
  const v = mcEstado.video;
  if (!v) { el.textContent = ""; return; }
  const i = v.info;
  el.textContent = i
    ? I18N.t("motion_control.mcPintarInfoVideo.mb", { nombre: v.nombre, v: i.duracion != null ? `${i.duracion.toFixed(1)} s` : I18N.t("motion_control.mcPintarInfoVideo.duracion_desconocida"), v2: i.ancho ? ` · ${i.ancho}x${i.alto}` : "", v3: i.tiene_audio ? I18N.t("motion_control.mcPintarInfoVideo.con_audio") : I18N.t("motion_control.mcPintarInfoVideo.sin_audio"), v4: (v.tamano / 1024 / 1024).toFixed(1) })
    : I18N.t("motion_control.mcPintarInfoVideo.no_se_pudo_leer_con", { nombre: v.nombre });
}

// ── Validacion y coste (los calcula el backend) ───────────────────────────

let mcValidacionSecuencia = 0;

async function mcValidar() {
  const m = mcModelo();
  const cont = document.getElementById("mc-validacion");
  const boton = document.getElementById("mc-btn-generar");
  const costo = document.getElementById("mc-costo");
  if (!m || !cont) return;
  mcEstado.validacion = null;
  const v = mcEstado.video;
  if (!v || !v.info) {
    cont.innerHTML = "";
    pintarCoste(costo, mcCosteSinVideoTexto(m));
    boton.innerHTML = botonCosteHtml(I18N.t("motion_control.mcValidar.generar"), null);
    Bloqueos.explicar(boton, I18N.t("bloqueos.motion_sin_video"));
    return;
  }
  const params = new URLSearchParams({
    modelo: m.id, orientacion: mcEstado.orientacion, extension: v.extension || "",
    tiene_audio: v.info.tiene_audio ? "true" : "false",
  });
  if (v.info.duracion != null) params.set("duracion", mcDuracionEfectiva(v.info.duracion));
  if (v.info.ancho) { params.set("ancho", v.info.ancho); params.set("alto", v.info.alto); }
  if (v.tamano != null) params.set("tamano", v.tamano);
  if (m.resoluciones) params.set("resolucion", document.getElementById("mc-resolucion").value);
  const secuencia = ++mcValidacionSecuencia;
  let val;
  try {
    val = await fetchJson(`/api/editar-video/motion-control/validar?${params}`);
  } catch (err) {
    cont.innerHTML = `<p class="aviso-mismatch">${I18N.t("motion_control.mcValidar.no_se_pudo_validar_el", { message: escapeHtml(err.message) })}</p>`;
    boton.disabled = true;
    return;
  }
  if (secuencia !== mcValidacionSecuencia) return;
  mcEstado.validacion = val;
  cont.innerHTML = [
    ...val.errores.map((e) => `<p class="aviso-mismatch mc-error"><span class="etq-aviso">${I18N.t("motion_control.mcValidar.no_se_puede_enviar")}</span> ${escapeHtml(e)}</p>`),
    ...val.avisos.map((a) => `<p class="nota-campo">${I18N.t("motion_control.mcValidar.aviso", { a: escapeHtml(a) })}</p>`),
  ].join("");
  pintarCoste(costo, val.coste == null
    ? I18N.t("motion_control.mcValidar.coste_desconocido_higgsfield_no_publica")
    : I18N.t("motion_control.mcValidar.coste_estimado", { v: mcCosteTexto(val.coste_detalle, m) }));
  boton.innerHTML = botonCosteHtml(I18N.t("motion_control.mcValidar.generar"), val.coste);
  boton.disabled = val.errores.length > 0;
}

// "~$X (N s × $p/s, procedencia)" a partir de coste_detalle del backend
// (motion_control.coste_detalle): fal = precio publicado; Genjutsu = medido
// en una generacion real (segundos redondeados hacia arriba), o "estimado,
// sin confirmar" en una resolucion sin muestra propia.
function mcCosteTexto(det, m) {
  const partes = [];
  if (det.segundos_facturados != null && det.por_segundo != null) {
    partes.push(`${det.segundos_facturados} s × ${fmtUsd(det.por_segundo)}/s`);
  }
  partes.push(det.nota || m.titulo);
  return `~${fmtUsd(det.coste)} (${partes.join(", ")})${det.confirmado ? "" : (" " + I18N.t("motion_control.mcCosteTexto.estimado_sin_confirmar") + "")}`;
}

function mcCosteSinVideoTexto(m) {
  if (m.precios_resolucion) {
    const res = document.getElementById("mc-resolucion")?.value || m.resoluciones[m.resoluciones.length - 1];
    const det = m.precios_resolucion[res];
    if (!det || det.por_segundo == null) return I18N.t("motion_control.mcCosteSinVideoTexto.coste_desconocido_higgsfield_no_publica");
    return I18N.t("motion_control.mcCosteSinVideoTexto.coste_por_segundo_de_video_2", { por_segundo: fmtUsd(det.por_segundo), res: res, nota: det.nota, v: det.confirmado ? "" : (" " + I18N.t("motion_control.mcCosteSinVideoTexto.estimado_sin_confirmar") + "") });
  }
  return m.precio_segundo == null ? I18N.t("motion_control.mcCosteSinVideoTexto.coste_desconocido") : I18N.t("motion_control.mcCosteSinVideoTexto.coste_por_segundo_de_video", { precio_segundo: fmtUsd(m.precio_segundo) });
}

// ── Envio ─────────────────────────────────────────────────────────────────

// Duración que se enviará de verdad: con el recorte automático, como mucho N segundos.
function mcDuracionEfectiva(duracion) {
  const recorte = document.getElementById("mc-recortar")?.checked ? Number(document.getElementById("mc-recorte-s").value) || 5 : 0;
  return recorte > 0 ? Math.min(duracion, recorte) : duracion;
}

async function mcEnviar(e) {
  e.preventDefault();
  const estado = document.getElementById("mc-estado");
  const m = mcModelo();
  const v = mcEstado.video;
  const img = mcEstado.imagen;
  const prompt = document.getElementById("mc-prompt").value.trim();
  const conservarAudio = document.getElementById("mc-audio").checked;
  if (!img) { estado.textContent = I18N.t("motion_control.mcEnviar.elige_el_fotograma"); return; }
  if (!v) { estado.textContent = I18N.t("motion_control.mcEnviar.elige_el_video_de_movimiento"); return; }
  if (!mcEstado.validacion || mcEstado.validacion.errores.length) { estado.textContent = I18N.t("motion_control.mcEnviar.el_video_no_cumple_los"); return; }
  if (m.prompt === "obligatorio" && !prompt) { estado.textContent = I18N.t("motion_control.mcEnviar.este_modelo_necesita_un_prompt"); return; }
  if (m.id === "kling-o3-reinterpretar" && !/@Video1/.test(prompt)) {
    if (!await confirmarAccion(I18N.t("motion_control.mcEnviar.el_prompt_no_menciona_video1"))) return;
  }

  // CFG-MC: Kling rechaza una imagen sin una persona con el torso completo (un micrófono o solo la cabeza). No se puede comprobar aquí:
  // se pide confirmar el requisito antes de enviar (una vez por imagen).
  if (mcEsKlingMotionControl(m) && mcEstado.torsoConfirmado !== (img.nombre || img.url || String(img))) {
    if (!await confirmarAccion(I18N.t("motion_control.mcEnviar.requisito_torso"))) return;
    mcEstado.torsoConfirmado = img.nombre || img.url || String(img);
  }

  const coste = mcEstado.validacion.coste;
  const resolucion = m.resoluciones ? document.getElementById("mc-resolucion").value : "";
  const msg = I18N.t("motion_control.mcEnviar.generar_con", { titulo: m.titulo, v: m.proveedor === "higgsfield" ? I18N.t("motion_control.mcEnviar.higgsfield") : "fal" })
    + (mcEsKlingMotionControl(m) ? ("" + I18N.t("motion_control.mcEnviar.solo_anima_a_una_persona") + "\n\n") : "")
    + (coste == null
      ? I18N.t("motion_control.mcEnviar.coste_desconocido_higgsfield_no_publica")
      : I18N.t("motion_control.mcEnviar.coste_estimado", { v: mcCosteTexto(mcEstado.validacion.coste_detalle, m) }))
    + I18N.t("motion_control.mcEnviar.video_de_movimiento_s", { nombre: v.nombre, v: v.info.duracion.toFixed(1), v2: v.procedencia || "" })
    + (m.orientacion ? I18N.t("motion_control.mcEnviar.orientacion", { v: mcEstado.orientacion === "video" ? I18N.t("motion_control.mcEnviar.la_del_video") : I18N.t("motion_control.mcEnviar.la_de_la_imagen") }) : "")
    + (resolucion ? I18N.t("motion_control.mcEnviar.resolucion", { resolucion: resolucion }) : "")
    + I18N.t("motion_control.mcEnviar.audio_original", { v: conservarAudio ? (m.audio === "nativo" ? I18N.t("motion_control.mcEnviar.se_conserva_lo_hace_el") : I18N.t("motion_control.mcEnviar.se_mezcla_con_ffmpeg_al")) : I18N.t("motion_control.mcEnviar.no_se_conserva") });
  if (!await confirmarGasto(msg, coste)) return;

  const fd = new FormData();
  fd.append("modelo", m.id);
  fd.append("orientacion", mcEstado.orientacion);
  fd.append("prompt", prompt);
  fd.append("conservar_audio", conservarAudio ? "true" : "false");
  fd.append("resolucion", resolucion);
  fd.append("confirmar_coste_desconocido", coste == null ? "true" : "false");
  if (document.getElementById("mc-recortar").checked) fd.append("recortar_a", String(Number(document.getElementById("mc-recorte-s").value) || 5));
  if (img.tipo === "ruta") fd.append("imagen_ruta", img.ruta);
  else fd.append("imagen", img.archivo);
  if (v.tipo === "origen") fd.append("usar_video_origen", "true");
  else fd.append("video", v.archivo);

  const boton = document.getElementById("mc-btn-generar");
  boton.disabled = true;
  estado.textContent = I18N.t("motion_control.mcEnviar.subiendo_y_lanzando");
  try {
    const r = await fetch("/api/editar-video/motion-control", { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("motion_control.mcEnviar.http", { status: r.status }));
    estado.textContent = I18N.t("motion_control.mcEnviar.procesando");
    const job = await esperarJob(data.job_id, I18N.t("motion_control.mcEnviar.motion_control", { titulo: m.titulo }));
    estado.textContent = job.resultado?.nota_audio ? I18N.t("motion_control.mcEnviar.listo_audio", { nota_audio: job.resultado.nota_audio }) : "";
    if (job.resultado) mostrarResultadoMotion(job.resultado);
    cargarGaleriaMotion();
  } catch (err) {
    mcMostrarError(estado, err.message);
  } finally {
    Bloqueos.explicar(boton, !mcEstado.validacion ? I18N.t("bloqueos.motion_sin_validar") : (mcEstado.validacion.errores || [])[0] ? String((mcEstado.validacion.errores || [])[0].mensaje || (mcEstado.validacion.errores || [])[0]) : "");
  }
}

function mcEsKlingMotionControl(m) {
  return m?.id === "kling-mc-standard" || m?.id === "kling-mc-pro";
}

// Error de un job de Motion control. Si Kling rechazo el video por no ver un
// torso completo (texto original de fal, que el backend conserva al final del
// mensaje traducido), se ofrece pasar a Kling O3 sin perder fotograma ni video.
function mcMostrarError(estado, mensaje) {
  estado.textContent = I18N.t("motion_control.mcMostrarError.error", { mensaje: mensaje });
  if (!/no complete upper body detected in the video/i.test(mensaje)) return;
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "mini-btn btn-primary mc-cambiar-o3";
  boton.textContent = I18N.t("motion_control.mcMostrarError.cambiar_a_kling_o3_mismo");
  boton.addEventListener("click", () => {
    const sel = document.getElementById("mc-modelo");
    sel.value = "kling-o3-reinterpretar";
    mcEstado.modelo = sel.value;
    mcActualizarModelo(); // conserva mcEstado.imagen y mcEstado.video; revalida y recalcula el coste
    estado.textContent = I18N.t("motion_control.mcMostrarError.modelo_cambiado_a_kling_o3");
    sel.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  estado.append(" ", boton);
}
