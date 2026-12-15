/*
 * «Movimiento de cámara» (1.36.4), dentro del panel «Animar» del plano (Cine) y de cada segmento (Secuencia).
 * Con MiniMax H3 Max y un movimiento distinto de «Fija» se envían las matrices de core/camara_trayectorias; con otro modelo se anima como siempre.
 * Nada de aquí gasta: el coste se confirma en «Lanzar» (Cine) o al generar el segmento (Secuencia).
 */
const Camara = (() => {
  "use strict";

  const MODELO = "h3-max";
  const PRESETS = ["fija", "dolly_in", "travelling_lateral", "orbita_180", "grua", "mano"];
  const LENTES = [24, 35, 50, 85];
  const ENCUADRES = ["general", "medio", "primer_plano"];
  const RESOLUCIONES = [["480p", 0.05], ["768p", 0.08], ["1080p", 0.16]];
  const INTENSIDADES = [0.5, 0.75, 1, 1.25];
  const tx = (k, v) => I18N.t(`app.planoCardHtml.cam_${k}`, v);
  const opciones = (lista, elegida, texto) => lista.map((v) => `<option value="${v}"${String(v) === String(elegida) ? " selected" : ""}>${escapeHtml(texto(v))}</option>`).join("");
  const rutaPlano = (proyecto, escena, plano) => `/api/proyectos/${encodeURIComponent(proyecto)}/escenas/${encodeURIComponent(escena)}/planos/${encodeURIComponent(plano)}`;

  async function api(url, metodo = "GET", cuerpo) {
    const r = await fetch(url, cuerpo === undefined ? { method: metodo } : { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) throw new Error(typeof d?.detail === "string" ? d.detail : `HTTP ${r.status}`);
    return d;
  }

  function selectoresHtml(c) {
    return `
      <label class="campo-t"><span class="etiqueta-campo">${tx("movimiento")}</span>
        <select class="cam-preset">${opciones(PRESETS, c.preset || "fija", (v) => tx(`p_${v}`))}</select></label>
      <div class="cam-ajustes">
        <label class="campo-t"><span class="etiqueta-campo">${tx("intensidad")}</span>
          <select class="cam-intensidad">${opciones(INTENSIDADES, c.intensidad ?? 1, (v) => `${Math.round(v * 100)} %`)}</select></label>
        <label class="campo-t"><span class="etiqueta-campo">${tx("lente")}</span>
          <select class="cam-lente">${opciones(LENTES, c.lente_mm || 35, (v) => `${v} mm`)}</select></label>
        <label class="campo-t"><span class="etiqueta-campo">${tx("encuadre")}</span>
          <select class="cam-encuadre">${opciones(ENCUADRES, c.encuadre || "medio", (v) => tx(`e_${v}`))}</select></label>
      </div>`;
  }

  function leer(caja) {
    return {
      preset: caja.querySelector(".cam-preset").value,
      intensidad: Number(caja.querySelector(".cam-intensidad").value),
      lente_mm: Number(caja.querySelector(".cam-lente").value),
      encuadre: caja.querySelector(".cam-encuadre").value,
      camina_m: Number(caja.dataset.camina || 0),
    };
  }

  // ── Cine ───────────────────────────────────────────────────────────────────

  function html() {
    return `
      <div class="camara-bloque" data-camara>
        ${selectoresHtml({})}
        <p class="ayuda-campo cam-motivo"></p>
        <div class="cam-activa hidden">
          <label class="campo-t"><span class="etiqueta-campo">${tx("resolucion")}</span>
            <select class="cam-resolucion">${opciones(RESOLUCIONES.map((r) => r[0]), "768p", (v) => v)}</select></label>
          <p class="ayuda-campo cam-coste"></p>
          <button type="button" class="mini-btn cam-previz hidden">${tx("previz")}</button>
          <video class="cam-video hidden" controls muted loop playsinline></video>
        </div>
        <button type="button" class="mini-btn btn-gasto cam-cara hidden">${tx("revisar_cara")}</button>
        <p class="ayuda-campo cam-otro-modelo hidden">${tx("solo_h3")} <button type="button" class="mini-btn cam-usar-h3">${tx("usar_h3")}</button></p>
        <p class="estado-linea cam-estado"></p>
      </div>`;
  }

  const bloque = (panel) => panel?.querySelector("[data-camara]");
  const modeloDe = (panel) => panel.querySelector(".campo-animar-modelo")?.value;
  const segundosDe = (panel) => panel.querySelector(".campo-animar-duracion").value.trim() || "5";

  // ¿Se enviará la trayectoria? Solo con H3 Max y un movimiento distinto de «Fija».
  function activa(panel) {
    const caja = bloque(panel);
    return !!caja && modeloDe(panel) === MODELO && caja.querySelector(".cam-preset").value !== "fija";
  }

  function datos(panel) {
    return activa(panel) ? { ...leer(bloque(panel)), resolucion: bloque(panel).querySelector(".cam-resolucion").value } : null;
  }

  async function pintar(panel) {
    const caja = bloque(panel);
    if (!caja) return;
    const con = activa(panel);
    const elegido = caja.querySelector(".cam-preset").value !== "fija";
    caja.querySelector(".cam-activa").classList.toggle("hidden", !con);
    caja.querySelector(".cam-otro-modelo").classList.toggle("hidden", !elegido || con);
    // Con trayectoria mandan la resolución y el coste de este bloque: se ocultan los genéricos para no enseñar dos cifras.
    panel.querySelector(".campo-animar-resolucion")?.classList.toggle("hidden", con);
    panel.querySelector(".costo-estimado")?.classList.toggle("hidden", con);
    caja.querySelector(".cam-estado").textContent = "";
    if (!con) return;
    const coste = caja.querySelector(".cam-coste");
    const turno = (caja._turno = (caja._turno || 0) + 1);
    try {
      const e = await api(`${caja.dataset.ruta}/camara/estimar`, "POST", { camara: datos(panel), duracion: segundosDe(panel) });
      if (turno !== caja._turno) return;
      coste.textContent = tx("coste", { coste: fmtUsd(e.coste), segundos: e.duracion, resolucion: e.resolucion });
      if (!e.listo) caja.querySelector(".cam-estado").textContent = e.falta;
    } catch (err) {
      if (turno === caja._turno) { coste.textContent = ""; caja.querySelector(".cam-estado").textContent = err.message; }
    }
  }

  // 1.36.5: rellena el bloque con la propuesta del plano (cámara, modelo y resolución) y dice por qué.
  function aplicar(panel, propuesta, preseleccion) {
    const caja = bloque(panel);
    const c = propuesta?.camara || preseleccion;
    caja.dataset.camina = c.camina_m || 0;
    caja.querySelector(".cam-preset").value = c.preset;
    const i = Number(c.intensidad ?? 1);
    caja.querySelector(".cam-intensidad").value = String(INTENSIDADES.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a)));
    if (c.lente_mm) caja.querySelector(".cam-lente").value = String(c.lente_mm);
    if (c.encuadre) caja.querySelector(".cam-encuadre").value = c.encuadre;
    caja.querySelector(".cam-motivo").textContent = propuesta ? propuesta.motivo : "";
    caja.querySelector(".cam-cara").classList.toggle("hidden", !propuesta?.cara);
    if (!propuesta?.modelo) return;                 // diálogo o audio: se queda con su modelo
    if (propuesta.modelo === MODELO) caja.querySelector(".cam-resolucion").value = propuesta.resolucion;
    const select = panel.querySelector(".campo-animar-modelo");
    if (!select || ![...select.options].some((o) => o.value === propuesta.modelo)) return;
    select.dataset.camAuto = select.dataset.cpModelo = select.dataset.tocado = "1";
    select.value = propuesta.modelo;
    select.dataset.camPoniendo = "1";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    delete select.dataset.camPoniendo;
  }

  // Cambió el movimiento a mano: se recuerda para este plano y se elige el modelo que corresponde.
  async function elegir(panel) {
    const caja = bloque(panel);
    try {
      const d = await api(`${caja.dataset.ruta}/camara`, "PUT", { camara: { ...leer(caja), resolucion: caja.querySelector(".cam-resolucion").value } });
      aplicar(panel, d.propuesta, leer(caja));
    } catch (err) {
      caja.querySelector(".cam-estado").textContent = err.message;
    }
    pintar(panel);
  }

  // Cuando el bloque se ve por primera vez: preselección desde el «movimiento» del JSON y botón de Blender si está instalado.
  async function cargar(caja) {
    const panel = caja.closest(".animar-panel");
    const card = caja.closest(".plano-card");
    const seccion = caja.closest(".escena-seccion");
    if (!panel || !card || !seccion) return;
    caja.dataset.ruta = rutaPlano(cineProyecto, seccion.dataset.escena, card.dataset.plano);
    if (!caja.dataset.cargada) {
      caja.dataset.cargada = "1";
      try {
        const d = await api(`${caja.dataset.ruta}/camara`);
        if (!d?.preseleccion) return;                // demo de la web: sin servidor no hay preselección
        aplicar(panel, d.propuesta, d.preseleccion);
        caja.querySelector(".cam-previz").classList.toggle("hidden", !d.blender);
      } catch (err) {
        delete caja.dataset.cargada;
        caja.querySelector(".cam-estado").textContent = err.message;
        return;
      }
    }
    await pintar(panel);
  }

  const alVerse = new IntersectionObserver((entradas) => entradas.forEach((e) => { if (e.isIntersecting) cargar(e.target); }));
  const vigilar = (nodo) => nodo.querySelectorAll?.("[data-camara]").forEach((c) => alVerse.observe(c));
  new MutationObserver((cambios) => cambios.forEach((m) => m.addedNodes.forEach(vigilar))).observe(document.documentElement, { childList: true, subtree: true });

  // Antes de gastar (Cine): vuelve a estimar en el servidor y exige las referencias. Devuelve {camara, coste} o lanza.
  async function preparar(panel) {
    if (!activa(panel)) return null;
    if (panel.querySelector(".campo-animar-audio:checked")) throw new Error(tx("sin_audio"));
    const camara = datos(panel);
    const e = await api(`${bloque(panel).dataset.ruta}/camara/estimar`, "POST", { camara, duracion: segundosDe(panel) });
    if (!e.listo) throw new Error(e.falta);
    return { camara, coste: e.coste, segundos: e.duracion, resolucion: e.resolucion, nombre: tx(`p_${camara.preset}`) };
  }

  async function previsualizar(panel, boton) {
    const caja = bloque(panel);
    const estado = caja.querySelector(".cam-estado");
    boton.disabled = true;
    estado.textContent = tx("previz_en_curso");
    try {
      const d = await api(`${caja.dataset.ruta}/camara/previz`, "POST", { camara: datos(panel), duracion: segundosDe(panel) });
      const video = caja.querySelector(".cam-video");
      video.src = d.video_url;
      video.classList.remove("hidden");
      video.play().catch(() => {});
      estado.textContent = tx("previz_listo");
    } catch (err) {
      estado.textContent = err.message;
    }
    boton.disabled = false;
  }

  // Revisión opcional de la cara con visión: de pago, con el coste a la vista antes.
  async function revisarCara(caja, boton) {
    const url = caja.dataset.ruta + "/revisar-cara";
    const estado = caja.querySelector(".cam-estado");
    boton.disabled = true;
    try {
      const e = await api(url);
      if (e.aviso) estado.textContent = e.aviso;
      else if (await confirmarGasto(tx("revisar_cara_confirmar", { coste: fmtUsd(e.coste) }), e.coste, "anthropic")) {
        estado.textContent = tx("revisando");
        const r = await api(url, "POST", { confirmado: true });
        estado.textContent = r.estado === "ok" ? tx("cara_bien") : r.detalle;
      }
    } catch (err) {
      estado.textContent = err.message;
    }
    boton.disabled = false;
  }

  // ── Secuencia (por segmento) ───────────────────────────────────────────────

  function segmentoHtml(secuencia, seg, bloqueado) {
    if (secuencia.modelo !== MODELO || secuencia.modo === "fotogramas") return "";
    const c = seg.camara || {};
    return `<fieldset class="camara-segmento" data-camara-seg="${seg.n}" data-id="${escapeHtml(secuencia.id)}" data-camina="${c.camina_m || 0}" ${bloqueado ? "disabled" : ""}>
      ${selectoresHtml(c)}<p class="estado-linea cam-estado"></p></fieldset>`;
  }

  document.addEventListener("change", async (ev) => {
    const seg = ev.target.closest?.("[data-camara-seg]");
    if (seg) {
      const estado = seg.querySelector(".cam-estado");
      try {
        await api(`/api/continuas/${encodeURIComponent(seg.dataset.id)}/segmentos/${seg.dataset.camaraSeg}/camara`, "PUT", { camara: leer(seg) });
        estado.textContent = tx("guardado");
      } catch (err) {
        estado.textContent = err.message;
      }
      return;
    }
    if (ev.target.matches?.(".cam-preset, .cam-intensidad, .cam-lente, .cam-encuadre, .cam-resolucion, .campo-animar-modelo, .campo-animar-duracion")) {
      const panel = ev.target.closest(".animar-panel") || ev.target.closest(".modal-app")?.querySelector(".animar-panel");
      if (!panel || !bloque(panel)?.dataset.ruta) return;
      if (ev.target.matches(".cam-preset, .cam-intensidad, .cam-lente, .cam-encuadre, .cam-resolucion")) elegir(panel);
      else pintar(panel);
    }
  });

  document.addEventListener("click", (ev) => {
    const previz = ev.target.closest?.(".cam-previz");
    if (previz) previsualizar(previz.closest(".animar-panel"), previz);
    const cara = ev.target.closest?.(".cam-cara");
    if (cara) revisarCara(cara.closest("[data-camara]"), cara);
    const usar = ev.target.closest?.(".cam-usar-h3");
    if (usar) {
      const select = usar.closest(".animar-panel").querySelector(".campo-animar-modelo");
      select.value = MODELO;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  return { html, preparar, activa, segmentoHtml, avisoSinAudio: () => tx("sin_audio"), nombre: (p) => tx(`p_${p}`) };
})();
