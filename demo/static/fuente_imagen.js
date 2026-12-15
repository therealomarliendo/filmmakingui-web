/*
 * Imagen de entrada (1.0.8): en todos los sitios que piden una imagen, ademas
 * de "Subir" (y de las opciones propias del sitio: personaje del registro,
 * producto, ubicacion...), "Elegir de galería" y "Generar imagen nueva".
 *
 *   conectarFuenteImagen(raiz, {
 *     pestanas: [{ clave, titulo, nodos: [elementos ya existentes que se mueven a su panel] }],
 *     alCambiar(fuente),          // fuente: { tipo: <clave> } | { tipo: "galeria"|"generada", ruta, url }
 *     origenes,                   // galerias que se ofrecen (por defecto las de Editar imagen)
 *     proporcion,                 // proporcion inicial de "Generar imagen nueva"
 *   }) -> { fuente(), ruta() }    // ruta(): relativa a salidas/ si viene de galeria/generada, si no ""
 *
 * "Elegir de galería" reutiliza el selector de galerias de Editar imagen
 * (eiSelectorGaleriaHtml/eiConectarSelectorGaleria). "Generar imagen nueva"
 * reutiliza Plano unico: POST /api/cine/plano con `proporcion` -- el
 * resultado queda en la galeria de Cine (proyecto de planos sueltos) y se usa
 * directamente como entrada. El backend valida la ruta (que no salga de salidas/).
 */
let fiContador = 0;

function fuenteImagenHtml() {
  const id = `fi${++fiContador}`;
  return `<div class="fuente-imagen" data-fi-id="${id}">
      <div class="tabs fi-tabs" role="tablist"></div>
      <div class="fi-paneles"></div>
    </div>`;
}

function generarImagenNuevaHtml(id, proporcion = "16:9") {
  const prop = (v, t) => `<option value="${v}" ${v === proporcion ? "selected" : ""}>${t}</option>`;
  return `
    <div class="fi-generar" id="${id}">
      <label for="${id}-prompt">${I18N.t("fuente_imagen.generarImagenNuevaHtml.prompt_de_la_imagen_en")}</label>
      <textarea id="${id}-prompt" class="fi-gen-prompt" placeholder="a woman in a red coat standing on a rainy street at night"></textarea>
      <label>${I18N.t("fuente_imagen.generarImagenNuevaHtml.personajes_opcional")}</label>
      <div class="fi-gen-personajes" data-elementos="personajes" data-multiple></div>
      <label>${I18N.t("fuente_imagen.generarImagenNuevaHtml.ubicacion_opcional")}</label>
      <div class="fi-gen-ubicacion" data-elementos="ubicaciones" data-vacio="${I18N.t("fuente_imagen.generarImagenNuevaHtml.sin_ubicacion")}"></div>
      <div class="fi-gen-fila">
        <label>${I18N.t("fuente_imagen.generarImagenNuevaHtml.modelo_de_imagen")}
          <select class="fi-gen-modelo">${opcionesModeloImagenCineHtml(MODELO_SEEDREAM_ID)}</select>${hgExtrasHtml("imagen")}
        </label>
        <label>${I18N.t("fuente_imagen.generarImagenNuevaHtml.proporcion")}
          <select class="fi-gen-proporcion">${prop("16:9", I18N.t("fuente_imagen.generarImagenNuevaHtml.horizontal_16_9"))}${prop("9:16", I18N.t("fuente_imagen.generarImagenNuevaHtml.vertical_9_16"))}${prop("1:1", I18N.t("fuente_imagen.generarImagenNuevaHtml.cuadrada_1_1"))}</select>
        </label>
      </div>
      <p class="ayuda-campo">${I18N.t("fuente_imagen.generarImagenNuevaHtml.la_imagen_queda_tambien_en")}</p>
      <button type="button" class="mini-btn btn-gasto fi-gen-boton">${botonCosteHtml(I18N.t("fuente_imagen.generarImagenNuevaHtml.generar_imagen"), PRECIO_IMAGEN_SEEDREAM)}</button>
      <p class="estado-linea fi-gen-estado"></p>
    </div>`;
}

// Cuerpo de /api/cine/plano con lo elegido en el panel.
function fiCuerpoGenerar(panel) {
  const modeloSel = panel.querySelector(".fi-gen-modelo");
  const ubi = panel.querySelector(".fi-gen-ubicacion .miniatura-select.seleccionado")?.dataset.nombre || null;
  return {
    prompt: panel.querySelector(".fi-gen-prompt").value.trim(),
    personajes: [...panel.querySelectorAll(".fi-gen-personajes .miniatura-select.seleccionado")].map((el) => el.dataset.nombre),
    ubicacion: ubi, ubicacion_descripcion: null, props: [], lente: null,
    proyecto: PROYECTO_SUELTOS,
    modelo: modeloSel.value,
    parametros_hg: hgExtrasDe(modeloSel),
    proporcion: panel.querySelector(".fi-gen-proporcion").value,
  };
}

function fiCosteGenerar(panel) {
  const c = fiCuerpoGenerar(panel);
  const modeloSel = panel.querySelector(".fi-gen-modelo");
  if (esModeloImagenHiggsfield(c.modelo)) return costeImagenCine(modeloSel);
  return precioModeloImagen(c.modelo, c.personajes.length + (c.ubicacion ? 1 : 0), c.proporcion);
}

// Conecta un panel "Generar imagen nueva"; `alGenerar({ruta, url})` al terminar.
function conectarGenerarImagenNueva(panel, alGenerar) {
  const boton = panel.querySelector(".fi-gen-boton");
  const estadoEl = panel.querySelector(".fi-gen-estado");
  const modeloSel = panel.querySelector(".fi-gen-modelo");
  const actualizar = () => {
    if (!boton.dataset.enviando) boton.innerHTML = botonCosteHtml(I18N.t("fuente_imagen.actualizar.generar_imagen"), fiCosteGenerar(panel));
    limitarRefsPlano(modeloSel.value, panel);
  };
  panel.addEventListener("change", actualizar);
  actualizar();
  boton.addEventListener("click", async () => {
    if (boton.disabled) return;
    const cuerpo = fiCuerpoGenerar(panel);
    if (!cuerpo.prompt) {
      estadoEl.textContent = I18N.t("fuente_imagen.conectarGenerarImagenNueva.escribe_el_prompt_de_la");
      return;
    }
    const coste = fiCosteGenerar(panel);
    boton.disabled = true;  // antes del dialogo: por debajo del umbral no hay dialogo
    if (!await confirmarGasto(I18N.t("fuente_imagen.conectarGenerarImagenNueva.generar_una_imagen_nueva_con", { proporcion: cuerpo.proporcion, modelo: etiquetaModeloImagen(cuerpo.modelo), coste: textoCosteGasto(coste) }), coste)) {
      boton.disabled = false;
      return;
    }
    boton.dataset.enviando = "1";
    estadoEl.textContent = I18N.t("fuente_imagen.conectarGenerarImagenNueva.enviando");
    let data;
    try {
      const r = await fetch("/api/cine/plano", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
      });
      data = await r.json();
      if (!r.ok) throw new Error(mensajeDeError(data, r.status));
    } catch (err) {
      estadoEl.textContent = I18N.t("fuente_imagen.conectarGenerarImagenNueva.error", { message: err.message });
      boton.disabled = false;
      delete boton.dataset.enviando;
      return;
    }
    estadoEl.textContent = I18N.t("fuente_imagen.conectarGenerarImagenNueva.generando_la_imagen");
    try {
      const job = await esperarJob(data.job_id, I18N.t("fuente_imagen.conectarGenerarImagenNueva.imagen_nueva", { proporcion: cuerpo.proporcion }));
      const res = job.resultado || {};
      estadoEl.textContent = I18N.t("fuente_imagen.conectarGenerarImagenNueva.lista_se_usa_como_imagen");
      alGenerar({ ruta: res.imagen_ruta, url: res.imagen_url });
    } catch (err) {
      estadoEl.textContent = I18N.t("fuente_imagen.conectarGenerarImagenNueva.error_al_generar_la_imagen", { message: err.message });
    } finally {
      boton.disabled = false;
      delete boton.dataset.enviando;
      actualizar();
    }
  });
}

function conectarFuenteImagen(raiz, { pestanas = [], alCambiar = () => {}, origenes = null, proporcion = "16:9", inicial = null } = {}) {
  const id = raiz.dataset.fiId;
  const tabs = raiz.querySelector(".fi-tabs");
  const paneles = raiz.querySelector(".fi-paneles");
  let fuente = null;
  // Lo elegido en cada pestana se conserva al cambiar de pestana.
  const eleccion = { galeria: null, generar: null };
  const todas = [...pestanas, { clave: "galeria", titulo: I18N.t("fuente_imagen.todas.elegir_de_galeria") }, { clave: "generar", titulo: I18N.t("fuente_imagen.todas.generar_imagen_nueva") }];

  const elegida = (f, titulo) => `
    <div class="fi-elegida">
      <img src="${f.url}" alt="${escapeHtml(titulo)}" class="card-thumb">
      <span class="fi-elegida-txt">${escapeHtml(titulo)}</span>
      <button type="button" class="mini-btn fi-cambiar">${I18N.t("fuente_imagen.elegida.cambiar")}</button>
    </div>`;

  const fijar = (f) => {
    fuente = f;
    alCambiar(f);
  };

  const pintarGaleria = (panel) => {
    const f = eleccion.galeria;
    if (f) {
      panel.innerHTML = elegida(f, f.etiqueta || I18N.t("fuente_imagen.pintarGaleria.imagen_de_la_galeria"));
      panel.querySelector(".fi-cambiar").addEventListener("click", () => {
        eleccion.galeria = null;
        fijar(null);
        pintarGaleria(panel);
      });
      return;
    }
    panel.innerHTML = eiSelectorGaleriaHtml(`${id}-gal`, origenes || EI_ORIGENES_IMAGEN);
    eiConectarSelectorGaleria(`${id}-gal`, "imagen", (item) => {
      eleccion.galeria = { tipo: "galeria", ruta: item.ruta, url: item.url, etiqueta: item.etiqueta };
      fijar(eleccion.galeria);
      pintarGaleria(panel);
    });
  };

  const pintarGenerar = (panel) => {
    if (!panel.querySelector(".fi-generar")) {
      panel.innerHTML = `${generarImagenNuevaHtml(`${id}-gen`, proporcion)}<div class="fi-gen-resultado"></div>`;
      conectarGenerarImagenNueva(panel.querySelector(".fi-generar"), ({ ruta, url }) => {
        eleccion.generar = { tipo: "generada", ruta, url };
        // Solo pasa a ser la entrada si sigue abierta esta pestana.
        if (tabs.querySelector(".tab-btn.active")?.dataset.fi === "generar") fijar(eleccion.generar);
        pintarGenerar(panel);
      });
    }
    const res = panel.querySelector(".fi-gen-resultado");
    const f = eleccion.generar;
    res.innerHTML = f ? elegida(f, I18N.t("fuente_imagen.pintarGenerar.imagen_generada_se_usara_como")) : "";
    res.querySelector(".fi-cambiar")?.addEventListener("click", () => {
      eleccion.generar = null;
      fijar(null);
      pintarGenerar(panel);
    });
  };

  const activar = (clave) => {
    tabs.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.fi === clave));
    paneles.querySelectorAll(".fi-panel").forEach((p) => p.classList.toggle("hidden", p.dataset.fi !== clave));
    const panel = paneles.querySelector(`.fi-panel[data-fi="${clave}"]`);
    if (clave === "galeria") {
      fijar(eleccion.galeria);
      if (!panel.dataset.pintado || eleccion.galeria) { panel.dataset.pintado = "1"; pintarGaleria(panel); }
    } else if (clave === "generar") {
      fijar(eleccion.generar);
      pintarGenerar(panel);
    } else {
      fijar({ tipo: clave });
    }
  };

  todas.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tab-btn";
    b.dataset.fi = p.clave;
    b.textContent = p.titulo;
    b.addEventListener("click", () => activar(p.clave));
    tabs.append(b);
    const panel = document.createElement("div");
    panel.className = "fi-panel hidden";
    panel.dataset.fi = p.clave;
    (p.nodos || []).forEach((n) => n && panel.append(n));
    paneles.append(panel);
  });
  activar(inicial && todas.some((p) => p.clave === inicial) ? inicial : todas[0].clave);

  // 1.32.1: arrastrar una imagen sobre el selector (o pegar) la sube directamente, sin tener que abrir antes la pestaña «Subir».
  const cajaSubir = () => {
    const panel = paneles.querySelector('.fi-panel[data-fi="subir"]');
    return panel ? panel.querySelector('input[type="file"]') : null;
  };
  raiz.addEventListener("dragover", (e) => {
    if (cajaSubir() && [...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); raiz.classList.add("fi-arrastrando"); }
  });
  raiz.addEventListener("dragleave", () => raiz.classList.remove("fi-arrastrando"));
  raiz.addEventListener("drop", (e) => {
    raiz.classList.remove("fi-arrastrando");
    const entrada = cajaSubir();
    const archivos = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith("image/"));
    if (!entrada || !archivos.length) return;
    e.preventDefault();
    const dt = new DataTransfer();
    archivos.slice(0, entrada.multiple ? archivos.length : 1).forEach((f) => dt.items.add(f));
    activar("subir");
    entrada.files = dt.files;
    entrada.dispatchEvent(new Event("change", { bubbles: true }));
  });

  return {
    fuente: () => fuente,
    ruta: () => (fuente && (fuente.tipo === "galeria" || fuente.tipo === "generada") ? fuente.ruta : ""),
    activar,
  };
}
