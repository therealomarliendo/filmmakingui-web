/* Galería global (1.29.0): todas las generaciones de todas las secciones, en cuadrícula, de lo más reciente a lo más antiguo.
 * Solo lee (GET /api/galeria*); nunca genera. «Reutilizar» rellena el formulario de la sección con los mismos parámetros y se detiene:
 * el usuario ve el coste y confirma él. */
const Galeria = (() => {
  const T = (k, v) => I18N.t(`galeria.${k}`, v);

  // Asistente director: lo que vio la revisión en esta toma (y en las anteriores de las que salió).
  function informeRevision(lista) {
    if (!lista || !lista.length) return "";
    const filas = lista.map((r, i) => {
      const fallos = (r.fallos || []).map((f) => `<li>${esc(T("rev_" + f.punto))}: ${esc(f.detalle)}</li>`).join("");
      return `<li><strong>${esc(T("rev_toma", { n: i + 1 }))} · ${esc(T("rev_via_" + (r.via || "original")))} · ${esc(T("rev_" + r.estado))}</strong>${fallos ? `<ul>${fallos}</ul>` : ""}${r.aviso ? `<p>${esc(r.aviso)}</p>` : ""}${r.parado ? `<p>${esc(r.parado)}</p>` : ""}${r.coste ? `<p class="ayuda-campo">${esc(T("rev_coste", { coste: "$" + Number(r.coste).toFixed(4) }))}</p>` : ""}</li>`;
    }).join("");
    return `<h4>${esc(T("rev_titulo"))}</h4><ul class="gal-revision" style="white-space:normal">${filas}</ul>`;
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ZONA = "Europe/Madrid";
  const CLAVE_FILTROS = "filmmaking.galeria.filtros";
  const FILTROS_VACIOS = { q: "", tipo: "", seccion: "", modelo: "", proyecto: "", desde: "", hasta: "", favoritos: false, errores: false, ocultos: false };
  const ESTADO = { filtros: { ...FILTROS_VACIOS }, items: [], siguiente: null, coincidencias: 0, cargando: false, raiz: null, facetas: null, cobertura: null };

  // ── fechas en Europe/Madrid (con su horario de verano real) ──────────
  const fmtDia = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" });
  const diaDe = (iso) => fmtDia.format(new Date(iso));
  const etiquetaDia = (dia) => {
    const hoy = fmtDia.format(new Date());
    const ayer = fmtDia.format(new Date(Date.now() - 86400000));
    if (dia === hoy) return T("hoy");
    if (dia === ayer) return T("ayer");
    return new Date(`${dia}T12:00:00Z`).toLocaleDateString(I18N.locale, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  };
  const horaDe = (iso) => new Date(iso).toLocaleTimeString(I18N.locale, { timeZone: ZONA, hour: "2-digit", minute: "2-digit" });
  const fechaLarga = (iso) => new Date(iso).toLocaleString(I18N.locale, { timeZone: ZONA, dateStyle: "long", timeStyle: "medium" });

  // ── preferencias (filtros persistidos: en el servidor y, de respaldo, en el navegador) ──
  function leerLocal() { try { return JSON.parse(localStorage.getItem(CLAVE_FILTROS) || "null"); } catch (e) { return null; } }
  let guardado = null;
  function guardarFiltros() {
    try { localStorage.setItem(CLAVE_FILTROS, JSON.stringify(ESTADO.filtros)); } catch (e) { /* sin almacenamiento */ }
    clearTimeout(guardado);
    guardado = setTimeout(() => fetch("/api/galeria/preferencias", { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filtros: JSON.stringify(ESTADO.filtros) }) }).catch(() => {}), 400);
  }
  async function recuperarFiltros() {
    let f = leerLocal();
    if (!f) {
      try { const p = await fetchJson("/api/galeria/preferencias"); f = p.filtros ? JSON.parse(p.filtros) : null; } catch (e) { f = null; }
    }
    ESTADO.filtros = { ...FILTROS_VACIOS, ...(f && typeof f === "object" ? f : {}) };
  }

  // ── consulta ──────────────────────────────────────────────────────────
  function parametros(cursor) {
    const f = ESTADO.filtros, p = new URLSearchParams();
    for (const k of ["q", "tipo", "seccion", "modelo", "proyecto", "desde", "hasta"]) if (f[k]) p.set(k, f[k]);
    if (f.favoritos) p.set("favoritos", "true");
    if (f.errores) p.set("errores", "true");
    if (f.ocultos) p.set("ocultos", "true");
    if (cursor) p.set("cursor", cursor);
    p.set("limite", "60");
    return p.toString();
  }

  async function cargar(mas = false) {
    if (ESTADO.cargando) return;
    ESTADO.cargando = true;
    pintarEstado(mas ? "mas" : "carga");
    try {
      const d = await fetchJson(`/api/galeria?${parametros(mas ? ESTADO.siguiente : null)}`);
      ESTADO.items = mas ? ESTADO.items.concat(d.items) : d.items;
      ESTADO.siguiente = d.siguiente;
      ESTADO.coincidencias = d.coincidencias;
      ESTADO.cobertura = d.cobertura;
      pintarEstado("ok");
    } catch (err) {
      pintarEstado("error", err.message);   // el error conserva los filtros
    } finally {
      ESTADO.cargando = false;
    }
  }

  // ── pintado ───────────────────────────────────────────────────────────
  const opciones = (lista, actual, todos) => `<option value="">${esc(todos)}</option>`
    + lista.map((x) => `<option value="${esc(x.valor)}" ${x.valor === actual ? "selected" : ""}>${esc(x.valor)} (${x.n})</option>`).join("");

  function cabeceraHtml() {
    const f = ESTADO.filtros, fa = ESTADO.facetas || { tipos: [], secciones: [], modelos: [], proyectos: [], sin_proyecto: 0 };
    const tipos = ["imagen", "video", "audio", "montaje"].map((t) => `<option value="${t}" ${f.tipo === t ? "selected" : ""}>${esc(T("tipo_" + t))}</option>`).join("");
    const proyectos = `<option value="">${esc(T("todos"))}</option><option value="__sin__" ${f.proyecto === "__sin__" ? "selected" : ""}>${esc(T("sin_proyecto"))} (${fa.sin_proyecto})</option>`
      + fa.proyectos.map((x) => `<option value="${esc(x.valor)}" ${x.valor === f.proyecto ? "selected" : ""}>${esc(x.valor)} (${x.n})</option>`).join("");
    return `
      <div class="view-header"><h2>${esc(T("titulo"))}</h2>
        <button type="button" class="mini-btn" data-gal="actualizar">${esc(T("actualizar"))}</button></div>
      <p class="ayuda-campo">${esc(T("sub"))}</p>
      <form class="gal-filtros" role="search" aria-label="${esc(T("ayuda_filtros"))}" onsubmit="return false">
        <input type="search" id="gal-q" class="gal-buscar" placeholder="${esc(T("buscar"))}" aria-label="${esc(T("buscar"))}" value="${esc(f.q)}">
        <label>${esc(T("f_tipo"))}<select id="gal-tipo"><option value="">${esc(T("todos"))}</option>${tipos}</select></label>
        <label>${esc(T("f_seccion"))}<select id="gal-seccion">${opciones(fa.secciones, f.seccion, T("todas"))}</select></label>
        <label>${esc(T("f_modelo"))}<select id="gal-modelo">${opciones(fa.modelos, f.modelo, T("todos"))}</select></label>
        <label>${esc(T("f_proyecto"))}<select id="gal-proyecto">${proyectos}</select></label>
        <label>${esc(T("f_desde"))}<input type="date" id="gal-desde" value="${esc(f.desde)}"></label>
        <label>${esc(T("f_hasta"))}<input type="date" id="gal-hasta" value="${esc(f.hasta)}"></label>
        <label class="gal-check"><input type="checkbox" id="gal-fav" ${f.favoritos ? "checked" : ""}> ${esc(T("solo_fav"))}</label>
        <label class="gal-check"><input type="checkbox" id="gal-err" ${f.errores ? "checked" : ""}> ${esc(T("solo_err"))}</label>
        <label class="gal-check"><input type="checkbox" id="gal-ocultos" ${f.ocultos ? "checked" : ""}> ${esc(T("ver_ocultos"))}</label>
        <button type="button" class="mini-btn" data-gal="limpiar">${esc(T("limpiar"))}</button>
      </form>
      <p class="estado-linea" id="gal-resumen" role="status" aria-live="polite"></p>
      <div id="gal-cuerpo"></div>`;
  }

  function tarjetaHtml(it) {
    const miniatura = it.tipo === "audio"
      ? `<div class="gal-audio" aria-hidden="true">♪</div>`
      : it.miniatura
        ? `<img class="gal-img" loading="lazy" src="${it.miniatura}" alt="${esc(it.nombre)}">`
        : `<div class="gal-audio" aria-hidden="true">${it.placeholder ? "!" : "…"}</div>`;
    const grande = it.url && it.tipo !== "audio"
      ? `<button type="button" class="gal-ver lightbox-trigger" data-lightbox-url="${esc(it.url)}" data-lightbox-tipo="${it.tipo === "imagen" ? "imagen" : "video"}" aria-label="${esc(T("ver_grande"))}: ${esc(it.nombre)}">${miniatura}</button>`
      : it.url && it.tipo === "audio" ? `<div class="gal-ver">${miniatura}<audio controls preload="none" src="${esc(it.url)}"></audio></div>` : `<div class="gal-ver">${miniatura}</div>`;
    const titulo = (it.prompt || it.etiqueta || it.nombre || "").slice(0, 110);
    const via = it.origen_api ? `API · ${it.origen_api.token}` : null;   // 1.31.0: lo generado por la API pública lleva su origen y el nombre del token
    const dato = [via || it.seccion, it.proyecto || T("sin_proyecto"), it.modelo_visible, `${horaDe(it.fecha)}${it.fecha_registrada ? "" : " *"}`].map(esc).join(" · ");
    const estado = it.estado === "error" ? `<span class="gal-pill gal-pill-error">${esc(T("estado_error"))}</span>` : "";
    return `
      <article class="card gal-card ${it.oculto ? "gal-oculta" : ""}" data-id="${esc(it.id)}" data-tipo="${esc(it.tipo)}" ${it.tipo === "video" && it.url ? `data-video="${esc(it.url)}"` : ""}>
        ${grande}
        <div class="card-body">
          <p class="gal-pills"><span class="gal-pill">${esc(T("tipo_" + it.tipo))}</span> ${estado} ${it.oculto ? `<span class="gal-pill">${esc(T("esta_oculto"))}</span>` : ""}</p>
          <p class="card-title gal-titulo" title="${esc(it.prompt || "")}">${esc(titulo) || esc(T("sin_prompt"))}</p>
          <p class="gal-dato">${dato}</p>
          <p class="gal-dato">${esc(it.coste_texto)}</p>
          <div class="card-actions gal-acciones" role="group" aria-label="${esc(T("acciones"))}">
            <button type="button" class="mini-btn gal-btn" data-acc="fav" aria-pressed="${it.favorito ? "true" : "false"}" title="${esc(it.favorito ? T("quitar_favorito") : T("favorito"))}">${it.favorito ? "★" : "☆"}<span class="gal-sr"> ${esc(T("favorito"))}</span></button>
            ${it.url ? `<a class="mini-btn gal-btn" data-acc="descargar" href="/api/galeria/archivo/${esc(it.id)}" download>${esc(T("descargar"))}</a>`
              : `<button type="button" class="mini-btn gal-btn" disabled title="${esc(T("sin_archivo"))}" aria-label="${esc(T("descargar"))} · ${esc(T("sin_archivo"))}">${esc(T("descargar"))} · ${esc(T("sin_archivo"))}</button>`}
            <button type="button" class="mini-btn gal-btn" data-acc="detalle">${esc(T("detalle"))}</button>
            ${(it.tipo === "video" || it.tipo === "montaje") && it.url && /\.(mp4|mov)$/i.test(it.url) ? `<button type="button" class="mini-btn gal-btn" data-acc="cola">${esc(ColaDrive.etiqueta())}</button>` : ""}
            ${it.tipo === "imagen" && it.url ? `<button type="button" class="mini-btn gal-btn" data-acc="integrar" title="${esc(T("integrar_ayuda"))}">${esc(T("integrar"))}</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  function pintarLista() {
    const cuerpo = ESTADO.raiz.querySelector("#gal-cuerpo");
    if (!ESTADO.items.length) { cuerpo.innerHTML = ""; return; }
    let html = "", dia = null;
    for (const it of ESTADO.items) {
      const d = it.fecha ? diaDe(it.fecha) : "_s";
      if (d !== dia) { dia = d; html += `<h3 class="gal-dia">${esc(d === "_s" ? T("sin_fecha") : etiquetaDia(d))}</h3>`; }
      html += tarjetaHtml(it);
    }
    cuerpo.innerHTML = `<div class="gal-grid">${html}</div>`;
  }

  function pintarEstado(estado, detalle) {
    const r = ESTADO.raiz;
    if (!r) return;
    const cuerpo = r.querySelector("#gal-cuerpo"), resumen = r.querySelector("#gal-resumen");
    if (estado === "carga") { cuerpo.innerHTML = `<p class="gal-espera">${esc(T("espera_carga"))}</p>`; resumen.textContent = ""; return; }
    if (estado === "error") {
      cuerpo.innerHTML = `<div class="gal-estado"><p class="json-error">${esc(T("error_lectura", { error: detalle }))}</p><button type="button" class="mini-btn" data-gal="reintentar">${esc(T("reintentar"))}</button></div>`;
      return;
    }
    if (estado === "mas") { r.querySelector("[data-gal='mas']")?.setAttribute("disabled", "disabled"); return; }
    const hayFiltros = JSON.stringify({ ...ESTADO.filtros }) !== JSON.stringify(FILTROS_VACIOS);
    if (!ESTADO.items.length) {
      cuerpo.innerHTML = `<div class="gal-estado"><p>${esc(hayFiltros ? T("sin_resultados") : T("vacio"))}</p>${hayFiltros ? `<button type="button" class="mini-btn" data-gal="limpiar">${esc(T("limpiar"))}</button>` : ""}</div>`;
    } else {
      pintarLista();
      if (ESTADO.siguiente) cuerpo.insertAdjacentHTML("beforeend", `<div class="gal-mas"><button type="button" class="mini-btn btn-primary" data-gal="mas">${esc(T("cargar_mas"))}</button><span class="gal-fin" id="gal-centinela"></span></div>`);
    }
    const c = ESTADO.cobertura;
    resumen.textContent = `${T("coincidencias", { n: ESTADO.coincidencias })}${c ? " · " + T("cobertura", { archivos: c.archivos, errores: c.trabajos_con_error, sinFecha: c.fecha_del_archivo, sinModelo: c.archivos - c.con_modelo }) : ""}`;
    observarFinal();
  }

  let observador = null;
  function observarFinal() {
    observador?.disconnect();
    const c = ESTADO.raiz?.querySelector("#gal-centinela");
    if (!c || !("IntersectionObserver" in window)) return;
    observador = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && ESTADO.siguiente && !ESTADO.cargando) cargar(true); }, { rootMargin: "400px" });
    observador.observe(c);
  }

  // ── detalle ───────────────────────────────────────────────────────────
  async function abrirDetalle(id) {
    let d;
    try { d = await fetchJson(`/api/galeria/${encodeURIComponent(id)}`); } catch (err) { avisar(err.message); return; }
    const filas = [
      [T("f_seccion"), d.origen_api ? `API · ${d.origen_api.token}` : d.seccion], [T("f_proyecto"), d.proyecto || T("sin_proyecto")], [T("modelo"), d.modelo ? d.modelo : T("no_identificado")],
      [T("proveedor"), d.proveedor || T("no_identificado")], [T("coste"), `${d.coste_texto}`], [T("fecha"), `${fechaLarga(d.fecha)} (${T("zona")})${d.fecha_registrada ? "" : " — " + T("fecha_archivo")}`],
      [T("request_id"), d.request_ids && d.request_ids.length ? d.request_ids.join(", ") : T("no_registrado")], [T("endpoint"), (d.endpoints || []).join(", ") || T("no_registrado")], [T("trabajo"), d.job ? `${d.job.etiqueta || d.job.tipo} (${d.job.id})` : "—"],
    ].map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join("");
    const params = Object.entries(d.parametros || {}).map(([k, v]) => `${esc(k)}: ${esc(typeof v === "object" ? JSON.stringify(v) : v)}`).join(" · ");
    const proyectos = (ESTADO.facetas?.proyectos || []).map((x) => `<option value="${esc(x.valor)}" ${x.valor === d.proyecto ? "selected" : ""}>${esc(x.valor)}</option>`).join("");
    document.querySelector(".gal-detalle")?.remove();
    const velo = document.createElement("div");
    velo.className = "dlg-velo gal-detalle";
    velo.innerHTML = `
      <div class="dlg gal-dlg" role="dialog" aria-modal="true" aria-labelledby="gal-d-titulo">
        <div class="dlg-tag">${esc(T("tipo_" + d.tipo))}</div>
        <h2 class="dlg-titulo" id="gal-d-titulo">${esc(d.nombre)}</h2>
        <button type="button" class="dlg-cerrar" data-d="cerrar" aria-label="${esc(T("cerrar"))}">&times;</button>
        <div class="dlg-cuerpo">
          ${d.estado === "error" ? `<p class="json-error">${esc(T("error_trabajo"))}: ${esc(d.error || "")}</p>` : ""}
          <table class="gal-tabla"><tbody>${filas}</tbody></table>
          <h4>${esc(T("prompt"))}</h4>
          <pre class="gal-prompt">${esc(d.prompt || T("sin_prompt"))}</pre>
          ${params ? `<h4>${esc(T("parametros"))}</h4><p>${params}</p>` : ""}
          ${informeRevision(d.revision)}
          <label>${esc(T("asignar_proyecto"))}<select id="gal-d-proyecto"><option value="">${esc(T("sin_proyecto"))}</option>${proyectos}</select></label>
          <button type="button" class="mini-btn" data-d="proyecto">${esc(T("guardar"))}</button>
          <p class="ayuda-campo">${esc(T("coste_nota"))} ${d.nota_coste ? esc(T("coste_voz_externa")) + " " : ""}${esc(T("ocultar_nota"))}</p>
          <p class="estado-linea" id="gal-d-estado" role="status"></p>
        </div>
        <div class="dlg-acciones">
          <button type="button" class="dlg-btn dlg-btn-cancelar" data-d="cerrar">${esc(T("cerrar"))}</button>
          <button type="button" class="dlg-btn" data-d="ocultar">${esc(d.oculto ? T("mostrar") : T("ocultar"))}</button>
          <button type="button" class="dlg-btn" data-d="copiar" ${d.prompt ? "" : "disabled"}>${esc(T("copiar_prompt"))}</button>
          <button type="button" class="dlg-btn" data-d="origen" ${d.origen ? "" : "disabled"}>${esc(T("abrir_origen"))}</button>
          <button type="button" class="dlg-btn dlg-btn-ok" data-d="reutilizar" ${d.prompt || d.modelo ? "" : "disabled"}>${esc(T("reutilizar"))}</button>
        </div>
      </div>`;
    const cerrar = () => { document.removeEventListener("keydown", tecla, true); velo.remove(); };
    const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } };
    document.addEventListener("keydown", tecla, true);
    velo.addEventListener("mousedown", (e) => { if (e.target === velo) cerrar(); });
    velo.addEventListener("click", async (e) => {
      const a = e.target.closest("[data-d]")?.dataset.d;
      const est = velo.querySelector("#gal-d-estado");
      if (a === "cerrar") cerrar();
      else if (a === "copiar") { await copiar(d.prompt); est.textContent = T("prompt_copiado"); }
      else if (a === "origen") { cerrar(); abrirOrigen(d); }
      else if (a === "reutilizar") { cerrar(); reutilizar(d); }
      else if (a === "ocultar") {
        await fetch(`/api/galeria/${encodeURIComponent(d.id)}/marca`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ oculto: !d.oculto }) });
        cerrar(); recargar();
      } else if (a === "proyecto") {
        const r = await fetch(`/api/galeria/${encodeURIComponent(d.id)}/proyecto`, { method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ proyecto: velo.querySelector("#gal-d-proyecto").value || null }) });
        est.textContent = r.ok ? T("proyecto_guardado") : "";
        if (r.ok) recargar();
      }
    });
    document.body.appendChild(velo);
    velo.querySelector('[data-d="reutilizar"]')?.focus();
  }

  // 1.32.1: «Integrar en la escena» sobre cualquier imagen de la Galería con un personaje elegido (cuesta una imagen; resultado nuevo).
  async function integrarEnEscena(id) {
    let lista = [];
    try { lista = await (await fetch("/api/personajes")).json(); } catch (e) { lista = []; }
    const nombres = (Array.isArray(lista) ? lista : (lista.personajes || [])).map((p) => (typeof p === "string" ? p : p.nombre)).filter(Boolean);
    if (!nombres.length) { window.alert(T("integrar_sin_personajes")); return; }
    const velo = document.createElement("div");
    velo.className = "dlg-velo";
    const coste = (typeof precioModeloImagen === "function" && typeof MODELO_INTEGRAR_ID !== "undefined") ? precioModeloImagen(MODELO_INTEGRAR_ID) : null;
    velo.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(T("integrar"))}">
        <h3 class="dlg-titulo">${esc(T("integrar"))}</h3>
        <div class="dlg-cuerpo">
          <p>${esc(T("integrar_ayuda"))}</p>
          <label>${esc(T("integrar_personaje"))}<select id="gal-i-personaje">${nombres.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}</select></label>
          <p class="ayuda-campo">${esc(T("integrar_coste", { coste: coste == null ? "?" : "$" + Number(coste).toFixed(2) }))}</p>
          <p class="estado-linea" id="gal-i-estado" role="status"></p>
        </div>
        <div class="dlg-acciones">
          <button type="button" class="dlg-btn dlg-btn-cancelar" data-i="cerrar">${esc(T("cerrar"))}</button>
          <button type="button" class="dlg-btn dlg-btn-ok btn-gasto" data-i="ok">${esc(T("integrar"))}</button>
        </div></div>`;
    const cerrar = () => velo.remove();
    velo.addEventListener("click", async (e) => {
      const a = e.target.closest("[data-i]")?.dataset.i;
      if (a === "cerrar") cerrar();
      if (a !== "ok") return;
      const boton = e.target.closest("[data-i]");
      const est = velo.querySelector("#gal-i-estado");
      boton.disabled = true;   // sin doble envío
      est.textContent = T("integrar_enviando");
      try {
        const r = await fetch(`/api/galeria/${encodeURIComponent(id)}/integrar`, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ personaje: velo.querySelector("#gal-i-personaje").value }) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
        est.textContent = T("integrar_lanzado");
        if (typeof esperarJob === "function") await esperarJob(d.job_id, T("integrar"));
        cerrar(); recargar();
      } catch (err) { est.textContent = err.message; boton.disabled = false; }
    });
    document.body.appendChild(velo);
  }

  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); } catch (e) {
      const t = document.createElement("textarea"); t.value = texto; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (e2) { /* nada */ } t.remove();
    }
  }

  function abrirOrigen(d) {
    if (!d.origen) return;
    const partes = d.origen.filter((p) => p != null && p !== "");
    location.hash = hashDe(partes);
  }

  // «Reutilizar»: guarda los parámetros y abre la sección; el formulario se rellena al pintarse y NO se envía nada.
  const DESTINO_REUTILIZAR = { "Externa": ["externa"], "Marketing": ["marketing"], "Editar imagen": ["editar-imagen"], "Cine": ["cine", "plano"],
    "Transformar vídeo": ["editar-video"], "HiggsfieldUI": ["higgsfield"], "Secuencia": ["continua"] };
  const CAMPOS_REUTILIZAR = { "Externa": { prompt: "externa-prompt", modelo: "externa-modelo" }, "Marketing": { prompt: "marketing-prompt-extra" },
    "Editar imagen": { prompt: "ei-prompt", modelo: "ei-modelo" }, "Cine": { prompt: "plano-prompt" } };

  function reutilizar(d) {
    const destino = DESTINO_REUTILIZAR[d.seccion];
    const campos = CAMPOS_REUTILIZAR[d.seccion];
    if (!destino || !campos) {
      if (d.prompt) copiar(d.prompt);
      avisoBreve(T("reutilizar_sin_formulario", { seccion: d.seccion }));
      return;
    }
    try { sessionStorage.setItem("filmmaking.galeria.reutilizar", JSON.stringify({ seccion: d.seccion, prompt: d.prompt, modelo: d.modelo, campos, parametros: d.parametros, t: Date.now() })); } catch (e) { /* sin sesión */ }
    location.hash = hashDe(destino);
    aplicarReutilizar();
  }

  // Se llama tras pintar una sección: rellena los campos que existan y avisa. Nunca pulsa «Generar».
  function aplicarReutilizar(intentos = 0) {
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem("filmmaking.galeria.reutilizar") || "null"); } catch (e) { r = null; }
    if (!r || Date.now() - r.t > 120000) return;
    const prompt = document.getElementById(r.campos.prompt);
    if (!prompt) { if (intentos < 25) setTimeout(() => aplicarReutilizar(intentos + 1), 200); return; }
    prompt.value = r.prompt || "";
    prompt.dispatchEvent(new Event("input", { bubbles: true }));
    const m = r.campos.modelo && document.getElementById(r.campos.modelo);
    if (m && r.modelo && [...m.options].some((o) => o.value === r.modelo)) { m.value = r.modelo; m.dispatchEvent(new Event("change", { bubbles: true })); }
    try { sessionStorage.removeItem("filmmaking.galeria.reutilizar"); } catch (e) { /* nada */ }
    avisoBreve(T("reutilizado", { seccion: r.seccion }));
  }

  // ── eventos ───────────────────────────────────────────────────────────
  async function recargar() { await cargarFacetas(); await cargar(false); await reponerCabecera(); }

  async function cargarFacetas() { try { ESTADO.facetas = await fetchJson("/api/galeria/facetas"); } catch (e) { ESTADO.facetas = null; } }

  async function reponerCabecera() { /* las facetas se repintan al montar; aquí solo se mantiene el valor de los controles */
    const r = ESTADO.raiz; if (!r || !ESTADO.facetas) return;
    r.querySelector("#gal-seccion").innerHTML = opciones(ESTADO.facetas.secciones, ESTADO.filtros.seccion, T("todas"));
    r.querySelector("#gal-modelo").innerHTML = opciones(ESTADO.facetas.modelos, ESTADO.filtros.modelo, T("todos"));
  }

  function conectarControles() {
    const r = ESTADO.raiz;
    const cambio = (id, clave, esCheck = false) => r.querySelector(id).addEventListener("change", (e) => {
      ESTADO.filtros[clave] = esCheck ? e.target.checked : e.target.value;
      guardarFiltros(); cargar(false);
    });
    cambio("#gal-tipo", "tipo"); cambio("#gal-seccion", "seccion"); cambio("#gal-modelo", "modelo"); cambio("#gal-proyecto", "proyecto");
    cambio("#gal-desde", "desde"); cambio("#gal-hasta", "hasta"); cambio("#gal-fav", "favoritos", true); cambio("#gal-err", "errores", true);
    cambio("#gal-ocultos", "ocultos", true);
    let t = null;
    r.querySelector("#gal-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { ESTADO.filtros.q = e.target.value.trim(); guardarFiltros(); cargar(false); }, 300); });
  }

  // Los eventos de clic y de ratón se delegan en la raíz UNA sola vez (no se repiten al repintar los filtros ni al volver a la sección).
  function conectarDelegados() {
    const r = ESTADO.raiz;
    r.addEventListener("click", async (e) => {
      const g = e.target.closest("[data-gal]")?.dataset.gal;
      if (g === "limpiar") { ESTADO.filtros = { ...FILTROS_VACIOS }; guardarFiltros(); montarCabecera(); cargar(false); }
      else if (g === "actualizar") { await fetch("/api/galeria/reindexar", { method: "POST" }).catch(() => {}); recargar(); }
      else if (g === "reintentar") cargar(false);
      else if (g === "mas") cargar(true);
      const tarjeta = e.target.closest(".gal-card");
      const acc = e.target.closest("[data-acc]")?.dataset.acc;
      if (tarjeta && acc === "detalle") abrirDetalle(tarjeta.dataset.id);
      if (tarjeta && acc === "integrar") integrarEnEscena(tarjeta.dataset.id);
      if (tarjeta && acc === "cola") {
        const it = ESTADO.items.find((x) => String(x.id) === String(tarjeta.dataset.id));
        if (it) ColaDrive.abrir({ url: it.url, titulo: (it.nombre || "").slice(0, 100), texto: "" });
      }
      if (tarjeta && acc === "fav") {
        const it = ESTADO.items.find((x) => x.id === tarjeta.dataset.id);
        const r2 = await fetch(`/api/galeria/${encodeURIComponent(tarjeta.dataset.id)}/marca`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favorito: !it.favorito }) });
        if (r2.ok) { it.favorito = !it.favorito; if (ESTADO.filtros.favoritos) recargar(); else tarjeta.outerHTML = tarjetaHtml(it); }
      }
    });
    // Vídeos: vista previa al pasar el ratón (se crea el <video> solo entonces: con miles de tarjetas no se carga ninguno de antemano).
    r.addEventListener("mouseover", (e) => {
      const tarjeta = e.target.closest(".gal-card[data-video]");
      if (!tarjeta || tarjeta.dataset.preview || !tarjeta.dataset.video) return;
      tarjeta.dataset.preview = "1";
      const v = document.createElement("video");
      v.src = tarjeta.dataset.video; v.muted = true; v.loop = true; v.playsInline = true; v.className = "gal-preview"; v.setAttribute("aria-hidden", "true");
      tarjeta.querySelector(".gal-ver")?.appendChild(v);
      v.play().catch(() => {});
    });
    r.addEventListener("mouseout", (e) => {
      const tarjeta = e.target.closest(".gal-card[data-preview]");
      if (!tarjeta || tarjeta.contains(e.relatedTarget)) return;
      tarjeta.querySelector(".gal-preview")?.remove();
      delete tarjeta.dataset.preview;
    });
  }

  function montarCabecera() {
    ESTADO.raiz.innerHTML = cabeceraHtml();
    conectarControles();
  }

  async function montar(contenedor) {
    contenedor.innerHTML = `<div class="gal-raiz"></div>`;   // raíz nueva en cada visita: sin escuchas acumuladas
    ESTADO.raiz = contenedor.firstElementChild;
    conectarDelegados();
    await recuperarFiltros();
    await cargarFacetas();
    montarCabecera();
    await cargar(false);
  }

  return { montar, aplicarReutilizar };
})();
