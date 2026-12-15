/*
 * Asistente (Tanda 5, fase 7): la app como chat. Pantalla de inicio por defecto.
 *
 * Asistente.montar(contenedor, idConversacion?) pinta la lista de conversaciones (por proyecto) y el chat: mensajes, preguntas con
 * respuestas rápidas, plan para aprobar (pasos, secciones, modelos, coste y duración), aprobaciones adicionales, progreso con miniaturas
 * y entrega (reproductor, Descargar, Compartir, Abrir en Estudio). Adjuntos de imagen, audio, vídeo y texto. Control de gasto: tope por
 * conversación, nada de pago sin aprobar, botón desactivado mientras envía. Lógica: core/asistente.py.
 */
const Asistente = (() => {
  "use strict";

  const esc = (s) => escapeHtml(String(s ?? ""));
  const usd = (v) => `$${Number(v || 0).toFixed(2)}`;
  const json = (metodo, cuerpo) => ({ method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo || {}) });

  let raiz = null;
  let info = null;
  let proyecto = "";
  let conv = null;
  let lista = [];
  let adjuntos = [];            // [{id, nombre, tipo, url}] pendientes de enviar
  let sondeo = null;
  let enviando = false;
  const nodos = new Map();      // id de mensaje -> {nodo, firma}

  const $ = (sel) => raiz?.querySelector(sel);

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

  const segundos = (s) => (s >= 90 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);
  const URL_MEDIA = (u) => String(u || "").split("#")[0];

  // ── Texto del asistente: saltos de línea, negrita y listas sencillas, siempre escapado ──
  function textoSimple(t) {
    return esc(t).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");
  }

  // 1.33.0: el guion técnico del Asistente llega como tabla de markdown (| n.º | s | tamaño | … |): se pinta como tabla, no como barras.
  const esFilaTabla = (l) => (l.match(/\|/g) || []).length >= 4;
  function tablaMarkdown(filas) {
    const celdas = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const datos = filas.filter((l) => !/^[\s:|-]+$/.test(l)).map(celdas);
    if (!datos.length) return "";
    const [cab, ...cuerpo] = datos;
    const fila = (cs, tag) => `<tr>${cs.map((c) => `<${tag}>${textoSimple(c)}</${tag}>`).join("")}</tr>`;
    return `<div class="as-tabla-md"><table class="as-tabla"><thead>${fila(cab, "th")}</thead><tbody>${cuerpo.map((r) => fila(r, "td")).join("")}</tbody></table></div>`;
  }
  function texto(t) {
    const lineas = String(t == null ? "" : t).split("\n");
    const trozos = [];
    let i = 0;
    while (i < lineas.length) {
      const tabla = esFilaTabla(lineas[i]);
      const bloque = [];
      while (i < lineas.length && esFilaTabla(lineas[i]) === tabla) bloque.push(lineas[i++]);
      trozos.push(tabla ? tablaMarkdown(bloque) : textoSimple(bloque.join("\n")));
    }
    return trozos.join("");
  }

  // ── Storyboard dentro del chat (1.28.8): resumen plegable antes de aprobar y tarjeta con imágenes después ──
  function planosNumerados(escenas) {
    let n = 0;
    return (escenas || []).map((e, i) => ({ e, i, planos: ((e && e.planos) || []).map((p) => ({ p, n: ++n })) }));
  }

  function htmlResumenStoryboard(paso) {
    const sec = paso.argumentos && paso.argumentos.secuencia;
    if (!sec || !Array.isArray(sec.escenas) || !sec.escenas.length) return "";
    const grupos = planosNumerados(sec.escenas);
    const total = grupos.reduce((a, g) => a + g.planos.length, 0);
    const cuerpo = grupos.map((g) => `<div class="as-sb-escena"><h5>${esc(I18N.t("asistente.sb_escena", { n: g.i + 1, nombre: g.e.nombre || g.e.id || "" }))}
        ${g.e.ubicacion ? `<span class="nota-campo">· ${esc(g.e.ubicacion)}</span>` : ""}</h5>
      <ol class="as-sb-planos">${g.planos.map(({ p, n }) => `<li value="${n}"><span class="as-sb-id">${esc(p.id || "")}</span>
        <span class="as-sb-prompt">${esc(p.prompt || "")}</span>
        ${p.movimiento ? `<span class="as-sb-dato"><b>${I18N.t("asistente.sb_camara")}:</b> ${esc(p.movimiento)}</span>` : ""}
        ${p.movimiento_video ? `<span class="as-sb-dato"><b>${I18N.t("asistente.sb_movimiento")}:</b> ${esc(p.movimiento_video)}</span>` : ""}</li>`).join("")}</ol></div>`).join("");
    return `<details class="as-sb-resumen" data-paso="${paso.n}"><summary>${I18N.t("asistente.sb_ver", { n: paso.n, e: grupos.length, p: total })}</summary>${cuerpo}</details>`;
  }

  function htmlStoryboard(m) {
    return `<div class="as-sb" data-proyecto="${esc(m.proyecto)}"><h4>${I18N.t("asistente.sb_titulo", { proyecto: esc(m.proyecto) })}</h4>
      <div class="as-sb-rejilla"><p class="nota-campo">${I18N.t("asistente.sb_cargando")}</p></div>
      <div class="as-acciones"><a class="btn-primario" href="#/cine/storyboard/${encodeURIComponent(m.proyecto)}" data-as="abrir">${I18N.t("asistente.ver_estudio")}</a>
        <span class="nota-campo">${I18N.t("asistente.sb_como_cambiar")}</span></div></div>`;
  }

  async function cargarStoryboard(nodo, m) {
    const rejilla = nodo.querySelector(".as-sb-rejilla");
    if (!rejilla) return;
    try {
      const d = await api(`/api/proyectos/${encodeURIComponent(m.proyecto)}/escenas`);
      const sel = new Set(m.seleccion || []);
      const grupos = planosNumerados(d.escenas);
      rejilla.innerHTML = grupos.flatMap((g) => g.planos.map(({ p, n }) => {
        const ref = `${g.e.id}/${p.id}`;
        const img = p.imagen_url ? `<a href="${esc(URL_MEDIA(p.imagen_url))}" target="_blank" rel="noopener"><img src="${esc(URL_MEDIA(p.imagen_url))}" alt="" loading="lazy"></a>`
          : `<span class="as-sb-vacio">${I18N.t("asistente.sb_sin_imagen")}</span>`;
        return `<figure class="as-sb-plano${sel.has(ref) ? " as-sb-nuevo" : ""}" data-n="${n}" data-ref="${esc(ref)}">${img}
          <figcaption><strong>${n}</strong> · ${esc(I18N.t("asistente.sb_escena_corta", { n: g.i + 1 }))} · ${esc(p.id)}
            <span class="as-sb-prompt" title="${esc(p.prompt || "")}">${esc(p.prompt || "")}</span></figcaption>
          <button type="button" class="mini-btn" data-as="cambiar-plano" data-n="${n}" data-ref="${esc(ref)}">${I18N.t("asistente.sb_cambiar")}</button></figure>`;
      })).join("") || `<p class="nota-campo">${I18N.t("asistente.sb_vacio")}</p>`;
    } catch (e) {
      rejilla.innerHTML = `<p class="nota-campo">${esc(I18N.t("asistente.sb_error", { message: e.message }))}</p>`;
    }
  }

  // ── Piezas de cada tipo de mensaje ─────────────────────────────────────
  function htmlPlan(m) {
    const plan = (conv.planes && conv.planes[m.plan_id]) || (conv.plan && conv.plan.id === m.plan_id ? conv.plan : null);
    if (!plan) return `<div class="as-plan"><p class="nota-campo">${esc(m.texto)}</p></div>`;
    const pendiente = conv.estado === "esperando_plan" && conv.plan?.id === plan.id && plan.estado === "propuesto";
    const filas = plan.pasos.map((p) => `<tr>
        <td>${p.n}</td><td><span class="as-seccion">${esc(I18N.t(`asistente.seccion_${p.seccion}`))}</span></td>
        <td>${esc(p.descripcion)}${p.escribe_json ? ` <span class="as-escribe">${I18N.t("asistente.escribe_json")}</span>` : ""}</td>
        <td class="as-modelo">${esc(p.modelo || "—")}${p.gama ? ` <span class="as-gama as-gama-${p.gama === "pro" ? "pro" : "eco"}">${esc(I18N.t(p.gama === "pro" ? "app.gama.pro" : "app.gama.economico"))}</span>` : ""}</td>
        <td class="as-coste">${p.gasta ? (p.coste == null ? I18N.t("asistente.sin_estimar") : `${p.aproximado ? "≈ " : ""}${usd(p.coste)}`) : I18N.t("asistente.gratis")}</td></tr>`).join("");
    const estado = { propuesto: "", aprobado: I18N.t("asistente.plan_aprobado"), rechazado: I18N.t("asistente.plan_rechazado"),
                     bloqueado: I18N.t("asistente.plan_bloqueado") }[plan.estado] || "";
    // 1.28.21: un paso de pago sin coste estimado bloquea el plan: se dice por qué y no hay botón de aprobar.
    const bloqueos = plan.estado === "bloqueado" && (plan.bloqueos || []).length
      ? `<div class="as-bloqueo" role="alert"><strong>${I18N.t("asistente.plan_bloqueado_titulo")}</strong><ul>${plan.bloqueos.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></div>` : "";
    return `<div class="as-plan ${plan.estado}">
      <h4>${esc(plan.titulo)}</h4>
      ${plan.resumen ? `<p class="nota-campo">${esc(plan.resumen)}</p>` : ""}
      <table class="as-tabla"><thead><tr><th>#</th><th>${I18N.t("asistente.col_seccion")}</th><th>${I18N.t("asistente.col_paso")}</th><th>${I18N.t("asistente.col_modelo")}</th><th>${I18N.t("asistente.col_coste")}</th></tr></thead>
        <tbody>${filas}</tbody></table>
      ${plan.pasos.map(htmlResumenStoryboard).join("")}
      <p class="as-totales"><strong>${I18N.t("asistente.total")}: ${plan.estado === "bloqueado" ? I18N.t("asistente.sin_estimar") : usd(plan.total)}</strong> · ${I18N.t("asistente.duracion", { t: segundos(plan.duracion_s) })}
        ${plan.sin_estimar ? ` · <span class="aviso-mismatch">${I18N.t("asistente.pasos_sin_estimar", { n: plan.sin_estimar })}</span>` : ""}</p>
      ${plan.coste_asistente ? `<p class="nota-campo as-coste-asistente">${I18N.t("asistente.coste_asistente", { c: usd(plan.coste_asistente) })}</p>` : ""}
      ${bloqueos}
      ${pendiente ? `<div class="as-acciones">
        <button type="button" class="btn-gasto" data-as="aprobar" data-plan="${esc(plan.id)}"><span>${I18N.t("asistente.aprobar")}</span><span class="coste-boton">${usd(plan.total)}</span></button>
        <button type="button" class="mini-btn" data-as="rechazar" data-plan="${esc(plan.id)}">${I18N.t("asistente.rechazar")}</button>
        <span class="nota-campo">${I18N.t("asistente.o_escribe_cambios")}</span></div>` : `<p class="as-estado-plan">${esc(estado)}</p>`}
    </div>`;
  }

  function htmlExtra(m) {
    const e = m.extra;
    const pendiente = conv.estado === "esperando_extra" && conv.extra && conv.extra.id === e.id;
    return `<div class="as-extra">
      <h4>${I18N.t("asistente.extra_titulo")}</h4>
      <p>${esc(e.descripcion)} · <strong>≈ ${usd(e.coste)}</strong> · <span class="nota-campo">${esc(e.motivo)}</span></p>
      ${pendiente ? `<div class="as-acciones">
        <button type="button" class="btn-gasto" data-as="extra-si" data-extra="${esc(e.id)}" data-coste="${e.coste}"><span>${I18N.t("asistente.aprobar_extra")}</span><span class="coste-boton">${usd(e.coste)}</span></button>
        <button type="button" class="mini-btn" data-as="extra-no" data-extra="${esc(e.id)}">${I18N.t("asistente.no_aprobar")}</button></div>` : ""}
    </div>`;
  }

  function mediaHtml(u, tipo, alto = false) {
    const url = esc(URL_MEDIA(u));
    if (tipo === "video") return `<video controls playsinline preload="metadata" src="${url}" class="${alto ? "as-vertical" : ""}"></video>`;
    if (tipo === "audio") return `<audio controls preload="none" src="${url}"></audio>`;
    return `<img src="${url}" alt="" loading="lazy">`;
  }

  function tipoDe(u) {
    const ext = String(u).split("?")[0].split(".").pop().toLowerCase();
    return ["mp4", "webm", "mov", "m4v"].includes(ext) ? "video" : ["mp3", "wav", "m4a", "ogg", "aac"].includes(ext) ? "audio" : "imagen";
  }

  function htmlProgreso(m) {
    const iconos = { procesando: `<span class="spinner"></span>`, ok: "✓", error: "✕", en_marcha: "…", tiempo: "…" };
    const miniaturas = (m.miniaturas || []).slice(0, 8).map((u) => `<a class="as-mini" href="${esc(URL_MEDIA(u))}" target="_blank" rel="noopener">${tipoDe(u) === "imagen"
      ? `<img src="${esc(URL_MEDIA(u))}" alt="" loading="lazy">` : `<span>${tipoDe(u) === "video" ? "▶" : "♪"}</span>`}</a>`).join("");
    return `<div class="as-progreso as-prog-${m.estado}"><span class="as-icono">${iconos[m.estado] || ""}</span>
      <span class="as-prog-txt">${esc(m.texto)}${m.segundos ? ` <span class="nota-campo">${segundos(m.segundos)}</span>` : ""}</span>
      ${miniaturas ? `<div class="as-minis" data-sin-compartir>${miniaturas}</div>` : ""}</div>`;
  }

  function htmlEntrega(m) {
    const medios = (m.medios || []).map((x) => `<figure class="as-medio">${mediaHtml(x.url, x.tipo, conv.plan && /9:16|vertical/i.test(m.titulo + m.texto))}
      ${x.titulo ? `<figcaption>${esc(x.titulo)}</figcaption>` : ""}
      <div class="as-acciones"><a class="mini-btn" href="${esc(URL_MEDIA(x.url))}" download>${I18N.t("asistente.descargar")}</a>
        ${window.Compartir ? Compartir.botonHtml(URL_MEDIA(x.url), { clase: "mini-btn" }) : ""}</div></figure>`).join("");
    return `<div class="as-entrega"><h4>${esc(m.titulo)}</h4>${m.texto ? `<p>${texto(m.texto)}</p>` : ""}<div class="as-medios">${medios}</div>
      <div class="as-acciones">${m.abrir ? `<a class="btn-primario" href="${esc(m.abrir)}" data-as="abrir">${I18N.t("asistente.abrir_estudio")}</a>` : ""}
        <span class="nota-campo">${I18N.t("asistente.gasto_conversacion", { v: usd(m.gasto) })}</span></div></div>`;
  }

  function htmlMensaje(m) {
    if (m.tipo === "plan") return htmlPlan(m);
    if (m.tipo === "extra") return htmlExtra(m);
    if (m.tipo === "progreso") return htmlProgreso(m);
    if (m.tipo === "entrega") return htmlEntrega(m);
    if (m.tipo === "storyboard") return htmlStoryboard(m);
    if (m.tipo === "aviso") return `<p class="as-aviso">${texto(m.texto)}</p>`;
    if (m.tipo === "pregunta") {
      const ultima = conv.mensajes[conv.mensajes.length - 1]?.id === m.id && conv.estado === "esperando_respuesta";
      return `<div class="as-burbuja as-asistente">${texto(m.texto)}${ultima && (m.opciones || []).length ? `<div class="as-opciones">${m.opciones.map((o) =>
        `<button type="button" class="mini-btn" data-as="opcion" data-texto="${esc(o)}">${esc(o)}</button>`).join("")}</div>` : ""}</div>`;
    }
    const adj = (m.adjuntos || []).map((a) => `<span class="as-chip" title="${esc(a.url)}">${{ imagen: "🖼", audio: "♪", video: "🎬", texto: "📄" }[a.tipo] || "📎"} ${esc(a.nombre)}</span>`).join("");
    return `<div class="as-burbuja ${m.rol === "usuario" ? "as-usuario" : "as-asistente"}">${adj ? `<div class="as-chips">${adj}</div>` : ""}${texto(m.texto)}</div>`;
  }

  function firma(m) {
    if (m.tipo === "plan") return `${(conv.planes && conv.planes[m.plan_id])?.estado}|${conv.estado}|${conv.plan?.id}`;
    if (m.tipo === "extra") return `${conv.estado}|${conv.extra?.id || ""}`;
    if (m.tipo === "pregunta") return `${conv.estado}|${conv.mensajes[conv.mensajes.length - 1]?.id === m.id}`;
    if (m.tipo === "progreso") return `${m.estado}|${m.segundos || 0}|${(m.miniaturas || []).length}|${m.texto}`;
    return "";
  }

  function pintarMensajes() {
    const caja = $("#as-mensajes");
    if (!caja) return;
    const alFinal = caja.scrollHeight - caja.scrollTop - caja.clientHeight < 80;
    const ids = new Set(conv.mensajes.map((m) => m.id));
    for (const [id, x] of nodos) if (!ids.has(id)) { x.nodo.remove(); nodos.delete(id); }
    for (const m of conv.mensajes) {
      const f = firma(m);
      let x = nodos.get(m.id);
      if (!x) {
        const nodo = document.createElement("div");
        nodo.className = `as-msg as-t-${m.tipo} as-rol-${m.rol}`;
        nodo.dataset.id = m.id;
        nodo.innerHTML = htmlMensaje(m);
        caja.appendChild(nodo);
        nodos.set(m.id, { nodo, firma: f });
        if (m.tipo === "storyboard") cargarStoryboard(nodo, m);
      } else if (x.firma !== f) {
        x.nodo.innerHTML = htmlMensaje(m);
        x.firma = f;
      }
    }
    const pensando = $("#as-pensando");
    if (pensando) {
      pensando.classList.toggle("hidden", !(conv.trabajando && ["ejecutando"].includes(conv.estado)));
      caja.appendChild(pensando);
    }
    if (alFinal) caja.scrollTop = caja.scrollHeight;
  }

  function pintarCabecera() {
    const aj = conv.ajustes;
    const tope = Number(aj.tope);
    const total = Number(conv.gasto.total);
    $("#as-gasto").innerHTML = `${I18N.t("asistente.gastado")}: <strong>${usd(total)}</strong> ${I18N.t("asistente.de_tope", { tope: usd(tope) })}`;
    const barra = $("#as-barra");
    if (barra) { barra.style.width = `${Math.min(100, (100 * total) / Math.max(tope, 0.01))}%`; barra.classList.toggle("as-barra-alta", total > tope * 0.8); }
    const estado = { libre: "", ejecutando: I18N.t("asistente.est_ejecutando"), esperando_plan: I18N.t("asistente.est_plan"), esperando_extra: I18N.t("asistente.est_extra"),
      esperando_respuesta: I18N.t("asistente.est_respuesta"), detenida: I18N.t("asistente.est_detenida"), interrumpida: I18N.t("asistente.est_interrumpida"),
      error: I18N.t("asistente.est_error") }[conv.estado] || "";
    $("#as-estado-conv").textContent = estado;
    $("#as-detener").classList.toggle("hidden", !(conv.trabajando && conv.estado === "ejecutando"));
    $("#as-retomar").classList.toggle("hidden", !["interrumpida", "detenida", "error"].includes(conv.estado));
    const hayProducido = (conv.trabajos || []).length > 0;
    $("#as-montar").classList.toggle("hidden", !(hayProducido && conv.proyecto_montable && !conv.trabajando));
    $("#as-pasar").classList.toggle("hidden", !(hayProducido && !conv.trabajando));
    $("#as-modelo").value = aj.modelo;
    $("#as-opus").checked = !!aj.modelo_plan;
    $("#as-revisar").checked = !!conv.revisa_tomas;
    if (document.activeElement !== $("#as-tope")) $("#as-tope").value = tope.toFixed(2);
    $("#as-titulo").textContent = conv.titulo;
  }

  // Elige el proyecto de Cine (existente) al que pasar lo producido.
  function elegirProyectoDestino(n) {
    return new Promise((resolver) => {
      const velo = document.createElement("div");
      velo.className = "modal-reparto-velo";
      velo.innerHTML = `<div class="modal-reparto" role="dialog" aria-modal="true" tabindex="-1"><h3>${I18N.t("asistente.pasar")}</h3>
        <p>${I18N.t("asistente.pasar_texto", { n })}</p>
        <select id="as-destino">${info.proyectos.map((p) => `<option value="${esc(p)}"${p === conv.proyecto_montable ? " selected" : ""}>${esc(p)}</option>`).join("")}</select>
        <div class="modal-acciones"><button type="button" class="mini-btn" data-c>${I18N.t("asistente.pasar_cancelar")}</button><button type="button" class="btn-primario" data-ok>${I18N.t("asistente.pasar_aceptar")}</button></div></div>`;
      document.body.appendChild(velo);
      const cerrar = (v) => { velo.remove(); resolver(v); };
      velo.querySelector("[data-c]").addEventListener("click", () => cerrar(null));
      velo.querySelector("[data-ok]").addEventListener("click", () => cerrar(velo.querySelector("#as-destino").value || null));
    });
  }

  function actualizar(nueva) {
    conv = nueva;
    const fila = lista.find((c) => c.id === conv.id);   // la lista lateral refleja el estado y el gasto actuales
    if (fila) Object.assign(fila, { estado: conv.estado, titulo: conv.titulo, gasto: Math.round(conv.gasto.total * 10000) / 10000 });
    pintarCabecera();
    pintarMensajes();
    const trabajando = conv.trabajando || conv.estado === "ejecutando";
    $("#as-enviar").disabled = enviando;
    clearTimeout(sondeo);
    if (trabajando) sondeo = setTimeout(refrescar, 1200);
    pintarLista();
    // 1.31.2: SESIÓN se pone al día con cada cambio del Asistente (antes solo al cargar o al terminar un trabajo y marcaba $0,00 con $1,84 gastados)
    if (typeof actualizarGastoSesion === "function") actualizarGastoSesion();
  }

  async function refrescar() {
    if (!conv || !raiz?.isConnected) return;
    if (window.Pestana && !window.Pestana.activa()) { clearTimeout(sondeo); sondeo = setTimeout(refrescar, 3000); return; }   // 1.33.8: solo la pestaña que se mira sondea
    try { actualizar(await api(`/api/asistente/conversaciones/${conv.id}`)); } catch (e) { /* se reintenta en el siguiente ciclo */ }
  }

  // ── Lista de conversaciones ────────────────────────────────────────────
  async function cargarLista() {
    lista = (await api(`/api/asistente/conversaciones?proyecto=${encodeURIComponent(proyecto)}`)).conversaciones;
    pintarLista();
  }

  function pintarLista() {
    const ul = $("#as-lista");
    if (!ul) return;
    ul.innerHTML = lista.length ? lista.map((c) => `<li><button type="button" class="as-conv ${conv && c.id === conv.id ? "activa" : ""}" data-as="abrir-conv" data-id="${esc(c.id)}">
        <span class="as-conv-titulo">${esc(c.titulo)}</span>
        <span class="as-conv-meta">${esc(I18N.t(`asistente.estado_${c.estado}`))}${c.gasto ? ` · ${usd(c.gasto)}` : ""}</span></button>
        <button type="button" class="as-borrar" data-as="borrar" data-id="${esc(c.id)}" aria-label="${I18N.t("asistente.borrar")}" title="${I18N.t("asistente.borrar")}">&times;</button></li>`).join("")
      : `<li class="nota-campo">${I18N.t("asistente.sin_conversaciones")}</li>`;
  }

  async function abrirConversacion(id) {
    nodos.clear();
    $("#as-mensajes").querySelectorAll(".as-msg").forEach((n) => n.remove());
    adjuntos = [];
    pintarAdjuntos();
    const c = await api(`/api/asistente/conversaciones/${id}`);
    $("#as-vacio").classList.add("hidden");
    $("#as-conversacion").classList.remove("hidden");
    actualizar(c);
    fijarRutaDe("asistente", ["asistente", id]);
    $("#as-texto").focus();
  }

  async function nuevaConversacion() {
    const c = await api("/api/asistente/conversaciones", json("POST", { proyecto }));
    await cargarLista();
    await abrirConversacion(c.id);
  }

  // ── Enviar, adjuntar y aprobar ─────────────────────────────────────────
  async function enviar(textoPlano) {
    const t = (textoPlano ?? $("#as-texto").value).trim();
    if ((!t && !adjuntos.length) || enviando) return;
    if (!info.tiene_key) { avisar(I18N.t("asistente.falta_key")); return; }
    enviando = true;
    $("#as-enviar").disabled = true;
    try {
      if (!conv) await nuevaConversacion();
      const r = await api(`/api/asistente/conversaciones/${conv.id}/mensajes`, json("POST", { texto: t, adjuntos: adjuntos.map((a) => a.id) }));
      $("#as-texto").value = "";
      adjuntos = [];
      pintarAdjuntos();
      actualizar(r);
      cargarLista();
    } catch (err) {
      avisar(err.message);
    } finally {
      enviando = false;
      $("#as-enviar").disabled = false;
    }
  }

  function pintarAdjuntos() {
    const caja = $("#as-adjuntos");
    if (!caja) return;
    caja.innerHTML = adjuntos.map((a, i) => `<span class="as-chip">${{ imagen: "🖼", audio: "♪", video: "🎬", texto: "📄" }[a.tipo] || "📎"} ${esc(a.nombre)}
      <button type="button" data-as="quitar-adjunto" data-i="${i}" aria-label="${I18N.t("asistente.quitar_adjunto")}">&times;</button></span>`).join("");
  }

  async function subirAdjuntos(archivos) {
    if (!conv) await nuevaConversacion();
    const destino = conv.id;
    for (const f of archivos) {
      if (adjuntos.length >= 8) { avisar(I18N.t("asistente.max_adjuntos")); break; }
      const fd = new FormData();
      fd.append("archivo", f);
      try {
        const nuevo = await api(`/api/asistente/conversaciones/${destino}/adjuntos`, { method: "POST", body: fd });
        if (!conv || conv.id !== destino) return;  // mientras subía se abrió otra conversación: el adjunto no es de esta
        adjuntos = [...adjuntos, nuevo];  // (no push sobre una lista capturada: abrir otra conversación la reinicia)
        pintarAdjuntos();
      } catch (err) {
        avisar(`${f.name}: ${err.message}`);
      }
    }
  }

  async function accion(boton) {
    const a = boton.dataset.as;
    if (a === "opcion") return enviar(boton.dataset.texto);
    if (a === "abrir-conv") return abrirConversacion(boton.dataset.id);
    if (a === "quitar-adjunto") { adjuntos.splice(Number(boton.dataset.i), 1); return pintarAdjuntos(); }
    if (a === "borrar") {
      if (!(await confirmarAccion(I18N.t("asistente.confirmar_borrar")))) return;
      try { await api(`/api/asistente/conversaciones/${boton.dataset.id}`, { method: "DELETE" }); } catch (err) { return avisar(err.message); }
      if (conv && conv.id === boton.dataset.id) { conv = null; nodos.clear(); $("#as-conversacion").classList.add("hidden"); $("#as-vacio").classList.remove("hidden"); fijarRutaDe("asistente", ["asistente"]); }
      return cargarLista();
    }
    if (a === "abrir") return;  // enlace normal a la sección de Estudio
    boton.disabled = true;
    try {
      if (a === "aprobar") {
        const plan = conv.plan;
        const ok = await confirmarGasto(I18N.t("asistente.confirmar_plan", { total: usd(plan.total), n: plan.pasos.length }), plan.total);
        if (!ok) return;
        actualizar(await api(`/api/asistente/conversaciones/${conv.id}/plan/aprobar`, json("POST", { plan_id: plan.id })));
      } else if (a === "rechazar") {
        actualizar(await api(`/api/asistente/conversaciones/${conv.id}/plan/rechazar`, json("POST", { plan_id: boton.dataset.plan })));
      } else if (a === "extra-si") {
        const ok = await confirmarGasto(I18N.t("asistente.confirmar_extra", { coste: usd(boton.dataset.coste) }), Number(boton.dataset.coste));
        if (!ok) return;
        actualizar(await api(`/api/asistente/conversaciones/${conv.id}/extra`, json("POST", { extra_id: boton.dataset.extra, aprobado: true })));
      } else if (a === "extra-no") {
        actualizar(await api(`/api/asistente/conversaciones/${conv.id}/extra`, json("POST", { extra_id: boton.dataset.extra, aprobado: false })));
      }
    } catch (err) {
      avisar(err.message);
    } finally {
      boton.disabled = false;
    }
  }

  // ── Montaje de la pantalla ─────────────────────────────────────────────
  async function montar(contenedor, id) {
    raiz = contenedor;
    clearTimeout(sondeo);
    conv = null;
    nodos.clear();
    adjuntos = [];
    contenedor.innerHTML = `<p class="cargando">${I18N.t("asistente.cargando")}</p>`;
    try {
      info = await api("/api/asistente/info");
    } catch (err) {
      contenedor.innerHTML = `<p class="vacio">${esc(err.message)}</p>`;
      return;
    }
    contenedor.innerHTML = `
      <div class="as-wrap">
        <aside class="as-lateral" aria-label="${I18N.t("asistente.conversaciones")}">
          <label class="mt-campo"><span>${I18N.t("asistente.proyecto")}</span>
            <select id="as-proyecto"><option value="">${I18N.t("asistente.general")}</option>${info.proyectos.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join("")}</select></label>
          <button type="button" class="btn-primario" id="as-nueva">+ ${I18N.t("asistente.nueva")}</button>
          <ul id="as-lista" class="as-lista"></ul>
        </aside>
        <section class="as-chat">
          <div id="as-vacio" class="as-vacio">
            <h2>${I18N.t("asistente.bienvenida")}</h2>
            <p>${I18N.t("asistente.bienvenida_texto")}</p>
            <ul class="as-ideas">${["idea_explainer", "idea_corto", "idea_tutorial", "idea_anuncio"].map((k) => `<li><button type="button" class="mini-btn" data-as="idea" data-texto="${esc(I18N.t(`asistente.${k}`))}">${I18N.t(`asistente.${k}`)}</button></li>`).join("")}</ul>
            ${info.tiene_key ? "" : `<p class="aviso-mismatch">${I18N.t("asistente.falta_key")}</p>`}
          </div>
          <div id="as-conversacion" class="hidden as-conversacion">
            <header class="as-cab">
              <h3 id="as-titulo"></h3>
              <a class="mini-btn" href="#/galeria" id="as-galeria">${I18N.t("galeria.titulo")}</a>
              <span class="as-estado-conv" id="as-estado-conv" role="status"></span>
              <div class="as-ajustes">
                <label class="mt-campo"><span>${I18N.t("asistente.modelo")}</span><select id="as-modelo">${info.modelos.map((m) => `<option value="${esc(m.id)}">${esc(m.nombre)}</option>`).join("")}</select></label>
                <label class="mt-campo" title="${esc(I18N.t("asistente.prioridad_ayuda"))}"><span>${I18N.t("asistente.prioridad")}</span><select id="as-prioridad" data-prioridad></select></label>
                <label class="ei-check" title="${esc(I18N.t("asistente.opus_ayuda"))}"><input type="checkbox" id="as-opus"> ${I18N.t("asistente.opus")}</label>
                <label class="ei-check" title="${esc(I18N.t("asistente.revisar_ayuda"))}"><input type="checkbox" id="as-revisar"> ${I18N.t("asistente.revisar_tomas")}</label>
                <label class="mt-campo"><span>${I18N.t("asistente.tope")}</span><input type="number" id="as-tope" min="0.1" max="1000" step="0.1"></label>
              </div>
              <div class="as-gasto"><span id="as-gasto"></span><div class="as-barra-caja"><div id="as-barra" class="as-barra"></div></div></div>
              <button type="button" class="mini-btn hidden" id="as-detener">■ ${I18N.t("asistente.detener")}</button>
              <button type="button" class="mini-btn hidden" id="as-retomar">${I18N.t("asistente.retomar")}</button>
              <button type="button" class="mini-btn hidden" id="as-montar" title="${esc(I18N.t("asistente.montar_ayuda"))}">${I18N.t("asistente.montar")}</button>
              <button type="button" class="mini-btn hidden" id="as-pasar" title="${esc(I18N.t("asistente.pasar_ayuda"))}">${I18N.t("asistente.pasar")}</button>
              <button type="button" class="mini-btn" id="as-reportar" title="${esc(I18N.t("fallos.explica"))}">${I18N.t("fallos.boton")}</button>
            </header>
            <div id="as-mensajes" class="as-mensajes" aria-live="polite">
              <div id="as-pensando" class="as-pensando hidden"><span class="spinner"></span> ${I18N.t("asistente.trabajando")}</div>
            </div>
          </div>
          <div class="as-compositor">
            <div id="as-adjuntos" class="as-chips"></div>
            <div class="as-entrada">
              <label class="mini-btn as-clip" title="${esc(I18N.t("asistente.adjuntar_ayuda"))}">📎 ${I18N.t("asistente.adjuntar")}
                <input type="file" id="as-archivos" multiple hidden accept="image/*,audio/*,video/*,.txt,.md,.srt,.vtt,.json,.csv,.fountain"></label>
              <textarea id="as-texto" rows="2" placeholder="${esc(I18N.t("asistente.placeholder"))}" aria-label="${esc(I18N.t("asistente.placeholder"))}"></textarea>
              <button type="button" class="btn-primario" id="as-enviar">${I18N.t("asistente.enviar")}</button>
            </div>
            <p class="nota-campo">${I18N.t("asistente.nota_gasto")}</p>
          </div>
        </section>
      </div>`;
    $("#as-proyecto").addEventListener("change", async (e) => { proyecto = e.target.value; await cargarLista(); });
    $("#as-nueva").addEventListener("click", () => nuevaConversacion().catch((e) => avisar(e.message)));
    $("#as-enviar").addEventListener("click", () => enviar());
    $("#as-texto").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } });
    $("#as-archivos").addEventListener("change", async (e) => { await subirAdjuntos([...e.target.files]); e.target.value = ""; });
    $("#as-detener").addEventListener("click", async () => { try { actualizar(await api(`/api/asistente/conversaciones/${conv.id}/detener`, json("POST"))); } catch (e) { avisar(e.message); } });
    $("#as-retomar").addEventListener("click", async () => { try { actualizar(await api(`/api/asistente/conversaciones/${conv.id}/retomar`, json("POST"))); } catch (e) { avisar(e.message); } });
    // Rescate (sin IA, gratis): llevar a Montaje lo producido, o pasarlo a un proyecto de Cine existente.
    $("#as-montar").addEventListener("click", async (ev) => {
      const b = ev.currentTarget; b.disabled = true;
      try { const r = await api(`/api/asistente/conversaciones/${conv.id}/montar`, json("POST")); if (typeof abrirRuta === "function") abrirRuta(["montaje", r.proyecto, r.montaje_id]); }
      catch (e) { avisar(e.message); } finally { b.disabled = false; }
    });
    $("#as-pasar").addEventListener("click", async (ev) => {
      const b = ev.currentTarget; b.disabled = true;
      try {
        const datos = await api(`/api/asistente/conversaciones/${conv.id}/medios`);
        if (!datos.medios.length) { avisar(I18N.t("asistente.pasar_nada")); return; }
        const destino = await elegirProyectoDestino(datos.medios.length);
        if (!destino) return;
        const r = await api(`/api/asistente/conversaciones/${conv.id}/pasar-a-proyecto`, json("POST", { proyecto: destino }));
        avisar(I18N.t("asistente.pasar_hecho", { n: r.pasados.length, ya: r.ya_estaban, proyecto: r.proyecto })
          + ((r.voces_asociadas || []).length ? `\n\n${I18N.t("asistente.pasar_voces", { n: r.voces_asociadas.length })}\n` + r.voces_asociadas.map((v) => `· ${v.plano}: «${v.texto}»`).join("\n") : ""));
        actualizar(await api(`/api/asistente/conversaciones/${conv.id}`));
      } catch (e) { avisar(e.message); } finally { b.disabled = false; }
    });
    $("#as-modelo").addEventListener("change", (e) => api(`/api/asistente/conversaciones/${conv.id}/ajustes`, { ...json("PUT", { modelo: e.target.value }) }).then(actualizar).catch((x) => avisar(x.message)));
    $("#as-opus").addEventListener("change", (e) => api(`/api/asistente/conversaciones/${conv.id}/ajustes`, json("PUT", { modelo_plan: e.target.checked ? "claude-opus-5-5" : "" })).then(actualizar).catch((x) => avisar(x.message)));
    $("#as-revisar").addEventListener("change", (e) => api(`/api/asistente/conversaciones/${conv.id}/ajustes`, json("PUT", { revisar_tomas: e.target.checked })).then(actualizar).catch((x) => avisar(x.message)));
    $("#as-tope").addEventListener("change", (e) => api(`/api/asistente/conversaciones/${conv.id}/ajustes`, json("PUT", { tope: Number(e.target.value) })).then(actualizar).catch((x) => { avisar(x.message); refrescar(); }));
    // El contenedor de la vista (main) se reutiliza: el escuchador va en el interior, que se vuelve a crear en cada montaje.
    $(".as-wrap").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-as]");
      if (!b) return;
      if (b.dataset.as === "idea") { $("#as-texto").value = b.dataset.texto; $("#as-texto").focus(); return; }
      if (b.dataset.as === "abrir") return;
      if (b.dataset.as === "cambiar-plano") {   // «Cambia el plano 3 (esc01_x/p03): » y el usuario escribe qué cambiar
        const caja = $("#as-texto");
        caja.value = I18N.t("asistente.sb_cambiar_texto", { n: b.dataset.n, ref: b.dataset.ref });
        caja.focus();
        caja.setSelectionRange(caja.value.length, caja.value.length);
        return;
      }
      accion(b);
    });
    window.Tutoriales?.abrirSiNuevo?.("asistente");
    await cargarLista();
    if (id) { try { await abrirConversacion(id); } catch (e) { fijarRutaDe("asistente", ["asistente"], { reemplazar: true }); } }
    else fijarRutaDe("asistente", ["asistente"], { reemplazar: true });
  }

  // 1.31.2 (K): «Prioridad: Calidad (Higgsfield) / Económico (fal)». Misma preferencia en Ajustes y en el Asistente.
  async function pintarPrioridad(sel) {
    let p;
    try { p = await api("/api/asistente/prioridad"); } catch (e) { return; }
    sel.innerHTML = `<option value="economico">${I18N.t("asistente.prioridad_economico")}</option><option value="calidad" ${p.higgsfield ? "" : "disabled"}>${I18N.t("asistente.prioridad_calidad")}</option>`;
    sel.value = p.prioridad === "calidad" && p.higgsfield ? "calidad" : "economico";
    const motivo = sel.closest("label, section")?.querySelector(".motivo-bloqueo");
    if (!p.higgsfield) sel.title = I18N.t("asistente.prioridad_sin_key");
    sel.onchange = async () => {
      try { await api("/api/asistente/prioridad", json("PUT", { prioridad: sel.value })); document.querySelectorAll("select[data-prioridad]").forEach((o) => { if (o !== sel) o.value = sel.value; }); }
      catch (e) { avisar(e.message); }
    };
  }
  new MutationObserver(() => {
    document.querySelectorAll("select[data-prioridad]:not([data-listo])").forEach((s) => { s.dataset.listo = "1"; pintarPrioridad(s); });
    const c = document.getElementById("ajustes-prioridad");
    if (c && !c.dataset.listo) {
      c.dataset.listo = "1";
      c.innerHTML = `<section class="panel-crear"><h3>${I18N.t("asistente.prioridad")}</h3>
        <p class="nota-campo">${I18N.t("asistente.prioridad_texto")}</p>
        <select id="aj-prioridad" data-prioridad data-listo="1"></select>
        <p class="nota-campo fa-motivo" id="aj-prioridad-motivo" hidden>${I18N.t("asistente.prioridad_sin_key")}</p></section>`;
      const sel = c.querySelector("select");
      pintarPrioridad(sel).then(() => { document.getElementById("aj-prioridad-motivo").hidden = !sel.querySelector("option[value=calidad]").disabled; });
    }
  }).observe(document.body, { childList: true, subtree: true });

  // 1.31.2: id de la conversación abierta (el informe de fallos puede incluirla, con permiso del usuario)
  return { montar, conversacionActual: () => (conv && raiz?.isConnected ? conv.id : "") };
})();
window.Asistente = Asistente;
