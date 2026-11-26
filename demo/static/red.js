/*
 * Red de la interfaz (1.28.20). Una sola capa para TODAS las llamadas fetch de la app:
 *
 * - Response.prototype.json: si el servidor responde algo que no es JSON (p. ej. un 500 «Internal Server Error» en
 *   texto plano), nunca se muestra el error de lectura («Unexpected token 'I'…»), sino un mensaje claro: qué falló
 *   (el servidor de la app, con su código HTTP) y qué hacer. El error lleva .status y .sinJson.
 * - window.fetch: si no hay conexión con el servidor de la app, un mensaje claro en lugar de «Failed to fetch». Sigue
 *   siendo un TypeError (los sondeos de jobs lo tratan como fallo de red reintentable) y lleva .sinConexion.
 *
 * Se carga justo después de i18n.js y antes del resto de scripts.
 */
(function () {
  "use strict";
  if (window.__filmmakingRed) return;
  window.__filmmakingRed = true;

  function texto(clave, vars) {
    // red.js se carga justo después de i18n.js: I18N siempre está (los textos están en locales/*.json, app.red).
    const t = window.I18N && typeof window.I18N.t === "function" ? window.I18N.t(clave, vars) : clave;
    return String(t).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));
  }

  // Texto de error para el usuario a partir del cuerpo de una respuesta de error ({detail, codigo, vars}): nunca JSON
  // en crudo. Si no hay nada legible, el mensaje genérico con el código HTTP.
  window.mensajeDeError = function (datos, status) {
    const generico = texto("app.red.respuesta_no_valida", { status: status ?? "?" });
    const d = datos && datos.detail;
    if (d && typeof d === "object" && !Array.isArray(d) && typeof d.mensaje === "string") return d.mensaje;
    const m = window.I18N && typeof window.I18N.mensaje === "function" ? window.I18N.mensaje(datos, "") : (typeof d === "string" ? d : "");
    return m || generico;
  };

  const leerTexto = Response.prototype.text;
  Response.prototype.json = async function () {
    const cuerpo = await leerTexto.call(this);
    try {
      return JSON.parse(cuerpo);
    } catch (e) {
      const err = new Error(texto("app.red.respuesta_no_valida", { status: this.status }));
      err.status = this.status;
      err.sinJson = true;
      throw err;
    }
  };

  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async function (...args) {
    try {
      return await fetchOriginal(...args);
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      const err = new TypeError(texto("app.red.sin_conexion"));
      err.sinConexion = true;
      err.causa = e;
      throw err;
    }
  };
})();
