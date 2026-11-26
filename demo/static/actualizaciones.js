/*
 * Actualización con un clic (Tanda 6): Ajustes → «Acerca de / Actualizaciones» y el aviso discreto de la barra lateral.
 * El texto que llega del servicio (novedades, mensajes) se escribe siempre con textContent, nunca como HTML.
 */
(function () {
  "use strict";

  let intervaloProgreso = null;
  // Una vez que la persona confirma, la instalación sigue aunque Ajustes se vuelva a pintar; y una vez lanzada, solo se espera el reinicio.
  let instalarAlTerminar = false;
  let reiniciando = false;

  async function api(metodo, ruta) {
    const r = await fetch(ruta, { method: metodo });
    let datos = {};
    try { datos = await r.json(); } catch (e) { /* sin cuerpo */ }
    if (!r.ok) throw new Error(I18N.mensaje(datos, `HTTP ${r.status}`));
    return datos;
  }

  function mb(bytes) {
    return `${(bytes / 1048576).toFixed(1)} MB`;
  }

  function fecha(iso) {
    return typeof window.fechaCorta === "function" ? window.fechaCorta(iso) : (iso || "—");
  }

  function el(etiqueta, atributos = {}, ...hijos) {
    const nodo = document.createElement(etiqueta);
    for (const [k, v] of Object.entries(atributos)) {
      if (k === "class") nodo.className = v;
      else if (k.startsWith("on")) nodo.addEventListener(k.slice(2), v);
      else if (v === true) nodo.setAttribute(k, "");
      else if (v !== false && v != null) nodo.setAttribute(k, v);
    }
    for (const h of hijos) if (h != null && h !== false) nodo.append(h);
    return nodo;
  }

  // ── Aviso discreto en la barra lateral ──────────────────────────────────
  async function aviso(intentos = 0) {
    const chip = document.getElementById("nav-actualizacion");
    if (!chip) return;
    let d;
    try { d = await api("GET", "/api/actualizaciones?auto=1"); } catch (e) { return; }
    const texto = document.getElementById("nav-actualizacion-txt");
    if (d.resultado && !d.resultado.ok) {
      texto.textContent = I18N.t("actualizaciones.aviso_fallo");
      chip.classList.add("nav-actualizacion-error");
      chip.classList.remove("hidden");
      return;
    }
    if (d.resultado && d.resultado.ok && typeof window.avisoBreve === "function") {
      window.avisoBreve(I18N.t("actualizaciones.actualizada", { version: d.resultado.version_nueva }));
      api("POST", "/api/actualizaciones/resultado/visto").catch(() => {});
    }
    if (d.oferta) {
      texto.textContent = d.oferta.es_bajada ? I18N.t("actualizaciones.aviso_version_fijada", { version: d.oferta.version }) : I18N.t("actualizaciones.aviso_nueva", { version: d.oferta.version });
      chip.classList.remove("nav-actualizacion-error");
      chip.classList.remove("hidden");
    } else {
      chip.classList.add("hidden");
      if (d.buscando && intentos < 4) setTimeout(() => aviso(intentos + 1), 4000);
    }
  }

  function irAAjustes() {
    const boton = document.querySelector('.nav-btn[data-vista="ajustes"]');
    if (boton) boton.click();
  }

  // ── Panel de Ajustes ────────────────────────────────────────────────────
  async function pintarAjustes(cont) {
    if (!cont || reiniciando) return;
    clearInterval(intervaloProgreso);
    let d;
    try { d = await api("GET", "/api/actualizaciones"); } catch (e) { cont.replaceChildren(); return; }
    const filas = [
      [I18N.t("actualizaciones.version_instalada"), d.version],
      [I18N.t("actualizaciones.fecha_version"), d.fecha_version ? fecha(d.fecha_version) : "—"],
      [I18N.t("actualizaciones.ultima_comprobacion"), d.ultima_comprobacion ? fecha(d.ultima_comprobacion) : I18N.t("actualizaciones.nunca")],
    ];
    const lista = el("dl", { class: "licencia-datos" });
    for (const [k, v] of filas) lista.append(el("dt", {}, k), el("dd", {}, String(v)));
    const estado = el("p", { class: "estado-linea", id: "act-estado", role: "status" });
    const nodos = [lista];

    if (d.resultado) nodos.push(bloqueResultado(d.resultado, cont));

    if (!d.disponible) {
      nodos.push(el("p", { class: "aviso-campo" }, d.mensaje_no_disponible));
      if (d.motivo_no_disponible === "manual" && d.url_descarga) {
        nodos.push(el("a", { class: "mini-btn btn-primary", href: d.url_descarga, target: "_blank", rel: "noopener" }, I18N.t("actualizaciones.descargar_instalador")));
      }
      cont.replaceChildren(...nodos);
      return;
    }

    const buscar = el("button", { type: "button", class: "mini-btn", id: "act-buscar" }, I18N.t("actualizaciones.buscar"));
    buscar.addEventListener("click", async () => {
      buscar.disabled = true;
      estado.textContent = I18N.t("actualizaciones.buscando");
      try {
        await api("POST", "/api/actualizaciones/buscar");
        await pintarAjustes(cont);
        aviso();
      } catch (err) {
        estado.textContent = err.message;
        buscar.disabled = false;
      }
    });
    nodos.push(el("div", { class: "fila-botones" }, buscar), estado);

    if (d.error && !d.oferta) estado.textContent = d.error.mensaje;
    else if (d.ultima_comprobacion && !d.oferta) estado.textContent = textoMotivo(d);

    if (d.oferta) nodos.push(bloqueOferta(d, cont, estado));
    cont.replaceChildren(...nodos);
    if (d.descarga && ["descargando", "verificando", "preparando", "instalando"].includes(d.descarga.fase)) seguirProgreso(cont);
  }

  function textoMotivo(d) {
    if (d.motivo === "bloqueadas") return I18N.t("actualizaciones.motivo_bloqueadas");
    if (d.motivo === "fuera_periodo") return I18N.t("actualizaciones.motivo_fuera_periodo");
    if (d.motivo === "fijada_no_publicada") return I18N.t("actualizaciones.motivo_fijada_no_publicada");
    return I18N.t("actualizaciones.al_dia", { version: d.version });
  }

  function bloqueResultado(r, cont) {
    const ok = r.ok;
    const texto = ok ? I18N.t("actualizaciones.resultado_ok", { version: r.version_nueva })
      : (r.revertida ? I18N.t("actualizaciones.resultado_revertida", { nueva: r.version_nueva, anterior: r.version_anterior, error: r.error || "" })
        : I18N.t("actualizaciones.resultado_fallo", { nueva: r.version_nueva, error: r.error || "" }));
    const entendido = el("button", { type: "button", class: "mini-btn" }, I18N.t("actualizaciones.entendido"));
    entendido.addEventListener("click", async () => {
      try { await api("POST", "/api/actualizaciones/resultado/visto"); } catch (e) { /* se vuelve a mostrar */ }
      document.getElementById("nav-actualizacion")?.classList.add("hidden");
      pintarAjustes(cont);
    });
    return el("div", { class: ok ? "aviso-campo act-ok" : "aviso-campo act-error", role: "alert" }, el("p", {}, texto), entendido);
  }

  function bloqueOferta(d, cont, estado) {
    const o = d.oferta;
    const caja = el("div", { class: "act-oferta" });
    caja.append(el("h4", {}, o.es_bajada ? I18N.t("actualizaciones.version_fijada", { version: o.version }) : I18N.t("actualizaciones.version_nueva", { version: o.version })));
    caja.append(el("p", { class: "nota-campo" }, I18N.t("actualizaciones.detalle_oferta", { fecha: fecha(o.fecha), tam: mb(o.tam) })));
    if (o.novedades) {
      caja.append(el("p", { class: "etiqueta-campo" }, I18N.t("actualizaciones.novedades")), el("div", { class: "act-novedades" }, o.novedades));
    }
    const progreso = el("progress", { class: "act-progreso hidden", id: "act-progreso", max: "100", value: "0" });
    const actualizar = el("button", { type: "button", class: "mini-btn btn-primary", id: "act-actualizar" }, o.es_bajada ? I18N.t("actualizaciones.instalar_fijada") : I18N.t("actualizaciones.actualizar"));
    actualizar.addEventListener("click", async () => {
      if (!await confirmarAccion(I18N.t("actualizaciones.confirmar_texto", { version: o.version }), { tipo: "neutro",
        confirmar: o.es_bajada ? I18N.t("actualizaciones.instalar_fijada") : I18N.t("actualizaciones.actualizar") })) return;
      actualizar.disabled = true;
      estado.textContent = I18N.t("actualizaciones.descargando");
      progreso.classList.remove("hidden");
      try {
        await api("POST", "/api/actualizaciones/descargar");
        seguirProgreso(cont, true);
      } catch (err) {
        estado.textContent = err.message;
        actualizar.disabled = false;
        progreso.classList.add("hidden");
      }
    });
    caja.append(el("div", { class: "fila-botones" }, actualizar), progreso);
    return caja;
  }

  // Sigue la descarga; con `instalar` pasa sola a instalar cuando termina.
  function seguirProgreso(cont, instalar = false) {
    if (reiniciando) return;
    if (instalar) instalarAlTerminar = true;
    clearInterval(intervaloProgreso);
    const estado = document.getElementById("act-estado");
    const barra = document.getElementById("act-progreso");
    const boton = document.getElementById("act-actualizar");
    if (boton) boton.disabled = true;
    if (barra) barra.classList.remove("hidden");
    let enCurso = false;
    intervaloProgreso = setInterval(async () => {
      if (enCurso) return;
      enCurso = true;
      try {
        const d = await api("GET", "/api/actualizaciones");
        const p = d.descarga;
        if (!p) { clearInterval(intervaloProgreso); return; }
        if (barra && p.total) barra.value = Math.min(100, Math.round((p.bytes / p.total) * 100));
        if (p.fase === "descargando" && estado) estado.textContent = I18N.t("actualizaciones.descargando_mb", { hecho: mb(p.bytes), total: mb(p.total) });
        if (p.fase === "verificando" && estado) estado.textContent = I18N.t("actualizaciones.verificando");
        if (p.fase === "preparando" && estado) estado.textContent = I18N.t("actualizaciones.preparando");
        if (p.fase === "error") {
          clearInterval(intervaloProgreso);
          instalarAlTerminar = false;
          await pintarAjustes(cont);
          document.getElementById("act-estado").textContent = p.error.mensaje;
        } else if (p.fase === "listo" && instalarAlTerminar) {
          clearInterval(intervaloProgreso);
          if (estado) estado.textContent = I18N.t("actualizaciones.instalando");
          reiniciando = true;  // desde aquí la app se cierra: los fallos de red son lo esperado
          await api("POST", "/api/actualizaciones/instalar").catch((e) => { reiniciando = false; throw e; });
          reiniciando = false;
          esperarReinicio(estado);
        } else if (p.fase === "instalando") {
          clearInterval(intervaloProgreso);
          esperarReinicio(estado);
        }
      } catch (err) {
        if (estado && !reiniciando) estado.textContent = err.message;
      } finally {
        enCurso = false;
      }
    }, 800);
  }

  // El ayudante anota el resultado unos segundos después de que la app responda: se espera a que esté para recargar.
  async function esperarResultado() {
    for (let i = 0; i < 25; i++) {
      try {
        const d = await api("GET", "/api/actualizaciones");
        if (d.resultado) return;
      } catch (e) { /* la app aún está arrancando */ }
      await new Promise((res) => setTimeout(res, 1000));
    }
  }

  // Tras instalar, la app se cierra y vuelve a abrirse: se espera a que caiga y vuelva, y se recarga la página.
  function esperarReinicio(estado) {
    if (reiniciando) return;
    reiniciando = true;
    if (estado) estado.textContent = I18N.t("actualizaciones.reiniciando");
    let cayo = false;
    const inicio = Date.now();
    const sondeo = setInterval(async () => {
      try {
        const r = await fetch("/salud", { cache: "no-store" });
        if (r.ok && cayo) { clearInterval(sondeo); await esperarResultado(); location.reload(); }
      } catch (e) {
        cayo = true;
      }
      if (Date.now() - inicio > 240000) {
        clearInterval(sondeo);
        if (estado) estado.textContent = I18N.t("actualizaciones.tarda_mas");
      }
    }, 1500);
  }

  function iniciar() {
    const chip = document.getElementById("nav-actualizacion");
    if (chip) chip.addEventListener("click", (e) => { e.preventDefault(); irAAjustes(); });
    aviso();
  }

  window.Actualizaciones = { pintarAjustes, aviso };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
