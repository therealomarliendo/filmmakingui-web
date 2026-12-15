// Panel «Efectos de sonido» de Montaje (ventana modal): buscar, filtrar por categoría, escuchar y añadir al montaje abierto.
(function () {
  const T = (k, v) => I18N.t(`sfx.${k}`, v);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let audio = null;

  function parar() {
    audio?.pause();
    audio = null;
    document.querySelectorAll("#sfx-lista [data-oir][aria-pressed='true']").forEach((b) => { b.setAttribute("aria-pressed", "false"); b.textContent = "▶"; });
  }

  async function abrir({ alAnadir }) {
    const modal = Modal.crear({ titulo: T("titulo"), id: "sfx-modal", html: `<div class="sfx">
        <div class="sfx-filtros">
          <input type="search" id="sfx-q" placeholder="${esc(T("buscar"))}" aria-label="${esc(T("buscar"))}">
          <select id="sfx-cat" aria-label="${esc(T("categoria"))}"><option value="">${esc(T("todas"))}</option></select>
        </div>
        <p class="nota-campo" id="sfx-estado" role="status" aria-live="polite"></p>
        <ul class="sfx-lista" id="sfx-lista"></ul>
        <p class="nota-campo">${esc(T("licencia"))}</p></div>` });
    const $ = (s) => modal.panel.querySelector(s);
    let turno = 0;
    async function pintar() {
      const n = ++turno;
      parar();
      const q = new URLSearchParams({ q: $("#sfx-q").value, categoria: $("#sfx-cat").value, idioma: I18N.idioma });
      let d;
      try { d = await (await fetch(`/api/sfx?${q}`)).json(); } catch (_e) { $("#sfx-estado").textContent = T("error"); return; }
      if (n !== turno || !document.contains(modal.panel)) return;
      if ($("#sfx-cat").options.length < 2) {
        for (const c of d.categorias) $("#sfx-cat").add(new Option(`${c.nombre} (${c.n})`, c.id));
      }
      $("#sfx-estado").textContent = d.sonidos.length ? T("cuantos", { n: d.sonidos.length }) : T("ninguno");
      $("#sfx-lista").innerHTML = d.sonidos.map((s) => `<li class="sfx-fila" draggable="false">
          <button type="button" class="mini-btn sfx-oir" data-oir="${esc(s.url)}" aria-pressed="false" aria-label="${esc(T("escuchar", { nombre: s.titulo }))}">▶</button>
          <span class="sfx-nombre"><strong>${esc(s.titulo)}</strong><small>${esc(s.categoria_nombre)} · ${s.duracion.toFixed(1)} s · ${esc(s.autor)}</small></span>
          <button type="button" class="mini-btn" data-anadir="${esc(s.url)}" data-nombre="${esc(s.titulo)}">${esc(T("anadir"))}</button></li>`).join("");
    }
    let espera = null;
    $("#sfx-q").addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(pintar, 220); });
    $("#sfx-cat").addEventListener("change", pintar);
    $("#sfx-lista").addEventListener("click", async (ev) => {
      const oir = ev.target.closest("[data-oir]");
      if (oir) {
        const sonaba = oir.getAttribute("aria-pressed") === "true";
        parar();
        if (sonaba) return;
        audio = new Audio(oir.dataset.oir);
        oir.setAttribute("aria-pressed", "true");
        oir.textContent = "■";
        audio.addEventListener("ended", parar);
        audio.play().catch(() => { parar(); $("#sfx-estado").textContent = T("error"); });
        return;
      }
      const mas = ev.target.closest("[data-anadir]");
      if (mas) {
        mas.disabled = true;
        alAnadir({ url: mas.dataset.anadir, nombre: mas.dataset.nombre });
        $("#sfx-estado").textContent = T("anadido", { nombre: mas.dataset.nombre });
        setTimeout(() => { mas.disabled = false; }, 800);
      }
    });
    const limpiar = new MutationObserver(() => { if (!document.contains(modal.panel)) { parar(); limpiar.disconnect(); } });
    limpiar.observe(document.body, { childList: true, subtree: true });
    await pintar();
    $("#sfx-q").focus({ preventScroll: true });
  }

  window.EfectosSonido = { abrir };
})();
