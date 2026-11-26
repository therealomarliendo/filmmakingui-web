/*
 * Selector de personajes, ubicaciones y props (1.0.8): UN solo componente
 * para toda la app (sustituye desplegables y rejillas de miniaturas).
 *
 * En el formulario se ve lo elegido como miniaturas con su nombre y un boton
 * "Elegir" que abre la galeria. En la galeria: buscador por nombre arriba,
 * contador de seleccionados / maximo del modelo, clic en la tarjeta =
 * seleccionar o deseleccionar, y una lupa en la esquina de cada miniatura que
 * la amplia (con todas sus referencias) sin seleccionar ni cerrar nada.
 *
 * Se monta SOLO en cualquier elemento con data-elementos, tambien en los que
 * se crean despues (plantillas de texto de las tarjetas de Cine):
 *
 *  <div data-elementos="personajes|ubicaciones|props" [data-multiple]
 *       [data-seleccion='["ana"]'] [data-max="3"] [data-max-motivo="..."]
 *       [data-vacio="— ninguno —"] [data-titulo="Personajes"]>
 *    La seleccion vive DENTRO del div como .miniatura-select.seleccionado
 *    [data-nombre] (lo que ya leian los formularios). Al cambiar dispara
 *    "elementos-cambio" (detail.seleccion) y "change", ambos con burbuja.
 *
 *  <select data-elementos="ubicaciones" data-sin-selector>
 *    El <select> (oculto) sigue guardando el valor y disparando "change"; las
 *    <option> que no son un elemento ("", "__sin_ubicacion__"...) salen como
 *    opciones especiales al principio de la galeria.
 *
 * API: SelectorElementos.de(el) -> { valor(), fijar(nombres), fijarMaximo(n, motivo), abrir() }
 *      SelectorElementos.galeria(cont, { tipo, lista, excluir, alElegir })  (galeria en linea,
 *        la de "Asignados automaticamente" / "Usar existente" de Guion a Storyboard)
 *      SelectorElementos.ampliar(elemento)
 * Depende de app.js (obtenerPersonajes/obtenerUbicaciones/obtenerProps,
 * agruparElementosPorProyecto, escapeHtml).
 */
(function () {
  "use strict";

  const TIPOS = {
    personajes: { titulo: I18N.t("elementos.TIPOS.personajes"), singular: "personaje", obtener: () => obtenerPersonajes() },
    ubicaciones: { titulo: I18N.t("elementos.TIPOS.ubicaciones"), singular: I18N.t("elementos.TIPOS.ubicacion"), obtener: () => obtenerUbicaciones() },
    props: { titulo: I18N.t("elementos.TIPOS.props"), singular: "prop", obtener: () => obtenerProps() },
  };
  const registro = new WeakMap(); // elemento -> estado
  let abierto = null;             // { st, velo, panel, sel: Set, ... }
  let ampliado = null;            // { velo, caja }

  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  }

  function lupa(alClic) {
    const b = el("button", "sel-elem-lupa", "");
    b.type = "button";
    b.title = I18N.t("elementos.lupa.ampliar_no_selecciona");
    b.setAttribute("aria-label", I18N.t("elementos.lupa.ampliar"));
    b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); alClic(); });
    return b;
  }

  // ── Vista ampliada (todas las referencias del elemento) ─────────────────
  function ampliar(elemento) {
    cerrarAmpliado();
    const refs = (elemento.refs || []).filter(Boolean);
    const velo = el("div", "sel-elem-zoom-velo");
    const caja = el("div", "sel-elem-zoom");
    caja.setAttribute("role", "dialog");
    caja.setAttribute("aria-label", I18N.t("elementos.ampliar.vista_ampliada_de", { nombre: elemento.nombre }));
    const cab = el("div", "sel-elem-zoom-cab");
    cab.append(el("strong", "sel-elem-zoom-nombre", elemento.nombre));
    if (refs.length > 1) cab.append(el("span", "sel-elem-zoom-n", `${refs.length} referencias`));
    const cerrar = el("button", "mini-btn sel-elem-zoom-cerrar", I18N.t("elementos.cerrar.cerrar"));
    cerrar.type = "button";
    cerrar.addEventListener("click", cerrarAmpliado);
    cab.append(cerrar);
    const grande = el("img", "sel-elem-zoom-img");
    grande.alt = elemento.nombre;
    grande.src = refs[0] || "";
    caja.append(cab, grande);
    if (refs.length > 1) {
      const tira = el("div", "sel-elem-zoom-tira");
      refs.forEach((u, i) => {
        const t = el("img", "sel-elem-zoom-mini" + (i === 0 ? " activa" : ""));
        t.src = u;
        t.alt = I18N.t("elementos.ampliar.referencia", { nombre: elemento.nombre, v: i + 1 });
        t.addEventListener("click", () => {
          grande.src = u;
          tira.querySelectorAll(".sel-elem-zoom-mini").forEach((m) => m.classList.toggle("activa", m === t));
        });
        tira.append(t);
      });
      caja.append(tira);
    }
    if (elemento.descripcion) caja.append(el("p", "sel-elem-zoom-desc", elemento.descripcion));
    if (!refs.length) caja.append(el("p", "vacio", I18N.t("elementos.ampliar.sin_imagen_de_referencia")));
    velo.addEventListener("click", cerrarAmpliado);
    document.body.append(velo, caja);
    ampliado = { velo, caja };
    cerrar.focus();
  }

  function cerrarAmpliado() {
    if (!ampliado) return;
    ampliado.velo.remove();
    ampliado.caja.remove();
    ampliado = null;
  }

  // Miniatura (la primera referencia) con la lupa en la esquina; sin imagen,
  // un hueco que lo dice.
  function marcoMiniatura(elemento, perezosa) {
    const ref = (elemento.refs || [])[0];
    const marco = el("div", "sel-elem-marco" + (ref ? "" : " sel-elem-marco-vacio"), ref ? null : I18N.t("elementos.marco.sin_imagen"));
    if (ref) {
      const img = el("img");
      img.src = ref;
      img.alt = elemento.nombre;
      if (perezosa) img.loading = "lazy";
      marco.append(img, lupa(() => ampliar(elemento)));
    }
    return marco;
  }

  // ── Tarjetas de la galeria (mismo aspecto que "Usar existente") ─────────
  function tarjeta(elemento, { seleccionada, off, alClic }) {
    const t = el("div", "miniatura-select sel-elem-tarjeta" + (seleccionada ? /* i18n-no */ " seleccionado" : "") + (off ? " sel-elem-off" : ""));
    t.dataset.nombre = elemento.nombre;
    t.title = elemento.nombre;
    t.tabIndex = 0;
    t.setAttribute("role", "option");
    t.setAttribute("aria-selected", seleccionada ? "true" : "false");
    t.append(marcoMiniatura(elemento, true), el("span", null, elemento.nombre));
    const activar = () => { if (!t.classList.contains("sel-elem-off")) alClic(); };
    t.addEventListener("click", activar);
    t.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activar(); }
    });
    return t;
  }

  function tarjetaEspecial(opcion, { seleccionada, alClic }) {
    const t = el("div", "miniatura-select sel-elem-tarjeta sel-elem-especial" + (seleccionada ? /* i18n-no */ " seleccionado" : ""));
    t.dataset.valor = opcion.valor;
    t.tabIndex = 0;
    t.setAttribute("role", "option");
    t.append(el("div", "sel-elem-marco sel-elem-marco-vacio", "—"), el("span", null, opcion.texto));
    t.addEventListener("click", alClic);
    t.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); alClic(); } });
    return t;
  }

  // Rejilla agrupada por proyecto + buscador. `filtroInicial` se aplica ya.
  function rejilla(lista, crearTarjeta) {
    const grid = el("div", "miniaturas-grid resol-grid sel-elem-grid");
    const grupos = agruparElementosPorProyecto(lista);
    if (grupos.length <= 1) lista.forEach((x) => grid.append(crearTarjeta(x)));
    else grupos.forEach((g) => {
      grid.append(el("div", "grupo-titulo", g.titulo));
      g.items.forEach((x) => grid.append(crearTarjeta(x)));
    });
    return grid;
  }

  function filtrar(grid, q) {
    q = (q || "").trim().toLowerCase();
    grid.querySelectorAll(".sel-elem-tarjeta:not(.sel-elem-especial)").forEach((t) =>
      t.classList.toggle("hidden", !!q && !t.dataset.nombre.toLowerCase().includes(q)));
    // Encabezado de grupo oculto si no queda nada visible debajo.
    let titulo = null;
    let visibles = 0;
    const cerrarGrupo = () => { if (titulo) titulo.classList.toggle("hidden", visibles === 0); };
    [...grid.children].forEach((n) => {
      if (n.classList.contains("grupo-titulo")) { cerrarGrupo(); titulo = n; visibles = 0; }
      else if (!n.classList.contains("hidden")) visibles++;
    });
    cerrarGrupo();
  }

  // ── Estado de un selector montado ───────────────────────────────────────
  function leerEstado(nodo) {
    const esSelect = nodo.tagName === "SELECT";
    const tipo = nodo.dataset.elementos;
    let seleccion = [];
    if (!esSelect) {
      try { seleccion = JSON.parse(nodo.dataset.seleccion || "[]"); } catch (e) { seleccion = []; }
      if (typeof seleccion === "string") seleccion = normalizarNombresJs(seleccion);
    }
    const max = nodo.dataset.max ? Number(nodo.dataset.max) : null;
    return {
      nodo, esSelect, tipo, cfg: TIPOS[tipo],
      multiple: !esSelect && nodo.dataset.multiple !== undefined,
      seleccion: [...new Set(seleccion)],
      max: Number.isFinite(max) && max > 0 ? max : null,
      motivo: nodo.dataset.maxMotivo || "",
      vacio: nodo.dataset.vacio || I18N.t("elementos.leerEstado.ninguno"),
      titulo: nodo.dataset.titulo || TIPOS[tipo].titulo,
      lista: [],
      zona: null,
    };
  }

  // Opciones de un <select> que no son elementos (heredar de la escena...).
  function especialesDeSelect(sel, nombres) {
    return [...sel.options].filter((o) => !nombres.has(o.value))
      .map((o) => ({ valor: o.value, texto: (o.textContent || "").trim(), disabled: o.disabled }))
      .filter((o) => !o.disabled);
  }

  function valorActual(st) {
    if (st.esSelect) return st.nodo.value ? [st.nodo.value] : [];
    return [...st.seleccion];
  }

  function pintar(st) {
    const zona = st.zona;
    zona.innerHTML = "";
    const porNombre = new Map(st.lista.map((x) => [x.nombre, x]));
    const elegidos = st.esSelect
      ? (porNombre.has(st.nodo.value) ? [st.nodo.value] : [])
      : st.seleccion;
    const chips = el("div", "sel-elem-chips");
    if (!elegidos.length) {
      let texto = st.vacio;
      if (st.esSelect) {
        const opt = st.nodo.options[st.nodo.selectedIndex];
        texto = opt ? (opt.textContent || "").trim() || st.vacio : st.vacio;
      }
      chips.append(el("span", "sel-elem-vacio", texto));
    }
    elegidos.forEach((nombre) => {
      const e = porNombre.get(nombre) || { nombre, refs: [] };
      // Misma forma que la rejilla de antes: los formularios leen
      // ".miniatura-select.seleccionado[data-nombre]" de este contenedor.
      const c = el("div", /* i18n-no */ "miniatura-select seleccionado sel-elem-chip");
      c.dataset.nombre = nombre;
      c.title = nombre;
      c.append(marcoMiniatura(e, false), el("span", null, nombre));
      chips.append(c);
    });
    const boton = el("button", "mini-btn sel-elem-elegir", st.nodo.dataset.boton || I18N.t("elementos.boton.elegir"));   // 1.31.2: data-boton = «Elegir ubicación»
    boton.type = "button";
    boton.disabled = st.esSelect ? st.nodo.disabled : st.nodo.hasAttribute("data-desactivado");
    boton.addEventListener("click", () => abrir(st));
    chips.append(boton);
    zona.append(chips);
    if (st.multiple || st.max) {
      const exceso = st.max && elegidos.length > st.max;
      const info = el("p", "sel-elem-info" + (exceso ? " aviso-mismatch" : ""));
      info.textContent = exceso
        ? I18N.t("elementos.pintar.hay_y_el_maximo_es", { length: elegidos.length, max: st.max, v: st.motivo ? ` (${st.motivo})` : "", v2: elegidos.length - st.max })
        : (st.max ? `${elegidos.length} / ${st.max}` : "");
      if (info.textContent) zona.append(info);
    }
  }

  function notificar(st) {
    if (st.esSelect) {
      st.nodo.dispatchEvent(new Event("input", { bubbles: true }));
      st.nodo.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      st.nodo.dataset.seleccion = JSON.stringify(st.seleccion);
      st.nodo.dispatchEvent(new CustomEvent("elementos-cambio", { bubbles: true, detail: { seleccion: [...st.seleccion] } }));
      st.nodo.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  async function cargarLista(st) {
    try { st.lista = await st.cfg.obtener(); } catch (e) { st.lista = []; }
  }

  async function montar(nodo) {
    if (registro.has(nodo) || !TIPOS[nodo.dataset.elementos]) return registro.get(nodo);
    const st = leerEstado(nodo);
    registro.set(nodo, st);
    if (st.esSelect) {
      nodo.classList.add("sel-elem-select-oculto");
      st.zona = el("div", "sel-elem");
      nodo.insertAdjacentElement("afterend", st.zona);
      new MutationObserver(() => pintar(st)).observe(nodo, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
      nodo.addEventListener("change", () => pintar(st));
    } else {
      nodo.classList.add("sel-elem");
      nodo.classList.remove("miniaturas-grid", "compacto");
      st.zona = nodo;
      // Codigo de antes que quita la seleccion a mano (classList.remove
      // "seleccionado" sobre las miniaturas) sigue funcionando.
      new MutationObserver((cambios) => {
        if (st.pintando) return;
        const quitados = cambios.filter((c) => c.type === "attributes" && c.target.classList.contains("sel-elem-chip")
          && !c.target.classList.contains("seleccionado")).map((c) => c.target.dataset.nombre);
        if (quitados.length) {
          st.seleccion = st.seleccion.filter((n) => !quitados.includes(n));
          refrescar(st, true);
        }
      }).observe(nodo, { subtree: true, attributes: true, attributeFilter: ["class"] });
    }
    st.zona.innerHTML = `<p class="cargando">${I18N.t("elementos.montar.cargando", { v: st.cfg.titulo.toLowerCase() })}</p>`;
    await cargarLista(st);
    if (!st.esSelect) {
      const existentes = new Set(st.lista.map((x) => x.nombre));
      st.seleccion = st.seleccion.filter((n) => existentes.has(n));
    }
    refrescar(st);
    return st;
  }

  function refrescar(st, avisar = false) {
    st.pintando = true;
    pintar(st);
    st.pintando = false;
    if (avisar) notificar(st);
  }

  // ── Galeria (panel) ──────────────────────────────────────────────────────
  function abrir(st) {
    cerrar();
    const velo = el("div", "sel-velo sel-elem-velo");
    const panel = el("div", "sel-elem-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", I18N.t("elementos.abrir.elegir", { v: st.titulo.toLowerCase() }));
    const cab = el("div", "sel-elem-cab");
    cab.append(el("h4", null, I18N.t("elementos.abrir.elegir", { v: st.titulo.toLowerCase() })));
    const contador = el("span", "sel-elem-contador");
    cab.append(contador);
    const listo = el("button", "mini-btn btn-primary sel-elem-listo", I18N.t("elementos.listo.listo"));
    listo.type = "button";
    listo.addEventListener("click", cerrar);
    cab.append(listo);
    const buscar = el("input", "resol-buscar sel-elem-buscar");
    buscar.type = "search";
    buscar.placeholder = I18N.t("elementos.abrir.buscar_por_nombre");
    buscar.setAttribute("aria-label", I18N.t("elementos.abrir.buscar_entre", { v: st.titulo.toLowerCase() }));
    const aviso = el("p", "sel-elem-aviso aviso-mismatch hidden");
    panel.append(cab, buscar, aviso);

    const sel = new Set(valorActual(st));
    const nombres = new Set(st.lista.map((x) => x.nombre));
    const actualizar = () => {
      const n = st.esSelect ? (nombres.has(st.nodo.value) ? 1 : 0) : sel.size;
      contador.textContent = st.max ? I18N.t("elementos.actualizar.seleccionado_max", { n: n, v: n === 1 ? "" : "s", max: st.max }) : I18N.t("elementos.actualizar.n_seleccionados", { n: n });
      const lleno = st.multiple && st.max && sel.size >= st.max;
      panel.querySelectorAll(".sel-elem-tarjeta:not(.sel-elem-especial)").forEach((t) => {
        const elegida = st.esSelect ? t.dataset.nombre === st.nodo.value : sel.has(t.dataset.nombre);
        t.classList.toggle("seleccionado", elegida);
        t.setAttribute("aria-selected", elegida ? "true" : "false");
        t.classList.toggle("sel-elem-off", !!lleno && !elegida);
      });
      panel.querySelectorAll(".sel-elem-especial").forEach((t) =>
        t.classList.toggle("seleccionado", st.esSelect && t.dataset.valor === st.nodo.value));
      const exceso = st.max && sel.size > st.max;
      aviso.classList.toggle("hidden", !(lleno || exceso));
      aviso.textContent = exceso
        ? I18N.t("elementos.actualizar.hay_y_el_maximo_es", { size: sel.size, max: st.max, v: st.motivo ? ` (${st.motivo})` : "", v2: sel.size - st.max })
        : I18N.t("elementos.actualizar.maximo_alcanzado_quita_uno_para", { max: st.max, v: st.motivo ? ` (${st.motivo})` : "" });
    };

    const elegir = (nombre) => {
      if (st.esSelect) {
        st.nodo.value = nombre;
        notificar(st);
        cerrar();
        return;
      }
      if (sel.has(nombre)) sel.delete(nombre);
      else {
        if (!st.multiple) sel.clear();
        if (st.multiple && st.max && sel.size >= st.max) return;
        sel.add(nombre);
      }
      st.seleccion = [...sel];
      refrescar(st, true);
      actualizar();
      if (!st.multiple && sel.size) cerrar();
    };

    if (st.esSelect) {
      const especiales = especialesDeSelect(st.nodo, nombres);
      if (especiales.length) {
        const fila = el("div", "sel-elem-especiales");
        especiales.forEach((o) => fila.append(tarjetaEspecial(o, {
          seleccionada: st.nodo.value === o.valor,
          alClic: () => { st.nodo.value = o.valor; notificar(st); cerrar(); },
        })));
        panel.append(fila);
      }
    }
    let grid;
    if (st.lista.length) {
      grid = rejilla(st.lista, (x) => tarjeta(x, { seleccionada: sel.has(x.nombre), off: false, alClic: () => elegir(x.nombre) }));
      panel.append(grid);
      buscar.addEventListener("input", () => filtrar(grid, buscar.value));
    } else {
      panel.append(el("p", "vacio", I18N.t("elementos.abrir.no_hay_creados_todavia", { v: st.titulo.toLowerCase() })));
      buscar.disabled = true;
    }
    velo.addEventListener("click", cerrar);
    document.body.append(velo, panel);
    document.body.classList.add("dlg-abierto");
    abierto = { st, velo, panel, actualizar };
    actualizar();
    buscar.focus();
  }

  function cerrar() {
    if (!abierto) return;
    cerrarAmpliado();
    abierto.velo.remove();
    abierto.panel.remove();
    document.body.classList.remove("dlg-abierto");
    const boton = abierto.st.zona.querySelector(".sel-elem-elegir");
    const nodo = abierto.st.nodo;
    abierto = null;
    if (boton) boton.focus();
    nodo.dispatchEvent(new CustomEvent("elementos-cerrado", { bubbles: true }));
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (ampliado) { e.stopPropagation(); cerrarAmpliado(); return; }
    if (abierto) { e.stopPropagation(); cerrar(); }
  }, true);

  // ── Galeria en linea (Guion a Storyboard: "Cambiar por otro"/"Usar existente") ──
  function galeria(cont, { tipo, lista, excluir = [], alElegir }) {
    const fuera = new Set(excluir);
    const items = (lista || []).filter((x) => !fuera.has(x.nombre));
    cont.innerHTML = "";
    if (!items.length) {
      cont.append(el("p", "vacio", I18N.t("elementos.galeria.no_hay_otros_en_la", { v: TIPOS[tipo].titulo.toLowerCase() })));
      return;
    }
    const buscar = el("input", "resol-buscar sel-elem-buscar");
    buscar.type = "search";
    buscar.placeholder = I18N.t("elementos.galeria.buscar_por_nombre");
    buscar.setAttribute("aria-label", I18N.t("elementos.galeria.buscar_entre", { v: TIPOS[tipo].titulo.toLowerCase() }));
    const grid = rejilla(items, (x) => tarjeta(x, { seleccionada: false, off: false, alClic: () => alElegir(x.nombre) }));
    buscar.addEventListener("input", () => filtrar(grid, buscar.value));
    cont.append(buscar, grid);
    buscar.focus();
  }

  // ── Montaje automatico ────────────────────────────────────────────────────
  function montarEn(raiz) {
    if (raiz.nodeType !== Node.ELEMENT_NODE) return;
    if (raiz.matches("[data-elementos]")) montar(raiz);
    raiz.querySelectorAll("[data-elementos]").forEach(montar);
  }
  new MutationObserver((cambios) => cambios.forEach((c) => c.addedNodes.forEach(montarEn)))
    .observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState !== "loading") montarEn(document.body);
  else document.addEventListener("DOMContentLoaded", () => montarEn(document.body));

  // select.value = ... por codigo no avisa: se repinta la seleccion visible.
  const descValor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  Object.defineProperty(HTMLSelectElement.prototype, "value", {
    configurable: true,
    get() { return descValor.get.call(this); },
    set(v) {
      descValor.set.call(this, v);
      const st = registro.get(this);
      if (st && st.zona) pintar(st);
    },
  });

  window.SelectorElementos = {
    de(nodo) {
      const st = registro.get(nodo);
      return st && {
        valor: () => valorActual(st),
        fijar(nombres) {
          if (st.esSelect) { st.nodo.value = (nombres || [])[0] || ""; notificar(st); return; }
          st.seleccion = [...new Set(nombres || [])];
          refrescar(st, true);
        },
        fijarMaximo(n, motivo = "") {
          const max = n && n > 0 ? n : null;
          // Sin cambios no se repinta: repintar sustituye el boton "Elegir" y
          // un clic que empezo sobre el (p. ej. tras el "change" de otro campo
          // al perder el foco) se perderia.
          if (max === st.max && motivo === st.motivo) return;
          st.max = max;
          st.motivo = motivo;
          if (n) st.nodo.dataset.max = String(n); else delete st.nodo.dataset.max;
          refrescar(st);
          if (abierto && abierto.st === st) abierto.actualizar();
        },
        abrir: () => abrir(st),
        async recargar() { await cargarLista(st); refrescar(st); },
      };
    },
    montar,
    galeria,
    ampliar,
    // Maximo de referencias de un modelo de imagen (GET /api/modelos-imagen).
    tipos: TIPOS,
  };
})();
