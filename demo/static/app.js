// Autenticacion (Brief Z): AuthGuardMiddleware (ver app.py) devuelve 401
// JSON para cualquier /api/* sin sesion valida (p.ej. la cookie vencio
// mientras la SPA seguia abierta) -- se intercepta ACA, envolviendo
// window.fetch UNA sola vez antes de que corra el resto de la app, para
// que ningun llamado individual (fetchJson ni los fetch() sueltos de cada
// vista) tenga que chequearlo por su cuenta. Nunca en /login (evita un
// loop si el propio POST de login devolviera 401 por credenciales malas --
// ese caso ya se maneja aparte, mostrando el error en la pagina).
(() => {
  const fetchOriginal = window.fetch;
  window.fetch = async (...args) => {
    const respuesta = await fetchOriginal(...args);
    if (respuesta.status === 401 && window.location.pathname !== "/login") {
      window.location.href = "/login";
    }
    return respuesta;
  };
})();

const main = document.getElementById("main");
const navBtns = document.querySelectorAll(".nav-btn");

// ──────────────────────────────────────────────
// Navbar colapsable (responsive movil): un solo estado booleano, la clase
// "nav-oculto" en <html> -- CSS la reinterpreta distinto por breakpoint
// (escritorio: colapsa el ancho: movil: desliza fuera de pantalla como
// overlay, ver static/style.css). El estado inicial ya lo aplico un
// inline <script> en el <head> de templates/index.html (antes del primer
// paint, sin flash); aca solo vive la logica de toggle/cierre/backdrop
// despues de cargada la pagina.
// ──────────────────────────────────────────────

const NAV_STORAGE_KEY = "filmmaking_nav_oculto";

function navEsMobile() {
  return window.matchMedia("(max-width: 768px)").matches;
}

function navGuardarEstado(oculto) {
  try {
    sessionStorage.setItem(NAV_STORAGE_KEY, oculto ? "1" : "0");
  } catch (e) { /* sessionStorage bloqueado -- el estado simplemente no se recuerda */ }
}

// Sincroniza el backdrop (solo se ve en movil, y solo si la sidebar esta
// visible) con el estado actual -- se llama al togglear Y al resize, para
// que redimensionar la ventana de escritorio-a-movil-y-viceversa (no solo
// rotar un telefono) nunca deje un backdrop fantasma tapando la pagina.
function navActualizarBackdrop() {
  const backdrop = document.getElementById("nav-backdrop");
  if (!backdrop) return;
  const abierto = !document.documentElement.classList.contains("nav-oculto");
  backdrop.classList.toggle("nav-backdrop-visible", abierto && navEsMobile());
}

function navSetOculto(oculto) {
  document.documentElement.classList.toggle("nav-oculto", oculto);
  navGuardarEstado(oculto);
  navActualizarBackdrop();
}

function navToggle() {
  navSetOculto(!document.documentElement.classList.contains("nav-oculto"));
}

// Cierra la sidebar SOLO en movil (en escritorio, elegir una seccion no
// debe colapsarla) -- se llama al elegir una vista y al tocar el backdrop.
function navCerrarSiMobile() {
  if (navEsMobile() && !document.documentElement.classList.contains("nav-oculto")) {
    navSetOculto(true);
  }
}

document.getElementById("nav-toggle").addEventListener("click", navToggle);
document.getElementById("nav-backdrop").addEventListener("click", navCerrarSiMobile);
window.addEventListener("resize", navActualizarBackdrop);
navActualizarBackdrop();

let cineProyecto = "";
let cineModo = "plano"; // "plano" | "storyboard" | "guion" | "montaje"
let storyboardProyectoRender = "";  // proyecto con el que se pinto JSON (avanzado)
let lentesCache = null;
let propsCache = null;
let personajesCache = null;
let ubicacionesCache = null;

// Precios de video POR SEGUNDO -- mismos numeros que costes.py
// (PRECIOS["video"]), no se consultan en vivo. Los modelos Seedance
// facturan por tokens (alto x ancho x fps x duracion / 1024), asi que el
// precio por segundo depende de la resolucion elegida (confirmado contra la
// documentacion real de cada endpoint en fal.ai, no asumido) -- para esos,
// el valor es un objeto {resolucion: precio/s}. Los modelos Kling facturan
// un precio fijo por segundo porque tambien tienen una resolucion fija (no
// aceptan el parametro "resolution") -- para esos, el valor es un numero.
const PRECIOS_VIDEO = {
  "seedance-1.5-pro": { "480p": 0.023, "720p": 0.052, "1080p": 0.135 },
  "seedance-2-fast": { "480p": 0.113, "720p": 0.242 },
  "seedance-2-mini": { "480p": 0.072, "720p": 0.155 },
  "kling-v3-turbo-std": 0.112,
  "kling-v3-turbo-pro": 0.14,
  "kling-o3-pro": 0.112,
  "kling-o3-pro-audio": 0.14,
  "kling-4": { "720p": 0.157, "1080p": 0.235, "4k": 0.549 },
  "flux-3-i2v": { "720p": 0.17, "1080p": 0.29, "1440p": 0.32, "2160p": 0.47 },
  "flux-3-t2v": { "720p": 0.17, "1080p": 0.29, "1440p": 0.32, "2160p": 0.47 },
  "flux-3-draft-i2v": { "720p": 0.06 },
  "flux-3-draft-t2v": { "720p": 0.06 },
  "happy-wan-i2v": { "480p": 0.05, "720p": 0.10, "1080p": 0.20 },
  "happy-wan-t2v": { "480p": 0.05, "720p": 0.10, "1080p": 0.20 },
  // alibaba/happy-horse/v1.1/image-to-video -- precio fijo por segundo pero
  // depende de la resolucion (no de tokens), por eso es objeto como Seedance
  // y no numero simple como Kling. No admite "480p".
  "happy-horse-1.1": { "720p": 0.14, "1080p": 0.18 },
  // bytedance/seedance-2.0/(fast/)reference-to-video -- reference-to-video
  // (no image-to-video): SI acepta imagenes generadas por IA sin bloquear
  // caras. Precios no confirmados con fetch directo a fal.ai/pricing
  // (rate-limit), salen de cruzar busquedas -- coinciden con lo ya cargado
  // arriba para seedance-2-fast/seedance-2.0 a igual resolucion.
  "seedance-2-fast-ref": { "720p": 0.2419 },
  "seedance-2-ref": { "720p": 0.3034, "1080p": 0.682 },
  // minimax/h3-max/image-to-video -- tarifa PROMOCIONAL expiro el
  // 2026-09-07; tarifa POST-PROMO ya aplicada aca (ver costes.py
  // PRECIOS["video"]["h3-max"], espejo de esta tabla). Unicas resoluciones
  // de su schema real: NO admite "720p".
  "h3-max": { "480p": 0.05, "768p": 0.08 },
  // 8-nov-2026 (mismos números que costes.py): H3 Max Turbo a tarifa estándar (fal aplica -30 % hasta el 15-nov,
  // ver el catálogo), PixVerse V6 sin audio y Gemini Omni Flash 1.1 con audio incluido.
  "h3-max-turbo": { "480p": 0.025, "768p": 0.04, "1080p": 0.08 },
  "pixverse-v6": { "360p": 0.025, "540p": 0.035, "720p": 0.045, "1080p": 0.09 },
  "gemini-omni-flash-1.1": { "360p": 0.03, "720p": 0.10, "1080p": 0.15 },
  // Veo 3.1 por fal (mismos números que costes.py): $/s sin audio y con audio; solo 4, 6 u 8 s.
  "veo-3.1-fast": { "720p": 0.10, "1080p": 0.10, "4k": 0.30 }, "veo-3.1-fast-audio": { "720p": 0.15, "1080p": 0.15, "4k": 0.35 },
  "veo-3.1": { "720p": 0.20, "1080p": 0.20, "4k": 0.40 }, "veo-3.1-audio": { "720p": 0.40, "1080p": 0.40, "4k": 0.60 },
  // alibaba/wan-3.0(-prime)/(image|reference)-to-video -- a diferencia de
  // Seedance, Wan NO bloquea imagenes de referencia con caras generadas por
  // IA, asi que es la opcion recomendada para animar planos CON personajes
  // (ver ETIQUETAS_MODELO_VIDEO). Mismo precio "-i2v"/"-ref" por variante.
  "wan-3-i2v": { "480p": 0.05, "720p": 0.10, "1080p": 0.20 },
  "wan-3-ref": { "480p": 0.05, "720p": 0.10, "1080p": 0.20 },
  "wan-3-prime-i2v": { "480p": 0.068, "720p": 0.14, "1080p": 0.28 },
  "wan-3-prime-ref": { "480p": 0.068, "720p": 0.14, "1080p": 0.28 },
  // Vivix W1.2 (experimental, con tu key): precios de oferta publicados el 5-dic-2026 (mismos números que core/vivix.py).
  "vivix-w1": { "720p": 0.005, "1080p": 0.01, "1440p": 0.015 },
  "vivix-w1-fast": { "720p": 0.016, "1080p": 0.03, "1440p": 0.045 },
  "vivix-w1-ultrafast": { "720p": 0.028, "1080p": 0.04, "1440p": 0.06 },
  // MAGI-2 (Sand.ai) por Higgsfield: tarifa pública hasta que haya generaciones reales (core/magi2.py).
  "magi-2": { "1080p": 0.08 }, "magi-2-mudo": { "1080p": 0.08 }, "magi-2-hf": { "1080p": 0.08 }, "magi-2-hf-mudo": { "1080p": 0.08 },
  "happyhorse-1.1-ws": { "480p": 0.07, "720p": 0.14, "1080p": 0.18 }, "happywan-ws": { "480p": 0.05, "720p": 0.10, "1080p": 0.20 },
};

// Modelos que facturan por TOKENS en ByteDance directo, sin formula publica
// tokens-por-segundo-por-resolucion -- el costo real solo se sabe DESPUES
// de generar (ver costes.py PRECIOS_BYTEPLUS/coste_video_byteplus). Por eso
// NO tienen entrada en PRECIOS_VIDEO (no hay un $/s que mostrar sin
// inventarlo): a diferencia de seedance-2-mini/fast/fast-ref/ref (tambien
// ByteDance, pero con un precio-por-segundo PRESTADO de su endpoint gemelo
// en fal, ver arriba), Seedance 2.5 no existe en fal -- no hay ese prestamo
// posible. El valor es la lista de resoluciones validas (mismos datos que
// core/fal_utils.py RESOLUCIONES_VIDEO["seedance-2-5"]), para que el
// selector de resolucion funcione igual que con cualquier otro modelo.
const RESOLUCIONES_SOLO_POST_GENERACION = {
  "seedance-2-5": ["720p", "1080p"],
};
// Resolucion fija (no elegible) de cada modelo Kling -- mismos datos que
// core/fal_utils.py RESOLUCION_FIJA_KLING. Los modelos que NO aparecen aqui
// (los Seedance) si dejan elegir resolucion, ver PRECIOS_VIDEO arriba.
const RESOLUCION_FIJA_KLING = {
  "kling-v3-turbo-std": "720p",
  "kling-v3-turbo-pro": "1080p",
  "kling-o3-pro": "1080p",
  "kling-o3-pro-audio": "1080p",
};
// Nombre legible de cada modelo de video (1.0.12): el id en bruto
// («kling-o3-pro») con la tipografia de la app, la «o» de «o3» se confundia con un cero.
const NOMBRES_MODELO_VIDEO = {
  "seedance-1.5-pro": I18N.t("app.NOMBRES_MODELO_VIDEO.seedance_1_5_pro"),
  "seedance-2-fast": I18N.t("app.NOMBRES_MODELO_VIDEO.seedance_2_0_fast"),
  "seedance-2-mini": I18N.t("app.NOMBRES_MODELO_VIDEO.seedance_2_0_mini"),
  "seedance-2-fast-ref": I18N.t("app.NOMBRES_MODELO_VIDEO.seedance_2_0_fast_referencia"),
  "seedance-2-ref": I18N.t("app.NOMBRES_MODELO_VIDEO.seedance_2_0_referencia"),
  "seedance-2-5": I18N.t("app.NOMBRES_MODELO_VIDEO.seedance_2_5"),
  "h3-max-turbo": "MiniMax H3 Max Turbo",
  "pixverse-v6": "PixVerse V6",
  "gemini-omni-flash-1.1": "Gemini Omni Flash 1.1",
  "veo-3.1-fast": I18N.t("app.NOMBRES_MODELO_VIDEO.veo_fast_mudo"),
  "veo-3.1-fast-audio": I18N.t("app.NOMBRES_MODELO_VIDEO.veo_fast_audio"),
  "veo-3.1": I18N.t("app.NOMBRES_MODELO_VIDEO.veo_mudo"),
  "veo-3.1-audio": I18N.t("app.NOMBRES_MODELO_VIDEO.veo_audio"),
  "kling-4": "Kling 4.0 (fal)",
  "magi-2": I18N.t("app.NOMBRES_MODELO_VIDEO.magi_2_ws"), "magi-2-mudo": I18N.t("app.NOMBRES_MODELO_VIDEO.magi_2_ws_mudo"),
  "magi-2-hf": I18N.t("app.NOMBRES_MODELO_VIDEO.magi_2"), "magi-2-hf-mudo": I18N.t("app.NOMBRES_MODELO_VIDEO.magi_2_mudo"),
  "happyhorse-1.1-ws": "HappyHorse 1.1 (WaveSpeed)", "happywan-ws": "HappyWan (WaveSpeed)",
  "vivix-w1": "Vivix W1 (experimental)", "vivix-w1-fast": "Vivix W1 Fast (experimental)", "vivix-w1-ultrafast": "Vivix W1 UltraFast (experimental)",
  "flux-3-i2v": "FLUX 3 · I2V",
  "flux-3-t2v": "FLUX 3 · T2V",
  "flux-3-draft-i2v": "FLUX 3 Draft · I2V",
  "flux-3-draft-t2v": "FLUX 3 Draft · T2V",
  "happy-wan-i2v": "HappyWan · I2V",
  "happy-wan-t2v": "HappyWan · T2V",
  "kling-v3-turbo-std": I18N.t("app.NOMBRES_MODELO_VIDEO.kling_3_0_turbo_standard"),
  "kling-v3-turbo-pro": I18N.t("app.NOMBRES_MODELO_VIDEO.kling_3_0_turbo_pro"),
  "kling-o3-pro": I18N.t("app.NOMBRES_MODELO_VIDEO.kling_o3_pro_sin_audio"),
  "kling-o3-pro-audio": I18N.t("app.NOMBRES_MODELO_VIDEO.kling_o3_pro_con_audio"),
  "happy-horse-1.1": I18N.t("app.NOMBRES_MODELO_VIDEO.happy_horse_1_1"),
  "h3-max": I18N.t("app.NOMBRES_MODELO_VIDEO.minimax_h3_max"),
  "wan-3-i2v": I18N.t("app.NOMBRES_MODELO_VIDEO.wan_3_0"),
  "wan-3-ref": I18N.t("app.NOMBRES_MODELO_VIDEO.wan_3_0_referencia"),
  "wan-3-prime-i2v": I18N.t("app.NOMBRES_MODELO_VIDEO.wan_3_0_prime"),
  "wan-3-prime-ref": I18N.t("app.NOMBRES_MODELO_VIDEO.wan_3_0_prime_referencia"),
};
// Modelos de lip-sync (fase 3): nombres exactos de fal; aparte para no mezclarlos con los de generacion.
const NOMBRES_MODELO_LIPSYNC = {
  "avatar-kling-std": I18N.t("lipsync.nombre_avatar_kling_std"),
  "avatar-kling-pro": I18N.t("lipsync.nombre_avatar_kling_pro"),
  "avatar-veed-fabric": I18N.t("lipsync.nombre_avatar_veed_fabric"),
  "lipsync-kling": I18N.t("lipsync.nombre_lipsync_kling"),
  "lipsync-sync-2": I18N.t("lipsync.nombre_lipsync_sync_2"),
  "lipsync-sync-2-pro": I18N.t("lipsync.nombre_lipsync_sync_2_pro"),
  "lipsync-veed": I18N.t("lipsync.nombre_lipsync_veed"),
};
function nombreModeloVideo(clave) {
  if (NOMBRES_MODELO_VIDEO[clave]) return NOMBRES_MODELO_VIDEO[clave];
  if (NOMBRES_MODELO_LIPSYNC[clave]) return NOMBRES_MODELO_LIPSYNC[clave];
  if (esModeloHiggsfield(clave)) return hgModeloRegistro?.(clave)?.titulo || clave;
  return clave;
}

const ETIQUETAS_MODELO_VIDEO = {
  // Notas de calidad/uso (Fase 4, Brief AD -- item B): texto tal cual lo
  // pidio el usuario, agregado al final de la etiqueta que ya existia
  // (mismo criterio que "seedance-2-5" mas abajo, que ya llevaba una nota
  // larga en su etiqueta antes de este brief).
  "kling-o3-pro": I18N.t("app.ETIQUETAS_MODELO_VIDEO.kling_o3_pro_sin_audio"),
  "kling-o3-pro-audio": I18N.t("app.ETIQUETAS_MODELO_VIDEO.kling_o3_pro_con_audio"),
  "h3-max": I18N.t("app.ETIQUETAS_MODELO_VIDEO.h3_max_muy_rapido_y"),
  "h3-max-turbo": I18N.t("app.ETIQUETAS_MODELO_VIDEO.h3_max_turbo"),
  "pixverse-v6": I18N.t("app.ETIQUETAS_MODELO_VIDEO.pixverse_v6"),
  "gemini-omni-flash-1.1": I18N.t("app.ETIQUETAS_MODELO_VIDEO.gemini_omni_flash_1_1"),
  "veo-3.1-fast": I18N.t("app.ETIQUETAS_MODELO_VIDEO.veo_3_1_fast"),
  "veo-3.1-fast-audio": I18N.t("app.ETIQUETAS_MODELO_VIDEO.veo_3_1_fast_audio"),
  "veo-3.1": I18N.t("app.ETIQUETAS_MODELO_VIDEO.veo_3_1"),
  "veo-3.1-audio": I18N.t("app.ETIQUETAS_MODELO_VIDEO.veo_3_1_audio"),
  "vivix-w1": I18N.t("app.ETIQUETAS_MODELO_VIDEO.vivix_w1"),
  "vivix-w1-fast": I18N.t("app.ETIQUETAS_MODELO_VIDEO.vivix_w1_fast"),
  "vivix-w1-ultrafast": I18N.t("app.ETIQUETAS_MODELO_VIDEO.vivix_w1_ultrafast"),
  "seedance-2-fast-ref": I18N.t("app.ETIQUETAS_MODELO_VIDEO.seedance_2_fast_ref_acepta"),
  "seedance-2-ref": I18N.t("app.ETIQUETAS_MODELO_VIDEO.seedance_2_ref_acepta_caras"),
  "wan-3-i2v": I18N.t("app.ETIQUETAS_MODELO_VIDEO.wan_3_i2v_acepta_caras"),
  "wan-3-ref": I18N.t("app.ETIQUETAS_MODELO_VIDEO.wan_3_ref_acepta_caras"),
  "wan-3-prime-i2v": I18N.t("app.ETIQUETAS_MODELO_VIDEO.wan_3_prime_i2v_acepta"),
  "wan-3-prime-ref": I18N.t("app.ETIQUETAS_MODELO_VIDEO.wan_3_prime_ref_acepta"),
  // ByteDance directo (proveedor "byteplus") -- requiere un pack de tokens
  // PROPIO para este modelo en la cuenta BytePlus del usuario (los packs
  // son por modelo y no se cruzan: un pack de Seedance 2.0 NO cubre 2.5).
  // Sin pack, la generacion falla con "no available resource packs" aunque
  // el resto este bien configurado.
  "seedance-2-5": I18N.t("app.ETIQUETAS_MODELO_VIDEO.seedance_2_5_clips_largos"),
};

// Modelos de Higgsfield expuestos en el selector de VIDEO de Cine (brief
// "Cine: plano general primero", Fase 1, item 1) -- lista curada, no TODO
// higgsfield_modelos.MODELOS (esos 78 quedan en la seccion "HiggsfieldUI"
// aparte, mas abajo en este archivo). Mismos slugs que usa el backend
// (con barras) -- nunca colisionan con los ids cortos de fal/byteplus de
// arriba, por eso se puede distinguir "modelos homonimos" con un simple
// ".includes('/')" en vez de una lista de exclusion.
const HG_SLUGS_VIDEO_CINE = [
  "bytedance/seedance-2.5/image-to-video",
  "bytedance/seedance-2.5/reference-to-video",
  "bytedance/seedance-2.5/text-to-video",
  "bytedance/seedance-2.5/video-extend",
  "bytedance/seedance-2.0/image-to-video",
  "bytedance/seedance-2.0/reference-to-video",
  "bytedance/seedance-2.0/text-to-video",
  "kling-video/v4.0/image-to-video",       // 1.33.4: Kling 4.0 también al animar en Cine
  "kling-video/v4.0/reference-to-video",
  "kling-video/o3/image-reference",
  "kling-video/v3.0-turbo/image-to-video",
  "alibaba/happy-wan/image-to-video",        // 1.36.7: HappyWan y HappyWan Prime
  "alibaba/happy-wan/reference-to-video",
  "alibaba/happy-wan-prime/image-to-video",
  "alibaba/happy-wan-prime/reference-to-video",
];

// 1.33.4: estos modelos de Higgsfield son el MISMO que uno de fal que ya sale en el desplegable (el proveedor lo elige la app, con respaldo si falla).
// Misma lista que core/proveedor_auto.ids_duplicados_en_higgsfield (lo comprueba tests/test_253).
const HG_EQUIVALENTES_EN_FAL = [
  "bytedance/seedance-2.5/image-to-video",
  "bytedance/seedance-2.0/reference-to-video",
  "kling-video/v3.0-turbo/image-to-video",
  "bytedance/seedream/v5.0/pro/edit",
  "marketing-studio/image/sunburst",     // = GPT Image 2.5 Sunburst (fal)
  "marketing-studio/image/flare",        // = GPT Image 2.5 Flare (fal)
];
// 1.33.4: ids de fal que tienen equivalente en Higgsfield: el proveedor lo elige la app (key, saldo, precio), así que no se rotulan «vía fal».
const FAL_CON_PROVEEDOR_AUTO = ["seedance-2-5", "seedance-2-ref", "kling-v3-turbo-pro"];
const etiquetaProveedorDe = (id, porDefecto) => ((FAL_CON_PROVEEDOR_AUTO.includes(id) || id === MODELO_SEEDREAM_ID) ? I18N.t("app.etiquetas.proveedor_auto") : porDefecto);
const hgSlugsSinDuplicados = (slugs) => slugs.filter((s) => !HG_EQUIVALENTES_EN_FAL.includes(s));

function esModeloHiggsfield(modelo) {
  return typeof modelo === "string" && modelo.includes("/");
}

// Modelo de IMAGEN de Higgsfield. esModeloHiggsfield (clave con "/") solo
// distingue los de video: los ids de imagen de fal tambien llevan "/"
// ("fal-ai/nano-banana-pro", "openai/gpt-image-2:medium"...), asi que aqui
// se mira el registro de Higgsfield.
function esModeloImagenHiggsfield(modelo) {
  if (!esModeloHiggsfield(modelo) || esGptImage(modelo)) return false;
  if ([MODELO_BARATO_ID, MODELO_SEEDREAM_ID, MODELO_PRO_ID, MODELO_SEEDREAM_BYTEPLUS_ID].includes(modelo)) return false;
  return (hgEstadoCine.modelos_imagen || []).includes(modelo) || !!hgModeloRegistro(modelo);
}

// Busca `slug` en el catalogo cacheado de Higgsfield (hgModelosCache, ver
// seccion "HiggsfieldUI" mas abajo en este archivo -- misma variable,
// poblada por obtenerModelosHiggsfield()). null si el catalogo todavia no
// cargo o el slug no esta -- callers deben tener un fallback razonable,
// nunca asumir que esto siempre devuelve algo.
function hgModeloRegistro(slug) {
  if (!hgModelosCache) return null;
  for (const modelos of Object.values(hgModelosCache)) {
    const m = modelos.find((x) => x.slug === slug);
    if (m) return m;
  }
  return null;
}

function hgOpcionesVideoCineHtml(seleccionActual) {
  const grupos = new Map(); // familia -> opciones (en orden de aparicion)
  hgSlugsSinDuplicados(HG_SLUGS_VIDEO_CINE).forEach((slug) => {
    const m = hgModeloRegistro(slug);
    const familia = HG_FAMILIA_ETIQUETAS[m?.familia] || m?.familia || I18N.t("app.hgOpcionesVideoCineHtml.otros");
    const html = hgOpcionCineHtml(slug, seleccionActual);
    if (!grupos.has(familia)) grupos.set(familia, []);
    grupos.get(familia).push(html);
  });
  return [...grupos].map(([familia, opciones]) => `<optgroup label="${I18N.t("app.hgOpcionesVideoCineHtml.higgsfield", { familia: escapeHtml(familia) })}">${opciones.join("")}</optgroup>`).join("");
}

// ──────────────────────────────────────────────
// Fase 3: Higgsfield dentro de Cine. Los selectores de modelo de imagen y de
// video de Cine ofrecen tambien los modelos de Higgsfield (grupo "Higgsfield"),
// con su coste y su procedencia ("medido", "≈ estimado desde 480p",
// "desconocido") y, al elegir uno, sus parametros propios (resolucion, audio,
// modo...) leidos del mismo registro que HiggsfieldUI. Sin key, desactivados.
// ──────────────────────────────────────────────
let hgEstadoCine = { configurada: false, donde: I18N.t("app.hgEstadoCine.ajustes_higgsfield"), modelos_imagen: [] };
const hgCostesCine = new Map(); // slug -> {coste, texto, corto}

function textoCosteHiggsfield(d) {
  if (!d || d.costo_estimado == null) return { coste: null, corto: I18N.t("app.textoCosteHiggsfield.coste_desconocido"), texto: I18N.t("app.textoCosteHiggsfield.coste_desconocido_higgsfield_no_publica") };
  const extrapolado = d.confirmado === false && (d.estimado_desde || []).length;
  if (extrapolado) {
    const desde = d.estimado_desde.join("/");
    return { coste: d.costo_estimado, corto: I18N.t("app.textoCosteHiggsfield.estimado_desde", { costo_estimado: fmtUsd(d.costo_estimado), desde: desde }), texto: I18N.t("app.textoCosteHiggsfield.estimado_desde_sin_generaciones_a", { costo_estimado: fmtUsd(d.costo_estimado), desde: desde }) };
  }
  if (d.confirmado === false) {
    return { coste: d.costo_estimado, corto: I18N.t("app.textoCosteHiggsfield.estimado", { costo_estimado: fmtUsd(d.costo_estimado) }), texto: I18N.t("app.textoCosteHiggsfield.estimado_2", { costo_estimado: fmtUsd(d.costo_estimado), v: d.nota || I18N.t("app.textoCosteHiggsfield.sin_muestras_de_esta_combinacion") }) };
  }
  const n = d.muestras;
  // 1.33.4: «medido» solo con generaciones reales. Sin ellas, es la tarifa oficial (o el precio público «desde»), nunca «promedio de 0 generaciones».
  if (!n) {
    return { coste: d.costo_estimado, porSegundo: d.por_segundo, corto: I18N.t("app.textoCosteHiggsfield.tarifa_oficial", { costo_estimado: fmtUsd(d.costo_estimado) }),
             texto: I18N.t("app.textoCosteHiggsfield.tarifa_oficial_texto", { costo_estimado: fmtUsd(d.costo_estimado), nota: d.nota || "" }) };
  }
  return { coste: d.costo_estimado, porSegundo: d.por_segundo, corto: `${fmtUsd(d.costo_estimado)} (medido)`, texto: I18N.t("app.textoCosteHiggsfield.medido_promedio_de", { costo_estimado: fmtUsd(d.costo_estimado), n: n, v: n === 1 ? I18N.t("app.textoCosteHiggsfield.generacion") : "generaciones" }) };
}

async function costeHiggsfield(slug, parametros = {}) {
  const r = await fetch("/api/higgsfield/costo-estimado", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, parametros }),
  });
  if (!r.ok) return textoCosteHiggsfield(null);
  return textoCosteHiggsfield(await r.json());
}

// "Registrar coste real (USD)": la API de Higgsfield no devuelve el coste; el
// usuario pega el del dashboard. Lo usan el visor de tomas de Cine y la
// galeria de HiggsfieldUI. `manual` = coste ya anotado (se puede corregir).
function costeRealFormHtml(manual, attrsBoton, claseBoton = "") {
  return `
    <div class="coste-real-form">
      <label class="visor-dato-k">${I18N.t("app.costeRealFormHtml.registrar_coste_real_usd")}</label>
      <div class="coste-real-fila">
        <input type="number" class="coste-real-input" min="0.01" step="any" inputmode="decimal" placeholder="${I18N.t("app.costeRealFormHtml.p_ej_0_72")}"
               value="${manual != null ? escapeHtml(manual) : ""}" aria-label="${I18N.t("app.costeRealFormHtml.coste_real_en_usd")}">
        <button type="button" class="mini-btn ${claseBoton}" ${attrsBoton}>${manual != null ? I18N.t("app.costeRealFormHtml.corregir") : I18N.t("app.costeRealFormHtml.guardar")}</button>
      </div>
      <p class="coste-real-nota">${manual != null
        ? I18N.t("app.costeRealFormHtml.anotado_a_mano_si_lo")
        : I18N.t("app.costeRealFormHtml.copialo_del_dashboard_de_higgsfield")}</p>
    </div>`;
}

// Valida el importe escrito; null (con aviso) si no sirve.
function leerCosteReal(input) {
  const valor = Number(String(input?.value || "").replace(",", "."));
  if (!Number.isFinite(valor) || valor <= 0) {
    avisar(I18N.t("app.leerCosteReal.escribe_el_coste_en_usd"));
    return null;
  }
  return valor;
}

// Antes de pintar Cine: estado de la key y coste por defecto de cada modelo.
let falSinSaldo = false;   // 1.33.4: si se sabe que fal no tiene saldo, el modelo por defecto sale de otro proveedor con saldo
// ¿El modelo solo se puede pedir a fal (sin equivalente en otro proveedor)? Con fal sin saldo, los selectores lo avisan ANTES de pulsar.
function modeloEsSoloFal(v) {
  if (!v || esModeloHiggsfield(v) || FAL_CON_PROVEEDOR_AUTO.includes(v) || v === MODELO_SEEDREAM_ID || MODELOS_VIDEO_BYTEDANCE.includes(v) || /^dola-seedream/.test(v) || /^vivix-/.test(v)) return false;
  if (/^openai\/gpt-image-2\.5\/(flare|sunburst)/.test(v)) return false;     // Flare/Sunburst 2.5 tienen respaldo en Higgsfield
  return PRECIOS_VIDEO[v] !== undefined || v.startsWith("fal-ai/") || v.startsWith("openai/") || v === MODELO_BARATO_ID || v === MODELO_PRO_ID;
}
window.modeloEsSoloFal = modeloEsSoloFal;
// Estado COMPARTIDO de los proveedores (1.33.4): ok · sin saldo (desde cuándo) · key rechazada · sin key. Lo marca la app al primer rechazo real y se quita con
// «Ya recargué», con una llamada que funciona o tras unas horas (ver core/estado_proveedores.py).
let estadoProveedores = [];
async function refrescarSaldoFal() {
  try {
    const corte = new AbortController();
    const temporizador = setTimeout(() => corte.abort(), 8000);     // 1.33.4: si el servidor no responde, se sigue con el último estado conocido
    try { estadoProveedores = (await (await fetch("/api/estado-proveedores", { signal: corte.signal })).json()).proveedores || estadoProveedores; }
    finally { clearTimeout(temporizador); }
    const fal = estadoProveedores.find((p) => p.id === "fal");
    falSinSaldo = !!fal && (fal.estado === "sin_saldo" || fal.estado === "key_invalida" || (typeof fal.saldo === "number" && fal.saldo < 0.5));
  } catch (e) { /* sin estado: se asume que hay saldo */ }
  window.FAL_SIN_SALDO = falSinSaldo;
  pintarEstadoProveedores();
}
const ICONO_ESTADO = { ok: "✅", sin_saldo: "⚠️", key_invalida: "⛔", sin_key: "—" };
function textoEstadoProveedor(p) {
  const cuando = p.desde ? new Date(p.desde).toLocaleString(I18N.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  if (p.aviso) return p.aviso;   // «aún no ha desbloqueado tu cuenta»: sigue rechazando justo después de «Ya recargué»
  if (p.estado === "sin_saldo") return I18N.t("app.estadoProveedores.sin_saldo", { cuando });
  if (p.estado === "key_invalida") return I18N.t("app.estadoProveedores.key_invalida", { cuando });
  if (p.estado === "sin_key") return I18N.t("app.estadoProveedores.sin_key");
  return typeof p.saldo === "number" ? I18N.t("app.estadoProveedores.ok_saldo", { saldo: fmtUsd(p.saldo) }) : I18N.t("app.estadoProveedores.ok");
}
function htmlEstadoProveedores() {
  return estadoProveedores.map((p) => `
    <div class="prov-fila prov-${p.estado}" title="${escapeHtml(p.detalle || p.recarga || "")}">
      <span class="prov-icono">${ICONO_ESTADO[p.estado] || ""}</span>
      <span class="prov-nombre">${escapeHtml(p.nombre)}</span>
      <span class="prov-texto${typeof p.saldo === "number" ? " prov-saldo" : ""}">${escapeHtml(textoEstadoProveedor(p))}</span>
      ${p.estado === "sin_saldo" || p.estado === "key_invalida" ? `<button type="button" class="mini-btn prov-recargue" data-ya-recargue="${escapeHtml(p.id)}">${I18N.t("app.estadoProveedores.ya_recargue")}</button>` : ""}
    </div>`).join("");
}
function pintarEstadoProveedores() {
  const html = htmlEstadoProveedores();
  const nav = document.getElementById("nav-proveedores");
  if (nav) nav.innerHTML = html;
  const aj = document.getElementById("ajustes-estado-proveedores");
  if (aj) aj.innerHTML = `<h3>${I18N.t("app.estadoProveedores.titulo")}</h3>${html}`;
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-ya-recargue]");
  if (!b) return;
  b.disabled = true;
  try { await fetch(`/api/estado-proveedores/${encodeURIComponent(b.dataset.yaRecargue)}/recargado`, { method: "POST" }); } catch (err) { /* se reintenta al refrescar */ }
  await refrescarSaldoFal();
  cargarAvisoMotorIA?.();
});
async function hgPrecargarCine() {
  try { hgEstadoCine = await fetchJson("/api/higgsfield/estado"); } catch (e) { /* sin estado: desactivados */ }
  await refrescarSaldoFal();
  const slugs = [...(hgEstadoCine.modelos_imagen || []), ...HG_SLUGS_VIDEO_CINE];
  await Promise.all(slugs.map(async (slug) => {
    try { hgCostesCine.set(slug, await costeHiggsfield(slug, hgParametrosPorDefecto(slug))); } catch (e) { /* desconocido */ }
  }));
}

// Parametros de un video de Higgsfield para estimar su coste: duracion,
// resolucion (si el modelo la admite) y los propios elegidos.
function parametrosVideoHiggsfield(select, duracion, resolucion) {
  const params = hgModeloRegistro(select.value)?.parametros || {};
  const p = { ...(hgExtrasDe(select) || {}) };
  if (Number(duracion)) p.duration = Number(duracion);
  if (params.resolution && resolucion && resolucion !== NO_APLICA) p.resolution = resolucion;
  return p;
}

function hgParametrosPorDefecto(slug) {
  const params = hgModeloRegistro(slug)?.parametros || {};
  const p = {};
  if (params.duration?.default != null) p.duration = params.duration.default;
  if (params.resolution?.default != null) p.resolution = params.resolution.default;
  // 1.33.4: el precio del desplegable de VÍDEO se calcula con las mismas condiciones que el panel «Animar» (5 s a 720p), no con el máximo del modelo (10 s a 1080p).
  if (HG_SLUGS_VIDEO_CINE.includes(slug)) {
    if (params.duration) p.duration = 5;
    if (params.resolution?.valores?.includes("720p")) p.resolution = "720p";
  }
  return p;
}

function hgOpcionCineHtml(slug, seleccionActual) {
  const m = hgModeloRegistro(slug);
  const coste = hgCostesCine.get(slug) || textoCosteHiggsfield(null);
  const sinKey = !hgEstadoCine.configurada;
  const noRec = m?.no_recomendado ? ` ⚠ ${I18N.t("app.hgOpcionCineHtml.no_recomendado")}` : "";   // 1.33.4: según las pruebas de Omar
  const etiqueta = I18N.t("app.hgOpcionCineHtml.higgsfield", { v: m ? m.titulo : slug, v2: sinKey ? I18N.t("app.hgOpcionCineHtml.falta_la_key", { donde: hgEstadoCine.donde }) : coste.corto }) + noRec;
  const datos = datosOpcion({ nombre: m ? m.titulo : slug, desc: (m?.no_recomendado ? m.no_recomendado + " " : "") + (sinKey ? I18N.t("app.datos.configura_la_key_en", { donde: hgEstadoCine.donde }) : coste.texto),
                              precio: coste.coste != null ? fmtUsd(coste.coste) : "?", real: coste.coste != null, etiquetas: [I18N.t("app.datos.higgsfield")] });
  return `<option value="${escapeHtml(slug)}" ${slug === seleccionActual && !sinKey ? "selected" : ""} ${sinKey ? "disabled" : ""} ${datos}>${escapeHtml(etiqueta)}</option>`;
}

// Selector de modelo de IMAGEN de Cine: los de siempre + grupo Higgsfield.
function opcionesModeloImagenCineHtml(seleccionActual = MODELO_SEEDREAM_ID) {
  if (seleccionActual === MODELO_BARATO_ID && falSinSaldo && hgEstadoCine.configurada) seleccionActual = MODELO_SEEDREAM_ID;   // el automático lo manda a Higgsfield
  const hg = hgSlugsSinDuplicados(hgEstadoCine.modelos_imagen || []).map((s) => hgOpcionCineHtml(s, seleccionActual)).join("");
  return opcionesModeloImagenHtml(seleccionActual) + (hg ? `<optgroup label="${I18N.t("app.opcionesModeloImagenCineHtml.higgsfield")}">${hg}</optgroup>` : "");
}

// Contenedor de parametros propios, justo despues de un <select> de modelo.
function hgExtrasHtml(tipo) {
  return `<span class="hg-extras" data-tipo="${tipo}"></span>`;
}

// Parametros que se muestran por modelo. Imagen: resolucion + extras. Video:
// solo los extras (duracion y resolucion ya tienen su campo en el panel).
function hgCamposVisibles(slug, tipo) {
  const params = hgModeloRegistro(slug)?.parametros || {};
  const fijos = new Set(["prompt", "negative_prompt", "duration", "resolution", "aspect_ratio", "seed"]);
  const campos = Object.entries(params).filter(([c, i]) => ["boolean", "enum", "integer"].includes(i.tipo) && !fijos.has(c));
  if (tipo === "imagen" && params.resolution) campos.unshift(["resolution", params.resolution]);
  if (tipo === "cobertura" && params.duration) campos.unshift(["duration", params.duration]);
  return campos;
}

// El selector visual (static/selector.js) mete su envoltorio justo despues
// del <select>: el contenedor de parametros se busca saltandolo.
function hgContenedorExtras(select) {
  let el = select?.nextElementSibling;
  while (el && !el.classList.contains("hg-extras") && el.tagName !== "SELECT") el = el.nextElementSibling;
  return el?.classList.contains("hg-extras") ? el : null;
}

function hgSelectDeExtras(cont) {
  let el = cont?.previousElementSibling;
  while (el && el.tagName !== "SELECT") el = el.previousElementSibling;
  return el;
}

function hgPintarExtras(select) {
  const cont = hgContenedorExtras(select);
  if (!cont) return;
  const slug = select.value;
  if (!esModeloHiggsfield(slug) || !hgModeloRegistro(slug)) { cont.innerHTML = ""; return; }
  const campos = hgCamposVisibles(slug, cont.dataset.tipo);
  cont.innerHTML = campos.map(([campo, info]) => {
    const etiqueta = { resolution: I18N.t("app.hgPintarExtras.resolucion"), duration: I18N.t("app.hgPintarExtras.duracion_s"), generate_audio: "audio", sound: "sonido", mode: "modo", shot_type: I18N.t("app.hgPintarExtras.tipo_de_plano") }[campo] || campo.replace(/_/g, " ");
    let control;
    if (info.tipo === "boolean") control = `<input type="checkbox" data-hg-campo="${campo}" ${info.default ? "checked" : ""}>`;
    else if (info.tipo === "enum") control = `<select data-hg-campo="${campo}">${info.valores.map((v) => `<option value="${escapeHtml(v)}" ${v === info.default ? "selected" : ""}>${escapeHtml(v)}</option>`).join("")}</select>`;
    else control = `<input type="number" step="any" data-hg-campo="${campo}" value="${info.default ?? ""}" ${info.min != null ? `min="${info.min}"` : ""} ${info.max != null ? `max="${info.max}"` : ""}>`;
    return `<label class="hg-extra">${escapeHtml(etiqueta)} ${control}</label>`;
  }).join("") || `<span class="ayuda-campo">${I18N.t("app.hgPintarExtras.sin_parametros_propios")}</span>`;
}

// {campo: valor} elegidos para el modelo de Higgsfield de `select`, o null.
function hgExtrasDe(select) {
  if (!select || !esModeloHiggsfield(select.value)) return null;
  const cont = hgContenedorExtras(select);
  if (!cont) return null;
  const valores = {};
  cont.querySelectorAll("[data-hg-campo]").forEach((el) => {
    const campo = el.dataset.hgCampo;
    if (el.type === "checkbox") valores[campo] = el.checked;
    else if (el.type === "number") { if (el.value !== "") valores[campo] = Number(el.value); }
    else valores[campo] = el.value;
  });
  return Object.keys(valores).length ? valores : null;
}

// Coste de una imagen con el modelo elegido (Higgsfield: estimado con su
// procedencia, null = desconocido).
function costeImagenCine(select) {
  const slug = select?.value;
  if (!esModeloImagenHiggsfield(slug)) return precioModeloImagen(slug);
  return hgCostesCine.get(slug)?.coste ?? null;
}

// Cualquier selector de modelo de Cine con su contenedor .hg-extras al lado:
// al cambiar el modelo se pintan sus parametros; al cambiar el modelo o un
// parametro se recalcula su coste (resolucion, duracion... lo cambian) y se
// relanza "change" en el selector (marcado) para que sus botones lo muestren.
document.addEventListener("change", (e) => {
  if (e.hgSoloCoste) return;
  let select = null;
  if (e.target.matches("select") && hgContenedorExtras(e.target)) {
    select = e.target;
    hgPintarExtras(select);
  } else if (e.target.closest(".hg-extras")) {
    select = hgSelectDeExtras(e.target.closest(".hg-extras"));
  }
  if (select && esModeloImagenHiggsfield(select.value) && hgContenedorExtras(select)?.dataset.tipo === "imagen") {
    hgRecalcularCoste(select);
  }
});

async function hgRecalcularCoste(select) {
  const slug = select.value;
  const parametros = { ...hgParametrosPorDefecto(slug), ...(hgExtrasDe(select) || {}) };
  hgCostesCine.set(slug, await costeHiggsfield(slug, parametros));
  const ev = new Event("change", { bubbles: true });
  ev.hgSoloCoste = true;
  select.dispatchEvent(ev);
}

// Resoluciones que el modelo realmente admite: la lista completa para un
// Seedance, la unica fija para un Kling (ver RESOLUCION_FIJA_KLING), o lo
// que declare el registro de Higgsfield (ver higgsfield_modelos.py) para
// un modelo de esa familia -- ["(no aplica)"] (deshabilita el select,
// mismo criterio que un Kling fijo) si el modelo no tiene "resolution" en
// su esquema real (p.ej. video-extend, que la hereda del video de origen).
// Valor interno de «no aplica» en los <select> de resolución (1.4.0: el texto
// visible se traduce; el valor no).
const NO_APLICA = /* i18n-no */ "(no aplica)";
// 1.33.7: resoluciones y duración válidas de cada modelo, CARGADAS del servidor (core/duraciones_video.py), no supuestas aquí.
let LIMITES_VIDEO = {};
async function cargarLimitesVideo() {
  try { LIMITES_VIDEO = await fetchJson("/api/modelos/video-limites"); } catch (e) { LIMITES_VIDEO = {}; }
}

// «720p» → 720; «4k» → 2160. null si no se entiende.
function numeroDeResolucion(r) {
  const m = /^(\d+(?:\.\d+)?)\s*(k|p)?$/i.exec(String(r || "").trim());
  return m ? Number(m[1]) * (m[2] && m[2].toLowerCase() === "k" ? 540 : 1) : null;
}

// La resolución válida MÁS CERCANA a `actual` (720p con [480p, 768p] → 768p). Si empatan, la mayor.
function resolucionMasCercana(actual, validas) {
  if (!validas || !validas.length) return actual;
  if (validas.includes(actual)) return actual;
  const n = numeroDeResolucion(actual);
  if (n == null) return validas[Math.floor(validas.length / 2)];
  return [...validas].sort((a, b) => (Math.abs(numeroDeResolucion(a) - n) - Math.abs(numeroDeResolucion(b) - n)) || (numeroDeResolucion(b) - numeroDeResolucion(a)))[0];
}

function limitesDuracionVideo(modelo) {
  return LIMITES_VIDEO[modelo]?.duracion || null;
}

// Ajusta la duración escrita en el panel «Animar» a lo que admite el modelo (el entero válido más cercano); conserva «auto» si el modelo lo admite.
function ajustarDuracionPanel(panel, modelo, { reiniciar = false } = {}) {
  const campo = panel?.querySelector(".campo-animar-duracion");
  const lim = limitesDuracionVideo(modelo);
  if (!campo || !lim) return;
  campo.min = lim.min;
  campo.max = lim.max;
  campo.title = I18N.t("app.planoCardHtml.cp_duracion_rango", { min: lim.min, max: lim.max });
  const v = String(campo.value || "").trim().toLowerCase();
  if (v === "auto" && lim.auto) return;
  const n = Math.round(Number(v));
  campo.value = String(reiniciar || !n ? lim.defecto : Math.max(lim.min, Math.min(lim.max, n)));
}

function resolucionesValidas(modelo) {
  const delServidor = LIMITES_VIDEO[modelo]?.resoluciones;
  if (delServidor && delServidor.length) return delServidor;
  if (esModeloHiggsfield(modelo)) {
    const info = hgModeloRegistro(modelo)?.parametros?.resolution;
    return info?.valores || [NO_APLICA];
  }
  if (RESOLUCION_FIJA_KLING[modelo]) return [RESOLUCION_FIJA_KLING[modelo]];
  if (RESOLUCIONES_SOLO_POST_GENERACION[modelo]) return RESOLUCIONES_SOLO_POST_GENERACION[modelo];
  const precio = PRECIOS_VIDEO[modelo];
  return precio && typeof precio === "object" ? Object.keys(precio) : ["720p"];
}

function precioVideoPorSegundo(modelo, resolucion) {
  const precio = PRECIOS_VIDEO[modelo];
  if (precio == null) return null;
  if (typeof precio === "number") return precio; // Kling: fijo, resolucion irrelevante
  return precio[resolucion] ?? precio["720p"] ?? null;
}

// Reconstruye las <option> de un <select> de resolucion segun lo que el
// modelo elegido admite de verdad -- para un Kling deja una sola opcion
// fija y deshabilita el select (nada que elegir); para un Seedance ofrece
// sus resoluciones validas, conservando `preferida` si sigue siendo valida.
function actualizarSelectResolucion(selectResolucion, modelo, preferida) {
  if (!selectResolucion) return;
  const validas = resolucionesValidas(modelo);
  const actual = preferida ?? selectResolucion.value;
  const seleccionada = validas.includes(actual) ? actual : resolucionMasCercana(actual, validas);      // la válida más cercana, no «la segunda»
  selectResolucion.innerHTML = validas.map((r) =>
    `<option value="${r}" ${r === seleccionada ? "selected" : ""}>${r === NO_APLICA ? I18N.t("app.actualizarSelectResolucion.no_aplica") : r}${RESOLUCION_FIJA_KLING[modelo] ? " (fija)" : ""}</option>`
  ).join("");
  selectResolucion.disabled = validas.length <= 1;
}

// Precios de imagen -- mismos numeros que costes.py (PRECIOS["imagen"]), no
// se consultan en vivo. PRO = fal-ai/nano-banana-pro (personajes.py); BARATO
// = fal-ai/nano-banana (ubicaciones.py, props.py, y AHORA cine.py por
// defecto -- antes era siempre PRO, ver app.py MODELO_IMAGEN_DEFAULT).
const PRECIO_IMAGEN_PRO = 0.15;
const PRECIO_IMAGEN_BARATO = 0.039;
// Seedream 5.0 Pro (bytedance/seedream/v5/pro/edit): nivel intermedio de
// calidad/precio en cine.py -- $0.0675/img confirmado en fal, SOLO si la
// salida queda <=1536x1536px (cine.py siempre lo llama a 864x1536 o
// 1536x864 segun orientacion, ver cine.py _SEEDREAM_DIMENSIONES).
const PRECIO_IMAGEN_SEEDREAM = 0.0675;
// dola-seedream-5-0-pro-260628, via ByteDance ModelArk directo (proveedor
// "byteplus", ver proveedores.py) -- mas barato que el mismo Seedream
// servido por fal (sin su markup). Solo se ofrece hoy en el selector de
// personajes (ver panelCrearHtml/selectorNRefsModeloSinteticoHtml): sus
// caras SI pasan el filtro de Seedance-ByteDance al animar, a diferencia
// de las generadas por fal.
const PRECIO_IMAGEN_SEEDREAM_BYTEPLUS = 0.045;
// Mismos strings que core.fal_utils.MODELO_BARATO/MODELO_SEEDREAM_PRO/
// MODELO_PRO/proveedores.BYTEPLUS_MODELO_SEEDREAM_5_PRO -- se mandan tal
// cual al backend y se guardan tal cual en toma.modelo.
const MODELO_BARATO_ID = "fal-ai/nano-banana";
const MODELO_SEEDREAM_ID = "bytedance/seedream/v5/pro";
const MODELO_PRO_ID = "fal-ai/nano-banana-pro";
const MODELO_SEEDREAM_BYTEPLUS_ID = "dola-seedream-5-0-pro-260628";
// FLUX.2 Flash (8-nov-2026): mismos datos que costes.py (estimación al alza: 2 MP de salida + 1 MP por referencia).
const MODELO_FLUX2_FLASH_ID = "fal-ai/flux-2/flash";
const PRECIO_IMAGEN_FLUX2_FLASH = 0.01;
const PRECIO_FLUX2_POR_REF = 0.005;
// Kling Image 4.0 (fal): precio a 2K más cada referencia, como costes.py.
const MODELO_KLING_IMAGEN_ID = "kling/v4/text-to-image";
const PRECIO_IMAGEN_KLING = 0.063;
const PRECIO_KLING_IMAGEN_POR_REF = 0.003;

// Precio de un modelo de imagen por su id -- unico lugar donde vive esta
// tabla en el frontend, para no repetir el if/else en cada sitio que
// recalcula costo en vivo. Default PRO: tomas viejas sin "modelo" grabado
// (de antes de que este selector existiera) siempre fueron generadas con
// nano-banana-pro, el unico modelo que existia entonces.
//
// `nRefs`/`proporcion` (1.0.8): GPT Image cobra cada imagen de referencia
// enviada (GPT Image 2 a alta fidelidad) y su precio depende del tamano; en
// el resto de modelos no cambian nada.
function precioModeloImagen(modeloId, nRefs = 0, proporcion = null) {
  if (esGptImage(modeloId)) return precioGptImage(modeloId, nRefs, proporcion);
  if (modeloId === MODELO_BARATO_ID) return PRECIO_IMAGEN_BARATO;
  if (modeloId === MODELO_FLUX2_FLASH_ID) return Math.round((PRECIO_IMAGEN_FLUX2_FLASH + PRECIO_FLUX2_POR_REF * Math.min(Math.max(nRefs, 0), 4)) * 10000) / 10000;
  if (modeloId === MODELO_SEEDREAM_ID) return PRECIO_IMAGEN_SEEDREAM;
  if (modeloId === MODELO_KLING_IMAGEN_ID) return Math.round((PRECIO_IMAGEN_KLING + PRECIO_KLING_IMAGEN_POR_REF * Math.min(Math.max(nRefs, 0), 10)) * 10000) / 10000;
  if (modeloId === MODELO_SEEDREAM_BYTEPLUS_ID) return PRECIO_IMAGEN_SEEDREAM_BYTEPLUS;
  // Higgsfield: coste estimado (medido o extrapolado); null = desconocido.
  if (esModeloImagenHiggsfield(modeloId)) return hgCostesCine.get(modeloId)?.coste ?? null;
  return PRECIO_IMAGEN_PRO;
}

// <option> comunes a TODOS los selectores de modelo de imagen para
// GENERAR PLANOS (select-modelo-escena, select-modelo-plano, y los de "+
// Añadir plano"/"Storyboard completo"/"Generar todo pendiente") -- unico
// lugar donde vive esta lista para no repetirla en cada sitio (Brief Q).
// Seedream-ByteDance (mismo modelo/precio que en selectorNRefsModeloSinteticoHtml
// para personajes) ya funciona para planos tal cual: cine.generar_plano
// (intocable) manda cualquier modelo que no sea MODELO_SEEDREAM_PRO a
// core.fal_utils.generar_imagenes, que delega en proveedores.generar_imagenes
// y esa rutea por PROVEEDOR_POR_MODELO al adaptador "byteplus" -- no hace
// falta tocar cine.py para que esto funcione (confirmado en Fase 0).
// Nombre corto de un modelo de imagen para textos (confirm(), etc.) --
// mismas etiquetas que opcionesModeloImagenHtml, sin el precio.
function etiquetaModeloImagen(modeloId) {
  if (esGptImage(modeloId)) return tituloGptImage(modeloId);
  if (modeloId === MODELO_BARATO_ID) return I18N.t("app.etiquetaModeloImagen.nano_banana_normal");
  if (modeloId === MODELO_FLUX2_FLASH_ID) return "FLUX.2 Flash";
  if (modeloId === MODELO_KLING_IMAGEN_ID) return "Kling Image 4.0";
  if (modeloId === MODELO_SEEDREAM_ID) return I18N.t("app.etiquetaModeloImagen.seedream_5_0_pro");
  if (modeloId === MODELO_SEEDREAM_BYTEPLUS_ID) return I18N.t("app.etiquetaModeloImagen.seedream_5_0_pro_bytedance");
  if (esModeloImagenHiggsfield(modeloId)) return I18N.t("app.etiquetaModeloImagen.higgsfield", { v: hgModeloRegistro(modeloId)?.titulo || modeloId, v2: hgCostesCine.get(modeloId)?.texto || I18N.t("app.etiquetaModeloImagen.coste_desconocido") });
  return I18N.t("app.etiquetaModeloImagen.nano_banana_pro");
}

// Atributos data-* de una <option> para el selector propio (static/selector.js):
// nombre en mono, descripcion apagada, precio como pastilla (ambar si es un
// coste real) y etiquetas pequenas. El texto de la <option> no cambia.
function datosOpcion({ nombre, desc, precio, real, etiquetas }) {
  const a = [`data-nombre="${escapeHtml(nombre)}"`];
  if (desc) a.push(`data-desc="${escapeHtml(desc)}"`);
  if (precio) a.push(`data-precio="${escapeHtml(precio)}"`);
  if (real) a.push('data-precio-real="1"');
  if (etiquetas && etiquetas.length) a.push(`data-etiquetas="${escapeHtml(etiquetas.join("|"))}"`);
  return a.join(" ");
}

function datosModeloImagen(id) {
  if (esGptImage(id)) {
    const { base, calidad } = gptSeparar(id);
    const g = GPT_IMAGE[base];
    const recomendado = GPT_IMAGE_RECOMENDADOS.includes(id);
    return datosOpcion({
      nombre: tituloGptImage(id),
      desc: I18N.t("app.datosModeloImagen.por_cada_referencia", { nota: g.nota, porRef: fmtUsdPrecio(g.porRef) }),
      precio: `${fmtUsdPrecio(precioGptImage(id))}/img`, real: true,
      etiquetas: ["fal", I18N.t("app.datosModeloImagen.openai"), ...(recomendado ? ["recomendado"] : []), ...(calidad === "low" ? ["borrador"] : [])],
    });
  }
  if (id === MODELO_FLUX2_FLASH_ID) return datosOpcion({ nombre: "FLUX.2 Flash", desc: I18N.t("app.datosModeloImagen.flux2_flash_desc", { porRef: fmtUsdPrecio(PRECIO_FLUX2_POR_REF) }), precio: `${fmtUsdPrecio(PRECIO_IMAGEN_FLUX2_FLASH)}/img`, real: true, etiquetas: ["fal", I18N.t("app.datosModeloImagen.estimado")] });
  if (id === MODELO_KLING_IMAGEN_ID) return datosOpcion({ nombre: "Kling Image 4.0", desc: I18N.t("app.datosModeloImagen.kling_imagen_desc", { porRef: fmtUsdPrecio(PRECIO_KLING_IMAGEN_POR_REF) }), precio: `${fmtUsdPrecio(PRECIO_IMAGEN_KLING)}/img`, real: true, etiquetas: ["fal"] });
  if (id === MODELO_BARATO_ID) return datosOpcion({ nombre: I18N.t("app.datosModeloImagen.normal"), desc: I18N.t("app.datosModeloImagen.nano_banana_el_mas_barato"), precio: I18N.t("app.datosModeloImagen.img", { PRECIO_IMAGEN_BARATO: PRECIO_IMAGEN_BARATO }), real: true, etiquetas: ["fal"] });
  if (id === MODELO_SEEDREAM_ID) return datosOpcion({ nombre: I18N.t("app.datosModeloImagen.seedream_5_0_pro"), desc: I18N.t("app.datosModeloImagen.calidad_intermedia"), precio: I18N.t("app.datosModeloImagen.img_2", { PRECIO_IMAGEN_SEEDREAM: PRECIO_IMAGEN_SEEDREAM }), real: true, etiquetas: [etiquetaProveedorDe(id, "fal")] });
  if (id === MODELO_SEEDREAM_BYTEPLUS_ID) return datosOpcion({ nombre: I18N.t("app.datosModeloImagen.seedream_5_0_pro"), desc: I18N.t("app.datosModeloImagen.directo_por_bytedance_sin_recargo"), precio: I18N.t("app.datosModeloImagen.img_3", { PRECIO_IMAGEN_SEEDREAM_BYTEPLUS: PRECIO_IMAGEN_SEEDREAM_BYTEPLUS }), real: true, etiquetas: [I18N.t("app.datosModeloImagen.bytedance")] });
  return datosOpcion({ nombre: I18N.t("app.datosModeloImagen.pro"), desc: I18N.t("app.datosModeloImagen.nano_banana_pro_el_de"), precio: I18N.t("app.datosModeloImagen.img_4", { PRECIO_IMAGEN_PRO: PRECIO_IMAGEN_PRO }), real: true, etiquetas: ["fal"] });
}

function opcionesModeloImagenHtml(seleccionActual = MODELO_SEEDREAM_ID) {
  const sel = (id) => (id === seleccionActual ? "selected" : "");
  const html = `
    <option value="${MODELO_FLUX2_FLASH_ID}" ${sel(MODELO_FLUX2_FLASH_ID)} ${datosModeloImagen(MODELO_FLUX2_FLASH_ID)}>${I18N.t("app.opcionesModeloImagenHtml.flux2_flash_img", { precio: fmtUsdPrecio(PRECIO_IMAGEN_FLUX2_FLASH) })}</option>
    <option value="${MODELO_BARATO_ID}" ${sel(MODELO_BARATO_ID)} ${datosModeloImagen(MODELO_BARATO_ID)}>${I18N.t("app.opcionesModeloImagenHtml.normal_img", { PRECIO_IMAGEN_BARATO: PRECIO_IMAGEN_BARATO })}</option>
    <option value="${MODELO_SEEDREAM_ID}" ${sel(MODELO_SEEDREAM_ID)} ${datosModeloImagen(MODELO_SEEDREAM_ID)}>${I18N.t("app.opcionesModeloImagenHtml.seedream_5_0_pro_img", { PRECIO_IMAGEN_SEEDREAM: PRECIO_IMAGEN_SEEDREAM })}</option>
    ${seleccionActual === MODELO_SEEDREAM_BYTEPLUS_ID ? `<option value="${MODELO_SEEDREAM_BYTEPLUS_ID}" selected ${datosModeloImagen(MODELO_SEEDREAM_BYTEPLUS_ID)}>${I18N.t("app.opcionesModeloImagenHtml.seedream_5_0_pro_bytedance", { PRECIO_IMAGEN_SEEDREAM_BYTEPLUS: PRECIO_IMAGEN_SEEDREAM_BYTEPLUS })}</option>` : ""}
    <option value="${MODELO_KLING_IMAGEN_ID}" ${sel(MODELO_KLING_IMAGEN_ID)} ${datosModeloImagen(MODELO_KLING_IMAGEN_ID)}>${I18N.t("app.opcionesModeloImagenHtml.kling_imagen_img", { precio: fmtUsdPrecio(PRECIO_IMAGEN_KLING) })}</option>
    <option value="${MODELO_PRO_ID}" ${sel(MODELO_PRO_ID)} ${datosModeloImagen(MODELO_PRO_ID)}>${I18N.t("app.opcionesModeloImagenHtml.pro_img", { PRECIO_IMAGEN_PRO: PRECIO_IMAGEN_PRO })}</option>
    ${opcionesGptImageHtml(seleccionActual)}`;
  return agruparOpcionesHtml("imagen", html);
}

// HTML de <option> sueltas -> agrupadas por gama (Económicos / Pro) con el orden del catálogo central.
function agruparOpcionesHtml(tipo, html, extra = "") {
  const tmp = document.createElement("select");
  tmp.innerHTML = html;
  const opciones = [...tmp.querySelectorAll("option")].map((o) => ({ id: o.value, html: o.outerHTML }));
  return agruparPorGama(tipo, opciones, extra);
}

// ── GPT Image (OpenAI via fal, misma FAL_KEY) — 1.0.8 ──────────────────────
// Mismos datos que core/gpt_image.py (tests/test_102_gpt_image.py comprueba
// que coinciden). La calidad va dentro del id: "openai/gpt-image-2:medium".
// precios: proporcion -> [low, medium, high] por imagen SIN referencias.
const GPT_25_PRECIOS = {
  "16:9": [0.00441, 0.01029, 0.03960], "9:16": [0.00474, 0.01029, 0.04116], "1:1": [0.00588, 0.01317, 0.05268],
  "4:3": [0.00402, 0.00903, 0.03612], "3:4": [0.00474, 0.01029, 0.04116], "3:2": [0.00588, 0.01317, 0.05268], "2:3": [0.00474, 0.01029, 0.04116],
};
const GPT_26_PRECIOS = {
  "16:9": [0.01851, 0.03138, 0.03945], "9:16": [0.01851, 0.03138, 0.03945], "1:1": [0.02469, 0.04347, 0.05268],
  "4:3": [0.01689, 0.02979, 0.03612], "3:4": [0.01992, 0.03396, 0.04116], "3:2": [0.02469, 0.04347, 0.05268], "2:3": [0.01992, 0.03396, 0.04116],
};
const GPT_IMAGE = {
  // GPT Image 2.6 (11-nov-2026): Flare (por defecto, rápida) y Sunburst (más control), mismo precio.
  "openai/gpt-image-2.6/flare": {
    titulo: "GPT Image 2.6 Flare", calidades: ["low", "medium", "high"], maxRefs: 16, porRef: 0.013, redondeo: false,
    nota: I18N.t("app.GPT_IMAGE.openai_26_flare"), precios: GPT_26_PRECIOS,
  },
  "openai/gpt-image-2.6/sunburst": {
    titulo: "GPT Image 2.6 Sunburst", calidades: ["low", "medium", "high"], maxRefs: 16, porRef: 0.013, redondeo: false,
    nota: I18N.t("app.GPT_IMAGE.openai_26_sunburst"), precios: GPT_26_PRECIOS,
  },
  // GPT Image 2.5 (1.0.10): Flare (rapida) y Sunburst (mas detalle fino), mismo precio.
  "openai/gpt-image-2.5/flare": {
    titulo: "GPT Image 2.5 Flare", calidades: ["low", "medium", "high"], maxRefs: 16, porRef: 0.013, redondeo: false,
    nota: I18N.t("app.GPT_IMAGE.openai_la_variante_rapida_de"), precios: GPT_25_PRECIOS,
  },
  "openai/gpt-image-2.5/sunburst": {
    titulo: "GPT Image 2.5 Sunburst", calidades: ["low", "medium", "high"], maxRefs: 16, porRef: 0.013, redondeo: false,
    nota: I18N.t("app.GPT_IMAGE.openai_gpt_image_2_5"), precios: GPT_25_PRECIOS,
  },
  "openai/gpt-image-2": {
    titulo: "GPT Image 2", calidades: ["low", "medium", "high"], maxRefs: 16, porRef: 0.013, redondeo: false,
    nota: I18N.t("app.GPT_IMAGE.openai_cobra_cada_referencia_a"),
    precios: {
      "16:9": [0.005, 0.040, 0.158], "9:16": [0.005, 0.042, 0.165], "1:1": [0.006, 0.053, 0.211],
      "4:3": [0.005, 0.037, 0.145], "3:4": [0.005, 0.042, 0.165], "3:2": [0.006, 0.053, 0.211], "2:3": [0.005, 0.042, 0.165],
    },
  },
  "fal-ai/gpt-image-1-mini": {
    titulo: "GPT Image 1 Mini", calidades: ["low", "medium"], maxRefs: 16, porRef: 0.001, redondeo: true,
    nota: I18N.t("app.GPT_IMAGE.la_opcion_barata_de_openai"),
    precios: {
      "1:1": [0.005, 0.011, 0.036], "16:9": [0.006, 0.015, 0.052], "4:3": [0.006, 0.015, 0.052], "3:2": [0.006, 0.015, 0.052],
      "9:16": [0.006, 0.015, 0.052], "3:4": [0.006, 0.015, 0.052], "2:3": [0.006, 0.015, 0.052],
    },
  },
};
const GPT_CALIDADES = ["low", "medium", "high"];
// Medium es la recomendada de cada familia con tres calidades (como core/gpt_image.RECOMENDADOS).
const GPT_IMAGE_RECOMENDADOS = ["openai/gpt-image-2.6/flare:medium", "openai/gpt-image-2.6/sunburst:medium", "openai/gpt-image-2.5/flare:medium", "openai/gpt-image-2.5/sunburst:medium", "openai/gpt-image-2:medium"];
const GPT_IMAGE_IDS = Object.entries(GPT_IMAGE).flatMap(([base, g]) => g.calidades.map((c) => `${base}:${c}`));

function gptSeparar(id) {
  if (typeof id !== "string" || !id.includes(":")) return null;
  const i = id.lastIndexOf(":");
  const base = id.slice(0, i);
  const calidad = id.slice(i + 1);
  return GPT_IMAGE[base] && GPT_IMAGE[base].calidades.includes(calidad) ? { base, calidad } : null;
}

function esGptImage(id) {
  return gptSeparar(id) !== null;
}

function tituloGptImage(id) {
  const { base, calidad } = gptSeparar(id);
  return `${GPT_IMAGE[base].titulo} · ${calidad}${GPT_IMAGE_RECOMENDADOS.includes(id) ? " (recomendado)" : ""}`;
}

// USD de UNA imagen: salida segun calidad y proporcion + cada referencia.
function precioGptImage(id, nRefs = 0, proporcion = null) {
  const { base, calidad } = gptSeparar(id);
  const g = GPT_IMAGE[base];
  const fila = g.precios[proporcion] || g.precios["16:9"];
  const total = fila[GPT_CALIDADES.indexOf(calidad)] + Math.max(0, Number(nRefs) || 0) * g.porRef;
  return g.redondeo ? Math.ceil(Math.round(total * 1e6) / 1e4) / 100 : Math.round(total * 1e5) / 1e5;
}

function opcionesGptImageHtml(seleccionActual) {
  const op = (id) => `<option value="${id}" ${id === seleccionActual ? "selected" : ""} ${datosModeloImagen(id)}>${I18N.t("app.op.img_ref", { v: escapeHtml(tituloGptImage(id)), v2: fmtUsdPrecio(precioGptImage(id)), porRef: fmtUsdPrecio(GPT_IMAGE[gptSeparar(id).base].porRef) })}</option>`;
  return GPT_IMAGE_IDS.map(op).join("");
}

// Maximo de imagenes de referencia de un modelo de imagen (null = sin limite
// documentado). Mismos datos que app.max_referencias_imagen (un test lo comprueba).
const MAX_REFS_MODELO_IMAGEN = { [MODELO_PRO_ID]: 14, [MODELO_SEEDREAM_ID]: 10, "alibaba/qwen-image-3/edit": 3, [MODELO_FLUX2_FLASH_ID]: 4, "kling/v4/text-to-image": 10 };
function maxRefsModeloImagen(id) {
  if (esGptImage(id)) return GPT_IMAGE[gptSeparar(id).base].maxRefs;
  return MAX_REFS_MODELO_IMAGEN[id] ?? null;
}

// Referencias de estilo del proyecto de animacion abierto en Cine (van
// delante de las demas y GPT Image tambien las cobra).
function refsEstiloCine() {
  return estiloProyectoActual?.tipo === "animacion" ? (estiloProyectoActual.refs || []).length : 0;
}

// Imagenes de referencia que lleva la imagen de un plano: personajes + props
// + su ubicacion (la propia o la de la escena) + estilo del proyecto.
function refsDePlano(p, escena) {
  const personajes = normalizarNombresJs(p?.personajes).length;
  const props = normalizarNombresJs(p?.props).length;
  const ubi = p?.ubicacion === "__sin_ubicacion__" ? null : (p?.ubicacion || escena?.ubicacion);
  return personajes + props + (ubi ? 1 : 0) + refsEstiloCine();
}

// Coste de una toma por plano de `planos` ([{p, e}]) con `modelo`: con GPT
// Image cuenta las referencias de cada plano; null si el precio se desconoce.
function costePlanosImagen(modelo, planos, proporcion = orientacionProyectoActual) {
  if (!esGptImage(modelo)) return porUnidad(planos.length, precioModeloImagen(modelo));
  return planos.reduce((acc, { p, e }) => acc + precioGptImage(modelo, refsDePlano(p, e), proporcion), 0);
}

// Planos de la galeria abierta de Cine (los ultimos datos cargados), para
// costes que dependen de cada plano. `claves`: ["escena/plano"] (null = todos).
// Seleccion de un selector de elementos aunque aun no haya terminado de
// cargar (entonces sus miniaturas todavia no estan pintadas): la de su estado
// o, si ni siquiera esta montado, la de su data-seleccion.
function seleccionElementos(nodo) {
  if (!nodo) return [];
  const api = window.SelectorElementos?.de(nodo);
  if (api) return api.valor();
  try { return JSON.parse(nodo.dataset.seleccion || "[]"); } catch (e) { return []; }
}

// Fija la seleccion de un selector de elementos (static/elementos.js), este o
// no montado ya (si no, la toma al montarse).
function fijarSeleccionElementos(nodo, nombres) {
  if (!nodo) return;
  const api = window.SelectorElementos?.de(nodo);
  if (api) api.fijar(nombres || []);
  else nodo.dataset.seleccion = JSON.stringify(nombres || []);
}

// Maximo de referencias del modelo de imagen en un formulario de plano
// (Plano unico, + Añadir plano, Editar plano, Generar imagen nueva): reparte
// el tope del modelo entre personajes y props, descontando la ubicacion y el
// estilo. Los selectores avisan y desactivan el resto si se supera.
function limitarRefsPlano(modelo, raiz) {
  if (!raiz) return;
  const selPers = raiz.querySelector('[data-elementos="personajes"]');
  const selProps = raiz.querySelector('[data-elementos="props"]');
  const ubi = raiz.querySelector('select[data-elementos="ubicaciones"]')?.value
    || raiz.querySelector('div[data-elementos="ubicaciones"] .miniatura-select.seleccionado')?.dataset.nombre;
  const tope = maxRefsModeloImagen(modelo);
  const n = (el) => (el ? el.querySelectorAll(".miniatura-select.seleccionado").length : 0);
  const fijas = (ubi && ubi !== "__sin_ubicacion__" ? 1 : 0) + refsEstiloCine();
  const motivo = tope ? I18N.t("app.limitarRefsPlano.admite_imagenes_de_referencia_en", { modelo: etiquetaModeloImagen(modelo), tope: tope }) : "";
  if (selPers) SelectorElementos.de(selPers)?.fijarMaximo(tope ? Math.max(0, tope - fijas - n(selProps)) : null, motivo);
  if (selProps) SelectorElementos.de(selProps)?.fijarMaximo(tope ? Math.max(0, tope - fijas - n(selPers)) : null, motivo);
}

// Coste de "Regenerar (toma nueva)" de una tarjeta de plano.
function costePlanoDeCard(card, modelo) {
  if (!esGptImage(modelo)) return precioModeloImagen(modelo);
  const [hit] = planosGaleria([`${card.dataset.escena}/${card.dataset.plano}`]);
  return precioModeloImagen(modelo, hit ? refsDePlano(hit.p, hit.e) : refsEstiloCine(), orientacionProyectoActual);
}

// Coste de "+ Añadir plano" con lo elegido en su formulario.
function costeAnadirPlano(seccion, modelo) {
  if (!esGptImage(modelo)) return precioModeloImagen(modelo);
  const sel = (c) => seccion.querySelectorAll(`${c} .miniatura-select.seleccionado`).length;
  const ubiSel = seccion.querySelector(".campo-anadir-ubicacion")?.value;
  const escena = (datosGaleriaCine?.escenas || []).find((e) => e.id === seccion.dataset.escena);
  const ubi = ubiSel === "__sin_ubicacion__" ? null : (ubiSel || escena?.ubicacion);
  return precioModeloImagen(modelo, sel(".campo-anadir-personajes") + sel(".campo-anadir-props") + (ubi ? 1 : 0) + refsEstiloCine(),
    orientacionProyectoActual);
}

// Coste de Plano unico con lo elegido en su formulario.
function costePlanoUnicoForm(modelo) {
  const c = cuerpoPlanoUnico();
  return precioModeloImagen(modelo, c.personajes.length + c.props.length + (c.ubicacion ? 1 : 0) + refsEstiloCine(),
    orientacionProyectoActual);
}

function actualizarCostePlanoUnico() {
  const boton = document.getElementById("btn-generar-plano");
  const select = document.getElementById("plano-modelo-select");
  if (boton && select && !boton.disabled) boton.innerHTML = botonCosteHtml(I18N.t("app.actualizarCostePlanoUnico.generar_plano"), costePlanoUnicoForm(select.value));
}

// Coste de un JSON de storyboard (Guion -> Storyboard / JSON directo).
function costeStoryboardJson(datos, modelo, proporcion = "16:9") {
  const planos = [];
  (datos?.escenas || []).forEach((e) => (e.planos || []).forEach((p) => planos.push({ p, e })));
  return costePlanosImagen(modelo, planos, proporcion);
}

function planosGaleria(claves = null, escenaId = null) {
  const lista = [];
  (datosGaleriaCine?.escenas || []).forEach((e) => (e.planos || []).forEach((p) => {
    if (escenaId && e.id !== escenaId) return;
    if (claves && !claves.includes(`${e.id}/${p.id}`)) return;
    lista.push({ p, e });
  }));
  return lista;
}
// personajes.py/ubicaciones.py/props.py bajaron su default a 1 ref
// (cine.generar_plano SOLO usa refs[0], generar mas es pagar por refs que
// nunca se usan) y su modelo default a Nano Banana normal (antes Pro fijo en
// personajes) -- estas constantes reflejan ESE default para que "coste
// estimado" de Guion->Secuencia no sobrestime.
const N_REFS_PERSONAJE = 1;
const N_REFS_UBICACION = 1;
const N_REFS_PROP = 1;
const COSTE_CREAR_PERSONAJE = N_REFS_PERSONAJE * PRECIO_IMAGEN_SEEDREAM;
const COSTE_CREAR_UBICACION = N_REFS_UBICACION * PRECIO_IMAGEN_SEEDREAM;
// Regenerar las referencias de un personaje/ubicacion/prop: el backend usa sus
// valores por defecto (1 referencia con el modelo barato).
const COSTE_REGENERAR_ELEMENTO = PRECIO_IMAGEN_SEEDREAM;
const COSTE_CREAR_PROP = N_REFS_PROP * PRECIO_IMAGEN_SEEDREAM;

function fmtUsd(valor) {
  // Por debajo de un centimo (GPT Image low) tres decimales, nunca "$0.00".
  return valor > 0 && valor < 0.01 ? `$${valor.toFixed(3)}` : `$${valor.toFixed(2)}`;
}

// Precio de tabla con todos sus decimales utiles ("$0.0044", "$0.013",
// "$0.158"), para las opciones de los selectores de modelo.
function fmtUsdPrecio(valor) {
  return `$${Number(valor.toFixed(valor < 0.1 ? 4 : 3))}`;
}

// Confirmacion de gasto con umbral (QA, hallazgo M4): "Pedir confirmación por
// encima de $X" en Ajustes (por defecto $0.50). Por debajo del umbral la
// accion se lanza sin dialogo (el precio ya se ve en el boton o junto a el);
// por encima, o con coste desconocido (null), SIEMPRE pregunta.
let umbralConfirmacion = 0.5;

async function cargarUmbralConfirmacion() {
  try {
    const data = await fetchJson("/api/ajustes/umbral-confirmacion");
    if (typeof data.umbral === "number") umbralConfirmacion = data.umbral;
  } catch (err) { /* se queda el valor por defecto */ }
}
cargarUmbralConfirmacion();

// `lote`: cuántos elementos se generan de una vez. Un lote (más de uno) se confirma SIEMPRE, aunque quede bajo el umbral (1.35.1).
async function confirmarGasto(mensaje, coste, proveedor = null, { lote = 0 } = {}) {
  const conocido = typeof coste === "number" && Number.isFinite(coste);
  // 1.0.14: en los lotes, si el coste supera el saldo conocido del proveedor,
  // se avisa siempre (aunque este por debajo del umbral de confirmacion).
  const aviso = proveedor && conocido ? await avisoSaldo(proveedor, coste) : "";
  const gasto = { tipo: "gasto" };
  if (aviso) return confirmarAccion(`${mensaje}\n\n${aviso}`, gasto);
  if (conocido && coste <= umbralConfirmacion && !(lote > 1)) return true;
  return confirmarAccion(conocido ? mensaje : I18N.t("app.confirmarGasto.coste_desconocido_no_se_puede", { mensaje: mensaje }), gasto);
}

// ── Saldo de los proveedores (1.0.14, GET /api/saldos) ──────────────────────
// Proveedor que cobra un modelo: Higgsfield (slug con "/"), ByteDance directo
// o fal (todo lo demas).
function proveedorDeModelo(modelo) {
  if (!modelo) return "fal";
  if (MODELOS_VIDEO_BYTEDANCE.includes(modelo) || /^dola-seedream/.test(modelo)) return "byteplus";
  if (/^(openai|fal-ai|bytedance\/seedream)\//.test(modelo)) return "fal";
  if (esModeloHiggsfield(modelo)) return "higgsfield";
  if (/^vivix-/.test(modelo)) return "vivix";
  return "fal";
}

// Texto de aviso si `coste` supera el saldo conocido de `proveedor` ("" si no).
async function avisoSaldo(proveedor, coste) {
  let s;
  try {
    s = await fetchJson(`/api/saldos/${encodeURIComponent(proveedor)}`);
  } catch (e) {
    return "";
  }
  if (typeof s.saldo !== "number" || !(coste > s.saldo)) return "";
  return ("" + I18N.t("app.avisoSaldo.saldo_insuficiente_tu_saldo_en", { nombre: s.nombre, saldo: fmtUsd(s.saldo), coste: fmtUsd(coste) }) + " ")
    + I18N.t("app.avisoSaldo.cuando_se_acabe_el_proveedor", { recarga: s.recarga });
}

// Coste de un video en $ (null si no se puede estimar: duracion "auto",
// modelo facturado por tokens o sin precio conocido).
function costeVideoEstimado(modelo, duracion, resolucion) {
  if (RESOLUCIONES_SOLO_POST_GENERACION[modelo]) return null;
  const porSegundo = precioVideoPorSegundo(modelo, resolucion);
  const segundos = Number(duracion);
  return porSegundo == null || !segundos || segundos <= 0 ? null : porSegundo * segundos;
}

// Coste guardado por los pintores de coste en vivo (data-coste): numero, o
// null si es desconocido o todavia no se calculo.
function costeDeElemento(el) {
  const v = el?.dataset?.coste;
  return v === undefined || v === "" ? null : Number(v);
}

function textoCosteGasto(coste) {
  return coste == null ? I18N.t("app.textoCosteGasto.coste_desconocido") : I18N.t("app.textoCosteGasto.coste_estimado_estimacion_no_un", { coste: fmtUsd(coste) });
}

// Contenido de un boton que GASTA: etiqueta + pildora con la cifra (sistema
// visual: .coste-boton dentro de .btn-gasto). Devuelve HTML -> usar con
// innerHTML. `costo` null/undefined = coste desconocido: pildora gris "$ ?".
// n x precio, o null si el precio es desconocido (Higgsfield sin muestras):
// sin esto n * null daba 0 y un coste desconocido se mostraba como $0.
function porUnidad(n, precio) {
  return precio == null ? null : n * precio;
}

function botonCosteHtml(etiqueta, costo) {
  const pildora = costo == null
    ? `<span class="coste-boton pill-coste-desconocido">$ ?</span>`
    : `<span class="coste-boton">${fmtUsd(costo)}</span>`;
  return `${etiqueta} ${pildora}`;
}

// Pinta un texto de coste en un elemento: la cifra REAL ($x.xx) en ambar, el
// resto en gris (las cifras reales son lo unico ajeno a un boton que lleva
// ambar). El texto lo genera el propio codigo, no el usuario.
function pintarCoste(el, texto) {
  el.innerHTML = String(texto).replace(/~?\$\d+(?:\.\d+)?/g, (m) => `<span class="cifra-real">${m}</span>`);
}

// Orientacion: SIEMPRE a nivel PROYECTO (ver secuencia_cine.py / app.py
// ORIENTACIONES_VALIDAS) -- nunca por plano, para que un mismo reel no
// mezcle vertical/horizontal. Este selector se usa en los dos puntos donde
// se fija la orientacion de un proyecto entero: "Guardar secuencia" (Guion
// -> Secuencia) y "Generar storyboard completo" (JSON directo).
// 1.33.3: la última orientación usada es el valor por defecto de los proyectos nuevos y del formulario de guion.
const CLAVE_ORIENTACION = "fui.orientacion";
function orientacionRecordada() {
  try { const v = localStorage.getItem(CLAVE_ORIENTACION); if (["16:9", "9:16", "1:1"].includes(v)) return v; } catch (err) { /* sin almacenamiento */ }
  return "16:9";
}
function recordarOrientacion(valor) {
  try { if (["16:9", "9:16", "1:1"].includes(valor)) localStorage.setItem(CLAVE_ORIENTACION, valor); } catch (err) { /* sin almacenamiento */ }
}
// Mismas reglas que guion.detectar_orientacion (Python): una proporción escrita gana a lo genérico (vertical, reel, TikTok, Shorts…).
function detectarOrientacionGuion(texto) {
  const t = String(texto || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const explicitas = [["9:16", /(?<!\d)9\s?[:/x]\s?16(?!\d)/], ["16:9", /(?<!\d)16\s?[:/x]\s?9(?!\d)/], ["1:1", /(?<!\d)1\s?[:/x]\s?1(?!\d)/]]
    .map(([o, rx]) => [t.search(rx), o]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0]);
  if (explicitas.length) return explicitas[0][1];
  const genericas = [["9:16", /\bvertical(es)?\b|\bportrait\b|\breels?\b|\btik ?tok\b|\bshorts?\b|\bstories\b|\bhistorias de instagram\b/],
    ["16:9", /\bhorizontal(es)?\b|\bapaisado\b|\bwidescreen\b|\blandscape\b|\byoutube largo\b/], ["1:1", /\bcuadrad[oa]\b|\bsquare\b/]]
    .map(([o, rx]) => [t.search(rx), o]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0]);
  return genericas.length ? genericas[0][1] : null;
}

function orientacionSelectorHtml(idSelect, valorInicial = orientacionRecordada()) {
  // Etiqueta arriba, control debajo y la aclaracion como texto de ayuda
  // apagado bajo el control (antes iba entre parentesis en la propia etiqueta).
  return `
    <div class="campo-orientacion">
      <label for="${idSelect}">${I18N.t("app.orientacionSelectorHtml.orientacion_del_proyecto")}</label>
      <select id="${idSelect}">
        <option value="16:9" ${valorInicial === "16:9" ? "selected" : ""}>${I18N.t("app.orientacionSelectorHtml.horizontal_16_9")}</option>
        <option value="9:16" ${valorInicial === "9:16" ? "selected" : ""}>${I18N.t("app.orientacionSelectorHtml.vertical_9_16_reels")}</option>
        <option value="1:1" ${valorInicial === "1:1" ? "selected" : ""}>${I18N.t("app.orientacionSelectorHtml.cuadrado_1_1")}</option>
      </select>
      <p class="ayuda-campo">${I18N.t("app.orientacionSelectorHtml.todo_el_reel_sale_en")}</p>
    </div>`;
}

// Aplana un campo "personajes"/"props" de un plano (string, string con
// comas, o lista) a una lista de nombres -- misma logica que
// core... _normalizar_valores de app.py / _nombres_normalizados de guion.py,
// reimplementada aqui para poder recalcular recursos faltantes/coste en el
// navegador sin ida y vuelta al servidor cada vez que se edita el JSON.
function normalizarNombresJs(valor) {
  if (valor == null) return [];
  const items = typeof valor === "string" ? [valor] : Array.isArray(valor) ? valor : [];
  const resultado = [];
  items.forEach((item) => {
    if (typeof item === "string") {
      item.split(",").map((x) => x.trim()).filter(Boolean).forEach((x) => resultado.push(x));
    }
  });
  return resultado;
}

function resumenSecuencia(secuencia) {
  const escenas = Array.isArray(secuencia?.escenas) ? secuencia.escenas : [];
  let totalPlanos = 0;
  const personajesUsados = new Set();
  const ubicacionesUsadas = new Set();
  const propsUsados = new Set();
  escenas.forEach((e) => {
    if (e?.ubicacion) ubicacionesUsadas.add(String(e.ubicacion).trim());
    (e?.planos || []).forEach((p) => {
      totalPlanos += 1;
      normalizarNombresJs(p?.personajes).forEach((n) => personajesUsados.add(n));
      normalizarNombresJs(p?.props).forEach((n) => propsUsados.add(n));
    });
  });
  return { totalEscenas: escenas.length, totalPlanos, personajesUsados, ubicacionesUsadas, propsUsados };
}

async function calcularFaltantesYCoste(secuencia) {
  const [personajesList, ubicacionesList, propsList] = await Promise.all([
    obtenerPersonajes(), obtenerUbicaciones(), obtenerProps(),
  ]);
  const existentesPersonajes = new Set(personajesList.map((p) => p.nombre));
  const existentesUbicaciones = new Set(ubicacionesList.map((u) => u.nombre));
  const existentesProps = new Set(propsList.map((p) => p.nombre));

  const resumen = resumenSecuencia(secuencia);
  const faltantes = {
    personajes_faltantes: [...resumen.personajesUsados].filter((n) => !existentesPersonajes.has(n)).sort(),
    ubicaciones_faltantes: [...resumen.ubicacionesUsadas].filter((n) => !existentesUbicaciones.has(n)).sort(),
    props_faltantes: [...resumen.propsUsados].filter((n) => !existentesProps.has(n)).sort(),
  };

  const costeFaltantes =
    faltantes.personajes_faltantes.length * COSTE_CREAR_PERSONAJE +
    faltantes.ubicaciones_faltantes.length * COSTE_CREAR_UBICACION +
    faltantes.props_faltantes.length * COSTE_CREAR_PROP;
  const costePlanos = resumen.totalPlanos * PRECIO_IMAGEN_SEEDREAM;

  return {
    resumen, faltantes,
    coste: { planos: costePlanos, recursos_faltantes: costeFaltantes, total: costePlanos + costeFaltantes },
  };
}

function setActiveNav(vista) {
  navBtns.forEach((b) => b.classList.toggle("active", b.dataset.vista === vista));
  actualizarTopbar(vista);
  if (typeof pintarModo === "function") pintarModo();
}

// Cabecera de seccion (barra superior): migas "GRUPO / SECCIÓN" y titulo,
// tomados del propio menu lateral para que nunca se desincronicen.
function actualizarTopbar(vista) {
  const btn = [...navBtns].find((b) => b.dataset.vista === vista);
  const crumb = document.getElementById("topbar-crumb");
  const titulo = document.getElementById("topbar-titulo");
  if (!btn || !crumb || !titulo) return;
  const grupo = btn.closest(".nav-grupo")?.querySelector(".nav-grupo-titulo")?.textContent.trim() || "";
  const nombre = btn.querySelector(".nav-txt")?.textContent.trim() || btn.title || vista;
  crumb.textContent = `${grupo} / ${nombre}`.toUpperCase();
  titulo.textContent = nombre;
}

function escapeHtml(texto) {
  const div = document.createElement("div");
  div.textContent = texto ?? "";
  return div.innerHTML;
}

// Valor JSON para un atributo entre comillas dobles (escapeHtml no escapa
// las comillas: un data-seleccion='["ana"]' se cortaba en la primera).
function atributoJson(valor) {
  return JSON.stringify(valor).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
}

// ──────────────────────────────────────────────
// Marca de modelo (Fase 4, Brief AD, parte A): etiqueta visible en cada
// tarjeta de galeria con modelo/proveedor/resolucion/duracion/audio/coste,
// y helpers de filtro por modelo -- compartidos por las 8 secciones que
// muestran resultados generados (Cine, Marketing, Personajes, Ubicaciones,
// Props, Externa, Editar video). `meta` es cualquier objeto con
// esas mismas claves (el backend ya las expone asi en todos lados, con
// "modelo desconocido" -- metadata_tomas.MODELO_DESCONOCIDO -- para
// resultados de antes de este brief, nunca inventado).
const MODELO_DESCONOCIDO = I18N.t("app.global.modelo_desconocido");

// Etiqueta de un proveedor tal como la muestra el chip: en MAYUSCULAS.
const PROVEEDOR_ETIQUETA = { byteplus: I18N.t("app.PROVEEDOR_ETIQUETA.bytedance") };
function etiquetaProveedor(proveedor) {
  return PROVEEDOR_ETIQUETA[proveedor] || String(proveedor).toUpperCase();
}

// Chip "PROVEEDOR · modelo" (sistema visual): el proveedor en MAYUSCULAS y
// negrita, el modelo en minusculas y peso normal, para distinguirlos sin
// leer la etiqueta entera -- clave para separar modelos homonimos de
// proveedores distintos (p.ej. seedance en fal vs ByteDance vs Higgsfield).
// Sin proveedor conocido (tomas viejas) muestra solo el modelo; sin modelo,
// "modelo desconocido" con borde discontinuo. El detalle (resolucion,
// duracion, audio, coste) queda en el tooltip.
function marcaModeloHtml(meta, { siempre = false } = {}) {
  if (!meta) return siempre ? `<span class="badge-modelo badge-modelo-desconocido">${I18N.t("app.marcaModeloHtml.modelo_no_registrado")}</span>` : "";
  if (!meta.modelo && !meta.proveedor && !siempre) return "";
  const modelo = meta.modelo || MODELO_DESCONOCIDO;
  const desconocido = modelo === MODELO_DESCONOCIDO;
  const partes = [];
  if (meta.proveedor) partes.push(etiquetaProveedor(meta.proveedor));
  partes.push(modelo);
  if (meta.resolucion) partes.push(meta.resolucion);
  if (meta.duracion != null) partes.push(`${meta.duracion}s`);
  if (meta.audio === true) partes.push(I18N.t("app.marcaModeloHtml.con_audio"));
  if (meta.audio === false) partes.push(I18N.t("app.marcaModeloHtml.sin_audio"));
  if (meta.coste_estimado != null) partes.push(`~${fmtUsd(meta.coste_estimado)}`);
  const clase = `badge-modelo${desconocido ? " badge-modelo-desconocido" : ""}`;
  const contenido = desconocido || !meta.proveedor
    ? escapeHtml(desconocido ? I18N.t("app.marcaModeloHtml.modelo_no_registrado") : modelo)
    : `<span class="modelo-prov">${escapeHtml(etiquetaProveedor(meta.proveedor))}</span><span class="modelo-sep">·</span><span class="modelo-nombre">${escapeHtml(modelo)}</span>`;
  return `<span class="${clase}" title="${escapeHtml(partes.join(" · "))}">${contenido}</span>`;
}

// Arma un <select> de filtro por modelo a partir de una lista de resultados
// (cada uno con `.modelo`, o MODELO_DESCONOCIDO si falta) -- opciones
// ordenadas alfabeticamente, "Todos los modelos" primero. `onChange(valor)`
// se llama con el modelo elegido ("" = todos).
function filtroModeloHtml(idSelect, resultados) {
  const modelos = [...new Set(resultados.map((r) => r.modelo || MODELO_DESCONOCIDO))].sort();
  if (modelos.length <= 1) return "";
  return `
    <label class="filtro-modelo-label">${I18N.t("app.filtroModeloHtml.filtrar_por_modelo")}
      <select id="${idSelect}">
        <option value="">${I18N.t("app.filtroModeloHtml.todos_los_modelos", { length: resultados.length })}</option>
        ${modelos.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("")}
      </select>
    </label>`;
}

// Conecta un <select> de filtroModeloHtml: oculta/muestra los elementos de
// `contenedor` que matcheen el selector `selectorItem` segun su
// `data-modelo-filtro` (atributo que cada card debe llevar, ver callers).
function conectarFiltroModelo(idSelect, contenedor, selectorItem) {
  const sel = document.getElementById(idSelect);
  if (!sel) return;
  sel.addEventListener("change", () => {
    const valor = sel.value;
    contenedor.querySelectorAll(selectorItem).forEach((el) => {
      el.classList.toggle("hidden", !!valor && el.dataset.modeloFiltro !== valor);
    });
  });
}

function badgeClase(estado) {
  return I18N.t("app.badgeClase.badge_badge", { v: estado || "pendiente" });
}

function parseDuracion(raw) {
  raw = (raw || "").trim();
  return raw === "auto" ? "auto" : (Number(raw) || 5);
}

async function obtenerLentes() {
  if (!lentesCache) {
    lentesCache = await fetchJson("/api/lentes");
  }
  return lentesCache;
}

async function obtenerProps() {
  if (!propsCache) {
    propsCache = await fetchJson("/api/props");
  }
  return propsCache;
}

async function obtenerPersonajes() {
  if (!personajesCache) {
    personajesCache = await fetchJson("/api/personajes");
  }
  return personajesCache;
}

async function obtenerUbicaciones() {
  if (!ubicacionesCache) {
    ubicacionesCache = await fetchJson("/api/ubicaciones");
  }
  return ubicacionesCache;
}

// Bibliotecas por proyecto (brief de animacion, Fase 2): personajes,
// ubicaciones y props llevan una etiqueta de proyecto opcional (vacia = global).
// El "proyecto activo" es el de Cine. En los selectores salen primero los del
// proyecto activo, luego los globales y al final los de otros proyectos, cada
// grupo con su encabezado (los nombres siguen siendo unicos en toda la app, asi
// que los de otros proyectos siguen siendo usables y no se ocultan).
// Selector «Proyecto» de Personajes, Ubicaciones y Props: la última opción crea un proyecto nuevo sin salir de la pantalla (antes solo se podía
// elegir entre los que ya existían). Un solo manejador delegado sirve a los formularios de creación y a las tarjetas.
const PROYECTO_NUEVO = "__nuevo_proyecto__";
document.addEventListener("focusin", (e) => {
  if (e.target.matches?.(".select-proyecto-elemento, .campo-proyecto-elemento") && e.target.value !== PROYECTO_NUEVO) e.target.dataset.previo = e.target.value;
});
document.addEventListener("change", async (e) => {
  const sel = e.target;
  if (!sel.matches?.(".select-proyecto-elemento, .campo-proyecto-elemento")) return;
  if (sel.value !== PROYECTO_NUEVO) { sel.dataset.previo = sel.value; return; }
  const volver = () => { sel.value = sel.dataset.previo || ""; sel.dispatchEvent(new Event("change", { bubbles: true })); };
  const nombre = (window.prompt(I18N.t("app.tarjetaConRefs.proyecto_nuevo_nombre")) || "").trim();
  if (!nombre) return volver();
  const vertical = window.confirm(I18N.t("app.tarjetaConRefs.proyecto_nuevo_vertical"));
  try {
    const r = await fetch("/api/proyectos", { method: "POST", headers: { "Content-Type": "application/json" },
                                               body: JSON.stringify({ proyecto: nombre, orientacion: vertical ? "9:16" : "16:9" }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
    document.querySelectorAll(".select-proyecto-elemento, .campo-proyecto-elemento").forEach((o) => {
      if (![...o.options].some((x) => x.value === d.proyecto)) {
        const op = new Option(d.proyecto, d.proyecto);
        o.add(op, [...o.options].find((x) => x.value === PROYECTO_NUEVO) || null);
      }
    });
    sel.value = d.proyecto;
    sel.dataset.previo = d.proyecto;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (err) {
    window.alert(I18N.t("app.tarjetaConRefs.proyecto_nuevo_error", { message: err.message }));
    volver();
  }
});

function proyectoActivoBibliotecas() {
  return cineProyecto && cineProyecto !== PROYECTO_SUELTOS ? cineProyecto : null;
}

function agruparElementosPorProyecto(elementos) {
  const activo = proyectoActivoBibliotecas();
  const delProyecto = activo ? elementos.filter((e) => e.proyecto === activo) : [];
  const globales = elementos.filter((e) => !e.proyecto);
  const otros = elementos.filter((e) => e.proyecto && e.proyecto !== activo);
  const grupos = [];
  if (delProyecto.length) grupos.push({ titulo: I18N.t("app.agruparElementosPorProyecto.del_proyecto", { activo: activo }), items: delProyecto });
  if (globales.length) grupos.push({ titulo: I18N.t("app.agruparElementosPorProyecto.globales"), items: globales });
  if (otros.length) grupos.push({ titulo: I18N.t("app.agruparElementosPorProyecto.de_otros_proyectos"), items: otros });
  return grupos;
}

// <option> de personajes/ubicaciones/props agrupadas por proyecto (con
// <optgroup> solo si hay mas de un grupo).
function opcionesElementosHtml(elementos, seleccionActual) {
  const opcion = (u) => `<option value="${escapeHtml(u.nombre)}" ${u.nombre === seleccionActual ? "selected" : ""}>${escapeHtml(u.nombre)}</option>`;
  const grupos = agruparElementosPorProyecto(elementos);
  if (grupos.length <= 1) return elementos.map(opcion).join("");
  return grupos.map((g) => `<optgroup label="${escapeHtml(g.titulo)}">${g.items.map(opcion).join("")}</optgroup>`).join("");
}

function opcionesLentesHtml(lentes, seleccionActual, etiquetaDefecto = I18N.t("app.opcionesLentesHtml.usar_el_de_la_escena")) {
  const base = `<option value="">${etiquetaDefecto}</option>`;
  return base + lentes.map((l) =>
    `<option value="${l.clave}" ${l.clave === seleccionActual ? "selected" : ""} ${datosOpcion({ nombre: l.clave, desc: l.frase })}>${l.clave} — ${escapeHtml(l.frase)}</option>`
  ).join("");
}

// seleccionActual: null/undefined = heredar de la escena, "__sin_ubicacion__"
// = sin ubicacion fija (solo texto libre), o el nombre de una ubicacion
// guardada. Usado tanto en "+ Añadir plano" como en el editor de plano.
function opcionesUbicacionHtml(ubicaciones, seleccionActual) {
  return `<option value="" ${!seleccionActual ? "selected" : ""}>${I18N.t("app.opcionesUbicacionHtml.usar_la_de_la_escena")}</option>` +
    `<option value="__sin_ubicacion__" ${seleccionActual === "__sin_ubicacion__" ? "selected" : ""}>${I18N.t("app.opcionesUbicacionHtml.sin_ubicacion_fija_solo_texto")}</option>` +
    opcionesElementosHtml(ubicaciones, seleccionActual);
}

// Familia de un modelo de video (encabezado de grupo del selector) y proveedor
// (mismo reparto que proveedores.PROVEEDOR_POR_MODELO: el resto va por fal).
function familiaModeloVideo(clave) {
  if (/^seedance/.test(clave)) return I18N.t("app.familiaModeloVideo.seedance");
  if (/^kling/.test(clave)) return I18N.t("app.familiaModeloVideo.kling");
  if (/^wan/.test(clave)) return I18N.t("app.familiaModeloVideo.wan");
  if (/^h3/.test(clave)) return I18N.t("app.familiaModeloVideo.minimax");
  if (/^happy-horse/.test(clave)) return I18N.t("app.familiaModeloVideo.happy_horse");
  return I18N.t("app.familiaModeloVideo.otros");
}
const MODELOS_VIDEO_BYTEDANCE = ["seedance-2-mini", "seedance-2-fast", "seedance-2-fast-ref", "seedance-2-ref", "seedance-2-5"];

// "nombre (etiqueta, etiqueta -- nota) — descripcion" -> { nombre, desc, tags }
function partirEtiquetaModelo(etiqueta) {
  let resto = etiqueta;
  let desc = "";
  let tags = [];
  const i = resto.indexOf(" — ");
  if (i > 0) { desc = resto.slice(i + 3).trim(); resto = resto.slice(0, i).trim(); }
  const m = resto.match(/^(\S+)\s*\(([^()]*)\)$/);
  if (m) {
    resto = m[1];
    const [t, nota] = m[2].split(" -- ");
    tags = t.split(",").map((x) => x.trim()).filter(Boolean);
    if (nota) desc = desc ? `${desc}. ${nota.trim()}` : nota.trim();
  }
  return { nombre: resto, desc, tags };
}

// ── Catálogo central de modelos (8-nov-2026; core/catalogo_modelos.py, inyectado en la página) ──
// Gama «economico»/«pro», precio de referencia, permisividad y promoción de cada modelo. Los selectores enseñan
// «Económicos» primero y «Pro» después, cada grupo del más barato al más caro (el orden ya viene del catálogo).
const CATALOGO_MODELOS = window.FILMMAKING_CATALOGO || {};
function entradaCatalogo(tipo, id) {
  return (CATALOGO_MODELOS[tipo] || []).find((e) => e.id === id) || null;
}
// Texto de la promoción de un modelo (o ""): «−30 % hasta el 15 nov.».
function textoPromoModelo(tipo, id) {
  const p = entradaCatalogo(tipo, id)?.promo;
  if (!p) return "";
  const hasta = new Date(`${p.hasta}T12:00:00`).toLocaleDateString(I18N.locale, { day: "numeric", month: "short" });
  return I18N.t("app.gama.promo", { descuento: p.descuento, hasta });
}
// opciones: [{id, html}] -> <optgroup> «Económicos» y «Pro». Lo que no esté en el catálogo va al final de «Pro».
function agruparPorGama(tipo, opciones, extra = "") {
  const orden = new Map((CATALOGO_MODELOS[tipo] || []).map((e, i) => [e.id, i]));
  const lista = [...opciones].sort((a, b) => (orden.get(a.id) ?? 1e6) - (orden.get(b.id) ?? 1e6));
  const eco = lista.filter((o) => entradaCatalogo(tipo, o.id)?.gama === "economico");
  const pro = lista.filter((o) => !eco.includes(o));
  const grupo = (clave, l) => (l.length ? `<optgroup label="${escapeHtml(I18N.t(clave))}">${l.map((o) => o.html).join("")}</optgroup>` : "");
  return grupo("app.gama.economicos", eco) + grupo("app.gama.pro", pro) + extra;
}

// 1.33.4: orden por FAMILIA (todos los Kling juntos, del mejor al peor), «Recomendados» arriba según las pruebas de Omar y ningún proveedor en los nombres.
const VIDEO_RECOMENDADOS = ["kling-video/v4.0/image-to-video", "kling-video/v4.0/reference-to-video", "kling-4", "bytedance/seedance-2.5/image-to-video",
  "seedance-2-5", "wan-3-i2v"];
// Por defecto (30-nov-2026, como core/modelos_defecto): Kling 4.0 en vídeo y Seedream 5.0 Pro en imagen. MiniMax H3 queda en «Más modelos».
const MODELO_VIDEO_DEF = "kling-4";
const VIDEO_BAJA_CALIDAD = ["h3-max", "h3-max-turbo"];
const KLING_ORDEN = ["kling-video/v4.0/image-to-video", "kling-video/v4.0/reference-to-video", "kling-4", "kling-v3-turbo-pro", "kling-v3-turbo-std", "kling-o3-pro",
  "kling-o3-pro-audio", "kling-video/o3/image-reference", "kling-video/v3.0-turbo/image-to-video"];
const VIDEO_FAMILIAS = [["Kling", /kling/i], ["Seedance", /seedance/i], ["Wan", /(^|\/)wan/i], ["MiniMax", /^h3|minimax|hailuo/i]];
const NO_RECOMENDADO_FAL = { "kling-v3-turbo-pro": "kling-video/v3.0-turbo/image-to-video", "kling-v3-turbo-std": "kling-video/v3.0-turbo/image-to-video",
  "kling-o3-pro": "kling-video/o3/image-reference", "kling-o3-pro-audio": "kling-video/o3/image-reference" };
const familiaVideoDe = (id) => (VIDEO_FAMILIAS.find(([, re]) => re.test(id)) || [I18N.t("app.hgOpcionesVideoCineHtml.otros")])[0];
function agruparVideoPorFamilia(items) {
  const orden = new Map((CATALOGO_MODELOS.video || []).map((e, i) => [e.id, i]));
  const rangoKling = (id) => { const i = KLING_ORDEN.indexOf(id); return i < 0 ? 50 : i; };
  const rec = VIDEO_RECOMENDADOS.map((id) => items.find((x) => x.id === id)).filter(Boolean);
  const grupos = new Map();
  const bajos = items.filter((x) => VIDEO_BAJA_CALIDAD.includes(x.id)).map((x) => ({ ...x,
    html: x.html.replace("</option>", ` · ${escapeHtml(I18N.t("app.gama.baja_calidad"))}</option>`) }));
  items.filter((x) => !rec.includes(x) && !VIDEO_BAJA_CALIDAD.includes(x.id)).forEach((x) => {
    const f = familiaVideoDe(x.id);
    if (!grupos.has(f)) grupos.set(f, []);
    grupos.get(f).push(x);
  });
  const nombres = [...VIDEO_FAMILIAS.map(([n]) => n), I18N.t("app.hgOpcionesVideoCineHtml.otros")].filter((n) => grupos.has(n));
  const ord = (n, l) => l.sort((a, b) => (n === "Kling" ? rangoKling(a.id) - rangoKling(b.id) : (orden.get(a.id) ?? 1e6) - (orden.get(b.id) ?? 1e6)));
  const g = (etiqueta, l) => (l.length ? `<optgroup label="${escapeHtml(etiqueta)}">${l.map((o) => o.html).join("")}</optgroup>` : "");
  return g(I18N.t("app.gama.recomendados"), rec) + nombres.map((n) => g(n, ord(n, grupos.get(n)))).join("") + g(I18N.t("app.gama.mas_modelos"), bajos);
}

// Modelo de vídeo por defecto: Kling 4.0; si fal no tiene saldo y Higgsfield está configurado, el de Higgsfield.
function modeloVideoPorDefecto(pedido) {
  return (pedido === MODELO_VIDEO_DEF && falSinSaldo && hgEstadoCine.configurada) ? "kling-video/v4.0/image-to-video" : pedido;
}

function opcionesModeloVideoHtml(seleccionActual) {
  seleccionActual = modeloVideoPorDefecto(seleccionActual);
  // Union de los modelos con precio-por-segundo (PRECIOS_VIDEO) y los que
  // solo se pueden costear DESPUES de generar (RESOLUCIONES_SOLO_POST_
  // GENERACION, ver comentario ahi) -- sin esto, un modelo como
  // "seedance-2-5" (sin entrada en PRECIOS_VIDEO a proposito) nunca
  // aparece en el selector.
  const claves = [...Object.keys(PRECIOS_VIDEO), ...Object.keys(RESOLUCIONES_SOLO_POST_GENERACION)];
  const opciones = [];
  claves.forEach((clave) => {
    const fija = RESOLUCION_FIJA_KLING[clave];
    let precio;
    let precioCorto;
    let real = true;
    if (RESOLUCIONES_SOLO_POST_GENERACION[clave]) {
      precio = I18N.t("app.opcionesModeloVideoHtml.precio_por_tokens_bytedance_solo");
      precioCorto = I18N.t("app.opcionesModeloVideoHtml.por_tokens");
      real = false;
    } else if (fija) {
      precio = `$${PRECIOS_VIDEO[clave]}/s`;
      precioCorto = precio;
    } else {
      // Resolucion de referencia para el precio mostrado en la lista: la
      // "720p" habitual si el modelo la tiene, si no la primera que admita
      // de verdad (p.ej. "h3-max", que solo admite 480p/768p) -- evita
      // mostrar "$undefined/s" para un modelo sin "720p" en su tabla.
      const tabla = PRECIOS_VIDEO[clave];
      const resRef = tabla["720p"] !== undefined ? "720p" : Object.keys(tabla)[0];
      precio = `$${tabla[resRef]}/s @${resRef}`;
      precioCorto = precio;
    }
    const etiqueta = ETIQUETAS_MODELO_VIDEO[clave] || clave;
    const varia = !(fija || RESOLUCIONES_SOLO_POST_GENERACION[clave]);
    const nota = varia ? (" " + I18N.t("app.opcionesModeloVideoHtml.varia_con_resolucion") + "") : "";
    const { desc, tags } = partirEtiquetaModelo(etiqueta);
    // Nombre legible (1.0.12); "(sin audio)"/"(con audio)" distinguen los dos Kling O3 Pro.
    const nombre = nombreModeloVideo(clave);
    const noRec = hgModeloRegistro(NO_RECOMENDADO_FAL[clave])?.no_recomendado || "";   // 1.33.4: Kling 3.0 Turbo y Kling O3 (pruebas de Omar)
    const promo = textoPromoModelo("video", clave);
    const audio = entradaCatalogo("video", clave)?.audio ? I18N.t("app.gama.con_audio") : "";
    const etiquetas = [...tags, ...(audio ? [audio] : []), ...(promo ? [promo] : []), ...(noRec ? [I18N.t("app.hgOpcionCineHtml.no_recomendado")] : [])];
    const datos = datosOpcion({ nombre, desc: (noRec ? noRec + " " : "") + desc, precio: precioCorto, real, etiquetas });
    const extra = [tags.join(", "), desc].filter(Boolean).join(" — ");
    const html = `<option value="${clave}" ${clave === seleccionActual ? "selected" : ""} ${datos}>${escapeHtml(nombre)}${extra ? ` (${escapeHtml(extra)})` : ""} — ${precio}${nota}${promo ? ` · ${escapeHtml(promo)}` : ""}</option>`;
    opciones.push({ id: clave, html });
  });
  hgSlugsSinDuplicados(HG_SLUGS_VIDEO_CINE).forEach((slug) => opciones.push({ id: slug, html: hgOpcionCineHtml(slug, seleccionActual) }));
  return agruparVideoPorFamilia(opciones);
}

function costoEstimadoTexto(modelo, duracion, resolucion) {
  // Modelos facturados por tokens en ByteDance (ver RESOLUCIONES_SOLO_POST_
  // GENERACION): no hay $/s que mostrar sin inventarlo -- mensaje honesto
  // en vez de dejar el espacio vacio (que podria leerse como "no calculo",
  // no como "no se puede saber todavia").
  if (RESOLUCIONES_SOLO_POST_GENERACION[modelo]) {
    return (" " + I18N.t("app.costoEstimadoTexto.precio_por_tokens_en_bytedance") + "");
  }
  const precioPorSegundo = precioVideoPorSegundo(modelo, resolucion);
  if (precioPorSegundo == null) return "";
  const segundos = Number(duracion);
  if (!segundos || segundos <= 0) return "";
  const oferta = /^vivix-/.test(modelo) ? ` · ${I18N.t("app.costoEstimadoTexto.oferta_vivix")}` : "";
  const total = precioPorSegundo * segundos;
  return ` (~$${total.toFixed(oferta && total < 0.1 ? 3 : 2)} a ${segundos}s${resolucion ? `, ${resolucion}` : ""})${oferta}`;
}

// ──────────────────────────────────────────────
// Panel "trabajos en curso": vive fuera de #main (ver templates/index.html)
// para sobrevivir a los refrescos de galeria, y muestra cada job lanzado
// por su cuenta (etiqueta + estado), independiente de que card/panel lo
// lanzo -- asi se puede ver el progreso de varios jobs en paralelo aunque
// otro job termine antes y dispare un refresco que reemplace su card.
// ──────────────────────────────────────────────
const jobsActivos = new Map(); // jobId -> { etiqueta, estado }
let jobsPanelColapsado = false;

function renderJobsActivos() {
  const cont = document.getElementById("jobs-panel");
  if (!cont) return;
  if (!jobsActivos.size) {
    cont.classList.add("hidden");
    cont.innerHTML = "";
    return;
  }
  cont.classList.remove("hidden");
  cont.classList.toggle("colapsado", jobsPanelColapsado);
  const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
  const items = [...jobsActivos.entries()].map(([jobId, j]) => {
    const t = j.inicio ? ` · ${mmss(Date.now() - j.inicio)}${j.estimadoMs ? ` ${I18N.t("trabajos.de_estimado", { min: Math.round(j.estimadoMs / 60000) })}` : ""}` : "";
    if (j.estado === "error") {
      return `<div class="job-chip job-chip-error" title="${escapeHtml(j.mensaje || "")}">
        <strong>${escapeHtml(j.etiqueta)}</strong> — ${I18N.t("trabajos.fallo")}: ${escapeHtml(String(j.mensaje || "").slice(0, 160))}
        <button type="button" class="mini-btn job-cerrar" data-job-cerrar="${escapeHtml(jobId)}" aria-label="${I18N.t("trabajos.cerrar")}">&times;</button></div>`;
    }
    if (j.estado === "ok") {
      return `<div class="job-chip job-chip-ok">${escapeHtml(j.etiqueta)} — ${I18N.t("trabajos.listo")}</div>`;
    }
    return `<div class="job-chip job-chip-${j.estado}" title="${escapeHtml(j.etiqueta)}">${escapeHtml(j.etiqueta)} — ${I18N.t("trabajos.en_curso")}${t}</div>`;
  }).join("");
  cont.innerHTML = `
    <div class="jobs-panel-header" data-accion="toggle-jobs-panel">${I18N.t("app.renderJobsActivos.trabajos_en_curso", { size: jobsActivos.size })}</div>
    <div class="jobs-panel-lista">${items}</div>`;
}

// El tiempo transcurrido de cada trabajo se actualiza cada segundo mientras haya alguno en curso.
setInterval(() => {
  if ([...jobsActivos.values()].some((j) => j.estado === "procesando")) renderJobsActivos();
}, 1000);

document.addEventListener("click", (e) => {
  const cerrar = e.target.closest("[data-job-cerrar]");
  if (cerrar) {
    jobsActivos.delete(cerrar.dataset.jobCerrar);
    renderJobsActivos();
    return;
  }
  if (e.target.closest("#jobs-panel .jobs-panel-header")) {
    jobsPanelColapsado = !jobsPanelColapsado;
    renderJobsActivos();
  }
});

// Al cargar la pagina, reconstruye el panel consultando los jobs que
// sigan "procesando" en el backend (el Map jobsActivos es solo del
// navegador y se vacia con cada F5, pero JOBS en el server no). Reusa
// esperarJob tal cual -- mismo polling/limpieza que un job recien lanzado.
async function reanudarJobsActivos() {
  let jobs = [];
  try {
    jobs = await fetchJson("/api/jobs");
  } catch (err) {
    return;
  }
  jobs.forEach((j) => {
    if (!jobsActivos.has(j.job_id)) esperarJob(j.job_id, j.etiqueta).catch(() => {});
  });
}

// Caja "SESION" de la barra lateral: gasto acumulado desde que arranco la app
// (GET /api/gasto/sesion, solo lectura, ver gasto.py). Suma SOLO lo que los
// metadatos registran como coste; lo que no trae cifra se muestra como "sin
// dato" en vez de contarse.
async function actualizarGastoSesion() {
  const valor = document.getElementById("gasto-sesion-valor");
  if (!valor) return;
  try {
    const d = await fetchJson("/api/gasto/sesion");
    valor.textContent = fmtUsd(d.total);
    const nota = document.getElementById("gasto-sesion-nota");
    if (nota) nota.textContent = d.sin_coste && d.con_coste ? I18N.t("app.actualizarGastoSesion.sin_dato", { sin_coste: d.sin_coste }) : "";
    const partes = [
      I18N.t("app.partes.gasto_acumulado_desde_que_arranco", { con_coste: d.con_coste }),
    ];
    if (d.sin_coste) {
      partes.push(
        I18N.t("app.actualizarGastoSesion.generacion_es_sin_dato_de", { sin_coste: d.sin_coste }) +
        (d.sin_coste_higgsfield ? (" " + I18N.t("app.actualizarGastoSesion.de_higgsfield_que_no_devuelve", { sin_coste_higgsfield: d.sin_coste_higgsfield }) + "") : "") + ".",
      );
    }
    partes.push(I18N.t("app.actualizarGastoSesion.incluye_la_creacion_de_personajes"));
    // 1.28.25: también el Asistente, el Editor con IA y el resto de la IA de texto (Claude por fal o Anthropic).
    if (d.ia_texto && d.ia_texto.llamadas) {
      partes.push(I18N.t("app.actualizarGastoSesion.incluye_ia_texto", { coste: fmtUsd(d.ia_texto.total), n: d.ia_texto.llamadas }));
    }
    const prov = Object.entries(d.por_proveedor || {}).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${fmtUsd(v)}`).join(" · ");
    if (prov) partes.push(I18N.t("app.actualizarGastoSesion.por_proveedor", { detalle: prov }));
    partes.push(I18N.t("app.actualizarGastoSesion.no_es_saldo"));   // UI-COST: SESIÓN no es un saldo
    const caja = document.getElementById("nav-sesion");
    if (caja) caja.title = partes.join(" ");
  } catch (err) { /* el contador es informativo: si falla, queda el ultimo valor */ }
}

// Polling de un job en background hasta que termine (ok/error). Devuelve
// el job completo (para leer job.resultado) o lanza con job.error.
// `etiqueta` (opcional) es solo para el panel de trabajos en curso.
function esperarJob(jobId, etiqueta = "", opciones = {}) {
  const inicio = Date.now();
  const estimadoMs = opciones.estimadoMs || 0;     // 1.33.4: Higgsfield tarda ~5 min por vídeo: se enseña el tiempo transcurrido y el estimado
  jobsActivos.set(jobId, { etiqueta: etiqueta || jobId, estado: "procesando", inicio, estimadoMs });
  renderJobsActivos();
  // Mientras el servidor se reinicia (StatReload) la consulta falla por red
  // o con 5xx: se sigue reintentando hasta REINICIO_TOLERADO_MS en vez de
  // dar el job por perdido -- el servidor lo retoma al arrancar (ver
  // core/jobs_persistentes.py). Un 404 si es definitivo.
  const REINICIO_TOLERADO_MS = 5 * 60 * 1000;
  let fallandoDesde = null;
  return new Promise((resolve, reject) => {
    const tick = async () => {
      if (window.Pestana && !window.Pestana.activa()) { setTimeout(tick, 2000); return; }   // 1.33.8: solo la pestaña que se mira consulta al motor
      try {
        let job;
        try {
          const r = await fetch(`/api/jobs/${jobId}`);
          if (r.status === 404) throw new Error(`/api/jobs/${jobId} -> 404`);
          if (!r.ok) throw Object.assign(new Error(`/api/jobs/${jobId} -> ${r.status}`), { reintentable: true });
          job = await r.json();
          fallandoDesde = null;
          if (job.estado === "procesando") {      // 1.36.6: «en cola en Higgsfield» no es un fallo
            const previo = jobsActivos.get(jobId) || {};
            jobsActivos.set(jobId, { ...previo, etiqueta: (etiqueta || jobId) + (job.aviso ? ` — ${job.aviso}` : ""), estado: "procesando", inicio, estimadoMs });
            renderJobsActivos();
          }
        } catch (err) {
          const reintentable = err.reintentable || err instanceof TypeError; // TypeError = fallo de red
          if (!reintentable) throw err;
          fallandoDesde ??= Date.now();
          if (Date.now() - fallandoDesde > REINICIO_TOLERADO_MS) throw err;
          jobsActivos.set(jobId, { etiqueta: etiqueta || jobId, estado: "procesando", inicio, estimadoMs });
          setTimeout(tick, 3000);
          return;
        }
        if (job.estado === "procesando") {
          setTimeout(tick, 2000);
        } else if (job.estado === "ok") {
          jobsActivos.set(jobId, { etiqueta: etiqueta || jobId, estado: "ok", inicio });
          renderJobsActivos();
          setTimeout(() => { if (jobsActivos.get(jobId)?.estado === "ok") { jobsActivos.delete(jobId); renderJobsActivos(); } }, 6000);
          actualizarGastoSesion();
          resolve(job);
        } else {
          // El error se queda en el panel (con el motivo) hasta que se cierre: nunca falla en silencio.
          jobsActivos.set(jobId, { etiqueta: etiqueta || jobId, estado: "error", inicio, mensaje: job.error || "" });
          refrescarSaldoFal();   // un rechazo de cuenta acaba de marcar el proveedor: la barra lateral lo refleja al momento
          renderJobsActivos();
          reject(new Error(job.error || I18N.t("app.tick.fallo_desconocido")));
        }
      } catch (err) {
        jobsActivos.delete(jobId);
        renderJobsActivos();
        reject(err);
      }
    };
    tick();
  });
}

// ──────────────────────────────────────────────
// Lightbox generico (imagenes y videos)
// ──────────────────────────────────────────────

function initLightbox() {
  const lightbox = document.getElementById("lightbox");
  const content = document.getElementById("lightbox-content");

  function abrir(url, tipo) {
    if (!url) return;
    content.innerHTML = (tipo === "video"
      ? `<video src="${url}" controls autoplay></video>`
      : `<img src="${url}">`)
      + `<div class="lightbox-acciones">${Compartir.botonHtml(url, { clase: "lightbox-compartir" })}${Montaje.botonHtml(url, { clase: "lightbox-montaje" })}${Lipsync.botonHtml(url, { clase: "lightbox-lipsync" })}${Reportar.botonHtml(url)}</div>`;
    lightbox.classList.remove("hidden");
  }

  function cerrar() {
    lightbox.classList.add("hidden");
    content.innerHTML = "";
  }

  document.addEventListener("click", (e) => {
    const trigger = e.target.closest(".lightbox-trigger");
    if (trigger) {
      abrir(trigger.dataset.lightboxUrl, trigger.dataset.lightboxTipo);
    }
  });

  document.getElementById("lightbox-close").addEventListener("click", cerrar);
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) cerrar();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") cerrar();
  });
}

// ──────────────────────────────────────────────
// Compartir (1.0.16): un solo componente para todos los resultados de imagen y
// vídeo. Envía el ARCHIVO (no un enlace) con la Web Share API nivel 2: pide
// nombre/MIME/tamaño a /api/compartir/info, descarga /api/compartir/archivo
// (misma sesión; nunca la URL del proveedor) y llama a navigator.share({files}).
// Sin soporte de archivos (Firefox de escritorio, HTTP sin HTTPS...): menú de
// respaldo con Descargar y, para imágenes, Copiar al portapapeles (en PNG).
//
//   Compartir.botonHtml(url)  -> botón «Compartir» para paneles (visor, lightbox)
//   Las miniaturas de /media/salidas/ de cualquier sección reciben solas un
//   botón flotante (MutationObserver): las vistas no tienen que hacer nada.
// ──────────────────────────────────────────────

const Compartir = (() => {
  const SIN_SOPORTE = I18N.t("app.Compartir.este_navegador_no_permite_compartir");
  // Miniaturas que NO llevan botón flotante: entradas (selectores, referencias),
  // tiras de miniaturas y los propios visores (que ya lo tienen en su panel).
  const EXCLUIR = "#visor, #lightbox, .dlg-velo, .vmini, .toma-mini, .miniatura-select, .fi-elegida, .ei-ref-fila, "
    + ".ei-origen-card, .prompt-ref, .estilo-refs, .resol-thumb, .sel-elem-marco, .cont-resumen-inicio, [data-sin-compartir]";
  const ICONO = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>`;
  const botonDe = new WeakMap(); // <img>/<video> decorado -> su botón flotante

  const limpiar = (url) => String(url || "").split("#")[0];
  const apiUrl = (ruta, url) => `/api/compartir/${ruta}?url=${encodeURIComponent(limpiar(url))}`;
  const fmtMb = (bytes) => I18N.t("app.fmtMb.mb", { v: (bytes / 1048576).toLocaleString(I18N.locale, { maximumFractionDigits: bytes < 10 * 1048576 ? 1 : 0 }) });

  function botonHtml(url, { clase = "" } = {}) {
    const limpia = limpiar(url);
    if (!limpia.startsWith("/media/")) return "";
    return `<button type="button" class="mini-btn btn-compartir ${clase}" data-compartir-url="${escapeHtml(limpia)}">${I18N.t("app.botonHtml.compartir")}</button>`;
  }

  async function pedirJson(url) {
    const r = await fetch(url);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.detail || I18N.t("app.pedirJson.http", { status: r.status }));
    return data;
  }

  function admiteArchivos(nombre, mime) {
    try {
      return typeof navigator.share === "function" && typeof navigator.canShare === "function"
        && navigator.canShare({ files: [new File([new Blob()], nombre, { type: mime })] });
    } catch (err) {
      return false;
    }
  }

  async function descargar(url, info) {
    const r = await fetch(apiUrl("archivo", url));
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || I18N.t("app.descargar.http", { status: r.status }));
    return new File([await r.blob()], info.nombre, { type: info.mime });
  }

  // 1.6.1: un vídeo que no es compatible con móviles y WhatsApp (HEVC, 4:4:4,
  // 10 bits, dimensiones impares...) se entrega convertido a H.264 yuv420p:
  // /api/compartir/info lo anuncia (convertir) y /api/compartir/archivo sirve
  // la copia cacheada. El original no se toca.
  const avisoConversion = (info) => I18N.t("app.Compartir.video_convertido", { formato: info.formato || "?" });
  const ES_VIDEO_MEDIA = /^\/media\/[^?#]*\.(mp4|mov|webm|m4v)([?#]|$)/i;

  // Enlaces «Descargar» de vídeo de cualquier sección (<a download href="/media/...">).
  async function descargarVideo(enlace) {
    if (enlace.dataset.ocupado) return;
    enlace.dataset.ocupado = "1";
    let destino = enlace.getAttribute("href");
    let nombre = enlace.getAttribute("download") || "";
    try {
      const info = await pedirJson(apiUrl("info", destino));
      if (info.convertir) {
        avisoBreve(avisoConversion(info));
        destino = apiUrl("archivo", destino);
        nombre = info.nombre;
      }
    } catch (err) {
      // Sin datos del servidor se descarga el original, como hasta ahora.
    } finally {
      delete enlace.dataset.ocupado;
    }
    const a = document.createElement("a");
    a.href = destino;
    a.download = nombre;
    a.hidden = true;
    a.dataset.directa = "1";   // UI-DESC: sin esto el manejador global de abajo interceptaba también este clic y no descargaba nada
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function aPng(blob) {
    if (blob.type === "image/png") return blob;
    const bmp = await createImageBitmap(blob);
    const lienzo = document.createElement("canvas");
    lienzo.width = bmp.width;
    lienzo.height = bmp.height;
    lienzo.getContext("2d").drawImage(bmp, 0, 0);
    return new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error(I18N.t("app.aPng.no_se_pudo_convertir_a")))), "image/png"));
  }

  const admiteCopiar = () => typeof ClipboardItem === "function" && typeof navigator.clipboard?.write === "function";

  async function copiarImagen(url, info, archivo) {
    const png = (archivo ? Promise.resolve(archivo) : descargar(url, info)).then(aPng);
    try {
      // Con la promesa dentro del ClipboardItem, Safari conserva el gesto del clic.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    } catch (err) {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": await png })]);
    }
  }

  // Menú de respaldo: Descargar siempre; Copiar solo imágenes y si el navegador lo permite.
  function menuRespaldo(url, info, { archivo = null, motivo = SIN_SOPORTE } = {}) {
    document.querySelector(".compartir-respaldo")?.remove();
    const velo = document.createElement("div");
    velo.className = "dlg-velo compartir-respaldo";
    const copiar = info.tipo === "imagen" && admiteCopiar();
    velo.innerHTML = `
      <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="compartir-respaldo-titulo">
        <div class="dlg-tag dlg-tag-aviso">${I18N.t("app.menuRespaldo.compartir")}</div>
        <h2 class="dlg-titulo" id="compartir-respaldo-titulo">${escapeHtml(info.nombre)}</h2>
        <div class="dlg-cuerpo">${escapeHtml(motivo)}${info.convertir ? `\n\n${escapeHtml(avisoConversion(info))}` : ""}</div>
        <p class="estado-linea compartir-estado" role="status"></p>
        <div class="dlg-acciones">
          <button type="button" class="dlg-btn dlg-btn-cancelar" data-respaldo="cerrar">${I18N.t("app.menuRespaldo.cerrar")}</button>
          ${copiar ? `<button type="button" class="dlg-btn dlg-btn-cancelar" data-respaldo="copiar">${I18N.t("app.menuRespaldo.copiar_imagen")}</button>` : ""}
          <a class="dlg-btn dlg-btn-ok" data-respaldo="descargar" href="${apiUrl("archivo", url)}" download="${escapeHtml(info.nombre)}">${I18N.t("app.menuRespaldo.descargar")}</a>
        </div>
      </div>`;
    const cerrar = () => {
      document.removeEventListener("keydown", teclado, true);
      velo.remove();
    };
    const teclado = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrar(); }
    };
    document.addEventListener("keydown", teclado, true);
    velo.addEventListener("mousedown", (e) => { if (e.target === velo) cerrar(); });
    velo.addEventListener("click", async (e) => {
      const accion = e.target.closest("[data-respaldo]")?.dataset.respaldo;
      if (accion === "cerrar") cerrar();
      if (accion === "descargar") setTimeout(cerrar, 0);
      if (accion !== "copiar") return;
      const estado = velo.querySelector(".compartir-estado");
      try {
        await copiarImagen(url, info, archivo);
        cerrar();
        avisoBreve(I18N.t("app.menuRespaldo.imagen_copiada_al_portapapeles_pegala"));
      } catch (err) {
        estado.textContent = I18N.t("app.menuRespaldo.no_se_pudo_copiar_la", { message: err.message });
      }
    });
    document.body.appendChild(velo);
    velo.querySelector('[data-respaldo="descargar"]').focus();
  }

  async function enviar(url, info, archivo, reintento = false) {
    try {
      await navigator.share({ files: [archivo], title: info.nombre });
    } catch (err) {
      if (err?.name === "AbortError") return; // el usuario cerró la hoja de compartir: no es un error
      if (err?.name === "NotAllowedError" && !reintento) {
        // El navegador exige un toque reciente y descargar un vídeo grande puede
        // tardar más que ese margen: el archivo ya está listo, basta otro toque.
        const otraVez = await confirmarAccion("", {
          titulo: I18N.t("app.enviar.archivo_listo_para_compartir"), cuerpo: info.nombre, confirmar: I18N.t("app.enviar.compartir"), tipo: "neutro",
        });
        if (otraVez) return enviar(url, info, archivo, true);
        return;
      }
      menuRespaldo(url, info, { archivo, motivo: I18N.t("app.enviar.el_navegador_no_pudo_compartir", { v: err?.message || err }) });
    }
  }

  async function compartir(boton) {
    if (boton.disabled) return;
    const url = boton.dataset.compartirUrl;
    const contenido = boton.innerHTML;
    boton.disabled = true;
    boton.classList.add("ocupado");
    if (!boton.classList.contains("btn-compartir-flotante")) boton.textContent = I18N.t("app.compartir.preparando");
    try {
      const info = await pedirJson(apiUrl("info", url));
      if (!admiteArchivos(info.nombre, info.mime)) return menuRespaldo(url, info);
      if (info.tamano > info.umbral_mb * 1048576) {
        const seguir = await confirmarAccion("", {
          titulo: I18N.t("app.compartir.compartir_un_de", { v: info.tipo === "video" ? I18N.t("app.compartir.video") : "archivo", tamano: fmtMb(info.tamano) }),
          cuerpo: I18N.t("app.compartir.supera_el_aviso_de_muchas", { v: fmtMb(info.umbral_mb * 1048576) }),
          confirmar: I18N.t("app.compartir.compartir"), tipo: "neutro",
        });
        if (!seguir) return;
      }
      if (info.convertir) avisoBreve(avisoConversion(info));
      const archivo = await descargar(url, info);
      if (!navigator.canShare({ files: [archivo] })) return menuRespaldo(url, info, { archivo });
      await enviar(url, info, archivo);
    } catch (err) {
      await avisar(I18N.t("app.compartir.error_al_compartir", { message: err.message }));
    } finally {
      boton.disabled = false;
      boton.classList.remove("ocupado");
      boton.innerHTML = contenido;
    }
  }

  // ── Botón flotante sobre las miniaturas de resultados ──
  const urlDe = (media) => limpiar(media.dataset.lightboxUrl || media.getAttribute("src"));

  // El botón va en el contenedor de la miniatura (sin envolverla: las vistas no
  // cambian) y se coloca en SU esquina superior derecha según su posición real,
  // que se recalcula cuando la miniatura o el contenedor cambian de tamaño.
  const MARGEN = 8;
  const tamano = new ResizeObserver((entradas) => entradas.forEach((e) => {
    if (botonDe.has(e.target)) colocar(e.target);
    else e.target.querySelectorAll?.(":scope > .btn-compartir-flotante").forEach((b) => b.__media && colocar(b.__media));
  }));

  function colocar(media) {
    const boton = botonDe.get(media);
    if (!boton) return;
    const ancho = media.offsetWidth;
    const apilados = [boton.__reportar, boton.__montaje, boton.__lipsync].filter(Boolean);
    boton.hidden = !ancho; // miniatura oculta: sin botón suelto
    apilados.forEach((b) => { b.hidden = !ancho; });
    if (!ancho) return;
    boton.style.top = `${media.offsetTop + MARGEN}px`;
    boton.style.left = `${media.offsetLeft + ancho - (boton.offsetWidth || 32) - MARGEN}px`;
    // «Reportar» (1.1.1), «Enviar a montaje» y «Aplicar lip-sync» debajo, uno tras otro, si la miniatura tiene altura.
    const alto = boton.offsetHeight || 32;
    apilados.forEach((b, k) => {
      const nivel = k + 1;
      b.hidden = media.offsetHeight < (nivel + 1) * alto + (nivel + 2) * MARGEN;
      b.style.top = `${media.offsetTop + MARGEN * (1 + 0.5 * nivel) + alto * nivel}px`;
      b.style.left = `${media.offsetLeft + ancho - MARGEN - ((boton.offsetWidth || 32) + (b.offsetWidth || 28)) / 2}px`;
    });
  }

  function quitar(media) {
    botonDe.get(media)?.__reportar?.remove();
    botonDe.get(media)?.__montaje?.remove();
    botonDe.get(media)?.__lipsync?.remove();
    botonDe.get(media)?.remove();
    botonDe.delete(media);
    tamano.unobserve(media);
  }

  function decorar(media) {
    const url = urlDe(media);
    const valida = url.startsWith("/media/salidas/") && !media.closest(EXCLUIR) && media.parentElement;
    const previo = botonDe.get(media);
    if (previo && valida && previo.parentElement === media.parentElement) {
      previo.dataset.compartirUrl = url;
      if (previo.__reportar) previo.__reportar.dataset.reportarUrl = url;
      if (previo.__montaje) previo.__montaje.dataset.montajeUrl = url;
      if (previo.__lipsync) previo.__lipsync.dataset.lipsyncUrl = url;
      return colocar(media);
    }
    if (previo) quitar(media);
    if (!valida) return;
    const ancla = media.parentElement;
    if (getComputedStyle(ancla).position === "static") ancla.classList.add("compartir-ancla");
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "btn-compartir btn-compartir-flotante";
    boton.dataset.compartirUrl = url;
    boton.title = I18N.t("app.decorar.compartir");
    boton.setAttribute("aria-label", I18N.t("app.decorar.compartir"));
    boton.innerHTML = ICONO;
    boton.__media = media;
    ancla.appendChild(boton);
    boton.__reportar = Reportar.botonFlotante(url);
    ancla.appendChild(boton.__reportar);
    if (Montaje.esVideo(url)) {
      boton.__montaje = Montaje.botonFlotante(url);
      ancla.appendChild(boton.__montaje);
      boton.__lipsync = Lipsync.botonFlotante(url);
      ancla.appendChild(boton.__lipsync);
    } else if (Lipsync.esImagen(url)) {  // «Con audio» (imagen + audio → vídeo hablado) en cualquier sección
      boton.__lipsync = Lipsync.botonFlotante(url);
      ancla.appendChild(boton.__lipsync);
    }
    botonDe.set(media, boton);
    tamano.observe(media);
    tamano.observe(ancla);
    colocar(media);
  }

  function revisar(nodo) {
    if (nodo.nodeType !== 1) return;
    if (nodo.matches("img, video")) decorar(nodo);
    nodo.querySelectorAll?.("img, video").forEach(decorar);
  }

  function retirar(nodo) {
    if (nodo.nodeType !== 1) return;
    [nodo, ...(nodo.querySelectorAll?.("img, video") || [])].forEach((m) => {
      if (botonDe.has(m) && !m.isConnected) quitar(m);
    });
  }

  function iniciar() {
    // Captura: el clic no llega a la tarjeta (abrir visor, elegir) ni al lightbox.
    document.addEventListener("click", (e) => {
      const boton = e.target.closest?.("[data-compartir-url]");
      if (!boton) return;
      e.preventDefault();
      e.stopPropagation();
      compartir(boton);
    }, true);
    document.addEventListener("click", (e) => {
      const enlace = e.target.closest?.("a[download][href]");
      if (!enlace || enlace.dataset.directa || !ES_VIDEO_MEDIA.test(enlace.getAttribute("href"))) return;
      e.preventDefault();
      descargarVideo(enlace);
    });
    revisar(document.body);
    new MutationObserver((cambios) => {
      for (const c of cambios) {
        if (c.type === "attributes") revisar(c.target);
        else {
          c.removedNodes.forEach(retirar);
          c.addedNodes.forEach(revisar);
        }
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "data-lightbox-url"] });
  }

  return { botonHtml, iniciar };
})();

// ──────────────────────────────────────────────
// Reportar (1.1.1, Microsoft Store 11.16): botón «Reportar» junto a «Compartir»
// en los paneles de resultados (visor, lightbox, Editar imagen). Abre un
// diálogo con el motivo y un comentario opcional y, al confirmar, el programa
// de correo (mailto:) hacia el correo de Ajustes. El mensaje lleva SOLO el id
// del resultado (un hash), el tipo, el modelo, la fecha y la versión: nunca la
// imagen o el vídeo, la ruta, el prompt ni las keys.
// ──────────────────────────────────────────────

const Reportar = (() => {
  const PREFIJOS = ["/media/salidas/", "/media/personajes/", "/media/ubicaciones/", "/media/props/"];
  const MOTIVOS = [
    I18N.t("app.MOTIVOS.contenido_inapropiado_u_ofensivo"),
    I18N.t("app.MOTIVOS.contenido_sexual"),
    I18N.t("app.MOTIVOS.violencia"),
    I18N.t("app.MOTIVOS.posible_infraccion_de_derechos_personas"),
    I18N.t("app.MOTIVOS.fallo_tecnico_del_resultado"),
    I18N.t("app.MOTIVOS.otro"),
  ];
  const limpiar = (url) => String(url || "").split("#")[0];

  function botonHtml(url, { clase = "" } = {}) {
    const limpia = limpiar(url);
    if (!PREFIJOS.some((p) => limpia.startsWith(p))) return "";
    return `<button type="button" class="mini-btn btn-reportar ${clase}" data-reportar-url="${escapeHtml(limpia)}" title="${I18N.t("app.botonHtml.reportar_contenido_inapropiado_o_un")}">${I18N.t("app.botonHtml.reportar")}</button>`;
  }

  // Botón flotante (bandera) que «Compartir» coloca bajo el suyo en cada miniatura.
  const ICONO = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg>`;
  function botonFlotante(url) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "btn-reportar-flotante";
    boton.dataset.reportarUrl = url;
    boton.title = I18N.t("app.botonFlotante.reportar");
    boton.setAttribute("aria-label", I18N.t("app.botonFlotante.reportar"));
    boton.innerHTML = ICONO;
    return boton;
  }

  function nombreModelo(info) {
    const modelo = info.modelo || MODELO_DESCONOCIDO;
    const nombre = info.tipo === "video" ? nombreModeloVideo(modelo) : modelo;
    const base = nombre !== modelo ? `${nombre} (${modelo})` : modelo;
    return info.proveedor ? `${base} · ${etiquetaProveedor(info.proveedor)}` : base;
  }

  // Texto del correo: también lo usa «Copiar texto».
  function texto(info, motivo, comentario) {
    const lineas = [
      I18N.t("app.lineas.motivo", { motivo: motivo }),
      comentario ? I18N.t("app.lineas.comentario", { comentario: comentario }) : null,
      "",
      I18N.t("app.lineas.id_del_resultado", { id: info.id }),
      I18N.t("app.lineas.tipo", { v: info.tipo === "video" ? I18N.t("app.lineas.video") : "imagen" }),
      I18N.t("app.lineas.modelo", { info: nombreModelo(info) }),
      I18N.t("app.lineas.fecha", { fecha: info.fecha }),
      I18N.t("app.lineas.filmmakingui", { version: info.version }),
    ];
    return lineas.filter((l) => l !== null).join("\n");
  }

  function mailto(info, motivo, comentario) {
    const asunto = I18N.t("app.mailto.asunto", { tipo: info.tipo === "video" ? I18N.t("app.mailto.video") : I18N.t("app.mailto.imagen"), id: info.id });
    return `mailto:${encodeURIComponent(info.correo).replace(/%40/g, "@")}`
      + `?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto(info, motivo, comentario))}`;
  }

  function fechaLegible(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(I18N.locale, { dateStyle: "medium", timeStyle: "short" });
  }

  function dialogo(info) {
    document.querySelector(".reportar-velo")?.remove();
    const velo = document.createElement("div");
    velo.className = "dlg-velo reportar-velo";
    const conCorreo = Boolean(info.correo);
    velo.innerHTML = `
      <div class="dlg reportar-dlg" role="dialog" aria-modal="true" aria-labelledby="reportar-titulo">
        <div class="dlg-tag dlg-tag-aviso">${I18N.t("app.dialogo.reportar")}</div>
        <h2 class="dlg-titulo" id="reportar-titulo">${I18N.t("app.dialogo.reportar_este_resultado")}</h2>
        <div class="dlg-cuerpo">${conCorreo
          ? `${I18N.t("app.dialogo.se_abrira_tu_programa_de")} <strong>${escapeHtml(info.correo)}</strong>${I18N.t("app.dialogo.solo_incluye_estos_datos_nunca", { v: info.tipo === "video" ? I18N.t("app.dialogo.el_video") : I18N.t("app.dialogo.la_imagen") })}`
          : I18N.t("app.dialogo.no_hay_ningun_correo_de")}</div>
        <label class="reportar-campo">${I18N.t("app.dialogo.motivo")}
          <select class="reportar-motivo">${MOTIVOS.map((m) => `<option>${escapeHtml(m)}</option>`).join("")}</select>
        </label>
        <label class="reportar-campo">${I18N.t("app.dialogo.comentario_opcional")}
          <textarea class="reportar-comentario" rows="3" maxlength="1000" placeholder="${I18N.t("app.dialogo.que_has_visto_y_por")}"></textarea>
        </label>
        <dl class="reportar-datos">
          <dt>ID</dt><dd>${escapeHtml(info.id)}</dd>
          <dt>${I18N.t("app.dialogo.tipo")}</dt><dd>${info.tipo === "video" ? I18N.t("app.dialogo.video") : I18N.t("app.dialogo.imagen")}</dd>
          <dt>${I18N.t("app.dialogo.modelo")}</dt><dd>${escapeHtml(nombreModelo(info))}</dd>
          <dt>${I18N.t("app.dialogo.fecha")}</dt><dd>${escapeHtml(fechaLegible(info.fecha))}</dd>
        </dl>
        <p class="estado-linea reportar-estado" role="status"></p>
        <div class="dlg-acciones">
          <button type="button" class="dlg-btn dlg-btn-cancelar" data-reportar="cerrar">${I18N.t("app.dialogo.cerrar")}</button>
          <button type="button" class="dlg-btn dlg-btn-cancelar" data-reportar="copiar">${I18N.t("app.dialogo.copiar_texto")}</button>
          ${conCorreo
            ? `<a class="dlg-btn dlg-btn-ok" data-reportar="correo" href="#">${I18N.t("app.dialogo.abrir_correo")}</a>`
            : `<button type="button" class="dlg-btn dlg-btn-ok" data-reportar="ajustes">${I18N.t("app.dialogo.ir_a_ajustes")}</button>`}
        </div>
      </div>`;
    const motivo = velo.querySelector(".reportar-motivo");
    const comentario = velo.querySelector(".reportar-comentario");
    const estado = velo.querySelector(".reportar-estado");
    const enlace = velo.querySelector('[data-reportar="correo"]');
    const actualizar = () => { if (enlace) enlace.href = mailto(info, motivo.value, comentario.value.trim()); };
    motivo.addEventListener("change", actualizar);
    comentario.addEventListener("input", actualizar);
    actualizar();
    const cerrar = () => {
      document.removeEventListener("keydown", teclado, true);
      velo.remove();
    };
    const teclado = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrar(); }
    };
    document.addEventListener("keydown", teclado, true);
    velo.addEventListener("mousedown", (e) => { if (e.target === velo) cerrar(); });
    velo.addEventListener("click", async (e) => {
      const accion = e.target.closest("[data-reportar]")?.dataset.reportar;
      if (accion === "cerrar") cerrar();
      if (accion === "correo") {
        setTimeout(cerrar, 0);
        avisoBreve(I18N.t("app.dialogo.revisa_el_correo_que_se"));
      }
      if (accion === "ajustes") {
        cerrar();
        document.getElementById("lightbox-close")?.click();
        document.querySelector('.nav-btn[data-vista="ajustes"]')?.click();
        setTimeout(() => document.getElementById("ajustes-reportes")?.scrollIntoView({ block: "start" }), 600);
      }
      if (accion === "copiar") {
        try {
          await navigator.clipboard.writeText(texto(info, motivo.value, comentario.value.trim()));
          estado.textContent = I18N.t("app.dialogo.texto_copiado_pegalo_en_un");
        } catch (err) {
          estado.textContent = I18N.t("app.dialogo.no_se_pudo_copiar_el", { message: err.message });
        }
      }
    });
    document.body.appendChild(velo);
    motivo.focus();
  }

  async function reportar(boton) {
    if (boton.disabled) return;
    boton.disabled = true;
    try {
      const r = await fetch(`/api/reportar/info?url=${encodeURIComponent(boton.dataset.reportarUrl)}`);
      const info = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(info.detail || I18N.t("app.reportar.http", { status: r.status }));
      dialogo(info);
    } catch (err) {
      await avisar(I18N.t("app.reportar.no_se_pudo_preparar_el", { message: err.message }));
    } finally {
      boton.disabled = false;
    }
  }

  function iniciar() {
    // Captura: el clic no llega a la tarjeta ni al lightbox (igual que Compartir).
    document.addEventListener("click", (e) => {
      const boton = e.target.closest?.("[data-reportar-url]");
      if (!boton) return;
      e.preventDefault();
      e.stopPropagation();
      reportar(boton);
    }, true);
  }

  return { botonHtml, botonFlotante, iniciar };
})();

navBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    fijarRuta([btn.dataset.vista]);
    abrirRuta([btn.dataset.vista]);
    navCerrarSiMobile();
  });
});

// ──────────────────────────────────────────────
// Ruta en la URL (1.0.9): #/<seccion>[/<pestaña>][/<elemento>], p. ej.
// #/cine/plano/<proyecto>, #/editar-video/motion-control, #/continua/<id>.
// Recargar, atras/adelante del navegador y compartir el enlace vuelven al
// mismo sitio. Sin hash se abre la ultima ruta usada (localStorage) o Cine.
// Los jobs en curso no dependen de esto: se siguen globalmente
// (esperarJob/reanudarJobsActivos) y cada vista los vuelve a mostrar.
// ──────────────────────────────────────────────
const CLAVE_ULTIMA_RUTA = "filmmaking.ultimaRuta";
const CINE_MODOS = ["plano", "guion", "storyboard", "montaje"];
const VISTAS_RUTA = {
  asistente: ([id]) => Asistente.montar(main, id),
  cine: ([modo, proyecto]) => {
    if (CINE_MODOS.includes(modo)) cineModo = modo === "montaje" ? "plano" : modo;   // 1.33.4: Montaje ya no es una pestaña de Cine
    if (proyecto) cineProyecto = proyecto;
    mostrarCine();
  },
  montaje: ([proyecto, id]) => mostrarMontaje(proyecto, id),
  explainer: ([id]) => mostrarExplainer(id),
  grabador: ([id]) => mostrarGrabador(id),
  marketing: ([categoria]) => mostrarMarketing(categoriaMarketingDeRuta(categoria)),
  continua: ([id]) => mostrarContinua(id || undefined),
  galeria: () => mostrarGaleria(),
  publicar: () => window.Publicar.montar(main),
  personajes: () => mostrarPersonajes(),
  ubicaciones: () => mostrarUbicaciones(),
  props: () => mostrarProps(),
  externa: () => mostrarExterna(),
  "editar-imagen": () => mostrarEditarImagen(),
  "editar-video": ([modo]) => mostrarEditarVideo(modoEditarVideoDeRuta(modo)),
  higgsfield: () => mostrarHiggsfield(),
  ajustes: () => mostrarAjustes(),
};
let rutaAplicada = null;

// "motionControl" <-> "motion-control"; "product_shot" <-> "product-shot".
function aRuta(clave) {
  return String(clave).replace(/_/g, "-").replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
}
function modoEditarVideoDeRuta(segmento) {
  return Object.keys(EDITAR_VIDEO_MODOS).find((m) => aRuta(m) === segmento && !EDITAR_VIDEO_MODOS[m].proximamente);
}
function categoriaMarketingDeRuta(segmento) {
  return Object.keys(MARKETING_ETIQUETAS_CATEGORIA).find((c) => aRuta(c) === segmento);
}

function rutaDesdeHash(hash = location.hash) {
  let partes;
  try {
    partes = String(hash || "").replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  } catch (e) {
    return null;  // %-codificacion rota
  }
  return VISTAS_RUTA[partes[0]] ? partes : null;
}

function hashDe(partes) {
  return "#/" + partes.filter((p) => p != null && p !== "").map((p) => encodeURIComponent(p)).join("/");
}

const CLAVE_ULTIMA_RUTA_ESTUDIO = "filmmaking.ultimaRutaEstudio";

function guardarUltimaRuta(hash) {
  try {
    localStorage.setItem(CLAVE_ULTIMA_RUTA, hash);
    if (!hash.startsWith("#/asistente")) localStorage.setItem(CLAVE_ULTIMA_RUTA_ESTUDIO, hash);  // a dónde vuelve «Estudio»
  } catch (e) { /* sin almacenamiento: solo la URL */ }
}

function leerUltimaRuta() {
  try { return localStorage.getItem(CLAVE_ULTIMA_RUTA); } catch (e) { return null; }
}

function vistaActiva() {
  return document.querySelector(".nav-btn.active")?.dataset.vista || null;
}

// Pone la ruta en la URL SIN volver a pintar (lo que se ve ya esta pintado).
// `reemplazar`: sin entrada nueva en el historial (rellenos automaticos,
// como el proyecto por defecto); si no, atras vuelve a la ruta anterior.
function fijarRuta(partes, { reemplazar = false } = {}) {
  const hash = hashDe(partes);
  if (hash !== location.hash) {
    try {
      history[reemplazar ? "replaceState" : "pushState"](null, "", hash);
    } catch (e) {
      rutaAplicada = hash;  // el "hashchange" que provoca no repinta
      location.hash = hash;
    }
  }
  rutaAplicada = hash;
  guardarUltimaRuta(hash);
}

// Igual, solo si sigue abierta la seccion `vista` (cargas asincronas que
// terminan cuando el usuario ya se fue a otra seccion no tocan su URL).
function fijarRutaDe(vista, partes, opciones) {
  if (vistaActiva() === vista) fijarRuta(partes, opciones);
}

function abrirRuta(partes) {
  const [vista, ...resto] = partes;
  setActiveNav(vista);
  VISTAS_RUTA[vista](resto);
  if (vista !== "galeria") Galeria.aplicarReutilizar();   // «Reutilizar» de la Galería: rellena el formulario de la sección (no genera)
}

// Atras/adelante del navegador, o un hash escrito/pegado a mano.
function alCambiarUrl() {
  if (location.hash === rutaAplicada) return;
  const partes = rutaDesdeHash();
  if (!partes) {
    // Hash desconocido o roto: se queda donde estaba, con su ruta valida.
    if (rutaAplicada) {
      try { history.replaceState(null, "", rutaAplicada); } catch (e) { /* sin historial: se queda el hash */ }
    }
    return;
  }
  rutaAplicada = location.hash;
  guardarUltimaRuta(location.hash);
  abrirRuta(partes);
}
window.addEventListener("popstate", alCambiarUrl);
window.addEventListener("hashchange", alCambiarUrl);

// Selector «Asistente | Estudio» de la barra superior: el Asistente es la pantalla de inicio; Estudio es la interfaz de siempre.
function pintarModo() {
  const asistente = vistaActiva() === "asistente";
  document.getElementById("modo-asistente")?.classList.toggle("activo", asistente);
  document.getElementById("modo-estudio")?.classList.toggle("activo", !asistente);
  document.getElementById("modo-asistente")?.setAttribute("aria-pressed", asistente ? "true" : "false");
  document.getElementById("modo-estudio")?.setAttribute("aria-pressed", asistente ? "false" : "true");
  document.body.classList.toggle("modo-asistente", asistente);
}

function iniciarModo() {
  document.getElementById("modo-asistente")?.addEventListener("click", () => { if (vistaActiva() !== "asistente") abrirHash("#/asistente"); });
  document.getElementById("modo-estudio")?.addEventListener("click", () => {
    if (vistaActiva() !== "asistente") return;
    let destino = null;
    try { destino = localStorage.getItem(CLAVE_ULTIMA_RUTA_ESTUDIO); } catch (e) { destino = null; }
    abrirHash(destino && rutaDesdeHash(destino) ? destino : "#/cine");
  });
}

function abrirHash(hash) {
  const partes = rutaDesdeHash(hash);
  if (!partes) return;
  fijarRuta(partes);
  abrirRuta(partes);
}

function iniciarRuta() {
  iniciarModo();
  // Sin ruta en la URL siempre se abre el Asistente (pantalla de inicio); con una ruta (recargar, enlace, atrás) se respeta.
  let partes = rutaDesdeHash();
  if (!partes) partes = ["asistente"];
  fijarRuta(partes, { reemplazar: true });
  abrirRuta(partes);
}

// ──────────────────────────────────────────────
// Vista "Marketing" (Brief Y, Etapa 1): product shot / motion / UGC con
// presets fijos (ver marketing.py -- mismos ids de preset; el texto real
// del prompt en ingles vive SOLO en el backend, aca solo la etiqueta en
// español para el selector). "Producto" = un prop ya registrado (props.py
// -- un producto ES un prop) o una foto subida al vuelo sin registrar,
// seleccion UNICA excluyente entre las dos, mismo patron que el
// personaje/imagen de referencia de "Editar video" (ex "Motion Control",
// ver renderPanelEditarVideo arriba). Resultados sueltos en
// salidas/marketing/<categoria>/, listados agrupados por categoria via
// GET /api/marketing/resultados (mismo patron que _listar_videos_externos/
// videoExternoTarjetaHtml de la vista "Externa").
// ──────────────────────────────────────────────

const MARKETING_ETIQUETAS_CATEGORIA = { product_shot: "Product Shot", motion: I18N.t("app.MARKETING_ETIQUETAS_CATEGORIA.motion"), ugc: I18N.t("app.MARKETING_ETIQUETAS_CATEGORIA.ugc") };

const MARKETING_PRESETS = {
  product_shot: {
    editorial_limpio: I18N.t("app.MARKETING_PRESETS.editorial_limpio"),
    sostenido_en_mano: I18N.t("app.MARKETING_PRESETS.sostenido_en_mano"),
    con_salpicadura: I18N.t("app.MARKETING_PRESETS.con_salpicadura"),
    naturaleza_muerta: I18N.t("app.MARKETING_PRESETS.naturaleza_muerta"),
    contexto_urbano: I18N.t("app.MARKETING_PRESETS.contexto_urbano"),
  },
  motion: {
    hypermotion: I18N.t("app.MARKETING_PRESETS.hypermotion"),
    explosion_componentes: I18N.t("app.MARKETING_PRESETS.explosion_de_componentes"),
    rotacion_hero: I18N.t("app.MARKETING_PRESETS.rotacion_hero"),
    producto_flotante: I18N.t("app.MARKETING_PRESETS.producto_flotante"),
    revelacion_liquido: I18N.t("app.MARKETING_PRESETS.revelacion_de_liquido"),
  },
  ugc: {
    talking_head: I18N.t("app.MARKETING_PRESETS.talking_head"),
    faceless_demo: I18N.t("app.MARKETING_PRESETS.faceless_demo"),
    unboxing: I18N.t("app.MARKETING_PRESETS.unboxing"),
    tryon_espejo: "Try-on / espejo",
    reaccion: I18N.t("app.MARKETING_PRESETS.reaccion"),
  },
};

// Presets UGC que requieren personaje -- mismo dato que marketing.py
// PRESETS_UGC[...]["requiere_personaje"] (duplicado a proposito aca SOLO
// para mostrar/ocultar el selector de personaje sin ida y vuelta al
// servidor; la validacion real, la que importa, vive en app.py/marketing.py).
const MARKETING_UGC_REQUIERE_PERSONAJE = {
  talking_head: true,
  faceless_demo: false,
  unboxing: false,
  tryon_espejo: true,
  reaccion: true,
};

function mostrarMarketing(categoriaInicial) {
  const inicial = MARKETING_ETIQUETAS_CATEGORIA[categoriaInicial] ? categoriaInicial : Object.keys(MARKETING_ETIQUETAS_CATEGORIA)[0];
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarMarketing.marketing")}</h2></div>
    <section class="panel-crear marketing-enlace" id="marketing-enlace">
      <label class="etiqueta-campo" for="marketing-enlace-url">${I18N.t("app.mostrarMarketing.enlace_titulo")}</label>
      <div class="ls-fila">
        <input type="url" id="marketing-enlace-url" placeholder="https://…" autocomplete="off">
        <button type="button" class="mini-btn btn-primary" id="marketing-enlace-ir">${I18N.t("app.mostrarMarketing.enlace_boton")}</button>
      </div>
      <p class="ayuda-campo">${I18N.t("app.mostrarMarketing.enlace_ayuda")}</p>
      <p class="estado-linea" id="marketing-enlace-estado" role="status"></p>
    </section>
    <div class="marketing-tabs">
      ${Object.entries(MARKETING_ETIQUETAS_CATEGORIA).map(([cat, etiqueta]) =>
        `<button type="button" class="mini-btn tab-marketing ${cat === inicial ? "active" : ""}" data-categoria="${cat}">${etiqueta}</button>`
      ).join("")}
    </div>
    <div id="marketing-panel"></div>
    <div id="marketing-resultado-nuevo"></div>
    <h3>${I18N.t("app.mostrarMarketing.resultados")}</h3>
    <div id="marketing-galeria"><p class="cargando">${I18N.t("app.mostrarMarketing.cargando")}</p></div>`;

  // 1.31.2 (E2): enlace de un producto → el Asistente propone el anuncio (guion, planos y coste) para aprobar antes de gastar
  const enlaceIr = document.getElementById("marketing-enlace-ir");
  const enlaceUrl = document.getElementById("marketing-enlace-url");
  const enlaceEstado = document.getElementById("marketing-enlace-estado");
  const validarEnlace = () => { Bloqueos.explicar(enlaceIr, /^https?:\/\/.+\..+/i.test(enlaceUrl.value.trim()) ? "" : I18N.t("app.mostrarMarketing.enlace_bloqueo")); };
  enlaceUrl.addEventListener("input", validarEnlace);
  validarEnlace();
  enlaceIr.addEventListener("click", async () => {
    enlaceEstado.classList.remove("json-error");
    enlaceEstado.textContent = I18N.t("app.mostrarMarketing.enlace_leyendo");
    enlaceIr.disabled = true;
    try {
      const r = await fetch("/api/marketing/anuncio-desde-enlace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: enlaceUrl.value.trim() }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || I18N.t("app.mostrarMarketing.http", { status: r.status }));
      enlaceEstado.textContent = I18N.t("app.mostrarMarketing.enlace_listo", { nombre: d.nombre });
      location.hash = `#/asistente/${d.conversacion}`;
    } catch (err) {
      enlaceEstado.classList.add("json-error");
      enlaceEstado.textContent = err.message + " " + I18N.t("app.mostrarMarketing.enlace_subir_a_mano");
    } finally {
      validarEnlace();
    }
  });

  const tabs = [...main.querySelectorAll(".tab-marketing")];
  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabs.forEach((b) => b.classList.toggle("active", b === btn));
      document.getElementById("marketing-resultado-nuevo").innerHTML = "";
      fijarRutaDe("marketing", ["marketing", aRuta(btn.dataset.categoria)]);
      renderPanelMarketing(btn.dataset.categoria);
    });
  });

  fijarRutaDe("marketing", ["marketing", aRuta(inicial)], { reemplazar: true });
  renderPanelMarketing(inicial);
  cargarGaleriaMarketing();
}

// Modelos de video que de verdad aceptan mas de una imagen de referencia a
// la vez (Fase 3, Brief AD) -- mismo dato que core.fal_utils.MODELOS_WAN_REF
// (duplicado a proposito aca SOLO para la UI: avisar/habilitar subir mas de
// una foto en Motion sin ida y vuelta al servidor; la validacion real, la
// que importa, vive en marketing.generar_motion).
const MARKETING_MODELOS_MULTI_REF = ["wan-3-ref", "wan-3-prime-ref"];

// Modelos de imagen de Higgsfield que Marketing ofrece (producto y campaña), además de los de siempre (1.33.3).
const MARKETING_MODELOS_HG = [];   // 1.33.4: Seedream y GPT Image 2.5 Flare/Sunburst van con el proveedor automático (mismo modelo que el de fal): un solo modelo en la lista
function opcionesModeloImagenMarketingHtml(seleccionActual = MODELO_SEEDREAM_ID) {
  const hg = (hgEstadoCine.modelos_imagen || []).filter((s) => MARKETING_MODELOS_HG.includes(s)).map((s) => hgOpcionCineHtml(s, seleccionActual)).join("");
  return opcionesModeloImagenHtml(seleccionActual) + (hg ? `<optgroup label="${I18N.t("app.opcionesModeloImagenCineHtml.higgsfield")}">${hg}</optgroup>` : "");
}

async function renderPanelMarketing(categoria) {
  if (categoria !== "motion") {   // el selector de imagen lleva también los modelos de Higgsfield (estado de la key, registro y coste)
    await hgPrecargarCine().catch(() => {});
    await obtenerModelosHiggsfield().catch(() => {});
  }
  const panel = document.getElementById("marketing-panel");
  const presets = MARKETING_PRESETS[categoria];
  const esMotion = categoria === "motion";
  const esUgc = categoria === "ugc";
  const esProductShot = categoria === "product_shot";
  const esVideo = esMotion || esUgc;
  // product_shot y ugc pueden sumar un personaje -- en ugc algunos presets
  // lo REQUIEREN (ver actualizarVisibilidadPersonaje), en product_shot es
  // siempre opcional (Fase 3, Brief AD: ningun preset de product shot lo
  // exige, solo suma identidad a presets genericos de mano/persona).
  const mostrarBloquePersonaje = esUgc || esProductShot;

  panel.innerHTML = `
    <form id="form-marketing" class="panel-crear">
      <label>${I18N.t("app.renderPanelMarketing.preset")}</label>
      <select id="marketing-preset">
        ${Object.entries(presets).map(([id, etiqueta]) => `<option value="${id}">${escapeHtml(etiqueta)}</option>`).join("")}
      </select>

      <div id="marketing-producto-bloque">
        <label>${I18N.t("app.renderPanelMarketing.producto")}</label>
        ${fuenteImagenHtml()}
        <div id="marketing-producto-registrado-campo">
          <div id="marketing-productos" data-elementos="props" data-max="1" data-titulo="${I18N.t("app.renderPanelMarketing.productos_props")}" data-vacio="${I18N.t("app.renderPanelMarketing.ningun_producto")}"></div>
        </div>
        <div id="marketing-producto-subir-campo">
          <label>${I18N.t("app.renderPanelMarketing.sube_del_producto", { v: esMotion ? I18N.t("app.renderPanelMarketing.de_1_a_3_fotos") : I18N.t("app.renderPanelMarketing.una_foto") })}</label>
          <input type="file" id="marketing-producto-foto" accept="image/*" ${esMotion ? "multiple" : ""}>
          <img id="marketing-producto-preview" class="card-thumb hidden" alt="${I18N.t("app.renderPanelMarketing.preview_producto")}">
          <p class="estado-linea" id="marketing-producto-foto-estado"></p>
          ${esMotion ? `<p class="estado-linea aviso-mismatch hidden" id="marketing-motion-multiref-aviso"></p>` : ""}
        </div>
      </div>

      ${esUgc ? `
      <label><input type="checkbox" id="marketing-usar-generada"> ${I18N.t("app.renderPanelMarketing.usar_una_imagen_ya_generada")}</label>
      <div id="marketing-producto-generado-grid" class="miniaturas-grid hidden"></div>
      ` : ""}

      ${mostrarBloquePersonaje ? `
      <div id="marketing-personaje-bloque">
        <label>${I18N.t("app.renderPanelMarketing.personajes", { v: esProductShot ? " (opcional)" : "" })}</label>
        <div id="marketing-personajes" data-elementos="personajes" data-multiple></div>
      </div>
      ` : ""}

      <label>${I18N.t("app.renderPanelMarketing.instrucciones_extra_opcional_en_ingles")}</label>
      <textarea id="marketing-prompt-extra" placeholder="${I18N.t("app.renderPanelMarketing.detalles_opcionales_para_sumar_al")}"></textarea>
      ${esMotion ? `<div class="mk-preset-texto" id="marketing-preset-texto">
        <p class="ayuda-campo" id="marketing-preset-texto-p"></p>
        <label class="check-linea"><input type="checkbox" id="marketing-sin-preset"> ${I18N.t("app.renderPanelMarketing.quitar_texto_preset")}</label>
      </div>` : ""}

      ${!esVideo || esUgc ? `
      <label>${I18N.t("app.renderPanelMarketing.modelo_de_imagen", { v: esUgc ? " (frame base)" : "" })}</label>
      <select id="marketing-modelo-imagen">${opcionesModeloImagenMarketingHtml(MODELO_SEEDREAM_ID)}</select>
      <div id="marketing-res-imagen-bloque" class="hidden">
        <label>${I18N.t("app.renderPanelMarketing.resolucion_imagen")}</label>
        <select id="marketing-res-imagen">
          <option value="1K">${I18N.t("app.renderPanelMarketing.res_1k")}</option>
          <option value="2K">2K</option>
          <option value="4K">4K</option>
        </select>
        <p class="ayuda-campo">${I18N.t("app.renderPanelMarketing.resolucion_imagen_ayuda")}</p>
      </div>
      ` : ""}

      ${esVideo ? `
      <label>${I18N.t("app.renderPanelMarketing.modelo_de_video")}</label>
      <select id="marketing-modelo-video">${opcionesModeloVideoHtml(MODELO_VIDEO_DEF)}</select>
      <label>${I18N.t("app.renderPanelMarketing.duracion_segundos_o_auto")}</label>
      <input id="marketing-duracion" value="5">
      <label>${I18N.t("app.renderPanelMarketing.resolucion")}</label>
      <select id="marketing-resolucion"></select>
      ` : ""}

      <span class="costo-estimado" id="marketing-costo"></span>
      ${categoria !== "motion" ? Lipsync.casillaHtml("marketing") : ""}
      <button type="submit" class="mini-btn btn-gasto" id="marketing-btn-generar">${I18N.t("app.renderPanelMarketing.generar")}</button>
      <p class="estado-linea" id="marketing-estado"></p>
    </form>`;

  // Producto: seleccion UNICA entre un prop registrado y una foto subida al
  // vuelo -- clickear uno limpia el otro (excluyentes, el backend exige
  // exactamente una fuente).
  const contProductos = document.getElementById("marketing-productos");
  const fotoInput = document.getElementById("marketing-producto-foto");
  const previewFoto = document.getElementById("marketing-producto-preview");
  // Producto: EXACTAMENTE una fuente (el backend lo exige) -- un producto
  // registrado (selector de elementos, uno), fotos subidas, una imagen de una
  // galeria o una generada (1.0.8). La pestana abierta decide cual se envia.
  const fuenteMk = conectarFuenteImagen(document.querySelector("#marketing-producto-bloque .fuente-imagen"), {
    pestanas: [
      { clave: "registrado", titulo: I18N.t("app.fuenteMk.producto_registrado"), nodos: [document.getElementById("marketing-producto-registrado-campo")] },
      { clave: "subir", titulo: I18N.t("app.fuenteMk.subir"), nodos: [document.getElementById("marketing-producto-subir-campo")] },
    ],
    proporcion: esUgc ? "9:16" : "1:1",
    inicial: "subir",   // 1.32.1: se abre ya en «Subir» (y también se puede arrastrar la imagen encima)
  });
  const estadoFotoEl = document.getElementById("marketing-producto-foto-estado");
  // Aviso (Fase 3, Brief AD): si el usuario subio mas de 1 foto de producto
  // pero el modelo de video elegido no admite multi-referencia
  // (MARKETING_MODELOS_MULTI_REF), avisar ANTES de generar que solo se va a
  // usar la primera -- el backend (marketing.generar_motion) hace lo mismo
  // por las dudas, esto es solo para que no sea sorpresa. No-op fuera de
  // Motion (el elemento no existe en las otras categorias).
  const actualizarAvisoMultiRef = () => {
    const avisoEl = document.getElementById("marketing-motion-multiref-aviso");
    if (!avisoEl) return;
    const archivos = fotoInput.files.length;
    const modeloSoportaMulti = MARKETING_MODELOS_MULTI_REF.includes(document.getElementById("marketing-modelo-video")?.value);
    if (archivos > 1 && !modeloSoportaMulti) {
      avisoEl.textContent = I18N.t("app.actualizarAvisoMultiRef.aviso_el_modelo_elegido_solo", { archivos: archivos });
      avisoEl.classList.remove("hidden");
    } else {
      avisoEl.classList.add("hidden");
    }
  };
  fotoInput.addEventListener("change", () => {
    const archivos = [...fotoInput.files];
    if (!archivos.length) {
      previewFoto.classList.add("hidden");
      estadoFotoEl.textContent = "";
      actualizarAvisoMultiRef();
      return;
    }
    if (esMotion && archivos.length > 1) {
      // Motion admite hasta 3 (Fase 3, Brief AD) -- sin preview de imagen
      // unica cuando hay varias, solo la cuenta de archivos elegidos.
      previewFoto.classList.add("hidden");
      estadoFotoEl.textContent = archivos.length > 3
        ? I18N.t("app.renderPanelMarketing.aviso_elegiste_fotos_el_maximo", { length: archivos.length })
        : I18N.t("app.renderPanelMarketing.fotos_seleccionadas_se_usan_en", { length: archivos.length });
    } else {
      previewFoto.src = URL.createObjectURL(archivos[0]);
      previewFoto.classList.remove("hidden");
      estadoFotoEl.textContent = "";
    }
    actualizarAvisoMultiRef();
  });

  // UGC: alternativa a producto/foto -- reusar una imagen YA generada en
  // Product Shot, con picker VISUAL de miniaturas (Fase 3, Brief AD: no un
  // selector por nombre/preset/fecha, a diferencia de como era antes en
  // Motion -- ver comentario en la vieja version de este archivo. En Motion
  // esta misma reutilizacion ahora se dispara desde el boton "Animar" de
  // cada tarjeta de la galeria de Product Shot, ver marketingResultadoTarjetaHtml/
  // cargarGaleriaMarketing, asi que no necesita un selector propio aca).
  let usarGeneradaCheckbox = null;
  let gridImagenGenerada = null;
  let imagenGeneradaSeleccionada = "";
  if (esUgc) {
    usarGeneradaCheckbox = document.getElementById("marketing-usar-generada");
    gridImagenGenerada = document.getElementById("marketing-producto-generado-grid");
    let productShotResultados = [];
    const cargarGridImagenGenerada = async () => {
      if (gridImagenGenerada.dataset.cargado) return;
      try {
        productShotResultados = await fetchJson("/api/marketing/resultados?categoria=product_shot");
      } catch (err) { /* grid queda vacio */ }
      gridImagenGenerada.innerHTML = productShotResultados.length
        ? productShotResultados.map((r) => `
            <div class="miniatura-select" data-ruta="${escapeHtml(r.ruta)}">
              <img src="${r.resultado_url}" alt="Product shot">
            </div>`).join("")
        : `<p class="vacio">${I18N.t("app.cargarGridImagenGenerada.no_hay_product_shots_generados")}</p>`;
      gridImagenGenerada.querySelectorAll(".miniatura-select").forEach((el) => {
        el.addEventListener("click", () => {
          const yaSeleccionado = el.classList.contains("seleccionado");
          gridImagenGenerada.querySelectorAll(".miniatura-select").forEach((o) => o.classList.remove("seleccionado"));
          imagenGeneradaSeleccionada = yaSeleccionado ? "" : el.dataset.ruta;
          if (!yaSeleccionado) el.classList.add("seleccionado");
        });
      });
      gridImagenGenerada.dataset.cargado = "1";
    };
    usarGeneradaCheckbox.addEventListener("change", async () => {
      const activo = usarGeneradaCheckbox.checked;
      gridImagenGenerada.classList.toggle("hidden", !activo);
      document.getElementById("marketing-producto-bloque").classList.toggle("hidden", activo);
      if (activo) {
        // Excluyente con producto/foto (backend exige exactamente UNA
        // fuente) -- limpiar cualquier seleccion/archivo previo al ocultar
        // el bloque, para que no viaje "invisible" en el submit.
        contProductos.querySelectorAll(".miniatura-select.seleccionado").forEach((o) => o.classList.remove("seleccionado"));
        fotoInput.value = "";
        previewFoto.classList.add("hidden");
        await cargarGridImagenGenerada();
      } else {
        imagenGeneradaSeleccionada = "";
        gridImagenGenerada.querySelectorAll(".miniatura-select.seleccionado").forEach((o) => o.classList.remove("seleccionado"));
      }
      actualizarCostoMarketing();
    });
  }

  // product_shot/ugc: personaje de seleccion UNICA. En ugc, visible solo si
  // el preset elegido lo requiere (ver MARKETING_UGC_REQUIERE_PERSONAJE /
  // marketing.py PRESETS_UGC); en product_shot, SIEMPRE visible y opcional
  // (Fase 3, Brief AD -- ningun preset de product shot lo exige).
  let contPersonajes = null;
  const presetSelect = document.getElementById("marketing-preset");
  // UI-PROMPT (1.30.0): el preset de Motion antepone un texto (en inglés) al prompt; se muestra y se puede quitar antes de enviar.
  if (esMotion) {
    const pintarTextoPreset = async () => {
      const p = document.getElementById("marketing-preset-texto-p");
      if (!p) return;
      try {
        window.__presetsMotionTexto = window.__presetsMotionTexto || (await fetchJson("/api/marketing/presets-texto")).motion;
        const t = window.__presetsMotionTexto[presetSelect.value] || "";
        p.textContent = I18N.t("app.renderPanelMarketing.texto_preset_antepuesto", { texto: t });
      } catch (e) { p.textContent = ""; }
    };
    presetSelect.addEventListener("change", pintarTextoPreset);
    pintarTextoPreset();
  }
  const actualizarVisibilidadPersonaje = () => {
    if (!esUgc) return; // product_shot no oculta el bloque, no hace falta nada aca
    const requiere = MARKETING_UGC_REQUIERE_PERSONAJE[presetSelect.value];
    document.getElementById("marketing-personaje-bloque").classList.toggle("hidden", !requiere);
    if (!requiere) contPersonajes.querySelectorAll(".miniatura-select.seleccionado").forEach((o) => o.classList.remove("seleccionado"));
  };
  if (mostrarBloquePersonaje) {
    // Uno o varios personajes (1.0.8): selector de elementos.
    contPersonajes = document.getElementById("marketing-personajes");
    contPersonajes.addEventListener("change", () => actualizarCostoMarketing());
    if (esUgc) {
      presetSelect.addEventListener("change", actualizarVisibilidadPersonaje);
      actualizarVisibilidadPersonaje();
    }
  }

  // Costo estimado -- SIEMPRE client-side con las mismas tablas que el
  // resto del pipeline (precioModeloImagen/costoEstimadoTexto), nunca un
  // endpoint de precio nuevo (ver Fase 0).
  const modeloImagenSel = document.getElementById("marketing-modelo-imagen");
  const modeloVideoSel = document.getElementById("marketing-modelo-video");
  const duracionInput = document.getElementById("marketing-duracion");
  const resolucionSel = document.getElementById("marketing-resolucion");

  // Imagen de producto/frame base: el producto + cada personaje son
  // referencias (GPT Image las cobra; Product Shot sale 1:1, UGC 9:16).
  const nPersonajesMk = () => (contPersonajes ? contPersonajes.querySelectorAll(".miniatura-select.seleccionado").length : 0);
  // 1.33.4: Marketing Studio (Higgsfield) deja elegir resolución (1K por defecto, la más barata); el coste se calcula con ESA resolución y las referencias.
  const resImagenBloque = document.getElementById("marketing-res-imagen-bloque");
  const resImagenSel = document.getElementById("marketing-res-imagen");
  const esMarketingStudio = () => !!modeloImagenSel && /^marketing-studio\/image\//.test(modeloImagenSel.value);
  const recalcularCosteHg = async () => {
    if (!modeloImagenSel) return;
    resImagenBloque?.classList.toggle("hidden", !esMarketingStudio() || categoria !== "product_shot");
    if (!esMarketingStudio()) return;
    const slug = modeloImagenSel.value;
    hgCostesCine.set(slug, await costeHiggsfield(slug, { resolution: (resImagenSel?.value || "1K").toLowerCase(), quality: "high", n_referencias: 1 + nPersonajesMk() }));
    actualizarCostoMarketing();
  };
  const costeImagenMarketing = () => precioModeloImagen(modeloImagenSel.value, 1 + nPersonajesMk(), esUgc ? "9:16" : "1:1");
  const limitarPersonajesMk = () => {
    if (!contPersonajes || !modeloImagenSel) return;
    const tope = maxRefsModeloImagen(modeloImagenSel.value);
    SelectorElementos.de(contPersonajes)?.fijarMaximo(tope ? tope - 1 : null,
      tope ? I18N.t("app.limitarPersonajesMk.admite_imagenes_de_referencia_el", { value: etiquetaModeloImagen(modeloImagenSel.value), tope: tope }) : "");
  };
  const actualizarCostoMarketing = () => {
    const costoEl = document.getElementById("marketing-costo");
    if (!costoEl) return;
    limitarPersonajesMk();
    if (categoria === "product_shot") {
      pintarCoste(costoEl, (" " + I18N.t("app.actualizarCostoMarketing.por_imagen", { v: fmtUsd(costeImagenMarketing()) }) + ""));
    } else if (categoria === "motion") {
      pintarCoste(costoEl, costoEstimadoTexto(modeloVideoSel.value, duracionInput.value, resolucionSel.value));
    } else if (Lipsync.activa("marketing")) {  // con audio solo se paga la imagen: la voz se ve y confirma en la ventana de lip-sync
      pintarCoste(costoEl, (" " + I18N.t("app.actualizarCostoMarketing.por_imagen", { v: fmtUsd(costeImagenMarketing()) }) + ""));
    } else {
      const costeImagen = costeImagenMarketing();
      const textoVideo = costoEstimadoTexto(modeloVideoSel.value, duracionInput.value, resolucionSel.value);
      pintarCoste(costoEl, (" " + I18N.t("app.actualizarCostoMarketing.imagen_base_video", { costeImagen: fmtUsd(costeImagen), textoVideo: textoVideo }) + ""));
    }
  };
  if (modeloImagenSel) modeloImagenSel.addEventListener("change", () => { actualizarCostoMarketing(); recalcularCosteHg(); });
  resImagenSel?.addEventListener("change", recalcularCosteHg);
  contPersonajes?.addEventListener("click", () => setTimeout(recalcularCosteHg, 0));
  recalcularCosteHg();
  if (modeloVideoSel) {
    modeloVideoSel.addEventListener("change", () => {
      actualizarSelectResolucion(resolucionSel, modeloVideoSel.value);
      actualizarCostoMarketing();
      actualizarAvisoMultiRef();
    });
    actualizarSelectResolucion(resolucionSel, modeloVideoSel.value);
    actualizarAvisoMultiRef();
  }
  if (resolucionSel) resolucionSel.addEventListener("change", actualizarCostoMarketing);
  if (duracionInput) duracionInput.addEventListener("input", actualizarCostoMarketing);
  actualizarCostoMarketing();
  document.querySelector('[data-ls-casilla="marketing"]')?.addEventListener("change", actualizarCostoMarketing);

  document.getElementById("form-marketing").addEventListener("submit", async (e) => {
    e.preventDefault();
    const estadoEl = document.getElementById("marketing-estado");
    const preset = presetSelect.value;
    const usarGenerada = !!(usarGeneradaCheckbox && usarGeneradaCheckbox.checked);
    const tipoFuente = usarGenerada ? null : fuenteMk.fuente()?.tipo;
    const productoEl = tipoFuente === "registrado" ? contProductos.querySelector(".miniatura-select.seleccionado") : null;
    const producto = productoEl ? productoEl.dataset.nombre : "";
    const fotoArchivos = tipoFuente === "subir" ? [...fotoInput.files] : [];
    const productoRuta = usarGenerada ? "" : fuenteMk.ruta();
    const imagenGenerada = usarGenerada ? imagenGeneradaSeleccionada : "";

    if (!usarGenerada && !producto && !fotoArchivos.length && !productoRuta) {
      estadoEl.textContent = esMotion ? I18N.t("app.renderPanelMarketing.elige_un_producto_registrado_sube")
        : I18N.t("app.renderPanelMarketing.elige_un_producto_registrado_sube_2");
      return;
    }
    if (esMotion && fotoArchivos.length > 3) {
      estadoEl.textContent = I18N.t("app.renderPanelMarketing.como_maximo_3_fotos_de");
      return;
    }
    if (usarGenerada && !imagenGenerada) {
      estadoEl.textContent = I18N.t("app.renderPanelMarketing.elige_una_imagen_ya_generada");
      return;
    }

    let personaje = "";
    if (mostrarBloquePersonaje) {
      const requierePersonaje = esUgc && MARKETING_UGC_REQUIERE_PERSONAJE[preset];
      // Uno o varios, separados por comas (el backend los separa).
      personaje = [...contPersonajes.querySelectorAll(".miniatura-select.seleccionado")].map((el) => el.dataset.nombre).join(",");
      if (requierePersonaje && !personaje) {
        estadoEl.textContent = I18N.t("app.renderPanelMarketing.este_preset_necesita_elegir_un");
        return;
      }
    }

    const fd = new FormData();
    fd.append("preset", preset);
    if (producto) fd.append("producto", producto);
    fotoArchivos.slice(0, 3).forEach((archivo) => fd.append("producto_foto", archivo));
    if (productoRuta) fd.append("producto_ruta", productoRuta);
    fd.append("prompt_extra", document.getElementById("marketing-prompt-extra").value.trim());
    if (esMotion && document.getElementById("marketing-sin-preset")?.checked) {
      if (!document.getElementById("marketing-prompt-extra").value.trim()) {
        estadoEl.textContent = I18N.t("app.renderPanelMarketing.sin_preset_necesita_texto");
        return;
      }
      fd.append("sin_preset", "true");
    }

    let url;
    if (categoria === "product_shot") {
      url = "/api/marketing/product-shot";
      if (personaje) fd.append("personaje", personaje);
      fd.append("modelo", modeloImagenSel.value);
      if (esMarketingStudio() && resImagenSel) fd.append("resolucion_imagen", resImagenSel.value);
    } else if (categoria === "motion") {
      url = "/api/marketing/motion";
      fd.append("modelo", modeloVideoSel.value);
      fd.append("duracion", parseDuracion(duracionInput.value));
      fd.append("resolucion", resolucionSel.value);
    } else {
      url = "/api/marketing/ugc";
      if (imagenGenerada) fd.append("imagen_generada", imagenGenerada);
      if (personaje) fd.append("personaje", personaje);
      fd.append("modelo_imagen", modeloImagenSel.value);
      fd.append("modelo_video", modeloVideoSel.value);
      fd.append("duracion", parseDuracion(duracionInput.value));
      fd.append("resolucion", resolucionSel.value);
      if (Lipsync.activa("marketing")) fd.append("solo_imagen", "1");  // la voz la pone el lip-sync: no se paga el vídeo mudo
    }

    const costeImagenMk = modeloImagenSel ? costeImagenMarketing() : null;
    const costeVideoMk = modeloVideoSel ? costeVideoEstimado(modeloVideoSel.value, duracionInput.value, resolucionSel.value) : null;   // UI-PS: Product Shot no tiene selector de vídeo
    const costeMarketing = categoria === "product_shot" ? costeImagenMk
      : categoria === "motion" ? costeVideoMk
      : Lipsync.activa("marketing") ? costeImagenMk
      : (costeVideoMk == null ? null : costeImagenMk + costeVideoMk);
    if (!await confirmarGasto(I18N.t("app.renderPanelMarketing.generar_2", { v: MARKETING_ETIQUETAS_CATEGORIA[categoria] || categoria, preset: preset, costeMarketing: textoCosteGasto(costeMarketing) }), costeMarketing)) return;

    const botonGenerar = document.getElementById("marketing-btn-generar");
    botonGenerar.disabled = true;
    estadoEl.textContent = I18N.t("app.renderPanelMarketing.subiendo_y_lanzando");
    let data;
    try {
      const r = await fetch(url, { method: "POST", body: fd });
      data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.renderPanelMarketing.http", { status: r.status }));
    } catch (err) {
      estadoEl.textContent = I18N.t("app.renderPanelMarketing.error", { message: err.message });
      botonGenerar.disabled = false;
      return;
    }
    estadoEl.textContent = I18N.t("app.renderPanelMarketing.procesando");
    try {
      const etiquetaJob = I18N.t("app.renderPanelMarketing.marketing", { v: MARKETING_ETIQUETAS_CATEGORIA[categoria], v2: presets[preset] });
      const job = await esperarJob(data.job_id, etiquetaJob);
      estadoEl.textContent = "";
      document.getElementById("marketing-resultado-nuevo").innerHTML = marketingResultadoNuevoHtml(job.resultado);
      cargarGaleriaMarketing();
      if (job.resultado.tipo_resultado === "imagen") {
        Lipsync.tras("marketing", [{ url: job.resultado.resultado_url }], { destino: "externas/marketing" });
      }
    } catch (err) {
      estadoEl.textContent = I18N.t("app.renderPanelMarketing.error", { message: err.message });
    } finally {
      botonGenerar.disabled = false;
    }
  });
}

function marketingResultadoNuevoHtml(r) {
  const esVideoResultado = r.tipo_resultado === "video";
  const media = esVideoResultado
    ? `<video class="plano-video lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="video" src="${r.resultado_url}" controls autoplay></video>`
    : `<img class="card-thumb lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="imagen" src="${r.resultado_url}">`;
  const etiquetaPreset = (MARKETING_PRESETS[r.categoria] || {})[r.preset] || r.preset;
  return `
    <h3>${I18N.t("app.marketingResultadoNuevoHtml.resultado")}</h3>
    <div class="card resultado-plano">
      ${media}
      <div class="card-body"><p class="card-desc">${escapeHtml(etiquetaPreset)}</p></div>
    </div>`;
}

function marketingResultadoTarjetaHtml(r) {
  const esVideoResultado = r.tipo_resultado === "video";
  const esProductShot = r.categoria === "product_shot";
  const media = esVideoResultado
    ? `<video class="plano-video lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="video" src="${r.resultado_url}" controls></video>`
    : `<img class="card-thumb lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="imagen" src="${r.resultado_url}">`;
  const etiquetaPreset = (MARKETING_PRESETS[r.categoria] || {})[r.preset] || r.preset;
  const detalle = [r.producto, r.personaje].filter(Boolean).map(escapeHtml).join(" + ");
  return `
    <div class="card resultado-plano" data-modelo-filtro="${escapeHtml(r.modelo || MODELO_DESCONOCIDO)}">
      ${media}
      <div class="card-body">
        <p class="card-desc">${escapeHtml(etiquetaPreset)}${detalle ? ` — ${detalle}` : ""}</p>
        ${marcaModeloHtml(r)}
        <p class="card-desc">${r.fecha ? new Date(r.fecha).toLocaleString(I18N.locale) : ""}</p>
        <div class="card-actions">
          ${esProductShot ? `<button type="button" class="mini-btn btn-animar-marketing" data-ruta="${escapeHtml(r.ruta)}">${I18N.t("app.marketingResultadoTarjetaHtml.animar")}</button>` : ""}
          <button type="button" class="mini-btn btn-peligro btn-borrar-marketing" data-ruta="${escapeHtml(r.ruta)}">${I18N.t("app.marketingResultadoTarjetaHtml.eliminar")}</button>
        </div>
        ${esProductShot ? `<div class="animar-panel hidden" data-ruta="${escapeHtml(r.ruta)}"></div>` : ""}
      </div>
    </div>`;
}

// Panel inline "Animar" en cada tarjeta de Product Shot (Fase 3, Brief AD):
// reusa /api/marketing/motion con `imagen_generada` FIJA a la imagen de esa
// tarjeta (no pide producto/foto de nuevo) -- mismos presets/modelo/
// duracion/resolucion que el form generico de Motion, mismas tablas de
// costo client-side (costoEstimadoTexto), con confirm() antes de gastar
// (mismo patron que renderPanelEditarVideo). SIEMPRE crea un resultado
// NUEVO (marketing.generar_motion nunca sobrescribe, ver regla del brief),
// listado junto al resto de "Motion" al refrescar la galeria.
function marketingAnimarPanelHtml() {
  return `
    <label>${I18N.t("app.marketingAnimarPanelHtml.preset_de_movimiento")}</label>
    <select class="animar-preset">
      ${Object.entries(MARKETING_PRESETS.motion).map(([id, etiqueta]) => `<option value="${id}">${escapeHtml(etiqueta)}</option>`).join("")}
    </select>
    <label>${I18N.t("app.marketingAnimarPanelHtml.modelo_de_video")}</label>
    <select class="animar-modelo">${opcionesModeloVideoHtml(MODELO_VIDEO_DEF)}</select>
    <label>${I18N.t("app.marketingAnimarPanelHtml.duracion_segundos_o_auto")}</label>
    <input class="animar-duracion" value="5">
    <label>${I18N.t("app.marketingAnimarPanelHtml.resolucion")}</label>
    <select class="animar-resolucion"></select>
    <span class="costo-estimado animar-costo"></span>
    <button type="button" class="mini-btn btn-gasto animar-generar">${I18N.t("app.marketingAnimarPanelHtml.generar")}</button>
    <p class="estado-linea animar-estado"></p>`;
}

function configurarAnimarPanel(panelEl, ruta) {
  panelEl.innerHTML = marketingAnimarPanelHtml();
  const presetSel = panelEl.querySelector(".animar-preset");
  const modeloSel = panelEl.querySelector(".animar-modelo");
  const duracionInput = panelEl.querySelector(".animar-duracion");
  const resolucionSel = panelEl.querySelector(".animar-resolucion");
  const costoEl = panelEl.querySelector(".animar-costo");
  const estadoEl = panelEl.querySelector(".animar-estado");
  const botonGenerar = panelEl.querySelector(".animar-generar");

  const actualizarCosto = () => {
    pintarCoste(costoEl, costoEstimadoTexto(modeloSel.value, duracionInput.value, resolucionSel.value));
  };
  modeloSel.addEventListener("change", () => {
    actualizarSelectResolucion(resolucionSel, modeloSel.value);
    actualizarCosto();
  });
  actualizarSelectResolucion(resolucionSel, modeloSel.value);
  resolucionSel.addEventListener("change", actualizarCosto);
  duracionInput.addEventListener("input", actualizarCosto);
  actualizarCosto();

  botonGenerar.addEventListener("click", async () => {
    const preset = presetSel.value;
    const modelo = modeloSel.value;
    const duracion = parseDuracion(duracionInput.value);
    const resolucion = resolucionSel.value;
    const etiquetaPreset = MARKETING_PRESETS.motion[preset] || preset;
    const costoTexto = costoEstimadoTexto(modelo, duracionInput.value, resolucion);
    if (!await confirmarGasto(I18N.t("app.configurarAnimarPanel.animar_esta_imagen_coste_estimado", { etiquetaPreset: etiquetaPreset, costoTexto: costoTexto }), costeVideoEstimado(modelo, duracionInput.value, resolucion))) return;

    botonGenerar.disabled = true;
    estadoEl.textContent = I18N.t("app.configurarAnimarPanel.lanzando");
    const fd = new FormData();
    fd.append("preset", preset);
    fd.append("imagen_generada", ruta);
    fd.append("modelo", modelo);
    fd.append("duracion", duracion);
    fd.append("resolucion", resolucion);
    let data;
    try {
      const r = await fetch("/api/marketing/motion", { method: "POST", body: fd });
      data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.configurarAnimarPanel.http", { status: r.status }));
    } catch (err) {
      estadoEl.textContent = I18N.t("app.configurarAnimarPanel.error", { message: err.message });
      botonGenerar.disabled = false;
      return;
    }
    estadoEl.textContent = I18N.t("app.configurarAnimarPanel.procesando");
    try {
      await esperarJob(data.job_id, I18N.t("app.configurarAnimarPanel.marketing_motion", { etiquetaPreset: etiquetaPreset }));
      estadoEl.textContent = "";
      cargarGaleriaMarketing();
    } catch (err) {
      estadoEl.textContent = I18N.t("app.configurarAnimarPanel.error", { message: err.message });
    } finally {
      botonGenerar.disabled = false;
    }
  });
}

async function cargarGaleriaMarketing() {
  const cont = document.getElementById("marketing-galeria");
  if (!cont) return;
  let resultados = [];
  try {
    resultados = await fetchJson("/api/marketing/resultados");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaMarketing.no_se_pudo_cargar_la")}</p>`;
    return;
  }
  if (!resultados.length) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaMarketing.todavia_no_generaste_nada_en")}</p>`;
    return;
  }

  const grupos = new Map(); // categoria -> resultados
  resultados.forEach((r) => {
    if (!grupos.has(r.categoria)) grupos.set(r.categoria, []);
    grupos.get(r.categoria).push(r);
  });
  const orden = ["product_shot", "motion", "ugc"];

  cont.innerHTML = filtroModeloHtml("marketing-filtro-modelo", resultados) + orden.filter((c) => grupos.has(c)).map((c) => `
    <h3 class="externa-grupo-titulo">${MARKETING_ETIQUETAS_CATEGORIA[c]}</h3>
    <div class="grid">${grupos.get(c).map(marketingResultadoTarjetaHtml).join("")}</div>
  `).join("");
  conectarFiltroModelo("marketing-filtro-modelo", cont, ".resultado-plano");

  cont.querySelectorAll(".btn-borrar-marketing").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!await confirmarAccion(I18N.t("app.cargarGaleriaMarketing.borrar_este_resultado"))) return;
      try {
        const r = await fetch(`/api/marketing/resultados?ruta=${encodeURIComponent(btn.dataset.ruta)}`, { method: "DELETE" });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarGaleriaMarketing.http", { status: r.status }));
        cargarGaleriaMarketing();
      } catch (err) {
        avisar(I18N.t("app.cargarGaleriaMarketing.error_al_borrar", { message: err.message }));
      }
    });
  });

  // "Animar" (solo tarjetas de Product Shot, ver marketingResultadoTarjetaHtml):
  // toggle del panel inline, con inicializacion perezosa (recien arma el
  // form la primera vez que se abre, mismo patron que el edit-panel de
  // tarjetaConRefs).
  cont.querySelectorAll(".btn-animar-marketing").forEach((btn) => {
    btn.addEventListener("click", () => {
      const panel = cont.querySelector(`.animar-panel[data-ruta="${CSS.escape(btn.dataset.ruta)}"]`);
      if (!panel) return;
      const abrir = panel.classList.contains("hidden");
      panel.classList.toggle("hidden", !abrir);
      if (abrir && !panel.dataset.armado) {
        configurarAnimarPanel(panel, btn.dataset.ruta);
        panel.dataset.armado = "1";
      }
    });
  });
}

// ──────────────────────────────────────────────
// Vista "Externa": animar con Kling una imagen que no paso por el flujo
// escena->plano (p.ej. generada con Higgsfield). Llama directo a
// /api/animar-externa (imagen subida + prompt de movimiento), sin depender
// de proyecto/escena/plano.
// ──────────────────────────────────────────────
function mostrarExterna() {
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarExterna.animar_imagen_externa")}</h2></div>
    <form id="form-externa" class="panel-crear">
      ${fuenteImagenHtml()}
      <div id="externa-subir-campo">
        <input type="file" id="externa-imagen" accept="image/*">
        <img id="externa-preview" class="card-thumb hidden" alt="preview">
      </div>
      <div id="externa-ubicacion-campo">
        <div id="externa-ubicacion" data-elementos="ubicaciones" data-vacio="${I18N.t("app.mostrarExterna.ninguna")}"></div>
        <p class="ayuda-campo">${I18N.t("app.mostrarExterna.la_foto_de_la_ubicacion")}</p>
      </div>
      <details id="externa-avanzado" class="externa-avanzado">
        <summary>${I18N.t("app.mostrarExterna.avanzado")}</summary>
        <label class="mt-check"><input type="radio" name="externa-modo" value="normal" checked> <span>${I18N.t("app.mostrarExterna.modo_normal")}</span></label>
        <label class="mt-check"><input type="radio" name="externa-modo" value="referencia"> <span>${I18N.t("app.mostrarExterna.modo_referencia")}</span></label>
        <label class="mt-check"><input type="radio" name="externa-modo" value="inicio_fin"> <span>${I18N.t("app.mostrarExterna.modo_inicio_fin")}</span></label>
        <div id="externa-extra" class="hidden">
          <label class="etiqueta-campo" id="externa-extra-etq" for="externa-extra-imagen"></label>
          <input type="file" id="externa-extra-imagen" accept="image/*">
          <img id="externa-extra-preview" class="card-thumb hidden" alt="">
          <p class="ayuda-campo" id="externa-extra-ayuda"></p>
          <p class="ayuda-campo" id="externa-extra-permisividad"></p>
          <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.mostrarExterna.t_formato")}</span>
            <select id="externa-formato"><option value="">${I18N.t("app.mostrarExterna.formato_auto")}</option><option value="9:16">9:16</option><option value="16:9">16:9</option><option value="1:1">1:1</option></select></label>
          <p class="ayuda-campo hidden" id="externa-aviso-caras"></p>
        </div>
      </details>
      <label class="mt-check"><input type="checkbox" id="externa-con-audio"> <span>${I18N.t("app.mostrarExterna.con_audio")}</span></label>
      <p class="ayuda-campo hidden" id="externa-audio-ayuda">${I18N.t("app.mostrarExterna.con_audio_ayuda")}</p>
      <div id="externa-campos-video" class="externa-campos-video">
        <label class="campo-t campo-t-ancho"><span class="etiqueta-campo">${I18N.t("app.mostrarExterna.t_prompt")}</span><textarea id="externa-prompt" placeholder="${I18N.t("app.mostrarExterna.prompt_de_movimiento_en_ingles")}" required></textarea></label>
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.mostrarExterna.t_modelo")}</span><select id="externa-modelo">${opcionesModeloVideoHtml(MODELO_VIDEO_DEF)}</select></label>
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.mostrarExterna.t_duracion")}</span><input id="externa-duracion" value="5" placeholder='segundos o "auto"'></label>
        <span class="costo-estimado" id="externa-costo"></span>
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.mostrarExterna.t_resolucion")}</span><select id="externa-resolucion"></select></label>
      </div>
      <div class="externa-carpeta-fila">
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.mostrarExterna.t_carpeta")}</span><select id="externa-carpeta"><option value="">${I18N.t("app.mostrarExterna.sin_carpeta")}</option></select></label>
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.mostrarExterna.t_carpeta_nueva")}</span><input type="text" id="externa-carpeta-nueva" placeholder="${I18N.t("app.mostrarExterna.nombre_de_carpeta")}"></label>
        <button type="button" class="mini-btn" id="btn-crear-carpeta-externa">${I18N.t("app.mostrarExterna.crear")}</button>
        <button type="button" class="mini-btn" id="btn-renombrar-carpeta-externa">${I18N.t("app.mostrarExterna.renombrar")}</button>
        <button type="button" class="mini-btn btn-peligro" id="btn-borrar-carpeta-externa">${I18N.t("app.mostrarExterna.borrar_carpeta")}</button>
      </div>
      <button type="submit" class="mini-btn btn-gasto" id="externa-enviar">${I18N.t("app.mostrarExterna.animar")}</button>
      <p class="estado-linea" id="externa-estado"></p>
    </form>
    <div id="externa-galeria"><p class="cargando">${I18N.t("app.mostrarExterna.cargando")}</p></div>`;

  const imagenInput = document.getElementById("externa-imagen");
  const preview = document.getElementById("externa-preview");
  // Imagen a animar: subida, de una galeria o generada (1.0.8).
  const fuenteExterna = conectarFuenteImagen(document.querySelector("#form-externa .fuente-imagen"), {
    pestanas: [
      { clave: "subir", titulo: I18N.t("app.fuenteExterna.subir"), nodos: [document.getElementById("externa-subir-campo")] },
      // 1.0.10: lo que hacia la antigua «Generar con Seedance».
      { clave: "ubicacion", titulo: I18N.t("app.fuenteExterna.ubicacion_de_la_biblioteca"), nodos: [document.getElementById("externa-ubicacion-campo")] },
    ],
  });
  imagenInput.addEventListener("change", () => {
    const archivo = imagenInput.files[0];
    if (!archivo) {
      preview.classList.add("hidden");
      return;
    }
    preview.src = URL.createObjectURL(archivo);
    preview.classList.remove("hidden");
  });

  // «Animar con audio» (lip-sync): la imagen habla con un audio; el flujo (audio, modelo, coste) es el de la ventana de Cine.
  const conAudio = document.getElementById("externa-con-audio");
  conAudio.addEventListener("change", () => {
    const on = conAudio.checked;
    document.getElementById("externa-campos-video").classList.toggle("hidden", on);
    document.getElementById("externa-audio-ayuda").classList.toggle("hidden", !on);
    document.getElementById("externa-prompt").required = !on;
    document.getElementById("externa-enviar").textContent = I18N.t(on ? "app.mostrarExterna.elegir_audio" : "app.mostrarExterna.animar");
  });

  const modeloSel = document.getElementById("externa-modelo");
  const duracionInput = document.getElementById("externa-duracion");
  const resolucionSel = document.getElementById("externa-resolucion");
  const actualizarCosto = () => {
    document.getElementById("externa-costo").textContent = costoEstimadoTexto(modeloSel.value, duracionInput.value, resolucionSel.value);
  };
  modeloSel.addEventListener("change", () => {
    actualizarSelectResolucion(resolucionSel, modeloSel.value);
    actualizarCosto();
  });
  resolucionSel.addEventListener("change", actualizarCosto);
  duracionInput.addEventListener("input", actualizarCosto);
  actualizarSelectResolucion(resolucionSel, modeloSel.value);
  actualizarCosto();

  // 1.31.2 (B): modos «con imagen de referencia» y «imagen inicial + final (transformar)»
  const modoExterna = () => document.querySelector('input[name="externa-modo"]:checked')?.value || "normal";
  let modelosAv = null;
  const extraInput = document.getElementById("externa-extra-imagen");
  const NIVELES_PERM = { permisivo: I18N.t("app.mostrarExterna.perm_permisivo"), normal: I18N.t("app.mostrarExterna.perm_normal"), estricto: I18N.t("app.mostrarExterna.perm_estricto") };
  const nivel = (p) => NIVELES_PERM[p] || I18N.t("app.mostrarExterna.perm_desconocido");
  const costeAvanzado = () => {
    const modo = modoExterna();
    if (modo === "normal" || !modelosAv) return null;
    const m = (modo === "referencia" ? modelosAv.referencia : modelosAv.flf).find((x) => x.id === modeloSel.value);
    if (!m) return null;
    const dur = Number(duracionInput.value) || 5;
    const precio = m.precios && m.precios[resolucionSel.value] != null ? m.precios[resolucionSel.value] : m.precio_s;
    return precio == null ? null : Math.round(precio * dur * 10000) / 10000;
  };
  const pintarModo = async () => {
    const modo = modoExterna();
    const caja = document.getElementById("externa-extra");
    caja.classList.toggle("hidden", modo === "normal");
    if (modo === "normal") {
      modeloSel.innerHTML = opcionesModeloVideoHtml(MODELO_VIDEO_DEF);
      actualizarSelectResolucion(resolucionSel, modeloSel.value);
      actualizarCosto();
      return;
    }
    if (!modelosAv) { try { modelosAv = await fetchJson("/api/externas/modelos-avanzados"); } catch (err) { document.getElementById("externa-estado").textContent = err.message; return; } }
    const lista = modo === "referencia" ? modelosAv.referencia : modelosAv.flf;
    modeloSel.innerHTML = lista.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.nombre)} · ${fmtUsd(m.precio_s)}/s · ${escapeHtml(nivel(m.permisividad))}</option>`).join("");
    document.getElementById("externa-extra-etq").textContent = I18N.t(modo === "referencia" ? "app.mostrarExterna.etq_referencia" : "app.mostrarExterna.etq_final");
    document.getElementById("externa-extra-ayuda").textContent = I18N.t(modo === "referencia" ? "app.mostrarExterna.ayuda_referencia" : "app.mostrarExterna.ayuda_final");
    pintarModeloAv();
  };
  const pintarModeloAv = () => {
    const modo = modoExterna();
    if (modo === "normal" || !modelosAv) return;
    const m = (modo === "referencia" ? modelosAv.referencia : modelosAv.flf).find((x) => x.id === modeloSel.value);
    if (!m) return;
    resolucionSel.innerHTML = (m.resoluciones || ["720p"]).map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join("");
    document.getElementById("externa-extra-permisividad").textContent = I18N.t("app.mostrarExterna.permisividad_modelo", { nivel: nivel(m.permisividad) });
    // 1.32.1: los modelos de filtro estricto (Seedance) rechazan fotos con rostros realistas: aviso y alternativa ANTES de enviar.
    const av = document.getElementById("externa-aviso-caras");
    av.textContent = m.permisividad === "estricto" ? I18N.t("app.mostrarExterna.aviso_caras", { modelo: m.nombre }) : "";
    av.classList.toggle("hidden", m.permisividad !== "estricto");
    const c = costeAvanzado();
    document.getElementById("externa-costo").textContent = c == null ? "" : `≈ ${fmtUsd(c)}`;
  };
  document.querySelectorAll('input[name="externa-modo"]').forEach((r) => r.addEventListener("change", pintarModo));
  modeloSel.addEventListener("change", pintarModeloAv);
  resolucionSel.addEventListener("change", pintarModeloAv);
  duracionInput.addEventListener("input", pintarModeloAv);
  extraInput.addEventListener("change", () => {
    const f = extraInput.files[0];
    const pv = document.getElementById("externa-extra-preview");
    if (!f) { pv.classList.add("hidden"); return; }
    pv.src = URL.createObjectURL(f);
    pv.classList.remove("hidden");
  });

  cargarCarpetasExterna();
  cargarGaleriaExterna();

  document.getElementById("btn-crear-carpeta-externa").addEventListener("click", async () => {
    const nombre = document.getElementById("externa-carpeta-nueva").value.trim();
    const estadoEl = document.getElementById("externa-estado");
    if (!nombre) return;
    try {
      const r = await fetch("/api/externas/carpetas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ carpeta: nombre }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
      document.getElementById("externa-carpeta-nueva").value = "";
      await cargarCarpetasExterna(data.carpeta);
    } catch (err) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
    }
  });

  document.getElementById("btn-renombrar-carpeta-externa").addEventListener("click", async () => {
    const actual = document.getElementById("externa-carpeta").value;
    const nuevoNombre = document.getElementById("externa-carpeta-nueva").value.trim();
    const estadoEl = document.getElementById("externa-estado");
    if (!actual) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.elige_una_carpeta_no_la");
      return;
    }
    if (!nuevoNombre) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.escribe_el_nuevo_nombre_en");
      return;
    }
    try {
      const r = await fetch(`/api/externas/carpetas/${encodeURIComponent(actual)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nuevo_nombre: nuevoNombre }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
      document.getElementById("externa-carpeta-nueva").value = "";
      await cargarCarpetasExterna(data.carpeta);
      cargarGaleriaExterna();
    } catch (err) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
    }
  });

  document.getElementById("btn-borrar-carpeta-externa").addEventListener("click", async () => {
    const actual = document.getElementById("externa-carpeta").value;
    const estadoEl = document.getElementById("externa-estado");
    if (!actual) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.elige_una_carpeta_no_la_2");
      return;
    }
    if (!await confirmarAccion(I18N.t("app.mostrarExterna.borrar_la_carpeta_solo_funciona", { actual: actual }))) return;
    try {
      const r = await fetch(`/api/externas/carpetas/${encodeURIComponent(actual)}`, { method: "DELETE" });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
      await cargarCarpetasExterna();
    } catch (err) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
    }
  });

  document.getElementById("form-externa").addEventListener("submit", async (e) => {
    e.preventDefault();
    const estadoEl = document.getElementById("externa-estado");
    const tipoFuente = fuenteExterna.fuente()?.tipo;
    const archivo = tipoFuente === "subir" ? imagenInput.files[0] : null;
    const ubicacion = tipoFuente === "ubicacion"
      ? document.querySelector("#externa-ubicacion .miniatura-select.seleccionado")?.dataset.nombre || "" : "";
    const imagenRuta = tipoFuente === "subir" || tipoFuente === "ubicacion" ? "" : fuenteExterna.ruta();
    const prompt = document.getElementById("externa-prompt").value.trim();
    if (conAudio.checked) {
      // Lip-sync: la imagen pasa a una URL de salidas/ y se abre la ventana de audio (no gasta hasta confirmar allí).
      if (!archivo && !imagenRuta && !ubicacion) { estadoEl.textContent = I18N.t("app.mostrarExterna.falta_la_imagen"); return; }
      const fdA = new FormData();
      if (archivo) fdA.append("imagen", archivo);
      else if (ubicacion) fdA.append("ubicacion", ubicacion);
      else fdA.append("imagen_ruta", imagenRuta);
      const botonA = e.submitter || document.getElementById("externa-enviar");
      botonA.disabled = true;
      estadoEl.textContent = I18N.t("app.mostrarExterna.preparando_imagen");
      try {
        const r = await fetch("/api/externas/imagen-para-audio", { method: "POST", body: fdA });
        const d = await r.json();
        if (!r.ok) throw new Error(d.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
        estadoEl.textContent = "";
        const carpeta = document.getElementById("externa-carpeta").value;
        Lipsync.abrir({ modo: "A", imagenUrl: d.url, proyecto: "", destino: carpeta ? `externas/${carpeta}` : "externas",
          alTerminar: cargarGaleriaExterna });
      } catch (err) {
        estadoEl.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
      } finally {
        botonA.disabled = false;
      }
      return;
    }
    if ((!archivo && !imagenRuta && !ubicacion) || !prompt) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.falta_la_imagen_o_el");
      return;
    }

    const modoAv = modoExterna();
    if (modoAv !== "normal") {
      // 1.31.2 (B): referencia o transformación inicio → final
      const extra = extraInput.files[0];
      if (ubicacion) { estadoEl.textContent = I18N.t("app.mostrarExterna.avanzado_sin_ubicacion"); return; }
      if (!extra) { estadoEl.textContent = I18N.t(modoAv === "referencia" ? "app.mostrarExterna.falta_referencia" : "app.mostrarExterna.falta_final"); return; }
      const fdv = new FormData();
      if (archivo) fdv.append("imagen", archivo); else fdv.append("imagen_ruta", imagenRuta);
      fdv.append(modoAv === "referencia" ? "referencia" : "final", extra);
      fdv.append("modo", modoAv);
      fdv.append("prompt_movimiento", prompt);
      fdv.append("modelo", modeloSel.value);
      fdv.append("duracion", parseDuracion(duracionInput.value));
      fdv.append("resolucion", resolucionSel.value);
      fdv.append("carpeta", document.getElementById("externa-carpeta").value);
      fdv.append("formato", document.getElementById("externa-formato")?.value || "");
      const costeAv = costeAvanzado();
      const mAv = (modoAv === "referencia" ? modelosAv.referencia : modelosAv.flf).find((x) => x.id === modeloSel.value);
      const avisoCaras = mAv && mAv.permisividad === "estricto" ? "\n\n" + I18N.t("app.mostrarExterna.aviso_caras", { modelo: mAv.nombre }) : "";
      const nombreAv = archivo ? archivo.name : imagenRuta.split("/").pop();
      if (!await confirmarGasto(I18N.t("app.mostrarExterna.avanzado_confirmar", { nombre: nombreAv, modelo: modeloSel.value, modo: I18N.t(modoAv === "referencia" ? "app.mostrarExterna.modo_referencia" : "app.mostrarExterna.modo_inicio_fin"), coste: textoCosteGasto(costeAv) }) + avisoCaras, costeAv)) return;
      const botonAv = e.submitter || document.querySelector('#form-externa button[type="submit"]');
      if (botonAv) botonAv.disabled = true;
      estadoEl.textContent = I18N.t("app.mostrarExterna.subiendo_y_lanzando");
      try {
        const r = await fetch("/api/animar-externa/avanzado", { method: "POST", body: fdv });
        const d = await r.json();
        if (!r.ok) throw new Error(d.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
        estadoEl.textContent = I18N.t("app.mostrarExterna.procesando");
        await esperarJob(d.job_id, I18N.t("app.mostrarExterna.animar_externa", { name: nombreAv }));
        estadoEl.textContent = "";
        cargarGaleriaExterna();
      } catch (err) {
        estadoEl.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
      } finally {
        if (botonAv) botonAv.disabled = false;
      }
      return;
    }

    const fd = new FormData();
    if (archivo) fd.append("imagen", archivo);
    else if (ubicacion) fd.append("ubicacion", ubicacion);
    else fd.append("imagen_ruta", imagenRuta);
    fd.append("prompt_movimiento", prompt);
    fd.append("modelo", modeloSel.value);
    fd.append("duracion", parseDuracion(duracionInput.value));
    fd.append("resolucion", document.getElementById("externa-resolucion").value);
    fd.append("carpeta", document.getElementById("externa-carpeta").value);

    // QA A2: confirmacion con coste y boton desactivado mientras envia (un
    // doble clic lanzaba dos animaciones pagadas).
    const costeExterna = costeVideoEstimado(modeloSel.value, duracionInput.value, resolucionSel.value);
    const nombreImagen = archivo ? archivo.name : ubicacion ? I18N.t("app.mostrarExterna.ubicacion", { ubicacion: ubicacion }) : imagenRuta.split("/").pop();
    if (!await confirmarGasto(I18N.t("app.mostrarExterna.animar_con_s", { nombreImagen: nombreImagen, value: modeloSel.value, value2: duracionInput.value, value3: resolucionSel.value, costeExterna: textoCosteGasto(costeExterna) }), costeExterna)) return;
    const botonAnimar = e.submitter || document.querySelector('#form-externa button[type="submit"]');
    if (botonAnimar) botonAnimar.disabled = true;

    estadoEl.textContent = I18N.t("app.mostrarExterna.subiendo_y_lanzando");
    let data;
    try {
      const r = await fetch("/api/animar-externa", { method: "POST", body: fd });
      data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
    } catch (err) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
      if (botonAnimar) botonAnimar.disabled = false;
      return;
    }
    estadoEl.textContent = I18N.t("app.mostrarExterna.procesando");

    try {
      await esperarJob(data.job_id, I18N.t("app.mostrarExterna.animar_externa", { name: nombreImagen }));
      estadoEl.textContent = "";
      cargarGaleriaExterna();
    } catch (err) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
    } finally {
      if (botonAnimar) botonAnimar.disabled = false;
    }
  });
}

async function cargarCarpetasExterna(seleccionar) {
  const sel = document.getElementById("externa-carpeta");
  if (!sel) return;
  const previa = seleccionar ?? sel.value;
  let carpetas = [];
  try {
    carpetas = await fetchJson("/api/externas/carpetas");
  } catch (err) {
    return;
  }
  sel.innerHTML = `<option value="">${I18N.t("app.cargarCarpetasExterna.sin_carpeta")}</option>` +
    carpetas.map((c) => `<option value="${escapeHtml(c)}" ${c === previa ? "selected" : ""}>${escapeHtml(c)}</option>`).join("");
}

async function cargarGaleriaExterna() {
  const cont = document.getElementById("externa-galeria");
  if (!cont) return;
  let videos = [];
  try {
    videos = await fetchJson("/api/externas/videos");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaExterna.no_se_pudo_cargar_la")}</p>`;
    return;
  }
  if (!videos.length) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaExterna.todavia_no_hay_videos_animados")}</p>`;
    return;
  }

  const grupos = new Map(); // nombre de carpeta ("" = raiz) -> videos
  videos.forEach((v) => {
    const clave = v.carpeta || "";
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(v);
  });
  const claves = [...grupos.keys()].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)));

  cont.innerHTML = filtroModeloHtml("externa-filtro-modelo", videos) + claves.map((clave) => `
    <h3 class="externa-grupo-titulo">${clave ? escapeHtml(clave) : I18N.t("app.cargarGaleriaExterna.sin_carpeta")}</h3>
    <div class="grid">${grupos.get(clave).map(videoExternoTarjetaHtml).join("")}</div>
  `).join("");
  conectarFiltroModelo("externa-filtro-modelo", cont, ".resultado-plano");

  cont.querySelectorAll(".btn-borrar-video-externo").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!await confirmarAccion(I18N.t("app.cargarGaleriaExterna.borrar_este_video"))) return;
      try {
        const r = await fetch(`/api/externas/videos?ruta=${encodeURIComponent(btn.dataset.ruta)}`, { method: "DELETE" });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarGaleriaExterna.http", { status: r.status }));
        cargarGaleriaExterna();
      } catch (err) {
        avisar(I18N.t("app.cargarGaleriaExterna.error_al_borrar", { message: err.message }));
      }
    });
  });
}

function videoExternoTarjetaHtml(v) {
  return `
    <div class="card resultado-plano" data-modelo-filtro="${escapeHtml(v.modelo || MODELO_DESCONOCIDO)}">
      <video class="plano-video lightbox-trigger" data-lightbox-url="${v.url}" data-lightbox-tipo="video" src="${v.url}" controls></video>
      <div class="card-body">
        <p class="card-desc">${escapeHtml(v.nombre)}</p>
        ${marcaModeloHtml(v)}
        <p class="card-desc">${new Date(v.fecha).toLocaleString(I18N.locale)}</p>
        <button type="button" class="mini-btn btn-peligro btn-borrar-video-externo" data-ruta="${escapeHtml(v.ruta)}">${I18N.t("app.videoExternoTarjetaHtml.eliminar")}</button>
      </div>
    </div>`;
}

// ──────────────────────────────────────────────
// "Planos sueltos" de un proyecto NORMAL (Brief R): archivos que el
// pipeline genero SIN escena_id -- hoy en la practica, videos animados
// desde "Plano unico" via POST /api/video/animar (ver docstring de esa
// ruta y _listar_sueltos_proyecto en app.py), invisibles para el resto de
// la galeria porque esta solo lee manifiesto.json. Seccion propia AL
// FINAL de la galeria, claramente separada de las escenas -- vacia/oculta
// si el proyecto no tiene ninguno. Mismo patron visual que
// videoExternoTarjetaHtml (vista "Externa"), reusado aca en vez de
// duplicar CSS nuevo.
// ──────────────────────────────────────────────

function sueltoVideoTarjetaHtml(v) {
  // Imagen de origen (si video.generar_video se pudo asociar via el campo
  // "imagen_origen" de su .json, ver _video_suelto_a_dict): se muestra
  // junto al video, NUNCA inventada -- si no hay asociacion fiable
  // (imagen_origen_url viene null), la tarjeta sale solo con el video.
  const miniatura = v.imagen_origen_url
    ? `<img class="card-thumb lightbox-trigger" data-lightbox-url="${v.imagen_origen_url}" data-lightbox-tipo="imagen" src="${v.imagen_origen_url}" title="${I18N.t("app.sueltoVideoTarjetaHtml.imagen_de_origen")}">`
    : "";
  return `
    <div class="card resultado-plano">
      ${miniatura}
      <video class="plano-video lightbox-trigger" data-lightbox-url="${v.url}" data-lightbox-tipo="video" src="${v.url}" controls></video>
      <div class="card-body">
        <p class="card-desc">${escapeHtml(v.prompt_movimiento || v.nombre)}</p>
        ${marcaModeloHtml(v)}
        <p class="card-desc">${v.fecha ? new Date(v.fecha).toLocaleString(I18N.locale) : ""}</p>
        <button type="button" class="mini-btn btn-peligro btn-borrar-suelto" data-ruta="${escapeHtml(v.ruta)}">${I18N.t("app.sueltoVideoTarjetaHtml.eliminar")}</button>
      </div>
    </div>`;
}

function sueltoImagenTarjetaHtml(img) {
  return `
    <div class="card resultado-plano">
      <img class="card-thumb lightbox-trigger" data-lightbox-url="${img.url}" data-lightbox-tipo="imagen" src="${img.url}">
      <div class="card-body">
        <p class="card-desc">${escapeHtml(img.prompt || img.nombre)}</p>
        ${marcaModeloHtml(img)}
        <p class="card-desc">${img.fecha ? new Date(img.fecha).toLocaleString(I18N.locale) : ""}</p>
        <button type="button" class="mini-btn btn-peligro btn-borrar-suelto" data-ruta="${escapeHtml(img.ruta)}">${I18N.t("app.sueltoImagenTarjetaHtml.eliminar")}</button>
      </div>
    </div>`;
}

function seccionSueltosHtml(sueltos) {
  const videos = sueltos?.videos || [];
  const imagenes = sueltos?.imagenes || [];
  if (!videos.length && !imagenes.length) return "";
  return `
    <section class="sueltos-seccion">
      <h3>${I18N.t("app.seccionSueltosHtml.planos_sueltos")} <span class="chip">${I18N.t("app.seccionSueltosHtml.fuera_de_la_estructura_de")}</span></h3>
      <p class="nota-sueltos">${I18N.t("app.seccionSueltosHtml.generados_con_plano_unico_y")}</p>
      <div class="grid">${videos.map(sueltoVideoTarjetaHtml).join("")}${imagenes.map(sueltoImagenTarjetaHtml).join("")}</div>
    </section>`;
}

function bindSueltosSeccion(cont) {
  if (!cont) return;
  cont.querySelectorAll(".btn-borrar-suelto").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!await confirmarAccion(I18N.t("app.bindSueltosSeccion.borrar_este_archivo_suelto_esta"))) return;
      try {
        const r = await fetch(
          `/api/proyectos/${encodeURIComponent(cineProyecto)}/sueltos?ruta=${encodeURIComponent(btn.dataset.ruta)}`,
          { method: "DELETE" }
        );
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || I18N.t("app.bindSueltosSeccion.http", { status: r.status }));
        btn.closest(".card").remove();
      } catch (err) {
        avisar(I18N.t("app.bindSueltosSeccion.error_al_borrar", { message: err.message }));
      }
    });
  });
}

// ──────────────────────────────────────────────
// Vista "Editar video" (ex "Motion Control", Brief AA + AB): tres modos
// sobre el MISMO input (video + personaje del registro o imagen subida) --
// "Animar personaje" (fal-ai/wan-motion, sin cambios de logica respecto a
// la vieja vista Motion Control), "Reemplazar personaje" (fal-ai/
// pixverse/swap) y los demás modos de fal. (1.28.11: se quitaron los modos «Face swap» de MuAPI y de WaveSpeed.)
//
// Los tres modos comparten TODO el resto: subida de video + selector de
// personaje/imagen (seleccion UNICA, misma logica excluyente en los tres),
// deteccion de duracion/resolucion, sistema de jobs y galeria (salidas/
// externas/motion/videos/, listado con GET /api/externas/videos?carpeta=motion,
// carpeta sin cambiar a proposito para que los resultados de los tres
// modos sigan listandose juntos) -- solo cambian los campos propios de
// cada modelo y el endpoint al que postea el form.
// ──────────────────────────────────────────────

const EDITAR_VIDEO_MODOS = {
  // Modo por defecto para cambiar a una persona: foto nueva (GPT Image) + avatar con el audio original (core/recrear.py).
  recrear: {
    etiqueta: I18N.t("app.EDITAR_VIDEO_MODOS.recrear"),
    descripcion: I18N.t("app.EDITAR_VIDEO_MODOS.recrear_descripcion"),
  },
  // Brief "Editar imagen + Motion control", Fase 2 -- panel propio en
  // static/motion_control.js (renderPanelMotionControl).
  motionControl: {
    etiqueta: I18N.t("app.EDITAR_VIDEO_MODOS.motion_control"),
    descripcion: I18N.t("app.EDITAR_VIDEO_MODOS.anima_tu_fotograma_copiando_el"),
  },
  animar: {
    etiqueta: I18N.t("app.EDITAR_VIDEO_MODOS.animar_personaje"),
    descripcion: I18N.t("app.EDITAR_VIDEO_MODOS.tu_personaje_ejecuta_el_movimiento"),
  },
  wanReplace: {
    etiqueta: I18N.t("app.EDITAR_VIDEO_MODOS.reemplazar_personaje_wan"),
    descripcion: I18N.t("app.EDITAR_VIDEO_MODOS.alternativa_a_reemplazar_personaje_con"),
  },
  recast: {
    etiqueta: I18N.t("app.EDITAR_VIDEO_MODOS.recast"),
    descripcion: I18N.t("app.EDITAR_VIDEO_MODOS.recast_descripcion"),
  },
  swap: {
    etiqueta: I18N.t("app.EDITAR_VIDEO_MODOS.reemplazar_personaje"),
    descripcion: I18N.t("app.EDITAR_VIDEO_MODOS.el_video_se_mantiene_intacto"),
  },
  // 1.33.1: edición de un vídeo con IA (Kling O3/Omni/4.0/4.0 Flash, Genjutsu Restyle y Light, vía Higgsfield) -- panel en static/editar_video_ia.js.
  editarIA: {
    etiqueta: I18N.t("app.EDITAR_VIDEO_MODOS.ia_etiqueta"),
    descripcion: I18N.t("app.EDITAR_VIDEO_MODOS.ia_descripcion"),
  },
  // Tanda 4: poner voz a un vídeo (lip-sync vídeo + audio), con la misma ventana de audio que Cine.
  lipsync: {
    etiqueta: I18N.t("app.EDITAR_VIDEO_MODOS.lipsync"),
    descripcion: I18N.t("app.EDITAR_VIDEO_MODOS.lipsync_descripcion"),
  },
};

// $/s de fal-ai/wan-motion (siempre 720p, no elegible) + cargo fijo extra
// si se activa enhance_identity -- mismos numeros que costes.py
// PRECIO_MOTION_CONTROL_POR_SEGUNDO/PRECIO_MOTION_CONTROL_ENHANCE_IDENTITY.
const PRECIO_MOTION_CONTROL_POR_SEGUNDO = 0.06;
// MiniMax recast: salida por segundo (mínimo 5 s) más los tokens del vídeo de entrada. Mismos números que costes.py coste_minimax_recast;
// con los planos detectados manda el cálculo del servidor (/api/videos/duracion).
const PRECIOS_MINIMAX_RECAST_SALIDA = { "768P": 0.085, "1080P": 0.17 };
function costeMinimaxRecast(segundos, resolucion, delServidor) {
  if (delServidor && delServidor[resolucion] != null) return delServidor[resolucion];
  return Math.max(segundos, 5) * PRECIOS_MINIMAX_RECAST_SALIDA[resolucion] + Math.max(segundos * 6750 - 4096, 0) / 1000 * 0.022;
}
const PRECIO_MOTION_CONTROL_ENHANCE_IDENTITY = 0.08;

// Precio de fal-ai/pixverse/swap: FIJO por resolucion hasta 5s de video de
// ENTRADA, se DUPLICA si lo supera (no es un precio por segundo) -- mismos
// numeros que costes.py PRECIOS_PIXVERSE_SWAP (sin "1080p": el enum real
// del modelo no lo admite aunque figure en la tabla de precios de fal, ver
// core.fal_utils.PIXVERSE_SWAP_RESOLUCIONES).
const PRECIOS_PIXVERSE_SWAP = { "360p": 0.15, "540p": 0.15, "720p": 0.20 };
const PIXVERSE_SWAP_DURACION_UMBRAL_DOBLE = 5;

// fal-ai/wan/v2.2-14b/animate/replace: $/s de video de SALIDA, por
// resolucion -- mismos numeros que costes.py PRECIOS_WAN_ANIMATE_REPLACE.
// Sin cargo minimo. guidance_scale/shift
// van FIJOS en 5.0 del lado del SERVIDOR (ver app.py _generar_video_wan_
// replace) -- sin selector en la UI, Fase 1 Brief AD: este modelo no tiene
// un control de intensidad real, asi que se opto por no exponer un slider
// que prometia mas control del que el modelo realmente da.
const PRECIOS_WAN_ANIMATE_REPLACE = { "480p": 0.04, "580p": 0.06, "720p": 0.08 };

function costoMotionControlTexto(segundos, enhanceIdentity) {
  const s = Number(segundos);
  if (!s || s <= 0) return "";
  const coste = s * PRECIO_MOTION_CONTROL_POR_SEGUNDO + (enhanceIdentity ? PRECIO_MOTION_CONTROL_ENHANCE_IDENTITY : 0);
  return ` (~${fmtUsd(coste)} a ${s.toFixed(1)}s${enhanceIdentity ? (" " + I18N.t("app.costoMotionControlTexto.enhance_identity") + "") : ""})`;
}

function costoPixverseSwapTexto(segundos, resolucion) {
  const s = Number(segundos);
  if (!s || s <= 0) return "";
  const base = PRECIOS_PIXVERSE_SWAP[resolucion] ?? PRECIOS_PIXVERSE_SWAP["720p"];
  const coste = s > PIXVERSE_SWAP_DURACION_UMBRAL_DOBLE ? base * 2 : base;
  return ` (~${fmtUsd(coste)} a ${s.toFixed(1)}s = ${fmtUsd(coste / s)}/s, ${resolucion}${s > PIXVERSE_SWAP_DURACION_UMBRAL_DOBLE ? (" " + I18N.t("app.costoPixverseSwapTexto.costo_duplicado_por_superar_5s") + "") : ""})`;
}

// fal cobra Wan por fotogramas (16 = un segundo facturado); sin fps conocidos se suponen 30. Mismo cálculo que costes.py.
function costeWanReplace(segundos, resolucion, delServidor) {
  if (delServidor && delServidor[resolucion] != null) return delServidor[resolucion];
  return segundos * 30 / 16 * (PRECIOS_WAN_ANIMATE_REPLACE[resolucion] ?? PRECIOS_WAN_ANIMATE_REPLACE["480p"]);
}

function costoWanReplaceTexto(segundos, resolucion, delServidor) {
  const s = Number(segundos);
  if (!s || s <= 0) return "";
  const coste = costeWanReplace(s, resolucion, delServidor);
  return ` (~${fmtUsd(coste)} a ${s.toFixed(1)}s = ${fmtUsd(coste / s)}/s, ${resolucion})`;
}

// Metadatos REALES del video (no una estimacion escrita a mano, a diferencia
// de la vieja vista Motion Control): el navegador los lee solo, decodificando
// los metadatos del archivo con un <video> oculto -- sin ffmpeg ni ninguna
// dependencia nueva (confirmado en Fase 0 del Brief AA: es la unica forma
// de conocerlos sin depender de que el servidor tenga ffmpeg instalado,
// cosa que no esta garantizada fuera de esta maquina de desarrollo).
function leerMetadatosVideo(archivo) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(archivo);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve({
        duracion: Number.isFinite(v.duration) ? v.duration : null,
        ancho: v.videoWidth || null,
        alto: v.videoHeight || null,
      });
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ duracion: null, ancho: null, alto: null });
    };
    v.src = url;
  });
}

async function mostrarEditarVideo(modoPedido) {
  const modoInicial = modoPedido && EDITAR_VIDEO_MODOS[modoPedido] && !EDITAR_VIDEO_MODOS[modoPedido].proximamente
    ? modoPedido : Object.keys(EDITAR_VIDEO_MODOS).find((m) => !EDITAR_VIDEO_MODOS[m].proximamente);
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarEditarVideo.editar_video")}</h2></div>
    <div class="tabs" id="editar-video-tabs">
      ${Object.entries(EDITAR_VIDEO_MODOS).map(([clave, m]) => `
        <button type="button" class="tab-btn ${clave === modoInicial ? "active" : ""}" data-modo="${clave}"
          ${m.proximamente ? I18N.t("app.mostrarEditarVideo.disabled_title_proximamente") : ""}>${escapeHtml(m.etiqueta)}${m.proximamente ? (" " + I18N.t("app.mostrarEditarVideo.proximamente") + "") : ""}</button>
      `).join("")}
    </div>
    <div id="editar-video-panel"></div>
    <h3>${I18N.t("app.mostrarEditarVideo.historial")}</h3>
    <div id="motion-galeria"><p class="cargando">${I18N.t("app.mostrarEditarVideo.cargando")}</p></div>`;

  document.querySelectorAll("#editar-video-tabs .tab-btn").forEach((btn) => {
    if (btn.disabled) return;
    btn.addEventListener("click", () => {
      document.querySelectorAll("#editar-video-tabs .tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      fijarRutaDe("editar-video", ["editar-video", aRuta(btn.dataset.modo)]);
      renderPanelEditarVideo(btn.dataset.modo);
    });
  });

  fijarRutaDe("editar-video", ["editar-video", aRuta(modoInicial)], { reemplazar: true });
  renderPanelEditarVideo(modoInicial);
  cargarGaleriaMotion();
}

// «Lip-sync» en Transformar vídeo: sube un vídeo y abre la ventana de audio (modelos de vídeo + audio, coste antes de gastar).
function renderPanelLipsyncVideo(panel) {
  panel.innerHTML = `
    <p class="nota-orientacion-proyecto">${escapeHtml(EDITAR_VIDEO_MODOS.lipsync.etiqueta)}: ${escapeHtml(EDITAR_VIDEO_MODOS.lipsync.descripcion)}</p>
    <div class="nota-campo ls-ayuda-transformar">
      <strong>${I18N.t("lipsync.para_que_sirve")}</strong>
      <ul><li>${I18N.t("lipsync.uso_doblar")}</li><li>${I18N.t("lipsync.uso_frase")}</li><li>${I18N.t("lipsync.uso_dialogo")}</li></ul>
      <p>${I18N.t("lipsync.uso_voz_traducida")}</p>
    </div>
    <form id="form-lipsync-video" class="panel-crear">
      <label class="mt-campo"><span>${I18N.t("app.renderPanelLipsyncVideo.video")}</span>
        <input type="file" id="lsv-video" accept="video/*,.mp4,.mov,.webm,.m4v"></label>
      <video id="lsv-preview" class="card-thumb hidden" controls muted playsinline></video>
      <button type="submit" class="mini-btn btn-primary" id="lsv-enviar">${I18N.t("app.renderPanelLipsyncVideo.elegir_audio")}</button>
      <p class="estado-linea" id="lsv-estado"></p>
    </form>`;
  const entrada = document.getElementById("lsv-video");
  const vista = document.getElementById("lsv-preview");
  entrada.addEventListener("change", () => {
    const f = entrada.files[0];
    vista.classList.toggle("hidden", !f);
    if (f) vista.src = URL.createObjectURL(f);
  });
  document.getElementById("form-lipsync-video").addEventListener("submit", async (e) => {
    e.preventDefault();
    const estadoEl = document.getElementById("lsv-estado");
    const f = entrada.files[0];
    if (!f) { estadoEl.textContent = I18N.t("app.renderPanelLipsyncVideo.falta_el_video"); return; }
    const boton = document.getElementById("lsv-enviar");
    boton.disabled = true;
    estadoEl.textContent = I18N.t("app.renderPanelLipsyncVideo.subiendo");
    try {
      const fd = new FormData();
      fd.append("video", f);
      const r = await fetch("/api/externas/video-para-audio", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || I18N.t("app.mostrarExterna.http", { status: r.status }));
      estadoEl.textContent = "";
      Lipsync.abrir({ modo: "B", videoUrl: d.url, proyecto: "", destino: "externas" });
    } catch (err) {
      estadoEl.textContent = I18N.t("app.mostrarExterna.error", { message: err.message });
    } finally {
      boton.disabled = false;
    }
  });
}

async function renderPanelEditarVideo(modo) {
  const panel = document.getElementById("editar-video-panel");
  if (modo === "motionControl") return renderPanelMotionControl(panel);
  if (modo === "editarIA") return renderPanelEditarVideoIA(panel);
  if (modo === "lipsync") return renderPanelLipsyncVideo(panel);
  const info = EDITAR_VIDEO_MODOS[modo];
  const esAnimar = modo === "animar";
  const esSwap = modo === "swap";
  const esRecast = modo === "recast";
  const esRecrear = modo === "recrear";
  const esWanReplace = modo === "wanReplace" || esRecast;  // el modo MiniMax comparte el panel de Wan (vídeo + referencia + resolución)

  panel.innerHTML = `
    <p class="nota-orientacion-proyecto">${escapeHtml(info.etiqueta)}: ${escapeHtml(info.descripcion)}</p>
    ${esAnimar ? `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("app.renderPanelEditarVideo.aviso")}</span> ${I18N.t("app.renderPanelEditarVideo.el_fondo_del_video_que")}</p>` : ""}
    ${esWanReplace && !esRecast ? `<p class="nota-campo">${I18N.t("app.renderPanelEditarVideo.este_modo_usa_fal_misma")}</p>` : ""}
    ${esSwap || esWanReplace ? `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("app.renderPanelEditarVideo.aviso")}</span> ${I18N.t("app.renderPanelEditarVideo.experimental_reemplazo")}</p>` : ""}
    ${esRecast ? `<p class="nota-campo">${I18N.t("app.renderPanelEditarVideo.recast_guia")}</p>` : ""}
    <p class="nota-campo">${I18N.t("app.renderPanelEditarVideo.sugerencia_para_probar_recorta_tus", { v: "" })}</p>
    <form id="form-editar-video" class="panel-crear">
      <label>${I18N.t("app.renderPanelEditarVideo.video", { v: esAnimar ? I18N.t("app.renderPanelEditarVideo.de_movimiento_actuacion_el_actor") : I18N.t("app.renderPanelEditarVideo.a_editar") })}</label>
      <input type="file" id="ev-video" accept="video/*" required>
      <p class="estado-linea" id="ev-duracion"></p>
      <p class="estado-linea aviso-mismatch hidden" id="ev-video-error"></p>

      <label>${I18N.t("app.renderPanelEditarVideo.imagen_de_referencia_la_persona")}</label>
      ${fuenteImagenHtml()}
      <div id="ev-personaje-campo">
        <div id="ev-personajes" data-elementos="personajes" data-max="1" data-max-motivo="${I18N.t("app.renderPanelEditarVideo.este_modo_usa_una_sola")}"></div>
      </div>
      <div id="ev-subir-campo">
        <input type="file" id="ev-imagen-ref" accept="image/*">
        <img id="ev-imagen-ref-preview" class="card-thumb hidden" alt="${I18N.t("app.renderPanelEditarVideo.preview_referencia")}">
      </div>

      ${esAnimar ? `
      <label>${I18N.t("app.renderPanelEditarVideo.prompt_opcional_guia_adicional_en")}</label>
      <textarea id="ev-prompt" placeholder="${I18N.t("app.renderPanelEditarVideo.opcional_guia_de_texto_adicional")}"></textarea>
      <label><input type="checkbox" id="ev-enhance-identity"> ${I18N.t("app.renderPanelEditarVideo.mejorar_transferencia_de_identidad_facial")}</label>
      ` : ""}

      ${esRecrear ? `
      <label>${I18N.t("app.renderPanelEditarVideo.recrear_modelo")}</label>
      <select id="ev-avatar"><option value="avatar-kling-std" selected>Kling AI Avatar v2 Standard</option><option value="avatar-kling-pro">Kling AI Avatar v2 Pro</option></select>
      <label>${I18N.t("app.renderPanelEditarVideo.recrear_segundo")}</label>
      <input type="number" id="ev-segundo" min="0" step="0.1" value="0.5">
      <label>${I18N.t("app.renderPanelEditarVideo.recrear_vestuario")}</label>
      <select id="ev-vestuario"><option value="personaje" selected>${I18N.t("app.renderPanelEditarVideo.recrear_vestuario_personaje")}</option><option value="original">${I18N.t("app.renderPanelEditarVideo.recrear_vestuario_original")}</option></select>
      <label>${I18N.t("app.renderPanelEditarVideo.recrear_formato")}</label>
      <select id="ev-formato"><option value="original" selected>${I18N.t("app.renderPanelEditarVideo.recrear_formato_original")}</option><option value="9:16">9:16</option><option value="16:9">16:9</option><option value="1:1">1:1</option><option value="4:5">4:5</option></select>
      <label>${I18N.t("app.renderPanelEditarVideo.recrear_indicacion")}</label>
      <textarea id="ev-recrear-prompt" maxlength="500"></textarea>
      <label>${I18N.t("app.renderPanelEditarVideo.recrear_imagen")}</label>
      <input type="file" id="ev-imagen-hecha" accept="image/png,image/jpeg,image/webp">
      ` : ""}

      ${esSwap ? `
      <label>${I18N.t("app.renderPanelEditarVideo.que_reemplazar")}</label>
      <select id="ev-modo-swap">
        <option value="person">${I18N.t("app.renderPanelEditarVideo.cambiar_persona")}</option>
        <option value="object" selected>${I18N.t("app.renderPanelEditarVideo.cambiar_objeto")}</option>
        <option value="background">${I18N.t("app.renderPanelEditarVideo.cambiar_fondo")}</option>
      </select>
      <label>${I18N.t("app.renderPanelEditarVideo.resolucion")}</label>
      <select id="ev-resolucion">
        <option value="360p">360p</option>
        <option value="540p">540p</option>
        <option value="720p" selected>720p</option>
      </select>
      ` : ""}

      ${esWanReplace ? `
      <label>${I18N.t("app.renderPanelEditarVideo.resolucion")}</label>
      <select id="ev-wan-resolucion">
        ${esRecast ? `<option value="768P" selected>768p</option><option value="1080P">1080p</option>`
          : `<option value="480p">480p</option><option value="580p">580p</option><option value="720p" selected>720p</option>`}
      </select>
      ` : ""}
      ${esRecast ? `
      <label>${I18N.t("app.renderPanelEditarVideo.recast_prompt")}</label>
      <textarea id="ev-recast-prompt" maxlength="500" placeholder="${I18N.t("app.renderPanelEditarVideo.recast_prompt_ejemplo")}"></textarea>
      ` : ""}

      <span class="costo-estimado" id="ev-costo"></span>
      <button type="submit" class="mini-btn btn-gasto" id="ev-btn-generar">${I18N.t("app.renderPanelEditarVideo.generar")}</button>
      <p class="estado-linea" id="ev-estado"></p>
    </form>
    <div id="motion-resultado"></div>`;

  const videoInput = document.getElementById("ev-video");
  const contPersonajes = document.getElementById("ev-personajes");
  const imagenRefInput = document.getElementById("ev-imagen-ref");
  const previewImagenRef = document.getElementById("ev-imagen-ref-preview");
  const duracionEl = document.getElementById("ev-duracion");
  const videoErrorEl = document.getElementById("ev-video-error");
  const costoEl = document.getElementById("ev-costo");
  const botonGenerar = document.getElementById("ev-btn-generar");
  const enhanceCheckbox = esAnimar ? document.getElementById("ev-enhance-identity") : null;
  const modoSwapSel = esSwap ? document.getElementById("ev-modo-swap") : null;
  const resolucionSel = esSwap ? document.getElementById("ev-resolucion") : null;
  const wanResolucionSel = esWanReplace ? document.getElementById("ev-wan-resolucion") : null;

  let duracionDetectada = null;
  let sondaVideo = null;   // planos y precio de MiniMax calculados por el servidor
  let medidas = null;      // ancho y alto del vídeo (para el precio de la imagen en «Recrear»)
  let turnoPlan = 0;
  const personajeElegido = () => contPersonajes.querySelector(".miniatura-select.seleccionado")?.dataset.nombre || "";
  const pedirPlanRecrear = async (duracion, personaje) => {
    const f = new FormData();
    f.append("duracion", duracion);
    f.append("ancho", medidas?.ancho || 1080);
    f.append("alto", medidas?.alto || 1920);
    f.append("personaje", personaje);
    f.append("modelo_avatar", document.getElementById("ev-avatar").value);
    f.append("formato", document.getElementById("ev-formato").value);
    f.append("imagen_hecha", document.getElementById("ev-imagen-hecha").files.length ? "true" : "false");
    const r = await fetch("/api/videos/recrear/estimar", { method: "POST", body: f });
    const d = await r.json();
    if (!r.ok) throw new Error(d.detail || r.status);
    return d;
  };
  const textoPlanRecrear = (p) => I18N.t(p.modelo_imagen ? "app.renderPanelEditarVideo.recrear_desglose" : "app.renderPanelEditarVideo.recrear_desglose_propia",
    { imagen: fmtUsd(p.imagen), avatar: fmtUsd(p.avatar), n: p.tramos, salida: p.salida.replace("x", "×") });

  const actualizarCosto = () => {
    if (esRecrear) {
      const turno = ++turnoPlan;
      if (!duracionDetectada) return pintarCoste(costoEl, "");
      pedirPlanRecrear(duracionDetectada, personajeElegido())
        .then((p) => { if (turno === turnoPlan) pintarCoste(costoEl, ` (~${fmtUsd(p.coste_total)} ${textoPlanRecrear(p)})`); })
        .catch(() => { if (turno === turnoPlan) pintarCoste(costoEl, ""); });
      return;
    }
    if (esRecast) {
      if (!duracionDetectada) return pintarCoste(costoEl, "");
      const planoLargo = Math.max(0, ...(sondaVideo?.planos || []));
      if (planoLargo > (sondaVideo?.plano_maximo_recast || 15) + 0.05) {
        videoErrorEl.textContent = I18N.t("app.renderPanelEditarVideo.recast_plano_largo", { v: planoLargo.toFixed(1) });
        videoErrorEl.classList.remove("hidden");
        return pintarCoste(costoEl, "");
      }
      videoErrorEl.classList.add("hidden");
      const total = costeMinimaxRecast(duracionDetectada, wanResolucionSel.value, sondaVideo?.coste_recast);
      pintarCoste(costoEl, ` (~${fmtUsd(total)} ${I18N.t("app.renderPanelEditarVideo.coste_por_segundo", { v: fmtUsd(total / duracionDetectada), n: sondaVideo?.planos?.length || 1 })})`);
      return;
    }
    if (esWanReplace) {
      pintarCoste(costoEl, costoWanReplaceTexto(duracionDetectada, wanResolucionSel.value, sondaVideo?.coste_wan));
      return;
    }
    if (duracionDetectada == null) {
      pintarCoste(costoEl, "");
      return;
    }
    pintarCoste(costoEl, esAnimar
      ? costoMotionControlTexto(duracionDetectada, enhanceCheckbox.checked)
      : costoPixverseSwapTexto(duracionDetectada, resolucionSel.value));
  };
  actualizarCosto();

  if (wanResolucionSel) wanResolucionSel.addEventListener("change", actualizarCosto);

  videoInput.addEventListener("change", async () => {
    const archivo = videoInput.files[0];
    duracionDetectada = null;
    sondaVideo = null;
    videoErrorEl.classList.add("hidden");
    if (!archivo) {
      duracionEl.textContent = "";
      actualizarCosto();
      return;
    }

    duracionEl.textContent = I18N.t("app.renderPanelEditarVideo.leyendo_metadatos_del_video");
    const meta = await leerMetadatosVideo(archivo);
    duracionDetectada = meta.duracion;
    medidas = meta;
    duracionEl.textContent = meta.duracion != null
      ? I18N.t("app.renderPanelEditarVideo.duracion_detectada_s", { v: meta.duracion.toFixed(1), v2: meta.ancho && meta.alto ? ` -- ${meta.ancho}x${meta.alto}` : "" })
      : I18N.t("app.renderPanelEditarVideo.no_se_pudo_leer_la");

    actualizarCosto();

    // Duracion server-side via ffprobe (Fase 4, Brief AD): mas confiable
    // que la lectura del navegador -- para los modos cuyo coste depende de la
    // duracion de ENTRADA. Si ffprobe no esta disponible o falla, el backend
    // devuelve duracion: null y se queda con la lectura del navegador de
    // arriba -- nunca se inventa, ni se bloquea el flujo por esto.
    if (esAnimar || esSwap || esWanReplace || esRecrear) {
      const archivoDeEsteCambio = archivo;
      try {
        const fdProbe = new FormData();
        fdProbe.append("video", archivo);
        const r = await fetch("/api/videos/duracion", { method: "POST", body: fdProbe });
        const data = await r.json();
        // El usuario pudo haber elegido OTRO archivo mientras esto viajaba
        // -- si ya no es el mismo, este resultado quedo viejo, se descarta.
        if (r.ok && data.duracion != null && videoInput.files[0] === archivoDeEsteCambio) {
          duracionDetectada = data.duracion;
          sondaVideo = data;
          duracionEl.textContent = I18N.t("app.renderPanelEditarVideo.duracion_verificada_ffprobe_s", { v: data.duracion.toFixed(1), v2: meta.ancho && meta.alto ? ` -- ${meta.ancho}x${meta.alto}` : "" });
          actualizarCosto();
        }
      } catch (err) { /* sin ffprobe/red, se queda con la duracion del navegador */ }
    }
  });

  // Imagen de referencia: EXACTAMENTE una fuente (el backend lo exige) --
  // un personaje del registro (selector de elementos, maximo 1: estos
  // modelos usan una sola cara), una imagen subida, de una galeria o
  // generada (1.0.8). La pestana abierta decide cual se envia.
  const fuenteEv = conectarFuenteImagen(document.querySelector("#form-editar-video .fuente-imagen"), {
    pestanas: [
      { clave: "personaje", titulo: I18N.t("app.fuenteEv.personaje_del_registro"), nodos: [document.getElementById("ev-personaje-campo")] },
      { clave: "subir", titulo: I18N.t("app.fuenteEv.subir"), nodos: [document.getElementById("ev-subir-campo")] },
    ],
  });

  imagenRefInput.addEventListener("change", () => {
    const archivo = imagenRefInput.files[0];
    if (!archivo) {
      previewImagenRef.classList.add("hidden");
      return;
    }
    previewImagenRef.src = URL.createObjectURL(archivo);
    previewImagenRef.classList.remove("hidden");
    fuenteEv.activar("subir");
  });

  // Imagen enviada desde "Editar imagen" con "Usar como fotograma" (ver
  // static/editar_imagen.js): se carga como imagen de referencia.
  aplicarFotogramaPendienteEditarVideo(imagenRefInput, contPersonajes);

  if (esRecrear) {
    ["ev-avatar", "ev-formato"].forEach((id) => document.getElementById(id).addEventListener("change", actualizarCosto));
    document.getElementById("ev-imagen-hecha").addEventListener("change", (e) => {
      document.getElementById("ev-vestuario").disabled = !!e.target.files.length;   // con una imagen ya hecha no hay nada que vestir
      actualizarCosto();
    });
    contPersonajes.addEventListener("click", () => setTimeout(actualizarCosto, 0));
  }
  if (enhanceCheckbox) enhanceCheckbox.addEventListener("change", actualizarCosto);
  if (modoSwapSel) modoSwapSel.addEventListener("change", actualizarCosto);
  if (resolucionSel) resolucionSel.addEventListener("change", actualizarCosto);

  document.getElementById("form-editar-video").addEventListener("submit", async (e) => {
    e.preventDefault();
    const estadoEl = document.getElementById("ev-estado");
    const videoArchivo = videoInput.files[0];
    const tipoFuente = fuenteEv.fuente()?.tipo;
    const personajeEl = tipoFuente === "personaje" ? contPersonajes.querySelector(".miniatura-select.seleccionado") : null;
    const personaje = personajeEl ? personajeEl.dataset.nombre : "";
    const imagenArchivo = tipoFuente === "subir" ? imagenRefInput.files[0] : null;
    const imagenRuta = fuenteEv.ruta();

    if (!videoArchivo) {
      estadoEl.textContent = I18N.t("app.renderPanelEditarVideo.sube_un_video");
      return;
    }
    const imagenHecha = esRecrear ? document.getElementById("ev-imagen-hecha").files[0] : null;
    if (!personaje && !imagenArchivo && !imagenRuta && !imagenHecha) {
      estadoEl.textContent = I18N.t("app.renderPanelEditarVideo.elige_un_personaje_del_registro");
      return;
    }

    const segundos = duracionDetectada || 5;
    const fd = new FormData();
    fd.append("video", videoArchivo);
    if (personaje) fd.append("personaje", personaje);
    if (imagenArchivo) fd.append("imagen_referencia", imagenArchivo);
    if (imagenRuta) fd.append("imagen_referencia_ruta", imagenRuta);

    let url, etiquetaJob, confirmMsg;
    let costeGasto = null;
    if (esRecrear) {
      const avatar = document.getElementById("ev-avatar").value;
      fd.append("modelo_avatar", avatar);
      fd.append("segundo", document.getElementById("ev-segundo").value || "0.5");
      fd.append("prompt", document.getElementById("ev-recrear-prompt").value.trim());
      fd.append("vestuario", document.getElementById("ev-vestuario").value);
      fd.append("formato", document.getElementById("ev-formato").value);
      if (imagenHecha) fd.append("imagen_hecha", imagenHecha);
      let p;
      try {
        p = await pedirPlanRecrear(segundos, personaje);
      } catch (err) {
        estadoEl.textContent = err.message;
        return;
      }
      costeGasto = p.coste_total;
      confirmMsg = I18N.t("app.renderPanelEditarVideo.recrear_confirmar", { v: personaje || (imagenHecha ? imagenHecha.name : I18N.t("app.renderPanelEditarVideo.imagen_de_referencia_subida")),
        coste: fmtUsd(p.coste_total), desglose: textoPlanRecrear(p) });
      url = "/api/editar-video/recrear";
      etiquetaJob = I18N.t("app.renderPanelEditarVideo.recrear_etiqueta", { v: personaje || videoArchivo.name });
    } else if (esAnimar) {
      const prompt = document.getElementById("ev-prompt").value.trim();
      const enhanceIdentity = enhanceCheckbox.checked;
      fd.append("prompt", prompt);
      fd.append("enhance_identity", enhanceIdentity ? "true" : "false");
      const coste = segundos * PRECIO_MOTION_CONTROL_POR_SEGUNDO + (enhanceIdentity ? PRECIO_MOTION_CONTROL_ENHANCE_IDENTITY : 0);
      costeGasto = coste;
      confirmMsg = I18N.t("app.renderPanelEditarVideo.animar_personaje", { v: personaje ? I18N.t("app.renderPanelEditarVideo.personaje", { personaje: personaje }) : I18N.t("app.renderPanelEditarVideo.imagen_de_referencia_subida") })
        + I18N.t("app.renderPanelEditarVideo.coste_estimado", { coste: fmtUsd(coste), v: duracionDetectada != null ? (" " + I18N.t("app.renderPanelEditarVideo.a_s_detectados", { v: segundos.toFixed(1), v2: enhanceIdentity ? (" " + I18N.t("app.renderPanelEditarVideo.enhance_identity") + "") : "" }) + "") : (" " + I18N.t("app.renderPanelEditarVideo.no_se_pudo_detectar_la") + "") })
        + I18N.t("app.renderPanelEditarVideo.ojo_el_fondo_del_video");
      url = "/api/motion-control/generar";
      etiquetaJob = I18N.t("app.renderPanelEditarVideo.editar_video_animar", { v: personaje || videoArchivo.name });
    } else if (esSwap) {
      const modoSwap = modoSwapSel.value;
      const resolucion = resolucionSel.value;
      fd.append("modo", modoSwap);
      fd.append("resolucion", resolucion);
      const base = PRECIOS_PIXVERSE_SWAP[resolucion];
      const superaCinco = segundos > PIXVERSE_SWAP_DURACION_UMBRAL_DOBLE;
      const coste = superaCinco ? base * 2 : base;
      costeGasto = coste;
      confirmMsg = I18N.t("app.renderPanelEditarVideo.reemplazar_personaje", { v: personaje ? I18N.t("app.renderPanelEditarVideo.personaje", { personaje: personaje }) : I18N.t("app.renderPanelEditarVideo.imagen_de_referencia_subida"), resolucion: resolucion })
        + I18N.t("app.renderPanelEditarVideo.coste_estimado", { coste: fmtUsd(coste), v: duracionDetectada != null ? (" " + I18N.t("app.renderPanelEditarVideo.video_de_s", { v: segundos.toFixed(1), v2: superaCinco ? (" " + I18N.t("app.renderPanelEditarVideo.supera_5s_costo_duplicado") + "") : "" }) + "") : (" " + I18N.t("app.renderPanelEditarVideo.no_se_pudo_detectar_la_2") + "") })
        + I18N.t("app.renderPanelEditarVideo.el_fondo_y_el_resto");
      url = "/api/editar-video/swap";
      etiquetaJob = I18N.t("app.renderPanelEditarVideo.editar_video_swap", { v: personaje || videoArchivo.name });
    } else if (esRecast) {
      const resolucion = wanResolucionSel.value;
      fd.append("resolucion", resolucion);
      fd.append("prompt", document.getElementById("ev-recast-prompt").value.trim());
      const coste = costeMinimaxRecast(segundos, resolucion, sondaVideo?.coste_recast);
      costeGasto = coste;
      confirmMsg = I18N.t("app.renderPanelEditarVideo.recast_confirmar", { v: personaje || I18N.t("app.renderPanelEditarVideo.imagen_de_referencia_subida"),
        resolucion: resolucion, coste: fmtUsd(coste) });
      url = "/api/editar-video/recast";
      etiquetaJob = I18N.t("app.renderPanelEditarVideo.recast_etiqueta", { v: personaje || videoArchivo.name });
    } else {
      const resolucion = wanResolucionSel.value;
      fd.append("resolucion", resolucion);
      const coste = costeWanReplace(segundos, resolucion, sondaVideo?.coste_wan);
      costeGasto = coste;
      confirmMsg = I18N.t("app.renderPanelEditarVideo.reemplazar_personaje_con_wan", { v: personaje ? I18N.t("app.renderPanelEditarVideo.personaje", { personaje: personaje }) : I18N.t("app.renderPanelEditarVideo.imagen_de_referencia_subida"), resolucion: resolucion })
        + I18N.t("app.renderPanelEditarVideo.coste_estimado_2", { coste: fmtUsd(coste), v: duracionDetectada != null ? ` (a ${segundos.toFixed(1)}s)` : (" " + I18N.t("app.renderPanelEditarVideo.no_se_pudo_detectar_la") + "") });
      url = "/api/editar-video/wan-replace";
      etiquetaJob = I18N.t("app.renderPanelEditarVideo.editar_video_wan_replace", { v: personaje || videoArchivo.name });
    }

    if (!await confirmarGasto(confirmMsg, costeGasto)) return;

    botonGenerar.disabled = true;
    estadoEl.textContent = I18N.t("app.renderPanelEditarVideo.subiendo_y_lanzando");
    let data;
    try {
      const r = await fetch(url, { method: "POST", body: fd });
      data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.renderPanelEditarVideo.http", { status: r.status }));
    } catch (err) {
      estadoEl.textContent = I18N.t("app.renderPanelEditarVideo.error", { message: err.message });
      botonGenerar.disabled = false;
      return;
    }
    estadoEl.textContent = I18N.t("app.renderPanelEditarVideo.procesando");
    try {
      const job = await esperarJob(data.job_id, etiquetaJob);
      estadoEl.textContent = "";
      if (job.resultado) mostrarResultadoMotion(job.resultado);
      cargarGaleriaMotion();
    } catch (err) {
      estadoEl.textContent = I18N.t("app.renderPanelEditarVideo.error", { message: err.message });
    } finally {
      botonGenerar.disabled = false;
    }
  });
}

function mostrarResultadoMotion(resultado) {
  const cont = document.getElementById("motion-resultado");
  if (!cont) return;
  const descripcion = resultado.prompt
    || (resultado.modo ? I18N.t("app.mostrarResultadoMotion.modo", { modo: resultado.modo, v: resultado.resolucion || "" }) : null)
    || (resultado.target_gender != null ? I18N.t("app.mostrarResultadoMotion.face_swap_genero_cara", { target_gender: resultado.target_gender, target_index: resultado.target_index }) : null)
    || (resultado.guidance_scale != null ? I18N.t("app.mostrarResultadoMotion.reemplazar_personaje_wan", { v: resultado.resolucion || "" }) : null)
    || I18N.t("app.mostrarResultadoMotion.sin_descripcion");
  cont.innerHTML = `
    <h3>${I18N.t("app.mostrarResultadoMotion.resultado")}</h3>
    <div class="card resultado-plano">
      <video class="plano-video lightbox-trigger" data-lightbox-url="${resultado.video_url}" data-lightbox-tipo="video" src="${resultado.video_url}" controls autoplay></video>
      <div class="card-body">
        <p class="card-desc">${escapeHtml(descripcion)}</p>
      </div>
    </div>`;
}

async function cargarGaleriaMotion() {
  const cont = document.getElementById("motion-galeria");
  if (!cont) return;
  let videos = [];
  try {
    videos = await fetchJson("/api/externas/videos?carpeta=motion");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaMotion.no_se_pudo_cargar_el")}</p>`;
    return;
  }
  if (!videos.length) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaMotion.todavia_no_generaste_ningun_video")}</p>`;
    return;
  }
  cont.innerHTML = filtroModeloHtml("motion-filtro-modelo", videos) + `<div class="grid">${videos.map(videoExternoTarjetaHtml).join("")}</div>`;
  conectarFiltroModelo("motion-filtro-modelo", cont, ".resultado-plano");
  cont.querySelectorAll(".btn-borrar-video-externo").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!await confirmarAccion(I18N.t("app.cargarGaleriaMotion.borrar_este_video"))) return;
      try {
        const r = await fetch(`/api/externas/videos?ruta=${encodeURIComponent(btn.dataset.ruta)}`, { method: "DELETE" });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarGaleriaMotion.http", { status: r.status }));
        cargarGaleriaMotion();
      } catch (err) {
        avisar(I18N.t("app.cargarGaleriaMotion.error_al_borrar", { message: err.message }));
      }
    });
  });
}

// ──────────────────────────────────────────────
// Panel "+ Nuevo" (crear personaje / ubicacion), reutilizado por ambas vistas
// ──────────────────────────────────────────────

// n_refs y modelo para el modo SINTETICO (genera con fal) de crear
// ubicacion/personaje/prop -- en las 2 tabs (Descripcion y Desde foto) de
// los 3 tipos. El pipeline SOLO usa refs[0] al generar planos/videos
// (confirmado leyendo cine.py), asi que generar mas de 1 ref sintetica es
// pagar por refs que nunca se usan -- default 1, subir a 2/4 solo si de
// verdad se van a aprovechar en otro lado.
const N_REFS_SINTETICO_DEFAULT = 1;
const OPCIONES_N_REFS_SINTETICO = [1, 2, 4];

// `tipo`: "personajes"/"ubicaciones"/"props" -- Seedream-ByteDance
// (MODELO_SEEDREAM_BYTEPLUS_ID) solo se ofrece para personajes, porque la
// razon de ser de esa opcion es puntual: sus caras SI pasan el filtro de
// Seedance-ByteDance al animar (a diferencia de las generadas por fal),
// algo que no aplica a ubicaciones/props.
function selectorNRefsModeloSinteticoHtml(tipo) {
  const opcionByteplus = tipo === "personajes"
    ? `<option value="${MODELO_SEEDREAM_BYTEPLUS_ID}" ${datosModeloImagen(MODELO_SEEDREAM_BYTEPLUS_ID)}>${I18N.t("app.selectorNRefsModeloSinteticoHtml.seedream_5_0_pro_bytedance")}</option>`
    : "";
  return `
    <label class="campo-n-refs">${I18N.t("app.selectorNRefsModeloSinteticoHtml.referencias_a_generar")}
      <select name="n_refs" class="select-n-refs-sintetico">
        ${OPCIONES_N_REFS_SINTETICO.map((n) =>
          `<option value="${n}" ${n === N_REFS_SINTETICO_DEFAULT ? "selected" : ""}>${n}</option>`
        ).join("")}
      </select>
    </label>
    <label class="campo-n-refs">${I18N.t("app.selectorNRefsModeloSinteticoHtml.modelo")}
      <select name="modelo" class="select-modelo-sintetico">
        ${agruparOpcionesHtml("imagen", `
        <option value="${MODELO_BARATO_ID}" ${datosModeloImagen(MODELO_BARATO_ID)}>${I18N.t("app.selectorNRefsModeloSinteticoHtml.normal_0_039_img")}</option>
        <option value="${MODELO_SEEDREAM_ID}" selected ${datosModeloImagen(MODELO_SEEDREAM_ID)}>${I18N.t("app.selectorNRefsModeloSinteticoHtml.seedream_5_0_pro_0")}</option>
        <option value="${MODELO_PRO_ID}" ${datosModeloImagen(MODELO_PRO_ID)}>${I18N.t("app.selectorNRefsModeloSinteticoHtml.pro_0_15_img")}</option>
        ${opcionByteplus}
        ${opcionesGptImageHtml(null)}`)}
      </select>
    </label>`;
}

// Campo opcional de "Desde foto": agrega o modifica algo que no esta en la
// foto original (ej. "add a DJ booth stage next to the pool"), ademas de
// mantener lo real de la referencia -- se concatena al prompt de edicion en
// el backend (crear_*_desde_foto), vacio = comportamiento de siempre. Misma
// clase campo-n-refs para que se oculte junto con n_refs/modelo cuando el
// modo es "directa" (ubicaciones): en ese modo no hay llamada a fal que la use.
function campoInstruccionesFotoHtml() {
  return `
    <label class="campo-n-refs">${I18N.t("app.campoInstruccionesFotoHtml.instrucciones_adicionales_opcional_en_ingles")}
      <textarea name="instrucciones" class="campo-instrucciones-foto"
        placeholder="ej: add a DJ booth stage next to the pool"></textarea>
    </label>`;
}

// ubicaciones y personajes tienen modo "directa" ($0, usa las fotos tal
// cual sin llamar a fal) ademas del modo "sintetica" (genera n_refs con el
// modelo elegido) -- props no tiene un modo directa equivalente (Fase 2,
// Brief AD: se sumo "directa" a personajes, mismo patron que ya tenia
// ubicaciones). Modulo-level (no local a panelCrearHtml) porque tambien lo
// usa configurarPanelCrear (funcion separada, mismo archivo, mas abajo).
const TIPOS_CON_MODO_DIRECTA = ["ubicaciones", "personajes"];

function panelCrearHtml(tipo) {
  const singular = tipo === "personajes" ? "personaje" : tipo === "ubicaciones" ? I18N.t("app.panelCrearHtml.ubicacion") : "prop";

  const costeInicial = N_REFS_SINTETICO_DEFAULT * PRECIO_IMAGEN_SEEDREAM;
  const notaCosteInicial = `<p class="coste-nota coste-nota-sintetico">${I18N.t("app.panelCrearHtml.coste_estimado_ref_con_nano", { N_REFS_SINTETICO_DEFAULT: N_REFS_SINTETICO_DEFAULT, costeInicial: fmtUsd(costeInicial) })}</p>`;
  const selectorModo = TIPOS_CON_MODO_DIRECTA.includes(tipo)
    ? `<div class="campo-modo-foto">
        <label><input type="radio" name="modo" value="sintetica" checked> ${I18N.t("app.panelCrearHtml.generar_referencias_ia")}</label>
        <label><input type="radio" name="modo" value="directa"> ${I18N.t("app.panelCrearHtml.usar_fotos_tal_cual_0")}</label>
      </div>`
    : "";

  return `
    <div class="panel-crear">
      <div class="tabs">
        <button type="button" class="tab-btn active" data-tab="descripcion">${I18N.t("app.panelCrearHtml.descripcion")}</button>
        <button type="button" class="tab-btn" data-tab="foto">${I18N.t("app.panelCrearHtml.desde_foto")}</button>
      </div>
      <form class="tab-panel form-descripcion">
        <input type="text" name="nombre" placeholder="${I18N.t("app.panelCrearHtml.nombre_ej_protagonista")}" required>
        <textarea name="descripcion" placeholder="${I18N.t("app.panelCrearHtml.descripcion_fisica_en_ingles")}" required></textarea>
        <label class="campo-proyecto">${I18N.t("app.panelCrearHtml.proyecto")}
          <select name="proyecto" class="select-proyecto-elemento"><option value="">${I18N.t("app.panelCrearHtml.global_todos_los_proyectos")}</option></select>
        </label>
        <p class="ayuda-campo nota-estilo-elemento"></p>
        ${selectorNRefsModeloSinteticoHtml(tipo)}
        ${notaCosteInicial}
        <button type="submit" class="mini-btn btn-gasto btn-crear-descripcion">${botonCosteHtml(I18N.t("app.panelCrearHtml.crear", { singular: singular }), costeInicial)}</button>
      </form>
      <form class="tab-panel form-foto hidden">
        <input type="text" name="nombre" placeholder="${I18N.t("app.panelCrearHtml.nombre_ej_protagonista")}" required>
        <textarea name="descripcion" placeholder="${I18N.t("app.panelCrearHtml.descripcion_opcional_en_ingles")}"></textarea>
        <input type="file" name="foto" accept="image/*" multiple required>
        ${tipo === "personajes" ? `<p class="ayuda-campo aviso-fotos" role="status">${I18N.t("app.panelCrearHtml.fotos_pedir_tres")}</p>` : ""}
        ${campoInstruccionesFotoHtml()}
        <label class="campo-proyecto">${I18N.t("app.panelCrearHtml.proyecto")}
          <select name="proyecto" class="select-proyecto-elemento"><option value="">${I18N.t("app.panelCrearHtml.global_todos_los_proyectos")}</option></select>
        </label>
        <p class="ayuda-campo nota-estilo-elemento"></p>
        ${selectorModo}
        ${selectorNRefsModeloSinteticoHtml(tipo)}
        ${notaCosteInicial}
        <button type="submit" class="mini-btn btn-gasto btn-crear-foto">${botonCosteHtml(I18N.t("app.panelCrearHtml.crear_desde_foto", { singular: singular }), costeInicial)}</button>
      </form>
      <p class="estado-linea"></p>
    </div>`;
}

// Coste de crear un personaje/ubicacion/prop: `nRefs` imagenes generadas.
// Desde descripcion (`nFotos` null) la 1.a sale solo del texto y las demas
// llevan esa 1.a como referencia; desde foto, todas llevan las fotos. GPT
// Image cobra cada referencia; el resto, el precio de tabla por imagen.
function costeCrearElemento(tipo, modelo, nRefs, nFotos) {
  const proporcion = tipo === "ubicaciones" ? "16:9" : "1:1";
  if (!esGptImage(modelo)) return porUnidad(nRefs, precioModeloImagen(modelo));
  if (nFotos == null) return precioModeloImagen(modelo, 0, proporcion) + (nRefs - 1) * precioModeloImagen(modelo, 1, proporcion);
  return nRefs * precioModeloImagen(modelo, Math.max(1, nFotos), proporcion);
}

function configurarPanelCrear(panel, tipo, refrescar) {
  const tabBtns = panel.querySelectorAll(".tab-btn");
  const formDescripcion = panel.querySelector(".form-descripcion");
  const formFoto = panel.querySelector(".form-foto");
  const estadoEl = panel.querySelector(".estado-linea");
  const singular = tipo === "personajes" ? "personaje" : tipo === "ubicaciones" ? I18N.t("app.configurarPanelCrear.ubicacion") : "prop";
  if (tipo === "personajes") {  // lip-sync también al crear un personaje: al terminar se abre «Imagen con audio» con su referencia
    panel.querySelector(".btn-crear-descripcion")?.insertAdjacentHTML("beforebegin", Lipsync.casillaHtml("personaje-descripcion"));
    panel.querySelector(".btn-crear-foto")?.insertAdjacentHTML("beforebegin", Lipsync.casillaHtml("personaje-foto"));
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabBtns.forEach((b) => b.classList.toggle("active", b === btn));
      formDescripcion.classList.toggle("hidden", btn.dataset.tab !== "descripcion");
      formFoto.classList.toggle("hidden", btn.dataset.tab !== "foto");
    });
  });

  // Recalcula el coste visible (nota + boton) de un form ANTES de que el
  // usuario gaste nada, cada vez que cambia n_refs, modelo, o (solo en
  // ubicaciones/Desde foto) el modo sintetica/directa. `modoSelector` es
  // null para personajes (no tiene modo directa).
  function conectarCosteSintetico(form, etiquetaBoton, modoSelector) {
    const selectNRefs = form.querySelector(".select-n-refs-sintetico");
    const selectModelo = form.querySelector(".select-modelo-sintetico");
    const nota = form.querySelector(".coste-nota-sintetico");
    const boton = form.querySelector(".btn-crear-descripcion, .btn-crear-foto");
    if (!selectNRefs || !selectModelo || !nota || !boton) return;

    const camposNRefs = [...form.querySelectorAll(".campo-n-refs")];
    const actualizar = () => {
      const modoRadio = modoSelector ? form.querySelector(`${modoSelector}:checked`) : null;
      if (modoRadio && modoRadio.value === "directa") {
        camposNRefs.forEach((c) => c.classList.add("hidden"));
        selectNRefs.disabled = true;
        selectModelo.disabled = true;
        nota.textContent = I18N.t("app.actualizar.coste_estimado_0_00_usa");
        boton.innerHTML = botonCosteHtml(etiquetaBoton, 0);
        return;
      }
      camposNRefs.forEach((c) => c.classList.remove("hidden"));
      selectNRefs.disabled = false;
      selectModelo.disabled = false;
      const nRefs = Number(selectNRefs.value);
      const fotos = form.querySelector('input[name="foto"]');
      const nombreModelo = selectModelo.options[selectModelo.selectedIndex].textContent.split(" (")[0];
      const coste = costeCrearElemento(tipo, selectModelo.value, nRefs, fotos ? fotos.files.length : null);
      pintarCoste(nota, I18N.t("app.actualizar.coste_estimado_ref_s_con", { nRefs: nRefs, nombreModelo: nombreModelo, coste: fmtUsd(coste) }));
      boton.innerHTML = botonCosteHtml(etiquetaBoton, coste);
    };
    selectNRefs.addEventListener("change", actualizar);
    selectModelo.addEventListener("change", actualizar);
    form.querySelector('input[name="foto"]')?.addEventListener("change", actualizar);  // GPT Image cobra cada foto
    if (modoSelector) form.querySelectorAll(modoSelector).forEach((r) => r.addEventListener("change", actualizar));
  }

  // Proyecto al que se asigna el elemento (o global) y aviso de estilo: en un
  // proyecto de animacion el elemento nace dibujado en su estilo (el backend
  // activa el estilo del proyecto al generarlo).
  fetchJson("/api/proyectos").catch(() => []).then((proyectos) => {
    const activo = proyectoActivoBibliotecas();
    const pActivo = proyectos.find((x) => x.proyecto === activo);
    [formDescripcion, formFoto].forEach((form) => {
      const sel = form.querySelector(".select-proyecto-elemento");
      const nota = form.querySelector(".nota-estilo-elemento");
      sel.insertAdjacentHTML("beforeend", proyectos.map((x) =>
        `<option value="${escapeHtml(x.proyecto)}">${escapeHtml(x.proyecto)}${x.tipo === "animacion" ? (" " + I18N.t("app.configurarPanelCrear.animacion") + "") : ""}</option>`).join(""));
      sel.insertAdjacentHTML("beforeend", `<option value="${PROYECTO_NUEVO}">${I18N.t("app.tarjetaConRefs.proyecto_nuevo_opcion")}</option>`);
      if (pActivo && pActivo.tipo === "animacion") sel.value = pActivo.proyecto;
      const actualizarNota = () => {
        const p = proyectos.find((x) => x.proyecto === sel.value);
        const directa = form.querySelector('input[name="modo"]:checked')?.value === "directa";
        nota.textContent = p && p.tipo === "animacion"
          ? (directa
            ? I18N.t("app.actualizarNota.usar_fotos_tal_cual_conserva")
            : I18N.t("app.actualizarNota.se_creara_dibujado_en_el", { proyecto: p.proyecto }))
          : "";
      };
      sel.addEventListener("change", actualizarNota);
      form.querySelectorAll('input[name="modo"]').forEach((r) => r.addEventListener("change", actualizarNota));
      actualizarNota();
    });
  });

  conectarCosteSintetico(formDescripcion, I18N.t("app.configurarPanelCrear.crear", { singular: singular }), null);
  conectarCosteSintetico(formFoto, I18N.t("app.configurarPanelCrear.crear_desde_foto", { singular: singular }), TIPOS_CON_MODO_DIRECTA.includes(tipo) ? 'input[name="modo"]' : null);

  formDescripcion.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(formDescripcion);
    const body = {
      nombre: fd.get("nombre"),
      descripcion: fd.get("descripcion"),
      n_refs: Number(fd.get("n_refs")) || N_REFS_SINTETICO_DEFAULT,
      modelo: fd.get("modelo") || MODELO_SEEDREAM_ID,
      proyecto: fd.get("proyecto") || null,
    };
    const costeCrear = costeCrearElemento(tipo, body.modelo, body.n_refs, null);
    if (!await confirmarGasto(I18N.t("app.configurarPanelCrear.crear_referencia_s", { v: tipo === "personajes" ? I18N.t("app.configurarPanelCrear.el_personaje") : tipo === "ubicaciones" ? I18N.t("app.configurarPanelCrear.la_ubicacion") : I18N.t("app.configurarPanelCrear.el_prop"), nombre: body.nombre, n_refs: body.n_refs, modelo: etiquetaModeloImagen(body.modelo), costeCrear: textoCosteGasto(costeCrear) }), costeCrear)) return;
    const boton = formDescripcion.querySelector(".btn-crear-descripcion");
    boton.disabled = true;
    estadoEl.textContent = I18N.t("app.configurarPanelCrear.creando");
    try {
      const r = await fetch(`/api/${tipo}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.configurarPanelCrear.http", { status: r.status }));
      estadoEl.textContent = I18N.t("app.configurarPanelCrear.procesando");
      await esperarJob(data.job_id, I18N.t("app.configurarPanelCrear.crear_2", { tipo: tipo, v: fd.get("nombre") }));
      const conAudio = Lipsync.activa("personaje-descripcion");
      refrescar();
      if (tipo === "personajes" && !conAudio) Hoja.proponer(fd.get("nombre"));
      if (conAudio) Lipsync.trasTarjeta("personaje-descripcion", "personajes", fd.get("nombre"), { destino: "externas/personajes" });
    } catch (err) {
      estadoEl.textContent = I18N.t("app.configurarPanelCrear.error", { message: err.message });
      boton.disabled = false;
    }
  });

  // 1.35.1: un personaje necesita 3 fotos (frente, tres cuartos y perfil); con 1 la cara cambia de un plano a otro.
  const avisoFotos = formFoto.querySelector(".aviso-fotos");
  const nFotosElegidas = () => formFoto.querySelector('input[name="foto"]').files.length;
  formFoto.querySelector('input[name="foto"]')?.addEventListener("change", () => {
    if (!avisoFotos) return;
    const n = nFotosElegidas();
    avisoFotos.classList.toggle("aviso-caja", n > 0 && n < 3);
    avisoFotos.textContent = n === 0 ? I18N.t("app.panelCrearHtml.fotos_pedir_tres")
      : n === 1 ? I18N.t("app.configurarPanelCrear.fotos_aviso_una")
      : n < 3 ? I18N.t("app.configurarPanelCrear.fotos_aviso_pocas", { n: n })
      : I18N.t("app.configurarPanelCrear.fotos_bien", { n: n });
  });

  formFoto.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (tipo === "personajes" && nFotosElegidas() < 3
        && !await confirmarAccion(I18N.t("app.configurarPanelCrear.fotos_confirmar", { n: nFotosElegidas(), nombre: formFoto.querySelector('input[name="nombre"]').value.trim() }))) return;
    // new FormData(formFoto) ya incluye n_refs/modelo/instrucciones (y modo,
    // solo en ubicaciones) porque esos campos viven dentro de este <form>.
    const fd = new FormData(formFoto);
    const costeCrearFoto = fd.get("modo") === "directa" ? 0
      : costeCrearElemento(tipo, fd.get("modelo") || MODELO_SEEDREAM_ID, Number(fd.get("n_refs")) || N_REFS_SINTETICO_DEFAULT,
        fd.getAll("foto").filter((f) => f && f.name).length);
    if (!await confirmarGasto(I18N.t("app.configurarPanelCrear.crear_desde_foto_2", { v: fd.get("nombre"), costeCrearFoto: textoCosteGasto(costeCrearFoto) }), costeCrearFoto)) return;
    const boton = formFoto.querySelector(".btn-crear-foto");
    boton.disabled = true;
    estadoEl.textContent = I18N.t("app.configurarPanelCrear.subiendo_y_creando");
    try {
      const r = await fetch(`/api/${tipo}/foto`, { method: "POST", body: fd });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.configurarPanelCrear.http", { status: r.status }));
      estadoEl.textContent = I18N.t("app.configurarPanelCrear.procesando");
      await esperarJob(data.job_id, I18N.t("app.configurarPanelCrear.crear_2", { tipo: tipo, v: fd.get("nombre") }));
      const conAudioFoto = Lipsync.activa("personaje-foto");
      const nombreFoto = fd.get("nombre");
      refrescar();
      if (tipo === "personajes" && !conAudioFoto) Hoja.proponer(nombreFoto);
      if (conAudioFoto) Lipsync.trasTarjeta("personaje-foto", "personajes", nombreFoto, { destino: "externas/personajes" });
    } catch (err) {
      estadoEl.textContent = I18N.t("app.configurarPanelCrear.error", { message: err.message });
      boton.disabled = false;
    }
  });
}

function tarjetaConRefs(tipo, elemento, proyectos = []) {
  const { nombre, descripcion, refs, fuente } = elemento;
  const chipProyecto = elemento.proyecto
    ? `<span class="chip-proyecto" title="${I18N.t("app.tarjetaConRefs.etiqueta_de_proyecto_solo_ordena")}">${I18N.t("app.tarjetaConRefs.proyecto", { proyecto: escapeHtml(elemento.proyecto) })}</span>`
    : "";
  const opcionesProyecto = `<option value="">${I18N.t("app.tarjetaConRefs.global_todos_los_proyectos")}</option>`
    + proyectos.map((x) => `<option value="${escapeHtml(x.proyecto)}" ${x.proyecto === elemento.proyecto ? "selected" : ""}>${escapeHtml(x.proyecto)}${x.tipo === "animacion" ? (" " + I18N.t("app.tarjetaConRefs.animacion") + "") : ""}</option>`).join("")
    + `<option value="${PROYECTO_NUEVO}">${I18N.t("app.tarjetaConRefs.proyecto_nuevo_opcion")}</option>`;
  const thumb = refs[0]
    ? `<img class="card-thumb lightbox-trigger" data-lightbox-url="${refs[0]}" data-lightbox-tipo="imagen" src="${refs[0]}" alt="${escapeHtml(nombre)}">`
    : `<div class="card-thumb placeholder">${I18N.t("app.tarjetaConRefs.sin_imagen")}</div>`;
  const tira = refs.length > 1
    ? `<div class="tomas-fila">${refs.map((url, i) =>
        `<img class="toma-mini lightbox-trigger" data-lightbox-url="${url}" data-lightbox-tipo="imagen" src="${url}" title="ref ${i + 1}">`
      ).join("")}</div>`
    : "";
  // "foto directa" (Fase 2, Brief AD): genuinamente sin modelo, coste $0 --
  // NO es "modelo desconocido" (que significa "no sabemos"), asi que la
  // marca de modelo compartida no aplica aca, se distingue a mano.
  const marcaModelo = fuente === "foto_directa"
    ? `<span class="badge-modelo" title="${I18N.t("app.tarjetaConRefs.imagen_subida_tal_cual_sin")}">${I18N.t("app.tarjetaConRefs.foto_directa_0")}</span>`
    : marcaModeloHtml(elemento);
  return `
    <div class="card" data-tipo="${escapeHtml(tipo)}" data-nombre="${escapeHtml(nombre)}" data-modelo-filtro="${escapeHtml(fuente === "foto_directa" ? I18N.t("app.tarjetaConRefs.foto_directa") : (elemento.modelo || MODELO_DESCONOCIDO))}">
      ${thumb}
      <div class="card-body">
        <p class="card-title">${escapeHtml(nombre)}</p>
        ${tira}
        <p class="card-desc">${escapeHtml(descripcion)}</p>
        ${marcaModelo}
        ${chipProyecto}
        <div class="card-actions">
          <button type="button" class="mini-btn" data-accion="editar-elemento">${I18N.t("app.tarjetaConRefs.editar")}</button>
          ${refs[0] ? `<a class="mini-btn" data-accion="descargar-elemento" href="${refs[0].split("?")[0]}" download="${escapeHtml(nombre)}.png">${I18N.t("app.visorBotonDescargarHtml.descargar")}</a>` : ""}
          ${tipo === "personajes" && refs[0] ? `<button type="button" class="mini-btn${elemento.tiene_hoja ? "" : " btn-primary"}" data-accion="hoja-ref" data-nombre="${escapeHtml(nombre)}">${I18N.t(elemento.tiene_hoja ? "hoja.nueva" : "hoja.crear")}</button>
          <button type="button" class="mini-btn" data-accion="rasgos-personaje" data-nombre="${escapeHtml(nombre)}">${I18N.t("hoja.rasgos")}</button>` : ""}
          ${tipo === "personajes" && refs[0] ? `<button type="button" class="mini-btn" data-accion="con-audio-elemento">${I18N.t("lipsync.con_audio")}</button>` : ""}
          <button type="button" class="mini-btn btn-peligro" data-accion="eliminar-elemento">${I18N.t("app.tarjetaConRefs.eliminar")}</button>
        </div>
        ${tipo === "personajes" ? panelEditorPersonajeHtml(elemento, nombre, descripcion, opcionesProyecto) : panelEdicionElementoHtml(tipo, elemento, nombre, descripcion, opcionesProyecto)}
      </div>
    </div>`;
}

function panelEdicionElementoHtml(tipo, elemento, nombre, descripcion, opcionesProyecto) {
  return `
        <div class="edit-panel hidden">
          <input type="text" class="campo-renombrar" value="${escapeHtml(nombre)}">
          <button type="button" class="mini-btn btn-primary" data-accion="guardar-renombrar">${I18N.t("app.tarjetaConRefs.guardar")}</button>
          <p class="estado-linea"></p>
          <div class="edit-sep"></div>
          <label>${I18N.t("app.tarjetaConRefs.proyecto_2")}</label>
          <select class="campo-proyecto-elemento">${opcionesProyecto}</select>
          <button type="button" class="mini-btn btn-primary" data-accion="guardar-proyecto">${I18N.t("app.tarjetaConRefs.guardar_proyecto")}</button>
          <p class="estado-linea estado-linea-proyecto"></p>
          <div class="edit-sep"></div>
          <textarea class="campo-descripcion-regenerar" placeholder="${I18N.t("app.tarjetaConRefs.descripcion_en_ingles")}">${escapeHtml(descripcion)}</textarea>
          <input type="file" class="campo-fotos-regenerar" accept="image/*" multiple>
          <button type="button" class="mini-btn btn-gasto" data-accion="regenerar-elemento">${botonCosteHtml(I18N.t("app.tarjetaConRefs.regenerar_refs"), N_REFS_SINTETICO_DEFAULT * PRECIO_IMAGEN_SEEDREAM)}</button>
          <p class="estado-linea-regenerar"></p>
        </div>
  `;
}

// ── Editor de personajes (1.33.4): modal con el fondo desenfocado y pestañas Datos · Fotos · Looks · Voz · Hoja ──────────────────────────────
let editorPersonajeAbierto = null;   // {nombre, pestana}: se reabre tras refrescar la lista
const ED_PESTANAS = ["datos", "fotos", "looks", "voz", "hoja"];
const ED_TITULOS = { datos: () => I18N.t("app.tarjetaConRefs.ed_tab_datos"), fotos: () => I18N.t("app.tarjetaConRefs.ed_tab_fotos"), looks: () => I18N.t("app.tarjetaConRefs.ed_tab_looks"),
  voz: () => I18N.t("app.tarjetaConRefs.ed_tab_voz"), hoja: () => I18N.t("app.tarjetaConRefs.ed_tab_hoja") };
function panelEditorPersonajeHtml(elemento, nombre, descripcion, opcionesProyecto) {
  const costeRegenerar = botonCosteHtml(I18N.t("app.tarjetaConRefs.regenerar_refs"), N_REFS_SINTETICO_DEFAULT * PRECIO_IMAGEN_SEEDREAM);
  return `
        <div class="edit-panel hidden modal-reparto-velo ed-velo">
          <div class="modal-reparto ed-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(nombre)}">
            <div class="ed-cabecera"><strong>${escapeHtml(nombre)}</strong>
              <button type="button" class="mini-btn" data-accion="cerrar-editor">${I18N.t("app.tarjetaConRefs.ed_cerrar")}</button></div>
            <div class="ed-pestanas" role="tablist">${ED_PESTANAS.map((k, i) =>
              `<button type="button" role="tab" class="mini-btn ed-pestana${i ? "" : " activa"}" data-accion="ed-pestana" data-pestana="${k}">${ED_TITULOS[k]()}</button>`).join("")}</div>

            <section class="ed-seccion" data-pestana="datos">
              <label class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.ed_nombre")}</label>
              <div class="ed-fila"><input type="text" class="campo-renombrar" value="${escapeHtml(nombre)}">
                <button type="button" class="mini-btn btn-primary" data-accion="guardar-renombrar">${I18N.t("app.tarjetaConRefs.guardar")}</button></div>
              <p class="estado-linea"></p>
              <label class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.ed_descripcion")}</label>
              <textarea class="campo-descripcion" placeholder="${escapeHtml(I18N.t("app.tarjetaConRefs.ed_descripcion_ejemplo"))}">${escapeHtml(descripcion)}</textarea>
              <div class="ed-fila"><button type="button" class="mini-btn btn-primary" data-accion="guardar-descripcion">${I18N.t("app.tarjetaConRefs.ed_guardar_descripcion")}</button></div>
              <p class="estado-linea estado-linea-descripcion"></p>
              <label class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.proyecto_2")}</label>
              <div class="ed-fila"><select class="campo-proyecto-elemento">${opcionesProyecto}</select>
                <button type="button" class="mini-btn btn-primary" data-accion="guardar-proyecto">${I18N.t("app.tarjetaConRefs.guardar_proyecto")}</button></div>
              <p class="estado-linea estado-linea-proyecto"></p>
            </section>

            <section class="ed-seccion hidden" data-pestana="fotos">
              <p class="ayuda-linea"><strong>${I18N.t("app.tarjetaConRefs.ed_gratis")}</strong> ${I18N.t("app.tarjetaConRefs.ed_fotos_ayuda")}</p>
              <div class="ed-drop" data-accion="ed-elegir-fotos" tabindex="0" role="button">${I18N.t("app.tarjetaConRefs.ed_arrastra")}</div>
              <input type="file" class="campo-anadir-fotos hidden" accept="image/*" multiple>
              <div class="ed-fila">
                <button type="button" class="mini-btn btn-primary" data-accion="ed-elegir-fotos">${I18N.t("app.tarjetaConRefs.ed_anadir_fotos")}</button>
                <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.ed_etiqueta_nuevas")}</span>
                  <select class="campo-anadir-etiqueta">${Object.keys(FOTO_ETIQUETAS).map((e) => `<option value="${e}" ${e === "otra" ? "selected" : ""}>${escapeHtml(FOTO_ETIQUETAS[e]())}</option>`).join("")}</select></label>
              </div>
              <p class="estado-linea estado-linea-anadir"></p>
              ${fotosPanelHtml(elemento)}
              <details class="ed-regenerar">
                <summary>${I18N.t("app.tarjetaConRefs.ed_regenerar_titulo")}</summary>
                <p class="ayuda-linea">${I18N.t("app.tarjetaConRefs.ed_regenerar_ayuda")}</p>
                <textarea class="campo-descripcion-regenerar" placeholder="${I18N.t("app.tarjetaConRefs.descripcion_en_ingles")}">${escapeHtml(descripcion)}</textarea>
                ${elemento.como_se_creo ? `<p class="ayuda-linea">${I18N.t("app.tarjetaConRefs.como_se_creo", { texto: escapeHtml(elemento.como_se_creo) })}</p>` : ""}
                <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.ed_regenerar_modelo")}</span>
                  <select class="campo-regenerar-modelo">${opcionesModeloImagenHtml(MODELO_SEEDREAM_ID)}</select></label>
                <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.grupo_n")}</span>
                  <input type="number" min="0" max="6" class="campo-grupo-n" value="${elemento.grupo ? elemento.grupo.n : 0}"></label>
                <p class="ayuda-linea">${I18N.t("app.tarjetaConRefs.grupo_ayuda")}</p>
                ${[0, 1, 2, 3, 4, 5].map((i) => `<textarea class="campo-grupo-persona" rows="2" placeholder="${escapeHtml(I18N.t("app.tarjetaConRefs.grupo_persona", { n: i + 1 }))}">${escapeHtml(elemento.grupo?.personas?.[i] || "")}</textarea>`).join("")}
                <label class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.ed_regenerar_foto_base")}</label>
                <input type="file" class="campo-fotos-regenerar" accept="image/*" multiple>
                <button type="button" class="mini-btn btn-gasto" data-accion="regenerar-elemento">${costeRegenerar}</button>
                <p class="estado-linea-regenerar"></p>
              </details>
            </section>

            <section class="ed-seccion hidden" data-pestana="looks">${looksPanelHtml(elemento)}</section>

            <section class="ed-seccion hidden" data-pestana="voz">
              <p class="ayuda-linea">${I18N.t("app.tarjetaConRefs.ed_voz_ayuda")}</p>
              <div class="ed-voz"></div>
            </section>

            <section class="ed-seccion hidden" data-pestana="hoja">${hojaPanelHtml(elemento)}</section>
          </div>
        </div>
`;
}

const LOOK_MODELO = "bytedance/seedream/v5/pro";   // edición con referencias (Seedream 5.0 Pro)
// Looks (1.29.0): mismo personaje con otro vestuario, peinado, pose o expresión (misma cara). No crea un personaje nuevo.
function looksPanelHtml(elemento) {
  const looks = elemento.looks || [];
  const lista = looks.length
    ? `<div class="looks-lista">${looks.map((lk) => `
        <div class="look-item" data-look="${escapeHtml(lk.id)}">
          ${lk.refs && lk.refs[0] ? `<img class="toma-mini lightbox-trigger" data-lightbox-url="${lk.refs[0]}" data-lightbox-tipo="imagen" src="${lk.refs[0]}" alt="${escapeHtml(lk.nombre)}">` : ""}
          <div><strong>${escapeHtml(lk.nombre)}</strong><br><small>${escapeHtml(lk.cambio || "")}</small><br><small>${I18N.t("app.tarjetaConRefs.look_uso", { uso: lk.uso })}</small></div>
          <button type="button" class="mini-btn btn-peligro" data-accion="quitar-look" data-look="${escapeHtml(lk.id)}">${I18N.t("app.tarjetaConRefs.look_eliminar")}</button>
        </div>`).join("")}</div>`
    : `<p class="ayuda-linea">${I18N.t("app.tarjetaConRefs.look_sin")}</p>`;
  return `
    <div class="edit-sep"></div>
    <label>${I18N.t("app.tarjetaConRefs.looks_titulo")}</label>
    ${lista}
    <input type="text" class="campo-look-nombre" placeholder="${escapeHtml(I18N.t("app.tarjetaConRefs.look_nombre"))}">
    <textarea class="campo-look-cambio" placeholder="${escapeHtml(I18N.t("app.tarjetaConRefs.look_cambio"))}"></textarea>
    <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.look_modelo")}</span><select class="campo-look-modelo">${opcionesModeloImagenHtml(LOOK_MODELO)}</select></label>
    <button type="button" class="mini-btn btn-gasto" data-accion="crear-look">${botonCosteHtml(I18N.t("app.tarjetaConRefs.look_crear"), precioModeloImagen(LOOK_MODELO, 1, "1:1"))}</button>
    <p class="estado-linea estado-linea-look"></p>`;
}

// Hoja de personaje (1.33.3): AI Influencer de Higgsfield crea una hoja (retrato y cuerpo entero) por ≈ 0,05 US$ y la guarda como referencia del personaje.
const HOJA_PRECIO_USD = 0.05;   // documentación oficial de Higgsfield; el servidor da el valor vigente en /api/personajes/hoja/estimar
const HOJA_ETIQUETAS = {
  normal: () => I18N.t("app.tarjetaConRefs.hoja_tipo_normal"), freak: () => I18N.t("app.tarjetaConRefs.hoja_tipo_freak"), total: () => I18N.t("app.tarjetaConRefs.hoja_tipo_total"),
  cats: () => I18N.t("app.tarjetaConRefs.hoja_tipo_cats"), dogs: () => I18N.t("app.tarjetaConRefs.hoja_tipo_dogs"), birds: () => I18N.t("app.tarjetaConRefs.hoja_tipo_birds"),
  frogs: () => I18N.t("app.tarjetaConRefs.hoja_tipo_frogs"), insects: () => I18N.t("app.tarjetaConRefs.hoja_tipo_insects"), capybaras: () => I18N.t("app.tarjetaConRefs.hoja_tipo_capybaras"),
};
const HOJA_TIPOS = ["normal", "freak", "total", "cats", "dogs", "birds", "frogs", "insects", "capybaras"];
// Fotos del personaje (1.33.4): foto principal y etiqueta de cada una; Cine envía varias según el plano y el modelo.
const FOTO_ETIQUETAS = {
  frontal: () => I18N.t("app.tarjetaConRefs.foto_frontal"), tres_cuartos: () => I18N.t("app.tarjetaConRefs.foto_tres_cuartos"), perfil: () => I18N.t("app.tarjetaConRefs.foto_perfil"),
  cuerpo: () => I18N.t("app.tarjetaConRefs.foto_cuerpo"), otra: () => I18N.t("app.tarjetaConRefs.foto_otra"),
};
function fotosPanelHtml(elemento) {
  const fotos = elemento.fotos || [];        // 1.33.5: las hojas de personaje salen aquí como una foto más (antes se ocultaban)
  if (!fotos.length) return `<p class="ayuda-linea">${I18N.t("app.tarjetaConRefs.ed_sin_fotos")}</p>`;
  const avisos = (elemento.avisos_ficha || []).map((a) => `<p class="aviso-box aviso-ficha">${escapeHtml(a)}</p>`).join("");
  return `
    <div class="edit-sep"></div>
    <label>${I18N.t("app.tarjetaConRefs.foto_titulo")}</label>
    <p class="ayuda-linea">${I18N.t("app.tarjetaConRefs.foto_ayuda")}</p>
    ${avisos}
    <div class="fotos-personaje">${fotos.map((f) => `
      <div class="foto-personaje" data-foto="${escapeHtml(f.nombre)}">
        <img src="${f.url}" alt="${escapeHtml(f.nombre)}">
        ${f.hoja ? `<span class="pv-tag foto-tipo-hoja">${I18N.t("app.tarjetaConRefs.foto_hoja")}</span>
        <label class="campo-t"><input type="checkbox" class="campo-hoja-usar" ${f.usar === false ? "" : "checked"}> ${I18N.t("app.tarjetaConRefs.foto_usar_ref")}</label>` : `
        <label class="campo-t"><input type="radio" name="principal-${escapeHtml(elemento.nombre)}" class="campo-foto-principal" ${f.principal ? "checked" : ""}> ${I18N.t("app.tarjetaConRefs.foto_principal")}</label>
        <select class="campo-foto-etiqueta">${Object.keys(FOTO_ETIQUETAS).map((e) => `<option value="${e}" ${f.etiqueta === e ? "selected" : ""}>${escapeHtml(FOTO_ETIQUETAS[e]())}</option>`).join("")}</select>`}
        <button type="button" class="mini-btn btn-peligro" data-accion="borrar-foto" data-foto="${escapeHtml(f.nombre)}">${I18N.t("app.tarjetaConRefs.ed_borrar_foto")}</button>
      </div>`).join("")}</div>
    <button type="button" class="mini-btn" data-accion="guardar-fotos">${I18N.t("app.tarjetaConRefs.foto_guardar")}</button>
    <p class="estado-linea estado-linea-fotos"></p>`;
}

async function guardarFotosPersonaje(nombre, card, refrescar) {
  const estadoEl = card.querySelector(".estado-linea-fotos");
  const etiquetas = {};
  const hojasUsar = {};
  let principal = null;
  card.querySelectorAll(".foto-personaje").forEach((div) => {
    const usar = div.querySelector(".campo-hoja-usar");
    if (usar) { hojasUsar[div.dataset.foto] = usar.checked; return; }      // una hoja de personaje: solo «usar como referencia»
    etiquetas[div.dataset.foto] = div.querySelector(".campo-foto-etiqueta").value;
    if (div.querySelector(".campo-foto-principal").checked) principal = div.dataset.foto;
  });
  try {
    const r = await fetch(`/api/personajes/${encodeURIComponent(nombre)}/fotos`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ principal, etiquetas, hojas_usar: hojasUsar }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.status);
    estadoEl.textContent = I18N.t("app.tarjetaConRefs.foto_guardado");
    if (refrescar) refrescar();
  } catch (err) { estadoEl.textContent = err.message; }
}

function hojaPanelHtml(elemento) {
  const n = (elemento.hojas || []).length;
  return `
    <div class="edit-sep"></div>
    <label>${I18N.t("app.tarjetaConRefs.hoja_titulo")}</label>
    <p class="ayuda-linea">${n ? I18N.t("app.tarjetaConRefs.hoja_n_hojas", { n: n }) : I18N.t("app.tarjetaConRefs.hoja_ayuda")}</p>
    <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.tarjetaConRefs.hoja_tipo")}</span><select class="campo-hoja-tipo">${HOJA_TIPOS.map((t) =>
      `<option value="${t}">${escapeHtml(HOJA_ETIQUETAS[t]())}</option>`).join("")}</select></label>
    <textarea class="campo-hoja-brief" placeholder="${escapeHtml(I18N.t("app.tarjetaConRefs.hoja_brief"))}"></textarea>
    <label class="campo-t"><input type="checkbox" class="campo-hoja-foto" ${(elemento.refs || []).length ? "checked" : "disabled"}> ${I18N.t("app.tarjetaConRefs.hoja_usar_foto")}</label>
    <button type="button" class="mini-btn btn-gasto" data-accion="crear-hoja">${I18N.t("app.tarjetaConRefs.hoja_crear")}</button>
    <p class="estado-linea estado-linea-hoja"></p>`;
}

async function crearHojaPersonaje(nombre, card, refrescar) {
  const estadoEl = card.querySelector(".estado-linea-hoja");
  const tier = card.querySelector(".campo-hoja-tipo").value;
  const brief = card.querySelector(".campo-hoja-brief").value.trim();
  const usarFoto = card.querySelector(".campo-hoja-foto").checked;
  let coste = HOJA_PRECIO_USD;
  try {
    const e = await (await fetch("/api/personajes/hoja/estimar")).json();
    if (typeof e.coste === "number") coste = e.coste;
  } catch (err) { /* se queda el valor de la documentación */ }
  if (!await confirmarGasto(I18N.t("app.tarjetaConRefs.hoja_confirmar", { nombre: nombre, coste: fmtUsd(coste) }), coste)) return;
  const boton = card.querySelector('[data-accion="crear-hoja"]');
  if (boton) boton.disabled = true;   // sin doble envío mientras se genera
  estadoEl.textContent = I18N.t("app.tarjetaConRefs.hoja_generando");
  try {
    const r = await fetch(`/api/personajes/${encodeURIComponent(nombre)}/hoja`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tier, brief: brief || null, usar_foto: usarFoto }) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.regenerarElemento.http", { status: r.status }));
    await esperarJob(data.job_id, I18N.t("app.tarjetaConRefs.hoja_trabajo", { nombre: nombre }));
    estadoEl.textContent = I18N.t("app.tarjetaConRefs.hoja_hecho");
    refrescar();
  } catch (err) {
    estadoEl.textContent = err.message;
  } finally {
    if (boton) boton.disabled = false;
  }
}

async function crearLookPersonaje(nombre, card, refrescar) {
  const modeloLook = card.querySelector(".campo-look-modelo")?.value || LOOK_MODELO;   // 1.32.1: selector; GPT Image 2.6 flare por defecto
  const look = card.querySelector(".campo-look-nombre").value.trim();
  const cambio = card.querySelector(".campo-look-cambio").value.trim();
  const estadoEl = card.querySelector(".estado-linea-look");
  if (!look || !cambio) { estadoEl.textContent = I18N.t("app.tarjetaConRefs.look_falta"); return; }
  if (!await confirmarGasto(I18N.t("app.tarjetaConRefs.look_confirmar", { look: look, nombre: nombre, coste: fmtUsd(precioModeloImagen(modeloLook, 1, "1:1")) }), precioModeloImagen(modeloLook, 1, "1:1"))) return;
  const boton = card.querySelector('[data-accion="crear-look"]');
  if (boton) boton.disabled = true;   // sin doble envío mientras se genera
  estadoEl.textContent = I18N.t("app.tarjetaConRefs.look_generando");
  try {
    const r = await fetch(`/api/personajes/${encodeURIComponent(nombre)}/looks`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ look, cambio, modelo: modeloLook }) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.regenerarElemento.http", { status: r.status }));
    await esperarJob(data.job_id, I18N.t("app.tarjetaConRefs.look_trabajo", { look: look, nombre: nombre }));
    refrescar();
  } catch (err) {
    estadoEl.textContent = err.message;
  } finally {
    if (boton) boton.disabled = false;
  }
}

async function quitarLookPersonaje(nombre, look, refrescar) {
  if (!await confirmarAccion(I18N.t("app.tarjetaConRefs.look_quitar_confirmar", { look: look, nombre: nombre }))) return;
  const r = await fetch(`/api/personajes/${encodeURIComponent(nombre)}/looks/${encodeURIComponent(look)}`, { method: "DELETE" });
  if (r.ok) refrescar();
}

function abrirPestanaEditor(card, pestana) {
  card.querySelectorAll(".ed-pestana").forEach((b) => b.classList.toggle("activa", b.dataset.pestana === pestana));
  card.querySelectorAll(".ed-seccion").forEach((x) => x.classList.toggle("hidden", x.dataset.pestana !== pestana));
  if (editorPersonajeAbierto) editorPersonajeAbierto.pestana = pestana;
  if (pestana === "voz") Dialogos.vozPersonajeEditor(card, card.dataset.nombre);    // la voz actual y el buscador del Reparto
}

async function subirFotosPersonaje(nombre, card, archivos, refrescar) {
  const estadoEl = card.querySelector(".estado-linea-anadir");
  const lista = [...archivos].filter((f) => f.type.startsWith("image/"));
  if (!lista.length) { estadoEl.textContent = I18N.t("app.tarjetaConRefs.ed_solo_imagenes"); return; }
  const fd = new FormData();
  lista.forEach((f) => fd.append("fotos", f));
  fd.append("etiqueta", card.querySelector(".campo-anadir-etiqueta").value);
  estadoEl.textContent = I18N.t("app.tarjetaConRefs.ed_subiendo", { n: lista.length });
  try {
    const r = await fetch(`/api/personajes/${encodeURIComponent(nombre)}/fotos/anadir`, { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || `HTTP ${r.status}`);
    editorPersonajeAbierto = { nombre, pestana: "fotos" };
    avisoBreve(I18N.t("app.tarjetaConRefs.ed_anadidas", { n: data.anadidas.length }));
    refrescar();
  } catch (err) { estadoEl.textContent = err.message; }
}

async function borrarFotoPersonaje(nombre, archivo, refrescar) {
  if (!await confirmarAccion(I18N.t("app.tarjetaConRefs.ed_borrar_confirmar", { archivo }))) return;
  const r = await fetch(`/api/personajes/${encodeURIComponent(nombre)}/fotos/${encodeURIComponent(archivo)}`, { method: "DELETE" });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { avisar(data.detail || `HTTP ${r.status}`); return; }
  editorPersonajeAbierto = { nombre, pestana: "fotos" };
  refrescar();
}

async function guardarDescripcionPersonaje(nombre, card) {
  const estadoEl = card.querySelector(".estado-linea-descripcion");
  const r = await fetch(`/api/personajes/${encodeURIComponent(nombre)}/descripcion`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ descripcion: card.querySelector(".campo-descripcion").value }) });
  const data = await r.json().catch(() => ({}));
  estadoEl.textContent = r.ok ? I18N.t("app.tarjetaConRefs.ed_descripcion_guardada") : (data.detail || `HTTP ${r.status}`);
}

// Pide un texto en un modal (nombre de personaje, pronunciación…). Devuelve el texto o null si se cancela.
function pedirTextoModal({ titulo, etiqueta, valor = "", ayuda = "", boton = "" }) {
  return new Promise((resolve) => {
    const velo = document.createElement("div");
    velo.className = "modal-reparto-velo";
    velo.innerHTML = `<div class="modal-reparto" role="dialog" aria-modal="true" style="max-width:520px">
      <strong>${escapeHtml(titulo)}</strong>${ayuda ? `<p class="ayuda-linea">${escapeHtml(ayuda)}</p>` : ""}
      <label class="etiqueta-campo">${escapeHtml(etiqueta)}</label>
      <input type="text" class="pt-valor" value="${escapeHtml(valor)}">
      <div class="ed-fila"><button type="button" class="mini-btn btn-primary" data-pt="ok">${escapeHtml(boton || I18N.t("app.tarjetaConRefs.guardar"))}</button>
        <button type="button" class="mini-btn" data-pt="no">${escapeHtml(I18N.t("app.tarjetaConRefs.ed_cerrar"))}</button></div></div>`;
    const cerrar = (v) => { velo.remove(); resolve(v); };
    velo.addEventListener("click", (e) => {
      if (e.target === velo || e.target.closest('[data-pt="no"]')) cerrar(null);
      else if (e.target.closest('[data-pt="ok"]')) cerrar(velo.querySelector(".pt-valor").value.trim() || null);
    });
    velo.addEventListener("keydown", (e) => { if (e.key === "Enter") cerrar(velo.querySelector(".pt-valor").value.trim() || null); if (e.key === "Escape") cerrar(null); });
    document.body.appendChild(velo);
    velo.querySelector(".pt-valor").focus();
  });
}

async function mostrarElementos(tipo, titulo, cacheInvalidar) {
  main.innerHTML = `
    <div class="view-header"><h2>${escapeHtml(titulo)}</h2><button class="mini-btn btn-primary" id="btn-nuevo">${I18N.t("app.mostrarElementos.nuevo")}</button></div>
    <div id="panel-slot"></div>
    <p class="cargando">${I18N.t("app.mostrarElementos.cargando")}</p>`;

  const refrescar = () => { cacheInvalidar(); mostrarElementos(tipo, titulo, cacheInvalidar); };

  document.getElementById("btn-nuevo").addEventListener("click", () => {
    const slot = document.getElementById("panel-slot");
    if (slot.childElementCount) {
      slot.innerHTML = "";
      return;
    }
    slot.innerHTML = panelCrearHtml(tipo);
    configurarPanelCrear(slot.querySelector(".panel-crear"), tipo, refrescar);
  });

  const [elementos, proyectos] = await Promise.all([
    fetchJson(`/api/${tipo}`),
    fetchJson("/api/proyectos").catch(() => []),
  ]);
  if (!elementos.length) {
    main.querySelector(".cargando").outerHTML = `<p class="vacio">${I18N.t("app.mostrarElementos.no_hay_todavia", { v: titulo.toLowerCase() })}</p>`;
    return;
  }
  // "foto directa" (Fase 2) se trata como un pseudo-modelo propio para el
  // filtro -- ver misma distincion en tarjetaConRefs.
  const paraFiltro = elementos.map((e) => ({
    modelo: e.fuente === "foto_directa" ? I18N.t("app.paraFiltro.foto_directa") : (e.modelo || MODELO_DESCONOCIDO),
  }));
  // Agrupadas por proyecto (activo, globales, otros) con encabezado, salvo que
  // solo haya un grupo. Los encabezados son hijos del mismo grid (a todo el ancho).
  const grupos = agruparElementosPorProyecto(elementos);
  const tarjetas = grupos.length > 1
    ? grupos.map((g) => `<div class="grupo-titulo">${escapeHtml(g.titulo)}</div>${g.items.map((e) => tarjetaConRefs(tipo, e, proyectos)).join("")}`).join("")
    : elementos.map((e) => tarjetaConRefs(tipo, e, proyectos)).join("");
  main.querySelector(".cargando").outerHTML =
    filtroModeloHtml("elementos-filtro-modelo", paraFiltro) + `<div class="grid" id="elementos-grid">${tarjetas}</div>`;
  conectarFiltroModelo("elementos-filtro-modelo", main, "#elementos-grid > .card");

  const gridEl = document.getElementById("elementos-grid");
  gridEl.addEventListener("click", (e) => {
    if (e.target.classList.contains("ed-velo")) { e.target.classList.add("hidden"); editorPersonajeAbierto = null; return; }   // clic en el fondo desenfocado
    manejarClickElemento(e, refrescar);
  });
  // «Añadir fotos» (gratis): el selector de archivos y arrastrar y soltar sobre la zona
  gridEl.addEventListener("change", (e) => {
    if (!e.target.classList.contains("campo-anadir-fotos")) return;
    const card = e.target.closest(".card");
    subirFotosPersonaje(card.dataset.nombre, card, e.target.files, refrescar);
  });
  gridEl.addEventListener("dragover", (e) => { if (e.target.closest(".ed-drop")) { e.preventDefault(); e.target.closest(".ed-drop").classList.add("sobre"); } });
  gridEl.addEventListener("dragleave", (e) => e.target.closest(".ed-drop")?.classList.remove("sobre"));
  gridEl.addEventListener("drop", (e) => {
    const zona = e.target.closest(".ed-drop");
    if (!zona) return;
    e.preventDefault();
    zona.classList.remove("sobre");
    const card = zona.closest(".card");
    subirFotosPersonaje(card.dataset.nombre, card, e.dataTransfer.files, refrescar);
  });
  if (editorPersonajeAbierto && tipo === "personajes") {   // tras añadir o borrar una foto, el editor sigue abierto en la misma pestaña
    const card = [...gridEl.querySelectorAll(".card")].find((c) => c.dataset.nombre === editorPersonajeAbierto.nombre);
    if (card) { card.querySelector(".edit-panel").classList.remove("hidden"); abrirPestanaEditor(card, editorPersonajeAbierto.pestana); }
  }
}

function manejarClickElemento(e, refrescar) {
  const btn = e.target.closest("[data-accion]");
  if (!btn) return;
  const card = btn.closest(".card");
  const tipo = card.dataset.tipo;
  const nombre = card.dataset.nombre;

  if (btn.dataset.accion === "editar-elemento") {
    const panel = card.querySelector(".edit-panel");
    panel.classList.toggle("hidden");
    editorPersonajeAbierto = tipo === "personajes" && !panel.classList.contains("hidden") ? { nombre, pestana: "datos" } : null;
  }
  if (btn.dataset.accion === "cerrar-editor") { card.querySelector(".edit-panel").classList.add("hidden"); editorPersonajeAbierto = null; }
  if (btn.dataset.accion === "ed-pestana") abrirPestanaEditor(card, btn.dataset.pestana);
  if (btn.dataset.accion === "ed-elegir-fotos") card.querySelector(".campo-anadir-fotos")?.click();
  if (btn.dataset.accion === "borrar-foto") borrarFotoPersonaje(nombre, btn.dataset.foto, refrescar);
  if (btn.dataset.accion === "guardar-descripcion") guardarDescripcionPersonaje(nombre, card);
  if (btn.dataset.accion === "guardar-renombrar") {
    guardarRenombrarElemento(tipo, nombre, card, refrescar);
  }
  if (btn.dataset.accion === "eliminar-elemento") {
    eliminarElemento(tipo, nombre, card, refrescar);
  }
  if (btn.dataset.accion === "voz-elemento") {
    Dialogos.vozPersonajeEditor(card, nombre);
  }
  if (btn.dataset.accion === "con-audio-elemento") {
    const src = card.querySelector("img.card-thumb, img")?.getAttribute("src");
    if (src) Lipsync.abrir({ modo: "A", imagenUrl: src.split("?")[0], proyecto: "" });
  }
  if (btn.dataset.accion === "regenerar-elemento") {
    regenerarElemento(tipo, nombre, card, refrescar);
  }
  if (btn.dataset.accion === "crear-look") {
    crearLookPersonaje(nombre, card, refrescar);
  }
  if (btn.dataset.accion === "guardar-fotos") {
    guardarFotosPersonaje(nombre, card, refrescar);
  }
  if (btn.dataset.accion === "crear-hoja") {
    crearHojaPersonaje(nombre, card, refrescar);
  }
  if (btn.dataset.accion === "quitar-look") {
    quitarLookPersonaje(nombre, btn.dataset.look, refrescar);
  }
  if (btn.dataset.accion === "guardar-proyecto") {
    guardarProyectoElemento(tipo, nombre, card, refrescar);
  }
}

// Cambia SOLO la etiqueta de proyecto de un personaje/ubicacion/prop existente
// (vacio = global). No regenera nada ni gasta credito.
async function guardarProyectoElemento(tipo, nombre, card, refrescar) {
  const estadoEl = card.querySelector(".estado-linea-proyecto");
  const proyecto = card.querySelector(".campo-proyecto-elemento").value || null;
  estadoEl.textContent = I18N.t("app.guardarProyectoElemento.guardando");
  try {
    const r = await fetch(`/api/${tipo}/${encodeURIComponent(nombre)}/proyecto`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proyecto }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.guardarProyectoElemento.http", { status: r.status }));
    refrescar();
  } catch (err) {
    estadoEl.textContent = I18N.t("app.guardarProyectoElemento.error", { message: err.message });
  }
}

async function guardarRenombrarElemento(tipo, nombre, card, refrescar) {
  const nuevoNombre = card.querySelector(".campo-renombrar").value.trim();
  const estadoEl = card.querySelector(".edit-panel .estado-linea");
  if (!nuevoNombre) {
    estadoEl.textContent = I18N.t("app.guardarRenombrarElemento.escribe_un_nombre");
    return;
  }
  if (nuevoNombre === nombre) {
    estadoEl.textContent = "";
    return;
  }
  estadoEl.textContent = I18N.t("app.guardarRenombrarElemento.guardando");
  try {
    const r = await fetch(`/api/${tipo}/${encodeURIComponent(nombre)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nuevo_nombre: nuevoNombre }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.guardarRenombrarElemento.http", { status: r.status }));
    if (data.en_uso_en && data.en_uso_en.length) {
      avisar(I18N.t("app.guardarRenombrarElemento.aviso_se_usa_en_estos", { nombre: nombre, v: data.en_uso_en.join(", ") }));
    }
    refrescar();
  } catch (err) {
    estadoEl.textContent = I18N.t("app.guardarRenombrarElemento.error", { message: err.message });
  }
}

async function regenerarElemento(tipo, nombre, card, refrescar) {
  const descripcion = card.querySelector(".campo-descripcion-regenerar").value;
  const fotos = card.querySelector(".campo-fotos-regenerar").files;
  const estadoEl = card.querySelector(".estado-linea-regenerar");
  // Personajes (1.33.5): el modelo se elige (Seedream 5.0 Pro recomendado) y un grupo genera EXACTAMENTE su nº de personas.
  // Ubicaciones y props regeneran con sus valores por defecto: 1 referencia con Seedream 5.0 Pro (n_refs=1).
  const esPersonaje = tipo === "personajes";
  const modeloRegenerar = esPersonaje ? (card.querySelector(".campo-regenerar-modelo")?.value || MODELO_SEEDREAM_ID) : MODELO_SEEDREAM_ID;
  const nGrupo = esPersonaje ? Math.max(0, Math.min(6, parseInt(card.querySelector(".campo-grupo-n")?.value || "0", 10) || 0)) : 0;
  const costeRegenerar = esPersonaje ? precioModeloImagen(modeloRegenerar, 0, nGrupo > 1 ? "16:9" : "1:1") * N_REFS_SINTETICO_DEFAULT : N_REFS_SINTETICO_DEFAULT * PRECIO_IMAGEN_SEEDREAM;
  // 1.33.6: se enseña QUÉ estilo de proyecto se aplicará y se puede regenerar sin él.
  let sinEstilo = false;
  try {
    const est = await (await fetch(`/api/${tipo}/${encodeURIComponent(nombre)}/estilo-regenerar?estilo_de=${encodeURIComponent(cineProyecto || "")}`)).json();
    if (est.proyecto) {
      const eleccion = await elegirOpcion({
        titulo: I18N.t("app.regenerarElemento.estilo_titulo"),
        cuerpo: I18N.t("app.regenerarElemento.estilo_cuerpo", { proyecto: est.proyecto, estilo: est.descripcion || "—" }),
        botones: [
          { texto: I18N.t("app.regenerarElemento.estilo_cancelar"), valor: null, clase: "dlg-btn-cancelar" },
          { texto: I18N.t("app.regenerarElemento.estilo_sin"), valor: /* i18n-no */ "sin", clase: "dlg-btn-cancelar" },
          { texto: I18N.t("app.regenerarElemento.estilo_con"), valor: /* i18n-no */ "con", clase: "dlg-btn-ok" },
        ], focoInicial: 2 });
      if (!eleccion) return;
      sinEstilo = eleccion === "sin";
    }
  } catch (err) { /* sin el dato del estilo: se sigue como siempre */ }
  if (!await confirmarGasto(
    ("" + I18N.t("app.regenerarElemento.regenerar_las_referencias_de_esto", { nombre: nombre }) + "\n\n") +
    I18N.t("app.regenerarElemento.coste_estimado_imagen_con_no", { costeRegenerar: fmtUsd(costeRegenerar), N_REFS_SINTETICO_DEFAULT: N_REFS_SINTETICO_DEFAULT, MODELO_BARATO_ID: etiquetaModeloImagen(modeloRegenerar) })
  , costeRegenerar)) return;

  const fd = new FormData();
  fd.append("descripcion", descripcion);
  if (sinEstilo) fd.append("sin_estilo", "1");
  if (esPersonaje) {
    fd.append("modelo", modeloRegenerar);
    if (nGrupo > 1) fd.append("grupo", JSON.stringify({ n: nGrupo, personas: [...card.querySelectorAll(".campo-grupo-persona")].slice(0, nGrupo).map((x) => x.value.trim()) }));
    if (cineProyecto) fd.append("estilo_de", cineProyecto);      // un personaje global se genera con el estilo del proyecto abierto
  }
  for (const foto of fotos) fd.append("fotos", foto);

  // QA B4: sin esto, un segundo clic mientras envia lanzaba otra regeneracion.
  const botonRegenerar = card.querySelector('[data-accion="regenerar-elemento"]');
  if (botonRegenerar) botonRegenerar.disabled = true;
  estadoEl.textContent = fotos.length ? I18N.t("app.regenerarElemento.subiendo_y_regenerando") : I18N.t("app.regenerarElemento.regenerando");
  try {
    const r = await fetch(`/api/${tipo}/${encodeURIComponent(nombre)}/regenerar`, { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.regenerarElemento.http", { status: r.status }));
    estadoEl.textContent = I18N.t("app.regenerarElemento.procesando");
    await esperarJob(data.job_id, I18N.t("app.regenerarElemento.regenerar", { tipo: tipo, nombre: nombre }));
    refrescar();
  } catch (err) {
    estadoEl.textContent = I18N.t("app.regenerarElemento.error", { message: err.message });
  } finally {
    if (botonRegenerar) botonRegenerar.disabled = false;
  }
}

async function eliminarElemento(tipo, nombre, card, refrescar) {
  let quitar = false;
  if (tipo === "personajes") {
    let usos = [];
    try { usos = (await (await fetch(`/api/personajes/${encodeURIComponent(nombre)}/uso`)).json()).usos || []; } catch (err) { /* sin aviso de uso */ }
    if (usos.length) {
      const porProyecto = {};
      usos.forEach((u) => { (porProyecto[u.proyecto] = porProyecto[u.proyecto] || []).push(`${u.escena}/${u.plano}`); });
      const lista = Object.entries(porProyecto).map(([pr, pl]) => `• ${pr}: ${pl.join(", ")}`).join("\n");
      const r = await elegirOpcion({
        titulo: I18N.t("app.eliminarElemento.usado_titulo", { nombre: nombre }),
        cuerpo: I18N.t("app.eliminarElemento.usado_cuerpo", { nombre: nombre, n: usos.length, lista: lista }),
        botones: [
          { texto: I18N.t("app.eliminarElemento.cancelar"), valor: null, clase: "dlg-btn-cancelar" },
          { texto: I18N.t("app.eliminarElemento.borrar_dejar"), valor: "dejar", clase: "dlg-btn-cancelar" },
          { texto: I18N.t("app.eliminarElemento.borrar_quitar"), valor: "quitar", clase: "dlg-btn-ok" },
        ], focoInicial: 0 });
      if (!r) return;
      quitar = r === "quitar";
    } else if (!await confirmarAccion(I18N.t("app.eliminarElemento.eliminar_esto_borra_su_carpeta", { nombre: nombre }))) return;
  } else if (!await confirmarAccion(I18N.t("app.eliminarElemento.eliminar_esto_borra_su_carpeta", { nombre: nombre }))) return;
  try {
    const r = await fetch(`/api/${tipo}/${encodeURIComponent(nombre)}${quitar ? "?quitar_de_planos=true" : ""}`, { method: "DELETE" });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.eliminarElemento.http", { status: r.status }));
    if (data.en_uso_en && data.en_uso_en.length) {
      avisar(I18N.t("app.eliminarElemento.aviso_se_usaba_en_estos", { nombre: nombre, v: data.en_uso_en.join(", ") }));
    }
    refrescar();
  } catch (err) {
    avisar(I18N.t("app.eliminarElemento.error_al_eliminar", { message: err.message }));
  }
}

// Galería global (1.29.0): todas las generaciones de todas las secciones (static/galeria.js).
function mostrarGaleria() {
  return Galeria.montar(main);
}

function mostrarPersonajes() {
  return mostrarElementos("personajes", I18N.t("app.mostrarPersonajes.personajes"), () => {});
}

function mostrarUbicaciones() {
  return mostrarElementos("ubicaciones", I18N.t("app.mostrarUbicaciones.ubicaciones"), () => {});
}

function mostrarProps() {
  return mostrarElementos("props", I18N.t("app.mostrarProps.props"), () => { propsCache = null; });
}

// ──────────────────────────────────────────────
// Galeria de un proyecto: agrupada por ESCENA, cada plano con sus TOMAS
// ──────────────────────────────────────────────

function chipsLookHtml(look) {
  if (!look) return "";
  const partes = [];
  const cod = (c, titulo, v) => `<span class="look-cod" title="${titulo}">${c}</span>${escapeHtml(v)}`;
  if (look.lente) partes.push(cod(I18N.t("app.chipsLookHtml.le"), I18N.t("app.chipsLookHtml.lente"), look.lente));
  if (look.grade) partes.push(cod(I18N.t("app.chipsLookHtml.gr"), I18N.t("app.chipsLookHtml.grade_de_color"), look.grade));
  if (look.iluminacion) partes.push(cod(I18N.t("app.chipsLookHtml.il"), I18N.t("app.chipsLookHtml.iluminacion"), look.iluminacion));
  if (look.extra) partes.push(cod(I18N.t("app.chipsLookHtml.ex"), I18N.t("app.chipsLookHtml.extra_calidad"), look.extra));
  return partes.map((p) => `<span class="chip look-chip">${p}</span>`).join("");
}

// Coberturas (brief "Cine: plano general primero", Fase 2) -- tipos fijos,
// mismas claves que app.py TIPOS_COBERTURA.
const ETIQUETAS_TIPO_COBERTURA = {
  primer_plano: I18N.t("app.ETIQUETAS_TIPO_COBERTURA.primer_plano"),
  plano_medio: I18N.t("app.ETIQUETAS_TIPO_COBERTURA.plano_medio"),
  plano_detalle: I18N.t("app.ETIQUETAS_TIPO_COBERTURA.plano_detalle"),
  contraplano: I18N.t("app.ETIQUETAS_TIPO_COBERTURA.contraplano"),
};

// Registro de los planos pintados: el visor lee de aqui los datos actuales de
// un plano (se actualiza solo cada vez que planoCardHtml pinta la tarjeta).
const PLANOS_CINE = new Map();
const claveMapaPlano = (escenaId, planoId) => `${escenaId}/${planoId}`;

// Proporcion de las miniaturas segun la orientacion.
function tomasEstiloOrientacion(orientacion) {
  return orientacion === "9:16" ? I18N.t("app.tomasEstiloOrientacion.toma_ratio_9_16_toma") : I18N.t("app.tomasEstiloOrientacion.toma_ratio_16_9_toma");
}

// Orden de los elementos del visor de un plano: primero todas las tomas de
// imagen y luego los videos; bajo cada video general van sus coberturas
// (una cobertura de una cobertura se anida un nivel mas).
function visorItemsPlano(p) {
  const items = (p.tomas || []).map((t) => ({ tipo: "imagen", t }));
  const videos = p.tomas_video || [];
  const existe = (n) => videos.some((v) => v.numero === n);
  const raices = videos.filter((v) => v.toma_video_origen == null || !existe(v.toma_video_origen));
  const agregar = (v) => {
    items.push({ tipo: "video", t: v, cobertura: v.toma_video_origen != null && !v.lipsync });
    videos.filter((h) => h.toma_video_origen === v.numero).forEach(agregar);
  };
  raices.forEach(agregar);
  return items;
}

// Contadores de la tarjeta compacta: cada uno abre el visor en su seccion.
function contadoresPlanoHtml(p) {
  const nImg = (p.tomas || []).length;
  const videos = p.tomas_video || [];
  const nCob = videos.filter((v) => v.toma_video_origen != null && !v.lipsync).length;     // el vídeo sincronizado (lip-sync) no es una cobertura
  const nVid = videos.length - nCob;
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const boton = (tipo, texto, extra = "") =>
    `<button type="button" class="contador ${extra}" data-accion="abrir-visor" data-tipo="${tipo}">${texto}</button>`;
  const partes = [];
  if (nImg) partes.push(boton("imagen", plural(nImg, "toma", "tomas")));
  if (nVid) partes.push(boton("video", plural(nVid, I18N.t("app.NOMBRES_MODELO_VIDEO.contador_video"), I18N.t("app.NOMBRES_MODELO_VIDEO.contador_videos"))));
  if (nCob) partes.push(boton("cobertura", plural(nCob, "cobertura", "coberturas"), "contador-cobertura"));
  return partes.length ? partes.join("") : `<span class="contador contador-vacio">${I18N.t("app.contadoresPlanoHtml.sin_tomas")}</span>`;
}

// Marca "generando" sobre la miniatura de la tarjeta mientras dura un job
// (estado CARGANDO del sistema: shimmer + spinner). Se quita sola cuando la
// tarjeta se vuelve a pintar; si el job falla, se retira a mano con la
// funcion que devuelve.
function marcarTomaCargando(card, tipo) {
  const media = card.querySelector(".plano-media");
  if (!media) return () => {};
  const velo = document.createElement("div");
  velo.className = "plano-cargando";
  velo.innerHTML = `<span class="spinner"></span><span class="plano-cargando-txt">${tipo === "video" ? I18N.t("app.marcarTomaCargando.generando_video") : I18N.t("app.marcarTomaCargando.generando_imagen")}</span>`;
  media.appendChild(velo);
  return () => velo.remove();
}

// ──────────────────────────────────────────────
// Visor de un plano (pantalla completa): imagen o video grande, flechas para
// pasar entre las tomas del plano, cierre con Escape o clic fuera. Muestra
// que toma es (modelo, proveedor, datos) y permite marcar la seleccionada o
// borrar la toma con los mismos endpoints de siempre.
// ──────────────────────────────────────────────

// El visor es un MOTOR generico (marco, flechas, teclado, cierre, tira de
// miniaturas) que pinta una "fuente": un adaptador con
//   items()                      -> lista actual de elementos
//   mediaHtml(it)                -> contenido del escenario (imagen/video)
//   lateralHtml(it, idx, items)  -> panel lateral (datos, acciones, tira)
//   accion(nombre, it)           -> botones con data-visor-accion (async)
// Cine usa fuenteVisorPlano (abajo); "Editar imagen" usa la suya
// (static/editar_imagen.js). Asi el visor no se duplica por galeria.
let visorEstado = null; // { fuente, idx } mientras esta abierto

function visorAsegurarDom() {
  let el = document.getElementById("visor");
  if (el) return el;
  el = document.createElement("div");
  el.id = "visor";
  el.className = "visor hidden";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.innerHTML = `
    <div class="visor-caja">
      <div class="visor-escenario">
        <button type="button" class="visor-flecha visor-prev" aria-label="${I18N.t("app.visorAsegurarDom.anterior")}" title="${I18N.t("app.visorAsegurarDom.anterior_2")}">‹</button>
        <div class="visor-media"></div>
        <button type="button" class="visor-flecha visor-next" aria-label="${I18N.t("app.visorAsegurarDom.siguiente")}" title="${I18N.t("app.visorAsegurarDom.siguiente_2")}">›</button>
      </div>
      <aside class="visor-lateral"></aside>
      <button type="button" class="visor-cerrar" aria-label="${I18N.t("app.visorAsegurarDom.cerrar")}" title="${I18N.t("app.visorAsegurarDom.cerrar_esc")}">×</button>
    </div>`;
  document.body.appendChild(el);

  el.addEventListener("click", (e) => {
    if (e.target === el || e.target.classList.contains("visor-escenario") || e.target.classList.contains("visor-media")) {
      cerrarVisor();
      return;
    }
    if (e.target.closest(".visor-cerrar")) return cerrarVisor();
    if (e.target.closest(".visor-prev")) return visorMover(-1);
    if (e.target.closest(".visor-next")) return visorMover(1);
    const mini = e.target.closest("[data-visor-idx]");
    if (mini) {
      visorEstado.idx = Number(mini.dataset.visorIdx);
      visorPintar();
      return;
    }
    const acc = e.target.closest("[data-visor-accion]");
    if (acc && visorEstado) {
      const items = visorEstado.fuente.items();
      const it = items[visorEstado.idx];
      if (it) Promise.resolve(visorEstado.fuente.accion(acc.dataset.visorAccion, it)).then(() => visorPintar());
    }
  });
  document.addEventListener("keydown", (e) => {
    if (!visorEstado) return;
    if (e.target.matches?.("#visor input")) {
      if (e.key === "Enter") e.target.closest(".coste-real-form")?.querySelector("[data-visor-accion]")?.click();
      if (e.key !== "Escape") return;
    }
    if (e.key === "Escape") cerrarVisor();
    else if (e.key === "ArrowLeft") visorMover(-1);
    else if (e.key === "ArrowRight") visorMover(1);
  });
  return el;
}

function abrirVisor(fuente, idx = 0) {
  if (!fuente.items().length) return;
  visorEstado = { fuente, idx };
  visorAsegurarDom().classList.remove("hidden");
  document.body.classList.add("visor-abierto");
  visorPintar();
}

function cerrarVisor() {
  const el = document.getElementById("visor");
  if (el) {
    el.classList.add("hidden");
    el.querySelector(".visor-media").innerHTML = "";
  }
  document.body.classList.remove("visor-abierto");
  visorEstado = null;
}

function visorMover(delta) {
  if (!visorEstado) return;
  const n = visorEstado.fuente.items().length;
  if (!n) return cerrarVisor();
  if (n < 2) return;
  visorEstado.idx = (visorEstado.idx + delta + n) % n;
  visorPintar();
}

function visorPintar() {
  if (!visorEstado) return;
  const el = document.getElementById("visor");
  const { fuente } = visorEstado;
  const items = fuente.items();
  if (!items.length) return cerrarVisor();
  visorEstado.idx = Math.min(Math.max(visorEstado.idx, 0), items.length - 1);
  const it = items[visorEstado.idx];
  el.querySelector(".visor-media").innerHTML = fuente.mediaHtml(it);
  const unica = items.length < 2;
  el.querySelector(".visor-prev").classList.toggle("hidden", unica);
  el.querySelector(".visor-next").classList.toggle("hidden", unica);
  el.querySelector(".visor-lateral").innerHTML = fuente.lateralHtml(it, visorEstado.idx, items);
}

// Fila de datos del panel lateral (solo se pinta si hay valor).
function visorFilaHtml(k, v) {
  return `<div class="visor-dato"><span class="visor-dato-k">${k}</span><span class="visor-dato-v">${v}</span></div>`;
}

function visorCosteHtml(meta) {
  const coste = costeContableMeta(meta);
  // 1.33.4: nunca «sin dato» si hubo estimación: se muestra marcada como estimada (Higgsfield no devuelve el coste real por API).
  if (coste == null && typeof meta?.coste_estimado === "number") return `<span class="cifra-real">≈ ${fmtUsd(meta.coste_estimado)}</span> <span class="coste-sin-dato">(${I18N.t("app.visorCosteHtml.estimado")})</span>`;
  if (coste == null) return `<span class="coste-sin-dato">${I18N.t("app.visorCosteHtml.sin_dato")}</span>`;
  const anotado = meta?.coste_real_fuente === "manual" ? ` <span class="coste-sin-dato">(dashboard)</span>` : "";
  return `<span class="cifra-real">${fmtUsd(coste)}</span>${anotado}`;
}

// Boton "Descargar": enlace con download al archivo servido por /media.
function visorBotonDescargarHtml(url) {
  if (!url) return "";
  const nombre = url.split("/").pop().split("?")[0];
  return `<a class="mini-btn visor-descargar" href="${url}" download="${escapeHtml(nombre)}">${I18N.t("app.visorBotonDescargarHtml.descargar")}</a>`;
}

// ── Adaptador de Cine: tomas de un plano ─────────────────────────────────

function abrirVisorPlano(escenaId, planoId, tipo) {
  const p = PLANOS_CINE.get(claveMapaPlano(escenaId, planoId));
  if (!p) return;
  const items = visorItemsPlano(p);
  if (!items.length) return;
  const esCob = (it) => it.tipo === "video" && it.cobertura;
  let idx = -1;
  if (tipo === "video") idx = items.findIndex((it) => it.tipo === "video" && !it.cobertura && it.t.numero === p.toma_video_seleccionada);
  if (tipo === "video" && idx < 0) idx = items.findIndex((it) => it.tipo === "video" && !it.cobertura);
  if (tipo === "cobertura") idx = items.findIndex((it) => esCob(it) && it.t.numero === p.toma_video_seleccionada);
  if (tipo === "cobertura" && idx < 0) idx = items.findIndex(esCob);
  if (idx < 0) idx = items.findIndex((it) => it.tipo === "imagen" && it.t.numero === p.toma_seleccionada);
  if (idx < 0) idx = 0;
  abrirVisor(fuenteVisorPlano(escenaId, planoId), idx);
}

function fuenteVisorPlano(escenaId, planoId) {
  const plano = () => PLANOS_CINE.get(claveMapaPlano(escenaId, planoId));
  return {
    items: () => { const p = plano(); return p ? visorItemsPlano(p) : []; },
    mediaHtml: (it) => it.tipo === "video"
      ? (it.t.video_url ? `<video src="${it.t.video_url}" controls autoplay loop playsinline></video>` : `<p class="visor-sin-archivo">${I18N.t("app.mediaHtml.esta_toma_no_tiene_archivo")}</p>`)
      : `<img src="${it.t.imagen_url}" alt="${escapeHtml(planoId)} toma ${it.t.numero}">`,
    lateralHtml: (it, idx, items) => visorLateralPlanoHtml(plano(), it, idx, items, escenaId, planoId),
    accion: async (accion, it) => {
      const esVideo = it.tipo === "video";
      if (accion === "seleccionar") {
        await (esVideo ? seleccionarTomaVideo : seleccionarToma)(escenaId, planoId, it.t.numero);
      } else if (accion === "borrar") {
        await (esVideo ? eliminarTomaVideo : eliminarToma)(escenaId, planoId, it.t.numero);
      } else if (accion === "coste-real") {
        await registrarCosteRealToma(escenaId, planoId, esVideo ? "video" : "imagen", it.t.numero);
      } else if (accion === "integrar") {
        await integrarTomaEnEscena(escenaId, planoId, it.t.numero);
      } else if (accion === "sincronizar") {
        cerrarVisor();
        const card = cardDeClave(`${escenaId}/${planoId}`);
        if (!AnimarSync.sincronizarToma(card, it.t.numero)) avisar(I18N.t("app.planoCardHtml.as_sin_panel"));
      }
    },
  };
}

function visorEtiquetaToma(it) {
  const num = String(it.t.numero).padStart(2, "0");
  if (it.tipo === "imagen") return { texto: I18N.t("app.visorEtiquetaToma.imagen_t", { num: num }), cob: false };
  if (!it.cobertura) return { texto: I18N.t("app.visorEtiquetaToma.video_t", { num: num }), cob: false };
  return { texto: I18N.t("app.visorEtiquetaToma.cobertura_c", { num: num }), cob: true };
}

function visorMiniHtml(it, idx, activo, seleccionada) {
  const num = String(it.t.numero).padStart(2, "0");
  const marca = it.tipo === "imagen" ? `t${num}` : it.cobertura ? `c${num}` : `v${num}`;
  const interior = it.tipo === "imagen"
    ? `<img src="${it.t.imagen_url}" alt="">`
    : it.t.video_url
      ? `<video src="${it.t.video_url}#t=0.1" preload="metadata" muted playsinline></video><span class="toma-play">▶</span>`
      : `<span class="toma-sin-archivo">${it.t.numero}</span>`;
  return `
    <div class="vmini ${activo ? "vmini-activa" : ""} ${it.cobertura ? "vmini-cobertura" : ""}" data-visor-idx="${idx}" title="${marca}">
      <div class="vmini-img">${interior}${seleccionada ? `<span class="toma-check" aria-hidden="true">✓</span>` : ""}</div>
      <div class="vmini-etq">${marca}</div>
    </div>`;
}

function visorLateralPlanoHtml(p, it, idx, items, escenaId = "", planoId = "") {
  const t = it.t;
  const seleccionada = it.tipo === "video" ? t.numero === p.toma_video_seleccionada : t.numero === p.toma_seleccionada;
  const etq = visorEtiquetaToma(it);
  const meta = t.metadata || null;

  // Datos de la toma: solo los que existen.
  const filas = [];
  const fila = (k, v) => filas.push(visorFilaHtml(k, v));
  if (it.cobertura) {
    fila(I18N.t("app.visorLateralPlanoHtml.de"), I18N.t("app.visorLateralPlanoHtml.toma_de_video", { toma_video_origen: t.toma_video_origen }));
    if (t.tipo_cobertura) fila(I18N.t("app.visorLateralPlanoHtml.encuadre"), escapeHtml(ETIQUETAS_TIPO_COBERTURA[t.tipo_cobertura] || t.tipo_cobertura));
    if (t.sujeto_cobertura) fila(I18N.t("app.visorLateralPlanoHtml.sujeto"), escapeHtml(t.sujeto_cobertura));
  }
  const orient = t.orientacion || meta?.orientacion;
  if (orient) fila(I18N.t("app.visorLateralPlanoHtml.orientacion"), escapeHtml(orient));
  if (meta?.resolucion) fila(I18N.t("app.visorLateralPlanoHtml.resolucion"), escapeHtml(meta.resolucion));
  if (meta?.duracion != null) fila(I18N.t("app.visorLateralPlanoHtml.duracion"), `${escapeHtml(meta.duracion)} s`);
  if (meta?.audio === true) fila(I18N.t("app.visorLateralPlanoHtml.audio"), I18N.t("app.visorLateralPlanoHtml.con_audio"));
  if (meta?.audio === false) fila(I18N.t("app.visorLateralPlanoHtml.audio"), I18N.t("app.visorLateralPlanoHtml.sin_audio"));
  fila(I18N.t("app.visorLateralPlanoHtml.coste"), visorCosteHtml(meta));
  // 1.33.4: proveedor automático: si hubo que cambiar de proveedor, la tarjeta lo dice («Se usó Higgsfield porque fal no tiene saldo.»).
  const avisoProveedor = t.aviso_proveedor || meta?.aviso_proveedor;
  if (avisoProveedor) fila(I18N.t("app.visorLateralPlanoHtml.proveedor"), escapeHtml(avisoProveedor));
  if (meta?.camara) fila(I18N.t("app.planoCardHtml.cam_movimiento"), escapeHtml(Camara.nombre(meta.camara.preset)));
  const avisoCamara = t.aviso_camara || meta?.aviso_camara;
  if (avisoCamara) fila(I18N.t("app.planoCardHtml.cam_aviso"), escapeHtml(avisoCamara));
  if (meta?.fecha) fila(I18N.t("app.visorLateralPlanoHtml.fecha"), escapeHtml(String(meta.fecha).replace("T", " ").slice(0, 16)));

  // Prompt EXACTO con que se genero esta toma (Fase 1). En tomas anteriores
  // a esta version es el que quedo registrado y puede no incluir el estilo.
  const bloquePromptToma = t.prompt_enviado
    ? `<div class="visor-bloque visor-prompt-toma"><div class="visor-dato-k">${I18N.t("app.visorLateralPlanoHtml.prompt_enviado_en_esta_toma")}</div>
         ${t.prompt_editado || !t.prompt_exacto ? `<div class="visor-prompt-chips">
           ${t.prompt_editado ? I18N.t("app.visorLateralPlanoHtml.span_class_chip_chip_editado") : ""}
           ${t.prompt_exacto ? "" : I18N.t("app.visorLateralPlanoHtml.span_class_chip_registrado_puede")}</div>` : ""}
         <p>${escapeHtml(t.prompt_enviado)}</p></div>`
    : "";

  // Datos del plano (los que antes ocupaban la tarjeta).
  const plano = [];
  if (p.prompt) plano.push(`<div class="visor-bloque"><div class="visor-dato-k">${I18N.t("app.visorLateralPlanoHtml.prompt")}</div><p>${escapeHtml(p.prompt)}</p></div>`);
  if (p.movimiento) plano.push(`<div class="visor-bloque"><div class="visor-dato-k">${I18N.t("app.visorLateralPlanoHtml.encuadre")}</div><p>${escapeHtml(p.movimiento)}</p></div>`);
  if (p.movimiento_video) plano.push(`<div class="visor-bloque"><div class="visor-dato-k">${I18N.t("app.visorLateralPlanoHtml.movimiento_a_animar")}</div><p>${escapeHtml(p.movimiento_video)}</p></div>`);
  if (p.lente) plano.push(`<div class="visor-bloque"><div class="visor-dato-k">${I18N.t("app.visorLateralPlanoHtml.lente")}</div><p>${escapeHtml(p.lente)}</p></div>`);
  if (normalizarNombresJs(p.props).length) plano.push(`<div class="visor-bloque"><div class="visor-dato-k">${I18N.t("app.visorLateralPlanoHtml.props")}</div><p>${normalizarNombresJs(p.props).map(escapeHtml).join(", ")}</p></div>`);

  const selImg = p.toma_seleccionada;
  const selVid = p.toma_video_seleccionada;
  const minis = items.map((x, i) => visorMiniHtml(x, i, i === idx, x.tipo === "video" ? x.t.numero === selVid : x.t.numero === selImg)).join("");

  return `
    <div class="visor-cab">
      <div class="visor-cab-linea"><span class="plano-id">#${escapeHtml(p.id)}</span><span class="visor-contador">${idx + 1} / ${items.length}</span></div>
      <div class="visor-titulo ${etq.cob ? "visor-titulo-cob" : ""}">${etq.texto}</div>
      <div class="plano-etiquetas">${marcaModeloHtml(meta, { siempre: true })}</div>
    </div>
    <div class="visor-datos">${filas.join("")}</div>
    ${meta?.proveedor === "higgsfield"
      ? costeRealFormHtml(meta.coste_real_fuente === "manual" ? meta.coste_real : null, 'data-visor-accion="coste-real"')
      : ""}
    <div class="visor-acciones">
      ${seleccionada
        ? `<div class="visor-seleccionada"><span class="toma-check" aria-hidden="true">✓</span> ${I18N.t("app.visorLateralPlanoHtml.toma_seleccionada")}</div>`
        : `<button type="button" class="mini-btn btn-primary" data-visor-accion="seleccionar">${I18N.t("app.visorLateralPlanoHtml.marcar_como_seleccionada")}</button>`}
      ${visorBotonDescargarHtml(it.tipo === "video" ? t.video_url : t.imagen_url)}
      ${Compartir.botonHtml(it.tipo === "video" ? t.video_url : t.imagen_url)}
      ${it.tipo === "imagen" && normalizarNombresJs(p.personajes).length
        ? `<button type="button" class="mini-btn btn-gasto" data-visor-accion="integrar" title="${I18N.t("app.visorLateralPlanoHtml.integrar_ayuda")}">${botonCosteHtml(I18N.t("app.visorLateralPlanoHtml.integrar"), precioModeloImagen(MODELO_INTEGRAR_ID))}</button>`
        : ""}
      ${it.tipo === "video" ? Montaje.botonHtml(t.video_url) : ""}
      ${it.tipo === "video" ? `<button type="button" class="mini-btn btn-gasto" data-visor-accion="sincronizar" title="${escapeHtml(I18N.t("app.planoCardHtml.as_sincronizar_toma_ayuda"))}">${I18N.t("app.planoCardHtml.as_sincronizar_toma")}</button>` : ""}
      ${Reportar.botonHtml(it.tipo === "video" ? t.video_url : t.imagen_url)}
      <button type="button" class="mini-btn btn-peligro" data-visor-accion="borrar">${I18N.t("app.visorLateralPlanoHtml.borrar_toma")}</button>
    </div>
    <div class="visor-tira" style="${tomasEstiloOrientacion(orient || orientacionProyectoActual)}">${minis}</div>
    ${bloquePromptToma}
    ${plano.length ? `<div class="visor-plano">${plano.join("")}</div>` : ""}`;
}

// Panel "Crear cobertura" (Fase 2) de una card de plano -- video de origen
// (cualquier toma_video ya generada, general o cobertura -- se puede hacer
// cobertura de una cobertura), tipo de encuadre, sujeto (personaje/prop ya
// asignado al plano, o texto libre), y el modelo video-a-video (solo los 2
// confirmados en la prueba de concepto de Fase 0, con costo real medido).
function coberturaPanelHtml(p) {
  const sujetosPlano = [...normalizarNombresJs(p.personajes), ...normalizarNombresJs(p.props)];
  return `
    <div class="cobertura-panel hidden">
      <label>${I18N.t("app.coberturaPanelHtml.video_de_origen")}</label>
      <select class="campo-cobertura-origen">
        ${(p.tomas_video || []).map((t) => `
          <option value="${t.numero}" ${t.numero === p.toma_video_seleccionada ? "selected" : ""}>
            toma ${t.numero}${t.toma_video_origen != null ? (" " + I18N.t("app.coberturaPanelHtml.cobertura", { v: ETIQUETAS_TIPO_COBERTURA[t.tipo_cobertura] || t.tipo_cobertura }) + "") : " (general)"}
          </option>`).join("")}
      </select>
      <label>${I18N.t("app.coberturaPanelHtml.tipo_de_encuadre")}</label>
      <select class="campo-cobertura-tipo">
        ${Object.entries(ETIQUETAS_TIPO_COBERTURA).map(([id, etiqueta]) => `<option value="${id}">${etiqueta}</option>`).join("")}
      </select>
      <label>${I18N.t("app.coberturaPanelHtml.sujeto_personaje_o_elemento")}</label>
      <select class="campo-cobertura-sujeto">
        ${sujetosPlano.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("")}
        <option value="__otro__">${I18N.t("app.coberturaPanelHtml.otro_escribir")}</option>
      </select>
      <input type="text" class="campo-cobertura-sujeto-libre hidden" placeholder="${I18N.t("app.coberturaPanelHtml.nombre_del_sujeto_elemento")}">
      <label>${I18N.t("app.coberturaPanelHtml.modelo")}</label>
      <select class="campo-cobertura-modelo">
        <option value="bytedance/seedance-2.5/video-edit" ${datosOpcion({ nombre: I18N.t("app.coberturaPanelHtml.seedance_2_5"), desc: I18N.t("app.coberturaPanelHtml.editar_video"), etiquetas: [I18N.t("app.coberturaPanelHtml.higgsfield")] })}>${I18N.t("app.coberturaPanelHtml.seedance_2_5_editar_video")}</option>
        <option value="kling-video/o3/video-reference" ${datosOpcion({ nombre: I18N.t("app.coberturaPanelHtml.kling_o3"), desc: I18N.t("app.coberturaPanelHtml.video_con_referencia"), etiquetas: [I18N.t("app.coberturaPanelHtml.higgsfield")] })}>${I18N.t("app.coberturaPanelHtml.kling_o3_video_con_referencia")}</option>
      </select>${hgExtrasHtml("cobertura")}
      <span class="costo-estimado campo-cobertura-costo"></span>
      <button type="button" class="mini-btn btn-gasto" data-accion="lanzar-cobertura">${I18N.t("app.coberturaPanelHtml.generar_cobertura")}</button>
      ${botonVerPromptHtml("ver-prompt-cobertura")}
      ${panelPromptHtml("cobertura")}
      <p class="estado-linea"></p>
    </div>`;
}

// Cuerpo de la vista previa del prompt de cobertura con lo elegido en su panel.
function cuerpoPromptCobertura(card) {
  const panel = card.querySelector(".cobertura-panel");
  const sujetoSel = panel.querySelector(".campo-cobertura-sujeto").value;
  return {
    accion: "cobertura",
    toma_video_origen: Number(panel.querySelector(".campo-cobertura-origen").value),
    tipo_cobertura: panel.querySelector(".campo-cobertura-tipo").value,
    sujeto: (sujetoSel === "__otro__" ? panel.querySelector(".campo-cobertura-sujeto-libre").value : sujetoSel).trim(),
  };
}

function planoCardHtml(escenaId, p, lentes, propsDisponibles, personajesDisponibles, ubicacionesDisponibles, orientacionProyecto) {
  PLANOS_CINE.set(claveMapaPlano(escenaId, p.id), p);
  const avisoPersonajeFaltante = (p.personajes_faltantes || []).length
    ? `<p class="aviso-box aviso-error aviso-personaje-faltante"><span class="etq-aviso">${I18N.t("app.planoCardHtml.aviso")}</span> ${I18N.t("app.planoCardHtml.personaje_borrado", { nombres: p.personajes_faltantes.map((n) => "«" + escapeHtml(n) + "»").join(", ") })}</p>` : "";
  const estado = p.estado || "pendiente";
  const esError = estado === "error";

  // Aviso de orientacion al animar: SOLO indicador/informativo, nunca se
  // manda un aspect_ratio distinto a fal en el video -- image-to-video
  // siempre hereda la orientacion de la imagen de entrada (ver Seedance/
  // Kling), asi que lo unico util aca es avisar si la imagen seleccionada
  // quedo de una orientacion vieja distinta a la actual del proyecto.
  const tomaActualImagen = (p.tomas || []).find((t) => t.numero === p.toma_seleccionada);
  const tomaActualVideo = (p.tomas_video || []).find((t) => t.numero === p.toma_video_seleccionada);
  const orientacionImagen = tomaActualImagen?.orientacion || null;
  const avisoAnimarOrientacion = orientacionImagen && orientacionProyecto && orientacionImagen !== orientacionProyecto
    ? `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("app.planoCardHtml.aviso")}</span> ${I18N.t("app.planoCardHtml.esta_imagen_se_genero_en", { orientacionImagen: orientacionImagen, orientacionProyecto: orientacionProyecto, orientacionImagen2: orientacionImagen })}</p>`
    : orientacionImagen
      ? `<p class="nota-orientacion">${I18N.t("app.planoCardHtml.imagen_coincide_con_la_orientacion", { orientacionImagen: orientacionImagen })}</p>`
      : `<p class="nota-orientacion">${I18N.t("app.planoCardHtml.imagen_orientacion_desconocida_toma_generada")}</p>`;

  // Medios: UNA sola miniatura por plano (la imagen seleccionada, o el hueco
  // segun el estado) con las etiquetas superpuestas del sistema (#id + estado
  // arriba a la izquierda, orientacion · lente abajo a la derecha). Al
  // pulsarla se abre el visor con todas las tomas del plano.
  const hayTomas = (p.tomas || []).length || (p.tomas_video || []).length;
  const imagen = p.imagen_url
    ? `<img class="card-thumb plano-miniatura" data-accion="abrir-visor" data-tipo="imagen" src="${p.imagen_url}" alt="${escapeHtml(p.id)}" title="${I18N.t("app.planoCardHtml.ver_las_tomas_del_plano")}">`
    : `<div class="card-thumb placeholder" ${hayTomas ? 'data-accion="abrir-visor" data-tipo="video"' : ""}>${esError ? "!" : escapeHtml(estado)}</div>`;
  const datosMarco = [orientacionImagen, p.lente].filter(Boolean).map(escapeHtml).join(" · ");

  // Estado de ERROR: mensaje concreto que guardo el pipeline (p.error) y el
  // reintento apunta a la MISMA accion que fallo (generar la imagen del
  // plano = el boton "Regenerar", mismo data-accion, mismo flujo).
  const bloqueError = esError
    ? `<div class="estado-caja estado-caja-error">
         <div class="estado-caja-titulo">${I18N.t("app.planoCardHtml.fallo_de_generacion")}</div>
         <div class="estado-caja-texto">${escapeHtml(p.error || I18N.t("app.planoCardHtml.el_proveedor_devolvio_un_error"))}</div>
       </div>`
    : "";

  // "Animar todo" no anima un plano sin movimiento_video (E6): se avisa en la card.
  const bloqueAvisoVideo = p.aviso_video
    ? `<div class="estado-caja estado-caja-desconocido"><div>
         <div class="estado-caja-titulo">${I18N.t("app.planoCardHtml.sin_accion_definida")}</div>
         <div class="estado-caja-texto">${escapeHtml(p.aviso_video)}</div></div>
       </div>`
    : "";

  // Coste desconocido (Higgsfield no publica precio ni lo devuelve): caja
  // gris con "?", nunca ambar.
  const metaRelevante = [tomaActualVideo?.metadata, tomaActualImagen?.metadata].filter((m) => m && m.proveedor);
  const sinPrecio = metaRelevante.some((m) => m.proveedor === "higgsfield" && m.coste_estimado == null);
  const bloqueCosteDesconocido = sinPrecio
    ? `<div class="estado-caja estado-caja-desconocido">
         <span class="interrogante">?</span>
         <div><div class="estado-caja-titulo">${I18N.t("app.planoCardHtml.coste_desconocido")}</div>
         <div class="estado-caja-texto">${I18N.t("app.planoCardHtml.este_proveedor_no_publica_precio")}</div></div>
       </div>`
    : "";

  const modeloFiltroPlano = tomaActualImagen?.metadata?.modelo || MODELO_DESCONOCIDO;
  const etiquetaRegenerar = esError ? I18N.t("app.planoCardHtml.reintentar") : I18N.t("app.planoCardHtml.regenerar_toma_nueva");
  return `
    <div class="card plano-card ${esError ? "plano-error" : ""}" data-escena="${escapeHtml(escenaId)}" data-plano="${escapeHtml(p.id)}" data-modelo-filtro="${escapeHtml(modeloFiltroPlano)}">
      <div class="plano-media ${esError ? "plano-media-error" : ""} ${(orientacionImagen || orientacionProyecto) === "9:16" ? "plano-media-vertical" : ""}">
        ${imagen}
        <div class="plano-sup">
          <span class="plano-id">#${escapeHtml(p.id)}</span>
          <span class="${badgeClase(estado)}">${escapeHtml(estado)}</span>
        </div>
        ${datosMarco ? `<div class="plano-inf">${datosMarco}</div>` : ""}
      </div>
      <div class="card-body">
        ${bloqueError}
        ${bloqueAvisoVideo}
        ${marcaModeloHtml(tomaActualImagen?.metadata) ? `<div class="plano-etiquetas">${marcaModeloHtml(tomaActualImagen.metadata)}</div>` : ""}
        <p class="card-desc campo-prompt" title="${escapeHtml(p.prompt || "")}">${escapeHtml(p.prompt || "")}</p>
        <div class="plano-contadores">${contadoresPlanoHtml(p)}</div>
        ${bloqueCosteDesconocido}
        <div class="card-actions">
          <select class="select-modelo-plano" title="${I18N.t("app.planoCardHtml.modelo_de_imagen_para_regenerar")}">
            ${opcionesModeloImagenCineHtml(MODELO_SEEDREAM_ID)}
          </select>${hgExtrasHtml("imagen")}
          <button type="button" class="mini-btn btn-gasto btn-regenerar" data-accion="regenerar">${botonCosteHtml(etiquetaRegenerar, PRECIO_IMAGEN_SEEDREAM)}</button>
          ${botonVerPromptHtml("ver-prompt-regenerar", I18N.t("app.planoCardHtml.ver_editar_prompts"))}
          <button type="button" class="mini-btn" data-accion="comparar-modelos" title="${escapeHtml(I18N.t("app.planoCardHtml.cmp_ayuda"))}">${I18N.t("app.planoCardHtml.cmp_boton")}</button>
          <button type="button" class="mini-btn" data-accion="animar">${I18N.t("app.planoCardHtml.animar")}</button>
          ${p.imagen_url ? `<button type="button" class="mini-btn" data-accion="crear-personaje-toma" title="${escapeHtml(I18N.t("app.planoCardHtml.crear_personaje_toma_ayuda"))}">${I18N.t("app.planoCardHtml.crear_personaje_toma")}</button>` : ""}
          ${p.tomas_video.length >= 1 ? `<button type="button" class="mini-btn" data-accion="cobertura">${I18N.t("app.planoCardHtml.crear_cobertura")}</button>` : ""}
          <button type="button" class="mini-btn" data-accion="editar">${I18N.t("app.planoCardHtml.editar")}</button>
          <button type="button" class="mini-btn btn-peligro" data-accion="eliminar-plano">${I18N.t("app.planoCardHtml.eliminar_plano")}</button>
        </div>
        ${panelPromptHtml("regenerar")}
        ${panelPromptHtml("animar")}
        ${p.tomas_video.length >= 1 ? coberturaPanelHtml(p) : ""}
        <div class="edit-panel hidden">
          <label class="etiqueta-campo">${I18N.t("app.planoCardHtml.prompt")}</label>
          <textarea class="campo-edit-prompt">${escapeHtml(p.prompt || "")}</textarea>
          <label class="etiqueta-campo">${I18N.t("app.planoCardHtml.personajes")}</label>
          <div class="campo-edit-personajes" data-elementos="personajes" data-multiple data-seleccion="${atributoJson(normalizarNombresJs(p.personajes))}"></div>
          <label class="etiqueta-campo">${I18N.t("app.planoCardHtml.ubicacion")}</label>
          <select class="campo-edit-ubicacion" data-elementos="ubicaciones" data-sin-selector data-boton="${I18N.t("app.planoCardHtml.elegir_ubicacion")}">${opcionesUbicacionHtml(ubicacionesDisponibles, p.ubicacion)}</select>
          <textarea class="campo-edit-ubicacion-texto" placeholder="${I18N.t("app.planoCardHtml.descripcion_libre_de_ubicacion")}">${escapeHtml(p.ubicacion_descripcion || "")}</textarea>
          <p class="nota-campo">${I18N.t("app.planoCardHtml.la_ubicacion_propia_del_plano")}</p>
          <label class="etiqueta-campo">${I18N.t("app.planoCardHtml.props")}</label>
          <div class="campo-edit-props" data-elementos="props" data-multiple data-seleccion="${atributoJson(normalizarNombresJs(p.props))}"></div>
          <label class="etiqueta-campo">${I18N.t("app.planoCardHtml.lente")}</label>
          <select class="campo-edit-lente">${opcionesLentesHtml(lentes, p.lente)}</select>
          <label class="etiqueta-campo">${I18N.t("app.planoCardHtml.encuadre_movimiento_de_camara_para")}</label>
          <textarea class="campo-edit-movimiento" placeholder="encuadre/camara (ej: static wide, slow orbit)">${escapeHtml(p.movimiento || "")}</textarea>
          <label class="etiqueta-campo">${I18N.t("app.planoCardHtml.movimiento_a_animar_prompt_de")}</label>
          <textarea class="campo-edit-movimiento-video" placeholder="${I18N.t("app.planoCardHtml.accion_a_animar_en_video")}">${escapeHtml(p.movimiento_video || "")}</textarea>
          <button type="button" class="mini-btn btn-primary" data-accion="guardar-edicion">${I18N.t("app.planoCardHtml.guardar")}</button>
          <p class="estado-linea"></p>
        </div>
        <div class="animar-panel hidden">
          ${avisoPersonajeFaltante}
          ${avisoAnimarOrientacion}
          <textarea class="campo-animar-prompt" placeholder="${I18N.t("app.planoCardHtml.prompt_de_movimiento_en_ingles")}">${escapeHtml(p.movimiento_video || p.movimiento || "")}</textarea>
          <select class="campo-animar-modelo">${opcionesModeloVideoHtml(MODELO_VIDEO_DEF)}</select>${hgExtrasHtml("video")}
          <input class="campo-animar-duracion" value="5" placeholder='segundos o "auto"'>
          <span class="costo-estimado"></span>
          <select class="campo-animar-resolucion"></select>
          ${Camara.html()}
          <label class="check-linea"><input type="checkbox" class="campo-animar-audio"> <span class="animar-audio-etq">${I18N.t("app.planoCardHtml.animar_con_audio")}</span></label>
          <p class="ayuda-campo animar-audio-nota hidden">${I18N.t("app.planoCardHtml.animar_con_audio_ayuda")}</p>
          ${AnimarSync.html()}
          <details class="animar-avanzado">
            <summary>${I18N.t("app.planoCardHtml.animar_opciones_avanzadas")}</summary>
            <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.planoCardHtml.animar_proveedor")}</span>
              <select class="campo-animar-proveedor">
                <option value="">${I18N.t("app.planoCardHtml.animar_proveedor_auto")}</option>
                <option value="fal">fal</option>
                <option value="higgsfield">Higgsfield</option>
              </select></label>
          </details>
          <button type="button" class="mini-btn btn-gasto" data-accion="lanzar-animar">${I18N.t("app.planoCardHtml.lanzar")}</button>
          <p class="estado-linea"></p>
        </div>
      </div>
    </div>`;
}

// Estado VACIO del sistema: borde discontinuo, sin panel solido (se lee como
// espacio disponible). El boton es el mismo "+ Añadir plano" de la escena.
function estadoVacioPlanosHtml() {
  return `
    <div class="estado-vacio">
      <div class="estado-vacio-icono">+</div>
      <div class="estado-vacio-txt">
        <div class="estado-vacio-titulo">${I18N.t("app.estadoVacioPlanosHtml.sin_planos_todavia")}</div>
        <div class="estado-vacio-sub">${I18N.t("app.estadoVacioPlanosHtml.anade_un_plano_para_empezar")}</div>
      </div>
      <button type="button" class="mini-btn btn-primary" data-accion="anadir-plano">${I18N.t("app.estadoVacioPlanosHtml.anadir_plano")}</button>
    </div>`;
}

function escenaSeccionHtml(escena, lentes, propsDisponibles, personajesDisponibles, ubicacionesDisponibles, orientacionProyecto) {
  const look = escena.look || {};
  const planosHtml = escena.planos.map((p) =>
    planoCardHtml(escena.id, p, lentes, propsDisponibles, personajesDisponibles, ubicacionesDisponibles, orientacionProyecto)
  ).join("");
  const opcionesUbicacion = opcionesUbicacionHtml(ubicacionesDisponibles, null);
  // "Generar escena": solo los planos pendientes (E7), y su coste.
  // "Regenerar escena completa": todos los planos, con su coste.
  const pendientesIds = escena.planos.filter((p) => !(p.tomas && p.tomas.length)).map((p) => p.id);
  const pendientesEscena = pendientesIds.length;
  const costeEscena = pendientesEscena * PRECIO_IMAGEN_SEEDREAM;
  const totalEscena = escena.planos.length;
  const tituloBotonEscena = pendientesEscena
    ? I18N.t("app.escenaSeccionHtml.genera_solo_los_plano_s", { pendientesEscena: pendientesEscena })
    : I18N.t("app.escenaSeccionHtml.no_hay_planos_pendientes_en");
  return `
    <section class="escena-seccion" data-escena="${escapeHtml(escena.id)}">
      <div class="escena-header">
        <div>
          <h3>${escapeHtml(escena.nombre || escena.id)} <span class="escena-id-tag">${escapeHtml(escena.id)}</span></h3>
          <div class="look-chips">${chipsLookHtml(look) || I18N.t("app.escenaSeccionHtml.span_class_chip_look_chip")}</div>
        </div>
        <div class="escena-header-actions">
          <select class="select-modelo-escena" title="${I18N.t("app.escenaSeccionHtml.modelo_de_imagen_para_generar")}">
            ${opcionesModeloImagenCineHtml(MODELO_SEEDREAM_ID)}
          </select>${hgExtrasHtml("imagen")}
          <button type="button" class="mini-btn btn-gasto btn-generar-escena" data-accion="generar-escena"
                  data-pendientes="${pendientesEscena}" data-pendientes-ids="${escapeHtml(pendientesIds.join(","))}"
                  ${pendientesEscena ? "" : "disabled"} title="${escapeHtml(tituloBotonEscena)}">${botonCosteHtml(I18N.t("app.escenaSeccionHtml.generar_escena"), costeEscena)}</button>
          <button type="button" class="mini-btn btn-gasto btn-regenerar-escena" data-accion="regenerar-escena-completa"
                  data-total="${totalEscena}" title="${I18N.t("app.escenaSeccionHtml.una_toma_nueva_para_los", { totalEscena: totalEscena })}">${botonCosteHtml(I18N.t("app.escenaSeccionHtml.regenerar_escena_completa"), totalEscena * PRECIO_IMAGEN_SEEDREAM)}</button>
          ${botonVerPromptHtml("ver-prompts-escena", I18N.t("app.escenaSeccionHtml.ver_editar_prompts"))}
          <button type="button" class="mini-btn" data-accion="anadir-plano">${I18N.t("app.escenaSeccionHtml.anadir_plano")}</button>
          <button type="button" class="mini-btn" data-accion="editar-escena">${I18N.t("app.escenaSeccionHtml.editar_escena")}</button>
        </div>
      </div>
      <div class="prompts-lote-panel hidden"></div>
      <div class="anadir-plano-panel hidden">
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.prompt")}</label>
        <textarea class="campo-anadir-prompt" placeholder="${I18N.t("app.escenaSeccionHtml.prompt_de_accion_en_ingles")}"></textarea>
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.personajes")}</label>
        <div class="campo-anadir-personajes" data-elementos="personajes" data-multiple></div>
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.ubicacion")}</label>
        <select class="campo-anadir-ubicacion" data-elementos="ubicaciones" data-sin-selector data-boton="${I18N.t("app.escenaSeccionHtml.elegir_ubicacion")}">${opcionesUbicacion}</select>
        <textarea class="campo-anadir-ubicacion-texto" placeholder="${I18N.t("app.escenaSeccionHtml.descripcion_libre_de_ubicacion_se")}"></textarea>
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.props")}</label>
        <div class="campo-anadir-props" data-elementos="props" data-multiple></div>
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.lente")}</label>
        <select class="campo-anadir-lente">${opcionesLentesHtml(lentes, null)}</select>
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.modelo_imagen")}</label>
        <select class="campo-anadir-modelo" title="${I18N.t("app.escenaSeccionHtml.modelo_de_imagen_para_este")}">${opcionesModeloImagenCineHtml(MODELO_SEEDREAM_ID)}</select>${hgExtrasHtml("imagen")}
        <button type="button" class="mini-btn btn-gasto" data-accion="generar-plano-nuevo">${botonCosteHtml(I18N.t("app.escenaSeccionHtml.generar_y_anadir"), PRECIO_IMAGEN_SEEDREAM)}</button>
        ${botonVerPromptHtml("ver-prompt-anadir")}
        ${panelPromptHtml("anadir")}
        <p class="estado-linea"></p>
      </div>
      <div class="escena-edit-panel hidden">
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.nombre")}</label>
        <input type="text" class="campo-escena-nombre" value="${escapeHtml(escena.nombre || "")}" placeholder="${I18N.t("app.escenaSeccionHtml.nombre_de_la_escena")}">
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.ubicacion_guardada")}</label>
        <input type="text" class="campo-escena-ubicacion" value="${escapeHtml(escena.ubicacion || "")}" placeholder="${I18N.t("app.escenaSeccionHtml.nombre_de_ubicacion_guardada_opcional")}">
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.ubicacion_libre")}</label>
        <textarea class="campo-escena-ubicacion-desc" placeholder="${I18N.t("app.escenaSeccionHtml.descripcion_libre_de_ubicacion_si")}">${escapeHtml(escena.ubicacion_descripcion || "")}</textarea>
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.lente")}</label>
        <select class="campo-escena-lente">${opcionesLentesHtml(lentes, look.lente)}</select>
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.grade")}</label>
        <input type="text" class="campo-escena-grade" value="${escapeHtml(look.grade || "")}" placeholder="${I18N.t("app.escenaSeccionHtml.grade_ej_cold_blue_desaturated")}">
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.iluminacion_titulo")}</label>
        <input type="text" class="campo-escena-iluminacion" value="${escapeHtml(look.iluminacion || "")}" placeholder="${I18N.t("app.escenaSeccionHtml.iluminacion")}">
        <label class="etiqueta-campo">${I18N.t("app.escenaSeccionHtml.extra_titulo")}</label>
        <input type="text" class="campo-escena-extra" value="${escapeHtml(look.extra || "")}" placeholder="${I18N.t("app.escenaSeccionHtml.extra_calidad")}">
        <button type="button" class="mini-btn btn-primary" data-accion="guardar-escena">${I18N.t("app.escenaSeccionHtml.guardar_escena")}</button>
        <p class="estado-linea"></p>
      </div>
      <div class="grid">${planosHtml || estadoVacioPlanosHtml()}</div>
    </section>`;
}

// Cualquier accion de la galeria (añadir plano, animar, regenerar, editar
// escena/plano...) termina llamando a cargarGaleriaCine() para refrescar,
// lo que reconstruye toda la galeria desde cero -- sin esto, un panel
// "+ Añadir plano" abierto en OTRA escena (con texto sin enviar) se
// vaciaria cada vez que CUALQUIER job termine, no solo el suyo.
// Red de seguridad para los casos que TODAVIA hacen un reload completo de
// la galeria (cargarGaleriaCine(): cambiar de proyecto, crear proyecto,
// cambiar orientacion, "Animar todo", "Storyboard completo"). Cubre TODOS
// los paneles editables que existen hoy -- "+ Añadir plano" (escena),
// "Editar escena" (escena), "Editar" y "Animar" (plano), y los selectores
// de modelo sueltos (escena/plano) -- para que ningun cambio sin guardar en
// CUALQUIER plano/escena se pierda aunque el reload sea completo. Las
// acciones puntuales (regenerar un plano, animar un plano, etc.) YA NO
// pasan por aca: usan aplicarDatosGaleria()/refrescarGaleriaSelectivo(),
// que ni siquiera tocan el DOM de otros planos/escenas.
function capturarEstadoPaneles() {
  const estado = { escenas: {}, planos: {} };

  document.querySelectorAll(".escena-seccion").forEach((seccion) => {
    const escenaId = seccion.dataset.escena;
    const datosEscena = {};

    const anadir = seccion.querySelector(".anadir-plano-panel");
    if (anadir) {
      datosEscena.anadir = {
        abierto: !anadir.classList.contains("hidden"),
        prompt: anadir.querySelector(".campo-anadir-prompt").value,
        personajesSel: seleccionElementos(anadir.querySelector(".campo-anadir-personajes")),
        propsSel: seleccionElementos(anadir.querySelector(".campo-anadir-props")),
        ubicacionSel: anadir.querySelector(".campo-anadir-ubicacion").value,
        ubicacionTexto: anadir.querySelector(".campo-anadir-ubicacion-texto").value,
        lente: anadir.querySelector(".campo-anadir-lente").value,
        modelo: anadir.querySelector(".campo-anadir-modelo")?.value,
      };
    }

    const editEscena = seccion.querySelector(".escena-edit-panel");
    if (editEscena) {
      datosEscena.editar = {
        abierto: !editEscena.classList.contains("hidden"),
        nombre: editEscena.querySelector(".campo-escena-nombre").value,
        ubicacion: editEscena.querySelector(".campo-escena-ubicacion").value,
        ubicacionDesc: editEscena.querySelector(".campo-escena-ubicacion-desc").value,
        lente: editEscena.querySelector(".campo-escena-lente").value,
        grade: editEscena.querySelector(".campo-escena-grade").value,
        iluminacion: editEscena.querySelector(".campo-escena-iluminacion").value,
        extra: editEscena.querySelector(".campo-escena-extra").value,
      };
    }

    const selectModeloEscena = seccion.querySelector(".select-modelo-escena");
    if (selectModeloEscena) datosEscena.modelo = selectModeloEscena.value;

    if (Object.keys(datosEscena).length) estado.escenas[escenaId] = datosEscena;
  });

  document.querySelectorAll(".plano-card").forEach((card) => {
    const clave = `${card.dataset.escena}/${card.dataset.plano}`;
    const datosPlano = {};

    const editPanel = card.querySelector(".edit-panel");
    if (editPanel) {
      datosPlano.editar = {
        abierto: !editPanel.classList.contains("hidden"),
        prompt: editPanel.querySelector(".campo-edit-prompt").value,
        personajesSel: seleccionElementos(editPanel.querySelector(".campo-edit-personajes")),
        ubicacionSel: editPanel.querySelector(".campo-edit-ubicacion").value,
        ubicacionTexto: editPanel.querySelector(".campo-edit-ubicacion-texto").value,
        propsSel: seleccionElementos(editPanel.querySelector(".campo-edit-props")),
        lente: editPanel.querySelector(".campo-edit-lente").value,
        movimiento: editPanel.querySelector(".campo-edit-movimiento").value,
        movimientoVideo: editPanel.querySelector(".campo-edit-movimiento-video").value,
      };
    }

    const animarPanel = card.querySelector(".animar-panel");
    if (animarPanel) {
      datosPlano.animar = {
        abierto: !animarPanel.classList.contains("hidden"),
        prompt: animarPanel.querySelector(".campo-animar-prompt").value,
        modelo: animarPanel.querySelector(".campo-animar-modelo").value,
        duracion: animarPanel.querySelector(".campo-animar-duracion").value,
        resolucion: animarPanel.querySelector(".campo-animar-resolucion").value,
      };
    }

    const selectModeloPlano = card.querySelector(".select-modelo-plano");
    if (selectModeloPlano) datosPlano.modelo = selectModeloPlano.value;

    if (Object.keys(datosPlano).length) estado.planos[clave] = datosPlano;
  });

  return estado;
}

function restaurarEstadoPaneles(estado) {
  Object.entries(estado.escenas || {}).forEach(([escenaId, datos]) => {
    const seccion = document.querySelector(`.escena-seccion[data-escena="${CSS.escape(escenaId)}"]`);
    if (!seccion) return;

    if (datos.anadir) {
      const panel = seccion.querySelector(".anadir-plano-panel");
      if (panel) {
        if (datos.anadir.abierto) panel.classList.remove("hidden");
        panel.querySelector(".campo-anadir-prompt").value = datos.anadir.prompt;
        panel.querySelector(".campo-anadir-ubicacion").value = datos.anadir.ubicacionSel;
        panel.querySelector(".campo-anadir-ubicacion-texto").value = datos.anadir.ubicacionTexto;
        panel.querySelector(".campo-anadir-lente").value = datos.anadir.lente;
        if (datos.anadir.modelo) {
          const selectModelo = panel.querySelector(".campo-anadir-modelo");
          if (selectModelo) {
            selectModelo.value = datos.anadir.modelo;
            const boton = panel.querySelector('[data-accion="generar-plano-nuevo"]');
            if (boton) boton.innerHTML = botonCosteHtml(I18N.t("app.restaurarEstadoPaneles.generar_y_anadir"), costeAnadirPlano(panel.closest(".escena-seccion") || panel, selectModelo.value));
          }
        }
        fijarSeleccionElementos(panel.querySelector(".campo-anadir-personajes"), datos.anadir.personajesSel);
        fijarSeleccionElementos(panel.querySelector(".campo-anadir-props"), datos.anadir.propsSel);
      }
    }

    if (datos.editar) {
      const panel = seccion.querySelector(".escena-edit-panel");
      if (panel) {
        if (datos.editar.abierto) panel.classList.remove("hidden");
        panel.querySelector(".campo-escena-nombre").value = datos.editar.nombre;
        panel.querySelector(".campo-escena-ubicacion").value = datos.editar.ubicacion;
        panel.querySelector(".campo-escena-ubicacion-desc").value = datos.editar.ubicacionDesc;
        panel.querySelector(".campo-escena-lente").value = datos.editar.lente;
        panel.querySelector(".campo-escena-grade").value = datos.editar.grade;
        panel.querySelector(".campo-escena-iluminacion").value = datos.editar.iluminacion;
        panel.querySelector(".campo-escena-extra").value = datos.editar.extra;
      }
    }

    if (datos.modelo) {
      const select = seccion.querySelector(".select-modelo-escena");
      if (select) select.value = datos.modelo;
    }
  });

  Object.entries(estado.planos || {}).forEach(([clave, datos]) => {
    const [escenaId, planoId] = clave.split("/");
    const card = document.querySelector(`.plano-card[data-escena="${CSS.escape(escenaId)}"][data-plano="${CSS.escape(planoId)}"]`);
    if (!card) return;

    if (datos.editar) {
      const panel = card.querySelector(".edit-panel");
      if (panel) {
        if (datos.editar.abierto) panel.classList.remove("hidden");
        panel.querySelector(".campo-edit-prompt").value = datos.editar.prompt;
        panel.querySelector(".campo-edit-ubicacion").value = datos.editar.ubicacionSel;
        panel.querySelector(".campo-edit-ubicacion-texto").value = datos.editar.ubicacionTexto;
        panel.querySelector(".campo-edit-lente").value = datos.editar.lente;
        panel.querySelector(".campo-edit-movimiento").value = datos.editar.movimiento;
        panel.querySelector(".campo-edit-movimiento-video").value = datos.editar.movimientoVideo;
        fijarSeleccionElementos(panel.querySelector(".campo-edit-personajes"), datos.editar.personajesSel);
        fijarSeleccionElementos(panel.querySelector(".campo-edit-props"), datos.editar.propsSel);
      }
    }

    if (datos.animar) {
      const panel = card.querySelector(".animar-panel");
      if (panel) {
        if (datos.animar.abierto) panel.classList.remove("hidden");
        panel.querySelector(".campo-animar-prompt").value = datos.animar.prompt;
        const selectModelo = panel.querySelector(".campo-animar-modelo");
        selectModelo.value = datos.animar.modelo;
        actualizarSelectResolucion(panel.querySelector(".campo-animar-resolucion"), selectModelo.value, datos.animar.resolucion);
        panel.querySelector(".campo-animar-duracion").value = datos.animar.duracion;
      }
    }

    if (datos.modelo) {
      const select = card.querySelector(".select-modelo-plano");
      if (select) select.value = datos.modelo;
    }
  });
}

// Orientacion del proyecto actualmente mostrado -- cacheada en modulo para
// que los parches quirurgicos (que no siempre re-leen el proyecto entero)
// sepan con que orientacion renderizar una card/seccion nueva.
let orientacionProyectoActual = "16:9";
// Ultimos datos de la galeria de Cine (escenas y planos): costes por plano (GPT Image).
let datosGaleriaCine = null;

// ──────────────────────────────────────────────
// "+ Añadir escena": estado en memoria del modulo (no en el DOM), igual
// criterio que cineConfigCine -- cargarGaleriaCine() se llama tras
// CUALQUIER job que termine (ver comentario grande sobre
// capturarEstadoPaneles), asi que un texto a mitad de escribir en este
// panel tiene que sobrevivir a un reload completo de la galeria.
// ──────────────────────────────────────────────
let anadirEscenaAbierto = false;
let anadirEscenaPrecargado = false; // el look del proyecto ya se volco una vez en el panel Pro
let anadirEscenaCampos = { guion: "", nombre: "", ubicacion: "", ubicacionTexto: "" };
let anadirEscenaResultadoJson = null; // string JSON de la escena generada, pendiente de revisar/confirmar
let anadirEscenaFaltantes = null; // {personajes_faltantes,...} de la escena generada (ver guion.detectar_recursos_faltantes)
let lookProyectoActual = null; // look de la primera escena del proyecto, para precargar el panel Pro

function botonAnadirEscenaHtml() {
  return `<div class="galeria-acciones-globales"><button type="button" class="mini-btn" id="btn-anadir-escena">${I18N.t("app.botonAnadirEscenaHtml.anadir_escena")}</button></div>`;
}

function anadirEscenaPanelHtml(ubicacionesDisponibles) {
  const opcionesUbicacion = `<option value="">${I18N.t("app.anadirEscenaPanelHtml.sin_ubicacion_fija_usar_descripcion")}</option>` +
    opcionesElementosHtml(ubicacionesDisponibles, anadirEscenaCampos.ubicacion);
  // Reutiliza las clases "anadir-plano-panel"/"guion-textarea"/"guion-json-
  // editor"/"json-error" ya existentes (misma caja/inputs que "+ Añadir
  // plano" y el editor de Guion->Secuencia) para no necesitar CSS nuevo.
  return `
    <div class="anadir-escena-panel anadir-plano-panel ${anadirEscenaAbierto ? "" : "hidden"}" id="anadir-escena-panel">
      <label class="etiqueta-campo">${I18N.t("app.anadirEscenaPanelHtml.guion_corto_de_la_escena")}</label>
      <textarea id="anadir-escena-guion" class="guion-textarea" placeholder="${I18N.t("app.anadirEscenaPanelHtml.pega_aqui_el_guion_de")}">${escapeHtml(anadirEscenaCampos.guion)}</textarea>
      <label class="etiqueta-campo">${I18N.t("app.anadirEscenaPanelHtml.nombre_de_la_escena_opcional")}</label>
      <input type="text" id="anadir-escena-nombre" placeholder="${I18N.t("app.anadirEscenaPanelHtml.ej_el_reencuentro")}" value="${escapeHtml(anadirEscenaCampos.nombre)}">
      <label class="etiqueta-campo">${I18N.t("app.anadirEscenaPanelHtml.ubicacion")}</label>
      <select id="anadir-escena-ubicacion" data-elementos="ubicaciones" data-sin-selector>${opcionesUbicacion}</select>
      <textarea id="anadir-escena-ubicacion-texto" placeholder="${I18N.t("app.anadirEscenaPanelHtml.descripcion_libre_de_ubicacion_se")}">${escapeHtml(anadirEscenaCampos.ubicacionTexto)}</textarea>
      ${renderConfigCinematograficaHtml()}
      <button type="button" class="mini-btn btn-gasto" id="btn-generar-escena-nueva">${I18N.t("app.anadirEscenaPanelHtml.generar_escena_llm")}</button>
      <p class="estado-linea" id="anadir-escena-estado"></p>
      <div id="anadir-escena-resultado"></div>
    </div>`;
}

// Precarga el panel Pro con el look ACTUAL del proyecto (VARIANTE A: 4
// claves planas lente/grade/iluminacion/extra, ver
// _aplicar_config_cinematografica en app.py) como punto de partida editable
// para la escena nueva -- si el usuario no toca nada, la escena nueva sale
// con el MISMO look que el resto del proyecto. El mapeo es exacto y
// reversible: lente/grade van 1:1 a sus categorias Pro; "iluminacion" (que
// ya puede traer esquema+hora concatenados) se vuelca entera en el slot
// "iluminacion" (deja "hora" vacio); "extra" (que ya trae camara+stock+
// aspect+paleta+atmosfera+epoca+estilo concatenados) se vuelca entera en el
// slot "estilo" (deja los otros 6 vacios) -- en ambos casos, si el usuario
// no edita nada mas, la concatenacion que hace _aplicar_config_
// cinematografica reproduce el string original tal cual. Se precarga en
// modo Pro (no Facil) porque Facil solo ofrece los 10 presets fijos, que no
// pueden representar un look arbitrario ya guardado.
function precargarLookProyectoEnConfigCinematografica(look) {
  if (!look) return;
  cineConfigCine.modo = "pro";
  cineConfigCine.escena = {
    ..._cineSlotsVacios(CINE_CATEGORIAS_ESCENA),
    lente: look.lente || "",
    iluminacion: look.iluminacion || "",
    grade: look.grade || "",
    estilo: look.extra || "",
  };
}

function bindAnadirEscenaPanel() {
  document.getElementById("btn-anadir-escena")?.addEventListener("click", () => {
    const panel = document.getElementById("anadir-escena-panel");
    if (!panel) return;
    anadirEscenaAbierto = panel.classList.contains("hidden");
    panel.classList.toggle("hidden", !anadirEscenaAbierto);
    if (anadirEscenaAbierto && !anadirEscenaPrecargado) {
      precargarLookProyectoEnConfigCinematografica(lookProyectoActual);
      anadirEscenaPrecargado = true;
      const bloqueConfig = panel.querySelector("#cine-config-panel");
      if (bloqueConfig) {
        bloqueConfig.outerHTML = renderConfigCinematograficaHtml();
        bindConfigCinematografica();
      }
    }
  });

  document.getElementById("btn-generar-escena-nueva")?.addEventListener("click", generarEscenaNueva);

  document.getElementById("anadir-escena-guion")?.addEventListener("input", (e) => { anadirEscenaCampos.guion = e.target.value; });
  document.getElementById("anadir-escena-nombre")?.addEventListener("input", (e) => { anadirEscenaCampos.nombre = e.target.value; });
  document.getElementById("anadir-escena-ubicacion")?.addEventListener("change", (e) => { anadirEscenaCampos.ubicacion = e.target.value; });
  document.getElementById("anadir-escena-ubicacion-texto")?.addEventListener("input", (e) => { anadirEscenaCampos.ubicacionTexto = e.target.value; });

  bindConfigCinematografica();
  if (anadirEscenaResultadoJson) mostrarResultadoEscenaNueva(anadirEscenaResultadoJson, anadirEscenaFaltantes);
}

async function generarEscenaNueva() {
  const guionTexto = document.getElementById("anadir-escena-guion").value.trim();
  const nombre = document.getElementById("anadir-escena-nombre").value.trim();
  const ubicacionSel = document.getElementById("anadir-escena-ubicacion").value;
  const ubicacionTexto = document.getElementById("anadir-escena-ubicacion-texto").value.trim();
  const estadoEl = document.getElementById("anadir-escena-estado");
  const boton = document.getElementById("btn-generar-escena-nueva");
  const resultadoEl = document.getElementById("anadir-escena-resultado");

  if (!guionTexto) {
    estadoEl.textContent = I18N.t("app.generarEscenaNueva.escribe_un_guion_corto_para");
    return;
  }

  boton.disabled = true;
  estadoEl.textContent = I18N.t("app.generarEscenaNueva.generando_escena_con_el_llm");
  resultadoEl.innerHTML = "";
  anadirEscenaResultadoJson = null;
  anadirEscenaFaltantes = null;
  delete resolRecEstado["anadir-escena"];

  try {
    const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        guion: guionTexto,
        nombre: nombre || null,
        ubicacion: ubicacionSel || null,
        ubicacion_descripcion: ubicacionTexto || null,
        cine_config: esProyectoAnimacion(cineProyecto) ? null : resolverConfigCinematografica(),
      }),
    });
    const data = await r.json();
    if (!r.ok) {
      const detalle = mensajeDeError(data, r.status);
      throw new Error(detalle || I18N.t("app.generarEscenaNueva.http", { status: r.status }));
    }
    const job = await esperarJob(data.job_id, I18N.t("app.generarEscenaNueva.escena_en", { cineProyecto: cineProyecto }));
    estadoEl.textContent = I18N.t("app.generarEscenaNueva.escena_generada_revisa_y_edita");
    anadirEscenaResultadoJson = JSON.stringify(job.resultado.escena, null, 2);
    anadirEscenaFaltantes = job.resultado.faltantes || null;
    mostrarResultadoEscenaNueva(anadirEscenaResultadoJson, anadirEscenaFaltantes);
  } catch (err) {
    estadoEl.textContent = I18N.t("app.generarEscenaNueva.error", { message: err.message });
  } finally {
    boton.disabled = false;
  }
}

function mostrarResultadoEscenaNueva(jsonTexto, faltantes) {
  const resultadoEl = document.getElementById("anadir-escena-resultado");
  if (!resultadoEl) return;
  resultadoEl.innerHTML = `
    <label class="etiqueta-campo">${I18N.t("app.mostrarResultadoEscenaNueva.escena_generada_editable_revisa_antes")}</label>
    <textarea id="anadir-escena-json-editor" class="guion-json-editor">${escapeHtml(jsonTexto)}</textarea>
    <p class="json-error" id="anadir-escena-json-error"></p>
    <div id="anadir-escena-resolucion-recursos"></div>
    <button type="button" class="mini-btn btn-primary" id="btn-confirmar-escena-nueva">${I18N.t("app.mostrarResultadoEscenaNueva.confirmar_y_agregar_escena")}</button>`;

  const editor = document.getElementById("anadir-escena-json-editor");
  editor.addEventListener("input", () => { anadirEscenaResultadoJson = editor.value; });

  document.getElementById("btn-confirmar-escena-nueva").addEventListener("click", confirmarEscenaNueva);

  // Recursos faltantes (personajes/ubicaciones/props inventados por el LLM
  // sin registro): se bloquea "Confirmar" hasta resolver los TRES tipos,
  // reusando el mismo panel que Guion->Secuencia -- ver bloque "Resolucion
  // de RECURSOS faltantes".
  const contenedorResolucion = document.getElementById("anadir-escena-resolucion-recursos");
  const hooksResolucion = {
    obtenerSecuencia: () => ({ escenas: [JSON.parse(document.getElementById("anadir-escena-json-editor").value)] }),
    aplicarSecuencia: (secuenciaNueva) => {
      const ed = document.getElementById("anadir-escena-json-editor");
      const escenaNueva = (secuenciaNueva.escenas || [])[0];
      if (ed && escenaNueva) {
        ed.value = JSON.stringify(escenaNueva, null, 2);
        anadirEscenaResultadoJson = ed.value;
      }
    },
    onCambio: () => {
      const btn = document.getElementById("btn-confirmar-escena-nueva");
      if (btn) Bloqueos.explicar(btn, resolRecCompleto("anadir-escena") ? "" : I18N.t("bloqueos.recursos_faltan"));
    },
    // anadirEscenaFaltantes se usa para re-mostrar este panel tras un
    // reload completo de la galeria (ver bindAnadirEscenaPanel) -- si no se
    // mantiene al dia, ese reload podia re-pintar la lista de faltantes
    // ORIGINAL (previa a resolver), aunque el JSON ya estuviera corregido.
    onFaltantesActualizados: (f) => { anadirEscenaFaltantes = f; },
    obtenerProyecto: () => cineProyecto,
  };
  resolRecRenderYBind(
    "anadir-escena", contenedorResolucion,
    faltantes || { personajes_faltantes: [], props_faltantes: [], ubicaciones_faltantes: [] },
    hooksResolucion
  );
}

async function confirmarEscenaNueva() {
  const editor = document.getElementById("anadir-escena-json-editor");
  const errorEl = document.getElementById("anadir-escena-json-error");
  const boton = document.getElementById("btn-confirmar-escena-nueva");

  let escena;
  try {
    escena = JSON.parse(editor.value);
  } catch (err) {
    errorEl.textContent = I18N.t("app.confirmarEscenaNueva.json_invalido", { message: err.message });
    return;
  }
  errorEl.textContent = "";
  // Defensa en profundidad ademas del boton deshabilitado (ver
  // mostrarResultadoEscenaNueva/resolRecCompleto).
  if (!resolRecCompleto("anadir-escena")) {
    errorEl.textContent = textoFaltantesResolucion("anadir-escena", { escenas: [escena] }) || I18N.t("app.confirmarEscenaNueva.resuelve_los_personajes_ubicaciones_props");
    return;
  }
  boton.disabled = true;

  try {
    const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/confirmar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ escena }),
    });
    const data = await r.json();
    if (!r.ok) {
      throw new Error((typeof data.detail === "string" ? data.detail : data.detail?.mensaje) || I18N.t("app.confirmarEscenaNueva.http", { status: r.status }));
    }
    if (data.origen_aviso) avisar(I18N.t("app.confirmarEscenaNueva.aviso", { origen_aviso: data.origen_aviso }));
    avisarOrigenGuardado(data);
    // La escena ya quedo agregada al proyecto -- se resetea el panel entero
    // (la proxima "+ Añadir escena" vuelve a precargar el look del
    // proyecto, ya actualizado) y se recarga la galeria completa (mismo
    // criterio que "Storyboard completo"/"crear proyecto": cambio
    // estructural del proyecto, no un ajuste puntual de un plano).
    anadirEscenaAbierto = false;
    anadirEscenaPrecargado = false;
    anadirEscenaCampos = { guion: "", nombre: "", ubicacion: "", ubicacionTexto: "" };
    anadirEscenaResultadoJson = null;
    anadirEscenaFaltantes = null;
    delete resolRecEstado["anadir-escena"];
    await cargarGaleriaCine();
  } catch (err) {
    errorEl.textContent = I18N.t("app.confirmarEscenaNueva.error", { message: err.message });
    boton.disabled = false;
  }
}

// Arma el bloque de cabecera (titulo+orientacion, resumen, costes, boton
// "Generar todo pendiente") como string puro, sin tocar el DOM -- se usa
// tanto en la carga inicial como en refrescos quirurgicos que SOLO
// necesitan actualizar estos numeros (sin redibujar ninguna escena/plano).
function renderHeaderGaleria(datos) {
  const resumen = `<p class="proyecto-summary">${I18N.t("app.renderHeaderGaleria.ok", { v: datos.ok ?? 0, v2: datos.total_planos ?? 0, v3: datos.fallidos ? (" " + I18N.t("app.renderHeaderGaleria.error", { fallidos: datos.fallidos }) + "") : "", v4: datos.pendientes ? (" " + I18N.t("app.renderHeaderGaleria.pendiente", { pendientes: datos.pendientes }) + "") : "" })}</p>`;

  // Costes: gastado = suma de TODAS las tomas de imagen ya generadas, cada
  // una al precio de SU PROPIO modelo (toma.modelo) -- las tomas viejas
  // (generadas antes de esta feature) no tienen ese campo grabado, se
  // asumen Nano Banana Pro porque ese era el UNICO modelo que existia hasta
  // ahora. Pendiente = planos sin ninguna toma todavia, al precio del
  // default ACTUAL de la UI (Nano Banana normal, mas barato).
  let tomasImagen = 0;
  let tomasVideo = 0;
  let planosPendientes = 0;
  let gastadoImagen = 0;
  (datos.escenas || []).forEach((e) => (e.planos || []).forEach((p) => {
    tomasImagen += (p.tomas || []).length;
    tomasVideo += (p.tomas_video || []).length;
    (p.tomas || []).forEach((t) => {
      gastadoImagen += precioModeloImagen(t.modelo, refsDePlano(p, e), t.orientacion || datos.orientacion);
    });
    if (!(p.tomas && p.tomas.length)) planosPendientes += 1;
  }));
  const pendienteEstimado = planosPendientes * PRECIO_IMAGEN_SEEDREAM;
  const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const cifra = (etq, valor, nota, claseValor = "") => `
      <div class="cifra-caja">
        <span class="cifra-etq">${etq}</span>
        <span class="cifra-valor ${claseValor}">${valor}</span>
        <span class="cifra-nota">${nota}</span>
      </div>`;
  const resumenCostes = `<div class="galeria-cifras">
      ${cifra(I18N.t("app.renderHeaderGaleria.gastado_en_imagenes"), fmtUsd(gastadoImagen), I18N.t("app.renderHeaderGaleria.estimado", { v: pl(tomasImagen, "toma", "tomas") }), "cifra-real")}
      ${cifra(I18N.t("app.renderHeaderGaleria.pendiente_2"), fmtUsd(pendienteEstimado), I18N.t("app.renderHeaderGaleria.modelo_normal_0_039", { v: pl(planosPendientes, "plano", "planos") }))}
      ${tomasVideo ? cifra(I18N.t("app.renderHeaderGaleria.videos_animados"), String(tomasVideo), I18N.t("app.renderHeaderGaleria.coste_no_sumado_depende_del")) : ""}
    </div>`;
  const botonTodoPendiente = planosPendientes
    ? `<div class="galeria-acciones-globales">
        <select id="select-modelo-todo-pendiente" title="${I18N.t("app.renderHeaderGaleria.modelo_de_imagen_para_todos")}">${opcionesModeloImagenCineHtml(MODELO_SEEDREAM_ID)}</select>${hgExtrasHtml("imagen")}
        <button type="button" class="mini-btn btn-gasto" id="btn-generar-todo-pendiente" data-pendientes="${planosPendientes}">${botonCosteHtml(I18N.t("app.renderHeaderGaleria.generar_todo_lo_pendiente"), pendienteEstimado)}</button>
        <button type="button" class="mini-btn btn-ver-prompt" id="btn-ver-prompts-pendiente">${I18N.t("app.renderHeaderGaleria.ver_editar_prompts")}</button>
      </div>
      <div class="prompts-lote-panel hidden" id="prompts-pendiente-panel"></div>`
    : "";

  // Planos sin accion de animacion (proyectos anteriores a movimiento_video):
  // el LLM puede proponerlas. El coste se pide al pintar (ver bindHeaderListeners).
  const sinAccion = (datos.escenas || []).reduce((n, e) => n + (e.planos || []).filter((p) => !(p.movimiento_video || "").trim()).length, 0);
  const botonAcciones = sinAccion
    ? `<div class="galeria-acciones-globales">
        <button type="button" class="mini-btn btn-gasto" id="btn-proponer-acciones" data-planos="${sinAccion}">${botonCosteHtml(I18N.t("app.renderHeaderGaleria.proponer_acciones_de_animacion_plano", { sinAccion: sinAccion, v: sinAccion === 1 ? "" : "s" }), null)}</button>
        <span class="estado-linea" id="acciones-estado"></span>
      </div>
      <div class="prompts-lote-panel hidden" id="acciones-panel"></div>`
    : "";

  const orientacionProyecto = datos.orientacion || "16:9";
  const badgeOrientacion = `<span class="chip chip-orientacion">${orientacionProyecto === "9:16" ? I18N.t("app.renderHeaderGaleria.vertical_9_16") : I18N.t("app.renderHeaderGaleria.horizontal_16_9")}</span>`;
  const selectorOrientacionProyecto = `
    <span class="orientacion-proyecto-cambiar">
      <select id="orientacion-proyecto-select" title="${I18N.t("app.renderHeaderGaleria.cambiar_orientacion_del_proyecto_0")}">
        <option value="16:9" ${orientacionProyecto === "16:9" ? "selected" : ""}>${I18N.t("app.renderHeaderGaleria.horizontal_16_9")}</option>
        <option value="9:16" ${orientacionProyecto === "9:16" ? "selected" : ""}>${I18N.t("app.renderHeaderGaleria.vertical_9_16")}</option>
        <option value="1:1" ${orientacionProyecto === "1:1" ? "selected" : ""}>${I18N.t("app.orientacionSelectorHtml.cuadrado_1_1")}</option>
      </select>
      <span class="estado-linea" id="orientacion-proyecto-estado"></span>
    </span>`;

  return `<h3>${I18N.t("app.renderHeaderGaleria.galeria", { cineProyecto: escapeHtml(cineProyecto), badgeOrientacion: badgeOrientacion })}</h3>
    ${resumen}
    <p class="nota-orientacion-proyecto">${I18N.t("app.renderHeaderGaleria.las_tomas_ya_generadas_no", { selectorOrientacionProyecto: selectorOrientacionProyecto })}</p>
    ${resumenCostes}${botonTodoPendiente}${botonAcciones}`;
}

// Reata los listeners del bloque de cabecera -- hace falta llamarla cada vez
// que se reescribe #galeria-header.innerHTML (los nodos son nuevos).
// Coste contable de UNA toma segun su metadata -- mismo criterio que gasto.py
// (coste_real si existe; si no coste_estimado; Higgsfield no cuenta porque su
// estimado es solo un promedio). null = sin dato: no se suma, se informa.
function costeContableMeta(m) {
  if (!m) return null;
  if (typeof m.coste_real === "number") return m.coste_real;
  if (m.proveedor === "higgsfield") return null;
  return typeof m.coste_estimado === "number" ? m.coste_estimado : null;
}

// Chip "GASTADO $x · N tomas" de la cabecera de Cine: suma el coste registrado
// en los metadatos de TODAS las tomas (imagen y video) del proyecto; las que
// no traen cifra se cuentan aparte como "sin dato" en vez de sumarse.
function actualizarChipGastoCine(datos) {
  const chip = document.getElementById("cine-gasto-chip");
  if (!chip) return;
  let total = 0;
  let tomas = 0;
  let sinDato = 0;
  let conCoste = 0;
  (datos.escenas || []).forEach((e) => (e.planos || []).forEach((p) => {
    [...(p.tomas || []), ...(p.tomas_video || [])].forEach((t) => {
      tomas += 1;
      const c = costeContableMeta(t.metadata);
      if (c == null) sinDato += 1; else { total += c; conCoste += 1; }
    });
  }));
  // "N sin dato" solo se indica si hay al menos una toma con coste: si
  // ninguna lo trae, la cifra $0.00 no es un total sino ausencia de datos.
  const avisoSinDato = sinDato && conCoste;
  chip.classList.remove("hidden");
  chip.title = avisoSinDato
    ? I18N.t("app.actualizarChipGastoCine.toma_s_sin_dato_de", { sinDato: sinDato })
    : I18N.t("app.actualizarChipGastoCine.suma_del_coste_registrado_en");
  chip.innerHTML = `<span class="gasto-etq">${I18N.t("app.actualizarChipGastoCine.gastado")}</span><span class="gasto-valor">${fmtUsd(total)}</span>`
    + `<span class="gasto-nota">${I18N.t("app.actualizarChipGastoCine.toma", { tomas: tomas, v: tomas === 1 ? "" : "s", v2: avisoSinDato ? (" " + I18N.t("app.actualizarChipGastoCine.sin_dato", { sinDato: sinDato }) + "") : "" })}</span>`;
}

// ── "Proponer acciones de animacion" ───────────────────────────────────────
async function estimarAcciones() {
  const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/acciones/estimar`, { method: "POST" });
  const data = await r.json();
  if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : I18N.t("app.estimarAcciones.http", { status: r.status }));
  return data;
}

async function pintarCosteAcciones(boton) {
  try {
    const est = await estimarAcciones();
    boton.innerHTML = botonCosteHtml(I18N.t("app.pintarCosteAcciones.proponer_acciones_de_animacion_plano", { length: est.planos.length, v: est.planos.length === 1 ? "" : "s" }), est.coste);
    boton.title = I18N.t("app.pintarCosteAcciones.llm_via_coste", { modelo: est.modelo, via: est.via, procedencia: est.procedencia });
    boton.dataset.coste = est.coste;
  } catch (e) { /* sin estimacion: el boton la pide de nuevo al pulsarlo */ }
}

async function proponerAcciones() {
  const boton = document.getElementById("btn-proponer-acciones");
  const estado = document.getElementById("acciones-estado");
  const panel = document.getElementById("acciones-panel");
  if (!boton || boton.disabled) return;
  boton.disabled = true;  // antes del dialogo: por debajo del umbral no hay dialogo
  try {
    const est = await estimarAcciones();
    if (!est.planos.length) { estado.textContent = I18N.t("app.proponerAcciones.todos_los_planos_ya_tienen"); return; }
    const ok = await confirmarGasto(
      I18N.t("app.proponerAcciones.pedir_al_llm_una_accion", { length: est.planos.length })
      + I18N.t("app.proponerAcciones.llm_via_coste_estimado", { modelo: est.modelo, via: est.via, coste: fmtUsd(est.coste), procedencia: est.procedencia }), est.coste);
    if (!ok) return;
    estado.textContent = I18N.t("app.proponerAcciones.pidiendo_la_propuesta");
    const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/acciones/proponer`, { method: "POST" });
    const data = await r.json();
    if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : I18N.t("app.proponerAcciones.http", { status: r.status }));
    const job = await esperarJob(data.job_id, I18N.t("app.proponerAcciones.proponer_acciones", { cineProyecto: cineProyecto }));
    estado.textContent = "";
    mostrarTablaAcciones(panel, job.resultado.propuestas || []);
  } catch (err) {
    estado.textContent = I18N.t("app.proponerAcciones.error", { message: err.message });
  } finally {
    boton.disabled = false;
  }
}

// Tabla editable (plano, encuadre, accion propuesta). Solo "Guardar" escribe.
function mostrarTablaAcciones(panel, propuestas) {
  panel.classList.remove("hidden");
  panel.innerHTML = `
    <p class="ayuda-campo">${I18N.t("app.mostrarTablaAcciones.propuesta_del_llm_revisala_y")}</p>
    <table class="tabla-acciones">
      <thead><tr><th>${I18N.t("app.mostrarTablaAcciones.plano")}</th><th>${I18N.t("app.mostrarTablaAcciones.encuadre")}</th><th>${I18N.t("app.mostrarTablaAcciones.accion_propuesta_movimiento_video")}</th></tr></thead>
      <tbody>${propuestas.map((p) => `
        <tr data-clave="${escapeHtml(p.clave)}">
          <td title="${escapeHtml(p.prompt)}"><span class="prompt-item-clave">${escapeHtml(p.clave)}</span></td>
          <td>${escapeHtml(p.movimiento || "—")}</td>
          <td><textarea class="campo-accion" rows="2">${escapeHtml(p.accion || "")}</textarea></td>
        </tr>`).join("")}</tbody>
    </table>
    <div class="prompt-acciones">
      <button type="button" class="mini-btn btn-primary" id="btn-guardar-acciones">${I18N.t("app.mostrarTablaAcciones.guardar_en_el_json")}</button>
      <button type="button" class="mini-btn" id="btn-descartar-acciones">${I18N.t("app.mostrarTablaAcciones.descartar")}</button>
      <span class="estado-linea" id="acciones-tabla-estado"></span>
    </div>`;
  panel.querySelector("#btn-descartar-acciones").addEventListener("click", () => {
    panel.innerHTML = "";
    panel.classList.add("hidden");
  });
  const guardar = panel.querySelector("#btn-guardar-acciones");
  guardar.addEventListener("click", async () => {
    const acciones = {};
    panel.querySelectorAll("tbody tr").forEach((tr) => {
      const v = tr.querySelector(".campo-accion").value.trim();
      if (v) acciones[tr.dataset.clave] = v;
    });
    const estadoTabla = panel.querySelector("#acciones-tabla-estado");
    if (!Object.keys(acciones).length) { estadoTabla.textContent = I18N.t("app.mostrarTablaAcciones.no_hay_ninguna_accion_que"); return; }
    guardar.disabled = true;
    try {
      const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/acciones/guardar`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acciones }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : I18N.t("app.mostrarTablaAcciones.http", { status: r.status }));
      avisarOrigenGuardado(data);
      cargarGaleriaCine();
    } catch (err) {
      estadoTabla.textContent = I18N.t("app.mostrarTablaAcciones.error", { message: err.message });
      guardar.disabled = false;
    }
  });
}

function bindHeaderListeners(datos) {
  const botonAcciones = document.getElementById("btn-proponer-acciones");
  if (botonAcciones) {
    botonAcciones.addEventListener("click", proponerAcciones);
    pintarCosteAcciones(botonAcciones);
  }
  actualizarChipGastoCine(datos);
  actualizarEstiloChip();
  document.getElementById("orientacion-proyecto-select")?.addEventListener("change", (e) => {
    cambiarOrientacionProyecto(e.target.value);
  });
  document.getElementById("btn-generar-todo-pendiente")?.addEventListener("click", () => generarTodoPendiente(datos));
  document.getElementById("btn-ver-prompts-pendiente")?.addEventListener("click", () =>
    alternarPanelPromptsLote(document.getElementById("prompts-pendiente-panel"), {
      url: `/api/proyectos/${encodeURIComponent(cineProyecto)}/prompts`,
      body: () => ({ seleccion: clavesPendientes(datos),
                     modelo: document.getElementById("select-modelo-todo-pendiente")?.value || MODELO_SEEDREAM_ID }),
      aplicar: (clave, campo, valor) => aplicarEnEdicionPlano(cardDeClave(clave), campo, valor),
    }));
  document.getElementById("select-modelo-todo-pendiente")?.addEventListener("change", (e) => {
    const boton = document.getElementById("btn-generar-todo-pendiente");
    if (!boton) return;
    const coste = costePlanosImagen(e.target.value, planosGaleria(clavesPendientes(datosGaleriaCine || {})));
    boton.innerHTML = botonCosteHtml(I18N.t("app.bindHeaderListeners.generar_todo_lo_pendiente"), coste);
  });
}

// Contexto compartido (lentes/props/personajes/ubicaciones) que necesita
// cualquier render de card/seccion -- los 4 getters ya cachean en memoria
// (ver obtenerLentes/obtenerProps/obtenerPersonajes/obtenerUbicaciones), asi
// que llamarlo seguido no dispara requests de mas.
async function obtenerContextoGaleria() {
  const [lentes, propsDisponibles, personajesDisponibles, ubicacionesDisponibles] = await Promise.all([
    obtenerLentes(), obtenerProps(), obtenerPersonajes(), obtenerUbicaciones(),
  ]);
  return { lentes, propsDisponibles, personajesDisponibles, ubicacionesDisponibles };
}

function crearElementoDesdeHtml(html) {
  const tmpl = document.createElement("template");
  tmpl.innerHTML = html.trim();
  return tmpl.content.firstElementChild;
}

// Inicializa el selector de resolucion de cada panel "Animar" que caiga
// dentro de `root` (una card sola, o una seccion entera) segun su modelo
// por defecto -- mismo paso que antes hacia cargarGaleriaCine() una vez
// para toda la galeria, ahora se repite por cada nodo insertado/reemplazado.
function inicializarAnimarPanels(root) {
  root.querySelectorAll(".animar-panel").forEach((panel) => {
    const modelo = panel.querySelector(".campo-animar-modelo").value;
    actualizarSelectResolucion(panel.querySelector(".campo-animar-resolucion"), modelo);
    ajustarDuracionPanel(panel, modelo);
  });
}

function reemplazarEscenaSeccionNode(escenaId, escenaData, ctx) {
  const seccion = document.querySelector(`.escena-seccion[data-escena="${CSS.escape(escenaId)}"]`);
  if (!seccion) return false;
  const nueva = crearElementoDesdeHtml(
    escenaSeccionHtml(escenaData, ctx.lentes, ctx.propsDisponibles, ctx.personajesDisponibles, ctx.ubicacionesDisponibles, orientacionProyectoActual)
  );
  seccion.replaceWith(nueva);
  inicializarAnimarPanels(nueva);
  return true;
}

// Reemplaza la card de un plano si ya existe en el DOM; si no existe todavia
// (plano recien creado por "+ Añadir plano"), la agrega al final del grid de
// su escena. Devuelve false si ni la card ni la escena existen (llamador
// debe caer a un reload completo en ese caso).
function reemplazarOInsertarPlanoCard(escenaId, planoData, ctx) {
  const nueva = crearElementoDesdeHtml(
    planoCardHtml(escenaId, planoData, ctx.lentes, ctx.propsDisponibles, ctx.personajesDisponibles, ctx.ubicacionesDisponibles, orientacionProyectoActual)
  );
  const cardExistente = document.querySelector(
    `.plano-card[data-escena="${CSS.escape(escenaId)}"][data-plano="${CSS.escape(planoData.id)}"]`
  );
  if (cardExistente) {
    cardExistente.replaceWith(nueva);
    inicializarAnimarPanels(nueva);
    return true;
  }
  const seccion = document.querySelector(`.escena-seccion[data-escena="${CSS.escape(escenaId)}"]`);
  const grid = seccion && seccion.querySelector(".grid");
  if (!grid) return false;
  grid.appendChild(nueva);
  inicializarAnimarPanels(nueva);
  return true;
}

function quitarPlanoCard(escenaId, planoId) {
  document.querySelector(`.plano-card[data-escena="${CSS.escape(escenaId)}"][data-plano="${CSS.escape(planoId)}"]`)?.remove();
  PLANOS_CINE.delete(claveMapaPlano(escenaId, planoId));
}

// Punto central del refresco QUIRURGICO: pinta la cabecera con `datos`
// (numeros/costes/orientacion siempre al dia) y, si se pide, reemplaza SOLO
// las escenas/planos listados en `objetivo` -- el resto del DOM de la
// galeria (incluidos paneles de edicion/animar abiertos en CUALQUIER otro
// plano o escena) no se toca en absoluto. `datos` puede venir de un fetch
// fresco a /api/proyectos/{p}/escenas, o directamente de job.resultado
// cuando el job es de tipo "regenerar"/"animar"/"storyboard" (misma forma:
// {orientacion, total_planos, ok, fallidos, pendientes, escenas}), evitando
// un fetch extra en ese caso.
async function aplicarDatosGaleria(datos, objetivo = {}) {
  if (!datos) return;
  orientacionProyectoActual = datos.orientacion || orientacionProyectoActual;

  const header = document.getElementById("galeria-header");
  if (header) {
    header.innerHTML = renderHeaderGaleria(datos);
    bindHeaderListeners(datos);
  }

  const escenasObjetivo = objetivo.escenas || [];
  const planosObjetivo = objetivo.planos || [];
  if (!escenasObjetivo.length && !planosObjetivo.length) return;

  const ctx = await obtenerContextoGaleria();

  escenasObjetivo.forEach((escenaId) => {
    const escenaData = (datos.escenas || []).find((e) => e.id === escenaId);
    if (escenaData) reemplazarEscenaSeccionNode(escenaId, escenaData, ctx);
  });

  planosObjetivo.forEach(({ escenaId, planoId }) => {
    const escenaData = (datos.escenas || []).find((e) => e.id === escenaId);
    const planoData = escenaData && (escenaData.planos || []).find((p) => p.id === planoId);
    if (planoData) reemplazarOInsertarPlanoCard(escenaId, planoData, ctx);
  });

  // Las cards reemplazadas arriba nacen SIN la clase "hidden" del filtro por
  // modelo (Fase 4, Brief AD, limitacion 1): re-disparar el "change" del
  // select reaplica conectarFiltroModelo sobre el DOM ya actualizado. No-op
  // si no hay filtro en pantalla (proyecto con un solo modelo) o el usuario
  // tiene "Todos" seleccionado.
  document.getElementById("cine-filtro-modelo")?.dispatchEvent(new Event("change"));
}

// Como aplicarDatosGaleria, pero busca `datos` fresco por su cuenta (para
// llamadores que solo tienen escenaId/planoId a mano, sin un job.resultado
// con la forma completa -- p.ej. despues de un job tipo "plano").
async function refrescarGaleriaSelectivo(objetivo = {}) {
  if (!cineProyecto || !document.getElementById("escenas-cont")) {
    return cargarGaleriaCine();
  }
  let datos;
  try {
    datos = await fetchJson(`/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas`);
  } catch (err) {
    return; // proyecto desaparecio o error de red -- no arriesgar romper lo que esta abierto
  }
  await aplicarDatosGaleria(datos, objetivo);
}

// Solo repinta la cabecera (numeros/costes/orientacion) con datos frescos,
// sin tocar ninguna escena/plano -- para acciones que ya parchearon su
// propia card/seccion con la respuesta que trajeron y solo les falta
// refrescar los totales del proyecto.
async function actualizarSoloHeader() {
  if (!cineProyecto) return;
  try {
    const datos = await fetchJson(`/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas`);
    await aplicarDatosGaleria(datos, {});
  } catch (err) { /* silencioso: no es critico, el numero se corrige en el proximo refresco */ }
}

// Numero de la carga de galeria en curso: si empieza otra (cambio de proyecto,
// recarga tras un job) mientras esta espera al servidor, esta se retira en vez
// de pintar encima (antes: TypeError al no encontrar #escenas-cont).
let cargaGaleriaActual = 0;

async function cargarGaleriaCine() {
  // El proyecto activo puede cambiar por muchos caminos (selector, proyecto
  // nuevo, Guion -> Storyboard...): todos acaban aqui, asi que la URL se
  // pone al dia aqui (sin entrada nueva en el historial).
  fijarRutaDe("cine", ["cine", cineModo, cineProyecto], { reemplazar: true });
  const estaCarga = ++cargaGaleriaActual;
  const cont = document.getElementById("cine-galeria");
  if (!cont) return;
  CinePasos.alPintarGaleria();      // 1.33.7: paso y modelos recordados del proyecto, estado de cada paso y botón principal
  if (cineModo === "montaje") {
    // El montaje ocupa el panel: sin galeria; si cambio el proyecto, se vuelve a montar.
    cont.innerHTML = "";
    const panelMontaje = document.getElementById("cine-panel");
    if (panelMontaje && panelMontaje.dataset.montajeProyecto !== String(cineProyecto || "")) renderPanelCine();
    return;
  }
  // Desfasada: hay una carga mas nueva, o el usuario ya se fue de Cine.
  const desfasada = () => estaCarga !== cargaGaleriaActual || !cont.isConnected;
  const estadoPaneles = capturarEstadoPaneles();
  if (!cineProyecto) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaCine.elige_o_genera_un_proyecto")}</p>`;
    return;
  }
  cont.innerHTML = `<p class="cargando">${I18N.t("app.cargarGaleriaCine.cargando_galeria")}</p>`;
  // Carga completa: el registro de planos pintados se rehace desde cero. Sin
  // esto, al cambiar de proyecto quedaban los planos del anterior (la clave es
  // escena/plano, sin proyecto) y "Animar todo" los contaba y cobraba.
  PLANOS_CINE.clear();

  // Instalacion nueva: el cajon de planos sueltos aun no existe. Sin pedirlo
  // (antes: un 404 en cada carga hasta generar el primer plano unico).
  if (cineProyecto === PROYECTO_SUELTOS && proyectosCacheCargado && !proyectosCache.some((p) => p.proyecto === PROYECTO_SUELTOS)) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaCine.todavia_no_hay_planos_sueltos")}</p>`;
    return;
  }

  let datos;
  try {
    datos = await fetchJson(`/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas`);
  } catch (err) {
    if (desfasada()) return;
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaCine.todavia_no_existe_el_proyecto", { cineProyecto: escapeHtml(cineProyecto) })}</p>`;
    return;
  }
  // Look de la primera escena (si hay alguna), para precargar el panel Pro
  // de "+ Añadir escena" -- null en un proyecto recien creado sin escenas.
  lookProyectoActual = datos.escenas?.[0]?.look || null;

  // "Planos sueltos": archivos fuera de la jerarquia escena/plano (ver
  // _listar_sueltos_proyecto en app.py) -- se cargan siempre, incluso si el
  // proyecto todavia no tiene escenas, porque hoy la unica forma real de
  // que existan (animar un "Plano unico") no depende de que haya escenas.
  // Silencioso ante error de red: no es critico, y no debe tumbar el resto
  // de la galeria si falla.
  const sueltos = await fetchJson(`/api/proyectos/${encodeURIComponent(cineProyecto)}/sueltos`).catch(() => ({ imagenes: [], videos: [] }));
  if (desfasada()) return;
  const sueltosHtml = seccionSueltosHtml(sueltos);

  if (!datos.escenas.length) {
    const ubicacionesDisponibles = await obtenerUbicaciones();
    if (desfasada()) return;
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaCine.este_proyecto_todavia_no_tiene")}</p>`
      + botonAnadirEscenaHtml() + anadirEscenaPanelHtml(ubicacionesDisponibles)
      + `<div id="sueltos-cont">${sueltosHtml}</div>`;
    bindAnadirEscenaPanel();
    bindSueltosSeccion(document.getElementById("sueltos-cont"));
    return;
  }
  orientacionProyectoActual = datos.orientacion || "16:9";
  datosGaleriaCine = datos;

  const ctx = await obtenerContextoGaleria();
  if (desfasada()) return;
  const secciones = datos.escenas.map((e) =>
    escenaSeccionHtml(e, ctx.lentes, ctx.propsDisponibles, ctx.personajesDisponibles, ctx.ubicacionesDisponibles, orientacionProyectoActual)
  ).join("");
  // Filtro por modelo (Fase 4, Brief AD, parte A): un modelo por plano, el
  // de su toma de IMAGEN actualmente seleccionada (mismo criterio que
  // data-modelo-filtro en planoCardHtml).
  const planosParaFiltro = datos.escenas.flatMap((e) => e.planos).map((p) => ({
    modelo: (p.tomas || []).find((t) => t.numero === p.toma_seleccionada)?.metadata?.modelo || MODELO_DESCONOCIDO,
  }));
  cont.innerHTML = `<div id="galeria-header">${renderHeaderGaleria(datos)}</div>`
    + botonAnadirEscenaHtml() + anadirEscenaPanelHtml(ctx.ubicacionesDisponibles)
    + filtroModeloHtml("cine-filtro-modelo", planosParaFiltro)
    + `<div id="escenas-cont">${secciones}</div>`
    + `<div id="sueltos-cont">${sueltosHtml}</div>`;
  bindHeaderListeners(datos);
  bindAnadirEscenaPanel();
  conectarFiltroModelo("cine-filtro-modelo", cont, ".plano-card");

  const escenasCont = document.getElementById("escenas-cont");
  escenasCont.addEventListener("click", manejarClickGaleria);
  escenasCont.addEventListener("input", manejarInputCostoEstimado);
  escenasCont.addEventListener("change", manejarInputCostoEstimado);
  inicializarAnimarPanels(escenasCont);
  bindSueltosSeccion(document.getElementById("sueltos-cont"));

  restaurarEstadoPaneles(estadoPaneles);
  Lipsync.alPintarGaleria(cineProyecto);
  Dialogos.alPintarGaleria(cineProyecto);
}

// Boton global "Generar todo lo pendiente ($X.XX)": a diferencia de "Generar
// escena" (que selecciona la escena entera y por tanto tambien regenera lo
// ya hecho), esta junta solo las claves "escena_id/plano_id" de los planos
// SIN ninguna toma todavia, para no volver a pagar lo que ya esta generado.
// ──────────────────────────────────────────────
// "Ver/editar prompt que se enviará" (Fase 1 de Cine). El servidor compone el
// prompt EXACTO con las mismas funciones que usa al generar (sin gastar ni
// subir nada). Si el usuario lo edita, ese texto se envia SOLO para esa toma
// (prompt_editado); "Aplicar este cambio al plano" lo lleva al formulario de
// edicion del plano (o al JSON del panel), que solo se escribe al Guardar.
// ──────────────────────────────────────────────
function botonVerPromptHtml(accion, texto = I18N.t("app.botonVerPromptHtml.ver_editar_prompt")) {
  return `<button type="button" class="mini-btn btn-ver-prompt" data-accion="${accion}">${texto}</button>`;
}

function panelPromptHtml(clave) {
  return `<div class="prompt-panel hidden" data-prompt-panel="${clave}"></div>`;
}

function referenciasPromptHtml(refs) {
  if (!refs?.length) return `<p class="ayuda-campo">${I18N.t("app.referenciasPromptHtml.sin_imagenes_de_referencia_se")}</p>`;
  const etiquetas = { personaje: "personaje", ubicacion: I18N.t("app.etiquetas.ubicacion"), prop: "prop", estilo: "estilo", toma: "toma", toma_video: I18N.t("app.etiquetas.video") };
  return `<div class="prompt-refs">${refs.map((r) => `
    <figure class="prompt-ref" title="${escapeHtml(`${etiquetas[r.tipo] || r.tipo}: ${r.nombre}${r.motivo ? ` (${r.motivo})` : ""}`)}">
      ${r.url && /\.(mp4|mov|webm)$/i.test(r.url) ? `<video src="${r.url}#t=0.1" preload="metadata" muted></video>` : r.url ? `<img src="${r.url}" alt="">` : ""}
      <figcaption>${escapeHtml(etiquetas[r.tipo] || r.tipo)} · ${escapeHtml(r.nombre)}${r.etiqueta ? ` · ${escapeHtml(r.etiqueta.replace("_", " "))}` : ""}</figcaption>
    </figure>`).join("")}</div>`;
}

function bloquePromptHtml(d, { conAplicar = true } = {}) {
  return `
    <label class="etiqueta-campo">${I18N.t("app.bloquePromptHtml.prompt_que_se_enviara")} <span class="chip chip-editado hidden">editado</span></label>
    <textarea class="prompt-final-texto" rows="6">${escapeHtml(d.prompt)}</textarea>
    <label class="etiqueta-campo">${I18N.t("app.bloquePromptHtml.referencias_adjuntas_en_este_orden")}</label>
    ${referenciasPromptHtml(d.referencias)}
    ${(d.texto_personaje || []).length ? `<p class="nota-campo texto-personaje-prompt"><strong>${I18N.t("app.bloquePromptHtml.texto_personaje")}</strong> ${d.texto_personaje.map((x) => `${escapeHtml(x.nombre)}: «${escapeHtml(x.texto)}»`).join(" · ")}</p>` : ""}
    ${d.aviso ? `<p class="nota-campo">${escapeHtml(d.aviso)}</p>` : ""}
    <div class="prompt-acciones">
      <button type="button" class="mini-btn prompt-restaurar">${I18N.t("app.bloquePromptHtml.restaurar_el_original")}</button>
      ${conAplicar && d.campo_plano ? `<button type="button" class="mini-btn prompt-aplicar">${I18N.t("app.bloquePromptHtml.aplicar_este_cambio_al_plano")}</button>` : ""}
      <span class="estado-linea prompt-estado"></span>
    </div>
    <p class="ayuda-campo">${I18N.t("app.bloquePromptHtml.si_cambias_el_texto_se")}</p>`;
}

// Activa un bloque de prompt ya pintado dentro de `cont` (un plano o un item de lote).
function activarBloquePrompt(cont, d, { recargar, aplicar }) {
  cont._prompt = { original: d.prompt, datos: d };
  const ta = cont.querySelector(".prompt-final-texto");
  const chip = cont.querySelector(".chip-editado");
  const estado = cont.querySelector(".prompt-estado");
  const marcar = () => {
    const editado = !promptsIguales(ta.value, d.prompt);
    chip.classList.toggle("hidden", !editado);
  };
  ta.addEventListener("input", marcar);
  cont.querySelector(".prompt-restaurar").addEventListener("click", recargar);
  cont.querySelector(".prompt-aplicar")?.addEventListener("click", () => {
    const valor = valorParaElPlano(d, ta.value);
    if (valor == null) {
      estado.textContent = I18N.t("app.activarBloquePrompt.el_cambio_toca_rasgos_look");
      return;
    }
    estado.textContent = aplicar(d.campo_plano, valor);
  });
}

// Lo que va al campo del plano: para la imagen, la parte de la ACCION (lo que
// queda entre el prefijo y el sufijo que compuso el servidor); para el video,
// el texto entero. null si el cambio no es solo de la accion.
function valorParaElPlano(d, texto) {
  if (d.campo_plano !== "prompt") return texto.trim();
  if (d.prefijo == null || d.sufijo == null) return null;
  const t = normalizarSaltos(texto), prefijo = normalizarSaltos(d.prefijo), sufijo = normalizarSaltos(d.sufijo);
  if (!t.startsWith(prefijo) || !t.endsWith(sufijo) || t.length < prefijo.length + sufijo.length) return null;
  const accion = t.slice(prefijo.length, t.length - sufijo.length).trim();
  return accion || null;
}

// Un <textarea> convierte \r\n en \n: sin esto, un prompt con descripciones
// guardadas con \r\n parecia "editado" sin tocarlo (y se enviaba como tal).
function normalizarSaltos(texto) {
  return String(texto ?? "").replace(/\r\n?/g, "\n");
}

function promptsIguales(a, b) {
  return normalizarSaltos(a).trim() === normalizarSaltos(b).trim();
}

async function pedirPrompt(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : I18N.t("app.pedirPrompt.http", { status: r.status }));
  return data;
}

// Panel de UN prompt. cfg: { url, body: () => objeto, aplicar(campo, valor) -> mensaje }
async function alternarPanelPrompt(panel, cfg) {
  if (!panel) return;
  if (!panel.classList.contains("hidden")) { panel.classList.add("hidden"); return; }
  panel.classList.remove("hidden");
  await cargarPanelPrompt(panel, cfg);
}

async function cargarPanelPrompt(panel, cfg) {
  panel.innerHTML = `<p class="cargando">${I18N.t("app.cargarPanelPrompt.calculando_el_prompt")}</p>`;
  panel._prompt = null;
  try {
    const d = await pedirPrompt(cfg.url, cfg.body());
    panel.innerHTML = bloquePromptHtml(d, { conAplicar: !!cfg.aplicar });
    activarBloquePrompt(panel, d, { recargar: () => cargarPanelPrompt(panel, cfg), aplicar: cfg.aplicar || (() => "") });
  } catch (err) {
    panel.innerHTML = `<p class="estado-linea">${I18N.t("app.cargarPanelPrompt.no_se_pudo_calcular_el", { message: escapeHtml(err.message) })}</p>`;
  }
}

function vaciarPanelPrompt(panel) {
  if (!panel) return;
  panel._prompt = null;
  panel.innerHTML = "";
  panel.classList.add("hidden");
}

// Texto editado de un panel (aunque este plegado), o null si no se edito.
function promptEditadoDe(panel) {
  const p = panel?._prompt;
  if (!p) return null;
  const v = panel.querySelector(".prompt-final-texto")?.value.trim();
  return v && !promptsIguales(v, p.original) ? v : null;
}

// Panel de VARIOS prompts (lotes). cfg: { url, body: () => objeto, aplicar(clave, campo, valor) -> mensaje }
async function alternarPanelPromptsLote(panel, cfg) {
  if (!panel) return;
  if (!panel.classList.contains("hidden")) { panel.classList.add("hidden"); return; }
  panel.classList.remove("hidden");
  await cargarPanelPromptsLote(panel, cfg);
}

async function cargarPanelPromptsLote(panel, cfg) {
  panel.innerHTML = `<p class="cargando">${I18N.t("app.cargarPanelPromptsLote.calculando_los_prompts")}</p>`;
  try {
    const { planos } = await pedirPrompt(cfg.url, cfg.body());
    panel.innerHTML = `<p class="ayuda-campo">${I18N.t("app.cargarPanelPromptsLote.un_prompt_por_plano_los")}</p>`
      + planos.map((p) => `
        <div class="prompt-item" data-clave="${escapeHtml(p.clave)}">
          <div class="prompt-item-clave">${escapeHtml(p.clave)}</div>
          ${p.error ? `<p class="estado-linea">${I18N.t("app.cargarPanelPromptsLote.no_se_puede_componer", { error: escapeHtml(p.error) })}</p>` : bloquePromptHtml(p, { conAplicar: !!cfg.aplicar })}
        </div>`).join("");
    panel.querySelectorAll(".prompt-item").forEach((item) => {
      const p = planos.find((x) => x.clave === item.dataset.clave);
      if (!p || p.error) return;
      activarBloquePrompt(item, p, {
        recargar: () => cargarPanelPromptsLote(panel, cfg),
        aplicar: (campo, valor) => (cfg.aplicar ? cfg.aplicar(p.clave, campo, valor) : ""),
      });
    });
  } catch (err) {
    panel.innerHTML = `<p class="estado-linea">${I18N.t("app.cargarPanelPromptsLote.no_se_pudieron_calcular_los", { message: escapeHtml(err.message) })}</p>`;
  }
}

// {clave: texto} de los items editados; si se da `claves`, solo esas (o todas
// las de una escena si la clave es solo el id de escena).
function promptsEditadosDe(panel, claves = null) {
  const resultado = {};
  panel?.querySelectorAll(".prompt-item").forEach((item) => {
    const clave = item.dataset.clave;
    if (claves && !claves.some((c) => c === clave || (!c.includes("/") && clave.startsWith(`${c}/`)))) return;
    const editado = promptEditadoDe(item);
    if (editado) resultado[clave] = editado;
  });
  return Object.keys(resultado).length ? resultado : null;
}

function urlPromptPlano(escenaId, planoId) {
  return `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/prompt`;
}

function cardDeClave(clave) {
  const [escenaId, planoId] = clave.split("/");
  return document.querySelector(`.plano-card[data-escena="${CSS.escape(escenaId)}"][data-plano="${CSS.escape(planoId)}"]`);
}

// "Aplicar al plano" desde una card: rellena su formulario de edicion (sin
// guardar). Devuelve el mensaje para el usuario.
function aplicarEnEdicionPlano(card, campo, valor) {
  if (!card) return I18N.t("app.aplicarEnEdicionPlano.no_se_encontro_el_plano");
  const clase = campo === "movimiento_video" ? ".campo-edit-movimiento-video" : ".campo-edit-prompt";
  const ta = card.querySelector(clase);
  if (!ta) return I18N.t("app.aplicarEnEdicionPlano.este_plano_no_tiene_formulario");
  ta.value = valor;
  card.querySelector(".edit-panel")?.classList.remove("hidden");
  return I18N.t("app.aplicarEnEdicionPlano.aplicado_al_formulario_de_edicion");
}

// Aviso breve tras una accion del panel que escribio el JSON de origen
// (decision E10: siempre con .bak antes; el servidor dice que archivo).
function avisarOrigenGuardado(data) {
  if (data?.origen_guardado) avisoBreve(I18N.t("app.avisarOrigenGuardado.guardado_en", { origen_guardado: data.origen_guardado }));
}

// POST de un lote de imagen (Generar escena / todo pendiente / storyboard).
// Si algun plano usa props que no existen, el servidor responde 409 con la
// lista: se pregunta al usuario y, si acepta, se repite generando sin ellos
// (su JSON no se modifica). Devuelve la respuesta (con job_id), o null si
// el usuario prefiere no generar.
async function postGeneracionLote(url, body) {
  const enviar = async (extra) => {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, ...extra }),
    });
    return { r, data: await r.json() };
  };
  let { r, data } = await enviar({});
  const faltantes = r.status === 409 ? data.detail?.props_faltantes : null;
  if (faltantes?.length) {
    const ok = await confirmarAccion(
      I18N.t("app.postGeneracionLote.estos_props_no_existen_en", { v: faltantes.map((n) => `  · ${n}`).join("\n") })
      + I18N.t("app.postGeneracionLote.puedes_crearlos_antes_o_generar"));
    if (!ok) return null;
    ({ r, data } = await enviar({ generar_sin_props_faltantes: true }));
  }
  if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : (data.detail?.mensaje || I18N.t("app.postGeneracionLote.http", { status: r.status })));
  return data;
}

function clavesPendientes(datos) {
  const pendientes = [];
  datos.escenas.forEach((e) => (e.planos || []).forEach((p) => {
    if (!(p.tomas && p.tomas.length)) pendientes.push(`${e.id}/${p.id}`);
  }));
  return pendientes;
}

// 1.33.4: resumen del lote («Generar todo»): X generados, Y fallidos (con su motivo), Z sin intentar por parada de cuenta, y «Reintentar fallidos».
function resumenDeLote(claves, datos) {
  const generados = [], fallidos = [], sinIntentar = [];
  claves.forEach((clave) => {
    const [escenaId, planoId] = clave.split("/");
    const p = ((datos.escenas || []).find((e) => e.id === escenaId)?.planos || []).find((x) => x.id === planoId);
    if (!p) return;
    if (p.estado === "error") {
      const motivo = String(p.error || I18N.t("app.planoCardHtml.el_proveedor_devolvio_un_error"));
      (motivo.startsWith("No se intentó") ? sinIntentar : fallidos).push({ clave, motivo });
    } else if (!(p.tomas || []).length) sinIntentar.push({ clave, motivo: "" });
    else generados.push(clave);
  });
  return { generados, fallidos, sinIntentar };
}

function mostrarResumenLote(claves, datos, errorJob) {
  const cont = document.getElementById("cine-galeria");
  if (!cont) return;
  document.getElementById("resumen-lote")?.remove();
  const r = resumenDeLote(claves, datos);
  const aReintentar = [...r.fallidos, ...r.sinIntentar].map((x) => x.clave);
  const motivos = r.fallidos.map((f) => `<li><strong>${escapeHtml(f.clave)}</strong>: ${escapeHtml(f.motivo.split("\n\nError original:")[0])}</li>`).join("");
  const caja = document.createElement("div");
  caja.id = "resumen-lote";
  caja.className = `aviso-box ${aReintentar.length ? "aviso-error" : "aviso-ok"}`;
  caja.innerHTML = `
    <strong>${I18N.t("app.generarTodoPendiente.resumen_titulo")}</strong>
    <p>${I18N.t("app.generarTodoPendiente.resumen_linea", { ok: r.generados.length, fallidos: r.fallidos.length, sin: r.sinIntentar.length })}</p>
    ${errorJob ? `<p class="json-error">${escapeHtml(errorJob.split("\n\nError original:")[0])}</p>` : ""}
    ${motivos ? `<ul>${motivos}</ul>` : ""}
    ${aReintentar.length ? `<button type="button" class="mini-btn btn-gasto" id="btn-reintentar-fallidos">${I18N.t("app.generarTodoPendiente.reintentar")} (${aReintentar.length})</button>` : ""}
    <button type="button" class="mini-btn" id="btn-cerrar-resumen-lote">${I18N.t("app.generarTodoPendiente.cerrar_resumen")}</button>`;
  cont.prepend(caja);
  caja.querySelector("#btn-cerrar-resumen-lote").addEventListener("click", () => caja.remove());
  caja.querySelector("#btn-reintentar-fallidos")?.addEventListener("click", () => { caja.remove(); generarTodoPendiente(datos, aReintentar); });
}

// Nota para el cuadro de confirmación de un lote cuando NO se puede consultar el saldo (hace falta la key de administrador de fal; Higgsfield no lo publica).
async function notaSaldoDesconocido(proveedor) {
  try {
    const s = await fetchJson(`/api/saldos/${encodeURIComponent(proveedor)}`);
    if (typeof s.saldo === "number") return "";
    return I18N.t("app.generarTodoPendiente.saldo_desconocido", { nombre: s.nombre, recarga: s.recarga });
  } catch (e) { return ""; }
}

async function generarTodoPendiente(datos, clavesForzadas = null) {
  const pendientes = clavesForzadas || clavesPendientes(datos);
  if (!pendientes.length) return;
  const promptsEditados = promptsEditadosDe(document.getElementById("prompts-pendiente-panel"), pendientes);
  const nEditados = Object.keys(promptsEditados || {}).length;

  const modelo = document.getElementById("select-modelo-todo-pendiente")?.value || MODELO_SEEDREAM_ID;
  const coste = costePlanosImagen(modelo, planosGaleria(pendientes));
  // Desglose por escena con el MISMO cálculo que el total (GPT Image cobra
  // distinto cada plano). 1.6.1: aquí se usaba una variable `precio` que dejó
  // de existir en la 1.0.8 -> ReferenceError y el botón no hacía nada.
  const porEscena = new Map();
  pendientes.forEach((clave) => {
    const escId = clave.split("/")[0];
    porEscena.set(escId, [...(porEscena.get(escId) || []), clave]);
  });
  const desglose = [...porEscena.entries()].map(([id, claves]) => {
    const costeEscena = costePlanosImagen(modelo, planosGaleria(claves));
    return `  ${I18N.t("app.generarTodoPendiente.linea_escena", { id: id, n: claves.length })}${costeEscena == null ? "" : ` — ${fmtUsd(costeEscena)}`}`;
  }).join("\n");
  const precio = esGptImage(modelo) ? null : precioModeloImagen(modelo);
  const textoPrecio = esGptImage(modelo) ? I18N.t("app.generarTodoPendiente.precio_segun_plano")
    : precio == null ? I18N.t("app.generarTodoPendiente.coste_desconocido") : `${fmtUsd(precio)}/img`;
  const notaSaldo = await notaSaldoDesconocido(proveedorDeModelo(modelo));
  const confirmado = await confirmarGasto(
    I18N.t("app.generarTodoPendiente.generar_los_planos_pendientes_de", { length: pendientes.length, cineProyecto: cineProyecto, v: nEditados ? (" " + I18N.t("app.generarTodoPendiente.con_el_prompt_editado", { nEditados: nEditados }) + "") : "", modelo: etiquetaModeloImagen(modelo), v2: textoPrecio, desglose: desglose, coste: textoCosteGasto(coste) }) + (notaSaldo ? `\n\n${notaSaldo}` : ""),
    coste, proveedorDeModelo(modelo), { lote: pendientes.length },
  );
  if (!confirmado) return;

  const boton = document.getElementById("btn-generar-todo-pendiente");
  const textoBoton = boton?.innerHTML;
  if (boton) { boton.disabled = true; boton.textContent = I18N.t("app.generarTodoPendiente.generando"); }
  try {
    const data = await postGeneracionLote(`/api/proyectos/${encodeURIComponent(cineProyecto)}/regenerar`,
      { seleccion: pendientes, modelo, prompts_editados: promptsEditados, confirmado: true,
        parametros_hg: hgExtrasDe(document.getElementById("select-modelo-todo-pendiente")) });
    if (!data) {
      if (boton) { boton.disabled = false; boton.innerHTML = textoBoton; }
      return;
    }
    const job = await esperarJob(data.job_id, I18N.t("app.generarTodoPendiente.generar_todo_lo_pendiente", { cineProyecto: cineProyecto }));
    // job.resultado (tipo "regenerar") ya trae escenas+totales frescos --
    // parcheo SOLO los planos pedidos, ningun otro plano/escena se toca.
    const planosObjetivo = pendientes.map((clave) => {
      const [escenaId, planoId] = clave.split("/");
      return { escenaId, planoId };
    });
    await aplicarDatosGaleria(job.resultado, { planos: planosObjetivo });
    mostrarResumenLote(pendientes, job.resultado, null);
    await Dialogos.despuesDeImagenes(cineProyecto);  // orden: imágenes → voces → animación con audio
  } catch (err) {
    avisar(I18N.t("app.generarTodoPendiente.error_al_generar_lo_pendiente", { message: err.message }));
    // 1.33.4: un lote que se para (sin saldo, key rechazada) NO deja la pantalla a medias: se recarga lo que sí salió y se explica el resto.
    try {
      const frescos = await fetchJson(`/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas`);
      await aplicarDatosGaleria(frescos, { planos: pendientes.map((clave) => { const [escenaId, planoId] = clave.split("/"); return { escenaId, planoId }; }) });
      mostrarResumenLote(pendientes, frescos, String(err.message || ""));
    } catch (e2) { await actualizarSoloHeader(); }
  }
}

function manejarInputCostoEstimado(e) {
  // Selector de modelo de imagen de "Generar escena" -- recalcula el coste
  // del boton en vivo (planos pendientes de la escena x precio del modelo
  // elegido), antes de gastar nada.
  if (e.target.matches(".select-modelo-escena")) {
    const seccion = e.target.closest(".escena-seccion");
    const boton = seccion.querySelector(".btn-generar-escena");
    const escenaIdSel = seccion.dataset.escena;
    const idsPend = (boton.dataset.pendientesIds || "").split(",").filter(Boolean);
    const precio = precioModeloImagen(e.target.value);
    const planosPend = planosGaleria(idsPend.map((id) => `${escenaIdSel}/${id}`));
    boton.innerHTML = botonCosteHtml(I18N.t("app.manejarInputCostoEstimado.generar_escena"), planosPend.length === idsPend.length
      ? costePlanosImagen(e.target.value, planosPend)
      : porUnidad(Number(boton.dataset.pendientes || 0), precio));
    const completa = seccion.querySelector(".btn-regenerar-escena");
    if (completa) completa.innerHTML = botonCosteHtml(I18N.t("app.manejarInputCostoEstimado.regenerar_escena_completa"), porUnidad(Number(completa.dataset.total || 0), precio));
    return;
  }
  // Parametros propios de Higgsfield en Animar / Cobertura: recalcular su coste.
  const extrasVideo = e.target.closest(".animar-panel .hg-extras, .cobertura-panel .hg-extras");
  if (extrasVideo) {
    const panelV = extrasVideo.closest(".animar-panel, .cobertura-panel");
    actualizarCostoHiggsfieldAnimar(panelV, hgSelectDeExtras(extrasVideo).value,
      panelV.querySelector(".campo-animar-duracion")?.value ?? null, panelV.querySelector(".campo-animar-resolucion")?.value ?? null);
    return;
  }
  // Selector de modelo de imagen de "Regenerar (toma nueva)" -- idem, por plano.
  if (e.target.matches(".select-modelo-plano")) {
    const card = e.target.closest(".plano-card");
    const boton = card.querySelector(".btn-regenerar");
    const precio = costePlanoDeCard(card, e.target.value);
    boton.innerHTML = botonCosteHtml(card.classList.contains("plano-error") ? I18N.t("app.manejarInputCostoEstimado.reintentar") : I18N.t("app.manejarInputCostoEstimado.regenerar_toma_nueva"), precio);
    return;
  }
  // Selector de modelo de imagen de "+ Añadir plano" -- idem, un solo plano.
  // ...y al elegir personajes/props/ubicacion: el coste (GPT Image cobra cada
  // referencia) y el maximo de referencias del modelo.
  if (e.target.matches(".campo-anadir-modelo, .campo-anadir-personajes, .campo-anadir-props, .campo-anadir-ubicacion")) {
    const seccion = e.target.closest(".escena-seccion");
    const modelo = seccion.querySelector(".campo-anadir-modelo")?.value || MODELO_SEEDREAM_ID;
    const boton = seccion.querySelector('[data-accion="generar-plano-nuevo"]');
    if (boton) boton.innerHTML = botonCosteHtml(I18N.t("app.manejarInputCostoEstimado.generar_y_anadir"), costeAnadirPlano(seccion, modelo));
    limitarRefsPlano(modelo, seccion.querySelector(".anadir-plano-panel"));
    return;
  }
  // Panel "Crear cobertura" (Fase 2): toggle del input libre cuando se
  // elige "Otro" como sujeto, y recalculo de costo en vivo con cualquier
  // cambio relevante (modelo/tipo -- el tipo de encuadre no afecta el
  // costo hoy, pero recalcular igual es inofensivo y mas simple que
  // filtrar por campo exacto).
  if (e.target.matches(".campo-cobertura-sujeto, .campo-cobertura-tipo, .campo-cobertura-modelo")) {
    const panel = e.target.closest(".cobertura-panel");
    if (e.target.matches(".campo-cobertura-sujeto")) {
      panel.querySelector(".campo-cobertura-sujeto-libre").classList.toggle("hidden", e.target.value !== "__otro__");
    }
    const modelo = panel.querySelector(".campo-cobertura-modelo").value;
    actualizarCostoHiggsfieldAnimar(panel, modelo, null, null);
    return;
  }
  if (!e.target.matches(".campo-animar-modelo, .campo-animar-duracion, .campo-animar-resolucion")) return;
  const panel = e.target.closest(".animar-panel");
  const selectResolucion = panel.querySelector(".campo-animar-resolucion");
  const modelo = panel.querySelector(".campo-animar-modelo").value;
  const duracion = panel.querySelector(".campo-animar-duracion").value;
  if (e.target.matches(".campo-animar-modelo")) { actualizarSelectResolucion(selectResolucion, modelo); ajustarDuracionPanel(panel, modelo); }
  if (e.target.matches(".campo-animar-duracion") && e.type === "change") ajustarDuracionPanel(panel, modelo);     // al salir del campo se ajusta al rango del modelo
  if (esModeloHiggsfield(modelo)) {
    actualizarCostoHiggsfieldAnimar(panel, modelo, panel.querySelector(".campo-animar-duracion").value, selectResolucion.value);
  } else {
    pintarCoste(panel.querySelector(".costo-estimado"), costoEstimadoTexto(modelo, panel.querySelector(".campo-animar-duracion").value, selectResolucion.value));
  }
}

// Costo en vivo para un modelo de Higgsfield en el panel "Animar" de Cine
// (brief "Cine: plano general primero", Fase 1) -- mismo endpoint y mismo
// criterio "nunca inventar un numero" que hgActualizarCosto en la seccion
// "HiggsfieldUI": None -> "costo desconocido", si no, promedio de costos
// REALES ya cobrados con ese slug (Fase 3). Con debounce simple.
let _hgCostoAnimarTimer = null;
async function actualizarCostoHiggsfieldAnimar(panel, slug, duracion, resolucion) {
  const el = panel.querySelector(".costo-estimado");
  el.textContent = " (calculando...)";
  clearTimeout(_hgCostoAnimarTimer);
  _hgCostoAnimarTimer = setTimeout(async () => {
    const parametros = {};
    const segundos = Number(duracion);
    if (segundos) parametros.duration = segundos;
    if (resolucion && resolucion !== NO_APLICA) parametros.resolution = resolucion;
    // Parametros propios elegidos (audio, duracion de la cobertura...): Fase 3.
    Object.assign(parametros, hgExtrasDe(panel.querySelector(".campo-animar-modelo, .campo-cobertura-modelo")) || {});
    try {
      const r = await fetch("/api/higgsfield/costo-estimado", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, parametros }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.actualizarCostoHiggsfieldAnimar.http", { status: r.status }));
      el.dataset.coste = data.costo_estimado ?? "";
      pintarCoste(el, ` (${textoCosteHiggsfield(data).texto})`);
    } catch (err) {
      el.dataset.coste = "";
      el.textContent = (" " + I18N.t("app.actualizarCostoHiggsfieldAnimar.costo_desconocido") + "");
    }
  }, 300);
}

function manejarClickGaleria(e) {
  const btn = e.target.closest("[data-accion]");
  if (!btn) return;

  const seccion = btn.closest(".escena-seccion");
  const escenaId = seccion.dataset.escena;
  const card = btn.closest(".plano-card");
  const planoId = card ? card.dataset.plano : null;

  const acciones = {
    "editar-escena": () => seccion.querySelector(".escena-edit-panel").classList.toggle("hidden"),
    "guardar-escena": () => guardarEscena(escenaId, seccion),
    "generar-escena": () => generarEscena(escenaId, seccion),
    "regenerar-escena-completa": () => regenerarEscenaCompleta(escenaId, seccion),
    "anadir-plano": () => seccion.querySelector(".anadir-plano-panel").classList.toggle("hidden"),
    "generar-plano-nuevo": () => generarPlanoEnEscena(escenaId, seccion),
    "editar": () => card.querySelector(".edit-panel").classList.toggle("hidden"),
    "animar": () => card.querySelector(".animar-panel").classList.toggle("hidden"),
    "cobertura": () => card.querySelector(".cobertura-panel").classList.toggle("hidden"),
    "guardar-edicion": () => guardarEdicionPlano(escenaId, planoId, card),
    "regenerar": () => regenerarPlano(escenaId, planoId, card),
    "comparar-modelos": () => compararModelosPlano(escenaId, planoId, card),
    "lanzar-animar": () => lanzarAnimarPlano(escenaId, planoId, card),
    "lanzar-cobertura": () => lanzarCobertura(escenaId, planoId, card),
    "ver-prompt-regenerar": () => {     // UN solo botón: enseña el prompt de la imagen y, debajo, el de la animación
      alternarPanelPrompt(card.querySelector('[data-prompt-panel="regenerar"]'), {
        url: urlPromptPlano(escenaId, planoId),
        body: () => ({ accion: "regenerar", modelo: card.querySelector(".select-modelo-plano")?.value || MODELO_SEEDREAM_ID }),
        aplicar: (campo, valor) => aplicarEnEdicionPlano(card, campo, valor),
      });
      alternarPanelPrompt(card.querySelector('[data-prompt-panel="animar"]'), {
        url: urlPromptPlano(escenaId, planoId),
        body: () => ({ accion: "animar", modelo: card.querySelector(".campo-animar-modelo")?.value,
                       prompt_movimiento: card.querySelector(".campo-animar-prompt")?.value || null }),
        aplicar: (campo, valor) => aplicarEnEdicionPlano(card, campo, valor),
      });
    },
    "ver-prompt-cobertura": () => alternarPanelPrompt(card.querySelector('[data-prompt-panel="cobertura"]'), {
      url: urlPromptPlano(escenaId, planoId),
      body: () => cuerpoPromptCobertura(card),
    }),
    "ver-prompt-anadir": () => alternarPanelPrompt(seccion.querySelector('[data-prompt-panel="anadir"]'), {
      url: `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos-nuevos/prompt`,
      body: () => cuerpoAnadirPlano(seccion),
      aplicar: (campo, valor) => {
        seccion.querySelector(".campo-anadir-prompt").value = valor;
        return I18N.t("app.aplicar.aplicado_al_prompt_del_formulario");
      },
    }),
    "ver-prompts-escena": () => alternarPanelPromptsLote(seccion.querySelector(".prompts-lote-panel"), {
      url: `/api/proyectos/${encodeURIComponent(cineProyecto)}/prompts`,
      body: () => ({ seleccion: [escenaId], modelo: seccion.querySelector(".select-modelo-escena")?.value || MODELO_SEEDREAM_ID }),
      aplicar: (clave, campo, valor) => aplicarEnEdicionPlano(cardDeClave(clave), campo, valor),
    }),
    "seleccionar-toma": () => seleccionarToma(escenaId, planoId, Number(btn.dataset.numero)),
    "seleccionar-toma-video": () => seleccionarTomaVideo(escenaId, planoId, Number(btn.dataset.numero)),
    "eliminar-toma": () => eliminarToma(escenaId, planoId, Number(btn.dataset.numero)),
    "eliminar-toma-video": () => eliminarTomaVideo(escenaId, planoId, Number(btn.dataset.numero)),
    "eliminar-plano": () => eliminarPlano(escenaId, planoId),
    "abrir-visor": () => abrirVisorPlano(escenaId, planoId, btn.dataset.tipo),
    "crear-personaje-toma": async () => {
      const nombre = await pedirTextoModal({ titulo: I18N.t("app.planoCardHtml.crear_personaje_toma"), etiqueta: I18N.t("app.planoCardHtml.crear_personaje_toma_nombre"),
                                            ayuda: I18N.t("app.planoCardHtml.crear_personaje_toma_ayuda") });
      if (!nombre) return;
      const r = await fetch("/api/personajes/desde-toma", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proyecto: cineProyecto, escena: escenaId, plano: planoId, nombre }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { avisar(data.detail || `HTTP ${r.status}`); return; }
      personajesCache = null;   // la lista de personajes se vuelve a pedir
      avisoBreve(I18N.t("app.planoCardHtml.crear_personaje_toma_hecho", { nombre }));
      Hoja.proponer(nombre);
    },
    "toggle-prop-edicion": () => btn.classList.toggle("seleccionado"),
    "toggle-seleccion": () => btn.classList.toggle("seleccionado"),
  };
  (acciones[btn.dataset.accion] || (() => {}))();
}

async function guardarEscena(escenaId, seccion) {
  const estadoEl = seccion.querySelector(".escena-edit-panel .estado-linea");
  estadoEl.textContent = I18N.t("app.guardarEscena.guardando");
  try {
    const body = {
      nombre: seccion.querySelector(".campo-escena-nombre").value,
      ubicacion: seccion.querySelector(".campo-escena-ubicacion").value.trim() || null,
      ubicacion_descripcion: seccion.querySelector(".campo-escena-ubicacion-desc").value || null,
      look: {
        lente: seccion.querySelector(".campo-escena-lente").value,
        grade: seccion.querySelector(".campo-escena-grade").value,
        iluminacion: seccion.querySelector(".campo-escena-iluminacion").value,
        extra: seccion.querySelector(".campo-escena-extra").value,
      },
    };
    const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.guardarEscena.http", { status: r.status }));

    seccion.querySelector(".escena-header h3").innerHTML =
      `${escapeHtml(data.escena.nombre || escenaId)} <span class="escena-id-tag">${escapeHtml(escenaId)}</span>`;
    seccion.querySelector(".look-chips").innerHTML =
      chipsLookHtml(data.escena.look) || I18N.t("app.guardarEscena.span_class_chip_look_chip");

    estadoEl.textContent = data.origen_actualizado
      ? I18N.t("app.guardarEscena.guardado")
      : I18N.t("app.guardarEscena.guardado_aviso_no_se_pudo");
    avisarOrigenGuardado(data);
  } catch (err) {
    estadoEl.textContent = I18N.t("app.guardarEscena.error", { message: err.message });
  }
}

// Boton "Generar escena ($X.XX)" de la cabecera de una escena: genera SOLO los
// planos pendientes (sin ninguna toma), y el coste mostrado es el de esos
// (hallazgo E7: antes enviaba la escena entera y se regeneraban tambien los
// ya generados, pagando mas de lo mostrado). Rehacer todos los planos es
// "Regenerar escena completa", aparte y siempre con confirmacion.
async function generarEscena(escenaId, seccion) {
  const boton = seccion.querySelector('[data-accion="generar-escena"]');
  const modelo = seccion.querySelector(".select-modelo-escena")?.value || MODELO_SEEDREAM_ID;
  const nombre = seccion.querySelector(".escena-header h3")?.textContent?.trim() || escenaId;
  const pendientesIds = (boton.dataset.pendientesIds || "").split(",").filter(Boolean);
  if (!pendientesIds.length) {
    avisar(I18N.t("app.generarEscena.la_escena_no_tiene_planos", { nombre: nombre }));
    return;
  }
  const costeEscena = costePlanosImagen(modelo, planosGaleria(pendientesIds.map((id) => `${escenaId}/${id}`)));
  const seleccion = pendientesIds.map((id) => `${escenaId}/${id}`);
    if (!await confirmarGasto(I18N.t("app.generarEscena.generar_los_plano_s_pendientes", { length: pendientesIds.length, nombre: nombre, modelo: etiquetaModeloImagen(modelo), v: textoPromptsEditados(seccion, seleccion), costeEscena: textoCosteGasto(costeEscena) }), costeEscena, proveedorDeModelo(modelo), { lote: pendientesIds.length })) return;
  await lanzarLoteEscena(escenaId, nombre, boton, seleccion, modelo, I18N.t("app.generarEscena.generar_escena", { nombre: nombre }));
}

function textoPromptsEditados(seccion, seleccion) {
  const n = Object.keys(promptsEditadosDe(seccion.querySelector(".prompts-lote-panel"), seleccion) || {}).length;
  return n ? (" " + I18N.t("app.textoPromptsEditados.con_el_prompt_editado", { n: n }) + "") : "";
}

// "Regenerar escena completa": una toma nueva para TODOS los planos de la
// escena (tambien los ya generados). Confirma SIEMPRE, aunque el coste quede
// por debajo del umbral de Ajustes: es la accion cara de la cabecera.
async function regenerarEscenaCompleta(escenaId, seccion) {
  const boton = seccion.querySelector('[data-accion="regenerar-escena-completa"]');
  const modelo = seccion.querySelector(".select-modelo-escena")?.value || MODELO_SEEDREAM_ID;
  const nombre = seccion.querySelector(".escena-header h3")?.textContent?.trim() || escenaId;
  const total = Number(boton.dataset.total) || 0;
  const planosEscena = planosGaleria(null, escenaId);
  const coste = planosEscena.length === total ? costePlanosImagen(modelo, planosEscena) : porUnidad(total, precioModeloImagen(modelo));
  if (!await confirmarAccion(I18N.t("app.regenerarEscenaCompleta.regenerar_la_escena_completa_se", { nombre: nombre, total: total, v: textoPromptsEditados(seccion, [escenaId]), modelo: etiquetaModeloImagen(modelo), coste: textoCosteGasto(coste) }))) return;
  await lanzarLoteEscena(escenaId, nombre, boton, [escenaId], modelo, I18N.t("app.regenerarEscenaCompleta.regenerar_escena_completa", { nombre: nombre }));
}

async function lanzarLoteEscena(escenaId, nombre, boton, seleccion, modelo, etiquetaJob) {
  // 1.33.4: nada de leer elementos que pueden no existir (null): si falta algo, un error claro en vez de «Cannot read properties of null».
  if (!boton) { avisar(I18N.t("app.lanzarLoteEscena.error_al_generar_la_escena", { nombre: nombre, message: I18N.t("app.lanzarLoteEscena.sin_boton") })); return; }
  const botones = [...(boton.closest(".escena-header-actions")?.querySelectorAll(".btn-generar-escena, .btn-regenerar-escena") || [boton])];
  const textos = botones.map((b) => b.innerHTML);
  const restaurar = () => botones.forEach((b, i) => { b.disabled = false; b.innerHTML = textos[i]; });
  botones.forEach((b) => { b.disabled = true; });
  boton.textContent = I18N.t("app.lanzarLoteEscena.generando");
  // Prompts editados en "Ver/editar prompts" de esta escena, solo los de la seleccion.
  const promptsEditados = promptsEditadosDe(boton.closest(".escena-seccion")?.querySelector(".prompts-lote-panel"), seleccion);
  try {
    const data = await postGeneracionLote(`/api/proyectos/${encodeURIComponent(cineProyecto)}/regenerar`,
      { seleccion, modelo, prompts_editados: promptsEditados, confirmado: true,   // aquí solo se llega tras confirmar la escena
        parametros_hg: hgExtrasDe(boton.closest(".escena-seccion")?.querySelector(".select-modelo-escena")) });
    if (!data) { restaurar(); return; }
    const job = await esperarJob(data.job_id, etiquetaJob);
    // job.resultado (tipo "regenerar") trae TODAS las escenas, pero solo
    // reemplazo esta -- el resto de la galeria (otras escenas/planos con
    // paneles abiertos) queda intacto.
    await aplicarDatosGaleria(job.resultado, { escenas: [escenaId] });
  } catch (err) {
    console.error("lanzarLoteEscena", err);   // 1.33.4: el origen del error (p. ej. «Cannot read properties of null») queda en la consola, con su línea
    avisar(I18N.t("app.lanzarLoteEscena.error_al_generar_la_escena", { nombre: nombre, message: err.message }));
    restaurar();
  }
}

// Cuerpo de "+ Anadir plano" con lo que hay en su formulario: lo usan el
// envio y la vista previa del prompt (asi muestran exactamente lo mismo).
function cuerpoAnadirPlano(seccion) {
  const ubicacionSel = seccion.querySelector(".campo-anadir-ubicacion").value;
  const ubicacionTexto = seccion.querySelector(".campo-anadir-ubicacion-texto").value.trim();
  const sinUbicacionFija = ubicacionSel === "__sin_ubicacion__";
  return {
    personajes: [...seccion.querySelectorAll(".campo-anadir-personajes .miniatura-select.seleccionado")].map((el) => el.dataset.nombre),
    prompt: seccion.querySelector(".campo-anadir-prompt").value.trim(),
    props: [...seccion.querySelectorAll(".campo-anadir-props .miniatura-select.seleccionado")].map((el) => el.dataset.nombre),
    // "__sin_ubicacion__" viaja tal cual: le dice al backend que NO herede la
    // ubicacion guardada de la escena, use solo el texto libre. Select en
    // blanco (sin elegir nada) SI hereda (ubicacion: null).
    ubicacion: sinUbicacionFija ? "__sin_ubicacion__" : (ubicacionSel || null),
    ubicacion_descripcion: (!ubicacionSel || sinUbicacionFija) ? (ubicacionTexto || null) : null,
    lente: seccion.querySelector(".campo-anadir-lente").value || null,
    modelo: seccion.querySelector(".campo-anadir-modelo")?.value || MODELO_SEEDREAM_ID,
    parametros_hg: hgExtrasDe(seccion.querySelector(".campo-anadir-modelo")),
  };
}

async function generarPlanoEnEscena(escenaId, seccion) {
  const cuerpo = cuerpoAnadirPlano(seccion);
  const { prompt, modelo } = cuerpo;
  const estadoEl = seccion.querySelector(".anadir-plano-panel > .estado-linea");
  const boton = seccion.querySelector('[data-accion="generar-plano-nuevo"]');
  const promptEditado = promptEditadoDe(seccion.querySelector('[data-prompt-panel="anadir"]'));

  if (!prompt) {
    estadoEl.textContent = I18N.t("app.generarPlanoEnEscena.escribe_un_prompt_de_accion");
    return;
  }

  if (boton.disabled) return;
  const costePlanoNuevo = costeAnadirPlano(seccion, modelo);
  boton.disabled = true;  // antes del dialogo: por debajo del umbral no hay dialogo
  if (!await confirmarGasto(I18N.t("app.generarPlanoEnEscena.generar_y_anadir_un_plano", { escenaId: escenaId, modelo: etiquetaModeloImagen(modelo), v: promptEditado ? (" " + I18N.t("app.generarPlanoEnEscena.con_el_prompt_editado") + "") : "", costePlanoNuevo: textoCosteGasto(costePlanoNuevo) }), costePlanoNuevo)) {
    boton.disabled = false;
    return;
  }
  estadoEl.textContent = I18N.t("app.generarPlanoEnEscena.enviando");
  let data;
  try {
    const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...cuerpo, prompt_editado: promptEditado }),
    });
    data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.generarPlanoEnEscena.http", { status: r.status }));
  } catch (err) {
    estadoEl.textContent = I18N.t("app.generarPlanoEnEscena.error", { message: err.message });
    boton.disabled = false;
    return;
  }

  // El job ya quedo aceptado (202) -- no hace falta seguir bloqueando el
  // formulario. Solo se limpia el prompt; personajes/ubicacion/lente/props
  // quedan tal cual para lanzar el siguiente plano de esta escena sin
  // tener que volver a elegirlos. El progreso se sigue en el panel de
  // trabajos en curso (esperarJob ya lo registra ahi).
  seccion.querySelector(".campo-anadir-prompt").value = "";
  vaciarPanelPrompt(seccion.querySelector('[data-prompt-panel="anadir"]'));  // la edicion era para esa toma
  estadoEl.textContent = "";
  boton.disabled = false;

  esperarJob(data.job_id, I18N.t("app.generarPlanoEnEscena.plano_en", { escenaId: escenaId }))
    .then(async (job) => {
      if (job.resultado && job.resultado.origen_aviso) {
        avisar(I18N.t("app.generarPlanoEnEscena.aviso", { origen_aviso: job.resultado.origen_aviso }));
      }
      avisarOrigenGuardado(job.resultado);
      // job.resultado (tipo "plano") es SOLO el plano nuevo, sin el wrapper
      // de escenas/totales -- refrescarGaleriaSelectivo pide un fetch fresco
      // y agrega la card nueva al grid de esta escena; nada mas se toca (el
      // propio panel "+ Añadir plano", con personajes/ubicacion/lente que
      // quedaron para el siguiente plano, ni se re-renderiza).
      await refrescarGaleriaSelectivo({ planos: [{ escenaId, planoId: job.resultado.id }] });
    })
    .catch((err) => {
      avisar(I18N.t("app.generarPlanoEnEscena.error_al_generar_el_plano", { escenaId: escenaId, message: err.message }));
    });
}

async function guardarEdicionPlano(escenaId, planoId, card) {
  const prompt = card.querySelector(".campo-edit-prompt").value;
  const personajes = [...card.querySelectorAll(".campo-edit-personajes .miniatura-select.seleccionado")].map((el) => el.dataset.nombre);
  const ubicacionSel = card.querySelector(".campo-edit-ubicacion").value;
  const ubicacionTexto = card.querySelector(".campo-edit-ubicacion-texto").value.trim();
  const sinUbicacionFija = ubicacionSel === "__sin_ubicacion__";
  const props = [...card.querySelectorAll(".campo-edit-props .miniatura-select.seleccionado")].map((el) => el.dataset.nombre);
  const lente = card.querySelector(".campo-edit-lente").value;
  const movimiento = card.querySelector(".campo-edit-movimiento").value;
  const movimientoVideo = card.querySelector(".campo-edit-movimiento-video").value;
  const estadoEl = card.querySelector(".edit-panel .estado-linea");
  estadoEl.textContent = I18N.t("app.guardarEdicionPlano.guardando");
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt, personajes,
          ubicacion: sinUbicacionFija ? "__sin_ubicacion__" : (ubicacionSel || null),
          ubicacion_descripcion: (!ubicacionSel || sinUbicacionFija) ? (ubicacionTexto || null) : null,
          props, lente, movimiento, movimiento_video: movimientoVideo,
        }),
      }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.guardarEdicionPlano.http", { status: r.status }));
    // La respuesta ya trae el plano actualizado -- se parchea SOLO esta
    // card (ningun otro plano/escena con paneles abiertos se toca).
    avisarOrigenGuardado(data);
    const ctx = await obtenerContextoGaleria();
    reemplazarOInsertarPlanoCard(escenaId, data.plano, ctx);
  } catch (err) {
    estadoEl.textContent = I18N.t("app.guardarEdicionPlano.error", { message: err.message });
  }
}

// 1.35.1 (punto 13): «Comparar modelos». El mismo plano con 2-3 modelos, coste a la vista y confirmación; la toma elegida no cambia hasta «Usar esta toma».
const MODELOS_COMPARAR = [
  ["bytedance/seedream/v5/pro", "Seedream 5.0 Pro", true],
  ["openai/gpt-image-2.5/flare:medium", "GPT Image 2.5 Flare (medium)", true],
  ["fal-ai/nano-banana-pro", "Nano Banana Pro", false],
];
async function compararModelosPlano(escenaId, planoId, card) {
  const base = `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}`;
  Modal.crear({ titulo: I18N.t("app.planoCardHtml.cmp_titulo", { plano: `${escenaId}/${planoId}` }), id: "comparar-modal", html: `<div class="comparar-modelos">
    <p class="ayuda-campo">${escapeHtml(I18N.t("app.planoCardHtml.cmp_intro"))}</p>
    <div class="cmp-modelos">${MODELOS_COMPARAR.map(([id, nombre, on]) => `<label class="cmp-modelo"><input type="checkbox" value="${escapeHtml(id)}"${on ? " checked" : ""}> ${escapeHtml(nombre)}</label>`).join("")}</div>
    <p class="cmp-coste estado-linea"></p>
    <button type="button" class="btn-gasto cmp-generar">${escapeHtml(I18N.t("app.planoCardHtml.cmp_generar"))}</button>
    <p class="cmp-estado estado-linea"></p>
    <div class="cmp-resultados"></div></div>` });
  const raiz = document.getElementById("comparar-modal");
  const cajas = () => [...raiz.querySelectorAll(".cmp-modelos input:checked")].map((c) => c.value);
  const costeEl = raiz.querySelector(".cmp-coste"), estadoEl = raiz.querySelector(".cmp-estado"), boton = raiz.querySelector(".cmp-generar"), res = raiz.querySelector(".cmp-resultados");
  let est = null;
  const estimar = async () => {
    est = null; boton.disabled = true;
    const n = cajas().length;
    if (n < 2 || n > 3) { costeEl.textContent = I18N.t("app.planoCardHtml.cmp_minimo"); return; }
    try {
      const r = await fetch(`${base}/comparar/estimar?modelos=${encodeURIComponent(cajas().join(","))}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || r.status);
      est = d; costeEl.textContent = I18N.t("app.planoCardHtml.cmp_total", { coste: d.texto }); boton.disabled = false;
    } catch (err) { costeEl.textContent = I18N.t("app.planoCardHtml.cmp_error", { message: err.message }); }
  };
  raiz.querySelectorAll(".cmp-modelos input").forEach((c) => c.addEventListener("change", estimar));
  estimar();
  boton.addEventListener("click", async () => {
    if (boton.disabled || !est) return;
    boton.disabled = true;     // antes del diálogo: por debajo del umbral no hay diálogo
    const nombres = est.modelos.map((m) => m.nombre).join(", ");
    if (!await confirmarGasto(I18N.t("app.planoCardHtml.cmp_confirmar", { nombre: `${escenaId}/${planoId}`, modelos: nombres, coste: est.texto }), est.coste_total)) { boton.disabled = false; return; }
    estadoEl.textContent = I18N.t("app.planoCardHtml.cmp_generando");
    try {
      const r = await fetch(`${base}/comparar`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelos: est.modelos.map((m) => m.modelo), confirmado: true }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || r.status);
      const job = await esperarJob(d.job_id, `Comparar ${escenaId}/${planoId}`);
      const comparacion = (job.resultado || {}).comparacion || [];
      estadoEl.textContent = "";
      res.innerHTML = comparacion.map((c, i) => `<figure class="cmp-toma">
        ${c.ok && c.url ? `<img src="${escapeHtml(c.url)}" alt="${escapeHtml(c.nombre)}" loading="lazy">` : `<p class="estado-linea error">${escapeHtml(I18N.t("app.planoCardHtml.cmp_fallo", { message: c.error || "" }))}</p>`}
        <figcaption>${escapeHtml(c.nombre)}${c.ok ? ` <button type="button" class="mini-btn cmp-usar" data-i="${i}">${escapeHtml(I18N.t("app.planoCardHtml.cmp_usar"))}</button>` : ""}</figcaption></figure>`).join("");
      res.querySelectorAll(".cmp-usar").forEach((b) => b.addEventListener("click", async () => {
        const toma = comparacion[Number(b.dataset.i)].toma;
        const rr = await fetch(`${base}/toma-seleccionada`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ numero: toma }) });
        if (!rr.ok) { estadoEl.textContent = I18N.t("app.planoCardHtml.cmp_error", { message: (await rr.json()).detail || rr.status }); return; }
        res.querySelectorAll(".cmp-usar").forEach((x) => { x.disabled = false; x.textContent = I18N.t("app.planoCardHtml.cmp_usar"); });
        b.disabled = true; b.textContent = I18N.t("app.planoCardHtml.cmp_usada");
        await refrescarGaleriaSelectivo({ planos: [{ escenaId, planoId }] });
      }));
      await refrescarGaleriaSelectivo({ planos: [{ escenaId, planoId }] });
    } catch (err) {
      estadoEl.textContent = I18N.t("app.planoCardHtml.cmp_error", { message: err.message });
    }
    boton.disabled = false;
  });
}

async function regenerarPlano(escenaId, planoId, card) {
  const badge = card.querySelector(".badge");
  const boton = card.querySelector('[data-accion="regenerar"]');
  const modelo = card.querySelector(".select-modelo-plano")?.value || MODELO_SEEDREAM_ID;
  const costeRegenerarPlano = costePlanoDeCard(card, modelo);
  const promptEditado = promptEditadoDe(card.querySelector('[data-prompt-panel="regenerar"]'));
  if (boton.disabled) return;
  boton.disabled = true;  // antes del dialogo: por debajo del umbral no hay dialogo
  if (!await confirmarGasto(I18N.t("app.regenerarPlano.regenerar_la_imagen_de_con", { escenaId: escenaId, planoId: planoId, modelo: etiquetaModeloImagen(modelo), v: promptEditado ? (" " + I18N.t("app.regenerarPlano.con_el_prompt_editado") + "") : "", costeRegenerarPlano: textoCosteGasto(costeRegenerarPlano) }), costeRegenerarPlano)) {
    boton.disabled = false;
    return;
  }
  // "procesando" solo una vez confirmado: si se cancelaba, la tarjeta se
  // quedaba marcada como procesando sin que nada se hubiera enviado.
  badge.className = "badge badge-procesando";
  badge.textContent = "procesando";
  const quitarCarga = marcarTomaCargando(card, "imagen");
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/regenerar`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelo, prompt_editado: promptEditado, parametros_hg: hgExtrasDe(card.querySelector(".select-modelo-plano")) }),
      }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.regenerarPlano.http", { status: r.status }));
    await esperarJob(data.job_id, I18N.t("app.regenerarPlano.regenerar", { escenaId: escenaId, planoId: planoId }));
    // Job tipo "plano": solo esta card se toca, mas un refresco liviano de
    // la cabecera (ok/pendientes puede haber cambiado si el plano estaba
    // pendiente). Ningun otro plano/escena se re-renderiza.
    await refrescarGaleriaSelectivo({ planos: [{ escenaId, planoId }] });
  } catch (err) {
    quitarCarga();
    badge.className = "badge badge-error";
    badge.textContent = "error";
    avisar(I18N.t("app.regenerarPlano.error_al_regenerar", { escenaId: escenaId, planoId: planoId, message: err.message }));
    boton.disabled = false;
  }
}

// 1.31.2 (J): planos que giran o rodean al personaje (revelan una cara que el primer fotograma no tiene). Misma lista que core/revelados.py.
const RE_REVELADO = [/\brodea\w*/, /\bgira\w*\s+(?:alrededor|en torno)/, /\borbit\w*/, /\bda(?:n)?\s+la\s+vuelta/, /\bse\s+(?:gira|voltea|vuelve)\b/, /\brevela\w*/,
  /\b(?:muestra\w*|descubre|vemos)\s+(?:su|el)\s+(?:rostro|cara)/, /\bde\s+espaldas\b/, /\bcircl\w+\s+(?:around|the)/, /\brevea\w+/, /\bturn\w*\s+(?:around|to face|toward the camera|to the camera)/,
  /\bspin\w*\s+around/, /\bfrom\s+behind\b/, /\bwalks?\s+around\s+(?:him|her|them|the)/];
function revelaCaraJs(texto) {
  const t = String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return !!t && RE_REVELADO.some((r) => r.test(t));
}

async function lanzarAnimarPlano(escenaId, planoId, card) {
  // 1.33.6: con «Sincronizar labios» el panel hace los dos pasos (animar y luego sincronizar) sin ventana aparte.
  const cajaSync = card.querySelector(".campo-animar-audio");
  const conCamara = Camara.activa(card.querySelector(".animar-panel"));
  if (conCamara && cajaSync?.checked) {     // antes de gastar en voz: la cámara y el lip-sync no van juntos
    card.querySelector(".animar-panel > .estado-linea").textContent = Camara.avisoSinAudio();
    return;
  }
  if (cajaSync?.dataset.sync && cajaSync.checked) return AnimarSync.lanzar(card, cineProyecto, escenaId, planoId);
  // 1.33.4: un solo botón «Animar»; con «Con audio» se genera la voz (si falta) y se anima con lip-sync. Sin el interruptor NO se gasta nada en voz.
  if (card.querySelector(".campo-animar-audio")?.checked && typeof Dialogos !== "undefined") {
    const botonAudio = card.querySelector('[data-accion="lanzar-animar"]');
    const estadoAudio = card.querySelector(".animar-panel > .estado-linea");
    if (botonAudio.disabled) return;
    botonAudio.disabled = true;
    let continuar = false;
    try {
      const hecho = await Dialogos.animarConAudio(cineProyecto, escenaId, planoId);
      if (hecho?.voz_en_off && hecho.listo) continuar = true;     // voz en off: la voz ya está y va como pista de audio; se anima NORMAL (sin lip-sync)
      else if (hecho) await refrescarGaleriaSelectivo({ planos: [{ escenaId, planoId }] });
      estadoAudio.textContent = "";
    } catch (err) {
      estadoAudio.textContent = I18N.t("app.lanzarAnimarPlano.error", { message: err.message });
    } finally {
      botonAudio.disabled = false;
    }
    if (!continuar) return;
  }
  // Prompt editado en "Ver/editar prompt" (Fase 1), si lo hay; si no, el del campo.
  const editado = promptEditadoDe(card.querySelector('[data-prompt-panel="animar"]'));
  const promptMovimiento = editado || card.querySelector(".campo-animar-prompt").value.trim();
  const modelo = card.querySelector(".campo-animar-modelo").value;
  const duracion = parseDuracion(card.querySelector(".campo-animar-duracion").value);
  const resolucion = card.querySelector(".campo-animar-resolucion").value;
  const estadoEl = card.querySelector(".animar-panel > .estado-linea");
  const boton = card.querySelector('[data-accion="lanzar-animar"]');
  if (boton.disabled) return;
  let costeAnimar = esModeloHiggsfield(modelo)
    ? costeDeElemento(card.querySelector(".animar-panel .costo-estimado"))
    : costeVideoEstimado(modelo, duracion, resolucion);
  boton.disabled = true;  // antes del dialogo: por debajo del umbral no hay dialogo
  let camara = null;
  try {
    camara = await Camara.preparar(card.querySelector(".animar-panel"));   // coste del servidor y referencias, antes de gastar
  } catch (err) {
    estadoEl.textContent = I18N.t("app.lanzarAnimarPlano.error", { message: err.message });
    boton.disabled = false;
    return;
  }
  if (camara) costeAnimar = camara.coste;
  const planoRev = PLANOS_CINE.get(claveMapaPlano(escenaId, planoId));
  if (planoRev && normalizarNombresJs(planoRev.personajes).length && revelaCaraJs(promptMovimiento) &&
      !await confirmarAccion(I18N.t("app.lanzarAnimarPlano.revelado"), { titulo: I18N.t("app.lanzarAnimarPlano.revelado_titulo"), confirmar: I18N.t("app.lanzarAnimarPlano.revelado_seguir"), cancelar: I18N.t("app.lanzarAnimarPlano.revelado_cancelar"), tipo: "neutro" })) return;
  if (!await confirmarGasto(I18N.t("app.lanzarAnimarPlano.animar_con_s", { escenaId: escenaId, planoId: planoId, modelo: camara ? "MiniMax H3 Max" : modelo, duracion: duracion, v: camara ? `, ${camara.resolucion}, ${camara.nombre}` : (resolucion ? `, ${resolucion}` : ""), v2: editado ? (" " + I18N.t("app.lanzarAnimarPlano.con_el_prompt_editado") + "") : "", costeAnimar: textoCosteGasto(costeAnimar) }), costeAnimar)) {
    boton.disabled = false;
    return;
  }
  estadoEl.textContent = I18N.t("app.lanzarAnimarPlano.lanzando");
  let quitarCarga = () => {};
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/animar`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt_movimiento: promptMovimiento || null, modelo, duracion, resolucion,
                               proveedor: card.querySelector(".campo-animar-proveedor")?.value || null,
                               parametros_hg: hgExtrasDe(card.querySelector(".campo-animar-modelo")), camara: camara?.camara || null }),
      }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.lanzarAnimarPlano.http", { status: r.status }));
    estadoEl.textContent = I18N.t("app.lanzarAnimarPlano.procesando");
    quitarCarga = marcarTomaCargando(card, "video");
    const estimadoMs = esModeloHiggsfield(modelo) ? 5 * 60000 : 0;
    const inicioAnimar = Date.now();
    const reloj = estimadoMs ? setInterval(() => {     // estado y tiempo estimado en la propia tarjeta
      const seg = Math.floor((Date.now() - inicioAnimar) / 1000);
      estadoEl.textContent = I18N.t("trabajos.higgsfield_en_curso", { tiempo: `${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, "0")}`, min: Math.round(estimadoMs / 60000) });
    }, 1000) : null;
    try {
      await esperarJob(data.job_id, I18N.t("app.lanzarAnimarPlano.animar", { escenaId: escenaId, planoId: planoId }), { estimadoMs });
    } finally { if (reloj) clearInterval(reloj); }
    // Job tipo "plano": solo esta card se toca (mas cabecera liviana). Un
    // panel "Animar" abierto en OTRO plano, con modelo/duracion elegidos,
    // no se pisa -- ese nodo del DOM ni se re-renderiza.
    await refrescarGaleriaSelectivo({ planos: [{ escenaId, planoId }] });
  } catch (err) {
    quitarCarga();
    estadoEl.textContent = I18N.t("app.lanzarAnimarPlano.error", { message: err.message });
    boton.disabled = false;
  }
}

// "Crear cobertura" (brief "Cine: plano general primero", Fase 2): deriva
// un plano nuevo (primer plano/plano medio/plano detalle/contraplano de un
// personaje o elemento) a partir de un video YA generado del mismo plano
// -- el prompt se arma solo en el backend (armarPromptCobertura en app.py)
// a partir del prompt/movimiento_video del plano, cambiando solo encuadre
// y sujeto (brief item 4), asi que aca no se manda ningun texto libre de
// prompt. El backend agrega la toma resultante a tomas_video del MISMO
// plano (nunca crea un plano nuevo ni reemplaza nada, brief item 3).
async function lanzarCobertura(escenaId, planoId, card) {
  const panel = card.querySelector(".cobertura-panel");
  const tomaOrigen = Number(panel.querySelector(".campo-cobertura-origen").value);
  const tipoCobertura = panel.querySelector(".campo-cobertura-tipo").value;
  const sujetoSel = panel.querySelector(".campo-cobertura-sujeto").value;
  const sujeto = (sujetoSel === "__otro__"
    ? panel.querySelector(".campo-cobertura-sujeto-libre").value
    : sujetoSel
  ).trim();
  const modelo = panel.querySelector(".campo-cobertura-modelo").value;
  const estadoEl = panel.querySelector(":scope > .estado-linea");
  const boton = panel.querySelector('[data-accion="lanzar-cobertura"]');

  if (!sujeto) {
    estadoEl.textContent = I18N.t("app.lanzarCobertura.elige_o_escribe_sobre_que");
    return;
  }

  if (boton.disabled) return;
  const costeCobertura = costeDeElemento(panel.querySelector(".costo-estimado"));
  const promptEditado = promptEditadoDe(card.querySelector('[data-prompt-panel="cobertura"]'));
  boton.disabled = true;  // antes del dialogo: por debajo del umbral no hay dialogo
  if (!await confirmarGasto(I18N.t("app.lanzarCobertura.generar_la_cobertura_de_con", { escenaId: escenaId, planoId: planoId, modelo: modelo, v: promptEditado ? (" " + I18N.t("app.lanzarCobertura.con_el_prompt_editado") + "") : "", costeCobertura: textoCosteGasto(costeCobertura) }), costeCobertura)) {
    boton.disabled = false;
    return;
  }
  estadoEl.textContent = I18N.t("app.lanzarCobertura.lanzando");
  let quitarCarga = () => {};
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/cobertura`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toma_video_origen: tomaOrigen, tipo_cobertura: tipoCobertura, sujeto, modelo,
                               parametros_hg: hgExtrasDe(panel.querySelector(".campo-cobertura-modelo")),
                               prompt_editado: promptEditado }),
      }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.lanzarCobertura.http", { status: r.status }));
    estadoEl.textContent = I18N.t("app.lanzarCobertura.procesando_puede_tardar_varios_minutos");
    quitarCarga = marcarTomaCargando(card, "video");
    await esperarJob(data.job_id, I18N.t("app.lanzarCobertura.cobertura", { escenaId: escenaId, planoId: planoId, v: ETIQUETAS_TIPO_COBERTURA[tipoCobertura] || tipoCobertura }));
    estadoEl.textContent = "";
    await refrescarGaleriaSelectivo({ planos: [{ escenaId, planoId }] });
  } catch (err) {
    quitarCarga();
    estadoEl.textContent = I18N.t("app.lanzarCobertura.error", { message: err.message });
  }
  boton.disabled = false;
}

async function registrarCosteRealToma(escenaId, planoId, tipo, numero) {
  const input = document.querySelector("#visor .coste-real-input");
  const coste = leerCosteReal(input);
  if (coste == null) return;
  const boton = document.querySelector('#visor [data-visor-accion="coste-real"]');
  if (boton) boton.disabled = true;
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/coste-real`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo, numero, coste_usd: coste }) }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.registrarCosteRealToma.http", { status: r.status }));
    await hgPrecargarCine(); // las estimaciones de ese modelo ya salen de la muestra nueva
    const ctx = await obtenerContextoGaleria();
    reemplazarOInsertarPlanoCard(escenaId, data.plano, ctx);
    avisoBreve(I18N.t("app.registrarCosteRealToma.coste_real_registrado", { coste_real: fmtUsd(data.muestra.coste_real) }));
  } catch (err) {
    avisar(I18N.t("app.registrarCosteRealToma.error_al_registrar_el_coste", { message: err.message }));
  } finally {
    if (boton) boton.disabled = false;
  }
}

// 1.31.2 (H3): «Integrar en la escena»: toma NUEVA con un modelo de edición a partir de la imagen actual (reilumina, escala, sombras de contacto).
const MODELO_INTEGRAR_ID = "bytedance/seedream/v5/pro";
async function integrarTomaEnEscena(escenaId, planoId, numero) {
  const coste = precioModeloImagen(MODELO_INTEGRAR_ID);
  if (!await confirmarGasto(I18N.t("app.visorLateralPlanoHtml.integrar_confirmar", { escenaId: escenaId, planoId: planoId, numero: numero, coste: textoCosteGasto(coste) }), coste)) return;
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/integrar`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ toma: numero, modelo: MODELO_INTEGRAR_ID }) }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.visorLateralPlanoHtml.integrar_http", { status: r.status }));
    await esperarJob(data.job_id, I18N.t("app.visorLateralPlanoHtml.integrar_etiqueta", { escenaId: escenaId, planoId: planoId }));
    await refrescarGaleriaSelectivo({ planos: [{ escenaId, planoId }] });
    avisar(I18N.t("app.visorLateralPlanoHtml.integrar_hecho"));
  } catch (err) {
    avisar(I18N.t("app.visorLateralPlanoHtml.integrar_error", { message: err.message }));
  }
}

async function seleccionarToma(escenaId, planoId, numero) {
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/toma-seleccionada`,
      { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ numero }) }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.seleccionarToma.http", { status: r.status }));
    const ctx = await obtenerContextoGaleria();
    reemplazarOInsertarPlanoCard(escenaId, data.plano, ctx);
  } catch (err) {
    avisar(I18N.t("app.seleccionarToma.error_al_seleccionar_toma", { message: err.message }));
  }
}

async function seleccionarTomaVideo(escenaId, planoId, numero) {
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/toma-video-seleccionada`,
      { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ numero }) }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.seleccionarTomaVideo.http", { status: r.status }));
    const ctx = await obtenerContextoGaleria();
    reemplazarOInsertarPlanoCard(escenaId, data.plano, ctx);
  } catch (err) {
    avisar(I18N.t("app.seleccionarTomaVideo.error_al_seleccionar_toma_de", { message: err.message }));
  }
}

async function eliminarToma(escenaId, planoId, numero) {
  if (!await confirmarAccion(I18N.t("app.eliminarToma.borrar_la_toma_de_no", { numero: numero, escenaId: escenaId, planoId: planoId }))) return;
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/tomas/${numero}`,
      { method: "DELETE" }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.eliminarToma.http", { status: r.status }));
    const ctx = await obtenerContextoGaleria();
    reemplazarOInsertarPlanoCard(escenaId, data.plano, ctx);
    await actualizarSoloHeader(); // borrar una toma puede cambiar ok/pendientes
  } catch (err) {
    avisar(I18N.t("app.eliminarToma.error_al_borrar_la_toma", { message: err.message }));
  }
}

async function eliminarTomaVideo(escenaId, planoId, numero) {
  if (!await confirmarAccion(I18N.t("app.eliminarTomaVideo.borrar_la_toma_de_video", { numero: numero, escenaId: escenaId, planoId: planoId }))) return;
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}/tomas-video/${numero}`,
      { method: "DELETE" }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.eliminarTomaVideo.http", { status: r.status }));
    const ctx = await obtenerContextoGaleria();
    reemplazarOInsertarPlanoCard(escenaId, data.plano, ctx);
  } catch (err) {
    avisar(I18N.t("app.eliminarTomaVideo.error_al_borrar_la_toma", { message: err.message }));
  }
}

async function eliminarPlano(escenaId, planoId) {
  if (!await confirmarAccion(I18N.t("app.eliminarPlano.seguro_que_quieres_eliminar_el", { escenaId: escenaId, planoId: planoId }))) return;
  try {
    const r = await fetch(
      `/api/proyectos/${encodeURIComponent(cineProyecto)}/escenas/${encodeURIComponent(escenaId)}/planos/${encodeURIComponent(planoId)}`,
      { method: "DELETE" }
    );
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.eliminarPlano.http", { status: r.status }));
    avisarOrigenGuardado(data);
    quitarPlanoCard(escenaId, planoId);
    await actualizarSoloHeader();
  } catch (err) {
    avisar(I18N.t("app.eliminarPlano.error_al_eliminar_el_plano", { message: err.message }));
  }
}

// ──────────────────────────────────────────────
// Modulo CINE: selector de proyecto + toggle Modo 1 / Modo 2 + galeria
// ──────────────────────────────────────────────

const PROYECTO_SUELTOS = "_sueltos";
let proyectosCache = [];
let proyectosCacheCargado = false;  // true tras la primera respuesta de /api/proyectos
let mostrarCineToken = 0;

async function mostrarCine() {
  const token = ++mostrarCineToken;
  // Precarga el catalogo de Higgsfield (brief "Cine: plano general
  // primero", Fase 1) ANTES de armar cualquier <select> de modelo de video
  // -- opcionesModeloVideoHtml/resolucionesValidas lo leen de forma
  // SINCRONICA desde hgModelosCache (ver seccion "HiggsfieldUI" de este
  // archivo), asi que tiene que estar listo antes del primer render. Si
  // falla (sin key configurada, etc.), sigue mostrando los modelos de
  // fal/byteplus de siempre, sin romper Cine.
  await obtenerModelosHiggsfield().catch(() => {});
  await hgPrecargarCine();
  await cargarLimitesVideo();
  // Solo pinta la llamada mas reciente, y solo si se sigue en Cine: si no,
  // una llamada anterior (p.ej. la del arranque) borraria lo ya escrito.
  if (token !== mostrarCineToken || document.querySelector(".nav-btn.active")?.dataset.vista !== "cine") return;

  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarCine.cine")}</h2></div>
    <div class="cine-toolbar">
      <div class="proyecto-bar">
        <span class="etq-mono">${I18N.t("app.mostrarCine.proyecto")}</span>
        <select id="cine-proyecto-select" aria-label="${escapeHtml(I18N.t("app.mostrarCine.proyecto"))}">
          <option value="" disabled selected>${I18N.t("app.mostrarCine.elegir_proyecto_existente")}</option>
        </select>
        <button type="button" class="mini-btn btn-primary" id="btn-nuevo-proyecto">${I18N.t("app.mostrarCine.nuevo_proyecto")}</button>
        <button type="button" class="mini-btn" id="btn-sin-proyecto">${I18N.t("app.mostrarCine.sin_proyecto_plano_suelto")}</button>
        <p class="proyecto-actual" id="proyecto-actual-info"></p>
        <div class="estilo-chip hidden" id="proyecto-estilo-chip"></div>
        <button type="button" class="mini-btn hidden" id="btn-editar-estilo">${I18N.t("app.mostrarCine.editar_estilo")}</button>
        <button type="button" class="mini-btn btn-primary hidden" id="btn-enviar-montaje-cabecera" title="${escapeHtml(I18N.t("dialogos.montaje_ayuda"))}">${I18N.t("dialogos.montaje_boton")}</button>
        <span class="proyecto-espacio"></span>
        <div class="gasto-chip hidden" id="cine-gasto-chip"></div>
      </div>
      <div class="estilo-editor panel-crear hidden" id="estilo-editor">
        <div class="npp-tipo">
          <label>${I18N.t("app.mostrarCine.tipo_de_proyecto")}</label>
          <div class="segmentado" id="ee-tipo-seg">
            <button type="button" class="segmentado-btn active" data-tipo="real">${I18N.t("app.mostrarCine.imagen_real")}</button>
            <button type="button" class="segmentado-btn" data-tipo="animacion">${I18N.t("app.mostrarCine.animacion")}</button>
          </div>
        </div>
        <div class="ee-animacion" id="ee-animacion">
          <label for="ee-desc">${I18N.t("app.mostrarCine.descripcion_del_estilo_corta_en")}</label>
          <textarea id="ee-desc" placeholder="${I18N.t("app.mostrarCine.ej_2d_flat_cartoon_thick")}"></textarea>
          <label>${I18N.t("app.mostrarCine.imagenes_de_referencia_actuales")}</label>
          <div class="npp-estilo-prev" id="ee-actuales"></div>
          <label for="ee-fotos">${I18N.t("app.mostrarCine.reemplazar_las_imagenes_opcional_de")}</label>
          <input type="file" id="ee-fotos" accept="image/*" multiple>
          <div class="npp-estilo-prev" id="ee-prev"></div>
          <p class="ayuda-campo">${I18N.t("app.mostrarCine.el_cambio_solo_afecta_a")}</p>
        </div>
        <div class="ee-acciones">
          <button type="button" class="mini-btn btn-primary" id="ee-guardar">${I18N.t("app.mostrarCine.guardar_estilo")}</button>
          <button type="button" class="mini-btn" id="ee-cancelar">${I18N.t("app.mostrarCine.cancelar")}</button>
          <span class="estado-linea" id="ee-estado"></span>
        </div>
      </div>
      <div class="nuevo-proyecto-panel panel-crear hidden" id="nuevo-proyecto-panel">
        <div class="npp-tipo">
          <label>${I18N.t("app.mostrarCine.tipo_de_proyecto")}</label>
          <div class="segmentado" id="npp-tipo-seg">
            <button type="button" class="segmentado-btn active" data-tipo="real">${I18N.t("app.mostrarCine.imagen_real")}</button>
            <button type="button" class="segmentado-btn" data-tipo="animacion">${I18N.t("app.mostrarCine.animacion")}</button>
          </div>
        </div>
        <label for="nuevo-proyecto-nombre" class="npp-etq-nombre">${I18N.t("app.mostrarCine.nombre_del_proyecto")}</label>
        <input type="text" id="nuevo-proyecto-nombre" placeholder="${I18N.t("app.mostrarCine.nombre_del_nuevo_proyecto")}">
        ${orientacionSelectorHtml("nuevo-proyecto-orientacion")}
        <button type="button" class="mini-btn btn-primary" id="btn-crear-proyecto">${I18N.t("app.mostrarCine.crear")}</button>
        <div class="npp-animacion hidden" id="npp-animacion">
          <label for="npp-estilo-desc">${I18N.t("app.mostrarCine.descripcion_del_estilo_corta_en")}</label>
          <textarea id="npp-estilo-desc" placeholder="${I18N.t("app.mostrarCine.ej_2d_flat_cartoon_thick")}"></textarea>
          <label for="npp-estilo-fotos">${I18N.t("app.mostrarCine.imagenes_de_referencia_de_estilo")}</label>
          <input type="file" id="npp-estilo-fotos" accept="image/*" multiple>
          <div class="npp-estilo-prev" id="npp-estilo-prev"></div>
          <p class="ayuda-campo">${I18N.t("app.mostrarCine.la_descripcion_se_antepone_a")}</p>
        </div>
        <span class="estado-linea" id="nuevo-proyecto-estado"></span>
      </div>
      <div class="modo-toggle">
        <button type="button" class="tab-btn ${cineModo === "plano" ? "active" : ""}" data-modo="plano">${I18N.t("app.mostrarCine.plano_unico")}</button>
        <button type="button" class="tab-btn ${cineModo === "guion" ? "active" : ""}" data-modo="guion">${I18N.t("app.mostrarCine.guion_a_storyboard")}</button>
        <button type="button" class="tab-btn ${cineModo === "storyboard" ? "active" : ""}" data-modo="storyboard">${I18N.t("app.mostrarCine.json_avanzado")}</button>
      </div>
    </div>
    <div id="cine-panel"></div>
    <div id="cine-galeria"></div>`;

  document.getElementById("btn-nuevo-proyecto").addEventListener("click", () => {
    document.getElementById("nuevo-proyecto-panel").classList.toggle("hidden");
  });
  document.getElementById("btn-crear-proyecto").addEventListener("click", crearProyectoNuevo);
  document.getElementById("npp-tipo-seg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tipo]");
    if (!btn) return;
    document.querySelectorAll("#npp-tipo-seg [data-tipo]").forEach((b) => b.classList.toggle("active", b === btn));
    document.getElementById("npp-animacion").classList.toggle("hidden", btn.dataset.tipo !== "animacion");
  });
  document.getElementById("btn-editar-estilo").addEventListener("click", abrirEditorEstilo);
  document.getElementById("btn-enviar-montaje-cabecera").addEventListener("click", async (ev) => {
    const b = ev.currentTarget;
    if (!cineProyecto || cineProyecto === PROYECTO_SUELTOS) return;
    b.disabled = true;
    try { await Dialogos.enviarAMontaje(cineProyecto); } catch (err) { avisar(err.message); } finally { b.disabled = false; }
  });
  document.getElementById("ee-cancelar").addEventListener("click", () => document.getElementById("estilo-editor").classList.add("hidden"));
  document.getElementById("ee-guardar").addEventListener("click", guardarEditorEstilo);
  document.getElementById("ee-tipo-seg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tipo]");
    if (!btn) return;
    document.querySelectorAll("#ee-tipo-seg [data-tipo]").forEach((b) => b.classList.toggle("active", b === btn));
    document.getElementById("ee-animacion").classList.toggle("hidden", btn.dataset.tipo !== "animacion");
  });
  document.getElementById("ee-fotos").addEventListener("change", (e) => {
    document.getElementById("ee-prev").innerHTML = [...e.target.files].slice(0, 3)
      .map((f) => `<img src="${URL.createObjectURL(f)}" alt="${escapeHtml(f.name)}" title="${escapeHtml(f.name)}">`).join("");
  });
  document.getElementById("npp-estilo-fotos").addEventListener("change", (e) => {
    const prev = document.getElementById("npp-estilo-prev");
    prev.innerHTML = [...e.target.files].slice(0, 3).map((f) => `<img src="${URL.createObjectURL(f)}" alt="${escapeHtml(f.name)}" title="${escapeHtml(f.name)}">`).join("");
  });

  document.getElementById("btn-sin-proyecto").addEventListener("click", () => {
    cineProyecto = PROYECTO_SUELTOS;
    document.getElementById("cine-proyecto-select").value = "";
    actualizarProyectoActualInfo();
    cargarGaleriaCine();
  });

  document.getElementById("cine-proyecto-select").addEventListener("change", (e) => {
    if (!e.target.value) return;
    cineProyecto = e.target.value;
    fijarRutaDe("cine", ["cine", cineModo, cineProyecto]);
    actualizarProyectoActualInfo();
    cargarGaleriaCine();
  });

  let pestanaPulsada = false;
  document.querySelectorAll(".modo-toggle .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      pestanaPulsada = true;
      const veniaDeMontaje = cineModo === "montaje";
      cineModo = btn.dataset.modo;
      fijarRutaDe("cine", ["cine", cineModo, cineProyecto]);
      document.querySelectorAll(".modo-toggle .tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderPanelCine();
      if (veniaDeMontaje) cargarGaleriaCine();
    });
  });

  CinePasos.montar();      // 1.33.7: barra de pasos, botón principal y ⚙
  await cargarSelectorProyectos();
  if (token !== mostrarCineToken) return;
  // Si se pulso una pestaña mientras cargaban los proyectos, su panel ya esta
  // pintado (y quiza con texto escrito): no se vuelve a pintar encima.
  if (!pestanaPulsada) renderPanelCine();
  cargarGaleriaCine();
}

async function cargarSelectorProyectos() {
  let proyectos = [];
  try {
    proyectos = await fetchJson("/api/proyectos");
  } catch (err) { /* ignorar, selector queda vacio */ }
  proyectosCache = proyectos;
  proyectosCacheCargado = true;

  const select = document.getElementById("cine-proyecto-select");
  if (!select) return;
  select.innerHTML = `<option value="" disabled ${cineProyecto && cineProyecto !== PROYECTO_SUELTOS ? "" : "selected"}>${I18N.t("app.cargarSelectorProyectos.elegir_proyecto_existente")}</option>` +
    proyectos.map((p) => `<option value="${escapeHtml(p.proyecto)}" ${p.proyecto === cineProyecto ? "selected" : ""}>${escapeHtml(p.proyecto)} (${p.ok ?? 0}/${p.total ?? 0})${p.tipo === "animacion" ? (" " + I18N.t("app.cargarSelectorProyectos.animacion") + "") : ""}</option>`).join("");

  if (!cineProyecto) {
    if (proyectos.length) {
      const masReciente = [...proyectos].sort((a, b) => (b.actualizado || "").localeCompare(a.actualizado || ""))[0];
      cineProyecto = masReciente.proyecto;
      select.value = cineProyecto;
    } else {
      cineProyecto = PROYECTO_SUELTOS;
    }
  }
  actualizarProyectoActualInfo();
}

// Chip con el estilo activo del proyecto ("IMAGEN REAL" o "ANIMACIÓN" con su
// descripcion y sus imagenes de referencia), para verlo de un vistazo.
let estiloProyectoActual = null; // ultima respuesta de GET /api/proyectos/{p}/estilo

async function actualizarEstiloChip() {
  const chip = document.getElementById("proyecto-estilo-chip");
  const btnEditar = document.getElementById("btn-editar-estilo");
  if (!chip) return;
  const btnMontaje = document.getElementById("btn-enviar-montaje-cabecera");
  btnMontaje?.classList.toggle("hidden", !cineProyecto || cineProyecto === PROYECTO_SUELTOS);
  if (!cineProyecto || cineProyecto === PROYECTO_SUELTOS) {
    chip.classList.add("hidden");
    btnEditar?.classList.add("hidden");
    document.getElementById("estilo-editor")?.classList.add("hidden");
    estiloProyectoActual = null;
    return;
  }
  let d;
  try {
    d = await fetchJson(`/api/proyectos/${encodeURIComponent(cineProyecto)}/estilo`);
  } catch (err) {
    chip.classList.add("hidden");
    btnEditar?.classList.add("hidden");
    estiloProyectoActual = null;
    return;
  }
  estiloProyectoActual = d;
  btnEditar?.classList.remove("hidden");
  chip.classList.remove("hidden");
  if (d.tipo !== "animacion") {
    chip.className = "estilo-chip";
    chip.title = I18N.t("app.actualizarEstiloChip.proyecto_de_imagen_real_sin");
    chip.innerHTML = `<span class="estilo-tag estilo-tag-real">${I18N.t("app.actualizarEstiloChip.imagen_real")}</span>`;
    return;
  }
  const avisos = d.avisos || [];
  chip.className = "estilo-chip estilo-chip-anim";
  chip.title = I18N.t("app.actualizarEstiloChip.estilo_de_animacion_se_antepone", { descripcion: d.descripcion, length: d.refs.length })
    + (avisos.length ? ("\n\n" + I18N.t("app.actualizarEstiloChip.aviso", { v: avisos.join(" ") }) + "") : "");
  chip.innerHTML = `<span class="estilo-tag">${I18N.t("app.actualizarEstiloChip.animacion")}</span>`
    + `<span class="estilo-desc">${escapeHtml(d.descripcion)}</span>`
    + `<span class="estilo-refs">${d.refs.map((u) => `<img src="${u}" alt="${I18N.t("app.actualizarEstiloChip.referencia_de_estilo")}">`).join("")}</span>`
    + (avisos.length ? `<span class="etq-aviso" title="${escapeHtml(avisos.join(" "))}">${I18N.t("app.actualizarEstiloChip.aviso_2")}</span>` : "");
}

// Editor del estilo de un proyecto ya creado (boton "Editar estilo"): cambia
// tipo, descripcion y, si se eligen, las imagenes de referencia. Solo afecta a
// las proximas generaciones.
function abrirEditorEstilo() {
  const panel = document.getElementById("estilo-editor");
  const d = estiloProyectoActual;
  if (!panel || !d) return;
  if (!panel.classList.contains("hidden")) {
    panel.classList.add("hidden");
    return;
  }
  document.getElementById("nuevo-proyecto-panel")?.classList.add("hidden");
  document.querySelectorAll("#ee-tipo-seg [data-tipo]").forEach((b) => b.classList.toggle("active", b.dataset.tipo === d.tipo));
  document.getElementById("ee-animacion").classList.toggle("hidden", d.tipo !== "animacion");
  document.getElementById("ee-desc").value = d.descripcion || "";
  document.getElementById("ee-actuales").innerHTML = d.refs.length
    ? d.refs.map((u) => `<img src="${u}" alt="${I18N.t("app.abrirEditorEstilo.referencia_de_estilo")}">`).join("")
    : `<span class="ayuda-campo">${I18N.t("app.abrirEditorEstilo.este_proyecto_todavia_no_tiene")}</span>`;
  document.getElementById("ee-fotos").value = "";
  document.getElementById("ee-prev").innerHTML = "";
  document.getElementById("ee-estado").textContent = "";
  panel.classList.remove("hidden");
}

async function guardarEditorEstilo() {
  const estadoEl = document.getElementById("ee-estado");
  const d = estiloProyectoActual;
  if (!d || !cineProyecto) return;
  const tipo = document.querySelector("#ee-tipo-seg .active")?.dataset.tipo || "real";
  const descripcion = document.getElementById("ee-desc").value.trim();
  const fotos = [...document.getElementById("ee-fotos").files];
  if (tipo === "animacion") {
    if (!descripcion) {
      estadoEl.textContent = I18N.t("app.guardarEditorEstilo.escribe_una_descripcion_corta_del");
      return;
    }
    if (fotos.length > 3) {
      estadoEl.textContent = I18N.t("app.guardarEditorEstilo.elige_como_maximo_3_imagenes");
      return;
    }
    if (!fotos.length && !d.refs.length) {
      estadoEl.textContent = I18N.t("app.guardarEditorEstilo.adjunta_de_1_a_3");
      return;
    }
  }
  const fd = new FormData();
  fd.append("tipo", tipo);
  fd.append("descripcion", descripcion);
  fotos.forEach((f) => fd.append("fotos", f));
  estadoEl.textContent = I18N.t("app.guardarEditorEstilo.guardando");
  try {
    const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/estilo`, { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.guardarEditorEstilo.http", { status: r.status }));
    document.getElementById("estilo-editor").classList.add("hidden");
    await actualizarEstiloChip();
    await cargarSelectorProyectos();
  } catch (err) {
    estadoEl.textContent = I18N.t("app.guardarEditorEstilo.error", { message: err.message });
  }
}

function actualizarProyectoActualInfo() {
  actualizarEstiloChip();
  refrescarProyectoFijo();
  // JSON (avanzado) muestra el storyboard del proyecto abierto: al cambiar de
  // proyecto se vuelve a cargar (si no, se guardaria el JSON de otro).
  if (cineModo === "storyboard" && document.getElementById("storyboard-json") && storyboardProyectoRender !== proyectoActivoCine()) {
    renderPanelCine();
  }
  const info = document.getElementById("proyecto-actual-info");
  if (!info) return;
  if (cineProyecto === PROYECTO_SUELTOS) {
    info.textContent = I18N.t("app.actualizarProyectoActualInfo.proyecto_actual_planos_sueltos_sin");
  } else {
    const p = proyectosCache.find((x) => x.proyecto === cineProyecto);
    info.textContent = p
      ? I18N.t("app.actualizarProyectoActualInfo.proyecto_actual_ok", { proyecto: p.proyecto, v: p.ok ?? 0, v2: p.total ?? 0 })
      : I18N.t("app.actualizarProyectoActualInfo.proyecto_actual", { cineProyecto: cineProyecto });
  }
}

async function crearProyectoNuevo() {
  const nombreEl = document.getElementById("nuevo-proyecto-nombre");
  const estadoEl = document.getElementById("nuevo-proyecto-estado");
  const nombre = nombreEl.value.trim();
  if (!nombre) {
    estadoEl.textContent = I18N.t("app.crearProyectoNuevo.escribe_un_nombre");
    return;
  }
  const orientacion = document.getElementById("nuevo-proyecto-orientacion")?.value || "16:9";
  // Tipo de proyecto: "Animación" exige descripcion de estilo y de 1 a 3
  // imagenes de referencia -- se valida ANTES de crear nada.
  const esAnimacion = document.querySelector("#npp-tipo-seg .active")?.dataset.tipo === "animacion";
  const descEstilo = document.getElementById("npp-estilo-desc")?.value.trim() || "";
  const fotosEstilo = [...(document.getElementById("npp-estilo-fotos")?.files || [])];
  if (esAnimacion) {
    if (!descEstilo) {
      estadoEl.textContent = I18N.t("app.crearProyectoNuevo.escribe_una_descripcion_corta_del");
      return;
    }
    if (fotosEstilo.length < 1 || fotosEstilo.length > 3) {
      estadoEl.textContent = I18N.t("app.crearProyectoNuevo.adjunta_de_1_a_3");
      return;
    }
  }
  estadoEl.textContent = I18N.t("app.crearProyectoNuevo.creando");
  try {
    const r = await fetch("/api/proyectos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proyecto: nombre, orientacion }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.crearProyectoNuevo.http", { status: r.status }));
    cineProyecto = data.proyecto;

    let avisoEstilo = "";
    if (esAnimacion) {
      const fd = new FormData();
      fd.append("tipo", "animacion");
      fd.append("descripcion", descEstilo);
      fotosEstilo.forEach((f) => fd.append("fotos", f));
      try {
        const re = await fetch(`/api/proyectos/${encodeURIComponent(data.proyecto)}/estilo`, { method: "POST", body: fd });
        const de = await re.json();
        if (!re.ok) throw new Error(de.detail || I18N.t("app.crearProyectoNuevo.http", { status: re.status }));
      } catch (errEstilo) {
        avisoEstilo = I18N.t("app.crearProyectoNuevo.el_proyecto_se_creo_pero", { message: errEstilo.message });
      }
    }

    estadoEl.textContent = avisoEstilo ? I18N.t("app.crearProyectoNuevo.error", { avisoEstilo: avisoEstilo }) : I18N.t("app.crearProyectoNuevo.creado");
    nombreEl.value = "";
    if (!avisoEstilo) {
      document.getElementById("nuevo-proyecto-panel").classList.add("hidden");
      document.getElementById("npp-estilo-desc").value = "";
      document.getElementById("npp-estilo-fotos").value = "";
      document.getElementById("npp-estilo-prev").innerHTML = "";
    }
    await cargarSelectorProyectos();
    cargarGaleriaCine();
    if (cineModo === "storyboard" && storyboardProyectoRender !== proyectoActivoCine()) renderPanelCine();
  } catch (err) {
    estadoEl.textContent = I18N.t("app.crearProyectoNuevo.error_2", { message: err.message });
  }
}

// Cambia SOLO el campo "orientacion" de un proyecto ya guardado -- $0, cero
// fal, no toca ninguna toma existente (ver PUT /api/proyectos/{p}/orientacion).
// Solo afecta lo que se genere de ahora en mas.
async function cambiarOrientacionProyecto(nuevaOrientacion) {
  const estadoEl = document.getElementById("orientacion-proyecto-estado");
  if (estadoEl) estadoEl.textContent = I18N.t("app.cambiarOrientacionProyecto.guardando");
  try {
    const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/orientacion`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orientacion: nuevaOrientacion }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.cambiarOrientacionProyecto.http", { status: r.status }));
    avisarOrigenGuardado(data);
    await cargarSelectorProyectos();
    cargarGaleriaCine();
  } catch (err) {
    if (estadoEl) estadoEl.textContent = I18N.t("app.cambiarOrientacionProyecto.error", { message: err.message });
  }
}

function renderPanelCine() {
  if (!document.getElementById("cine-panel")) return;  // se salió de Cine mientras cargaba (carrera con la navegación)
  if (cineModo === "plano") {
    renderModoPlanoUnico();
  } else if (cineModo === "guion") {
    renderModoGuion();
  } else if (cineModo === "montaje") {
    const panel = document.getElementById("cine-panel");
    panel.dataset.montajeProyecto = String(cineProyecto || "");
    document.getElementById("cine-galeria").innerHTML = "";
    Montaje.montar(panel, cineProyecto);
  } else {
    renderModoGuionCompleto();
  }
}

async function renderModoPlanoUnico() {
  const panel = document.getElementById("cine-panel");
  panel.innerHTML = `
    <div class="cine-form">
      <label>${I18N.t("app.renderModoPlanoUnico.prompt_de_accion")}</label>
      <textarea id="plano-prompt" placeholder="${I18N.t("app.renderModoPlanoUnico.descripcion_de_la_accion_en")}"></textarea>

      <label>${I18N.t("app.renderModoPlanoUnico.personajes")}</label>
      <div id="plano-personajes" data-elementos="personajes" data-multiple></div>

      <label>${I18N.t("app.renderModoPlanoUnico.ubicacion")}</label>
      <select id="plano-ubicacion-select" data-elementos="ubicaciones" data-sin-selector data-boton="${I18N.t("app.planoCardHtml.elegir_ubicacion")}"><option value="">${I18N.t("app.renderModoPlanoUnico.texto_libre_sin_ubicacion_fija")}</option></select>
      <textarea id="plano-ubicacion-texto" placeholder="${I18N.t("app.renderModoPlanoUnico.descripcion_libre_de_la_ubicacion")}"></textarea>

      <label>${I18N.t("app.renderModoPlanoUnico.props_opcional")}</label>
      <div id="plano-props" data-elementos="props" data-multiple></div>

      <label>${I18N.t("app.renderModoPlanoUnico.lente")}</label>
      <select id="plano-lente-select"></select>

      <label>${I18N.t("app.renderModoPlanoUnico.modelo_de_imagen")}</label>
      <select id="plano-modelo-select" title="${I18N.t("app.renderModoPlanoUnico.modelo_de_imagen_para_este")}">${opcionesModeloImagenCineHtml(MODELO_SEEDREAM_ID)}</select>${hgExtrasHtml("imagen")}

      <button type="button" class="mini-btn btn-gasto" id="btn-generar-plano">${botonCosteHtml(I18N.t("app.renderModoPlanoUnico.generar_plano"), PRECIO_IMAGEN_SEEDREAM)}</button>
      <button type="button" class="mini-btn btn-ver-prompt" id="btn-ver-prompt-plano-unico">${I18N.t("app.renderModoPlanoUnico.ver_editar_prompt")}</button>
      ${panelPromptHtml("plano-unico")}
      <p class="estado-linea" id="plano-estado"></p>
    </div>
    <div id="plano-resultado"></div>`;

  const [personajesList, ubicacionesList, propsList, lentes] = await Promise.all([
    fetchJson("/api/personajes"),
    fetchJson("/api/ubicaciones"),
    fetchJson("/api/props"),
    obtenerLentes(),
  ]);

  // Si mientras se cargaban los datos el usuario cambio de pestaña, este
  // formulario ya no esta en la pagina: no hay nada que rellenar.
  if (!document.getElementById("plano-personajes")) return;
  // Personajes y props: selector de elementos (static/elementos.js).

  const selectUbi = document.getElementById("plano-ubicacion-select");
  selectUbi.innerHTML += ubicacionesList
    .map((u) => `<option value="${escapeHtml(u.nombre)}">${escapeHtml(u.nombre)}</option>`)
    .join("");

  document.getElementById("plano-lente-select").innerHTML = opcionesLentesHtml(lentes, null, I18N.t("app.renderModoPlanoUnico.por_defecto"));

  // Costo del boton segun el modelo elegido -- mismo mecanismo que
  // manejarInputCostoEstimado en la galeria, pero este panel vive fuera de
  // #escenas-cont asi que tiene su propio listener directo.
  document.getElementById("plano-modelo-select").addEventListener("change", (e) => {
    actualizarCostePlanoUnico();
  });
  // GPT Image cobra cada referencia: el coste cambia al elegir personajes/props/ubicacion.
  ["plano-personajes", "plano-props", "plano-ubicacion-select"].forEach((id) =>
    document.getElementById(id)?.addEventListener("change", () => {
      actualizarCostePlanoUnico();
      limitarRefsPlano(document.getElementById("plano-modelo-select")?.value, document.querySelector(".cine-form"));
    }));
  document.getElementById("plano-modelo-select")?.addEventListener("change", (e) =>
    limitarRefsPlano(e.target.value, document.querySelector(".cine-form")));

  document.getElementById("btn-generar-plano").addEventListener("click", generarPlanoUnico);
  document.getElementById("btn-ver-prompt-plano-unico").addEventListener("click", () =>
    alternarPanelPrompt(document.querySelector('[data-prompt-panel="plano-unico"]'), {
      url: "/api/cine/plano/prompt",
      body: cuerpoPlanoUnico,
      aplicar: (campo, valor) => {
        document.getElementById("plano-prompt").value = valor;
        return I18N.t("app.aplicar.aplicado_al_prompt_del_formulario_2");
      },
    }));
}

// Cuerpo de "Plano unico" con lo que hay en su formulario (envio y vista previa).
function cuerpoPlanoUnico() {
  const ubicacionSel = document.getElementById("plano-ubicacion-select").value;
  const ubicacionTexto = document.getElementById("plano-ubicacion-texto").value.trim();
  return {
    personajes: [...document.querySelectorAll("#plano-personajes .miniatura-select.seleccionado")].map((el) => el.dataset.nombre),
    prompt: document.getElementById("plano-prompt").value.trim(),
    props: [...document.querySelectorAll("#plano-props .miniatura-select.seleccionado")].map((el) => el.dataset.nombre),
    ubicacion: ubicacionSel || null,
    ubicacion_descripcion: ubicacionSel ? null : (ubicacionTexto || null),
    lente: document.getElementById("plano-lente-select").value || null,
    proyecto: cineProyecto || PROYECTO_SUELTOS,
    modelo: document.getElementById("plano-modelo-select")?.value || MODELO_SEEDREAM_ID,
    parametros_hg: hgExtrasDe(document.getElementById("plano-modelo-select")),
  };
}

async function generarPlanoUnico() {
  const cuerpo = cuerpoPlanoUnico();
  const { prompt, modelo, proyecto } = cuerpo;
  const estadoEl = document.getElementById("plano-estado");
  const boton = document.getElementById("btn-generar-plano");
  const panelPrompt = document.querySelector('[data-prompt-panel="plano-unico"]');
  const promptEditado = promptEditadoDe(panelPrompt);

  if (!prompt) {
    estadoEl.textContent = I18N.t("app.generarPlanoUnico.escribe_un_prompt_de_accion");
    return;
  }

  if (boton.disabled) return;
  const costePlanoUnico = costePlanoUnicoForm(modelo);
  boton.disabled = true;  // antes del dialogo: por debajo del umbral no hay dialogo
  if (!await confirmarGasto(I18N.t("app.generarPlanoUnico.generar_el_plano_con", { modelo: etiquetaModeloImagen(modelo), v: promptEditado ? (" " + I18N.t("app.generarPlanoUnico.con_el_prompt_editado") + "") : "", costePlanoUnico: textoCosteGasto(costePlanoUnico) }), costePlanoUnico)) {
    boton.disabled = false;
    return;
  }
  estadoEl.textContent = I18N.t("app.generarPlanoUnico.enviando");
  let data;
  try {
    const r = await fetch("/api/cine/plano", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...cuerpo, prompt_editado: promptEditado }),
    });
    data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.generarPlanoUnico.http", { status: r.status }));
  } catch (err) {
    estadoEl.textContent = I18N.t("app.generarPlanoUnico.error", { message: err.message });
    boton.disabled = false;
    return;
  }

  // Job aceptado -- no bloquea mas. Solo se limpia el prompt; personajes/
  // ubicacion/lente/props quedan listos para el siguiente plano suelto.
  document.getElementById("plano-prompt").value = "";
  vaciarPanelPrompt(panelPrompt);  // la edicion era para esa toma
  estadoEl.textContent = "";
  boton.disabled = false;

  esperarJob(data.job_id, I18N.t("app.generarPlanoUnico.plano_unico", { proyecto: proyecto }))
    .then(async (job) => {
      // UI-SEEDREAM-NULL: si el usuario ya está en otra sección, el plano ya se guardó: se avisa y no se toca una pantalla que no existe.
      if (!document.getElementById("plano-resultado")) {
        avisoBreve(I18N.t("app.generarPlanoUnico.plano_listo_en_otra_vista", { proyecto: proyecto }));
        return;
      }
      mostrarResultadoPlano(job.resultado, proyecto);
      cineProyecto = proyecto;
      await cargarSelectorProyectos();
      cargarGaleriaCine();
    })
    .catch((err) => {
      avisar(I18N.t("app.generarPlanoUnico.error_al_generar_el_plano", { message: err.message }));
    });
}

// Cada plano suelto que termina suma su propia tarjeta (mas reciente
// arriba) en vez de reemplazar la anterior -- asi lanzar varios planos
// sueltos seguidos, sin esperar a que el primero termine, no hace
// desaparecer su resultado cuando llega el del segundo. Los controles de
// cada tarjeta se escopan con querySelector sobre la propia tarjeta (no
// ids globales) para que puedan convivir varias a la vez.
function mostrarResultadoPlano(plano, proyecto) {
  const cont = document.getElementById("plano-resultado");
  if (!cont) return;   // la pantalla de Cine ya no está (se navegó mientras se generaba)
  const tomaActual = plano.tomas[plano.tomas.length - 1];
  const tarjeta = document.createElement("div");
  tarjeta.className = "card resultado-plano";
  tarjeta.innerHTML = `
    <img class="card-thumb lightbox-trigger" data-lightbox-url="${plano.imagen_url}" data-lightbox-tipo="imagen" src="${plano.imagen_url}">
    <div class="card-body">
      <p class="card-desc">${escapeHtml(plano.prompt_final || plano.prompt || "")}</p>
      <div class="animar-panel">
        <textarea class="campo-resultado-movimiento" placeholder="${I18N.t("app.mostrarResultadoPlano.prompt_de_movimiento_en_ingles")}"></textarea>
        <select class="campo-resultado-modelo">${opcionesModeloVideoHtml(MODELO_VIDEO_DEF)}</select>
        <input class="campo-resultado-duracion" value="5" placeholder='segundos o "auto"'>
        <span class="costo-estimado campo-resultado-costo"></span>
        <select class="campo-resultado-resolucion"></select>
        <button type="button" class="mini-btn btn-gasto campo-resultado-animar">${I18N.t("app.mostrarResultadoPlano.animar")}</button>
        <p class="estado-linea campo-resultado-estado"></p>
      </div>
    </div>`;
  cont.prepend(tarjeta);

  const selectResultadoResolucion = tarjeta.querySelector(".campo-resultado-resolucion");
  const actualizarCostoResultado = () => {
    tarjeta.querySelector(".campo-resultado-costo").textContent = costoEstimadoTexto(
      tarjeta.querySelector(".campo-resultado-modelo").value,
      tarjeta.querySelector(".campo-resultado-duracion").value,
      selectResultadoResolucion.value
    );
  };
  tarjeta.querySelector(".campo-resultado-modelo").addEventListener("change", () => {
    actualizarSelectResolucion(selectResultadoResolucion, tarjeta.querySelector(".campo-resultado-modelo").value);
    actualizarCostoResultado();
  });
  selectResultadoResolucion.addEventListener("change", actualizarCostoResultado);
  tarjeta.querySelector(".campo-resultado-duracion").addEventListener("input", actualizarCostoResultado);
  actualizarSelectResolucion(selectResultadoResolucion, tarjeta.querySelector(".campo-resultado-modelo").value);
  actualizarCostoResultado();

  tarjeta.querySelector(".campo-resultado-animar").addEventListener("click", async () => {
    const movimiento = tarjeta.querySelector(".campo-resultado-movimiento").value.trim();
    const estadoEl = tarjeta.querySelector(".campo-resultado-estado");
    if (!movimiento) {
      estadoEl.textContent = I18N.t("app.mostrarResultadoPlano.escribe_un_prompt_de_movimiento");
      return;
    }
    // QA A3: confirmacion con coste y boton desactivado mientras envia.
    const modeloRes = tarjeta.querySelector(".campo-resultado-modelo").value;
    const duracionRes = tarjeta.querySelector(".campo-resultado-duracion").value;
    const resolucionRes = tarjeta.querySelector(".campo-resultado-resolucion").value;
    const costeRes = costeVideoEstimado(modeloRes, parseDuracion(duracionRes), resolucionRes);
    if (!await confirmarGasto(I18N.t("app.mostrarResultadoPlano.animar_este_plano_con_s", { modeloRes: modeloRes, duracionRes: duracionRes, resolucionRes: resolucionRes, costeRes: textoCosteGasto(costeRes) }), costeRes)) return;
    const botonAnimarRes = tarjeta.querySelector(".campo-resultado-animar");
    botonAnimarRes.disabled = true;
    estadoEl.textContent = I18N.t("app.mostrarResultadoPlano.lanzando");
    try {
      const r = await fetch("/api/video/animar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imagen: tomaActual.imagen,
          prompt_movimiento: movimiento,
          modelo: tarjeta.querySelector(".campo-resultado-modelo").value,
          duracion: parseDuracion(tarjeta.querySelector(".campo-resultado-duracion").value),
          resolucion: tarjeta.querySelector(".campo-resultado-resolucion").value,
          proyecto,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.mostrarResultadoPlano.http", { status: r.status }));
      estadoEl.textContent = I18N.t("app.mostrarResultadoPlano.procesando");
      const job = await esperarJob(data.job_id, I18N.t("app.mostrarResultadoPlano.animar_resultado", { proyecto: proyecto }));
      estadoEl.textContent = "";
      const videoEl = document.createElement("video");
      videoEl.className = "plano-video lightbox-trigger";
      videoEl.controls = true;
      videoEl.src = job.resultado.video_url;
      videoEl.dataset.lightboxUrl = job.resultado.video_url;
      videoEl.dataset.lightboxTipo = "video";
      tarjeta.querySelector(".card-body").appendChild(videoEl);
    } catch (err) {
      estadoEl.textContent = I18N.t("app.mostrarResultadoPlano.error", { message: err.message });
    } finally {
      botonAnimarRes.disabled = false;
    }
  });
}

// ──────────────────────────────────────────────
// Panel "Configuracion cinematografica" (Facil/Pro), dentro de Guion ->
// Secuencia, ANTES de generar el JSON. El vocabulario vive aca (no en un
// archivo aparte a proposito): todo en ingles, tal cual se inyecta en el
// look de cada escena via cine_config en POST /api/guion_a_json (ver
// _aplicar_config_cinematografica en app.py). Este panel no toca
// cine.py/secuencia_cine.py/video.py -- solo arma texto que el backend
// concatena en las 4 claves fijas de look que cine.py ya sabe leer.
// ──────────────────────────────────────────────

const CINE_CATEGORIAS_ESCENA = [
  ["camara", I18N.t("app.CINE_CATEGORIAS_ESCENA.camara"), [
    "ARRI Alexa 35", "ARRI Alexa Mini LF", "ARRI Alexa 65", "RED V-Raptor 8K", "Sony Venice 2",
    "Panavision DXL2", "Sony FX3", "Canon C300", "Nikon Z8", "Fujifilm GFX", "Leica SL",
    "Panasonic Lumix S1", "Hasselblad X2D", "Phase One XF", "16mm film", "35mm film", "65mm IMAX", "Super 8",
  ]],
  ["lente", I18N.t("app.CINE_CATEGORIAS_ESCENA.lente"), [
    "Cooke S7/i (warm)", "Zeiss Supreme Prime", "Zeiss Master Prime (clinical)", "ARRI Signature Prime",
    "Leitz Summilux-C", "Panavision C-Series anamorphic", "Cooke Anamorphic/i", "Kowa anamorphic (blue flares)",
    "Canon K35 (vintage)", "Helios 44-2 (swirly bokeh)", /* i18n-no */ "Angénieux zoom", "Petzval (swirly bokeh)",
  ]],
  ["stock", I18N.t("app.CINE_CATEGORIAS_ESCENA.stock_pelicula"), [
    "Kodak Vision3 500T", "Kodak Portra", "CineStill 800T", "Fujifilm Eterna", "Fuji Velvia",
    "Ektachrome", "Ilford HP5 B&W", "Kodak Tri-X B&W", "clean digital",
  ]],
  ["aspect", I18N.t("app.CINE_CATEGORIAS_ESCENA.aspect_ratio"), [
    "2.39:1 anamorphic scope", "1.85:1 flat", "16:9", "4:3 Academy", "1.66:1", "2.76:1 Ultra Panavision", "9:16 vertical",
  ]],
  ["iluminacion", I18N.t("app.CINE_CATEGORIAS_ESCENA.iluminacion_esquema"), [
    "Rembrandt lighting", "chiaroscuro", "high-key", "low-key", "motivated practical", "hard sidelight",
    "soft toplight", "neon practicals", "firelight", "silhouette backlight",
  ]],
  ["hora", I18N.t("app.CINE_CATEGORIAS_ESCENA.hora_calidad_de_luz"), [
    "golden hour", "blue hour", "harsh noon", "overcast soft", "night interior tungsten",
    "night exterior sodium vapor", "dawn", "moonlight",
  ]],
  ["grade", I18N.t("app.CINE_CATEGORIAS_ESCENA.grade_color"), [
    "Kodak 2383 print emulation", "teal & orange", "bleach bypass", "desaturated Nordic",
    "Fujifilm Eterna grade", "Technicolor 3-strip", "high-contrast noir B&W", "warm sepia",
  ]],
  ["paleta", I18N.t("app.CINE_CATEGORIAS_ESCENA.paleta"), [
    "warm amber", "cold blue", "monochromatic red", "pastel", "earthy naturals", "high-saturation", "muted desaturated",
  ]],
  ["atmosfera", I18N.t("app.CINE_CATEGORIAS_ESCENA.atmosfera"), [
    "atmospheric haze", "fog", "volumetric god rays", "smoke", "dust particles in air", "rain",
    "wet reflective surfaces", "clear",
  ]],
  ["epoca", I18N.t("app.CINE_CATEGORIAS_ESCENA.epoca"), [
    "1950s Technicolor", "1970s New Hollywood", "1980s neon", "1990s film", "contemporary digital", "retro-futuristic",
  ]],
  ["estilo", I18N.t("app.CINE_CATEGORIAS_ESCENA.estilo_referencia"), [
    "Deakins naturalism", "Wong Kar-wai neon", "Fincher clean darkness", "Villeneuve scale",
    "A24 muted realism", /* i18n-no */ "Gaspar Noé strobing",
  ]],
];

const CINE_CATEGORIAS_PLANO = [
  ["encuadre", I18N.t("app.CINE_CATEGORIAS_PLANO.encuadre_tipo_de_plano"), [
    "extreme wide establishing", "wide", "medium", "medium close-up", "close-up", "extreme close-up",
    "over-the-shoulder", "two-shot", "Dutch angle", "low angle", "high angle", "overhead top-down", "POV",
  ]],
  ["filtro", I18N.t("app.CINE_CATEGORIAS_PLANO.filtro_optico"), [
    "Tiffen Black Pro-Mist 1/4", "Tiffen Black Pro-Mist 1/8", "Tiffen Glimmerglass", "Moment CineBloom",
    "Schneider Hollywood Black Magic", "split diopter", "polarizer", "graduated ND", "star filter",
  ]],
  ["focal", I18N.t("app.CINE_CATEGORIAS_PLANO.focal_override"), ["14mm", "18mm", "24mm", "35mm", "50mm", "85mm", "135mm"]],
  ["dof", I18N.t("app.CINE_CATEGORIAS_PLANO.dof"), ["shallow DoF f/1.4", "deep focus f/11", "bokeh-heavy"]],
  ["grano", I18N.t("app.CINE_CATEGORIAS_PLANO.grano"), ["heavy 35mm grain", "fine grain", "clean digital", "16mm gritty texture", "halation glow"]],
  ["movimiento_camara", I18N.t("app.CINE_CATEGORIAS_PLANO.movimiento_de_camara"), [
    "static tripod", "slow dolly in", "dolly out", "handheld", "Steadicam glide", "crane up",
    "whip pan", "slow push", "orbit", "rack focus",
  ]],
];

// Cada preset "Facil" ya viene desglosado en los mismos slots que el modo
// Pro (asi "Cambiar Facil->Pro precarga los slots con el desglose del
// preset activo"). Categoria no mencionada en el preset = "" (no se toca
// ese subcampo al generar). Texto literal de la especificacion del preset.
const CINE_PRESETS = {
  deakins: {
    label: I18N.t("app.CINE_PRESETS.naturalista_deakins"),
    escena: { camara: "ARRI Alexa 35", lente: "Cooke S7/i lens", stock: "Kodak Vision3 500T", aspect: "1.85:1", iluminacion: "motivated practical lighting", grade: "Kodak 2383 print emulation", paleta: "natural earthy palette" },
    plano: { dof: "deep focus f/8" },
  },
  neo_noir: {
    label: I18N.t("app.CINE_PRESETS.neo_noir"),
    escena: { camara: "ARRI Alexa Mini LF", lente: "Zeiss Master Prime", aspect: "2.39:1 anamorphic", iluminacion: "low-key chiaroscuro lighting", hora: "night interior tungsten", grade: "high-contrast noir grade", paleta: "cold blue palette" },
    plano: { dof: "shallow DoF f/1.4" },
  },
  wong_kar_wai: {
    label: I18N.t("app.CINE_PRESETS.neon_saturado_wong_kar_wai"),
    escena: { camara: "Sony Venice 2", lente: "Panavision C-Series anamorphic", stock: "CineStill 800T", aspect: "2.39:1", iluminacion: "neon practical lighting", grade: "teal & orange grade", paleta: "high-saturation palette", atmosfera: "atmospheric haze" },
    plano: { dof: "bokeh-heavy" },
  },
  villeneuve: {
    label: I18N.t("app.CINE_PRESETS.epico_monumental_villeneuve"),
    escena: { camara: "ARRI Alexa 65", lente: "Panavision anamorphic", aspect: "2.39:1", iluminacion: "hard sidelight", hora: "blue hour", grade: "desaturated grade", paleta: "muted palette", atmosfera: "atmospheric fog" },
    plano: { dof: "deep focus" },
  },
  analogico_16mm: {
    label: I18N.t("app.CINE_PRESETS.film_analogico_16mm"),
    escena: { camara: "16mm film", lente: "vintage Canon K35 lens", stock: "Kodak Vision3", aspect: "1.66:1", hora: "golden hour", grade: "warm sepia grade", paleta: "warm amber palette" },
    plano: { dof: "shallow DoF", grano: "heavy 35mm grain, halation glow" },
  },
  a24: {
    label: I18N.t("app.CINE_PRESETS.realismo_apagado_a24"),
    escena: { camara: "ARRI Alexa 35", lente: "Cooke S7/i", stock: "Fujifilm Eterna", aspect: "1.85:1", iluminacion: "soft toplight", hora: "overcast soft light", grade: "muted desaturated grade", paleta: "natural palette" },
    plano: { filtro: "Tiffen Black Pro-Mist 1/4" },
  },
  fincher: {
    label: I18N.t("app.CINE_PRESETS.thriller_limpio_fincher"),
    escena: { camara: "RED V-Raptor", lente: "Zeiss Master Prime", aspect: "2.39:1", iluminacion: "low-key lighting", grade: "desaturated green grade", paleta: "cold palette" },
    plano: { dof: "deep focus", grano: "clean digital" },
  },
  golden_hour: {
    label: I18N.t("app.CINE_PRESETS.golden_hour_calido"),
    escena: { camara: "ARRI Alexa 35", lente: "Cooke S7/i", stock: "Kodak Portra", aspect: "1.85:1", hora: "golden hour", paleta: "warm amber palette" },
    plano: { filtro: "Tiffen Black Pro-Mist 1/8", dof: "shallow DoF" },
  },
  byn_alto_contraste: {
    label: I18N.t("app.CINE_PRESETS.b_n_alto_contraste"),
    escena: { camara: "35mm film", lente: "Zeiss Master Prime", stock: "Ilford HP5", aspect: "1.33:1 Academy", iluminacion: "hard sidelight", grade: "high-contrast noir B&W" },
    plano: { dof: "deep focus", grano: "fine grain" },
  },
  documental: {
    label: I18N.t("app.CINE_PRESETS.documental_handheld"),
    escena: { camara: "Sony FX3", lente: /* i18n-no */ "Angénieux zoom", aspect: "16:9", iluminacion: "natural light", grade: "neutral grade" },
    plano: { dof: "deep focus", movimiento_camara: "handheld" },
  },
};

// Estado del panel, a nivel de modulo para que persista entre generaciones
// de la misma sesion (no se resetea al re-renderizar el tab ni al volver a
// pulsar "Generar secuencia").
let cineConfigCine = {
  modo: "facil", // "facil" | "pro"
  preset: "",   // 1.33.3: sin preset por defecto; el look sale de cada escena (lo propone la IA) y el preset solo se aplica si la persona lo elige
  escena: _cineSlotsVacios(CINE_CATEGORIAS_ESCENA),
  plano: _cineSlotsVacios(CINE_CATEGORIAS_PLANO),
};

function _cineSlotsVacios(categorias) {
  const o = {};
  categorias.forEach(([key]) => { o[key] = ""; });
  return o;
}

// Config efectiva a mandar al backend: en modo Facil, el desglose del
// preset activo; en modo Pro, los slots tal cual los dejo el usuario.
function resolverConfigCinematografica() {
  if (cineConfigCine.modo === "facil") {
    const preset = CINE_PRESETS[cineConfigCine.preset] || { escena: {}, plano: {} };
    return {
      escena: { ..._cineSlotsVacios(CINE_CATEGORIAS_ESCENA), ...preset.escena },
      plano: { ..._cineSlotsVacios(CINE_CATEGORIAS_PLANO), ...preset.plano },
    };
  }
  return { escena: { ...cineConfigCine.escena }, plano: { ...cineConfigCine.plano } };
}

function renderConfigCinematograficaHtml(nombreProyecto = cineProyecto) {
  // Proyecto de animacion: no hay lentes, pelicula ni emulacion de negativo. El
  // look sale en terminos de paleta, linea y sombreado (guion.SYSTEM_PROMPT_ANIMACION)
  // y esta configuracion no se aplica (el servidor tambien la ignora).
  if (esProyectoAnimacion(nombreProyecto)) {
    return `
      <div class="cine-config-panel" id="cine-config-panel">
        <p class="aviso-box"><span class="etq-aviso">${I18N.t("app.renderConfigCinematograficaHtml.aviso")}</span> ${I18N.t("app.renderConfigCinematograficaHtml.proyecto_de_animacion_el_look")}</p>
      </div>`;
  }
  const modoFacil = cineConfigCine.modo === "facil";
  return `
    <div class="cine-config-panel" id="cine-config-panel">
      <label>${I18N.t("app.renderConfigCinematograficaHtml.configuracion_cinematografica_opcional_se_inyecta")}</label>
      <div class="modo-toggle" id="cine-config-toggle">
        <button type="button" class="tab-btn ${modoFacil ? "active" : ""}" data-config-modo="facil">${I18N.t("app.renderConfigCinematograficaHtml.facil")}</button>
        <button type="button" class="tab-btn ${!modoFacil ? "active" : ""}" data-config-modo="pro">${I18N.t("app.renderConfigCinematograficaHtml.pro")}</button>
      </div>
      <div id="cine-config-facil" class="${modoFacil ? "" : "hidden"}">
        <label>${I18N.t("app.renderConfigCinematograficaHtml.estilo_visual")}</label>
        <select id="cine-config-preset">
          <option value="" ${cineConfigCine.preset === "" ? "selected" : ""}>${I18N.t("app.renderConfigCinematograficaHtml.sin_preset")}</option>
          ${Object.entries(CINE_PRESETS).map(([key, p]) =>
            `<option value="${key}" ${cineConfigCine.preset === key ? "selected" : ""}>${escapeHtml(p.label)}</option>`
          ).join("")}
        </select>
      </div>
      <div id="cine-config-pro" class="${modoFacil ? "hidden" : ""}">
        <p class="cine-config-subtitulo">${I18N.t("app.renderConfigCinematograficaHtml.nivel_escena_aplica_a_todas")}</p>
        <div class="cine-config-grid">
          ${CINE_CATEGORIAS_ESCENA.map(([key, label, opciones]) => _cineSlotHtml("escena", key, label, opciones)).join("")}
        </div>
        <p class="cine-config-subtitulo">${I18N.t("app.renderConfigCinematograficaHtml.textura_de_lente_se_aplica")}</p>
        <div class="cine-config-grid">
          ${_cineCategoriasPorClave(["filtro", "focal", "dof", "grano"]).map(([key, label, opciones]) => _cineSlotHtml("plano", key, label, opciones)).join("")}
        </div>
        <p class="cine-config-subtitulo">${I18N.t("app.renderConfigCinematograficaHtml.encuadre_por_defecto_solo_si")}</p>
        <div class="cine-config-grid">
          ${_cineCategoriasPorClave(["encuadre", "movimiento_camara"]).map(([key, label, opciones]) => _cineSlotHtml("plano", key, label, opciones)).join("")}
        </div>
      </div>
    </div>`;
}

// Reordena/filtra CINE_CATEGORIAS_PLANO por clave, para renderizar el nivel
// plano en dos subgrupos visuales (textura de lente = override global,
// encuadre/movimiento = fallback) sin duplicar la definicion de categorias
// ni tocar el resto de la logica (resolverConfigCinematografica etc. siguen
// operando sobre CINE_CATEGORIAS_PLANO completa, sin importar el agrupado).
function _cineCategoriasPorClave(claves) {
  return claves.map((clave) => CINE_CATEGORIAS_PLANO.find(([key]) => key === clave)).filter(Boolean);
}

function _cineSlotHtml(nivel, key, label, opciones) {
  const estado = nivel === "escena" ? cineConfigCine.escena : cineConfigCine.plano;
  const valor = estado[key] || "";
  const esCustom = valor !== "" && !opciones.includes(valor);
  return `
    <div class="cine-slot">
      <label>${escapeHtml(label)}</label>
      <select data-cine-slot="${key}" data-cine-nivel="${nivel}">
        <option value="">${I18N.t("app._cineSlotHtml.ninguno")}</option>
        ${opciones.map((o) =>
          `<option value="${escapeHtml(o)}" ${!esCustom && valor === o ? "selected" : ""}>${escapeHtml(o)}</option>`
        ).join("")}
        <option value="__custom__" ${esCustom ? "selected" : ""}>${I18N.t("app._cineSlotHtml.custom")}</option>
      </select>
      <input type="text" class="cine-slot-custom ${esCustom ? "" : "hidden"}"
        data-cine-slot-custom="${key}" data-cine-nivel="${nivel}"
        placeholder="${I18N.t("app._cineSlotHtml.texto_libre_en_ingles")}" value="${esCustom ? escapeHtml(valor) : ""}">
    </div>`;
}

function _cinePrecargarProDesdePreset() {
  const preset = CINE_PRESETS[cineConfigCine.preset];
  if (!preset) return;
  CINE_CATEGORIAS_ESCENA.forEach(([key]) => {
    cineConfigCine.escena[key] = preset.escena[key] || "";
  });
  CINE_CATEGORIAS_PLANO.forEach(([key]) => {
    cineConfigCine.plano[key] = preset.plano[key] || "";
  });
}

function bindConfigCinematografica() {
  document.querySelectorAll("#cine-config-toggle .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nuevoModo = btn.dataset.configModo;
      if (nuevoModo === cineConfigCine.modo) return;
      // Facil -> Pro: precarga los slots con el desglose del preset activo,
      // para partir de un preset y ajustar. Pro -> Facil: solo oculta, no
      // borra lo que el usuario haya personalizado en Pro.
      if (nuevoModo === "pro") _cinePrecargarProDesdePreset();
      cineConfigCine.modo = nuevoModo;
      const contenedor = document.getElementById("cine-config-panel");
      if (contenedor) {
        contenedor.outerHTML = renderConfigCinematograficaHtml(document.getElementById("guion-proyecto-nombre")?.value ?? cineProyecto);
        bindConfigCinematografica();
      }
    });
  });

  document.getElementById("cine-config-preset")?.addEventListener("change", (e) => {
    cineConfigCine.preset = e.target.value;
  });

  document.querySelectorAll("[data-cine-slot]").forEach((select) => {
    select.addEventListener("change", (e) => {
      const key = e.target.dataset.cineSlot;
      const nivel = e.target.dataset.cineNivel;
      const estado = nivel === "escena" ? cineConfigCine.escena : cineConfigCine.plano;
      const input = document.querySelector(`[data-cine-slot-custom="${key}"][data-cine-nivel="${nivel}"]`);
      if (e.target.value === "__custom__") {
        estado[key] = input ? input.value : "";
        input?.classList.remove("hidden");
        input?.focus();
      } else {
        estado[key] = e.target.value;
        input?.classList.add("hidden");
      }
    });
  });

  document.querySelectorAll("[data-cine-slot-custom]").forEach((input) => {
    input.addEventListener("input", (e) => {
      const key = e.target.dataset.cineSlotCustom;
      const nivel = e.target.dataset.cineNivel;
      const estado = nivel === "escena" ? cineConfigCine.escena : cineConfigCine.plano;
      estado[key] = e.target.value;
    });
  });
}

// ──────────────────────────────────────────────
// Resolucion de RECURSOS faltantes (personajes, ubicaciones, props):
// componente COMPARTIDO entre Guion->Secuencia y "+ Añadir escena" (los dos
// flujos que generan escenas con el LLM y pueden inventar nombres que no
// existen en el registro). Generalizado por `tipo` (RESOL_TIPO_CONFIG) en
// vez de tres componentes hermanos, porque el flujo es identico para los
// tres -- solo cambia de donde se lee/crea/cachea cada registro. Reusa, SIN
// duplicar logica:
//  - guion.detectar_recursos_faltantes, ya calculado por /api/guion_a_json
//    y por el job de "+ Añadir escena" (campo "faltantes" del resultado)
//  - POST /api/resolver_recursos (ver app.py) para reescribir personajes/
//    ubicacion/props por nombre EXACTO, los tres en una sola llamada
//  - panelCrearHtml/configurarPanelCrear, la creacion de la vista de cada
//    tipo (Personajes/Ubicaciones/Props), reusada tal cual como panel
//    incrustado
//  - SelectorElementos.galeria (static/elementos.js) para "Usar existente"
//  - _normalizar_valores (backend) para la reescritura por nombre exacto
// ──────────────────────────────────────────────

const RESOL_TIPO_CONFIG = {
  personajes: {
    claveFaltantes: "personajes_faltantes",
    obtener: () => obtenerPersonajes(),
    invalidarCache: () => { personajesCache = null; },
    titulo: I18N.t("app.RESOL_TIPO_CONFIG.personajes"),
    coste: COSTE_CREAR_PERSONAJE,
    // Multitudes ("bailarines") no necesitan referencia fija -- se pueden
    // ignorar y generar libres desde el prompt.
    permiteIgnorar: true,
  },
  ubicaciones: {
    claveFaltantes: "ubicaciones_faltantes",
    obtener: () => obtenerUbicaciones(),
    invalidarCache: () => { ubicacionesCache = null; },
    titulo: I18N.t("app.RESOL_TIPO_CONFIG.ubicaciones"),
    coste: COSTE_CREAR_UBICACION,
    // Se puede ignorar: guion.validar_secuencia ya acepta "ubicacion" vacio
    // por escena, y cine.generar_plano la genera libre desde el prompt (que
    // ya describe el lugar) -- ver _eliminar_ubicaciones_de_escenas en
    // app.py.
    permiteIgnorar: true,
  },
  props: {
    claveFaltantes: "props_faltantes",
    obtener: () => obtenerProps(),
    invalidarCache: () => { propsCache = null; },
    titulo: I18N.t("app.RESOL_TIPO_CONFIG.props"),
    coste: COSTE_CREAR_PROP,
    // Props ambientales ("congas") no necesitan referencia fija.
    permiteIgnorar: true,
  },
};
const RESOL_TIPOS = Object.keys(RESOL_TIPO_CONFIG);

// Estado por instancia -- prefijo distinto por flujo ("guion" / "anadir-
// escena"), cada uno con su propio mapa de resolucion POR TIPO, para poder
// gatear el guardado cuando los TRES tipos queden limpios.
const resolRecEstado = {};

function resolRecInit(prefijo) {
  if (!resolRecEstado[prefijo]) {
    resolRecEstado[prefijo] = {};
    RESOL_TIPOS.forEach((t) => { resolRecEstado[prefijo][t] = { faltantes: [], mapa: {}, sel: new Set(), creados: [] }; });
  }
  return resolRecEstado[prefijo];
}

// true si, para los TRES tipos, no hay faltantes o todos ya tienen mapeo --
// es lo que gatea el boton de guardar/confirmar de cada flujo.
function resolRecCompleto(prefijo) {
  const st = resolRecEstado[prefijo];
  if (!st) return true;
  return RESOL_TIPOS.every((t) => st[t].faltantes.every((n) => st[t].mapa[n]));
}

function resolRecPendientes(prefijo) {
  const st = resolRecEstado[prefijo];
  return st ? RESOL_TIPOS.reduce((a, t) => a + st[t].faltantes.filter((n) => !st[t].mapa[n]).length, 0) : 0;
}

// 1.33.6: qué personaje, ubicación o prop falta por resolver y en qué plano (o escena) aparece, en vez del mensaje genérico.
// Devuelve "" si no se puede detallar (entonces se usa el aviso de siempre).
function textoFaltantesResolucion(prefijo, secuencia) {
  const st = resolRecEstado[prefijo];
  if (!st || !secuencia) return "";
  const etiqueta = { personajes: I18N.t("app.guardarSecuenciaDesdeGuion.faltan_tipo_personaje"), ubicaciones: I18N.t("app.guardarSecuenciaDesdeGuion.faltan_tipo_ubicacion"), props: I18N.t("app.guardarSecuenciaDesdeGuion.faltan_tipo_prop") };
  const partes = [];
  RESOL_TIPOS.forEach((tipo) => {
    (st[tipo]?.faltantes || []).filter((n) => !st[tipo].mapa[n]).forEach((nombre) => {
      const donde = [];
      (secuencia.escenas || []).forEach((e) => {
        if (tipo === "ubicaciones") {
          if (String(e.ubicacion || "").trim() === nombre) donde.push(I18N.t("app.guardarSecuenciaDesdeGuion.faltan_escena", { id: e.id || "?" }));
          (e.planos || []).forEach((p) => { if (String(p.ubicacion || "").trim() === nombre) donde.push(`${e.id}/${p.id}`); });
        } else {
          (e.planos || []).forEach((p) => { if (normalizarNombresJs(tipo === "personajes" ? p.personajes : p.props).includes(nombre)) donde.push(`${e.id}/${p.id}`); });
        }
      });
      partes.push(`${etiqueta[tipo]} «${nombre}»${donde.length ? " (" + donde.join(", ") + ")" : ""}`);
    });
  });
  return partes.length ? I18N.t("app.guardarSecuenciaDesdeGuion.faltan_recursos", { v: partes.join("; ") }) : "";
}

// Contexto por fila, especifico de cada tipo (misma idea, texto distinto
// porque la forma del dato es distinta): personajes -> prompt del primer
// plano que lo menciona; props -> lista de planos donde aparece (pedido
// explicito del brief, "props" es lista por PLANO); ubicaciones -> escena(s)
// que la usan ("ubicacion" es string unico por ESCENA, no por plano).
function _extraerContextoRecurso(tipo, secuencia) {
  const contexto = {};
  if (tipo === "ubicaciones") {
    (secuencia?.escenas || []).forEach((e) => {
      const u = (e?.ubicacion || "").trim();
      if (!u) return;
      const clave = e?.nombre || e?.id || "?";
      contexto[u] = contexto[u] ? `${contexto[u]}, ${clave}` : I18N.t("app._extraerContextoRecurso.usada_en_escena_s", { clave: clave });
    });
    return contexto;
  }
  (secuencia?.escenas || []).forEach((e) => {
    (e?.planos || []).forEach((p) => {
      const campo = tipo === "personajes" ? p?.personajes : p?.props;
      normalizarNombresJs(campo).forEach((n) => {
        if (tipo === "personajes") {
          if (!contexto[n] && p?.prompt) contexto[n] = p.prompt;
        } else {
          const clave = `${e?.id || e?.nombre || "?"}/${p?.id || "?"}`;
          contexto[n] = contexto[n] ? `${contexto[n]}, ${clave}` : I18N.t("app._extraerContextoRecurso.aparece_en", { clave: clave });
        }
      });
    });
  });
  return contexto;
}

function _extraerContextoTodos(secuencia) {
  const contexto = {};
  RESOL_TIPOS.forEach((t) => { contexto[t] = _extraerContextoRecurso(t, secuencia); });
  return contexto;
}

// Nombre legible de un recurso a partir de su slug ("conga_drums" -> "conga drums"):
// es la descripcion que usa la creacion en lote.
function _resolRecHumanizar(nombre) {
  return String(nombre).replace(/[_-]+/g, " ").trim();
}

// Proyecto de animacion? (mismos datos que el selector de proyectos de Cine)
function esProyectoAnimacion(nombre) {
  const n = (nombre || "").trim();
  return !!n && (proyectosCache || []).some((p) => p.proyecto === n && p.tipo === "animacion");
}

// Estado de una fila: "pendiente" | "ignorado" | "existente" | "nuevo"
function _resolRecEstadoFila(resuelto) {
  if (!resuelto) return "pendiente";
  if (resuelto.ignorado) return "ignorado";
  return resuelto.via === "existente" ? "existente" : "nuevo";
}

function _resolRecMiniatura(resuelto) {
  return resuelto && resuelto.ref
    ? `<div class="resol-thumb"><img src="${resuelto.ref}" alt="${escapeHtml(resuelto.nombreFinal || "")}"></div>`
    : `<div class="resol-thumb resol-thumb-vacia"><span>${resuelto?.ignorado ? "—" : "?"}</span></div>`;
}

function _resolRecFilaHtml(tipo, nombre, resuelto, contextoTexto, seleccionada, mostrarContexto = true) {
  const estado = _resolRecEstadoFila(resuelto);
  const chip = {
    pendiente: `<span class="chip-estado chip-pendiente">${I18N.t("app._resolRecFilaHtml.sin_resolver")}</span>`,
    ignorado: `<span class="chip-estado chip-ignorado" title="${I18N.t("app._resolRecFilaHtml.el_plano_se_generara_solo")}">${I18N.t("app._resolRecFilaHtml.ignorado_se_genera_desde_el")}</span>`,
    existente: `<span class="chip-estado chip-ok">${I18N.t("app._resolRecFilaHtml.usa", { v: escapeHtml(resuelto?.nombreFinal || "") })}</span>`,
    nuevo: `<span class="chip-estado chip-ok">${I18N.t("app._resolRecFilaHtml.creado", { v: escapeHtml(resuelto?.nombreFinal || "") })}</span>`,
  }[estado];
  const textoContexto = tipo === "personajes" && contextoTexto ? `"${contextoTexto}"` : contextoTexto;
  const contextoHtml = mostrarContexto && textoContexto
    ? `<p class="resolucion-fila-contexto" title="${escapeHtml(textoContexto)}">${escapeHtml(textoContexto)}</p>` : "";
  // Botones individuales de siempre + Regenerar / Eliminar cuando el recurso
  // se creo desde este panel. El boton del estado actual se ve seleccionado.
  const botonIgnorar = RESOL_TIPO_CONFIG[tipo].permiteIgnorar
    ? `<button type="button" class="mini-btn resol-btn ${estado === "ignorado" ? "activo" : ""}" data-resolver="ignorar" title="${estado === "ignorado" ? I18N.t("app._resolRecFilaHtml.deshacer_volver_a_dejarlo_pendiente") : I18N.t("app._resolRecFilaHtml.ignorar_el_plano_se_genera")}">${estado === "ignorado" ? I18N.t("app._resolRecFilaHtml.ignorado") : I18N.t("app._resolRecFilaHtml.ignorar")}</button>`
    : "";
  const botonesCreado = estado === "nuevo"
    ? `<button type="button" class="mini-btn btn-gasto" data-resolver="regenerar">${botonCosteHtml(I18N.t("app._resolRecFilaHtml.regenerar"), COSTE_REGENERAR_ELEMENTO)}</button>
       <button type="button" class="mini-btn btn-peligro" data-resolver="eliminar">${I18N.t("app._resolRecFilaHtml.eliminar")}</button>`
    : "";
  return `
    <div class="resolucion-fila resol-${estado}" data-tipo="${tipo}" data-nombre-inventado="${escapeHtml(nombre)}">
      <label class="resol-check" title="${I18N.t("app._resolRecFilaHtml.seleccionar_para_aplicar_una_accion")}"><input type="checkbox" class="resol-sel" ${seleccionada ? "checked" : ""}></label>
      ${_resolRecMiniatura(resuelto)}
      <div class="resolucion-fila-info">
        <div class="resol-nombre"><strong>${escapeHtml(nombre)}</strong>${chip}</div>
        ${contextoHtml}
      </div>
      <div class="resolucion-fila-acciones">
        <button type="button" class="mini-btn resol-btn ${estado === "existente" ? "activo" : ""}" data-resolver="existente">${I18N.t("app._resolRecFilaHtml.usar_existente")}</button>
        <button type="button" class="mini-btn btn-primary resol-btn ${estado === "nuevo" ? "activo" : ""}" data-resolver="nuevo" ${estado === "nuevo" ? I18N.t("app._resolRecFilaHtml.disabled_title_ya_esta_creado") : ""}>${I18N.t("app._resolRecFilaHtml.crear_nuevo")}</button>
        ${botonIgnorar}
        ${botonesCreado}
      </div>
      <div class="resolucion-fila-panel hidden"></div>
    </div>`;
}

// Recursos creados desde este panel que ya no figuran como faltantes (la
// secuencia ya se reescribio): siguen a mano para Regenerar / Eliminar.
function _resolRecCreadosHtml(st) {
  const filas = [];
  RESOL_TIPOS.forEach((t) => (st[t].creados || []).forEach((c) => {
    const pendiente = st[t].faltantes.includes(c.nombreOriginal);
    if (pendiente) return; // ya se ve en su seccion
    filas.push(`
      <div class="resolucion-fila resol-nuevo resol-creado" data-tipo="${t}" data-nombre-creado="${escapeHtml(c.nombreFinal)}">
        ${_resolRecMiniatura(c)}
        <div class="resolucion-fila-info">
          <div class="resol-nombre"><strong>${escapeHtml(c.nombreFinal)}</strong><span class="chip-estado chip-ok">${I18N.t("app._resolRecCreadosHtml.creado", { v: escapeHtml(RESOL_TIPO_CONFIG[t].titulo.toUpperCase()) })}</span></div>
        </div>
        <div class="resolucion-fila-acciones">
          <button type="button" class="mini-btn btn-gasto" data-resolver="regenerar">${botonCosteHtml(I18N.t("app._resolRecCreadosHtml.regenerar"), COSTE_REGENERAR_ELEMENTO)}</button>
          <button type="button" class="mini-btn btn-peligro" data-resolver="eliminar">${I18N.t("app._resolRecCreadosHtml.eliminar")}</button>
        </div>
        <div class="resolucion-fila-panel hidden"></div>
      </div>`);
  }));
  return filas.length
    ? `<div class="resolucion-seccion resolucion-creados"><div class="resolucion-seccion-cab"><h4>${I18N.t("app._resolRecCreadosHtml.creados_desde_este_panel")}</h4></div><div class="resolucion-filas">${filas.join("")}</div></div>`
    : "";
}

function _resolRecSeccionHtml(prefijo, tipo, contextoTipo) {
  const cfg = RESOL_TIPO_CONFIG[tipo];
  const st = resolRecInit(prefijo)[tipo];
  if (!st.faltantes.length) return "";
  const avisoUbicacion = tipo === "ubicaciones"
    ? `<p class="aviso-box"><span class="etq-aviso">${I18N.t("app._resolRecSeccionHtml.aviso")}</span> ${I18N.t("app._resolRecSeccionHtml.verifica_interior_exterior_el_sistema")}</p>`
    : "";

  // Mismo prompt para todos: se muestra una sola vez arriba; si no, una linea por fila.
  const contextos = st.faltantes.map((n) => contextoTipo[n] || "");
  const comun = st.faltantes.length > 1 && contextos[0] && contextos.every((c) => c === contextos[0]);
  const contextoComunHtml = comun
    ? `<p class="resolucion-contexto-comun" title="${escapeHtml(contextos[0])}"><span class="etq-mono">${I18N.t("app._resolRecSeccionHtml.en_todos")}</span> ${escapeHtml(tipo === "personajes" ? `"${contextos[0]}"` : contextos[0])}</p>` : "";

  const pendientes = st.faltantes.filter((n) => !st.mapa[n]);
  const filas = st.faltantes.map((n) => _resolRecFilaHtml(tipo, n, st.mapa[n], contextoTipo[n], st.sel.has(n), !comun)).join("");
  const nSel = st.faltantes.filter((n) => st.sel.has(n) && _resolRecEstadoFila(st.mapa[n]) !== "nuevo").length;
  const todosSel = st.faltantes.length > 0 && st.faltantes.every((n) => st.sel.has(n));
  return `
    <div class="resolucion-seccion" data-tipo-seccion="${tipo}">
      <div class="resolucion-seccion-cab">
        <h4>${escapeHtml(cfg.titulo)}</h4>
        <span class="resol-contador ${pendientes.length ? "" : "resol-contador-ok"}">${I18N.t("app._resolRecSeccionHtml.pendiente_de", { length: pendientes.length, v: pendientes.length === 1 ? "" : "s", length2: st.faltantes.length })}</span>
      </div>
      ${avisoUbicacion}${contextoComunHtml}
      <div class="resol-lote">
        <label class="resol-check resol-check-todos"><input type="checkbox" class="resol-sel-todos" ${todosSel ? "checked" : ""}> ${I18N.t("app._resolRecSeccionHtml.seleccionar_todos")}</label>
        <div class="resol-lote-acciones">
          <button type="button" class="mini-btn" data-lote="ignorar-sel" ${nSel && cfg.permiteIgnorar ? "" : "disabled"}>${I18N.t("app._resolRecSeccionHtml.ignorar_seleccionados", { v: nSel ? ` (${nSel})` : "" })}</button>
          <button type="button" class="mini-btn btn-gasto" data-lote="crear-sel" ${nSel ? "" : "disabled"}>${botonCosteHtml(I18N.t("app._resolRecSeccionHtml.crear_seleccionados", { v: nSel ? ` (${nSel})` : "" }), nSel * cfg.coste)}</button>
          <span class="resol-lote-espacio"></span>
          <button type="button" class="mini-btn" data-lote="ignorar-todos" ${pendientes.length && cfg.permiteIgnorar ? "" : "disabled"}>${I18N.t("app._resolRecSeccionHtml.ignorar_todos")}</button>
          <button type="button" class="mini-btn btn-gasto" data-lote="crear-todos" ${pendientes.length ? "" : "disabled"}>${botonCosteHtml(I18N.t("app._resolRecSeccionHtml.crear_todos_los_que_faltan"), pendientes.length * cfg.coste)}</button>
        </div>
        <p class="estado-linea resol-lote-estado"></p>
      </div>
      <div class="resolucion-filas">${filas}</div>
    </div>`;
}

function resolRecHtml(prefijo, faltantes, contexto, secuencia = null) {
  const st = resolRecInit(prefijo);
  RESOL_TIPOS.forEach((t) => {
    st[t].faltantes = faltantes?.[RESOL_TIPO_CONFIG[t].claveFaltantes] || [];
    // Los que ya no aparecen en la lista actual (resueltos por el backend,
    // o el nombre se corrigio a mano en el JSON) se limpian del mapa para
    // no arrastrar mapeos obsoletos.
    Object.keys(st[t].mapa).forEach((n) => { if (!st[t].faltantes.includes(n)) delete st[t].mapa[n]; });
    [...st[t].sel].forEach((n) => { if (!st[t].faltantes.includes(n)) st[t].sel.delete(n); });
  });

  const secciones = RESOL_TIPOS.map((t) => _resolRecSeccionHtml(prefijo, t, contexto[t] || {})).filter(Boolean).join("");
  const creados = _resolRecCreadosHtml(st);
  const detectados = secuencia ? _resolRecDetectadosHtml(prefijo, secuencia, contexto) : "";
  if (!secciones && !creados && !detectados) return "";

  const total = RESOL_TIPOS.reduce((a, t) => a + st[t].faltantes.length, 0);
  const pendientes = RESOL_TIPOS.reduce((a, t) => a + st[t].faltantes.filter((n) => !st[t].mapa[n]).length, 0);
  const cabecera = secciones
    ? `<div class="aviso-box">
         <span class="etq-aviso">${I18N.t("app.resolRecHtml.aviso")}</span> <strong>${I18N.t("app.resolRecHtml.resuelve_estos_recursos_antes_de")}</strong> ${I18N.t("app.resolRecHtml.el_guion_menciona_nombres_que")}
         <span class="resol-progreso">${I18N.t("app.resolRecHtml.por_resolver_de", { pendientes: pendientes, total: total })}</span>
       </div>` : "";
  return `<div class="resolucion-recursos">${cabecera}${secciones}${creados}${detectados}</div>`;
}

// Vuelve a renderizar + bindear el panel completo dentro de `contenedor`
// (un <div> DEDICADO cuyo innerHTML se reemplaza entero cada vez -- nunca
// tiene otro contenido propio, asi no hay riesgo de pisar nada mas).
function resolRecRenderYBind(prefijo, contenedor, faltantes, hooks) {
  if (!contenedor) return;
  let secuencia = null;
  try { secuencia = hooks.obtenerSecuencia(); } catch (e) { /* JSON a medio editar: sin seccion de detectados */ }
  const contexto = _extraerContextoTodos(secuencia);
  contenedor.innerHTML = resolRecHtml(prefijo, faltantes, contexto, secuencia);
  resolRecBind(prefijo, contenedor, hooks);
  _resolRecBindDetectados(prefijo, contenedor, hooks);
  // Hook opcional: algunos callers (p.ej. "+ Añadir escena") guardan los
  // faltantes en una variable de modulo propia para sobrevivir a un reload
  // completo de la galeria -- sin esto quedaba desactualizada tras
  // resolver (solo se refrescaba en la generacion inicial), lo que podia
  // hacer que un reload de fondo re-mostrara el panel con la lista vieja.
  hooks.onFaltantesActualizados?.(faltantes);
  hooks.onCambio?.();
  if (prefijo !== "anadir-escena") window.CinePasos?.refrescarPrincipal?.();   // 1.35.1: el botón principal dice cuántos quedan
}

function _resolRecFaltantesActuales(prefijo) {
  const st = resolRecEstado[prefijo];
  return {
    personajes_faltantes: st?.personajes.faltantes || [],
    ubicaciones_faltantes: st?.ubicaciones.faltantes || [],
    props_faltantes: st?.props.faltantes || [],
  };
}

// Registra un recurso creado desde el panel (fila o lote).
function _resolRecMarcarCreado(prefijo, tipo, nombreOriginal, creado) {
  const st = resolRecInit(prefijo)[tipo];
  st.mapa[nombreOriginal] = { nombreFinal: creado.nombre, ref: creado.refs?.[0] || "", via: "nuevo" };
  st.creados = (st.creados || []).filter((c) => c.nombreOriginal !== nombreOriginal);
  st.creados.push({ nombreOriginal, nombreFinal: creado.nombre, ref: creado.refs?.[0] || "" });
}

// ── Fase 2: recursos asignados automaticamente que YA existen ───────────────
// El LLM escribe slugs a partir del guion; si uno coincide con un elemento de
// la biblioteca (p.ej. "omar"), no es "faltante" y antes no habia forma de
// cambiarlo. Aqui se listan todos y cada uno se puede cambiar por otro de la
// biblioteca, por uno nuevo, o quitar -- en TODOS los planos donde aparece,
// via POST /api/resolver_recursos (solo en memoria: el JSON se escribe al guardar).
function _nombresUsados(tipo, secuencia) {
  const usados = new Set();
  (secuencia?.escenas || []).forEach((e) => {
    if (tipo === "ubicaciones") {
      const u = (e?.ubicacion || "").trim();
      if (u) usados.add(u);
      return;
    }
    (e?.planos || []).forEach((p) => normalizarNombresJs(tipo === "personajes" ? p?.personajes : p?.props).forEach((n) => usados.add(n)));
  });
  return [...usados].sort();
}

function _resolRecDetectadosHtml(prefijo, secuencia, contexto) {
  const st = resolRecInit(prefijo);
  const secciones = RESOL_TIPOS.map((t) => {
    const nombres = _nombresUsados(t, secuencia).filter((n) => !st[t].faltantes.includes(n));
    if (!nombres.length) return "";
    const filas = nombres.map((n) => {
      const ctx = contexto[t]?.[n] || "";
      const textoCtx = t === "personajes" && ctx ? `"${ctx}"` : ctx;
      return `
        <div class="resolucion-fila resol-detectado" data-tipo="${t}" data-detectado="${escapeHtml(n)}">
          <div class="resol-thumb resol-thumb-vacia" data-thumb-de="${escapeHtml(n)}"><span>…</span></div>
          <div class="resolucion-fila-info">
            <div class="resol-nombre"><strong>${escapeHtml(n)}</strong><span class="chip-estado chip-ok">${I18N.t("app.filas.en_la_biblioteca")}</span></div>
            ${textoCtx ? `<p class="resolucion-fila-contexto" title="${escapeHtml(textoCtx)}">${escapeHtml(textoCtx)}</p>` : ""}
          </div>
          <div class="resolucion-fila-acciones">
            <button type="button" class="mini-btn" data-detectado-accion="cambiar">${I18N.t("app.filas.cambiar_por_otro")}</button>
            <button type="button" class="mini-btn btn-primary" data-detectado-accion="crear">${I18N.t("app.filas.crear_nuevo")}</button>
            <button type="button" class="mini-btn" data-detectado-accion="quitar" title="${I18N.t("app.filas.se_quita_de_todos_los")}">${I18N.t("app.filas.quitar")}</button>
          </div>
          <div class="resolucion-fila-panel hidden"></div>
          <p class="estado-linea resol-detectado-estado"></p>
        </div>`;
    }).join("");
    return `<div class="resolucion-seccion" data-tipo-detectados="${t}">
        <div class="resolucion-seccion-cab"><h4>${escapeHtml(RESOL_TIPO_CONFIG[t].titulo)}</h4>
          <span class="resol-contador resol-contador-ok">${nombres.length} asignado${nombres.length === 1 ? "" : "s"}</span></div>
        <div class="resolucion-filas">${filas}</div>
      </div>`;
  }).join("");
  return secciones
    ? `<div class="resolucion-detectados">
         <div class="resolucion-detectados-cab"><h4>${I18N.t("app._resolRecDetectadosHtml.asignados_automaticamente")}</h4>
           <p class="ayuda-campo">${I18N.t("app._resolRecDetectadosHtml.el_guion_usa_estos_nombres")}</p></div>
         ${secciones}
       </div>`
    : "";
}

// Cambia (o quita) un recurso detectado en TODA la secuencia, sin escribir nada.
async function _aplicarCambioDetectado(prefijo, tipo, nombre, cambio, contenedor, hooks, estadoEl) {
  const cuerpo = { secuencia: hooks.obtenerSecuencia() };
  if (cambio.quitar) cuerpo[`ignorar_${tipo}`] = [nombre];
  else cuerpo[`mapa_${tipo}`] = { [nombre]: cambio.destino };
  try {
    const r = await fetch("/api/resolver_recursos", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(mensajeDeError(data, r.status));
    hooks.aplicarSecuencia(data.secuencia);
    resolRecRenderYBind(prefijo, contenedor, data.faltantes, hooks);
  } catch (err) {
    if (estadoEl) estadoEl.textContent = I18N.t("app._aplicarCambioDetectado.error", { message: err.message });
  }
}

function _resolRecBindDetectados(prefijo, contenedor, hooks) {
  // Miniaturas desde la biblioteca (cache del tipo).
  RESOL_TIPOS.forEach((t) => {
    const huecos = contenedor.querySelectorAll(`.resol-detectado[data-tipo="${t}"] [data-thumb-de]`);
    if (!huecos.length) return;
    RESOL_TIPO_CONFIG[t].obtener().then((lista) => huecos.forEach((h) => {
      const el = lista.find((x) => x.nombre === h.dataset.thumbDe);
      if (el?.refs?.[0]) {
        // Lupa: amplia el elemento (todas sus referencias) sin cambiar nada.
        h.outerHTML = `<div class="resol-thumb sel-elem-marco" data-ampliar="${escapeHtml(el.nombre)}"><img src="${el.refs[0]}" alt="${escapeHtml(el.nombre)}"></div>`;
        const nuevo = contenedor.querySelector(`.resol-detectado[data-tipo="${t}"] [data-ampliar="${CSS.escape(el.nombre)}"]`);
        nuevo?.addEventListener("click", () => SelectorElementos.ampliar(el));
        if (nuevo) { nuevo.style.cursor = "zoom-in"; nuevo.title = I18N.t("app._resolRecBindDetectados.ampliar"); }
      }
    })).catch(() => {});
  });

  contenedor.querySelectorAll(".resol-detectado").forEach((fila) => {
    const tipo = fila.dataset.tipo;
    const nombre = fila.dataset.detectado;
    const cfg = RESOL_TIPO_CONFIG[tipo];
    const panel = fila.querySelector(".resolucion-fila-panel");
    const estadoEl = fila.querySelector(".resol-detectado-estado");
    const cerrarPanel = () => { panel.classList.add("hidden"); panel.innerHTML = ""; };

    fila.querySelector('[data-detectado-accion="cambiar"]').addEventListener("click", async () => {
      const abrir = panel.classList.contains("hidden");
      cerrarPanel();
      if (!abrir) return;
      panel.classList.remove("hidden");
      panel.innerHTML = `<p class="cargando">${I18N.t("app._resolRecBindDetectados.cargando", { v: cfg.titulo.toLowerCase() })}</p>`;
      // Misma galeria que el resto de la app (static/elementos.js).
      SelectorElementos.galeria(panel, {
        tipo, lista: await cfg.obtener(), excluir: [nombre],
        alElegir: (destino) => _aplicarCambioDetectado(prefijo, tipo, nombre, { destino }, contenedor, hooks, estadoEl),
      });
    });

    fila.querySelector('[data-detectado-accion="crear"]').addEventListener("click", () => {
      const abrir = panel.classList.contains("hidden");
      cerrarPanel();
      if (!abrir) return;
      panel.classList.remove("hidden");
      panel.innerHTML = panelCrearHtml(tipo);
      const formDescripcion = panel.querySelector(".form-descripcion");
      const formFoto = panel.querySelector(".form-foto");
      // El nombre actual ya existe (crearlo igual daria 409): se propone otro.
      const sugerido = `${nombre}_2`;
      formDescripcion.querySelector('[name="nombre"]').value = sugerido;
      formFoto.querySelector('[name="nombre"]').value = sugerido;
      let nombreCreado = sugerido;
      formDescripcion.addEventListener("submit", () => { nombreCreado = new FormData(formDescripcion).get("nombre") || sugerido; });
      formFoto.addEventListener("submit", () => { nombreCreado = new FormData(formFoto).get("nombre") || sugerido; });
      configurarPanelCrear(panel, tipo, async () => {
        cfg.invalidarCache();
        const creado = (await cfg.obtener()).find((x) => x.nombre === nombreCreado);
        if (!creado) { estadoEl.textContent = I18N.t("app._resolRecBindDetectados.no_se_encontro_despues_de", { nombreCreado: nombreCreado }); return; }
        const st = resolRecInit(prefijo)[tipo];
        st.creados = (st.creados || []).filter((c) => c.nombreFinal !== creado.nombre);
        st.creados.push({ nombreOriginal: nombre, nombreFinal: creado.nombre, ref: creado.refs?.[0] || "" });
        await _aplicarCambioDetectado(prefijo, tipo, nombre, { destino: creado.nombre }, contenedor, hooks, estadoEl);
      });
    });

    fila.querySelector('[data-detectado-accion="quitar"]').addEventListener("click", () =>
      _aplicarCambioDetectado(prefijo, tipo, nombre, { quitar: true }, contenedor, hooks, estadoEl));
  });
}

function resolRecBind(prefijo, contenedor, hooks) {
  const estadoPanel = resolRecInit(prefijo);

  // ── Casillas y acciones en lote, por seccion ──
  contenedor.querySelectorAll(".resolucion-seccion[data-tipo-seccion]").forEach((seccion) => {
    const tipo = seccion.dataset.tipoSeccion;
    const cfg = RESOL_TIPO_CONFIG[tipo];
    const st = estadoPanel[tipo];
    const refrescarSinBackend = () => resolRecRenderYBind(prefijo, contenedor, _resolRecFaltantesActuales(prefijo), hooks);

    seccion.querySelectorAll(".resolucion-fila .resol-sel").forEach((chk) => {
      chk.addEventListener("change", () => {
        const n = chk.closest(".resolucion-fila").dataset.nombreInventado;
        if (chk.checked) st.sel.add(n); else st.sel.delete(n);
        refrescarSinBackend();
      });
    });
    seccion.querySelector(".resol-sel-todos")?.addEventListener("change", (e) => {
      if (e.target.checked) st.faltantes.forEach((n) => st.sel.add(n)); else st.sel.clear();
      refrescarSinBackend();
    });

    const nombresSel = () => st.faltantes.filter((n) => st.sel.has(n) && _resolRecEstadoFila(st.mapa[n]) !== "nuevo");
    const nombresPendientes = () => st.faltantes.filter((n) => !st.mapa[n]);
    const ignorar = (nombres) => {
      nombres.forEach((n) => { st.mapa[n] = { ignorado: true }; st.sel.delete(n); });
      resolRecAplicarSiCompleto(prefijo, contenedor, hooks);
    };
    seccion.querySelector('[data-lote="ignorar-sel"]')?.addEventListener("click", () => ignorar(nombresSel()));
    seccion.querySelector('[data-lote="ignorar-todos"]')?.addEventListener("click", () => ignorar(nombresPendientes()));
    seccion.querySelector('[data-lote="crear-sel"]')?.addEventListener("click", () => resolRecLoteCrear(prefijo, tipo, nombresSel(), contenedor, hooks, seccion));
    seccion.querySelector('[data-lote="crear-todos"]')?.addEventListener("click", () => resolRecLoteCrear(prefijo, tipo, nombresPendientes(), contenedor, hooks, seccion));
  });

  // ── Filas ──
  contenedor.querySelectorAll(".resolucion-fila").forEach((fila) => {
    const tipo = fila.dataset.tipo;
    const cfg = RESOL_TIPO_CONFIG[tipo];
    const st = estadoPanel[tipo];
    const esCreadoSuelto = fila.classList.contains("resol-creado");
    const nombre = fila.dataset.nombreInventado;
    const panel = fila.querySelector(".resolucion-fila-panel");
    const cerrarPanel = () => { panel.classList.add("hidden"); panel.innerHTML = ""; };

    // Nombre real del recurso creado (puede ser distinto del nombre inventado)
    const nombreFinal = () => (esCreadoSuelto
      ? fila.dataset.nombreCreado
      : st.mapa[nombre]?.nombreFinal || nombre);

    fila.querySelector('[data-resolver="existente"]')?.addEventListener("click", async () => {
      const abrir = panel.classList.contains("hidden");
      cerrarPanel();
      if (!abrir) return;
      panel.classList.remove("hidden");
      panel.innerHTML = `<p class="cargando">${I18N.t("app.resolRecBind.cargando", { v: cfg.titulo.toLowerCase() })}</p>`;
      const registrados = await cfg.obtener();
      // Misma galeria que el resto de la app (static/elementos.js): buscador,
      // clic en la tarjeta = elegir, lupa = ampliar con todas sus referencias.
      SelectorElementos.galeria(panel, {
        tipo: fila.dataset.tipo, lista: registrados,
        alElegir: (elegido) => {
          const el = registrados.find((x) => x.nombre === elegido);
          st.mapa[nombre] = { nombreFinal: elegido, ref: el?.refs?.[0] || "", via: "existente" };
          resolRecAplicarSiCompleto(prefijo, contenedor, hooks);
        },
      });
    });

    fila.querySelector('[data-resolver="nuevo"]')?.addEventListener("click", () => {
      const abrir = panel.classList.contains("hidden");
      cerrarPanel();
      if (!abrir) return;
      panel.classList.remove("hidden");
      panel.innerHTML = panelCrearHtml(tipo);
      const formDescripcion = panel.querySelector(".form-descripcion");
      const formFoto = panel.querySelector(".form-foto");
      formDescripcion.querySelector('[name="nombre"]').value = nombre;
      formFoto.querySelector('[name="nombre"]').value = nombre;
      // Ubicaciones: dejar "Usar fotos tal cual ($0)" pre-elegida como
      // recomendada en el tab "Desde foto" (panelCrearHtml ya renderiza ese
      // radio solo para tipo "ubicaciones", ver selectorModo).
      if (tipo === "ubicaciones") {
        const radioDirecta = formFoto.querySelector('input[name="modo"][value="directa"]');
        if (radioDirecta) { radioDirecta.checked = true; radioDirecta.dispatchEvent(new Event("change")); }
      }

      // configurarPanelCrear() ya hace fetch/esperarJob/refrescar() por su
      // cuenta (reusado tal cual, sin tocarlo) -- estos listeners propios
      // SOLO capturan que nombre se mando a crear (configurarPanelCrear no
      // se lo pasa a `refrescar`), para saber que recurso buscar despues en
      // el registro recien creado.
      let nombreCreado = nombre;
      formDescripcion.addEventListener("submit", () => { nombreCreado = new FormData(formDescripcion).get("nombre") || nombre; });
      formFoto.addEventListener("submit", () => { nombreCreado = new FormData(formFoto).get("nombre") || nombre; });

      configurarPanelCrear(panel, tipo, async () => {
        cfg.invalidarCache();
        const registrados = await cfg.obtener();
        const creado = registrados.find((p) => p.nombre === nombreCreado) || registrados[registrados.length - 1];
        if (creado) _resolRecMarcarCreado(prefijo, tipo, nombre, creado);
        resolRecAplicarSiCompleto(prefijo, contenedor, hooks);
      });
    });

    // "Ignorar": marcar/desmarcar "ignorado" (el plano se genera desde el prompt).
    fila.querySelector('[data-resolver="ignorar"]')?.addEventListener("click", () => {
      if (st.mapa[nombre]?.ignorado) delete st.mapa[nombre]; else st.mapa[nombre] = { ignorado: true };
      resolRecAplicarSiCompleto(prefijo, contenedor, hooks);
    });

    // "Regenerar": panel con la descripcion actual (editable) y el coste visible.
    fila.querySelector('[data-resolver="regenerar"]')?.addEventListener("click", async () => {
      const abrir = panel.classList.contains("hidden");
      cerrarPanel();
      if (!abrir) return;
      panel.classList.remove("hidden");
      const nombreReal = nombreFinal();
      const registrados = await cfg.obtener();
      const actual = registrados.find((x) => x.nombre === nombreReal);
      panel.innerHTML = `
        <div class="resol-regenerar">
          <label>${I18N.t("app.resolRecBind.descripcion_en_ingles_se_generan", { nombreReal: escapeHtml(nombreReal) })}</label>
          <textarea class="resol-regenerar-desc">${escapeHtml(actual?.descripcion || "")}</textarea>
          <div class="resol-regenerar-acciones">
            <button type="button" class="mini-btn btn-gasto resol-regenerar-ok">${botonCosteHtml(I18N.t("app.resolRecBind.regenerar"), COSTE_REGENERAR_ELEMENTO)}</button>
            <button type="button" class="mini-btn resol-regenerar-cancelar">${I18N.t("app.resolRecBind.cancelar")}</button>
            <span class="estado-linea"></span>
          </div>
        </div>`;
      const estadoEl = panel.querySelector(".estado-linea");
      panel.querySelector(".resol-regenerar-cancelar").addEventListener("click", cerrarPanel);
      const botonRegenerar = panel.querySelector(".resol-regenerar-ok");
      botonRegenerar.addEventListener("click", async () => {
        if (botonRegenerar.disabled) return;
        // Desactivado ANTES de confirmar: por debajo del umbral de Ajustes no
        // hay dialogo, y sin esto un doble clic regeneraria (y cobraria) dos veces.
        botonRegenerar.disabled = true;
        const descripcion = panel.querySelector(".resol-regenerar-desc").value.trim();
        if (!await confirmarGasto(I18N.t("app.resolRecBind.regenerar_las_referencias_de_esto", { nombreReal: nombreReal, COSTE_REGENERAR_ELEMENTO: fmtUsd(COSTE_REGENERAR_ELEMENTO), MODELO_BARATO_ID: etiquetaModeloImagen(MODELO_SEEDREAM_ID) }), COSTE_REGENERAR_ELEMENTO)) {
          botonRegenerar.disabled = false;
          return;
        }
        const fd = new FormData();
        fd.append("descripcion", descripcion);
        estadoEl.textContent = I18N.t("app.resolRecBind.regenerando");
        try {
          const r = await fetch(`/api/${tipo}/${encodeURIComponent(nombreReal)}/regenerar`, { method: "POST", body: fd });
          const data = await r.json();
          if (!r.ok) throw new Error(data.detail || I18N.t("app.resolRecBind.http", { status: r.status }));
          const job = await esperarJob(data.job_id, I18N.t("app.resolRecBind.regenerar_2", { tipo: tipo, nombreReal: nombreReal }));
          cfg.invalidarCache();
          const creado = job.resultado || (await cfg.obtener()).find((x) => x.nombre === nombreReal);
          if (creado) {
            const c = (st.creados || []).find((x) => x.nombreFinal === nombreReal);
            if (c) c.ref = creado.refs?.[0] || c.ref;
            Object.values(st.mapa).forEach((m) => { if (m?.nombreFinal === nombreReal) m.ref = creado.refs?.[0] || m.ref; });
          }
          resolRecRenderYBind(prefijo, contenedor, _resolRecFaltantesActuales(prefijo), hooks);
        } catch (err) {
          estadoEl.textContent = I18N.t("app.resolRecBind.error", { message: err.message });
          botonRegenerar.disabled = false;
        }
      });
    });

    // "Eliminar": borra el recurso creado (con confirmacion) y deja la fila pendiente otra vez.
    fila.querySelector('[data-resolver="eliminar"]')?.addEventListener("click", async () => {
      const nombreReal = nombreFinal();
      if (!await confirmarAccion(I18N.t("app.resolRecBind.eliminar_esto_borra_su_carpeta", { nombreReal: nombreReal }))) return;
      try {
        const r = await fetch(`/api/${tipo}/${encodeURIComponent(nombreReal)}`, { method: "DELETE" });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || I18N.t("app.resolRecBind.http", { status: r.status }));
        if (data.en_uso_en && data.en_uso_en.length) {
          avisar(I18N.t("app.resolRecBind.aviso_se_usaba_en_estos", { nombreReal: nombreReal, v: data.en_uso_en.join(", ") }));
        }
      } catch (err) {
        avisar(I18N.t("app.resolRecBind.error_al_eliminar", { message: err.message }));
        return;
      }
      cfg.invalidarCache();
      st.creados = (st.creados || []).filter((c) => c.nombreFinal !== nombreReal);
      Object.keys(st.mapa).forEach((k) => { if (st.mapa[k]?.nombreFinal === nombreReal) delete st.mapa[k]; });
      // Si la secuencia ya se habia reescrito con ese nombre, vuelve a ser un faltante.
      const usados = _extraerContextoRecurso(tipo, hooks.obtenerSecuencia());
      if (usados[nombreReal] !== undefined && !st.faltantes.includes(nombreReal)) st.faltantes = [...st.faltantes, nombreReal].sort();
      resolRecRenderYBind(prefijo, contenedor, _resolRecFaltantesActuales(prefijo), hooks);
    });
  });
}

// Crea en lote los recursos `nombres` de una seccion: descripcion = el nombre
// del recurso (afinable despues con "Regenerar"), 1 referencia con el modelo
// barato. Muestra el coste total y pide confirmacion antes de ejecutar.
async function resolRecLoteCrear(prefijo, tipo, nombres, contenedor, hooks, seccion) {
  if (!nombres.length) return;
  // Los dos botones de crear de la seccion se desactivan juntos ANTES de
  // confirmar: por debajo del umbral no hay dialogo, y un doble clic (o un
  // clic en el otro boton) lanzaria el lote dos veces.
  const botonesLote = [...seccion.querySelectorAll('[data-lote="crear-sel"], [data-lote="crear-todos"]')];
  if (botonesLote.some((b) => b.disabled)) return;
  botonesLote.forEach((b) => { b.disabled = true; });
  try {
    await _resolRecLoteCrearEnviar(prefijo, tipo, nombres, contenedor, hooks, seccion);
  } finally {
    botonesLote.forEach((b) => { b.disabled = false; });
  }
}

async function _resolRecLoteCrearEnviar(prefijo, tipo, nombres, contenedor, hooks, seccion) {
  const cfg = RESOL_TIPO_CONFIG[tipo];
  const st = resolRecInit(prefijo)[tipo];
  const estadoEl = seccion.querySelector(".resol-lote-estado");
  const coste = nombres.length * cfg.coste;
  const proyectoActivo = (hooks.obtenerProyecto?.() || "").trim();
  const animacion = esProyectoAnimacion(proyectoActivo);
  const lista = nombres.map((n) => `  · ${n}`).join("\n");
  const ok = await confirmarGasto(
    I18N.t("app._resolRecLoteCrearEnviar.crear", { length: nombres.length, v: cfg.titulo.toLowerCase(), lista: lista })
    + I18N.t("app._resolRecLoteCrearEnviar.coste_estimado_1_imagen_con", { coste: fmtUsd(coste), length: nombres.length, coste2: fmtUsd(cfg.coste), MODELO_BARATO_ID: etiquetaModeloImagen(MODELO_SEEDREAM_ID) })
    + I18N.t("app._resolRecLoteCrearEnviar.la_descripcion_de_cada_uno")
    + (animacion ? I18N.t("app._resolRecLoteCrearEnviar.se_crearan_en_el_estilo", { proyectoActivo: proyectoActivo }) : ""),
    coste,
  );
  if (!ok) return;

  const fallos = [];
  for (let i = 0; i < nombres.length; i++) {
    const n = nombres[i];
    estadoEl.textContent = I18N.t("app._resolRecLoteCrearEnviar.creando", { v: i + 1, length: nombres.length, n: n });
    try {
      const r = await fetch(`/api/${tipo}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: n, descripcion: _resolRecHumanizar(n), n_refs: N_REFS_SINTETICO_DEFAULT, modelo: MODELO_SEEDREAM_ID,
          proyecto: animacion ? proyectoActivo : null,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app._resolRecLoteCrearEnviar.http", { status: r.status }));
      const job = await esperarJob(data.job_id, I18N.t("app._resolRecLoteCrearEnviar.crear_2", { tipo: tipo, n: n }));
      cfg.invalidarCache();
      const creado = job.resultado || (await cfg.obtener()).find((x) => x.nombre === n);
      if (creado) _resolRecMarcarCreado(prefijo, tipo, n, creado);
      st.sel.delete(n);
    } catch (err) {
      fallos.push(`${n}: ${err.message}`);
    }
  }
  if (tipo === "personajes") Hoja.proponer(nombres);
  estadoEl.textContent = "";
  if (fallos.length) avisar(I18N.t("app._resolRecLoteCrearEnviar.error_al_crear_de", { length: fallos.length, length2: nombres.length, v: fallos.join("\n") }));
  resolRecAplicarSiCompleto(prefijo, contenedor, hooks);
}

// Mientras falte CUALQUIER tipo por mapear, solo re-renderiza (sin llamar
// al backend). Cuando los TRES tipos quedaron mapeados, manda los tres
// mapas en UNA sola llamada a POST /api/resolver_recursos (reescribe
// personajes/ubicacion/props por nombre EXACTO) y vuelca la secuencia
// reescrita de vuelta via hooks.aplicarSecuencia -- recien ahi
// hooks.onCambio() habilita guardar/confirmar.
async function resolRecAplicarSiCompleto(prefijo, contenedor, hooks) {
  const st = resolRecEstado[prefijo];
  if (!st || !resolRecCompleto(prefijo)) {
    resolRecRenderYBind(prefijo, contenedor, _resolRecFaltantesActuales(prefijo), hooks);
    return;
  }

  // Cada faltante resuelto es o bien un mapeo (nombreFinal) o bien
  // "ignorado" (se elimina del campo estructurado, ver _eliminar_
  // personajes_de_planos/_eliminar_props_de_planos en app.py) -- nunca
  // ambos a la vez, se separan aca antes de armar el body.
  const mapaDe = (tipo) => {
    const m = {};
    st[tipo].faltantes.forEach((n) => {
      const r = st[tipo].mapa[n];
      if (r && !r.ignorado) m[n] = r.nombreFinal;
    });
    return m;
  };
  const ignorarDe = (tipo) => st[tipo].faltantes.filter((n) => st[tipo].mapa[n]?.ignorado);

  try {
    const r = await fetch("/api/resolver_recursos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secuencia: hooks.obtenerSecuencia(),
        mapa_personajes: mapaDe("personajes"),
        mapa_ubicaciones: mapaDe("ubicaciones"),
        mapa_props: mapaDe("props"),
        ignorar_personajes: ignorarDe("personajes"),
        ignorar_props: ignorarDe("props"),
        ignorar_ubicaciones: ignorarDe("ubicaciones"),
      }),
    });
    const data = await r.json();
    if (!r.ok) {
      avisar(I18N.t("app.resolRecAplicarSiCompleto.error_al_resolver_recursos", { v: mensajeDeError(data, r.status) }));
      return;
    }
    hooks.aplicarSecuencia(data.secuencia);
    resolRecRenderYBind(prefijo, contenedor, data.faltantes, hooks);
  } catch (err) {
    avisar(I18N.t("app.resolRecAplicarSiCompleto.error_al_resolver_recursos_2", { message: err.message }));
  }
}

// ──────────────────────────────────────────────
// Modo "Guion → Secuencia": pega un guion en texto libre, el LLM lo
// convierte al esquema v2 (guion.generar_secuencia_desde_guion via
// /api/guion_a_json), y el resultado se muestra en un editor JSON EDITABLE
// con coste estimado y recursos faltantes -- nunca se escribe nada a disco
// hasta que el usuario pulsa "Guardar secuencia" (POST /api/guardar_secuencia).
// ──────────────────────────────────────────────

// Evita relanzar la misma llamada al LLM por error (cada click cuesta una
// llamada real): mientras el guion/proyecto/interruptor no cambien despues de
// preparar, "Preparar storyboard" queda deshabilitado como "Storyboard
// preparado ✓"; para rehacerlo hay que usar "Volver a preparar", aparte y con
// confirmacion. Guarda la CLAVE (guion+proyecto+interruptor) que produjo el
// JSON actual, o null si todavia no se preparo o quedo obsoleta.
let guionUltimoPreparado = null;

// Selector «Encuadres» del panel Guion → Storyboard: «segun_accion» (por defecto, recomendado) o «generales» (cobertura).
// Se recuerda la ultima eleccion; sin ella (o sin localStorage) vale «segun_accion», en todos los formatos.
const CLAVE_ENCUADRES = "filmmakingui.cine.encuadres";
function guionEncuadresGuardado() {
  try { return localStorage.getItem(CLAVE_ENCUADRES) === "generales" ? "generales" : "segun_accion"; } catch (e) { return "segun_accion"; }
}
function guionSoloGenerales() {
  const sel = document.getElementById("guion-encuadres");
  return (sel ? sel.value : guionEncuadresGuardado()) === "generales";
}

function _guionClaveActual() {
  const texto = document.getElementById("guion-texto")?.value.trim() || "";
  const proyecto = document.getElementById("guion-proyecto-nombre")?.value.trim() || "";
  const soloGenerales = guionSoloGenerales();
  return JSON.stringify([texto, proyecto, soloGenerales]);
}

function actualizarBotonPrepararGuion() {
  const boton = document.getElementById("btn-generar-secuencia");
  const rehacer = document.getElementById("btn-rehacer-secuencia");
  if (!boton) return;
  const listo = guionUltimoPreparado !== null && guionUltimoPreparado === _guionClaveActual();
  boton.disabled = listo;
  boton.textContent = listo ? I18N.t("app.actualizarBotonPrepararGuion.storyboard_preparado") : I18N.t("app.actualizarBotonPrepararGuion.preparar_storyboard");
  boton.classList.toggle("btn-gasto", !listo);
  rehacer?.classList.toggle("hidden", !listo);
}

// ── Proyecto fijo y editor de storyboard que se cierra (1.6.1) ──────────────
// El nombre de un proyecto se elige UNA vez, al crearlo («Nuevo proyecto»). En
// Guion a Storyboard y JSON (avanzado) se muestra como texto fijo, y todo
// guardado lleva `proyecto_activo`: el servidor rechaza escribir en otro.
function proyectoActivoCine() {
  return cineProyecto && cineProyecto !== PROYECTO_SUELTOS ? cineProyecto : "";
}

function proyectoFijoHtml() {
  const p = proyectoActivoCine();
  const cuerpo = p
    ? `<strong>${escapeHtml(p)}</strong>`
    : `<span>${I18N.t("app.proyectoFijo.sin_proyecto")}</span> <button type="button" class="mini-btn" data-abrir-nuevo-proyecto>${I18N.t("app.mostrarCine.nuevo_proyecto")}</button>`;
  return `<div class="proyecto-fijo" id="guion-proyecto-fijo"><input type="hidden" id="guion-proyecto-nombre" value="${escapeHtml(p)}">${cuerpo}</div>`;
}

// Al cambiar de proyecto con Guion a Storyboard abierto: nombre fijo al día y
// configuración cinematográfica según sea de animación o de imagen real.
function refrescarProyectoFijo() {
  const caja = document.getElementById("guion-proyecto-fijo");
  if (!caja || document.getElementById("guion-proyecto-nombre").value === proyectoActivoCine()) return;
  caja.outerHTML = proyectoFijoHtml();
  const bloque = document.getElementById("cine-config-panel");
  if (bloque) {
    const eraAnimacion = !bloque.querySelector("#cine-config-toggle") && !bloque.querySelector("#cine-config-facil");
    if (esProyectoAnimacion(proyectoActivoCine()) !== eraAnimacion) {
      bloque.outerHTML = renderConfigCinematograficaHtml(proyectoActivoCine());
      bindConfigCinematografica();
    }
  }
  actualizarBotonPrepararGuion();
}

document.addEventListener("click", (e) => {
  if (e.target.closest?.("[data-abrir-nuevo-proyecto]")) {
    document.getElementById("nuevo-proyecto-panel")?.classList.remove("hidden");
    document.getElementById("nuevo-proyecto-nombre")?.focus();
    return;
  }
  const editar = e.target.closest?.("[data-editar-json]");
  if (editar) abrirEditorStoryboard(editar.dataset.editarJson);
});

// POST /api/guardar_secuencia (siempre con .bak del anterior). Devuelve la
// respuesta o lanza Error con el detalle (y `errores` si el servidor los da).
async function postGuardarSecuencia(proyecto, secuencia, orientacion, aceptarConflicto = false) {
  const activo = proyectoActivoCine();
  const r = await fetch("/api/guardar_secuencia", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proyecto, secuencia, orientacion, proyecto_activo: activo || null, nuevo: !activo, aceptar_conflicto_orientacion: aceptarConflicto }),
  });
  const data = await r.json().catch(() => ({}));
  if (r.ok) { recordarOrientacion(orientacion); return data; }
  const d = data.detail;
  // 1.33.3: el JSON dice una orientación y se ha elegido otra: se avisa ANTES de guardar.
  if (r.status === 409 && d && typeof d === "object" && d.codigo === "conflicto_orientacion") {
    if (!await confirmarAccion(I18N.t("app.postGuardarSecuencia.conflicto_orientacion", { json: d.json, elegida: d.elegida }))) {
      throw new Error(I18N.t("app.postGuardarSecuencia.guardado_cancelado"));
    }
    return postGuardarSecuencia(proyecto, secuencia, orientacion, true);
  }
  if (typeof d === "string") throw new Error(d);
  const extra = d?.errores?.join("; ")
    || Object.entries(d?.faltantes || {}).filter(([, v]) => v?.length).map(([k, v]) => `${k}: ${v.join(", ")}`).join("; ");
  const error = new Error(`${d?.mensaje || I18N.t("app.postGuardarSecuencia.http", { status: r.status })}${extra ? ` — ${extra}` : ""}`);
  error.errores = d?.errores || null;
  throw error;
}

// Editor JSON de un modo ("guion" | "storyboard"): caja del editor y barra
// que lo sustituye mientras está cerrado (con el botón «Editar JSON»).
const EDITOR_STORYBOARD = {
  guion: { caja: "guion-editor-caja", barra: "guion-guardado-barra", editor: "guion-json-editor" },
  storyboard: { caja: "storyboard-editor-caja", barra: "storyboard-cerrado", editor: "storyboard-json" },
};

function cerrarEditorStoryboard(modo, texto) {
  const ids = EDITOR_STORYBOARD[modo];
  const barra = document.getElementById(ids.barra);
  if (!barra) return;
  barra.innerHTML = `<span class="json-ok">${escapeHtml(texto)}</span> `
    + `<button type="button" class="mini-btn" data-editar-json="${modo}">${I18N.t("app.editorStoryboard.editar_json")}</button>`;
  barra.classList.remove("hidden");
  document.getElementById(ids.caja)?.classList.add("hidden");
}

function abrirEditorStoryboard(modo) {
  const ids = EDITOR_STORYBOARD[modo];
  document.getElementById(ids.barra)?.classList.add("hidden");
  document.getElementById(ids.caja)?.classList.remove("hidden");
  document.getElementById(ids.editor)?.focus();
}

// Tras guardar con éxito: editor cerrado, aviso «Guardado en x_cine.json» y la
// vista en el storyboard guardado (la galería del proyecto).
async function trasGuardarStoryboard(modo, data, { irAGaleria = true } = {}) {
  const archivo = `${data.proyecto}_cine.json`;
  cerrarEditorStoryboard(modo, I18N.t("app.editorStoryboard.guardado", { archivo: archivo, planos: data.total_planos ?? 0 })
    + (data.backup ? ` ${I18N.t("app.editorStoryboard.copia_bak")}` : ""));
  avisarOrigenGuardado({ origen_guardado: archivo });
  cineProyecto = data.proyecto;
  storyboardProyectoRender = data.proyecto;
  await cargarSelectorProyectos();
  await cargarGaleriaCine();
  if (irAGaleria) document.getElementById("cine-galeria")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderModoGuion() {
  const panel = document.getElementById("cine-panel");
  guionUltimoPreparado = null;
  panel.innerHTML = `
    <div class="cine-form">
      <label>${I18N.t("app.renderModoGuion.guion_texto_libre_en_espanol")}</label>
      <textarea id="guion-texto" class="guion-textarea" placeholder="${I18N.t("app.renderModoGuion.pega_aqui_el_guion_completo")}"></textarea>
      <label>${I18N.t("app.renderModoGuion.nombre_del_proyecto")}</label>
      ${proyectoFijoHtml()}
      <label for="guion-encuadres">${I18N.t("app.renderModoGuion.encuadres_etiqueta")}</label>
      <select id="guion-encuadres">
        <option value="segun_accion" ${guionEncuadresGuardado() === "segun_accion" ? "selected" : ""}>${I18N.t("app.renderModoGuion.encuadres_segun_accion")}</option>
        <option value="generales" ${guionEncuadresGuardado() === "generales" ? "selected" : ""}>${I18N.t("app.renderModoGuion.encuadres_primero_generales")}</option>
      </select>
      <p class="ayuda-campo">${I18N.t("app.renderModoGuion.con_el_interruptor_activo_todo")}</p>
      ${orientacionSelectorHtml("guion-orientacion")}
      <p class="ayuda-campo" id="guion-orientacion-aviso" aria-live="polite"></p>
      ${renderConfigCinematograficaHtml()}
      <div class="guion-generar-fila">
        <button type="button" class="mini-btn btn-gasto" id="btn-generar-secuencia">${I18N.t("app.renderModoGuion.preparar_storyboard")}</button>
        <button type="button" class="mini-btn btn-gasto hidden" id="btn-rehacer-secuencia">${I18N.t("app.renderModoGuion.volver_a_preparar")}</button>
      </div>
      <p class="estado-linea" id="guion-estado"></p>
    </div>
    <div id="guion-resultado"></div>`;

  bindConfigCinematografica();
  conectarCosteGuion();
  // El nombre del proyecto es fijo (1.6.1): al cambiar de proyecto lo pone
  // al dia refrescarProyectoFijo(), desde actualizarProyectoActualInfo().
  document.getElementById("guion-texto").addEventListener("input", actualizarBotonPrepararGuion);
  // 1.33.3: formato ANTES de generar. Si el guion lo pide (9:16, vertical, reel, TikTok, Shorts…) el selector se pone solo, salvo que la persona ya lo haya tocado.
  const selOrientacion = document.getElementById("guion-orientacion");
  const avisoOrientacion = document.getElementById("guion-orientacion-aviso");
  selOrientacion.addEventListener("change", () => { selOrientacion.dataset.manual = "1"; avisoOrientacion.textContent = ""; recordarOrientacion(selOrientacion.value); });
  document.getElementById("guion-texto").addEventListener("input", (e) => {
    if (selOrientacion.dataset.manual) return;
    const detectada = detectarOrientacionGuion(e.target.value);
    if (detectada && selOrientacion.value !== detectada) selOrientacion.value = detectada;
    avisoOrientacion.textContent = detectada ? I18N.t("app.renderModoGuion.orientacion_detectada", { v: detectada }) : "";
  });
  if (proyectoActivoCine()) {   // un proyecto ya guardado conserva SU orientación (la lee de la raíz de su JSON)
    const proyectoAbierto = proyectoActivoCine();
    fetchJson(`/api/proyectos/${encodeURIComponent(proyectoAbierto)}/origen`).then((d) => {
      if (d && ["16:9", "9:16", "1:1"].includes(d.orientacion) && !selOrientacion.dataset.manual && proyectoAbierto === proyectoActivoCine()) selOrientacion.value = d.orientacion;
    }).catch(() => {});
  }
  document.getElementById("guion-encuadres").addEventListener("change", (e) => {
    try { localStorage.setItem(CLAVE_ENCUADRES, e.target.value); } catch (err) { /* sin almacenamiento: no se recuerda */ }
    actualizarBotonPrepararGuion();
  });
  document.getElementById("btn-generar-secuencia").addEventListener("click", generarSecuenciaDesdeGuion);
  document.getElementById("btn-rehacer-secuencia").addEventListener("click", async () => {
    const ok = await confirmarAccion(
      I18N.t("app.renderModoGuion.volver_a_preparar_el_storyboard"),
      { confirmar: I18N.t("app.renderModoGuion.volver_a_preparar") },
    );
    if (!ok) return;
    generarSecuenciaDesdeGuion();
  });
  actualizarBotonPrepararGuion();
}

// 1.28.15: el coste estimado de «Preparar storyboard» se ve en el botón mientras se escribe el guion.
function conectarCosteGuion() {
  const area = document.getElementById("guion-texto");
  const boton = document.getElementById("btn-generar-secuencia");
  if (!area || !boton) return;
  let t = null;
  const actualizar = async () => {
    let est = null;
    try { est = await estimarCosteGuion(area.value, false); } catch (err) { return; }
    pintarCosteBoton(boton, area.value.trim() ? `≈ ${fmtUsd(est.coste)}` : "≈ $ ?");
  };
  area.addEventListener("input", () => { clearTimeout(t); t = setTimeout(actualizar, 400); });
  actualizar();
}

async function estimarCosteGuion(texto, enPartes) {
  const r = await fetch("/api/guion_a_json/estimar", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guion: texto, en_partes: !!enPartes }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function pintarCosteBoton(boton, texto) {
  let s = boton.querySelector(".coste-boton");
  if (!s) { s = document.createElement("span"); s.className = "coste-boton"; boton.appendChild(s); }
  s.textContent = texto;
}

async function generarSecuenciaDesdeGuion(opciones) {
  const enPartes = !!(opciones && opciones.enPartes === true);   // «Generar en partes» tras un JSON cortado
  const texto = document.getElementById("guion-texto").value.trim();
  const proyecto = document.getElementById("guion-proyecto-nombre").value.trim();
  const soloGenerales = guionSoloGenerales();
  const estadoEl = document.getElementById("guion-estado");
  const boton = document.getElementById("btn-generar-secuencia");

  if (!texto) {
    estadoEl.textContent = I18N.t("app.generarSecuenciaDesdeGuion.pega_un_guion_primero");
    return;
  }
  if (!proyecto) {
    estadoEl.textContent = I18N.t("app.proyectoFijo.elige_o_crea");
    return;
  }

  // 1.28.15: coste estimado y confirmación según el umbral de Ajustes, como cualquier acción que gasta.
  if (!(opciones && opciones.confirmado)) {
    let est = null;
    try { est = await estimarCosteGuion(texto, enPartes); } catch (err) { est = null; }
    const ok = await confirmarGasto(I18N.t("app.generarSecuenciaDesdeGuion.confirmar_coste",
      { coste: est ? fmtUsd(est.coste) : "?", modelo: est ? est.modelo : "" }), est ? est.coste : null);
    if (!ok) return;
  }

  boton.disabled = true;
  document.getElementById("btn-rehacer-secuencia")?.setAttribute("disabled", "disabled");
  estadoEl.classList.remove("estado-error");
  estadoEl.textContent = I18N.t(enPartes ? "app.generarSecuenciaDesdeGuion.preparando_en_partes" : "app.generarSecuenciaDesdeGuion.preparando_el_storyboard_con_el");

  try {
    const r = await fetch("/api/guion_a_json", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        guion: texto, proyecto, solo_planos_generales: soloGenerales, en_partes: enPartes,
        orientacion: document.getElementById("guion-orientacion")?.value || null,
        cine_config: esProyectoAnimacion(proyecto) ? null : resolverConfigCinematografica(),
      }),
    });
    const data = await r.json();
    if (!r.ok) {
      if (data.detail && typeof data.detail === "object" && data.detail.codigo === "json_incompleto") {
        mostrarGuionIncompleto(data.detail, proyecto);
        return;
      }
      const detalle = mensajeDeError(data, r.status);
      throw new Error(detalle || I18N.t("app.generarSecuenciaDesdeGuion.http", { status: r.status }));
    }
    estadoEl.textContent = "";
    document.getElementById("guion-incompleto")?.remove();
    guionUltimoPreparado = _guionClaveActual();
    mostrarResultadoGuion(data, proyecto);
    // Lleva la vista al resultado y resalta "Guardar storyboard" como
    // siguiente accion -- evita que se vuelva a pulsar "Preparar" por no
    // haber visto que el JSON ya esta listo mas abajo.
    document.getElementById("guion-resultado")?.scrollIntoView({ behavior: "smooth", block: "start" });
    const btnGuardar = document.getElementById("btn-guardar-secuencia");
    btnGuardar?.classList.add("resaltar-accion");
    setTimeout(() => btnGuardar?.classList.remove("resaltar-accion"), 2600);
  } catch (err) {
    estadoEl.classList.add("estado-error");
    estadoEl.textContent = I18N.t("app.generarSecuenciaDesdeGuion.error", { message: err.message });
  } finally {
    actualizarBotonPrepararGuion();
    document.getElementById("btn-rehacer-secuencia")?.removeAttribute("disabled");
  }
}

// El modelo cortó la respuesta (guion muy largo): mensaje claro y tres salidas, sin perder lo ya hecho.
function mostrarGuionIncompleto(d, proyecto) {
  const estadoEl = document.getElementById("guion-estado");
  estadoEl.textContent = "";
  const mensaje = String(d.mensaje || "").split("\n\nRespuesta cruda")[0];
  const recuperadas = d.recuperado ? (d.recuperado.total_escenas || 0) : 0;
  const caja = document.getElementById("guion-resultado");
  caja.innerHTML = `<div class="cine-form" id="guion-incompleto">
      <p class="guion-incompleto-msg" role="alert">${escapeHtml(I18N.t("app.generarSecuenciaDesdeGuion.error", { message: mensaje }))}</p>
      <div class="guion-generar-fila">
      <button type="button" class="mini-btn btn-gasto" id="btn-guion-reintentar">${I18N.t("app.generarSecuenciaDesdeGuion.reintentar")}</button>
      <button type="button" class="mini-btn btn-gasto" id="btn-guion-partes">${I18N.t("app.generarSecuenciaDesdeGuion.generar_en_partes")}</button>
      ${recuperadas ? `<button type="button" class="mini-btn" id="btn-guion-recuperado">${I18N.t("app.generarSecuenciaDesdeGuion.cargar_recuperado", { n: recuperadas })}</button>` : ""}
      </div>
    </div>`;
  document.getElementById("btn-guion-reintentar").addEventListener("click", () => generarSecuenciaDesdeGuion());
  document.getElementById("btn-guion-partes").addEventListener("click", async () => {
    const ok = await confirmarAccion(I18N.t("app.generarSecuenciaDesdeGuion.confirmar_partes"),
      { confirmar: I18N.t("app.generarSecuenciaDesdeGuion.confirmar_partes_boton") });
    if (ok) generarSecuenciaDesdeGuion({ enPartes: true, confirmado: true });   // ya confirmó el coste de las partes
  });
  document.getElementById("btn-guion-recuperado")?.addEventListener("click", () => {
    mostrarResultadoGuion(d.recuperado, proyecto);
    estadoEl.textContent = I18N.t("app.generarSecuenciaDesdeGuion.recuperado_cargado");
  });
}

let guionDialogosPendientes = null;

function mostrarResultadoGuion(data, proyecto) {
  // Secuencia nueva -> el mapa de resolucion de recursos de una secuencia
  // anterior (si la hubo) ya no aplica.
  delete resolRecEstado["guion"];
  guionDialogosPendientes = data.dialogos && Object.keys(data.dialogos).length ? { proyecto, dialogos: data.dialogos } : null;
  const resultadoEl = document.getElementById("guion-resultado");
  resultadoEl.innerHTML = `
    <p class="resumen-secuencia" id="guion-resumen"></p>
    <div id="guion-aviso-faltantes"></div>
    <div id="guion-aviso-errores"></div>
    <div id="guion-aviso-cobertura"></div>
    <div id="guion-coste-box"></div>
    <div class="storyboard-cerrado hidden" id="guion-guardado-barra"></div>
    <div class="cine-form" id="guion-editor-caja">
      <label>${I18N.t("app.mostrarResultadoGuion.storyboard_en_formato_json_editable")}</label>
      <textarea id="guion-json-editor" class="guion-json-editor"></textarea>
      <p class="json-error" id="guion-json-error"></p>
      <button type="button" class="mini-btn btn-primary" id="btn-guardar-secuencia">${I18N.t("app.mostrarResultadoGuion.guardar_storyboard")}</button>
      <p class="estado-linea" id="guion-guardar-estado"></p>
    </div>`;

  const editor = document.getElementById("guion-json-editor");
  editor.value = JSON.stringify(data.secuencia, null, 2);
  const selFormato = document.getElementById("guion-orientacion");
  if (selFormato && ["16:9", "9:16", "1:1"].includes(data.orientacion)) selFormato.value = data.orientacion;

  renderResumenGuion(data.total_escenas, data.total_planos);
  renderAvisoFaltantesGuion(data.faltantes);
  renderAvisoErroresGuion(data.errores_validacion);
  guionElementosClave = (data.cobertura && data.cobertura.elementos) || [];
  renderAvisoCoberturaGuion(data.secuencia);
  renderCosteBoxGuion(data.coste_estimado);

  let debounceId = null;
  editor.addEventListener("input", () => {
    clearTimeout(debounceId);
    debounceId = setTimeout(() => actualizarEditorGuion(proyecto), 350);
  });

  const botonGuardarSec = document.getElementById("btn-guardar-secuencia");
  botonGuardarSec.guardar = () => guardarSecuenciaDesdeGuion(proyecto);   // 1.35.1: lo usa «Continuar a Imágenes» del botón principal
  botonGuardarSec.addEventListener("click", botonGuardarSec.guardar);
}

function renderResumenGuion(totalEscenas, totalPlanos) {
  const el = document.getElementById("guion-resumen");
  if (el) el.textContent = I18N.t("app.renderResumenGuion.escena_s_plano_s", { totalEscenas: totalEscenas, totalPlanos: totalPlanos });
}

// Antes mostraba solo un texto "Faltan crear: ..."; ahora delega en el
// panel de resolucion compartido de los TRES tipos (ver bloque "Resolucion
// de RECURSOS faltantes" mas arriba) -- mismo nombre/firma, para no tocar
// los dos call sites (mostrarResultadoGuion / actualizarEditorGuion) que ya
// la llaman.
function renderAvisoFaltantesGuion(faltantes) {
  const contenedor = document.getElementById("guion-aviso-faltantes");
  const boton = document.getElementById("btn-guardar-secuencia");
  if (!contenedor) return;
  const hooks = {
    obtenerSecuencia: () => JSON.parse(document.getElementById("guion-json-editor").value),
    aplicarSecuencia: (secuenciaNueva) => {
      const ed = document.getElementById("guion-json-editor");
      if (ed) ed.value = JSON.stringify(secuenciaNueva, null, 2);
    },
    onCambio: () => { if (boton) Bloqueos.explicar(boton, resolRecCompleto("guion") ? "" : I18N.t("bloqueos.recursos_faltan")); },
    obtenerProyecto: () => document.getElementById("guion-proyecto-nombre")?.value.trim() || "",
  };
  resolRecRenderYBind("guion", contenedor, faltantes, hooks);
}

// 1.28.7: ¿el storyboard muestra lo que pidió el usuario? Los elementos clave los lista el LLM con sus términos en inglés;
// aquí se vuelve a comprobar en cada edición del JSON (misma regla que guion.comprobar_cobertura).
let guionElementosClave = [];

function coberturaGuion(secuencia, elementos) {
  const textos = [];
  for (const e of (secuencia && secuencia.escenas) || []) {
    for (const p of (e && e.planos) || []) {
      textos.push(["prompt", "movimiento_video", "movimiento"].map((k) => String((p || {})[k] || "")).join(" ").toLowerCase());
    }
  }
  const aparece = (t, texto) => new RegExp(`(?<![a-z])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(texto);
  return elementos.filter((el) => !textos.some((texto) => (el.en || []).some((t) => aparece(t, texto))));
}

function renderAvisoCoberturaGuion(secuencia) {
  const el = document.getElementById("guion-aviso-cobertura");
  if (!el) return;
  if (!guionElementosClave.length) { el.innerHTML = ""; return; }
  const faltan = coberturaGuion(secuencia, guionElementosClave);
  el.innerHTML = faltan.length
    ? `<div class="aviso-box errores" role="alert" id="guion-cobertura-faltan"><strong>${I18N.t("app.renderAvisoCoberturaGuion.faltan")}</strong>
        <ul>${faltan.map((f) => `<li>${I18N.t("app.renderAvisoCoberturaGuion.elemento", { elemento: escapeHtml(f.elemento), terminos: escapeHtml((f.en || []).join(", ")) })}</li>`).join("")}</ul>
        <p>${I18N.t("app.renderAvisoCoberturaGuion.como_corregir")}</p></div>`
    : `<p class="nota-campo" id="guion-cobertura-ok">${I18N.t("app.renderAvisoCoberturaGuion.cubre", { n: guionElementosClave.length })}</p>`;
}

function renderAvisoErroresGuion(errores) {
  const el = document.getElementById("guion-aviso-errores");
  if (!el) return;
  el.innerHTML = (errores && errores.length)
    ? `<div class="aviso-box errores"><strong>${I18N.t("app.renderAvisoErroresGuion.errores_de_validacion_corrigelos_antes")}</strong><ul>${errores.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul></div>`
    : "";
}

function renderCosteBoxGuion(coste) {
  const el = document.getElementById("guion-coste-box");
  if (!el) return;
  el.innerHTML = `
    <div class="coste-box">
      <p class="coste-titulo">${I18N.t("app.renderCosteBoxGuion.coste_estimado_no_es_un")}</p>
      <div class="coste-linea"><span>${I18N.t("app.renderCosteBoxGuion.crear_recursos_faltantes")}</span><span>${fmtUsd(coste.recursos_faltantes)}</span></div>
      <div class="coste-linea"><span>${I18N.t("app.renderCosteBoxGuion.generar_todos_los_planos")}</span><span>${fmtUsd(coste.planos)}</span></div>
      <div class="coste-linea total"><span>${I18N.t("app.renderCosteBoxGuion.total")}</span><span>${fmtUsd(coste.total)}</span></div>
      <p class="coste-nota">${I18N.t("app.renderCosteBoxGuion.estimacion_basada_en_precios_de")}</p>
    </div>`;
}

async function actualizarEditorGuion() {
  const editor = document.getElementById("guion-json-editor");
  const errorEl = document.getElementById("guion-json-error");
  const botonGuardar = document.getElementById("btn-guardar-secuencia");
  if (!editor) return;

  let secuencia;
  try {
    secuencia = JSON.parse(editor.value);
  } catch (err) {
    editor.classList.add("invalido");
    errorEl.textContent = I18N.t("app.actualizarEditorGuion.json_invalido", { message: err.message });
    botonGuardar.disabled = true;
    return;
  }
  editor.classList.remove("invalido");
  errorEl.textContent = "";
  botonGuardar.disabled = false;

  const { resumen, faltantes, coste } = await calcularFaltantesYCoste(secuencia);
  renderResumenGuion(resumen.totalEscenas, resumen.totalPlanos);
  renderAvisoFaltantesGuion(faltantes);
  renderAvisoCoberturaGuion(secuencia);
  renderCosteBoxGuion(coste);
  // Los errores de validacion del esquema (ids duplicados, look incompleto,
  // etc.) no se recalculan en el navegador -- se refrescan al volver a
  // generar, o al guardar (el servidor vuelve a validar y bloquea si falla).
}

async function guardarSecuenciaDesdeGuion(proyectoSugerido) {
  const editor = document.getElementById("guion-json-editor");
  const estadoEl = document.getElementById("guion-guardar-estado");
  const boton = document.getElementById("btn-guardar-secuencia");
  const proyecto = proyectoActivoCine();

  let secuencia;
  try {
    secuencia = JSON.parse(editor.value);
  } catch (err) {
    estadoEl.textContent = I18N.t("app.guardarSecuenciaDesdeGuion.json_invalido", { message: err.message });
    return;
  }
  if (!proyecto) {
    estadoEl.textContent = I18N.t("app.proyectoFijo.elige_o_crea");
    return;
  }
  // El storyboard se preparó para un proyecto concreto: no se guarda en otro
  // por haber cambiado de proyecto en el selector mientras tanto.
  if (proyectoSugerido && proyectoSugerido !== proyecto) {
    estadoEl.textContent = I18N.t("app.proyectoFijo.preparado_para_otro", { preparado: proyectoSugerido, activo: proyecto });
    return;
  }
  // Defensa en profundidad ademas del boton deshabilitado (ver
  // renderAvisoFaltantesGuion/resolRecCompleto): nunca guardar con
  // personajes/ubicaciones/props inventados sin resolver.
  if (!resolRecCompleto("guion")) {
    estadoEl.textContent = textoFaltantesResolucion("guion", secuencia) || I18N.t("app.guardarSecuenciaDesdeGuion.resuelve_los_personajes_ubicaciones_props");
    return;
  }

  const orientacion = document.getElementById("guion-orientacion")?.value || "16:9";

  boton.disabled = true;
  estadoEl.textContent = I18N.t("app.guardarSecuenciaDesdeGuion.guardando");
  try {
    const data = await postGuardarSecuencia(proyecto, secuencia, orientacion);
    estadoEl.textContent = "";
    // Tanda 3: los diálogos del guion se guardan aparte (sin tocar las claves del JSON del proyecto).
    if (guionDialogosPendientes && guionDialogosPendientes.proyecto === proyecto) {
      try { await Dialogos.importar(proyecto, guionDialogosPendientes.dialogos); } catch (e) { /* no bloquea el guardado */ }
      guionDialogosPendientes = null;
    }
    // 1.6.1: guardado -> editor cerrado, aviso y a la galería. Para volver a
    // editar, «Editar JSON». Si falla (catch), el editor sigue abierto.
    await trasGuardarStoryboard("guion", data);
    return true;
  } catch (err) {
    if (err.errores?.length) renderAvisoErroresGuion(err.errores);
    estadoEl.textContent = I18N.t("app.guardarSecuenciaDesdeGuion.error", { message: err.message });
  } finally {
    boton.disabled = false;
  }
}

function renderModoGuionCompleto() {
  const panel = document.getElementById("cine-panel");
  panel.innerHTML = `
    <div class="cine-form">
      <details class="json-ayuda" id="json-ayuda">
        <summary>${I18N.t("app.renderModoGuionCompleto.como_funciona")}</summary>
        <div id="json-ayuda-cuerpo"><p class="cargando">${I18N.t("app.renderModoGuionCompleto.cargando")}</p></div>
        <div class="storyboard-acciones json-ayuda-acciones">
          <button type="button" class="mini-btn" id="btn-json-ejemplo">${I18N.t("app.renderModoGuionCompleto.cargar_ejemplo")}</button>
          <button type="button" class="mini-btn btn-primary" id="btn-json-prompt-ia">${I18N.t("app.renderModoGuionCompleto.copiar_prompt_para_tu_ia")}</button>
          <a class="mini-btn" id="json-doc-link" href="/ayuda/json" target="_blank" rel="noopener">${I18N.t("app.renderModoGuionCompleto.documentacion_completa")}</a>
        </div>
        <textarea id="json-prompt-ia-texto" class="storyboard-textarea hidden" readonly rows="8" aria-label="${I18N.t("app.renderModoGuionCompleto.prompt_para_tu_ia")}"></textarea>
      </details>
      <label>${I18N.t("app.renderModoGuion.nombre_del_proyecto")}</label>
      <div class="proyecto-fijo" id="storyboard-proyecto-fijo">${proyectoActivoCine() ? `<strong>${escapeHtml(proyectoActivoCine())}</strong>` : `<span>${I18N.t("app.proyectoFijo.sin_proyecto_json")}</span>`}</div>
      <div class="storyboard-cerrado hidden" id="storyboard-cerrado"></div>
      <div id="storyboard-editor-caja">
      <label for="storyboard-json">${I18N.t("app.renderModoGuionCompleto.json_del_storyboard_formato")}</label>
      <textarea id="storyboard-json" class="storyboard-textarea" placeholder='{"proyecto": "mi_corto", "escenas": [{"id": "esc01_calle", "nombre": "Calle bajo la lluvia", "ubicacion": "calle_noche", "look": {"lente": "35mm", "grade": "cold blue desaturated, teal tones", "iluminacion": "night, heavy rain, neon reflections", "extra": "cinematic film still, natural skin texture, subtle film grain, practical light sources"}, "planos": [{"id": "p01", "personajes": "protagonista", "prompt": "walking alone, head lowered, soaked", "movimiento": "camera tracks beside him", "lente": null}]}]}'></textarea>
      <div id="storyboard-validacion" class="json-validacion"></div>
      <div id="storyboard-faltantes"></div>
      ${orientacionSelectorHtml("storyboard-orientacion")}
      <div class="storyboard-acciones">
        <button type="button" class="mini-btn btn-primary" id="btn-guardar-storyboard">${I18N.t("app.mostrarResultadoGuion.guardar_storyboard")}</button>
        <span id="storyboard-guardar-estado" class="estado-linea"></span>
      </div>
      </div>
      <div id="storyboard-coherencia"></div>
      <div class="storyboard-acciones">
        <select id="storyboard-modelo-imagen" title="${I18N.t("app.renderModoGuionCompleto.modelo_de_imagen_para_todos")}">${opcionesModeloImagenCineHtml(MODELO_SEEDREAM_ID)}</select>${hgExtrasHtml("imagen")}
        <button type="button" class="mini-btn btn-gasto" id="btn-generar-storyboard">${I18N.t("app.renderModoGuionCompleto.generar_storyboard_completo")}</button>
        <span class="coste-boton" id="storyboard-costo-imagen"></span>
        <button type="button" class="mini-btn btn-ver-prompt" id="btn-ver-prompts-storyboard">${I18N.t("app.renderModoGuionCompleto.ver_editar_prompts")}</button>
        <span id="storyboard-progreso" class="estado-linea"></span>
      </div>
      <div class="prompts-lote-panel hidden" id="prompts-storyboard-panel"></div>
      <div class="storyboard-acciones">
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.renderModoGuionCompleto.t_modelo_video")}</span><select id="storyboard-modelo">${opcionesModeloVideoHtml(MODELO_VIDEO_DEF)}</select></label>${hgExtrasHtml("video")}
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.renderModoGuionCompleto.t_duracion")}</span><input id="storyboard-duracion" value="5" placeholder='segundos o "auto"'></label>
        <span class="costo-estimado" id="storyboard-costo-estimado"></span>
        <label class="campo-t"><span class="etiqueta-campo">${I18N.t("app.renderModoGuionCompleto.t_resolucion")}</span><select id="storyboard-resolucion"></select></label>
        <button type="button" class="mini-btn btn-gasto" id="btn-animar-todo">${I18N.t("app.renderModoGuionCompleto.animar_todo")}</button>
        <button type="button" class="mini-btn btn-gasto" id="btn-animar-audio" title="${I18N.t("lipsync.animar_audio_ayuda")}">${I18N.t("lipsync.animar_audio")}</button>
        <span id="animar-todo-progreso" class="estado-linea"></span>
      </div>
      <div class="storyboard-acciones">
        <button type="button" class="mini-btn btn-primary btn-grande" id="btn-enviar-montaje" title="${escapeHtml(I18N.t("app.avisarOrigenGuardado.montaje_boton_ayuda"))}">${I18N.t("app.avisarOrigenGuardado.montaje_boton")}</button>
        <span id="enviar-montaje-estado" class="estado-linea"></span>
      </div>
    </div>`;

  storyboardProyectoRender = proyectoActivoCine();
  if (proyectoActivoCine()) {
    const proyectoCargado = proyectoActivoCine();
    fetchJson(`/api/proyectos/${encodeURIComponent(proyectoCargado)}/origen`)
      .then((datos) => {
        const ta = document.getElementById("storyboard-json");
        if (!ta || proyectoCargado !== proyectoActivoCine()) return;
        ta.value = JSON.stringify(datos, null, 2);
        if (datos.orientacion) document.getElementById("storyboard-orientacion").value = datos.orientacion;
        ta.dispatchEvent(new Event("input"));
        // 1.6.1: un storyboard ya guardado se abre con el editor cerrado.
        cerrarEditorStoryboard("storyboard", I18N.t("app.editorStoryboard.ya_guardado", { archivo: `${proyectoCargado}_cine.json` }));
      })
      .catch(() => {});
    cargarCoherenciaStoryboard(proyectoCargado);
  }

  document.getElementById("btn-generar-storyboard").addEventListener("click", generarStoryboard);
  document.getElementById("btn-guardar-storyboard").addEventListener("click", guardarStoryboardJson);
  document.getElementById("btn-json-ejemplo").addEventListener("click", () => abrirEditorStoryboard("storyboard"));
  conectarAyudaJson();
  document.getElementById("storyboard-orientacion")?.addEventListener("change", (e) => { e.target.dataset.manual = "1"; recordarOrientacion(e.target.value); });
  document.getElementById("storyboard-json").addEventListener("input", (e) => {
    // 1.33.3: la orientación vive en la raíz del JSON; el selector la lee de ahí (salvo que la persona ya haya elegido otra).
    const sel = document.getElementById("storyboard-orientacion");
    if (sel && !sel.dataset.manual) {
      try { const o = JSON.parse(e.target.value).orientacion; if (["16:9", "9:16", "1:1"].includes(o)) sel.value = o; } catch (err) { /* JSON a medias */ }
    }
    clearTimeout(storyboardTimerValidar);
    storyboardTimerValidar = setTimeout(validarStoryboardJson, 400);
  });
  validarStoryboardJson();
  // Primera vez en «JSON (avanzado)»: recorrido de 3 pasos (tutoriales.js).
  window.Tutoriales?.abrirSiNuevo?.("cine/json");
  document.getElementById("btn-ver-prompts-storyboard").addEventListener("click", () =>
    alternarPanelPromptsLote(document.getElementById("prompts-storyboard-panel"), {
      url: "/api/storyboard/prompts",
      body: () => {
        const datos = JSON.parse(document.getElementById("storyboard-json").value);
        return { proyecto: proyectoActivoCine() || datos.proyecto, escenas: datos.escenas,
                 orientacion: document.getElementById("storyboard-orientacion")?.value || "16:9",
                 modelo: document.getElementById("storyboard-modelo-imagen")?.value || MODELO_SEEDREAM_ID };
      },
      aplicar: aplicarEnJsonStoryboard,
    }));
  document.getElementById("btn-animar-todo").addEventListener("click", animarTodo);
  document.getElementById("btn-enviar-montaje").addEventListener("click", enviarTodoAMontaje);
  document.getElementById("btn-animar-audio").addEventListener("click", () => {
    if (!cineProyecto) return;
    Lipsync.animarConAudio(cineProyecto);
  });

  // Costo de "Generar storyboard completo": total de planos del JSON pegado
  // x precio del modelo elegido -- se recalcula al tipear el JSON o cambiar
  // el modelo (mismo patron que "Generar escena"/"Regenerar plano", ver
  // manejarInputCostoEstimado, pero este panel no pasa por ese contenedor
  // delegado asi que tiene sus propios listeners).
  const actualizarCostoStoryboardImagen = () => {
    const costoEl = document.getElementById("storyboard-costo-imagen");
    if (!costoEl) return;
    let datos;
    try {
      datos = JSON.parse(document.getElementById("storyboard-json").value);
    } catch {
      pintarCoste(costoEl, "");
      return;
    }
    const total = (datos.escenas || []).reduce((acc, e) => acc + ((e.planos || []).length), 0);
    const coste = costeStoryboardJson(datos, document.getElementById("storyboard-modelo-imagen").value);
    pintarCoste(costoEl, coste == null ? I18N.t("app.actualizarCostoStoryboardImagen.coste_desconocido_plano_s", { total: total }) : I18N.t("app.actualizarCostoStoryboardImagen.estimado_plano_s", { coste: fmtUsd(coste), total: total }));
  };
  document.getElementById("storyboard-json").addEventListener("input", actualizarCostoStoryboardImagen);
  document.getElementById("storyboard-modelo-imagen").addEventListener("change", actualizarCostoStoryboardImagen);
  actualizarCostoStoryboardImagen();

  const selectStoryboardResolucion = document.getElementById("storyboard-resolucion");
  const actualizarCostoStoryboard = async () => {
    const el = document.getElementById("storyboard-costo-estimado");
    const modeloVideo = document.getElementById("storyboard-modelo").value;
    const duracionVideo = document.getElementById("storyboard-duracion").value;
    if (esModeloHiggsfield(modeloVideo)) {
      const c = await costeHiggsfield(modeloVideo, parametrosVideoHiggsfield(document.getElementById("storyboard-modelo"), duracionVideo, selectStoryboardResolucion.value));
      el.textContent = (" " + I18N.t("app.actualizarCostoStoryboard.por_video", { texto: c.texto }) + "");
      return;
    }
    el.textContent = costoEstimadoTexto(modeloVideo, duracionVideo, selectStoryboardResolucion.value);
  };
  document.getElementById("storyboard-modelo").parentElement.addEventListener("change", (e) => {
    if (e.target.closest(".hg-extras")) actualizarCostoStoryboard();
  });
  document.getElementById("storyboard-modelo").addEventListener("change", () => {
    actualizarSelectResolucion(selectStoryboardResolucion, document.getElementById("storyboard-modelo").value);
    actualizarCostoStoryboard();
  });
  selectStoryboardResolucion.addEventListener("change", actualizarCostoStoryboard);
  document.getElementById("storyboard-duracion").addEventListener("input", actualizarCostoStoryboard);
  actualizarSelectResolucion(selectStoryboardResolucion, document.getElementById("storyboard-modelo").value);
  actualizarCostoStoryboard();
}

// ── «JSON (avanzado)» (1.0.12): ayuda, ejemplo, prompt para la IA del usuario
// y validacion al pegar (errores por escena/plano y nombres que no existen,
// con el mismo panel de resolucion que Guion a Storyboard). Formato en
// core/formato_storyboard.py (GET /api/storyboard/formato).
let storyboardTimerValidar = null;
let storyboardValidacion = null;  // ultima respuesta de /api/storyboard/validar

function conectarAyudaJson() {
  const cuerpo = document.getElementById("json-ayuda-cuerpo");
  fetchJson("/api/storyboard/formato").then((f) => {
    if (!cuerpo.isConnected) return;
    const filas = (nivel) => f.campos.filter((c) => c.nivel === nivel).map((c) =>
      `<tr><td><code>${escapeHtml(c.campo)}</code></td><td>${c.obligatorio ? I18N.t("app.filas.span_class_json_obl_obligatorio") : I18N.t("app.filas.span_class_json_opc_opcional")}</td><td>${escapeHtml(c.descripcion)}</td></tr>`).join("");
    cuerpo.innerHTML = `
      <p>${I18N.t("app.conectarAyudaJson.intro_html")}</p>
      <pre class="json-arbol">${I18N.t("app.conectarAyudaJson.proyecto_escenas_id_nombre_ubicacion")}</pre>
      ${["proyecto", "escena", "look", "plano"].map((n) => `<h4>${escapeHtml(f.niveles[n])}</h4><table class="json-campos"><tbody>${filas(n)}</tbody></table>`).join("")}
      <h4>${I18N.t("app.conectarAyudaJson.reglas")}</h4>
      <ol class="json-reglas">${f.reglas.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ol>`;
  }).catch((err) => { cuerpo.textContent = I18N.t("app.conectarAyudaJson.no_se_pudo_cargar_la", { message: err.message }); });

  document.getElementById("btn-json-ejemplo").addEventListener("click", async () => {
    const ta = document.getElementById("storyboard-json");
    if (ta.value.trim() && !await confirmarAccion(I18N.t("app.conectarAyudaJson.se_sustituye_el_contenido_del"))) return;
    const f = await fetchJson("/api/storyboard/formato");
    ta.value = JSON.stringify(f.ejemplo, null, 2);
    ta.dispatchEvent(new Event("input"));
    avisoBreve(I18N.t("app.conectarAyudaJson.ejemplo_cargado_2_escenas_y"));
  });

  document.getElementById("btn-json-prompt-ia").addEventListener("click", async () => {
    const zona = document.getElementById("json-prompt-ia-texto");
    try {
      const d = await fetchJson(`/api/storyboard/prompt_ia?proyecto=${encodeURIComponent(cineProyecto || "")}`);
      zona.value = d.prompt;
      let copiado = false;
      try {
        await navigator.clipboard.writeText(d.prompt);
        copiado = true;
      } catch (e) { /* sin portapapeles: se muestra para copiarlo a mano */ }
      zona.classList.toggle("hidden", copiado);
      if (copiado) {
        avisoBreve(I18N.t("app.conectarAyudaJson.prompt_copiado_con_personajes_ubicaciones", { personajes: d.personajes, ubicaciones: d.ubicaciones, props: d.props }));
      } else {
        zona.focus();
        zona.select();
        avisoBreve(I18N.t("app.conectarAyudaJson.no_se_pudo_copiar_solo"));
      }
    } catch (err) {
      avisar(I18N.t("app.conectarAyudaJson.no_se_pudo_preparar_el", { message: err.message }));
    }
  });
}

// Lleva el cursor del editor a la linea `linea` (1 = primera).
function irALineaJson(linea, columna = 1) {
  const ta = document.getElementById("storyboard-json");
  if (!ta) return;
  const lineas = ta.value.split("\n");
  let pos = 0;
  for (let i = 0; i < Math.min(linea - 1, lineas.length); i++) pos += lineas[i].length + 1;
  pos += Math.max(0, columna - 1);
  ta.focus();
  ta.setSelectionRange(pos, Math.min(ta.value.length, pos + 1));
  const alto = parseFloat(getComputedStyle(ta).lineHeight) || 18;
  ta.scrollTop = Math.max(0, (linea - 3) * alto);
}

async function validarStoryboardJson() {
  const ta = document.getElementById("storyboard-json");
  const caja = document.getElementById("storyboard-validacion");
  if (!ta || !caja) return;
  if (!ta.value.trim()) {
    storyboardValidacion = null;
    caja.innerHTML = "";
    ta.classList.remove("invalido");
    document.getElementById("storyboard-faltantes").innerHTML = "";
    return;
  }
  let v;
  try {
    const r = await fetch("/api/storyboard/validar", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texto: ta.value, proyecto: cineProyecto || null }),
    });
    v = await r.json();
    if (!r.ok) throw new Error(typeof v.detail === "string" ? v.detail : I18N.t("app.validarStoryboardJson.http", { status: r.status }));
  } catch (err) {
    caja.textContent = I18N.t("app.validarStoryboardJson.no_se_pudo_validar", { message: err.message });
    return;
  }
  if (!ta.isConnected) return;
  // El campo "proyecto" del JSON no decide donde se guarda (1.6.1): se avisa.
  try {
    const delJson = JSON.parse(ta.value)?.proyecto;
    if (proyectoActivoCine() && delJson && delJson !== proyectoActivoCine()) {
      v.avisos = [...(v.avisos || []), I18N.t("app.proyectoFijo.json_otro_proyecto", { json: delJson, activo: proyectoActivoCine() })];
    }
  } catch (e) { /* JSON ilegible: ya lo dice la validacion */ }
  storyboardValidacion = v;
  ta.classList.toggle("invalido", !v.ok);
  const errores = v.errores.length
    ? `<div class="aviso-box errores"><strong>${v.error_json ? I18N.t("app.validarStoryboardJson.el_json_no_se_puede") : I18N.t("app.validarStoryboardJson.errores_corrigelos_antes_de_guardar", { length: v.errores.length })}</strong><ul>${v.errores.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>${v.error_json ? `<button type="button" class="mini-btn" id="btn-json-ir-linea">${I18N.t("app.validarStoryboardJson.ir_a_la_linea", { linea: v.error_json.linea })}</button>` : ""}</div>` : "";
  const avisos = v.avisos.length
    ? `<div class="aviso-box"><strong>${I18N.t("app.validarStoryboardJson.avisos_no_impiden_guardar")}</strong><ul>${v.avisos.map((a) => `<li>${escapeHtml(a)}</li>`).join("")}</ul></div>` : "";
  const ok = v.ok ? `<p class="json-ok">${I18N.t("app.validarStoryboardJson.json_valido_escena_y_plano", { escenas: v.escenas, v: v.escenas === 1 ? "" : "s", planos: v.planos, v2: v.planos === 1 ? "" : "s" })}</p>` : "";
  caja.innerHTML = ok + errores + avisos;
  document.getElementById("btn-json-ir-linea")?.addEventListener("click", () => irALineaJson(v.error_json.linea, v.error_json.columna));
  // Nombres que no existen en la biblioteca: mismo panel que Guion a Storyboard.
  const contenedor = document.getElementById("storyboard-faltantes");
  const f = v.faltantes;
  const hay = f && (f.personajes_faltantes?.length || f.ubicaciones_faltantes?.length || f.props_faltantes?.length);
  if (!hay) {
    contenedor.innerHTML = "";
    return;
  }
  resolRecRenderYBind("storyboard", contenedor, f, {
    obtenerSecuencia: () => JSON.parse(document.getElementById("storyboard-json").value),
    aplicarSecuencia: (secuenciaNueva) => {
      const editor = document.getElementById("storyboard-json");
      if (!editor) return;
      editor.value = JSON.stringify(secuenciaNueva, null, 2);
      editor.dispatchEvent(new Event("input"));
    },
    obtenerProyecto: () => cineProyecto || "",
  });
}

// "Guarda el JSON antes de generar" + boton que lo guarda con el mismo
// endpoint que Guion a Storyboard (valida, rechaza recursos sin resolver y
// deja .bak del anterior). Guardar no genera: luego hay que pulsar Generar.
function mostrarGuardarAntesDeStoryboard(progresoEl, datos, orientacion, motivo) {
  progresoEl.innerHTML = ("" + I18N.t("app.mostrarGuardarAntesDeStoryboard.guarda_el_json_antes_de", { v: escapeHtml(motivo || "") }) + " ")
    + `<button type="button" class="mini-btn" id="btn-guardar-json-storyboard">${I18N.t("app.mostrarGuardarAntesDeStoryboard.guardar_json")}</button>`;
  const botonGuardar = document.getElementById("btn-guardar-json-storyboard");
  botonGuardar.addEventListener("click", async () => {
    botonGuardar.disabled = true;
    try {
      const data = await postGuardarSecuencia(datos.proyecto, datos, orientacion);
      // Editor cerrado y aviso, sin moverse de aqui: lo siguiente es generar.
      await trasGuardarStoryboard("storyboard", data, { irAGaleria: false });
      const progreso = document.getElementById("storyboard-progreso");
      if (progreso) progreso.textContent = I18N.t("app.mostrarGuardarAntesDeStoryboard.json_guardado_ya_puedes_generar", { v: data.backup ? (" " + I18N.t("app.mostrarGuardarAntesDeStoryboard.copia_del_anterior_en_bak") + "") : "" });
    } catch (err) {
      progresoEl.textContent = I18N.t("app.mostrarGuardarAntesDeStoryboard.no_se_guardo", { message: err.message });
    }
  });
}

// JSON del panel listo para guardar o generar: el proyecto es SIEMPRE el
// abierto (1.6.1); el campo "proyecto" del JSON solo nombra uno NUEVO cuando
// no hay ninguno abierto. Devuelve null (con el motivo en `estadoEl`) si no vale.
function leerJsonStoryboard(estadoEl) {
  let datos;
  try {
    datos = JSON.parse(document.getElementById("storyboard-json").value);
  } catch (err) {
    estadoEl.textContent = I18N.t("app.generarStoryboard.json_invalido", { message: err.message });
    return null;
  }
  if (datos && typeof datos === "object" && proyectoActivoCine()) datos.proyecto = proyectoActivoCine();
  if (!datos?.proyecto || !Array.isArray(datos.escenas) || !datos.escenas.length) {
    estadoEl.textContent = I18N.t("app.generarStoryboard.el_json_debe_tener_proyecto");
    return null;
  }
  if (storyboardValidacion && !storyboardValidacion.ok) {
    estadoEl.textContent = I18N.t("app.generarStoryboard.corrige_los_errores_del_json");
    return null;
  }
  return datos;
}

// Botón «Guardar storyboard» de JSON (avanzado): guarda (con .bak), cierra el
// editor y lleva a la galería. Si falla, el editor sigue abierto con el error.
async function guardarStoryboardJson() {
  const estadoEl = document.getElementById("storyboard-guardar-estado");
  const boton = document.getElementById("btn-guardar-storyboard");
  const datos = leerJsonStoryboard(estadoEl);
  if (!datos) return;
  if (!resolRecCompleto("storyboard")) {
    estadoEl.textContent = textoFaltantesResolucion("storyboard", datos) || I18N.t("app.guardarSecuenciaDesdeGuion.resuelve_los_personajes_ubicaciones_props");
    return;
  }
  boton.disabled = true;
  estadoEl.textContent = I18N.t("app.guardarSecuenciaDesdeGuion.guardando");
  try {
    const data = await postGuardarSecuencia(datos.proyecto, datos, document.getElementById("storyboard-orientacion")?.value || "16:9");
    estadoEl.textContent = "";
    await trasGuardarStoryboard("storyboard", data);
    return true;
  } catch (err) {
    estadoEl.textContent = I18N.t("app.guardarSecuenciaDesdeGuion.error", { message: err.message });
  } finally {
    boton.disabled = false;
  }
}

// "Aplicar al plano" en el storyboard: cambia el plano en el JSON del panel
// (en memoria). Se escribe en disco al guardarlo ("Guardar JSON").
function aplicarEnJsonStoryboard(clave, campo, valor) {
  const ta = document.getElementById("storyboard-json");
  let datos;
  try { datos = JSON.parse(ta.value); } catch (e) { return I18N.t("app.aplicarEnJsonStoryboard.el_json_del_panel_no"); }
  const [escenaId, planoId] = clave.split("/");
  const plano = (datos.escenas || []).find((e) => e.id === escenaId)?.planos?.find((p) => p.id === planoId);
  if (!plano) return I18N.t("app.aplicarEnJsonStoryboard.no_se_encontro_en_el", { clave: clave });
  plano[campo] = valor;
  ta.value = JSON.stringify(datos, null, 2);
  ta.dispatchEvent(new Event("input"));
  return I18N.t("app.aplicarEnJsonStoryboard.aplicado_al_json_del_panel");
}

async function generarStoryboard() {
  const textarea = document.getElementById("storyboard-json");
  const progresoEl = document.getElementById("storyboard-progreso");
  const boton = document.getElementById("btn-generar-storyboard");

  const datos = leerJsonStoryboard(progresoEl);
  if (!datos) return;

  const orientacion = document.getElementById("storyboard-orientacion")?.value || "16:9";
  const modelo = document.getElementById("storyboard-modelo-imagen")?.value || MODELO_SEEDREAM_ID;
  const total = datos.escenas.reduce((acc, e) => acc + ((e.planos || []).length), 0);
  const costeStoryboard = costeStoryboardJson(datos, modelo, orientacion);
  // Desactivado ya: la comprobacion de guardado es una llamada al servidor
  // y un segundo clic mientras tanto no debe colarse.
  boton.disabled = true;
  // El storyboard nunca escribe el JSON: tiene que estar guardado tal cual.
  try {
    const rEstado = await fetch("/api/storyboard/estado", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proyecto: datos.proyecto, escenas: datos.escenas, orientacion, modelo }),
    });
    const estado = await rEstado.json();
    if (!rEstado.ok) throw new Error(estado.detail || I18N.t("app.generarStoryboard.http", { status: rEstado.status }));
    if (!estado.guardado) {
      mostrarGuardarAntesDeStoryboard(progresoEl, datos, orientacion, estado.motivo);
      boton.disabled = false;
      return;
    }
  } catch (err) {
    progresoEl.textContent = I18N.t("app.generarStoryboard.error", { message: err.message });
    boton.disabled = false;
    return;
  }
  if (!await confirmarGasto(I18N.t("app.generarStoryboard.generar_el_storyboard_completo_plano", { total: total, modelo: etiquetaModeloImagen(modelo), costeStoryboard: textoCosteGasto(costeStoryboard) }), costeStoryboard, proveedorDeModelo(modelo), { lote: total })) {
    boton.disabled = false;
    return;
  }
  progresoEl.textContent = I18N.t("app.generarStoryboard.lanzando_orientacion", { orientacion: orientacion });

  let detenerPoll = false;
  (async function pollProgreso() {
    while (!detenerPoll) {
      try {
        const p = await fetchJson(`/api/proyectos/${encodeURIComponent(datos.proyecto)}/progreso`);
        if (!detenerPoll) progresoEl.textContent = I18N.t("app.pollProgreso.generando_imagenes", { imagenes: p.imagenes, total: total });
      } catch (e) { /* proyecto aun no existe, seguimos intentando */ }
      await new Promise((res) => setTimeout(res, 2000));
    }
  })();

  try {
    const data = await postGeneracionLote("/api/storyboard/generar",
      { proyecto: datos.proyecto, escenas: datos.escenas, orientacion, modelo, confirmado: true,
        parametros_hg: hgExtrasDe(document.getElementById("storyboard-modelo-imagen")),
        prompts_editados: promptsEditadosDe(document.getElementById("prompts-storyboard-panel")) });
    if (!data) {
      detenerPoll = true;
      progresoEl.textContent = I18N.t("app.generarStoryboard.no_se_genero_nada");
      return;
    }
    const job = await esperarJob(data.job_id, I18N.t("app.generarStoryboard.storyboard", { proyecto: datos.proyecto }));
    detenerPoll = true;
    progresoEl.textContent = I18N.t("app.generarStoryboard.listo_planos_ok", { ok: job.resultado.ok, total_planos: job.resultado.total_planos });
    cineProyecto = datos.proyecto;
    storyboardProyectoRender = datos.proyecto;
    await cargarSelectorProyectos();
    cargarGaleriaCine();
  } catch (err) {
    detenerPoll = true;
    progresoEl.textContent = I18N.t("app.generarStoryboard.error", { message: err.message });
  } finally {
    boton.disabled = false;
  }
}

// 1.32.0: «Animar todo» muestra el PLAN (qué se anima, con qué voz y cuánto cuesta en total), pide UNA sola aprobación
// y lanza la cola; el progreso sale de /animar-todo/progreso. Regenerar añade toma nueva, nunca sobrescribe.
function textoPlanAnimarTodo(plan, proyecto, modelo, duracion, resolucion) {
  const n = (tipo) => plan.filas.filter((f) => f.tipo === tipo).length;
  const lineas = [I18N.t("app.animarTodo.plan_titulo", { proyecto, modelo, duracion, resolucion: resolucion || "-" }), ""];
  if (n("silencioso")) lineas.push(I18N.t("app.animarTodo.plan_linea_silencioso", { n: n("silencioso") }));
  const conVoz = plan.filas.length - n("silencioso");
  if (conVoz) lineas.push(I18N.t("app.animarTodo.plan_linea_lipsync", { n: conVoz }));
  if (plan.saltados.length) lineas.push(I18N.t("app.animarTodo.plan_saltados", { n: plan.saltados.length }));
  if (plan.camaras?.length) lineas.push("", ...plan.camaras);
  if (plan.bloqueados.length) {
    lineas.push("", I18N.t("app.animarTodo.plan_bloqueados", {
      n: plan.bloqueados.length,
      v: plan.bloqueados.map((b) => `  · ${b.clave}: ${b.problemas[0].mensaje}`).join("\n"),
    }));
  }
  lineas.push("", I18N.t("app.animarTodo.plan_total", { coste: textoCosteGasto(plan.coste_total) }));
  return lineas.join("\n");
}

// ── «Animar la escena» / «Animar todo»: panel de opciones (1.33.4) ────────────────────────────────────────────────────────────────────────────
// Nada se anima con un modelo o una duración «por defecto» sin preguntar: se abre este panel (igual desde cualquier pestaña de Cine, sin depender del panel
// «JSON (avanzado)») con modelo (por defecto el primero de «Recomendados» cuyo proveedor tiene saldo), duración por plano (por defecto la de su voz o 4 s),
// resolución, «Con audio» y el coste total estimado. Devuelve {modelo, duracion, resolucion, mudo} o null si se cancela.
function proveedorDisponible(p) {
  const e = estadoProveedores.find((x) => x.id === p);
  if (e && (e.estado === "sin_saldo" || e.estado === "key_invalida")) return false;
  if (p === "higgsfield") return !!hgEstadoCine.configurada;
  if (p === "fal") return !falSinSaldo;
  return true;
}

function modeloRecomendadoPorDefecto(opcionesDisponibles) {
  const ids = new Set(opcionesDisponibles);
  return VIDEO_RECOMENDADOS.find((id) => ids.has(id) && proveedorDisponible(proveedorDeModelo(id)))
    || [...opcionesDisponibles].find((id) => proveedorDisponible(proveedorDeModelo(id)))
    || VIDEO_RECOMENDADOS[0];
}

function panelAnimar(seleccion, conAudio = true, titulo = "") {
  return new Promise((resolver) => {
    document.getElementById("panel-animar")?.remove();
    const velo = document.createElement("div");
    velo.id = "panel-animar";
    velo.className = "modal-reparto-velo";
    velo.innerHTML = `<div class="modal-reparto" role="dialog" aria-modal="true" tabindex="-1" style="max-width:640px;width:96%">
      <h3>${escapeHtml(titulo || I18N.t("app.estadoProveedores.panelAnimar.titulo"))}</h3>
      <div class="rv-filtros rt-filtros">
        <label class="mt-campo" style="grid-column:1/-1"><span>${I18N.t("app.estadoProveedores.panelAnimar.modelo")}</span><select class="pa-modelo">${opcionesModeloVideoHtml("")}</select></label>
        <label class="mt-campo"><span>${I18N.t("app.estadoProveedores.panelAnimar.duracion")}</span><select class="pa-duracion">
          <option value="voz">${I18N.t("app.estadoProveedores.panelAnimar.duracion_voz")}</option>${[3, 4, 5, 6, 8, 10].map((s) => `<option value="${s}">${s} s</option>`).join("")}</select></label>
        <label class="mt-campo"><span>${I18N.t("app.estadoProveedores.panelAnimar.resolucion")}</span><select class="pa-resolucion"></select></label>
        <label class="check-linea" style="grid-column:1/-1"><input type="checkbox" class="pa-audio" ${conAudio ? "checked" : ""}> ${I18N.t("dialogos.animar_escena_audio")}</label>
        <label class="check-linea" style="grid-column:1/-1"><input type="checkbox" class="pa-camara" checked> ${I18N.t("app.planoCardHtml.cam_auto")}</label>
      </div>
      <p class="ayuda-campo pa-nota"></p>
      <p class="estado-linea pa-coste" role="status"><strong></strong></p>
      <div class="modal-acciones"><button type="button" class="mini-btn" data-c>${I18N.t("app.estadoProveedores.panelAnimar.cancelar")}</button>
        <button type="button" class="btn-primario btn-gasto" data-ok disabled>${I18N.t("app.estadoProveedores.panelAnimar.animar")}</button></div></div>`;
    document.body.appendChild(velo);
    const q = (s) => velo.querySelector(s);
    const selModelo = q(".pa-modelo"), selRes = q(".pa-resolucion");
    const opcionesPa = [...selModelo.options].map((o) => o.value);
    const pedidoPa = window.CinePasos?.modeloVideoDefecto?.(true);
    selModelo.value = pedidoPa && opcionesPa.includes(pedidoPa) ? pedidoPa : modeloRecomendadoPorDefecto(opcionesPa);
    let ultimoPlan = null, secuencia = 0, temporizador = null;
    const cerrar = (v) => { clearTimeout(temporizador); velo.remove(); resolver(v); };
    const cuerpo = () => ({ seleccion, mudo: !q(".pa-audio").checked, modelo: selModelo.value, duracion: q(".pa-duracion").value, resolucion: selRes.value, camara_auto: q(".pa-camara").checked });
    const refrescarCoste = async () => {
      const yo = ++secuencia, ok = q("[data-ok]"), linea = q(".pa-coste strong");
      ok.disabled = true;
      linea.textContent = I18N.t("app.estadoProveedores.panelAnimar.calculando");
      try {
        const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/animar-todo/plan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo()) });
        const plan = await r.json();
        if (yo !== secuencia) return;
        if (!r.ok) throw new Error(plan.detail || `HTTP ${r.status}`);
        ultimoPlan = plan;
        q(".pa-nota").textContent = (plan.saltados?.length ? I18N.t("app.estadoProveedores.panelAnimar.saltados", { n: plan.saltados.length }) : "") + (plan.bloqueados?.length ? " " + I18N.t("app.estadoProveedores.panelAnimar.bloqueados", { n: plan.bloqueados.length }) : "");
        linea.textContent = plan.n ? I18N.t(plan.coste_conocido ? "app.estadoProveedores.panelAnimar.coste" : "app.estadoProveedores.panelAnimar.coste_aprox", { n: plan.n, total: `$${Number(plan.coste_total).toFixed(2)}` }) : I18N.t("app.estadoProveedores.panelAnimar.nada");
        ok.textContent = I18N.t("app.estadoProveedores.panelAnimar.animar_n", { n: plan.n });
        ok.disabled = !plan.n;
      } catch (err) { if (yo === secuencia) { linea.textContent = err.message; ultimoPlan = null; } }
    };
    const alCambiarModelo = () => { actualizarSelectResolucion(selRes, selModelo.value); refrescarCoste(); };
    selModelo.addEventListener("change", alCambiarModelo);
    [q(".pa-duracion"), selRes, q(".pa-audio"), q(".pa-camara")].forEach((el) => el.addEventListener("change", () => { clearTimeout(temporizador); temporizador = setTimeout(refrescarCoste, 150); }));
    q("[data-c]").addEventListener("click", () => cerrar(null));
    q("[data-ok]").addEventListener("click", () => cerrar({ ...cuerpo(), plan: ultimoPlan }));
    alCambiarModelo();
  });
}
window.panelAnimar = panelAnimar;

let animarTodoEnCurso = false;
async function animarTodo(seleccion = null, mudo = false, opciones = null) {
  if (animarTodoEnCurso) { avisoBreve?.(I18N.t("app.animarTodo.lote_en_curso")); return; }      // doble clic: no se lanza un segundo lote
  animarTodoEnCurso = true;
  try { return await animarTodoLote(seleccion, mudo, opciones); } finally { animarTodoEnCurso = false; }
}

async function animarTodoLote(seleccion = null, mudo = false, opciones = null) {
  if (!Array.isArray(seleccion)) seleccion = null;   // el clic del botón pasa el evento: se ignora
  const lote = (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);       // id único de ESTE clic
  if (typeof mudo !== "boolean") mudo = false;
  // 1.33.4: estos campos solo existen en el panel «JSON (avanzado)». «Animar la escena» se lanza desde cualquier pestaña: sin el panel se usan los valores por
  // defecto (antes: «Cannot read properties of null (reading 'value')») y el progreso sale en un aviso breve.
  const progresoEl = document.getElementById("animar-todo-progreso") || { set textContent(t) { if (t) avisoBreve?.(t); } };
  if (!cineProyecto) {
    progresoEl.textContent = I18N.t("app.animarTodo.elige_o_genera_un_proyecto");
    return;
  }
  const boton = document.getElementById("btn-animar-todo") || { disabled: false };
  const valorDe = (id, defecto) => document.getElementById(id)?.value || defecto;
  // Con `opciones` (las del panel «Animar») no se lee nada de la pantalla; sin ellas (botón «Animar todo» del panel JSON) se usan sus campos.
  const modelo = opciones?.modelo || valorDe("storyboard-modelo", MODELO_VIDEO_DEF);
  const duracion = opciones ? (opciones.duracion === "voz" ? "voz" : parseDuracion(String(opciones.duracion))) : parseDuracion(valorDe("storyboard-duracion", "5"));
  const resolucion = opciones?.resolucion ?? valorDe("storyboard-resolucion", "");
  const base = `/api/proyectos/${encodeURIComponent(cineProyecto)}`;
  const cuerpo = { seleccion, mudo, modelo, duracion, resolucion, camara_auto: opciones ? opciones.camara_auto !== false : true, parametros_hg: opciones ? null : hgExtrasDe(document.getElementById("storyboard-modelo")) };
  boton.disabled = true;
  let detenerPoll = false;
  try {
    progresoEl.textContent = I18N.t("app.animarTodo.lanzando");
    const rp = await fetch(`${base}/animar-todo/plan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    const plan = await rp.json();
    if (!rp.ok) throw new Error(plan.detail || I18N.t("app.animarTodo.http", { status: rp.status }));
    if (!plan.filas.length) {
      progresoEl.textContent = I18N.t("app.animarTodo.plan_nada");
      if (plan.bloqueados.length) avisar(textoPlanAnimarTodo(plan, cineProyecto, modelo, duracion, resolucion));
      return;
    }
    if (!await confirmarGasto(textoPlanAnimarTodo(plan, cineProyecto, modelo, duracion, resolucion), plan.coste_total, proveedorDeModelo(modelo), { lote: plan.n })) {
      progresoEl.textContent = "";
      return;
    }
    const r = await fetch(`${base}/animar-todo`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...cuerpo, huella: plan.huella, coste_aprobado: plan.coste_total, lote }),
    });
    const data = await r.json();
    if (r.status === 409) throw new Error(I18N.t("app.animarTodo.plan_cambio"));
    if (!r.ok) throw new Error(data.detail || I18N.t("app.animarTodo.http", { status: r.status }));
    (async function pollProgreso() {
      while (!detenerPoll) {
        try {
          const p = await fetchJson(`${base}/animar-todo/progreso`);
          if (!detenerPoll && p.estado === "procesando") {
            progresoEl.textContent = I18N.t("app.animarTodo.plan_progreso", {
              hechos: (p.hechos || []).length + (p.fallidos || []).length, total: p.total, actual: p.actual ? ` (${p.actual})` : "" });
          }
        } catch (e) { /* ignorar */ }
        await new Promise((res) => setTimeout(res, 2000));
      }
    })();
    const job = await esperarJob(data.job_id, I18N.t("app.animarTodo.animar_todo", { cineProyecto }));
    detenerPoll = true;
    const res = job.resultado || {};
    progresoEl.textContent = I18N.t("app.animarTodo.plan_listo", { hechos: (res.hechos || []).length, total: plan.n });
    if (res.fallidos?.length) avisar(I18N.t("app.animarTodo.plan_fallaron", { v: res.fallidos.map((c) => `  · ${c.clave}: ${c.error}`).join("\n") }));
    cargarGaleriaCine();
  } catch (err) {
    detenerPoll = true;
    progresoEl.textContent = I18N.t("app.animarTodo.error", { message: err.message });
  } finally {
    detenerPoll = true;
    boton.disabled = false;
  }
}

// «Enviar todo a Montaje»: crea el montaje del proyecto (coste 0) y lo abre. Formato: docs/FORMATO_CINE_MONTAJE.md.
async function enviarTodoAMontaje() {
  const estado = document.getElementById("enviar-montaje-estado");
  if (!cineProyecto) { estado.textContent = I18N.t("app.animarTodo.elige_o_genera_un_proyecto"); return; }
  const boton = document.getElementById("btn-enviar-montaje");
  boton.disabled = true;
  estado.textContent = I18N.t("app.avisarOrigenGuardado.montaje_enviando");
  try {
    const r = await fetch(`/api/proyectos/${encodeURIComponent(cineProyecto)}/enviar-a-montaje`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.animarTodo.http", { status: r.status }));
    const inf = data.informe;
    estado.textContent = I18N.t("app.avisarOrigenGuardado.montaje_enviado", {
      clips: inf.clips, duracion: Math.round(inf.duracion * 10) / 10,
      plantilla: inf.plantilla ? I18N.t("app.avisarOrigenGuardado.montaje_plantilla", { plantilla: inf.plantilla }) : "" });
    const avisos = [];
    if (inf.omitidos?.length) avisos.push(I18N.t("app.avisarOrigenGuardado.montaje_omitidos", { v: inf.omitidos.map((o) => `${o.clave} (${o.motivo})`).join(", ") }));
    if (inf.avisos?.length) avisos.push(I18N.t("app.avisarOrigenGuardado.montaje_avisos", { v: inf.avisos.map((a) => `  · ${a}`).join("\n") }));
    if (avisos.length) avisar(avisos.join("\n\n"));
    if (typeof abrirRuta === "function") abrirRuta(["montaje", data.proyecto, data.montaje_id]);
  } catch (err) {
    estado.textContent = I18N.t("app.animarTodo.error", { message: err.message });
  } finally {
    boton.disabled = false;
  }
}

// Aviso de coherencia del storyboard (reglas gratuitas, GET /coherencia): errores con su arreglo ANTES de gastar.
async function cargarCoherenciaStoryboard(proyecto, mensaje = "") {
  const caja = document.getElementById("storyboard-coherencia");
  if (!caja || !proyecto) return;
  let datos;
  try { datos = await fetchJson(`/api/proyectos/${encodeURIComponent(proyecto)}/coherencia`); } catch (e) { return; }
  if (proyecto !== proyectoActivoCine()) return;
  const problemas = [...datos.errores, ...datos.avisos].filter((p) => p.regla !== "sin_accion" && p.regla !== "campos_obligatorios");
  const errores = datos.errores.filter((p) => p.regla !== "campos_obligatorios").length;
  if (!problemas.length) {
    caja.innerHTML = `<p class="estado-linea" id="coherencia-estado">${mensaje ? `${escapeHtml(mensaje)} ` : ""}${I18N.t("app.avisarOrigenGuardado.coherencia_ok")}</p>`;
    return;
  }
  const hayAuto = problemas.some((p) => p.auto);
  caja.innerHTML = `<div class="aviso-box ${errores ? "errores" : ""}">
    <strong>${I18N.t("app.avisarOrigenGuardado.coherencia_titulo", { errores, avisos: problemas.length - errores })}</strong>
    <ul>${problemas.map((p) => `<li><code>${escapeHtml(p.clave)}</code> ${escapeHtml(p.mensaje)}<br><em>${escapeHtml(I18N.t("app.avisarOrigenGuardado.coherencia_arreglo", { v: p.arreglo }))}</em></li>`).join("")}</ul>
    <div class="storyboard-acciones">
      ${hayAuto ? `<button type="button" class="mini-btn" id="btn-coherencia-aplicar" title="${escapeHtml(I18N.t("app.avisarOrigenGuardado.coherencia_aplicar_ayuda"))}">${I18N.t("app.avisarOrigenGuardado.coherencia_aplicar")}</button>` : ""}
      <button type="button" class="mini-btn btn-gasto" id="btn-coherencia-ia">${I18N.t("app.avisarOrigenGuardado.coherencia_ia")}</button>
      <span class="estado-linea" id="coherencia-estado"></span>
    </div>
    <div id="coherencia-ia-resultado"></div>
  </div>`;
  const estado = document.getElementById("coherencia-estado");
  if (mensaje && estado) estado.textContent = mensaje;
  document.getElementById("btn-coherencia-aplicar")?.addEventListener("click", async (ev) => {
    ev.target.disabled = true;
    try {
      const r = await fetch(`/api/proyectos/${encodeURIComponent(proyecto)}/coherencia/aplicar`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || I18N.t("app.animarTodo.http", { status: r.status }));
      avisarOrigenGuardado(d);
      cargarCoherenciaStoryboard(proyecto, I18N.t("app.avisarOrigenGuardado.coherencia_aplicados", { n: d.aplicados.length }));
    } catch (err) {
      estado.textContent = I18N.t("app.animarTodo.error", { message: err.message });
      ev.target.disabled = false;
    }
  });
  document.getElementById("btn-coherencia-ia")?.addEventListener("click", async (ev) => {
    ev.target.disabled = true;
    try {
      const est = await (await fetch(`/api/proyectos/${encodeURIComponent(proyecto)}/coherencia/ia/estimar`, { method: "POST" })).json();
      if (!await confirmarGasto(I18N.t("app.avisarOrigenGuardado.coherencia_ia_confirmar", { n: est.n_planos, coste: textoCosteGasto(est.coste) }), est.coste)) return;
      const r = await fetch(`/api/proyectos/${encodeURIComponent(proyecto)}/coherencia/ia`, { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || I18N.t("app.animarTodo.http", { status: r.status }));
      const job = await esperarJob(d.job_id, I18N.t("app.avisarOrigenGuardado.coherencia_ia"));
      const claves = Object.keys(job.resultado?.problemas || {});
      document.getElementById("coherencia-ia-resultado").innerHTML = claves.length
        ? `<p>${I18N.t("app.avisarOrigenGuardado.coherencia_ia_resultado", { n: claves.length })}</p><ul>${claves.map((k) => {
            const x = job.resultado.problemas[k];
            return `<li><code>${escapeHtml(k)}</code> ${escapeHtml(x.contradiccion)}${x.movimiento_propuesto ? `<br><em>${escapeHtml(I18N.t("app.avisarOrigenGuardado.coherencia_ia_propuesta", { v: x.movimiento_propuesto }))}</em>` : ""}</li>`;
          }).join("")}</ul>`
        : `<p class="estado-linea">${I18N.t("app.avisarOrigenGuardado.coherencia_ia_nada")}</p>`;
    } catch (err) {
      estado.textContent = I18N.t("app.animarTodo.error", { message: err.message });
    } finally {
      ev.target.disabled = false;
    }
  });
}

// ──────────────────────────────────────────────
// Vista "Ajustes" (Brief AC): pegar las API keys de los 3 proveedores
// (fal/BytePlus) sin tocar la terminal -- se guardan cifradas en
// reposo (ver config_keys.py), con precedencia sobre la variable de
// entorno correspondiente. La key completa SOLO viaja en el POST de
// guardar/probar (nunca vuelve del servidor una vez guardada -- GET
// siempre trae la version enmascarada, ver AJUSTES_PROVEEDORES abajo
// construido con lo que devuelve /api/ajustes/keys).
// ──────────────────────────────────────────────

// 1.28.12: tema de la app. «auto» sigue al sistema; la elección se guarda en este navegador (como el estado del menú).
const TEMAS = ["auto", "claro", "oscuro"];

function temaGuardado() {
  try { const t = localStorage.getItem("filmmaking.tema"); return TEMAS.includes(t) ? t : "auto"; } catch (e) { return "auto"; }
}

function aplicarTema(tema) {
  const t = TEMAS.includes(tema) ? tema : "auto";
  document.documentElement.setAttribute("data-tema", t);
  try { localStorage.setItem("filmmaking.tema", t); } catch (e) { /* sin almacenamiento: vale para esta sesión */ }
  const oscuro = t === "oscuro" || (t === "auto" && !window.matchMedia("(prefers-color-scheme: light)").matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", oscuro ? "#0E0E10" : "#F5F3EE");
}

function renderAjustesTema() {
  const cont = document.getElementById("ajustes-tema");
  if (!cont) return;
  const actual = temaGuardado();
  cont.innerHTML = `<div class="panel-crear"><label for="ajustes-tema-select">${I18N.t("app.ajustesTema.titulo")}</label>
    <div class="segmentado" role="radiogroup" id="ajustes-tema-opciones">${TEMAS.map((t) =>
      `<button type="button" class="segmentado-btn${t === actual ? " active" : ""}" role="radio" aria-checked="${t === actual}" data-tema="${t}">${I18N.t(`app.ajustesTema.${t}`)}</button>`).join("")}</div>
    <p class="nota-campo">${I18N.t("app.ajustesTema.nota")}</p></div>`;
  cont.querySelectorAll("[data-tema]").forEach((b) => b.addEventListener("click", () => {
    aplicarTema(b.dataset.tema);
    renderAjustesTema();
  }));
}

async function mostrarAjustes() {
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarAjustes.ajustes")}</h2></div>
    <!-- 1.28.10: «Acerca de / Actualizaciones» es el primer bloque de Ajustes -->
    <section class="panel-crear ajustes-acerca" id="ajustes-acerca">
      <h3>${I18N.t("app.mostrarAjustes.acerca_de")}</h3>
      <div id="ajustes-actualizaciones"></div>
      <p class="nota-campo">${I18N.t("montaje.acerca_licencias")}</p>
      <p class="nota-campo"><a href="/static/editor/THIRD_PARTY_LICENSES_EDITOR.txt" target="_blank" rel="noopener">${I18N.t("app.mostrarAjustes.licencias_editor")}</a>
        · <a href="/static/editor/LICENSE-OpenReel.txt" target="_blank" rel="noopener">OpenReel Video (MIT)</a></p>
    </section>
    <div id="ajustes-idioma"></div>
    <div id="ajustes-tema"></div>
    <div id="ajustes-licencia"></div>
    <div id="ajustes-diagnostico-red"></div>
    <div id="ajustes-tunel"></div>
    <div id="ajustes-carpetas"></div>
    <div id="ajustes-importar"></div>
    <div id="ajustes-umbral"></div>
    <div id="ajustes-compartir"></div>
    <div id="ajustes-marca"></div>
    <div id="ajustes-mcp"></div>
    <div id="ajustes-api"></div>
    <div id="ajustes-redes"></div>
    <div id="ajustes-reportes"></div>
    <div id="ajustes-prioridad"></div>
    <div id="ajustes-fallos"></div>
    <div id="ajustes-diagnostico-motor"></div>
    <div id="ajustes-guion-via"></div>
    <div class="panel-crear ajustes-tutoriales" id="ajustes-tutoriales">
      <button type="button" class="mini-btn" id="btn-reiniciar-tutoriales">${I18N.t("app.mostrarAjustes.reiniciar_todos_los_tutoriales")}</button>
      <span class="nota-campo">${I18N.t("app.mostrarAjustes.vuelven_a_aparecer_la_proxima")}</span>
    </div>
    <p class="nota-orientacion-proyecto">${I18N.t("app.mostrarAjustes.pega_aqui_tus_propias_api")}</p>
    <div id="ajustes-lista"><p class="cargando">${I18N.t("app.mostrarAjustes.cargando")}</p></div>
    <div id="ajustes-avanzados"></div>`;
  renderAjustesTema();
  document.getElementById("btn-reiniciar-tutoriales").addEventListener("click", () => {
    avisoBreve(window.Tutoriales?.reiniciarTodos()
      ? I18N.t("app.mostrarAjustes.tutoriales_reiniciados_volveran_a_aparecer")
      : I18N.t("app.mostrarAjustes.este_navegador_no_permite_guardar"));
  });

  await cargarAjustesIdioma();
  await cargarAjustesLicencia();
  window.DiagnosticoRed?.pintar(document.getElementById("ajustes-diagnostico-red"));
  window.DiagnosticoMotor?.pintar(document.getElementById("ajustes-diagnostico-motor"));
  window.Actualizaciones?.pintarAjustes(document.getElementById("ajustes-actualizaciones"));
  await cargarAjustesTunel();
  await cargarAjustesCarpetas();
  await cargarAjustesImportar();
  await cargarAjustesUmbral();
  await cargarAjustesCompartir();
  await window.MarcaKit?.cargar();
  await cargarAjustesMcp();
  await window.AjustesApi?.cargar();
  await window.Publicar?.tarjetaAjustes();
  await cargarAjustesReportes();
  await cargarAjustesGuionVia();
  await cargarAjustesKeys();
  await cargarAjustesAvanzados();
}

// Ajustes > «Detalles avanzados» (1.6.1, decisión D10): las notas técnicas de
// los modelos de Higgsfield (cómo se confirmó cada esquema y qué quedó sin
// confirmar) ya no se muestran junto al modelo; quedan aquí, plegadas.
async function cargarAjustesAvanzados() {
  const cont = document.getElementById("ajustes-avanzados");
  if (!cont) return;
  let familias;
  try {
    familias = await obtenerModelosHiggsfield();
  } catch (err) {
    return;
  }
  const modelos = Object.values(familias || {}).flat().filter((m) => m.detalles_tecnicos?.length);
  if (!modelos.length || !cont.isConnected) return;
  cont.innerHTML = `
    <details class="panel-crear ajustes-avanzados">
      <summary>${I18N.t("ajustes.avanzados.titulo")}</summary>
      <p class="nota-campo">${I18N.t("ajustes.avanzados.nota")}</p>
      ${modelos.map((m) => `<h4>${escapeHtml(m.titulo)}</h4><ul>${m.detalles_tecnicos.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>`).join("")}
    </details>`;
}

// "Pedir confirmación por encima de $X" (QA, hallazgo M4): se guarda al
// cambiar; lo usa confirmarGasto en todas las acciones que gastan.
async function cargarAjustesUmbral() {
  const cont = document.getElementById("ajustes-umbral");
  if (!cont) return;
  await cargarUmbralConfirmacion();
  cont.innerHTML = `
    <div class="panel-crear">
      <label for="ajustes-umbral-input">${I18N.t("app.cargarAjustesUmbral.pedir_confirmacion_por_encima_de")}</label>
      <input type="number" id="ajustes-umbral-input" min="0" max="1000" step="any" value="${umbralConfirmacion}">
      <p class="nota-campo">${I18N.t("app.cargarAjustesUmbral.las_acciones_que_cuestan_mas")}</p>
      <p class="estado-linea" id="ajustes-umbral-estado"></p>
    </div>`;
  const input = document.getElementById("ajustes-umbral-input");
  const estado = document.getElementById("ajustes-umbral-estado");
  input.addEventListener("change", async () => {
    const valor = Number(input.value);
    try {
      const r = await fetch("/api/ajustes/umbral-confirmacion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ umbral: valor }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarAjustesUmbral.http", { status: r.status }));
      umbralConfirmacion = data.umbral;
      input.value = data.umbral;
      estado.textContent = I18N.t("app.cargarAjustesUmbral.guardado_se_pedira_confirmacion_por", { umbral: fmtUsd(data.umbral) });
    } catch (err) {
      estado.textContent = I18N.t("app.cargarAjustesUmbral.error", { message: err.message });
    }
  });
}

// Compartir (1.0.16): por encima de este tamaño, «Compartir» avisa antes de
// enviar el archivo. Se guarda al cambiar.
// ── Carpetas e importacion de una instalacion anterior (1.1.0, Fase B2) ────
// Las dos copias (galeria a otra carpeta, importacion) van en segundo plano en
// el servidor: aqui solo se lanza, se sigue el progreso y se puede cancelar.

// "1 archivo" / "3 archivos"
const nArchivos = (n) => I18N.t("app.global.n_archivos", { n });

function fmtBytes(n) {
  const unidades = [[I18N.t("app.unidades.gb"), 1024 ** 3], [I18N.t("app.unidades.mb"), 1024 ** 2], [I18N.t("app.unidades.kb"), 1024]];
  for (const [u, tam] of unidades) {
    if (n >= tam) return `${(n / tam).toLocaleString(I18N.locale, { maximumFractionDigits: 1 })} ${u}`;
  }
  return `${n} B`;
}

async function pedirJsonDetalle(url, opciones) {
  const r = await fetch(url, opciones);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || I18N.t("app.pedirJsonDetalle.http", { status: r.status }));
  return data;
}

function progresoCopiaHtml(c) {
  if (!c) return "";
  const titulo = c.tipo === "importacion" ? I18N.t("app.progresoCopiaHtml.importacion") : I18N.t("app.progresoCopiaHtml.copia_de_la_galeria");
  const textos = {
    copiando: I18N.t("app.textos.copiando_de_de", { copiados: c.copiados, archivos: nArchivos(c.archivos), bytes_copiados: fmtBytes(c.bytes_copiados), bytes: fmtBytes(c.bytes) }),
    terminada: I18N.t("app.textos.terminada_copiado", { titulo: titulo, copiados: nArchivos(c.copiados), v: c.copiados === 1 ? "" : "s", v2: c.omitidos ? I18N.t("app.textos.ya_existia_y_no_se", { omitidos: nArchivos(c.omitidos), v: c.omitidos === 1 ? "" : "n", v2: c.omitidos === 1 ? "" : "aron" }) : "" }),
    cancelada: I18N.t("app.textos.cancelada_copiado_no_queda_ninguno", { titulo: titulo, copiados: nArchivos(c.copiados), v: c.copiados === 1 ? "" : "s" }),
    con_errores: I18N.t("app.textos.terminada_con_error_copiado", { titulo: titulo, n_errores: c.n_errores, v: c.n_errores === 1 ? "" : "es", copiados: nArchivos(c.copiados), v2: c.copiados === 1 ? "" : "s" }),
  };
  return `
    <div class="copia-progreso" data-estado="${c.estado}">
      <progress max="100" value="${c.porcentaje}"></progress>
      <p class="estado-linea">${escapeHtml(textos[c.estado] || c.estado)}</p>
      ${c.estado === "copiando" ? `<button type="button" class="mini-btn" data-copia="cancelar">${I18N.t("app.progresoCopiaHtml.cancelar")}</button>` : ""}
      ${c.errores?.length ? `<details class="error-original"><summary>${I18N.t("app.progresoCopiaHtml.ver_errores")}</summary><pre>${escapeHtml(c.errores.join("\n"))}</pre></details>` : ""}
      ${c.fotos_externas?.length ? `<p class="nota-campo">${I18N.t("app.progresoCopiaHtml.fotos_originales_que_estaban_fuera", { length: c.fotos_externas.length })}</p>` : ""}
    </div>`;
}

// Sigue la copia en curso hasta que termina; `pintar(c)` recibe cada estado.
async function seguirCopia(pintar) {
  for (;;) {
    let c;
    try {
      c = await pedirJsonDetalle("/api/migracion/estado");
    } catch (err) {
      return;
    }
    if (c.estado === "ninguna") return;
    pintar(c);
    if (c.estado !== "copiando") return c;
    await new Promise((ok) => setTimeout(ok, 700));
  }
}

document.addEventListener("click", async (e) => {
  if (!e.target.closest('[data-copia="cancelar"]')) return;
  try {
    await pedirJsonDetalle("/api/migracion/cancelar", { method: "POST" });
  } catch (err) { /* ya habia terminado */ }
});

async function cargarAjustesCarpetas() {
  const cont = document.getElementById("ajustes-carpetas");
  if (!cont) return;
  let d;
  try {
    d = await pedirJsonDetalle("/api/ajustes/carpeta-salidas");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarAjustesCarpetas.no_se_pudieron_cargar_las")}</p>`;
    return;
  }
  const pintar = () => {
    cont.innerHTML = `
      <div class="panel-crear ajustes-carpetas">
        <label>${I18N.t("app.pintar.carpeta_de_datos")}</label>
        <p class="ruta-carpeta" id="ajustes-carpeta-datos">${escapeHtml(d.datos)}</p>
        <p class="nota-campo">${I18N.t("app.pintar.proyectos_personajes_ubicaciones_props_keys")}</p>
        <label for="ajustes-carpeta-salidas">${I18N.t("app.pintar.carpeta_de_salida_imagenes_y")}</label>
        <input type="text" id="ajustes-carpeta-salidas" value="${escapeHtml(d.preferida || d.actual)}" ${d.por_variable ? "disabled" : ""} spellcheck="false">
        <label class="check-linea"><input type="checkbox" id="ajustes-carpeta-copiar" checked> ${I18N.t("app.pintar.copiar_la_galeria_actual_a")}</label>
        <div class="fila-botones">
          <button type="button" class="mini-btn" id="ajustes-carpeta-guardar" ${d.por_variable ? "disabled" : ""}>${I18N.t("app.pintar.cambiar_carpeta")}</button>
          <button type="button" class="mini-btn" id="ajustes-carpeta-defecto" ${d.por_variable || !d.preferida ? "disabled" : ""} ${d.por_variable ? `title="${escapeHtml(I18N.t("app.pintar.defecto_variable"))}"` : !d.preferida ? `title="${escapeHtml(I18N.t("app.pintar.defecto_ya"))}"` : ""}>${I18N.t("app.pintar.volver_a_la_de_por")}</button>
        </div>
        <p class="nota-campo">${d.por_variable ? I18N.t("app.pintar.la_fija_la_variable_de") : I18N.t("app.pintar.por_defecto_el_cambio_se", { por_defecto: escapeHtml(d.por_defecto) })}</p>
        ${d.reinicio_pendiente ? `<p class="aviso-mismatch" id="ajustes-carpeta-reinicio"><span class="etq-aviso">${I18N.t("app.pintar.aviso")}</span> ${I18N.t("app.pintar.reinicia_filmmakingui_para_usar_la", { actual: escapeHtml(d.actual) })}</p>` : ""}
        <p class="estado-linea" id="ajustes-carpeta-estado"></p>
        <div id="ajustes-carpeta-copia">${progresoCopiaHtml(d.copia)}</div>
      </div>`;
    const estado = document.getElementById("ajustes-carpeta-estado");
    const guardar = async (carpeta) => {
      const boton = document.getElementById("ajustes-carpeta-guardar");
      boton.disabled = true;
      estado.textContent = "";
      try {
        const r = await pedirJsonDetalle("/api/ajustes/carpeta-salidas", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ carpeta, copiar: document.getElementById("ajustes-carpeta-copiar").checked }),
        });
        if (r.copia) {
          await seguirCopia((c) => { document.getElementById("ajustes-carpeta-copia").innerHTML = progresoCopiaHtml(c); });
        }
        d = await pedirJsonDetalle("/api/ajustes/carpeta-salidas");
        pintar();
      } catch (err) {
        estado.textContent = I18N.t("app.guardar.error", { message: err.message });
        boton.disabled = false;
      }
    };
    document.getElementById("ajustes-carpeta-guardar").addEventListener("click", () => guardar(document.getElementById("ajustes-carpeta-salidas").value));
    document.getElementById("ajustes-carpeta-defecto").addEventListener("click", () => guardar(""));
  };
  pintar();
  if (d.copia?.estado === "copiando") {
    await seguirCopia((c) => { document.getElementById("ajustes-carpeta-copia").innerHTML = progresoCopiaHtml(c); });
  }
}

async function cargarAjustesImportar(origen = null) {
  const cont = document.getElementById("ajustes-importar");
  if (!cont) return;
  let d;
  try {
    d = await pedirJsonDetalle(`/api/migracion${origen ? `?origen=${encodeURIComponent(origen)}` : ""}`);
  } catch (err) {
    if (origen) {
      document.getElementById("ajustes-importar-estado").textContent = I18N.t("app.cargarAjustesImportar.error", { message: err.message });
      return;
    }
    cont.innerHTML = "";
    return;
  }
  const r = d.registro;
  const plan = d.plan;
  cont.innerHTML = `
    <div class="panel-crear ajustes-importar">
      <label for="ajustes-importar-origen">${I18N.t("app.cargarAjustesImportar.importar_datos_de_una_instalacion")}</label>
      ${r ? `<p class="nota-campo">${I18N.t("app.cargarAjustesImportar.ultima_importacion_desde_copiado", { v: escapeHtml(new Date(r.fecha).toLocaleString(I18N.locale)), origen: escapeHtml(r.origen), copiados: nArchivos(r.copiados), v2: r.copiados === 1 ? "" : "s" })}</p>` : ""}
      <div class="fila-botones">
        <input type="text" id="ajustes-importar-origen" value="${escapeHtml(d.origen || "")}" placeholder="${I18N.t("app.cargarAjustesImportar.carpeta_de_la_instalacion_anterior")}" spellcheck="false">
        <button type="button" class="mini-btn" id="ajustes-importar-revisar">${I18N.t("app.cargarAjustesImportar.revisar")}</button>
      </div>
      ${plan ? `<p class="nota-campo" id="ajustes-importar-resumen">${plan.archivos
        ? I18N.t("app.cargarAjustesImportar.se_copiara_espacio_libre", { v: plan.archivos === 1 ? "" : "n", archivos: nArchivos(plan.archivos), bytes: fmtBytes(plan.bytes), v2: plan.omitidos ? I18N.t("app.cargarAjustesImportar.ya_aqui_y_no_se", { omitidos: nArchivos(plan.omitidos), v: plan.omitidos === 1 ? "existe" : "existen", v2: plan.omitidos === 1 ? "toca" : "tocan" }) : "", libre: fmtBytes(plan.libre) })
        : I18N.t("app.cargarAjustesImportar.no_queda_nada_por_importar", { v: plan.omitidos ? I18N.t("app.cargarAjustesImportar.aqui", { v: plan.omitidos === 1 ? I18N.t("app.cargarAjustesImportar.el_archivo_ya_esta") : I18N.t("app.cargarAjustesImportar.los_archivos_ya_estan", { omitidos: plan.omitidos }) }) : "" })}</p>
        ${plan.suficiente ? "" : `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("app.cargarAjustesImportar.aviso")}</span> ${I18N.t("app.cargarAjustesImportar.no_hay_espacio_libre_suficiente", { v: fmtBytes(plan.bytes + plan.margen) })}</p>`}` : ""}
      <p class="nota-campo">${I18N.t("app.cargarAjustesImportar.proyectos_galeria_personajes_ubicaciones_props")}</p>
      <button type="button" class="btn-primary" id="ajustes-importar-iniciar" ${plan && plan.archivos && plan.suficiente ? "" : "disabled"}>${I18N.t("app.cargarAjustesImportar.importar")}</button>
      <p class="estado-linea" id="ajustes-importar-estado"></p>
      <div id="ajustes-importar-copia">${d.copia?.tipo === "importacion" ? progresoCopiaHtml(d.copia) : ""}</div>
    </div>`;
  if (!cont.isConnected) return; // el usuario ya salió de Ajustes mientras cargaba
  const campo = document.getElementById("ajustes-importar-origen");
  document.getElementById("ajustes-importar-revisar").addEventListener("click", () => cargarAjustesImportar(campo.value.trim() || null));
  document.getElementById("ajustes-importar-iniciar").addEventListener("click", async (e) => {
    const boton = e.currentTarget;
    boton.disabled = true;
    try {
      await pedirJsonDetalle("/api/migracion", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ origen: campo.value.trim() || null }),
      });
      const fin = await seguirCopia((c) => { document.getElementById("ajustes-importar-copia").innerHTML = progresoCopiaHtml(c); });
      if (fin?.estado === "terminada") avisoBreve(I18N.t("app.cargarAjustesImportar.datos_importados_ya_puedes_abrir"));
    } catch (err) {
      document.getElementById("ajustes-importar-estado").textContent = I18N.t("app.cargarAjustesImportar.error", { message: err.message });
      boton.disabled = false;
    }
  });
  if (d.copia?.tipo === "importacion" && d.copia.estado === "copiando") {
    await seguirCopia((c) => { document.getElementById("ajustes-importar-copia").innerHTML = progresoCopiaHtml(c); });
  }
}

// Aviso al entrar si hay una instalacion anterior sin importar (se puede descartar).
async function avisoInstalacionAnterior() {
  let descartado = false;
  try { descartado = localStorage.getItem("filmmaking.importar.descartado") === "1"; } catch (e) { /* sin almacenamiento */ }
  if (descartado) return;
  let d;
  try {
    d = await pedirJsonDetalle("/api/migracion");
  } catch (err) {
    return;
  }
  if (!d.origen || d.registro || !d.plan?.archivos) return;
  const caja = document.createElement("div");
  caja.className = "aviso-importar";
  caja.setAttribute("role", "status");
  caja.innerHTML = `
    <p>${I18N.t("app.avisoInstalacionAnterior.hay_una_instalacion_anterior_de")} <strong>${escapeHtml(d.origen)}</strong> ${I18N.t("app.avisoInstalacionAnterior.quieres_copiar_aqui_tus_proyectos", { archivos: nArchivos(d.plan.archivos), bytes: fmtBytes(d.plan.bytes) })}</p>
    <div class="fila-botones">
      <button type="button" class="mini-btn btn-primary" data-importar="ir">${I18N.t("app.avisoInstalacionAnterior.importar_datos")}</button>
      <button type="button" class="mini-btn" data-importar="no">${I18N.t("app.avisoInstalacionAnterior.ahora_no")}</button>
    </div>`;
  caja.addEventListener("click", (e) => {
    const accion = e.target.closest("[data-importar]")?.dataset.importar;
    if (!accion) return;
    caja.remove();
    if (accion === "no") {
      try { localStorage.setItem("filmmaking.importar.descartado", "1"); } catch (err) { /* sin almacenamiento */ }
      return;
    }
    document.querySelector('.nav-btn[data-vista="ajustes"]')?.click();
    setTimeout(() => document.getElementById("ajustes-importar")?.scrollIntoView({ block: "start" }), 600);
  });
  document.body.appendChild(caja);
}
avisoInstalacionAnterior();

async function cargarAjustesCompartir() {
  const cont = document.getElementById("ajustes-compartir");
  if (!cont) return;
  let datos;
  try {
    datos = await fetchJson("/api/ajustes/umbral-compartir");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarAjustesCompartir.no_se_pudo_cargar_el")}</p>`;
    return;
  }
  cont.innerHTML = `
    <div class="panel-crear">
      <label for="ajustes-compartir-input">${I18N.t("app.cargarAjustesCompartir.avisar_al_compartir_archivos_de")}</label>
      <input type="number" id="ajustes-compartir-input" min="1" max="10000" step="1" value="${datos.umbral_mb}">
      <p class="nota-campo">${I18N.t("app.cargarAjustesCompartir.el_boton_compartir_envia_el", { por_defecto: datos.por_defecto })}</p>
      <p class="estado-linea" id="ajustes-compartir-estado"></p>
    </div>`;
  const input = document.getElementById("ajustes-compartir-input");
  const estado = document.getElementById("ajustes-compartir-estado");
  input.addEventListener("change", async () => {
    try {
      const r = await fetch("/api/ajustes/umbral-compartir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ umbral_mb: Number(input.value) }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarAjustesCompartir.http", { status: r.status }));
      input.value = data.umbral_mb;
      estado.textContent = I18N.t("app.cargarAjustesCompartir.guardado_se_avisara_al_compartir", { umbral_mb: data.umbral_mb });
    } catch (err) {
      estado.textContent = I18N.t("app.cargarAjustesCompartir.error", { message: err.message });
    }
  });
}

// Servidor MCP local (1.8.0): para que Claude Desktop o Claude Code editen montajes.
// Desactivado por defecto; solo en 127.0.0.1, en su propio puerto y con token.
async function cargarAjustesMcp() {
  const cont = document.getElementById("ajustes-mcp");
  if (!cont) return;
  const pedir = async (url, metodo = "GET", cuerpo = null) => {
    const r = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const d = await r.json();
    if (!r.ok) throw new Error(d.detail || `${r.status}`);
    return d;
  };
  let e;
  try {
    e = await pedir("/api/ajustes/mcp");
  } catch (err) {
    cont.innerHTML = "";
    return;
  }
  const pintar = (e, revelado = false) => {
    cont.innerHTML = `
      <div class="panel-crear ajustes-mcp">
        <label class="check-linea"><input type="checkbox" id="mcp-activo" ${e.activo ? "checked" : ""}>
          <strong>${I18N.t("ajustes.mcp.titulo")}</strong></label>
        <p class="nota-campo">${I18N.t("ajustes.mcp.nota")}</p>
        ${e.activo ? `
          <p class="nota-campo">${I18N.t("ajustes.mcp.direccion")} <code>${escapeHtml(e.url)}</code></p>
          <div class="fila-botones">
            <input type="text" id="mcp-token" readonly value="${escapeHtml(e.token || "")}" aria-label="${I18N.t("ajustes.mcp.token")}">
            <button type="button" class="mini-btn" id="mcp-copiar">${I18N.t("ajustes.mcp.copiar_token")}</button>
            <button type="button" class="mini-btn" id="mcp-regenerar">${I18N.t("ajustes.mcp.regenerar")}</button>
          </div>
          <label class="check-linea"><input type="checkbox" id="mcp-gasto" ${e.permitir_gasto ? "checked" : ""}>
            <strong>${I18N.t("ajustes.mcp.permitir_gasto")}</strong></label>
          <p class="nota-campo">${I18N.t("ajustes.mcp.permitir_gasto_nota")}</p>
          ${e.permitir_gasto ? `<label class="mt-campo"><span>${I18N.t("ajustes.mcp.tope")}</span>
            <input type="number" id="mcp-tope" min="0.01" max="1000" step="0.5" value="${Number(e.tope).toFixed(2)}"></label>
          <div class="fila-botones"><span class="nota-campo">${I18N.t("ajustes.mcp.gasto_contador", { gastado: fmtUsd(e.gastado), queda: fmtUsd(e.queda) })}</span>
            <button type="button" class="mini-btn" id="mcp-reiniciar">${I18N.t("ajustes.mcp.reiniciar_contador")}</button></div>` : ""}
          <details><summary>${I18N.t("ajustes.mcp.como_conectar")}</summary>
            <p class="nota-campo">${I18N.t("ajustes.mcp.claude_code")}</p>
            <pre class="mcp-codigo">${escapeHtml(e.comando_claude_code)}</pre>
            <p class="nota-campo">${I18N.t("ajustes.mcp.claude_desktop")}</p>
            <pre class="mcp-codigo">${escapeHtml(e.config_claude_desktop)}</pre>
            <p class="nota-campo">${I18N.t("ajustes.mcp.solo_local")}</p>
          </details>` : ""}
        <p class="estado-linea" id="mcp-estado"></p>
      </div>`;
    const estado = (t) => { document.getElementById("mcp-estado").textContent = t; };
    document.getElementById("mcp-activo").addEventListener("change", async (ev) => {
      try {
        pintar(await pedir("/api/ajustes/mcp", "POST", { activo: ev.target.checked }));
      } catch (err) {
        ev.target.checked = !ev.target.checked;
        estado(err.message);
      }
    });
    document.getElementById("mcp-gasto")?.addEventListener("change", async (ev) => {
      try {
        if (ev.target.checked && !(await confirmarAccion(I18N.t("ajustes.mcp.confirmar_gasto")))) { ev.target.checked = false; return; }
        pintar(await pedir("/api/ajustes/mcp", "POST", { activo: true, permitir_gasto: ev.target.checked }));
      } catch (err) {
        ev.target.checked = !ev.target.checked;
        estado(err.message);
      }
    });
    document.getElementById("mcp-tope")?.addEventListener("change", async (ev) => {
      try {
        pintar(await pedir("/api/ajustes/mcp", "POST", { activo: true, tope: Number(ev.target.value) }));
        estado(I18N.t("ajustes.mcp.tope_guardado"));
      } catch (err) {
        estado(err.message);
      }
    });
    document.getElementById("mcp-reiniciar")?.addEventListener("click", async () => {
      try {
        if (!(await confirmarAccion(I18N.t("ajustes.mcp.reiniciar_confirmar")))) return;
        pintar(await pedir("/api/ajustes/mcp/reiniciar-gasto", "POST", {}));
        estado(I18N.t("ajustes.mcp.reiniciado"));
      } catch (err) {
        estado(err.message);
      }
    });
    document.getElementById("mcp-copiar")?.addEventListener("click", async () => {
      try {
        const r = await pedir("/api/ajustes/mcp?revelar=true");
        await navigator.clipboard.writeText(r.token);
        estado(I18N.t("ajustes.mcp.copiado"));
      } catch (err) {
        estado(err.message);
      }
    });
    document.getElementById("mcp-regenerar")?.addEventListener("click", async () => {
      if (!(await confirmarAccion(I18N.t("ajustes.mcp.confirmar_regenerar")))) return;
      try {
        pintar(await pedir("/api/ajustes/mcp/token", "POST"), true);
      } catch (err) {
        estado(err.message);
      }
    });
  };
  pintar(e);
}

// Idioma de la interfaz (1.4.0): se guarda en el servidor (el mismo en el PC y
// en el móvil); «Automático» sigue al navegador. Al cambiarlo se recarga la
// página y se conserva la ruta (#/...).
async function cargarAjustesIdioma() {
  const cont = document.getElementById("ajustes-idioma");
  if (!cont) return;
  let datos;
  try {
    datos = await fetchJson("/api/ajustes/idioma");
  } catch (err) {
    cont.innerHTML = "";
    return;
  }
  const opciones = [["", I18N.t("ajustes.idioma.automatico")], ["es", /* i18n-no */ "Español"], ["en", "English"]];
  cont.innerHTML = `
    <div class="panel-crear">
      <label for="ajustes-idioma-select">${I18N.t("ajustes.idioma.titulo")}</label>
      <select id="ajustes-idioma-select">${opciones.map(([v, n]) => `<option value="${v}" ${(datos.idioma || "") === v ? "selected" : ""}>${escapeHtml(n)}</option>`).join("")}</select>
      <p class="nota-campo">${I18N.t("ajustes.idioma.nota")}</p>
      <p class="estado-linea" id="ajustes-idioma-estado"></p>
    </div>`;
  const select = document.getElementById("ajustes-idioma-select");
  select.addEventListener("change", async () => {
    try {
      const r = await fetch("/api/ajustes/idioma", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idioma: select.value || null }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(I18N.mensaje(data, `HTTP ${r.status}`));
      location.reload();
    } catch (err) {
      document.getElementById("ajustes-idioma-estado").textContent = `${I18N.t("ajustes.idioma.error")} ${err.message}`;
    }
  });
}

// Licencia (Fase C): estado, comprobar ahora y desactivar este equipo. La clave
// nunca llega entera a la interfaz (solo sus 4 últimos caracteres).
async function postLicencia(ruta, cuerpo) {
  const r = await fetch(ruta, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo || {}),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(I18N.mensaje(data, `HTTP ${r.status}`));
  return data;
}

function fechaCorta(iso) {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return isNaN(d) ? iso : d.toLocaleDateString(I18N.locale, { year: "numeric", month: "long", day: "numeric" });
}

async function cargarAjustesLicencia() {
  const cont = document.getElementById("ajustes-licencia");
  if (!cont) return;
  let d;
  try {
    d = await fetchJson("/api/licencia");
  } catch (err) {
    cont.innerHTML = "";
    return;
  }
  if (!d.activas) {
    cont.innerHTML = `<div class="panel-crear"><label>${I18N.t("ajustes.licencia.titulo")}</label>
      <p class="nota-campo">${I18N.t("ajustes.licencia.sin_licencias")}</p></div>`;
    return;
  }
  const chip = !d.valida ? `<span class="chip-estado chip-error">${I18N.t("ajustes.licencia.no_valida")}</span>`
    : d.estado === "caducada" ? `<span class="chip-estado">${I18N.t("ajustes.licencia.sin_actualizaciones")}</span>`
      : `<span class="chip-estado chip-ok">${I18N.t("ajustes.licencia.activa")}</span>`;
  const bloqueCaduca = d.valida && d.caduca && d.dias_restantes != null && d.dias_restantes <= 7
    ? `<p class="aviso-campo" id="ajustes-licencia-caduca">${I18N.t("ajustes.licencia.caduca_aviso",
      { dias: d.dias_restantes, fecha: escapeHtml(fechaCorta(d.caduca)) })}
      ${[...(d.producto === "prueba" && d.ofrecer_primer_mes ? ["mes"] : []), "mensual", "anual"].map((plan) => d[`url_compra_${plan}`]
        ? ` <a class="mini-btn${plan === "anual" ? " btn-primary" : ""}" data-plan="${plan}" href="${escapeHtml(d[`url_compra_${plan}`])}" target="_blank" rel="noopener">${I18N.t(`ajustes.licencia.comprar_${plan}`)}</a>`
        : "").join("")}</p>` : "";
  const filas = [
    [I18N.t("ajustes.licencia.clave"), escapeHtml(d.clave || "—")],
    ...(d.producto ? [[I18N.t("ajustes.licencia.producto"), escapeHtml(I18N.t(`ajustes.licencia.producto_${d.producto}`))]] : []),
    [I18N.t("ajustes.licencia.titular"), escapeHtml(d.titular || "—")],
    [I18N.t("ajustes.licencia.equipos"), d.activaciones_limite != null
      ? I18N.t("ajustes.licencia.equipos_uso", { uso: d.activaciones_uso ?? "?", limite: d.activaciones_limite }) : "—"],
    ...(d.caduca ? [[I18N.t("ajustes.licencia.caduca_el"), escapeHtml(fechaCorta(d.caduca))]] : []),
    ...(d.caduca ? [] : [[I18N.t("ajustes.licencia.actualizaciones_hasta"), escapeHtml(fechaCorta(d.actualizaciones_hasta))]]),
    [I18N.t("ajustes.licencia.ultima_comprobacion"), escapeHtml(fechaCorta(d.ultima_validacion))],
  ];
  cont.innerHTML = `
    <div class="panel-crear" id="ajustes-licencia-panel">
      <label>${I18N.t("ajustes.licencia.titulo")} ${chip}</label>
      ${d.motivo ? `<p class="aviso-campo">${escapeHtml(d.motivo)}</p>` : ""}
      ${bloqueCaduca}
      <dl class="licencia-datos">${filas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
      <p class="nota-campo">${I18N.t("ajustes.licencia.nota", { gracia: d.gracia_dias ?? 14 })}</p>
      <div class="fila-botones">
        <button type="button" class="mini-btn" id="ajustes-licencia-comprobar">${I18N.t("ajustes.licencia.comprobar")}</button>
        <button type="button" class="btn-peligro" id="ajustes-licencia-desactivar">${I18N.t("ajustes.licencia.desactivar")}</button>
      </div>
      <details class="licencia-otra" id="ajustes-licencia-otra">
        <summary>${I18N.t(d.tienda_store ? "ajustes.licencia.otra_clave_store" : "ajustes.licencia.otra_clave")}</summary>
        <p class="nota-campo">${I18N.t(d.tienda_store ? "ajustes.licencia.otra_clave_nota_store" : "ajustes.licencia.otra_clave_nota")}</p>
        <div class="fila-botones">
          <input type="text" id="ajustes-licencia-otra-clave" autocomplete="off" spellcheck="false" maxlength="100"
            placeholder="${escapeHtml(I18N.t("ajustes.licencia.otra_clave_ph"))}">
          <button type="button" class="mini-btn btn-primary" id="ajustes-licencia-otra-activar">${I18N.t("ajustes.licencia.otra_clave_btn")}</button>
        </div>
      </details>
      <p class="estado-linea" id="ajustes-licencia-estado"></p>
    </div>`;
  const estado = document.getElementById("ajustes-licencia-estado");
  const otraActivar = document.getElementById("ajustes-licencia-otra-activar");
  otraActivar.addEventListener("click", async () => {
    const clave = document.getElementById("ajustes-licencia-otra-clave").value.trim();
    if (!clave) { estado.textContent = I18N.t("ajustes.licencia.otra_clave_vacia"); return; }
    otraActivar.disabled = true;
    estado.textContent = I18N.t("ajustes.licencia.comprobando"); estado.classList.remove("estado-error");
    try {
      await postLicencia("/api/licencia/activar", { clave });
      await cargarAjustesLicencia();
      document.getElementById("ajustes-licencia-estado").textContent = I18N.t("ajustes.licencia.otra_clave_ok");
    } catch (err) {
      estado.textContent = I18N.t("ajustes.licencia.error", { message: err.message }); estado.classList.add("estado-error");
      otraActivar.disabled = false;
    }
  });
  const comprobar = document.getElementById("ajustes-licencia-comprobar");
  comprobar.addEventListener("click", async () => {
    comprobar.disabled = true;
    estado.textContent = I18N.t("ajustes.licencia.comprobando"); estado.classList.remove("estado-error");
    try {
      const r = await postLicencia("/api/licencia/revalidar");
      if (r.valida === false) { location.href = "/licencia"; return; }  // caducada, reembolsada o bloqueada: pantalla de licencia
      await cargarAjustesLicencia();
      document.getElementById("ajustes-licencia-estado").textContent = r.sin_conexion
        ? I18N.t("ajustes.licencia.sin_conexion") : I18N.t("ajustes.licencia.comprobada");
    } catch (err) {
      estado.textContent = I18N.t("ajustes.licencia.error", { message: err.message }); estado.classList.add("estado-error");
      comprobar.disabled = false;
    }
  });
  const desactivar = document.getElementById("ajustes-licencia-desactivar");
  desactivar.addEventListener("click", async () => {
    if (!await confirmarAccion(I18N.t("ajustes.licencia.confirmar_desactivar"), { tipo: "destructivo" })) return;
    desactivar.disabled = true;
    try {
      await postLicencia("/api/licencia/desactivar");
      location.href = "/licencia";
    } catch (err) {
      estado.textContent = I18N.t("ajustes.licencia.error", { message: err.message }); estado.classList.add("estado-error");
      desactivar.disabled = false;
    }
  });
}

// Acceso desde el móvil (Fase C): túnel por usuario con su subdominio, QR y
// «Añadir a pantalla de inicio». Siempre con el usuario y la contraseña.
async function cargarAjustesTunel() {
  const cont = document.getElementById("ajustes-tunel");
  if (!cont) return;
  let d;
  try {
    d = await fetchJson("/api/tunel");
  } catch (err) {
    cont.innerHTML = "";
    return;
  }
  if (!d.disponible) {
    cont.innerHTML = `<div class="panel-crear"><label>${I18N.t("ajustes.tunel.titulo")}</label>
      <p class="nota-campo">${escapeHtml(d.motivo)}</p></div>`;
    return;
  }
  const activo = d.activo;
  cont.innerHTML = `
    <div class="panel-crear" id="ajustes-tunel-panel">
      <label>${I18N.t("ajustes.tunel.titulo")} <span class="chip-estado ${activo ? "chip-ok" : ""}">${activo ? I18N.t("ajustes.tunel.activo") : I18N.t("ajustes.tunel.apagado")}</span></label>
      <p class="nota-campo">${I18N.t("ajustes.tunel.nota")}</p>
      ${activo && d.url ? `
        <div class="tunel-qr">
          <div class="tunel-qr-imagen" aria-label="${escapeHtml(I18N.t("ajustes.tunel.qr"))}">${d.qr_svg || ""}</div>
          <div>
            <p><a href="${escapeHtml(d.url)}" target="_blank" rel="noopener" id="ajustes-tunel-url">${escapeHtml(d.url)}</a></p>
            <p class="nota-campo">${I18N.t("ajustes.tunel.instrucciones")}</p>
          </div>
        </div>` : ""}
      ${!d.licencia_valida ? `<p class="aviso-campo">${I18N.t("ajustes.tunel.sin_licencia")}</p>` : ""}
      <div class="fila-botones">
        ${activo
          ? `<button type="button" class="mini-btn" id="ajustes-tunel-desactivar">${I18N.t("ajustes.tunel.desactivar")}</button>`
          : `<button type="button" class="btn-primary" id="ajustes-tunel-activar" ${d.licencia_valida ? "" : "disabled"}>${I18N.t("ajustes.tunel.activar")}</button>`}
      </div>
      <p class="estado-linea" id="ajustes-tunel-estado"></p>
    </div>`;
  const estado = document.getElementById("ajustes-tunel-estado");
  const boton = document.getElementById(activo ? "ajustes-tunel-desactivar" : "ajustes-tunel-activar");
  boton.addEventListener("click", async () => {
    boton.disabled = true;
    estado.textContent = activo ? "" : I18N.t("ajustes.tunel.activando");
    try {
      await postLicencia(activo ? "/api/tunel/desactivar" : "/api/tunel/activar");
      await cargarAjustesTunel();
    } catch (err) {
      estado.textContent = I18N.t("ajustes.tunel.error", { message: err.message });
      boton.disabled = false;
    }
  });
}

// Reportar (1.1.1): correo al que el botón «Reportar» de cada resultado dirige
// el aviso. Se guarda al cambiar; vacío = sin destino.
async function cargarAjustesReportes() {
  const cont = document.getElementById("ajustes-reportes");
  if (!cont) return;
  let datos;
  try {
    datos = await fetchJson("/api/ajustes/correo-reportes");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarAjustesReportes.no_se_pudo_cargar_el")}</p>`;
    return;
  }
  cont.innerHTML = `
    <div class="panel-crear">
      <label for="ajustes-reportes-input">${I18N.t("app.cargarAjustesReportes.reportes_correo_de_destino")}</label>
      <input type="email" id="ajustes-reportes-input" maxlength="254" placeholder="nombre@dominio.com" value="${escapeHtml(datos.correo)}">
      <p class="nota-campo">${I18N.t("app.cargarAjustesReportes.el_boton_reportar_de_cada")}</p>
      <p class="estado-linea" id="ajustes-reportes-estado"></p>
    </div>`;
  const input = document.getElementById("ajustes-reportes-input");
  const estado = document.getElementById("ajustes-reportes-estado");
  input.addEventListener("change", async () => {
    try {
      const r = await fetch("/api/ajustes/correo-reportes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ correo: input.value }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarAjustesReportes.http", { status: r.status }));
      input.value = data.correo;
      estado.textContent = data.correo
        ? I18N.t("app.cargarAjustesReportes.guardado_los_reportes_se_enviaran", { correo: data.correo })
        : I18N.t("app.cargarAjustesReportes.guardado_sin_correo_de_destino");
    } catch (err) {
      estado.textContent = I18N.t("app.cargarAjustesReportes.error", { message: err.message });
    }
  });
}

// Selector de via de "Guion a Storyboard" (brief "Guion a storyboard: sin
// key de Anthropic"): fal por defecto (solo necesita FAL_KEY) o Anthropic
// directo. Se guarda al cambiar; no es un secreto, ver config_keys.py.
async function cargarAjustesGuionVia() {
  const cont = document.getElementById("ajustes-guion-via");
  if (!cont) return;
  let datos;
  try {
    datos = await fetchJson("/api/ajustes/guion-via");
  } catch (err) {
    cont.innerHTML = "";
    return;
  }
  cont.innerHTML = `
    <div class="ajustes-via">
      <span class="etq-mono ajustes-via-etq">${I18N.t("app.cargarAjustesGuionVia.guion_a_storyboard_via_del")}</span>
      <div class="segmentado" id="ajustes-guion-via-seg">
        ${datos.opciones.map((o) => `<button type="button" class="segmentado-btn ${o.id === datos.via ? "active" : ""}" data-via="${escapeHtml(o.id)}">${escapeHtml(o.etiqueta)}</button>`).join("")}
      </div>
      <select id="ajustes-guion-via-select" class="hidden" data-sin-selector>
        ${datos.opciones.map((o) => `<option value="${o.id}" ${o.id === datos.via ? "selected" : ""}>${escapeHtml(o.etiqueta)}</option>`).join("")}
      </select>
      <p class="nota-campo ajustes-via-nota" id="ajustes-guion-via-nota"></p>
      <p class="estado-linea" id="ajustes-guion-via-estado"></p>
    </div>`;
  const select = document.getElementById("ajustes-guion-via-select");
  // El control segmentado solo cambia el <select> y dispara su "change": la
  // logica de guardado de abajo es la de siempre.
  document.getElementById("ajustes-guion-via-seg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-via]");
    if (!btn || select.value === btn.dataset.via) return;
    select.value = btn.dataset.via;
    select.dispatchEvent(new Event("change"));
  });
  const notaEl = document.getElementById("ajustes-guion-via-nota");
  const estadoEl = document.getElementById("ajustes-guion-via-estado");
  const actualizarNota = () => {
    const op = datos.opciones.find((o) => o.id === select.value);
    notaEl.textContent = op ? op.nota : "";
    document.querySelectorAll("#ajustes-guion-via-seg [data-via]").forEach((b) => b.classList.toggle("active", b.dataset.via === select.value));
  };
  actualizarNota();
  select.addEventListener("change", async () => {
    actualizarNota();
    try {
      const r = await fetch("/api/ajustes/guion-via", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ via: select.value }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarAjustesGuionVia.http", { status: r.status }));
      estadoEl.textContent = I18N.t("app.cargarAjustesGuionVia.guardado");
    } catch (err) {
      estadoEl.textContent = I18N.t("app.cargarAjustesGuionVia.error", { message: err.message });
    }
  });
}

// Tarjeta de Ajustes -> proveedor de /api/saldos (1.0.14).
const AJUSTES_SALDO = { fal: "fal", fal_admin: "fal", byteplus: "byteplus", higgsfield_key_id: "higgsfield" };

function pintarSaldoAjustes(nodo, s) {
  const valor = nodo.querySelector(".ajustes-saldo-valor");
  // Cuenta (si el proveedor la da por API: fal con key de administrador) y saldo.
  const cuenta = s.cuenta ? ("" + I18N.t("app.pintarSaldoAjustes.cuenta", { cuenta: s.cuenta }) + " ") : "";
  valor.textContent = typeof s.saldo === "number"
    ? I18N.t("app.pintarSaldoAjustes.consultado_a_las", { cuenta: cuenta, saldo: fmtUsd(s.saldo), v: s.moneda && s.moneda !== "USD" ? ` ${s.moneda}` : "", consultado: s.consultado })
    : `${cuenta}${s.motivo || I18N.t("app.pintarSaldoAjustes.no_disponible")}`;
  valor.classList.toggle("ajustes-saldo-bajo", typeof s.saldo === "number" && s.saldo < 1);
}

async function cargarSaldosAjustes(cont, refrescar = false) {
  if (!document.getElementById("ajustes-estado-proveedores")) cont.insertAdjacentHTML("afterbegin", '<div id="ajustes-estado-proveedores" class="aviso-box"></div>');
  refrescarSaldoFal();
  try {
    const todos = await fetchJson(`/api/saldos${refrescar ? "?refrescar=1" : ""}`);
    cont.querySelectorAll(".ajustes-saldo").forEach((n) => { if (todos[n.dataset.saldo]) pintarSaldoAjustes(n, todos[n.dataset.saldo]); });
  } catch (err) {
    cont.querySelectorAll(".ajustes-saldo-valor").forEach((v) => { v.textContent = I18N.t("app.cargarSaldosAjustes.no_se_pudo_consultar", { message: err.message }); });
  }
}

// Guías de proveedores (Tanda 3, fase 6): enlaces directos, pasos cortos y para qué sirve en la app.
let GUIAS_PROVEEDORES = null;
const GUIA_DE_CLAVE_AJUSTES = { fal_admin: "fal", higgsfield_key_id: "higgsfield", higgsfield_key_secret: "higgsfield" };

function guiaProveedorHtml(clave) {
  const id = (GUIAS_PROVEEDORES?.de_clave || GUIA_DE_CLAVE_AJUSTES)[clave] || GUIA_DE_CLAVE_AJUSTES[clave] || clave;
  const g = GUIAS_PROVEEDORES?.guias?.[id];
  if (!g) return "";
  const gt = (k, v) => I18N.t(`guias.${id}.${k}`, v);
  return `
    <details class="ajustes-guia" data-guia="${escapeHtml(clave)}">
      <summary>${I18N.t("guias.como_conseguirla")}</summary>
      <p class="card-desc">${escapeHtml(gt("sirve"))}</p>
      <ol class="ajustes-guia-pasos">${[1, 2, 3, 4].map((n) => gt(`paso_${n}`)).filter((x) => x && !x.startsWith("guias."))
        .map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ol>
      <p class="ajustes-guia-enlaces">
        <a href="${escapeHtml(g.cuenta_url)}" target="_blank" rel="noopener noreferrer">${I18N.t("guias.crear_cuenta")}</a> ·
        <a href="${escapeHtml(g.key_url)}" target="_blank" rel="noopener noreferrer">${I18N.t("guias.pagina_key")}</a> ·
        <a href="${escapeHtml(g.docs_url)}" target="_blank" rel="noopener noreferrer">${I18N.t("guias.documentacion")}</a></p>
      <p class="nota-campo">${escapeHtml(I18N.t(g.prueba === "gratuita" ? "guias.prueba_gratuita" : "guias.prueba_ninguna"))}</p>
    </details>`;
}

// «¿Qué es esto? Configúralo»: abre Ajustes con la guía de esa key desplegada.
function abrirGuiaKey(clave) {
  window.__guiaKeyAbrir = clave;
  if (typeof abrirRuta === "function") abrirRuta(["ajustes"]);
}

function ajustesProveedorCardHtml(proveedor, info) {
  const badge = info.requerida
    ? `<span class="badge badge-pendiente">${I18N.t("app.ajustesProveedorCardHtml.requerida")}</span>`
    : `<span class="badge badge-neutro">${I18N.t("app.ajustesProveedorCardHtml.opcional")}</span>`;
  // Estado de la key: CONFIGURADA (variable de entorno) / GUARDADA (en
  // Ajustes) / SIN CONFIGURAR; la mascara va en su propia fila.
  const pill = info.configurada
    ? `<span class="estado-pill estado-pill-ok"><i></i>${info.fuente === "ajustes" ? I18N.t("app.ajustesProveedorCardHtml.guardada") : I18N.t("app.ajustesProveedorCardHtml.configurada")}</span>`
    : `<span class="estado-pill"><i></i>${I18N.t("app.ajustesProveedorCardHtml.sin_configurar")}</span>`;
  const cuerpoEstado = info.configurada
    ? `<div class="ajustes-mascara"><span class="etq-mono">${info.fuente === "ajustes" ? I18N.t("app.ajustesProveedorCardHtml.ajustes") : I18N.t("app.ajustesProveedorCardHtml.entorno")}</span><span class="ajustes-mascara-valor">${I18N.t("app.ajustesProveedorCardHtml.key_en_uso_termina_en")} <strong>${escapeHtml(info.ultimos4 || "????")}</strong></span></div>`
    : `<p class="nota-campo">${info.requerida ? I18N.t("app.ajustesProveedorCardHtml.span_class_etq_aviso_aviso") : I18N.t("app.ajustesProveedorCardHtml.no_configurada_no_hace_falta")}.</p>`;
  return `
    <div class="card resultado-plano ajustes-card ${info.configurada ? "" : "ajustes-card-vacia"}" data-proveedor="${proveedor}">
      <div class="ajustes-cab">
        <h3 class="card-title">${escapeHtml(info.etiqueta)}</h3>
        ${badge}
        <span class="ajustes-espacio"></span>
        ${pill}
      </div>
      <p class="card-desc">${escapeHtml(info.nota)}</p>
      <p class="nota-campo">${I18N.t("app.ajustesProveedorCardHtml.donde_conseguirla", { donde_conseguir: escapeHtml(info.donde_conseguir) })}</p>
      ${guiaProveedorHtml(proveedor)}
      ${cuerpoEstado}
      ${AJUSTES_SALDO[proveedor] && info.configurada ? `<div class="ajustes-saldo" data-saldo="${AJUSTES_SALDO[proveedor]}"><span class="etq-mono">${I18N.t("app.ajustesProveedorCardHtml.saldo")}</span><span class="ajustes-saldo-valor">…</span><button type="button" class="mini-btn ajustes-btn-saldo">${I18N.t("app.ajustesProveedorCardHtml.actualizar")}</button></div>` : ""}
      <div class="ajustes-input-fila">
        <input type="text" class="ajustes-input ajustes-input-key" name="clave-api-${escapeHtml(proveedor)}" data-oculta="1" aria-label="${escapeHtml(I18N.t("app.ajustesProveedorCardHtml.key_de", { nombre: info.etiqueta }))}"
               placeholder="${I18N.t("app.ajustesProveedorCardHtml.pega_tu_key_aqui")}" autocomplete="off" autocapitalize="off"
               autocorrect="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other">
        <button type="button" class="mini-btn ajustes-btn-ver" aria-pressed="false">${I18N.t("guias.mostrar")}</button>
      </div>
      <div class="card-actions">
        <button type="button" class="mini-btn btn-primary ajustes-btn-guardar">${I18N.t("app.ajustesProveedorCardHtml.guardar")}</button>
        <button type="button" class="mini-btn ajustes-btn-probar">${I18N.t("app.ajustesProveedorCardHtml.probar_formato")}</button>
        <button type="button" class="mini-btn ajustes-btn-probar-key" title="${escapeHtml(I18N.t("guias.probar_key_ayuda"))}">${I18N.t("guias.probar_key")}</button>
        <span class="ajustes-espacio"></span>
        ${info.fuente === "ajustes" ? `<button type="button" class="mini-btn btn-peligro ajustes-btn-eliminar">${I18N.t("app.ajustesProveedorCardHtml.eliminar_de_ajustes")}</button>` : ""}
      </div>
      <p class="estado-linea ajustes-estado"></p>
    </div>`;
}

async function cargarAjustesKeys() {
  const cont = document.getElementById("ajustes-lista");
  if (!cont) return;
  let estado;
  try {
    estado = await fetchJson("/api/ajustes/keys");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarAjustesKeys.no_se_pudo_cargar_el")}</p>`;
    return;
  }

  if (!GUIAS_PROVEEDORES) {
    try { GUIAS_PROVEEDORES = await fetchJson("/api/ajustes/guias"); } catch (err) { GUIAS_PROVEEDORES = { guias: {}, de_clave: GUIA_DE_CLAVE_AJUSTES }; }
  }
  cont.innerHTML = Object.entries(estado)
    .map(([proveedor, info]) => ajustesProveedorCardHtml(proveedor, info))
    .join("");
  if (window.__guiaKeyAbrir) {
    const g = cont.querySelector(`.ajustes-guia[data-guia="${CSS.escape(window.__guiaKeyAbrir)}"]`);
    window.__guiaKeyAbrir = null;
    if (g) { g.open = true; g.scrollIntoView({ block: "center" }); }
  }

  // Saldo de cada proveedor (1.0.14): al abrir y con «Actualizar».
  cargarSaldosAjustes(cont);
  cont.querySelectorAll(".ajustes-btn-saldo").forEach((b) => b.addEventListener("click", () => {
    b.disabled = true;
    cargarSaldosAjustes(cont, true).finally(() => { b.disabled = false; });
  }));
  cont.querySelectorAll(".ajustes-card").forEach((card) => {
    const proveedor = card.dataset.proveedor;
    const input = card.querySelector(".ajustes-input");
    const estadoEl = card.querySelector(".ajustes-estado");
    // Mostrar/ocultar: el campo es de texto enmascarado con CSS (no type="password") para que el navegador no lo
    // confunda con la contraseña de usuario de la app.
    const btnVer = card.querySelector(".ajustes-btn-ver");
    btnVer.addEventListener("click", () => {
      const visible = input.dataset.oculta === "1";
      input.dataset.oculta = visible ? "0" : "1";
      btnVer.setAttribute("aria-pressed", visible ? "true" : "false");
      btnVer.textContent = I18N.t(visible ? "guias.ocultar" : "guias.mostrar");
    });

    card.querySelector(".ajustes-btn-probar").addEventListener("click", async () => {
      const valor = input.value.trim();
      if (!valor) {
        estadoEl.textContent = I18N.t("app.cargarAjustesKeys.pega_una_key_antes_de");
        return;
      }
      try {
        const r = await fetch(`/api/ajustes/keys/${encodeURIComponent(proveedor)}/validar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ valor }),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarAjustesKeys.http", { status: r.status }));
        estadoEl.textContent = data.valido
          ? I18N.t("app.cargarAjustesKeys.ok_el_formato_parece_correcto")
          : I18N.t("app.cargarAjustesKeys.aviso_el_formato_no_parece");
      } catch (err) {
        estadoEl.textContent = I18N.t("app.cargarAjustesKeys.error", { message: err.message });
      }
    });

    card.querySelector(".ajustes-btn-probar-key").addEventListener("click", async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      estadoEl.classList.remove("json-error");
      estadoEl.textContent = I18N.t("guias.probando");
      try {
        const r = await fetch(`/api/ajustes/keys/${encodeURIComponent(proveedor)}/probar`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ valor: input.value.trim() }) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.detail || `${r.status}`);
        const origen = d.origen === "escrita" ? I18N.t("guias.origen_escrita")
          : d.origen === "guardada" ? I18N.t("guias.origen_guardada") : "";
        estadoEl.textContent = (origen ? origen + " " : "") + I18N.t(`guias.resultado_${d.codigo}`, d.vars || {});
        estadoEl.classList.toggle("json-error", d.estado === "invalida" || d.estado === "error");
      } catch (err) {
        estadoEl.textContent = I18N.t("app.cargarAjustesKeys.error", { message: err.message });
        estadoEl.classList.add("json-error");
      } finally {
        b.disabled = false;
      }
    });

    card.querySelector(".ajustes-btn-guardar").addEventListener("click", async () => {
      const valor = input.value.trim();
      if (!valor) {
        estadoEl.textContent = I18N.t("app.cargarAjustesKeys.pega_una_key_antes_de_2");
        return;
      }
      try {
        const r = await fetch(`/api/ajustes/keys/${encodeURIComponent(proveedor)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ valor }),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarAjustesKeys.http", { status: r.status }));
        input.value = "";
        await cargarAjustesKeys();
      } catch (err) {
        estadoEl.textContent = I18N.t("app.cargarAjustesKeys.error", { message: err.message });
      }
    });

    const btnEliminar = card.querySelector(".ajustes-btn-eliminar");
    if (btnEliminar) {
      btnEliminar.addEventListener("click", async () => {
        if (!await confirmarAccion(I18N.t("app.cargarAjustesKeys.eliminar_la_key_de_guardada", { proveedor: proveedor }))) return;
        try {
          const r = await fetch(`/api/ajustes/keys/${encodeURIComponent(proveedor)}`, { method: "DELETE" });
          const data = await r.json();
          if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarAjustesKeys.http", { status: r.status }));
          await cargarAjustesKeys();
        } catch (err) {
          estadoEl.textContent = I18N.t("app.cargarAjustesKeys.error", { message: err.message });
        }
      });
    }
  });
}

// ──────────────────────────────────────────────
// Vista "HiggsfieldUI" (brief homonimo, Fase 2) -- quinto proveedor.
// Selector de modelo agrupado por familia + formulario armado ENTERAMENTE
// desde el registro declarativo del backend (GET /api/higgsfield/modelos,
// ver higgsfield_modelos.py) -- agregar un modelo nuevo ahi no toca este
// archivo. Los "avisos" del modelo y los parametros "confirmado": false se
// muestran SIEMPRE visibles (pedido explicito del usuario): lo que no se
// pudo confirmar contra un error real de la API se marca como tal en la
// UI, nunca se presenta igual de seguro que el resto.
//
// Costo: estimarCostoHiggsfield en el backend (higgsfield_ui.estimar_costo)
// devuelve SIEMPRE None por ahora (Fase 3 pendiente, ver su docstring) --
// aca se muestra "desconocido" siempre, nunca un numero inventado.
// ──────────────────────────────────────────────

let hgModelosCache = null;
let hgReferencias = new Map(); // campo -> [{public_url, etiqueta}, ...]

const HG_FAMILIA_ETIQUETAS = {
  seedance: I18N.t("app.HG_FAMILIA_ETIQUETAS.seedance"), kling: I18N.t("app.HG_FAMILIA_ETIQUETAS.kling"), genjutsu: I18N.t("app.HG_FAMILIA_ETIQUETAS.genjutsu"),
  "marketing-studio": I18N.t("app.HG_FAMILIA_ETIQUETAS.marketing_studio"), qwen: I18N.t("app.HG_FAMILIA_ETIQUETAS.qwen"),
  seedream: I18N.t("app.HG_FAMILIA_ETIQUETAS.seedream"), soul: I18N.t("app.HG_FAMILIA_ETIQUETAS.soul"), "ai-influencer": I18N.t("app.HG_FAMILIA_ETIQUETAS.ai-influencer"), magi: I18N.t("app.HG_FAMILIA_ETIQUETAS.magi"),
  "happy-wan": I18N.t("app.HG_FAMILIA_ETIQUETAS.happy_wan"),
};

const HG_ACCEPT_POR_CAMPO = {
  video_url: "video/*", video_urls: "video/*", audio_urls: "audio/*",
  image_url: "image/*", image_urls: "image/*", end_image_url: "image/*",
  first_frame_url: "image/*", last_frame_url: "image/*",
};

async function obtenerModelosHiggsfield() {
  if (!hgModelosCache) hgModelosCache = await fetchJson("/api/higgsfield/modelos");
  return hgModelosCache;
}

function buscarModeloHiggsfield(porFamilia, slug) {
  for (const modelos of Object.values(porFamilia)) {
    const m = modelos.find((x) => x.slug === slug);
    if (m) return m;
  }
  return null;
}

// Sección «Montaje» (Montaje 2.0): el editor de vídeo integrado, aparte de Cine. 1.28.22: un solo flujo Proyecto → Montaje
// en la barra del editor; sin elegir nada se abre «Sin proyecto» con la lista de montajes (nunca el último proyecto de Cine).
async function mostrarMontaje(proyecto, id) {
  // En la demo online se abre el proyecto de ejemplo con su montaje (una lista vacía no enseña nada).
  const elegido = proyecto || (window.DEMO ? cineProyecto : "") || "_sueltos";
  let desdeCine = "";
  try { desdeCine = sessionStorage.getItem("fui.montaje_desde_cine") || ""; } catch (e) { /* sin almacenamiento */ }
  const sinCodificar = (x) => { try { return decodeURIComponent(String(x || "")); } catch (e) { return String(x || ""); } };
  if (desdeCine && sinCodificar(desdeCine) !== sinCodificar(elegido)) desdeCine = "";
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarMontaje.titulo")}</h2></div>
    ${desdeCine ? `<div class="montaje-desde-cine"><button type="button" class="mini-btn btn-primary" id="mt-volver-cine">← ${escapeHtml(I18N.t("app.mostrarMontaje.volver_a_cine"))}</button>
      <span class="etq-mono" id="mt-viene-de-cine">${escapeHtml(I18N.t("app.mostrarMontaje.viene_de_cine", { proyecto: sinCodificar(desdeCine) }))}</span></div>` : ""}
    <div id="montaje-seccion"></div>`;
  document.getElementById("mt-volver-cine")?.addEventListener("click", () => {
    cineProyecto = desdeCine;
    cineModo = "plano";
    abrirRuta(["cine", "plano", desdeCine]);
  });
  const abrir = (p, i) => {
    fijarRutaDe("montaje", ["montaje", p, i], { reemplazar: true });
    // Cambiar de proyecto vuelve a pintar la sección entera (un contenedor nuevo: sin listeners duplicados).
    Montaje.montar(document.getElementById("montaje-seccion"), p, i, { selectorProyecto: true, lista: !window.DEMO, alCambiarProyecto: (q) => mostrarMontaje(q) });
  };
  abrir(elegido, id);
}

// Sección «Explainer» (fase 5): de un tema a un vídeo explicativo (guion, voces, imágenes, montaje).
async function mostrarExplainer(id) {
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarExplainer.titulo")}</h2></div>
    <div id="explainer-seccion"></div>`;
  try {
    await Explainer.montar(document.getElementById("explainer-seccion"), id);
  } catch (err) {
    document.getElementById("explainer-seccion").innerHTML = `<p class="json-error">${escapeHtml(err.message)}</p>`;
  }
}

// Sección «Grabador» (fase 6): tutoriales en vídeo con pantalla, cámara, zooms y subtítulos.
async function mostrarGrabador(id) {
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarGrabador.titulo")}</h2></div>
    <div id="grabador-seccion"></div>`;
  try {
    await Grabador.montar(document.getElementById("grabador-seccion"), id);
  } catch (err) {
    document.getElementById("grabador-seccion").innerHTML = `<p class="json-error">${escapeHtml(err.message)}</p>`;
  }
}

async function mostrarHiggsfield() {
  main.innerHTML = `
    <div class="view-header"><h2>${I18N.t("app.mostrarHiggsfield.higgsfieldui")}</h2></div>
    <div class="panel-crear">
      <label>${I18N.t("app.mostrarHiggsfield.familia")}</label>
      <select id="hg-familia"></select>
      <label>${I18N.t("app.mostrarHiggsfield.modelo")}</label>
      <select id="hg-modelo"></select>
    </div>
    <div id="hg-avisos"></div>
    <div id="hg-form"></div>
    <div id="hg-resultado-nuevo"></div>
    <h3>${I18N.t("app.mostrarHiggsfield.galeria")}</h3>
    <div id="hg-filtro"></div>
    <div id="hg-galeria"><p class="cargando">${I18N.t("app.mostrarHiggsfield.cargando")}</p></div>`;

  let porFamilia = {};
  try {
    porFamilia = await obtenerModelosHiggsfield();
  } catch (err) {
    document.getElementById("hg-form").innerHTML = `<p class="vacio">${I18N.t("app.mostrarHiggsfield.no_se_pudo_cargar_el")}</p>`;
    return;
  }

  const familiaSel = document.getElementById("hg-familia");
  const modeloSel = document.getElementById("hg-modelo");
  const familias = Object.keys(porFamilia);
  familiaSel.innerHTML = familias
    .map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(HG_FAMILIA_ETIQUETAS[f] || f)}</option>`)
    .join("");

  const refrescarModelos = () => {
    const modelos = porFamilia[familiaSel.value] || [];
    modeloSel.innerHTML = modelos.map((m) => `<option value="${escapeHtml(m.slug)}" ${datosOpcion({ nombre: m.titulo, desc: m.slug, etiquetas: m.operacion || [] })}>${escapeHtml(m.titulo)}</option>`).join("");
    renderFormularioHiggsfield(porFamilia, modeloSel.value);
  };
  familiaSel.addEventListener("change", refrescarModelos);
  modeloSel.addEventListener("change", () => renderFormularioHiggsfield(porFamilia, modeloSel.value));
  refrescarModelos();

  cargarGaleriaHiggsfield();
}

function hgSelectorReferenciaHtml(campo) {
  const accept = HG_ACCEPT_POR_CAMPO[campo] || "image/*,video/*,audio/*";
  return `
    <div class="hg-ref" data-campo="${escapeHtml(campo)}">
      <div class="hg-ref-chips"></div>
      <input type="file" class="hg-ref-file" accept="${accept}">
      <div class="hg-ref-botones">
        <button type="button" class="mini-btn" data-hg-biblioteca="personajes">${I18N.t("app.hgSelectorReferenciaHtml.personaje")}</button>
        <button type="button" class="mini-btn" data-hg-biblioteca="ubicaciones">${I18N.t("app.hgSelectorReferenciaHtml.ubicacion")}</button>
        <button type="button" class="mini-btn" data-hg-biblioteca="props">${I18N.t("app.hgSelectorReferenciaHtml.prop")}</button>
        ${/image/.test(accept) ? `
        <button type="button" class="mini-btn hg-ref-galeria">${I18N.t("app.hgSelectorReferenciaHtml.elegir_de_galeria")}</button>
        <button type="button" class="mini-btn hg-ref-generar">${I18N.t("app.hgSelectorReferenciaHtml.generar_imagen_nueva")}</button>` : ""}
      </div>
      <div class="hg-ref-extra hidden"></div>
      <p class="estado-linea hg-ref-estado"></p>
    </div>`;
}

function hgRenderChips(raiz, campo) {
  const wrap = raiz.querySelector(".hg-ref-chips");
  const lista = hgReferencias.get(campo) || [];
  wrap.innerHTML = lista.map((r, i) => `
    <span class="hg-ref-chip">${escapeHtml(r.etiqueta)} <button type="button" class="hg-ref-quitar" data-i="${i}">×</button></span>`).join("");
  wrap.querySelectorAll(".hg-ref-quitar").forEach((b) => {
    b.addEventListener("click", () => {
      const arr = hgReferencias.get(campo) || [];
      arr.splice(Number(b.dataset.i), 1);
      hgReferencias.set(campo, arr);
      hgRenderChips(raiz, campo);
    });
  });
}

async function hgAgregarReferencia(raiz, campo, esArray, cuerpoExtra, etiqueta) {
  const estadoEl = raiz.querySelector(".hg-ref-estado");
  estadoEl.textContent = I18N.t("app.hgAgregarReferencia.subiendo");
  const fd = new FormData();
  Object.entries(cuerpoExtra).forEach(([k, v]) => fd.append(k, v));
  try {
    const r = await fetch("/api/higgsfield/subir-referencia", { method: "POST", body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.hgAgregarReferencia.http", { status: r.status }));
    const actual = hgReferencias.get(campo) || [];
    const nueva = { public_url: data.public_url, etiqueta };
    hgReferencias.set(campo, esArray ? [...actual, nueva] : [nueva]);
    estadoEl.textContent = "";
  } catch (err) {
    estadoEl.textContent = I18N.t("app.hgAgregarReferencia.error", { message: err.message });
  }
  hgRenderChips(raiz, campo);
}

function hgConectarSelectorReferencia(cont, campo, esArray) {
  const raiz = cont.querySelector(`.hg-ref[data-campo="${campo}"]`);
  const fileInput = raiz.querySelector(".hg-ref-file");
  const extra = raiz.querySelector(".hg-ref-extra");
  const SINGULAR = { personajes: "personaje", ubicaciones: "ubicacion", props: "prop" };

  fileInput.addEventListener("change", async () => {
    const archivo = fileInput.files[0];
    if (!archivo) return;
    await hgAgregarReferencia(raiz, campo, esArray, { archivo }, archivo.name);
    fileInput.value = "";
  });

  // Biblioteca: la galeria del selector de elementos (static/elementos.js);
  // cada elegido se sube como una referencia mas (o la sustituye si el campo
  // admite una sola).
  raiz.querySelectorAll("[data-hg-biblioteca]").forEach((b) => b.addEventListener("click", async () => {
    const tipo = b.dataset.hgBiblioteca;
    const tmp = document.createElement("div");
    tmp.hidden = true;
    tmp.dataset.elementos = tipo;
    if (esArray) tmp.dataset.multiple = "";
    raiz.append(tmp);
    await SelectorElementos.montar(tmp);
    let elegidos = [];
    tmp.addEventListener("elementos-cambio", (e) => { elegidos = e.detail.seleccion; });
    // Al cerrar la galeria se suben los elegidos.
    tmp.addEventListener("elementos-cerrado", async () => {
      tmp.remove();
      for (const nombre of elegidos) {
        await hgAgregarReferencia(raiz, campo, esArray, { tipo: SINGULAR[tipo], nombre }, `${SINGULAR[tipo]}: ${nombre}`);
      }
    }, { once: true });
    SelectorElementos.de(tmp).abrir();
  }));

  // Galeria y "Generar imagen nueva" (1.0.8): imagen de salidas/ por su ruta.
  const abrirExtra = (html, conectar) => {
    const abierto = !extra.classList.contains("hidden") && extra.dataset.modo === html;
    extra.classList.toggle("hidden", abierto);
    if (abierto) return;
    extra.dataset.modo = html;
    conectar();
  };
  raiz.querySelector(".hg-ref-galeria")?.addEventListener("click", () => abrirExtra("galeria", () => {
    const id = `hg-gal-${campo}`;
    extra.innerHTML = eiSelectorGaleriaHtml(id, EI_ORIGENES_IMAGEN);
    eiConectarSelectorGaleria(id, "imagen", async (item) => {
      extra.classList.add("hidden");
      await hgAgregarReferencia(raiz, campo, esArray, { ruta: item.ruta }, item.etiqueta || item.ruta.split("/").pop());
    });
  }));
  raiz.querySelector(".hg-ref-generar")?.addEventListener("click", () => abrirExtra("generar", () => {
    extra.innerHTML = generarImagenNuevaHtml(`hg-gen-${campo}`);
    conectarGenerarImagenNueva(extra.querySelector(".fi-generar"), async ({ ruta }) => {
      extra.classList.add("hidden");
      await hgAgregarReferencia(raiz, campo, esArray, { ruta }, I18N.t("app.hgConectarSelectorReferencia.imagen_generada", { v: ruta.split("/").pop() }));
    });
  }));
}

// Lee lo que haya cargado HASTA AHORA en el formulario, sin validar
// obligatoriedad (a diferencia del submit) -- solo para pedir un costo
// estimado en vivo mientras el usuario todavia esta completando el form.
function hgLeerParametrosActuales(entradas) {
  const parametros = {};
  for (const [campo, info] of entradas) {
    if (info.tipo === "string_url") {
      const urls = (hgReferencias.get(campo) || []).map((r) => r.public_url);
      if (urls.length) parametros[campo] = urls[0];
    } else if (info.tipo === "array_url") {
      const urls = (hgReferencias.get(campo) || []).map((r) => r.public_url);
      if (urls.length) parametros[campo] = urls;
    } else if (info.tipo === "boolean") {
      const el = document.getElementById(`hg-campo-${campo}`);
      if (el) parametros[campo] = el.checked;
    } else if (info.tipo === "integer") {
      const el = document.getElementById(`hg-campo-${campo}`);
      if (el && el.value !== "") parametros[campo] = Number(el.value);
    } else {
      const el = document.getElementById(`hg-campo-${campo}`);
      if (el && el.value.trim()) parametros[campo] = el.value.trim();
    }
  }
  return parametros;
}

async function hgActualizarCosto(slug, entradas) {
  const costoEl = document.getElementById("hg-costo");
  if (!costoEl) return;
  const parametros = hgLeerParametrosActuales(entradas);
  try {
    const r = await fetch("/api/higgsfield/costo-estimado", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, parametros }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.hgActualizarCosto.http", { status: r.status }));
    costoEl.dataset.coste = data.costo_estimado ?? "";
    if (data.costo_estimado != null) {
      // Mismo criterio que Cine: "medido" solo con muestras de esta combinacion.
      costoEl.innerHTML = `${I18N.t("app.hgActualizarCosto.costo_estimado")} <strong>${escapeHtml(textoCosteHiggsfield(data).texto)}</strong>` +
        (data.confirmado === false ? (" " + I18N.t("app.hgActualizarCosto.el_coste_real_puede_ser") + "") : (" " + I18N.t("app.hgActualizarCosto.no_es_un_precio_publicado") + ""));
    } else {
      costoEl.innerHTML = `${I18N.t("app.hgActualizarCosto.costo_estimado")} <em>desconocido</em> ${I18N.t("app.hgActualizarCosto.higgsfield_no_publica_un_precio")}`;
    }
  } catch (err) {
    costoEl.dataset.coste = "";
    costoEl.innerHTML = `${I18N.t("app.hgActualizarCosto.costo_estimado")} <em>desconocido</em>`;
  }
}

function renderFormularioHiggsfield(porFamilia, slug) {
  hgReferencias = new Map();
  const modelo = buscarModeloHiggsfield(porFamilia, slug);
  const cont = document.getElementById("hg-form");
  const avisosCont = document.getElementById("hg-avisos");
  if (!modelo) { cont.innerHTML = ""; avisosCont.innerHTML = ""; return; }

  const avisos = modelo.avisos || [];
  avisosCont.innerHTML = avisos.map((a) => `<p class="aviso-mismatch"><span class="etq-aviso">${I18N.t("app.renderFormularioHiggsfield.aviso")}</span> ${escapeHtml(a)}</p>`).join("");

  const entradas = Object.entries(modelo.parametros);
  const hayRequerido = entradas.some(([, info]) => info.requerido);

  const campoHtml = ([campo, info]) => {
    const idCampo = `hg-campo-${campo}`;
    const etiqueta = campo.replace(/_/g, " ");
    const marcaSinConfirmar = info.confirmado === false
      ? `<span class="badge-sin-confirmar" title="${I18N.t("app.campoHtml.no_se_confirmo_esto_con")}">${I18N.t("app.campoHtml.sin_confirmar")}</span>`
      : "";
    const marcaReq = info.requerido ? " *" : "";
    let interno;
    if (info.tipo === "string_url" || info.tipo === "array_url") {
      interno = hgSelectorReferenciaHtml(campo);
    } else if (info.tipo === "boolean") {
      interno = `<input type="checkbox" id="${idCampo}" ${info.default ? "checked" : ""}>`;
    } else if (info.tipo === "enum") {
      interno = `<select id="${idCampo}">${info.valores.map((v) =>
        `<option value="${escapeHtml(v)}" ${v === info.default ? "selected" : ""}>${escapeHtml(v)}</option>`
      ).join("")}</select>`;
    } else if (info.tipo === "integer") {
      const min = info.min != null ? ` min="${info.min}"` : "";
      const max = info.max != null ? ` max="${info.max}"` : "";
      interno = `<input type="number" step="any" id="${idCampo}" value="${info.default ?? ""}"${min}${max}>`;
    } else {
      const esLargo = campo === "prompt" || campo === "negative_prompt";
      interno = esLargo
        ? `<textarea id="${idCampo}" placeholder="${I18N.t("app.campoHtml.en_ingles")}">${escapeHtml(info.default || "")}</textarea>`
        : `<input type="text" id="${idCampo}" value="${escapeHtml(info.default || "")}">`;
    }
    return `
      <div class="hg-campo" data-campo="${escapeHtml(campo)}" data-tipo="${info.tipo}">
        <label>${escapeHtml(etiqueta)}${marcaReq} ${marcaSinConfirmar}</label>
        ${interno}
      </div>`;
  };

  cont.innerHTML = `
    <form id="hg-generar-form" class="panel-crear">
      ${entradas.map(campoHtml).join("")}
      <p class="costo-estimado" id="hg-costo">${I18N.t("app.renderFormularioHiggsfield.costo_estimado")} <em>calculando...</em></p>
      <label for="hg-proyecto">${I18N.t("app.renderFormularioHiggsfield.proyecto")}</label>
      <select id="hg-proyecto"><option value="">${I18N.t("app.renderFormularioHiggsfield.sin_proyecto")}</option></select>
      ${Lipsync.casillaHtml("higgsfield")}
      <button type="submit" class="mini-btn btn-gasto" id="hg-btn-generar">${I18N.t("app.renderFormularioHiggsfield.generar")}</button>
      <p class="estado-linea" id="hg-estado"></p>
    </form>`;
  // HF-PROJ: proyectos para asignar el resultado (opcional; «Sin proyecto» es una opción explícita y el resultado sale en la Galería).
  fetchJson("/api/proyectos").then((ps) => {
    const sel = document.getElementById("hg-proyecto");
    if (sel) (ps || []).forEach((p) => sel.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(p.proyecto)}">${escapeHtml(p.proyecto)}</option>`));
  }).catch(() => {});

  entradas.forEach(([campo, info]) => {
    if (info.tipo === "string_url" || info.tipo === "array_url") {
      hgConectarSelectorReferencia(cont, campo, info.tipo === "array_url");
    }
  });

  // Costo (Fase 3): se recalcula solo, en vivo, contra /api/higgsfield/
  // costo-estimado -- cualquier cambio en el formulario (duracion,
  // resolucion, o agregar/quitar una referencia) puede afectarlo. Con
  // debounce simple para no spamear el endpoint mientras se escribe.
  let hgCostoTimer = null;
  const recalcularCosto = () => {
    clearTimeout(hgCostoTimer);
    hgCostoTimer = setTimeout(() => hgActualizarCosto(slug, entradas), 300);
  };
  document.getElementById("hg-generar-form").addEventListener("input", recalcularCosto);
  document.getElementById("hg-generar-form").addEventListener("change", recalcularCosto);
  recalcularCosto();

  document.getElementById("hg-generar-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const estadoEl = document.getElementById("hg-estado");
    const parametros = {};
    let algoCargado = false;

    for (const [campo, info] of entradas) {
      if (info.tipo === "string_url") {
        const urls = (hgReferencias.get(campo) || []).map((r) => r.public_url);
        if (urls.length) { parametros[campo] = urls[0]; algoCargado = true; }
        else if (info.requerido) { estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.falta_cargar_una_referencia_en", { campo: campo }); return; }
      } else if (info.tipo === "array_url") {
        const urls = (hgReferencias.get(campo) || []).map((r) => r.public_url);
        if (urls.length) { parametros[campo] = urls; algoCargado = true; }
        else if (info.requerido) { estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.falta_cargar_al_menos_una", { campo: campo }); return; }
      } else if (info.tipo === "boolean") {
        parametros[campo] = document.getElementById(`hg-campo-${campo}`).checked;
      } else if (info.tipo === "integer") {
        const raw = document.getElementById(`hg-campo-${campo}`).value;
        if (raw !== "") { parametros[campo] = Number(raw); algoCargado = true; }
        else if (info.requerido) { estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.falta_el_campo", { campo: campo }); return; }
      } else {
        const raw = document.getElementById(`hg-campo-${campo}`).value.trim();
        if (raw) { parametros[campo] = raw; algoCargado = true; }
        else if (info.requerido) { estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.falta_el_campo", { campo: campo }); return; }
      }
    }
    if (!hayRequerido && !algoCargado) {
      estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.carga_al_menos_un_campo");
      return;
    }

    const costeHg = costeDeElemento(document.getElementById("hg-costo"));
    if (!await confirmarGasto(I18N.t("app.renderFormularioHiggsfield.generar_con_higgsfield", { slug: slug, costeHg: textoCosteGasto(costeHg) }), costeHg)) return;

    const botonGenerar = document.getElementById("hg-btn-generar");
    botonGenerar.disabled = true;
    estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.enviando");
    let data;
    try {
      const r = await fetch("/api/higgsfield/generar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, parametros, proyecto: document.getElementById("hg-proyecto")?.value || null }),
      });
      data = await r.json();
      if (!r.ok) throw new Error(data.detail || I18N.t("app.renderFormularioHiggsfield.http", { status: r.status }));
    } catch (err) {
      estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.error", { message: err.message });
      botonGenerar.disabled = false;
      return;
    }
    estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.procesando_puede_tardar_varios_minutos");
    try {
      const job = await esperarJob(data.job_id, I18N.t("app.renderFormularioHiggsfield.higgsfield", { titulo: modelo.titulo }));
      estadoEl.textContent = "";
      document.getElementById("hg-resultado-nuevo").innerHTML = higgsfieldResultadoNuevoHtml(job.resultado);
      cargarGaleriaHiggsfield();
      if (job.resultado.tipo_resultado !== "video") {
        Lipsync.tras("higgsfield", [{ url: job.resultado.resultado_url }], { destino: "externas/higgsfield" });
      }
    } catch (err) {
      estadoEl.textContent = I18N.t("app.renderFormularioHiggsfield.error", { message: err.message });
    } finally {
      botonGenerar.disabled = false;
    }
  });
}

function higgsfieldResultadoNuevoHtml(r) {
  const esVideo = r.tipo_resultado === "video";
  const media = esVideo
    ? `<video class="plano-video lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="video" src="${r.resultado_url}" controls autoplay></video>`
    : `<img class="card-thumb lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="imagen" src="${r.resultado_url}">`;
  return `
    <h3>${I18N.t("app.higgsfieldResultadoNuevoHtml.resultado")}</h3>
    <div class="card resultado-plano">
      ${media}
      <div class="card-body"><p class="card-desc">${escapeHtml(r.titulo_modelo || r.slug)}</p></div>
    </div>`;
}

// «Pasar a 1080p»: solo los borradores de Seedance 2.5 (vídeo con request_id) que no son ya una finalización ni se pasaron antes.
function higgsfieldPuedePasarA1080p(r) {
  return r.tipo_resultado === "video" && !!r.request_id && !r.finalizado_en && String(r.slug || "").startsWith("bytedance/seedance-2.5/")
    && !String(r.slug).endsWith("/finalize-draft");
}

async function higgsfieldPasarA1080p(btn) {
  btn.disabled = true;
  try {
    const est = await fetchJson(`/api/higgsfield/pasar-a-1080p/estimar?ruta=${encodeURIComponent(btn.dataset.ruta)}`);
    if (!est.posible) throw new Error(est.motivo || "");
    const coste = est.costo_estimado;
    const msg = I18N.t(coste == null ? "app.higgsfieldTarjetaHtml.pasar_1080p_confirmar" : "app.higgsfieldTarjetaHtml.pasar_1080p_confirmar_coste", { coste: coste == null ? "" : fmtUsd(coste) });
    if (!await confirmarGasto(msg, coste)) { btn.disabled = false; return; }
    const r = await fetch("/api/higgsfield/pasar-a-1080p", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ruta: btn.dataset.ruta, confirmar_coste_desconocido: coste == null }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarGaleriaHiggsfield.http", { status: r.status }));
    avisoBreve(I18N.t("app.higgsfieldTarjetaHtml.pasar_1080p_en_curso"));
    await esperarJob(data.job_id, I18N.t("app.higgsfieldTarjetaHtml.pasar_1080p_etiqueta"));
    avisoBreve(I18N.t("app.higgsfieldTarjetaHtml.pasar_1080p_listo"));
    cargarGaleriaHiggsfield();
  } catch (err) {
    avisar(I18N.t("app.higgsfieldTarjetaHtml.pasar_1080p_error", { message: err.message }));
    btn.disabled = false;
  }
}

function higgsfieldTarjetaHtml(r) {
  const esVideo = r.tipo_resultado === "video";
  const media = esVideo
    ? `<video class="plano-video lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="video" src="${r.resultado_url}" controls></video>`
    : `<img class="card-thumb lightbox-trigger" data-lightbox-url="${r.resultado_url}" data-lightbox-tipo="imagen" src="${r.resultado_url}">`;
  // HF-COST: la estimación de ANTES de generar se conserva y se rotula como lo que es (nunca como un cargo).
  const previoHf = r.coste_estimado_previo != null ? `<div class="estado-caja-texto">${I18N.t("app.higgsfieldTarjetaHtml.estimado_previo", { coste: fmtUsd(r.coste_estimado_previo) })}</div>` : "";
  const costoHtml = r.coste_real != null
    ? `<p class="card-desc">${I18N.t("app.higgsfieldTarjetaHtml.costo")} <span class="cifra-real">${fmtUsd(r.coste_real)}</span></p>`
    : `<div class="estado-caja estado-caja-desconocido"><span class="interrogante">?</span><div><div class="estado-caja-titulo">${I18N.t("app.higgsfieldTarjetaHtml.coste_desconocido")}</div><div class="estado-caja-texto">${I18N.t("app.higgsfieldTarjetaHtml.este_proveedor_no_publica_precio")}</div>${previoHf}</div></div>`;
  const usados = r.parametros_usados || {};
  const segundos = r.duracion_real ?? usados.duration;
  const detalle = [
    segundos != null ? `${segundos}s` : null,
    r.resolucion || null,
    usados.generate_audio === true ? I18N.t("app.detalle.con_audio") : usados.generate_audio === false ? I18N.t("app.detalle.sin_audio") : null,
  ].filter(Boolean).join(" · ");
  return `
    <div class="card resultado-plano" data-modelo-filtro="${escapeHtml(r.modelo || MODELO_DESCONOCIDO)}">
      ${media}
      <div class="card-body">
        <p class="card-desc">${escapeHtml(r.titulo_modelo || r.slug)}</p>
        <span class="badge-modelo" title="${I18N.t("app.higgsfieldTarjetaHtml.proveedor_higgsfield")}">${I18N.t("app.higgsfieldTarjetaHtml.higgsfield", { slug: escapeHtml(r.slug) })}</span>
        ${costoHtml}
        ${detalle ? `<p class="card-desc">${escapeHtml(detalle)}</p>` : ""}
        <p class="card-desc">${r.fecha ? new Date(r.fecha).toLocaleString(I18N.locale) : ""}</p>
        ${costeRealFormHtml(r.coste_real_fuente === "manual" ? r.coste_real : null, `data-ruta="${escapeHtml(r.ruta)}"`, "btn-coste-real-hg")}
        <div class="card-actions">
          ${higgsfieldPuedePasarA1080p(r) ? `<button type="button" class="mini-btn btn-gasto btn-pasar-1080p" data-ruta="${escapeHtml(r.ruta)}" title="${I18N.t("app.higgsfieldTarjetaHtml.pasar_1080p_ayuda")}">${I18N.t("app.higgsfieldTarjetaHtml.pasar_1080p")}</button>` : ""}
          ${r.finalizado_en ? `<span class="badge-modelo">${I18N.t("app.higgsfieldTarjetaHtml.pasar_1080p_ya")}</span>` : ""}
          <button type="button" class="mini-btn btn-peligro btn-borrar-higgsfield" data-ruta="${escapeHtml(r.ruta)}">${I18N.t("app.higgsfieldTarjetaHtml.eliminar")}</button>
        </div>
      </div>
    </div>`;
}

async function cargarGaleriaHiggsfield() {
  const cont = document.getElementById("hg-galeria");
  const filtroCont = document.getElementById("hg-filtro");
  let resultados = [];
  try {
    resultados = await fetchJson("/api/higgsfield/galeria");
  } catch (err) {
    cont.innerHTML = `<p class="vacio">${I18N.t("app.cargarGaleriaHiggsfield.no_se_pudo_cargar_la")}</p>`;
    return;
  }
  filtroCont.innerHTML = filtroModeloHtml("hg-filtro-modelo", resultados);
  cont.innerHTML = resultados.length
    ? `<div class="grid">${resultados.map(higgsfieldTarjetaHtml).join("")}</div>`
    : `<p class="vacio">${I18N.t("app.cargarGaleriaHiggsfield.todavia_no_generaste_nada_con")}</p>`;
  conectarFiltroModelo("hg-filtro-modelo", cont, ".resultado-plano");
  cont.querySelectorAll(".btn-coste-real-hg").forEach((btn) => {
    const input = btn.closest(".coste-real-form").querySelector(".coste-real-input");
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") btn.click(); });
    btn.addEventListener("click", async () => {
      const coste = leerCosteReal(input);
      if (coste == null) return;
      btn.disabled = true;
      try {
        const r = await fetch("/api/higgsfield/coste-real", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ruta: btn.dataset.ruta, coste_usd: coste }),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || I18N.t("app.cargarGaleriaHiggsfield.http", { status: r.status }));
        avisoBreve(I18N.t("app.cargarGaleriaHiggsfield.coste_real_registrado", { coste_real: fmtUsd(data.muestra.coste_real) }));
        cargarGaleriaHiggsfield();
      } catch (err) {
        avisar(I18N.t("app.cargarGaleriaHiggsfield.error_al_registrar_el_coste", { message: err.message }));
        btn.disabled = false;
      }
    });
  });
  cont.querySelectorAll(".btn-pasar-1080p").forEach((btn) => btn.addEventListener("click", () => higgsfieldPasarA1080p(btn)));
  cont.querySelectorAll(".btn-borrar-higgsfield").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!await confirmarAccion(I18N.t("app.cargarGaleriaHiggsfield.eliminar_este_resultado_de_higgsfield"))) return;
      try {
        const r = await fetch(`/api/higgsfield/galeria?ruta=${encodeURIComponent(btn.dataset.ruta)}`, { method: "DELETE" });
        if (!r.ok) throw new Error(I18N.t("app.cargarGaleriaHiggsfield.http", { status: r.status }));
        cargarGaleriaHiggsfield();
      } catch (err) { /* la tarjeta queda, el usuario puede reintentar */ }
    });
  });
}

// Estado ERROR de los mensajes de una accion (.estado-linea): el codigo ya
// escribe "Error: ..." en ellos -- se marcan con la clase del sistema (rojo
// apagado) sin tocar cada sitio que los escribe. Solo aspecto.
(function marcarEstadosDeError() {
  let pendiente = false;
  const aplicar = () => {
    pendiente = false;
    // Las líneas con data-estado-propio gestionan su clase de error ellas mismas (p. ej. el Editor con IA, 1.28.22).
    main.querySelectorAll(".estado-linea:not([data-estado-propio])").forEach((el) => {
      el.classList.toggle("estado-error", /^\s*error\b/i.test(el.textContent));
    });
  };
  new MutationObserver(() => {
    if (!pendiente) { pendiente = true; requestAnimationFrame(aplicar); }
  }).observe(main, { childList: true, subtree: true, characterData: true });
})();

initLightbox();
Compartir.iniciar();
Reportar.iniciar();
// La ruta se abre cuando ya han cargado TODOS los scripts (editar_imagen.js,
// fuente_imagen.js, continua.js... van despues de este): recargar en
// Secuencia o Editar video necesita sus funciones.
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciarRuta);
else iniciarRuta();
reanudarJobsActivos();

// Antes de escribir nada: ¿puede funcionar el motor de IA (Asistente, Guion a JSON, Revisar con IA)? Avisa si fal no tiene saldo y no hay respaldo de Anthropic.
async function cargarAvisoMotorIA() {
  try {
    const e = await fetchJson("/api/motor-ia/estado");
    let caja = document.getElementById("aviso-motor-ia");
    const texto = e.respaldo_usado || e.aviso;
    if (!texto) { caja?.remove(); return; }
    if (!caja) {
      caja = document.createElement("div");
      caja.id = "aviso-motor-ia";
      caja.className = "aviso-box aviso-global";
      (document.querySelector(".main-col") || document.body).prepend(caja);
    }
    caja.classList.toggle("errores", !!e.bloqueante);
    caja.textContent = texto;
  } catch (err) { /* sin estado: no se avisa */ }
}
cargarAvisoMotorIA();
refrescarSaldoFal();
setInterval(() => { if (!(window.Pestana && !window.Pestana.activa())) { cargarAvisoMotorIA(); refrescarSaldoFal(); } }, 300000);
window.addEventListener("hashchange", () => { cargarAvisoMotorIA(); refrescarSaldoFal(); });
actualizarGastoSesion();
// 1.31.2: la caja SESIÓN se actualiza sola cada 15 s mientras la ventana está visible (el gasto de la IA de texto no termina en un trabajo)
setInterval(() => { if (!document.hidden && !(window.Pestana && !window.Pestana.activa())) actualizarGastoSesion(); }, 15000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) actualizarGastoSesion(); });
mostrarAvisosModelos();

// Modelos retirados por el proveedor (8-nov-2026, Veo 3.1 Fast): la configuración guardada ya se cambió al sustituto;
// aquí se avisa una sola vez y se marca como visto.
async function mostrarAvisosModelos() {
  let avisos = [];
  try { avisos = (await fetchJson("/api/avisos-modelos")).avisos || []; } catch (e) { return; }
  for (const a of avisos) {
    const v = a.vars || {};
    const fecha = v.fecha ? new Date(`${v.fecha}T12:00:00`).toLocaleDateString(I18N.locale, { day: "numeric", month: "long", year: "numeric" }) : "";
    const texto = v.nombre ? I18N.t("app.avisosModelos.retirado", { nombre: v.nombre, sustituto: v.sustituto, fecha, secuencia: v.secuencia }) : a.texto;
    await avisar(texto, { tipo: "aviso", titulo: I18N.t("app.avisosModelos.titulo") });
  }
  if (avisos.length) {
    fetch("/api/avisos-modelos/visto", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claves: avisos.map((a) => a.clave) }) }).catch(() => {});
  }
}

// ──────────────────────────────────────────────
// Error del filtro de contenido de fal ("content_policy_violation"), en
// TODAS las secciones: cualquier texto de la pagina que lo contenga (linea de
// estado, aviso, error guardado en un segmento o en un plano...) se muestra
// traducido, con el error original plegado debajo. El backend ya lo guarda
// traducido en los jobs (proveedores.texto_error: mensaje + "\n\nError
// original: ..."); los errores que llegan sin traducir (endpoints sincronos,
// modulos que guardan str(e)) se traducen aqui.
// ──────────────────────────────────────────────
const MENSAJE_FILTRO_CONTENIDO = I18N.t("app.global.el_modelo_rechazo_la_peticion");
// Marca fija (la escribe el backend, proveedores.texto_error): no se traduce.
const MARCA_ERROR_ORIGINAL = /* i18n-no */ "\n\nError original: ";
// Tambien los rechazos de moderacion de OpenAI (GPT Image), mismas marcas que
// proveedores.MARCAS_FILTRO_OPENAI.
const RE_FILTRO_CONTENIDO = /content_policy_violation|moderation_blocked|rejected by the safety system|rejected as a result of our safety system|safety_violations/i;

// Errores LOCALES (1.0.12, proveedores.MENSAJE_ERROR_LOCAL): mensaje claro y
// el texto tecnico de Windows plegado, igual que el del filtro.
const PREFIJO_ERROR_LOCAL = I18N.t("app.global.error_al_guardar_la_imagen");

function partirErrorFiltro(texto) {
  // Cualquier mensaje traducido con el original detras de la marca (error
  // local 1.0.12, saldo o key rechazada 1.0.14...): se pliega el original.
  const iLocal = texto.indexOf(MARCA_ERROR_ORIGINAL);
  if (iLocal > 0) {
    return { visible: texto.slice(0, iLocal), original: texto.slice(iLocal + MARCA_ERROR_ORIGINAL.length) };
  }
  if (!RE_FILTRO_CONTENIDO.test(texto)) return null;
  // Linea suelta "Error original: ..." (si alguien parte el mensaje en lineas):
  // el texto traducido ya esta en la linea anterior, aqui solo se pliega.
  const suelta = texto.match(/^\s*Error original:\s*([\s\S]*)$/);
  if (suelta) return { visible: "", original: suelta[1] };
  const i = texto.indexOf(MARCA_ERROR_ORIGINAL);
  if (texto.includes(MENSAJE_FILTRO_CONTENIDO) && i >= 0) {
    return { visible: texto.slice(0, i), original: texto.slice(i + MARCA_ERROR_ORIGINAL.length) };
  }
  // Sin traducir: se conserva el prefijo "Error ...: " de quien lo muestra.
  const prefijo = (texto.match(/^\s*(error[^:\n]{0,80}:\s*)/i) || [, ""])[1];
  return { visible: `${prefijo}${MENSAJE_FILTRO_CONTENIDO}`, original: texto.slice(prefijo.length).trim() };
}

function plegarErrorFiltro(nodo) {
  const padre = nodo.parentElement;
  if (!padre || padre.closest("textarea, input, script, style, option, .error-original")) return;
  const partes = partirErrorFiltro(nodo.nodeValue || "");
  if (!partes) return;
  const detalles = document.createElement("details");
  detalles.className = "error-original";
  const resumen = document.createElement("summary");
  resumen.textContent = I18N.t("app.plegarErrorFiltro.ver_error_original");
  const pre = document.createElement("pre");
  pre.textContent = partes.original;
  detalles.append(resumen, pre);
  nodo.replaceWith(document.createTextNode(partes.visible), detalles);
}

function plegarErroresFiltroEn(raiz) {
  if (raiz.nodeType === Node.TEXT_NODE) return plegarErrorFiltro(raiz);
  if (raiz.nodeType !== Node.ELEMENT_NODE) return;
  const recorrido = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (RE_FILTRO_CONTENIDO.test(n.nodeValue || "") || (n.nodeValue || "").includes(MARCA_ERROR_ORIGINAL)
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodos = [];
  while (recorrido.nextNode()) nodos.push(recorrido.currentNode);
  nodos.forEach(plegarErrorFiltro);
}

new MutationObserver((cambios) => {
  for (const c of cambios) {
    if (c.type === "characterData") plegarErroresFiltroEn(c.target);
    else c.addedNodes.forEach(plegarErroresFiltroEn);
  }
}).observe(document.body, { childList: true, subtree: true, characterData: true });
plegarErroresFiltroEn(document.body);
