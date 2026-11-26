/*
 * Diálogo por plano, voces y voz por personaje (Tanda 3, fase 2).
 *
 * - Dialogos.alPintarGaleria(proyecto): en cada plano de Cine, campo «Diálogo / locución» (datos aparte, sin tocar
 *   las claves del JSON), «Generar voz» y «Animar con audio»; en cada escena, lo mismo para todos sus planos.
 *   «Generar todo lo pendiente» sigue el orden imágenes → voces → animación con audio (Dialogos.despuesDeImagenes).
 * - Dialogos.vozPersonaje(tarjeta, nombre, voz): voz propia del personaje (con muestra de voz).
 *
 * Coste visible, confirmación según el umbral de Ajustes y botones desactivados mientras envían.
 */
const Dialogos = (() => {
  "use strict";

  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => `$${Number(v).toFixed(3)}`;
  const json = (m, c) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) });
  const url = (p, resto) => `/api/proyectos/${encodeURIComponent(p)}${resto}`;

  async function api(u, opciones = {}) {
    const r = await fetch(u, opciones);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) {
      const det = d?.detail;
      const e = new Error(typeof det === "string" ? det : (det && det.mensaje) || (Array.isArray(det) ? det.map((x) => x.msg).join("; ") : `${r.status}`));
      if (det && typeof det === "object" && det.codigo) e.codigo = det.codigo;   // p. ej. «reparto_pendiente» (1.33.4)
      throw e;
    }
    return d;
  }

  // ── Reparto de voces (1.33.4): cada hablante, con su voz elegida y confirmada, ANTES de generar ninguna ──
  const SEXOS = { m: "dialogos.sexo_m", f: "dialogos.sexo_f", n: "dialogos.sexo_n" };
  const EDADES = { joven: "dialogos.edad_joven", adulta: "dialogos.edad_adulta", mayor: "dialogos.edad_mayor" };
  const ACENTOS = { "españa": "dialogos.acento_espana", latino: "dialogos.acento_latino", neutro: "dialogos.acento_neutro" };
  const TONOS = { "locutor": "dialogos.tono_locutor", "dramático": "dialogos.tono_dramatico", "divertido": "dialogos.tono_divertido",
                  "calmado": "dialogos.tono_calmado", "enérgico": "dialogos.tono_energico", "cercano": "dialogos.tono_cercano" };

  function opcionesSelect(mapa, actual, vacio) {
    return `<option value="">${esc(vacio)}</option>` + Object.entries(mapa).map(([v, k]) => `<option value="${esc(v)}" ${v === actual ? "selected" : ""}>${esc(I18N.t(k))}</option>`).join("");
  }

  // Una voz = una fila alineada: nombre y etiquetas (sexo, edad, acento, tono) a la izquierda; «Escuchar» y «Elegir» SIEMPRE en las mismas columnas a la derecha.
  function filaVozHtml(x) {
    const tono = Array.isArray(x.tono) ? x.tono : [x.uso, x.descripcion].filter(Boolean);
    const acento = x.acento_original || x.acento || "";
    const etiquetas = [x.etiqueta ? `★ ${x.etiqueta}` : "", I18N.t(SEXOS[x.sexo] || SEXOS.n), I18N.t(EDADES[x.edad] || EDADES.adulta), acento, ...tono].filter(Boolean);
    return `
        <div class="propuesta-voz" data-voz="${esc(x.voz)}" data-modelo="${esc(x.motor)}" data-muestra="${esc(x.muestra_url || "")}" data-owner="${esc(x.public_owner_id || "")}" data-nombre="${esc(x.nombre || "")}">
          <div class="pv-info"><strong class="pv-nombre">${esc(x.nombre || x.voz)}</strong>
            <span class="pv-etiquetas">${etiquetas.map((t) => `<span class="pv-tag">${esc(t)}</span>`).join("")}</span></div>
          <button type="button" class="mini-btn pv-col ${x.nativa ? "" : "btn-gasto"}" data-rv="escuchar">${I18N.t("dialogos.escuchar")}</button>
          <button type="button" class="mini-btn btn-primary pv-col" data-rv="elegir">${I18N.t(x.grupo === "cuenta" ? "dialogos.elegir_y_confirmar" : "dialogos.elegir_voz")}</button>
        </div>`;
  }

  function hablanteHtml(h) {
    const p = h.perfil || {};
    const nombre = h.es_narrador ? I18N.t("dialogos.narrador") : h.nombre;
    const nombreVoz = h.voz_nombre || h.voz?.nombre || h.voz?.voz || "";      // el NOMBRE de la voz, nunca su id en bruto
    const estado = h.confirmada ? `<span class="chip chip-ok">${I18N.t("dialogos.voz_confirmada", { voz: esc(nombreVoz) })}</span>` : `<span class="chip chip-aviso">${I18N.t("dialogos.voz_sin_confirmar")}</span>`;
    const nota = (h.motivo_nativas ? `<p class="ayuda-campo">${esc(h.motivo_nativas)}</p>` : "") + (h.aviso_idioma ? `<p class="aviso-box">${esc(h.aviso_idioma)}</p>` : "");
    const sinPropuestas = !h.necesita_perfil && !(h.propuestas || []).length;
    const propuestas = nota + (h.necesita_perfil
      ? `<p class="aviso-box">${I18N.t("dialogos.indica_sexo")}</p>`
      : sinPropuestas ? `<p class="aviso-box">${esc(h.aviso_idioma || I18N.t("dialogos.sin_propuestas"))}</p>`   // 1.33.4: siempre se enseña el motivo, nunca un panel mudo
      : `<div class="pv-lista">${(h.propuestas || []).map(filaVozHtml).join("")}</div>`);
    return `
      <div class="hablante-voz card" data-hablante="${esc(h.nombre)}" data-idioma="${esc(h.idioma || "es")}">
        <div class="ls-fila"><strong>${esc(nombre)}</strong> · ${I18N.t("dialogos.n_lineas", { n: h.lineas })} ${estado}
          <span class="chip chip-idioma" title="${esc(I18N.t("dialogos.idioma_ayuda"))}">${esc(I18N.t(h.idioma === "en" ? "dialogos.idioma_en" : "dialogos.idioma_es"))}</span></div>
        <div class="rv-filtros">
          <label class="mt-campo"><span>${I18N.t("dialogos.sexo")}</span><select class="rv-sexo">${opcionesSelect(SEXOS, p.sexo, I18N.t("dialogos.sin_indicar"))}</select></label>
          <label class="mt-campo"><span>${I18N.t("dialogos.edad")}</span><select class="rv-edad">${opcionesSelect(EDADES, p.edad, I18N.t("dialogos.sin_indicar"))}</select></label>
          <label class="mt-campo"><span>${I18N.t("dialogos.acento")}</span><select class="rv-acento">${opcionesSelect(ACENTOS, p.acento, I18N.t("dialogos.sin_indicar"))}</select></label>
          <label class="mt-campo"><span>${I18N.t("dialogos.tono")}</span><select class="rv-tono">${opcionesSelect(TONOS, p.tono, I18N.t("dialogos.sin_indicar"))}</select></label>
          <button type="button" class="mini-btn btn-primary" data-rv="perfil">${I18N.t("dialogos.proponer_voces")}</button>
        </div>
        ${propuestas}
        <div class="ls-fila"><button type="button" class="mini-btn" data-rv="todas">${I18N.t("dialogos.ver_todas")}</button></div>
        <div class="rv-todas hidden"></div>
      </div>`;
  }

  // Buscador de voces REUTILIZABLE (Reparto y editor de personajes): filtros en UNA fila arriba (sexo, edad, acento, tono, uso, texto) y lista alineada debajo.
  // `cargar(qs)` devuelve {voces, total, motivo, usos}. El que lo usa gestiona «Escuchar» y «Elegir» con los data-rv de cada fila.
  function montarBuscador(zona, perfil, cargar) {
    const p = { sexo: "", edad: "", acento: "", tono: "", ...(perfil || {}) };
    zona.innerHTML = `
      <div class="rv-filtros rt-filtros">
        <label class="mt-campo"><span>${I18N.t("dialogos.sexo")}</span><select class="rt-sexo">${opcionesSelect(SEXOS, p.sexo, I18N.t("dialogos.todos"))}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.edad")}</span><select class="rt-edad">${opcionesSelect(EDADES, p.edad, I18N.t("dialogos.todas"))}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.idioma")}</span><select class="rt-idioma"><option value="es" ${p.idioma !== "en" ? "selected" : ""}>${I18N.t("dialogos.idioma_es")}</option><option value="en" ${p.idioma === "en" ? "selected" : ""}>${I18N.t("dialogos.idioma_en")}</option></select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.acento")}</span><select class="rt-acento">${opcionesSelect(ACENTOS, p.acento, I18N.t("dialogos.todos"))}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.tono")}</span><select class="rt-tono">${opcionesSelect(TONOS, p.tono, I18N.t("dialogos.todos"))}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.uso")}</span><select class="rt-uso"><option value="">${esc(I18N.t("dialogos.todos"))}</option></select></label>
        <label class="mt-campo rt-campo-buscar"><span>${I18N.t("dialogos.buscar")}</span><input type="text" class="rt-q"></label>
        <div class="rt-acciones"><button type="button" class="mini-btn btn-primary" data-rv="filtrar">${I18N.t("dialogos.filtrar")}</button>
          <button type="button" class="mini-btn" data-rv="actualizar-voces" title="${esc(I18N.t("dialogos.actualizar_ayuda"))}">${I18N.t("dialogos.actualizar")}</button></div>
      </div>
      <p class="ayuda-campo rt-nota"></p>
      <div class="rt-lista pv-lista"></div>`;
    let refrescar = false;
    const listar = async () => {
      const val = (q) => zona.querySelector(q)?.value || "";
      const usoActual = val(".rt-uso");
      const qs = new URLSearchParams({ sexo: val(".rt-sexo"), edad: val(".rt-edad"), acento: val(".rt-acento"), tono: val(".rt-tono"), uso: usoActual, q: val(".rt-q"), idioma: val(".rt-idioma") || "es" });
      if (refrescar) { qs.set("refrescar", "true"); refrescar = false; }
      zona.querySelector(".rt-lista").textContent = I18N.t("dialogos.cargando");
      const r = await cargar(qs);
      const selUso = zona.querySelector(".rt-uso");
      if (selUso.options.length <= 1) selUso.insertAdjacentHTML("beforeend", (r.usos || []).map((u) => `<option value="${esc(u)}">${esc(u)}</option>`).join(""));
      selUso.value = usoActual;
      zona.querySelector(".rt-nota").textContent = (r.motivo ? r.motivo + " " : "") + I18N.t("dialogos.n_voces", { n: r.total, mostradas: r.voces.length });
      let grupoAnterior = "";
      const conCabecera = (x) => {
        if (!x.grupo || x.grupo === grupoAnterior) return filaVozHtml(x);
        grupoAnterior = x.grupo;
        return `<h4 class="pv-grupo">${esc(I18N.t(x.grupo === "cuenta" ? "dialogos.voces_de_tu_cuenta" : "dialogos.voice_library"))}</h4>${filaVozHtml(x)}`;
      };
      zona.querySelector(".rt-lista").innerHTML = r.voces.length ? r.voces.map(conCabecera).join("") : `<p class="aviso-box">${esc(r.motivo || I18N.t("dialogos.sin_voces_filtro"))}</p>`;
    };
    zona.addEventListener("click", (e) => {
      if (e.target.closest('[data-rv="filtrar"]')) { e.stopPropagation(); listar().catch((err) => avisar(err.message)); }
      else if (e.target.closest('[data-rv="actualizar-voces"]')) { e.stopPropagation(); refrescar = true; listar().catch((err) => avisar(err.message)); }   // recarga «Voces de tu cuenta» sin caché
    });
    return listar;
  }

  // «Ver todas»: la lista completa y filtrable con «Escuchar» y «Elegir» en cada voz.
  async function panelTodasLasVoces(proyecto, nombre, tarjeta) {
    const zona = tarjeta.querySelector(".rv-todas");
    if (!zona.classList.contains("hidden")) { zona.classList.add("hidden"); return; }
    zona.classList.remove("hidden");
    if (!zona.dataset.listo) {
      zona.dataset.listo = "1";
      const p = {};
      ["sexo", "edad", "acento"].forEach((k) => { p[k] = tarjeta.querySelector(`.rv-${k}`)?.value || ""; });   // la lista completa no arranca filtrada por tono
      p.idioma = tarjeta.dataset.idioma || "es";          // 1.33.7: el idioma detectado de los diálogos de este hablante viene preseleccionado
      zona.listar = montarBuscador(zona, p, (qs) => api(url(proyecto, `/reparto-voces/${encodeURIComponent(nombre)}/todas?${qs}`)));
    }
    await zona.listar();
  }

  async function listarTodasLasVoces(proyecto, nombre, tarjeta) {
    const zona = tarjeta.querySelector(".rv-todas");
    if (zona.listar) await zona.listar();
  }

  // ── Pestaña «Voz» del editor de personajes: la voz actual (nombre, motor, «Escuchar») y el MISMO buscador del Reparto para fijar otra ────────────
  async function vozPersonajeEditor(card, nombre) {
    const cont = card.querySelector(".ed-voz");
    if (!cont) return;
    let el;
    try { el = (await api("/api/personajes")).find((x) => x.nombre === nombre) || {}; } catch (err) { el = {}; }
    const v = el.voz;
    cont.innerHTML = `
      <div class="pv-actual card">
        ${v ? `<div class="pv-info"><strong class="pv-nombre">${esc(v.nombre_mostrado || v.nombre || v.voz)}</strong>
              <span class="pv-etiquetas"><span class="pv-tag">${esc(v.modelo_nombre || v.modelo)}</span></span></div>
            <div class="propuesta-voz pv-actual-fila" data-voz="${esc(v.voz)}" data-modelo="${esc(v.modelo)}" data-muestra="" data-owner="" data-nombre="${esc(v.nombre || "")}">
              <span></span><button type="button" class="mini-btn pv-col" data-rv="escuchar">${I18N.t("dialogos.escuchar")}</button></div>`
            : `<p class="ayuda-linea">${I18N.t("dialogos.personaje_sin_voz")}</p>`}
        <div class="ls-fila"><button type="button" class="mini-btn btn-primary" data-rv="buscar-voz">${I18N.t(v ? "dialogos.cambiar_voz" : "dialogos.elegir_una_voz")}</button>
          ${v ? `<button type="button" class="mini-btn btn-peligro" data-rv="quitar-voz">${I18N.t("dialogos.quitar_voz")}</button>` : ""}
          <button type="button" class="mini-btn" data-rv="crear-voz">${I18N.t("dialogos.crear_voz_nueva")}</button></div>
        <div class="ed-crear-voz hidden ls-fila">
          <button type="button" class="mini-btn" data-rv="clonar-voz" title="${esc(I18N.t("dialogos.clonar_ayuda"))}">${I18N.t("dialogos.clonar_voz")}</button>
          <button type="button" class="mini-btn" data-rv="disenar-voz" title="${esc(I18N.t("dialogos.disenar_ayuda"))}">${I18N.t("dialogos.disenar_voz")}</button>
        </div>
        <div class="ed-buscador hidden"></div>
        <p class="estado-linea ed-voz-estado"></p>
      </div>`;
    const estado = cont.querySelector(".ed-voz-estado");
    const guardarVoz = async (cuerpo) => {
      try {
        await api(`/api/personajes/${encodeURIComponent(nombre)}/voz`, json("PUT", cuerpo));
        avisoBreve?.(I18N.t(cuerpo.modelo ? "dialogos.voz_personaje_guardada" : "dialogos.voz_personaje_quitada", { nombre }));
        await vozPersonajeEditor(card, nombre);
      } catch (err) { estado.textContent = err.message; }
    };
    cont.onclick = async (e) => {
      const b = e.target.closest("[data-rv]");
      if (!b) return;
      e.stopPropagation();
      try {
        if (b.dataset.rv === "buscar-voz") {
          const zona = cont.querySelector(".ed-buscador");
          zona.classList.toggle("hidden");
          if (!zona.dataset.listo) { zona.dataset.listo = "1"; zona.listar = montarBuscador(zona, {}, (qs) => api(`/api/voces/buscar?${qs}`)); }
          if (!zona.classList.contains("hidden")) await zona.listar();
        } else if (b.dataset.rv === "crear-voz") {
          cont.querySelector(".ed-crear-voz").classList.toggle("hidden");
        } else if (b.dataset.rv === "clonar-voz") {
          if (typeof ClonarVoz === "undefined") { estado.textContent = I18N.t("dialogos.clonar_no_disponible"); return; }
          ClonarVoz.abrir({ modelo: "elevenlabs-directo", personaje: nombre, alCrear: () => vozPersonajeEditor(card, nombre) });
        } else if (b.dataset.rv === "disenar-voz") {
          await disenarVoz(nombre, () => vozPersonajeEditor(card, nombre));
        } else if (b.dataset.rv === "quitar-voz") {
          await guardarVoz({ modelo: "" });
        } else if (b.dataset.rv === "escuchar") {
          const f = b.closest("[data-voz]");
          if (f.dataset.muestra) new Audio(f.dataset.muestra).play(); else await Voz.escuchar(f.dataset.modelo, f.dataset.voz, "es", b);
        } else if (b.dataset.rv === "elegir") {
          const f = b.closest("[data-voz]");
          await guardarVoz({ modelo: f.dataset.modelo, voz: f.dataset.voz, velocidad: 1.0, nombre_voz: f.dataset.nombre || "", ...(f.dataset.owner ? { public_owner_id: f.dataset.owner } : {}) });
        }
      } catch (err) { estado.textContent = err.message; }
    };
  }

  // «Diseñar voz» (Voice Design de ElevenLabs, key propia): descripción → 3 previews para escuchar → guardar la elegida y asignarla al personaje.
  async function disenarVoz(personaje, alTerminar) {
    const est = await api("/api/voces/crear/estado");
    if (!est.key) { await avisar(est.aviso); return; }
    document.getElementById("disenar-voz")?.remove();
    const velo = document.createElement("div");
    velo.id = "disenar-voz";
    velo.className = "modal-reparto-velo";
    velo.innerHTML = `<div class="modal-reparto" role="dialog" aria-modal="true" tabindex="-1" style="max-width:760px;width:96%">
      <h3>${esc(I18N.t("dialogos.disenar_voz"))}</h3>
      <p class="ayuda-campo">${esc(I18N.t("dialogos.disenar_permisos", { permisos: est.disenar.permisos, coste: est.disenar.coste }))}</p>
      <div class="rv-filtros rt-filtros">
        <label class="mt-campo"><span>${I18N.t("dialogos.sexo")}</span><select class="dv-sexo">${opcionesSelect(SEXOS, "", I18N.t("dialogos.todos"))}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.edad")}</span><select class="dv-edad">${opcionesSelect(EDADES, "", I18N.t("dialogos.todas"))}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.acento")}</span><select class="dv-acento">${opcionesSelect(ACENTOS, "", I18N.t("dialogos.todos"))}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.tono")}</span><select class="dv-tono">${opcionesSelect(TONOS, "", I18N.t("dialogos.todos"))}</select></label>
      </div>
      <label class="mt-campo" style="display:block"><span>${esc(I18N.t("dialogos.disenar_descripcion"))}</span>
        <textarea class="dv-desc" rows="3" maxlength="900" placeholder="${esc(I18N.t("dialogos.disenar_ejemplo"))}"></textarea></label>
      <p class="estado-linea dv-estado" role="status"></p>
      <div class="dv-previews"></div>
      <div class="modal-acciones"><button type="button" class="mini-btn" data-c>${esc(I18N.t("dialogos.cerrar"))}</button>
        <button type="button" class="btn-primario btn-gasto" data-gen>${esc(I18N.t("dialogos.disenar_generar"))}</button></div></div>`;
    document.body.appendChild(velo);
    const q = (s) => velo.querySelector(s);
    const estadoLinea = q(".dv-estado");
    const cerrar = () => velo.remove();
    q("[data-c]").addEventListener("click", cerrar);
    q("[data-gen]").addEventListener("click", async (ev) => {
      const b = ev.currentTarget;
      const cuerpo = { sexo: q(".dv-sexo").value, edad: q(".dv-edad").value, acento: q(".dv-acento").value, tono: q(".dv-tono").value, descripcion: q(".dv-desc").value };
      if (!await confirmarAccion(I18N.t("dialogos.disenar_confirmar", { coste: est.disenar.coste }), { tipo: "gasto" })) return;
      b.disabled = true;
      estadoLinea.textContent = I18N.t("dialogos.disenar_generando");
      try {
        const r = await api("/api/voces/diseno/previews", json("POST", cuerpo));
        estadoLinea.textContent = "";
        q(".dv-previews").innerHTML = r.previews.map((p, i) => `<div class="propuesta-voz" data-id="${esc(p.id)}">
            <div class="pv-info"><strong class="pv-nombre">${esc(I18N.t("dialogos.disenar_opcion", { n: i + 1 }))}</strong></div>
            <audio controls src="${esc(p.audio)}"></audio>
            <button type="button" class="mini-btn btn-primary pv-col" data-guardar>${esc(I18N.t("dialogos.disenar_guardar"))}</button></div>`).join("");
        q(".dv-previews").onclick = async (e) => {
          const g = e.target.closest("[data-guardar]");
          if (!g) return;
          const nombre = await pedirTextoModal({ titulo: I18N.t("dialogos.disenar_voz"), etiqueta: I18N.t("dialogos.disenar_nombre"), valor: "" });
          if (!nombre) return;
          g.disabled = true;
          try {
            const res = await api("/api/voces/diseno/guardar", json("POST", { generated_voice_id: g.closest("[data-id]").dataset.id, nombre, descripcion: r.descripcion, personaje }));
            avisoBreve?.(I18N.t("dialogos.disenar_guardada", { nombre: res.nombre, personaje }));
            cerrar();
            alTerminar?.();
          } catch (err) { estadoLinea.textContent = err.message; g.disabled = false; }
        };
      } catch (err) { estadoLinea.textContent = err.message; } finally { b.disabled = false; }
    });
  }

  async function repartoVoces(proyecto) {
    document.getElementById("reparto-voces")?.remove();
    const est = await api(url(proyecto, "/reparto-voces"));
    if (!est.hablantes.length) { await avisar(I18N.t("dialogos.reparto_sin_hablantes")); return est; }
    // 1.33.4: modal con el fondo desenfocado. Si falta el perfil (sexo/edad/acento/tono) lo pide aquí; nunca un botón que no hace nada.
    const velo = document.createElement("div");
    velo.id = "reparto-voces";
    velo.className = "modal-reparto-velo";
    const caja = document.createElement("div");
    caja.className = "modal-reparto";
    caja.setAttribute("role", "dialog");
    caja.setAttribute("aria-modal", "true");
    const falta = est.hablantes.some((h) => h.necesita_perfil);
    caja.innerHTML = `
      <strong>${I18N.t("dialogos.reparto_titulo")}</strong>
      <p class="ayuda-campo">${I18N.t("dialogos.reparto_ayuda")}</p>
      <p class="ayuda-campo">${I18N.t("dialogos.motor_linea", { motor: esc(est.motor_nombre || est.motor) })}</p>
      ${falta ? `<p class="aviso-box">${I18N.t("dialogos.reparto_pide_perfil")}</p>` : ""}
      ${est.hablantes.map(hablanteHtml).join("")}
      <button type="button" class="mini-btn" data-rv="cerrar">${I18N.t("dialogos.cerrar")}</button>`;
    velo.appendChild(caja);
    document.getElementById("reparto-voces")?.remove();      // otra llamada en paralelo pudo abrir el suyo mientras esta esperaba al servidor: nunca dos modales
    document.body.appendChild(velo);
    velo.addEventListener("click", (e) => { if (e.target === velo) velo.remove(); });
    velo.addEventListener("keydown", (e) => { if (e.key === "Escape") velo.remove(); });
    caja.tabIndex = -1;
    caja.focus();
    caja.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-rv]");
      if (!b) return;
      const tarjeta = b.closest("[data-hablante]");
      const nombre = tarjeta?.dataset.hablante;
      const ruta = nombre ? url(proyecto, `/reparto-voces/${encodeURIComponent(nombre)}`) : null;
      try {
        if (b.dataset.rv === "cerrar") { velo.remove(); return; }
        if (b.dataset.rv === "todas") { await panelTodasLasVoces(proyecto, nombre, tarjeta); return; }
        if (b.dataset.rv === "filtrar") { await listarTodasLasVoces(proyecto, nombre, tarjeta); return; }
        if (b.dataset.rv === "perfil") {
          await api(ruta, json("PUT", { sexo: tarjeta.querySelector(".rv-sexo").value || null, edad: tarjeta.querySelector(".rv-edad").value || null, acento: tarjeta.querySelector(".rv-acento").value || null, tono: tarjeta.querySelector(".rv-tono").value || null }));
          await repartoVoces(proyecto);
        } else if (b.dataset.rv === "escuchar") {
          const p = b.closest("[data-voz]");
          if (p.dataset.muestra) { new Audio(p.dataset.muestra).play(); }   // voz nativa: la muestra pública de la Voice Library, gratis
          else await Voz.escuchar(p.dataset.modelo, p.dataset.voz, "es", b);
        } else if (b.dataset.rv === "elegir") {
          const p = b.closest("[data-voz]");
          await api(ruta, json("PUT", { modelo: p.dataset.modelo, voz: p.dataset.voz, confirmar: true, ...(p.dataset.owner ? { public_owner_id: p.dataset.owner, nombre_voz: p.dataset.nombre } : {}) }));
          await repartoVoces(proyecto);
          // 1.33.4: al cambiar la voz, los audios que ya existen de ese hablante se ofrecen para rehacer (con coste) en vez de «no hay pendientes».
          const claves = (est.hablantes.find((x) => x.nombre === nombre) || {}).claves || [];
          if (claves.length) {
            const e2 = await api(url(proyecto, "/voces/estimar"), json("POST", { seleccion: claves, rehacer: true }));
            if (e2.n_desactualizadas && await confirmarGasto(I18N.t("dialogos.rehacer_hablante", { nombre, n: e2.n_desactualizadas, total: usd(e2.coste_desactualizadas) }), e2.coste_desactualizadas)) {
              await generarVoces(proyecto, claves, false, true);
            }
          }
        }
      } catch (err) { await avisar(err.message); }
    });
    return est;
  }

  // ── Acciones por selección (plano «escena/plano», escena «escena» o todo) ──
  async function generarVoces(proyecto, seleccion, regenerar = false, rehacer = false) {
    let e = await api(url(proyecto, "/voces/estimar"), json("POST", { seleccion, regenerar, rehacer }));
    // 1.33.4: audios hechos con una voz sin confirmar (antes del Reparto) o con otra voz: se ofrece rehacerlos con el Reparto (con su coste).
    if (!rehacer && e.n_desactualizadas) {
      if (await confirmarGasto(I18N.t("dialogos.rehacer_pregunta", { n: e.n_desactualizadas, total: usd(e.coste_desactualizadas) }), e.coste_desactualizadas)) {
        return generarVoces(proyecto, seleccion, regenerar, true);
      }
    }
    if (!e.n) {
      await avisar(I18N.t(e.n_desactualizadas ? "dialogos.nada_voces_pero_desactualizadas" : "dialogos.nada_voces"));
      return null;
    }
    // 1.33.4: sin una voz elegida y confirmada por hablante no se genera ninguna (nunca una voz al azar ni la de por defecto).
    const reparto = await api(url(proyecto, "/reparto-voces"));
    if (reparto.hablantes.some((h) => !h.confirmada && !h.todas_con_voz_propia)) { await repartoVoces(proyecto); return null; }
    const ok = await confirmarGasto(I18N.t("dialogos.confirmar_voces", { n: e.n, total: usd(e.coste_total) }), e.coste_total);
    if (!ok) return null;
    const r = await api(url(proyecto, "/voces"), json("POST", { seleccion, regenerar, rehacer }));
    const job = await esperarJob(r.job_id, I18N.t("dialogos.etiqueta_voces"));
    const res = job.resultado;
    avisoBreve?.(I18N.t("dialogos.voces_listas", { n: res.hechos.length, fallidos: res.fallidos.length, coste: usd(res.coste_total) }));
    return res;
  }

  async function animar(proyecto, seleccion) {
    const e = await api(url(proyecto, "/animar-audio/estimar"), json("POST", { seleccion }));
    if (!e.n) { await avisar(I18N.t("dialogos.nada_animar")); return null; }
    const ok = await confirmarGasto(I18N.t("dialogos.confirmar_animar", { n: e.n, total: usd(e.coste_total) }), e.coste_total);
    if (!ok) return null;
    const r = await api(url(proyecto, "/animar-audio"), json("POST", { seleccion }));
    const job = await esperarJob(r.job_id, I18N.t("dialogos.etiqueta_animar"));
    const res = job.resultado;
    avisoBreve?.(I18N.t("dialogos.animacion_lista", { n: res.hechos.length, fallidos: res.fallidos.length, coste: usd(res.coste_total) }));
    return res;
  }

  async function envolverBoton(boton, fn) {     // sin recargar la galería (el Montaje se abre aparte)
    boton.disabled = true;
    try { return await fn(); } catch (err) { await avisar(err.message); } finally { boton.disabled = false; }
    return null;
  }

  async function envolver(boton, fn) {
    boton.disabled = true;
    try {
      const r = await fn();
      if (r && typeof cargarGaleriaCine === "function") await cargarGaleriaCine();
      return r;
    } catch (err) {
      await avisar(err.message);
    } finally {
      boton.disabled = false;
    }
    return null;
  }

  // ── Opciones de voz de un plano ──────────────────────────────
  // Quién habla (automático = primer personaje del plano), motor, voz y velocidad. Opcional: sin tocar nada se usa la voz
  // del personaje o la de por defecto del proyecto. «Generar voz con estas opciones» las guarda y genera (con coste y confirmación).
  async function pintarOpcionesVoz(panel, c) {
    panel.dataset.listo = "1";
    const [cat, info, reparto, cuenta] = await Promise.all([
      Voz.modelos(), api(c.rutaDialogo),
      api(url(c.proyecto, "/reparto-voces")).catch(() => ({ hablantes: [] })),
      api("/api/voces/mi-cuenta?refrescar=true").catch(() => ({ voces: [] })),
    ]);
    const propia = info.voz || null;
    // 1.33.4: TODOS los personajes de la biblioteca: primero los del proyecto, luego los generales; el Narrador siempre arriba.
    const orden = reparto.personajes_orden || { proyecto: [], generales: [] };
    const delProyecto = [...new Set([...(reparto.hablantes || []).map((h) => h.nombre).filter((n) => n !== "narrador"), ...orden.proyecto])];
    const generales = (orden.generales || []).filter((n) => !delProyecto.includes(n));
    const quien = c.guardado.personaje || "";
    const todosLosNombres = ["narrador", ...delProyecto, ...generales];
    if (quien && !todosLosNombres.includes(quien)) generales.push(quien);
    const opcionesPersonajes = (sel) => `
          <optgroup label="${esc(I18N.t("dialogos.del_proyecto"))}"><option value="narrador" ${sel === "narrador" ? "selected" : ""}>${esc(I18N.t("dialogos.narrador"))}</option>
            ${delProyecto.map((n) => `<option value="${esc(n)}" ${n === sel ? "selected" : ""}>${esc(n)}</option>`).join("")}</optgroup>
          ${generales.length ? `<optgroup label="${esc(I18N.t("dialogos.generales"))}">${generales.map((n) => `<option value="${esc(n)}" ${n === sel ? "selected" : ""}>${esc(n)}</option>`).join("")}</optgroup>` : ""}`;
    const modo0 = info.en_camara === true ? "lipsync" : info.en_camara === false ? "voz_en_off" : "auto";
    const etiquetaHablante = (n) => (n === "narrador" ? I18N.t("dialogos.narrador") : n);
    const vozReparto = info.voz_reparto && info.voz_reparto.voz ? `${info.voz_reparto.voz}${info.voz_reparto.confirmada ? " ✓" : ""}` : "";
    const m0 = cat.modelos.find((m) => m.id === (propia || info.voz_efectiva).modelo) || cat.modelos[0];
    const v0 = (propia || info.voz_efectiva).voz || m0.voz_defecto;
    panel.innerHTML = `
      <strong>${esc(I18N.t("dialogos.opciones_voz"))}</strong>
      <p class="nota-campo">${esc(I18N.t("dialogos.opciones_nota"))}</p>
      <p class="ayuda-campo">${esc(I18N.t("dialogos.voz_del_reparto", { nombre: etiquetaHablante(info.hablante_efectivo || "narrador"), voz: vozReparto || I18N.t("dialogos.sin_confirmar") }))}
        <button type="button" class="mini-btn" data-ov="reparto">${I18N.t("dialogos.reparto_boton")}</button></p>
      <div class="ls-fila">
        <label class="mt-campo"><span>${I18N.t("dialogos.quien_habla")}</span><select class="ov-quien">
          <option value="">${esc(I18N.t("dialogos.quien_auto", { nombre: etiquetaHablante(info.hablante_efectivo || "narrador") }))}</option>
          ${opcionesPersonajes(quien)}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.modelo")}</span><select class="ov-modelo">
          <option value="">${esc(I18N.t("dialogos.voz_auto"))}</option>
          ${cat.modelos.map((m) => `<option value="${m.id}" ${propia && m.id === m0.id ? "selected" : ""}>${esc(m.nombre)}</option>`).join("")}</select></label>
        <label class="mt-campo ov-propia"><span>${I18N.t("dialogos.voz")}</span><select class="ov-voz">
          ${m0.voces.map((v) => `<option value="${esc(v)}" ${v === v0 ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
        <label class="mt-campo ov-propia"><span>${I18N.t("dialogos.velocidad")}</span>
          ${Velocidad.campo({ class: "ov-vel" }, (propia || {}).velocidad || m0.velocidad_defecto || 1)}</label>
      </div>
      <details class="ov-avanzado" ${modo0 !== "auto" ? "open" : ""}>
        <summary>${I18N.t("dialogos.opciones_avanzadas")}</summary>
        <p class="ayuda-campo">${I18N.t("dialogos.modo_ayuda")}</p>
        <div class="ls-fila">
          <label class="mt-campo"><span>${I18N.t("dialogos.modo_linea")}</span><select class="ov-modo">
            <option value="auto" ${modo0 === "auto" ? "selected" : ""}>${esc(I18N.t("dialogos.modo_auto", { modo: etiquetaModo(info.modo_voz) }))}</option>
            <option value="lipsync" ${modo0 === "lipsync" ? "selected" : ""}>${esc(I18N.t("dialogos.modo_lipsync_opcion"))}</option>
            <option value="voz_en_off" ${modo0 === "voz_en_off" ? "selected" : ""}>${esc(I18N.t("dialogos.modo_en_off_opcion"))}</option></select></label>
          <label class="mt-campo ov-como ${modo0 === "lipsync" ? "" : "hidden"}"><span>${I18N.t("dialogos.se_ve_como")}</span><select class="ov-como-sel">
            ${opcionesPersonajes(info.en_camara_como || "")}</select></label>
        </div>
      </details>
      <div class="ls-fila">
        <button type="button" class="mini-btn" data-ov="guardar">${I18N.t("dialogos.guardar_opciones")}</button>
        <button type="button" class="mini-btn" data-ov="fijar" title="${esc(I18N.t("dialogos.fijar_ayuda"))}">${I18N.t("dialogos.fijar_voz")}</button>
        <button type="button" class="mini-btn btn-gasto" data-ov="generar">${I18N.t("dialogos.generar_con_opciones")}</button>
      </div>
      <p class="estado-linea ov-estado"></p>`;
    const $ = (q) => panel.querySelector(q);
    const selModelo = $(".ov-modelo");
    const selVoz = $(".ov-voz");
    const escuchar = Voz.muestraEn(selModelo, selVoz);
    const actualizar = () => {
      const propiaOn = !!selModelo.value;
      panel.querySelectorAll(".ov-propia").forEach((x) => x.classList.toggle("hidden", !propiaOn));
      escuchar?.classList.toggle("hidden", !propiaOn);
    };
    $(".ov-modo").addEventListener("change", () => $(".ov-como").classList.toggle("hidden", $(".ov-modo").value !== "lipsync"));
    selModelo.addEventListener("change", () => {
      const m = cat.modelos.find((x) => x.id === selModelo.value);
      if (m) {
        // ElevenLabs: primero la voz confirmada en el Reparto y las voces de TU cuenta; después las de siempre
        const extra = m.id === "elevenlabs-directo"
          ? [...(info.voz_reparto && info.voz_reparto.modelo === "elevenlabs-directo" ? [info.voz_reparto.voz] : []), ...(cuenta.voces || []).map((v) => v.voz)] : [];
        const nombres = Object.fromEntries((cuenta.voces || []).map((v) => [v.voz, v.nombre]));
        const lista = [...new Set([...extra, ...m.voces])];
        selVoz.innerHTML = lista.map((v) => `<option value="${esc(v)}" ${v === (extra[0] || m.voz_defecto) ? "selected" : ""}>${esc(nombres[v] ? `${nombres[v]} (${I18N.t("dialogos.tu_cuenta")})` : v)}</option>`).join("");
        Velocidad.poner($(".ov-vel"), m.velocidad_defecto || 1);
      }
      actualizar();
    });
    actualizar();
    const opciones = () => (selModelo.value
      ? { modelo: selModelo.value, voz: selVoz.value, velocidad: Velocidad.leer($(".ov-vel")) } : {});
    const msg = (t, error = false) => { const e = $(".ov-estado"); e.textContent = t || ""; e.classList.toggle("json-error", error); };
    const costeGenerar = async () => {
      try {
        const e = await api(url(c.proyecto, "/voces/estimar"), json("POST", { seleccion: [c.clave], regenerar: true }));
        ponerCoste(panel.querySelector('[data-ov="generar"]'), e.coste_total, e.n);
      } catch (err) { /* sin estimación: la confirmación la pedirá igualmente */ }
    };
    costeGenerar();
    panel.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-ov]");
      if (!b) return;
      e.stopPropagation();
      if (b.dataset.ov === "reparto") { repartoVoces(c.proyecto).catch((err) => avisar(err.message)); return; }
      if (b.dataset.ov === "fijar") {
        // «Fijar como voz de este personaje»: la voz elegida pasa a su ficha y queda confirmada en el Reparto de todos sus proyectos.
        const hablante = $(".ov-quien").value || info.hablante_efectivo || "narrador";
        const o = opciones();
        if (hablante === "narrador") { msg(I18N.t("dialogos.fijar_narrador"), true); return; }
        if (!o.modelo || !o.voz) { msg(I18N.t("dialogos.fijar_elige_voz"), true); return; }
        const nombreVoz = $(".ov-voz")?.selectedOptions?.[0]?.textContent || o.voz;
        try {
          await api(`/api/personajes/${encodeURIComponent(hablante)}/voz`, json("PUT", { modelo: o.modelo, voz: o.voz, velocidad: o.velocidad || 1, nombre_voz: nombreVoz }));
          msg(I18N.t("dialogos.fijar_hecho", { voz: nombreVoz, personaje: hablante }));
          avisoBreve?.(I18N.t("dialogos.fijar_hecho", { voz: nombreVoz, personaje: hablante }));
        } catch (err) { msg(err.message, true); }
        return;
      }
      await c.envolver(b, async () => {
        try {
          c.guardado.personaje = $(".ov-quien").value;
          c.guardado.modo_voz = $(".ov-modo").value;
          c.guardado.en_camara_como = $(".ov-modo").value === "lipsync" ? $(".ov-como-sel").value : "";
          await c.guardar(opciones());
          await refrescarEtiquetaModo(c);
          if (b.dataset.ov === "guardar") { msg(I18N.t("dialogos.opciones_guardadas")); costeGenerar(); return null; }
          if (!c.texto().trim()) { msg(I18N.t("dialogos.escribe_dialogo"), true); return null; }
          msg("");
          return generarVoces(c.proyecto, [c.clave], true);
        } catch (err) {
          msg(err.message, true);
          return null;
        }
      });
    });
  }

  // ── «Animar» con interruptor «Con audio» (1.33.4) ────────────────────────────────────────────────────────────────
  // Por defecto activado SOLO si el plano tiene diálogo o locución. Sin el interruptor no se gasta en voz. El coste mostrado cambia con él.
  async function costeConAudio(proyecto, clave) {
    const [v, a] = await Promise.all([api(url(proyecto, "/voces/estimar"), json("POST", { seleccion: [clave] })),
      api(url(proyecto, "/animar-audio/estimar"), json("POST", { seleccion: [clave] }))]);
    const voz = (v.planos || []).filter((x) => x.clave === clave).reduce((s, x) => s + x.coste, 0);
    const anim = (a.planos || []).filter((x) => x.clave === clave).reduce((s, x) => s + x.coste, 0);
    return { voz, animar: anim, total: voz + anim, n: (a.planos || []).length };
  }

  function conectarInterruptorAudio(card, proyecto, clave, tieneDialogo, enOff = false) {
    const caja = card.querySelector(".campo-animar-audio");
    if (!caja || caja.dataset.listo) return;
    caja.dataset.listo = "1";
    caja.checked = tieneDialogo;
    const nota = card.querySelector(".animar-audio-nota");
    const coste = card.querySelector(".animar-panel .costo-estimado");
    const panel = card.querySelector(".animar-panel");
    const selectores = () => panel?.querySelectorAll(".campo-animar-modelo, .campo-animar-duracion, .campo-animar-resolucion, .hg-extras select, .hg-extras input");
    const aplicar = async () => {
      const con = caja.checked;
      nota?.classList.toggle("hidden", !con);
      // Voz en off (narrador/locutor): se anima con el modelo elegido y la voz va como pista de audio: NADA se bloquea. Solo el lip-sync
      // (personaje visible hablando en cuadro) usa su propio modelo; entonces se explica cuál y por qué el modelo de arriba no cuenta.
      selectores()?.forEach((el) => { el.disabled = con && !enOff && tieneDialogo; });
      if (!con) { if (nota) nota.textContent = ""; panel?.querySelector(".campo-animar-duracion")?.dispatchEvent(new Event("input", { bubbles: true })); return; }
      if (!tieneDialogo) { if (nota) nota.textContent = I18N.t("dialogos.coste_con_audio_sin_texto"); return; }
      try {
        if (enOff) {
          const v = await api(url(proyecto, "/voces/estimar"), json("POST", { seleccion: [clave] }));
          if (nota) nota.textContent = I18N.t("dialogos.audio_en_off_nota", { voz: v.n ? usd(v.coste_total) : usd(0) }) + (v.n ? "" : " " + I18N.t("dialogos.audio_en_off_ya_tiene"));
          panel?.querySelector(".campo-animar-duracion")?.dispatchEvent(new Event("input", { bubbles: true }));    // el precio del vídeo sigue visible
        } else {
          const c = await costeConAudio(proyecto, clave);
          const a = await api(url(proyecto, "/animar-audio/estimar"), json("POST", { seleccion: [clave] }));
          const modelo = (a.planos || [])[0]?.modelo || "";
          if (nota) nota.textContent = c.n ? I18N.t("dialogos.audio_lipsync_nota", { modelo, voz: usd(c.voz), lip: usd(c.animar), total: usd(c.total) }) : I18N.t("dialogos.coste_con_audio_sin_texto");
          if (coste && c.n) coste.textContent = I18N.t("dialogos.coste_con_audio", { voz: usd(c.voz), anim: usd(c.animar), total: usd(c.total) });
        }
      } catch (err) { if (nota) nota.textContent = ""; }
    };
    caja.addEventListener("change", aplicar);
    aplicar();
  }

  // Escena entera con audio: Reparto confirmado → voces que falten (con su coste) → animación con lip-sync.
  async function animarEscenaConAudio(proyecto, escena, opciones = null) {
    const reparto = await api(url(proyecto, "/reparto-voces"));
    if (reparto.hablantes.some((h) => h.claves.some((c) => c.split("/")[0] === escena) && !h.confirmada && !h.todas_con_voz_propia)) { await repartoVoces(proyecto); return null; }
    // El plan de «Animar todo» ya incluye las voces que faltan y decide por plano: voz en off → animación normal + pista de audio; personaje
    // visible hablando → lip-sync. Una sola aprobación con el coste total.
    await window.animarTodo([escena], false, opciones);
    return null;
  }

  async function animarConAudio(proyecto, escena, plano) {
    const clave = `${escena}/${plano}`;
    const reparto = await api(url(proyecto, "/reparto-voces"));
    if (reparto.hablantes.some((h) => h.claves.includes(clave) && !h.confirmada && !h.todas_con_voz_propia)) { await repartoVoces(proyecto); return null; }
    const e = await api(url(proyecto, "/voces/estimar"), json("POST", { seleccion: [clave] }));
    if (e.n) {   // falta la voz de este plano: se genera (con su coste y confirmación) y después se anima
      const ok = await confirmarGasto(I18N.t("dialogos.confirmar_voces", { n: e.n, total: usd(e.coste_total) }), e.coste_total);
      if (!ok) return null;
      const r = await api(url(proyecto, "/voces"), json("POST", { seleccion: [clave] }));
      await esperarJob(r.job_id, I18N.t("dialogos.etiqueta_voces"));
    }
    const dlg = ((await api(url(proyecto, "/dialogos"))).dialogos || {})[clave] || {};
    if (dlg.voz_en_off) return { voz_en_off: true, listo: true };     // sin lip-sync: la voz queda como pista de audio del plano (Montaje) y se anima normal
    const res = await animar(proyecto, [clave]);
    return res;
  }

  // Etiqueta informativa: «Lip-sync: crupier» o «Voz en off: narrador» (se cambia en Opciones de voz → Opciones avanzadas).
  function etiquetaModo(m) {
    if (!m) return "";
    return I18N.t(m.modo === "lipsync" ? "dialogos.modo_lipsync" : "dialogos.modo_en_off", { nombre: m.nombre === "narrador" ? I18N.t("dialogos.narrador").toLowerCase() : m.nombre });
  }
  function chipModo(dl) {
    if (!dl.texto || !dl.modo_voz) return "";
    return `<span class="chip chip-modo chip-modo-${esc(dl.modo_voz.modo)}" data-modo-voz title="${esc(I18N.t("dialogos.modo_cambiar_ayuda"))}">${esc(etiquetaModo(dl.modo_voz))}</span>`;
  }
  async function refrescarEtiquetaModo(c) {
    try {
      const info = await api(c.rutaDialogo);
      const chip = document.querySelector(`.plano-card[data-escena="${CSS.escape(c.clave.split("/")[0])}"][data-plano="${CSS.escape(c.clave.split("/")[1])}"] [data-modo-voz]`);
      if (chip) { chip.textContent = etiquetaModo(info.modo_voz); chip.className = `chip chip-modo chip-modo-${info.modo_voz.modo}`; }
    } catch (err) { /* sin etiqueta: no es crítico */ }
  }

  function chipEstadoVoz(dl) {
    if (dl.voz_estado === "sin_confirmar") return `<span class="chip-aviso" title="${esc(I18N.t("dialogos.voz_sin_confirmar_ayuda"))}">${I18N.t("dialogos.audio_voz_sin_confirmar")}</span>`;
    if (dl.voz_estado === "voz_cambiada") return `<span class="chip-aviso">${I18N.t("dialogos.voz_cambiada")}</span>`;
    return dl.voz_al_dia ? "" : `<span class="chip-aviso">${I18N.t("dialogos.voz_desactualizada")}</span>`;
  }

  // ── «Actualizar prompts a las reglas nuevas» (proyectos antiguos): en seco, revisable antes de guardar ───────────────
  async function actualizarPrompts(proyecto) {
    document.getElementById("actualizar-prompts")?.remove();
    const plan = await api(url(proyecto, "/actualizar-prompts/plan"));
    if (!plan.n) { await avisar(I18N.t("dialogos.actualizar_nada")); return; }
    const velo = document.createElement("div");
    velo.id = "actualizar-prompts";
    velo.className = "modal-reparto-velo";
    const caja = document.createElement("div");
    caja.className = "modal-reparto";
    caja.setAttribute("role", "dialog");
    caja.setAttribute("aria-modal", "true");
    caja.innerHTML = `
      <strong>${I18N.t("dialogos.actualizar_titulo")}</strong>
      <p class="ayuda-campo">${I18N.t("dialogos.actualizar_ayuda")}</p>
      ${plan.cambios.map((c, i) => `
        <label class="card"><input type="checkbox" class="ap-marca" data-i="${i}" checked>
          <strong>${esc(c.clave)}${c.plano ? "" : ""} · ${esc(c.campo)}</strong>
          <span class="ayuda-campo">${esc(c.motivo)}</span>
          <del class="ayuda-campo">${esc(c.antes ?? "")}</del>
          <ins>${esc(c.despues ?? "")}</ins></label>`).join("")}
      <div class="card-actions">
        <button type="button" class="mini-btn btn-primary" data-ap="guardar">${I18N.t("dialogos.actualizar_guardar")}</button>
        <button type="button" class="mini-btn" data-ap="cerrar">${I18N.t("dialogos.cerrar")}</button>
      </div>
      <p class="estado-linea"></p>`;
    velo.appendChild(caja);
    document.body.appendChild(velo);
    velo.addEventListener("click", (e) => { if (e.target === velo) velo.remove(); });
    caja.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-ap]");
      if (!b) return;
      if (b.dataset.ap === "cerrar") { velo.remove(); return; }
      const marcados = [...caja.querySelectorAll(".ap-marca:checked")].map((x) => plan.cambios[Number(x.dataset.i)]);
      if (!marcados.length) { caja.querySelector(".estado-linea").textContent = I18N.t("dialogos.actualizar_ninguno"); return; }
      b.disabled = true;
      try {
        const r = await api(url(proyecto, "/actualizar-prompts"), json("POST", { cambios: marcados }));
        velo.remove();
        avisoBreve?.(r.origen_guardado ? I18N.t("dialogos.actualizar_guardado", { n: r.aplicados, archivo: r.origen_guardado }) : I18N.t("dialogos.actualizar_guardado_manifiesto", { n: r.aplicados }));
        if (typeof cargarGaleriaCine === "function") await cargarGaleriaCine();
      } catch (err) { caja.querySelector(".estado-linea").textContent = err.message; b.disabled = false; }
    });
  }

  // Tres salidas: Actualizar el montaje existente · Crear uno nuevo · Cancelar. Devuelve "actualizar" | "nuevo" | null.
  async function elegirMontajeDestino(texto, existente) {
    const r = await elegirOpcion({
      titulo: I18N.t("dialogos.montaje_boton"),
      cuerpo: `${texto}

${I18N.t("dialogos.montaje_ya_hay", { nombre: existente.nombre })}`,
      botones: [
        { texto: I18N.t("dialogos.montaje_cancelar"), valor: null, clase: "dlg-btn-cancelar" },
        { texto: I18N.t("dialogos.montaje_crear_nuevo"), valor: "nuevo", clase: "dlg-btn-cancelar" },
        { texto: I18N.t("dialogos.montaje_actualizar"), valor: "actualizar", clase: "dlg-btn-ok" },
      ],
      focoInicial: 2,
    });
    return r || null;
  }

  // «Enviar a Montaje» (desde Cine: proyecto entero o una escena). Avisa ANTES de qué planos faltan y qué entra como imagen fija.
  async function enviarAMontaje(proyecto, escena = "") {
    const previa = await api(url(proyecto, `/enviar-a-montaje/previa${escena ? `?escena=${encodeURIComponent(escena)}` : ""}`));
    const n = previa.con_video.length + previa.fijos.length;
    if (!n) { await avisar(I18N.t("dialogos.montaje_nada")); return null; }
    const lineas = [I18N.t("dialogos.montaje_resumen", { n: previa.con_video.length, fijos: previa.fijos.length })];
    if (previa.fijos.length) lineas.push(I18N.t("dialogos.montaje_fijos", { v: previa.fijos.map((f) => `${f.clave} (${f.segundos} s)`).join(", ") }));
    if (previa.omitidos.length) lineas.push(I18N.t("dialogos.montaje_omitidos", { v: previa.omitidos.map((o) => o.clave).join(", ") }));
    if (previa.sin_seleccion.length) lineas.push(I18N.t("dialogos.montaje_sin_seleccion", { v: previa.sin_seleccion.join(", ") }));
    let actualizar = "";
    if (!escena && (previa.existentes || []).length) {
      // Ya hay un montaje de este proyecto: Actualizarlo (el plan nuevo se aplica al abrirlo) o Crear uno nuevo.
      const ex = previa.existentes[0];
      const eleccion = await elegirMontajeDestino(lineas.join("\n\n"), ex);
      if (!eleccion) return null;
      if (eleccion === "actualizar") actualizar = ex.id;
    } else if (!await confirmarAccion(lineas.join("\n\n"))) return null;
    const r = await api(url(proyecto, "/enviar-a-montaje"), json("POST", { escenas: escena ? [escena] : null, actualizar }));
    try { sessionStorage.setItem("fui.montaje_desde_cine", proyecto); } catch (e) { /* sin almacenamiento */ }
    const inf = r.informe || {};
    if ((inf.avisos || []).length) avisoBreve?.(inf.avisos.slice(0, 3).join(" · "));
    if (typeof abrirRuta === "function") abrirRuta(["montaje", r.proyecto, r.montaje_id]);
    return r;
  }

  // «Pronunciación»: corrige UNA palabra (diccionario del proyecto) y rehace solo las líneas que la llevan, con su coste.
  async function corregirPronunciacion(proyecto, clave, textoLinea) {
    const palabra = await pedirTextoModal({ titulo: I18N.t("dialogos.pronunciacion"), etiqueta: I18N.t("dialogos.pron_palabra"), valor: "", ayuda: I18N.t("dialogos.pron_ayuda", { texto: (textoLinea || "").slice(0, 120) }) });
    if (!palabra) return;
    const actual = ((await api(url(proyecto, "/pronunciacion"))).palabras || {})[palabra] || "";
    const pron = await pedirTextoModal({ titulo: I18N.t("dialogos.pronunciacion"), etiqueta: I18N.t("dialogos.pron_como", { palabra }), valor: actual, ayuda: I18N.t("dialogos.pron_como_ayuda") });
    if (pron === null) return;
    const r = await api(url(proyecto, "/pronunciacion/palabra"), json("POST", { palabra, pronunciacion: pron }));
    if (!r.claves.length) { await avisar(I18N.t("dialogos.pron_sin_lineas", { palabra })); return; }
    const ok = await confirmarGasto(I18N.t("dialogos.pron_rehacer", { palabra, n: r.n, total: usd(r.coste) }), r.coste);
    if (!ok) return;
    await generarVoces(proyecto, r.claves, true);
  }

  // ── Galería de Cine ──────────────────────────────────────────
  async function alPintarGaleria(proyecto) {
    if (!proyecto || proyecto === "_sueltos") return;
    let datos;
    try { datos = await api(url(proyecto, "/dialogos")); } catch (err) { return; }
    const d = datos.dialogos || {};

    document.querySelectorAll(".plano-card[data-escena][data-plano]").forEach((card) => {
      card.querySelector(".plano-dialogo")?.remove();
      const escena = card.dataset.escena;
      const plano = card.dataset.plano;
      const clave = `${escena}/${plano}`;
      const dl = d[clave] || {};
      const acciones = card.querySelector(".card-actions");
      if (!acciones) return;
      const caja = document.createElement("div");
      caja.className = "plano-dialogo";
      caja.innerHTML = `
        <label class="etiqueta-campo">${I18N.t("dialogos.dialogo")}</label>
        <textarea rows="2" maxlength="3000" class="campo-dialogo" placeholder="${esc(I18N.t("dialogos.dialogo_ejemplo"))}">${esc(dl.texto || "")}</textarea>
        <div class="card-actions">
          <button type="button" class="mini-btn" data-dl="guardar">${I18N.t("dialogos.guardar_dialogo")}</button>
          <button type="button" class="mini-btn" data-dl="opciones" aria-expanded="false">${I18N.t("dialogos.opciones_voz")}</button>
          <button type="button" class="mini-btn" data-dl="voz">${I18N.t("dialogos.generar_voz")}</button>
          <button type="button" class="mini-btn" data-dl="pronunciacion" title="${esc(I18N.t("dialogos.pronunciacion_ayuda"))}">${I18N.t("dialogos.pronunciacion")}</button>
        </div>
        <div class="plano-voz-opciones voz-panel hidden"></div>
        ${dl.audio_url ? `<audio controls preload="none" src="${esc(dl.audio_url)}"></audio>
          ${chipEstadoVoz(dl)}` : ""}
        ${chipModo(dl)}
        <p class="estado-linea"></p>`;
      acciones.parentNode.insertBefore(caja, acciones);
      // 1.33.8: en el paso Audio, el diálogo (hablante + línea, en off o en cámara) se lee bajo la miniatura, solo lectura; se edita desde el ⚙ de la tarjeta.
      card.querySelector(".cp-dialogo-ro")?.remove();
      const ro = document.createElement("div");
      ro.className = "cp-dialogo-ro";
      const pintarRo = () => {
        const t = (caja.querySelector(".campo-dialogo").value || "").trim();
        ro.hidden = !t;
        ro.innerHTML = t ? `<span class="cp-dlg-quien">${esc(dl.modo_voz ? etiquetaModo(dl.modo_voz) : (dl.personaje || ""))}</span><q>${esc(t)}</q>` : "";
      };
      pintarRo();
      caja.querySelector(".campo-dialogo").addEventListener("input", pintarRo);
      (card.querySelector(".plano-media") || card.firstElementChild).insertAdjacentElement("afterend", ro);
      // 1.33.6: panel único «Animar» con «Sincronizar labios»; la voz en off sigue con su interruptor de siempre.
      if (!(typeof AnimarSync !== "undefined" && AnimarSync.conectar(card, proyecto, escena, plano, { tieneDialogo: !!(dl.texto || "").trim(), enOff: !!dl.voz_en_off }))) {
        conectarInterruptorAudio(card, proyecto, clave, !!(dl.texto || "").trim(), !!dl.voz_en_off);
      }
      const estado = caja.querySelector(".estado-linea");
      const rutaDialogo = url(proyecto, `/escenas/${encodeURIComponent(escena)}/planos/${encodeURIComponent(plano)}/dialogo`);
      // «Quién habla» y la voz propia del plano viven en el panel de opciones; hasta abrirlo se conserva lo guardado.
      const guardado = { personaje: dl.personaje || "", modo_voz: undefined, en_camara_como: undefined };
      const texto = () => caja.querySelector(".campo-dialogo").value;
      const guardar = async (voz) => {
        await api(rutaDialogo, json("PUT", { texto: texto(), personaje: guardado.personaje, ...(voz !== undefined ? { voz } : {}),
          ...(guardado.modo_voz ? { modo_voz: guardado.modo_voz, en_camara_como: guardado.en_camara_como || "" } : {}) }));
      };
      const panel = caja.querySelector(".plano-voz-opciones");
      caja.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-dl]");
        if (!b) return;
        e.stopPropagation();
        if (b.dataset.dl === "pronunciacion") { await corregirPronunciacion(proyecto, clave, texto()); return; }
        if (b.dataset.dl === "opciones" || b.dataset.dl === "voz") {
          // «Generar voz» no genera a ciegas: abre las opciones (motor, voz, velocidad, quién habla) y se genera desde ahí.
          const abrir = b.dataset.dl === "voz" || panel.classList.contains("hidden");
          if (abrir && !panel.dataset.listo) await pintarOpcionesVoz(panel, { proyecto, rutaDialogo, clave, guardado, texto, guardar, envolver });
          panel.classList.toggle("hidden", !abrir);
          caja.querySelector('[data-dl="opciones"]').setAttribute("aria-expanded", abrir ? "true" : "false");
          if (abrir) panel.scrollIntoView({ block: "nearest" });
          return;
        }
        await envolver(b, async () => {
          if (b.dataset.dl === "guardar") { await guardar(); estado.textContent = I18N.t("dialogos.dialogo_guardado"); return null; }
          await guardar();
          return animar(proyecto, [clave]);
        });
      });
    });

    // Por escena y por proyecto.
    document.querySelectorAll(".escena-seccion[data-escena]").forEach((sec) => {
      sec.querySelector(".escena-dialogos")?.remove();
      const escena = sec.dataset.escena;
      if (!sec.querySelector(".plano-card")) return;
      const barra = document.createElement("div");
      barra.className = "escena-dialogos card-actions";
      const tieneDialogo = Object.entries(d).some(([k, v]) => k.startsWith(`${escena}/`) && (v?.texto || "").trim());
      // 1.33.4: Reparto de voces con botón propio en la cabecera de la escena; «Animar la escena» único con el interruptor «Con audio».
      const cab = sec.querySelector(".escena-header-actions");
      if (cab && !cab.querySelector('[data-dl="reparto-escena"]')) {
        const rv = document.createElement("button");
        rv.type = "button";
        rv.className = "mini-btn";
        rv.dataset.dl = "reparto-escena";
        rv.textContent = I18N.t("dialogos.reparto_escena");
        rv.addEventListener("click", (ev) => { ev.stopPropagation(); repartoVoces(proyecto).catch((err) => avisar(err.message)); });
        cab.prepend(rv);
        const mt = document.createElement("button");
        mt.type = "button";
        mt.className = "mini-btn";
        mt.dataset.dl = "montaje-escena";
        mt.textContent = I18N.t("dialogos.montaje_boton");
        mt.title = I18N.t("dialogos.montaje_ayuda_escena");
        mt.addEventListener("click", (ev) => { ev.stopPropagation(); envolverBoton(mt, () => enviarAMontaje(proyecto, escena)); });
        cab.prepend(mt);
      }
      barra.innerHTML = `
        <button type="button" class="mini-btn btn-gasto" data-dl="voces-escena" data-escena="${esc(escena)}">${I18N.t("dialogos.voces_escena")}</button>
        <button type="button" class="mini-btn btn-gasto hidden" data-dl="rehacer-escena" data-escena="${esc(escena)}">${I18N.t("dialogos.rehacer_voces")}</button>
        <label class="check-linea"><input type="checkbox" class="escena-con-audio" ${tieneDialogo ? "checked" : ""}> ${I18N.t("dialogos.animar_escena_audio")}</label>
        <button type="button" class="mini-btn btn-gasto" data-dl="animar-escena" data-escena="${esc(escena)}">${I18N.t("dialogos.animar_escena")}</button>`;
      const primera = sec.querySelector(".plano-card");
      primera.parentNode.insertBefore(barra, primera);
      barra.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-dl]");
        if (!b) return;
        e.stopPropagation();
        if (b.dataset.dl === "voces-escena") { await envolver(b, () => generarVoces(proyecto, [escena])); return; }
        if (b.dataset.dl === "rehacer-escena") { await envolver(b, () => generarVoces(proyecto, [escena], false, true)); return; }
        // 1.33.4: nunca se anima con un modelo o una duración por defecto sin preguntar: primero el panel (modelo, duración, resolución, Con audio y coste).
        const o = await window.panelAnimar([escena], !!barra.querySelector(".escena-con-audio")?.checked, I18N.t("dialogos.animar_escena_titulo", { escena }));
        if (!o) return;
        const opciones = { modelo: o.modelo, duracion: o.duracion, resolucion: o.resolucion };
        if (!o.mudo) {
          await envolver(b, () => animarEscenaConAudio(proyecto, escena, opciones));
        } else {
          b.disabled = true;
          try { await window.animarTodo([escena], true, opciones); } finally { b.disabled = false; }     // apagado = animación MUDA: ni voz ni lip-sync, aunque ya haya voz
        }
      });
    });

    const lipBoton = document.getElementById("btn-animar-audio");
    if (lipBoton && !document.getElementById("btn-generar-voces")) {
      const b = document.createElement("button");
      b.type = "button";
      b.id = "btn-generar-voces";
      b.className = "mini-btn btn-gasto";
      b.textContent = I18N.t("dialogos.voces_proyecto");
      b.addEventListener("click", () => envolver(b, () => generarVoces(proyecto, null)));
      lipBoton.parentNode.insertBefore(b, lipBoton);
      const rv = document.createElement("button");
      rv.type = "button";
      rv.id = "btn-reparto-voces";
      rv.className = "mini-btn";
      rv.textContent = I18N.t("dialogos.reparto_boton");
      rv.addEventListener("click", () => repartoVoces(proyecto).catch((err) => avisar(err.message)));
      b.parentNode.insertBefore(rv, b);
    }
    // 1.33.4: el Reparto de voces tiene SIEMPRE un botón visible a nivel de proyecto (aunque no haya nada pendiente ni el panel de lip-sync).
    const galeria = document.getElementById("cine-galeria");
    if (galeria && !document.getElementById("btn-reparto-voces")) {
      const barraP = document.createElement("div");
      barraP.id = "barra-voces-proyecto";
      barraP.className = "card-actions";
      barraP.innerHTML = `<button type="button" class="mini-btn" id="btn-reparto-voces">${I18N.t("dialogos.reparto_boton")}</button>
        <button type="button" class="mini-btn btn-primary" id="btn-enviar-montaje-cine" title="${esc(I18N.t("dialogos.montaje_ayuda"))}">${I18N.t("dialogos.montaje_boton")}</button>`;
      barraP.querySelector("#btn-reparto-voces").addEventListener("click", () => repartoVoces(proyecto).catch((err) => avisar(err.message)));
      barraP.querySelector("#btn-enviar-montaje-cine").addEventListener("click", (ev) => envolverBoton(ev.currentTarget, () => enviarAMontaje(proyecto)));
      galeria.prepend(barraP);
    }
    if (!document.getElementById("btn-rehacer-voces")) {
      const rb = document.createElement("button");
      rb.type = "button";
      rb.id = "btn-rehacer-voces";
      rb.className = "mini-btn btn-gasto hidden";
      rb.textContent = I18N.t("dialogos.rehacer_voces");
      rb.addEventListener("click", () => envolver(rb, () => generarVoces(proyecto, null, false, true)));
      (document.getElementById("btn-reparto-voces")?.parentNode || galeria)?.appendChild(rb);
    }
    // Proyecto antiguo: si incumple las reglas nuevas se ofrece «Actualizar prompts» (en seco, revisable antes de guardar).
    document.getElementById("btn-actualizar-prompts")?.remove();
    try {
      const plan = await api(url(proyecto, "/actualizar-prompts/plan"));
      if (plan.n && galeria) {
        const ab = document.createElement("button");
        ab.type = "button";
        ab.id = "btn-actualizar-prompts";
        ab.className = "mini-btn";
        ab.textContent = I18N.t("dialogos.actualizar_boton", { n: plan.n });
        ab.addEventListener("click", () => actualizarPrompts(proyecto).catch((err) => avisar(err.message)));
        (document.getElementById("btn-reparto-voces")?.parentNode || galeria).appendChild(ab);
      }
    } catch (err) { /* sin manifiesto: nada que revisar */ }
    await pintarCostes(proyecto);
  }

  // 1.28.15: el coste se ve en cada botón de voz y de lip-sync ANTES de pulsar (la confirmación solo sale por encima del
  // umbral de Ajustes). Dos estimaciones gratis por proyecto, con el detalle por plano. «—» = no hay nada pendiente.
  function ponerCoste(boton, coste, n) {
    if (!boton) return;
    boton.querySelector(".coste-boton")?.remove();
    const s = document.createElement("span");
    s.className = "coste-boton";
    s.textContent = n ? usd(coste) : "—";
    if (!n) boton.title = I18N.t("dialogos.nada_pendiente");
    boton.appendChild(s);
  }

  async function pintarCostes(proyecto) {
    let voces, lip;
    try {
      [voces, lip] = await Promise.all([api(url(proyecto, "/voces/estimar"), json("POST", { seleccion: null })),
        api(url(proyecto, "/animar-audio/estimar"), json("POST", { seleccion: null }))]);
    } catch (err) { return; }
    const suma = (lista, filtro) => lista.filter(filtro).reduce((a, x) => [a[0] + x.coste, a[1] + 1], [0, 0]);
    document.querySelectorAll('[data-dl="animar"][data-clave]').forEach((b) => {
      const [c, n] = suma(lip.planos, (x) => x.clave === b.dataset.clave);
      ponerCoste(b, c, n);
    });
    document.querySelectorAll('[data-dl="voces-escena"][data-escena]').forEach((b) => {
      const [c, n] = suma(voces.planos, (x) => x.clave.split("/")[0] === b.dataset.escena);
      ponerCoste(b, c, n);
    });
    document.querySelectorAll('[data-dl="animar-escena"][data-escena]').forEach((b) => {
      const [c, n] = suma(lip.planos, (x) => x.clave.split("/")[0] === b.dataset.escena);
      ponerCoste(b, c, n);
    });
    ponerCoste(document.getElementById("btn-generar-voces"), voces.coste_total, voces.n);
    // «Rehacer voces con el reparto»: solo aparece si hay audios sin confirmar o con otra voz; con su coste visible.
    const des = voces.desactualizadas || [];
    const rb = document.getElementById("btn-rehacer-voces");
    if (rb) { rb.classList.toggle("hidden", !des.length); ponerCoste(rb, voces.coste_desactualizadas || 0, des.length); }
    document.querySelectorAll('[data-dl="rehacer-escena"][data-escena]').forEach((b) => {
      const [c, n] = suma(des, (x) => x.clave.split("/")[0] === b.dataset.escena);
      b.classList.toggle("hidden", !n);
      ponerCoste(b, c, n);
    });
  }

  // «Generar todo lo pendiente»: tras las imágenes siguen las voces y la animación con audio (orden fijo).
  async function despuesDeImagenes(proyecto) {
    // 1.33.4: tras «Generar todo» NO se gasta nada en voz por su cuenta. Si hay diálogos, se avisa: las voces salen al animar con «Con audio».
    try {
      const e = await api(url(proyecto, "/voces/estimar"), json("POST", { seleccion: null }));
      if (e.n) avisoBreve?.(I18N.t("dialogos.hay_dialogos_sin_voz", { n: e.n }));
    } catch (err) { /* sin diálogos o sin proyecto: nada que avisar */ }
  }

  // Guion a Storyboard: guarda los diálogos que devolvió la IA junto al proyecto (datos aparte).
  async function importar(proyecto, dialogos) {
    if (!dialogos || !Object.keys(dialogos).length) return 0;
    const r = await api(url(proyecto, "/dialogos/importar"), json("PUT", { dialogos }));
    if (r.importados) avisoBreve?.(I18N.t("dialogos.importados", { n: r.importados }));
    return r.importados;
  }

  // ── Voz del personaje ────────────────────────────────────────
  async function vozPersonaje(tarjeta, nombre, voz) {
    const previo = tarjeta.querySelector(".voz-personaje");
    if (previo) { previo.remove(); return; }
    const cat = await Voz.modelos();
    if (voz === undefined) {
      try { voz = ((await api("/api/personajes")).find((p) => p.nombre === nombre) || {}).voz || null; } catch (err) { voz = null; }
    }
    const actual = voz || { modelo: cat.defecto, voz: "", velocidad: (cat.modelos.find((m) => m.id === cat.defecto) || {}).velocidad_defecto || 1 };
    const m0 = cat.modelos.find((m) => m.id === actual.modelo) || cat.modelos[0];
    const caja = document.createElement("div");
    caja.className = "voz-personaje voz-panel";
    caja.innerHTML = `
      <strong>${esc(I18N.t("dialogos.titulo_voz", { nombre }))}</strong>
      <div class="ls-fila">
        <label class="mt-campo"><span>${I18N.t("dialogos.modelo")}</span><select class="vp-modelo">
          ${cat.modelos.map((m) => `<option value="${m.id}" ${m.id === m0.id ? "selected" : ""}>${esc(m.nombre)}</option>`).join("")}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.voz")}</span><select class="vp-voz">
          ${m0.voces.map((v) => `<option ${v === (actual.voz || m0.voz_defecto) ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
        <label class="mt-campo"><span>${I18N.t("dialogos.velocidad")}</span>
          ${Velocidad.campo({ class: "vp-vel" }, actual.velocidad || m0.velocidad_defecto || 1)}</label>
      </div>
      <div class="ls-fila">
        <button type="button" class="mini-btn" data-vp="guardar">${I18N.t("dialogos.guardar")}</button>
        <button type="button" class="mini-btn" data-vp="quitar">${I18N.t("dialogos.quitar")}</button>
      </div>
      <p class="estado-linea"></p>`;
    tarjeta.querySelector(".card-body")?.appendChild(caja);
    const selModelo = caja.querySelector(".vp-modelo");
    const selVoz = caja.querySelector(".vp-voz");
    Voz.muestraEn(selModelo, selVoz);
    selModelo.addEventListener("change", () => {
      const m = cat.modelos.find((x) => x.id === selModelo.value);
      selVoz.innerHTML = m.voces.map((v) => `<option ${v === m.voz_defecto ? "selected" : ""}>${esc(v)}</option>`).join("");
      Velocidad.poner(caja.querySelector(".vp-vel"), m.velocidad_defecto || 1);
    });
    const estado = caja.querySelector(".estado-linea");
    caja.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-vp]");
      if (!b) return;
      b.disabled = true;
      try {
        const quitar = b.dataset.vp === "quitar";
        await api(`/api/personajes/${encodeURIComponent(nombre)}/voz`, json("PUT", quitar ? { modelo: "" } : {
          modelo: selModelo.value, voz: selVoz.value, velocidad: Velocidad.leer(caja.querySelector(".vp-vel")) }));
        estado.textContent = quitar ? I18N.t("dialogos.quitada") : I18N.t("dialogos.guardada", { nombre });
      } catch (err) {
        estado.textContent = err.message;
        estado.classList.add("json-error");
      } finally {
        b.disabled = false;
      }
    });
  }

  return { enviarAMontaje, vozPersonajeEditor, alPintarGaleria, despuesDeImagenes, importar, vozPersonaje, generarVoces, animar, repartoVoces, animarConAudio };
})();
