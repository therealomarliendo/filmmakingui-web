/*
 * Vídeo con audio y lip-sync (Tanda 2, fase 3).
 *
 * - Lipsync.abrir({ modo, imagenUrl | videoUrl, proyecto, escena, plano }): diálogo
 *   «Audio de referencia» + modelo + coste + generar. Vía A (imagen + audio) y
 *   vía B (vídeo + audio). Un audio largo se recorta o se divide en tramos; cada
 *   tramo es un vídeo (toma nueva), enviable a Montaje en orden.
 * - Lipsync.botonHtml(url, ctx) / botonFlotante(url): «Aplicar lip-sync» en cualquier
 *   resultado de vídeo.
 * - Lipsync.alPintarGaleria(proyecto): chips con el audio de cada plano.
 *
 * Los originales nunca se tocan y siempre sale una toma nueva. Coste visible,
 * confirmación según el umbral de Ajustes y botón desactivado mientras envía.
 */
const Lipsync = (() => {
  "use strict";

  const RE_VIDEO = /^\/media\/salidas\/[^?#]*\.(mp4|mov|webm|m4v)([?#]|$)/i;
  const ICONO = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/></svg>`;
  const esc = (s) => escapeHtml(String(s ?? ""));
  const limpia = (u) => String(u || "").split("#")[0];

  async function api(url, opciones = {}) {
    const r = await fetch(url, opciones);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) {
      const det = d?.detail;
      throw new Error(typeof det === "string" ? det : (Array.isArray(det) ? det.map((x) => x.msg).join("; ") : `${r.status}`));
    }
    return d;
  }
  const json = (m, c) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) });

  const fmt = (s) => `${Number(s).toFixed(1)} s`;
  const usd = (v) => `$${Number(v).toFixed(3)}`;

  // Avisos previos: código -> texto traducido (claves literales).
  function textoAviso(a) {
    const v = a.vars || {};
    switch (a.codigo) {
      case "filtro_caras": return I18N.t("lipsync.aviso_filtro_caras", v);
      case "varios_personajes": return I18N.t("lipsync.aviso_varios_personajes", v);
      case "limite_sin_confirmar": return I18N.t("lipsync.aviso_limite_sin_confirmar", v);
      case "duraciones_distintas": return I18N.t("lipsync.aviso_duraciones_distintas", v);
      case "espanol_sin_verificar": return I18N.t("lipsync.aviso_espanol_sin_verificar", v);
      default: return a.codigo;
    }
  }

  const nombresSync = () => ({
    cut_off: I18N.t("lipsync.sync_cut_off"), loop: I18N.t("lipsync.sync_loop"), bounce: I18N.t("lipsync.sync_bounce"),
    silence: I18N.t("lipsync.sync_silence"), remap: I18N.t("lipsync.sync_remap"),
  });
  const notasModelo = () => ({
    "avatar-kling-std": I18N.t("lipsync.nota_avatar_kling_std"), "avatar-kling-pro": I18N.t("lipsync.nota_avatar_kling_pro"),
    "avatar-veed-fabric": I18N.t("lipsync.nota_avatar_veed_fabric"), "lipsync-kling": I18N.t("lipsync.nota_lipsync_kling"),
    "lipsync-sync-2": I18N.t("lipsync.nota_lipsync_sync_2"), "lipsync-sync-2-pro": I18N.t("lipsync.nota_lipsync_sync_2_pro"),
    "lipsync-veed": I18N.t("lipsync.nota_lipsync_veed"),
  });

  function esVideo(url) {
    return RE_VIDEO.test(limpia(url));
  }

  const RE_IMAGEN = /^\/media\/salidas\/[^?#]*\.(png|jpe?g|webp)([?#]|$)/i;
  const esImagen = (url) => RE_IMAGEN.test(limpia(url));

  function botonHtml(url, { escena = "", plano = "", clase = "" } = {}) {
    if (!esVideo(url)) return "";
    return `<button type="button" class="mini-btn btn-lipsync ${clase}" data-lipsync-url="${esc(limpia(url))}"
      data-lipsync-escena="${esc(escena)}" data-lipsync-plano="${esc(plano)}">${I18N.t("lipsync.aplicar")}</button>`;
  }

  function botonFlotante(url) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn-lipsync-flotante";
    b.dataset.lipsyncUrl = limpia(url);
    const etiqueta = esVideo(url) ? I18N.t("lipsync.aplicar") : I18N.t("lipsync.con_audio");
    b.title = etiqueta;
    b.setAttribute("aria-label", etiqueta);
    b.innerHTML = ICONO;
    return b;
  }

  // ── Diálogo ─────────────────────────────────────────────────
  let catalogo = null;

  async function abrir(ctx) {
    const modo = ctx.modo || (ctx.videoUrl ? "B" : "A");
    try {
      catalogo = catalogo || await api("/api/lipsync/modelos");
    } catch (err) {
      return avisar(err.message);
    }
    const modelos = catalogo.modelos.filter((m) => m.tipo === modo);
    const proyecto = ctx.proyecto && ctx.proyecto !== "_sueltos" ? ctx.proyecto : "";
    const estado = { audios: [], modelo: catalogo.defecto[modo], enviando: false, est: null, resultado: null };
    document.querySelector(".ls-velo")?.remove();
    const velo = document.createElement("div");
    velo.className = "ls-velo";
    velo.innerHTML = `
      <div class="ls-dlg" role="dialog" aria-modal="true" aria-labelledby="ls-titulo">
        <div class="ls-cab">
          <h2 id="ls-titulo">${I18N.t(modo === "A" ? "lipsync.titulo_a" : "lipsync.titulo_b")}</h2>
          <button type="button" class="tut-ayuda" data-ls="tutorial" title="${I18N.t("lipsync.ver_tutorial")}" aria-label="${I18N.t("lipsync.ver_tutorial")}">?</button>
          <button type="button" class="ls-cerrar" data-ls="cerrar" aria-label="${I18N.t("lipsync.cerrar")}">&times;</button>
        </div>
        <p class="nota-campo">${I18N.t(modo === "A" ? "lipsync.explica_a" : "lipsync.explica_b")}</p>
        <div class="ls-origen" data-sin-compartir>${modo === "A"
          ? `<img src="${esc(ctx.imagenUrl)}" alt="">` : `<video src="${esc(ctx.videoUrl)}#t=0.1" muted playsinline controls preload="metadata"></video>`}</div>

        <section class="ls-bloque" id="ls-audio" aria-label="${I18N.t("lipsync.audio_referencia")}">
          <h3>${I18N.t("lipsync.audio_referencia")}</h3>
          <div class="ls-fila">
            <label class="mini-btn ls-subir">${I18N.t("lipsync.subir_audio")}
              <input type="file" id="ls-archivo" accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac" hidden></label>
            <select id="ls-galeria" aria-label="${I18N.t("lipsync.elegir_galeria")}"><option value="">${I18N.t("lipsync.elegir_galeria")}</option></select>
            <button type="button" class="mini-btn" data-ls="generar-voz">${I18N.t("lipsync.generar_voz")}</button>
            ${modo === "B" ? `<button type="button" class="mini-btn" data-ls="doblar">${I18N.t("lipsync.doblar")}</button>` : ""}
          </div>
          <div id="ls-voz" class="hidden"></div>
          <div id="ls-doblar" class="hidden"></div>
          <div id="ls-lista"></div>
          <div class="ls-fila ls-recorte hidden" id="ls-recorte">
            <label class="mt-campo"><span>${I18N.t("lipsync.desde")}</span><input type="number" id="ls-ini" min="0" step="any" value="0"></label>
            <label class="mt-campo"><span>${I18N.t("lipsync.hasta")}</span><input type="number" id="ls-fin" min="0" step="any"></label>
            <button type="button" class="mini-btn" data-ls="recortar">${I18N.t("lipsync.recortar")}</button>
            <label class="mt-campo"><span>${I18N.t("lipsync.tramo_max")}</span><input type="number" id="ls-tramo" min="2" step="1" value="10"></label>
            <button type="button" class="mini-btn" data-ls="dividir">${I18N.t("lipsync.dividir")}</button>
          </div>
        </section>

        <section class="ls-bloque">
          <div class="ls-fila">
            <label class="mt-campo"><span>${I18N.t("lipsync.modelo")}</span><select id="ls-modelo">
              ${agruparPorGama("lipsync", modelos.map((m) => ({ id: m.id, html: `<option value="${m.id}" ${m.id === estado.modelo ? "selected" : ""}>${esc(m.nombre)}${m.precio_texto ? ` · ${esc(m.precio_texto)}` : ""}</option>` })))}</select></label>
            <label class="mt-campo hidden" id="ls-res-campo"><span>${I18N.t("lipsync.resolucion")}</span><select id="ls-res"></select></label>
            <label class="mt-campo hidden" id="ls-sync-campo"><span>${I18N.t("lipsync.si_no_coinciden")}</span><select id="ls-sync">
              ${catalogo.sync_modes.map((s) => `<option value="${s}">${nombresSync()[s]}</option>`).join("")}</select></label>
          </div>
          <div class="nota-campo" id="ls-nota-modelo"></div>
          <label class="mt-campo hidden" id="ls-prompt-campo"><span>${I18N.t("lipsync.prompt")}</span>
            <textarea id="ls-prompt" rows="2" maxlength="600" placeholder="${I18N.t("lipsync.prompt_ejemplo")}"></textarea></label>
          <label class="mt-check"><input type="checkbox" id="ls-varios"> <span>${I18N.t("lipsync.varios_personajes")}</span></label>
          ${modo === "A" && ctx.escena && ctx.plano
            ? `<label class="mt-check"><input type="checkbox" id="ls-guardar-plano" checked> <span>${I18N.t("lipsync.guardar_en_plano")}</span></label>` : ""}
        </section>

        <div class="ls-avisos" id="ls-avisos" role="status"></div>
        <p class="ls-coste" id="ls-coste" role="status"></p>
        <p class="estado-linea" id="ls-estado" role="status"></p>
        <div id="ls-resultado"></div>
        <div class="ls-acciones">
          <button type="button" class="mini-btn" data-ls="cerrar">${I18N.t("lipsync.cancelar")}</button>
          <button type="button" class="mini-btn btn-gasto" id="ls-generar" data-ls="generar" disabled>${I18N.t("lipsync.generar")}</button>
        </div>
      </div>`;
    document.body.appendChild(velo);
    const $ = (s) => velo.querySelector(s);
    const modeloActual = () => modelos.find((m) => m.id === $("#ls-modelo").value);

    let dialogoEditado = false;
    const cerrar = () => {
      document.removeEventListener("keydown", tecla);
      velo.remove();
      if (dialogoEditado && typeof cargarGaleriaCine === "function") cargarGaleriaCine();
    };
    const tecla = (e) => { if (e.key === "Escape" && !document.querySelector(".tut-caja")) { cerrar(); } };
    document.addEventListener("keydown", tecla); // burbuja: el tutorial (captura) lo detiene antes
    velo.addEventListener("mousedown", (e) => { if (e.target === velo && !estado.enviando) cerrar(); });

    const msg = (t, error = false) => { const e = $("#ls-estado"); e.textContent = t || ""; e.classList.toggle("json-error", error); };

    const MUEVE = { boca: "lipsync.mueve_boca", cara: "lipsync.mueve_cara", cabeza: "lipsync.mueve_cabeza", cuerpo: "lipsync.mueve_cuerpo" };

    function fichaModelo(m) {
      const avisoSaldo = window.FAL_SIN_SALDO ? `<p class="aviso-box">${I18N.t("lipsync.fal_sin_saldo")}</p>` : "";
      const max = m.max_audio_por_res ? Object.entries(m.max_audio_por_res).map(([r, s]) => `${r}: ${s} s`).join(" · ") : `${m.max_audio_s} s`;
      return `${avisoSaldo}<ul class="ls-ficha">
        <li><strong>${I18N.t("lipsync.ficha_precio")}</strong> ${esc(m.precio_texto)}${m.precio_confirmado ? "" : ` (${I18N.t("lipsync.precio_estimado")})`}${m.precio_minimo ? ` · ${I18N.t("lipsync.ficha_minimo", { v: usd(m.precio_minimo) })}` : ""}</li>
        <li><strong>${I18N.t("lipsync.ficha_duracion")}</strong> ${esc(max)}${m.max_confirmado ? "" : ` (${I18N.t("lipsync.sin_verificar")})`}</li>
        <li><strong>${I18N.t("lipsync.ficha_rostros")}</strong> ${m.rostros_realistas ? I18N.t("lipsync.rostros_si") : I18N.t("lipsync.rostros_filtro")}</li>
        <li><strong>${I18N.t("lipsync.ficha_mueve")}</strong> ${I18N.t(MUEVE[m.mueve] || MUEVE.cara)}</li>
        <li><strong>${I18N.t("lipsync.ficha_velocidad")}</strong> ${I18N.t(`lipsync.velocidad_${m.velocidad}`)}</li>
        <li><strong>${I18N.t("lipsync.ficha_espanol")}</strong> ${I18N.t("lipsync.sin_verificar")}</li>
      </ul>`;
    }

    function pintarModelo() {
      const m = modeloActual();
      $("#ls-nota-modelo").innerHTML = `${fichaModelo(m)}<span>${esc(notasModelo()[m.id] || m.nota || "")}</span>`;
      $("#ls-res-campo").classList.toggle("hidden", !m.resoluciones.length);
      $("#ls-res").innerHTML = m.resoluciones.map((r) => `<option value="${r}" ${r === "720p" ? "selected" : ""}>${r}</option>`).join("");
      $("#ls-prompt-campo").classList.toggle("hidden", !m.prompt);
      $("#ls-sync-campo").classList.toggle("hidden", !m.sync_modes);
    }

    function pintarAudios() {
      const l = $("#ls-lista");
      l.innerHTML = estado.audios.length ? estado.audios.map((a, i) => `
        <div class="ls-audio">
          <span class="ls-audio-n">${estado.audios.length > 1 ? `${i + 1}.` : ""} ${esc(a.nombre)} · ${fmt(a.duracion)}</span>
          <audio controls preload="metadata" src="${esc(a.url)}"></audio>
          <button type="button" class="mini-btn" data-ls="quitar-audio" data-i="${i}" aria-label="${I18N.t("lipsync.quitar")}">&times;</button>
        </div>`).join("") : `<p class="ayuda-campo">${I18N.t("lipsync.sin_audio")}</p>`;
      const uno = estado.audios.length === 1;
      $("#ls-recorte").classList.toggle("hidden", !uno);
      if (uno) $("#ls-fin").value = estado.audios[0].duracion.toFixed(1);
    }

    let t = null;
    function pedirEstimacion() {
      clearTimeout(t);
      t = setTimeout(estimar, 250);
    }

    async function estimar() {
      const g = $("#ls-generar");
      if (!estado.audios.length) {
        $("#ls-coste").textContent = "";
        $("#ls-avisos").innerHTML = "";
        g.disabled = true;
        return;
      }
      try {
        const m = modeloActual();
        const e = await api("/api/lipsync/estimar", json("POST", {
          modelo: m.id, audio_urls: estado.audios.map((a) => a.url), video_url: ctx.videoUrl || null,
          resolucion: m.resoluciones.length ? $("#ls-res").value : null, varios_personajes: $("#ls-varios").checked, realista: true }));
        estado.est = e;
        $("#ls-coste").textContent = I18N.t("lipsync.coste", {
          total: usd(e.coste_total), segundos: e.segundos_facturados, precio: Number(e.precio_s).toFixed(4), tramos: e.tramos,
          procedencia: e.confirmado ? I18N.t("lipsync.precio_publicado") : I18N.t("lipsync.precio_estimado") });
        const avisos = e.avisos.map((a) => `<li>${esc(textoAviso(a))}</li>`);
        if (e.excede.length) {
          avisos.unshift(`<li class="ls-error">${esc(I18N.t("lipsync.excede", { max: e.max_audio_s }))}</li>`);
        }
        $("#ls-avisos").innerHTML = avisos.length ? `<ul>${avisos.join("")}</ul>` : "";
        g.disabled = estado.enviando || e.excede.length > 0;
        if (e.excede.length && estado.audios.length === 1) $("#ls-tramo").value = Math.floor(e.max_audio_s);
        msg("");
      } catch (err) {
        estado.est = null;
        g.disabled = true;
        msg(err.message, true);
      }
    }

    async function subir(archivo) {
      const fd = new FormData();
      fd.append("archivo", archivo);
      fd.append("proyecto", proyecto);
      msg(I18N.t("lipsync.subiendo"));
      try {
        const a = await api("/api/lipsync/audio", { method: "POST", body: fd });
        estado.audios = [a];
        pintarAudios();
        await pedirEstimacion();
        msg("");
        cargarGaleria();
      } catch (err) {
        msg(err.message, true);
      }
    }

    const urlVideoOrigen = () => String(ctx.videoUrl || "").split("#")[0].split("?")[0];

    async function cargarGaleria() {
      try {
        const lista = await api(`/api/lipsync/audios?proyecto=${encodeURIComponent(proyecto)}`);
        $("#ls-galeria").innerHTML = `<option value="">${I18N.t("lipsync.elegir_galeria")}</option>`
          + lista.map((a, i) => `<option value="${i}">${esc(a.nombre)} · ${fmt(a.duracion)}</option>`).join("");
        $("#ls-galeria").__lista = lista;
      } catch (err) { /* sin galería */ }
    }

    velo.addEventListener("change", async (e) => {
      if (e.target.id === "ls-archivo" && e.target.files[0]) { const f = e.target.files[0]; e.target.value = ""; await subir(f); }
      else if (e.target.id === "ls-galeria" && e.target.value !== "") {
        estado.audios = [e.target.__lista[Number(e.target.value)]];
        e.target.value = "";
        pintarAudios();
        pedirEstimacion();
      } else if (["ls-modelo", "ls-res", "ls-varios", "ls-sync"].includes(e.target.id)) {
        if (e.target.id === "ls-modelo") pintarModelo();
        pedirEstimacion();
      }
    });

    velo.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-ls]");
      if (!b) return;
      const accion = b.dataset.ls;
      try {
        if (accion === "cerrar") { if (!estado.enviando) cerrar(); }
        else if (accion === "tutorial") window.Tutoriales?.iniciar("cine/audio");
        else if (accion === "generar-voz") {
          const caja = $("#ls-voz");
          const abierto = !caja.classList.contains("hidden");
          caja.classList.toggle("hidden", abierto);
          if (!abierto && !caja.dataset.listo) {
            caja.dataset.listo = "1";
            // Con plano: el diálogo es el del plano (se precarga aquí y, si se edita, se guarda en el plano).
            let dl = null;
            const rutaDl = proyecto && ctx.escena && ctx.plano
              ? `/api/proyectos/${encodeURIComponent(proyecto)}/escenas/${encodeURIComponent(ctx.escena)}/planos/${encodeURIComponent(ctx.plano)}/dialogo` : "";
            if (rutaDl) { try { dl = await api(rutaDl); } catch (err) { dl = null; } }
            await Voz.panelGenerar(caja, {
              proyecto, texto: dl?.texto || "", voz: dl?.voz_efectiva || null,
              alCambiarTexto: dl ? async (t) => {
                try {
                  await api(rutaDl, json("PUT", { texto: t, personaje: dl.personaje || "" }));
                  dl.texto = t;
                  dialogoEditado = true;
                  msg(t.trim() ? I18N.t("lipsync.dialogo_guardado_plano") : "");
                } catch (err) { msg(err.message, true); }
              } : null,
              alGenerar: (a) => {
                estado.audios = [a];
                pintarAudios();
                pedirEstimacion();
                cargarGaleria();
              } });
          }
        }
        else if (accion === "doblar") {
          const caja = $("#ls-doblar");
          caja.classList.toggle("hidden", !caja.classList.contains("hidden"));
          if (!caja.dataset.listo) {
            caja.dataset.listo = "1";
            const idiomas = ["es", "en", "fr", "de", "it", "pt"];
            caja.innerHTML = `<p class="nota-campo">${I18N.t("lipsync.doblar_ayuda")}</p>
              <div class="ls-fila"><label class="mt-campo"><span>${I18N.t("lipsync.doblar_idioma")}</span>
                <select id="ls-dob-idioma">${idiomas.map((i) => `<option value="${i}">${I18N.t(`lipsync.idioma_${i}`)}</option>`).join("")}</select></label>
                <button type="button" class="btn-gasto" data-ls="doblar-ir"><span>${I18N.t("lipsync.doblar_ir")}</span><span class="coste-boton" id="ls-dob-coste">$ ?</span></button></div>
              <div id="ls-dob-texto" class="nota-campo"></div>`;
            const estimarDoblaje = async () => {
              try {
                const e = await api("/api/lipsync/doblar/estimar", json("POST", { video_url: urlVideoOrigen(), idioma: $("#ls-dob-idioma").value }));
                $("#ls-dob-coste").textContent = usd(e.coste);
                $("#ls-dob-coste").dataset.maximo = e.maximo;
              } catch (err) { msg(err.message, true); }
            };
            $("#ls-dob-idioma").addEventListener("change", estimarDoblaje);
            estimarDoblaje();
          }
        }
        else if (accion === "doblar-ir") {
          const idioma = $("#ls-dob-idioma").value;
          const cuerpo = { video_url: urlVideoOrigen(), idioma, proyecto };
          const e = await api("/api/lipsync/doblar/estimar", json("POST", cuerpo));
          const ok = await confirmarGasto(I18N.t("lipsync.doblar_confirmar", { idioma: I18N.t(`lipsync.idioma_${idioma}`), coste: usd(e.coste) }), e.maximo);
          if (!ok) return;
          b.disabled = true;
          msg(I18N.t("lipsync.doblar_generando"));
          try {
            const r = await api("/api/lipsync/doblar", json("POST", cuerpo));
            const job = await esperarJob(r.job_id, I18N.t("lipsync.etiqueta_job_doblar"));
            const res = job.resultado;
            estado.audios = [res.audio];
            pintarAudios();
            pedirEstimacion();
            cargarGaleria();
            $("#ls-dob-texto").textContent = I18N.t("lipsync.doblar_texto", { original: res.texto_original, traducido: res.texto_traducido });
            msg("");
          } finally { b.disabled = false; }
        }
        else if (accion === "quitar-audio") { estado.audios.splice(Number(b.dataset.i), 1); pintarAudios(); pedirEstimacion(); }
        else if (accion === "recortar") {
          const a = await api("/api/lipsync/audio/recortar", json("POST", {
            url: estado.audios[0].url, inicio: Number($("#ls-ini").value) || 0, fin: Number($("#ls-fin").value), proyecto }));
          estado.audios = [a];
          pintarAudios();
          pedirEstimacion();
        } else if (accion === "dividir") {
          const r = await api("/api/lipsync/audio/dividir", json("POST", {
            url: estado.audios[0].url, max_s: Number($("#ls-tramo").value) || 10, proyecto }));
          estado.audios = r.tramos;
          pintarAudios();
          pedirEstimacion();
          msg(I18N.t("lipsync.dividido", { n: r.tramos.length }));
        } else if (accion === "generar") await generar();
        else if (accion === "enviar-montaje") await Montaje.enviarVarios(estado.resultado.map((v) => v.url), proyecto);
      } catch (err) {
        msg(err.message, true);
      }
    });

    // Tiempo transcurrido y estimado (aproximado según la velocidad del modelo): algunos tardan varios minutos.
    function iniciarCronometro(m, segundos) {
      const base = { rapida: [20, 1.5], media: [40, 4], lenta: [90, 9] }[m.velocidad] || [40, 4];
      const previsto = Math.round(base[0] + base[1] * segundos);
      const inicio = Date.now();
      const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
      const pintar = () => msg(I18N.t("lipsync.progreso", { transcurrido: mmss((Date.now() - inicio) / 1000), previsto: mmss(previsto) })
        + (previsto > 120 ? ` ${I18N.t("lipsync.aviso_tarda")}` : ""));
      pintar();
      const id = setInterval(pintar, 1000);
      return { parar: () => clearInterval(id) };
    }

    async function generar() {
      const e = estado.est;
      if (!e || estado.enviando) return;
      const g = $("#ls-generar");
      g.disabled = true;
      estado.enviando = true;
      try {
        const m = modeloActual();
        const ok = await confirmarGasto(I18N.t("lipsync.confirmar", {
          modelo: m.nombre, total: usd(e.coste_total), tramos: e.tramos, segundos: e.segundos_facturados }), e.coste_total);
        if (!ok) return;
        if (ctx.escena && ctx.plano && proyecto && modo === "A" && $("#ls-guardar-plano")?.checked && estado.audios.length === 1) {
          await api(`/api/proyectos/${encodeURIComponent(proyecto)}/escenas/${encodeURIComponent(ctx.escena)}/planos/${encodeURIComponent(ctx.plano)}/audio`,
            json("PUT", { audio_url: estado.audios[0].url, modelo: m.id }));
        }
        const cronometro = iniciarCronometro(m, e.segundos_facturados * Math.max(1, e.tramos));
        msg(I18N.t("lipsync.generando"));
        const r = await api("/api/lipsync/generar", json("POST", {
          modo, modelo: m.id, audio_urls: estado.audios.map((a) => a.url), imagen_url: ctx.imagenUrl || null,
          video_url: ctx.videoUrl || null, proyecto: ctx.destino || proyecto || null, escena: ctx.escena || null, plano: ctx.plano || null,
          prompt: m.prompt ? $("#ls-prompt").value : "", resolucion: m.resoluciones.length ? $("#ls-res").value : null,
          sync_mode: m.sync_modes ? $("#ls-sync").value : null, varios_personajes: $("#ls-varios").checked }));
        let job;
        try { job = await esperarJob(r.job_id, I18N.t("lipsync.etiqueta_job")); } finally { cronometro.parar(); }
        estado.resultado = job.resultado.videos;
        $("#ls-resultado").innerHTML = `
          <div class="ls-resultados">${estado.resultado.map((v) => `<div class="ls-res">
            <video src="${esc(v.url)}" controls playsinline preload="metadata" data-sin-compartir></video>
            <div class="ls-res-acc">${Compartir.botonHtml(v.url)} ${Montaje.botonHtml(v.url)}
              <span class="nota-campo">${I18N.t("lipsync.tramo_n", { n: v.tramo })} · ${usd(v.coste)}</span></div></div>`).join("")}</div>
          ${estado.resultado.length > 1 ? `<button type="button" class="mini-btn" data-ls="enviar-montaje">${I18N.t("lipsync.enviar_montaje_orden")}</button>` : ""}`;
        msg(I18N.t("lipsync.listo", { n: estado.resultado.length, coste: usd(job.resultado.coste_total) }));
        if (ctx.escena && typeof cargarGaleriaCine === "function") cargarGaleriaCine();
        ctx.alTerminar?.();
      } catch (err) {
        msg(err.message, true);
      } finally {
        estado.enviando = false;
        Bloqueos.explicar(g, !estado.audios.length ? I18N.t("bloqueos.lipsync_sin_audio") : !estado.est ? I18N.t("bloqueos.lipsync_sin_estimacion")
          : estado.est.excede.length ? I18N.t("bloqueos.lipsync_excede") : "");
      }
    }

    pintarModelo();
    pintarAudios();
    cargarGaleria();
    if (ctx.audioUrl) {
      // Reabrir con el audio ya asignado al plano.
      try {
        const lista = await api(`/api/lipsync/audios?proyecto=${encodeURIComponent(proyecto)}`);
        const a = lista.find((x) => x.url === ctx.audioUrl);
        if (a) { estado.audios = [a]; pintarAudios(); pedirEstimacion(); }
      } catch (err) { /* nada */ }
    }
    window.Tutoriales?.abrirSiNuevo?.("cine/audio");
  }

  // ── Botones en resultados ─────────────────────────────────────
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-lipsync-url]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const proy = typeof cineProyecto !== "undefined" ? cineProyecto : "";
    const url = b.dataset.lipsyncUrl;
    const origen = esVideo(url) ? { modo: "B", videoUrl: url } : { modo: "A", imagenUrl: url };
    abrir({ ...origen, proyecto: proy, escena: b.dataset.lipsyncEscena || "", plano: b.dataset.lipsyncPlano || "" });
  }, true);

  // ── Chips de audio por plano en la galería de Cine ───────────────────
  async function alPintarGaleria(proyecto) {
    if (!proyecto || proyecto === "_sueltos") return;
    let audios = {};
    try { audios = await api(`/api/proyectos/${encodeURIComponent(proyecto)}/audio-planos`); } catch (err) { return; }
    document.querySelectorAll(".plano-card[data-escena][data-plano]").forEach((card) => {
      card.querySelector(".plano-audio")?.remove();
      const a = audios[`${card.dataset.escena}/${card.dataset.plano}`];
      const acciones = card.querySelector(".card-actions");
      if (!a || !acciones) return;
      const chip = document.createElement("div");
      chip.className = "plano-audio";
      chip.innerHTML = `<span class="chip-audio" title="${esc(a.nombre)}">♪ ${esc(a.nombre)} · ${fmt(a.duracion)}</span>
        <button type="button" class="mini-btn" data-audio-quitar="1" aria-label="${I18N.t("lipsync.quitar_audio_plano")}" title="${I18N.t("lipsync.quitar_audio_plano")}">&times;</button>`;
      chip.querySelector("[data-audio-quitar]").addEventListener("click", async () => {
        try {
          await api(`/api/proyectos/${encodeURIComponent(proyecto)}/escenas/${encodeURIComponent(card.dataset.escena)}/planos/${encodeURIComponent(card.dataset.plano)}/audio`,
            json("PUT", { audio_url: null }));
          chip.remove();
        } catch (err) { avisar(err.message); }
      });
      acciones.parentNode.insertBefore(chip, acciones);
    });
  }

  async function animarConAudio(proyecto) {
    const boton = document.getElementById("btn-animar-audio");
    const prog = document.getElementById("animar-todo-progreso");
    try {
      if (boton) boton.disabled = true;
      const e = await api(`/api/proyectos/${encodeURIComponent(proyecto)}/animar-audio/estimar`, json("POST", {}));
      if (!e.n) { if (prog) prog.textContent = I18N.t("lipsync.ningun_plano_con_audio"); return; }
      const ok = await confirmarGasto(I18N.t("lipsync.confirmar_planos", { n: e.n, total: usd(e.coste_total) }), e.coste_total, null, { lote: e.n });
      if (!ok) return;
      if (prog) prog.textContent = I18N.t("lipsync.generando");
      const r = await api(`/api/proyectos/${encodeURIComponent(proyecto)}/animar-audio`, json("POST", {}));
      const job = await esperarJob(r.job_id, I18N.t("lipsync.etiqueta_job_planos"));
      const res = job.resultado;
      if (prog) prog.textContent = I18N.t("lipsync.planos_listos", { n: res.hechos.length, fallidos: res.fallidos.length, coste: usd(res.coste_total) });
      if (typeof cargarGaleriaCine === "function") cargarGaleriaCine();
    } catch (err) {
      if (prog) prog.textContent = err.message;
    } finally {
      if (boton) boton.disabled = false;
    }
  }

  // ── Casilla «Animar con audio» de los formularios (Marketing, Personajes, Higgsfield…) ──────────
  // El formulario genera la imagen y, al terminar, se abre la MISMA ventana «Imagen con audio» (coste y confirmación allí).
  function casillaHtml(clave) {
    return `<label class="ls-casilla"><input type="checkbox" data-ls-casilla="${esc(clave)}"> ${I18N.t("lipsync.casilla")}
      <span class="nota-campo">${I18N.t("lipsync.casilla_ayuda")}</span></label>`;
  }
  const activa = (clave) => !!document.querySelector(`[data-ls-casilla="${clave}"]:checked`);

  // Varias piezas (lotes): una fila por pieza con su propio botón; cada una elige SU audio.
  function abrirLote(piezas, ctx = {}) {
    document.querySelector(".ls-lote")?.remove();
    const velo = document.createElement("div");
    velo.className = "ls-velo ls-lote";
    velo.innerHTML = `<div class="ls-dlg" role="dialog" aria-modal="true" aria-labelledby="ls-lote-t">
      <div class="ls-cab"><h2 id="ls-lote-t">${I18N.t("lipsync.lote_titulo")}</h2>
        <button type="button" class="ls-cerrar" data-ls-lote="cerrar" aria-label="${I18N.t("lipsync.cerrar")}">&times;</button></div>
      <p class="nota-campo">${I18N.t("lipsync.lote_ayuda")}</p>
      <div class="ls-lote-lista">${piezas.map((p, i) => `<div class="ls-lote-fila">
        <img src="${esc(p.url)}" alt="" loading="lazy">
        <span>${esc(p.etiqueta || I18N.t("lipsync.lote_pieza", { n: i + 1 }))}</span>
        <button type="button" class="mini-btn" data-ls-lote="${i}">${I18N.t("lipsync.con_audio")}</button></div>`).join("")}</div></div>`;
    document.body.appendChild(velo);
    velo.addEventListener("click", (ev) => {
      if (ev.target === velo || ev.target.closest('[data-ls-lote="cerrar"]')) { velo.remove(); return; }
      const b = ev.target.closest("[data-ls-lote]");
      if (!b) return;
      const p = piezas[Number(b.dataset.lsLote)];
      abrir({ modo: p.modo || "A", imagenUrl: p.modo === "B" ? undefined : p.url, videoUrl: p.modo === "B" ? p.url : undefined,
        proyecto: "", ...ctx, alTerminar: ctx.alTerminar });
    });
  }

  // Si la casilla del formulario está marcada: una pieza abre la ventana; varias, el lote.
  function tras(clave, piezas, ctx = {}) {
    if (!activa(clave) || !piezas.length) return false;
    if (piezas.length === 1) {
      const p = piezas[0];
      abrir({ modo: p.modo || "A", imagenUrl: p.modo === "B" ? undefined : p.url, videoUrl: p.modo === "B" ? p.url : undefined,
        proyecto: "", ...ctx });
    } else {
      abrirLote(piezas, ctx);
    }
    return true;
  }

  // Personajes: la primera referencia de la tarjeta recién creada.
  async function trasTarjeta(clave, tipo, nombre, ctx = {}) {
    if (!activa(clave)) return false;
    for (let i = 0; i < 20; i++) {  // la lista se vuelve a pintar tras crear: se espera a que aparezca la tarjeta
      const tarjeta = [...document.querySelectorAll(`.card[data-tipo="${tipo}"]`)].find((c) => c.dataset.nombre === nombre);
      const src = tarjeta?.querySelector("img.card-thumb, img")?.getAttribute("src");
      if (src) {
        abrir({ modo: "A", imagenUrl: src.split("?")[0], proyecto: "", ...ctx });
        return true;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    return false;
  }

  return { abrir, botonHtml, botonFlotante, esVideo, esImagen, alPintarGaleria, animarConAudio, casillaHtml, activa, tras,
    trasTarjeta, abrirLote };
})();
