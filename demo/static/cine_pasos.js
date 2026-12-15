/*
 * Cine paso a paso (1.33.7): barra de pasos 1 Storyboard → 2 Imágenes → 3 Audio → 4 Vídeo → 5 Montaje.
 *
 * Minimalismo total: en cada paso solo se ve la barra de pasos, UN botón principal (la acción siguiente, con su coste estimado) y el botón de ajustes ⚙.
 * La tarjeta de plano solo enseña imagen o vídeo, nº de tomas y su ⚙. TODO lo demás (modelos, proveedor, resolución, duración, prompts, regenerar, tomas,
 * editar, voz, sincronizar labios, tramo de canción, eliminar…) sigue existiendo, intacto, DETRÁS del ⚙: no se mueve ni se duplica, se muestra al pulsarlo.
 * Lo que no aplica al paso actual sale visible pero desactivado, con un mensaje que explica dónde se resuelve.
 * Volver atrás no borra nada; lo afectado en los pasos siguientes se marca «desactualizado» (GET /cine-ui/estado). El paso y los modelos por defecto
 * se recuerdan por proyecto (PUT /cine-ui).
 */
const CinePasos = (() => {
  "use strict";

  const PASOS = ["storyboard", "imagenes", "audio", "video", "montaje"];
  const KLING4 = "kling-video/v4.0/image-to-video";
  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => `$${Number(v).toFixed(2)}`;
  const ui = { paso: "imagenes", modelos: {}, formato: "normal", idioma: "auto" };
  let proyectoCargado = null;
  let estado = null;
  let secPrincipal = 0;
  let observador = null;
  let temporizadorGuardar = null;
  let temporizadorInyectar = null;

  async function api(url, opciones = {}) {
    const r = await fetch(url, opciones);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) {
      const det = d?.detail;
      throw new Error(typeof det === "string" ? det : `HTTP ${r.status}`);
    }
    return d;
  }
  const json = (m, c) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) });
  const base = () => `/api/proyectos/${encodeURIComponent(cineProyecto)}`;
  const hayProyecto = () => !!cineProyecto && cineProyecto !== PROYECTO_SUELTOS;
  const raiz = () => document.getElementById("cine-galeria")?.parentElement || null;   // la barra puede estar dentro de la ventana de ajustes

  // ── Barra de pasos ──────────────────────────────────────────────────────────────────────────────────────────────────
  function nombrePaso(p) {
    return { storyboard: I18N.t("app.planoCardHtml.cp_paso_storyboard"), imagenes: I18N.t("app.planoCardHtml.cp_paso_imagenes"), audio: I18N.t("app.planoCardHtml.cp_paso_audio"),
      video: I18N.t("app.planoCardHtml.cp_paso_video"), montaje: I18N.t("app.planoCardHtml.cp_paso_montaje") }[p];
  }

  function barraHtml() {
    return `
      <div id="cine-pasos" class="cine-pasos" role="navigation" aria-label="${esc(I18N.t("app.planoCardHtml.cp_pasos"))}">
        <div class="cp-barra">
          ${PASOS.map((p, i) => `<button type="button" class="cp-paso" data-paso="${p}"><span class="cp-n">${i + 1}</span><span class="cp-nombre">${esc(nombrePaso(p))}</span><span class="cp-marca" aria-hidden="true"></span></button>`).join('<span class="cp-flecha" aria-hidden="true">›</span>')}
          <span class="cp-espacio"></span>
          <button type="button" class="cp-engranaje cp-engranaje-global" aria-expanded="false" aria-label="${esc(I18N.t("app.planoCardHtml.cp_ajustes"))}" title="${esc(I18N.t("app.planoCardHtml.cp_ajustes"))}">${Icono.engranaje(20)}</button>
        </div>
        <div class="cp-accion">
          <button type="button" class="btn-primario btn-grande cp-principal" id="cp-principal" disabled>…</button>
          <p class="cp-falta" id="cp-falta" role="status"></p>
        </div>
      </div>`;
  }

  function montar() {
    const raizEl = raiz();
    if (!raizEl) return;
    if (!document.getElementById("cine-pasos")) {
      document.querySelector(".cine-toolbar").insertAdjacentHTML("afterend", barraHtml());
      raizEl.classList.add("cine-min");
      const barra = document.getElementById("cine-pasos");
      barra.addEventListener("click", (e) => {
        const paso = e.target.closest(".cp-paso");
        if (paso) { irAPaso(paso.dataset.paso); return; }
        if (e.target.closest(".cp-engranaje-global")) { alternarGlobal(); return; }
        if (e.target.closest("#cp-principal")) { ejecutarPrincipal(); return; }
      });
      anadirAjustesGlobalesDeCine();
    }
    conectarObservador();
    aplicarPaso();
  }

  // Controles propios del ⚙ global que no existían (formato «videoclip» y subir la canción del proyecto).
  function anadirAjustesGlobalesDeCine() {
    const tool = document.querySelector(".cine-toolbar");
    if (!tool || document.getElementById("cp-extra-global")) return;
    tool.insertAdjacentHTML("beforeend", `
      <div class="cp-extra-global" id="cp-extra-global">
        <label class="check-linea"><input type="checkbox" id="cp-videoclip"> ${I18N.t("app.planoCardHtml.cp_videoclip")}</label>
        <label class="mt-campo cp-idioma"><span>${I18N.t("dialogos.idioma")}</span><select id="cp-idioma">
          <option value="auto">${I18N.t("app.planoCardHtml.cp_idioma_auto")}</option><option value="es">${I18N.t("dialogos.idioma_es")}</option><option value="en">${I18N.t("dialogos.idioma_en")}</option></select></label>
        <button type="button" class="mini-btn cp-animatic-btn" id="cp-animatic-btn">${I18N.t("app.planoCardHtml.cp_ver_animatic")}</button>
        <label class="mini-btn cp-subir-cancion">${I18N.t("app.planoCardHtml.cp_subir_cancion")}<input type="file" id="cp-cancion-archivo" accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac" hidden></label>
        <span class="estado-linea" id="cp-cancion-estado"></span>
      </div>`);
    document.getElementById("cp-videoclip").addEventListener("change", async (e) => {
      if (!hayProyecto()) { e.target.checked = false; return; }
      ui.formato = e.target.checked ? "videoclip" : "normal";
      aplicarFormato();
      try { await api(`${base()}/cine-ui`, json("PUT", { formato: ui.formato })); } catch (err) { avisar?.(err.message); }
      refrescarPrincipal();
    });
    document.getElementById("cp-animatic-btn").addEventListener("click", () => verAnimatic().catch((err) => avisar?.(err.message)));
    document.getElementById("cp-idioma").addEventListener("change", async (e) => {
      if (!hayProyecto()) return;
      ui.idioma = e.target.value;
      try { await api(`${base()}/cine-ui`, json("PUT", { idioma: ui.idioma })); } catch (err) { avisar?.(err.message); }
    });
    document.getElementById("cp-cancion-archivo").addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      const est = document.getElementById("cp-cancion-estado");
      if (!f || !hayProyecto()) return;
      est.textContent = I18N.t("app.planoCardHtml.as_subiendo");
      try {
        const fd = new FormData();
        fd.append("archivo", f);
        fd.append("proyecto", cineProyecto);
        const r = await fetch("/api/lipsync/audio", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
        est.textContent = I18N.t("app.planoCardHtml.cp_cancion_lista");
      } catch (err) { est.textContent = err.message; }
      e.target.value = "";
    });
  }

  function aplicarFormato() {
    const r = raiz();
    if (r) r.dataset.formato = ui.formato;
    const c = document.getElementById("cp-videoclip");
    if (c) c.checked = ui.formato === "videoclip";
    const i = document.getElementById("cp-idioma");
    if (i) i.value = ui.idioma || "auto";
  }

  // ── Cambio de paso ─────────────────────────────────────────────────────────────────────────────────────────────────
  function irAPaso(p, guardar = true) {
    if (!PASOS.includes(p)) return;
    if (estado?.desbloqueados && estado.desbloqueados[p] === false) {       // bloqueado hacia delante: «Termina Imágenes para desbloquear Audio»
      avisoBreve?.(I18N.t("app.planoCardHtml.cp_bloqueado", { antes: nombrePaso(estado.bloqueado_por[p]), paso: nombrePaso(p) }));
      return;
    }
    ui.paso = p;
    aplicarPaso();
    if (guardar && hayProyecto()) {
      clearTimeout(temporizadorGuardar);
      temporizadorGuardar = setTimeout(() => api(`${base()}/cine-ui`, json("PUT", { paso: p })).catch(() => {}), 250);
    }
  }

  function aplicarPaso() {
    const r = raiz();
    if (!r) return;
    r.dataset.paso = ui.paso;
    r.dataset.sinProyecto = hayProyecto() ? "no" : "si";
    aplicarFormato();
    document.querySelectorAll("#cine-pasos .cp-paso").forEach((b, i) => {
      const activo = b.dataset.paso === ui.paso;
      b.classList.toggle("activo", activo);
      if (activo) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
    });
    pintarBarra();
    if (ui.paso === "storyboard") mostrarStoryboardGuardado();
    inyectar();
    aplicarReglas();
    refrescarPrincipal();
  }

  function estadoDePaso(p) {
    if (!estado) return "";
    const r = estado.resumen || {};
    const mapa = { imagenes: r.imagenes, audio: r.audio, video: r.video };
    const x = mapa[p];
    if (!x) return "";
    if (x.desactualizado) return "desactualizado";
    if (x.sin) return "pendiente";
    return estado.total ? "hecho" : "";
  }

  // ── Lo que abre cada ⚙ sale en la ventana modal de la app: la página de abajo no se mueve ──────────────────────────────────
  let ajustesAbiertos = null;      // {tipo, clave}: si la galería se repinta con la ventana abierta, se vuelve a abrir sobre lo nuevo
  const marcarBoton = (b, abierto) => b?.setAttribute("aria-expanded", String(abierto));
  function alCerrarAjustes(motivo) { if (motivo !== "desconectado") ajustesAbiertos = null; }

  // Mueve `nodos` dentro de `caja` y devuelve cómo dejarlos donde estaban.
  function prestar(caja, nodos) {
    const sitios = nodos.filter(Boolean).map((n) => { const marca = document.createComment("modal"); n.before(marca); caja.appendChild(n); return [n, marca]; });
    return () => sitios.forEach(([n, marca]) => { if (marca.isConnected) marca.replaceWith(n); else marca.remove(); });
  }

  function alternarGlobal() {
    const r = raiz();
    if (!r || r.querySelector(".cp-modal-global.modal-app")) return;
    const boton = document.querySelector(".cp-engranaje-global");
    const enStoryboard = ui.paso === "storyboard";
    const panel = document.getElementById("cine-panel");
    const caja = document.createElement("div");
    caja.className = "cp-modal-global";
    r.appendChild(caja);
    let devolver = null;
    ajustesAbiertos = { tipo: "global" };
    Modal.abrir(caja, {
      titulo: I18N.t("app.planoCardHtml.cp_ajustes"), hueco: enStoryboard && panel ? panel : false,
      preparar: () => {
        r.classList.add("cp-aj-global");
        const cabecera = [...document.querySelectorAll("#cine-galeria > :not(#escenas-cont):not(.cargando):not(.vacio):not(.modal-hueco)")];
        const avisos = [...r.querySelectorAll(":scope > .banner-hg")];       // solo se ven con los ajustes: van dentro, no empujan la página
        devolver = prestar(caja, [...avisos, document.querySelector(".cine-toolbar"), ...(enStoryboard ? [panel] : []), ...cabecera]);
        marcarBoton(boton, true);
      },
      alCerrar: (motivo) => { devolver?.(); caja.remove(); r.classList.remove("cp-aj-global"); marcarBoton(boton, false); alCerrarAjustes(motivo); refrescarPrincipal(); },
    });
  }

  function abrirPlano(card) {
    const boton = card.querySelector(".cp-card-cfg");
    ajustesAbiertos = { tipo: "plano", clave: `${card.dataset.escena}/${card.dataset.plano}` };
    Modal.abrir(card, {
      titulo: `${I18N.t("app.planoCardHtml.cp_ajustes")} · ${card.dataset.plano}`, hueco: true,
      preparar: () => { card.classList.add("cfg-abierto"); marcarBoton(boton, true); },
      alCerrar: (motivo) => { card.classList.remove("cfg-abierto"); marcarBoton(boton, false); alCerrarAjustes(motivo); },
    });
    aplicarReglas();
  }

  function abrirEscena(sec) {
    const boton = sec.querySelector(".cp-escena-cfg");
    const caja = document.createElement("div");
    caja.className = "cp-modal-escena";
    sec.appendChild(caja);
    let devolver = null;
    ajustesAbiertos = { tipo: "escena", clave: sec.dataset.escena || sec.querySelector(".escena-id-tag")?.textContent || "" };
    const nombre = sec.querySelector(".escena-header h3")?.firstChild?.textContent?.trim() || "";
    Modal.abrir(caja, {
      titulo: `${I18N.t("app.planoCardHtml.cp_ajustes")}${nombre ? ` · ${nombre}` : ""}`,
      preparar: () => {
        sec.classList.add("cfg-abierto");
        devolver = prestar(caja, [...sec.querySelectorAll(".look-chips, .escena-header-actions, .escena-edit-panel, .anadir-plano-panel, .prompts-lote-panel, .escena-dialogos")]);
        marcarBoton(boton, true);
      },
      alCerrar: (motivo) => { devolver?.(); caja.remove(); sec.classList.remove("cfg-abierto"); marcarBoton(boton, false); alCerrarAjustes(motivo); },
    });
    aplicarReglas();
  }

  const claveEscena = (sec) => sec.dataset.escena || sec.querySelector(".escena-id-tag")?.textContent || "";
  function reabrirAjustes() {
    const a = ajustesAbiertos;
    if (!a || Modal.abiertos()) return;
    if (a.tipo === "global") { alternarGlobal(); return; }
    if (a.tipo === "plano") {
      const card = [...document.querySelectorAll("#cine-galeria .plano-card[data-cp]")].find((c) => `${c.dataset.escena}/${c.dataset.plano}` === a.clave);
      if (card) abrirPlano(card);
    } else {
      const sec = [...document.querySelectorAll("#cine-galeria .escena-seccion[data-cp]")].find((x) => claveEscena(x) === a.clave);
      if (sec) abrirEscena(sec);
    }
  }

  // ── ⚙ por tarjeta de plano y por escena ──────────────────────────────────────────────────────────────────────────────
  function inyectar() {
    document.querySelectorAll("#cine-galeria .plano-card:not([data-cp])").forEach((card) => {
      card.dataset.cp = "1";
      const media = card.querySelector(".plano-media");
      if (!media) return;
      media.insertAdjacentHTML("beforeend", `<button type="button" class="cp-engranaje cp-card-cfg" aria-expanded="false" aria-label="${esc(I18N.t("app.planoCardHtml.cp_ajustes"))}" title="${esc(I18N.t("app.planoCardHtml.cp_ajustes"))}">${Icono.engranaje(20)}</button>`);
      card.querySelector(".card-body")?.insertAdjacentHTML("afterbegin", `<div class="cp-notas" aria-live="polite"></div>`);
    });
    document.querySelectorAll("#cine-galeria .escena-seccion:not([data-cp])").forEach((sec) => {
      sec.dataset.cp = "1";
      sec.querySelector(".escena-header")?.insertAdjacentHTML("beforeend", `<button type="button" class="cp-engranaje cp-escena-cfg" aria-expanded="false" aria-label="${esc(I18N.t("app.planoCardHtml.cp_ajustes"))}" title="${esc(I18N.t("app.planoCardHtml.cp_ajustes"))}">${Icono.engranaje(20)}</button>`);
    });
    marcarDesactualizados();
    aplicarModelosRecordados();
    reabrirAjustes();
  }

  function alClickGaleria(e) {
    const b = e.target.closest(".cp-card-cfg, .cp-escena-cfg");
    if (!b) return;
    e.stopPropagation();
    const caja = b.closest(".plano-card, .escena-seccion");
    if (b.classList.contains("cp-card-cfg")) abrirPlano(caja); else abrirEscena(caja);
  }

  // Marca «desactualizado» en la tarjeta (lo afectado en pasos posteriores), sin quitar nada.
  function marcarDesactualizados() {
    if (!estado) return;
    const por = Object.fromEntries((estado.planos || []).map((p) => [p.clave, p]));
    document.querySelectorAll("#cine-galeria .plano-card[data-cp]").forEach((card) => {
      const p = por[`${card.dataset.escena}/${card.dataset.plano}`];
      const stale = [];
      if (p?.audio === "desactualizado") stale.push(I18N.t("app.planoCardHtml.cp_stale_audio"));
      if (p?.video === "desactualizado") stale.push(I18N.t("app.planoCardHtml.cp_stale_video"));
      card.classList.toggle("cp-desactualizado", stale.length > 0 || !!p?.revisar);
      let rev = card.querySelector(".cp-revisar");
      if (p?.revisar) {
        if (!rev) { rev = document.createElement("span"); rev.className = "cp-revisar"; card.querySelector(".plano-media")?.appendChild(rev); }
        rev.textContent = I18N.t("app.planoCardHtml.cp_revisar", { v: p.revisar });
      } else rev?.remove();
      let marca = card.querySelector(".cp-stale");
      if (stale.length) {
        if (!marca) { marca = document.createElement("span"); marca.className = "cp-stale"; card.querySelector(".plano-media")?.appendChild(marca); }
        marca.textContent = I18N.t("app.planoCardHtml.cp_desactualizado", { v: stale.join(", ") });
      } else marca?.remove();
    });
  }

  // ── Opciones que no aplican al paso actual: visibles pero desactivadas, con su motivo ─────────────────────────────────────────
  // grupo → [paso donde se resuelve, selectores dentro de la tarjeta]
  const GRUPOS_TARJETA = {
    imagenes: { paso: "imagenes", nota: "cp_nota_imagenes", sel: [".select-modelo-plano", '[data-accion="regenerar"]', '[data-accion="comparar-modelos"]', '[data-accion="ver-prompt-regenerar"]', '[data-accion="editar"]', '[data-accion="crear-personaje-toma"]'] },
    audio: { paso: "audio", nota: "cp_nota_audio", sel: [".plano-dialogo", ".as-audio", ".as-bloque-cancion"] },
    video: { paso: "video", nota: "cp_nota_video", sel: [".campo-animar-modelo", ".campo-animar-duracion", ".campo-animar-resolucion", ".campo-animar-prompt", ".as-metodo", ".as-bloque-actuacion",
      ".as-modelo-ls", ".as-prompt-det", ".campo-animar-audio", ".animar-avanzado", '[data-accion="cobertura"]', ".hg-extras", ".cam-preset", ".cam-intensidad", ".cam-lente", ".cam-encuadre", ".cam-resolucion", ".cam-previz", ".cam-usar-h3"] },
  };

  function poner(el, inactivo, titulo) {
    if ("disabled" in el && !(el instanceof HTMLDivElement)) {
      if (inactivo) { if (!el.dataset.cpPrev) el.dataset.cpPrev = el.disabled ? "1" : "0"; el.disabled = true; }
      else if (el.dataset.cpPrev !== undefined) { el.disabled = el.dataset.cpPrev === "1"; delete el.dataset.cpPrev; }
    }
    el.inert = !!inactivo;
    el.classList.toggle("cp-inactivo", !!inactivo);
    if (inactivo) el.title = titulo; else if (el.title === titulo) el.removeAttribute("title");
    const envoltorio = el.nextElementSibling;
    if (el instanceof HTMLSelectElement && envoltorio?.classList.contains("sel")) { envoltorio.inert = !!inactivo; envoltorio.classList.toggle("cp-inactivo", !!inactivo); }
  }

  function aplicarReglas() {
    if (!document.getElementById("cine-pasos")) return;
    document.querySelectorAll("#cine-galeria .plano-card[data-cp]").forEach((card) => {
      const notas = [];
      Object.values(GRUPOS_TARJETA).forEach((g) => {
        const inactivo = g.paso !== ui.paso;
        const msg = I18N.t(`app.planoCardHtml.${g.nota}`);
        g.sel.forEach((s) => card.querySelectorAll(s).forEach((el) => poner(el, inactivo, msg)));
        if (inactivo) notas.push(msg);
      });
      const caja = card.querySelector(".cp-notas");
      const clave = notas.join("|");
      if (caja && caja.dataset.k !== clave) { caja.dataset.k = clave; caja.innerHTML = notas.map((n) => `<span class="cp-nota">${esc(n)}</span>`).join(""); }
    });
    // Escena: generar/regenerar imágenes y animar solo en su paso.
    document.querySelectorAll("#cine-galeria .escena-seccion[data-cp]").forEach((sec) => {
      const reglas = [
        [".select-modelo-escena, .btn-generar-escena, .btn-regenerar-escena", "imagenes", "cp_nota_imagenes"],
        ['[data-dl="animar-escena"], [data-dl="reparto-escena"]', ui.paso === "audio" || ui.paso === "video" ? ui.paso : "video", ui.paso === "audio" ? "cp_nota_audio" : "cp_nota_video"],
      ];
      reglas.forEach(([sel, paso, nota]) => sec.querySelectorAll(sel).forEach((el) => poner(el, paso !== ui.paso && !(sel.includes("data-dl") && (ui.paso === "audio" || ui.paso === "video")), I18N.t(`app.planoCardHtml.${nota}`))));
    });
    // Cabecera de la galería: generar todo lo pendiente (Imágenes).
    document.querySelectorAll("#select-modelo-todo-pendiente, #btn-generar-todo-pendiente, #btn-ver-prompts-pendiente").forEach((el) => poner(el, ui.paso !== "imagenes", I18N.t("app.planoCardHtml.cp_nota_imagenes")));
  }

  // ── Observador: la galería se vuelve a pintar muchas veces; ⚙ y reglas se reaplican solos ───────────────────────────────────
  function conectarObservador() {
    const gal = document.getElementById("cine-galeria");
    if (!gal || gal.dataset.cpObs) return;
    gal.dataset.cpObs = "1";
    gal.addEventListener("click", alClickGaleria, true);
    gal.addEventListener("change", alCambiarModelo, true);
    observador?.disconnect();
    // Solo reacciona a una galería VUELTA A PINTAR (tarjetas o escenas nuevas), nunca a sus propios cambios (notas, marcas): así no entra en bucle.
    const NUEVO = ".plano-card, .escena-seccion, .escena-dialogos, #escenas-cont";
    observador = new MutationObserver((muts) => {
      const nuevo = muts.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && !n.classList.contains("cp-notas") && !n.classList.contains("cp-stale") && !n.classList.contains("cp-revisar")
        && !n.classList.contains("cp-nota") && (n.matches(NUEVO) || n.querySelector(NUEVO))));
      if (!nuevo) return;
      clearTimeout(temporizadorInyectar);
      temporizadorInyectar = setTimeout(() => { inyectar(); aplicarReglas(); refrescarPrincipal(); }, 80);
    });
    observador.observe(gal, { childList: true, subtree: true });
    document.getElementById("cine-panel")?.addEventListener("input", () => { clearTimeout(temporizadorInyectar); temporizadorInyectar = setTimeout(refrescarPrincipal, 120); });
    // En el paso Audio, el texto del diálogo se guarda al salir del campo (editable ANTES de gastar).
    gal.addEventListener("focusout", (e) => {
      const ta = e.target.closest?.(".campo-dialogo");
      if (!ta || ui.paso !== "audio" || ta.dataset.cpValor === ta.value) return;
      ta.dataset.cpValor = ta.value;
      ta.closest(".plano-dialogo")?.querySelector('[data-dl="guardar"]')?.click();
      setTimeout(recargarEstado, 600);
    });
    gal.addEventListener("focusin", (e) => { const ta = e.target.closest?.(".campo-dialogo"); if (ta && ta.dataset.cpValor === undefined) ta.dataset.cpValor = ta.value; });
  }

  // ── Modelos por defecto recordados por proyecto ──────────────────────────────────────────────────────────────────────────
  function alCambiarModelo(e) {
    const el = e.target;
    if (!(el instanceof HTMLSelectElement) || !hayProyecto() || el.disabled) return;
    let clave = null;
    if (el.matches(".select-modelo-plano, .select-modelo-escena, #select-modelo-todo-pendiente, .campo-anadir-modelo")) clave = "imagen";
    else if (el.matches(".campo-animar-modelo")) clave = "video";
    else if (el.matches(".as-modelo-ls")) clave = "lipsync";
    if (el.dataset.camPoniendo) return;                       // 1.36.5: modelo puesto por la cámara del plano: no se propaga
    if (clave === "video") delete el.dataset.camAuto;
    if (!clave || !el.value || ui.modelos[clave] === el.value) return;
    ui.modelos[clave] = el.value;
    clearTimeout(alCambiarModelo.t);
    alCambiarModelo.t = setTimeout(() => api(`${base()}/cine-ui`, json("PUT", { modelos: { [clave]: el.value } })).catch(() => {}), 300);
    // El resto de selectores del mismo tipo siguen al elegido (un modelo por defecto por proyecto, no por tarjeta).
    document.querySelectorAll(clave === "imagen" ? ".select-modelo-plano, .select-modelo-escena, #select-modelo-todo-pendiente" : clave === "video" ? ".campo-animar-modelo" : "").forEach((s) => {
      if (s === el || s.dataset.camAuto || s.value === el.value || ![...s.options].some((o) => o.value === el.value)) return;
      s.value = el.value;
      s.dispatchEvent(new Event("change", { bubbles: true }));       // con burbuja: el manejador de la galería reajusta resolución, duración y coste de esa tarjeta
    });
  }

  function aplicarModelosRecordados() {
    const sels = (selector, id) => document.querySelectorAll(selector).forEach((s) => {
      if (!id || s.dataset.cpModelo || ![...s.options].some((o) => o.value === id)) return;
      s.dataset.cpModelo = "1";
      if (s.value !== id) { s.value = id; s.dispatchEvent(new Event("change", { bubbles: true })); }
    });
    sels(".select-modelo-plano, .select-modelo-escena, #select-modelo-todo-pendiente", ui.modelos.imagen);
    // Vídeo: el recordado; si no hay, Kling 4.0 (los planos con caras no deben ir a un modelo «Estricto» que las bloquea).
    document.querySelectorAll(".campo-animar-modelo").forEach((s) => {
      if (s.dataset.cpModelo || s.dataset.camAuto) return;
      const meta = modeloVideoDefecto();
      if (meta && [...s.options].some((o) => o.value === meta)) {
        s.dataset.cpModelo = "1";
        s.dataset.tocado = "1";
        if (s.value !== meta) { s.value = meta; s.dispatchEvent(new Event("change", { bubbles: true })); }
      }
    });
  }

  function planoConCaras(card) {
    if (!card) return hayCarasEnProyecto();
    const p = PLANOS_CINE.get(claveMapaPlano(card.dataset.escena, card.dataset.plano));
    return !!(p && normalizarNombresJs(p.personajes).length);
  }
  function hayCarasEnProyecto() {
    return [...PLANOS_CINE.values()].some((p) => normalizarNombresJs(p.personajes).length);
  }

  // UN modelo de vídeo por defecto por PROYECTO (todos los planos el mismo): el recordado; si no, Kling 4.0 (admite caras) y, sin Higgsfield, Kling 3.0 Turbo.
  // Nunca un modelo «Estricto» que bloquea caras y nunca uno distinto en cada plano.
  function modeloVideoDefecto() {
    if (ui.modelos.video) return ui.modelos.video;
    if (typeof hgEstadoCine !== "undefined" && hgEstadoCine.configurada) return KLING4;
    return "kling-4";
  }

  // ── Botón de progreso de cada paso ──────────────────────────────────────────────────────────────────────────────────────
  // UN solo botón grande, ámbar, siempre debajo de la barra, con el nombre del paso y su coste dentro. Hecho el paso, pasa a «Continuar a [siguiente] →».
  // Sin poder pulsarse, debajo va UNA línea con lo que falta y en qué paso se resuelve.
  const visible = (el) => !!el && !el.closest(".hidden") && el.getClientRects().length > 0;
  const SIGUIENTE = { storyboard: "imagenes", imagenes: "audio", audio: "video", video: "montaje" };

  async function recargarEstado() {
    const proyecto = cineProyecto;
    if (!hayProyecto()) { estado = null; return; }
    let nuevo = null;
    try { nuevo = await api(`${base()}/cine-ui/estado`); } catch (e) { nuevo = null; }
    if (proyecto !== cineProyecto) return;            // se cambió de proyecto mientras tanto: este estado ya no vale
    estado = nuevo;
    marcarDesactualizados();
    pintarBarra();
  }

  function pintarBarra() {
    document.querySelectorAll("#cine-pasos .cp-paso").forEach((b) => {
      const p = b.dataset.paso;
      const bloqueado = !!estado && estado.desbloqueados && estado.desbloqueados[p] === false;
      const est = estadoDePaso(p);
      b.dataset.estado = est;
      b.classList.toggle("bloqueado", bloqueado);
      b.setAttribute("aria-disabled", String(bloqueado));
      b.querySelector(".cp-marca").textContent = bloqueado ? "🔒" : "";
      b.title = bloqueado
        ? I18N.t("app.planoCardHtml.cp_bloqueado", { antes: nombrePaso(estado.bloqueado_por[p]), paso: nombrePaso(p) })
        : (est === "desactualizado" ? I18N.t("app.planoCardHtml.cp_marca_desactualizado") : "");
    });
  }

  function costeDeTexto(txt) {
    const m = /\$\s?([0-9]+(?:[.,][0-9]+)?)/.exec(txt || "");
    return m ? Number(m[1].replace(",", ".")) : null;
  }

  function continuarA(paso) {
    return { texto: I18N.t("app.planoCardHtml.cp_continuar", { siguiente: nombrePaso(SIGUIENTE[paso]) }), coste: null, falta: "", continuar: true, accion: () => irAPaso(SIGUIENTE[paso]) };
  }

  // El storyboard guardado se enseña (editable) en el paso 1: antes salía vacío en los proyectos que ya existían.
  let storyboardAbierto = null;
  async function mostrarStoryboardGuardado() {
    if (!hayProyecto() || storyboardAbierto === cineProyecto || !estado?.total) return;
    storyboardAbierto = cineProyecto;
    if (cineModo !== "storyboard" && cineModo !== "guion") {
      cineModo = "storyboard";
      document.querySelectorAll(".modo-toggle .tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.modo === "storyboard"));
      renderPanelCine();
    }
    if (cineModo !== "storyboard") return;
    for (let i = 0; i < 40; i++) {
      const ta = document.getElementById("storyboard-json");
      if (ta && ta.value.trim()) { abrirEditorStoryboard("storyboard"); ta.dataset.cpBase = ta.value; refrescarPrincipal(); return; }
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  // Devuelve {texto, coste, falta, accion}; `falta` no vacío = botón desactivado y la línea dice qué falta y en qué paso se resuelve.
  async function describirPrincipal() {
    const falta = (v) => ({ texto: textoBase(), coste: null, falta: v, accion: null });
    if (!hayProyecto()) return falta(I18N.t("app.planoCardHtml.cp_falta_proyecto"));
    if (!estado) await recargarEstado();
    const r = estado?.resumen;
    if (ui.paso === "storyboard") {
      const ta = document.getElementById("storyboard-json");
      const editando = cineModo === "storyboard" && ta && visible(ta);
      // 1.35.1: un storyboard recién preparado y sin guardar manda sobre lo anterior: se resuelve lo que falte aquí abajo y «Continuar a Imágenes» lo guarda.
      const guardar = cineModo === "guion" ? document.getElementById("btn-guardar-secuencia") : null;
      if (guardar?.guardar && !guardar.closest(".hidden")) return guardarYContinuar("guion", guardar.guardar);
      if (editando && estado?.total && ta.dataset.cpBase !== undefined && ta.dataset.cpBase !== ta.value) {
        const b = document.getElementById("btn-guardar-storyboard");
        const pendientes = resolRecPendientes("storyboard");
        if (pendientes) return falta(I18N.t("app.planoCardHtml.cp_falta_recursos", { n: pendientes }));
        return { texto: I18N.t("app.planoCardHtml.cp_guardar_storyboard"), coste: 0, falta: "", accion: () => b?.click() };
      }
      if (estado?.hechos?.storyboard) return continuarA("storyboard");
      if (cineModo === "guion") {
        const generar = document.getElementById("btn-generar-secuencia");
        if (!(document.getElementById("guion-texto")?.value || "").trim()) return falta(I18N.t("app.planoCardHtml.cp_falta_guion"));
        return { texto: I18N.t("app.planoCardHtml.cp_crear_storyboard"), coste: costeDeTexto(generar?.textContent), falta: "", accion: () => generar?.click(), gasta: true };
      }
      if (cineModo === "plano") {
        const b = document.getElementById("btn-generar-plano");
        if (!(document.getElementById("plano-prompt")?.value || "").trim()) return falta(I18N.t("app.planoCardHtml.cp_falta_plano"));
        return { texto: I18N.t("app.planoCardHtml.cp_crear_plano"), coste: costeDeTexto(b?.textContent), falta: "", accion: () => b?.click(), gasta: true };
      }
      if (!(ta?.value || "").trim()) return falta(I18N.t("app.planoCardHtml.cp_falta_json"));
      if (visible(document.querySelector("#storyboard-validacion .errores"))) return falta(I18N.t("app.planoCardHtml.cp_falta_errores_json"));
      return guardarYContinuar("storyboard", guardarStoryboardJson);
    }
    if (!estado || !estado.total) return falta(I18N.t("app.planoCardHtml.cp_falta_storyboard"));
    if (ui.paso === "imagenes") {
      const btn = document.getElementById("btn-generar-todo-pendiente");
      if (r.imagenes.sin && btn) return { texto: I18N.t("app.planoCardHtml.cp_crear_imagenes"), coste: costeDeTexto(btn.textContent), falta: "", accion: () => btn.click(), gasta: true };
      // 1.35.1: la pantalla ya enseña todas las imágenes pero el estado del servidor es de antes de terminar el lote: se vuelve a pedir (antes el botón se quedaba parado).
      if (!estado.hechos.imagenes) await recargarEstado();
      if (estado?.hechos?.imagenes) return continuarA("imagenes");
      return falta(I18N.t("app.planoCardHtml.cp_falta_imagenes_hechas"));
    }
    if (ui.paso === "audio") {
      const pend = (r.audio.sin || 0) + (r.audio.desactualizado || 0);
      if (ui.formato === "videoclip") {
        if (estado.hechos.audio) return continuarA("audio");
        return falta(I18N.t("app.planoCardHtml.cp_falta_tramos"));
      }
      if (!pend) return continuarA("audio");
      let coste = null;
      try { const e = await api(`${base()}/voces/estimar`, json("POST", { seleccion: null })); coste = e.n ? e.coste_total : 0; } catch (err) { coste = null; }
      return { texto: I18N.t("app.planoCardHtml.cp_crear_audios"), coste, falta: "", accion: () => crearAudios(), gasta: true };
    }
    if (ui.paso === "video") {
      if (!r.imagenes.ok) return falta(I18N.t("app.planoCardHtml.cp_falta_imagenes"));
      let plan = null;
      try { plan = await planVideos(); } catch (err) { return falta(err.message); }
      if (plan.n) return { texto: I18N.t("app.planoCardHtml.cp_generar_videos"), coste: plan.coste_total, falta: "", accion: () => generarVideos(), gasta: true };
      if (estado.hechos.video) return continuarA("video");
      const nBloq = (plan.bloqueados || []).length;
      const nSinAccion = (plan.saltados || []).filter((x) => /sin movimiento_video/.test(x.motivo || "")).length;
      if (nBloq) return falta(I18N.t("app.planoCardHtml.cp_falta_coherencia", { n: nBloq }));
      if (nSinAccion) return falta(I18N.t("app.planoCardHtml.cp_falta_sin_accion", { n: nSinAccion }));
      return falta(I18N.t("app.planoCardHtml.cp_falta_nada_que_animar"));
    }
    if (!r.imagenes.ok && !r.video.ok) return falta(I18N.t("app.planoCardHtml.cp_falta_para_montaje"));
    return { texto: I18N.t("app.planoCardHtml.cp_llevar_a_montaje"), coste: 0, falta: "", accion: () => Dialogos.enviarAMontaje(cineProyecto) };
  }

  // 1.35.1: con los recursos resueltos en la pantalla, un solo botón: guarda el storyboard (clic explícito, se avisa del archivo) y abre Imágenes.
  function guardarYContinuar(prefijo, guardar) {
    const pendientes = resolRecPendientes(prefijo);
    if (pendientes) return { texto: I18N.t("app.planoCardHtml.cp_continuar", { siguiente: nombrePaso("imagenes") }), coste: null, falta: I18N.t("app.planoCardHtml.cp_falta_recursos", { n: pendientes }), accion: null };
    return { texto: I18N.t("app.planoCardHtml.cp_continuar", { siguiente: nombrePaso("imagenes") }), coste: null, falta: "", continuar: true,
      nota: I18N.t("app.planoCardHtml.cp_nota_se_guarda", { archivo: `${cineProyecto}_cine.json` }),
      accion: async () => { if (!(await guardar())) return; await recargarEstado(); irAPaso("imagenes"); } };
  }

  function textoBase() {
    return { storyboard: I18N.t("app.planoCardHtml.cp_crear_storyboard"), imagenes: I18N.t("app.planoCardHtml.cp_crear_imagenes"), audio: I18N.t("app.planoCardHtml.cp_crear_audios"),
      video: I18N.t("app.planoCardHtml.cp_generar_videos"), montaje: I18N.t("app.planoCardHtml.cp_llevar_a_montaje") }[ui.paso];
  }

  let accionPrincipal = null;
  // 1.35.1 (gasto sin querer): el botón principal es el mismo para «Guardar», «Continuar» y «Crear imágenes». Cuando pasa a una acción que
  // gasta, queda desactivado un instante: un doble clic sobre «Guardar storyboard» o «Continuar» nunca llega a la acción de pago.
  const ARMAR_PRINCIPAL_MS = 900;
  let accionArmada = "", temporizadorArmar = null;
  async function refrescarPrincipal() {
    const boton = document.getElementById("cp-principal");
    if (!boton) return;
    const yo = ++secPrincipal;
    // Mientras se calcula, el botón ya dice el nombre de ESTE paso (nunca el del anterior) y no se puede pulsar.
    boton.dataset.calculando = "1";
    boton.disabled = true;
    accionPrincipal = null;
    boton.textContent = textoBase();
    let d;
    try { d = await describirPrincipal(); } catch (err) { d = { texto: textoBase(), coste: null, falta: err.message, accion: null }; }
    if (yo !== secPrincipal) return;
    delete boton.dataset.calculando;
    accionPrincipal = d.accion;
    boton.disabled = !d.accion;
    const firma = d.gasta ? `${cineProyecto}·${ui.paso}·${d.texto}` : "";
    if (!firma) { accionArmada = ""; delete boton.dataset.armando; }
    else if (d.accion && firma !== accionArmada) {
      boton.disabled = true;
      boton.dataset.armando = "1";
      clearTimeout(temporizadorArmar);
      temporizadorArmar = setTimeout(() => {
        if (boton.dataset.armando !== "1" || boton.dataset.calculando) return;
        accionArmada = firma;
        delete boton.dataset.armando;
        boton.disabled = false;
      }, ARMAR_PRINCIPAL_MS);
    }
    boton.textContent = d.coste == null ? d.texto : (d.coste > 0 ? `${d.texto} · ≈ ${usd(d.coste)}` : `${d.texto} · ${I18N.t("app.planoCardHtml.cp_gratis")}`);
    boton.classList.toggle("btn-gasto", d.coste != null && d.coste > 0);
    boton.classList.toggle("cp-continuar", !!d.continuar);
    const falta = document.getElementById("cp-falta");
    falta.textContent = d.accion ? (d.nota || "") : d.falta;
    falta.classList.toggle("hidden", !falta.textContent);
  }

  async function ejecutarPrincipal() {
    const boton = document.getElementById("cp-principal");
    if (!accionPrincipal || boton.disabled) return;
    boton.disabled = true;
    try { await accionPrincipal(); } catch (err) { avisar?.(err.message); }
    await recargarEstado();
    refrescarPrincipal();
  }

  // ── Acciones de cada paso (las funciones de siempre) ─────────────────────────────────────────────────────────────────────────
  async function crearAudios() { await Dialogos.generarVoces(cineProyecto, null); }

  function opcionesVideoPorDefecto() {
    const sel = document.querySelector(".campo-animar-modelo");
    const ids = sel ? [...sel.options].map((o) => o.value) : VIDEO_RECOMENDADOS;
    const pedido = modeloVideoDefecto();
    const modelo = pedido && ids.includes(pedido) ? pedido : modeloRecomendadoPorDefecto(ids);
    const validas = resolucionesValidas(modelo);
    const res = resolucionMasCercana("720p", validas);          // la válida más cercana a 720p (H3 Max: 768p)
    return { modelo, resolucion: res === NO_APLICA ? "" : (res || "") };
  }
  async function planVideos() {
    const o = opcionesVideoPorDefecto();
    return api(`${base()}/animar-todo/plan`, json("POST", { seleccion: null, mudo: false, modelo: o.modelo, duracion: "voz", resolucion: o.resolucion, camara_auto: true }));
  }
  async function generarVideos() {
    const o = await panelAnimar(null, true, I18N.t("app.planoCardHtml.cp_generar_videos"));
    if (o) await animarTodo(null, o.mudo, o);
  }

  // ── Animatic (gratis): todo el vídeo con imágenes y voces en orden ───────────────────────────────────────────────────────────
  async function verAnimatic() {
    document.getElementById("cp-animatic")?.remove();
    const velo = document.createElement("div");
    velo.id = "cp-animatic";
    velo.className = "modal-reparto-velo";
    velo.innerHTML = `<div class="modal-reparto" role="dialog" aria-modal="true" style="max-width:760px;width:96%"><h3>${I18N.t("app.planoCardHtml.cp_animatic_titulo")}</h3>
      <p class="estado-linea cp-animatic-estado">${I18N.t("app.planoCardHtml.cp_animatic_preparando")}</p><div class="cp-animatic-cuerpo"></div>
      <div class="modal-acciones"><button type="button" class="mini-btn" data-cerrar>${I18N.t("app.planoCardHtml.cp_cerrar")}</button></div></div>`;
    document.body.appendChild(velo);
    velo.querySelector("[data-cerrar]").addEventListener("click", () => velo.remove());
    try {
      const d = await api(`${base()}/animatic`, json("POST", {}));
      velo.querySelector(".cp-animatic-estado").textContent = I18N.t("app.planoCardHtml.cp_animatic_listo", { n: d.orden.length, s: Number(d.total_s).toFixed(1), v: d.con_voz.length });
      velo.querySelector(".cp-animatic-cuerpo").innerHTML = `<video class="cp-animatic-video" controls autoplay src="${esc(d.url)}?t=${Date.now()}"></video>
        <ol class="cp-animatic-orden">${d.orden.map((k) => `<li data-clave="${esc(k)}">${esc(k)} · ${Number(d.duraciones[k]).toFixed(1)} s${d.con_voz.includes(k) ? " ♪" : ""}</li>`).join("")}</ol>`;
    } catch (err) { velo.querySelector(".cp-animatic-estado").textContent = err.message; }
  }

  // ── Carga por proyecto ──────────────────────────────────────────────────────────────────────────────────────────────────────
  async function alPintarGaleria() {
    if (!document.getElementById("cine-pasos")) montar();
    if (hayProyecto() && proyectoCargado !== cineProyecto) {
      proyectoCargado = cineProyecto;
      ajustesAbiertos = null;
      const proyecto = cineProyecto;
      estado = null;
      Object.assign(ui, { paso: "storyboard", modelos: {}, formato: "normal", idioma: "auto" });
      try {
        const d = await api(`${base()}/cine-ui`);       // el paso sale de lo que YA existe en el proyecto (o el guardado, si sigue desbloqueado)
        if (proyecto !== cineProyecto) return;
        Object.assign(ui, { paso: d.paso, modelos: d.modelos || {}, formato: d.formato || "normal", idioma: d.idioma || "auto" });
      } catch (e) { /* proyecto sin datos: empieza por el storyboard */ }
    } else if (!hayProyecto()) { proyectoCargado = null; estado = null; storyboardAbierto = null; ui.paso = "storyboard"; }   // «_sueltos»: formulario de plano único + galería, nunca el paso del proyecto anterior
    const proyectoAhora = cineProyecto;
    await recargarEstado();
    if (proyectoAhora !== cineProyecto) return;
    empezarPorElGuion();
    aplicarPaso();
  }

  // 1.35.1: un proyecto sin storyboard SIEMPRE empieza por el guion. «JSON (avanzado)» se abre cuando ya hay algo que ver y editar: nunca
  // un JSON vacío pidiendo que se pegue (aunque la última pestaña usada fuera esa).
  function empezarPorElGuion() {
    const pestana = document.querySelector('.modo-toggle .tab-btn[data-modo="storyboard"]');
    if (!pestana || cineProyecto === "_sueltos") return;
    const sinStoryboard = !hayProyecto() || (!!estado && !estado.total);
    pestana.disabled = sinStoryboard;
    pestana.title = sinStoryboard ? I18N.t("app.planoCardHtml.cp_json_despues") : "";
    if (!sinStoryboard || cineModo !== "storyboard") return;
    cineModo = "guion";
    document.querySelectorAll(".modo-toggle .tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.modo === "guion"));
    fijarRutaDe("cine", ["cine", cineModo, cineProyecto], { reemplazar: true });
    renderPanelCine();
  }

  let temporizadorRefrescar = null;
  const refrescarPronto = () => { clearTimeout(temporizadorRefrescar); temporizadorRefrescar = setTimeout(refrescarPrincipal, 120); };

  return { montar, alPintarGaleria, irAPaso, modeloVideoDefecto, recargarEstado, refrescarPrincipal: refrescarPronto, estado: () => ({ ...ui }), pasos: PASOS };
})();
window.CinePasos = CinePasos;
