/* 1.36.5: hoja de personaje y rasgos distintivos. La app PROPONE la hoja con su coste; solo se genera tras el «sí».
 *   Hoja.proponer("nombre" | [nombres])   → tras crear personajes (no hace nada si ya tienen hoja)
 *   botones [data-accion="hoja-ref"] y [data-accion="rasgos-personaje"] con data-nombre */
const Hoja = (() => {
  const tx = (k, v) => I18N.t(`hoja.${k}`, v);
  const url = (n, que) => `/api/personajes/${encodeURIComponent(n).replace("%40", "@")}/${que}`;

  async function estado(nombre) {
    const r = await fetch(url(nombre, "hoja-referencia"));
    return r.ok ? r.json() : null;
  }

  async function crear(nombres) {
    for (const n of nombres) {
      const r = await fetch(url(n, "hoja-referencia"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmado: true }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { avisar(d.detail || `HTTP ${r.status}`); return; }
      try { await esperarJob(d.job_id, tx("creando", { nombre: n })); } catch (err) { avisar(err.message); return; }
    }
    repintar();
  }

  // Si se está viendo la biblioteca de personajes, se vuelve a pintar.
  function repintar() {
    personajesCache = null;
    if (document.querySelector('[data-accion="hoja-ref"]')) mostrarElementos("personajes", document.querySelector("main h1, main h2")?.textContent || "", () => { personajesCache = null; });
  }

  async function proponer(nombres, { pedida = false } = {}) {
    const estados = (await Promise.all([].concat(nombres).map((n) => estado(n).catch(() => null))))
      .filter((e) => e && e.se_puede && (pedida || !e.tiene));
    if (!estados.length) return;
    const total = estados.reduce((s, e) => s + (e.coste || 0), 0);
    const m = Modal.crear({ titulo: tx("titulo"), estrecho: true, html: `<p>${tx("explica", { nombres: escapeHtml(estados.map((e) => e.nombre).join(", ")) })}</p>
      <p><strong>${tx("coste", { n: estados.length, coste: total.toFixed(2) })}</strong></p>
      <div class="fila-botones"><button type="button" class="mini-btn btn-primary" data-si>${tx("crear")}</button>
      <button type="button" class="mini-btn" data-no>${tx("ahora_no")}</button></div>` });
    const panel = document.querySelector(".modal-propio [data-si]").closest(".modal-propio");
    panel.querySelector("[data-no]").addEventListener("click", () => m.cerrar());
    panel.querySelector("[data-si]").addEventListener("click", (ev) => {
      ev.target.disabled = true;
      m.cerrar();
      crear(estados.map((e) => e.nombre));
    }, { once: true });
  }

  async function rasgos(nombre) {
    const e = await estado(nombre);
    if (!e) return;
    const m = Modal.crear({ titulo: tx("rasgos"), estrecho: true, html: `<div class="hoja-rasgos"><p class="ayuda-campo">${tx("rasgos_ayuda")}</p>
      <textarea rows="5" maxlength="600">${escapeHtml(e.rasgos)}</textarea>
      <div class="fila-botones"><button type="button" class="mini-btn btn-primary" data-guardar>${tx("guardar")}</button></div></div>` });
    const panel = document.querySelector(".hoja-rasgos");
    panel.querySelector("[data-guardar]").addEventListener("click", async () => {
      const r = await fetch(url(nombre, "rasgos"), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rasgos: panel.querySelector("textarea").value }) });
      if (!r.ok) return avisar((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      personajesCache = null;
      m.cerrar();
    });
  }

  document.addEventListener("click", (ev) => {
    const b = ev.target.closest?.('[data-accion="hoja-ref"], [data-accion="rasgos-personaje"]');
    if (!b) return;
    ev.preventDefault();
    if (b.dataset.accion === "hoja-ref") proponer(b.dataset.nombre, { pedida: true });
    else rasgos(b.dataset.nombre);
  });

  return { proponer };
})();
