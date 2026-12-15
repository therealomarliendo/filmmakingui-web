/*
 * Dialogos propios (sustituyen a confirm() y alert() del navegador).
 *
 *   await confirmarAccion(mensaje, opciones?)  -> true (confirmar) | false (cancelar)
 *   avisar(mensaje, opciones?)                 -> Promise, se resuelve al cerrar
 *   avisoBreve(mensaje)                        -> aviso NO modal que se cierra solo
 *
 * Mismo contrato que los nativos: mismo texto, dos salidas (confirmar/cancelar)
 * y un solo boton para los avisos; solo cambia el aspecto. Sin `opciones`, todo
 * se deduce del propio texto del mensaje:
 *   - "¿Borrar ...?" / "¿Eliminar ...?"  -> accion destructiva: boton rojo
 *   - mensajes con "Coste estimado" / "Total estimado" -> gasto: boton ambar
 *   - resto -> boton crema
 * El texto hasta el primer "?" es el titulo; lo demas, el cuerpo (respeta los
 * saltos de linea). Escape, clic fuera o "Cancelar" cancelan. Con una accion
 * destructiva el foco empieza en "Cancelar".
 * Opciones: { titulo, cuerpo, confirmar, cancelar, tipo: "destructivo"|"gasto"|"neutro" }
 */
(function () {
  "use strict";

  let cola = Promise.resolve(); // un dialogo cada vez
  const ARMAR_GASTO_MS = 700;

  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  }

  const mayuscula = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

  // 1.4.0: los mensajes pueden llegar en español («¿Borrar…?») o en inglés
  // («Delete…?»): se reconocen las dos formas.
  function deducirConfirmacion(mensaje) {
    const msg = String(mensaje ?? "");
    const q = msg.match(/^(¿[^?]*\?)\s*([\s\S]*)$/) || msg.match(/^([^?¿\n]{1,200}\?)(?:\s+|$)([\s\S]*)$/);
    const verbo = (msg.match(/^¿\s*(?:seguro que quieres\s+)?([A-Za-zÁ-úñÑ]+)/i)
      || (q && !msg.startsWith("¿") ? msg.match(/^(?:are you sure you want to\s+)?([A-Za-z]+)/i) : null) || [])[1] || "";
    let tipo = "neutro";
    if (/^¿\s*(seguro que quieres\s+)?(borrar|eliminar)/i.test(msg)
        || /^(are you sure you want to\s+)?(delete|remove)\b/i.test(msg)) tipo = "destructivo";
    else if (/coste estimado|total estimado|estimated cost|estimated total/i.test(msg)) tipo = "gasto";
    return {
      titulo: q ? q[1] : I18N.t("dialogo.deducirConfirmacion.confirmar"),
      cuerpo: q ? q[2] : msg,
      confirmar: verbo ? mayuscula(verbo.toLowerCase()) : I18N.t("dialogo.deducirConfirmacion.aceptar"),
      tipo,
    };
  }

  function deducirAviso(mensaje) {
    const msg = String(mensaje ?? "");
    const m = msg.match(/^(Error[^:]*|Aviso|Warning)\s*:\s*([\s\S]*)$/);
    const esError = /^Error/i.test(msg);
    const esAviso = /^(Aviso|Warning)/i.test(msg);
    return {
      tipo: esError ? "error" : esAviso ? "aviso" : "info",
      titulo: m && !["Aviso", "Warning"].includes(m[1]) ? m[1] : "",
      cuerpo: m ? m[2] : msg,
    };
  }

  function abrir({ etiqueta, claseEtiqueta, titulo, cuerpo, botones, cancelable, focoInicial }) {
    return new Promise((resolve) => {
      const previo = document.activeElement;
      const velo = el("div", "dlg-velo");
      const caja = el("div", "dlg");
      caja.setAttribute("role", "alertdialog");
      caja.setAttribute("aria-modal", "true");
      const idTitulo = `dlg-t-${Date.now()}`;
      if (etiqueta) caja.append(el("div", `dlg-tag ${claseEtiqueta || ""}`, etiqueta));
      if (titulo) {
        const t = el("h2", "dlg-titulo", titulo);
        t.id = idTitulo;
        caja.setAttribute("aria-labelledby", idTitulo);
        caja.append(t);
      }
      if (cuerpo) caja.append(el("div", "dlg-cuerpo", cuerpo));
      const fila = el("div", "dlg-acciones");
      const nodos = botones.map((b) => {
        const btn = el("button", `dlg-btn ${b.clase || ""}`, b.texto);
        btn.type = "button";
        btn.addEventListener("click", (ev) => {
          // 1.35.1: gastar solo con un gesto real de la persona (nunca un .click() de un script).
          if (b.armarMs && !ev.isTrusted) return;
          cerrar(b.valor);
        });
        fila.append(btn);
        return btn;
      });
      caja.append(fila);
      velo.append(caja);
      document.body.append(velo);
      document.body.classList.add("dlg-abierto");

      function cerrar(valor) {
        document.removeEventListener("keydown", teclado, true);
        velo.remove();
        if (!document.querySelector(".dlg-velo")) document.body.classList.remove("dlg-abierto");
        if (previo && previo.focus) previo.focus();
        resolve(valor);
      }
      function teclado(e) {
        if (e.key === "Escape") {
          e.preventDefault(); e.stopPropagation();
          cerrar(cancelable ? false : botones[0].valor);
        } else if (e.key === "Tab") {
          e.preventDefault();
          const i = nodos.indexOf(document.activeElement);
          nodos[(i + (e.shiftKey ? -1 : 1) + nodos.length) % nodos.length].focus();
        }
      }
      document.addEventListener("keydown", teclado, true);
      velo.addEventListener("mousedown", (e) => {
        if (e.target === velo && cancelable) cerrar(false);
      });
      nodos[focoInicial].focus();
      // 1.35.1: el botón que gasta nace desactivado un instante: un doble clic o un Intro que venía de la pantalla anterior no lo acepta.
      botones.forEach((b, i) => {
        if (!b.armarMs) return;
        nodos[i].disabled = true;
        setTimeout(() => { nodos[i].disabled = false; }, b.armarMs);
      });
    });
  }

  window.confirmarAccion = function (mensaje, opciones = {}) {
    const d = { ...deducirConfirmacion(mensaje), ...opciones };
    const etiquetas = { destructivo: I18N.t("dialogo.etiquetas.eliminar"), gasto: I18N.t("dialogo.etiquetas.gasto"), neutro: I18N.t("dialogo.etiquetas.confirmar") };
    const clasesTag = { destructivo: "dlg-tag-peligro", gasto: "dlg-tag-gasto", neutro: "" };
    const claseOk = { destructivo: "dlg-btn-peligro", gasto: "dlg-btn-gasto", neutro: "dlg-btn-ok" };
    const trabajo = () => abrir({
      etiqueta: etiquetas[d.tipo],
      claseEtiqueta: clasesTag[d.tipo],
      titulo: d.titulo,
      cuerpo: d.cuerpo,
      cancelable: true,
      botones: [
        { texto: d.cancelar || I18N.t("dialogo.trabajo.cancelar"), valor: false, clase: "dlg-btn-cancelar" },
        { texto: d.confirmar, valor: true, clase: claseOk[d.tipo], armarMs: d.tipo === "gasto" ? ARMAR_GASTO_MS : 0 },
      ],
      // 1.35.1: al gastar o borrar, el foco empieza en «Cancelar».
      focoInicial: d.tipo === "destructivo" || d.tipo === "gasto" ? 0 : 1,
    });
    const resultado = cola.then(trabajo);
    cola = resultado.catch(() => {});
    return resultado;
  };

  // Elección entre varias salidas: botones = [{ texto, valor, clase }]; Esc/clic fuera = false (si es cancelable).
  window.elegirOpcion = function ({ titulo, cuerpo, botones, etiqueta = "", cancelable = true, focoInicial = 0 }) {
    const trabajo = () => abrir({ etiqueta, claseEtiqueta: "dlg-tag-aviso", titulo, cuerpo, cancelable, botones, focoInicial });
    const resultado = cola.then(trabajo);
    cola = resultado.catch(() => {});
    return resultado;
  };

  window.avisar = function (mensaje, opciones = {}) {
    // 1.33.8: «el motor no responde» no es un aviso con «Aceptar»: lo muestra el banner de static/motor.js, con «Reiniciar el motor».
    if (window.Motor && window.Motor.esCorte(mensaje)) { window.Motor.avisar(); return Promise.resolve(); }
    const d = { ...deducirAviso(mensaje), ...opciones };
    const etiquetas = { error: I18N.t("dialogo.etiquetas.error"), aviso: I18N.t("dialogo.etiquetas.aviso"), info: I18N.t("dialogo.etiquetas.aviso") };
    const clasesTag = { error: "dlg-tag-peligro", aviso: "dlg-tag-aviso", info: "dlg-tag-aviso" };
    const trabajo = () => abrir({
      etiqueta: etiquetas[d.tipo],
      claseEtiqueta: clasesTag[d.tipo],
      titulo: d.titulo,
      cuerpo: d.cuerpo,
      cancelable: false,
      botones: [{ texto: d.aceptar || I18N.t("dialogo.trabajo.aceptar"), valor: undefined, clase: "dlg-btn-ok" }],
      focoInicial: 0,
    });
    const resultado = cola.then(trabajo);
    cola = resultado.catch(() => {});
    return resultado;
  };

  // Confirmacion breve de algo que ya paso (p.ej. "Guardado en x_cine.json"):
  // no bloquea ni pide clic; desaparece sola a los pocos segundos.
  window.avisoBreve = function (mensaje) {
    const caja = el("div", "aviso-breve", mensaje);
    caja.setAttribute("role", "status");
    document.body.appendChild(caja);
    setTimeout(() => caja.classList.add("aviso-breve-saliendo"), 3200);
    setTimeout(() => caja.remove(), 3600);
  };
})();
