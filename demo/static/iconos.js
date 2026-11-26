/*
 * Iconos propios de la app (1.33.8). SVG inline, sin librerías: color con currentColor.
 *
 * Icono.engranaje(px): engranaje clásico, sólido y relleno: silueta gruesa con 8 dientes cuadrados y agujero central redondo, sin contornos finos.
 * Es el ÚNICO engranaje de la app (barra de pasos, cabecera de escena, tarjetas de plano): todos los sitios llaman a este componente.
 */
const Icono = (() => {
  // Se calcula una vez: contorno con 8 dientes cuadrados + agujero redondo (relleno par-impar), sobre una rejilla de 24 × 24.
  const C = 12, R_CUERPO = 7.4, R_PUNTA = 11, MEDIO_DIENTE = 1.9, R_AGUJERO = 3.3, DIENTES = 8;
  function camino() {
    const f = (n) => Math.round(n * 100) / 100;
    const d = Math.sqrt(R_CUERPO * R_CUERPO - MEDIO_DIENTE * MEDIO_DIENTE);   // dónde nace el diente sobre el cuerpo
    let s = "";
    for (let i = 0; i < DIENTES; i++) {
      const a = (i * 2 * Math.PI) / DIENTES - Math.PI / 2;
      const u = [Math.cos(a), Math.sin(a)], v = [-Math.sin(a), Math.cos(a)];
      const p = (r, w) => [C + u[0] * r + v[0] * w, C + u[1] * r + v[1] * w];
      const b1 = p(d, -MEDIO_DIENTE), t1 = p(R_PUNTA, -MEDIO_DIENTE), t2 = p(R_PUNTA, MEDIO_DIENTE), b2 = p(d, MEDIO_DIENTE);
      s += (i === 0 ? "M" : `A${R_CUERPO} ${R_CUERPO} 0 0 1 `) + `${f(b1[0])} ${f(b1[1])}L${f(t1[0])} ${f(t1[1])}L${f(t2[0])} ${f(t2[1])}L${f(b2[0])} ${f(b2[1])}`;
    }
    const a0 = -Math.PI / 2, u0 = [Math.cos(a0), Math.sin(a0)], v0 = [-Math.sin(a0), Math.cos(a0)];
    const cierre = [C + u0[0] * d - v0[0] * MEDIO_DIENTE, C + u0[1] * d - v0[1] * MEDIO_DIENTE];
    s += `A${R_CUERPO} ${R_CUERPO} 0 0 1 ${f(cierre[0])} ${f(cierre[1])}Z`;
    s += `M${C - R_AGUJERO} ${C}a${R_AGUJERO} ${R_AGUJERO} 0 1 0 ${2 * R_AGUJERO} 0a${R_AGUJERO} ${R_AGUJERO} 0 1 0 ${-2 * R_AGUJERO} 0Z`;
    return s;
  }
  const CAMINO = camino();

  function engranaje(px = 20) {
    return `<svg class="icono-engranaje" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${px}" height="${px}" aria-hidden="true" focusable="false">`
      + `<path fill="currentColor" fill-rule="evenodd" d="${CAMINO}"/></svg>`;
  }
  return { engranaje };
})();
