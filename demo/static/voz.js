/*
 * Voz dentro de la app (Tanda 3, fase 2).
 *
 * - Voz.panelGenerar(contenedor, { proyecto, alGenerar }): texto + motor + voz + velocidad con coste visible; el audio
 *   queda en la biblioteca de audios y se entrega a `alGenerar(audio)`.
 * - Voz.muestraEn(selectModelo, selectVoz, { idioma }): botón «Escuchar» junto a un selector de voz. La muestra se
 *   genera una sola vez (coste mínimo, mostrado antes) y después se reutiliza del disco.
 *
 * Coste visible, confirmación según el umbral de Ajustes, botón desactivado mientras envía.
 */
const Voz = (() => {
  "use strict";

  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => `$${Number(v).toFixed(3)}`;
  const json = (m, c) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) });
  let catalogo = null;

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

  async function modelos() {
    catalogo = catalogo || await api("/api/voz/modelos");
    return catalogo;
  }

  const opcionesVoces = (m, actual) => m.voces.map((v) =>
    `<option value="${esc(v)}" ${v === actual ? "selected" : ""}>${esc(v)}</option>`).join("");

  // ── Muestra de voz ───────────────────────────────────────────
  let audioMuestra = null;

  async function escuchar(modelo, voz, idioma, boton) {
    boton.disabled = true;
    try {
      const est = await api(`/api/voz/muestra?modelo=${encodeURIComponent(modelo)}&voz=${encodeURIComponent(voz)}&idioma=${idioma}`);
      let url = est.url;
      if (!est.cacheada) {
        const ok = await confirmarGasto(I18N.t("voz.confirmar_muestra", { voz, coste: usd(est.coste) }), est.coste);
        if (!ok) return;
        const r = await api("/api/voz/muestra", json("POST", { modelo, voz, idioma }));
        url = r.url;
        if (r.job_id) url = (await esperarJob(r.job_id, I18N.t("voz.etiqueta_muestra", { voz }))).resultado.url;
      }
      audioMuestra?.pause();
      audioMuestra = new Audio(url);
      await audioMuestra.play();
    } catch (err) {
      await avisar(err.message);
    } finally {
      boton.disabled = false;
    }
  }

  function muestraEn(selModelo, selVoz, { idioma = "es" } = {}) {
    if (!selVoz || selVoz.dataset.muestra) return null;
    selVoz.dataset.muestra = "1";
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mini-btn btn-gasto voz-muestra";
    b.title = I18N.t("voz.escuchar_muestra");
    b.setAttribute("aria-label", I18N.t("voz.escuchar_muestra"));
    b.textContent = `▶ ${I18N.t("voz.escuchar")}`;
    b.addEventListener("click", () => escuchar(selModelo.value, selVoz.value, idioma, b));
    selVoz.insertAdjacentElement("afterend", b);
    // «Crear voz desde audios…»: la misma ventana desde cualquier selector de voz (clonación con consentimiento).
    selVoz._selModeloVoz = selModelo;
    const c = document.createElement("button");
    c.type = "button";
    c.className = "mini-btn voz-clonar";
    c.textContent = `+ ${I18N.t("clonar_voz.crear_desde_audios")}`;
    c.addEventListener("click", () => window.ClonarVoz?.abrir({
      modelo: selModelo.value,
      alCrear: (v) => { if (selModelo.value === v.modelo_tts) { selVoz.value = v.voz; selVoz.dispatchEvent(new Event("change", { bubbles: true })); } },
    }));
    b.insertAdjacentElement("afterend", c);
    return b;
  }

  // ── Generar voz ──────────────────────────────────────────────
  async function panelGenerar(contenedor, { proyecto = "", alGenerar = null, texto = "", voz = null, alCambiarTexto = null } = {}) {
    const cat = await modelos();
    const m0 = cat.modelos.find((m) => m.id === (voz?.modelo || cat.defecto)) || cat.modelos[0];
    contenedor.innerHTML = `
      <div class="voz-panel">
        <label class="mt-campo"><span>${I18N.t("voz.texto")}</span>
          <textarea id="vz-texto" rows="3" maxlength="${cat.max_caracteres}" placeholder="${I18N.t("voz.texto_ejemplo")}">${esc(texto)}</textarea></label>
        <div class="ls-fila">
          <label class="mt-campo"><span>${I18N.t("voz.motor")}</span><select id="vz-modelo">
            ${cat.modelos.map((m) => `<option value="${m.id}" ${m.id === m0.id ? "selected" : ""}>${esc(m.nombre)} · $${m.precio_1k.toFixed(2)}/1.000</option>`).join("")}</select></label>
          <label class="mt-campo"><span>${I18N.t("voz.voz")}</span><select id="vz-voz">${opcionesVoces(m0, voz?.voz || m0.voz_defecto)}</select></label>
          <label class="mt-campo"><span>${I18N.t("voz.velocidad")}</span>${Velocidad.campo({ id: "vz-vel" }, voz?.velocidad || m0.velocidad_defecto || 1)}</label>
        </div>
        <p class="nota-campo" id="vz-aviso"></p>
        <p class="ls-coste" id="vz-coste" role="status"></p>
        <p class="estado-linea" id="vz-estado" role="status"></p>
        <button type="button" class="mini-btn btn-gasto" id="vz-generar" disabled>${I18N.t("voz.generar")}</button>
      </div>`;
    const $ = (s) => contenedor.querySelector(s);
    muestraEn($("#vz-modelo"), $("#vz-voz"));
    let est = null;
    let ocupado = false;
    let t = null;

    const msg = (x, error = false) => { const e = $("#vz-estado"); e.textContent = x || ""; e.classList.toggle("json-error", error); };

    async function estimar() {
      const texto = $("#vz-texto").value;
      const g = $("#vz-generar");
      if (!texto.trim()) { $("#vz-coste").textContent = ""; est = null; g.disabled = true; return; }
      try {
        est = await api("/api/voz/estimar", json("POST", {
          texto, modelo: $("#vz-modelo").value, voz: $("#vz-voz").value, velocidad: Velocidad.leer($("#vz-vel")) }));
        $("#vz-coste").textContent = I18N.t("voz.coste", { coste: usd(est.coste), caracteres: est.caracteres,
          procedencia: est.confirmado ? I18N.t("lipsync.precio_publicado") : I18N.t("lipsync.precio_estimado") });
        const m = cat.modelos.find((x) => x.id === $("#vz-modelo").value);
        const sinKey = m.proveedor === "elevenlabs" && !cat.tiene_key_elevenlabs;
        $("#vz-aviso").innerHTML = sinKey
          ? `${esc(I18N.t("voz.falta_key"))} <a href="#" data-guia-key="elevenlabs">${esc(I18N.t("guias.que_es_configurala"))}</a>` : "";
        $("#vz-aviso").querySelector("[data-guia-key]")?.addEventListener("click", (ev) => {
          ev.preventDefault();
          abrirGuiaKey("elevenlabs");
        });
        g.disabled = ocupado;
        msg("");
      } catch (err) { est = null; g.disabled = true; msg(err.message, true); }
    }
    const pedir = () => { clearTimeout(t); t = setTimeout(estimar, 250); };

    contenedor.addEventListener("input", (e) => { if (e.target.id === "vz-texto" || e.target.id === "vz-vel") pedir(); });
    // Si el texto viene de otro sitio (p. ej. el diálogo del plano), quien lo creó se entera al editarlo.
    contenedor.addEventListener("change", (e) => { if (e.target.id === "vz-texto") alCambiarTexto?.(e.target.value); });
    contenedor.addEventListener("change", (e) => {
      if (e.target.id === "vz-modelo") {
        const m = cat.modelos.find((x) => x.id === e.target.value);
        $("#vz-voz").innerHTML = opcionesVoces(m, m.voz_defecto);
        Velocidad.poner($("#vz-vel"), m.velocidad_defecto || 1);
      }
      pedir();
    });
    $("#vz-generar").addEventListener("click", async () => {
      if (!est || ocupado) return;
      const g = $("#vz-generar");
      ocupado = true;
      g.disabled = true;
      try {
        const ok = await confirmarGasto(I18N.t("voz.confirmar", { coste: usd(est.coste), caracteres: est.caracteres }), est.coste);
        if (!ok) return;
        msg(I18N.t("voz.generando"));
        const r = await api("/api/voz/generar", json("POST", {
          texto: $("#vz-texto").value, modelo: $("#vz-modelo").value, voz: $("#vz-voz").value,
          velocidad: Velocidad.leer($("#vz-vel")), proyecto: proyecto || null }));
        const job = await esperarJob(r.job_id, I18N.t("voz.etiqueta_job"));
        msg(I18N.t("voz.lista", { coste: usd(job.resultado.coste_total) }));
        alGenerar?.(job.resultado.audio);
      } catch (err) {
        msg(err.message, true);
      } finally {
        ocupado = false;
        Bloqueos.explicar(g, est ? "" : I18N.t("bloqueos.voz_sin_texto"));
      }
    });
    if (texto.trim()) estimar();
    return { estimar };
  }

  // Tras crear una voz clonada: se vuelve a pedir el catálogo (el servidor ya la incluye).
  function recargar() { catalogo = null; }

  return { panelGenerar, muestraEn, modelos, recargar, escuchar };
})();
