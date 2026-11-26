// ──────────────────────────────────────────────
// Vista "Editar imagen" (brief "Editar imagen + Motion control", Fase 1).
// Edita una imagen existente -- subida, de una galeria o un fotograma
// extraido de un video -- con referencias etiquetadas (personajes del
// registro o fotos subidas). Backend: /api/editar-imagen/* (app.py) y
// editar_imagen.py. Cada edicion es un archivo nuevo, nunca sobrescribe.
// Usa los helpers globales de app.js (main, escapeHtml, fetchJson,
// esperarJob, marcaModeloHtml, botonCosteHtml, pintarCoste, fmtUsd,
// obtenerPersonajes) y de dialogo.js (confirmarAccion, avisar).
// ──────────────────────────────────────────────

// Imagen pendiente de mandar a "Editar video" (boton "Usar como fotograma").
// renderPanelEditarVideo (app.js) la carga como imagen de referencia.
let fotogramaParaEditarVideo = null;

const EI_ORIGENES_IMAGEN = [
  ["editar_imagen", I18N.t("editar_imagen.EI_ORIGENES_IMAGEN.editar_imagen_ediciones_y_fotogramas")],
  ["cine", I18N.t("editar_imagen.EI_ORIGENES_IMAGEN.cine_tomas_de_un_proyecto")],
  ["higgsfield", I18N.t("editar_imagen.EI_ORIGENES_IMAGEN.higgsfieldui")],
  ["marketing", I18N.t("editar_imagen.EI_ORIGENES_IMAGEN.marketing")],
];
const EI_ORIGENES_VIDEO = [
  ["externa", I18N.t("editar_imagen.EI_ORIGENES_VIDEO.externa_editar_video")],
  ["cine", I18N.t("editar_imagen.EI_ORIGENES_VIDEO.cine_videos_de_un_proyecto")],
  ["higgsfield", I18N.t("editar_imagen.EI_ORIGENES_VIDEO.higgsfieldui")],
  ["marketing", I18N.t("editar_imagen.EI_ORIGENES_VIDEO.marketing")],
];

// Estado de la vista (se reinicia al entrar en la seccion).
let eiEstado = null;

function eiEstadoInicial() {
  return {
    modelos: [],
    ffmpeg: true,
    proyectos: [],
    origen: null,       // {tipo: "subida", archivo, url} | {tipo: "galeria", ruta, url, etiqueta}
    refs: [],           // {tipo: "personaje", nombre, url, etiqueta} | {tipo: "archivo", archivo, url, etiqueta}
    videoFotograma: null, // {tipo: "subida", archivo, url} | {tipo: "galeria", ruta, url}
  };
}

function eiModeloActual() {
  const sel = document.getElementById("ei-modelo");
  return eiEstado.modelos.find((m) => m.id === sel?.value) || eiEstado.modelos[0];
}

async function mostrarEditarImagen() {
  eiEstado = eiEstadoInicial();
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("editar_imagen.mostrarEditarImagen.editar_imagen")}</h2></div>
    <p class="nota-orientacion-proyecto">${I18N.t("editar_imagen.mostrarEditarImagen.edita_una_imagen_existente_poniendo")}</p>
    <form id="form-editar-imagen" class="panel-crear">
      <label>${I18N.t("editar_imagen.mostrarEditarImagen.1_imagen_a_editar")}</label>
      <div class="tabs" id="ei-tabs-origen">
        <button type="button" class="tab-btn active" data-origen="subida">${I18N.t("editar_imagen.mostrarEditarImagen.subir_archivo")}</button>
        <button type="button" class="tab-btn" data-origen="galeria">${I18N.t("editar_imagen.mostrarEditarImagen.elegir_de_la_galeria")}</button>
        <button type="button" class="tab-btn" data-origen="fotograma">${I18N.t("editar_imagen.mostrarEditarImagen.fotograma_de_un_video")}</button>
        <button type="button" class="tab-btn" data-origen="generar">${I18N.t("editar_imagen.mostrarEditarImagen.generar_imagen_nueva")}</button>
      </div>
      <div id="ei-panel-origen"></div>
      <div id="ei-origen-elegido" class="ei-origen-elegido"><p class="vacio">${I18N.t("editar_imagen.mostrarEditarImagen.todavia_no_elegiste_la_imagen")}</p></div>

      <label>${I18N.t("editar_imagen.mostrarEditarImagen.2_referencias")}</label>
      <p class="ayuda-campo">${I18N.t("editar_imagen.mostrarEditarImagen.anade_las_personas_u_objetos")}</p>
      <div id="ei-refs" class="ei-refs"></div>
      <p class="estado-linea" id="ei-refs-contador"></p>
      <div class="ei-acciones-refs">
        <button type="button" class="mini-btn" id="ei-btn-add-personaje">${I18N.t("editar_imagen.mostrarEditarImagen.personaje")}</button>
        <label class="mini-btn ei-btn-archivo">${I18N.t("editar_imagen.mostrarEditarImagen.subir_imagenes")}<input type="file" id="ei-ref-archivos" accept="image/*" multiple hidden></label>
      </div>

      <label for="ei-modelo">${I18N.t("editar_imagen.mostrarEditarImagen.3_modelo_de_edicion")}</label>
      <select id="ei-modelo"></select>
      <p class="ayuda-campo" id="ei-modelo-nota"></p>

      <label for="ei-proporcion">${I18N.t("editar_imagen.mostrarEditarImagen.proporcion_del_resultado")}</label>
      <select id="ei-proporcion"></select>
      <p class="ayuda-campo" id="ei-proporcion-nota"></p>

      <label for="ei-prompt">${I18N.t("editar_imagen.mostrarEditarImagen.prompt_de_edicion_en_ingles")}</label>
      <textarea id="ei-prompt" placeholder="ej: replace the person on the left with the person from the reference, same pose and clothing"></textarea>
      <details class="ei-prompt-final">
        <summary>${I18N.t("editar_imagen.mostrarEditarImagen.ver_el_prompt_que_se")}</summary>
        <p class="ayuda-campo" id="ei-prompt-final"></p>
      </details>

      <label class="ei-check"><input type="checkbox" id="ei-aplicar-estilo"> ${I18N.t("editar_imagen.mostrarEditarImagen.aplicar_el_estilo_de_un")}</label>
      <select id="ei-proyecto-estilo" class="hidden"></select>
      <p class="ayuda-campo hidden" id="ei-estilo-nota"></p>

      <span class="costo-estimado" id="ei-costo"></span>
      <button type="submit" class="mini-btn btn-gasto" id="ei-btn-generar">${I18N.t("editar_imagen.mostrarEditarImagen.editar")}</button>
      <p class="estado-linea" id="ei-estado"></p>
    </form>
    <div id="ei-resultado"></div>
    <h3>${I18N.t("editar_imagen.mostrarEditarImagen.galeria")}</h3>
    <div id="ei-galeria"><p class="cargando">${I18N.t("editar_imagen.mostrarEditarImagen.cargando")}</p></div>`;

  document.querySelectorAll("#ei-tabs-origen .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#ei-tabs-origen .tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      eiRenderPanelOrigen(btn.dataset.origen);
    });
  });
  eiRenderPanelOrigen("subida");
  eiRenderRefs();

  try {
    const data = await fetchJson("/api/editar-imagen/modelos");
    eiEstado.modelos = data.modelos;
    eiEstado.ffmpeg = data.ffmpeg;
  } catch (err) {
    document.getElementById("ei-estado").textContent = I18N.t("editar_imagen.mostrarEditarImagen.no_se_pudieron_cargar_los", { message: err.message });
  }
  const selModelo = document.getElementById("ei-modelo");
  selModelo.innerHTML = eiEstado.modelos.map((m) => `
    <option value="${escapeHtml(m.id)}" ${m.default ? "selected" : ""}>
      ${escapeHtml(m.titulo)}${m.recomendado ? " (recomendado)" : ""} (${m.precio == null ? I18N.t("editar_imagen.mostrarEditarImagen.coste_desconocido") : `${fmtUsd(m.precio)}/img${m.precio_por_imagen ? (" " + I18N.t("editar_imagen.mostrarEditarImagen.por_imagen_enviada", { precio_por_imagen: fmtUsd(m.precio_por_imagen) }) + "") : ""}`})
    </option>`).join("");
  selModelo.addEventListener("change", eiActualizarFormulario);
  document.getElementById("ei-proporcion").addEventListener("change", eiActualizarFormulario);

  try {
    eiEstado.proyectos = (await fetchJson("/api/proyectos")).filter((p) => p.tipo === "animacion");
  } catch (err) { /* sin proyectos: el interruptor de estilo queda sin opciones */ }
  const selProyecto = document.getElementById("ei-proyecto-estilo");
  selProyecto.innerHTML = eiEstado.proyectos.length
    ? eiEstado.proyectos.map((p) => `<option value="${escapeHtml(p.proyecto)}" ${p.proyecto === cineProyecto ? "selected" : ""}>${escapeHtml(p.proyecto)}</option>`).join("")
    : `<option value="">${I18N.t("editar_imagen.mostrarEditarImagen.no_hay_proyectos_de_animacion")}</option>`;
  document.getElementById("ei-aplicar-estilo").addEventListener("change", eiActualizarFormulario);
  selProyecto.addEventListener("change", eiActualizarFormulario);
  document.getElementById("ei-prompt").addEventListener("input", eiActualizarPromptFinal);

  document.getElementById("ei-btn-add-personaje").addEventListener("click", eiAbrirSelectorPersonajes);
  document.getElementById("ei-ref-archivos").addEventListener("change", (e) => {
    for (const archivo of e.target.files) {
      eiEstado.refs.push({ tipo: "archivo", archivo, url: URL.createObjectURL(archivo), etiqueta: "" });
    }
    e.target.value = "";
    eiRenderRefs();
  });

  document.getElementById("form-editar-imagen").addEventListener("submit", eiEnviar);
  eiActualizarFormulario();
  eiCargarGaleria();
}

// ── Origen de la imagen ───────────────────────────────────────────────────

function eiElegirOrigen(origen) {
  eiEstado.origen = origen;
  eiEstado.origenDims = null;
  if (origen) {
    const img = new Image();
    img.onload = () => {
      if (eiEstado.origen !== origen) return;
      eiEstado.origenDims = { ancho: img.naturalWidth, alto: img.naturalHeight };
      eiActualizarFormulario();
    };
    img.src = origen.url;
  }
  const cont = document.getElementById("ei-origen-elegido");
  cont.innerHTML = origen
    ? `<div class="ei-origen-card">
         <img class="card-thumb lightbox-trigger" data-lightbox-url="${origen.url}" data-lightbox-tipo="imagen" src="${origen.url}" alt="${I18N.t("editar_imagen.eiElegirOrigen.imagen_a_editar")}">
         <p class="ayuda-campo">${I18N.t("editar_imagen.eiElegirOrigen.imagen_a_editar_2", { v: escapeHtml(origen.etiqueta || origen.archivo?.name || origen.ruta || "") })}</p>
       </div>`
    : `<p class="vacio">${I18N.t("editar_imagen.eiElegirOrigen.todavia_no_elegiste_la_imagen")}</p>`;
  eiActualizarFormulario();
}

function eiRenderPanelOrigen(modo) {
  const panel = document.getElementById("ei-panel-origen");
  if (modo === "subida") {
    panel.innerHTML = `<input type="file" id="ei-imagen" accept="image/*">`;
    document.getElementById("ei-imagen").addEventListener("change", (e) => {
      const archivo = e.target.files[0];
      eiElegirOrigen(archivo ? { tipo: "subida", archivo, url: URL.createObjectURL(archivo), etiqueta: archivo.name } : null);
    });
    return;
  }
  if (modo === "generar") {
    // "Generar imagen nueva" (1.0.8): mismo panel que en el resto de la app;
    // la imagen queda en la galeria de Cine y se edita desde su ruta.
    panel.innerHTML = generarImagenNuevaHtml("ei-gen");
    conectarGenerarImagenNueva(panel.querySelector(".fi-generar"), ({ ruta, url }) =>
      eiElegirOrigen({ tipo: "galeria", ruta, url, etiqueta: I18N.t("editar_imagen.eiRenderPanelOrigen.imagen_generada") }));
    return;
  }
  if (modo === "galeria") {
    panel.innerHTML = eiSelectorGaleriaHtml("ei-gal-img", EI_ORIGENES_IMAGEN);
    eiConectarSelectorGaleria("ei-gal-img", "imagen", (item) => {
      eiElegirOrigen({ tipo: "galeria", ruta: item.ruta, url: item.url, etiqueta: item.etiqueta });
    });
    return;
  }
  // Fotograma de un video: subido o de una galeria, con deslizador de tiempo.
  panel.innerHTML = `
    ${eiEstado.ffmpeg ? "" : `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("editar_imagen.eiRenderPanelOrigen.aviso")}</span> ${I18N.t("editar_imagen.eiRenderPanelOrigen.ffmpeg_no_esta_disponible_en")}</p>`}
    <div class="tabs" id="ei-tabs-video">
      <button type="button" class="tab-btn active" data-v="subida">${I18N.t("editar_imagen.eiRenderPanelOrigen.subir_video")}</button>
      <button type="button" class="tab-btn" data-v="galeria">${I18N.t("editar_imagen.eiRenderPanelOrigen.video_de_la_galeria")}</button>
    </div>
    <div id="ei-panel-video"></div>
    <div id="ei-visor-fotograma" class="hidden">
      <video id="ei-video-preview" class="ei-video-preview" preload="auto" muted playsinline></video>
      <input type="range" id="ei-segundo" min="0" max="0" step="0.01" value="0">
      <p class="estado-linea" id="ei-segundo-texto">0.00 s</p>
      <button type="button" class="mini-btn" id="ei-btn-extraer">${I18N.t("editar_imagen.eiRenderPanelOrigen.extraer_este_fotograma")}</button>
      <p class="ayuda-campo">${I18N.t("editar_imagen.eiRenderPanelOrigen.extraer_el_fotograma_es_local")}</p>
    </div>`;
  const renderVideo = (v) => {
    const cont = document.getElementById("ei-panel-video");
    if (v === "subida") {
      cont.innerHTML = `<input type="file" id="ei-video" accept="video/*">`;
      document.getElementById("ei-video").addEventListener("change", (e) => {
        const archivo = e.target.files[0];
        eiCargarVideoFotograma(archivo ? { tipo: "subida", archivo, url: URL.createObjectURL(archivo) } : null);
      });
    } else {
      cont.innerHTML = eiSelectorGaleriaHtml("ei-gal-vid", EI_ORIGENES_VIDEO);
      eiConectarSelectorGaleria("ei-gal-vid", "video", (item) => eiCargarVideoFotograma({ tipo: "galeria", ruta: item.ruta, url: item.url }));
    }
  };
  document.querySelectorAll("#ei-tabs-video .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#ei-tabs-video .tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      eiCargarVideoFotograma(null);
      renderVideo(btn.dataset.v);
    });
  });
  renderVideo("subida");

  const video = document.getElementById("ei-video-preview");
  const slider = document.getElementById("ei-segundo");
  const texto = document.getElementById("ei-segundo-texto");
  video.addEventListener("loadedmetadata", () => {
    slider.max = Number.isFinite(video.duration) ? video.duration.toFixed(2) : 0;
    slider.value = 0;
    texto.textContent = I18N.t("editar_imagen.eiRenderPanelOrigen.0_00_s_de_s", { v: Number(slider.max).toFixed(2) });
  });
  slider.addEventListener("input", () => {
    video.currentTime = Number(slider.value);
    texto.textContent = I18N.t("editar_imagen.eiRenderPanelOrigen.s_de_s", { v: Number(slider.value).toFixed(2), v2: Number(slider.max).toFixed(2) });
  });
  document.getElementById("ei-btn-extraer").addEventListener("click", eiExtraerFotograma);
}

function eiCargarVideoFotograma(v) {
  eiEstado.videoFotograma = v;
  const visor = document.getElementById("ei-visor-fotograma");
  const video = document.getElementById("ei-video-preview");
  if (!visor || !video) return;
  visor.classList.toggle("hidden", !v);
  if (v) video.src = v.url;
  else video.removeAttribute("src");
}

async function eiExtraerFotograma() {
  const estado = document.getElementById("ei-segundo-texto");
  const v = eiEstado.videoFotograma;
  if (!v) return;
  const segundo = Number(document.getElementById("ei-segundo").value) || 0;
  const fd = new FormData();
  fd.append("segundo", String(segundo));
  if (v.tipo === "subida") fd.append("video", v.archivo);
  else fd.append("video_ruta", v.ruta);
  const boton = document.getElementById("ei-btn-extraer");
  boton.disabled = true;
  estado.textContent = I18N.t("editar_imagen.eiExtraerFotograma.extrayendo_el_fotograma_en_s", { v: segundo.toFixed(2) });
  try {
    const r = await fetch("/api/editar-imagen/fotograma", { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("editar_imagen.eiExtraerFotograma.http", { status: r.status }));
    eiElegirOrigen({ tipo: "galeria", ruta: data.ruta_salidas, url: data.resultado_url, etiqueta: I18N.t("editar_imagen.eiExtraerFotograma.fotograma_en_s", { v: data.segundo.toFixed(2) }) });
    estado.textContent = I18N.t("editar_imagen.eiExtraerFotograma.fotograma_extraido_en_s_x", { v: data.segundo.toFixed(2), ancho: data.ancho, alto: data.alto });
    eiCargarGaleria();
  } catch (err) {
    estado.textContent = I18N.t("editar_imagen.eiExtraerFotograma.error", { message: err.message });
  } finally {
    boton.disabled = false;
  }
}

// Selector de una galeria existente: origen + (proyecto, si es Cine) + grid.
function eiSelectorGaleriaHtml(id, origenes) {
  return `
    <div class="ei-selector-galeria">
      <select id="${id}-origen">${origenes.map(([v, t]) => `<option value="${v}">${escapeHtml(t)}</option>`).join("")}</select>
      <select id="${id}-proyecto" class="hidden"></select>
      <div class="miniaturas-grid ei-fuentes-grid" id="${id}-grid"><p class="cargando">${I18N.t("editar_imagen.eiSelectorGaleriaHtml.cargando")}</p></div>
    </div>`;
}

function eiConectarSelectorGaleria(id, tipo, alElegir) {
  const selOrigen = document.getElementById(`${id}-origen`);
  const selProyecto = document.getElementById(`${id}-proyecto`);
  const grid = document.getElementById(`${id}-grid`);

  const cargar = async () => {
    const origen = selOrigen.value;
    selProyecto.classList.toggle("hidden", origen !== "cine");
    if (origen === "cine" && !selProyecto.options.length) {
      try {
        const proyectos = await fetchJson("/api/proyectos");
        selProyecto.innerHTML = proyectos.map((p) => `<option value="${escapeHtml(p.proyecto)}" ${p.proyecto === cineProyecto ? "selected" : ""}>${escapeHtml(p.proyecto)}</option>`).join("");
      } catch (err) { /* sin proyectos */ }
    }
    grid.innerHTML = `<p class="cargando">${I18N.t("editar_imagen.cargar.cargando")}</p>`;
    const params = new URLSearchParams({ origen, tipo });
    if (origen === "cine") {
      if (!selProyecto.value) { grid.innerHTML = `<p class="vacio">${I18N.t("editar_imagen.cargar.no_hay_proyectos_de_cine")}</p>`; return; }
      params.set("proyecto", selProyecto.value);
    }
    let items = [];
    try {
      items = await fetchJson(`/api/editar-imagen/fuentes?${params}`);
    } catch (err) {
      grid.innerHTML = `<p class="vacio">${I18N.t("editar_imagen.cargar.no_se_pudo_cargar_la")}</p>`;
      return;
    }
    if (!items.length) {
      grid.innerHTML = `<p class="vacio">${I18N.t("editar_imagen.cargar.no_hay_en_esta_galeria", { v: tipo === "imagen" ? I18N.t("editar_imagen.cargar.imagenes") : I18N.t("editar_imagen.cargar.videos") })}</p>`;
      return;
    }
    grid.innerHTML = items.map((it, i) => `
      <div class="miniatura-select" data-i="${i}" title="${escapeHtml(it.etiqueta)}">
        ${tipo === "imagen" ? `<img src="${it.url}" alt="" loading="lazy">` : `<video src="${it.url}#t=0.1" preload="metadata" muted></video>`}
        <span>${escapeHtml(it.etiqueta)}</span>
      </div>`).join("");
    grid.querySelectorAll(".miniatura-select").forEach((el) => {
      el.addEventListener("click", () => {
        grid.querySelectorAll(".miniatura-select").forEach((o) => o.classList.toggle("seleccionado", o === el));
        alElegir(items[Number(el.dataset.i)]);
      });
    });
  };
  selOrigen.addEventListener("change", cargar);
  selProyecto.addEventListener("change", cargar);
  cargar();
}

// ── Referencias ───────────────────────────────────────────────────────────

// "+ Personaje": la galeria del selector de elementos (static/elementos.js),
// uno o varios; al cerrarla, cada elegido entra como referencia. El maximo es
// lo que le queda libre al modelo (la imagen a editar + las refs ya puestas).
async function eiAbrirSelectorPersonajes() {
  const tmp = document.createElement("div");
  tmp.hidden = true;
  tmp.dataset.elementos = "personajes";
  tmp.dataset.multiple = "";
  document.getElementById("form-editar-imagen").append(tmp);
  await SelectorElementos.montar(tmp);
  const m = eiModeloActual();
  if (m?.max_imagenes) {
    SelectorElementos.de(tmp).fijarMaximo(Math.max(0, m.max_imagenes - 1 - eiEstado.refs.length),
      I18N.t("editar_imagen.eiAbrirSelectorPersonajes.admite_imagenes_la_imagen_a", { titulo: m.titulo, max_imagenes: m.max_imagenes }));
  }
  let elegidos = [];
  tmp.addEventListener("elementos-cambio", (e) => { elegidos = e.detail.seleccion; });
  tmp.addEventListener("elementos-cerrado", async () => {
    tmp.remove();
    let lista = [];
    try { lista = await obtenerPersonajes(); } catch (err) { /* sin datos: sin miniatura */ }
    elegidos.forEach((nombre) => {
      const p = lista.find((x) => x.nombre === nombre);
      eiEstado.refs.push({ tipo: "personaje", nombre, url: p?.refs?.[0] || "", etiqueta: "" });
    });
    eiRenderRefs();
  }, { once: true });
  SelectorElementos.de(tmp).abrir();
}

function eiRenderRefs() {
  const cont = document.getElementById("ei-refs");
  if (!cont) return;
  cont.innerHTML = eiEstado.refs.length
    ? eiEstado.refs.map((r, i) => `
      <div class="ei-ref-fila">
        <img src="${r.url}" alt="">
        <span class="ei-ref-num">${I18N.t("editar_imagen.eiRenderRefs.imagen", { v: i + 2 })}</span>
        <span class="ei-ref-nombre">${escapeHtml(r.tipo === "personaje" ? r.nombre : r.archivo.name)}</span>
        <input type="text" class="ei-ref-etiqueta" data-i="${i}" placeholder="${I18N.t("editar_imagen.eiRenderRefs.etiqueta_opcional_en_ingles_ej")}" value="${escapeHtml(r.etiqueta)}">
        <button type="button" class="mini-btn btn-peligro ei-ref-quitar" data-i="${i}">${I18N.t("editar_imagen.eiRenderRefs.quitar")}</button>
      </div>`).join("")
    : `<p class="vacio">${I18N.t("editar_imagen.eiRenderRefs.sin_referencias_todavia")}</p>`;
  cont.querySelectorAll(".ei-ref-etiqueta").forEach((inp) => {
    inp.addEventListener("input", () => {
      eiEstado.refs[Number(inp.dataset.i)].etiqueta = inp.value;
      eiActualizarPromptFinal();
    });
  });
  cont.querySelectorAll(".ei-ref-quitar").forEach((btn) => {
    btn.addEventListener("click", () => {
      eiEstado.refs.splice(Number(btn.dataset.i), 1);
      eiRenderRefs();
    });
  });
  eiActualizarFormulario();
}

// ── Modelo, coste y prompt ────────────────────────────────────────────────

// Mismo formato que editar_imagen._prompt_con_etiquetas (backend). Con el
// estilo de proyecto activo los numeros se desplazan por las imagenes de
// estilo, que el backend antepone -- aqui solo se avisa.
function eiPromptFinal() {
  const prompt = document.getElementById("ei-prompt")?.value.trim() || "";
  const partes = ["Image 1 is the image to edit; keep its composition, framing, lighting and background unless told otherwise."];
  eiEstado.refs.forEach((r, i) => {
    partes.push(`Image ${i + 2} is a reference${r.etiqueta.trim() ? (" " + I18N.t("editar_imagen.eiPromptFinal.for", { v: r.etiqueta.trim() }) + "") : "."}`);
  });
  partes.push(prompt);
  return partes.join(" ");
}

function eiActualizarPromptFinal() {
  const el = document.getElementById("ei-prompt-final");
  if (!el) return;
  const conEstilo = document.getElementById("ei-aplicar-estilo")?.checked && eiModeloActual()?.proveedor === "fal";
  el.textContent = eiPromptFinal() + (conEstilo ? ("  " + I18N.t("editar_imagen.eiActualizarPromptFinal.con_el_estilo_activo_la") + "") : "");
}

// Proporcion: mismas opciones y misma regla que editar_imagen.py
// (PROPORCIONES_UI / resolver_proporcion). "original" nunca se envia como
// "auto": se resuelve a la proporcion admitida mas cercana a la imagen.
const EI_ETIQUETAS_PROPORCION = {
  original: I18N.t("editar_imagen.EI_ETIQUETAS_PROPORCION.igual_que_la_original"),
  "16:9": I18N.t("editar_imagen.EI_ETIQUETAS_PROPORCION.16_9_horizontal"),
  "9:16": I18N.t("editar_imagen.EI_ETIQUETAS_PROPORCION.9_16_vertical"),
  "1:1": I18N.t("editar_imagen.EI_ETIQUETAS_PROPORCION.1_1_cuadrada"),
  "4:3": I18N.t("editar_imagen.EI_ETIQUETAS_PROPORCION.4_3_horizontal"),
  "3:4": I18N.t("editar_imagen.EI_ETIQUETAS_PROPORCION.3_4_vertical"),
  "21:9": I18N.t("editar_imagen.EI_ETIQUETAS_PROPORCION.21_9_panoramica"),
};

function eiNumeroProporcion(p) {
  const [w, h] = p.split(":").map(Number);
  return w / h;
}

function eiProporcionCercana(ancho, alto, lista) {
  const objetivo = ancho / alto;
  return lista.reduce((mejor, p) =>
    Math.abs(Math.log(eiNumeroProporcion(p) / objetivo)) < Math.abs(Math.log(eiNumeroProporcion(mejor) / objetivo)) ? p : mejor);
}

function eiActualizarProporcion(m) {
  const sel = document.getElementById("ei-proporcion");
  const nota = document.getElementById("ei-proporcion-nota");
  const anterior = sel.value || "original";
  sel.innerHTML = Object.entries(EI_ETIQUETAS_PROPORCION).map(([valor, etiqueta]) => {
    const admitida = m.proporciones.includes(valor);
    return `<option value="${valor}" ${admitida ? "" : "disabled"}>${etiqueta}${admitida ? "" : (" " + I18N.t("editar_imagen.eiActualizarProporcion.no_disponible_en", { titulo: escapeHtml(m.titulo) }) + "")}</option>`;
  }).join("");
  sel.value = m.proporciones.includes(anterior) ? anterior : "original";

  const d = eiEstado.origenDims;
  const partes = [];
  if (d) {
    partes.push(I18N.t("editar_imagen.eiActualizarProporcion.imagen_original_x_1", { ancho: d.ancho, alto: d.alto, v: (d.ancho / d.alto).toFixed(2), v2: d.ancho > d.alto ? "horizontal" : d.ancho < d.alto ? "vertical" : "cuadrada" }));
  } else {
    partes.push(I18N.t("editar_imagen.eiActualizarProporcion.elige_la_imagen_a_editar"));
  }
  const elegida = sel.value;
  if (elegida === "original") {
    if (!m.proporciones_todas) partes.push(I18N.t("editar_imagen.eiActualizarProporcion.se_enviara_un_tamano_con"));
    else if (d) partes.push(I18N.t("editar_imagen.eiActualizarProporcion.se_enviara_la_admitida_por", { v: eiProporcionCercana(d.ancho, d.alto, m.proporciones_todas), titulo: m.titulo }));
  } else {
    partes.push(I18N.t("editar_imagen.eiActualizarProporcion.se_enviara", { elegida: elegida }));
    if (d && (d.ancho > d.alto) !== (eiNumeroProporcion(elegida) > 1) && d.ancho !== d.alto) {
      partes.push(I18N.t("editar_imagen.eiActualizarProporcion.cambia_la_orientacion_de_la"));
    }
  }
  nota.textContent = partes.join(" ");
}

// Proporcion que se enviara de verdad ("original" -> la admitida mas cercana).
function eiProporcionEfectiva(m) {
  const elegida = document.getElementById("ei-proporcion")?.value || "original";
  if (elegida !== "original") return elegida;
  const d = eiEstado.origenDims;
  if (!d || !m.proporciones_todas) return null;
  return eiProporcionCercana(d.ancho, d.alto, m.proporciones_todas);
}

// Coste de una edicion: GPT Image cobra cada imagen enviada (la imagen a
// editar + referencias) y depende de la proporcion; el resto, el de la lista.
function eiPrecio(m) {
  if (!m || m.precio == null) return m ? m.precio : null;
  if (!esGptImage(m.id)) return m.precio;
  return precioModeloImagen(m.id, 1 + eiEstado.refs.length, eiProporcionEfectiva(m));
}

function eiActualizarFormulario() {
  if (!eiEstado || !document.getElementById("ei-costo")) return;
  const m = eiModeloActual();
  const total = 1 + eiEstado.refs.length;
  const contador = document.getElementById("ei-refs-contador");
  if (m) {
    const maximo = m.max_imagenes;
    const excede = maximo && total > maximo;
    contador.textContent = maximo
      ? I18N.t("editar_imagen.eiActualizarFormulario.de_imagenes_como_maximo_para", { total: total, maximo: maximo, titulo: m.titulo, v: excede ? (" " + I18N.t("editar_imagen.eiActualizarFormulario.quita_referencias_o_elige_otro") + "") : "" })
      : I18N.t("editar_imagen.eiActualizarFormulario.imagenes_la_imagen_a_editar", { total: total, titulo: m.titulo });
    contador.classList.toggle("aviso-mismatch", !!excede);
    document.getElementById("ei-modelo-nota").textContent = m.nota || "";

    const checkEstilo = document.getElementById("ei-aplicar-estilo");
    const esHiggsfield = m.proveedor === "higgsfield";
    checkEstilo.disabled = esHiggsfield || !eiEstado.proyectos.length;
    if (checkEstilo.disabled) checkEstilo.checked = false;
    document.getElementById("ei-proyecto-estilo").classList.toggle("hidden", !checkEstilo.checked);
    const notaEstilo = document.getElementById("ei-estilo-nota");
    notaEstilo.classList.toggle("hidden", !(esHiggsfield || !eiEstado.proyectos.length));
    notaEstilo.textContent = esHiggsfield
      ? I18N.t("editar_imagen.eiActualizarFormulario.el_estilo_de_proyecto_solo")
      : I18N.t("editar_imagen.eiActualizarFormulario.no_hay_proyectos_de_animacion");

    eiActualizarProporcion(m);
    const costo = document.getElementById("ei-costo");
    const precio = eiPrecio(m);
    pintarCoste(costo, precio == null
      ? I18N.t("editar_imagen.eiActualizarFormulario.coste_desconocido_higgsfield_no_publica")
      : I18N.t("editar_imagen.eiActualizarFormulario.coste_estimado_por_edicion", { precio: fmtUsd(precio), titulo: m.titulo, v: m.precio_por_imagen ? I18N.t("editar_imagen.eiActualizarFormulario.imagen_es_enviada_s", { total: total }) : "", v2: m.precio_depende_de_proporcion ? "" : (" " + I18N.t("editar_imagen.eiActualizarFormulario.la_proporcion_no_cambia_el") + "") }));
    document.getElementById("ei-btn-generar").innerHTML = botonCosteHtml(I18N.t("editar_imagen.eiActualizarFormulario.editar"), precio);
  }
  eiActualizarPromptFinal();
}

async function eiEnviar(e) {
  e.preventDefault();
  const estado = document.getElementById("ei-estado");
  const m = eiModeloActual();
  const prompt = document.getElementById("ei-prompt").value.trim();
  if (!eiEstado.origen) { estado.textContent = I18N.t("editar_imagen.eiEnviar.elige_la_imagen_a_editar"); return; }
  if (!prompt) { estado.textContent = I18N.t("editar_imagen.eiEnviar.escribe_el_prompt_de_edicion"); return; }
  const total = 1 + eiEstado.refs.length;
  if (m.max_imagenes && total > m.max_imagenes) {
    estado.textContent = I18N.t("editar_imagen.eiEnviar.acepta_como_maximo_imagenes_en", { titulo: m.titulo, max_imagenes: m.max_imagenes, total: total });
    return;
  }
  const aplicarEstilo = document.getElementById("ei-aplicar-estilo").checked;
  const proyectoEstilo = document.getElementById("ei-proyecto-estilo").value;
  const proporcion = document.getElementById("ei-proporcion").value || "original";

  const msg = I18N.t("editar_imagen.eiEnviar.editar_la_imagen_con", { titulo: m.titulo, v: m.proveedor === "higgsfield" ? I18N.t("editar_imagen.eiEnviar.higgsfield") : "fal" })
    + (m.precio == null
      ? I18N.t("editar_imagen.eiEnviar.coste_desconocido_higgsfield_no_publica")
      : I18N.t("editar_imagen.eiEnviar.coste_estimado", { v: fmtUsd(eiPrecio(m)) }))
    + I18N.t("editar_imagen.eiEnviar.imagen_es_en_total_la", { total: total, length: eiEstado.refs.length })
    + `\n${document.getElementById("ei-proporcion-nota").textContent}`
    + (aplicarEstilo ? I18N.t("editar_imagen.eiEnviar.con_el_estilo_del_proyecto", { proyectoEstilo: proyectoEstilo }) : "");
  if (!await confirmarGasto(msg, eiPrecio(m))) return;

  const fd = new FormData();
  fd.append("prompt", prompt);
  fd.append("modelo", m.id);
  fd.append("proporcion", proporcion);
  if (eiEstado.origen.tipo === "subida") fd.append("imagen", eiEstado.origen.archivo);
  else fd.append("imagen_ruta", eiEstado.origen.ruta);
  let indiceArchivo = 0;
  const referencias = eiEstado.refs.map((r) => {
    if (r.tipo === "personaje") return { tipo: "personaje", nombre: r.nombre, etiqueta: r.etiqueta };
    fd.append("ref_archivos", r.archivo);
    return { tipo: "archivo", indice: indiceArchivo++, etiqueta: r.etiqueta };
  });
  fd.append("referencias", JSON.stringify(referencias));
  fd.append("aplicar_estilo", aplicarEstilo ? "true" : "false");
  fd.append("proyecto_estilo", aplicarEstilo ? proyectoEstilo : "");
  fd.append("confirmar_coste_desconocido", m.precio == null ? "true" : "false");

  const boton = document.getElementById("ei-btn-generar");
  boton.disabled = true;
  estado.textContent = I18N.t("editar_imagen.eiEnviar.subiendo_y_lanzando");
  try {
    const r = await fetch("/api/editar-imagen/generar", { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("editar_imagen.eiEnviar.http", { status: r.status }));
    estado.textContent = I18N.t("editar_imagen.eiEnviar.procesando");
    const job = await esperarJob(data.job_id, I18N.t("editar_imagen.eiEnviar.editar_imagen", { titulo: m.titulo }));
    estado.textContent = "";
    if (job.resultado) eiMostrarResultado(job.resultado);
    eiCargarGaleria();
  } catch (err) {
    estado.textContent = I18N.t("editar_imagen.eiEnviar.error", { message: err.message });
  } finally {
    boton.disabled = false;
  }
}

// ── Resultado, galeria y "Usar como fotograma" ────────────────────────────

function eiAntesDespuesHtml(r) {
  return `
    <div class="ei-antes-despues">
      <figure>
        ${r.imagen_origen_url ? `<img class="lightbox-trigger" data-lightbox-url="${r.imagen_origen_url}" data-lightbox-tipo="imagen" src="${r.imagen_origen_url}" alt="antes">` : `<div class="card-thumb placeholder">${I18N.t("editar_imagen.eiAntesDespuesHtml.sin_original")}</div>`}
        <figcaption>${I18N.t("editar_imagen.eiAntesDespuesHtml.antes")}</figcaption>
      </figure>
      <figure>
        <img class="lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="imagen" src="${r.resultado_url}" alt="${I18N.t("editar_imagen.eiAntesDespuesHtml.despues")}">
        <figcaption>${I18N.t("editar_imagen.eiAntesDespuesHtml.despues_2")}</figcaption>
      </figure>
    </div>`;
}

function eiAccionesHtml(r) {
  return `
    <div class="card-actions">
      <button type="button" class="mini-btn ei-usar-fotograma">${I18N.t("editar_imagen.eiAccionesHtml.usar_como_fotograma")}</button>
      <button type="button" class="mini-btn ei-reeditar">${I18N.t("editar_imagen.eiAccionesHtml.editar_esta_imagen")}</button>
      ${r.ruta ? `<button type="button" class="mini-btn btn-peligro ei-borrar">${I18N.t("editar_imagen.eiAccionesHtml.eliminar")}</button>` : ""}
    </div>`;
}

function eiMostrarResultado(r) {
  const cont = document.getElementById("ei-resultado");
  if (!cont) return;
  cont.innerHTML = `
    <h3>${I18N.t("editar_imagen.eiMostrarResultado.resultado")}</h3>
    <div class="card resultado-plano">
      ${eiAntesDespuesHtml(r)}
      <div class="card-body">
        ${marcaModeloHtml(r, { siempre: true })}
        <p class="card-desc">${escapeHtml(r.prompt || "")}</p>
        ${eiAccionesHtml(r)}
      </div>
    </div>`;
  eiConectarAcciones(cont, r);
}

// Galeria: tarjetas compactas; al pulsar una se abre el visor comun de la
// app (motor de app.js: abrirVisor) con el adaptador fuenteVisorEditarImagen.
// Ediciones y fotogramas comparten galeria y visor.
const eiGaleria = { items: [], comparar: false };

async function eiCargarGaleria() {
  const cont = document.getElementById("ei-galeria");
  if (!cont) return;
  let items = [];
  try {
    items = await fetchJson("/api/editar-imagen/galeria");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("editar_imagen.eiCargarGaleria.no_se_pudo_cargar_la")}</p>`;
    return;
  }
  eiGaleria.items = items;
  if (!items.length) {
    cont.innerHTML = `<p class="vacio">${I18N.t("editar_imagen.eiCargarGaleria.todavia_no_hay_ediciones_ni")}</p>`;
    return;
  }
  const ediciones = items.filter((r) => r.tipo !== "fotograma");
  cont.innerHTML = filtroModeloHtml("ei-filtro-modelo", ediciones) + `<div class="grid ei-galeria-grid">${items.map((r, i) => `
    <div class="card resultado-plano clicable ei-card" data-ei-i="${i}" data-modelo-filtro="${r.tipo === "fotograma" ? "" : escapeHtml(r.modelo || MODELO_DESCONOCIDO)}" title="${I18N.t("editar_imagen.eiCargarGaleria.abrir_en_el_visor")}">
      <img class="card-thumb" src="${r.resultado_url}" alt="" loading="lazy">
      <div class="card-body">
        ${r.tipo === "fotograma"
          ? `<span class="badge-modelo">${I18N.t("editar_imagen.eiCargarGaleria.fotograma_s", { v: Number(r.segundo).toFixed(2) })}</span>`
          : marcaModeloHtml(r, { siempre: true })}
        <p class="card-desc">${escapeHtml(r.tipo === "fotograma" ? `${r.ancho}x${r.alto}` : (r.prompt || "").slice(0, 90))}</p>
        <p class="card-desc">${new Date(r.fecha).toLocaleString(I18N.locale)}</p>
      </div>
    </div>`).join("")}</div>`;
  conectarFiltroModelo("ei-filtro-modelo", cont, ".ei-card");
  cont.querySelectorAll(".ei-card").forEach((card) => {
    card.addEventListener("click", () => {
      const r = eiGaleria.items[Number(card.dataset.eiI)];
      const idx = eiItemsFiltrados().indexOf(r);
      eiGaleria.comparar = false;
      abrirVisor(fuenteVisorEditarImagen(), Math.max(idx, 0));
    });
  });
  if (visorEstado?.fuente?.editarImagen) visorPintar();
}

// Lo que se ve en la galeria con el filtro de modelo actual (el visor
// recorre exactamente eso con anterior/siguiente).
function eiItemsFiltrados() {
  const filtro = document.getElementById("ei-filtro-modelo")?.value || "";
  return eiGaleria.items.filter((r) => !filtro || (r.tipo !== "fotograma" && (r.modelo || MODELO_DESCONOCIDO) === filtro));
}

function fuenteVisorEditarImagen() {
  return {
    editarImagen: true,
    items: eiItemsFiltrados,
    mediaHtml: (r) => eiGaleria.comparar && r.imagen_origen_url
      ? `<div class="ei-visor-comparar">
           <figure><img src="${r.imagen_origen_url}" alt="antes"><figcaption>${I18N.t("editar_imagen.mediaHtml.antes")}</figcaption></figure>
           <figure><img src="${r.resultado_url}" alt="${I18N.t("editar_imagen.mediaHtml.despues")}"><figcaption>${I18N.t("editar_imagen.mediaHtml.despues_2")}</figcaption></figure>
         </div>`
      : `<img src="${r.resultado_url}" alt="">`,
    lateralHtml: eiVisorLateralHtml,
    accion: async (accion, r) => {
      if (accion === "comparar") eiGaleria.comparar = !eiGaleria.comparar;
      else if (accion === "usar-fotograma") { cerrarVisor(); eiUsarComoFotograma(r); }
      else if (accion === "reeditar") { cerrarVisor(); eiReeditar(r); }
      else if (accion === "borrar") await eiBorrar(r);
    },
  };
}

function eiVisorLateralHtml(r, idx, items) {
  const esFotograma = r.tipo === "fotograma";
  const filas = [];
  const fila = (k, v) => filas.push(visorFilaHtml(k, v));
  if (esFotograma) {
    fila(I18N.t("editar_imagen.eiVisorLateralHtml.video"), r.video_origen_url
      ? `<a href="${r.video_origen_url}" target="_blank" rel="noopener">${escapeHtml(r.video_origen_url.split("/").pop())}</a>`
      : escapeHtml((r.video_origen || "subido").split(/[\\/]/).pop()));
    fila(I18N.t("editar_imagen.eiVisorLateralHtml.segundo"), `${Number(r.segundo).toFixed(2)} s`);
    fila(I18N.t("editar_imagen.eiVisorLateralHtml.tamano"), `${r.ancho}x${r.alto}`);
  } else {
    const etiquetaPedida = { original: I18N.t("editar_imagen.eiVisorLateralHtml.igual_que_la_original") }[r.proporcion_pedida] || r.proporcion_pedida;
    fila(I18N.t("editar_imagen.eiVisorLateralHtml.proporcion"), r.proporcion_enviada
      ? `${escapeHtml(r.proporcion_enviada)}${etiquetaPedida ? ` <span class="coste-sin-dato">${I18N.t("editar_imagen.eiVisorLateralHtml.pedida", { etiquetaPedida: escapeHtml(etiquetaPedida) })}</span>` : ""}`
      : `<span class="coste-sin-dato">${I18N.t("editar_imagen.eiVisorLateralHtml.no_registrada_edicion_anterior_al")}</span>`);
    if (r.origen_dimensiones) fila(I18N.t("editar_imagen.eiVisorLateralHtml.original"), `${r.origen_dimensiones[0]}x${r.origen_dimensiones[1]}`);
    if (r.resolucion) fila(I18N.t("editar_imagen.eiVisorLateralHtml.resolucion"), escapeHtml(r.resolucion));
    fila(I18N.t("editar_imagen.eiVisorLateralHtml.coste"), visorCosteHtml(r));
  }
  if (r.fecha) fila(I18N.t("editar_imagen.eiVisorLateralHtml.fecha"), escapeHtml(String(r.fecha).replace("T", " ").slice(0, 16)));

  const bloques = [];
  if (r.prompt) bloques.push(`<div class="visor-bloque"><div class="visor-dato-k">${I18N.t("editar_imagen.eiVisorLateralHtml.prompt")}</div><p>${escapeHtml(r.prompt)}</p></div>`);
  if ((r.referencias || []).length) {
    bloques.push(`<div class="visor-bloque"><div class="visor-dato-k">${I18N.t("editar_imagen.eiVisorLateralHtml.referencias")}</div><p>${r.referencias.map((x, i) =>
      I18N.t("editar_imagen.eiVisorLateralHtml.imagen", { v: i + 2, v2: escapeHtml(x.etiqueta || (x.origen || "").replace("personaje:", "") || "subida") })).join("<br>")}</p></div>`);
  }

  const minis = items.map((x, i) => `
    <div class="vmini ${i === idx ? "vmini-activa" : ""}" data-visor-idx="${i}">
      <div class="vmini-img"><img src="${x.resultado_url}" alt=""></div>
      <div class="vmini-etq">${x.tipo === "fotograma" ? "F" : "E"}${String(i + 1).padStart(2, "0")}</div>
    </div>`).join("");

  return `
    <div class="visor-cab">
      <div class="visor-cab-linea"><span class="plano-id">${I18N.t("editar_imagen.eiVisorLateralHtml.editar_imagen")}</span><span class="visor-contador">${idx + 1} / ${items.length}</span></div>
      <div class="visor-titulo">${esFotograma ? I18N.t("editar_imagen.eiVisorLateralHtml.fotograma_s", { v: Number(r.segundo).toFixed(2) }) : I18N.t("editar_imagen.eiVisorLateralHtml.edicion")}</div>
      <div class="plano-etiquetas">${esFotograma ? "" : marcaModeloHtml(r, { siempre: true })}</div>
    </div>
    <div class="visor-datos">${filas.join("")}</div>
    <div class="visor-acciones">
      ${visorBotonDescargarHtml(r.resultado_url)}
      ${Compartir.botonHtml(r.resultado_url)}
      ${esFotograma ? "" : Reportar.botonHtml(r.resultado_url)}
      ${!esFotograma && r.imagen_origen_url ? `<button type="button" class="mini-btn" data-visor-accion="comparar">${eiGaleria.comparar ? I18N.t("editar_imagen.eiVisorLateralHtml.ver_solo_el_resultado") : I18N.t("editar_imagen.eiVisorLateralHtml.ver_antes_despues")}</button>` : ""}
      <button type="button" class="mini-btn btn-primary" data-visor-accion="usar-fotograma">${I18N.t("editar_imagen.eiVisorLateralHtml.usar_como_fotograma")}</button>
      <button type="button" class="mini-btn" data-visor-accion="reeditar">${I18N.t("editar_imagen.eiVisorLateralHtml.editar_esta_imagen")}</button>
      ${r.ruta ? `<button type="button" class="mini-btn btn-peligro" data-visor-accion="borrar">${I18N.t("editar_imagen.eiVisorLateralHtml.eliminar")}</button>` : ""}
    </div>
    <div class="visor-tira" style="${tomasEstiloOrientacion("16:9")}">${minis}</div>
    ${bloques.length ? `<div class="visor-plano">${bloques.join("")}</div>` : ""}`;
}

// Acciones propias de la seccion (tarjeta de resultado y visor).
function eiUsarComoFotograma(r) {
  usarComoFotogramaEnEditarVideo(r.resultado_url, r.tipo === "fotograma" ? I18N.t("editar_imagen.eiUsarComoFotograma.fotograma") : I18N.t("editar_imagen.eiUsarComoFotograma.edicion", { v: r.modelo || "" }), r.ruta_salidas);
}

function eiReeditar(r) {
  if (!r.ruta_salidas) return;
  eiElegirOrigen({ tipo: "galeria", ruta: r.ruta_salidas, url: r.resultado_url, etiqueta: r.ruta_salidas.split("/").pop() });
  document.getElementById("form-editar-imagen")?.scrollIntoView({ behavior: "smooth" });
}

async function eiBorrar(r) {
  if (!r.ruta) return false;
  if (!await confirmarAccion(I18N.t("editar_imagen.eiBorrar.borrar_esta_imagen_de_la"))) return false;
  try {
    const resp = await fetch(`/api/editar-imagen/galeria?ruta=${encodeURIComponent(r.ruta)}`, { method: "DELETE" });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.detail || I18N.t("editar_imagen.eiBorrar.http", { status: resp.status }));
    await eiCargarGaleria();
    return true;
  } catch (err) {
    avisar(I18N.t("editar_imagen.eiBorrar.error_al_borrar", { message: err.message }));
    return false;
  }
}

// Tarjeta de "Resultado" recien generado (fuera del visor).
function eiConectarAcciones(cont, r) {
  cont.querySelector(".ei-usar-fotograma")?.addEventListener("click", () => eiUsarComoFotograma(r));
  cont.querySelector(".ei-reeditar")?.addEventListener("click", () => eiReeditar(r));
  cont.querySelector(".ei-borrar")?.addEventListener("click", async () => {
    if (await eiBorrar(r)) cont.innerHTML = "";
  });
}

// Manda la imagen a "Editar video": se guarda como pendiente y se abre esa
// seccion (modo "Motion control" por defecto, que la usa por su `ruta` y
// ofrece su video de origen -- ver static/motion_control.js). Los demas modos
// la cargan como imagen de referencia (aplicarFotogramaPendienteEditarVideo).
function usarComoFotogramaEnEditarVideo(url, etiqueta, ruta) {
  fotogramaParaEditarVideo = { url, etiqueta, ruta: ruta || null };
  document.querySelector('.nav-btn[data-vista="editar-video"]')?.click();
}

async function aplicarFotogramaPendienteEditarVideo(inputImagen, contPersonajes) {
  if (!fotogramaParaEditarVideo || !inputImagen) return;
  const { url, etiqueta } = fotogramaParaEditarVideo;
  try {
    const blob = await (await fetch(url)).blob();
    const nombre = url.split("/").pop().split("?")[0] || "fotograma.png";
    const dt = new DataTransfer();
    dt.items.add(new File([blob], nombre, { type: blob.type || "image/png" }));
    inputImagen.files = dt.files;
    inputImagen.dispatchEvent(new Event("change"));
    contPersonajes?.querySelectorAll(".miniatura-select.seleccionado").forEach((o) => o.classList.remove("seleccionado"));
    const aviso = document.createElement("p");
    aviso.className = "nota-campo";
    aviso.innerHTML = `${I18N.t("editar_imagen.aplicarFotogramaPendienteEditarVideo.imagen_de_referencia_cargada_desde", { v: escapeHtml(etiqueta || nombre) })} <button type="button" class="mini-btn">${I18N.t("editar_imagen.aplicarFotogramaPendienteEditarVideo.no_usarla")}</button>`;
    aviso.querySelector("button").addEventListener("click", () => {
      fotogramaParaEditarVideo = null;
      inputImagen.value = "";
      inputImagen.dispatchEvent(new Event("change"));
      aviso.remove();
    });
    inputImagen.insertAdjacentElement("afterend", aviso);
  } catch (err) {
    avisar(I18N.t("editar_imagen.aplicarFotogramaPendienteEditarVideo.no_se_pudo_cargar_la", { message: err.message }));
  }
}
