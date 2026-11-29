/*
 * Aviso de «el motor no responde» (1.33.8, ampliado en 1.33.9). Un solo banner para toda la app: lo abre red.js en cuanto un fetch no llega al
 * servidor local (o dialogo.js al recibir ese mensaje). Mientras el motor está caído sondea /salud cada 3 s («Reintentando… (n)»), ofrece
 * «Reintentar ahora» y «Reiniciar el motor» (al vigilante, que lo relanza en el MISMO puerto) y se puede ocultar con la X (vuelve en el siguiente
 * sondeo si sigue caído). En cuanto responde dice «Conectado de nuevo» 3 s y se quita solo. Nada se pierde: los trabajos se retoman sin volver a cobrar.
 */
const Motor = (() => {
  const CADA_MS = 3000, VUELTO_MS = 3000;
  let info = null, banner = null, sondeo = null, adios = null, reiniciando = false, intentos = 0, comprobando = false;
  const t = (k, v) => I18N.t(k, v);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  async function cargarInfo() {            // se llama con el motor vivo: guarda dónde está el vigilante y qué copia es
    try {
      const r = await fetch("/api/motor");
      if (r.ok) info = await r.json();
    } catch (e) { /* sin información: el banner igualmente avisa */ }
  }

  async function vivo() {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), 2500);
    try {
      return (await fetch("/salud", { cache: "no-store", signal: corte.signal })).ok;
    } catch (e) { return false; } finally { clearTimeout(reloj); }
  }

  const quitar = () => { banner?.remove(); banner = null; };
  const comoReiniciar = () => ({ desarrollo: t("app.red.motor_como_desarrollo"), portable: t("app.red.motor_como_portable") }[info?.copia] || t("app.red.motor_como_instalada"));

  function pintar(modo) {                  // modo: "cortado" | "reiniciando" | "vuelto"
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "motor-aviso";
      banner.setAttribute("role", "alert");
      document.body.appendChild(banner);
    }
    const caido = modo !== "vuelto";
    const texto = modo === "vuelto" ? t("app.red.motor_vuelto") : modo === "reiniciando" ? t("app.red.motor_reiniciando") : t("app.red.motor_cortado");
    const botones = !caido ? "" : `<div class="motor-fila motor-acciones"><span class="motor-intentos">${esc(t("app.red.motor_reintentando", { n: intentos }))}</span>
      <button type="button" class="mini-btn" data-motor="reintentar">${esc(t("app.red.motor_reintentar"))}</button>
      ${info?.supervisado && modo === "cortado" ? `<button type="button" class="btn-primary" data-motor="reiniciar">${esc(t("app.red.motor_reiniciar"))}</button>` : ""}</div>
      <p class="motor-como">${esc(comoReiniciar())}</p>${info?.registro ? `<p class="motor-ruta">${esc(t("app.red.motor_registro", { ruta: info.registro }))}</p>` : ""}`;
    banner.className = `motor-aviso motor-${modo}`;
    banner.innerHTML = `<div class="motor-fila"><span class="motor-texto">${esc(texto)}</span>
      <button type="button" class="motor-x" data-motor="ocultar" aria-label="${esc(t("app.red.motor_ocultar"))}">✕</button></div>${botones}`;
    banner.querySelector("[data-motor=reiniciar]")?.addEventListener("click", reiniciar);
    banner.querySelector("[data-motor=reintentar]")?.addEventListener("click", sondear);
    banner.querySelector("[data-motor=ocultar]").addEventListener("click", quitar);
  }

  let sondeando = false;
  async function sondear() {
    if (sondeando || !sondeo) return;
    sondeando = true;
    try {
      if (await vivo()) {
        clearInterval(sondeo); sondeo = null; reiniciando = false;
        pintar("vuelto");
        adios = setTimeout(quitar, VUELTO_MS);
        cargarInfo();
      } else if (sondeo) {
        intentos += 1;
        pintar(reiniciando ? "reiniciando" : "cortado");        // si se ocultó con la X, vuelve a salir
      }
    } finally { sondeando = false; }
  }

  async function avisar() {                // una petición no llegó: el banner solo sale si el motor de verdad no responde a /salud
    if (comprobando || sondeo) return;
    comprobando = true;
    try {                                  // un corte de red del móvil o un 524 de Cloudflare no son «motor caído»
      for (let i = 0; i < 2; i++) {
        if (await vivo()) return;
        await new Promise((r) => setTimeout(r, 2500));
      }
    } finally { comprobando = false; }
    if (sondeo) return;
    clearTimeout(adios);
    intentos = 1;
    pintar(reiniciando ? "reiniciando" : "cortado");
    sondeo = setInterval(sondear, CADA_MS);
  }

  async function reiniciar() {
    if (!info || !info.supervisado || reiniciando) return;
    reiniciando = true;
    pintar("reiniciando");
    try {   // petición «simple» (sin cabeceras propias) al vigilante: no necesita permisos CORS
      await fetch(`${info.control}/reiniciar?token=${encodeURIComponent(info.token)}`, { method: "POST", mode: "no-cors", body: "x" });
    } catch (e) { /* el vigilante ya lo está relanzando solo */ }
    if (!sondeo) sondeo = setInterval(sondear, CADA_MS);
  }

  const esCorte = (mensaje) => String(mensaje || "").trim() === String(t("app.red.sin_conexion")).trim();

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", cargarInfo); else cargarInfo();
  return { avisar, reiniciar, esCorte, cargarInfo };
})();
window.Motor = Motor;
