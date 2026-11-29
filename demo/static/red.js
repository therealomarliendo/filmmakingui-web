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
  function sinConexion(e) {
    if (window.Motor) window.Motor.avisar();      // 1.33.8: comprueba /salud; solo si de verdad no responde, banner con «Reiniciar el motor»
    const err = new TypeError(texto("app.red.sin_conexion"));
    err.sinConexion = true;
    err.causa = e;
    return err;
  }

  // ── Acciones largas (1.33.8) ────────────────────────────────────────────────────────────────────────────────────────
  // Cada POST/PUT/PATCH/DELETE de /api/ lleva un id único. Si la conexión se corta o Cloudflare responde 502/504/52x (corta a los
  // 100 s), el trabajo PUEDE seguir en marcha: se repite la misma petición con el mismo id y el servidor nunca la ejecuta dos
  // veces (devuelve el resultado o «sigue en marcha»). Nunca se muestra «servidor caído» mientras el servidor responde a /salud.
  const ESTADOS_NUBE = new Set([502, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);
  const LIMITE_REPETIR_MS = 10 * 60 * 1000;
  const LIMITE_SONDEO_MS = 6 * 60 * 60 * 1000;
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  let avisosActivos = 0, avisoEl = null;
  function avisoSigue(on) {
    avisosActivos = Math.max(0, avisosActivos + (on ? 1 : -1));
    if (avisosActivos > 0 && !avisoEl && document.body) {
      avisoEl = document.createElement("div");
      avisoEl.id = "red-aviso";
      avisoEl.className = "red-aviso";
      avisoEl.setAttribute("role", "status");
      avisoEl.textContent = texto("app.red.trabajo_sigue");
      document.body.appendChild(avisoEl);
    } else if (avisosActivos === 0 && avisoEl) {
      avisoEl.remove();
      avisoEl = null;
    }
  }
  function nuevoId() {
    const a = new Uint8Array(16);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach((_, i) => { a[i] = Math.random() * 256; });
    return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  function esAccion(entrada, init) {
    if (typeof entrada !== "string" && !(entrada instanceof URL)) return false;
    const metodo = String((init && init.method) || "GET").toUpperCase();
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(metodo)) return false;
    let u;
    try { u = new URL(String(entrada), location.href); } catch (e) { return false; }
    return u.origin === location.origin && u.pathname.startsWith("/api/") && !u.pathname.startsWith("/api/solicitudes/");
  }

  async function esperarSolicitud(id, init) {
    const inicio = Date.now();
    let fallos = 0;
    avisoSigue(true);
    try {
      while (Date.now() - inicio < LIMITE_SONDEO_MS) {
        await dormir(Math.min(2000 + fallos * 1000, 8000));
        let r;
        try {
          r = await fetchOriginal(`/api/solicitudes/${id}`, { signal: init && init.signal, cache: "no-store" });
        } catch (e) {
          if (e && e.name === "AbortError") throw e;
          fallos++;
          if (fallos >= 3 && window.Motor) window.Motor.avisar();
          continue;
        }
        if (ESTADOS_NUBE.has(r.status) || (r.status >= 500 && !r.headers.get("X-Solicitud-Listo"))) { fallos++; continue; }
        fallos = 0;
        if (r.status === 202 && r.headers.get("X-Solicitud-Pendiente")) continue;
        return r;                               // la respuesta real de la acción (con su estado y su cuerpo)
      }
      throw sinConexion(null);
    } finally {
      avisoSigue(false);
    }
  }

  async function enviarAccion(entrada, init) {
    const id = nuevoId();
    const cabeceras = new Headers((init && init.headers) || {});
    cabeceras.set("X-Solicitud-Id", id);
    const opciones = { ...(init || {}), headers: cabeceras };
    const inicio = Date.now();
    let espera = 2000, avisado = false, ultimoError = null;
    try {
      for (;;) {
        let r = null;
        try {
          r = await fetchOriginal(entrada, opciones);
        } catch (e) {
          if (e && e.name === "AbortError") throw e;
          ultimoError = e;
        }
        if (r && !ESTADOS_NUBE.has(r.status)) {
          if (r.status === 202 && r.headers.get("X-Solicitud-Pendiente")) {
            if (avisado) { avisoSigue(false); avisado = false; }
            return await esperarSolicitud(id, init);
          }
          return r;
        }
        if (Date.now() - inicio > LIMITE_REPETIR_MS) {
          if (r) return r;
          throw sinConexion(ultimoError);
        }
        if (!avisado) { avisoSigue(true); avisado = true; }
        if (!r && window.Motor) window.Motor.avisar();
        await dormir(espera);
        espera = Math.min(espera * 1.5, 8000);   // se repite con el MISMO id: el servidor no relanza nada
      }
    } finally {
      if (avisado) avisoSigue(false);
    }
  }

  window.fetch = async function (...args) {
    if (esAccion(args[0], args[1])) return enviarAccion(args[0], args[1]);
    try {
      return await fetchOriginal(...args);
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      throw sinConexion(e);
    }
  };
})();
