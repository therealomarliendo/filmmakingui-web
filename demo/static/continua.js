// ──────────────────────────────────────────────
// Vista "Secuencia" (Fase 4, "Secuencias infinitas"): videos largos
// que parecen una sola toma, encadenando segmentos por su ULTIMO fotograma
// exacto. Revision por segmento activada por defecto (aprobar, regenerar o
// editar el prompt antes de seguir); modo automatico opcional. Coste total
// antes de empezar y acumulado durante el proceso. Union final con ffmpeg.
// Backend: /api/continuas (app.py + secuencia_continua.py).
// Usa helpers globales de app.js (fetchJson, escapeHtml, fmtUsd,
// confirmarGasto, confirmarAccion, avisar, avisoBreve, esperarJob,
// opcionesModeloVideoHtml, hgExtrasHtml, hgExtrasDe, hgPintarExtras,
// actualizarSelectResolucion, esModeloHiggsfield...).
// ──────────────────────────────────────────────

let contModelos = null;      // /api/continuas/modelos
let contActual = null;       // estado de la secuencia abierta
let contEnvio = false;       // hay una peticion que gasta en vuelo
let contPersonajes = [];    // nombres de la biblioteca
let contInicio = null;       // fotograma inicial elegido: {tipo: "subida", archivo} | {tipo: "galeria", ruta}
// Galerias de las que se puede elegir el fotograma inicial (mismo selector que Editar imagen).
const CONT_ORIGENES_INICIO = [
  ["cine", I18N.t("continua.CONT_ORIGENES_INICIO.cine_tomas_de_un_proyecto")],
  ["editar_imagen", I18N.t("continua.CONT_ORIGENES_INICIO.editar_imagen_ediciones_y_fotogramas")],
  ["higgsfield", I18N.t("continua.CONT_ORIGENES_INICIO.higgsfieldui")],
];
const CONT_ESTADOS = {
  pendiente: I18N.t("continua.CONT_ESTADOS.pendiente"), generando: I18N.t("continua.CONT_ESTADOS.generando"),
  revision: I18N.t("continua.CONT_ESTADOS.esperando_revision"),
  aprobado: I18N.t("continua.CONT_ESTADOS.aprobado"), desfasado: I18N.t("continua.CONT_ESTADOS.desfasado"),
  error: I18N.t("continua.CONT_ESTADOS.error"),
};

function contFmt(c) {
  if (typeof c !== "number") return "$ ?";
  // Importes de menos de un centimo (p. ej. SeedVR2): sin redondear a "$0.00".
  return c > 0 && c < 0.01 ? `$${c.toFixed(3)}` : fmtUsd(c);
}

// Pildora de coste del sistema (gris "$ ?" si es desconocido).
function contPill(c) {
  return `<span class="coste-boton ${typeof c === "number" ? "" : "pill-coste-desconocido"}">${contFmt(c)}</span>`;
}

async function contApi(url, opciones = {}) {
  const r = await fetch(url, opciones);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || I18N.t("continua.contApi.http", { status: r.status }));
  return data;
}

const contJson = (metodo, cuerpo) => ({
  method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo || {}),
});

let contToken = 0;

async function mostrarContinua(idInicial) {
  const token = ++contToken;
  const vigente = () => token === contToken && document.getElementById("cont-cuerpo");
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("continua.mostrarContinua.secuencia_continua")}</h2></div>
    <p class="cont-ayuda">${I18N.t("continua.mostrarContinua.videos_largos_que_parecen_una")}</p>
    <div class="panel-crear cont-barra">
      <label for="cont-lista">${I18N.t("continua.mostrarContinua.secuencia")}</label>
      <select id="cont-lista"><option value="">${I18N.t("continua.mostrarContinua.nueva_secuencia")}</option></select>
    </div>
    <div id="cont-cuerpo"><p class="cargando">${I18N.t("continua.mostrarContinua.cargando")}</p></div>`;
  try {
    await obtenerModelosHiggsfield();
    await hgPrecargarCine();
    contModelos = await fetchJson("/api/continuas/modelos");
  } catch (err) {
    if (!vigente()) return;
    document.getElementById("cont-cuerpo").innerHTML = `<p class="vacio">${I18N.t("continua.mostrarContinua.no_se_pudieron_cargar_los", { message: escapeHtml(err.message) })}</p>`;
    return;
  }
  const lista = await fetchJson("/api/continuas").catch(() => []);
  contPersonajes = (await fetchJson("/api/personajes").catch(() => [])).map((p) => p.nombre);
  if (!vigente()) return;
  const sel = document.getElementById("cont-lista");
  sel.innerHTML += lista.map((s) =>
    `<option value="${escapeHtml(s.id)}">${I18N.t("continua.mostrarContinua.aprobados", { nombre: escapeHtml(s.nombre), aprobados: s.aprobados, segmentos: s.segmentos })}</option>`).join("");
  sel.addEventListener("change", () => {
    fijarRutaDe("continua", sel.value ? ["continua", sel.value] : ["continua"]);  // atras vuelve a la anterior
    return sel.value ? contAbrir(sel.value) : contRenderNueva();
  });
  // La de la URL si existe; si no, la mas reciente.
  const elegido = (idInicial && lista.some((s) => s.id === idInicial) ? idInicial : "") || (lista[0] && lista[0].id) || "";
  sel.value = elegido;
  if (elegido) contAbrir(elegido);
  else contRenderNueva();
}

// ── Nueva secuencia ─────────────────────────────────────────────────────────

// Opciones de modelo: las del selector de Cine, solo las que sirven aqui.
function contOpcionesModeloHtml(seleccion) {
  const tmp = document.createElement("select");
  tmp.innerHTML = opcionesModeloVideoHtml(seleccion);
  tmp.querySelectorAll("option").forEach((o) => {
    const c = contModelos.modelos[o.value];
    if (!c) return o.remove();
    // Recomendaciones de continuidad (segun documentacion; ver app.py CONTINUA_CONTINUIDAD).
    const marca = c.continuidad === "recomendado" ? "continuidad" : c.continuidad === "aviso" ? "⚠ multi-shot" : null;
    if (marca) {
      const actuales = (o.dataset.etiquetas || "").split("|").filter(Boolean);
      o.dataset.etiquetas = [marca, ...actuales].join("|");
      o.textContent = `${o.textContent} ${c.continuidad === "recomendado" ? I18N.t("continua.contOpcionesModeloHtml.continuidad") : "⚠ multi-shot"}`;
    }
  });
  tmp.querySelectorAll("optgroup").forEach((g) => { if (!g.children.length) g.remove(); });
  return tmp.innerHTML;
}

function contCapacidadHtml(modelo) {
  const c = contModelos?.modelos[modelo];
  if (!c) return "";
  const empalme = c.inicio_exacto
    ? `<span class="chip-estado chip-ok">${I18N.t("continua.contCapacidadHtml.empalme_exacto")}</span> ${I18N.t("continua.contCapacidadHtml.el_video_empieza_en_el")}`
    : `<span class="chip-estado chip-pendiente">${I18N.t("continua.contCapacidadHtml.modelo_de_referencia")}</span> ${I18N.t("continua.contCapacidadHtml.usa_el_fotograma_como_referencia")}`;
  const reiny = c.reinyeccion
    ? (" " + I18N.t("continua.contCapacidadHtml.admite_reinyectar_la_referencia_del") + "")
    : (" " + I18N.t("continua.contCapacidadHtml.no_admite_reinyectar_el_personaje") + "");
  const continuidad = c.continuidad === "recomendado"
    ? `<p class="cont-nota"><span class="chip-estado chip-ok">${I18N.t("continua.contCapacidadHtml.recomendado_para_continuidad")}</span> ${escapeHtml(c.continuidad_nota)}</p>`
    : c.continuidad === "aviso"
      ? `<p class="cont-aviso"><span class="chip-estado cont-estado-desfasado">⚠ TIENDE A MULTI-SHOT</span> ${escapeHtml(c.continuidad_nota)}</p>`
      : "";
  const anclaje = c.anclaje
    ? `<p class="cont-nota">${I18N.t("continua.contCapacidadHtml.acepta_imagenes_de_referencia_ademas")}</p>` : "";
  return `<p class="cont-nota">${empalme}${reiny}</p>${continuidad}${anclaje}`;
}

function contRenderNueva() {
  contActual = null;
  fijarRutaDe("continua", ["continua"], { reemplazar: true });
  const cont = document.getElementById("cont-cuerpo");
  const porDefecto = ["kling-4", "seedance-1.5-pro"].find((m) => contModelos.modelos[m]) || Object.keys(contModelos.modelos)[0];
  cont.innerHTML = `
    <div class="panel-crear cont-form">
      <label for="cont-nombre">${I18N.t("continua.contRenderNueva.nombre")}</label>
      <input id="cont-nombre" placeholder="${I18N.t("continua.contRenderNueva.p_ej_paseo_por_la")}">
      <label>${I18N.t("continua.contRenderNueva.modo")}</label>
      <div class="tabs" id="cont-tabs-modo">
        <button type="button" class="tab-btn active" data-v="fotogramas">${I18N.t("continua.contRenderNueva.por_fotogramas_clave")}</button>
        <button type="button" class="tab-btn" data-v="encadenado">${I18N.t("continua.contRenderNueva.encadenado_por_ultimo_fotograma")}</button>
      </div>
      <p class="cont-nota" id="cont-modo-nota"></p>
      <label>${I18N.t("continua.contRenderNueva.fotograma_inicial")}</label>
      <div class="tabs" id="cont-tabs-inicio">
        <button type="button" class="tab-btn active" data-v="subida">${I18N.t("continua.contRenderNueva.subir_imagen")}</button>
        <button type="button" class="tab-btn" data-v="galeria">${I18N.t("continua.contRenderNueva.elegir_de_una_galeria")}</button>
        <button type="button" class="tab-btn" data-v="generar">${I18N.t("continua.contRenderNueva.generar_imagen_nueva")}</button>
      </div>
      <div id="cont-panel-inicio"></div>
      <img id="cont-imagen-previa" class="cont-previa hidden" alt="">
      <p class="cont-nota hidden" id="cont-imagen-etiqueta"></p>
      <label for="cont-modelo">${I18N.t("continua.contRenderNueva.modelo_de_video")}</label>
      <select id="cont-modelo">${contOpcionesModeloHtml(porDefecto)}</select>${hgExtrasHtml("video")}
      <div id="cont-capacidad"></div>
      <div id="cont-bloque-fotogramas" class="cont-opcion">
        <label for="cont-modelo-imagen">${I18N.t("continua.contRenderNueva.modelo_de_imagen_de_los")}</label>
        <select id="cont-modelo-imagen">${contOpcionesImagenHtml("")}</select>
        <p class="cont-nota">${I18N.t("continua.contRenderNueva.cada_final_se_genera_editando")}</p>
        <label>${I18N.t("continua.contRenderNueva.ubicacion_opcional")}</label>
        <div id="cont-ubicacion" data-elementos="ubicaciones" data-vacio="${I18N.t("continua.contRenderNueva.ninguna")}"></div>
        <label for="cont-descripcion-inicial">${I18N.t("continua.contRenderNueva.descripcion_del_fotograma_inicial_opcional")}</label>
        <textarea id="cont-descripcion-inicial" rows="2" placeholder="woman in a red coat standing by a window, soft morning light"></textarea>
        <label class="cont-check hidden" id="cont-autofix-fila"><input type="checkbox" id="cont-autofix"> <span id="cont-autofix-titulo"></span></label>
        <p class="cont-nota hidden" id="cont-autofix-nota"></p>
        <label class="cont-check"><input type="checkbox" id="cont-suavizar" checked> ${I18N.t("continua.contRenderNueva.suavizar_empalme")}</label>
        <p class="cont-nota">${I18N.t("continua.contRenderNueva.al_unir_fundido_de_fotogramas", { v: contModelos.fotogramas_fundido || 3 })}</p>
      </div>
      <label for="cont-duracion">${I18N.t("continua.contRenderNueva.duracion_por_segmento_s")}</label>
      <input id="cont-duracion" type="number" min="2" max="30" step="1" value="${contModelos.duracion_por_defecto || 9}">
      <label for="cont-resolucion">${I18N.t("continua.contRenderNueva.resolucion")}</label>
      <select id="cont-resolucion"></select>
      <label>${I18N.t("continua.contRenderNueva.personajes_de_referencia")}</label>
      <div id="cont-personaje" data-elementos="personajes" data-multiple data-titulo="${I18N.t("continua.contRenderNueva.personajes_de_referencia")}"></div>
      <p class="cont-nota" id="cont-personajes-nota"></p>
      <div id="cont-posiciones" class="cont-posiciones hidden"></div>
      <label class="cont-check hidden" id="cont-anclar-fila"><input type="checkbox" id="cont-anclar" checked> ${I18N.t("continua.contRenderNueva.anclar_al_fotograma_inicial_se")}</label>
      <label for="cont-prompts">${I18N.t("continua.contRenderNueva.prompts_uno_por_segmento")}</label>
      <textarea id="cont-prompts" rows="7" placeholder="she walks to the window&#10;she opens the curtains&#10;she looks outside"></textarea>
      <p class="cont-nota">${I18N.t("continua.contRenderNueva.una_linea_por_segmento_con")} <span id="cont-recuento"></span></p>
      <p class="cont-aviso hidden" id="cont-aviso-acercar"></p>
      <label class="cont-check"><input type="checkbox" id="cont-automatico"> ${I18N.t("continua.contRenderNueva.modo_automatico_sin_revision_entre")}</label>
      <p class="cont-nota">${I18N.t("continua.contRenderNueva.desactivado_por_defecto_tras_cada")}</p>
      <details class="cont-avanzadas" id="cont-avanzadas">
        <summary>${I18N.t("continua.contRenderNueva.opciones_avanzadas")}</summary>
        <p class="cont-nota">${I18N.t("continua.contRenderNueva.ya_vienen_con_sus_valores")}</p>
        <div id="cont-bloque-encadenado">
        <div class="cont-opcion">
          <label class="cont-check"><input type="checkbox" id="cont-restaurar" checked> ${I18N.t("continua.contRenderNueva.restaurar_calidad_entre_segmentos")}</label>
          <p class="cont-nota">${I18N.t("continua.contRenderNueva.mejora_el_fotograma_de_enlace", { fotogramas_enlace: contModelos.fotogramas_enlace })}</p>
          <select id="cont-restaurador">${contOpcionesRestauradorHtml(contModelos.restaurador_por_defecto)}</select>
          <p class="cont-nota" id="cont-restaurador-nota"></p>
        </div>
        <div class="cont-opcion">
          <label class="cont-check"><input type="checkbox" id="cont-refrescar"> ${I18N.t("continua.contRenderNueva.refrescar_identidad")}</label>
          <div class="cont-fila">
            <label for="cont-refrescar-cada">cada</label>
            <input id="cont-refrescar-cada" type="number" min="1" max="40" step="1" value="1" disabled>
            <span class="cont-nota" id="cont-refresco-precio"></span>
          </div>
          <label for="cont-modelo-refresco">${I18N.t("continua.contRenderNueva.modelo_de_refrescar_identidad")}</label>
          <select id="cont-modelo-refresco">${contOpcionesRefrescoHtml(contModelos.modelo_refresco_por_defecto)}</select>
          <p class="cont-nota">${I18N.t("continua.contRenderNueva.corrige_caras_y_pelo_cada")}</p>
        </div>
        <div id="cont-bloque-sufijo" class="cont-opcion">
          <label for="cont-sufijo">${I18N.t("continua.contRenderNueva.sufijo_anti_cortes")}</label>
          <input id="cont-sufijo" value="${escapeHtml(contModelos.sufijo_continuidad || "")}">
          <p class="cont-nota">${I18N.t("continua.contRenderNueva.se_anade_a_cada_prompt")}</p>
        </div>
        <label class="cont-check"><input type="checkbox" id="cont-recortar" checked> ${I18N.t("continua.contRenderNueva.al_unir_recortar_cada_segmento")}</label>
        <p class="cont-nota">${I18N.t("continua.contRenderNueva.cada_segmento_termina_donde_empieza")}</p>
        </div>
        <label class="cont-check"><input type="checkbox" id="cont-quitar" checked> ${I18N.t("continua.contRenderNueva.quitar_el_primer_fotograma_de")}</label>
        <p class="cont-nota">${I18N.t("continua.contRenderNueva.evita_el_fotograma_repetido_en")}</p>
      </details>
      <p class="cont-coste" id="cont-coste-nueva"></p>
      <button type="button" class="btn-primary" id="cont-crear">${I18N.t("continua.contRenderNueva.crear_secuencia")}</button>
      <span class="estado-linea" id="cont-crear-estado"></span>
    </div>`;
  const modelo = document.getElementById("cont-modelo");
  const res = document.getElementById("cont-resolucion");
  const personaje = document.getElementById("cont-personaje");
  const modeloRefresco = document.getElementById("cont-modelo-refresco");

  const modeloImagen = document.getElementById("cont-modelo-imagen");
  const ubicacion = document.getElementById("cont-ubicacion");
  const limitar = () => (contModoNuevo() === "fotogramas"
    ? contLimitarPersonajesFotogramas(personaje, modeloImagen.value || contModeloImagenDefecto(), !!contUbicacionForm())
    : contLimitarPersonajes(personaje, modelo.value, modeloRefresco.value, document.getElementById("cont-anclar").checked));
  const refrescarModelo = () => {
    const fotogramas = contModoNuevo() === "fotogramas";
    if (fotogramas) contResolucionesFlf(res, modelo.value);
    else actualizarSelectResolucion(res, modelo.value);
    hgPintarExtras(modelo);
    document.getElementById("cont-capacidad").innerHTML = fotogramas ? contCapacidadFlfHtml(modelo.value) : contCapacidadHtml(modelo.value);
    document.getElementById("cont-anclar-fila").classList.toggle("hidden", fotogramas || !contModelos.modelos[modelo.value]?.anclaje);
    // Opciones propias del modelo (1.0.15; el único que las tenía, Veo, se retiró el 8-nov-2026).
    const autofix = fotogramas ? contModelos.modelos_flf?.[modelo.value]?.opciones?.auto_fix : null;
    document.getElementById("cont-autofix-fila").classList.toggle("hidden", !autofix);
    document.getElementById("cont-autofix-nota").classList.toggle("hidden", !autofix);
    if (autofix) {
      document.getElementById("cont-autofix-titulo").textContent = autofix.titulo;
      document.getElementById("cont-autofix-nota").textContent = autofix.nota;
    }
    limitar();
    contEstimarNueva();
  };
  // Modo (1.0.11): "Por fotogramas clave" por defecto; cambia la lista de
  // modelos (solo primer y ultimo fotograma) y oculta lo que no aplica.
  const aplicarModo = () => {
    const fotogramas = contModoNuevo() === "fotogramas";
    modelo.innerHTML = fotogramas ? contOpcionesFlfHtml(contModelos.modelo_flf_por_defecto) : contOpcionesModeloHtml(porDefecto);
    document.getElementById("cont-bloque-fotogramas").classList.toggle("hidden", !fotogramas);
    document.getElementById("cont-bloque-encadenado").classList.toggle("hidden", fotogramas);
    document.getElementById("cont-bloque-sufijo").classList.toggle("hidden", fotogramas);
    document.getElementById("cont-modo-nota").textContent = fotogramas
      ? I18N.t("continua.aplicarModo.primero_se_generan_y_apruban")
      : I18N.t("continua.aplicarModo.cada_segmento_empieza_en_el");
    document.getElementById("cont-personajes-nota").textContent = fotogramas
      ? I18N.t("continua.aplicarModo.se_usan_para_generar_los")
      : I18N.t("continua.aplicarModo.se_usan_en_refrescar_identidad");
    refrescarModelo();
  };
  document.querySelectorAll("#cont-tabs-modo .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#cont-tabs-modo .tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      aplicarModo();
    });
  });
  modeloImagen.addEventListener("change", () => { limitar(); contEstimarNueva(); });
  personaje.addEventListener("elementos-cambio", contPintarPosicionesForm);
  ubicacion.addEventListener("elementos-cambio", () => { limitar(); contEstimarNueva(); });
  const refrescar = document.getElementById("cont-refrescar");
  const cada = document.getElementById("cont-refrescar-cada");
  const restaurar = document.getElementById("cont-restaurar");
  const restaurador = document.getElementById("cont-restaurador");
  const refrescarOpciones = () => {
    limitar();
    contPintarModeloImagen();
    document.getElementById("cont-refresco-precio").textContent = contTextoRefresco(modeloRefresco.value, contPersonajesForm().length);
    if (refrescar.checked && !contPersonajesForm().length) {
      refrescar.checked = false;
      avisar(I18N.t("continua.refrescarOpciones.para_refrescar_identidad_elige_antes"));
    }
    cada.disabled = !refrescar.checked;
    restaurador.disabled = !restaurar.checked;
    document.getElementById("cont-restaurador-nota").textContent = contModelos.restauradores[restaurador.value]?.nota || "";
    contEstimarNueva();
  };
  [refrescar, restaurar, restaurador, personaje, modeloRefresco, document.getElementById("cont-anclar")].forEach((el) => el.addEventListener("change", refrescarOpciones));
  cada.addEventListener("input", contEstimarNueva);
  refrescarOpciones();
  modelo.addEventListener("change", refrescarModelo);
  cont.querySelector(".cont-form").addEventListener("change", (e) => {
    if (e.target !== modelo) contEstimarNueva();
  });
  document.getElementById("cont-duracion").addEventListener("input", contEstimarNueva);
  document.getElementById("cont-prompts").addEventListener("input", contEstimarNueva);
  contInicio = null;
  document.querySelectorAll("#cont-tabs-inicio .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#cont-tabs-inicio .tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      contElegirInicio(null);
      contRenderPanelInicio(btn.dataset.v);
    });
  });
  contRenderPanelInicio("subida");
  document.getElementById("cont-crear").addEventListener("click", contCrear);
  aplicarModo();
}

// ── Modo "Por fotogramas clave" (1.0.11) ────────────────────────────────────

// ── Posiciones de los personajes (1.0.12) ──────────────────────────────────
// Con dos o mas personajes, donde esta cada uno en el fotograma inicial: va
// en el prompt de refresco y de fotogramas clave para que no se intercambien.
const CONT_POSICIONES = [["izquierda", I18N.t("continua.CONT_POSICIONES.izquierda")], ["centro", I18N.t("continua.CONT_POSICIONES.centro")], ["derecha", I18N.t("continua.CONT_POSICIONES.derecha")], ["fondo", I18N.t("continua.CONT_POSICIONES.fondo")]];

function contPosicionesHtml(nombres, posiciones, imagenUrl, desactivado = false) {
  if (nombres.length < 2) return "";
  const img = imagenUrl
    ? `<img class="cont-posiciones-img lightbox-trigger" data-lightbox-url="${imagenUrl}" data-lightbox-tipo="imagen" src="${imagenUrl}" alt="${I18N.t("continua.contPosicionesHtml.fotograma_inicial")}">`
    : `<div class="cont-foto-vacio">${I18N.t("continua.contPosicionesHtml.elige_el_fotograma_inicial")}</div>`;
  const filas = nombres.map((n) => `
      <label class="cont-fila cont-posicion-fila"><span class="cont-posicion-nombre">${escapeHtml(n)}</span>
        <select class="cont-posicion" data-nombre="${escapeHtml(n)}" ${desactivado ? "disabled" : ""}>
          <option value="">${I18N.t("continua.filas.elige")}</option>
          ${CONT_POSICIONES.map(([v, t]) => `<option value="${v}" ${posiciones?.[n] === v ? "selected" : ""}>${t}</option>`).join("")}
        </select></label>`).join("");
  const faltan = nombres.some((n) => !posiciones?.[n]);
  return `<div class="cont-posiciones-cuerpo">${img}<div class="cont-posiciones-filas">
      <p class="cont-nota">${I18N.t("continua.contPosicionesHtml.donde_esta_cada_personaje_en")}</p>
      ${filas}
      ${faltan ? I18N.t("continua.contPosicionesHtml.p_class_cont_aviso_falta") : ""}
    </div></div>`;
}

function contPosicionesDe(contenedor) {
  const r = {};
  contenedor?.querySelectorAll(".cont-posicion").forEach((s) => { if (s.value) r[s.dataset.nombre] = s.value; });
  return r;
}

function contPintarPosicionesForm() {
  const caja = document.getElementById("cont-posiciones");
  if (!caja) return;
  const nombres = contPersonajesForm();
  caja.innerHTML = contPosicionesHtml(nombres, contPosicionesDe(caja), contInicio?.url);
  caja.classList.toggle("hidden", nombres.length < 2);
  caja.onchange = () => { caja.innerHTML = contPosicionesHtml(contPersonajesForm(), contPosicionesDe(caja), contInicio?.url); };
}

function contModoNuevo() {
  return document.querySelector("#cont-tabs-modo .tab-btn.active")?.dataset.v || "fotogramas";
}

function contUbicacionForm() {
  return document.querySelector("#cont-ubicacion .miniatura-select.seleccionado")?.dataset.nombre || null;
}

// Modelo de imagen detectado del fotograma inicial (si se eligio de una galeria).
let contModeloImagenDetectado = null;
function contModeloImagenDefecto() {
  return contModelos.modelo_refresco_por_defecto;
}

function contPrecioSegundoFlf(m, resolucion) {
  if (m.precio == null) return null;
  return typeof m.precio === "number" ? m.precio : (m.precio[resolucion] ?? Math.min(...Object.values(m.precio)));
}

function contOpcionesFlfHtml(seleccion) {
  // 8-nov-2026: «Económicos» y «Pro» con el orden del catálogo central (los de Higgsfield, al final).
  return agruparPorGama("flf", Object.entries(contModelos.modelos_flf || {}).map(([k, m]) => {
    // Se muestra el precio de referencia (720p), el mismo con el que el catálogo ordena la lista, no el mínimo («desde»).
    const res = m.precio && typeof m.precio === "object" ? (m.precio["720p"] != null ? "720p" : Object.keys(m.precio)[0]) : null;
    const p = contPrecioSegundoFlf(m, res);
    const precio = m.precio == null ? I18N.t("continua.contOpcionesFlfHtml.higgsfield") : `${contFmt(p)}/s${res ? " @" + res : ""}`;
    const etiquetas = [...(k === contModelos.modelo_flf_por_defecto ? [I18N.t("continua.etiquetas.por_defecto")] : []), ...(m.disponible ? [] : [I18N.t("continua.etiquetas.falta_la_key")])];
    return { id: k, html: `<option value="${escapeHtml(k)}" ${k === seleccion ? "selected" : ""} ${datosOpcion({ nombre: m.titulo, desc: m.nota, precio, real: false, etiquetas })}>${escapeHtml(m.titulo)} — ${escapeHtml(precio)}</option>` };
  }));
}

function contResolucionesFlf(select, modelo) {
  const m = contModelos.modelos_flf?.[modelo];
  const anterior = select.value;
  const lista = m?.resoluciones || [];
  select.innerHTML = lista.length
    ? lista.map((r) => `<option ${r === anterior ? "selected" : ""}>${escapeHtml(r)}</option>`).join("")
    : `<option value="${NO_APLICA}">${I18N.t("continua.contResolucionesFlf.no_aplica")}</option>`;
  if (lista.length && !lista.includes(anterior)) select.value = lista.includes("720p") ? "720p" : lista[0];
  const dur = document.getElementById("cont-duracion");
  if (dur && m?.duraciones?.length) {
    dur.min = m.duraciones[0];
    dur.max = m.duraciones[m.duraciones.length - 1];
    if (!m.duraciones.includes(Number(dur.value))) {
      dur.value = m.duraciones.reduce((a, b) => (Math.abs(b - Number(dur.value)) < Math.abs(a - Number(dur.value)) ? b : a));
    }
  }
}

function contCapacidadFlfHtml(modelo) {
  const m = contModelos.modelos_flf?.[modelo];
  if (!m) return "";
  const durs = m.duraciones?.length ? `${m.duraciones[0]}–${m.duraciones[m.duraciones.length - 1]} s` : "";
  return `<p class="cont-nota"><span class="chip-estado chip-ok">${I18N.t("continua.contCapacidadFlfHtml.primer_y_ultimo_fotograma")}</span> ${escapeHtml(m.nota)}${durs ? (" " + I18N.t("continua.contCapacidadFlfHtml.duracion", { durs: escapeHtml(durs), v: "" }) + "") : ""}</p>${m.disponible ? "" : `<p class="cont-aviso">${I18N.t("continua.contCapacidadFlfHtml.falta_la_key_de_en", { v: m.proveedor === "byteplus" ? I18N.t("continua.contCapacidadFlfHtml.byteplus_bytedance") : I18N.t("continua.contCapacidadFlfHtml.higgsfield") })}</p>`}`;
}

// Modelos de imagen para los fotogramas (los de edicion de fal). Por
// defecto (1.0.12) GPT Image 2 medium; el que creo el fotograma inicial, si
// se sabe, sale marcado.
function contOpcionesImagenHtml(seleccion, nImagenes = 3) {
  const elegido = seleccion || contModelos.modelo_refresco_por_defecto;
  return Object.entries(contModelos.modelos_refresco || {}).map(([k, m]) => {
    const precio = m.precio_base == null ? null : m.precio_base + nImagenes * (m.precio_por_imagen || 0);
    const etiquetas = [...(k === contModelos.modelo_refresco_por_defecto ? [I18N.t("continua.etiquetas.por_defecto")] : []),
      ...(k === contModeloImagenDetectado ? [I18N.t("continua.etiquetas.creo_el_fotograma_inicial")] : []), ...(m.recomendado ? ["recomendado"] : [])];
    return `<option value="${escapeHtml(k)}" ${k === elegido ? "selected" : ""} ${datosOpcion({
      nombre: m.titulo, desc: m.max_imagenes ? I18N.t("continua.contOpcionesImagenHtml.hasta_imagenes", { max_imagenes: m.max_imagenes }) : "", precio: `${contFmt(precio)}/fotograma`, real: false,
      etiquetas,
    })}>${I18N.t("continua.contOpcionesImagenHtml.fotograma", { titulo: escapeHtml(m.titulo), v: k === contModeloImagenDetectado ? (" " + I18N.t("continua.contOpcionesImagenHtml.creo_el_fotograma_inicial") + "") : "", precio: contFmt(precio) })}</option>`;
  }).join("");
}

// Maximo de personajes en la edicion de un fotograma clave: la imagen a
// editar, el fotograma inicial (la ropa) y la ubicacion ocupan plaza.
function contLimitarPersonajesFotogramas(nodo, modeloImagen, conUbicacion) {
  const api = window.SelectorElementos?.de(nodo);
  if (!api) return;
  const m = contModelos.modelos_refresco?.[modeloImagen];
  if (!m?.max_imagenes) return api.fijarMaximo(null);
  const ocupadas = 2 + (conUbicacion ? 1 : 0);
  const max = Math.max(0, m.max_imagenes - ocupadas);
  api.fijarMaximo(max, I18N.t("continua.contLimitarPersonajesFotogramas.admite_imagenes_el_fotograma_a", { titulo: m.titulo, max_imagenes: m.max_imagenes, v: conUbicacion ? I18N.t("continua.contLimitarPersonajesFotogramas.la_ubicacion") : "", max: max }));
}

function contElegirInicio(origen) {
  contInicio = origen;
  contModeloImagenDetectado = null;
  contPintarModeloImagen();
  contPintarPosicionesForm();
  if (origen?.tipo === "galeria" && origen.ruta) {
    fetchJson(`/api/continuas/modelo-imagen-origen?ruta=${encodeURIComponent(origen.ruta)}`).then((d) => {
      if (contInicio !== origen) return;
      contModeloImagenDetectado = d.modelo || null;
      contPintarModeloImagen();
    }).catch(() => {});
  }
  const img = document.getElementById("cont-imagen-previa");
  const etq = document.getElementById("cont-imagen-etiqueta");
  img.classList.toggle("hidden", !origen);
  etq.classList.toggle("hidden", !origen);
  if (origen) {
    img.src = origen.url;
    etq.textContent = I18N.t("continua.contElegirInicio.fotograma_inicial", { v: origen.etiqueta || "" });
    img.onload = () => {
      if (contInicio !== origen) return;
      origen.dims = [img.naturalWidth, img.naturalHeight];
      etq.textContent = I18N.t("continua.contElegirInicio.fotograma_inicial_la_resolucion_a", { v: origen.etiqueta || "", naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight });
      contEstimarNueva();
    };
  }
}

function contRenderPanelInicio(modo) {
  const panel = document.getElementById("cont-panel-inicio");
  if (modo === "subida") {
    panel.innerHTML = `<input id="cont-imagen" type="file" accept="image/*">`;
    document.getElementById("cont-imagen").addEventListener("change", (e) => {
      const f = e.target.files[0];
      contElegirInicio(f ? { tipo: "subida", archivo: f, url: URL.createObjectURL(f), etiqueta: f.name } : null);
    });
    return;
  }
  if (modo === "generar") {
    // "Generar imagen nueva" (1.0.8): el mismo panel en toda la app; la
    // imagen queda en la galeria de Cine y entra como ruta de salidas/.
    panel.innerHTML = generarImagenNuevaHtml("cont-gen");
    conectarGenerarImagenNueva(panel.querySelector(".fi-generar"), ({ ruta, url }) =>
      contElegirInicio({ tipo: "galeria", ruta, url, etiqueta: I18N.t("continua.contRenderPanelInicio.imagen_generada") }));
    return;
  }
  panel.innerHTML = eiSelectorGaleriaHtml("cont-gal", CONT_ORIGENES_INICIO);
  eiConectarSelectorGaleria("cont-gal", "imagen", (item) =>
    contElegirInicio({ tipo: "galeria", ruta: item.ruta, url: item.url, etiqueta: item.etiqueta }));
}

function contPintarModeloImagen() {
  const sel = document.getElementById("cont-modelo-imagen");
  if (!sel) return;
  const valor = sel.value;
  sel.innerHTML = contOpcionesImagenHtml(valor, 2 + contPersonajesForm().length + (contUbicacionForm() ? 1 : 0));
  sel.dispatchEvent(new Event("change"));
}

// Prompts que piden acercarse (zoom, primer plano...): con un modelo de inicio
// exacto SIN referencias, al acercarse desde un plano general el modelo tiene
// que inventar las caras (caso real). 1.0.10.
const CONT_RE_ACERCAR = /\b(zoom(s|ed|ing)?\b|close[- ]?ups?\b|extreme close|push(es|ing)? in\b|dolly(ing)? in\b|moves? closer|(camera|shot) (moves|gets|comes|pushes) (closer|in)|tight(er)? (shot|framing)|face fills|closer (to|on) (his|her|their|the) face)/i;
const CONT_AVISO_ACERCAR = I18N.t("continua.global.sin_referencias_el_modelo_puede");

function contAvisoAcercar(modelo, prompts) {
  if (contModelos?.modelos_flf?.[modelo] && (contActual ? contActual.modo === "fotogramas" : contModoNuevo() === "fotogramas")) return "";
  const c = contModelos?.modelos?.[modelo];
  if (!c || !c.inicio_exacto || c.reinyeccion) return "";
  const segmentos = prompts.map((p, i) => (CONT_RE_ACERCAR.test(p || "") ? i + 1 : null)).filter(Boolean);
  if (!segmentos.length) return "";
  return prompts.length > 1 ? I18N.t("continua.contAvisoAcercar.segmento", { v: segmentos.length > 1 ? "s" : "", v2: segmentos.join(", "), CONT_AVISO_ACERCAR: CONT_AVISO_ACERCAR }) : `${CONT_AVISO_ACERCAR}.`;
}

function contPintarAvisoAcercar(el, modelo, prompts) {
  if (!el) return;
  const texto = contAvisoAcercar(modelo, prompts);
  el.textContent = texto;
  el.classList.toggle("hidden", !texto);
}

// Personajes elegidos en el formulario de nueva secuencia.
function contPersonajesForm() {
  return [...document.querySelectorAll("#cont-personaje .miniatura-select.seleccionado")].map((el) => el.dataset.nombre);
}

// Personajes de una secuencia ya creada (las de antes de 1.0.8 tenian uno).
function contPersonajesDe(e) {
  return e.personajes || (e.personaje ? [e.personaje] : []);
}

// Maximo de personajes: el menor entre el modelo de «Refrescar identidad»
// (la imagen a corregir ocupa una plaza) y, si el de video los reinyecta, el
// suyo (inicio y anclaje ocupan plaza). Mismo calculo que el backend.
function contLimitarPersonajes(nodo, modelo, modeloRefresco, anclar) {
  const api = window.SelectorElementos?.de(nodo);
  if (!api) return;
  const candidatos = [];
  const ref = contModelos.modelos_refresco?.[modeloRefresco];
  if (ref?.max_imagenes) candidatos.push([ref.max_imagenes - 2, I18N.t("continua.contLimitarPersonajes.admite_imagenes_el_fotograma_a", { titulo: ref.titulo, max_imagenes: ref.max_imagenes, v: ref.max_imagenes - 2 })]);
  const video = contModelos.max_refs_video?.[modelo];
  if (video && contModelos.modelos[modelo]?.reinyeccion) {
    const ocupadas = 1 + (anclar ? 1 : 0);
    candidatos.push([video - ocupadas, I18N.t("continua.contLimitarPersonajes.admite_imagenes_de_referencia_el", { modelo: modelo, video: video, v: anclar ? (" " + I18N.t("continua.contLimitarPersonajes.y_el_anclaje") + "") : "", ocupadas: ocupadas })]);
  }
  if (!candidatos.length) return api.fijarMaximo(null);
  const [max, motivo] = candidatos.reduce((a, b) => (b[0] < a[0] ? b : a));
  api.fijarMaximo(Math.max(0, max), motivo);
}

// Opciones del modelo de «Refrescar identidad» (modelos de edicion de fal).
function contOpcionesRefrescoHtml(seleccion, soloEstos = null) {
  return Object.entries(contModelos.modelos_refresco || {}).filter(([k]) => !soloEstos || soloEstos.includes(k)).map(([k, m]) =>
    `<option value="${escapeHtml(k)}" ${k === seleccion ? "selected" : ""} ${datosOpcion({
      nombre: m.titulo, desc: m.precio_por_imagen ? I18N.t("continua.contOpcionesRefrescoHtml.por_imagen_enviada", { precio_por_imagen: contFmt(m.precio_por_imagen) }) : "",
      precio: `${contFmt(contPrecioRefresco(k, 1))}/refresco`, real: false,
      etiquetas: [...(k === contModelos.modelo_refresco_por_defecto ? [I18N.t("continua.contOpcionesRefrescoHtml.por_defecto")] : []), ...(m.recomendado ? ["recomendado"] : [])],
    })}>${I18N.t("continua.contOpcionesRefrescoHtml.refresco", { titulo: escapeHtml(m.titulo), v: contFmt(contPrecioRefresco(k, 1)) })}</option>`).join("");
}

// Un refresco con `nPersonajes` referencias (GPT Image cobra cada imagen).
function contPrecioRefresco(modelo, nPersonajes) {
  const m = contModelos.modelos_refresco?.[modelo];
  if (!m || m.precio_base == null) return null;
  // El fotograma + una por personaje + el fotograma inicial (la ropa correcta).
  return m.precio_base + (2 + Math.max(1, nPersonajes)) * (m.precio_por_imagen || 0);
}

function contTextoRefresco(modelo, nPersonajes) {
  const m = contModelos.modelos_refresco?.[modelo];
  return I18N.t("continua.contTextoRefresco.segmentos_cada_uno_con", { v: contFmt(contPrecioRefresco(modelo, nPersonajes)), v2: m?.titulo || modelo, v3: nPersonajes > 1 ? I18N.t("continua.contTextoRefresco.las_referencias_de_personajes", { nPersonajes: nPersonajes }) : I18N.t("continua.contTextoRefresco.la_referencia_del_personaje") });
}

function contOpcionesRestauradorHtml(seleccion) {
  return Object.entries(contModelos.restauradores).map(([k, r]) =>
    `<option value="${escapeHtml(k)}" ${k === seleccion ? "selected" : ""} ${datosOpcion({ nombre: r.titulo, desc: r.nota, precio: `${contFmt(r.precio_1080p)} @1080p`, real: false, etiquetas: k === contModelos.restaurador_por_defecto ? ["recomendado"] : [] })}>${I18N.t("continua.contOpcionesRestauradorHtml.fotograma_1080p", { titulo: escapeHtml(r.titulo), precio_1080p: contFmt(r.precio_1080p) })}</option>`).join("");
}

function contOpcionesCalidad() {
  const refrescar = document.getElementById("cont-refrescar")?.checked;
  return {
    restaurar: document.getElementById("cont-restaurar").checked,
    modelo_restauracion: document.getElementById("cont-restaurador").value,
    refrescar_cada: refrescar ? Math.max(1, Math.round(Number(document.getElementById("cont-refrescar-cada").value) || 1)) : 0,
  };
}

function contConfigFormulario() {
  const modelo = document.getElementById("cont-modelo");
  const resolucion = document.getElementById("cont-resolucion").value;
  return {
    modelo: modelo.value,
    duracion: Number(document.getElementById("cont-duracion").value),
    resolucion: resolucion === NO_APLICA ? null : resolucion,
    parametros_hg: esModeloHiggsfield(modelo.value) ? (hgExtrasDe(modelo) || {}) : null,
  };
}

function contConfigFotogramas() {
  return {
    modo: "fotogramas",
    modelo_imagen: document.getElementById("cont-modelo-imagen").value || contModeloImagenDefecto(),
    ubicacion: contUbicacionForm(),
  };
}

function contPromptsFormulario() {
  return document.getElementById("cont-prompts").value.split("\n").map((l) => l.trim()).filter(Boolean);
}

let contTimerEstimar = null;
function contEstimarNueva() {
  clearTimeout(contTimerEstimar);
  contTimerEstimar = setTimeout(async () => {
    const el = document.getElementById("cont-coste-nueva");
    const recuento = document.getElementById("cont-recuento");
    if (!el) return;
    const prompts = contPromptsFormulario();
    const config = contConfigFormulario();
    const fotogramas = contModoNuevo() === "fotogramas";
    contPintarAvisoAcercar(document.getElementById("cont-aviso-acercar"), config.modelo, prompts);
    recuento.textContent = prompts.length
      ? I18N.t("continua.contEstimarNueva.segmento_s_en_total", { length: prompts.length, v: prompts.length === 1 ? "" : "s", v2: prompts.length * (config.duracion || 0) }) : "";
    try {
      const d = await contApi("/api/continuas/estimar", contJson("POST", {
        ...config, segmentos: Math.max(1, prompts.length), personajes: contPersonajesForm(),
        modelo_refresco: document.getElementById("cont-modelo-refresco").value,
        anclar_inicio: document.getElementById("cont-anclar").checked,
        automatico: document.getElementById("cont-automatico").checked, ...contOpcionesCalidad(),
        ...(contInicio?.dims ? { ancho: contInicio.dims[0], alto: contInicio.dims[1] } : {}),
        ...(fotogramas ? contConfigFotogramas() : {}),
      }));
      if (d.modo === "fotogramas") {
        // Dos partes: fotogramas clave e imagen, y videos.
        el.innerHTML = `${I18N.t("continua.contEstimarNueva.coste_estimado")} <strong>${I18N.t("continua.contEstimarNueva.fotogramas_clave", { segmentos: d.segmentos, por_fotograma: contFmt(d.por_fotograma), total_fotogramas: contFmt(d.total_fotogramas) })}</strong> + <strong>${I18N.t("continua.contEstimarNueva.videos_s", { segmentos: d.segmentos, duracion: config.duracion, total_videos: contFmt(d.total_videos) })}</strong> → <strong>${contFmt(d.total)}</strong> <span class="cont-proc">${I18N.t("continua.contEstimarNueva.la_propuesta_de_prompts_con", { procedencia: escapeHtml(d.procedencia) })}</span>`;
        el.dataset.coste = d.total ?? "";
        return;
      }
      const refrescos = d.refrescos ? (" " + I18N.t("continua.contEstimarNueva.refresco", { refrescos: d.refrescos, v: d.refrescos === 1 ? "" : "s", por_refresco: contFmt(d.por_refresco) }) + "") : "";
      const restauraciones = d.restauraciones ? (" " + I18N.t("continua.contEstimarNueva.restauraci", { restauraciones: d.restauraciones, v: d.restauraciones === 1 ? "ón" : "ones", por_restauracion: contFmt(d.por_restauracion) }) + "") : "";
      el.innerHTML = `${I18N.t("continua.contEstimarNueva.coste_estimado")} <strong>${I18N.t("continua.contEstimarNueva.s_segmento", { segmentos: d.segmentos, duracion: config.duracion, por_segmento: contFmt(d.por_segmento), restauraciones: restauraciones, refrescos: refrescos, total: contFmt(d.total) })}</strong> <span class="cont-proc">(${escapeHtml(d.procedencia)})</span>`;
      el.dataset.coste = d.total ?? "";
    } catch (err) {
      el.textContent = I18N.t("continua.contEstimarNueva.no_se_puede_estimar", { message: err.message });
      el.dataset.coste = "";
    }
  }, 250);
}

async function contCrear() {
  const boton = document.getElementById("cont-crear");
  const estado = document.getElementById("cont-crear-estado");
  if (!contInicio) return avisar(I18N.t("continua.contCrear.elige_el_fotograma_inicial_subelo"));
  const prompts = contPromptsFormulario();
  if (!prompts.length) return avisar(I18N.t("continua.contCrear.escribe_al_menos_un_prompt"));
  const posiciones = contPosicionesDe(document.getElementById("cont-posiciones"));
  if (contPersonajesForm().length >= 2 && contPersonajesForm().some((n) => !posiciones[n])) {
    return avisar(I18N.t("continua.contCrear.indica_donde_esta_cada_personaje"));
  }
  const datos = {
    nombre: document.getElementById("cont-nombre").value.trim(),
    ...contConfigFormulario(),
    personajes: contPersonajesForm(),
    modelo_refresco: document.getElementById("cont-modelo-refresco").value,
    automatico: document.getElementById("cont-automatico").checked,
    quitar_primer_fotograma: document.getElementById("cont-quitar").checked,
    recortar_en_enlace: document.getElementById("cont-recortar").checked,
    ...contOpcionesCalidad(),
    sufijo_continuidad: document.getElementById("cont-sufijo").value.trim(),
    anclar_inicio: document.getElementById("cont-anclar").checked,
    posiciones,
    prompts,
  };
  if (contModoNuevo() === "fotogramas") {
    Object.assign(datos, contConfigFotogramas(), {
      // "" = el servidor usa el del fotograma inicial si lo sabe.
      modelo_imagen: document.getElementById("cont-modelo-imagen").value || null,
      descripcion_inicial: document.getElementById("cont-descripcion-inicial").value.trim(),
      suavizar_empalme: document.getElementById("cont-suavizar").checked,
      opciones_modelo: { auto_fix: document.getElementById("cont-autofix").checked },
    });
  } else {
    datos.modo = "encadenado";
  }
  const fd = new FormData();
  if (contInicio.tipo === "galeria") fd.append("imagen_ruta", contInicio.ruta);
  else fd.append("imagen", contInicio.archivo);
  fd.append("datos", JSON.stringify(datos));
  boton.disabled = true;
  estado.textContent = I18N.t("continua.contCrear.creando");
  try {
    const e = await contApi("/api/continuas", { method: "POST", body: fd });
    avisoBreve(I18N.t("continua.contCrear.secuencia_creada", { nombre: e.nombre }));
    await mostrarContinua(e.id);
  } catch (err) {
    estado.textContent = I18N.t("continua.contCrear.error", { message: err.message });
    boton.disabled = false;
  }
}

// ── Secuencia abierta ───────────────────────────────────────────────────────

async function contAbrir(id) {
  fijarRutaDe("continua", ["continua", id], { reemplazar: true });
  try {
    contRender(await fetchJson(`/api/continuas/${encodeURIComponent(id)}`));
  } catch (err) {
    if (!document.getElementById("cont-cuerpo")) return;
    document.getElementById("cont-cuerpo").innerHTML = `<p class="vacio">${I18N.t("continua.contAbrir.no_se_pudo_abrir_la", { message: escapeHtml(err.message) })}</p>`;
  }
}

function contSiguiente(e) {
  // Mismo criterio que secuencia_continua.siguiente_a_generar.
  if (e.modo === "fotogramas" && !e.fotogramas_listos) {
    return { bloqueo: I18N.t("continua.contSiguiente.aprueba_todos_los_fotogramas_clave") };
  }
  for (const s of e.segmentos) {
    if (s.restaurando) return { bloqueo: I18N.t("continua.contSiguiente.restaurando_la_calidad_del_final", { v: s.indice + 1 }) };
    if (s.refrescando) return { bloqueo: I18N.t("continua.contSiguiente.refrescando_la_identidad_al_final", { v: s.indice + 1 }) };
    if (s.estado === "aprobado") {
      const elegida = (s.tomas || []).find((t) => t.numero === s.toma_elegida);
      if (s.indice + 1 < e.segmentos.length && (elegida?.refrescos || []).some((r) => r.estado === "revision")) {
        return { bloqueo: I18N.t("continua.contSiguiente.el_refresco_de_identidad_del", { v: s.indice + 1 }) };
      }
      continue;
    }
    if (s.estado === "revision") {
      const cortes = (s.tomas || []).find((t) => t.numero === s.toma_elegida)?.cortes || [];
      return { bloqueo: cortes.length
        ? I18N.t("continua.contSiguiente.el_segmento_tiene_un_corte", { v: s.indice + 1, v2: cortes[0].toFixed(2) })
        : I18N.t("continua.contSiguiente.el_segmento_espera_tu_revision", { v: s.indice + 1 }) };
    }
    if (s.estado === "generando") return { bloqueo: I18N.t("continua.contSiguiente.generando_el_segmento", { v: s.indice + 1 }) };
    return { indice: s.indice };
  }
  return { fin: true };
}

// Fotograma de enlace (el mas nitido de los ultimos) y "Restaurar calidad"
// (antes/despues ampliable, rehacer o reintentar, con su coste).
function contCalidadHtml(e, s, elegida, generando) {
  const n = s.indice + 1;
  if (!elegida || n === e.segmentos.length) return "";
  const enl = elegida.enlace;
  const nota = enl
    ? `<p class="cont-nota">${I18N.t("continua.contCalidadHtml.fotograma_de_enlace_el_mas", { candidatos: enl.candidatos, v: enl.ms_antes_del_final ? (" " + I18N.t("continua.contCalidadHtml.ms_antes_del_final", { ms_antes_del_final: enl.ms_antes_del_final }) + "") : (" " + I18N.t("continua.contCalidadHtml.el_ultimo") + ""), v2: !enl.posicion ? "" : e.recortar_en_enlace
        ? I18N.t("continua.contCalidadHtml.al_unir_este_segmento_se", { ms_antes_del_final: enl.ms_antes_del_final })
        : I18N.t("continua.contCalidadHtml.el_empalme_puede_saltar_unos") })}</p>` : "";
  const r = elegida.restauracion;
  const precio = e.costes.por_restauracion;
  if (s.restaurando) return `<div class="cont-refresco cont-calidad">${nota}<p class="cont-nota"><span class="spinner"></span> ${I18N.t("continua.contCalidadHtml.restaurando_la_calidad_del_fotograma")}</p></div>`;
  if (r?.estado === "ok") {
    return `
      <div class="cont-refresco cont-calidad">
        <p class="cont-seg-num">${I18N.t("continua.contCalidadHtml.calidad_restaurada", { v: escapeHtml(r.titulo || r.modelo) })}</p>
        ${nota}
        <div class="cont-antes-despues">
          <figure><img class="lightbox-trigger" data-lightbox-url="${r.antes_url}" data-lightbox-tipo="imagen" src="${r.antes_url}" alt="${I18N.t("continua.contCalidadHtml.antes")}"><figcaption>${I18N.t("continua.contCalidadHtml.antes_2", { v: r.origen ? `${r.origen[0]}×${r.origen[1]}` : "" })}</figcaption></figure>
          <figure><img class="lightbox-trigger" data-lightbox-url="${r.imagen_url}" data-lightbox-tipo="imagen" src="${r.imagen_url}" alt="${I18N.t("continua.contCalidadHtml.despues")}"><figcaption>${I18N.t("continua.contCalidadHtml.despues_2", { ancho: r.ancho, alto: r.alto, v: r.factor ? ` (×${r.factor})` : "" })}</figcaption></figure>
        </div>
        <div class="cont-seg-acciones">
          <button type="button" class="btn-gasto-sec" data-cont="restaurar" data-n="${n}" ${generando ? "disabled" : ""}>${I18N.t("continua.contCalidadHtml.rehacer_restauracion", { precio: contPill(precio) })}</button>
        </div>
      </div>`;
  }
  if (r?.estado === "error") {
    return `
      <div class="cont-refresco cont-calidad">
        ${nota}
        <p class="cont-error">${I18N.t("continua.contCalidadHtml.no_se_pudo_restaurar_la", { error: escapeHtml(r.error) })}</p>
        <div class="cont-seg-acciones">
          <button type="button" class="btn-gasto-sec" data-cont="restaurar" data-n="${n}" ${generando ? "disabled" : ""}>${I18N.t("continua.contCalidadHtml.reintentar_restauracion", { precio: contPill(precio) })}</button>
        </div>
      </div>`;
  }
  const accion = e.restaurar
    ? `<p class="cont-nota">${I18N.t("continua.contCalidadHtml.se_restaurara_al_generar_el")}</p>`
    : `<div class="cont-seg-acciones"><button type="button" class="btn-gasto-sec" data-cont="restaurar" data-n="${n}" ${generando ? "disabled" : ""}>${I18N.t("continua.contCalidadHtml.restaurar_calidad", { precio: contPill(precio) })}</button></div>`;
  return `<div class="cont-refresco cont-calidad">${nota}${accion}</div>`;
}

// "Refrescar identidad" al final de un segmento: boton, en curso, y la
// revision antes/despues del fotograma corregido (o el ya en uso).
function contRefrescoHtml(e, s, elegida, generando) {
  const n = s.indice + 1;
  if (n === e.segmentos.length || !elegida) return "";
  const refrescos = elegida.refrescos || [];
  const enRevision = refrescos.find((r) => r.estado === "revision");
  const enUso = refrescos.find((r) => r.estado === "aprobado");
  // Rechazo del filtro de contenido: en el mismo error, reintentar con otro modelo (1.0.10).
  // Filtro: cualquier otro modelo. Sin saldo o key rechazada (1.0.14): solo
  // los de OTRO proveedor (los del mismo fallarian igual).
  const otros = contModelosParaReintento(s.refresco_error_cuenta ? s.refresco_error_proveedor : null, s.refresco_error_modelo);
  const reintento = (s.refresco_error_filtro || s.refresco_error_sin_resultado || s.refresco_error_cuenta) && otros.length ? `
    <div class="cont-fila cont-reintento">
      <label for="cont-reintento-${n}">${I18N.t("continua.contRefrescoHtml.reintentar_con_otro_modelo")}</label>
      <select id="cont-reintento-${n}" class="cont-reintento-modelo">${contOpcionesRefrescoHtml(
        otros.includes(contModelos.modelo_refresco_por_defecto) ? contModelos.modelo_refresco_por_defecto : otros[0], otros)}</select>
      <button type="button" class="btn-gasto-sec" data-cont="refrescar-otro" data-n="${n}" ${generando ? "disabled" : ""}>${I18N.t("continua.contRefrescoHtml.reintentar")}</button>
    </div>` : "";
  const error = s.refresco_error ? `<div class="cont-error-bloque"><p class="cont-error">${escapeHtml(s.refresco_error)}</p>${reintento}${s.refresco_error_cuenta && !otros.length ? `<p class="cont-nota">${escapeHtml(contSinOtroProveedor(s.refresco_error_proveedor))}</p>` : ""}</div>` : "";
  // Aviso si cambiaron mucho los colores dominantes (posible cambio de ropa).
  const avisoColor = (r) => (r.cambio_color?.aviso
    ? `<p class="cont-aviso"><span class="chip-estado cont-estado-desfasado">${I18N.t("continua.avisoColor.colores")}</span> ${I18N.t("continua.avisoColor.los_colores_dominantes_cambiaron_mucho", { v: Math.round(r.cambio_color.distancia * 100), v2: r.cambio_color.zona === "centro" ? I18N.t("continua.avisoColor.en_la_zona_central") : I18N.t("continua.avisoColor.en_toda_la_imagen") })}</p>`
    : "");
  if (s.refrescando) {
    return `<div class="cont-refresco"><p class="cont-nota"><span class="spinner"></span> ${I18N.t("continua.contRefrescoHtml.refrescando_la_identidad_del_ultimo")}</p></div>`;
  }
  const avisoIntercambio = (r) => (r.intercambio?.aviso ? contAvisoIntercambioHtml("refresco") : "");
  const antesDespues = (r) => `
    <div class="cont-antes-despues">
      <figure><img class="lightbox-trigger" data-lightbox-url="${r.antes_url || elegida.ultimo_fotograma_url}" data-lightbox-tipo="imagen" src="${r.antes_url || elegida.ultimo_fotograma_url}" alt="${I18N.t("continua.antesDespues.antes")}"><figcaption>${I18N.t("continua.antesDespues.antes_2", { v: elegida.restauracion?.estado === "ok" ? "restaurado" : I18N.t("continua.antesDespues.fotograma_de_enlace") })}</figcaption></figure>
      <figure><img class="lightbox-trigger" data-lightbox-url="${r.imagen_url}" data-lightbox-tipo="imagen" src="${r.imagen_url}" alt="${I18N.t("continua.antesDespues.despues")}"><figcaption>${I18N.t("continua.antesDespues.despues_identidad_refrescada")}</figcaption></figure>
    </div>`;
  if (enRevision) {
    return `
      <div class="cont-refresco cont-refresco-revision">
        <p class="cont-seg-num">${I18N.t("continua.contRefrescoHtml.refresco_de_identidad_revision")}</p>
        ${antesDespues(enRevision)}
        ${avisoIntercambio(enRevision)}
        ${avisoColor(enRevision)}
        <p class="cont-nota">${I18N.t("continua.contRefrescoHtml.si_lo_usas_el_segmento", { v: n + 1 })}</p>
        <div class="cont-seg-acciones">
          <button type="button" class="mini-btn btn-primary" data-cont="usar-refresco" data-n="${n}" data-refresco="${enRevision.numero}" ${generando ? "disabled" : ""}>${I18N.t("continua.contRefrescoHtml.usar_como_inicio_del_segmento", { v: n + 1 })}</button>
          <button type="button" class="mini-btn" data-cont="descartar-refresco" data-n="${n}" data-refresco="${enRevision.numero}" ${generando ? "disabled" : ""}>${I18N.t("continua.contRefrescoHtml.descartar")}</button>
        </div>
      </div>`;
  }
  const puede = contPersonajesDe(e).length && ["revision", "aprobado"].includes(s.estado) && !generando;
  const boton = `<button type="button" class="btn-gasto-sec" data-cont="refrescar" data-n="${n}" ${puede ? "" : "disabled"}
      title="${contPersonajesDe(e).length ? "" : I18N.t("continua.contRefrescoHtml.elige_antes_el_personaje_de")}">${enUso ? I18N.t("continua.contRefrescoHtml.volver_a_refrescar") : I18N.t("continua.contRefrescoHtml.refrescar_identidad")} ${contPill(e.costes.por_refresco)}</button>${puede && !reintento ? `
      <details class="cont-regenerar-con">
        <summary>${I18N.t("continua.contRefrescoHtml.refrescar_con")}</summary>
        <div class="cont-fila">
          <select class="cont-refrescar-con-modelo">${contOpcionesRefrescoHtml(e.modelo_refresco || contModelos.modelo_refresco_por_defecto)}</select>
          <button type="button" class="btn-gasto-sec" data-cont="refrescar-otro" data-n="${n}">${I18N.t("continua.contRefrescoHtml.refrescar_con_este_modelo")}</button>
        </div>
        <p class="cont-nota">${I18N.t("continua.contRefrescoHtml.solo_para_este_refresco_el")}</p>
      </details>` : ""}`;
  if (enUso) {
    return `
      <div class="cont-refresco">
        <p class="cont-seg-num">${I18N.t("continua.contRefrescoHtml.inicio_del_segmento_fotograma_refrescado", { v: String(n + 1).padStart(2, "0") })}</p>
        ${antesDespues(enUso)}
        ${avisoIntercambio(enUso)}
        ${avisoColor(enUso)}
        ${error}
        <div class="cont-seg-acciones">
          <button type="button" class="mini-btn" data-cont="descartar-refresco" data-n="${n}" data-refresco="${enUso.numero}" ${generando ? "disabled" : ""}>${I18N.t("continua.contRefrescoHtml.volver_al_fotograma_original")}</button>
          ${boton}
        </div>
      </div>`;
  }
  return `<div class="cont-refresco">${error}${boton}${contPersonajesDe(e).length ? "" : `<p class="cont-nota">${I18N.t("continua.contRefrescoHtml.para_refrescar_la_identidad_elige")}</p>`}</div>`;
}

// Aviso rojo de posible intercambio de personajes (1.0.12): las mitades
// izquierda y derecha se cruzaron entre el antes y el despues.
function contAvisoIntercambioHtml(donde) {
  return `<p class="cont-error cont-aviso-intercambio"><strong>${I18N.t("continua.contAvisoIntercambioHtml.posible_intercambio_de_personajes")}</strong> ${I18N.t("continua.contAvisoIntercambioHtml.la_izquierda_del_resultado_se", { v: donde === "refresco" ? I18N.t("continua.contAvisoIntercambioHtml.no_se_usa_solo_ni") : I18N.t("continua.contAvisoIntercambioHtml.no_se_aprueba_en_bloque") })}</p>`;
}

// ── Reparto por segmento (1.2.0) ───────────────────────────────────────────
// Cada segmento hereda con quién termina el anterior. Aquí se elige quién
// entra (por dónde y dónde termina) y quién sale (por dónde); el resto sigue.
const CONT_ENTRADAS = [["izquierda", I18N.t("continua.CONT_ENTRADAS.por_la_izquierda")], ["derecha", I18N.t("continua.CONT_ENTRADAS.por_la_derecha")], ["fondo", I18N.t("continua.CONT_ENTRADAS.desde_el_fondo")],
  ["camara", I18N.t("continua.CONT_ENTRADAS.detras_de_camara")], ["presente", I18N.t("continua.CONT_ENTRADAS.ya_presente_en_el_plano")]];
const CONT_SALIDAS = [["izquierda", I18N.t("continua.CONT_SALIDAS.por_la_izquierda")], ["derecha", I18N.t("continua.CONT_SALIDAS.por_la_derecha")], ["fondo", I18N.t("continua.CONT_SALIDAS.hacia_el_fondo")],
  ["camara", I18N.t("continua.CONT_SALIDAS.por_detras_de_camara")]];
const contOpts = (lista, valor) => lista.map(([v, t]) => `<option value="${v}" ${v === valor ? "selected" : ""}>${t}</option>`).join("");
const contTexto = (lista, v) => (lista.find((x) => x[0] === v) || [v, v])[1].toLowerCase();

function contRepartoHtml(e, s, generando) {
  const r = s.reparto;
  if (!r) return "";
  const n = s.indice + 1;
  const bloqueado = generando || s.estado === "generando";
  const posTxt = (v) => (CONT_POSICIONES.find((x) => x[0] === v) || [v, v])[1].toLowerCase();
  const chips = [
    ...r.siguen.map((p) => `<span class="cont-rep-chip cont-rep-sigue">${I18N.t("continua.contRepartoHtml.sigue", { p: escapeHtml(p) })}</span>`),
    ...r.entran.map((c) => `<span class="cont-rep-chip cont-rep-entra">${I18N.t("continua.contRepartoHtml.entra", { personaje: escapeHtml(c.personaje) })} <small>${escapeHtml(contTexto(CONT_ENTRADAS, c.por))} → ${escapeHtml(posTxt(c.posicion))}</small></span>`),
    ...r.salen.map((c) => `<span class="cont-rep-chip cont-rep-sale">${I18N.t("continua.contRepartoHtml.sale", { personaje: escapeHtml(c.personaje) })} <small>${escapeHtml(contTexto(CONT_SALIDAS, c.por))}</small></span>`),
  ].join("") || `<span class="cont-nota">${I18N.t("continua.contRepartoHtml.sin_personajes_de_referencia_en")}</span>`;
  const salida = Object.fromEntries(r.salen.map((c) => [c.personaje, c.por]));
  const filasInicio = r.inicio.map((p) => `
      <label class="cont-fila cont-rep-fila"><span class="cont-rep-nombre">${escapeHtml(p)}</span>
        <select class="cont-rep-sale" data-nombre="${escapeHtml(p)}" ${bloqueado ? "disabled" : ""}>
          <option value="">${I18N.t("continua.filasInicio.sigue_en_el_plano")}</option>
          ${CONT_SALIDAS.map(([v, t]) => `<option value="${v}" ${salida[p] === v ? "selected" : ""}>${I18N.t("continua.filasInicio.sale", { v: t.toLowerCase() })}</option>`).join("")}
        </select></label>`).join("");
  const filasEntran = r.entran.map((c) => `
      <div class="cont-fila cont-rep-fila cont-rep-entra-fila" data-nombre="${escapeHtml(c.personaje)}"><span class="cont-rep-nombre">${escapeHtml(c.personaje)}</span>
        <select class="cont-rep-entra-por" ${bloqueado ? "disabled" : ""}><option value="">${I18N.t("continua.filasEntran.no_entra_quitar")}</option>${contOpts(CONT_ENTRADAS, c.por)}</select>
        <select class="cont-rep-entra-pos" ${bloqueado ? "disabled" : ""}>${contOpts(CONT_POSICIONES, c.posicion)}</select>
      </div>`).join("");
  return `
    <div class="cont-reparto" data-n="${n}">
      <div class="cont-rep-chips"><span class="visor-dato-k">${I18N.t("continua.contRepartoHtml.reparto")}</span>${chips}</div>
      ${s.aviso_reparto ? `<p class="cont-aviso">${escapeHtml(s.aviso_reparto)}</p>` : ""}
      ${r.movimientos ? `<p class="cont-nota">${I18N.t("continua.contRepartoHtml.se_anade_al_prompt")} <em>${escapeHtml(r.movimientos)}</em></p>` : ""}
      <details class="cont-rep-editar">
        <summary>${I18N.t("continua.contRepartoHtml.cambiar_reparto_quien_entra_o")}</summary>
        ${r.inicio.length ? `<p class="cont-nota">${I18N.t("continua.contRepartoHtml.al_empezar_el_segmento_estan", { n: n })}</p>${filasInicio}` : `<p class="cont-nota">${I18N.t("continua.contRepartoHtml.al_empezar_el_segmento_no", { n: n })}</p>`}
        ${filasEntran ? `<p class="cont-nota">${I18N.t("continua.contRepartoHtml.entran_en_este_segmento")}</p>${filasEntran}` : ""}
        <p class="cont-nota">${I18N.t("continua.contRepartoHtml.anadir_un_personaje_que_entra", { v: e.modo === "fotogramas" ? (" " + I18N.t("continua.contRepartoHtml.su_referencia_va_al_fotograma") + "") : (" " + I18N.t("continua.contRepartoHtml.solo_con_modelos_que_aceptan") + "") })}</p>
        <div class="cont-fila cont-rep-nuevo">
          <div class="cont-rep-nuevo-sel" data-elementos="personajes" data-titulo="${I18N.t("continua.contRepartoHtml.personaje_que_entra")}" data-vacio="${I18N.t("continua.contRepartoHtml.ninguno")}" ${bloqueado ? "data-desactivado" : ""}></div>
          <select class="cont-rep-nuevo-por" ${bloqueado ? "disabled" : ""}>${contOpts(CONT_ENTRADAS, "derecha")}</select>
          <label class="cont-nota">${I18N.t("continua.contRepartoHtml.y_termina")}</label>
          <select class="cont-rep-nuevo-pos" ${bloqueado ? "disabled" : ""}>${contOpts(CONT_POSICIONES, "derecha")}</select>
        </div>
        <div class="cont-seg-acciones">
          <button type="button" class="mini-btn btn-primary" data-cont="guardar-reparto" data-n="${n}" ${bloqueado ? "disabled" : ""}>${I18N.t("continua.contRepartoHtml.guardar_reparto")}</button>
          <span class="cont-nota">${I18N.t("continua.contRepartoHtml.no_gasta_las_tomas_hechas")}</span>
        </div>
      </details>
    </div>`;
}

function contRepartoDe(caja) {
  const cambios = [];
  caja.querySelectorAll(".cont-rep-sale").forEach((s) => {
    if (s.value) cambios.push({ personaje: s.dataset.nombre, accion: "sale", por: s.value });
  });
  caja.querySelectorAll(".cont-rep-entra-fila").forEach((f) => {
    const por = f.querySelector(".cont-rep-entra-por").value;
    if (por) cambios.push({ personaje: f.dataset.nombre, accion: "entra", por, posicion: f.querySelector(".cont-rep-entra-pos").value });
  });
  const nuevo = caja.querySelector(".cont-rep-nuevo-sel .miniatura-select.seleccionado")?.dataset.nombre;
  if (nuevo && !cambios.some((c) => c.personaje === nuevo)) {
    cambios.push({ personaje: nuevo, accion: "entra", por: caja.querySelector(".cont-rep-nuevo-por").value,
      posicion: caja.querySelector(".cont-rep-nuevo-pos").value });
  }
  return cambios;
}

function contSegmentoHtml(e, s) {
  const n = s.indice + 1;
  const num = String(n).padStart(2, "0");
  const elegida = (s.tomas || []).find((t) => t.numero === s.toma_elegida);
  const previosOk = e.segmentos.slice(0, s.indice).every((p) => p.estado === "aprobado")
    && (e.modo !== "fotogramas" || e.fotogramas_listos);
  const generando = e.segmentos.some((x) => x.estado === "generando" || x.refrescando || x.restaurando);
  const puedeRegenerar = previosOk && !generando && (s.tomas || []).length > 0;
  const fotogramas = e.modo === "fotogramas";
  const bloqueRefresco = fotogramas ? "" : contRefrescoHtml(e, s, elegida, generando);
  const bloqueCalidad = fotogramas ? "" : contCalidadHtml(e, s, elegida, generando);
  // Por fotogramas clave: cuanto se aleja el ultimo fotograma del video del
  // fotograma clave aprobado (medido en local).
  const fid = fotogramas ? elegida?.fidelidad_final : null;
  const avisoFidelidad = fid?.aviso
    ? `<p class="cont-aviso cont-aviso-fidelidad">${I18N.t("continua.contSegmentoHtml.el_final_del_video_se", { v: (fid.diferencia * 100).toFixed(0), v2: Math.round((e.umbral_final_distinto || 0.12) * 100) })}</p>
       <div class="cont-fidelidad"><figure><img class="lightbox-trigger" data-lightbox-url="${fid.imagen_url}" data-lightbox-tipo="imagen" src="${fid.imagen_url}" alt=""><figcaption>${I18N.t("continua.contSegmentoHtml.final_del_video")}</figcaption></figure>
       <figure><img class="lightbox-trigger" data-lightbox-url="${elegida.fotograma_final_url}" data-lightbox-tipo="imagen" src="${elegida.fotograma_final_url}" alt=""><figcaption>${I18N.t("continua.contSegmentoHtml.fotograma_clave")}</figcaption></figure></div>`
    : fid ? `<p class="cont-nota">${I18N.t("continua.contSegmentoHtml.el_final_del_video_coincide", { v: (fid.diferencia * 100).toFixed(0) })}</p>` : "";
  const media = elegida?.video_url
    ? `<video src="${elegida.video_url}#t=0.1" controls preload="metadata" playsinline></video>`
    : `<div class="cont-sin-video">${s.estado === "generando" ? `<span class="spinner"></span> ${I18N.t("continua.CONT_ESTADOS.generando")}` : I18N.t("continua.contSegmentoHtml.sin_video_todavia")}</div>`;
  const tomas = (s.tomas || []).map((t) =>
    `<button type="button" class="mini-btn cont-toma ${t.numero === s.toma_elegida ? "activa" : ""}" data-cont="toma" data-n="${n}" data-toma="${t.numero}" ${generando ? "disabled" : ""}>t${String(t.numero).padStart(2, "0")}</button>`).join("");
  const cortes = elegida?.cortes || [];
  const conCorte = cortes.length > 0 && s.estado === "revision";
  const avisoCorte = conCorte
    ? `<p class="cont-error">${I18N.t("continua.contSegmentoHtml.ffmpeg_detecto_un_cambio_de", { v: cortes.map((c) => `${c.toFixed(2)} s`).join(", ") })}</p>` : "";
  const verPrompt = fotogramas ? `
      <details class="cont-ver-prompt">
        <summary>${I18N.t("continua.contSegmentoHtml.ver_prompt_enviado")}</summary>
        <p class="cont-nota">${I18N.t("continua.contSegmentoHtml.en_este_modo_el_prompt")}</p>
        ${elegida?.prompt_enviado ? `<label class="visor-dato-k">${I18N.t("continua.contSegmentoHtml.enviado_en_la_toma_elegida")}</label><p class="cont-prompt-final">${escapeHtml(elegida.prompt_enviado)}</p>` : ""}
      </details>` : `
      <details class="cont-ver-prompt">
        <summary>${I18N.t("continua.contSegmentoHtml.ver_editar_prompt")}</summary>
        <label class="visor-dato-k">${I18N.t("continua.contSegmentoHtml.sufijo_anti_cortes_comun_a")}</label>
        <div class="cont-fila">
          <input class="cont-sufijo-seg" value="${escapeHtml(e.sufijo_continuidad || "")}" ${generando ? "disabled" : ""}>
          <button type="button" class="mini-btn" data-cont="guardar-sufijo" data-n="${n}" ${generando ? "disabled" : ""}>${I18N.t("continua.contSegmentoHtml.guardar_sufijo")}</button>
        </div>
        <label class="visor-dato-k">${I18N.t("continua.contSegmentoHtml.se_enviara")}</label>
        <p class="cont-prompt-final">${escapeHtml(s.prompt_final)}</p>
        ${elegida?.prompt_enviado ? `<label class="visor-dato-k">${I18N.t("continua.contSegmentoHtml.enviado_en_la_toma_elegida")}</label><p class="cont-prompt-final">${escapeHtml(elegida.prompt_enviado)}</p>` : ""}
      </details>`;
  const avisoDesfase = s.estado !== "desfasado" ? ""
    : fotogramas
      ? `<p class="cont-aviso">${I18N.t("continua.contSegmentoHtml.sus_fotogramas_clave_inicio_o")}</p>`
      : `<p class="cont-aviso">${I18N.t("continua.contSegmentoHtml.el_segmento_anterior_cambio_este", { v: n - 1 })}</p>`;
  return `
    <div class="cont-seg cont-seg-${s.estado}" data-n="${n}">
      <div class="cont-seg-cab">
        <span class="cont-seg-num">${I18N.t("continua.contSegmentoHtml.segmento", { num: num })}</span>
        <span class="chip-estado cont-estado-${conCorte ? "error" : s.estado}">${conCorte ? I18N.t("continua.contSegmentoHtml.corte_detectado_s", { v: cortes[0].toFixed(2) }) : (CONT_ESTADOS[s.estado] || s.estado).toUpperCase()}</span>
      </div>
      ${s.error ? `<p class="cont-error">${escapeHtml(s.error)}</p>` : ""}
      ${avisoCorte}
      ${avisoDesfase}
      <div class="cont-seg-media">${media}</div>
      ${avisoFidelidad}
      ${tomas ? `<div class="cont-tomas">${tomas}</div>` : ""}
      ${bloqueCalidad}
      ${bloqueRefresco}
      <textarea class="cont-prompt" rows="2" data-n="${n}" ${s.estado === "generando" ? "disabled" : ""}>${escapeHtml(s.prompt)}</textarea>
      ${Camara.segmentoHtml(e, { n, camara: s.camara }, generando)}
      <p class="cont-aviso cont-aviso-acercar ${contAvisoAcercar(e.modelo, [s.prompt]) ? "" : "hidden"}">${escapeHtml(contAvisoAcercar(e.modelo, [s.prompt]))}</p>
      ${contRepartoHtml(e, s, generando)}
      ${verPrompt}
      <div class="cont-seg-acciones">
        <button type="button" class="mini-btn" data-cont="guardar-prompt" data-n="${n}" ${s.estado === "generando" ? "disabled" : ""}>${I18N.t("continua.contSegmentoHtml.guardar_prompt")}</button>
        ${s.estado === "revision" ? `<button type="button" class="mini-btn btn-primary" data-cont="aprobar" data-n="${n}">${conCorte ? I18N.t("continua.contSegmentoHtml.aprobar_igualmente") : I18N.t("continua.contSegmentoHtml.aprobar")}</button>` : ""}
        ${elegida?.video_url && s.estado !== "generando" ? `<button type="button" class="mini-btn" data-cont="audio" data-n="${n}" title="${I18N.t("lipsync.segmento_ayuda")}">${I18N.t("lipsync.segmento_con_audio")}</button>` : ""}
        ${puedeRegenerar ? `<button type="button" class="btn-gasto-sec" data-cont="regenerar" data-n="${n}">Regenerar (toma nueva) ${contPill(e.costes.regenerar?.[s.indice] ?? e.costes.por_segmento)}</button>` : ""}
        ${n === e.segmentos.length && !(s.tomas || []).length && n > 1 && s.estado !== "generando"
          ? `<button type="button" class="mini-btn btn-peligro" data-cont="quitar" data-n="${n}">${I18N.t("continua.contSegmentoHtml.quitar")}</button>` : ""}
      </div>
      ${contRegenerarConHtml(e, s, previosOk && !generando)}
    </div>`;
}

function contRender(e) {
  contActual = e;
  const cont = document.getElementById("cont-cuerpo");
  if (!cont) return;
  const c = e.costes;
  const sig = contSiguiente(e);
  const generando = e.segmentos.some((s) => s.estado === "generando" || s.refrescando || s.restaurando);
  const restantes = e.segmentos.filter((s) => s.estado !== "aprobado").length;
  const nGenerar = e.automatico ? restantes : 1;
  const costeContinuar = contCosteContinuar(e);
  const textoContinuar = sig.indice == null ? ""
    : e.automatico ? I18N.t("continua.contRender.continuar_generar_los_segmento_que", { nGenerar: nGenerar, v: nGenerar === 1 ? "" : "s" })
      : I18N.t("continua.contRender.continuar_generar_el_segmento", { v: sig.indice + 1 });
  const todosAprobados = e.segmentos.every((s) => s.estado === "aprobado");
  const fotogramas = e.modo === "fotogramas";
  const modeloTxt = fotogramas ? (contModelos.modelos_flf?.[e.modelo]?.titulo || e.modelo)
    : nombreModeloVideo(e.modelo);
  const cf = c.fotogramas;
  const resumenCoste = fotogramas && cf
    ? `<p class="cont-coste">${I18N.t("continua.contRender.coste_total_estimado")} <strong>${contFmt(c.total_conjunto)}</strong> ${I18N.t("continua.contRender.fotogramas_clave_videos_s", { n: cf.n, por_fotograma: contFmt(cf.por_fotograma), total: contFmt(cf.total), segmentos: c.segmentos, duracion: c.duracion, por_segmento: contFmt(c.por_segmento), total2: contFmt(c.total) })} <span class="cont-proc">(${escapeHtml(c.procedencia)})</span></p>
       <p class="cont-coste">${I18N.t("continua.contRender.gastado_hasta_ahora")} <strong class="cifra-real">${fmtUsd(c.acumulado)}</strong> ${I18N.t("continua.contRender.imagen_video_falta_fotogramas_videos", { tomas: cf.tomas, v: cf.tomas === 1 ? "" : "es", acumulado: fmtUsd(cf.acumulado), tomas2: c.tomas, v2: c.tomas === 1 ? "" : "s", v3: c.tomas_sin_coste ? (" " + I18N.t("continua.contRender.sin_dato", { tomas_sin_coste: c.tomas_sin_coste }) + "") : "", restante: contFmt(cf.restante), pendientes: cf.pendientes, restante2: contFmt(c.restante), faltan: c.faltan })}</p>`
    : `<p class="cont-coste">${I18N.t("continua.contRender.coste_total_estimado")} <strong>${contFmt(c.total)}</strong> (${c.segmentos} × ${c.duracion} s × ${contFmt(c.por_segmento)}${c.restauraciones_previstas ? (" " + I18N.t("continua.contRender.restauraci", { restauraciones_previstas: c.restauraciones_previstas, v: c.restauraciones_previstas === 1 ? "ón" : "ones", por_restauracion: contFmt(c.por_restauracion) }) + "") : ""}${c.refrescos_previstos ? (" " + I18N.t("continua.contRender.refresco", { refrescos_previstos: c.refrescos_previstos, v: c.refrescos_previstos === 1 ? "" : "s", por_refresco: contFmt(c.por_refresco) }) + "") : ""}) <span class="cont-proc">(${escapeHtml(c.procedencia)})</span></p>
        <p class="cont-coste">${I18N.t("continua.contRender.gastado_hasta_ahora")} <strong class="cifra-real">${fmtUsd(c.acumulado)}</strong> ${I18N.t("continua.contRender.en_toma_falta_segmento", { tomas: c.tomas, v: c.tomas === 1 ? "" : "s", v2: c.restauraciones ? I18N.t("continua.contRender.restauraci_2", { restauraciones: c.restauraciones, v: c.restauraciones === 1 ? "ón" : "ones" }) : "", v3: c.refrescos ? (" " + I18N.t("continua.contRender.y_refresco", { refrescos: c.refrescos, v: c.refrescos === 1 ? "" : "s" }) + "") : "", v4: c.tomas_sin_coste ? (" " + I18N.t("continua.contRender.sin_dato", { tomas_sin_coste: c.tomas_sin_coste }) + "") : "", restante: contFmt(c.restante), faltan: c.faltan, v5: c.faltan === 1 ? "" : "s", v6: c.refrescos_pendientes ? (" " + I18N.t("continua.contRender.y_refresco_2", { refrescos_pendientes: c.refrescos_pendientes, v: c.refrescos_pendientes === 1 ? "" : "s" }) + "") : "" })}</p>`;
  const uniones = (e.uniones || []).slice().reverse().map((u) => `
    <div class="cont-union">
      <video src="${u.video_url}#t=0.1" controls preload="metadata" playsinline></video>
      <p><strong>${I18N.t("continua.uniones.union", { v: String(u.numero).padStart(2, "0") })}</strong> · ${u.modo === "copia" ? I18N.t("continua.uniones.sin_re_encodear") : I18N.t("continua.uniones.re_encodeada")}${u.duracion ? ` · ${u.duracion.toFixed(1)} s` : ""}</p>
      <p class="cont-nota">${escapeHtml(u.motivo)}${u.aviso_audio ? ` ${escapeHtml(u.aviso_audio)}` : ""}</p>
      <a class="mini-btn" href="${u.video_url}" download>${I18N.t("continua.uniones.descargar")}</a>
    </div>`).join("");

  cont.innerHTML = `
    <div class="cont-resumen">
      <div class="cont-resumen-datos">
        <p><strong>${escapeHtml(e.nombre)}</strong> ${I18N.t("continua.contRender.s_segmento", { modeloTxt: escapeHtml(modeloTxt), duracion: e.duracion, v: e.resolucion ? ` · ${escapeHtml(e.resolucion)}` : "", v2: contPersonajesDe(e).length ? (" " + I18N.t("continua.contRender.personaje", { v: contPersonajesDe(e).length > 1 ? "s" : "", v2: escapeHtml(contPersonajesDe(e).join(", ")) }) + "") : "" })}</p>
        ${fotogramas ? `<p class="cont-nota"><span class="chip-estado chip-ok">${I18N.t("continua.contRender.por_fotogramas_clave")}</span> ${I18N.t("continua.contRender.imagenes_con", { v: escapeHtml(contModelos.modelos_refresco?.[e.modelo_imagen]?.titulo || e.modelo_imagen), v2: e.ubicacion ? (" " + I18N.t("continua.contRender.ubicacion", { ubicacion: escapeHtml(e.ubicacion) }) + "") : "" })}</p>${contCapacidadFlfHtml(e.modelo)}` : contCapacidadHtml(e.modelo)}
        ${resumenCoste}
      </div>
      <div class="cont-resumen-inicio">
        <img src="${e.fotograma_inicial_url}" alt="${I18N.t("continua.contRender.fotograma_inicial")}">
        <span class="cont-nota">${I18N.t("continua.contRender.fotograma_inicial_2")}</span>
      </div>
    </div>
    <div class="panel-crear cont-controles">
      <label class="cont-check"><input type="checkbox" id="cont-automatico-abierta" ${e.automatico ? "checked" : ""} ${generando ? "disabled" : ""}> ${I18N.t("continua.contRender.modo_automatico_sin_revision_entre")}</label>
      ${contModeloAbiertaHtml(e, generando)}
      ${fotogramas ? `<label class="cont-check"><input type="checkbox" id="cont-suavizar-abierta" ${e.suavizar_empalme ? "checked" : ""} ${generando ? "disabled" : ""}> ${I18N.t("continua.contRender.suavizar_empalme_fundido_de_fotogramas", { v: contModelos.fotogramas_fundido || 3 })}</label>`
        : `<label class="cont-check"><input type="checkbox" id="cont-recortar-abierta" ${e.recortar_en_enlace ? "checked" : ""} ${generando ? "disabled" : ""}> ${I18N.t("continua.contRender.al_unir_recortar_cada_segmento")}</label>`}
      <label class="cont-check"><input type="checkbox" id="cont-quitar-abierta" ${e.quitar_primer_fotograma ? "checked" : ""} ${generando ? "disabled" : ""}> ${I18N.t("continua.contRender.quitar_el_primer_fotograma_de")}</label>
      ${!fotogramas && e.capacidades?.anclaje ? `<label class="cont-check"><input type="checkbox" id="cont-anclar-abierta" ${e.anclar_inicio ? "checked" : ""} ${generando ? "disabled" : ""}> ${I18N.t("continua.contRender.anclar_al_fotograma_inicial_se")}</label>` : ""}
      <div class="cont-fila">
        <label>${I18N.t("continua.contRender.personajes_de_referencia")}</label>
        <div id="cont-personaje-abierta" data-elementos="personajes" data-multiple data-titulo="${I18N.t("continua.contRender.personajes_de_referencia")}"
             data-seleccion="${atributoJson(contPersonajesDe(e))}" ${generando ? "data-desactivado" : ""}></div>
      </div>
      <div id="cont-posiciones-abierta" class="cont-posiciones">${contPosicionesHtml(contPersonajesDe(e), e.posiciones || {}, e.fotograma_inicial_url, generando)}</div>
      ${fotogramas ? "" : `<div class="cont-fila">
        <label for="cont-refrescar-cada-abierta">${I18N.t("continua.contRender.refrescar_identidad_cada")}</label>
        <input id="cont-refrescar-cada-abierta" type="number" min="0" max="40" step="1" value="${e.refrescar_cada || 0}"
               ${generando || !contPersonajesDe(e).length ? "disabled" : ""}>
        <span class="cont-nota">${I18N.t("continua.contRender.segmentos_0_no_cada_uno", { por_refresco: contFmt(c.por_refresco) })}</span>
        <label for="cont-modelo-refresco-abierta">${I18N.t("continua.contRender.con_modelo")}</label>
        <select id="cont-modelo-refresco-abierta" ${generando ? "disabled" : ""}>${contOpcionesRefrescoHtml(e.modelo_refresco || contModelos.modelo_refresco_por_defecto)}</select>
      </div>
      <div class="cont-fila">
        <label class="cont-check"><input type="checkbox" id="cont-restaurar-abierta" ${e.restaurar ? "checked" : ""} ${generando ? "disabled" : ""}> ${I18N.t("continua.contRender.restaurar_calidad_entre_segmentos")}</label>
        <select id="cont-restaurador-abierta" ${generando || !e.restaurar ? "disabled" : ""}>${contOpcionesRestauradorHtml(e.modelo_restauracion)}</select>
      </div>`}
      <div class="cont-botones">
        ${sig.indice != null ? `<button type="button" class="btn-gasto" data-cont="continuar" ${generando ? "disabled" : ""}>${textoContinuar} ${contPill(costeContinuar)}</button>` : ""}
        <button type="button" class="btn-primary" data-cont="unir" ${todosAprobados && !generando ? "" : "disabled"}>${I18N.t("continua.contRender.unir_segmentos")}</button>
      </div>
      ${(e.resoluciones || []).length > 1 ? `<p class="cont-aviso">${I18N.t("continua.contRender.los_segmentos_tienen_resoluciones_distintas", { v: e.resoluciones.join(", "), v2: e.resoluciones[e.resoluciones.length - 1] })}</p>` : ""}
      <span class="estado-linea" id="cont-estado">${escapeHtml(sig.bloqueo || (sig.fin ? I18N.t("continua.contRender.todos_los_segmentos_estan_aprobados") : ""))}</span>
    </div>
    ${fotogramas ? contFotogramasHtml(e) : ""}
    <div class="cont-segmentos">${e.segmentos.map((s) => contSegmentoHtml(e, s)).join("")}</div>
    <div class="panel-crear cont-anadir">
      <label for="cont-nuevo-prompt">${I18N.t("continua.contRender.anadir_segmento_al_final")}</label>
      <textarea id="cont-nuevo-prompt" rows="2" placeholder="she sits on the bench"></textarea>
      <p class="cont-aviso hidden" id="cont-aviso-acercar-nuevo"></p>
      <button type="button" class="mini-btn" data-cont="anadir">${I18N.t("continua.contRender.anadir_segmento")}</button>
    </div>
    ${uniones ? `<h3>${I18N.t("continua.contRender.uniones")}</h3><div class="cont-uniones">${uniones}</div>` : ""}`;
  cont.onclick = contClick;
  // Aviso "acercarse sin referencias" mientras se escribe (1.0.10).
  cont.oninput = (ev) => {  // oninput (no addEventListener): no se acumula en cada repintado
    if (ev.target.matches(".cont-prompt")) {
      contPintarAvisoAcercar(ev.target.parentElement.querySelector(".cont-aviso-acercar"), e.modelo, [ev.target.value]);
    } else if (ev.target.id === "cont-nuevo-prompt") {
      contPintarAvisoAcercar(document.getElementById("cont-aviso-acercar-nuevo"), e.modelo, [ev.target.value]);
    }
  };
  const enlazar = (idEl, fn) => { const el = document.getElementById(idEl); if (el) el.onchange = fn; };
  contConectarModeloAbierta(e);
  enlazar("cont-modelo-imagen-abierta", (ev) => contConfig({ modelo_imagen: ev.target.value }));
  enlazar("cont-autofix-abierta", (ev) => contConfig({ opciones_modelo: { ...(e.opciones_modelo || {}), auto_fix: ev.target.checked } }));
  cont.querySelectorAll(".cont-seg .cont-regenerar-con").forEach((d) => contActualizarRegenerarCon(e, d));
  enlazar("cont-automatico-abierta", (ev) => contConfig({ automatico: ev.target.checked }));
  enlazar("cont-restaurar-abierta", (ev) => contConfig({ restaurar: ev.target.checked }));
  enlazar("cont-restaurador-abierta", (ev) => contConfig({ modelo_restauracion: ev.target.value }));
  enlazar("cont-anclar-abierta", (ev) => contConfig({ anclar_inicio: ev.target.checked }));
  enlazar("cont-quitar-abierta", (ev) => contConfig({ quitar_primer_fotograma: ev.target.checked }));
  enlazar("cont-recortar-abierta", (ev) => contConfig({ recortar_en_enlace: ev.target.checked }));
  enlazar("cont-suavizar-abierta", (ev) => contConfig({ suavizar_empalme: ev.target.checked }));
  const posAbierta = document.getElementById("cont-posiciones-abierta");
  posAbierta.onchange = () => contConfig({ posiciones: contPosicionesDe(posAbierta) });
  const persAbierta = document.getElementById("cont-personaje-abierta");
  persAbierta.addEventListener("elementos-cambio", (ev) => {
    const lista = ev.detail.seleccion;
    contConfig({ personajes: lista, ...(lista.length ? {} : { refrescar_cada: 0 }) });
  });
  // El maximo depende de los modelos: se fija cuando el selector ya esta montado.
  setTimeout(() => (fotogramas
    ? contLimitarPersonajesFotogramas(persAbierta, e.modelo_imagen, !!e.ubicacion)
    : contLimitarPersonajes(persAbierta, e.modelo, e.modelo_refresco || contModelos.modelo_refresco_por_defecto,
      !!(e.capacidades?.anclaje && e.anclar_inicio))), 0);
  enlazar("cont-modelo-refresco-abierta", (ev) => contConfig({ modelo_refresco: ev.target.value }));
  enlazar("cont-refrescar-cada-abierta", (ev) =>
    contConfig({ refrescar_cada: Math.max(0, Math.round(Number(ev.target.value) || 0)) }));
  // Recorridos de partes concretas, la primera vez que aparecen (1.0.12).
  if (document.querySelector(".cont-aviso-intercambio")) window.Tutoriales?.abrirSiNuevo?.("continua/intercambio");
  else if (fotogramas && (e.fotogramas || []).some((f) => (f.tomas || []).length)) window.Tutoriales?.abrirSiNuevo?.("continua/fotogramas");
  else if (e.segmentos.some((s) => (s.tomas || []).length)) window.Tutoriales?.abrirSiNuevo?.("continua/segmento");
  const fotoEnCurso = (e.fotogramas || []).find((f) => f.estado === "generando" && f.job_id);
  if (fotoEnCurso) contSeguirJob(fotoEnCurso.job_id, e.id);
  // Al abrir con un job en curso (o tras recargar la pagina): esperar a que termine.
  const enCurso = e.segmentos.find((s) => s.estado === "generando" && s.job_id);
  if (enCurso) contSeguirJob(enCurso.job_id, e.id);
  const refrescando = e.segmentos.find((s) => s.refrescando && s.refrescando !== "lanzando");
  if (refrescando) contSeguirJob(refrescando.refrescando, e.id);
  const restaurando = e.segmentos.find((s) => s.restaurando && !["lanzando", I18N.t("continua.restaurando.en_curso")].includes(s.restaurando));
  if (restaurando) contSeguirJob(restaurando.restaurando, e.id);
}

// ── Fotogramas clave de una secuencia abierta (1.0.11) ─────────────────────
// Tira de revision (inicio → final 1 → final 2...), ampliable, y tabla
// editable con el prompt de imagen de cada final. Nada de video hasta
// aprobarlos todos.
function contFotogramaElegido(f) {
  return (f.tomas || []).find((t) => t.numero === f.toma_elegida) || null;
}

function contFotogramasHtml(e) {
  const fotos = e.fotogramas || [];
  const cf = e.costes.fotogramas || {};
  const generando = e.segmentos.some((s) => s.estado === "generando" || s.refrescando || s.restaurando)
    || fotos.some((f) => f.estado === "generando");
  const sig = e.siguiente_fotograma;
  const nGenerar = sig == null ? 0 : fotos.length - sig;
  const costeGenerar = typeof cf.por_fotograma === "number" ? cf.por_fotograma * nGenerar : null;
  const intercambio = (f) => !!contFotogramaElegido(f)?.intercambio?.aviso;
  // Los de posible intercambio no entran en «Aprobar fotogramas» (en bloque).
  const enRevision = fotos.filter((f) => f.estado === "revision" && !intercambio(f)).length;
  const llm = e.coste_llm;
  const tira = [`<figure class="cont-foto-tira-item"><img class="lightbox-trigger" data-lightbox-url="${e.fotograma_inicial_url}" data-lightbox-tipo="imagen" src="${e.fotograma_inicial_url}" alt="${I18N.t("continua.tira.inicio")}"><figcaption>inicio</figcaption></figure>`]
    .concat(fotos.map((f) => {
      const t = contFotogramaElegido(f);
      const img = t?.imagen_url
        ? `<img class="lightbox-trigger" data-lightbox-url="${t.imagen_url}" data-lightbox-tipo="imagen" src="${t.imagen_url}" alt="${I18N.t("continua.tira.final", { v: f.indice + 1 })}">`
        : `<div class="cont-foto-vacio">${f.estado === "generando" ? '<span class="spinner"></span>' : "—"}</div>`;
      return `<span class="cont-foto-flecha">→</span><figure class="cont-foto-tira-item cont-foto-${f.estado}">${img}<figcaption>${I18N.t("continua.tira.final_2", { v: f.indice + 1, v2: escapeHtml(CONT_ESTADOS[f.estado] || f.estado) })}</figcaption></figure>`;
    })).join("");
  const filas = fotos.map((f) => {
    const n = f.indice + 1;
    const t = contFotogramaElegido(f);
    const tomas = (f.tomas || []).length > 1 ? (f.tomas || []).map((x) =>
      `<button type="button" class="mini-btn cont-toma ${x.numero === f.toma_elegida ? "activa" : ""}" data-cont="foto-toma" data-n="${n}" data-toma="${x.numero}" ${generando ? "disabled" : ""}>i${String(x.numero).padStart(2, "0")}</button>`).join("") : "";
    const desfasaran = fotos.slice(f.indice + 1).filter((g) => (g.tomas || []).length).length;
    // «Reintentar con otro modelo» solo ante un rechazo del filtro; un error
    // local (1.0.12) no es culpa del modelo.
    const otrosCuenta = f.error_cuenta ? contModelosParaReintento(f.error_proveedor, null) : [];
    const reintento = f.estado === "error" && (f.error_filtro || f.error_sin_resultado || otrosCuenta.length) ? `
        <div class="cont-fila cont-reintento">
          <label>${I18N.t("continua.filas.reintentar_con_otro_modelo")}</label>
          <select class="cont-foto-reintento-modelo">${contOpcionesRefrescoFotograma(e, f.error_modelo || e.modelo_imagen, f.error_cuenta ? f.error_proveedor : null)}</select>
          <button type="button" class="btn-gasto-sec" data-cont="foto-reintentar" data-n="${n}" ${generando ? "disabled" : ""}>${I18N.t("continua.filas.reintentar_desde_aqui")}</button>
        </div>` : "";
    return `
      <tr class="cont-foto-fila cont-foto-${f.estado}" data-n="${n}">
        <td class="cont-foto-num">${n}</td>
        <td class="cont-foto-accion">${escapeHtml(e.segmentos[f.indice]?.prompt || "")}${e.segmentos[f.indice]?.reparto?.movimientos ? `<p class="cont-nota cont-foto-reparto">${escapeHtml(e.segmentos[f.indice].reparto.movimientos)}</p>` : ""}</td>
        <td>
          <textarea class="cont-foto-prompt" rows="2" data-n="${n}" ${f.estado === "generando" ? "disabled" : ""} placeholder="${I18N.t("continua.filas.estado_final_del_segmento_en", { n: n })}">${escapeHtml(f.prompt_imagen || "")}</textarea>
          ${f.error ? `<p class="cont-error">${escapeHtml(f.error)}${f.error_filtro ? (" " + I18N.t("continua.filas.filtro_de_contenido") + "") : ""}</p>${reintento}` : ""}
          ${f.error && f.error_cuenta && !otrosCuenta.length ? `<p class="cont-nota">${escapeHtml(contSinOtroProveedor(f.error_proveedor))}</p>` : ""}
          ${f.error && f.error_local ? `<p class="cont-nota">${I18N.t("continua.filas.es_un_problema_al_guardar", { v: f.resultado_sin_copiar ? (" " + I18N.t("continua.filas.la_imagen_ya_generada_quedo", { v: escapeHtml(f.resultado_sin_copiar.split(/[\\/]/).pop()) }) + "") : "" })}</p>` : ""}
          ${f.estado === "desfasado" && t ? `<p class="cont-aviso">${I18N.t("continua.filas.su_inicio_o_su_prompt")}</p>` : ""}
          ${intercambio(f) && f.estado !== "desfasado" ? contAvisoIntercambioHtml("fotograma") : ""}
        </td>
        <td class="cont-foto-img">${t?.imagen_url ? `<img class="lightbox-trigger" data-lightbox-url="${t.imagen_url}" data-lightbox-tipo="imagen" src="${t.imagen_url}" alt="">` : ""}${tomas ? `<div class="cont-tomas">${tomas}</div>` : ""}</td>
        <td>
          <span class="chip-estado cont-estado-${f.estado}">${escapeHtml((CONT_ESTADOS[f.estado] || f.estado).toUpperCase())}</span>
          <div class="cont-seg-acciones">
            ${f.estado !== "generando" ? `<button type="button" class="mini-btn" data-cont="foto-galeria" data-n="${n}" title="${escapeHtml(I18N.t("continua.filas.elegir_de_galeria_ayuda"))}" ${generando ? "disabled" : ""}>${I18N.t("continua.filas.elegir_de_galeria")}</button>` : ""}
            ${f.estado === "revision" ? `<button type="button" class="mini-btn btn-primary" data-cont="foto-aprobar" data-n="${n}" ${generando ? "disabled" : ""}>${intercambio(f) ? I18N.t("continua.filas.aprobar_igualmente") : I18N.t("continua.filas.aprobar")}</button>` : ""}
            ${(f.tomas || []).length && f.estado !== "generando" ? `<button type="button" class="btn-gasto-sec" data-cont="foto-regenerar" data-n="${n}" data-desfasaran="${desfasaran}" ${generando ? "disabled" : ""}>${I18N.t("continua.filas.regenerar", { por_fotograma: contPill(cf.por_fotograma) })}</button>
            <details class="cont-regenerar-con">
              <summary>${I18N.t("continua.filas.regenerar_con")}</summary>
              <div class="cont-fila">
                <select class="cont-foto-regen-modelo">${contOpcionesRefrescoFotograma(e, null)}</select>
                <button type="button" class="btn-gasto-sec" data-cont="foto-regenerar-con" data-n="${n}" data-desfasaran="${desfasaran}" ${generando ? "disabled" : ""}>${I18N.t("continua.filas.regenerar_con_este_modelo")}</button>
              </div>
              <p class="cont-nota">${I18N.t("continua.filas.solo_para_esta_imagen_el")}</p>
            </details>` : ""}
          </div>
        </td>
      </tr>`;
  }).join("");
  return `
    <div class="panel-crear cont-fotogramas" id="cont-fotogramas">
      <h3>${I18N.t("continua.contFotogramasHtml.fotogramas_clave")}</h3>
      <p class="cont-nota">${I18N.t("continua.contFotogramasHtml.el_final_de_cada_segmento", { v: e.ubicacion ? ("" + I18N.t("continua.contFotogramasHtml.la_ubicacion") + " ") : "" })}</p>
      <div class="cont-foto-tira">${tira}</div>
      <table class="cont-foto-tabla">
        <thead><tr><th>#</th><th>${I18N.t("continua.contFotogramasHtml.accion_del_segmento")}</th><th>${I18N.t("continua.contFotogramasHtml.prompt_de_la_imagen_final")}</th><th>${I18N.t("continua.contFotogramasHtml.imagen")}</th><th>${I18N.t("continua.contFotogramasHtml.estado")}</th></tr></thead>
        <tbody>${filas}</tbody>
      </table>
      <div class="cont-botones">
        <button type="button" class="btn-gasto-sec" data-cont="foto-proponer" ${generando ? "disabled" : ""}>${I18N.t("continua.contFotogramasHtml.proponer_prompts_con_ia", { v: contPill(llm?.coste) })}</button>
        <button type="button" class="mini-btn" data-cont="foto-guardar" ${generando ? "disabled" : ""}>${I18N.t("continua.contFotogramasHtml.guardar_prompts")}</button>
        ${sig != null ? `<button type="button" class="btn-gasto" data-cont="foto-generar" data-cuantos="${nGenerar}" ${generando ? "disabled" : ""}>${I18N.t("continua.contFotogramasHtml.generar_fotogramas_clave", { nGenerar: nGenerar, por_fotograma: contFmt(cf.por_fotograma), costeGenerar: contPill(costeGenerar) })}</button>` : ""}
        ${enRevision ? `<button type="button" class="btn-primary" data-cont="foto-aprobar-todos" ${generando ? "disabled" : ""}>${I18N.t("continua.contFotogramasHtml.aprobar_fotogramas", { enRevision: enRevision })}</button>` : ""}
      </div>
      ${llm ? `<p class="cont-nota">${I18N.t("continua.contFotogramasHtml.la_propuesta_con_ia_usa", { v: escapeHtml(llm.modelo || llm.via), v2: escapeHtml(llm.procedencia || ""), tokens_entrada: llm.tokens_entrada, tokens_salida: llm.tokens_salida })}</p>` : ""}
      <p class="cont-nota">${e.fotogramas_listos ? I18N.t("continua.contFotogramasHtml.todos_los_fotogramas_clave_estan") : I18N.t("continua.contFotogramasHtml.nada_de_video_hasta_aprobar")}</p>
    </div>`;
}

// Modelos de imagen para "Reintentar con otro modelo", con su precio en esta secuencia.
function contOpcionesRefrescoFotograma(e, actual, proveedorCuenta = null) {
  return Object.entries(contModelos.modelos_refresco || {})
    .filter(([, m]) => !proveedorCuenta || m.proveedor !== proveedorCuenta)
    .map(([k, m]) =>
      `<option value="${escapeHtml(k)}" ${k === actual ? "disabled" : ""}>${I18N.t("continua.contOpcionesRefrescoFotograma.fotograma", { titulo: escapeHtml(m.titulo), v: k === actual ? (" " + I18N.t("continua.contOpcionesRefrescoFotograma.el_que_fallo") + "") : "", v2: contFmt(e.precios_fotograma?.[k]) })}</option>`).join("");
}

// Modelos de imagen para «Reintentar con otro modelo»: con un rechazo de
// cuenta (`proveedor`), solo los de otro proveedor; si no, todos menos el que falló.
function contModelosParaReintento(proveedor, fallido) {
  return Object.entries(contModelos.modelos_refresco || {})
    .filter(([k, m]) => (proveedor ? m.proveedor !== proveedor : k !== fallido)).map(([k]) => k);
}

function contSinOtroProveedor(proveedor) {
  const nombre = { fal: "fal", higgsfield: I18N.t("continua.contSinOtroProveedor.higgsfield"), byteplus: I18N.t("continua.contSinOtroProveedor.bytedance") }[proveedor] || proveedor;
  return I18N.t("continua.contSinOtroProveedor.todos_los_modelos_de_imagen", { nombre: nombre });
}

function contPromptsFotogramasTabla() {
  return [...document.querySelectorAll("#cont-fotogramas .cont-foto-prompt")].map((t) => t.value.trim());
}

// Guarda la tabla si cambio algo (antes de generar). Devuelve el estado nuevo o null.
async function contGuardarTablaFotogramas(e, siempre = false) {
  const prompts = contPromptsFotogramasTabla();
  const cambiado = prompts.some((p, i) => p !== (e.fotogramas[i]?.prompt_imagen || ""));
  if (!cambiado && !siempre) return null;
  return contApi(`/api/continuas/${encodeURIComponent(e.id)}/fotogramas/prompts`, contJson("PUT", { prompts }));
}

// 1.32.1: el fotograma final de un segmento se puede ELEGIR de la Galería (antes solo se generaba con IA). No gasta nada.
function contElegirFinalDeGaleria(e, n) {
  const velo = document.createElement("div");
  velo.className = "dlg-velo";
  const idSel = `cont-gal-final-${n}`;
  velo.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="${escapeHtml(I18N.t("continua.filas.elegir_de_galeria"))}">
      <h3 class="dlg-titulo">${escapeHtml(I18N.t("continua.contClickFotogramas.galeria_final_titulo", { n: n }))}</h3>
      <div class="dlg-cuerpo">
        <p class="ayuda-campo">${escapeHtml(I18N.t("continua.contClickFotogramas.galeria_final_ayuda"))}</p>
        ${eiSelectorGaleriaHtml(idSel, CONT_ORIGENES_INICIO)}
        <label class="mt-check"><input type="checkbox" id="${idSel}-aprobar" checked> <span>${escapeHtml(I18N.t("continua.contClickFotogramas.galeria_final_aprobar"))}</span></label>
        <p class="estado-linea" id="${idSel}-estado" role="status"></p>
      </div>
      <div class="dlg-acciones"><button type="button" class="dlg-btn dlg-btn-cancelar" data-g="cerrar">${escapeHtml(I18N.t("continua.contClickFotogramas.galeria_final_cerrar"))}</button></div>
    </div>`;
  velo.addEventListener("click", (ev) => { if (ev.target === velo || ev.target.closest("[data-g='cerrar']")) velo.remove(); });
  document.body.appendChild(velo);
  eiConectarSelectorGaleria(idSel, "imagen", async (item) => {
    const estado = document.getElementById(`${idSel}-estado`);
    const siguientes = (e.fotogramas || []).slice(n).filter((g) => (g.tomas || []).length).length;
    if (siguientes && !await confirmarAccion(I18N.t("continua.contClickFotogramas.cambiar_la_imagen_del_fotograma", { n: n, siguientes: siguientes }))) return;
    estado.textContent = I18N.t("continua.contClickFotogramas.galeria_final_usando");
    try {
      const nuevo = await contApi(`/api/continuas/${encodeURIComponent(e.id)}/fotogramas/${n}/desde-galeria`,
        contJson("POST", { ruta: item.ruta, aprobar: document.getElementById(`${idSel}-aprobar`).checked }));
      velo.remove();
      contRender(nuevo);
      avisoBreve(I18N.t("continua.contClickFotogramas.galeria_final_listo", { n: n }));
    } catch (err) {
      estado.textContent = err.message;
    }
  });
}

async function contClickFotogramas(accion, btn, e) {
  const id = encodeURIComponent(e.id);
  const n = Number(btn.dataset.n);
  const cf = e.costes.fotogramas || {};
  if (accion === "foto-proponer") {
    if (contEnvio) return;
    const coste = e.coste_llm?.coste;
    const conTexto = (e.fotogramas || []).some((f) => (f.prompt_imagen || "").trim());
    if (!await confirmarGasto(I18N.t("continua.contClickFotogramas.pedir_a_la_ia_el", { v: e.coste_llm?.modelo || I18N.t("continua.contClickFotogramas.via_de_ajustes"), length: e.fotogramas.length, v2: conTexto ? ("\n" + I18N.t("continua.contClickFotogramas.se_rellenara_la_tabla_lo") + "") : "", coste: contFmt(coste) }), coste)) return;
    contEnvio = true;
    contBotonesGasto(true);
    let r;
    try {
      r = await contApi(`/api/continuas/${id}/fotogramas/proponer`, { method: "POST" });
    } finally {
      contEnvio = false;
    }
    const estadoLinea = document.getElementById("cont-estado");
    if (estadoLinea) estadoLinea.textContent = I18N.t("continua.contClickFotogramas.la_ia_esta_proponiendo_los");
    const job = await esperarJob(r.job_id, I18N.t("continua.contClickFotogramas.secuencia_continua_proponer_fotogramas", { nombre: e.nombre }));
    contBotonesGasto(false);
    const propuestas = job.resultado?.propuestas || [];
    document.querySelectorAll("#cont-fotogramas .cont-foto-prompt").forEach((t, i) => {
      if (propuestas[i] != null) { t.value = propuestas[i]; t.classList.add("cont-sin-guardar"); }
    });
    if (estadoLinea) estadoLinea.textContent = "";
    avisoBreve(I18N.t("continua.contClickFotogramas.propuesta_lista_revisa_la_tabla"));
    return;
  }
  if (accion === "foto-guardar") {
    btn.disabled = true;
    contRender(await contGuardarTablaFotogramas(e, true));
    avisoBreve(I18N.t("continua.contClickFotogramas.prompts_de_los_fotogramas_clave"));
    return;
  }
  if (accion === "foto-generar" || accion === "foto-regenerar" || accion === "foto-reintentar") {
    if (contEnvio) return;
    let cuerpo;
    let mensaje;
    let coste;
    if (accion === "foto-generar") {
      const guardado = await contGuardarTablaFotogramas(e);
      if (guardado) { contRender(guardado); e = guardado; }
      const sig = e.siguiente_fotograma;
      if (sig == null) return avisar(I18N.t("continua.contClickFotogramas.todos_los_fotogramas_clave_tienen"));
      const cuantos = e.fotogramas.length - sig;
      coste = typeof cf.por_fotograma === "number" ? cf.por_fotograma * cuantos : null;
      mensaje = I18N.t("continua.contClickFotogramas.generar_fotograma_clave_en_cadena", { cuantos: cuantos, v: cuantos === 1 ? "" : "s", v2: sig + 1, v3: contModelos.modelos_refresco?.[e.modelo_imagen]?.titulo || e.modelo_imagen, cuantos2: cuantos, por_fotograma: contFmt(cf.por_fotograma), coste: contFmt(coste) });
      cuerpo = {};
    } else if (accion === "foto-regenerar") {
      const guardado = await contGuardarTablaFotogramas(e);
      if (guardado) { contRender(guardado); e = guardado; }
      const desfasaran = Number(btn.dataset.desfasaran) || 0;
      coste = cf.por_fotograma;
      mensaje = I18N.t("continua.contClickFotogramas.regenerar_el_fotograma_final_del", { n: n, v: desfasaran ? I18N.t("continua.contClickFotogramas.los_fotograma_siguientes_quedaran_desfasados", { desfasaran: desfasaran, v: desfasaran === 1 ? "" : "s" }) : "", coste: contFmt(coste) });
      cuerpo = { n, solo: true };
    } else {
      const modelo = btn.closest(".cont-reintento")?.querySelector(".cont-foto-reintento-modelo")?.value;
      if (!modelo) return;
      const cuantos = e.fotogramas.length - (n - 1);
      const precio = e.precios_fotograma?.[modelo];
      coste = typeof precio === "number" ? precio * cuantos : null;
      mensaje = I18N.t("continua.contClickFotogramas.reintentar_el_fotograma_final_del", { n: n, v: contModelos.modelos_refresco?.[modelo]?.titulo || modelo, cuantos: cuantos, cuantos2: cuantos, precio: contFmt(precio), coste: contFmt(coste) });
      cuerpo = { n, modelo_imagen: modelo };
    }
    if (!await confirmarGasto(mensaje, coste, contModelos.modelos_refresco?.[cuerpo.modelo_imagen || e.modelo_imagen]?.proveedor || "fal")) return;
    contEnvio = true;
    contBotonesGasto(true);
    let r;
    try {
      r = await contApi(`/api/continuas/${id}/fotogramas/generar`, contJson("POST", cuerpo));
    } finally {
      contEnvio = false;
    }
    await contAbrir(e.id);
    contSeguirJob(r.job_id, e.id);
    return;
  }
  if (accion === "foto-galeria") {
    contElegirFinalDeGaleria(e, n);
    return;
  }
  btn.disabled = true;
  if (accion === "foto-aprobar") {
    contRender(await contApi(`/api/continuas/${id}/fotogramas/${n}/aprobar`, { method: "POST" }));
  } else if (accion === "foto-aprobar-todos") {
    contRender(await contApi(`/api/continuas/${id}/fotogramas/aprobar`, { method: "POST" }));
    avisoBreve(I18N.t("continua.contClickFotogramas.fotogramas_clave_aprobados"));
  } else if (accion === "foto-toma") {
    const siguientes = (e.fotogramas || []).slice(n).filter((g) => (g.tomas || []).length).length;
    if (siguientes && !await confirmarAccion(I18N.t("continua.contClickFotogramas.cambiar_la_imagen_del_fotograma", { n: n, siguientes: siguientes }))) {
      btn.disabled = false;
      return;
    }
    contRender(await contApi(`/api/continuas/${id}/fotogramas/${n}/toma`, contJson("PUT", { numero: Number(btn.dataset.toma) })));
  }
}

// ── Cambiar de modelo (1.0.15) ──────────────────────────────────────────────
// En la configuracion de la secuencia abierta, y «Regenerar con…» por
// segmento, fotograma o refresco (solo para esa toma). Por fotogramas clave,
// solo modelos de primer y ultimo fotograma; encadenado, los compatibles.
// Nada ya generado se borra ni se desfasa por cambiar de modelo.
function contOpcionesVideoDe(e, seleccion, deshabilitar = null) {
  let html = e.modo === "fotogramas" ? contOpcionesFlfHtml(seleccion) : contOpcionesModeloHtml(seleccion);
  if (deshabilitar) html = html.replace(`value="${deshabilitar}"`, `value="${deshabilitar}" disabled`);
  return html;
}

function contNombreModeloVideo(modelo) {
  return contModelos.modelos_flf?.[modelo]?.titulo || nombreModeloVideo(modelo);
}

// Duracion valida para `modelo` (la mas cercana a `dur` si el modelo tiene una lista).
function contDuracionPara(e, modelo, dur) {
  const lista = e.modo === "fotogramas" ? contModelos.modelos_flf?.[modelo]?.duraciones : null;
  if (!lista?.length) return Number(dur);
  return lista.reduce((a, b) => (Math.abs(b - dur) < Math.abs(a - dur) ? b : a));
}

function contRellenarResolucion(e, select, modelo, preferida) {
  if (e.modo === "fotogramas") {
    const lista = contModelos.modelos_flf?.[modelo]?.resoluciones || [];
    select.innerHTML = lista.length ? lista.map((r) => `<option>${escapeHtml(r)}</option>`).join("") : `<option value="${NO_APLICA}">${I18N.t("continua.contRellenarResolucion.no_aplica")}</option>`;
    if (lista.length) select.value = lista.includes(preferida) ? preferida : (lista.includes("720p") ? "720p" : lista[0]);
  } else {
    actualizarSelectResolucion(select, modelo, preferida);
  }
}

function contModeloAbiertaHtml(e, generando) {
  const dis = generando ? "disabled" : "";
  const autofix = e.modo === "fotogramas" ? contModelos.modelos_flf?.[e.modelo]?.opciones?.auto_fix : null;
  return `
      <div class="cont-fila cont-modelo-abierta-fila">
        <label for="cont-modelo-abierta">${I18N.t("continua.contModeloAbiertaHtml.modelo_de_video")}</label>
        <select id="cont-modelo-abierta" ${dis}>${contOpcionesVideoDe(e, e.modelo)}</select>
        <select id="cont-resolucion-abierta" ${dis}></select>
        <label for="cont-duracion-abierta">${I18N.t("continua.contModeloAbiertaHtml.duracion_s")}</label>
        <input id="cont-duracion-abierta" type="number" min="2" max="30" step="1" value="${e.duracion}" ${dis}>
        <button type="button" class="mini-btn" data-cont="guardar-modelo" ${dis}>${I18N.t("continua.contModeloAbiertaHtml.cambiar_modelo")}</button>
      </div>
      ${autofix ? `<label class="cont-check"><input type="checkbox" id="cont-autofix-abierta" ${e.opciones_modelo?.auto_fix ? "checked" : ""} ${dis}> ${escapeHtml(autofix.titulo)}</label>
      <p class="cont-nota">${escapeHtml(autofix.nota)}</p>` : ""}
      ${e.modo === "fotogramas" ? `<div class="cont-fila">
        <label for="cont-modelo-imagen-abierta">${I18N.t("continua.contModeloAbiertaHtml.modelo_de_imagen_fotogramas_clave")}</label>
        <select id="cont-modelo-imagen-abierta" ${dis}>${contOpcionesImagenHtml(e.modelo_imagen, e.n_imagenes_fotograma || 3)}</select>
      </div>` : ""}
      <p class="cont-nota">${I18N.t("continua.contModeloAbiertaHtml.cambiar_un_modelo_solo_afecta")}</p>`;
}

function contConectarModeloAbierta(e) {
  const sel = document.getElementById("cont-modelo-abierta");
  const res = document.getElementById("cont-resolucion-abierta");
  const dur = document.getElementById("cont-duracion-abierta");
  if (!sel) return;
  contRellenarResolucion(e, res, e.modelo, e.resolucion);
  sel.onchange = () => {
    contRellenarResolucion(e, res, sel.value, res.value);
    dur.value = contDuracionPara(e, sel.value, Number(dur.value));
  };
}

// «Regenerar con…» de un segmento. Tras un error del modelo (sin resultado o
// filtro) se abre como «Reintentar con otro modelo», sin el que fallo.
function contRegenerarConHtml(e, s, puede) {
  const n = s.indice + 1;
  if (!puede || !((s.tomas || []).length || s.estado === "error")) return "";
  const fallo = s.estado === "error" && (s.error_sin_resultado || s.error_filtro);
  const preferido = "kling-o3-pro";  // el que sugiere el mensaje de error
  const inicial = fallo ? (s.error_modelo !== preferido ? preferido : "") : e.modelo;
  return `
      <details class="cont-regenerar-con" ${fallo ? "open" : ""}>
        <summary>${fallo ? I18N.t("continua.contRegenerarConHtml.reintentar_con_otro_modelo") : I18N.t("continua.contRegenerarConHtml.regenerar_con")}</summary>
        <div class="cont-fila">
          <select class="cont-regen-modelo">${contOpcionesVideoDe(e, inicial, fallo ? s.error_modelo : null)}</select>
          <select class="cont-regen-resolucion"></select>
          <button type="button" class="btn-gasto-sec" data-cont="regenerar-con" data-n="${n}">${I18N.t("continua.contRegenerarConHtml.regenerar_con_este_modelo")} <span class="coste-boton cont-regen-coste">$ ?</span></button>
        </div>
        <p class="cont-nota">${I18N.t("continua.contRegenerarConHtml.solo_para_este_segmento_el")}</p>
      </details>`;
}

// Resolucion y coste del modelo elegido en un «Regenerar con…».
async function contActualizarRegenerarCon(e, det) {
  const sel = det.querySelector(".cont-regen-modelo");
  const res = det.querySelector(".cont-regen-resolucion");
  const pill = det.querySelector(".cont-regen-coste");
  if (!sel || !res) return;  // «Refrescar con…» no tiene selector de vídeo
  const calcular = async () => {
    const modelo = sel.value;
    try {
      const d = await contApi("/api/continuas/estimar", contJson("POST", {
        modo: e.modo, modelo, duracion: contDuracionPara(e, modelo, e.duracion),
        resolucion: res.value && res.value !== NO_APLICA ? res.value : null, segmentos: 1,
        personajes: contPersonajesDe(e), modelo_imagen: e.modelo_imagen, ubicacion: e.ubicacion || null,
        modelo_refresco: e.modelo_refresco || null, anclar_inicio: !!e.anclar_inicio, restaurar: false, refrescar_cada: 0,
      }));
      det.dataset.coste = d.por_segmento ?? "";
      pill.textContent = contFmt(d.por_segmento);
      pill.classList.toggle("pill-coste-desconocido", typeof d.por_segmento !== "number");
    } catch (err) {
      det.dataset.coste = "";
      pill.textContent = "$ ?";
      pill.title = err.message;
    }
  };
  contRellenarResolucion(e, res, sel.value, e.resolucion);
  sel.onchange = () => { contRellenarResolucion(e, res, sel.value, res.value); calcular(); };
  res.onchange = calcular;
  await calcular();
}

// Proveedor que cobra los videos de la secuencia (aviso de saldo, 1.0.14).
function contProveedorVideo(e) {
  return contModelos.modelos_flf?.[e.modelo]?.proveedor || proveedorDeModelo(e.modelo);
}

// Coste de "Continuar": un segmento; en modo automatico, todo lo que falta
// (segmentos + refrescos de identidad previstos).
function contCosteContinuar(e) {
  const c = e.costes;
  if (typeof c.por_segmento !== "number") return null;
  return c.continuar ?? (e.automatico ? c.restante : c.por_segmento);
}

const contJobsSeguidos = new Set();
async function contSeguirJob(jobId, id) {
  if (contJobsSeguidos.has(jobId)) return;
  contJobsSeguidos.add(jobId);
  try {
    await esperarJob(jobId, I18N.t("continua.contSeguirJob.secuencia_continua", { v: contActual?.nombre || id }));
  } catch (err) {
    /* el error queda en el segmento (estado "error") */
  } finally {
    contJobsSeguidos.delete(jobId);
    if (contActual?.id === id && document.getElementById("cont-cuerpo")) contAbrir(id);
  }
}

async function contConfig(cambios) {
  try {
    contRender(await contApi(`/api/continuas/${encodeURIComponent(contActual.id)}/config`, contJson("PUT", cambios)));
  } catch (err) {
    avisar(I18N.t("continua.contConfig.no_se_pudo_cambiar", { message: err.message }));
    contAbrir(contActual.id);
  }
}

async function contClick(ev) {
  const btn = ev.target.closest("[data-cont]");
  if (!btn || btn.disabled || !contActual) return;
  const e = contActual;
  const id = encodeURIComponent(e.id);
  const n = Number(btn.dataset.n);
  const accion = btn.dataset.cont;
  const tarjeta = btn.closest(".cont-seg");
  const prompt = tarjeta?.querySelector(".cont-prompt")?.value;
  try {
    if (accion.startsWith("foto-")) {
      await contClickFotogramas(accion, btn, e);
      return;
    }
    if (accion === "audio") {  // audio por segmento: la misma ventana de lip-sync sobre el vídeo de la toma elegida
      const seg = e.segmentos[n - 1];
      const toma = (seg.tomas || []).find((x) => x.numero === seg.toma_elegida) || (seg.tomas || []).slice(-1)[0];
      if (toma?.video_url) Lipsync.abrir({ modo: "B", videoUrl: toma.video_url.split("#")[0].split("?")[0], proyecto: "", destino: "externas/secuencia" });
      return;
    }
    if (accion === "guardar-reparto") {
      const caja = btn.closest(".cont-reparto");
      const cambios = contRepartoDe(caja);
      const s = e.segmentos[n - 1];
      const conTomas = (s.tomas || []).length || (e.fotogramas?.[n - 1]?.tomas || []).length;
      if (conTomas && !await confirmarAccion(I18N.t("continua.contClick.el_segmento_ya_tiene_tomas", { n: n }))) return;
      btn.disabled = true;
      try {
        contRender(await contApi(`/api/continuas/${id}/segmentos/${n}/reparto`, contJson("PUT", { cambios })));
        avisoBreve(I18N.t("continua.contClick.reparto_del_segmento_guardado", { n: n }));
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (accion === "restaurar") {
      if (contEnvio) return;
      const coste = e.costes.por_restauracion;
      const siguiente = e.segmentos[n];
      const desfase = siguiente && (siguiente.tomas || []).length
        ? I18N.t("continua.contClick.el_segmento_ya_tiene_tomas_2", { v: n + 1 }) : "";
      if (!await confirmarGasto(
        I18N.t("continua.contClick.restaurar_la_calidad_del_fotograma", { n: n, v: contModelos.restauradores[e.modelo_restauracion]?.titulo || e.modelo_restauracion, desfase: desfase, coste: contFmt(coste) }), coste)) return;
      contEnvio = true;
      contBotonesGasto(true);
      let r;
      try {
        r = await contApi(`/api/continuas/${id}/segmentos/${n}/restaurar`, { method: "POST" });
      } finally {
        contEnvio = false;
      }
      await contAbrir(e.id);
      contSeguirJob(r.job_id, e.id);
      return;
    }
    if (accion === "refrescar" || accion === "refrescar-otro") {
      if (contEnvio) return;
      // "refrescar-otro": el modelo elegido en "Reintentar con otro modelo" (solo esta vez).
      // El selector que está junto al botón pulsado (reintento tras un error o «Refrescar con…»).
      const otro = accion === "refrescar-otro" ? btn.closest(".cont-fila")?.querySelector("select")?.value : null;
      const modeloUsado = otro || e.modelo_refresco || contModelos.modelo_refresco_por_defecto;
      const coste = otro ? contPrecioRefresco(otro, contPersonajesDe(e).length) : e.costes.por_refresco;
      if (!await confirmarGasto(
        I18N.t("continua.contClick.refrescar_la_identidad_del_ultimo", { n: n, v: contModelos.modelos_refresco?.[modeloUsado]?.titulo || modeloUsado, v2: contPersonajesDe(e).join(", "), coste: contFmt(coste) }), coste)) return;
      contEnvio = true;
      contBotonesGasto(true);
      let r;
      try {
        r = await contApi(`/api/continuas/${id}/segmentos/${n}/refrescar`,
          otro ? contJson("POST", { modelo_refresco: otro }) : { method: "POST" });
      } finally {
        contEnvio = false;
      }
      await contAbrir(e.id);
      contSeguirJob(r.job_id, e.id);
      return;
    }
    if (accion === "usar-refresco" || accion === "descartar-refresco") {
      const siguiente = e.segmentos[n];
      if (siguiente && (siguiente.tomas || []).length && !await confirmarAccion(
        I18N.t("continua.contClick.el_segmento_ya_tiene_tomas_3", { v: n + 1 }))) return;
      btn.disabled = true;
      const verbo = accion === "usar-refresco" ? "usar" : "descartar";
      contRender(await contApi(`/api/continuas/${id}/segmentos/${n}/refrescos/${btn.dataset.refresco}/${verbo}`, { method: "POST" }));
      return;
    }
    if (accion === "guardar-modelo") {
      const modelo = document.getElementById("cont-modelo-abierta").value;
      const res = document.getElementById("cont-resolucion-abierta")?.value;
      const cambios = {
        modelo, duracion: Number(document.getElementById("cont-duracion-abierta").value),
        resolucion: res && res !== NO_APLICA ? res : null,
        ...(modelo !== e.modelo ? { parametros_hg: {} } : {}),
      };
      btn.disabled = true;
      contRender(await contApi(`/api/continuas/${id}/config`, contJson("PUT", cambios)));
      avisoBreve(I18N.t("continua.contClick.modelo_cambiado_afecta_a_lo"));
      return;
    }
    if (accion === "regenerar-con" || accion === "foto-regenerar-con") {
      if (contEnvio) return;
      const det = btn.closest(".cont-regenerar-con");
      let url;
      let cuerpo;
      let mensaje;
      let coste;
      let proveedor;
      if (accion === "regenerar-con") {
        const s = e.segmentos[n - 1];
        const modelo = det.querySelector(".cont-regen-modelo").value;
        const res = det.querySelector(".cont-regen-resolucion").value;
        if (s.desfasaria.length && !await confirmarAccion(
          I18N.t("continua.contClick.regenerar_el_segmento_dejara_desfasados", { n: n, v: s.desfasaria.join(", ") }))) return;
        coste = det.dataset.coste === "" || det.dataset.coste === undefined ? null : Number(det.dataset.coste);
        mensaje = I18N.t("continua.contClick.regenerar_el_segmento_con_solo", { n: n, modelo: contNombreModeloVideo(modelo), coste: contFmt(coste) });
        cuerpo = { prompt: prompt?.trim() || null, modelo, duracion: contDuracionPara(e, modelo, e.duracion),
                   resolucion: res && res !== NO_APLICA ? res : null };
        url = `/api/continuas/${id}/segmentos/${n}/regenerar`;
        proveedor = contModelos.modelos_flf?.[modelo]?.proveedor || proveedorDeModelo(modelo);
      } else {
        const modelo = det.querySelector(".cont-foto-regen-modelo").value;
        const desfasaran = Number(btn.dataset.desfasaran) || 0;
        coste = e.precios_fotograma?.[modelo] ?? null;
        mensaje = I18N.t("continua.contClick.regenerar_el_fotograma_final_del", { n: n, v: contModelos.modelos_refresco?.[modelo]?.titulo || modelo, v2: desfasaran ? I18N.t("continua.contClick.los_fotograma_siguientes_quedaran_desfasados", { desfasaran: desfasaran, v: desfasaran === 1 ? "" : "s" }) : "", coste: contFmt(coste) });
        cuerpo = { n, solo: true, modelo_imagen: modelo };
        url = `/api/continuas/${id}/fotogramas/generar`;
        proveedor = contModelos.modelos_refresco?.[modelo]?.proveedor || "fal";
      }
      if (!await confirmarGasto(mensaje, coste, proveedor)) return;
      contEnvio = true;
      contBotonesGasto(true);
      let r;
      try {
        r = await contApi(url, contJson("POST", cuerpo));
      } finally {
        contEnvio = false;
      }
      await contAbrir(e.id);
      contSeguirJob(r.job_id, e.id);
      return;
    }
    if (accion === "continuar" || accion === "regenerar") {
      if (contEnvio) return;
      const s = e.segmentos[n - 1];
      let mensaje;
      let coste;
      let url;
      let cuerpo = {};
      if (accion === "continuar") {
        const restantes = e.segmentos.filter((x) => x.estado !== "aprobado").length;
        const nGenerar = e.automatico ? restantes : 1;
        coste = contCosteContinuar(e);
        const refrescos = e.costes.refrescos_pendientes;
        mensaje = e.automatico
          ? I18N.t("continua.contClick.generar_los_segmentos_que_faltan", { nGenerar: nGenerar, v: refrescos ? I18N.t("continua.contClick.refrescando_la_identidad", { refrescos: refrescos, v: refrescos === 1 ? "vez" : "veces" }) : "", coste: contFmt(coste) })
          : I18N.t("continua.contClick.generar_el_segmento_coste_estimado", { v: contSiguiente(e).indice + 1, coste: contFmt(coste) });
        url = `/api/continuas/${id}/continuar`;
      } else {
        if (s.desfasaria.length && !await confirmarAccion(
          I18N.t("continua.contClick.regenerar_el_segmento_dejara_desfasados_2", { n: n, v: s.desfasaria.join(", ") }))) return;
        coste = e.costes.regenerar?.[n - 1] ?? e.costes.por_segmento;
        mensaje = I18N.t("continua.contClick.regenerar_el_segmento_toma_nueva", { n: n, v: n < e.segmentos.length && e.restaurar ? I18N.t("continua.contClick.con_la_restauracion_de_su") : "", v2: e.modo === "fotogramas" ? I18N.t("continua.contClick.de_su_fotograma_inicial_a") : "", coste: contFmt(coste) });
        url = `/api/continuas/${id}/segmentos/${n}/regenerar`;
        cuerpo = { prompt: prompt?.trim() || null };
      }
      if (!await confirmarGasto(mensaje, coste, contProveedorVideo(e))) return;
      contEnvio = true;
      contBotonesGasto(true);
      document.getElementById("cont-estado").textContent = I18N.t("continua.contClick.enviando");
      let r;
      try {
        r = await contApi(url, contJson("POST", cuerpo));
      } finally {
        contEnvio = false;
      }
      await contAbrir(e.id);
      contSeguirJob(r.job_id, e.id);
      return;
    }
    btn.disabled = true;
    if (accion === "guardar-sufijo") {
      contRender(await contApi(`/api/continuas/${id}/config`, contJson("PUT", { sufijo_continuidad: tarjeta.querySelector(".cont-sufijo-seg").value.trim() })));
      avisoBreve(I18N.t("continua.contClick.sufijo_anti_cortes_guardado_para"));
    } else if (accion === "aprobar") {
      contRender(await contApi(`/api/continuas/${id}/segmentos/${n}/aprobar`, { method: "POST" }));
    } else if (accion === "guardar-prompt") {
      contRender(await contApi(`/api/continuas/${id}/segmentos/${n}/prompt`, contJson("PUT", { prompt })));
      avisoBreve(I18N.t("continua.contClick.prompt_del_segmento_guardado", { n: n }));
    } else if (accion === "toma") {
      const desfasaria = e.segmentos[n - 1].desfasaria;
      if (desfasaria.length && !await confirmarAccion(
        I18N.t("continua.contClick.cambiar_la_toma_del_segmento", { n: n, v: desfasaria.join(", ") }))) {
        btn.disabled = false;
        return;
      }
      contRender(await contApi(`/api/continuas/${id}/segmentos/${n}/toma`, contJson("PUT", { numero: Number(btn.dataset.toma) })));
    } else if (accion === "quitar") {
      contRender(await contApi(`/api/continuas/${id}/segmentos/${n}`, { method: "DELETE" }));
    } else if (accion === "anadir") {
      const texto = document.getElementById("cont-nuevo-prompt").value.trim();
      if (!texto) { btn.disabled = false; return avisar(I18N.t("continua.contClick.escribe_el_prompt_del_nuevo")); }
      contRender(await contApi(`/api/continuas/${id}/segmentos`, contJson("POST", { prompt: texto })));
    } else if (accion === "unir") {
      document.getElementById("cont-estado").textContent = I18N.t("continua.contClick.uniendo_con_ffmpeg_puede_tardar");
      const nuevo = await contApi(`/api/continuas/${id}/unir`, contJson("POST", {}));
      contRender(nuevo);
      const u = nuevo.uniones[nuevo.uniones.length - 1];
      avisoBreve(I18N.t("continua.contClick.union_lista", { v: u.modo === "copia" ? I18N.t("continua.uniones.sin_re_encodear") : I18N.t("continua.uniones.re_encodeada") }));
    }
  } catch (err) {
    avisar(I18N.t("continua.contClick.error", { message: err.message }));
    contAbrir(e.id);
  }
}

// Mientras se envia algo que gasta, todos los botones de gasto desactivados.
function contBotonesGasto(desactivar) {
  document.querySelectorAll("#cont-cuerpo .btn-gasto, #cont-cuerpo .btn-gasto-sec").forEach((b) => { b.disabled = desactivar; });
}

// "Ver/editar prompt": la vista previa sigue al texto (mismo criterio que
// secuencia_continua.prompt_final).
function contPromptFinalLocal(prompt, sufijo) {
  const base = (prompt || "").trim();
  const suf = (sufijo || "").trim();
  if (!suf) return base;
  return base ? `${base.replace(/[\s.,;]+$/, "")}, ${suf}` : suf;
}

document.addEventListener("input", (ev) => {
  const tarjeta = ev.target.closest?.(".cont-seg");
  if (!tarjeta || !ev.target.matches(".cont-prompt, .cont-sufijo-seg")) return;
  const destino = tarjeta.querySelector(".cont-ver-prompt .cont-prompt-final");
  if (destino) destino.textContent = contPromptFinalLocal(tarjeta.querySelector(".cont-prompt").value, tarjeta.querySelector(".cont-sufijo-seg").value);
});
