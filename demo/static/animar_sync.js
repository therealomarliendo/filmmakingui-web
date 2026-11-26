/*
 * «Animar» unificado con audio (1.33.6): un solo panel por plano, sin ventana emergente.
 *
 * Vive DENTRO del panel «Animar» de la tarjeta del plano (el mismo de siempre) y se activa con la casilla «Sincronizar labios»:
 *   - método «Animar y luego sincronizar» (por defecto): 1) vídeo con el modelo elegido y el movimiento + la actuación; 2) lip-sync vídeo→vídeo
 *     sobre ESE clip con el audio del plano. Coste de los dos pasos sumado, antes de gastar.
 *   - método «Avatar directo (imagen + audio)»: solo primeros planos sin efectos; ignora el movimiento.
 *   - audio del plano: voz generada del diálogo o tramo (inicio–fin) de una canción de la biblioteca del proyecto, con previsualización.
 *   - «Sincronizar labios» en una toma ya animada: solo el paso 2 (no se regenera el vídeo).
 * El texto del diálogo o de la letra NUNCA va en el prompt de vídeo (lo garantiza el servidor); aquí solo se enseña lo que se enviará.
 */
const AnimarSync = (() => {
  "use strict";

  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => (v == null ? "?" : `$${Number(v).toFixed(2)}`);
  const KLING4 = "kling-video/v4.0/image-to-video";

  async function api(url, opciones = {}) {
    const r = await fetch(url, opciones);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) {
      const det = d?.detail;
      throw new Error(typeof det === "string" ? det : (Array.isArray(det) ? det.map((x) => x.msg).join("; ") : `HTTP ${r.status}`));
    }
    return d;
  }
  const json = (m, c) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) });
  const rutaPlano = (proyecto, escena, plano) => `/api/proyectos/${encodeURIComponent(proyecto)}/escenas/${encodeURIComponent(escena)}/planos/${encodeURIComponent(plano)}`;

  // HTML del bloque (oculto hasta marcar «Sincronizar labios»). Va dentro de .animar-panel.
  function html() {
    return `
      <div class="animar-sync hidden" data-animar-sync>
        <p class="ayuda-campo as-solo-nota hidden"></p>
        <label class="campo-t as-solo-oculto"><span class="etiqueta-campo">${I18N.t("app.planoCardHtml.as_metodo")}</span>
          <select class="as-metodo">
            <option value="animar_y_sincronizar">${I18N.t("app.planoCardHtml.as_metodo_dos_pasos")}</option>
            <option value="avatar_directo">${I18N.t("app.planoCardHtml.as_metodo_avatar")}</option>
          </select></label>
        <p class="ayuda-campo as-aviso-avatar hidden">${I18N.t("app.planoCardHtml.as_aviso_avatar")}</p>
        <label class="campo-t as-solo-oculto as-bloque-actuacion"><span class="etiqueta-campo">${I18N.t("app.planoCardHtml.as_actuacion")}</span>
          <textarea class="as-actuacion" rows="2" placeholder="${esc(I18N.t("app.planoCardHtml.as_actuacion_ejemplo"))}"></textarea></label>
        <label class="check-linea as-solo-oculto as-bloque-cancion"><input type="checkbox" class="as-cancion"> ${I18N.t("app.planoCardHtml.as_es_cancion")}</label>
        <fieldset class="as-audio">
          <legend>${I18N.t("app.planoCardHtml.as_audio")}</legend>
          <div class="as-audio-actual"><span class="ayuda-campo as-audio-info"></span></div>
          <div class="ls-fila">
            <button type="button" class="mini-btn as-voz hidden">${I18N.t("app.planoCardHtml.as_generar_voz")}</button>
            <label class="mini-btn">${I18N.t("app.planoCardHtml.as_subir_cancion")}<input type="file" class="as-subir" accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac" hidden></label>
            <select class="as-biblioteca" aria-label="${esc(I18N.t("app.planoCardHtml.as_cancion"))}"><option value="">${esc(I18N.t("app.planoCardHtml.as_cancion_elegir"))}</option></select>
          </div>
          <div class="ls-fila as-tramo hidden">
            <label class="mt-campo"><span>${I18N.t("app.planoCardHtml.as_desde")}</span><input type="number" class="as-ini" min="0" step="any" value="0"></label>
            <label class="mt-campo"><span>${I18N.t("app.planoCardHtml.as_hasta")}</span><input type="number" class="as-fin" min="0" step="any"></label>
            <button type="button" class="mini-btn as-asignar">${I18N.t("app.planoCardHtml.as_asignar_tramo")}</button>
          </div>
          <audio class="as-previa hidden" controls preload="metadata"></audio>
          <p class="estado-linea as-audio-estado"></p>
        </fieldset>
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.planoCardHtml.as_modelo_lipsync")}</span><select class="as-modelo-ls"></select></label>
        <div class="as-avisos"></div>
        <details class="as-prompt-det as-solo-oculto"><summary>${I18N.t("app.planoCardHtml.as_prompt_enviado")}</summary>
          <pre class="as-prompt"></pre><p class="ayuda-campo as-negativo"></p></details>
        <p class="estado-linea as-coste" role="status"><strong></strong></p>
      </div>`;
  }

  let catalogoLs = null;
  async function cargarCatalogo() {
    catalogoLs = catalogoLs || await api("/api/lipsync/modelos");
    return catalogoLs;
  }

  function conectar(card, proyecto, escena, plano, { tieneDialogo = false, enOff = false } = {}) {
    const panel = card.querySelector(".animar-panel");
    const caja = card.querySelector(".campo-animar-audio");
    const bloque = card.querySelector("[data-animar-sync]");
    if (!panel || !caja || !bloque || caja.dataset.listo) return false;
    caja.dataset.listo = "1";
    caja.dataset.sync = "1";
    const etq = card.querySelector(".animar-audio-etq");
    if (etq) etq.textContent = I18N.t("app.planoCardHtml.as_sincronizar");
    const q = (s) => bloque.querySelector(s);
    const estado = { audio: null, ultimo: 0, solo: null, biblioteca: [] };
    const base = rutaPlano(proyecto, escena, plano);
    const selModelo = () => card.querySelector(".campo-animar-modelo");
    const selRes = () => card.querySelector(".campo-animar-resolucion");

    const cuerpo = () => {
      const res = selRes()?.value || "";
      const avatar = q(".as-metodo").value === "avatar_directo";
      return {
        metodo: q(".as-metodo").value, modelo: selModelo().value, resolucion: res === NO_APLICA ? "" : res, duracion: "voz",
        movimiento_video: card.querySelector(".campo-animar-prompt").value, actuacion: q(".as-actuacion").value.trim(),
        cancion: q(".as-cancion").checked, modelo_lipsync: q(".as-modelo-ls").value || null,
        proveedor: card.querySelector(".campo-animar-proveedor")?.value || null,
        ...(estado.solo ? { toma_video_origen: estado.solo } : {}), ...(avatar ? {} : {}),
      };
    };

    const pintarAvisos = (avisos) => {
      q(".as-avisos").innerHTML = (avisos || []).map((a) => `<p class="aviso-caja as-aviso-${esc(a.codigo)}">${esc(a.mensaje)}</p>`).join("");
    };

    const refrescarCoste = async () => {
      const yo = ++estado.ultimo;
      const linea = q(".as-coste strong");
      const boton = card.querySelector('[data-accion="lanzar-animar"]');
      if (!caja.checked) return;
      boton.disabled = true;
      linea.textContent = I18N.t("app.estadoProveedores.panelAnimar.calculando");
      try {
        const d = await api(`${base}/animar-sync/estimar`, json("POST", cuerpo()));
        if (yo !== estado.ultimo) return;
        estado.plan = d;
        pintarAvisos(d.avisos);
        q(".as-prompt").textContent = d.prompt || I18N.t("app.planoCardHtml.as_sin_prompt");
        q(".as-negativo").textContent = d.negativo ? I18N.t("app.planoCardHtml.as_negativo", { v: d.negativo })
          : (d.negativo_en_prompt ? I18N.t("app.planoCardHtml.as_negativo_en_prompt", { v: d.negativo_deseado || "" }) : "");
        const durCampo = card.querySelector(".campo-animar-duracion");
        if (durCampo && d.video) { durCampo.value = String(d.video.segundos); durCampo.disabled = true; }       // una sola duración: la que se cobra (la del audio)
        linea.textContent = d.video
          ? I18N.t("app.planoCardHtml.as_coste_dos_pasos", { video: usd(d.video.coste), lipsync: usd(d.lipsync.coste), total: usd(d.coste_total), seg: d.video.segundos })
          : I18N.t("app.planoCardHtml.as_coste_un_paso", { total: usd(d.coste_total), modelo: d.lipsync.nombre });
        if (!d.coste_conocido) linea.textContent += " " + I18N.t("app.planoCardHtml.as_coste_aprox");
        boton.disabled = false;
      } catch (err) {
        if (yo !== estado.ultimo) return;
        estado.plan = null;
        pintarAvisos([]);
        q(".as-prompt").textContent = "";
        linea.textContent = err.message;
      }
    };
    let temporizador = null;
    const pedirCoste = () => { clearTimeout(temporizador); temporizador = setTimeout(refrescarCoste, 250); };

    const pintarAudio = async () => {
      let a = null;
      try { a = (await api(`${base}/audio`)).audio; } catch (e) { a = null; }
      estado.audio = a;
      const cont = q(".as-audio-actual");
      cont.querySelector("audio")?.remove();
      const info = q(".as-audio-info");
      if (!a) { info.textContent = I18N.t("app.planoCardHtml.as_sin_audio"); return; }
      const tramo = a.tramo ? I18N.t("app.planoCardHtml.as_tramo_info", { ini: a.tramo.inicio, fin: a.tramo.fin, origen: a.tramo.origen }) : (a.es_voz ? I18N.t("app.planoCardHtml.as_voz_generada") : "");
      info.textContent = I18N.t("app.planoCardHtml.as_audio_info", { dur: Number(a.duracion || 0).toFixed(1), v: tramo });
      cont.insertAdjacentHTML("afterbegin", `<audio controls preload="none" src="${esc(a.url)}"></audio>`);
    };

    const cargarBiblioteca = async () => {
      try { estado.biblioteca = await api(`/api/lipsync/audios?proyecto=${encodeURIComponent(proyecto)}`); } catch (e) { estado.biblioteca = []; }
      const sel = q(".as-biblioteca");
      sel.innerHTML = `<option value="">${esc(I18N.t("app.planoCardHtml.as_cancion_elegir"))}</option>` + estado.biblioteca.map((x, i) =>
        `<option value="${i}">${esc((x.nombre || x.url.split("/").pop()))} · ${Number(x.duracion || 0).toFixed(0)} s</option>`).join("");
    };

    const previa = () => {
      const x = estado.biblioteca[Number(q(".as-biblioteca").value)];
      const aud = q(".as-previa");
      if (!x) { aud.classList.add("hidden"); q(".as-tramo").classList.add("hidden"); return; }
      const ini = Number(q(".as-ini").value) || 0, fin = Number(q(".as-fin").value) || x.duracion;
      q(".as-tramo").classList.remove("hidden");
      aud.classList.remove("hidden");
      const fuente = `${x.url}#t=${ini},${fin}`;
      if (aud.dataset.fuente !== fuente) { aud.dataset.fuente = fuente; aud.src = fuente; }
    };

    q(".as-biblioteca").addEventListener("change", () => {
      const x = estado.biblioteca[Number(q(".as-biblioteca").value)];
      if (x) { q(".as-ini").value = 0; q(".as-fin").value = Math.min(Number(x.duracion || 10), 10).toFixed(1); }
      previa();
    });
    [q(".as-ini"), q(".as-fin")].forEach((el) => el.addEventListener("input", previa));

    q(".as-subir").addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const est = q(".as-audio-estado");
      est.textContent = I18N.t("app.planoCardHtml.as_subiendo");
      try {
        const fd = new FormData();
        fd.append("archivo", f);
        fd.append("proyecto", proyecto);
        const r = await fetch("/api/lipsync/audio", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
        await cargarBiblioteca();
        const i = estado.biblioteca.findIndex((x) => x.url === d.url);
        q(".as-biblioteca").value = String(Math.max(i, 0));
        q(".as-biblioteca").dispatchEvent(new Event("change"));
        est.textContent = I18N.t("app.planoCardHtml.as_subido");
      } catch (err) { est.textContent = err.message; }
      e.target.value = "";
    });

    q(".as-asignar").addEventListener("click", async (e) => {
      const boton = e.currentTarget;
      const x = estado.biblioteca[Number(q(".as-biblioteca").value)];
      if (!x || boton.disabled) return;
      boton.disabled = true;
      const est = q(".as-audio-estado");
      try {
        await api(`${base}/audio-tramo`, json("POST", { url: x.url, inicio: Number(q(".as-ini").value) || 0, fin: Number(q(".as-fin").value) || null }));
        est.textContent = I18N.t("app.planoCardHtml.as_tramo_asignado");
        q(".as-cancion").checked = true;
        await pintarAudio();
        pedirCoste();
      } catch (err) { est.textContent = err.message; } finally { boton.disabled = false; }
    });

    const botonVoz = q(".as-voz");
    botonVoz.classList.toggle("hidden", !tieneDialogo);
    botonVoz.addEventListener("click", async () => {
      if (botonVoz.disabled || typeof Dialogos === "undefined") return;
      botonVoz.disabled = true;
      try {
        await Dialogos.generarVoces(proyecto, [`${escena}/${plano}`]);
        await pintarAudio();
        pedirCoste();
      } catch (err) { q(".as-audio-estado").textContent = err.message; } finally { botonVoz.disabled = false; }
    });

    q(".as-metodo").addEventListener("change", () => {
      const avatar = q(".as-metodo").value === "avatar_directo";
      q(".as-aviso-avatar").classList.toggle("hidden", !avatar);
      cargarModelosLs();
      pedirCoste();
    });
    const cargarModelosLs = async () => {
      const cat = await cargarCatalogo();
      const tipo = q(".as-metodo").value === "avatar_directo" ? "A" : "B";
      const sel = q(".as-modelo-ls");
      const anterior = sel.value;
      const lista = cat.modelos.filter((m) => m.tipo === tipo);
      sel.innerHTML = lista.map((m) => `<option value="${m.id}">${esc(m.nombre)}${m.precio_texto ? ` · ${esc(m.precio_texto)}` : ""}</option>`).join("");
      sel.value = lista.some((m) => m.id === anterior) ? anterior : cat.defecto[tipo];
    };

    // Cualquier cambio del panel recalcula el prompt y el coste.
    [q(".as-actuacion"), q(".as-cancion"), q(".as-modelo-ls")].forEach((el) => el.addEventListener("input", pedirCoste));
    panel.addEventListener("input", (e) => { if (caja.checked && e.target.closest(".campo-animar-prompt, .campo-animar-modelo, .campo-animar-resolucion, .hg-extras")) pedirCoste(); });
    panel.addEventListener("change", (e) => { if (caja.checked && e.target.closest(".campo-animar-modelo, .campo-animar-resolucion, .campo-animar-proveedor, .hg-extras")) pedirCoste(); });

    const aplicar = async () => {
      const con = caja.checked;
      bloque.classList.toggle("hidden", !con);
      const dur = card.querySelector(".campo-animar-duracion");
      if (dur) { dur.disabled = con; dur.title = con ? I18N.t("app.planoCardHtml.as_duracion_audio") : ""; }
      if (!con && dur) { ajustarDuracionPanel(panel, selModelo().value); dur.dispatchEvent(new Event("input", { bubbles: true })); }     // vuelve a mandar el campo y el coste lo usa
      if (!con) { estado.solo = null; panel.classList.remove("as-solo"); card.querySelector('[data-accion="lanzar-animar"]').disabled = false; return; }
      // Kling 4.0 es el modelo por defecto del paso 1 (si el usuario no eligió otro a mano).
      const sm = selModelo();
      if (sm && !sm.dataset.tocado && hgEstadoCine?.configurada && [...sm.options].some((o) => o.value === KLING4)) { sm.value = KLING4; actualizarSelectResolucion(selRes(), KLING4); }
      await Promise.all([pintarAudio(), cargarBiblioteca(), cargarModelosLs()]);
      refrescarCoste();
    };
    selModelo()?.addEventListener("change", () => { selModelo().dataset.tocado = "1"; });
    caja.addEventListener("change", aplicar);
    // Por defecto marcada si habla un personaje visible; con voz en off (narrador) queda sin marcar (la voz va como pista de audio y se anima normal).
    caja.checked = tieneDialogo && !enOff;
    // Un plano con un tramo de canción asignado (o con audio y sin diálogo) también sale con los labios sincronizados.
    api(`${base}/audio`).then((d) => { if (d.audio && !caja.checked && (d.audio.tramo || !tieneDialogo)) { caja.checked = true; aplicar(); } }).catch(() => {});
    aplicar();
    bloque._sincronizarToma = (numero) => {
      estado.solo = numero;
      caja.checked = true;
      panel.classList.remove("hidden");
      panel.classList.add("as-solo");
      const nota = q(".as-solo-nota");
      nota.classList.remove("hidden");
      nota.textContent = I18N.t("app.planoCardHtml.as_solo_nota", { n: numero });
      aplicar().then(() => { card.querySelector('[data-accion="lanzar-animar"]').textContent = I18N.t("app.planoCardHtml.as_boton_sincronizar"); });
      panel.scrollIntoView?.({ block: "nearest" });
    };
    bloque._plan = () => estado.plan;
    bloque._cuerpo = cuerpo;
    return true;
  }

  // «Generar vídeo» con la casilla marcada: dos pasos encadenados con el coste de los dos y una sola confirmación.
  async function lanzar(card, proyecto, escena, plano) {
    const bloque = card.querySelector("[data-animar-sync]");
    const boton = card.querySelector('[data-accion="lanzar-animar"]');
    const estadoEl = card.querySelector(".animar-panel > .estado-linea");
    if (!bloque?._cuerpo || boton.disabled) return;
    boton.disabled = true;
    let quitarCarga = () => {};
    try {
      const cuerpo = bloque._cuerpo();
      const base = rutaPlano(proyecto, escena, plano);
      const plan = await api(`${base}/animar-sync/estimar`, json("POST", cuerpo));
      const sinTexto = (plan.avisos || []).some((a) => a.codigo === "texto_en_imagen");
      if (sinTexto && !await confirmarAccion(I18N.t("app.planoCardHtml.as_confirmar_texto"), { titulo: I18N.t("app.planoCardHtml.as_confirmar_texto_titulo"), confirmar: I18N.t("app.planoCardHtml.as_confirmar_texto_seguir"), cancelar: I18N.t("app.planoCardHtml.as_confirmar_texto_cancelar"), tipo: "neutro" })) { boton.disabled = false; return; }
      const mensaje = plan.video
        ? I18N.t("app.planoCardHtml.as_confirmar_dos_pasos", { escena, plano, modelo: plan.video.modelo, seg: plan.video.segundos, lipsync: plan.lipsync.nombre, video: usd(plan.video.coste), ls: usd(plan.lipsync.coste), total: textoCosteGasto(plan.coste_total) })
        : I18N.t("app.planoCardHtml.as_confirmar_un_paso", { escena, plano, modelo: plan.lipsync.nombre, total: textoCosteGasto(plan.coste_total) });
      if (!await confirmarGasto(mensaje, plan.coste_total, plan.video ? proveedorDeModelo(plan.video.modelo) : "fal")) { boton.disabled = false; return; }
      estadoEl.textContent = I18N.t("app.lanzarAnimarPlano.lanzando");
      const r = await api(`${base}/animar-sync`, json("POST", { ...cuerpo, coste_aprobado: plan.coste_total }));
      estadoEl.textContent = I18N.t("app.lanzarAnimarPlano.procesando");
      quitarCarga = marcarTomaCargando(card, "video");
      await esperarJob(r.job_id, I18N.t("app.planoCardHtml.as_etiqueta_job", { escena, plano }), { estimadoMs: plan.video && /^kling-video\//.test(plan.video.modelo) ? 5 * 60000 : 0 });
      estadoEl.textContent = "";
      await refrescarGaleriaSelectivo({ planos: [{ escenaId: escena, planoId: plano }] });
    } catch (err) {
      quitarCarga();
      estadoEl.textContent = I18N.t("app.lanzarAnimarPlano.error", { message: err.message });
      // Si el vídeo del paso 1 se generó pero falló el paso 2, esa toma ya existe: se refresca para verla.
      refrescarGaleriaSelectivo({ planos: [{ escenaId: escena, planoId: plano }] }).catch(() => {});
      boton.disabled = false;
    }
  }

  // «Sincronizar labios» sobre una toma de vídeo ya hecha (desde el visor): abre el MISMO panel en modo «solo paso 2».
  function sincronizarToma(card, numero) {
    const bloque = card?.querySelector("[data-animar-sync]");
    if (!bloque?._sincronizarToma) return false;
    bloque._sincronizarToma(numero);
    return true;
  }

  return { html, conectar, lanzar, sincronizarToma };
})();
window.AnimarSync = AnimarSync;
