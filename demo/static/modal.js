/*
 * La ventana MODAL de toda la app (1.33.10). Regla fija (CLAUDE.md): todo panel secundario, ajuste, editor u opción que se abra desde un botón o un
 * engranaje sale centrado sobre la pantalla, con el fondo desenfocado y una animación suave; se cierra con Esc, con la X y con clic fuera (salvo las
 * confirmaciones obligatorias, como la del token) y solo en el móvil ocupa toda la pantalla.
 *
 * El panel NO se mueve de sitio en el documento (así siguen funcionando sus botones y sus manejadores): se le pone la clase «modal-app».
 *   Modal.abrir(panel, {titulo, hueco, preparar, alCerrar, obligatorio})  → entrada con .cerrar()
 *   Modal.crear({titulo, html, obligatorio, estrecho, alCerrar})          → panel nuevo (se destruye al cerrar)
 * Además, solo con cargarlo: los paneles de PANELES que dejan de estar ocultos se abren como modal, los <details> sueltos también, y las ventanas
 * que ya eran modales («.modal-reparto-velo») se cierran igual (Esc, X y clic fuera).
 */
const Modal = (() => {
  "use strict";
  const PANELES = "#anadir-escena-panel, .nuevo-proyecto-panel, .estilo-editor, .escena-edit-panel, .anadir-plano-panel, .edit-panel:not(.ed-velo), " +
    ".animar-panel, .cobertura-panel, .plano-voz-opciones, .prompt-panel, .prompts-lote-panel, .resolucion-fila-panel";
  const DENTRO = ".modal-app, .modal-reparto, dialog, .sel-panel";
  const CANCELAR = "[data-cerrar], [data-c], [data-accion^='cerrar'], .modal-cerrar";
  const pila = [];
  let ultimoBoton = null;
  const t = (clave, defecto) => { const v = window.I18N ? I18N.t(clave) : clave; return v === clave ? defecto : v; };
  const quieto = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const entradaDe = (panel) => pila.find((e) => e.panel === panel) || null;

  function tituloDe(boton) {
    if (!boton || !boton.isConnected) return "";
    const texto = boton.getAttribute("aria-label") || boton.textContent || boton.title || "";
    return texto.replace(/\s+/g, " ").trim().replace(/^[+＋✎⚙▸▾·\s]+/, "").slice(0, 70);
  }

  function botonX() {
    const x = document.createElement("button");
    x.type = "button";
    x.className = "modal-x";
    x.setAttribute("aria-label", t("app.red.modal_cerrar", "Cerrar"));
    x.textContent = "✕";
    return x;
  }

  function abrir(panel, opciones = {}) {
    if (!panel || entradaDe(panel)) return entradaDe(panel);
    const { hueco = false, preparar, alCerrar, obligatorio = false } = opciones;
    let marcador = null;
    const abridor = document.activeElement !== document.body ? document.activeElement : ultimoBoton;
    if (hueco) {                                            // lo que el panel ocupaba cerrado se queda reservado: la página de abajo no se mueve
      const caja = (hueco === true ? panel : hueco).getBoundingClientRect();
      const estilo = getComputedStyle(hueco === true ? panel : hueco);
      marcador = document.createElement("div");
      marcador.className = "modal-hueco";
      marcador.style.cssText = `height:${caja.height}px;width:${caja.width}px;margin:${estilo.margin};flex:0 0 auto;grid-column:${estilo.gridColumn};grid-row:${estilo.gridRow}`;
      (hueco === true ? panel : hueco).before(marcador);
    }
    preparar?.();
    const velo = document.createElement("div");
    velo.className = "modal-app-velo";
    document.body.appendChild(velo);
    const barra = document.createElement("div");
    barra.className = "modal-app-barra";
    const h = document.createElement("strong");
    h.className = "modal-app-titulo";
    h.textContent = opciones.titulo || tituloDe(ultimoBoton);
    const x = botonX();
    barra.append(h, x);
    panel.prepend(barra);
    panel.classList.add("modal-app");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", h.textContent || "FilmmakingUI");
    panel.setAttribute("tabindex", "-1");
    document.documentElement.classList.add("modal-abierto");
    const entrada = { panel, velo, barra, marcador, alCerrar, abridor, obligatorio: false, saliendo: false };
    entrada.cerrar = (motivo) => cerrar(entrada, motivo);
    entrada.obligar = (si) => { entrada.obligatorio = !!si; x.hidden = !!si; };
    entrada.titular = (texto) => { h.textContent = texto; panel.setAttribute("aria-label", texto); };
    entrada.obligar(obligatorio);
    x.addEventListener("click", (ev) => { ev.stopPropagation(); cerrar(entrada, "x"); });
    velo.addEventListener("click", () => { if (!entrada.obligatorio) cerrar(entrada, "fuera"); });
    pila.push(entrada);
    panel.focus({ preventScroll: true });
    return entrada;
  }

  function limpiar(e, motivo) {
    const i = pila.indexOf(e);
    if (i < 0) return;
    pila.splice(i, 1);
    e.barra.remove();
    e.velo.remove();
    e.marcador?.remove();
    e.panel.classList.remove("modal-app", "modal-saliendo");
    ["role", "aria-modal", "aria-label", "tabindex"].forEach((a) => e.panel.removeAttribute(a));
    if (!pila.length) document.documentElement.classList.remove("modal-abierto");
    e.alCerrar?.(motivo);
    if (motivo !== "desconectado" && e.abridor?.isConnected) e.abridor.focus?.({ preventScroll: true });
  }

  function cerrar(e, motivo = "codigo") {
    if (!e || e.saliendo || !pila.includes(e)) return;
    e.saliendo = true;
    if (motivo === "desconectado" || motivo === "oculto" || quieto()) { limpiar(e, motivo); return; }
    e.panel.classList.add("modal-saliendo");
    e.velo.classList.add("modal-saliendo");
    setTimeout(() => limpiar(e, motivo), 150);
  }

  function crear({ titulo = "", html = "", obligatorio = false, estrecho = false, id = "", alCerrar } = {}) {
    const panel = document.createElement("div");
    panel.className = `modal-propio${estrecho ? " modal-estrecho" : ""}`;
    if (id) panel.id = id;
    panel.innerHTML = html;
    document.body.appendChild(panel);
    return abrir(panel, { titulo, obligatorio, alCerrar: (m) => { panel.remove(); alCerrar?.(m); } });
  }

  // ── Paneles que antes se desplegaban dentro de la página ──
  const oculto = (el) => el.classList.contains("hidden");
  const porRellenar = new WeakSet();                          // se les quitó «hidden» estando vacíos: se abren al llenarse
  function alAparecer(panel) {
    if (!panel.isConnected || oculto(panel) || entradaDe(panel) || panel.parentElement?.closest(DENTRO)) return;
    if (!panel.childElementCount) { porRellenar.add(panel); return; }
    porRellenar.delete(panel);
    abrir(panel, {
      alCerrar: (motivo) => {
        if (motivo === "oculto" || motivo === "desconectado") return;
        panel.querySelector("[data-accion^='cerrar']")?.click();
        panel.classList.add("hidden");
      },
    });
  }
  function vigilar() {
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "attributes") {
          const el = m.target;
          if (!el.matches?.(PANELES)) continue;
          if (oculto(el)) { const e = entradaDe(el); if (e) cerrar(e, "oculto"); } else if ((m.oldValue || "").split(/\s+/).includes("hidden")) alAparecer(el);
        } else {
          if (m.addedNodes.length && porRellenar.has(m.target) && !oculto(m.target)) alAparecer(m.target);
        }
      }
      for (const e of [...pila]) if (!e.panel.isConnected) cerrar(e, "desconectado");
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
  }

  // ── <details> sueltos ──
  function alResumen(ev) {
    const resumen = ev.target.closest?.("summary");
    const d = resumen?.parentElement;
    if (!d || d.tagName !== "DETAILS" || d.dataset.sinModal !== undefined || entradaDe(d) || d.closest(DENTRO)) return;
    ev.preventDefault();
    abrir(d, { titulo: tituloDe(resumen), hueco: true, preparar: () => { d.open = true; }, alCerrar: () => { d.open = false; } });
  }

  // ── Teclado, y las ventanas que ya eran modales ──
  function velosAntiguos() { return [...document.querySelectorAll(".modal-reparto-velo")].filter((v) => v.getClientRects().length && !v.classList.contains("hidden")); }
  function cerrarAntiguo(velo) {
    const boton = velo.querySelector(CANCELAR);
    if (!boton || boton.disabled || velo.dataset.saliendo) return false;
    velo.dataset.saliendo = "1";
    velo.classList.add("modal-saliendo");
    setTimeout(() => { delete velo.dataset.saliendo; velo.classList.remove("modal-saliendo"); boton.click(); }, quieto() ? 0 : 130);
    return true;
  }
  function alTeclear(ev) {
    if (document.querySelector(".sel-panel, dialog[open]")) return;                 // el desplegable o el diálogo de confirmación van primero
    const antiguo = velosAntiguos().pop();
    const e = pila[pila.length - 1];
    if (ev.key === "Escape") {
      if (antiguo) { if (cerrarAntiguo(antiguo)) { ev.preventDefault(); ev.stopImmediatePropagation(); } return; }
      if (!e) return;
      const arriba = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      if (arriba && arriba !== e.velo && !e.panel.contains(arriba)) return;        // hay un visor por encima: que cierre él
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (!e.obligatorio) cerrar(e, "esc");
    } else if (ev.key === "Tab" && e && !antiguo) {                                 // el foco no sale de la ventana
      const f = [...e.panel.querySelectorAll("a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex='-1'])")]
        .filter((x) => !x.disabled && x.getClientRects().length);
      if (!f.length) return;
      const [primero, ultimo] = [f[0], f[f.length - 1]];
      if (!e.panel.contains(document.activeElement)) { ev.preventDefault(); primero.focus(); }
      else if (ev.shiftKey && document.activeElement === primero) { ev.preventDefault(); ultimo.focus(); }
      else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primero.focus(); }
    }
  }
  function alPulsar(ev) {
    const b = ev.target.closest?.("button, summary, a");
    if (b) ultimoBoton = b;
    if (ev.target.classList?.contains("modal-reparto-velo") && cerrarAntiguo(ev.target)) { ev.preventDefault(); ev.stopImmediatePropagation(); }
  }
  function equiparAntiguos() {                                                     // las que no traían X, la tienen
    new MutationObserver((muts) => {
      for (const m of muts) for (const n of m.addedNodes) {
        if (n.nodeType !== 1 || !n.classList.contains("modal-reparto-velo")) continue;
        const caja = n.querySelector(".modal-reparto");
        if (!caja || caja.querySelector(".modal-x, .ed-cabecera") || !n.querySelector(CANCELAR)) continue;
        const x = botonX();
        x.classList.add("modal-x-antigua");
        x.addEventListener("click", () => cerrarAntiguo(n));
        caja.prepend(x);
      }
    }).observe(document.body, { childList: true });
  }

  function iniciar() {
    window.addEventListener("keydown", alTeclear, true);
    document.addEventListener("click", alPulsar, true);
    document.addEventListener("click", alResumen, true);
    vigilar();
    equiparAntiguos();
  }
  if (document.body) iniciar(); else document.addEventListener("DOMContentLoaded", iniciar);

  return { abrir, crear, entradaDe, abiertos: () => pila.length, cerrarTodo: () => [...pila].reverse().forEach((e) => cerrar(e, "codigo")) };
})();
window.Modal = Modal;
