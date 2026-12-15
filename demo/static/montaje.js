/*
 * Montaje 2.0: sección propia con el editor de vídeo integrado (OpenReel Video, MIT; static/editor/).
 *
 * - Montaje.montar(contenedor, proyecto, id?): pinta la lista de montajes, el editor (iframe del mismo
 *   origen), el Editor con IA y las exportaciones. Lo usan la sección «Montaje» y la pestaña de Cine.
 * - Montaje.enviar(url, proyecto) / enviarVarios(urls, proyecto): «Enviar a montaje» desde cualquier resultado.
 * - Montaje.botonHtml(url) / botonFlotante(url): el botón «Enviar a montaje».
 *
 * El editor se comunica con la app por postMessage (listo, guardado, aviso, exportando, exportado,
 * error_exportar, aplicado) y por /api/editor/*. Los originales nunca se tocan: el montaje guarda
 * referencias y el editor sube solo el vídeo exportado, que pasa por core/video_compat.
 * Formato en docs/FORMATO_MONTAJE.md.
 */
const Montaje = (() => {
  "use strict";

  const RE_VIDEO = /^\/media\/salidas\/[^?#]*\.(mp4|mov|webm|m4v)([?#]|$)/i;
  const ICONO_ENVIAR = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M8 5v4M16 5v4"/></svg>`;
  const SIN_PROYECTO = "_sueltos";

  let raiz = null;
  let proyecto = SIN_PROYECTO;
  let lista = [];
  let actual = null; // { id, nombre, exportaciones }
  let pendiente = null; // { id, proyecto }
  let tokenMontar = 0;
  let opcionesIA = null;
  let exportando = false;
  let plan = null;

  // ── Utilidades ──────────────────────────────────────────────
  const $ = (sel) => raiz?.querySelector(sel);
  const esc = (s) => escapeHtml(String(s ?? ""));
  const claveProyecto = () => (proyecto && proyecto !== SIN_PROYECTO ? proyecto : "");
  const qs = () => `proyecto=${encodeURIComponent(claveProyecto())}`;
  const json = (metodo, cuerpo) => ({ method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });

  function fmtTiempo(s) {
    s = Math.max(0, s || 0);
    const m = Math.floor(s / 60);
    return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
  }

  async function api(url, opciones = {}) {
    const r = await fetch(url, opciones);
    let datos = null;
    try { datos = await r.json(); } catch (e) { datos = null; }
    if (!r.ok) {
      const d = datos?.detail;
      throw new Error(typeof d === "string" ? d : (Array.isArray(d) ? d.map((x) => x.msg).join("; ") : `${r.status}`));
    }
    return datos;
  }

  function estado(texto, error = false) {
    const e = $("#mt-estado");
    if (!e) return;
    e.textContent = texto || "";
    e.classList.toggle("json-error", !!error);
  }

  // 1.28.22: los avisos y errores del Editor con IA salen junto a su botón (no arriba, fuera de la vista).
  function estadoIA(texto, error = false, trabajando = false) {
    const e = $("#mt-ia-estado");
    if (!e) return estado(texto, error);
    e.textContent = texto || "";
    e.classList.toggle("estado-error", !!error);
    e.classList.toggle("mt-ia-trabajando", !!trabajando);
    if (texto) e.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // Con el motor por fal el botón dice «Editar con IA»; con Anthropic directo, «Pedir a Claude» (punto 3).
  const textoBotonIA = () => I18N.t(opcionesIA?.motor === "anthropic" ? "montaje.ia_enviar" : "montaje.ia_enviar_fal");

  const marco = () => $("#mt-editor");
  const aEditor = (mensaje) => marco()?.contentWindow?.postMessage(mensaje, "*");

  // ── Lista y apertura ─────────────────────────────────────────
  async function cargarLista() {
    lista = await api(`/api/editor/montajes?${qs()}`);
    const sel = $("#mt-lista");
    if (!sel) return;
    sel.innerHTML = lista.map((m) => `<option value="${esc(m.id)}">${esc(m.nombre)}${m.version === 1 ? ` · ${I18N.t("montaje.antiguo")}` : ""}</option>`).join("");
  }

  async function abrir(id) {
    let m = lista.find((x) => x.id === id);
    if (!m) return;
    if (m.version === 1) {
      estado(I18N.t("montaje.migrando"));
      m = await api(`/api/editor/montajes/${encodeURIComponent(id)}/migrar?${qs()}`, { method: "POST" });
      await cargarLista();
      id = m.id;
    }
    actual = { id, nombre: m.nombre, exportaciones: [] };
    $('#mt-lista option[value=""]')?.remove();
    $("#mt-lista").value = id;
    etiquetaSelector();
    $("#mt-nombre").value = m.nombre;
    const ruta = window.DEMO ? `${window.DEMO.base || ""}static/editor/index.html` : "/static/editor/index.html";
    const url = `${ruta}?id=${encodeURIComponent(id)}&proyecto=${encodeURIComponent(claveProyecto())}&idioma=${I18N.idioma === "en" ? "en" : "es"}#/editor`;
    $("#mt-marco").innerHTML = `<iframe id="mt-editor" title="${esc(I18N.t("montaje.editor"))}" src="${url}"
      allow="clipboard-read; clipboard-write; fullscreen; autoplay" loading="eager"></iframe>`;
    estado(I18N.t("montaje.cargando_editor"));
    // Móvil: el editor ocupa toda la pantalla (la barra lateral y la cabecera le quitaban casi la mitad del ancho).
    if (window.matchMedia?.("(max-width: 768px)").matches) alternarPantallaCompleta(true);
    await infoDestino();
    await pintarExportaciones();
    pintarIA();
  }

  async function cargarProyectos() {
    const sel = $("#mt-proyecto");
    if (!sel) return;
    try {
      const proyectos = await api("/api/proyectos");
      sel.insertAdjacentHTML("beforeend", proyectos.map((x) => `<option value="${esc(x.proyecto)}">${esc(x.proyecto)}</option>`).join(""));
    } catch (err) { /* sin lista: queda «Sin proyecto» */ }
    if (![...sel.options].some((o) => o.value === proyecto)) sel.insertAdjacentHTML("beforeend", `<option value="${esc(proyecto)}">${esc(proyecto)}</option>`);
    sel.value = proyecto;
  }

  // Sin montaje elegido: la lista de montajes del proyecto (abrir uno o crear otro), nunca uno al azar.
  function pintarListaMontajes() {
    const sel = $("#mt-lista");
    if (sel) {
      sel.insertAdjacentHTML("afterbegin", `<option value="" selected>${I18N.t("montaje.elige_montaje")}</option>`);
      sel.value = "";
    }
    $("#mt-marco").innerHTML = `<div class="mt-lista-vista">
      <h3>${I18N.t("montaje.lista_titulo", { proyecto: claveProyecto() || I18N.t("montaje.sin_proyecto_opcion") })}</h3>
      <p class="ayuda-campo">${lista.length ? I18N.t("montaje.lista_resumen", { n: lista.length }) : I18N.t("montaje.lista_vacia")}</p>
      <p>${lista.length ? `<button type="button" class="mini-btn btn-primario" data-mt="selector">${I18N.t("montaje.elige_montaje_boton")}</button> ` : ""}
        <button type="button" class="mini-btn ${lista.length ? "" : "btn-primario"}" data-mt="nuevo">${I18N.t("montaje.nuevo")}</button></p></div>`;
    etiquetaSelector();
    estado("");
  }


  // Selector de montaje (1.33.5): un modal con el fondo desenfocado en vez del desplegable nativo (que se solapaba con el resto de la pantalla).
  // Buscador, orden por fecha, miniatura, proyecto de origen, nº de clips y duración, «Nuevo montaje» arriba y borrado en bloque de los montajes vacíos.
  function etiquetaSelector() {
    const b = $("#mt-selector-btn");
    if (b) b.textContent = actual ? actual.nombre : I18N.t("montaje.elige_montaje");
  }

  function abrirSelectorMontajes() {
    document.getElementById("mt-selector-modal")?.remove();
    const velo = document.createElement("div");
    velo.id = "mt-selector-modal";
    velo.className = "modal-reparto-velo";
    velo.innerHTML = `<div class="modal-reparto mt-selector" role="dialog" aria-modal="true" aria-labelledby="mts-titulo" tabindex="-1">
      <div class="mts-cab"><h3 id="mts-titulo">${esc(I18N.t("montaje.selector_titulo", { proyecto: claveProyecto() || I18N.t("montaje.sin_proyecto_opcion") }))}</h3>
        <button type="button" class="mini-btn" data-c aria-label="${esc(I18N.t("montaje.cerrar"))}">✕</button></div>
      <div class="mts-barra">
        <button type="button" class="btn-primario" data-nuevo>+ ${esc(I18N.t("montaje.nuevo_montaje"))}</button>
        <input type="search" class="mts-buscar" placeholder="${esc(I18N.t("montaje.buscar_montaje"))}" aria-label="${esc(I18N.t("montaje.buscar_montaje"))}">
        <button type="button" class="mini-btn btn-peligro" data-vacios></button>
      </div>
      <div class="mts-lista" role="list"></div></div>`;
    document.body.appendChild(velo);
    const fondo = document.getElementById("main");
    fondo?.setAttribute("inert", "");                    // nada del fondo recibe clics ni foco mientras el modal está abierto
    const q = (s) => velo.querySelector(s);
    const cerrar = () => { fondo?.removeAttribute("inert"); velo.remove(); };
    const vacios = () => lista.filter((m) => !(m.clips > 0));
    const fecha = (m) => String(m.actualizado || "").replace("T", " ").slice(0, 16);
    const pintar = () => {
      const texto = q(".mts-buscar").value.trim().toLowerCase();
      const filas = [...lista].sort((a, b) => String(b.actualizado || "").localeCompare(String(a.actualizado || "")))
        .filter((m) => !texto || `${m.nombre} ${m.proyecto || ""}`.toLowerCase().includes(texto));
      q(".mts-lista").innerHTML = filas.length ? filas.map((m) => `
        <button type="button" class="mts-fila${actual && actual.id === m.id ? " mts-actual" : ""}" role="listitem" data-id="${esc(m.id)}">
          ${m.miniatura ? `<img class="mts-mini" src="${esc(m.miniatura)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'), {className: 'mts-mini mts-mini-vacia'}))">` : `<span class="mts-mini mts-mini-vacia"></span>`}
          <span class="mts-info"><strong>${esc(m.nombre)}</strong>
            <small>${esc(m.proyecto && m.proyecto !== "_sueltos" ? m.proyecto : I18N.t("montaje.sin_proyecto_opcion"))} · ${esc(I18N.t("montaje.lista_detalle", { clips: m.clips ?? 0, duracion: fmtTiempo(m.duracion || 0) }))} · ${esc(fecha(m))}</small></span>
        </button>`).join("") : `<p class="ayuda-campo">${esc(I18N.t(lista.length ? "montaje.sin_resultados" : "montaje.lista_vacia"))}</p>`;
      const nv = vacios().length;
      const b = q("[data-vacios]");
      b.textContent = I18N.t("montaje.borrar_vacios", { n: nv });
      b.disabled = !nv;
    };
    q("[data-c]").addEventListener("click", cerrar);
    velo.addEventListener("click", (e) => { if (e.target === velo) cerrar(); });
    velo.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrar(); });
    q(".mts-buscar").addEventListener("input", pintar);
    q("[data-nuevo]").addEventListener("click", async () => { cerrar(); try { await nuevo(); } catch (e) { estado(e.message, true); } });
    q(".mts-lista").addEventListener("click", async (e) => {
      const f = e.target.closest("[data-id]");
      if (!f) return;
      cerrar();
      try { await abrir(f.dataset.id); } catch (err) { estado(err.message, true); }
    });
    q("[data-vacios]").addEventListener("click", async () => {
      const lv = vacios();
      if (!lv.length) return;
      fondo?.removeAttribute("inert");
      const ok = await confirmarAccion(I18N.t("montaje.confirmar_borrar_vacios", { n: lv.length, nombres: lv.slice(0, 8).map((m) => `· ${m.nombre}`).join("\n") + (lv.length > 8 ? "\n…" : "") }), { tipo: "destructivo" });
      fondo?.setAttribute("inert", "");
      if (!ok) return;
      for (const m of lv) {
        try { await api(`/api/editor/montajes/${encodeURIComponent(m.id)}?${qs()}`, { method: "DELETE" }); } catch (err) { estado(err.message, true); }
      }
      if (actual && lv.some((m) => m.id === actual.id)) actual = null;
      await cargarLista();
      if (!actual) pintarListaMontajes();
      etiquetaSelector();
      pintar();
    });
    pintar();
    q(".mts-buscar").focus();
  }

  async function nuevo(nombre) {
    const n = await api("/api/editor/montajes", json("POST", {
      proyecto: claveProyecto() || null, nombre: nombre || I18N.t("montaje.nombre_defecto", { n: lista.length + 1 }) }));
    await cargarLista();
    await abrir(n.id);
    return n;
  }

  async function duplicar() {
    if (!actual) return;
    const n = await api(`/api/editor/montajes/${encodeURIComponent(actual.id)}/duplicar?${qs()}`, { method: "POST" });
    await cargarLista();
    await abrir(n.id);
  }

  async function borrar() {
    if (!actual) return;
    if (!await confirmarAccion(I18N.t("montaje.confirmar_borrar", { nombre: actual.nombre }))) return;
    await api(`/api/editor/montajes/${encodeURIComponent(actual.id)}?${qs()}`, { method: "DELETE" });
    actual = null;
    await cargarLista();
    if (lista.length) await abrir(lista[0].id); else await nuevo();
  }

  async function renombrar() {
    if (!actual) return;
    const nombre = $("#mt-nombre").value.trim();
    if (!nombre || nombre === actual.nombre) return;
    await api(`/api/editor/montajes/${encodeURIComponent(actual.id)}/nombre?${qs()}&nombre=${encodeURIComponent(nombre)}`, { method: "PUT" });
    actual.nombre = nombre;
    await cargarLista();
    $("#mt-lista").value = actual.id;
    etiquetaSelector();
  }

  // ── Exportaciones ────────────────────────────────────────────
  async function pintarExportaciones() {
    const cont = $("#mt-exportaciones");
    if (!cont || !actual) return;
    let d;
    try {
      d = await api(`/api/editor/proyectos/${encodeURIComponent(actual.id)}?${qs()}`);
    } catch (err) {
      return;
    }
    actual.exportaciones = d.exportaciones || [];
    const progreso = exportando
      ? `<div class="mt-exportando"><progress max="1"></progress><span>${I18N.t("montaje.procesando_exportacion")}</span></div>` : "";
    const filas = [...actual.exportaciones].reverse().map((e) => `
      <div class="mt-export">
        <video class="mt-export-video lightbox-trigger" data-sin-compartir data-lightbox-url="${esc(e.url)}" data-lightbox-tipo="video" muted preload="metadata" src="${esc(e.url)}#t=0.1"></video>
        <div class="mt-export-datos"><strong>${I18N.t("montaje.version", { n: e.version })}</strong>
          <span>${fmtTiempo(e.duracion)} · ${esc((e.fecha || "").replace("T", " "))}</span>
          <span class="mt-export-acciones">${Compartir.botonHtml(e.url, { clase: "mt-compartir" })}
            <a class="mini-btn" href="${esc(e.url)}" download>${I18N.t("montaje.descargar")}</a>
            <button type="button" class="mini-btn" data-mt-cola="${esc(e.url)}">${esc(ColaDrive.etiqueta())}</button>
            <button type="button" class="mini-btn" data-mt-exp="reproducir" data-version="${e.version}">${I18N.t("montaje.reproducir")}</button>
            ${destinoInfo?.local ? `<button type="button" class="mini-btn" data-mt-exp="carpeta" data-version="${e.version}">${I18N.t("montaje.abrir_carpeta")}</button>` : ""}</span>
          ${(e.guardado_en || []).length ? `<span class="mt-ruta">${esc(I18N.t("montaje.export_guardada_en", { ruta: e.guardado_en.slice(-1)[0] }))}</span>` : ""}</div>
      </div>`).join("");
    cont.innerHTML = `<h3>${I18N.t("montaje.exportaciones")}</h3>${progreso}${filas || `<p class="ayuda-campo">${I18N.t("montaje.sin_exportaciones")}</p>`}`;
  }

  // ── Exportación lista: dónde se guardó, «Guardar como», «Abrir carpeta» y «Reproducir» ──
  let destinoInfo = null;

  async function infoDestino() {
    try { destinoInfo = await api("/api/editor/exportar-destino"); } catch (err) { destinoInfo = { local: false, selector_sistema: false }; }
    return destinoInfo;
  }

  const exportacionDe = (version) => (actual?.exportaciones || []).find((x) => x.version === version);
  const cuerpoExp = (version, extra = {}) => json("POST", { proyecto: claveProyecto() || null, version, ...extra });

  async function exportacionLista(m) {
    if (!actual) return;
    const info = await infoDestino();
    const version = m.version;
    const e0 = exportacionDe(version) || {};
    const est = { ruta: (e0.guardado_en || []).slice(-1)[0] || null, fija: e0.ruta || "" };
    document.querySelector(".mt-export-listo")?.remove();
    const velo = document.createElement("div");
    velo.className = "dlg-velo mt-export-listo";
    velo.innerHTML = `
      <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="mt-el-titulo">
        <div class="dlg-tag">${I18N.t("montaje.montaje")}</div>
        <h2 class="dlg-titulo" id="mt-el-titulo">${I18N.t("montaje.export_lista_titulo")}</h2>
        <button type="button" class="dlg-cerrar" data-el="cerrar" aria-label="${I18N.t("montaje.cerrar")}">&times;</button>
        <div class="dlg-cuerpo">
          <p>${I18N.t("montaje.export_lista_version", { version, duracion: fmtTiempo(m.duracion || e0.duracion || 0) })}</p>
          <p class="mt-ruta" id="mt-el-ruta"></p>
          <p class="estado-linea" id="mt-el-estado" role="status"></p>
        </div>
        <div class="dlg-acciones">
          <button type="button" class="dlg-btn dlg-btn-cancelar" data-el="cerrar">${I18N.t("montaje.cerrar")}</button>
          <button type="button" class="dlg-btn" data-el="guardar-como">${I18N.t("montaje.guardar_como")}</button>
          <button type="button" class="dlg-btn" data-el="descargar">${I18N.t("montaje.descargar_export")}</button>
          <button type="button" class="dlg-btn" data-el="carpeta" ${info.local ? "" : `disabled title="${esc(I18N.t("montaje.export_solo_equipo"))}"`}>${I18N.t("montaje.abrir_carpeta")}</button>
          <button type="button" class="dlg-btn dlg-btn-ok" data-el="reproducir">${I18N.t("montaje.reproducir")}</button>
        </div>
      </div>`;
    const q = (sel) => velo.querySelector(sel);
    const pintarRuta = () => {
      q("#mt-el-ruta").textContent = est.ruta ? I18N.t("montaje.export_guardada_en", { ruta: est.ruta })
        : (info.local ? I18N.t("montaje.export_carpeta_fija", { ruta: est.fija }) : I18N.t("montaje.export_en_servidor", { nombre: m.nombre || "" }));
    };
    const msg = (t, error = false) => { const x = q("#mt-el-estado"); x.textContent = t || ""; x.classList.toggle("json-error", error); };
    const cerrar = () => { document.removeEventListener("keydown", tecla, true); velo.remove(); };
    const tecla = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); cerrar(); } };
    document.addEventListener("keydown", tecla, true);
    pintarRuta();

    // UI-DESC: descarga real desde el servidor (attachment); es lo mismo que «Guardar como» fuera del equipo, y el respaldo si el
    // selector de archivos del navegador no está o falla.
    function descargar() {
      const a = document.createElement("a");
      a.href = `/api/editor/exportar/${encodeURIComponent(actual.id)}/descargar?version=${version}&proyecto=${encodeURIComponent(claveProyecto() || "")}`;
      a.download = e0.ruta ? e0.ruta.split(/[\\/]/).pop() : (m.nombre || "montaje.mp4");
      document.body.appendChild(a);
      a.click();
      a.remove();
      msg(I18N.t("montaje.export_descargada"));
    }

    async function guardarComo() {
      const b = q('[data-el="guardar-como"]');
      b.disabled = true;
      try {
        if (info.selector_sistema) {
          msg(I18N.t("montaje.export_elige_donde"));
          const r = await api(`/api/editor/exportar/${encodeURIComponent(actual.id)}/guardar-como`, cuerpoExp(version));
          if (r.estado === "guardado") {
            est.ruta = r.ruta;
            msg(I18N.t("montaje.export_guardada"));
            pintarExportaciones();
          } else {
            msg(r.estado === "cancelado" ? I18N.t("montaje.export_cancelado") : I18N.t("montaje.export_sin_selector"));
          }
        } else if (window.showSaveFilePicker) {
          // Fuera del propio equipo: selector del navegador (Chrome/Edge); recuerda la última carpeta con `id`.
          const nombre = e0.ruta ? e0.ruta.split(/[\\/]/).pop() : (m.nombre || "montaje.mp4");
          let h = null;
          try {
            h = await window.showSaveFilePicker({ id: "fui-exportar", suggestedName: nombre,
              types: [{ description: "MP4", accept: { "video/mp4": [".mp4"] } }] });
          } catch (err) {
            if (err?.name === "AbortError") throw err;
            descargar();   // el navegador no deja abrir el selector (iframe, túnel…): descarga normal
          }
          if (h) {
            msg(I18N.t("montaje.export_guardando"));
            const resp = await fetch(m.url);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const w = await h.createWritable();
            await resp.body.pipeTo(w);
            msg(I18N.t("montaje.export_guardada_nav", { nombre: h.name }));
          }
        } else {
          descargar();
        }
      } catch (err) {
        if (err?.name !== "AbortError") msg(err.message, true);
      } finally {
        b.disabled = false;
        pintarRuta();
      }
    }

    async function abrirEnEquipo(accion) {
      if (!info.local) {
        if (accion === "reproducir") window.open(m.url, "_blank", "noopener");
        return;
      }
      try {
        await api(`/api/editor/exportar/${encodeURIComponent(actual.id)}/abrir`, cuerpoExp(version, { accion, ruta: est.ruta || null }));
        msg("");
      } catch (err) { msg(err.message, true); }
    }

    velo.addEventListener("click", async (ev) => {
      const a = ev.target.closest("[data-el]")?.dataset.el;
      if (a === "cerrar") cerrar();
      else if (a === "guardar-como") await guardarComo();
      else if (a === "descargar") descargar();
      else if (a === "carpeta") await abrirEnEquipo("carpeta");
      else if (a === "reproducir") await abrirEnEquipo("reproducir");
    });
    document.body.appendChild(velo);
    q('[data-el="reproducir"]').focus();
    if (info.selector_sistema && !est.ruta) guardarComo();  // pregunta dónde guardar nada más terminar
  }

  // ── Editor con IA ────────────────────────────────────────────
  const nombresEstilo = () => ({
    vlog: I18N.t("montaje.estilo_vlog"), tutorial: I18N.t("montaje.estilo_tutorial"), trailer: I18N.t("montaje.estilo_trailer"),
    anuncio: I18N.t("montaje.estilo_anuncio"), reel: I18N.t("montaje.estilo_reel"), documental: I18N.t("montaje.estilo_documental"),
    videoclip: I18N.t("montaje.estilo_videoclip"), accion: I18N.t("montaje.estilo_accion"), redes: I18N.t("montaje.estilo_redes"),
  });

  async function cargarOpcionesIA() {
    try {
      opcionesIA = await api("/api/montajes/ia/opciones");
    } catch (err) {
      return;
    }
    const sel = (id, html) => { const e = $(id); if (e) e.innerHTML = html; };
    sel("#mt-ia-estilo", `<option value="">${I18N.t("montaje.ia_estilo_libre")}</option>`
      + opcionesIA.estilos.map((e) => `<option value="${e.id}">${esc(nombresEstilo()[e.id] || e.id)}</option>`).join(""));
    sel("#mt-ia-formato", `<option value="">${I18N.t("montaje.ia_formato_actual")}</option>`
      + opcionesIA.formatos.map((f) => `<option value="${f}">${f}</option>`).join(""));
    sel("#mt-ia-modelo", opcionesIA.modelos.map((m) =>
      `<option value="${m.id}" ${m.id === opcionesIA.modelo_defecto ? "selected" : ""}>${esc(m.nombre)}${m.pobre ? " · " + I18N.t("montaje.ia_modelo_economico") : ""} · $${m.entrada}/$${m.salida}</option>`).join(""));
    $("#mt-ia-estilo").addEventListener("change", (e) => {
      const est = opcionesIA.estilos.find((x) => x.id === e.target.value);
      if (est) $("#mt-ia-formato").value = est.formato;
    });
    $("#mt-ia-modelo").addEventListener("change", avisoModelo);
    avisoModelo();
    const b = $("#mt-ia-enviar");
    if (b && !b.disabled) b.textContent = textoBotonIA();
    const t = $("#mt-ia-titulo");
    if (t) t.textContent = I18N.t(opcionesIA.motor === "anthropic" ? "montaje.ia_titulo" : "montaje.ia_titulo_fal");
  }

  function avisoModelo() {
    const m = opcionesIA?.modelos.find((x) => x.id === $("#mt-ia-modelo")?.value);
    const a = $("#mt-ia-aviso-modelo");
    if (a) { a.hidden = !m?.pobre; a.textContent = m?.pobre ? I18N.t("montaje.ia_aviso_haiku") : ""; }
  }

  async function pintarIA() {
    const chat = $("#mt-ia-chat");
    if (!chat || !actual) return;
    try {
      plan = await api(`/api/editor/proyectos/${encodeURIComponent(actual.id)}/plan?${qs()}`);
    } catch (err) {
      plan = null;
    }
    const ia = plan?.ia || { mensajes: [], gasto: 0, limite: 1 };
    chat.innerHTML = (ia.mensajes || []).map((m) => `<div class="mt-ia-msg mt-ia-${m.rol}">
        <span>${esc(m.texto)}</span>${m.rol === "ia" && m.coste ? `<small>$${Number(m.coste).toFixed(3)}</small>` : ""}</div>`).join("")
      || `<p class="ayuda-campo">${I18N.t("montaje.ia_chat_vacio")}</p>`;
    chat.scrollTop = chat.scrollHeight;
    const lim = $("#mt-ia-limite");
    if (lim && document.activeElement !== lim) lim.value = Number(ia.limite ?? 1);
    $("#mt-ia-coste").textContent = I18N.t("montaje.ia_gastado", { gasto: Number(ia.gasto || 0).toFixed(3), limite: Number(ia.limite ?? 1).toFixed(2) });
  }

  function iaCuerpo(mensaje) {
    return {
      proyecto: claveProyecto() || null, mensaje,
      todo_proyecto: $("#mt-ia-clips").value !== "montaje", clips: [],
      estilo: $("#mt-ia-estilo").value || null, formato: $("#mt-ia-formato").value || null,
      duracion: Number($("#mt-ia-duracion").value) || null, modelo: $("#mt-ia-modelo").value || null,
      transcribir: $("#mt-ia-transcribir").checked,
    };
  }

  // El límite se guarda solo al cambiarlo (sin botón).
  async function iaLimite() {
    if (!actual) return;
    const campo = $("#mt-ia-limite");
    const v = Number(String(campo.value).replace(",", "."));
    if (!Number.isFinite(v) || v < 0) return;
    await api(`/api/montajes/${encodeURIComponent(actual.id)}/ia/limite?${qs()}&limite=${v}`, { method: "PUT" });
    estado(I18N.t("montaje.ia_limite_guardado", { limite: v.toFixed(2) }));
    await pintarIA();
  }

  function guardarEditorAhora() {
    return new Promise((ok) => {
      const fin = (e) => { if (e.data?.fui === "guardado") { window.removeEventListener("message", fin); ok(); } };
      window.addEventListener("message", fin);
      aEditor({ fui: "guardar" });
      setTimeout(() => { window.removeEventListener("message", fin); ok(); }, 4000);
    });
  }

  async function iaEnviar() {
    if (!actual) return estadoIA(I18N.t("montaje.ia_sin_montaje"), true);
    const mensaje = $("#mt-ia-mensaje").value.trim();
    if (!mensaje) return estadoIA(I18N.t("montaje.ia_escribe"), true);
    const boton = $("#mt-ia-enviar");
    boton.disabled = true;
    const id = encodeURIComponent(actual.id);
    try {
      estadoIA(I18N.t("montaje.ia_preparando"), false, true);
      await guardarEditorAhora();
      const cuerpo = iaCuerpo(mensaje);
      const est = await api(`/api/montajes/${id}/ia/estimar`, json("POST", cuerpo));
      $("#mt-ia-coste").textContent = I18N.t("montaje.ia_estimado", {
        coste: est.coste.toFixed(3), maximo: est.maximo.toFixed(3), modelo: est.modelo_nombre, clips: est.clips,
        gasto: est.gastado.toFixed(3), limite: est.limite.toFixed(2) });
      if (est.supera_limite) return estadoIA(I18N.t("montaje.ia_supera_limite", { limite: est.limite.toFixed(2) }), true);
      estadoIA("");
      const ok = await confirmarGasto(I18N.t("montaje.ia_confirmar", {
        coste: est.coste.toFixed(3), maximo: est.maximo.toFixed(3), modelo: est.modelo_nombre, clips: est.clips }), est.coste);
      if (!ok) return;
      boton.textContent = I18N.t("montaje.ia_boton_trabajando");
      estadoIA(I18N.t("montaje.ia_trabajando_motor", { clips: est.clips }), false, true);
      const lanzado = await api(`/api/montajes/${id}/ia/editar`, json("POST", cuerpo));
      const job = await esperarJob(lanzado.job_id, I18N.t("montaje.ia_etiqueta"));
      const res = job.resultado;
      await pintarIA();
      // El editor vuelve a colocar el resultado en el timeline (un paso de deshacer).
      aEditor({ fui: "aplicar", plan: plan });
      $("#mt-ia-mensaje").value = "";
      estadoIA(res.limite_alcanzado ? I18N.t("montaje.ia_limite_alcanzado")
        : I18N.t("montaje.ia_listo", { coste: Number(res.coste_total ?? res.coste).toFixed(3) }));
    } catch (err) {
      estadoIA(err.message, true);
    } finally {
      boton.disabled = false;
      boton.textContent = textoBotonIA();
    }
  }

  // ── Plantillas de montaje (1.30.0): estilo CapCut, coste 0, reescriben el plan ──────────────────────────────────────
  let plantillasLista = [];
  let plantillaElegida = null;
  let hayWhisper = false;

  async function cargarPlantillas() {
    const lista = $("#mt-plt-lista");
    if (!lista) return;
    try {
      const r = await api(`/api/montajes/plantillas?idioma=${I18N.idioma}`);
      plantillasLista = r.plantillas;
      hayWhisper = !!r.whisper;
    } catch (err) { plantillasLista = []; }
    lista.innerHTML = plantillasLista.map((p) => `<button type="button" role="listitem" class="mt-plt-tarjeta${p.id === plantillaElegida?.id ? " activa" : ""}"
        data-mt-plt="${esc(p.id)}" aria-pressed="${p.id === plantillaElegida?.id}">
        <strong>${esc(p.nombre)}</strong>${p.propia ? `<em class="mt-plt-propia">${I18N.t("montaje.plt_propia")}</em>` : ""}
        <span>${esc(p.descripcion)}</span>
        <small>${esc(p.formato)} · ${I18N.t(p.min_clips === 1 ? "montaje.plt_clip_min_uno" : "montaje.plt_clips_min", { n: p.min_clips })}</small></button>`).join("");
  }

  const TIPOS_MUSICA = ["epico", "alegre", "tenso", "romantico", "urbano", "navideno", "corporativo"];

  // 1.35.2: las pistas concretas, agrupadas por tipo de vídeo, para cambiar a mano la que elige la plantilla.
  async function pistasEnSelector() {
    const sel = $("#mt-plt-musica");
    if (!sel) return;
    try {
      const { pistas } = await api("/api/editor/musica");
      for (const t of TIPOS_MUSICA) {
        const de = pistas.filter((p) => (p.etiquetas || [])[0] === t);
        if (de.length) sel.insertAdjacentHTML("beforeend", `<optgroup label="${esc(I18N.t(`montaje.musica_tipo_${t}`))}">${de.map((p) =>
          `<option value="${esc(p.id)}">${esc(p.titulo)} · ${esc(p.autor)}</option>`).join("")}</optgroup>`);
      }
    } catch (err) { /* sin catálogo quedan «automática», los tipos y «sin música» */ }
  }

  function formularioPlantilla() {
    const caja = $("#mt-plt-form");
    const p = plantillaElegida;
    if (!caja || !p) { if (caja) caja.hidden = true; return; }
    const campo = (clave, etiqueta, valor = "") => p.parametros.includes(clave)
      ? `<label class="mt-campo"><span>${etiqueta}</span><input type="text" data-plt-param="${clave}" maxlength="120" value="${esc(valor)}"></label>` : "";
    const marcaRedes = p.id === "estilo_filmmakingui";
    caja.hidden = false;
    caja.innerHTML = `<h4>${esc(p.nombre)}</h4>
      ${marcaRedes ? `<p class="ayuda-campo">${I18N.t("montaje.marca_nota")}</p>` : ""}
      <div class="mt-ia-fila">
        ${campo("titulo", I18N.t("montaje.plt_campo_titulo"))}${campo("subtitulo", I18N.t("montaje.plt_campo_subtitulo"))}
        ${campo("destacado", I18N.t("montaje.marca_destacado"))}${campo("apoyo", I18N.t("montaje.marca_apoyo"))}
        ${campo("cta", I18N.t("montaje.plt_campo_cta"))}${campo("antes", I18N.t("montaje.plt_campo_antes"), I18N.t("montaje.plt_valor_antes"))}
        ${campo("despues", I18N.t("montaje.plt_campo_despues"), I18N.t("montaje.plt_valor_despues"))}
        ${marcaRedes ? "" : `<label class="mt-campo"><span>${I18N.t("montaje.plt_formato")}</span><select data-plt-param="formato">
          ${["16:9", "9:16", "1:1"].map((f) => `<option value="${f}"${f === p.formato ? " selected" : ""}>${f}</option>`).join("")}</select></label>
        <label class="mt-campo"><span>${I18N.t("montaje.plt_ritmo")}</span>
          <input type="range" min="0.5" max="2" step="0.1" value="1" data-plt-param="ritmo" aria-label="${I18N.t("montaje.plt_ritmo")}"></label>
        <label class="mt-campo mt-check"><input type="checkbox" data-plt-param="solo_estilo"><span>${I18N.t("montaje.plt_solo_estilo")}</span></label>`}
        ${marcaRedes ? `<label class="mt-campo"><span>${I18N.t("montaje.marca_musica")}</span><select data-plt-param="musica" id="mt-plt-musica">
          <option value="">${I18N.t("montaje.marca_musica_auto")}</option><option value="ninguna">${I18N.t("montaje.marca_musica_ninguna")}</option>
          <optgroup label="${esc(I18N.t("montaje.marca_musica_por_tipo"))}">${TIPOS_MUSICA.map((t) => `<option value="${t}">${I18N.t(`montaje.musica_tipo_${t}`)}</option>`).join("")}</optgroup></select></label>
        <label class="mt-campo"><span>${I18N.t("montaje.marca_posicion")}</span><select data-plt-param="posicion">
          <option value="auto">${I18N.t("montaje.marca_pos_auto")}</option><option value="">${I18N.t("montaje.marca_pos_fija")}</option>
          <option value="arriba">${I18N.t("montaje.marca_pos_arriba")}</option><option value="abajo">${I18N.t("montaje.marca_pos_abajo")}</option></select></label>
        <label class="mt-campo"><span>${I18N.t("montaje.marca_musica_volumen")}</span>
          <input type="range" min="0" max="100" step="5" value="30" data-plt-param="volumen_musica" data-defecto="30" aria-label="${I18N.t("montaje.marca_musica_volumen")}"></label>
        <label class="mt-campo mt-check"><input type="checkbox" data-plt-param="bajar_musica" data-apagado="1" checked><span>${I18N.t("montaje.marca_bajar_musica")}</span></label>
        <label class="mt-campo mt-check"><input type="checkbox" data-plt-param="subtitulos_voz"><span>${I18N.t("montaje.marca_subtitulos")}</span></label>
        <label class="mt-campo"><span>${I18N.t("montaje.marca_guion")}</span><textarea rows="2" maxlength="4000" data-plt-param="guion"></textarea></label>
        <label class="mt-campo mt-check"><input type="checkbox" data-plt-param="conservar_audio"><span>${I18N.t("montaje.marca_conservar_audio")}</span></label>
        <label class="mt-campo"><span>${I18N.t("montaje.marca_calidad")}</span><select data-plt-param="calidad">
          <option value="">${I18N.t("montaje.marca_calidad_no")}</option><option value="low_cost">${I18N.t("montaje.marca_calidad_low")}</option>
          <option value="alta">${I18N.t("montaje.marca_calidad_alta")}</option></select></label>
        <label class="mt-campo"><span>${I18N.t("montaje.marca_modelo")}</span><input type="text" data-plt-param="modelo" maxlength="40"></label>
        <label class="mt-campo"><span>${I18N.t("montaje.marca_coste")}</span><input type="text" data-plt-param="coste" maxlength="16" placeholder="0,79 $"></label>
        <label class="mt-campo mt-check"><input type="checkbox" data-plt-param="cartela_modelo"><span>${I18N.t("montaje.marca_cartela")}</span></label>
        <p class="nota-campo">${I18N.t(hayWhisper ? "montaje.marca_whisper_si" : "montaje.marca_whisper_no")}</p>` : ""}
      </div>
      <div class="mt-ia-fila">
        <button type="button" class="mini-btn" data-mt="plt-previsualizar">${I18N.t("montaje.plt_previsualizar")}</button>
        <button type="button" class="mini-btn btn-primary" data-mt="plt-aplicar">${I18N.t("montaje.plt_aplicar")}</button>
        ${marcaRedes ? `<button type="button" class="mini-btn" data-mt="marca-exportar">${I18N.t("montaje.marca_exportar")}</button>` : ""}
        <span class="mt-coste">${I18N.t("montaje.coste_cero")}</span>
        ${p.propia ? `<button type="button" class="mini-btn btn-peligro" data-mt="plt-borrar">${I18N.t("montaje.plt_borrar")}</button>` : ""}
      </div>
      <p class="estado-linea" id="mt-plt-estado" role="status" aria-live="polite"></p>
      <div class="mt-ia-fila mt-plt-guardar">
        <label class="mt-campo"><span>${I18N.t("montaje.plt_nombre_propia")}</span><input type="text" id="mt-plt-nombre" maxlength="60"></label>
        <button type="button" class="mini-btn" data-mt="plt-guardar">${I18N.t("montaje.plt_guardar_propia")}</button>
      </div>`;
    if (marcaRedes) pistasEnSelector();
  }

  function paramsPlantilla() {
    const o = {};
    for (const c of document.querySelectorAll("#mt-plt-form [data-plt-param]")) {
      const k = c.dataset.pltParam;
      if (c.type === "checkbox") { if (c.dataset.apagado) { if (!c.checked) o[k] = false; } else if (c.checked) o[k] = true; }
      else if (c.type === "range") { if (Number(c.value) !== Number(c.dataset.defecto || 1)) o[k] = Number(c.value); }
      else if (c.value.trim()) o[k] = c.value.trim();
    }
    return o;
  }

  const estadoPlt = (t, error = false) => { const e = $("#mt-plt-estado"); if (e) { e.textContent = t || ""; e.classList.toggle("json-error", !!error); } };

  async function conErrorPlt(fn) { try { await fn(); } catch (err) { estadoPlt(err.message, true); } }

  async function plantillaAccion(accion) {
    if (!actual) return estadoPlt(I18N.t("montaje.ia_sin_montaje"), true);
    if (!plantillaElegida) return estadoPlt(I18N.t("montaje.plt_elige"), true);
    const id = encodeURIComponent(actual.id);
    const cuerpo = { proyecto: claveProyecto() || null, plantilla: plantillaElegida.id, params: paramsPlantilla() };
    if (accion === "previsualizar") {
      const r = await api(`/api/montajes/${id}/plantilla`, json("POST", { ...cuerpo, solo_previsualizar: true }));
      estadoPlt(I18N.t("montaje.plt_resumen", { clips: r.clips.length, duracion: fmtTiempo(r.duracion), textos: r.textos.length, formato: `${r.ajustes.ancho}×${r.ajustes.alto}` }));
      return;
    }
    const boton = $('[data-mt="plt-aplicar"]');
    if (boton) boton.disabled = true;
    try {
      estadoPlt(I18N.t("montaje.plt_aplicando"));
      await guardarEditorAhora();
      const r = await api(`/api/montajes/${id}/plantilla`, json("POST", cuerpo));
      await pintarIA();
      aEditor({ fui: "aplicar", plan: plan });   // el editor recoloca el resultado (un paso de deshacer)
      estadoPlt(I18N.t("montaje.plt_aplicada", { duracion: fmtTiempo(r.duracion) }));
    } finally {
      if (boton) boton.disabled = false;
    }
  }

  // ── Marca (1.33.12): exportar con el estilo (lo dibuja la app, no el editor) y añadir el logo al editor ──
  async function marcaExportar() {
    if (!actual) return estadoPlt(I18N.t("montaje.ia_sin_montaje"), true);
    const boton = $('[data-mt="marca-exportar"]');
    if (boton) boton.disabled = true;
    try {
      estadoPlt(I18N.t("montaje.marca_exportando"));
      await guardarEditorAhora();
      const e = await exportarEnServidor((n) => estadoPlt(`${I18N.t("montaje.marca_exportando")} ${n} %`));
      estadoPlt(I18N.t("montaje.marca_exportado"));
      $("#mt-plt-estado")?.append(" ", enlaceDescarga(e.url));
    } catch (err) {
      estadoPlt(err.message, true);
    } finally {
      if (boton) boton.disabled = false;
    }
  }

  // ── Color y grano (1.34.4): etalonaje del montaje y de cada clip, con vista previa real. Lo dibuja la app al exportar (ffmpeg, coste 0) ──
  const PREAJUSTES_COLOR = ["", "calido", "frio", "noir", "cine"];
  const DESLIZADORES = [["temperatura", -100], ["contraste", -100], ["saturacion", -100], ["grano", 0]];

  async function exportarEnServidor(alProgreso, extra = {}) {
    const { exportacion } = await api(`/api/montajes/${encodeURIComponent(actual.id)}/exportar`, json("POST", { proyecto: claveProyecto() || null, ...extra }));
    let e;
    do {
      await new Promise((ok) => setTimeout(ok, 1500));
      e = await api(`/api/montajes/exportaciones/${encodeURIComponent(exportacion)}`);
      if (e.estado === "procesando") alProgreso(Math.round((e.progreso || 0) * 100));
    } while (e.estado === "procesando");
    if (e.estado !== "ok") throw new Error(e.error || I18N.t("montaje.marca_export_error"));
    return e;
  }

  // ── Música con IA (1.35.2): prompt + duración del montaje, coste visible antes, la pista queda en la biblioteca de audios y en el editor ──
  const dolares = (n) => { const t = Number(n).toFixed(3); return I18N.idioma === "en" ? t : t.replace(".", ","); };

  async function abrirMusicaIA() {
    if (!actual) return estado(I18N.t("montaje.ia_sin_montaje"), true);
    const id = encodeURIComponent(actual.id);
    await guardarEditorAhora();
    let doc = null;
    try { doc = await api(`/api/montajes/${id}?${qs()}`); } catch (err) { doc = null; }
    const opc = await api("/api/musica-ia/opciones");
    const duracionMontaje = Math.max(1, Math.round(doc?.duracion_total || 30));
    let ventana = null;
    const q = (s) => ventana.panel.querySelector(s);
    const decir = (t, error = false) => { const e = q("#mt-mia-estado"); e.textContent = t || ""; e.classList.toggle("json-error", !!error); };
    const motor = () => opc.modelos.find((m) => m.id === q("#mt-mia-modelo").value) || opc.modelos[0];
    const duracion = () => Math.max(motor().min, Math.min(motor().max, Number(q("#mt-mia-duracion").value) || duracionMontaje));
    const cuerpo = () => ({ prompt: q("#mt-mia-prompt").value, duracion: duracion(), modelo: motor().id, proyecto: claveProyecto() || null });
    let turno = 0;
    async function estimar() {
      const mio = ++turno;
      try {
        const est = await api("/api/musica-ia/estimar", json("POST", { ...cuerpo(), prompt: q("#mt-mia-prompt").value || "x" }));
        if (mio !== turno) return null;
        q("#mt-mia-coste").textContent = I18N.t("montaje.musica_ia_coste", { coste: dolares(est.coste), precio: est.precio, duracion: est.duracion });
        return est;
      } catch (err) { q("#mt-mia-coste").textContent = err.message; return null; }
    }
    ventana = Modal.crear({
      titulo: I18N.t("montaje.musica_ia_titulo"), id: "mt-musica-ia",
      html: `<div class="api-modal mt-musica-ia">
        <p class="nota-campo">${I18N.t("montaje.musica_ia_ayuda")}</p>
        <label class="mt-campo"><span>${I18N.t("montaje.musica_ia_motor")}</span><select id="mt-mia-modelo">${opc.modelos.map((m) =>
          `<option value="${esc(m.id)}" ${m.id === opc.defecto ? "selected" : ""}>${esc(m.nombre)} · ${esc(m.precio)}</option>`).join("")}</select></label>
        <label class="mt-campo"><span>${I18N.t("montaje.musica_ia_prompt")}</span><textarea id="mt-mia-prompt" rows="3" maxlength="600"
          placeholder="${esc(I18N.t("montaje.musica_ia_prompt_ej"))}"></textarea></label>
        <label class="mt-campo"><span>${I18N.t("montaje.musica_ia_duracion")}</span><input type="number" id="mt-mia-duracion" min="3" max="600" step="1" value="${duracionMontaje}"></label>
        <p class="nota-campo" id="mt-mia-coste" role="status"></p>
        <p class="estado-linea" id="mt-mia-estado" role="status" aria-live="polite"></p>
        <div class="modal-acciones"><button type="button" class="mini-btn" data-cancelar>${I18N.t("montaje.musica_ia_cerrar")}</button>
          <button type="button" class="btn-primary" id="mt-mia-generar">${I18N.t("montaje.musica_ia_generar")}</button></div></div>` });
    q("[data-cancelar]").addEventListener("click", () => ventana.cerrar("cancelar"));
    ["#mt-mia-modelo", "#mt-mia-duracion", "#mt-mia-prompt"].forEach((s) => q(s).addEventListener("input", estimar));
    if (duracionMontaje > motor().max) decir(I18N.t("montaje.musica_ia_recortada", { max: motor().max }));
    estimar();
    q("#mt-mia-generar").addEventListener("click", async (ev) => {
      if (!q("#mt-mia-prompt").value.trim()) return decir(I18N.t("montaje.musica_ia_sin_prompt"), true);
      const boton = ev.target;
      boton.disabled = true;
      try {
        const est = await estimar();
        if (!est) return;
        if (!await confirmarGasto(I18N.t("montaje.musica_ia_confirmar", { nombre: est.nombre, duracion: est.duracion, coste: dolares(est.coste) }), est.coste, "fal")) return;
        decir(I18N.t("montaje.musica_ia_trabajando"));
        const lanzado = await api("/api/musica-ia/generar", json("POST", cuerpo()));
        const job = await esperarJob(lanzado.job_id, I18N.t("montaje.musica_ia_etiqueta"));
        const audio = job.resultado.audio;
        aEditor({ fui: "importar", url: audio.url, nombre: `${(audio.nombre || "Música IA").slice(0, 60)}.m4a` });
        decir(I18N.t("montaje.musica_ia_listo", { coste: dolares(job.resultado.coste_total) }));
      } catch (err) { decir(err.message, true); }
      finally { boton.disabled = false; }
    });
  }

  // ── Exportar sin música (1.35.2): solo voz y efectos; la música se pone en Instagram con «Añadir audio» ──
  async function exportarSinMusica() {
    if (!actual) return estado(I18N.t("montaje.ia_sin_montaje"), true);
    try {
      estado(I18N.t("montaje.sin_musica_exportando"));
      await guardarEditorAhora();
      const e = await exportarEnServidor((n) => estado(`${I18N.t("montaje.sin_musica_exportando")} ${n} %`), { sin_musica: true });
      estado(I18N.t("montaje.sin_musica_listo", { version: e.version }));
      await pintarExportaciones();
    } catch (err) { estado(err.message, true); }
  }

  function enlaceDescarga(url) {
    const a = document.createElement("a");
    a.className = "mini-btn";
    a.href = url;
    a.download = "";
    a.textContent = I18N.t("montaje.descargar");
    return a;
  }

  async function abrirColor() {
    if (!actual) return estado(I18N.t("montaje.ia_sin_montaje"), true);
    const id = encodeURIComponent(actual.id);
    await guardarEditorAhora();
    let doc = null;
    try { doc = await api(`/api/montajes/${id}?${qs()}`); } catch (err) { doc = null; }
    if (!doc?.clips?.length) return estado(I18N.t("montaje.color_sin_clips"), true);
    const colores = { "": { ...(doc.etalonaje || {}) } };
    doc.clips.forEach((c) => { colores[c.id] = { ...(c.etalonaje || {}) }; });
    const tocados = new Set();
    const nombreClip = (c, i) => I18N.t("montaje.color_clip", { n: i + 1, nombre: c.nombre || "" });
    const opcionesClip = doc.clips.map((c, i) => `<option value="${esc(c.id)}">${esc(nombreClip(c, i))}</option>`).join("");
    let temporizador = null, turno = 0, urlPrevia = null;
    const ventana = Modal.crear({
      titulo: I18N.t("montaje.color_boton"), id: "mt-color",
      alCerrar: () => { clearTimeout(temporizador); if (urlPrevia) URL.revokeObjectURL(urlPrevia); },
      html: `<div class="mt-color">
        <figure class="mt-color-previa"><img id="mt-color-img" alt="${esc(I18N.t("montaje.color_previa_alt"))}"></figure>
        <div class="mt-color-controles">
          <label class="mt-campo"><span>${I18N.t("montaje.color_aplicar_a")}</span>
            <select id="mt-color-destino"><option value="">${I18N.t("montaje.color_todo")}</option>${opcionesClip}</select></label>
          <label class="mt-campo" id="mt-color-ver-caja"><span>${I18N.t("montaje.color_ver_en")}</span><select id="mt-color-ver">${opcionesClip}</select></label>
          <div class="mt-color-preajustes" role="group" aria-label="${I18N.t("montaje.color_preajuste")}">
            ${PREAJUSTES_COLOR.map((p) => `<button type="button" class="mini-btn" data-preajuste="${p}">${I18N.t(`montaje.color_${p || "ninguno"}`)}</button>`).join("")}</div>
          ${DESLIZADORES.map(([k, min]) => `<label class="mt-campo mt-color-fila"><span>${I18N.t(`montaje.color_${k}`)}</span>
            <input type="range" min="${min}" max="100" step="1" data-color="${k}" aria-label="${I18N.t(`montaje.color_${k}`)}"><output></output></label>`).join("")}
          <p class="ayuda-campo">${I18N.t("montaje.color_nota")}</p>
          <div class="mt-ia-fila">
            <button type="button" class="mini-btn" data-color-accion="quitar">${I18N.t("montaje.color_quitar")}</button>
            <button type="button" class="mini-btn" data-color-accion="guardar">${I18N.t("montaje.color_guardar")}</button>
            <button type="button" class="mini-btn btn-primary" data-color-accion="exportar">${I18N.t("montaje.color_exportar")}</button>
            <span class="mt-coste">${I18N.t("montaje.coste_cero")}</span>
          </div>
          <p class="estado-linea" id="mt-color-estado" role="status" aria-live="polite"></p>
        </div></div>`,
    });
    const panel = ventana.panel;
    const q = (s) => panel.querySelector(s);
    const destino = () => q("#mt-color-destino").value;
    const decir = (t, error = false) => { const x = q("#mt-color-estado"); if (x) { x.textContent = t || ""; x.classList.toggle("json-error", error); } };

    function pintar() {
      const c = colores[destino()];
      q("#mt-color-ver-caja").hidden = destino() !== "";
      panel.querySelectorAll("[data-preajuste]").forEach((b) => {
        const activo = (c.preajuste || "") === b.dataset.preajuste;
        b.classList.toggle("activo", activo);
        b.setAttribute("aria-pressed", activo ? "true" : "false");
      });
      panel.querySelectorAll("[data-color]").forEach((r) => { r.value = c[r.dataset.color] || 0; r.nextElementSibling.textContent = r.value; });
    }

    function previa() {
      clearTimeout(temporizador);
      temporizador = setTimeout(async () => {
        const mio = ++turno;
        const clip = destino() || q("#mt-color-ver").value;
        try {
          const r = await fetch(`/api/montajes/${id}/color/previa`, json("POST",
            { proyecto: claveProyecto() || null, clip, color_clip: colores[clip], color_montaje: colores[""] }));
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
          const blob = await r.blob();
          if (mio !== turno || !panel.isConnected) return;
          if (urlPrevia) URL.revokeObjectURL(urlPrevia);
          urlPrevia = URL.createObjectURL(blob);
          q("#mt-color-img").src = urlPrevia;
        } catch (err) { decir(err.message, true); }
      }, 250);
    }

    async function guardar() {
      const cuerpo = { proyecto: claveProyecto() || null, clips: {} };
      tocados.forEach((k) => { if (k) cuerpo.clips[k] = colores[k]; else cuerpo.montaje = colores[""]; });
      await api(`/api/montajes/${id}/color`, json("PUT", cuerpo));
      tocados.clear();
    }

    function cambiar(cambio) {
      Object.assign(colores[destino()], cambio);
      tocados.add(destino());
      decir("");
      pintar();
      previa();
    }

    panel.addEventListener("input", (ev) => { const k = ev.target.dataset?.color; if (k) cambiar({ [k]: Number(ev.target.value) }); });
    q("#mt-color-destino").addEventListener("change", () => { pintar(); previa(); });
    q("#mt-color-ver").addEventListener("change", previa);
    panel.addEventListener("click", async (ev) => {
      const p = ev.target.closest("[data-preajuste]");
      if (p) return cambiar({ preajuste: p.dataset.preajuste });
      const b = ev.target.closest("[data-color-accion]");
      if (!b) return;
      if (b.dataset.colorAccion === "quitar") return cambiar({ preajuste: "", temperatura: 0, contraste: 0, saturacion: 0, grano: 0 });
      b.disabled = true;
      try {
        await guardar();
        if (b.dataset.colorAccion === "guardar") return decir(I18N.t("montaje.color_guardado"));
        decir(I18N.t("montaje.color_exportando"));
        const e = await exportarEnServidor((n) => decir(`${I18N.t("montaje.color_exportando")} ${n} %`));
        decir(I18N.t("montaje.marca_exportado"));
        q("#mt-color-estado").append(" ", enlaceDescarga(e.url));
      } catch (err) {
        decir(err.message, true);
      } finally {
        b.disabled = false;
      }
    });
    pintar();
    previa();
  }

  function abrirEfectos() {
    if (!actual) return;
    EfectosSonido.abrir({ alAnadir: ({ url, nombre }) => aEditor({ fui: "importar", url, nombre: `${nombre}.ogg` }) });
  }

  async function marcaLogo() {
    if (!actual) return;
    const r = await api(`/api/montajes/${encodeURIComponent(actual.id)}/logo`, json("POST", { proyecto: claveProyecto() || null }));
    aEditor({ fui: "importar", url: r.url, nombre: `${r.nombre}.png` });
    avisoBreve(I18N.t("montaje.marca_logo_anadido"));
  }

  async function plantillaGuardarPropia() {
    const nombre = $("#mt-plt-nombre")?.value.trim();
    if (!nombre) return estadoPlt(I18N.t("montaje.plt_pon_nombre"), true);
    await guardarEditorAhora();
    const r = await api("/api/montajes/plantillas/propia", json("POST", { proyecto: claveProyecto() || null, montaje_id: actual.id, nombre }));
    plantillaElegida = r;
    await cargarPlantillas();
    formularioPlantilla();
    estadoPlt(I18N.t("montaje.plt_guardada", { nombre: r.nombre }));
  }

  async function plantillaBorrar() {
    if (!plantillaElegida?.propia || !window.confirm(I18N.t("montaje.plt_confirmar_borrar", { nombre: plantillaElegida.nombre }))) return;
    await api(`/api/montajes/plantillas/${encodeURIComponent(plantillaElegida.id)}`, { method: "DELETE" });
    plantillaElegida = null;
    await cargarPlantillas();
    formularioPlantilla();
    estado(I18N.t("montaje.plt_borrada"));
  }

  // ── Mensajes del editor ──────────────────────────────────────
  window.addEventListener("message", async (e) => {
    const m = e.data;
    if (!m || typeof m !== "object" || !m.fui || !raiz?.isConnected || e.source !== marco()?.contentWindow) return;
    if (m.fui === "listo") {
      estado("");
      let vista = false;
      try { vista = localStorage.getItem("fui.guia_editor") === "1"; } catch (err) { vista = true; }
      // Solo una guía a la vez: si la de la app (Montaje) aún no se ha visto o está abierta, la del editor espera a que termine.
      if (!vista && !window.DEMO) {
        setTimeout(() => {
          if (!window.Tutoriales?.activo?.() && window.Tutoriales?.visto?.("montaje") !== false) guiaEditor();
        }, 600);
      }
    }
    else if (m.fui === "guardado") {
      const g = $("#mt-guardado");
      if (g) g.textContent = I18N.t("montaje.guardado_auto");
    } else if (m.fui === "aviso") estado(String(m.texto || ""), true);
    else if (m.fui === "exportando") {
      exportando = true;
      estado(I18N.t("montaje.subiendo_exportacion"));
      pintarExportaciones();
    } else if (m.fui === "exportado") {
      exportando = false;
      estado(I18N.t("montaje.exportado", { version: m.version }));
      await pintarExportaciones();
      exportacionLista(m);
    } else if (m.fui === "error_exportar") {
      exportando = false;
      estado(String(m.texto || ""), true);
      pintarExportaciones();
    } else if (m.fui === "aplicado") {
      estado(I18N.t("montaje.ia_aplicado"));
    }
  });

  // ── Pantalla ─────────────────────────────────────────────────
  // opciones (sección Montaje, 1.28.22): selectorProyecto -> el selector de proyecto va en la misma barra que el de
  // montaje (Proyecto → Montaje) y alCambiarProyecto(p) cambia la ruta; lista -> sin montaje elegido no se abre ninguno
  // al azar: se enseña la lista de montajes del proyecto para abrir uno o crear otro.
  let opcionesMontar = {};

  async function montar(contenedor, proy, id, opciones = {}) {
    const token = ++tokenMontar;
    raiz = contenedor;
    proyecto = proy || SIN_PROYECTO;
    opcionesMontar = opciones || {};
    actual = null;
    exportando = false;
    raiz.innerHTML = `
      <div class="mt" id="mt">
        <div class="mt-barra">
          ${opcionesMontar.selectorProyecto ? `<label class="mt-campo"><span>${I18N.t("app.mostrarCine.proyecto")}</span>
            <select id="mt-proyecto"><option value="${SIN_PROYECTO}">${I18N.t("montaje.sin_proyecto_opcion")}</option></select></label>
            <span class="mt-flecha" aria-hidden="true">→</span>` : ""}
          <label class="mt-campo"><span>${I18N.t("montaje.montaje")}</span><select id="mt-lista" hidden></select>
            <button type="button" class="mini-btn mt-selector-btn" id="mt-selector-btn" data-mt="selector" aria-haspopup="dialog" title="${esc(I18N.t("montaje.elegir_ayuda"))}">${I18N.t("montaje.elige_montaje")}</button></label>
          <input type="text" id="mt-nombre" maxlength="80" aria-label="${I18N.t("montaje.nombre")}" placeholder="${I18N.t("montaje.nombre")}">
          <button type="button" class="mini-btn" data-mt="nuevo">${I18N.t("montaje.nuevo")}</button>
          <button type="button" class="mini-btn" data-mt="desde-galeria" title="${esc(I18N.t("montaje.desde_galeria_ayuda"))}">${I18N.t("montaje.desde_galeria")}</button>
          <span class="mt-espacio"></span>
          <button type="button" class="mini-btn" data-mt="abrir-ia">${I18N.t("montaje.ia_titulo")}</button>
          <button type="button" class="mini-btn" data-mt="color" title="${esc(I18N.t("montaje.color_ayuda"))}">${I18N.t("montaje.color_boton")}</button>
          <button type="button" class="mini-btn" data-mt="efectos" title="${esc(I18N.t("sfx.ayuda"))}">${I18N.t("sfx.boton")}</button>
          <button type="button" class="mini-btn" data-mt="musica-ia" title="${esc(I18N.t("montaje.musica_ia_ayuda_boton"))}">${I18N.t("montaje.musica_ia_boton")}</button>
          <button type="button" class="mini-btn" data-mt="sin-musica" title="${esc(I18N.t("montaje.sin_musica_ayuda"))}">${I18N.t("montaje.sin_musica_boton")}</button>
          <button type="button" class="mini-btn" data-mt="marca-logo" title="${esc(I18N.t("montaje.marca_logo_ayuda"))}">${I18N.t("montaje.marca_logo")}</button>
          <button type="button" class="mini-btn" data-mt="pantalla-completa" title="${I18N.t("montaje.pantalla_completa_ayuda")}">${I18N.t("montaje.pantalla_completa")}</button>
          <details class="mt-mas" id="mt-mas">
            <summary class="mini-btn">${I18N.t("montaje.mas")}</summary>
            <div class="mt-mas-menu">
              <button type="button" class="mini-btn" data-mt="duplicar-montaje">${I18N.t("montaje.duplicar_montaje")}</button>
              <button type="button" class="mini-btn btn-peligro" data-mt="borrar-montaje">${I18N.t("montaje.borrar_montaje")}</button>
              <button type="button" class="mini-btn" data-mt="avanzado" aria-pressed="false" title="${I18N.t("montaje.avanzado_ayuda")}">${I18N.t("montaje.avanzado")}</button>
              <button type="button" class="mini-btn" data-mt="guia-editor">${I18N.t("montaje.guia_editor")}</button>
            </div>
          </details>
          <span id="mt-guardado" class="mt-guardado"></span>
          <span class="mt-coste" title="${I18N.t("montaje.coste_ayuda")}">${I18N.t("montaje.coste_cero")}</span>
          <button type="button" class="tut-ayuda" data-mt="tutorial" title="${I18N.t("montaje.ver_tutorial")}" aria-label="${I18N.t("montaje.ver_tutorial")}">?</button>
        </div>
        <p class="estado-linea" id="mt-estado" role="status"></p>
        <div class="mt-marco" id="mt-marco" data-sin-compartir></div>
        <details class="mt-extra" id="mt-extra">
          <summary>${I18N.t("montaje.ia_y_exportaciones")}</summary>
        <section class="mt-plt" id="mt-plt" aria-labelledby="mt-plt-titulo">
          <h3 id="mt-plt-titulo">${I18N.t("montaje.plt_titulo")}</h3>
          <p class="ayuda-campo">${I18N.t("montaje.plt_ayuda")}</p>
          <div class="mt-plt-lista" id="mt-plt-lista" role="list"></div>
          <div class="mt-plt-form" id="mt-plt-form" hidden></div>
        </section>
        <section class="mt-ia" id="mt-ia" aria-labelledby="mt-ia-titulo">
          <h3 id="mt-ia-titulo">${I18N.t("montaje.ia_titulo")}</h3>
          <div class="mt-ia-fila">
            <label class="mt-campo"><span>${I18N.t("montaje.ia_estilo")}</span><select id="mt-ia-estilo"></select></label>
            <label class="mt-campo"><span>${I18N.t("montaje.ia_formato")}</span><select id="mt-ia-formato"></select></label>
            <label class="mt-campo"><span>${I18N.t("montaje.ia_duracion")}</span>
              <input type="number" id="mt-ia-duracion" min="5" max="600" step="any" placeholder="30"></label>
            <label class="mt-campo"><span>${I18N.t("montaje.ia_modelo")}</span><select id="mt-ia-modelo"></select></label>
          </div>
          <p class="ayuda-campo" id="mt-ia-aviso-modelo" hidden></p>
          <div class="mt-ia-fila">
            <label class="mt-campo"><span>${I18N.t("montaje.ia_clips")}</span><select id="mt-ia-clips">
              <option value="proyecto">${I18N.t("montaje.ia_clips_proyecto")}</option>
              <option value="montaje">${I18N.t("montaje.ia_clips_montaje")}</option></select></label>
            <label class="mt-campo mt-check"><input type="checkbox" id="mt-ia-transcribir">
              <span>${I18N.t("montaje.ia_transcribir")}</span></label>
          </div>
          <div class="mt-ia-chat" id="mt-ia-chat" aria-live="polite"></div>
          <label class="mt-campo"><span>${I18N.t("montaje.ia_instrucciones")}</span>
            <textarea id="mt-ia-mensaje" rows="3" maxlength="2000" placeholder="${I18N.t("montaje.ia_ejemplo")}"></textarea></label>
          <div class="mt-ia-fila">
            <button type="button" class="mini-btn btn-gasto" id="mt-ia-enviar" data-mt="ia-enviar">${I18N.t("montaje.ia_enviar_fal")}</button>
            <label class="mt-campo mt-ia-limite"><span>${I18N.t("montaje.ia_limite")}</span>
              <input type="number" id="mt-ia-limite" min="0" step="any" value="1" inputmode="decimal"></label>
          </div>
          <p class="estado-linea mt-ia-estado" id="mt-ia-estado" data-estado-propio role="status" aria-live="polite"></p>
          <p class="ayuda-campo" id="mt-ia-coste" role="status"></p>
        </section>
        <div class="mt-exportaciones" id="mt-exportaciones"></div>
        </details>
      </div>`;
    conectar();
    try {
      if (opcionesMontar.selectorProyecto) await cargarProyectos();
      await cargarLista();
      if (token !== tokenMontar) return;
      let elegido = id || (pendiente && (pendiente.proyecto || "") === claveProyecto() ? pendiente.id : null);
      pendiente = null;
      const existe = elegido && lista.some((m) => m.id === elegido || m.migrado_de === elegido);
      if (!existe && opcionesMontar.lista) {
        pintarListaMontajes();
      } else {
        if (!existe) elegido = lista[0]?.id;
        if (elegido) {
          const real = lista.find((m) => m.migrado_de === elegido)?.id || elegido;
          await abrir(real);
        } else {
          await nuevo();
        }
      }
      if (token !== tokenMontar) return;
      cargarOpcionesIA().then(pintarIA);
      cargarPlantillas();
      window.Tutoriales?.abrirSiNuevo?.("montaje");
    } catch (err) {
      estado(err.message, true);
    }
  }

  // ── Pantalla completa del editor (oculta barra lateral y cabecera de la app; Esc para salir) ──
  function alternarPantallaCompleta(forzar) {
    const caja = $("#mt");
    if (!caja) return;
    const activa = forzar ?? !caja.classList.contains("mt-pantalla-completa");
    caja.classList.toggle("mt-pantalla-completa", activa);
    document.documentElement.classList.toggle("mt-con-pantalla-completa", activa);
    const b = $('[data-mt="pantalla-completa"]');
    if (b) b.textContent = activa ? I18N.t("montaje.salir_pantalla_completa") : I18N.t("montaje.pantalla_completa");
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.documentElement.classList.contains("mt-con-pantalla-completa")
        && !document.querySelector(".mt-guia, .dlg-velo, .tut-caja")) {
      alternarPantallaCompleta(false);
    }
  });

  function alternarAvanzado(boton) {
    let on = false;
    try { on = localStorage.getItem("fui-avanzado") === "1"; } catch (e) { on = false; }
    on = !on;
    try { localStorage.setItem("fui-avanzado", on ? "1" : "0"); } catch (e) { /* sin almacenamiento */ }
    boton?.setAttribute("aria-pressed", on ? "true" : "false");
    aEditor({ fui: "avanzado", valor: on });
    estado(I18N.t(on ? "montaje.avanzado_on" : "montaje.avanzado_off"));
  }

  // ── Guía del editor por zonas ─────────────────────────────────
  function zonasEditor() {
    const m = marco();
    if (!m) return [];
    const r = m.getBoundingClientRect();
    let doc = null;
    try { doc = m.contentDocument; } catch (e) { doc = null; }
    const css = doc ? getComputedStyle(doc.documentElement) : null;
    const num = (v, d) => { const n = parseFloat(css?.getPropertyValue(v) || ""); return Number.isFinite(n) ? n : d; };
    const cab = doc?.querySelector("header")?.getBoundingClientRect().height || 60;
    const reglaEl = doc?.querySelector("[data-timeline-ruler]");
    const regla = reglaEl ? reglaEl.getBoundingClientRect() : null;
    const yTl = regla ? regla.top - 56 : r.height * 0.55;
    const ancho = r.width;
    const mediaW = Math.min(ancho * 0.3, num("--media-w", 460));
    const inspW = Math.min(ancho * 0.28, num("--inspector-w", 360));
    const caja = (x, y, w, h) => ({ x: r.left + x, y: r.top + y, w, h });
    return {
      medios: caja(0, cab, mediaW, Math.max(80, yTl - cab)),
      reproductor: caja(mediaW, cab, Math.max(80, ancho - mediaW - inspW), Math.max(80, yTl - cab)),
      propiedades: caja(ancho - inspW, cab, inspW, Math.max(80, yTl - cab)),
      linea: caja(0, yTl, ancho, Math.max(80, r.height - yTl)),
      exportar: caja(Math.max(0, ancho - 260), 0, 260, cab),
    };
  }

  function guiaEditor() {
    if (!marco()) return;
    const pasos = ["medios", "reproductor", "linea", "propiedades", "efectos", "texto", "exportar"];
    const zonaDe = { efectos: "medios", texto: "medios" };
    let i = 0;
    window.Tutoriales?.cerrar?.();  // solo una guía a la vez
    document.querySelector(".mt-guia")?.remove();
    const velo = document.createElement("div");
    velo.className = "mt-guia";
    velo.innerHTML = `<div class="mt-guia-marco"></div><div class="mt-guia-tarjeta" role="dialog" aria-modal="true">
      <button type="button" class="tut-cerrar mt-guia-x" data-g="x" title="${esc(I18N.t("montaje.guia_cerrar"))}" aria-label="${esc(I18N.t("montaje.guia_cerrar"))}">&times;</button>
      <strong class="mt-guia-titulo"></strong><p class="mt-guia-texto"></p>
      <div class="mt-guia-acciones"><span class="mt-guia-n"></span>
        <button type="button" class="mini-btn" data-g="saltar">${I18N.t("montaje.guia_saltar")}</button>
        <button type="button" class="mini-btn" data-g="ant">${I18N.t("montaje.guia_anterior")}</button>
        <button type="button" class="btn-primario" data-g="sig">${I18N.t("montaje.guia_siguiente")}</button></div></div>`;
    document.body.appendChild(velo);
    const quitar = () => { velo.remove(); document.removeEventListener("keydown", tecla, true); document.removeEventListener("fui-cerrar-guias", cederTurno); };
    const cerrar = () => { quitar(); try { localStorage.setItem("fui.guia_editor", "1"); } catch (e) { /* nada */ } };
    const cederTurno = () => quitar();  // se abrió otra guía: esta no se da por vista
    const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } };
    document.addEventListener("keydown", tecla, true);
    document.addEventListener("fui-cerrar-guias", cederTurno);
    const pintar = () => {
      const clave = pasos[i];
      const z = zonasEditor()[zonaDe[clave] || clave];
      const mc = velo.querySelector(".mt-guia-marco");
      if (z) { Object.assign(mc.style, { left: `${z.x}px`, top: `${z.y}px`, width: `${z.w}px`, height: `${z.h}px` }); }
      velo.querySelector(".mt-guia-titulo").textContent = I18N.t(`montaje.guia_${clave}_t`);
      velo.querySelector(".mt-guia-texto").textContent = I18N.t(`montaje.guia_${clave}_x`);
      velo.querySelector(".mt-guia-n").textContent = I18N.t("montaje.guia_paso", { n: i + 1, total: pasos.length });
      velo.querySelector('[data-g="ant"]').disabled = i === 0;
      velo.querySelector('[data-g="sig"]').textContent = i === pasos.length - 1 ? I18N.t("montaje.guia_terminar") : I18N.t("montaje.guia_siguiente");
      if (z) {
        const t = velo.querySelector(".mt-guia-tarjeta");
        const debajo = z.y + z.h + 12;
        t.style.top = `${debajo + 150 < window.innerHeight ? debajo : Math.max(8, z.y - 160)}px`;
        t.style.left = `${Math.min(Math.max(8, z.x + 8), window.innerWidth - 340)}px`;
      }
    };
    velo.addEventListener("click", (e) => {
      const b = e.target.closest("[data-g]");
      if (!b) return;
      if (b.dataset.g === "saltar" || b.dataset.g === "x") return cerrar();
      if (b.dataset.g === "ant") i = Math.max(0, i - 1);
      else if (i >= pasos.length - 1) return cerrar();
      else i += 1;
      pintar();
    });
    pintar();
  }

  // Cuando termina la guía de la app (X, Saltar o fin), le toca a la del editor si aún no se vio.
  document.addEventListener("fui-tutorial-cerrado", (e) => {
    if (e.detail?.vista !== "montaje" || !raiz?.isConnected || !marco() || window.DEMO) return;
    let vista = false;
    try { vista = localStorage.getItem("fui.guia_editor") === "1"; } catch (err) { vista = true; }
    if (!vista) setTimeout(() => { if (raiz?.isConnected && !window.Tutoriales?.activo?.()) guiaEditor(); }, 400);
  });

  function conectar() {
    raiz.addEventListener("click", async (e) => {
      const enCola = e.target.closest("[data-mt-cola]");
      if (enCola) { ColaDrive.abrir({ url: enCola.dataset.mtCola, titulo: (actual?.nombre || "").slice(0, 100), texto: "" }); return; }
      const x = e.target.closest("[data-mt-exp]");
      if (x) {
        const version = Number(x.dataset.version);
        const ex = exportacionDe(version);
        if (!destinoInfo?.local) { window.open(ex?.url, "_blank", "noopener"); return; }
        try {
          await api(`/api/editor/exportar/${encodeURIComponent(actual.id)}/abrir`,
            cuerpoExp(version, { accion: x.dataset.mtExp, ruta: (ex?.guardado_en || []).slice(-1)[0] || null }));
        } catch (err) { estado(err.message, true); }
        return;
      }
      const pl = e.target.closest("[data-mt-plt]");
      if (pl) {
        plantillaElegida = plantillasLista.find((x) => x.id === pl.dataset.mtPlt) || null;
        await cargarPlantillas();
        formularioPlantilla();
        return;
      }
      const t = e.target.closest("[data-mt-abrir]");
      if (t) {
        try { await abrir(t.dataset.mtAbrir); } catch (err) { estado(err.message, true); }
        return;
      }
      const b = e.target.closest("[data-mt]");
      if (!b) return;
      if (b.closest(".mt-mas-menu")) $("#mt-mas")?.removeAttribute("open");
      try {
        const a = b.dataset.mt;
        if (a === "nuevo") await nuevo();
        else if (a === "desde-galeria") await anadirDesdeGaleria();
        else if (a === "selector") abrirSelectorMontajes();
        else if (a === "duplicar-montaje") await duplicar();
        else if (a === "borrar-montaje") await borrar();
        else if (a === "ia-enviar") await iaEnviar();
        else if (a === "plt-previsualizar") await conErrorPlt(() => plantillaAccion("previsualizar"));
        else if (a === "plt-aplicar") await conErrorPlt(() => plantillaAccion("aplicar"));
        else if (a === "plt-guardar") await conErrorPlt(plantillaGuardarPropia);
        else if (a === "plt-borrar") await plantillaBorrar();
        else if (a === "marca-exportar") await conErrorPlt(marcaExportar);
        else if (a === "marca-logo") await marcaLogo();
        else if (a === "efectos") abrirEfectos();
        else if (a === "musica-ia") await abrirMusicaIA();
        else if (a === "sin-musica") await exportarSinMusica();
        else if (a === "color") await abrirColor();
        else if (a === "tutorial") window.Tutoriales?.abrir?.("montaje");
        else if (a === "pantalla-completa") alternarPantallaCompleta();
        else if (a === "abrir-ia") {
          const d = $("#mt-extra"), completa = !!$("#mt")?.classList.contains("mt-pantalla-completa");   // en el móvil se abre así
          if (completa) alternarPantallaCompleta();                       // a pantalla completa el panel está oculto: se sale primero
          d.open = completa || !d.open;
          if (d.open) d.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        else if (a === "avanzado") alternarAvanzado(b);
        else if (a === "guia-editor") guiaEditor();
      } catch (err) {
        estado(err.message, true);
      }
    });
    raiz.addEventListener("change", async (e) => {
      try {
        if (e.target.id === "mt-lista") { if (e.target.value) await abrir(e.target.value); }
        else if (e.target.id === "mt-proyecto") opcionesMontar.alCambiarProyecto?.(e.target.value);
        else if (e.target.id === "mt-nombre") await renombrar();
        else if (e.target.id === "mt-ia-limite") await iaLimite();
      } catch (err) {
        estado(err.message, true);
      }
    });
  }

  // ── «Enviar a montaje» desde cualquier resultado de vídeo ─────────────
  function esVideo(url) {
    return RE_VIDEO.test(String(url || "").split("#")[0]);
  }

  function botonHtml(url, { clase = "" } = {}) {
    if (!esVideo(url)) return "";
    return `<button type="button" class="mini-btn btn-enviar-montaje ${clase}" data-montaje-url="${esc(String(url).split("#")[0])}">${I18N.t("montaje.enviar")}</button>`;
  }

  function botonFlotante(url) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn-montaje-flotante";
    b.dataset.montajeUrl = String(url).split("#")[0];
    b.title = I18N.t("montaje.enviar");
    b.setAttribute("aria-label", I18N.t("montaje.enviar"));
    b.innerHTML = ICONO_ENVIAR;
    return b;
  }

  function abrirSeccion(proy, id) {
    pendiente = { id, proyecto: proy || "" };
    if (typeof abrirRuta === "function") abrirRuta(["montaje", proy || SIN_PROYECTO, id]);
  }

  async function enviar(url) {
    const proy = typeof cineProyecto !== "undefined" && cineProyecto && cineProyecto !== SIN_PROYECTO ? cineProyecto : "";
    let existentes = [];
    try {
      existentes = (await api(`/api/editor/montajes?proyecto=${encodeURIComponent(proy)}`)).filter((m) => m.version !== 1);
    } catch (err) {
      return avisar(err.message);
    }
    document.querySelector(".mt-enviar")?.remove();
    const velo = document.createElement("div");
    velo.className = "dlg-velo mt-enviar";
    velo.innerHTML = `
      <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="mt-enviar-titulo">
        <div class="dlg-tag">${I18N.t("montaje.montaje")}</div>
        <h2 class="dlg-titulo" id="mt-enviar-titulo">${I18N.t("montaje.enviar_titulo")}</h2>
        <div class="dlg-cuerpo">${I18N.t("montaje.enviar_texto", { proyecto: proy || I18N.t("montaje.sin_proyecto") })}</div>
        <select id="mt-enviar-destino" class="mt-enviar-select">
          <option value="">${I18N.t("montaje.nuevo_montaje")}</option>
          ${existentes.map((m) => `<option value="${esc(m.id)}">${esc(m.nombre)} (${m.clips})</option>`).join("")}
        </select>
        <p class="estado-linea" role="status" id="mt-enviar-estado"></p>
        <div class="dlg-acciones">
          <button type="button" class="dlg-btn dlg-btn-cancelar" data-env="cancelar">${I18N.t("montaje.cancelar")}</button>
          <button type="button" class="dlg-btn dlg-btn-ok" data-env="ok">${I18N.t("montaje.enviar_confirmar")}</button>
        </div>
      </div>`;
    const cerrar = () => { document.removeEventListener("keydown", tecla, true); velo.remove(); };
    const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } };
    document.addEventListener("keydown", tecla, true);
    velo.addEventListener("mousedown", (e) => { if (e.target === velo) cerrar(); });
    velo.addEventListener("click", async (e) => {
      const accion = e.target.closest("[data-env]")?.dataset.env;
      if (accion === "cancelar") return cerrar();
      if (accion !== "ok") return;
      const boton = e.target.closest("[data-env]");
      const msg = velo.querySelector("#mt-enviar-estado");
      boton.disabled = true;
      msg.textContent = I18N.t("montaje.enviando");
      try {
        let id = velo.querySelector("#mt-enviar-destino").value;
        if (!id) {
          const n = await api("/api/editor/montajes", json("POST", {
            proyecto: proy || null, nombre: I18N.t("montaje.nombre_defecto", { n: existentes.length + 1 }) }));
          id = n.id;
        }
        await api("/api/editor/enviar", json("POST", { proyecto: proy || null, id, url }));
        cerrar();
        avisoBreve(I18N.t("montaje.enviado"));
        abrirSeccion(proy, id);
      } catch (err) {
        msg.textContent = err.message;
        boton.disabled = false;
      }
    });
    document.body.appendChild(velo);
    velo.querySelector('[data-env="ok"]').focus();
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-montaje-url]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    enviar(b.dataset.montajeUrl);
  }, true);

  // Varios vídeos (p. ej. los tramos de un audio largo) a un montaje NUEVO, en orden.
  async function enviarVarios(urls, proy = "") {
    const clave = proy && proy !== SIN_PROYECTO ? proy : "";
    const n = await api("/api/editor/montajes", json("POST", { proyecto: clave || null, nombre: I18N.t("montaje.nombre_tramos") }));
    for (const url of urls) await api("/api/editor/enviar", json("POST", { proyecto: clave || null, id: n.id, url }));
    document.querySelector(".ls-velo")?.remove();
    abrirSeccion(clave, n.id);
  }

  // «Añadir desde Galería» (1.33.4): elegir varias piezas de la Galería (filtros: hoy, proyecto, conversación del Asistente) y ponerlas, en el orden
  // elegido, en el montaje abierto. Gratis. El editor se reabre para recogerlas.
  async function anadirDesdeGaleria() {
    if (!actual) { estado(I18N.t("montaje.desde_galeria_sin_montaje"), true); return; }
    const velo = document.createElement("div");
    velo.className = "modal-reparto-velo";
    velo.innerHTML = `<div class="modal-reparto" role="dialog" aria-modal="true" tabindex="-1" style="max-width:860px;width:96%">
      <h3>${I18N.t("montaje.desde_galeria")}</h3>
      <div class="mt-barra" style="flex-wrap:wrap;gap:.5rem">
        <label class="mt-campo"><span>${I18N.t("montaje.gal_filtro")}</span><select id="mg-filtro">
          <option value="todo">${I18N.t("montaje.gal_todo")}</option><option value="hoy">${I18N.t("montaje.gal_hoy")}</option>
          <option value="proyecto">${I18N.t("montaje.gal_proyecto")}</option><option value="conversacion">${I18N.t("montaje.gal_conversacion")}</option></select></label>
        <label class="mt-campo hidden" id="mg-campo"><span id="mg-campo-t"></span><select id="mg-valor"></select></label>
        <button type="button" class="mini-btn" id="mg-todas">${I18N.t("montaje.gal_marcar_todas")}</button>
      </div>
      <p class="estado-linea" id="mg-estado" role="status"></p>
      <div id="mg-rejilla" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:.5rem;max-height:50vh;overflow:auto"></div>
      <div class="modal-acciones"><button type="button" class="mini-btn" data-c>${I18N.t("montaje.gal_cancelar")}</button>
        <button type="button" class="btn-primario" data-ok disabled>${I18N.t("montaje.gal_anadir")}</button></div></div>`;
    document.body.appendChild(velo);
    const q = (x) => velo.querySelector(x);
    const elegidas = [];   // urls en el orden en que se marcan
    let piezas = [];
    const pintar = () => {
      q("#mg-rejilla").innerHTML = piezas.map((p) => {
        const n = elegidas.indexOf(p.url) + 1;
        const vista = p.tipo === "video" ? `<video src="${esc(p.url)}" muted preload="metadata" style="width:100%;aspect-ratio:1;object-fit:cover"></video>`
          : p.tipo === "audio" ? `<div style="aspect-ratio:1;display:grid;place-items:center">♪</div>` : `<img src="${esc(p.miniatura || p.url)}" alt="" loading="lazy" style="width:100%;aspect-ratio:1;object-fit:cover">`;
        return `<button type="button" class="mini-btn" data-url="${esc(p.url)}" aria-pressed="${n ? "true" : "false"}" title="${esc(p.nombre || "")}" style="position:relative;padding:2px;${n ? "outline:3px solid var(--acento,#e0a030)" : ""}">${vista}${n ? `<b style="position:absolute;top:4px;left:4px;background:#000;color:#fff;padding:0 6px;border-radius:8px">${n}</b>` : ""}</button>`;
      }).join("") || `<p>${I18N.t("montaje.gal_vacio")}</p>`;
      q("[data-ok]").disabled = !elegidas.length;
      q("[data-ok]").textContent = `${I18N.t("montaje.gal_anadir")}${elegidas.length ? ` (${elegidas.length})` : ""}`;
    };
    const tipoDe = (u) => (/\.(mp4|webm|mov)(\?|$)/i.test(u) ? "video" : /\.(mp3|wav|m4a|ogg)(\?|$)/i.test(u) ? "audio" : "imagen");
    const cargar = async () => {
      const f = q("#mg-filtro").value, v = q("#mg-valor").value;
      q("#mg-estado").textContent = I18N.t("montaje.gal_cargando");
      try {
        if (f === "conversacion") {
          if (!v) { piezas = []; } else {
            const d = await api(`/api/asistente/conversaciones/${encodeURIComponent(v)}/medios`);
            piezas = d.medios.map((m) => ({ url: m.url, tipo: m.tipo, nombre: m.prompt || m.modelo }));
          }
        } else {
          const p = new URLSearchParams({ limite: "120" });
          if (f === "hoy") p.set("desde", new Date().toISOString().slice(0, 10));
          if (f === "proyecto" && v) p.set("proyecto", v);
          const d = await api(`/api/galeria?${p}`);
          piezas = (d.items || []).filter((it) => it.url && !it.placeholder && it.estado !== "error")
            .map((it) => ({ url: it.url, tipo: it.tipo || tipoDe(it.url), nombre: it.nombre || it.prompt, miniatura: it.miniatura }));
        }
        q("#mg-estado").textContent = "";
      } catch (e) { piezas = []; q("#mg-estado").textContent = e.message; }
      pintar();
    };
    q("#mg-filtro").addEventListener("change", async () => {
      const f = q("#mg-filtro").value, campo = q("#mg-campo");
      campo.classList.toggle("hidden", !(f === "proyecto" || f === "conversacion"));
      if (f === "proyecto") {
        q("#mg-campo-t").textContent = I18N.t("montaje.gal_proyecto");
        const info = await api("/api/asistente/info");
        q("#mg-valor").innerHTML = info.proyectos.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
      } else if (f === "conversacion") {
        q("#mg-campo-t").textContent = I18N.t("montaje.gal_conversacion");
        const d = await api("/api/asistente/conversaciones");
        q("#mg-valor").innerHTML = d.conversaciones.map((c) => `<option value="${esc(c.id)}">${esc((c.titulo || "").slice(0, 70))}</option>`).join("");
      }
      await cargar();
    });
    q("#mg-valor").addEventListener("change", cargar);
    q("#mg-rejilla").addEventListener("click", (e) => {
      const b = e.target.closest("[data-url]");
      if (!b) return;
      const i = elegidas.indexOf(b.dataset.url);
      if (i >= 0) elegidas.splice(i, 1); else elegidas.push(b.dataset.url);
      pintar();
    });
    q("#mg-todas").addEventListener("click", () => { for (const p of piezas) if (!elegidas.includes(p.url)) elegidas.push(p.url); pintar(); });
    q("[data-c]").addEventListener("click", () => velo.remove());
    q("[data-ok]").addEventListener("click", async () => {
      q("[data-ok]").disabled = true;
      try {
        const clave = claveProyecto();
        for (const url of elegidas) await api("/api/editor/enviar", json("POST", { proyecto: clave || null, id: actual.id, url }));
        velo.remove();
        await abrir(actual.id);
      } catch (e) { q("#mg-estado").textContent = e.message; q("[data-ok]").disabled = false; }
    });
    await cargar();
  }

  return { montar, enviar, enviarVarios, anadirDesdeGaleria, botonHtml, botonFlotante, esVideo };
})();
