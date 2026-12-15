/*
 * Aviso de «el motor no responde» (1.33.8, ampliado en 1.33.9). Un solo banner para toda la app: lo abre red.js en cuanto un fetch no llega al
 * servidor local (o dialogo.js al recibir ese mensaje). Mientras el motor está caído sondea /salud cada 3 s («Reintentando… (n)») y ofrece
 * «Reintentar ahora» y «Reiniciar FilmmakingUI» (al vigilante, que lo relanza en el MISMO puerto). Tras 5 intentos deja de contar y enseña el botón
 * en grande; si el vigilante tampoco contesta, explica en una línea qué hacer. Se puede ocultar con la X (vuelve en el siguiente sondeo). En cuanto
 * responde dice «Conectado de nuevo» 3 s y se quita solo. Nada se pierde: los trabajos se retoman sin volver a cobrar.
 */
const Motor = (() => {
  const CADA_MS = 3000, VUELTO_MS = 3000, LIMITE = 5, ESPERA_REINICIO_MS = 90000;
  let info = null, banner = null, sondeo = null, adios = null, reiniciando = false, desde = 0, intentos = 0, comprobando = false;
  let huella = null;
  let vigilante = null;                    // null: sin comprobar · false: no contesta · {rendido, motor_vivo}
  const t = (k, v) => I18N.t(k, v);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  async function cargarInfo() {            // se llama con el motor vivo: guarda dónde está el vigilante y qué copia es
    try {
      const r = await fetch("/api/motor");
      if (!r.ok) return;
      info = await r.json();
      if (!huella) huella = info.interfaz;
      else if (info.interfaz && info.interfaz !== huella) pedirRecarga();
    } catch (e) { /* sin información: el banner igualmente avisa */ }
  }

  function pedirRecarga() {                // la app se actualizó con esta pestaña abierta: sin recargar se ven pantallas antiguas
    if (document.getElementById("motor-recarga")) return;
    const caja = document.createElement("div");
    caja.id = "motor-recarga";
    caja.className = "motor-aviso motor-recarga";
    caja.setAttribute("role", "status");
    caja.innerHTML = `<div class="motor-fila"><span class="motor-texto">${esc(t("app.red.motor_actualizada"))}</span>
      <button type="button" class="btn-primario" data-recargar>${esc(t("app.red.motor_recargar"))}</button></div>`;
    caja.querySelector("[data-recargar]").addEventListener("click", () => location.reload());
    document.body.appendChild(caja);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !sondeo) cargarInfo(); });

  async function vivo() {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), 2500);
    try {
      return (await fetch("/salud", { cache: "no-store", signal: corte.signal })).ok;
    } catch (e) { return false; } finally { clearTimeout(reloj); }
  }

  async function consultarVigilante() {
    if (!info?.supervisado) { vigilante = false; return; }
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), 2500);
    try {
      const r = await fetch(`${info.control}/?token=${encodeURIComponent(info.token)}`, { cache: "no-store", signal: corte.signal });
      vigilante = r.ok ? await r.json() : false;
    } catch (e) { vigilante = false; } finally { clearTimeout(reloj); }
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
    const agotado = intentos >= LIMITE || !!vigilante?.rendido;                     // ya no se cuenta más
    const hayVigilante = !!info?.supervisado && vigilante !== false;
    const texto = modo === "vuelto" ? t("app.red.motor_vuelto") : modo === "reiniciando" ? t("app.red.motor_reiniciando")
      : agotado ? t("app.red.motor_no_vuelve") : t("app.red.motor_cortado");
    const grande = agotado && hayVigilante;
    const boton = hayVigilante && modo === "cortado"
      ? `<button type="button" class="btn-primario${grande ? " motor-grande" : ""}" data-motor="reiniciar">${esc(t("app.red.motor_reiniciar"))}</button>` : "";
    const botones = !caido ? "" : `<div class="motor-fila motor-acciones">${agotado ? ""
      : `<span class="motor-intentos">${esc(t("app.red.motor_reintentando", { n: intentos }))}</span>`}
      ${grande ? boton : ""}<button type="button" class="mini-btn" data-motor="reintentar">${esc(t("app.red.motor_reintentar"))}</button>${grande ? "" : boton}</div>
      ${modo === "cortado" && (agotado || !hayVigilante) ? `<p class="motor-como">${esc(comoReiniciar())}</p>` : ""}
      ${agotado && info?.registro ? `<p class="motor-ruta">${esc(t("app.red.motor_registro", { ruta: info.registro }))}</p>` : ""}`;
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
        clearInterval(sondeo); sondeo = null; reiniciando = false; vigilante = null;
        pintar("vuelto");
        adios = setTimeout(quitar, VUELTO_MS);
        cargarInfo();
      } else if (sondeo) {
        await consultarVigilante();
        if (!sondeo) return;
        if (reiniciando && Date.now() - desde > ESPERA_REINICIO_MS) { reiniciando = false; intentos = LIMITE; }
        else if (intentos < LIMITE) intentos += 1;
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
    await consultarVigilante();
    if (sondeo) return;
    clearTimeout(adios);
    intentos = 1;
    pintar(reiniciando ? "reiniciando" : "cortado");
    sondeo = setInterval(sondear, CADA_MS);
  }

  async function reiniciar() {
    if (!info || !info.supervisado || reiniciando) return;
    reiniciando = true; desde = Date.now(); intentos = 1;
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
