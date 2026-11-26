/*
 * Idiomas de la interfaz (1.4.0): español (base) e inglés.
 *
 * El servidor inyecta antes de este script window.FILMMAKING_I18N =
 *   { idioma: "es"|"en", dev: bool, es: {clave: texto}, en: {clave: texto} }
 * con las claves ya aplanadas ("continua.contRenderNueva.crear_secuencia").
 *
 *   t(clave, vars)  -> texto del idioma actual con {variables} sustituidas.
 *     Plurales: el valor puede ser {"one": "...", "other": "...", "_n": "n"}
 *     (se elige con Intl.PluralRules sobre vars[_n]).
 *     Si falta en inglés se usa el español (y en desarrollo se avisa).
 *   I18N.idioma / I18N.locale ("es-ES" | "en-US") para fechas y números.
 *   I18N.mensaje(datos) -> texto de un error del backend: por su código si
 *     lo trae ({codigo, vars}), si no su "detail" (ya traducido en el servidor).
 */
(function () {
  "use strict";
  const D = window.FILMMAKING_I18N || { idioma: "es", es: {}, en: {} };
  const idioma = D.idioma === "en" ? "en" : "es";
  const propio = D[idioma] || {};
  const base = D.es || {};
  const reglas = new Intl.PluralRules(idioma === "en" ? "en-US" : "es-ES");
  const avisadas = new Set();

  function buscar(clave) {
    let v = propio[clave];
    if (v === undefined) {
      v = base[clave];
      if (D.dev && idioma !== "es" && !avisadas.has(clave)) {
        avisadas.add(clave);
        console.warn(`[i18n] falta la clave «${clave}» en ${idioma}: se muestra en español`);
      }
    }
    return v;
  }

  function interpolar(texto, vars) {
    if (!vars) return texto;
    return texto.replace(/\{([A-Za-z_]\w*)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k)
      ? String(vars[k] ?? "") : m));
  }

  function t(clave, vars) {
    let v = buscar(clave);
    if (v === undefined) return clave;
    if (v && typeof v === "object") {
      const n = Number(vars?.[v._n || "n"]);
      v = v[reglas.select(Number.isFinite(n) ? n : 0)] ?? v.other ?? "";
    }
    return interpolar(String(v), vars);
  }

  function mensaje(datos, respaldo = "") {
    if (datos && datos.codigo && (propio[datos.codigo] !== undefined || base[datos.codigo] !== undefined)) {
      return t(datos.codigo, datos.vars || {});
    }
    const d = datos?.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d)) return d.map((x) => x?.msg || String(x)).join("; ");
    return respaldo;
  }

  window.t = t;
  window.I18N = { t, idioma, locale: idioma === "en" ? "en-US" : "es-ES", dev: !!D.dev, mensaje, tiene: (c) => buscar(c) !== undefined };
})();
