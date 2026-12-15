/*
 * Botones que trabajan con IA (1.35.1). Regla única para TODA la app, sin tocar cada botón:
 *
 * - Al lanzar una petición de IA, el botón que la pidió se bloquea al instante y muestra spinner + «Creando…» + tiempo transcurrido. Sigue así
 *   hasta que la petición termina y, si devuelve un trabajo (`job_id`), hasta que el trabajo acaba.
 * - La petición es única: la misma petición (misma URL y mismo cuerpo) mientras está en vuelo no se envía dos veces; todos reciben su respuesta.
 *
 * No toca el texto ni el `disabled` del botón (los sigue gestionando cada pantalla): solo añade la clase `ia-ocupado` y el atributo `data-ia-ocupado`,
 * que pinta static/style.css, y corta los clics mientras tanto. Se carga justo después de red.js.
 */
(function () {
  "use strict";
  if (window.Ocupado) return;

  // Rutas POST que ponen a trabajar a una IA → qué se está creando. Los cálculos de coste y las vistas previas de texto no cuentan.
  const P = "^/api/proyectos/[^/]+";
  const REGLAS = [
    ["storyboard", ["^/api/guion_a_json$", `${P}/escenas$`, "^/api/explainer/[^/]+/(plan|guion/interpretar)$", "^/api/tutoriales-ia/[^/]+/guion$", `${P}/acciones/proponer$`, `${P}/coherencia/ia$`,
      "^/api/continuas/[^/]+/fotogramas/proponer$", "^/api/marketing/(anuncio|producto)-desde-enlace$"]],
    ["imagenes", [`${P}/regenerar$`, `${P}/escenas/[^/]+/planos/[^/]+/(regenerar|cobertura|integrar)$`, `${P}/escenas/[^/]+/planos$`, "^/api/storyboard/generar$",
      "^/api/(editar-imagen|generar)/(generar|imagen)$", "^/api/primer-video$", "^/api/(personajes|ubicaciones|props)(/foto|/desde-toma|/[^/]+/(regenerar|hoja|looks|fotos/anadir))?$",
      "^/api/marketing/product-shot$", "^/api/galeria/[^/]+/integrar$", "^/api/continuas/[^/]+/fotogramas/generar$", "^/api/explainer/[^/]+/visuales$"]],
    ["video", [`${P}/(animar|animar-todo|animar-audio)$`, `${P}/escenas/[^/]+/planos/[^/]+/(animar|animar-sync)$`, "^/api/animar-externa(/avanzado)?$", "^/api/video/animar$",
      "^/api/generar/(video|video-fotogramas|animar-voz)$", "^/api/editar-video/(motion-control|recast|swap|wan-replace|ia/generar-simple|ia)$", "^/api/motion-control/generar$",
      "^/api/higgsfield/(generar|generar-simple|pasar-a-1080p|pasar-a-1080p-simple)$", "^/api/lipsync/(generar|doblar)$", "^/api/marketing/(motion|ugc)$",
      "^/api/grabaciones/[^/]+/(avatar|camara-ia)$", "^/api/continuas/[^/]+/(continuar|segmentos|segmentos/[^/]+/(regenerar|refrescar))$"]],
    ["audio", [`${P}/voces$`, "^/api/voz/(generar|muestra)$", "^/api/voces/diseno/previews$", "^/api/clonacion/crear$", "^/api/grabaciones/[^/]+/subtitulos$"]],
    ["general", ["^/api/(explainer|tutoriales-ia)/[^/]+/(generar|montar)$", "^/api/montajes/[^/]+/ia/editar$", "^/api/asistente/conversaciones/[^/]+/(mensajes|plan/aprobar|extra)$"]],
  ].map(([que, rutas]) => [que, rutas.map((r) => new RegExp(r))]);

  const queEs = (ruta) => (REGLAS.find(([, rs]) => rs.some((r) => r.test(ruta))) || [null])[0];
  const texto = (que) => (window.I18N && typeof window.I18N.t === "function" ? window.I18N.t(`ocupado.${que}`) : "Creando…");
  const reloj = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  // ── El botón que pidió la acción ─────────────────────────────────────────────────────────────────────────────────────────
  const BOTONES = "button, [role=button], input[type=submit]";
  const gestos = [];                       // más reciente primero: { t, botones }
  document.addEventListener("click", (ev) => {
    const boton = ev.target.closest?.(BOTONES);
    if (!boton) return;
    if (boton.classList.contains("ia-ocupado")) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
    if (boton.closest(".dlg-velo")) return;                                  // confirmar un coste no cambia quién lo pidió
    // Un botón que pulsa a otro (el botón principal de Cine pulsa el de la pantalla) forma un solo gesto.
    if (!ev.isTrusted && gestos[0] && Date.now() - gestos[0].t < 100) gestos[0].botones.push(boton);
    else gestos.unshift({ t: Date.now(), botones: [boton] });
    gestos.length = Math.min(gestos.length, 6);
  }, true);

  function selectorDe(b) {
    if (b.id) return `#${CSS.escape(b.id)}`;
    const card = b.closest(".plano-card[data-escena][data-plano]");
    if (card && b.dataset.accion) return `.plano-card[data-escena="${CSS.escape(card.dataset.escena)}"][data-plano="${CSS.escape(card.dataset.plano)}"] [data-accion="${CSS.escape(b.dataset.accion)}"]`;
    return null;
  }

  function botonesDelGesto() {
    const g = gestos.find((x) => Date.now() - x.t < 10 * 60 * 1000 && x.botones.some((b) => b.isConnected));
    return g ? g.botones.filter((b) => b.isConnected).map((el) => ({ el, sel: selectorDe(el) })) : [];
  }

  // ── Estado «trabajando» ──────────────────────────────────────────────────────────────────────────────────────────────────
  const tareas = new Set();
  let tic = null;
  function pintar() {
    const marcados = new Map();
    for (const t of tareas) {
      const etiqueta = `${texto(t.que)} ${reloj(Date.now() - t.inicio)}`;
      for (const b of t.botones) {
        if (!b.el.isConnected && b.sel) b.el = document.querySelector(b.sel) || b.el;   // la pantalla se repintó: sigue bloqueado el botón nuevo
        if (b.el.isConnected) marcados.set(b.el, etiqueta);
      }
    }
    document.querySelectorAll(".ia-ocupado").forEach((el) => {
      if (marcados.has(el)) return;
      el.classList.remove("ia-ocupado");
      el.removeAttribute("data-ia-ocupado");
      el.removeAttribute("aria-busy");
    });
    marcados.forEach((etiqueta, el) => {
      el.classList.add("ia-ocupado");
      el.setAttribute("data-ia-ocupado", etiqueta);
      el.setAttribute("aria-busy", "true");
    });
    if (!tareas.size && tic) { clearInterval(tic); tic = null; }
  }
  function empezar(que) {
    const t = { que, inicio: Date.now(), botones: botonesDelGesto() };
    tareas.add(t);
    if (!tic) tic = setInterval(pintar, 500);
    pintar();
    return () => { if (tareas.delete(t)) pintar(); };
  }

  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  async function esperarTrabajo(id, pedir) {
    const limite = Date.now() + 6 * 60 * 60 * 1000;
    let fallos = 0;
    while (Date.now() < limite && fallos < 60) {
      await dormir(2000);
      try {
        const r = await pedir(`/api/jobs/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (r.status === 404) return;
        if (!r.ok) { fallos++; continue; }
        fallos = 0;
        if ((await r.json()).estado !== "procesando") return;
      } catch (e) { fallos++; }
    }
  }

  // ── Una sola petición ────────────────────────────────────────────────────────────────────────────────────────────────────
  function huella(cuerpo) {
    if (cuerpo == null) return "";
    if (typeof cuerpo === "string") return cuerpo;
    if (cuerpo instanceof FormData) {
      return JSON.stringify([...cuerpo.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `${v.name}·${v.size}·${v.lastModified}`]));
    }
    return null;                           // otro tipo de cuerpo: no se compara
  }

  const enVuelo = new Map();
  const fetchAnterior = window.fetch.bind(window);
  window.fetch = function (entrada, init) {
    const metodo = String((init && init.method) || "GET").toUpperCase();
    let url = null;
    if (metodo === "POST" && (typeof entrada === "string" || entrada instanceof URL)) {
      try { url = new URL(String(entrada), location.href); } catch (e) { url = null; }
    }
    const que = url && url.origin === location.origin ? queEs(decodeURIComponent(url.pathname)) : null;
    if (!que) return fetchAnterior(entrada, init);

    const h = huella(init && init.body);
    const clave = h === null ? null : `${url.pathname}${url.search}\n${h}`;
    if (clave && enVuelo.has(clave)) return enVuelo.get(clave).then((r) => r.clone());

    const terminar = empezar(que);
    const promesa = fetchAnterior(entrada, init);
    if (clave) enVuelo.set(clave, promesa);
    promesa.then(async (r) => {
      let job = null;
      if (r.ok) { try { job = (await r.clone().json())?.job_id || null; } catch (e) { job = null; } }
      if (clave) enVuelo.delete(clave);
      if (job) await esperarTrabajo(job, fetchAnterior);
      terminar();
    }).catch(() => { if (clave) enVuelo.delete(clave); terminar(); });
    return promesa.then((r) => r.clone());
  };

  window.Ocupado = { queEs, activas: () => tareas.size };
})();
