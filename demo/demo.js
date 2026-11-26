/*
 * Demo web de FilmmakingUI (sin servidor, sin generación, sin login).
 *
 * Sustituye la API por datos de ejemplo empaquetados (datos_<idioma>.js, grabados
 * de la propia app con proveedores simulados). Todo lo que generaría o gastaría
 * muestra el aviso «En la demo no se genera…» con el botón de descarga de la
 * prueba gratuita. Lo único que se guarda en el navegador es el tour (tutoriales).
 */
(function () {
  "use strict";
  const D = window.DEMO || {};
  const TXT = D.textos || {};
  const BASE = D.base || "";
  const datos = () => window.DEMO_DATOS || {};
  const original = window.fetch.bind(window);

  const reescribir = (v) => {
    if (typeof v === "string") return v.startsWith("/media/") ? `${BASE}media/${v.slice(7)}` : v;
    if (Array.isArray(v)) return v.map(reescribir);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reescribir(x)]));
    return v;
  };
  const respuesta = (cuerpo, estado = 200) => new Response(JSON.stringify(reescribir(cuerpo)), {
    status: estado, headers: { "Content-Type": "application/json" },
  });
  const clave = (u) => {
    const p = [...u.searchParams.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    return u.pathname + (p.length ? "?" + p.map(([k, v]) => `${k}=${v}`).join("&") : "");
  };
  const clon = (x) => JSON.parse(JSON.stringify(x));
  // El plan que la página pasa al editor (iframe en otra carpeta) lleva URLs absolutas.
  const absolutas = (v) => {
    if (typeof v === "string") return v.startsWith("/media/") ? new URL(`${BASE}media/${v.slice(7)}`, location.href).href : v;
    if (Array.isArray(v)) return v.map(absolutas);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, absolutas(x)]));
    return v;
  };

  // ── Aviso «en la demo no se genera» ───────────────────────────────
  let aviso = null;
  function mostrarAviso(texto) {
    if (aviso) return;
    aviso = document.createElement("div");
    aviso.className = "demo-velo";
    aviso.innerHTML = `
      <div class="demo-caja" role="dialog" aria-modal="true" aria-labelledby="demo-titulo">
        <h2 id="demo-titulo">${TXT.titulo}</h2>
        <p>${texto || TXT.no_se_genera}</p>
        <div class="demo-acciones">
          <button type="button" class="demo-cerrar">${TXT.seguir}</button>
          <a class="demo-descarga" href="${D.descarga}">${TXT.descargar}</a>
        </div>
      </div>`;
    aviso.addEventListener("click", (e) => {
      if (e.target === aviso || e.target.closest(".demo-cerrar")) { aviso.remove(); aviso = null; }
    });
    document.body.appendChild(aviso);
    aviso.querySelector(".demo-descarga").focus();
  }

  // ── Estado en memoria (el montaje se puede tocar; no se guarda en ninguna parte) ──
  const memoria = { montajes: {}, trabajos: {}, consultas: {} };
  const montajeDe = (id) => {
    if (!memoria.montajes[id]) {
      const g = datos()[`/api/montajes/${id}?proyecto=${D.proyecto}`] || datos()[`/api/montajes/${id}`];
      if (g) memoria.montajes[id] = clon(g);
    }
    return memoria.montajes[id];
  };
  const lista = () => (datos()[`/api/montajes?proyecto=${D.proyecto}`] || []);
  // Montaje 2.0 (editor integrado): montajes v2 y su plan simple, en memoria.
  memoria.nuevosEditor = [];
  memoria.iaAplicada = {};
  const buscarPrefijo = (p) => { const k = Object.keys(datos()).find((x) => x.startsWith(p)); return k ? datos()[k] : undefined; };
  const listaEditor = () => [...(datos()[`/api/editor/montajes?proyecto=${D.proyecto}`] || []), ...memoria.nuevosEditor];

  function clipDeFuentes(url) {
    const f = datos()[`/api/montajes/fuentes?proyecto=${D.proyecto}`] || { escenas: [], sueltos: [], galeria: [] };
    for (const e of f.escenas) for (const p of e.planos) for (const t of p.tomas) {
      if (t.url === url) return { nombre: `${e.id} · ${p.id}`, dur: t.duracion || 3, escena: e.id, plano: p.id, toma: t.numero };
    }
    return { nombre: url.split("/").pop(), dur: 3 };
  }

  window.fetch = async function (entrada, init = {}) {
    const url = new URL(typeof entrada === "string" ? entrada : entrada.url, location.href);
    const metodo = String(init.method || (typeof entrada !== "string" && entrada.method) || "GET").toUpperCase();
    if (!url.pathname.startsWith("/api/") && url.pathname !== "/salud") return original(entrada, init);
    const ruta = url.pathname;
    let cuerpo = {};
    try { cuerpo = init.body && typeof init.body === "string" ? JSON.parse(init.body) : {}; } catch (e) { cuerpo = {}; }

    if (metodo === "GET") {
      // Un trabajo de IA grabado: primero «procesando», luego el resultado.
      const mj = ruta.match(/^\/api\/jobs\/(demo-[\w-]+)$/);
      if (mj) {
        const n = (memoria.consultas[mj[1]] = (memoria.consultas[mj[1]] || 0) + 1);
        const t = memoria.trabajos[mj[1]];
        if (!t) return respuesta({ detail: "demo" }, 404);
        return respuesta(n < 2 ? { job_id: mj[1], tipo: t.tipo, etiqueta: t.etiqueta, estado: "procesando", creado: "" }
          : { job_id: mj[1], tipo: t.tipo, etiqueta: t.etiqueta, estado: "ok", creado: "", resultado: t.resultado });
      }
      const m = ruta.match(/^\/api\/montajes\/([\w-]+)$/);
      if (m && m[1] !== "fuentes") {
        const doc = montajeDe(m[1]);
        if (doc) return respuesta(doc);
      }
      // La demo no tiene instalación anterior que importar (el dato grabado venía de la copia de trabajo).
      if (ruta.startsWith("/api/migracion")) return respuesta({ detail: "demo" }, 404);
      if (ruta === "/api/jobs") return respuesta([]);
      if (ruta === "/api/editor/montajes") return respuesta(listaEditor());
      let me = ruta.match(/^\/api\/editor\/proyectos\/([\w-]+)\/plan$/);
      if (me) {
        if (memoria.iaAplicada[me[1]] && D.ia && D.ia.plan) return respuesta(absolutas(D.ia.plan));
        const d = buscarPrefijo(`/api/editor/proyectos/${me[1]}?`);
        if (d && d.plan) return respuesta(absolutas(d.plan));
      }
      me = ruta.match(/^\/api\/editor\/proyectos\/([\w-]+)$/);
      if (me) {
        const d = buscarPrefijo(`/api/editor/proyectos/${me[1]}?`);
        if (d) return respuesta(d);
      }
      // Galería: la lista grabada se filtra aquí mismo (la demo no tiene servidor).
      if (ruta === "/api/galeria") {
        const base = datos()["/api/galeria?limite=60"];
        if (base) {
          const q = url.searchParams, txt = (q.get("q") || "").toLowerCase();
          const items = base.items.filter((i) => (!q.get("tipo") || i.tipo === q.get("tipo")) && (!q.get("seccion") || i.seccion === q.get("seccion"))
            && (!q.get("modelo") || i.modelo === q.get("modelo"))
            && (!q.get("proyecto") || (q.get("proyecto") === "__sin__" ? !i.proyecto : i.proyecto === q.get("proyecto")))
            && (q.get("errores") !== "true" || i.estado === "error") && (q.get("favoritos") !== "true" || i.favorito)
            && (!txt || [i.prompt, i.nombre, i.modelo, i.proyecto, i.seccion].join(" ").toLowerCase().includes(txt)));
          return respuesta({ ...base, items, siguiente: null, coincidencias: items.length });
        }
      }
      const mg = ruta.match(/^\/api\/galeria\/(a_[\w]+|j_[\w]+)$/);
      if (mg) {
        const it = (datos()["/api/galeria?limite=60"] || { items: [] }).items.find((i) => i.id === mg[1]);
        if (it) return respuesta({ ...it, zona: "Europe/Madrid", existe: true, request_id: null, job: null });
      }
      const g = datos()[clave(url)] ?? datos()[ruta];
      if (g !== undefined) return respuesta(g);
      return respuesta({ detail: "demo" }, 404);
    }

    // Galería: favorito, ocultar, proyecto y preferencias no persisten en la demo, pero no dan error.
    if (/^\/api\/galeria\/(preferencias|reindexar|[\w]+\/(marca|proyecto))$/.test(ruta)) return respuesta({ ok: true });

    // Idioma: cambia de versión de la demo.
    if (ruta === "/api/ajustes/idioma") {
      const otro = cuerpo.idioma === "en" ? "en" : "es";
      if (otro !== D.idioma) location.href = otro === "en" ? `${D.raiz}en/index.html${location.hash}` : `${D.raiz}index.html${location.hash}`;
      return respuesta({ idioma: otro });
    }

    // Montaje: el editor funciona en memoria (autoguardado, añadir clips, límite de IA).
    let mm = ruta.match(/^\/api\/montajes\/([\w-]+)$/);
    if (mm && metodo === "PUT") {
      const doc = montajeDe(mm[1]);
      if (doc) {
        for (const k of ["nombre", "ajustes", "clips", "audio", "textos"]) if (cuerpo[k] !== undefined) doc[k] = cuerpo[k];
        doc.duracion_total = (doc.clips || []).reduce((s, c) => s + Math.max(0, c.fin - c.inicio), 0);
        return respuesta(doc);
      }
    }
    if (ruta === "/api/montajes/clip-desde-url" && metodo === "POST") {
      const info = clipDeFuentes(cuerpo.url || "");
      return respuesta({
        id: "c" + Math.random().toString(16).slice(2, 10), nombre: info.nombre,
        origen: info.escena ? { tipo: "toma", proyecto: D.proyecto, escena: info.escena, plano: info.plano, toma: info.toma } : { tipo: "archivo" },
        ruta: "demo", duracion_origen: info.dur, ancho: 640, alto: 360, tiene_audio: false, inicio: 0, fin: info.dur,
        volumen: 1, silenciado: false, transicion: { tipo: "corte", duracion: 0.5 }, zoom: { tipo: "ninguno", intensidad: 0.2 },
        url: cuerpo.url, existe: true });
    }
    mm = ruta.match(/^\/api\/montajes\/([\w-]+)\/ia\/limite$/);
    if (mm && metodo === "PUT") {
      const doc = montajeDe(mm[1]);
      if (doc) { doc.ia.limite = Number(url.searchParams.get("limite")); return respuesta(doc); }
    }
    mm = ruta.match(/^\/api\/montajes\/([\w-]+)\/ia\/estimar$/);
    if (mm && metodo === "POST" && D.ia) return respuesta(D.ia.estimacion);
    if (ruta === "/api/editor/montajes" && metodo === "POST") {
      const n = { version: 2, id: "demo" + Math.random().toString(16).slice(2, 10), nombre: cuerpo.nombre || "Montaje", proyecto: D.proyecto,
        actualizado: "", clips: 0, duracion: 0, exportaciones: [], ajustes: {}, medios: {}, editor: null, migrado_de: null };
      memoria.nuevosEditor.push(n);
      return respuesta(n);
    }
    if (/^\/api\/editor\/proyectos\/[\w-]+$/.test(ruta) && metodo === "PUT") return respuesta({ guardado: true });
    if (ruta === "/api/editor/enviar" && metodo === "POST") return respuesta({ enviado: cuerpo.id });
    if (/^\/api\/editor\/montajes\/[\w-]+\/(duplicar|migrar)$/.test(ruta) || /^\/api\/editor\/montajes\/[\w-]+$/.test(ruta)) {
      mostrarAviso();
      return respuesta({ detail: TXT.no_se_genera, demo: true }, 403);
    }
    mm = ruta.match(/^\/api\/montajes\/([\w-]+)\/ia\/editar$/);
    if (mm && metodo === "POST" && D.ia) {
      memoria.iaAplicada[mm[1]] = true;
      const id = "demo-ia-" + Date.now();
      memoria.trabajos[id] = { tipo: "editor_ia", etiqueta: TXT.etiqueta_ia, resultado: D.ia.resultado };
      return respuesta({ job_id: id }, 202);
    }
    if (/^\/api\/montajes\/[\w-]+\/exportar$/.test(ruta)) {
      mostrarAviso(TXT.no_se_exporta);
      return respuesta({ detail: TXT.no_se_exporta, demo: true }, 403);
    }

    // Estimaciones de coste y validaciones: no generan ni gastan; en la demo no responden (sin aviso).
    if (/\/(estimar|costo-estimado|coste-estimado|validar|estado)$/.test(ruta) || /\/prompts?$/.test(ruta)) {
      return respuesta({ detail: "demo" }, 404);
    }
    // Cualquier otra escritura: en la demo no se genera ni se guarda nada.
    console.info("demo: bloqueado", metodo, ruta);
    mostrarAviso();
    return respuesta({ detail: TXT.no_se_genera, demo: true }, 403);
  };

  // El editor integrado (iframe) avisa cuando intenta exportar: en la demo no se exporta.
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (m && typeof m === "object" && (m.fui === "error_exportar" || m.fui === "exportando")) mostrarAviso(TXT.no_se_exporta);
  });

  // XMLHttpRequest y subidas de archivos (selectores) también quedan bloqueados.
  document.addEventListener("change", (e) => {
    if (e.target && e.target.type === "file") { e.target.value = ""; mostrarAviso(); }
  }, true);

  // Barra de demo y enlaces
  function barra() {
    if (document.getElementById("demo-barra")) return;
    const b = document.createElement("div");
    b.id = "demo-barra";
    // 1.28.23: barra fija arriba, siempre visible (volver a la web y probar gratis).
    b.innerHTML = `<a class="demo-volver" href="${D.web || D.compra}">${TXT.volver}</a><span class="demo-texto">${TXT.barra}</span>
      <a href="${D.descarga}" class="demo-probar">${TXT.probar}</a>`;
    document.body.prepend(b);
    document.documentElement.classList.add("demo-con-barra");
    const medir = () => document.documentElement.style.setProperty("--demo-barra-alto", `${b.offsetHeight}px`);
    medir();
    window.addEventListener("resize", medir);
    document.querySelectorAll('a[href="/logout"]').forEach((a) => { a.href = D.descarga; a.title = TXT.descargar; });
  }
  // Ajustes: las keys y la licencia no se tocan en la demo (campos y botones deshabilitados).
  function deshabilitarAjustes() {
    document.querySelectorAll("#ajustes-lista input, #ajustes-lista button, #ajustes-licencia button, #ajustes-tunel button, "
      + "#ajustes-carpetas input, #ajustes-carpetas button, #ajustes-importar input, #ajustes-importar button, #ajustes-mcp input")
      .forEach((e) => { if (!e.disabled) { e.disabled = true; e.title = TXT.no_se_genera; } });
  }
  new MutationObserver(deshabilitarAjustes).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", barra);
  else barra();
})();
