/*
 * Pantalla de licencia con versión fijada (Tanda 6): botón para instalar la versión que fija el administrador.
 * Mismo flujo que Ajustes: descarga firmada, instalación, reinicio. Los textos llegan en atributos data-*.
 */
(function () {
  "use strict";
  const boton = document.getElementById("act-instalar");
  const estado = document.getElementById("act-estado");
  if (!boton) return;
  const texto = (clave) => boton.dataset[clave] || "";

  async function api(metodo, ruta) {
    const r = await fetch(ruta, { method: metodo });
    let datos = {};
    try { datos = await r.json(); } catch (e) { /* sin cuerpo */ }
    if (!r.ok) throw new Error(datos.detail || `HTTP ${r.status}`);
    return datos;
  }

  function esperarReinicio() {
    estado.textContent = texto("reiniciando");
    let cayo = false;
    const inicio = Date.now();
    const sondeo = setInterval(async () => {
      try {
        const r = await fetch("/salud", { cache: "no-store" });
        if (r.ok && cayo) {
          clearInterval(sondeo);
          for (let i = 0; i < 25; i++) {  // el ayudante anota el resultado unos segundos después de que la app responda
            try { if ((await api("GET", "/api/actualizaciones")).resultado) break; } catch (e2) { /* arrancando */ }
            await new Promise((res) => setTimeout(res, 1000));
          }
          location.href = "/";
        }
      } catch (e) { cayo = true; }
      if (Date.now() - inicio > 240000) { clearInterval(sondeo); estado.textContent = texto("tarda"); }
    }, 1500);
  }

  boton.addEventListener("click", async () => {
    boton.disabled = true;
    estado.textContent = texto("descargando");
    try {
      await api("POST", "/api/actualizaciones/buscar");
      await api("POST", "/api/actualizaciones/descargar");
      const sondeo = setInterval(async () => {
        try {
          const p = (await api("GET", "/api/actualizaciones")).descarga;
          if (!p) return;
          if (p.fase === "error") { clearInterval(sondeo); estado.textContent = p.error.mensaje; boton.disabled = false; }
          if (p.fase === "listo") {
            clearInterval(sondeo);
            estado.textContent = texto("instalando");
            await api("POST", "/api/actualizaciones/instalar");
            esperarReinicio();
          }
        } catch (err) { estado.textContent = err.message; }
      }, 800);
    } catch (err) {
      estado.textContent = err.message;
      boton.disabled = false;
    }
  });
})();
