/*
 * Selector propio (sustituye al desplegable nativo del sistema operativo).
 *
 * Se aplica solo a TODOS los <select> de la pagina, tambien a los que se crean
 * despues: el <select> original se queda en el DOM, oculto, y sigue siendo quien
 * guarda el valor y dispara "input"/"change" -- ninguna logica de la app cambia.
 * El componente solo pinta el boton cerrado y el panel abierto.
 *
 * Cada opcion se describe con atributos data-* del <option> (los pone
 * static/app.js donde hay datos ricos):
 *   data-nombre     nombre (tipografia mono)
 *   data-desc       descripcion (tono apagado, mas pequena)
 *   data-precio     precio, como texto ("$0.039/img")
 *   data-precio-real="1"  el precio es un coste real -> pastilla en ambar
 *   data-etiquetas  etiquetas pequenas separadas por "|" ("acepta caras|sin audio")
 * y los <optgroup label="..."> se muestran como encabezados de grupo.
 * Con data-buscador en el <select>, el panel lleva un cuadro de búsqueda (1.34.3, voces); data-buscador es su texto de ayuda,
 * data-vacio el de «sin resultados» y las <option data-solo-busqueda> solo salen al buscar.
 * Sin data-*, se deduce del texto de la opcion ("Nombre — descripcion ($0.04/img)").
 * Para excluir un <select>: data-sin-selector.
 */
(function () {
  "use strict";

  const descValor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  const descIndice = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex");
  const registro = new WeakMap(); // select -> { wrap, btn, valor }
  const movil = window.matchMedia("(max-width: 768px)");
  let abierto = null; // { sel, reg, panel, velo, filas, activo, buscar, buscarT }

  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  }

  // UI-NAMES (1.30.0): «Modelo — vía proveedor». El proveedor sale de las etiquetas de la opción (fal, ByteDance, Higgsfield).
  const PROVEEDORES_VIA = { fal: "fal", bytedance: "ByteDance", byteplus: "BytePlus", higgsfield: "Higgsfield" };
  // 1.33.4: el proveedor NO se nombra en los desplegables (lo elige la app según key y saldo); solo se ve en «Opciones avanzadas».
  function viaProveedor() { return ""; }
  const esProveedor = (x) => !!PROVEEDORES_VIA[String(x).toLowerCase()] || /^proveedor autom|^automatic provider/i.test(String(x));

  // ── Lectura de una opcion ────────────────────────────────────────────────
  function describir(opt) {
    const r = describirBase(opt);
    // 1.33.4: con fal SIN SALDO, un modelo que solo existe en fal lo avisa ANTES de pulsar (no después de fallar).
    if (window.FAL_SIN_SALDO && window.modeloEsSoloFal && window.modeloEsSoloFal(opt.value) && window.I18N) {
      r.etiquetas = [I18N.t("app.etiquetas.fal_sin_saldo"), ...r.etiquetas];
      r.rica = true;
    }
    return r;
  }
  function describirBase(opt) {
    const d = opt.dataset;
    const texto = (opt.textContent || "").replace(/\s+/g, " ").trim();
    const r = { nombre: texto, desc: "", precio: "", real: false, etiquetas: [], rica: false };
    if (d.nombre !== undefined) {
      r.nombre = d.nombre;
      r.desc = d.desc || "";
      r.precio = d.precio || "";
      r.real = d.precioReal === "1";
      r.etiquetas = (d.etiquetas || "").split("|").map((t) => t.trim()).filter(Boolean).filter((t) => !esProveedor(t));
      r.rica = true;
      return r;
    }
    let t = texto;
    const precio = t.match(/\s*\((~?\$[\d.]+[^()]*)\)\s*$/);
    if (precio) {
      r.precio = precio[1];
      r.real = true;
      t = t.slice(0, precio.index).trim();
    }
    if (!/^(—|\.\.\.)/.test(t)) {
      const i = t.indexOf(" — ");
      if (i > 0) {
        r.desc = t.slice(i + 3).trim();
        t = t.slice(0, i).trim();
      }
    }
    const par = t.match(/^(.*?)\s*\(([^()]*)\)$/);
    if (par && par[1] && !/^\d+$/.test(par[2].trim())) {
      t = par[1].trim();
      const [tags, resto] = par[2].split(" -- ");
      r.etiquetas = tags.split(",").map((x) => x.trim()).filter(Boolean).filter((t) => !esProveedor(t));
      if (resto) r.desc = r.desc ? `${r.desc}. ${resto.trim()}` : resto.trim();
    }
    r.nombre = t;
    r.rica = !!(r.desc || r.precio || r.etiquetas.length);
    return r;
  }

  // ── Filtro de contenido de cada modelo (Tanda 5) ─────────────────────────
  // /api/modelos/permisividad: {id: {nivel, etiqueta, nota, rechazos, intentos}}. Se aplica a CUALQUIER opción cuyo value sea un
  // modelo conocido: etiqueta «Permisivo / Normal / Estricto» + nota breve + historial real de rechazos de esta instalación.
  let permisividad = (window.PERMISIVIDAD && window.PERMISIVIDAD.modelos) || {};
  let permisividadT = 0;
  function recargarPermisividad(forzar) {
    if (!forzar && Date.now() - permisividadT < 60000) return;
    permisividadT = Date.now();
    fetch("/api/modelos/permisividad").then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d || !d.modelos) return;
      permisividad = d.modelos;
      window.PERMISIVIDAD = d;
      document.querySelectorAll("select").forEach((s) => { if (registro.has(s)) sincronizar(s); });
    }).catch(() => {});
  }
  window.recargarPermisividad = recargarPermisividad;
  // Regla de producto (1.33.2): con personajes de referencia realistas en modo Pro se recomienda la vía Higgsfield (menos restricciones con
  // caras que ByteDance directo); sin key, con el enlace para conseguirla y la alternativa por fal. /api/recomendacion-via la calcula.
  let recomVia = null;
  function cargarRecomendacionVia() {
    if (recomVia !== null) return;
    recomVia = "";
    fetch("/api/recomendacion-via?tipo=video").then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d || !d.aplica) return;
      recomVia = d.mensaje || "";
      document.querySelectorAll("select").forEach((s) => { if (registro.has(s)) sincronizar(s); });
    }).catch(() => {});
  }
  function filtroDe(opt) {
    cargarRecomendacionVia();
    const f = opt && permisividad[opt.value];
    if (!f) return null;
    const n = f.intentos ? ` · ${I18N.t("selector.rechazos", { r: f.rechazos, i: f.intentos })}` : "";
    const recomendacion = f.nivel === "estricto" && recomVia ? `
${recomVia}` : "";
    return { nivel: f.nivel, texto: f.etiqueta, ayuda: `${f.etiqueta}: ${f.nota}${n}${recomendacion}`, historial: f.intentos ? `${f.rechazos}/${f.intentos}` : "" };
  }
  function chipFiltro(f) {
    const c = el("span", `sel-filtro sel-filtro-${f.nivel}`, f.texto);
    c.title = f.ayuda;
    return c;
  }

  // ── Boton cerrado ────────────────────────────────────────────────────────
  function sincronizar(sel) {
    const reg = registro.get(sel);
    if (!reg) return;
    const opt = sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
    const info = opt ? describir(opt) : null;
    reg.valor.textContent = info && info.nombre ? info.nombre + viaProveedor(info) : "—";
    reg.valor.classList.toggle("sel-valor-mono", !!(info && info.rica));
    reg.btn.querySelector(".sel-filtro")?.remove();
    const filtro = filtroDe(opt);
    if (filtro) reg.valor.after(chipFiltro(filtro));
    reg.btn.title = sel.title || (opt ? (opt.textContent || "").trim() : "");
    reg.btn.disabled = sel.disabled;
    reg.wrap.classList.toggle("sel-oculto", sel.classList.contains("hidden") || sel.hidden);
  }

  function mejorar(sel) {
    if (registro.has(sel) || sel.multiple || sel.dataset.sinSelector !== undefined) return;
    if (sel.closest(".sel-panel")) return;
    const wrap = el("div", "sel");
    const btn = el("button", "sel-btn");
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    const valor = el("span", "sel-valor");
    btn.append(valor, el("span", "sel-flecha"));
    wrap.append(btn);
    sel.classList.add("sel-nativo");
    sel.tabIndex = -1;
    sel.setAttribute("aria-hidden", "true");
    sel.insertAdjacentElement("afterend", wrap);
    registro.set(sel, { wrap, btn, valor });

    btn.addEventListener("click", () => (abierto && abierto.sel === sel ? cerrar() : abrir(sel)));
    btn.addEventListener("keydown", (e) => {
      if (abierto) return; // con el panel abierto manda el manejador global
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        abrir(sel);
      }
    });
    new MutationObserver(() => sincronizar(sel)).observe(sel, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "class", "hidden", "title", "selected", "label", "data-nombre"],
    });
    sincronizar(sel);
  }

  // El valor cambia por codigo (select.value = ..., selectedIndex = ...) sin
  // avisar: se engancha para que el boton cerrado nunca quede desactualizado.
  Object.defineProperty(HTMLSelectElement.prototype, "value", {
    configurable: true,
    get() { return descValor.get.call(this); },
    set(v) { descValor.set.call(this, v); sincronizar(this); },
  });
  Object.defineProperty(HTMLSelectElement.prototype, "selectedIndex", {
    configurable: true,
    get() { return descIndice.get.call(this); },
    set(v) { descIndice.set.call(this, v); sincronizar(this); },
  });
  // option.selected = true tampoco pasa por los setters: quien lo use dispara
  // "change", y con eso basta para resincronizar el boton.
  document.addEventListener("change", (e) => {
    if (e.target instanceof HTMLSelectElement) sincronizar(e.target);
  }, true);

  // ── Panel abierto ────────────────────────────────────────────────────────
  const llano = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  // Filtra las filas por lo escrito (sin tildes ni mayúsculas; todas las palabras) y esconde los encabezados que se queden sin ninguna.
  function filtrar(estado, consulta) {
    const palabras = llano(consulta).split(/\s+/).filter(Boolean);
    estado.filas.forEach((f) => {
      f.oculta = palabras.length ? !palabras.every((p) => f.texto.includes(p)) : f.opt.dataset.soloBusqueda !== undefined;
      f.el.classList.toggle("hidden", f.oculta);
    });
    estado.panel.querySelectorAll(".sel-grupo").forEach((g) => {
      let n = g.nextElementSibling;
      while (n && !n.classList.contains("sel-grupo") && (!n.classList.contains("sel-op") || n.classList.contains("hidden"))) n = n.nextElementSibling;
      g.classList.toggle("hidden", !n || n.classList.contains("sel-grupo"));
    });
    estado.panel.querySelector(".sel-vacio")?.classList.toggle("hidden", estado.filas.some((f) => !f.oculta));
  }

  function construirPanel(sel) {
    const panel = el("div", "sel-panel");
    panel.setAttribute("role", "listbox");
    panel.tabIndex = -1;
    const filas = [];
    const fila = (opt) => {
      const info = describir(opt);
      const f = el("div", "sel-op" + (info.rica ? " sel-op-rica" : ""));
      f.setAttribute("role", "option");
      f.dataset.i = String(filas.length);
      const seleccionada = opt.index === sel.selectedIndex;
      f.setAttribute("aria-selected", seleccionada ? "true" : "false");
      if (seleccionada) f.classList.add("sel-op-sel");
      if (opt.disabled) f.classList.add("sel-op-off");
      f.append(el("span", "sel-marca", seleccionada ? "✓" : ""));
      const txt = el("span", "sel-txt");
      txt.append(el("span", "sel-nombre", (info.nombre || "—") + viaProveedor(info)));
      if (info.desc) txt.append(el("span", "sel-desc", info.desc));
      const filtro = filtroDe(opt);
      if (filtro) {
        const fila_f = el("span", "sel-filtro-fila");
        fila_f.append(chipFiltro(filtro), el("span", "sel-filtro-nota", filtro.ayuda.slice(filtro.texto.length + 2)));
        txt.append(fila_f);
      }
      if (info.etiquetas.length) {
        const tags = el("span", "sel-tags");
        info.etiquetas.forEach((t) => tags.append(el("span", "sel-tag", t)));
        txt.append(tags);
      }
      f.append(txt);
      if (info.precio) f.append(el("span", "sel-precio" + (info.real ? " sel-precio-real" : ""), info.precio));
      const grupo = opt.parentElement?.tagName === "OPTGROUP" ? opt.parentElement.label : "";
      filas.push({ el: f, opt, off: opt.disabled, oculta: false, texto: llano(`${info.nombre} ${info.desc} ${info.etiquetas.join(" ")} ${grupo}`) });
      panel.append(f);
    };
    for (const hijo of sel.children) {
      if (hijo.tagName === "OPTGROUP") {
        panel.append(el("div", "sel-grupo", hijo.label));
        for (const o of hijo.children) if (o.tagName === "OPTION" && !o.hidden) fila(o);
      } else if (hijo.tagName === "OPTION" && !hijo.hidden) {
        fila(hijo);
      }
    }
    return { panel, filas };
  }

  function posicionar(btn, panel) {
    if (movil.matches) return; // hoja inferior: la coloca el CSS
    const r = btn.getBoundingClientRect();
    const margen = 8;
    const ancho = Math.min(Math.max(r.width, panel.classList.contains("sel-panel-rico") ? 360 : 200), window.innerWidth - margen * 2);
    let izq = Math.min(Math.max(r.left, margen), window.innerWidth - ancho - margen);
    panel.style.width = `${ancho}px`;
    panel.style.left = `${izq}px`;
    const abajo = window.innerHeight - r.bottom - margen;
    const arriba = r.top - margen;
    const natural = Math.min(panel.scrollHeight, 440);
    if (abajo < Math.min(natural, 220) && arriba > abajo) {
      panel.style.bottom = `${window.innerHeight - r.top + 4}px`;
      panel.style.maxHeight = `${Math.min(arriba - 4, 440)}px`;
    } else {
      panel.style.top = `${r.bottom + 4}px`;
      panel.style.maxHeight = `${Math.min(abajo - 4, 440)}px`;
    }
  }

  function marcarActivo(i, desplazar = true) {
    if (!abierto) return;
    abierto.filas.forEach((f, k) => f.el.classList.toggle("sel-op-activa", k === i));
    abierto.activo = i;
    if (desplazar && abierto.filas[i]) abierto.filas[i].el.scrollIntoView({ block: "nearest" });
  }

  function abrir(sel) {
    recargarPermisividad(false);
    cerrar();
    const reg = registro.get(sel);
    if (!reg || sel.disabled) return;
    const { panel, filas } = construirPanel(sel);
    if (!filas.length) return;
    let caja = null;
    if (sel.dataset.buscador !== undefined) {
      caja = el("input", "sel-buscar");
      caja.type = "search";
      caja.placeholder = sel.dataset.buscador;
      caja.autocomplete = "off";
      caja.setAttribute("aria-label", sel.dataset.buscador);
      panel.prepend(caja);
      panel.append(el("div", "sel-vacio hidden", sel.dataset.vacio || "—"));
      filtrar({ panel, filas }, "");
    }
    if (filas.some((f) => f.el.classList.contains("sel-op-rica"))) panel.classList.add("sel-panel-rico");
    let velo = null;
    if (movil.matches) {
      velo = el("div", "sel-velo");
      panel.classList.add("sel-panel-movil");
      document.body.append(velo);
    }
    document.body.append(panel);
    if (caja) panel.classList.add("sel-panel-rico");
    posicionar(reg.btn, panel);
    reg.btn.setAttribute("aria-expanded", "true");
    reg.wrap.classList.add("sel-abierto");
    abierto = { sel, reg, panel, velo, filas, activo: -1, buscar: "", buscarT: 0, ancla: reg.btn.getBoundingClientRect().top };
    const inicial = filas.findIndex((f) => f.opt.index === sel.selectedIndex);
    marcarActivo(inicial >= 0 ? inicial : filas.findIndex((f) => !f.off));

    panel.addEventListener("mousedown", (e) => { if (e.target !== caja) e.preventDefault(); }); // el foco no sale del boton (ni del buscador)
    if (caja) {
      caja.addEventListener("input", (e) => {
        e.stopPropagation();
        filtrar(abierto, caja.value);
        marcarActivo(abierto.filas.findIndex((f) => !f.off && !f.oculta));
        panel.scrollTop = 0;
      });
      caja.addEventListener("change", (e) => e.stopPropagation());
      if (!movil.matches) caja.focus({ preventScroll: true });
    }
    panel.addEventListener("click", (e) => {
      const f = e.target.closest(".sel-op");
      if (f) elegir(Number(f.dataset.i));
    });
    panel.addEventListener("mousemove", (e) => {
      const f = e.target.closest(".sel-op");
      if (f && !filas[Number(f.dataset.i)].off) marcarActivo(Number(f.dataset.i), false);
    });
  }

  function cerrar(devolverFoco = false) {
    if (!abierto) return;
    const { reg, panel, velo } = abierto;
    panel.remove();
    if (velo) velo.remove();
    reg.btn.setAttribute("aria-expanded", "false");
    reg.wrap.classList.remove("sel-abierto");
    if (devolverFoco) reg.btn.focus();
    abierto = null;
  }

  function elegir(i) {
    if (!abierto) return;
    const { sel, filas } = abierto;
    const f = filas[i];
    if (!f || f.off) return;
    const cambio = descIndice.get.call(sel) !== f.opt.index;
    descIndice.set.call(sel, f.opt.index);
    sincronizar(sel);
    cerrar(true);
    if (cambio) {
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function mover(delta) {
    if (!abierto) return;
    const n = abierto.filas.length;
    let i = abierto.activo;
    for (let k = 0; k < n; k++) {
      i = (i + delta + n) % n;
      if (!abierto.filas[i].off && !abierto.filas[i].oculta) return marcarActivo(i);
    }
  }

  // ── Teclado, clic fuera, scroll ─────────────────────────────────────────
  document.addEventListener("keydown", (e) => {
    if (!abierto) return;
    const parar = () => { e.preventDefault(); e.stopPropagation(); };
    // En el buscador se escribe con normalidad (espacios incluidos); flechas, Intro, Esc y Tab siguen mandando en la lista.
    if (e.target.classList?.contains("sel-buscar") && !["ArrowDown", "ArrowUp", "Enter", "Escape", "Tab"].includes(e.key)) return;
    switch (e.key) {
      case "ArrowDown": parar(); mover(1); break;
      case "ArrowUp": parar(); mover(-1); break;
      case "Home": parar(); marcarActivo(abierto.filas.findIndex((f) => !f.off)); break;
      case "End": parar(); { let k = abierto.filas.length - 1; while (k > 0 && abierto.filas[k].off) k--; marcarActivo(k); } break;
      case "Enter":
      case " ": parar(); if (!abierto.filas[abierto.activo]?.oculta) elegir(abierto.activo); break;
      case "Escape": parar(); cerrar(true); break;
      case "Tab": cerrar(); break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const ahora = Date.now();
          abierto.buscar = ahora - abierto.buscarT > 700 ? e.key.toLowerCase() : abierto.buscar + e.key.toLowerCase();
          abierto.buscarT = ahora;
          const i = abierto.filas.findIndex((f) => !f.off && (f.el.querySelector(".sel-nombre").textContent || "").toLowerCase().startsWith(abierto.buscar));
          if (i >= 0) marcarActivo(i);
        }
    }
  }, true);

  document.addEventListener("pointerdown", (e) => {
    if (!abierto) return;
    if (abierto.panel.contains(e.target) || abierto.reg.btn.contains(e.target)) return;
    cerrar();
  }, true);
  window.addEventListener("scroll", (e) => {
    if (!abierto || abierto.panel.contains(e.target) || movil.matches) return;
    // 1.33.9: solo si el botón se ha movido (dentro de una ventana modal llegan avisos de desplazamientos ya hechos antes de abrir)
    if (Math.abs(abierto.reg.btn.getBoundingClientRect().top - abierto.ancla) > 2) cerrar();
  }, true);
  // Al cambiar el tamano de la ventana el panel se recoloca (en movil es una
  // hoja inferior y no depende del tamano: el teclado virtual tambien dispara resize).
  window.addEventListener("resize", () => {
    if (!abierto || movil.matches) return;
    const { panel, reg } = abierto;
    const desplazado = panel.scrollTop;
    ["top", "bottom", "maxHeight", "width", "left"].forEach((k) => { panel.style[k] = ""; });
    posicionar(reg.btn, panel);
    panel.scrollTop = desplazado;
  });

  // ── Arranque: los <select> existentes y los que se creen despues ────────
  function barrer(raiz) {
    if (raiz.nodeType !== 1) return;
    if (raiz.tagName === "SELECT") mejorar(raiz);
    raiz.querySelectorAll && raiz.querySelectorAll("select").forEach(mejorar);
  }
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(barrer))).observe(document.documentElement, { childList: true, subtree: true });
  barrer(document.documentElement);
  recargarPermisividad(true);
})();
