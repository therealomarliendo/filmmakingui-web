/*
 * Tutoriales guiados por seccion (1.0.10). Sin dependencias.
 *
 * TEXTOS: todos en TUTORIALES, abajo -- es el unico sitio que hay que tocar
 * para cambiarlos. Cada seccion tiene sus pasos:
 *   { el: "selector CSS", titulo: "...", texto: "...", abrir?: "selector" }
 *   - el: el elemento que se resalta (el primero visible de la lista, si hay
 *     varios separados por comas). Si no esta en pantalla, el paso se salta
 *     (p. ej. los pasos de una secuencia abierta cuando se crea una nueva).
 *   - abrir: si el elemento no esta, se pulsa este antes (p. ej. "+ Nuevo").
 *
 * COMPORTAMIENTO: se abre solo al entrar en una seccion hasta que se termina,
 * se pulsa "Saltar" o se marca "No volver a mostrar"; si se cierra con la X
 * sin marcarla, vuelve a salir la proxima vez. Se recuerda en localStorage
 * (si el navegador no lo deja, no se abre solo: no podria recordarlo). Boton
 * "?" en la cabecera de cada seccion para relanzarlo; en Ajustes, "Reiniciar
 * todos los tutoriales".
 */
const TUTORIALES = {
  asistente: [
    { el: ".modo-selector", titulo: I18N.t("tutoriales.TUTORIALES.asistente_modo"), texto: I18N.t("tutoriales.TUTORIALES.asistente_modo_texto") },
    { el: "#as-nueva", titulo: I18N.t("tutoriales.TUTORIALES.asistente_nueva"), texto: I18N.t("tutoriales.TUTORIALES.asistente_nueva_texto") },
    { el: "#as-texto", titulo: I18N.t("tutoriales.TUTORIALES.asistente_pedir"), texto: I18N.t("tutoriales.TUTORIALES.asistente_pedir_texto") },
    { el: ".as-clip", titulo: I18N.t("tutoriales.TUTORIALES.asistente_adjuntar"), texto: I18N.t("tutoriales.TUTORIALES.asistente_adjuntar_texto") },
  ],
  cine: [
    { el: "#cine-proyecto-select", titulo: I18N.t("tutoriales.TUTORIALES.proyecto"), texto: I18N.t("tutoriales.TUTORIALES.elige_el_proyecto_con_el") },
    { el: "#btn-nuevo-proyecto", titulo: I18N.t("tutoriales.TUTORIALES.nuevo_proyecto"), texto: I18N.t("tutoriales.TUTORIALES.crea_un_proyecto_le_das") },
    { el: "#btn-sin-proyecto", titulo: I18N.t("tutoriales.TUTORIALES.sin_proyecto"), texto: I18N.t("tutoriales.TUTORIALES.para_probar_una_imagen_suelta") },
    { el: "#proyecto-estilo-chip", titulo: I18N.t("tutoriales.TUTORIALES.estilo"), texto: I18N.t("tutoriales.TUTORIALES.indica_si_el_proyecto_es") },
    { el: ".modo-toggle:not(#cine-config-toggle)", titulo: I18N.t("tutoriales.TUTORIALES.pestanas"), texto: I18N.t("tutoriales.TUTORIALES.plano_unico_un_plano_a") },
    { el: "#plano-personajes", titulo: I18N.t("tutoriales.TUTORIALES.personajes_ubicacion_y_props"), texto: I18N.t("tutoriales.TUTORIALES.quien_y_donde_elegir_abre") },
    { el: "#plano-modelo-select", titulo: I18N.t("tutoriales.TUTORIALES.modelo_de_imagen"), texto: I18N.t("tutoriales.TUTORIALES.cada_modelo_muestra_su_precio") },
    { el: "#btn-generar-plano", titulo: I18N.t("tutoriales.TUTORIALES.generar"), texto: I18N.t("tutoriales.TUTORIALES.muestra_el_coste_de_esta") },
    { el: "#cine-galeria", titulo: I18N.t("tutoriales.TUTORIALES.galeria"), texto: I18N.t("tutoriales.TUTORIALES.escenas_y_planos_del_proyecto") },
    { el: "#cine-gasto-chip", titulo: I18N.t("tutoriales.TUTORIALES.gasto"), texto: I18N.t("tutoriales.TUTORIALES.lo_gastado_en_este_proyecto") },
  ],
  continua: [
    { el: "#cont-lista", titulo: I18N.t("tutoriales.TUTORIALES.secuencia"), texto: I18N.t("tutoriales.TUTORIALES.abre_una_secuencia_existente_o") },
    { el: "#cont-tabs-modo", titulo: I18N.t("tutoriales.TUTORIALES.modo"), texto: I18N.t("tutoriales.TUTORIALES.por_fotogramas_clave_por_defecto") },
    { el: "#cont-tabs-inicio", titulo: I18N.t("tutoriales.TUTORIALES.fotograma_inicial"), texto: I18N.t("tutoriales.TUTORIALES.la_imagen_de_la_que") },
    { el: "#cont-modelo", titulo: I18N.t("tutoriales.TUTORIALES.modelo_de_video"), texto: I18N.t("tutoriales.TUTORIALES.por_fotogramas_clave_solo_modelos") },
    { el: "#cont-modelo-imagen", titulo: I18N.t("tutoriales.TUTORIALES.modelo_de_imagen"), texto: I18N.t("tutoriales.TUTORIALES.con_el_se_generan_los") },
    { el: "#cont-posiciones", titulo: I18N.t("tutoriales.TUTORIALES.posicion_de_cada_personaje"), texto: I18N.t("tutoriales.TUTORIALES.con_dos_o_mas_personajes") },
    { el: "#cont-personaje", titulo: I18N.t("tutoriales.TUTORIALES.personajes_de_referencia"), texto: I18N.t("tutoriales.TUTORIALES.por_fotogramas_clave_entran_en") },
    { el: "#cont-prompts", titulo: I18N.t("tutoriales.TUTORIALES.prompts"), texto: I18N.t("tutoriales.TUTORIALES.una_linea_es_un_segmento") },
    { el: "#cont-avanzadas", titulo: I18N.t("tutoriales.TUTORIALES.opciones_avanzadas"), texto: I18N.t("tutoriales.TUTORIALES.restaurar_calidad_refrescar_identidad_sufijo") },
    { el: "#cont-crear", titulo: I18N.t("tutoriales.TUTORIALES.coste_y_crear"), texto: I18N.t("tutoriales.TUTORIALES.coste_en_dos_partes_fotogramas") },
    { el: "#cont-fotogramas", titulo: I18N.t("tutoriales.TUTORIALES.fotogramas_clave"), texto: I18N.t("tutoriales.TUTORIALES.propon_los_prompts_con_ia") },
    { el: '[data-cont="continuar"]', titulo: I18N.t("tutoriales.TUTORIALES.continuar"), texto: I18N.t("tutoriales.TUTORIALES.genera_el_siguiente_segmento") },
    { el: "#cont-modelo-abierta", titulo: I18N.t("tutoriales.TUTORIALES.cambiar_el_modelo"), texto: I18N.t("tutoriales.TUTORIALES.con_la_secuencia_abierta_puedes") },
    { el: ".cont-seg .cont-seg-acciones", titulo: I18N.t("tutoriales.TUTORIALES.aprobar_o_regenerar"), texto: I18N.t("tutoriales.TUTORIALES.revisa_cada_segmento_apruebalo_o") },
    { el: '[data-cont="unir"]', titulo: I18N.t("tutoriales.TUTORIALES.unir"), texto: I18N.t("tutoriales.TUTORIALES.cuando_todos_esten_aprobados_une") },
  ],
  "editar-imagen": [
    { el: "#ei-tabs-origen", titulo: I18N.t("tutoriales.TUTORIALES.imagen_a_editar"), texto: I18N.t("tutoriales.TUTORIALES.elige_la_imagen_a_editar") },
    { el: ".ei-acciones-refs", titulo: I18N.t("tutoriales.TUTORIALES.referencias"), texto: I18N.t("tutoriales.TUTORIALES.anade_personajes_o_imagenes_de") },
    { el: "#ei-modelo", titulo: I18N.t("tutoriales.TUTORIALES.modelo"), texto: I18N.t("tutoriales.TUTORIALES.cada_modelo_admite_un_maximo") },
    { el: "#ei-proporcion", titulo: I18N.t("tutoriales.TUTORIALES.proporcion"), texto: I18N.t("tutoriales.TUTORIALES.proporcion_del_resultado_igual_que") },
    { el: "#ei-prompt", titulo: I18N.t("tutoriales.TUTORIALES.prompt"), texto: I18N.t("tutoriales.TUTORIALES.prompt_de_edicion_en_ver") },
    { el: "label:has(#ei-aplicar-estilo)", titulo: I18N.t("tutoriales.TUTORIALES.estilo"), texto: I18N.t("tutoriales.TUTORIALES.opcional_aplica_el_estilo_de") },
    { el: "#ei-btn-generar", titulo: I18N.t("tutoriales.TUTORIALES.editar"), texto: I18N.t("tutoriales.TUTORIALES.muestra_el_coste_el_resultado") },
  ],
  "editar-video": [
    { el: "#editar-video-tabs", titulo: I18N.t("tutoriales.TUTORIALES.modos"), texto: I18N.t("tutoriales.TUTORIALES.motion_control_animar_personaje_reemplazar") },
    { el: "#mc-video, #ev-video", titulo: I18N.t("tutoriales.TUTORIALES.video"), texto: I18N.t("tutoriales.TUTORIALES.el_video_de_movimiento_o") },
    { el: "#form-motion-control .fuente-imagen, #form-editar-video .fuente-imagen", titulo: I18N.t("tutoriales.TUTORIALES.imagen_de_referencia"), texto: I18N.t("tutoriales.TUTORIALES.la_imagen_o_cara_de") },
    { el: "#mc-modelo, #ev-prompt, #ev-modo-swap, #ev-wan-resolucion", titulo: I18N.t("tutoriales.TUTORIALES.opciones_del_modo"), texto: I18N.t("tutoriales.TUTORIALES.opciones_propias_del_modo_modelo") },
    { el: "#mc-btn-generar, #ev-btn-generar", titulo: I18N.t("tutoriales.TUTORIALES.generar"), texto: I18N.t("tutoriales.TUTORIALES.muestra_el_coste_debajo_tienes") },
  ],
  marketing: [
    { el: ".marketing-tabs", titulo: I18N.t("tutoriales.TUTORIALES.categorias"), texto: I18N.t("tutoriales.TUTORIALES.product_shot_imagen_de_producto") },
    { el: "#marketing-preset", titulo: I18N.t("tutoriales.TUTORIALES.preset"), texto: I18N.t("tutoriales.TUTORIALES.el_tipo_de_toma_con") },
    { el: "#marketing-producto-bloque", titulo: I18N.t("tutoriales.TUTORIALES.producto"), texto: I18N.t("tutoriales.TUTORIALES.uno_registrado_de_props_una") },
    { el: "#marketing-personajes", titulo: I18N.t("tutoriales.TUTORIALES.personajes"), texto: I18N.t("tutoriales.TUTORIALES.opcionales_en_product_shot_y") },
    { el: "#marketing-modelo-imagen, #marketing-modelo-video", titulo: I18N.t("tutoriales.TUTORIALES.modelo_y_coste"), texto: I18N.t("tutoriales.TUTORIALES.el_modelo_y_su_coste") },
    { el: "#marketing-galeria", titulo: I18N.t("tutoriales.TUTORIALES.resultados"), texto: I18N.t("tutoriales.TUTORIALES.desde_un_product_shot_puedes") },
  ],
  higgsfield: [
    { el: ".view-header .tut-ayuda", titulo: I18N.t("tutoriales.TUTORIALES.higgsfieldui"), texto: I18N.t("tutoriales.TUTORIALES.acceso_directo_a_los_modelos") },
    { el: "#hg-familia", titulo: I18N.t("tutoriales.TUTORIALES.familia_y_modelo"), texto: I18N.t("tutoriales.TUTORIALES.elige_la_familia_y_despues") },
    { el: "#hg-form", titulo: I18N.t("tutoriales.TUTORIALES.campos_del_modelo"), texto: I18N.t("tutoriales.TUTORIALES.los_campos_del_modelo_en") },
    { el: "#hg-costo", titulo: I18N.t("tutoriales.TUTORIALES.coste"), texto: I18N.t("tutoriales.TUTORIALES.higgsfield_no_publica_precios_se") },
    { el: "#hg-galeria", titulo: I18N.t("tutoriales.TUTORIALES.galeria"), texto: I18N.t("tutoriales.TUTORIALES.con_registrar_coste_real_anotas") },
  ],
  ajustes: [
    { el: "#ajustes-lista", titulo: I18N.t("tutoriales.TUTORIALES.api_keys"), texto: I18N.t("tutoriales.TUTORIALES.tus_api_keys_fal_bytedance") },
    { el: "#ajustes-umbral", titulo: I18N.t("tutoriales.TUTORIALES.confirmacion_de_gasto"), texto: I18N.t("tutoriales.TUTORIALES.pedir_confirmacion_por_encima_de") },
    { el: "#ajustes-guion-via", titulo: I18N.t("tutoriales.TUTORIALES.guion_a_storyboard"), texto: I18N.t("tutoriales.TUTORIALES.via_de_guion_a_storyboard") },
    { el: "#ajustes-lista .ajustes-card", titulo: I18N.t("tutoriales.TUTORIALES.estado"), texto: I18N.t("tutoriales.TUTORIALES.estado_de_cada_key_configurada") },
  ],
  externa: [
    { el: "#form-externa .fuente-imagen", titulo: I18N.t("tutoriales.TUTORIALES.imagen_a_animar"), texto: I18N.t("tutoriales.TUTORIALES.subela_elige_una_ubicacion_de") },
    { el: "#externa-prompt", titulo: I18N.t("tutoriales.TUTORIALES.movimiento"), texto: I18N.t("tutoriales.TUTORIALES.prompt_de_movimiento_modelo_duracion") },
    { el: ".externa-carpeta-fila", titulo: I18N.t("tutoriales.TUTORIALES.carpetas_e_historial"), texto: I18N.t("tutoriales.TUTORIALES.organiza_los_videos_en_carpetas") },
  ],
};

// Personajes, Ubicaciones y Props: el mismo recorrido.
const TUTORIAL_BIBLIOTECA = [
  { el: "#btn-nuevo", titulo: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.nuevo"), texto: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.crea_uno_nuevo") },
  { el: "#panel-slot .tabs", abrir: "#btn-nuevo", titulo: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.descripcion_o_foto"), texto: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.descripcion_se_genera_a_partir") },
  { el: "#panel-slot .select-modelo-sintetico", abrir: "#btn-nuevo", titulo: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.referencias_y_modelo"), texto: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.numero_de_referencias_a_generar") },
  { el: "#panel-slot .select-proyecto-elemento", abrir: "#btn-nuevo", titulo: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.proyecto"), texto: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.dejalo_global_o_asignalo_a") },
  { el: '[data-accion="editar-elemento"]', titulo: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.cada_tarjeta"), texto: I18N.t("tutoriales.TUTORIAL_BIBLIOTECA.renombrar_cambiar_de_proyecto_y") },
];
// Sub-recorridos (1.0.12): "<seccion>/<parte>", se abren solos la primera vez
// que aparece esa parte (Tutoriales.abrirSiNuevo), no al entrar en la seccion.
TUTORIALES["cine/json"] = [
  { el: "#btn-json-ejemplo", abrir: "#json-ayuda:not([open]) > summary", titulo: I18N.t("tutoriales.global.cargar_ejemplo"), texto: I18N.t("tutoriales.global.rellena_el_editor_con_un") },
  { el: "#btn-json-prompt-ia", abrir: "#json-ayuda:not([open]) > summary", titulo: I18N.t("tutoriales.global.copiar_prompt_para_tu_ia"), texto: I18N.t("tutoriales.global.copia_un_prompt_con_el") },
  { el: "#json-doc-link", abrir: "#json-ayuda:not([open]) > summary", titulo: I18N.t("tutoriales.global.documentacion_completa"), texto: I18N.t("tutoriales.global.todos_los_campos_las_reglas") },
];

TUTORIALES["continua/segmento"] = [
  { el: ".cont-seg .cont-seg-media", titulo: I18N.t("tutoriales.global.video_del_segmento"), texto: I18N.t("tutoriales.global.la_toma_elegida_de_este") },
  { el: ".cont-seg .cont-calidad", titulo: I18N.t("tutoriales.global.calidad_restaurada"), texto: I18N.t("tutoriales.global.modo_encadenado_el_fotograma_de") },
  { el: ".cont-seg .cont-refresco:not(.cont-calidad)", titulo: I18N.t("tutoriales.global.refrescar_identidad"), texto: I18N.t("tutoriales.global.corrige_caras_y_pelo_del") },
  { el: '.cont-seg [data-cont="usar-refresco"], .cont-seg [data-cont="descartar-refresco"]', titulo: I18N.t("tutoriales.global.usar_como_inicio_o_descartar"), texto: I18N.t("tutoriales.global.usar_como_inicio_hace_que") },
  { el: ".cont-seg .cont-prompt", titulo: I18N.t("tutoriales.global.prompt"), texto: I18N.t("tutoriales.global.puedes_cambiarlo_y_guardarlo_se") },
  { el: '.cont-seg [data-cont="regenerar"], .cont-seg [data-cont="aprobar"]', titulo: I18N.t("tutoriales.global.aprobar_o_regenerar"), texto: I18N.t("tutoriales.global.aprueba_la_toma_para_seguir") },
  { el: ".cont-seg .cont-regenerar-con", titulo: I18N.t("tutoriales.global.regenerar_con"), texto: I18N.t("tutoriales.global.genera_una_toma_nueva_de") },
];
TUTORIALES["continua/fotogramas"] = [
  { el: "#cont-fotogramas .cont-foto-tira", titulo: I18N.t("tutoriales.global.tira_de_revision"), texto: I18N.t("tutoriales.global.el_inicio_y_el_final") },
  { el: "#cont-fotogramas .cont-foto-prompt", titulo: I18N.t("tutoriales.global.prompt_de_cada_final"), texto: I18N.t("tutoriales.global.describe_como_queda_la_escena") },
  { el: '#cont-fotogramas [data-cont="foto-regenerar"]', titulo: I18N.t("tutoriales.global.regenerar_uno"), texto: I18N.t("tutoriales.global.imagen_nueva_para_ese_final") },
  { el: '#cont-fotogramas [data-cont="foto-aprobar-todos"], #cont-fotogramas [data-cont="foto-aprobar"]', titulo: I18N.t("tutoriales.global.aprobar"), texto: I18N.t("tutoriales.global.nada_de_video_hasta_aprobar") },
];
TUTORIALES["continua/intercambio"] = [
  { el: ".cont-aviso-intercambio", titulo: I18N.t("tutoriales.global.posible_intercambio_de_personajes"), texto: I18N.t("tutoriales.global.las_mitades_izquierda_y_derecha") },
];

TUTORIALES["cine/audio"] = [
  { el: "#ls-audio", titulo: I18N.t("lipsync.tutorial_audio_titulo"), texto: I18N.t("lipsync.tutorial_audio") },
  { el: "#ls-modelo", titulo: I18N.t("lipsync.tutorial_modelo_titulo"), texto: I18N.t("lipsync.tutorial_modelo") },
  { el: "#ls-generar", titulo: I18N.t("lipsync.tutorial_coste_titulo"), texto: I18N.t("lipsync.tutorial_coste") },
];

TUTORIALES.montaje = [
  { el: "#mt-selector-btn", titulo: I18N.t("montaje.tutorial_montajes_titulo"), texto: I18N.t("montaje.tutorial_montajes") },
  { el: "#mt-marco", titulo: I18N.t("montaje.tutorial_editor_titulo"), texto: I18N.t("montaje.tutorial_editor") },
  { el: "#mt-marco", titulo: I18N.t("montaje.tutorial_galeria_titulo"), texto: I18N.t("montaje.tutorial_galeria") },
  { el: "#mt-marco", titulo: I18N.t("montaje.tutorial_efectos_titulo"), texto: I18N.t("montaje.tutorial_efectos") },
  { el: "#mt-ia", titulo: I18N.t("montaje.tutorial_ia_titulo"), texto: I18N.t("montaje.tutorial_ia") },
  { el: "#mt-exportaciones", titulo: I18N.t("montaje.tutorial_exportar_titulo"), texto: I18N.t("montaje.tutorial_exportar") },
];
TUTORIALES["cine/montaje"] = TUTORIALES.montaje;

TUTORIALES.grabador = [
  { el: "#gr-grabar", titulo: I18N.t("grabador.tutorial_grabar_titulo"), texto: I18N.t("grabador.tutorial_grabar") },
  { el: "#gr-detalle", titulo: I18N.t("grabador.tutorial_composicion_titulo"), texto: I18N.t("grabador.tutorial_composicion") },
  { el: "#gr-detalle", titulo: I18N.t("grabador.tutorial_avatar_titulo"), texto: I18N.t("grabador.tutorial_avatar") },
  { el: "#gr-detalle", titulo: I18N.t("grabador.tutorial_montar_titulo"), texto: I18N.t("grabador.tutorial_montar") },
];

TUTORIALES.explainer = [
  { el: "#ex-tema", titulo: I18N.t("explainer.tutorial_tema_titulo"), texto: I18N.t("explainer.tutorial_tema") },
  { el: "#ex-guion", titulo: I18N.t("explainer.tutorial_guion_titulo"), texto: I18N.t("explainer.tutorial_guion") },
  { el: "#ex-escenas", titulo: I18N.t("explainer.tutorial_escenas_titulo"), texto: I18N.t("explainer.tutorial_escenas") },
  { el: "#ex-ajustes", titulo: I18N.t("explainer.tutorial_ajustes_titulo"), texto: I18N.t("explainer.tutorial_ajustes") },
  { el: "#ex-acciones", titulo: I18N.t("explainer.tutorial_generar_titulo"), texto: I18N.t("explainer.tutorial_generar") },
  { el: "#ex-montar", titulo: I18N.t("explainer.tutorial_montar_titulo"), texto: I18N.t("explainer.tutorial_montar") },
];

TUTORIALES.publicar = [
  { el: "#redes-cuenta", titulo: I18N.t("publicar.tutorial_cuenta_titulo"), texto: I18N.t("publicar.tutorial_cuenta") },
  { el: "#redes-nueva", titulo: I18N.t("publicar.tutorial_nueva_titulo"), texto: I18N.t("publicar.tutorial_nueva") },
  { el: "#redes-cola", titulo: I18N.t("publicar.tutorial_cola_titulo"), texto: I18N.t("publicar.tutorial_cola") },
];

TUTORIALES.galeria = [
  { el: "#gal-q", titulo: I18N.t("galeria.tutorial_buscar_titulo"), texto: I18N.t("galeria.tutorial_buscar") },
  { el: "#gal-proyecto", titulo: I18N.t("galeria.tutorial_filtros_titulo"), texto: I18N.t("galeria.tutorial_filtros") },
  { el: "#gal-cuerpo", titulo: I18N.t("galeria.tutorial_tarjetas_titulo"), texto: I18N.t("galeria.tutorial_tarjetas") },
];

TUTORIALES.personajes = TUTORIAL_BIBLIOTECA;
TUTORIALES.ubicaciones = TUTORIAL_BIBLIOTECA;
TUTORIALES.props = TUTORIAL_BIBLIOTECA;

(function () {
  "use strict";
  const CLAVE = (vista) => `filmmaking.tutorial.${vista}`;
  // QA (qa/qa_comun.login): "no" desactiva la apertura automatica.
  const CLAVE_AUTO = "filmmaking.tutoriales.auto";
  let actual = null;  // { vista, pasos, i, nodos }

  function almacen() {
    try {
      const k = "filmmaking.tutorial.prueba";
      localStorage.setItem(k, "1");
      localStorage.removeItem(k);
      return localStorage;
    } catch (e) {
      return null;
    }
  }
  function visto(vista) {
    try { return localStorage.getItem(CLAVE(vista)) === "visto"; } catch (e) { return true; }
  }
  function marcarVisto(vista) {
    try { localStorage.setItem(CLAVE(vista), "visto"); } catch (e) { /* sin almacenamiento */ }
  }
  function reiniciarTodos() {
    try {
      Object.keys(TUTORIALES).forEach((v) => localStorage.removeItem(CLAVE(v)));
      return true;
    } catch (e) {
      return false;
    }
  }

  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  }

  function visible(n) {
    if (!n || !n.isConnected) return false;
    const r = n.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(n).visibility !== "hidden";
  }

  // El elemento de un paso: el primero visible; los <select> ocultos por el
  // selector propio se resaltan por su envoltorio visible (el hermano).
  function objetivo(selector) {
    let candidatos = [];
    try { candidatos = [...document.querySelectorAll(selector)]; } catch (e) { return null; }
    for (const n of candidatos) {
      // Los <select> que pinta el selector propio (selector.js / elementos.js)
      // siguen en el DOM con tamano pero no se ven: se resalta su envoltorio.
      const sustituido = n.classList.contains("sel-nativo") || n.classList.contains("sel-elem-select-oculto");
      if (!sustituido && visible(n)) return n;
      const hermano = n.nextElementSibling;
      if (hermano && (hermano.classList.contains("sel") || hermano.classList.contains("sel-elem")) && visible(hermano)) return hermano;
    }
    return null;
  }

  function cerrar() {
    if (!actual) return;
    Object.values(actual.nodos).forEach((n) => n.remove());
    window.removeEventListener("resize", reposicionar);
    window.removeEventListener("scroll", reposicionar, true);
    actual = null;
  }

  // Cierra el recorrido: terminado/"Saltar" lo dan por visto; la X solo si
  // se marco "No volver a mostrar".
  function terminar(comoVisto) {
    if (!actual) return;
    const vista = actual.vista;
    if (comoVisto || actual.nodos.casilla.querySelector("input").checked) marcarVisto(vista);
    cerrar();
    // Otras guías que esperaban su turno (p. ej. la del editor de Montaje) pueden abrirse ahora.
    document.dispatchEvent(new CustomEvent("fui-tutorial-cerrado", { detail: { vista } }));
  }

  function reposicionar() {
    if (!actual) return;
    const paso = actual.pasos[actual.i];
    const n = objetivo(paso.el);
    const { foco, caja, flecha } = actual.nodos;
    if (!n) return;
    const r = n.getBoundingClientRect();
    const m = 6;
    Object.assign(foco.style, { left: `${r.left - m}px`, top: `${r.top - m}px`, width: `${r.width + 2 * m}px`, height: `${r.height + 2 * m}px` });
    const ancho = Math.min(360, window.innerWidth - 32);
    caja.style.width = `${ancho}px`;
    const alto = caja.offsetHeight;
    const abajo = r.bottom + 14 + alto < window.innerHeight || r.top - 14 - alto < 0;
    const deseado = abajo ? r.bottom + 14 : r.top - 14 - alto;
    // Siempre dentro de la ventana (un elemento mas alto que ella, como una
    // galeria, dejaria la caja fuera); la flecha solo si queda pegada.
    const top = Math.min(Math.max(8, deseado), window.innerHeight - alto - 8);
    const left = Math.max(16, Math.min(r.left + r.width / 2 - ancho / 2, window.innerWidth - ancho - 16));
    Object.assign(caja.style, { left: `${left}px`, top: `${top}px` });
    flecha.className = `tut-flecha ${abajo ? "tut-flecha-arriba" : "tut-flecha-abajo"}${top === deseado ? "" : " hidden"}`;
    flecha.style.left = `${Math.max(14, Math.min(r.left + r.width / 2 - left, ancho - 14))}px`;
  }

  // Paso `i` en direccion `dir` (+1/-1), saltando los que no estan.
  async function irA(i, dir = 1) {
    if (!actual) return;
    while (i >= 0 && i < actual.pasos.length) {
      const paso = actual.pasos[i];
      let n = objetivo(paso.el);
      if (!n && paso.abrir) {
        document.querySelector(paso.abrir)?.click();
        await new Promise((ok) => setTimeout(ok, 350));
        if (!actual) return;
        n = objetivo(paso.el);
      }
      if (n) {
        actual.i = i;
        pintar(n);
        return;
      }
      i += dir;
    }
    if (dir > 0) terminar(true);  // no quedan pasos: terminado
  }

  function pasosVisiblesHasta(i) {
    // "Paso X de N" contando solo los que se pueden mostrar ahora.
    const disponibles = actual.pasos.map((p) => !!objetivo(p.el) || !!p.abrir);
    return { x: disponibles.slice(0, i + 1).filter(Boolean).length, n: disponibles.filter(Boolean).length };
  }

  function pintar(n) {
    const paso = actual.pasos[actual.i];
    // Los altos (galerias) se ven desde su principio; el resto, centrados.
    n.scrollIntoView({ block: n.getBoundingClientRect().height > window.innerHeight * 0.6 ? "start" : "center", behavior: "instant" });
    const { caja } = actual.nodos;
    caja.querySelector(".tut-titulo").textContent = paso.titulo;
    caja.querySelector(".tut-texto").textContent = paso.texto;
    const { x, n: total } = pasosVisiblesHasta(actual.i);
    caja.querySelector(".tut-contador").textContent = I18N.t("tutoriales.pintar.paso_de", { x: x, total: total });
    const hayAntes = actual.pasos.slice(0, actual.i).some((p) => objetivo(p.el));
    caja.querySelector(".tut-anterior").disabled = !hayAntes;
    const ultimo = !actual.pasos.slice(actual.i + 1).some((p) => objetivo(p.el) || p.abrir);
    caja.querySelector(".tut-siguiente").textContent = ultimo ? I18N.t("tutoriales.pintar.terminar") : I18N.t("tutoriales.pintar.siguiente");
    reposicionar();
    caja.querySelector(".tut-siguiente").focus();
  }

  function iniciar(vista) {
    const pasos = TUTORIALES[vista];
    if (!pasos || !pasos.length) return false;
    cerrar();
    document.dispatchEvent(new Event("fui-cerrar-guias"));  // solo una guía a la vez
    const foco = el("div", "tut-foco");
    const caja = el("div", "tut-caja");
    caja.setAttribute("role", "dialog");
    caja.setAttribute("aria-label", I18N.t("tutoriales.iniciar.tutorial_de_la_seccion"));
    const flecha = el("div", "tut-flecha");
    const x = el("button", "tut-cerrar", "×");
    x.type = "button";
    x.title = I18N.t("tutoriales.iniciar.cerrar");
    x.setAttribute("aria-label", I18N.t("tutoriales.iniciar.cerrar_el_tutorial"));
    x.addEventListener("click", () => terminar(false));
    const casilla = el("label", "tut-casilla");
    const check = el("input");
    check.type = "checkbox";
    casilla.append(check, document.createTextNode((" " + I18N.t("tutoriales.iniciar.no_volver_a_mostrar") + "")));
    const anterior = el("button", "mini-btn tut-anterior", I18N.t("tutoriales.anterior.anterior"));
    const saltar = el("button", "mini-btn tut-saltar", I18N.t("tutoriales.saltar.saltar"));
    const siguiente = el("button", "mini-btn btn-primary tut-siguiente", I18N.t("tutoriales.siguiente.siguiente"));
    [anterior, saltar, siguiente].forEach((b) => { b.type = "button"; });
    anterior.addEventListener("click", () => irA(actual.i - 1, -1));
    saltar.addEventListener("click", () => terminar(true));
    siguiente.addEventListener("click", () => irA(actual.i + 1, 1));
    const pie = el("div", "tut-pie");
    pie.append(el("span", "tut-contador"), anterior, saltar, siguiente);
    caja.append(flecha, x, el("p", "tut-titulo"), el("p", "tut-texto"), pie, casilla);
    document.body.append(foco, caja);
    actual = { vista, pasos, i: 0, nodos: { foco, caja, flecha, casilla } };
    window.addEventListener("resize", reposicionar);
    window.addEventListener("scroll", reposicionar, true);
    irA(0, 1);
    return true;
  }

  document.addEventListener("keydown", (e) => {
    if (!actual) return;
    if (e.key === "Escape") { e.stopPropagation(); terminar(false); }
    else if (e.key === "ArrowRight") irA(actual.i + 1, 1);
    else if (e.key === "ArrowLeft") irA(actual.i - 1, -1);
  }, true);

  // Boton "?" en la cabecera de cada seccion, y apertura automatica la
  // primera vez (cuando la cabecera de una seccion aparece en pantalla).
  let temporizador = null;
  function alPintarCabecera(cabecera) {
    const vista = document.querySelector(".nav-btn.active")?.dataset.vista;
    if (!vista || !TUTORIALES[vista] || cabecera.querySelector(".tut-ayuda")) return;
    const b = el("button", "tut-ayuda", "?");
    b.type = "button";
    b.title = I18N.t("tutoriales.alPintarCabecera.ver_el_tutorial_de_esta");
    b.setAttribute("aria-label", I18N.t("tutoriales.alPintarCabecera.ver_el_tutorial_de_esta"));
    b.addEventListener("click", () => iniciar(vista));
    cabecera.append(b);
    let auto = true;
    try { auto = localStorage.getItem(CLAVE_AUTO) !== "no"; } catch (e) { auto = false; }
    if (!auto || !almacen() || visto(vista)) return;
    clearTimeout(temporizador);
    // Espera a que la seccion termine de cargar (selectores, galerias...).
    temporizador = setTimeout(() => {
      const sigue = document.querySelector(".nav-btn.active")?.dataset.vista === vista && cabecera.isConnected;
      if (sigue && !actual && !document.querySelector(".dlg, .sel-elem-panel")) iniciar(vista);
    }, 1200);
  }

  new MutationObserver((cambios) => {
    for (const c of cambios) {
      for (const n of c.addedNodes) {
        if (n.nodeType !== 1) continue;
        const cab = n.matches(".view-header") ? n : n.querySelector?.(".view-header");
        if (cab) alPintarCabecera(cab);
      }
    }
    // Si se cambia de seccion con un recorrido abierto, se cierra.
    if (actual && document.querySelector(".nav-btn.active")?.dataset.vista !== seccion(actual.vista)) cerrar();
  }).observe(document.getElementById("main") || document.body, { childList: true, subtree: true });

  // "cine/json" pertenece a la seccion "cine".
  function seccion(vista) {
    return String(vista).split("/")[0];
  }

  // Sub-recorrido: se abre solo la primera vez que aparece su parte (si no
  // hay otro abierto ni un dialogo, y la apertura automatica esta activa).
  function abrirSiNuevo(vista, retraso = 700) {
    if (!TUTORIALES[vista]) return;
    let auto = true;
    try { auto = localStorage.getItem(CLAVE_AUTO) !== "no"; } catch (e) { auto = false; }
    if (!auto || !almacen() || visto(vista)) return;
    setTimeout(() => {
      const sigue = document.querySelector(".nav-btn.active")?.dataset.vista === seccion(vista);
      if (sigue && !actual && !visto(vista) && !document.querySelector(".dlg, .sel-elem-panel, .mt-guia")) iniciar(vista);
    }, retraso);
  }

  window.Tutoriales = { iniciar, cerrar, reiniciarTodos, visto, abrirSiNuevo, activo: () => actual?.vista || null };
})();
