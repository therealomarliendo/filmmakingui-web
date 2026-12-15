/*
 * Voz dentro de la app (Tanda 3, fase 2).
 *
 * - Voz.panelGenerar(contenedor, { proyecto, alGenerar }): texto + motor + voz + velocidad con coste visible; el audio
 *   queda en la biblioteca de audios y se entrega a `alGenerar(audio)`.
 * - Voz.muestraEn(selectModelo, selectVoz, { idioma }): botón «Escuchar» junto a un selector de voz. La muestra se
 *   genera una sola vez (coste mínimo, mostrado antes) y después se reutiliza del disco.
 * - Voz.selector(selectModelo, selectVoz, { proyecto, actual }): llena el selector con TODAS las voces (las de personajes y
 *   las clonadas primero, después la biblioteca) y con buscador. Elegir una voz de otro motor cambia también el motor.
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

  // ── Selector con todas las voces (1.34.3) ────────────────────
  const todas = new Map();      // proyecto → { t, promesa }
  function voces(proyecto = "", refrescar = false) {
    const previo = todas.get(proyecto);
    if (!refrescar && previo && Date.now() - previo.t < 30000) return previo.promesa;
    const promesa = api(`/api/voz/catalogo?proyecto=${encodeURIComponent(proyecto)}`);
    todas.set(proyecto, { t: Date.now(), promesa });
    promesa.catch(() => todas.delete(proyecto));
    return promesa;
  }
  window.addEventListener("voces-clonadas", () => { todas.clear(); catalogo = null; });

  const esId = (v) => /^(?=.*\d)[A-Za-z0-9]{16,}$/.test(v);
  // Las voces de tu cuenta y las clonadas en ElevenLabs sirven también para su modelo v4.
  const sirve = (deLaVoz, motor) => deLaVoz === motor || (deLaVoz === "elevenlabs-directo" && motor === "elevenlabs-v4");
  const coincide = (e, modelo, voz) => sirve(e.modelo, modelo) && (e.voz === voz || e.alias.includes(voz));

  function selector(selModelo, selVoz, { proyecto = "", actual = null } = {}) {
    if (!selModelo || !selVoz) return null;
    if (selVoz._vozSelector) return selVoz._vozSelector;
    let datos = null;
    let sincronizando = false;
    const inicial = { modelo: actual?.modelo || selModelo.value, voz: actual?.voz || selVoz.value };
    let elegida = { ...inicial };
    selVoz.dataset.buscador = I18N.t("voz.buscar");
    selVoz.dataset.vacio = I18N.t("voz.sin_resultados");

    function opcion(modelo, voz, nombre, extra = {}) {
      const o = document.createElement("option");
      o.value = voz;
      o.textContent = nombre;
      o.dataset.modelo = modelo;
      o.dataset.nombre = nombre;
      Object.assign(o.dataset, extra);
      return o;
    }

    function marcar(o) { o.selected = true; selVoz.selectedIndex = o.index; }

    // Antes de tener el catálogo, la voz guardada ya está en el selector: un guardado inmediato no la cambia por otra.
    function asegurar() {
      let o = [...selVoz.options].find((x) => x.value === elegida.voz && (!x.dataset.modelo || sirve(x.dataset.modelo, elegida.modelo)));
      if (!o && elegida.voz) {
        o = opcion(elegida.modelo, elegida.voz, esId(elegida.voz) ? I18N.t("voz.de_tu_cuenta") : elegida.voz);
        selVoz.prepend(o);
      }
      if (o) marcar(o);
    }

    function pintar() {
      if (!datos) { asegurar(); return; }
      const motor = selModelo.value || inicial.modelo;
      const grupos = [
        ["voz.grupo_personajes", datos.voces.filter((e) => e.grupo === "personaje")],
        ["voz.grupo_clonadas", datos.voces.filter((e) => e.grupo === "clonada")],
        ["voz.grupo_cuenta", datos.voces.filter((e) => e.grupo === "cuenta")],
        ["voz.grupo_biblioteca", datos.voces.filter((e) => e.grupo === "biblioteca" && e.modelo === motor)],
        ["voz.grupo_otros", datos.voces.filter((e) => e.grupo === "biblioteca" && e.modelo !== motor), true],
      ];
      let marcada = null;
      selVoz.textContent = "";
      for (const [clave, lista, soloBusqueda] of grupos) {
        if (!lista.length) continue;
        const g = document.createElement("optgroup");
        g.label = I18N.t(clave);
        for (const e of lista) {
          const desc = [e.personajes.join(", "), e.grupo === "biblioteca" && !soloBusqueda ? "" : e.modelo_nombre].filter(Boolean).join(" · ");
          const o = opcion(e.modelo, e.voz, e.nombre, { desc, ...(e.muestra_url ? { muestra: e.muestra_url } : {}),
            ...(soloBusqueda ? { soloBusqueda: "" } : {}) });
          if (!marcada && coincide(e, elegida.modelo, elegida.voz)) {
            marcada = o;
            o.value = elegida.voz;      // se conserva el valor guardado (p. ej. el id de una voz que además tiene nombre)
          }
          g.append(o);
        }
        selVoz.append(g);
      }
      if (datos.aviso) {
        const o = document.createElement("option");
        o.disabled = true;
        o.textContent = datos.aviso;
        selVoz.append(o);
      }
      if (marcada) marcar(marcada); else asegurar();
    }

    // Elegir una voz de otro motor (o con el motor en «automático») pone antes ese motor.
    selVoz.addEventListener("change", () => {
      const o = selVoz.selectedOptions[0];
      if (!o) return;
      const suyo = o.dataset.modelo || selModelo.value;
      elegida = { modelo: sirve(suyo, selModelo.value) ? selModelo.value : suyo, voz: o.value };
      if (elegida.modelo && selModelo.value !== elegida.modelo) {
        sincronizando = true;
        selModelo.value = elegida.modelo;
        selModelo.dispatchEvent(new Event("change", { bubbles: true }));
        sincronizando = false;
      }
    }, true);
    selModelo.addEventListener("change", () => {
      if (!sincronizando) {
        const m = selModelo.value;
        elegida = m && m !== inicial.modelo ? { modelo: m, voz: datos?.defecto[m] || "" } : { ...inicial };
        if (!datos && m) modelos().then((c) => { if (!elegida.voz) { elegida.voz = c.modelos.find((x) => x.id === m)?.voz_defecto || ""; pintar(); } });
      }
      pintar();
    }, true);

    const cargar = (refrescar) => voces(proyecto, refrescar).then((d) => { if (!d?.voces) return; datos = d; pintar(); }).catch(() => {});
    const control = {
      async elegir(modelo, voz) {
        await cargar(true);
        const o = [...selVoz.options].find((x) => x.value === voz && x.dataset.modelo === modelo);
        if (!o) return;
        marcar(o);
        selVoz.dispatchEvent(new Event("change", { bubbles: true }));
      },
    };
    selVoz._vozSelector = control;
    asegurar();
    cargar(false);
    return control;
  }

  // ── Muestra de voz ───────────────────────────────────────────
  let audioMuestra = null;

  async function escuchar(modelo, voz, idioma, boton, nombre = "") {
    boton.disabled = true;
    try {
      const est = await api(`/api/voz/muestra?modelo=${encodeURIComponent(modelo)}&voz=${encodeURIComponent(voz)}&idioma=${idioma}`);
      let url = est.url;
      if (!est.cacheada) {
        const ok = await confirmarGasto(I18N.t("voz.confirmar_muestra", { voz: nombre || voz, coste: usd(est.coste) }), est.coste);
        if (!ok) return;
        const r = await api("/api/voz/muestra", json("POST", { modelo, voz, idioma }));
        url = r.url;
        if (r.job_id) url = (await esperarJob(r.job_id, I18N.t("voz.etiqueta_muestra", { voz: nombre || voz }))).resultado.url;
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
    b.addEventListener("click", () => {
      const o = selVoz.selectedOptions[0];
      if (o?.dataset.muestra) { audioMuestra?.pause(); audioMuestra = new Audio(o.dataset.muestra); audioMuestra.play(); return; }   // muestra publicada: gratis
      escuchar(o?.dataset.modelo || selModelo.value, selVoz.value, idioma, b, o?.textContent);
    });
    selVoz.insertAdjacentElement("afterend", b);
    // «Crear voz desde audios…»: la misma ventana desde cualquier selector de voz (clonación con consentimiento).
    selVoz._selModeloVoz = selModelo;
    const c = document.createElement("button");
    c.type = "button";
    c.className = "mini-btn voz-clonar";
    c.textContent = `+ ${I18N.t("clonar_voz.crear_desde_audios")}`;
    c.addEventListener("click", () => window.ClonarVoz?.abrir({
      modelo: selModelo.value,
      alCrear: (v) => selVoz._vozSelector?.elegir(v.modelo_tts, v.voz),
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
          <textarea id="vz-texto" rows="3" maxlength="${m0.max_caracteres || cat.max_caracteres}" placeholder="${I18N.t("voz.texto_ejemplo")}">${esc(texto)}</textarea></label>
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
    selector($("#vz-modelo"), $("#vz-voz"), { proyecto, actual: { modelo: m0.id, voz: voz?.voz || m0.voz_defecto } });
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
          procedencia: est.confirmado ? I18N.t("lipsync.precio_publicado") : I18N.t("lipsync.precio_estimado") })
          + " · " + [est.nombre, est.modelo_motor, est.idioma].filter(Boolean).join(" · ");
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
        Velocidad.poner($("#vz-vel"), m.velocidad_defecto || 1);
        $("#vz-texto").maxLength = m.max_caracteres || cat.max_caracteres;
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

  return { panelGenerar, muestraEn, selector, modelos, recargar, escuchar };
})();
