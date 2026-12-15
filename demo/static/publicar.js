/*
 * «Publicar» (1.34.0): cola de publicaciones en redes, empezando por Instagram. Preparar no envía nada; solo «Publicar ahora» y «Programar»,
 * con confirmación, mandan el archivo a Instagram. Las credenciales se escriben en una ventana modal y de vuelta solo llega su máscara.
 */
(() => {
  "use strict";
  const esc = (s) => escapeHtml(String(s ?? ""));
  let reloj = null;

  async function pedir(url, metodo = "GET", cuerpo = null) {
    const opciones = { method: metodo };
    if (cuerpo instanceof FormData) opciones.body = cuerpo;
    else if (cuerpo) { opciones.headers = { "Content-Type": "application/json" }; opciones.body = JSON.stringify(cuerpo); }
    const r = await fetch(url, opciones);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) throw new Error((d && typeof d.detail === "string" && d.detail) || `${r.status}`);
    return d;
  }

  const fecha = (iso) => (iso ? new Date(iso).toLocaleString(I18N.locale, { dateStyle: "medium", timeStyle: "short" }) : "");
  const decir = (id, texto, error = false) => {
    const el = document.getElementById(id);
    if (el) { el.textContent = texto || ""; el.classList.toggle("json-error", !!error); }
  };

  function textoAviso(a) {
    if (!a) return "";
    if (a.tipo === "caduca_pronto") return I18N.t("publicar.aviso_pronto", { dias: a.dias });
    if (a.tipo === "caducado") return I18N.t("publicar.aviso_caducado");
    return I18N.t("publicar.aviso_invalido");
  }

  // ── La cuenta ──
  function resumenCuenta(e) {
    if (!e.conectada) return `<p class="nota-campo">${I18N.t("publicar.sin_conectar")}</p>`;
    const c = e.cuenta;
    if (!c) return `<p class="nota-campo">${I18N.t("publicar.sin_comprobar")}</p>`;
    const cad = c.caducidad || {};
    const caducidad = cad.estado === "nunca" ? I18N.t("publicar.cad_nunca")
      : cad.estado === "fecha" ? I18N.t("publicar.cad_fecha", { fecha: fecha(cad.fecha) })
        : cad.motivo === "sin_app" ? I18N.t("publicar.cad_sin_app") : I18N.t("publicar.cad_error");
    const cupo = c.cupo && c.cupo.maximo ? `<li>${I18N.t("publicar.cupo", { usadas: c.cupo.usadas ?? 0, maximo: c.cupo.maximo })}</li>` : "";
    return `<p><strong>@${esc(c.usuario || "?")}</strong>${c.nombre ? ` · ${esc(c.nombre)}` : ""}</p>
      <ul class="redes-datos">
        <li>${c.valido ? (c.puede_publicar ? I18N.t("publicar.permiso_ok") : I18N.t("publicar.permiso_no")) : I18N.t("publicar.aviso_invalido")}</li>
        <li>${caducidad}</li>${cupo}
        <li>${I18N.t("publicar.comprobada", { fecha: fecha(c.comprobada) })}</li>
      </ul>
      ${c.faltan?.length ? `<p class="nota-campo json-error">${I18N.t("publicar.faltan", { permisos: esc(c.faltan.join(", ")) })}</p>` : ""}`;
  }

  function modalCuenta(estado, alCambiar) {
    const campo = (id, etiqueta, secreto) => `<label class="mt-campo"><span>${etiqueta}</span>
      <input type="${secreto ? "password" : "text"}" id="redes-${id}" autocomplete="off" spellcheck="false" placeholder="${esc(estado.campos[id].mascara || "")}"></label>`;
    const modal = Modal.crear({ titulo: I18N.t("publicar.cuenta_titulo"), id: "redes-modal-cuenta", html: `<div class="api-modal">
      <p class="nota-campo">${I18N.t("publicar.cuenta_nota")}</p>
      ${campo("token", I18N.t("publicar.campo_token"), true)}
      ${campo("user_id", I18N.t("publicar.campo_user_id"), false)}
      ${campo("app_id", I18N.t("publicar.campo_app_id"), false)}
      ${campo("app_secret", I18N.t("publicar.campo_app_secret"), true)}
      <p class="estado-linea" id="redes-modal-estado" role="status"></p>
      <div class="modal-acciones">
        <button type="button" class="mini-btn btn-peligro" data-desconectar ${estado.conectada ? "" : "disabled"}>${I18N.t("publicar.desconectar")}</button>
        <button type="button" class="mini-btn" data-importar>${I18N.t("publicar.importar")}</button>
        <button type="button" class="btn-primary" data-guardar>${I18N.t("publicar.guardar_comprobar")}</button></div></div>` });
    const q = (s) => modal.panel.querySelector(s);
    const comprobar = async () => {
      decir("redes-modal-estado", I18N.t("publicar.comprobando"));
      await pedir("/api/redes/instagram/verificar", "POST");
      modal.cerrar("listo");
      alCambiar();
    };
    const conBoton = (boton, fn) => boton.addEventListener("click", async () => {
      boton.disabled = true;
      try { await fn(boton); } catch (err) { decir("redes-modal-estado", err.message, true); alCambiar(); }
      boton.disabled = false;
    });
    conBoton(q("[data-guardar]"), async () => {
      const cuerpo = {};
      ["token", "user_id", "app_id", "app_secret"].forEach((k) => { const v = q(`#redes-${k}`).value.trim(); if (v) cuerpo[k] = v; });
      if (Object.keys(cuerpo).length) await pedir("/api/redes/instagram/credenciales", "POST", cuerpo);
      ["token", "app_secret"].forEach((k) => { q(`#redes-${k}`).value = ""; });
      await comprobar();
    });
    conBoton(q("[data-importar]"), async () => {
      const d = await pedir("/api/redes/instagram/importar", "POST");
      if (!d.importados.length) { decir("redes-modal-estado", I18N.t("publicar.sin_variables"), true); return; }
      await comprobar();
    });
    let seguro = false;
    conBoton(q("[data-desconectar]"), async (boton) => {
      if (!seguro) { seguro = true; boton.textContent = I18N.t("publicar.desconectar_confirmar"); return; }
      await pedir("/api/redes/instagram/credenciales", "DELETE");
      modal.cerrar("listo");
      alCambiar();
    });
  }

  // ── Nueva publicación ──
  function modalNueva(alCrear) {
    const modal = Modal.crear({ titulo: I18N.t("publicar.nueva"), id: "redes-modal-nueva", html: `<div class="api-modal redes-nueva">
      <div class="redes-origen" role="tablist">
        <button type="button" class="mini-btn activo" data-origen="galeria">${I18N.t("publicar.de_galeria")}</button>
        <button type="button" class="mini-btn" data-origen="archivo">${I18N.t("publicar.subir_archivo")}</button></div>
      <div data-caja="galeria"><div class="redes-rejilla"><p class="cargando">${I18N.t("publicar.cargando")}</p></div></div>
      <div data-caja="archivo" class="hidden"><input type="file" id="redes-archivo" accept="video/mp4,video/quicktime,video/webm,image/png,image/jpeg,image/webp"></div>
      <label class="mt-campo"><span>${I18N.t("publicar.texto")}</span><textarea id="redes-pie" rows="5" maxlength="2200"></textarea></label>
      <p class="nota-campo" id="redes-cuenta-pie"></p>
      <p class="nota-campo">${I18N.t("publicar.requisitos")}</p>
      <p class="estado-linea" id="redes-modal-estado" role="status"></p>
      <div class="modal-acciones"><button type="button" class="btn-primary" data-preparar>${I18N.t("publicar.preparar")}</button></div></div>` });
    const q = (s) => modal.panel.querySelector(s);
    let origen = "galeria", elegida = null;
    const contar = () => {
      const v = q("#redes-pie").value;
      q("#redes-cuenta-pie").textContent = I18N.t("publicar.contador", { letras: v.length, etiquetas: (v.match(/#[\p{L}\p{N}_]+/gu) || []).length });
    };
    q("#redes-pie").addEventListener("input", contar);
    contar();
    modal.panel.querySelectorAll("[data-origen]").forEach((b) => b.addEventListener("click", () => {
      origen = b.dataset.origen;
      modal.panel.querySelectorAll("[data-origen]").forEach((x) => x.classList.toggle("activo", x === b));
      modal.panel.querySelectorAll("[data-caja]").forEach((x) => x.classList.toggle("hidden", x.dataset.caja !== origen));
    }));
    pedir("/api/galeria?limite=60").then((d) => {
      const items = (d.items || []).filter((i) => i.url && ["imagen", "video", "montaje"].includes(i.tipo)).slice(0, 36);
      const caja = q(".redes-rejilla");
      if (!caja) return;
      caja.innerHTML = items.length ? items.map((i, k) => `<button type="button" class="redes-pieza" data-k="${k}" title="${esc(i.nombre || i.prompt || "")}">
        ${i.miniatura ? `<img src="${esc(i.miniatura)}" loading="lazy" alt="">` : ""}<span>${i.tipo === "imagen" ? I18N.t("publicar.tipo_imagen") : I18N.t("publicar.tipo_video")}</span></button>`).join("")
        : `<p class="nota-campo">${I18N.t("publicar.galeria_vacia")}</p>`;
      caja.querySelectorAll(".redes-pieza").forEach((b) => b.addEventListener("click", () => {
        elegida = items[Number(b.dataset.k)];
        caja.querySelectorAll(".redes-pieza").forEach((x) => x.classList.toggle("elegida", x === b));
      }));
    }).catch((err) => decir("redes-modal-estado", err.message, true));
    q("[data-preparar]").addEventListener("click", async (ev) => {
      const archivo = q("#redes-archivo").files[0];
      if (origen === "galeria" ? !elegida : !archivo) { decir("redes-modal-estado", I18N.t("publicar.elige_algo"), true); return; }
      ev.target.disabled = true;
      decir("redes-modal-estado", I18N.t("publicar.preparando"));
      try {
        if (origen === "galeria") await pedir("/api/redes/publicaciones", "POST", { url: elegida.url, pie: q("#redes-pie").value });
        else {
          const f = new FormData();
          f.append("archivo", archivo);
          f.append("pie", q("#redes-pie").value);
          await pedir("/api/redes/publicaciones/subir", "POST", f);
        }
        modal.cerrar("listo");
        alCrear();
      } catch (err) { ev.target.disabled = false; decir("redes-modal-estado", err.message, true); }
    });
  }

  function modalConfirmar(item, usuario, programar, alHacer) {
    const dentroDeUnaHora = new Date(Date.now() + 3600000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const modal = Modal.crear({ titulo: programar ? I18N.t("publicar.programar") : I18N.t("publicar.publicar_ahora"), id: "redes-modal-confirmar", estrecho: true, html: `<div class="api-modal">
      <p>${I18N.t("publicar.confirmar_texto", { usuario: esc(usuario || "Instagram") })}</p>
      ${programar ? `<label class="mt-campo"><span>${I18N.t("publicar.cuando")}</span><input type="datetime-local" id="redes-cuando" value="${dentroDeUnaHora}"></label>
      <p class="nota-campo">${I18N.t("publicar.app_abierta")}</p>` : ""}
      <p class="estado-linea" id="redes-modal-estado" role="status"></p>
      <div class="modal-acciones"><button type="button" class="mini-btn" data-cancelar>${I18N.t("publicar.cancelar")}</button>
        <button type="button" class="btn-primary" data-confirmar>${programar ? I18N.t("publicar.programar") : I18N.t("publicar.si_publicar")}</button></div></div>` });
    const q = (s) => modal.panel.querySelector(s);
    q("[data-cancelar]").addEventListener("click", () => modal.cerrar("cancelar"));
    q("[data-confirmar]").addEventListener("click", async (ev) => {
      ev.target.disabled = true;
      try {
        const cuerpo = { confirmado: true };
        if (programar) {
          const v = q("#redes-cuando").value;
          if (!v) throw new Error(I18N.t("publicar.falta_fecha"));
          cuerpo.cuando = new Date(v).toISOString();
        }
        await pedir(`/api/redes/publicaciones/${item.id}/${programar ? "programar" : "publicar"}`, "POST", cuerpo);
        modal.cerrar("listo");
        alHacer();
      } catch (err) { ev.target.disabled = false; decir("redes-modal-estado", err.message, true); }
    });
  }

  function modalTexto(item, alHacer) {
    const modal = Modal.crear({ titulo: I18N.t("publicar.editar_texto"), id: "redes-modal-texto", html: `<div class="api-modal">
      <label class="mt-campo"><span>${I18N.t("publicar.texto")}</span><textarea id="redes-pie-editar" rows="8" maxlength="2200">${esc(item.pie)}</textarea></label>
      <p class="estado-linea" id="redes-modal-estado" role="status"></p>
      <div class="modal-acciones"><button type="button" class="btn-primary" data-guardar>${I18N.t("publicar.guardar")}</button></div></div>` });
    modal.panel.querySelector("[data-guardar]").addEventListener("click", async () => {
      try {
        await pedir(`/api/redes/publicaciones/${item.id}`, "PATCH", { pie: modal.panel.querySelector("#redes-pie-editar").value });
        modal.cerrar("listo");
        alHacer();
      } catch (err) { decir("redes-modal-estado", err.message, true); }
    });
  }

  // ── La cola ──
  function textoEstado(i) {
    if (i.estado === "publicando") {
      return { subida: I18N.t("publicar.fase_subida"), proceso: I18N.t("publicar.fase_proceso") }[i.fase] || I18N.t("publicar.estado_publicando");
    }
    if (i.estado === "programada") return i.inmediata ? I18N.t("publicar.estado_en_cola") : I18N.t("publicar.estado_programada", { fecha: fecha(i.programada) });
    return {
      borrador: I18N.t("publicar.estado_borrador"), publicada: I18N.t("publicar.estado_publicada"),
      error: I18N.t("publicar.estado_error"), revisar: I18N.t("publicar.estado_revisar"),
    }[i.estado] || i.estado;
  }

  function tarjeta(i) {
    const url = `/api/redes/publicaciones/${i.id}/archivo`;
    const vista = i.tipo === "reel" ? `<video src="${url}" preload="metadata" controls playsinline></video>` : `<img src="${url}" loading="lazy" alt="">`;
    const boton = (accion, texto, clase = "") => `<button type="button" class="mini-btn ${clase}" data-accion-red="${accion}" data-id="${i.id}">${texto}</button>`;
    const acciones = [];
    if (["borrador", "error", "revisar", "programada"].includes(i.estado)) {
      acciones.push(boton("publicar", ["error", "revisar"].includes(i.estado) ? I18N.t("publicar.reintentar") : I18N.t("publicar.publicar_ahora"), "btn-primary"));
      acciones.push(boton("programar", I18N.t("publicar.programar")));
    }
    if (["borrador", "error", "programada"].includes(i.estado)) acciones.push(boton("texto", I18N.t("publicar.editar_texto")));
    if (i.estado === "programada" && !i.inmediata) acciones.push(boton("cancelar", I18N.t("publicar.cancelar_programacion")));
    if (i.estado === "publicada" && /^https:\/\/(www\.)?instagram\.com\//.test(i.enlace || "")) {
      acciones.push(`<a class="mini-btn" href="${esc(i.enlace)}" target="_blank" rel="noopener">${I18N.t("publicar.ver_en_instagram")}</a>`);
    }
    if (i.estado !== "publicando") acciones.push(boton("eliminar", I18N.t("publicar.quitar"), "btn-peligro"));
    return `<article class="redes-item" data-estado="${i.estado}">
      <div class="redes-vista">${vista}</div>
      <div class="redes-cuerpo">
        <p><span class="redes-estado">${esc(textoEstado(i))}</span> · ${i.tipo === "reel" ? "Reel" : I18N.t("publicar.tipo_imagen")} · ${esc(i.nombre)}</p>
        <p class="redes-pie-texto">${esc(i.pie) || `<em>${I18N.t("publicar.sin_texto")}</em>`}</p>
        ${i.musica ? `<p class="nota-campo">${esc(i.musica)}</p>` : ""}
        ${i.tipo === "reel" && i.medio && !i.medio.vertical ? `<p class="nota-campo">${I18N.t("publicar.no_vertical")}</p>` : ""}
        ${i.error ? `<p class="json-error">${esc(i.error)}</p>` : ""}
        <div class="fila-botones">${acciones.join("")}</div>
      </div></article>`;
  }

  async function montar(main) {
    clearTimeout(reloj);
    main.innerHTML = `<div class="view-header"><h2>${I18N.t("publicar.titulo")}</h2></div>
      <section class="panel-crear redes-cuenta" id="redes-cuenta"><p class="cargando">${I18N.t("publicar.cargando")}</p></section>
      <div class="fila-botones"><button type="button" class="btn-primary" id="redes-nueva">${I18N.t("publicar.nueva")}</button></div>
      <p class="estado-linea" id="redes-estado" role="status"></p>
      <div class="redes-cola" id="redes-cola"></div>`;
    const cola = main.querySelector("#redes-cola");
    const cuenta = main.querySelector("#redes-cuenta");
    let estado = null, items = [], huella = "";

    async function pintarCuenta() {
      estado = await pedir("/api/redes/instagram");
      if (!cuenta.isConnected) return;
      cuenta.innerHTML = `<strong>Instagram</strong>
        ${estado.aviso ? `<p class="json-error">${esc(textoAviso(estado.aviso))}</p>` : ""}
        ${estado.bloqueado ? `<p class="nota-campo">${I18N.t("publicar.modo_pruebas")}</p>` : ""}
        ${resumenCuenta(estado)}
        <div class="fila-botones">
          <button type="button" class="mini-btn" data-cuenta>${estado.conectada ? I18N.t("publicar.cambiar_cuenta") : I18N.t("publicar.conectar")}</button>
          ${estado.conectada ? `<button type="button" class="mini-btn" data-comprobar>${I18N.t("publicar.comprobar")}</button>` : ""}</div>`;
      cuenta.querySelector("[data-cuenta]").addEventListener("click", () => modalCuenta(estado, () => pintarCuenta().catch(() => {})));
      cuenta.querySelector("[data-comprobar]")?.addEventListener("click", async (ev) => {
        ev.target.disabled = true;
        decir("redes-estado", I18N.t("publicar.comprobando"));
        try { await pedir("/api/redes/instagram/verificar", "POST"); decir("redes-estado", ""); await pintarCuenta(); }
        catch (err) { ev.target.disabled = false; decir("redes-estado", err.message, true); }
      });
    }

    async function pintarCola() {
      clearTimeout(reloj);
      items = (await pedir("/api/redes/publicaciones")).publicaciones;
      if (!cola.isConnected) return;
      const nueva = JSON.stringify(items);
      if (nueva !== huella) {               // sin cambios no se repinta: la vista previa en reproducción no salta
        huella = nueva;
        cola.innerHTML = items.length ? items.map(tarjeta).join("") : `<p class="nota-campo">${I18N.t("publicar.cola_vacia")}</p>`;
      }
      const vivo = items.some((i) => i.estado === "publicando" || i.estado === "programada");
      if (vivo) reloj = setTimeout(() => cola.isConnected && pintarCola().catch(() => {}), 4000);
    }

    const refrescar = () => pintarCola().catch((err) => decir("redes-estado", err.message, true));
    main.querySelector("#redes-nueva").addEventListener("click", () => modalNueva(refrescar));
    cola.addEventListener("click", async (ev) => {
      const b = ev.target.closest("[data-accion-red]");
      if (!b) return;
      const item = items.find((i) => i.id === b.dataset.id);
      if (!item) return;
      const accion = b.dataset.accionRed;
      if (accion === "publicar" || accion === "programar") modalConfirmar(item, estado?.cuenta?.usuario, accion === "programar", refrescar);
      else if (accion === "texto") modalTexto(item, refrescar);
      else if (accion === "eliminar" && b.dataset.seguro !== "1") { b.dataset.seguro = "1"; b.textContent = I18N.t("publicar.quitar_confirmar"); }
      else {
        b.disabled = true;
        try {
          if (accion === "cancelar") await pedir(`/api/redes/publicaciones/${item.id}/cancelar`, "POST");
          else await pedir(`/api/redes/publicaciones/${item.id}`, "DELETE");
        } catch (err) { decir("redes-estado", err.message, true); }
        refrescar();
      }
    });
    try { await pintarCuenta(); await pintarCola(); } catch (err) { decir("redes-estado", err.message, true); }
  }

  // ── Ajustes y aviso general ──
  async function tarjetaAjustes() {
    const cont = document.getElementById("ajustes-redes");
    if (!cont) return;
    let estado;
    try { estado = await pedir("/api/redes/instagram"); } catch (e) { return; }
    cont.innerHTML = `<div class="panel-crear redes-cuenta"><strong>${I18N.t("publicar.ajustes_titulo")}</strong>
      ${resumenCuenta(estado)}
      <div class="fila-botones"><button type="button" class="mini-btn" data-cuenta>${estado.conectada ? I18N.t("publicar.cambiar_cuenta") : I18N.t("publicar.conectar")}</button></div>
      <label class="check-linea"><input type="checkbox" data-programador ${estado.programador ? "checked" : ""}> ${I18N.t("publicar.programador")}</label>
      <p class="nota-campo">${I18N.t("publicar.programador_ayuda")}</p></div>`;
    cont.querySelector("[data-programador]").addEventListener("change", async (e) => {
      try { await pedir("/api/redes/programador", "POST", { activo: e.target.checked }); } catch (err) { e.target.checked = !e.target.checked; }
    });
    cont.querySelector("[data-cuenta]").addEventListener("click", () => modalCuenta(estado, () => tarjetaAjustes()));
  }

  async function avisar() {
    let a;
    try { a = (await pedir("/api/redes/instagram/aviso")).aviso; } catch (e) { return; }
    if (!a || document.getElementById("redes-aviso-global")) return;
    const caja = document.createElement("div");
    caja.id = "redes-aviso-global";
    caja.setAttribute("role", "alert");
    caja.innerHTML = `<span>${esc(textoAviso(a))}</span> <a href="#/publicar">${I18N.t("publicar.titulo")}</a> <button type="button" aria-label="${I18N.t("publicar.cerrar")}">✕</button>`;
    caja.querySelector("button").addEventListener("click", () => caja.remove());
    document.body.appendChild(caja);
  }

  window.Publicar = { montar, tarjetaAjustes, avisar };
  setTimeout(avisar, 3000);
})();
