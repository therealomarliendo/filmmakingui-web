/*
 * «Crear voz desde audios» (Tanda 5, fase 5): clonación de voz con consentimiento obligatorio.
 *
 * ClonarVoz.abrir({ modelo, personaje, alCrear }): ventana con audios subidos o grabados con el micrófono, recorte por audio,
 * limpieza de ruido opcional, nombre, motor (ElevenLabs con tu key o MiniMax por fal), personaje donde guardarla, consentimiento
 * y coste a la vista. Nada se envía sin marcar el consentimiento y sin confirmar el gasto. La voz nueva sale en todos los
 * selectores de voz de su motor (con «Escuchar»).
 */
const ClonarVoz = (() => {
  "use strict";

  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => `$${Number(v).toFixed(2)}`;
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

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

  function duracionDe(archivo) {
    return new Promise((resolver) => {
      const a = new Audio();
      a.preload = "metadata";
      a.onloadedmetadata = () => resolver(Number.isFinite(a.duration) ? a.duration : 0);
      a.onerror = () => resolver(0);
      a.src = URL.createObjectURL(archivo);
    });
  }

  // Tras crear la voz: se añade a los selectores de voz abiertos del mismo motor (la lista de la app se refresca sola al recargar).
  function anadirASelectores(v) {
    document.querySelectorAll("select").forEach((s) => {
      const modelo = s._selModeloVoz;
      if (!modelo || modelo.value !== v.modelo_tts) return;
      if (![...s.options].some((o) => o.value === v.voz)) s.add(new Option(v.voz, v.voz));
    });
    window.Voz?.recargar?.();
    window.dispatchEvent(new Event("voces-clonadas"));
  }

  async function abrir({ modelo = "", personaje = "", alCrear = null } = {}) {
    let info;
    try {
      info = await api("/api/clonacion/info");
    } catch (err) {
      return avisar(err.message);
    }
    const estado = { clips: [], grabando: null, enviando: false };
    let motor = Object.entries(info.motores).find(([, m]) => m.nombre && (modelo === "fal-minimax-hd" ? m.key === "fal" : m.key === "elevenlabs"))?.[0] || "elevenlabs";
    document.querySelector(".cv-velo")?.remove();
    const velo = document.createElement("div");
    velo.className = "ls-velo cv-velo";
    velo.innerHTML = `
      <div class="ls-dlg" role="dialog" aria-modal="true" aria-labelledby="cv-titulo">
        <div class="ls-cab"><h2 id="cv-titulo">${I18N.t("clonar_voz.titulo")}</h2>
          <button type="button" class="ls-cerrar" data-cv="cerrar" aria-label="${I18N.t("lipsync.cerrar")}">&times;</button></div>
        <p class="nota-campo">${I18N.t("clonar_voz.explica")}</p>

        <section class="ls-bloque">
          <div class="ls-fila">
            <label class="mt-campo"><span>${I18N.t("clonar_voz.motor")}</span>
              <select id="cv-motor">${Object.entries(info.motores).map(([k, m]) => `<option value="${k}" ${k === motor ? "selected" : ""}>${esc(m.nombre)}</option>`).join("")}</select></label>
            <label class="mt-campo"><span>${I18N.t("clonar_voz.nombre")}</span>
              <input type="text" id="cv-nombre" maxlength="40" placeholder="${I18N.t("clonar_voz.nombre_ejemplo")}"></label>
            <label class="mt-campo"><span>${I18N.t("clonar_voz.personaje")}</span>
              <select id="cv-personaje"><option value="">${I18N.t("clonar_voz.sin_personaje")}</option>
                ${info.personajes.map((p) => `<option value="${esc(p)}" ${p === personaje ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
          </div>
          <p class="aviso-mismatch hidden" id="cv-key"></p>
          <details class="cv-requisitos"><summary>${I18N.t("clonar_voz.requisitos")}</summary><ul id="cv-aud"></ul></details>
        </section>

        <section class="ls-bloque" aria-label="${I18N.t("clonar_voz.audios")}">
          <h3>${I18N.t("clonar_voz.audios")}</h3>
          <div class="ls-fila">
            <label class="mini-btn ls-subir">${I18N.t("clonar_voz.subir")}
              <input type="file" id="cv-archivos" accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm" multiple hidden></label>
            <button type="button" class="mini-btn" id="cv-grabar" data-cv="grabar">&#9679; ${I18N.t("clonar_voz.grabar")}</button>
            <span class="nota-campo" id="cv-grabando" role="status"></span>
          </div>
          <div id="cv-lista"></div>
          <label class="ei-check"><input type="checkbox" id="cv-ruido"> ${I18N.t("clonar_voz.limpiar_ruido")}</label>
          <p class="nota-campo" id="cv-total" role="status"></p>
        </section>

        <section class="ls-bloque">
          <label class="ei-check cv-consentimiento"><input type="checkbox" id="cv-consentimiento"> <strong>${esc(I18N.t("clonar_voz.consentimiento"))}</strong></label>
          <p class="nota-campo">${I18N.t("clonar_voz.consentimiento_nota")}</p>
          <p class="ls-coste" id="cv-coste" role="status"></p>
          <p class="estado-linea" id="cv-estado" role="status"></p>
        </section>

        <p class="motivo-bloqueo" id="cv-motivo" role="status" hidden></p>
        <div class="ls-acciones">
          <button type="button" class="mini-btn" data-cv="cerrar">${I18N.t("clonar_voz.cancelar")}</button>
          <button type="button" class="mini-btn btn-gasto" id="cv-crear" data-cv="crear" data-motivo-id="cv-motivo" disabled>${I18N.t("clonar_voz.crear")}</button>
        </div>
      </div>`;
    document.body.appendChild(velo);
    const $ = (s) => velo.querySelector(s);
    const msg = (t, error = false) => { const e = $("#cv-estado"); e.textContent = t || ""; e.classList.toggle("json-error", error); };
    const cerrar = () => { estado.grabando?.parar(true); velo.remove(); };

    const duracionTotal = () => estado.clips.reduce((t, c) => t + Math.max(0, (c.fin || c.duracion) - (c.inicio || 0)), 0);

    function pintarAuditoria() {
      const m = info.motores[motor];
      const a = m.auditoria;
      $("#cv-aud").innerHTML = Object.entries(a).filter(([k]) => k !== "verificado").map(([k, v]) =>
        `<li><strong>${esc(I18N.t(`clonar_voz.aud_${k}`))}:</strong> ${esc(v)}</li>`).join("")
        + `<li class="nota-campo">${esc(a.verificado)}</li>`;
      const aviso = $("#cv-key");
      aviso.classList.toggle("hidden", m.tiene_key);
      if (!m.tiene_key) {
        aviso.textContent = m.key === "elevenlabs" ? I18N.t("clonar_voz.falta_key_elevenlabs") : I18N.t("clonar_voz.falta_key_fal");
      }
    }

    function pintarLista() {
      $("#cv-lista").innerHTML = estado.clips.map((c, i) => `
        <div class="cv-clip" data-i="${i}">
          <span class="cv-clip-nombre">&#9835; ${esc(c.nombre)} <span class="nota-campo">(${fmt(c.duracion)})</span></span>
          <label class="mt-campo"><span>${I18N.t("lipsync.desde")}</span><input type="number" min="0" max="${c.duracion}" step="any" value="${c.inicio || 0}" data-cv-campo="inicio"></label>
          <label class="mt-campo"><span>${I18N.t("lipsync.hasta")}</span><input type="number" min="0" max="${c.duracion}" step="any" value="${(c.fin || c.duracion).toFixed(1)}" data-cv-campo="fin"></label>
          <audio controls preload="none" src="${esc(c.url)}"></audio>
          <button type="button" class="mini-btn" data-cv="quitar" data-i="${i}" aria-label="${I18N.t("clonar_voz.quitar")}">&times;</button>
        </div>`).join("");
      actualizar();
    }

    function actualizar() {
      const m = info.motores[motor];
      const total = duracionTotal();
      const mensajes = [];
      if (estado.clips.length) {
        mensajes.push(I18N.t("clonar_voz.total", { total: fmt(total) }));
        if (total < m.min_s) mensajes.push(I18N.t("clonar_voz.poco_audio", { min: m.min_s, progreso: Bloqueos.progreso(total, m.min_s) }));
        else if (total < m.recomendado_s) mensajes.push(I18N.t("clonar_voz.audio_justo", { rec: m.recomendado_s }));
        if (total > m.max_s) mensajes.push(I18N.t("clonar_voz.demasiado_audio", { max: m.max_s }));
      }
      $("#cv-total").textContent = mensajes.join(" ");
      $("#cv-total").classList.toggle("motivo-bloqueo", !!estado.clips.length && total < m.min_s);   // 1.31.2: el mínimo se destaca (color de aviso)
      const coste = m.coste;
      $("#cv-coste").textContent = coste > 0
        ? I18N.t("clonar_voz.coste_fal", { coste: usd(coste), estado: m.coste_confirmado ? "" : I18N.t("clonar_voz.sin_confirmar") })
        : I18N.t("clonar_voz.coste_incluido");
      // 1.31.2 (I): el botón «Crear voz» dice POR QUÉ está bloqueado (en la línea de abajo y al pasar el ratón)
      const motivos = [];
      if (estado.enviando) motivos.push(I18N.t("clonar_voz.bloqueo_enviando"));
      else {
        if (!estado.clips.length) motivos.push(I18N.t("clonar_voz.bloqueo_sin_audio"));
        else if (total < m.min_s) motivos.push(I18N.t("clonar_voz.bloqueo_poco_audio", { motor: m.nombre, falta: Math.ceil(m.min_s - total), min: m.min_s, progreso: Bloqueos.progreso(total, m.min_s) }));
        if ($("#cv-nombre").value.trim().length < 2) motivos.push(I18N.t("clonar_voz.bloqueo_nombre"));
        if (!$("#cv-consentimiento").checked) motivos.push(I18N.t("clonar_voz.bloqueo_consentimiento"));
        if (!m.tiene_key) motivos.push(I18N.t("clonar_voz.bloqueo_key", { motor: m.nombre }));
      }
      Bloqueos.explicar($("#cv-crear"), motivos.join(" "));
    }

    async function anadirArchivos(archivos) {
      for (const f of archivos) {
        if (estado.clips.length >= info.max_archivos) { msg(I18N.t("clonar_voz.maximo", { n: info.max_archivos }), true); break; }
        const d = f.duracion ?? await duracionDe(f);
        estado.clips.push({ archivo: f, nombre: f.name, duracion: d || 0, inicio: 0, fin: d || 0, url: URL.createObjectURL(f) });
      }
      pintarLista();
    }

    async function grabar() {
      const boton = $("#cv-grabar");
      if (estado.grabando) { estado.grabando.parar(false); return; }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { msg(I18N.t("clonar_voz.sin_microfono"), true); return; }
      let flujo;
      try { flujo = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) { msg(I18N.t("clonar_voz.microfono_denegado"), true); return; }
      const rec = new MediaRecorder(flujo);
      const trozos = [];
      const t0 = Date.now();
      let cancelado = false;
      const reloj = setInterval(() => { $("#cv-grabando").textContent = I18N.t("clonar_voz.grabando", { t: fmt((Date.now() - t0) / 1000) }); }, 500);
      rec.ondataavailable = (e) => { if (e.data.size) trozos.push(e.data); };
      rec.onstop = async () => {
        clearInterval(reloj);
        flujo.getTracks().forEach((t) => t.stop());
        $("#cv-grabando").textContent = "";
        boton.innerHTML = `&#9679; ${I18N.t("clonar_voz.grabar")}`;
        estado.grabando = null;
        if (cancelado || !trozos.length) return;
        const tipo = rec.mimeType || "audio/webm";
        const f = new File([new Blob(trozos, { type: tipo })], `grabacion ${estado.clips.length + 1}.${tipo.includes("ogg") ? "ogg" : "webm"}`, { type: tipo });
        f.duracion = (Date.now() - t0) / 1000;  // el WebM grabado no trae duración: se usa la medida
        await anadirArchivos([f]);
      };
      estado.grabando = { parar: (cancel) => { cancelado = !!cancel; if (rec.state !== "inactive") rec.stop(); } };
      rec.start();
      boton.innerHTML = `&#9632; ${I18N.t("clonar_voz.parar")}`;
    }

    async function crear() {
      const m = info.motores[motor];
      const coste = m.coste;
      const total = duracionTotal();
      const texto = (I18N.t("clonar_voz.confirmar", { motor: m.nombre, nombre: $("#cv-nombre").value.trim(), total: fmt(total),
        coste: coste > 0 ? usd(coste) : I18N.t("clonar_voz.coste_incluido_corto") }));
      // Sin coste igualmente se pregunta: es la confirmación del permiso sobre la voz.
      const ok = coste > 0 ? await confirmarGasto(texto, coste) : await confirmarAccion(texto);
      if (!ok) return;
      estado.enviando = true;
      actualizar();
      msg(I18N.t("clonar_voz.enviando"));
      try {
        const fd = new FormData();
        estado.clips.forEach((c) => fd.append("audios", c.archivo, c.nombre));
        fd.append("recortes", JSON.stringify(estado.clips.map((c) => ({ inicio: c.inicio || 0, fin: c.fin >= c.duracion - 0.05 ? 0 : c.fin }))));
        fd.append("motor", motor);
        fd.append("nombre", $("#cv-nombre").value.trim());
        fd.append("consentimiento", $("#cv-consentimiento").checked ? "true" : "false");
        fd.append("limpiar_ruido", $("#cv-ruido").checked ? "true" : "false");
        fd.append("personaje", $("#cv-personaje").value);
        fd.append("idioma", I18N.idioma === "en" ? "en" : "es");
        const r = await api("/api/clonacion/crear", { method: "POST", body: fd });
        const job = await esperarJob(r.job_id, I18N.t("clonar_voz.etiqueta_job", { nombre: $("#cv-nombre").value.trim() }));
        const voz = job.resultado.voz;
        anadirASelectores(voz);
        alCrear?.(voz);
        avisoBreve(I18N.t("clonar_voz.lista", { voz: voz.voz }));
        cerrar();
      } catch (err) {
        msg(err.message, true);
        estado.enviando = false;
        actualizar();
      }
    }

    velo.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-cv]");
      if (ev.target === velo && !estado.enviando) return cerrar();
      if (!b) return;
      const a = b.dataset.cv;
      if (a === "cerrar") { if (!estado.enviando) cerrar(); }
      else if (a === "grabar") grabar();
      else if (a === "crear") crear();
      else if (a === "quitar") { estado.clips.splice(Number(b.dataset.i), 1); pintarLista(); }
    });
    velo.addEventListener("input", (ev) => {
      const campo = ev.target.dataset.cvCampo;
      if (campo) {
        const i = Number(ev.target.closest(".cv-clip").dataset.i);
        const c = estado.clips[i];
        let v = Math.max(0, Number(ev.target.value) || 0);
        if (c.duracion && v > c.duracion) { v = c.duracion; ev.target.value = String(Math.round(v * 10) / 10); ev.target.title = I18N.t("clonar_voz.recorte_max", { max: fmt(c.duracion) }); }   // 1.31.2: 17,5 en un audio de 0:17 no vale
        c[campo] = v;
        if (c.fin && c.inicio >= c.fin) { c.inicio = Math.max(0, c.fin - 0.1); const e2 = ev.target.closest(".cv-clip").querySelector('[data-cv-campo="inicio"]'); if (e2) e2.value = c.inicio.toFixed(1); }
      }
      actualizar();
    });
    velo.addEventListener("change", (ev) => {
      if (ev.target.id === "cv-archivos") { anadirArchivos([...ev.target.files]); ev.target.value = ""; }
      if (ev.target.id === "cv-motor") { motor = ev.target.value; pintarAuditoria(); }
      actualizar();
    });
    pintarAuditoria();
    pintarLista();
    $("#cv-nombre").focus();
  }

  return { abrir };
})();
window.ClonarVoz = ClonarVoz;
