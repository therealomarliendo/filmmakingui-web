/*
 * Ajustes → Kit de marca (1.33.12): el logo (PNG y SVG), los colores y las fuentes de los títulos, con vista previa de cada nombre en su propia
 * fuente y un botón para añadir fuentes propias. Todo local.
 */
window.MarcaKit = (() => {
  "use strict";
  const esc = (s) => escapeHtml(String(s ?? ""));

  function cargarCss() {
    let enlace = document.getElementById("fui-fuentes-css");
    if (!enlace) {
      enlace = document.createElement("link");
      enlace.id = "fui-fuentes-css";
      enlace.rel = "stylesheet";
      document.head.appendChild(enlace);
    }
    enlace.href = `/api/fuentes/css?v=${Date.now()}`;
  }

  async function cargar() {
    const cont = document.getElementById("ajustes-marca");
    if (!cont) return;
    let kit, lista;
    try {
      [kit, lista] = await Promise.all([fetch("/api/marca").then((r) => r.json()), fetch("/api/fuentes").then((r) => r.json())]);
      if (!kit.logos || !lista.fuentes) return;
    } catch (e) { return; }
    cargarCss();
    cont.innerHTML = `<div class="panel-crear marca-kit"><strong>${I18N.t("marca.titulo")}</strong>
      <p class="nota-campo">${I18N.t("marca.nota")}</p>
      <div class="fila-botones"><button type="button" class="mini-btn" data-marca-abrir>${I18N.t("marca.abrir")}</button></div></div>`;
    cont.querySelector("[data-marca-abrir]").addEventListener("click", () => ventana(kit, lista.fuentes));
  }

  function ventana(kit, fuentes) {
    const modal = Modal.crear({ titulo: I18N.t("marca.titulo"), id: "marca-modal", html: `<div class="api-modal marca-modal"></div>` });
    const caja = modal.panel.querySelector(".marca-modal");
    const pintar = (todas) => {
      const familias = new Map();
      todas.filter((f) => f.origen !== "sistema").forEach((f) => familias.set(f.familia, [...(familias.get(f.familia) || []), f]));
      caja.innerHTML = `
        <h4>${I18N.t("marca.logo")}</h4>
        <div class="marca-logos">${kit.logos.map((l) => `<figure class="${l.ref === "marca:logo" ? "oscuro" : "claro"}"><img src="${l.png}" alt="FilmmakingUI">
          <figcaption><a class="mini-btn" href="${l.png}" download>PNG</a> <a class="mini-btn" href="${l.svg}" download>SVG</a></figcaption></figure>`).join("")}</div>
        <h4>${I18N.t("marca.colores")}</h4>
        <div class="marca-colores">${Object.entries(kit.colores).map(([n, c]) => `<button type="button" class="mini-btn" data-color="${c}"><i style="background:${c}"></i>${c}</button>`).join("")}</div>
        <h4>${I18N.t("marca.fuentes")}</h4>
        <p class="nota-campo">${I18N.t("marca.fuentes_nota")}</p>
        <ul class="marca-fuentes">${[...familias].map(([familia, pesos]) => `<li><span class="marca-nombre" style="font-family:'${esc(familia)}';font-weight:${pesos.find((p) => p.peso === 700) ? 700 : pesos[0].peso}">${esc(familia)}</span>
          <small>${pesos.map((p) => esc(p.estilo)).join(" · ")}</small>
          ${pesos.filter((p) => p.origen === "usuario").map((p) => `<button type="button" class="mini-btn btn-peligro" data-quitar="${p.id}">${I18N.t("marca.quitar")}</button>`).join("")}</li>`).join("")}</ul>
        <label class="mini-btn marca-subir">${I18N.t("marca.anadir")}<input type="file" accept=".ttf,.otf" hidden></label>
        <p class="estado-linea" role="status"></p>`;
      const estado = (t, error) => { const e = caja.querySelector(".estado-linea"); e.textContent = t || ""; e.classList.toggle("json-error", !!error); };
      const refrescar = async () => { cargarCss(); pintar((await fetch("/api/fuentes").then((r) => r.json())).fuentes); };
      caja.querySelector("input[type=file]").addEventListener("change", async (ev) => {
        const archivo = ev.target.files[0];
        if (!archivo) return;
        const datos = new FormData();
        datos.append("archivo", archivo);
        const r = await fetch("/api/fuentes", { method: "POST", body: datos });
        if (!r.ok) return estado((await r.json().catch(() => ({}))).detail || `${r.status}`, true);
        await refrescar();
      });
      caja.querySelectorAll("[data-quitar]").forEach((b) => b.addEventListener("click", async () => {
        await fetch(`/api/fuentes/${encodeURIComponent(b.dataset.quitar)}`, { method: "DELETE" });
        await refrescar();
      }));
      caja.querySelectorAll("[data-color]").forEach((b) => b.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(b.dataset.color); estado(I18N.t("marca.copiado", { color: b.dataset.color })); } catch (e) { /* sin portapapeles */ }
      }));
    };
    pintar(fuentes);
  }

  return { cargar };
})();
