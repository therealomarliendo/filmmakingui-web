/*
 * Demo web de FilmmakingUI: la API del editor de vídeo integrado (iframe del mismo origen).
 *
 * Se carga ANTES que el editor (tools/demo_web.py lo inyecta en static/editor/index.html). Los datos de ejemplo
 * los toma de la página que lo contiene (window.parent.DEMO_DATOS), grabados de la propia app. Nada se sube,
 * se guarda ni se exporta: en la demo el editor solo se puede probar.
 */
(function () {
  "use strict";
  const P = window.parent !== window ? window.parent : null;
  if (!P || !P.DEMO) return;
  const original = window.fetch.bind(window);
  const RAIZ = "../../"; // static/editor/index.html -> raíz de la demo
  const datos = () => P.DEMO_DATOS || {};

  const absoluta = (v) => {
    if (typeof v === "string") return v.startsWith("/media/") ? new URL(`${RAIZ}media/${v.slice(7)}`, location.href).href : v;
    if (Array.isArray(v)) return v.map(absoluta);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, absoluta(x)]));
    return v;
  };
  const json = (cuerpo, estado = 200) => new Response(JSON.stringify(absoluta(cuerpo)), {
    status: estado, headers: { "Content-Type": "application/json" },
  });
  const buscar = (prefijo) => {
    const k = Object.keys(datos()).find((x) => x.startsWith(prefijo));
    return k ? datos()[k] : undefined;
  };

  window.fetch = async function (entrada, init = {}) {
    const url = new URL(typeof entrada === "string" ? entrada : entrada.url, location.href);
    const metodo = String(init.method || (typeof entrada !== "string" && entrada.method) || "GET").toUpperCase();
    if (url.pathname.startsWith("/media/")) {
      return original(new URL(`${RAIZ}media/${url.pathname.slice(7)}`, location.href).href, init);
    }
    if (!url.pathname.startsWith("/api/editor/")) return original(entrada, init);
    const ruta = url.pathname;
    if (metodo === "GET") {
      if (ruta === "/api/editor/galeria") return json(datos()["/api/editor/galeria"] || { grupos: [] });
      const m = ruta.match(/^\/api\/editor\/proyectos\/([\w-]+)$/);
      if (m) {
        const d = buscar(`/api/editor/proyectos/${m[1]}?`);
        return d ? json({ ...d, pendientes: [], plan_nuevo: false }) : json({ detail: "demo" }, 404);
      }
      return json({ detail: "demo" }, 404);
    }
    if (metodo === "PUT") return json({ guardado: true });
    // Subir medios o exportar: en la demo no se hace.
    return json({ detail: (P.DEMO.textos || {}).no_se_exporta || "demo", demo: true }, 403);
  };
})();
