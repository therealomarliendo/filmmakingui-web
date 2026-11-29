/*
 * Una sola pestaña sondea (1.33.8). Con varias pestañas de 127.0.0.1 abiertas (10 en el portátil de la madre de Omar) cada una
 * consultaba al motor a la vez (Asistente cada 1,2 s, gasto, saldo, licencia…). Aquí se elige UNA pestaña «líder»: la que se está mirando
 * (o la última que se miró). Las demás pausan sus consultas de fondo (sin gastar nada ni perder trabajos: al mirarlas vuelven a ser líder)
 * y se avisa de que hay más de una. Se habla entre pestañas con BroadcastChannel (sin servidor).
 * Uso: `Pestana.activa()` antes de una consulta de fondo; `Pestana.alSerLider(fn)` para retomar.
 */
const Pestana = (() => {
  const id = Math.random().toString(36).slice(2, 10);
  const vistas = new Map();            // id → última vez que se oyó (incluye esta)
  const retomar = new Set();
  let lider = !document.hidden;
  let aviso = null, avisoCerrado = false, canal = null, liderId = id;
  const VIVA_MS = 12000;

  function otras() { const ahora = Date.now(); return [...vistas].filter(([k, t]) => k !== id && ahora - t < VIVA_MS).length; }

  function hacerLider() {
    if (!lider) { lider = true; retomar.forEach((fn) => { try { fn(); } catch (e) { /* nada */ } }); }
    liderId = id;
    emitir("lider");
    pintar();
  }

  function emitir(tipo) { try { canal && canal.postMessage({ tipo, id, lider }); } catch (e) { /* sin canal */ } }

  function pintar() {
    const n = otras() + 1;
    if (n < 2 || avisoCerrado) { if (aviso) { aviso.remove(); aviso = null; } return; }
    if (!document.body) return;
    if (!aviso) {
      aviso = document.createElement("div");
      aviso.id = "aviso-pestanas";
      aviso.className = "aviso-pestanas";
      aviso.setAttribute("role", "status");
      document.body.appendChild(aviso);
    }
    const t = (k, v) => (window.I18N ? I18N.t(k, v) : k);
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    aviso.innerHTML = `<span>${esc(t("app.red.pestanas_varias", { n }))}</span><button type="button" class="mini-btn">${esc(t("app.red.pestanas_cerrar"))}</button>`;
    aviso.querySelector("button").addEventListener("click", () => { avisoCerrado = true; pintar(); });
  }

  function iniciar() {
    if (typeof BroadcastChannel === "undefined") { lider = true; return; }       // sin canal: no se puede coordinar, se comporta como antes
    canal = new BroadcastChannel("filmmakingui-pestanas");
    canal.onmessage = (e) => {
      const m = e.data || {};
      if (!m.id || m.id === id) return;
      vistas.set(m.id, Date.now());
      if (m.tipo === "lider") { lider = false; liderId = m.id; }
      if (m.tipo === "adios") vistas.delete(m.id);
      if (m.lider && m.tipo !== "lider" && !lider) liderId = m.id;      // quién manda ahora (sin quitarle el puesto a quien acaba de reclamarlo)
      if (m.tipo === "hola") emitir("latido");
      pintar();
    };
    emitir("hola");
    if (!document.hidden) hacerLider();
    else setTimeout(() => { if (otras() === 0) hacerLider(); }, 700);              // abierta en segundo plano y sola: es la líder
    setInterval(() => {
      emitir("latido"); pintar();
      // la líder se cerró: la que se mira (o, si todas están ocultas, la de menor id) toma el relevo
      if (!lider && liderId !== id && !(Date.now() - (vistas.get(liderId) || 0) < VIVA_MS)) {
        const vivas = [id, ...[...vistas].filter(([k, t]) => k !== id && Date.now() - t < VIVA_MS).map(([k]) => k)];
        if (!document.hidden || id === vivas.sort()[0]) hacerLider();
      }
    }, 5000);
    const reclamar = () => { if (!document.hidden) hacerLider(); };
    document.addEventListener("visibilitychange", reclamar);
    window.addEventListener("focus", reclamar);
    window.addEventListener("pagehide", () => emitir("adios"));
  }
  iniciar();

  return {
    activa: () => lider,
    alSerLider: (fn) => { retomar.add(fn); },
    cuantas: () => otras() + 1,
  };
})();
window.Pestana = Pestana;
