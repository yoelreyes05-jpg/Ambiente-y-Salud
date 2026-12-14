// ═════════════════════════════════════════════════════════════════════════
// app.js — Portal del hotel (ASA SRL)
//
// Lo usa el personal de calidad del hotel. Entra con la cuenta que ASA le
// crea desde el panel (Accesos del hotel) y ve, en tiempo real y solo de
// lectura, lo que el técnico registró en SUS plantas.
//
// El aislamiento por planta no lo hace esta pantalla: el backend filtra cada
// consulta contra asa_usuario_sitios. Aquí solo se pide y se muestra.
//
// La única escritura permitida a estas cuentas es reportar una plaga, que
// crea una orden de trabajo. Todo lo demás el servidor lo rechaza.
// ═════════════════════════════════════════════════════════════════════════

let TOKEN = localStorage.getItem("asa_portal_token") || null;
let USUARIO = leerJSON("asa_portal_usuario");
let PLANTA = leerJSON("asa_portal_planta");
let PLANTAS = [];
let PESTANA = "hoy";
// Para saber qué versión del portal tiene abierta el teléfono (si no coincide
// con la última, Vercel no la ha publicado o el navegador guarda una copia).
const VERSION_PORTAL = "2026-11-11";
let AVISO_ORDEN = null;   // mensaje a mostrar tras crear una orden

const app = () => document.getElementById("app");
const $ = (s, raiz = document) => raiz.querySelector(s);
const $$ = (s, raiz = document) => [...raiz.querySelectorAll(s)];

function leerJSON(clave) {
  try { return JSON.parse(localStorage.getItem(clave) || "null"); } catch { return null; }
}
function guardarJSON(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* modo privado */ }
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}
function fecha(d) {
  if (!d) return "—";
  // "2026-10-22" solo es fecha: leída como UTC salía un día antes en RD.
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(d))) d = `${d}T12:00:00`;
  return new Date(d).toLocaleDateString("es-DO", { day: "numeric", month: "short", year: "numeric" });
}
function fechaHora(d) {
  if (!d) return "—";
  return new Date(d).toLocaleString("es-DO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
const hoyLocal = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });

// ── API ──────────────────────────────────────────────────────────────────
async function api(ruta, opciones = {}) {
  const headers = { "Content-Type": "application/json", ...(opciones.headers || {}) };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;

  let res;
  try {
    res = await fetch(`${CONFIG.API_BASE}${ruta}`, { cache: "no-store", ...opciones, headers });
  } catch {
    throw new Error(
      `No se pudo conectar con el servidor. Revisa tu conexión; si el problema sigue, ` +
      `avísale a ${CONFIG.EMPRESA}.`
    );
  }

  let datos = null;
  try { datos = await res.json(); } catch { /* respuesta vacía */ }

  if (res.status === 401) {
    salir("Tu sesión expiró. Vuelve a entrar.");
    throw new Error("No autenticado");
  }
  if (res.status === 403) {
    throw new Error(datos?.mensaje || "Tu usuario no tiene permiso para esta acción.");
  }
  if (!res.ok) throw new Error(datos?.mensaje || `Error ${res.status}`);
  return datos;
}
const GET = (r) => api(r);
const POST = (r, cuerpo) => api(r, { method: "POST", body: JSON.stringify(cuerpo) });

// ── Sesión ───────────────────────────────────────────────────────────────
function salir(mensaje) {
  TOKEN = null; USUARIO = null; PLANTA = null;
  localStorage.removeItem("asa_portal_token");
  localStorage.removeItem("asa_portal_usuario");
  localStorage.removeItem("asa_portal_planta");
  pantallaLogin(mensaje);
}

function pantallaLogin(mensaje) {
  app().innerHTML = `
    <div class="login-wrap">
      <form class="login-card" id="form-login">
        <img src="assets/logo-asa.png" alt="${esc(CONFIG.EMPRESA)}" />
        <p class="sub">Portal del hotel</p>
        <label for="correo">Correo</label>
        <input id="correo" type="text" inputmode="email" autocapitalize="off" spellcheck="false" autocomplete="username" required />
        <label for="clave">Contraseña</label>
        <input id="clave" type="password" autocomplete="current-password" required />
        <button class="btn-entrar" id="btn-entrar" type="submit">Entrar</button>
        ${mensaje ? `<div class="error">${esc(mensaje)}</div>` : ""}
        <div id="acceso-correo"></div>
      </form>
    </div>`;

  const mostrarError = (texto) => {
    const caja = $(".error") || document.createElement("div");
    caja.className = "error";
    caja.textContent = texto;
    $("#form-login").appendChild(caja);
  };
  // Paso 2 (la persona confirma con su correo) o vuelta de Google / Microsoft
  const montarCorreo = (extra = {}) =>
    window.AccesoCorreo?.montar({
      contenedor: $("#acceso-correo"),
      api: CONFIG.API_BASE,
      ...extra,
      alEntrar: async (r) => {
        try { await entrarConSesion(r); } catch (e) { mostrarError(e.message); }
      },
    });
  montarCorreo();

  $("#form-login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = $("#btn-entrar");
    btn.disabled = true; btn.textContent = "Entrando…";
    try {
      const r = await POST("/usuarios/login", {
        email: $("#correo").value.trim().toLowerCase(),
        password: $("#clave").value,
      });
      if (r.requiere_persona) {
        // La clave del hotel estaba bien; ahora la persona dice quién es
        $("#correo").disabled = true;
        $("#clave").disabled = true;
        btn.hidden = true;
        $(".error")?.remove();
        await montarCorreo({ ticket: r.ticket, cuenta: r.cuenta });
        return;
      }
      await entrarConSesion(r);
    } catch (e) {
      mostrarError(e.message);
    } finally {
      btn.disabled = false; btn.textContent = "Entrar";
    }
  });
}

async function entrarConSesion(r) {
  // Este portal es solo para cuentas de hotel. Al personal de ASA se le
  // dice dónde entrar en vez de dejarlo con una pantalla vacía.
  if (r.usuario.rol !== "cliente_calidad") {
    throw new Error("Esta cuenta es del personal de ASA. Entra por el panel administrativo.");
  }
  TOKEN = r.token; USUARIO = r.usuario;
  localStorage.setItem("asa_portal_token", TOKEN);
  guardarJSON("asa_portal_usuario", USUARIO);
  await arrancar();
}

// ── Marco ────────────────────────────────────────────────────────────────
let PERFIL_PORTAL = null;   // { perfil: "calidad" | "ama_llaves", pestanas: [...] }

function pintarMarco() {
  const todas = [
    ["hoy", "Hoy"],
    ["historial", "Historial"],
    ["pendientes", "Por hacer"],
    ["mapa", "Mapa"],
    ["hallazgos", "Hallazgos"],
    ["ordenes", "Solicitudes"],
    ["cronograma", "Cronograma"],
    ["incidencias", "Chinche"],
    ["documentos", "Documentos"],
    ["firmas", "✍️ Firmas"],
  ];
  // Ama de llaves: solo las pestañas que ASA le marcó
  const pestanas = PERFIL_PORTAL?.pestanas ? todas.filter(([k]) => PERFIL_PORTAL.pestanas.includes(k)) : todas;
  if (!pestanas.some(([k]) => k === PESTANA)) PESTANA = pestanas[0]?.[0] || "hoy";

  app().innerHTML = `
    <header class="barra">
      <img src="assets/logo-asa.png" alt="${esc(CONFIG.EMPRESA)}" />
      <select class="sel-planta" id="sel-planta">
        ${PLANTAS.map(
          (p) => `<option value="${p.id}"${p.id === PLANTA?.id ? " selected" : ""}>${esc(p.nombre)}</option>`
        ).join("")}
      </select>
      <div class="quien">
        <span>${esc(USUARIO?.nombre || "")}</span>
        <button class="btn-ayuda" id="btn-ayuda" title="Cómo usar el portal">❓ Ayuda</button>
        <button class="btn-salir" id="btn-salir">Salir</button>
      </div>
    </header>
    <nav class="pestanas">
      ${pestanas
        .map(([k, t]) => `<button class="pestana${k === PESTANA ? " activa" : ""}" data-p="${k}">${t}</button>`)
        .join("")}
    </nav>
    <main class="contenido" id="cuerpo"><div class="cargando">Cargando…</div></main>
    `;

  $("#btn-salir").addEventListener("click", () => salir());
  // Ayuda en la parte de la pestaña abierta
  $("#btn-ayuda").addEventListener("click", () => {
    const sec = { hoy: "hoy", pendientes: "por-hacer", ordenes: "enviar-habitaciones", historial: "historial", cronograma: "cronograma-hotel" }[PESTANA] || "hotel";
    window.open(`ayuda.html#${sec}`, "_blank", "noopener");
  });
  $("#sel-planta").addEventListener("change", (e) => {
    PLANTA = PLANTAS.find((p) => p.id === e.target.value);
    guardarJSON("asa_portal_planta", PLANTA);
    pintarPestana();
  });
  $$(".pestana").forEach((b) =>
    b.addEventListener("click", () => {
      PESTANA = b.dataset.p;
      $$(".pestana").forEach((x) => x.classList.toggle("activa", x === b));
      pintarPestana();
    })
  );
}

async function pintarPestana() {
  const cuerpo = $("#cuerpo");
  cuerpo.innerHTML = `<div class="cargando">Cargando…</div>`;
  const vistas = { hoy: vistaHoy, historial: vistaHistorial, pendientes: vistaPendientes, mapa: vistaMapa, hallazgos: vistaHallazgos, ordenes: vistaOrdenes, documentos: vistaDocumentos, cronograma: vistaCronograma, incidencias: vistaIncidencias, firmas: vistaFirmas };
  try {
    await vistas[PESTANA](cuerpo);
  } catch (e) {
    cuerpo.innerHTML = `<div class="error">${esc(e.message)}</div>`;
  }
}

// ── Textos compartidos ───────────────────────────────────────────────────
const MOTIVOS_TEXTO = {
  permiso_denegado: "El hotel no autorizó el acceso",
  huesped_en_habitacion: "Huésped dentro de la habitación",
  area_ocupada: "Área ocupada al momento de la visita",
  sin_llave: "No había quien abriera",
  en_mantenimiento: "Área en obra o mantenimiento",
  punto_inaccesible: "Punto bloqueado o inaccesible",
  evento_en_curso: "Evento en curso en el área",
  otro: "Otro motivo",
};
const ESTADO_TEXTO = {
  ok: "Conforme", actividad: "Con actividad", "dañado": "Dañado",
  faltante: "Faltante", no_accesible: "No realizado", reemplazado: "Reemplazado",
};
const NIVEL_TEXTO = {
  ninguna: "Sin actividad", bajo: "Actividad baja",
  medio: "Actividad media", alto: "Actividad alta",
};
// De quién es el pendiente. No es un detalle: es lo que se discute en auditoría.
const MOTIVOS_DEL_HOTEL = ["permiso_denegado", "sin_llave", "huesped_en_habitacion", "area_ocupada", "evento_en_curso"];

const horaCorta = (d) =>
  new Date(d).toLocaleTimeString("es-DO", { hour: "2-digit", minute: "2-digit" });

// ── Hoy ──────────────────────────────────────────────────────────────────
//
// Solo lo que SE HIZO hoy. Lo que falta vive en "Por hacer": mezclarlos hacía
// que la pantalla de entrada pareciera llena de problemas a las 7 de la mañana,
// cuando todavía no había pasado nada.
async function vistaHoy(cuerpo) {
  const d = await GET(`/inspecciones/dia?sitio_id=${PLANTA.id}`);
  const r = d.resumen;

  if (!r.hechos) {
    cuerpo.innerHTML = `
      <div class="vacio">
        <span class="emoji">🕗</span>
        Todavía no se ha registrado ningún servicio hoy.
        <div style="margin-top:10px;font-size:13px">
          Esta pantalla se llena sola a medida que el técnico va escaneando los
          puntos. ${r.pendientes || r.no_realizados
            ? `Mientras tanto, en <strong>Por hacer</strong> está lo que queda pendiente.`
            : ""}
        </div>
      </div>`;
    return;
  }

  cuerpo.innerHTML = `
    <div class="kpis">
      <div class="kpi ok"><div class="n">${r.hechos}</div><div class="t">Servicios realizados hoy</div></div>
      <div class="kpi ${r.con_actividad ? "mal" : "ok"}">
        <div class="n">${r.con_actividad}</div><div class="t">Con actividad detectada</div>
      </div>
      <div class="kpi"><div class="n">${r.plagas_contadas}</div><div class="t">Individuos contados</div></div>
      <div class="kpi ${r.no_realizados ? "mal" : ""}">
        <div class="n">${r.no_realizados}</div><div class="t">No se pudieron hacer</div>
      </div>
    </div>

    ${r.tecnicos.length ? `<p style="color:var(--suave);font-size:13px;margin:0 0 14px">
      Trabajaron: <strong>${esc(r.tecnicos.join(", "))}</strong>.
    </p>` : ""}

    ${d.por_tipo.filter((t) => t.hechos).map((t) => `
      <div class="tarjeta">
        <h2>${esc(t.tipo_nombre || "Otros servicios")} · ${t.hechos}</h2>
        ${d.realizados.filter((x) => x.tipo_codigo === t.tipo_codigo).map(filaServicio).join("")}
      </div>`).join("")}

    <p style="color:var(--suave);font-size:12.5px;text-align:center">
      Toca cualquier servicio para ver todo lo que se hizo, con sus fotos.
    </p>`;

  engancharServicios(cuerpo);
}

// Una línea de servicio, la misma en Hoy y en Historial.
function filaServicio(s) {
  const titulo = s.numero_habitacion ? `Habitación ${s.numero_habitacion}` : (s.punto_nombre || s.codigo_visible);
  const nivel = s.nivel_actividad && s.nivel_actividad !== "ninguna";
  return `
    <div class="registro clicable" data-insp="${esc(s.inspeccion_id || s.id)}">
      <div class="cab">
        <div>
          <div class="punto">
            ${esc(titulo)}
            <span class="marca ${nivel ? "alerta" : "ok"}">${esc(nivel ? NIVEL_TEXTO[s.nivel_actividad] : "Conforme")}</span>
          </div>
          <div class="meta">
            ${esc([s.codigo_visible, s.area, s.tipo_nombre].filter(Boolean).join(" · "))}
          </div>
          <div class="meta">${esc(s.tecnico || "")}</div>
        </div>
        <div class="fecha">
          ${esc(horaCorta(s.fecha))}
          ${s.fotos_total ? `<div class="marca neutra" style="margin-top:4px">${s.fotos_total} fotos</div>` : ""}
        </div>
      </div>
    </div>`;
}

function engancharServicios(raiz) {
  raiz.querySelectorAll("[data-insp]").forEach((el) =>
    el.addEventListener("click", () => abrirServicio(el.dataset.insp))
  );
}

// ── Por hacer ────────────────────────────────────────────────────────────
//
// Arriba, el semáforo: cada punto del tipo elegido (habitaciones, cebaderos,
// lámparas...) agrupado por área, en VERDE lo que está hecho y en ROJO lo que
// falta por hacer. Abajo, el detalle de lo que el técnico intentó hoy y no pudo
// (con su motivo y con quién habló), porque no es lo mismo que el hotel no
// autorizara el acceso a que ASA no llegara.
let PH_TIPO = null;
let PH_VER = "";
let PH_AREA = "";   // villa / bloque / área elegida

// ── Bloques, villas y pisos ───────────────────────────────────────────────
const AGRUPACION_INFO = {
  bloque: { ic: "🏢", txt: "Bloque" }, villa: { ic: "🏡", txt: "Villa" },
  edificio: { ic: "🏬", txt: "Edificio" }, torre: { ic: "🏙️", txt: "Torre" },
};
function etiquetaArea(nombre, agrupacion) {
  const info = AGRUPACION_INFO[agrupacion];
  if (!info) return esc(nombre || "Sin área");
  const dice = String(nombre || "").toLowerCase().startsWith(info.txt.toLowerCase());
  return `${info.ic} ${esc(nombre || "")}${dice ? "" : ` <small style="color:var(--suave);font-weight:500">(${info.txt.toLowerCase()})</small>`}`;
}
function textoPiso(p) {
  const n = Number(String(p || "").replace(/\D/g, ""));
  if (!n) return p ? `Piso ${p}` : "";
  return `${n}${{ 1: "er", 2: "do", 3: "er", 4: "to", 5: "to", 6: "to", 7: "mo", 8: "vo", 9: "no", 10: "mo" }[n] || "°"} piso`;
}
function porPiso(lista) {
  const m = new Map();
  for (const p of lista) {
    const k = p.piso ? String(p.piso) : "";
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(p);
  }
  return [...m.entries()].sort((a, b) => (a[0] === "" ? 1 : b[0] === "" ? -1 : Number(a[0]) - Number(b[0]) || a[0].localeCompare(b[0])));
}

// "No se pudo hoy: Huésped en la habitación" o "No se pudo el 12/10: …"
function textoNoSePudo(p) {
  const motivo = (p.motivo_texto || MOTIVOS_TEXTO[p.motivo_no_realizado]) || p.motivo_no_realizado || "sin motivo";
  const dia = p.fecha_no_realizado ? new Date(p.fecha_no_realizado).toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" }) : null;
  return dia && dia !== hoyLocal() ? `No se pudo el ${fecha(p.fecha_no_realizado)}: ${motivo}` : `No se pudo hoy: ${motivo}`;
}

// Ventanita al tocar una celda del semáforo de "Por hacer"
function detalleCelda(p) {
  if (!p) return;
  document.querySelector(".celda-pop")?.remove();
  const cuandoLargo = (f) => new Date(f).toLocaleString("es-DO", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "America/Santo_Domingo" });
  const hace = (f) => {
    const dias = Math.floor((Date.now() - new Date(f)) / 86400000);
    return dias <= 0 ? "hoy" : dias === 1 ? "ayer" : `hace ${dias} días`;
  };
  const nombre = p.numero_habitacion ? `Habitación ${p.numero_habitacion}` : p.punto_nombre || p.codigo_visible;
  let cuerpoPop, verId = null;
  if (p.estado === "hecho_hoy") {
    cuerpoPop = `<div class="pop-estado ok">✅ Hecha hoy</div>
      <p><b>${esc(cuandoLargo(p.hora))}</b>${p.tecnico ? `<br>Técnico: ${esc(p.tecnico)}` : ""}</p>`;
    verId = p.inspeccion_id;
  } else if (p.estado === "al_dia" && p.ultima_inspeccion) {
    cuerpoPop = `<div class="pop-estado ok">✅ Al día</div>
      <p>Se hizo <b>${esc(hace(p.ultima_inspeccion))}</b>:<br><b>${esc(cuandoLargo(p.ultima_inspeccion))}</b>${p.ultimo_tecnico ? `<br>Técnico: ${esc(p.ultimo_tecnico)}` : ""}</p>`;
    verId = p.ultima_inspeccion_id;
  } else if (p.estado === "no_realizado") {
    cuerpoPop = `<div class="pop-estado amarillo">⚠ ${esc(textoNoSePudo(p))}</div>
      ${p.tecnico ? `<p>Lo intentó: ${esc(p.tecnico)}${p.fecha_no_realizado ? ` · ${esc(cuandoLargo(p.fecha_no_realizado))}` : ""}</p>` : ""}
      <p>${p.ultima_inspeccion ? `Último servicio hecho: <b>${esc(cuandoLargo(p.ultima_inspeccion))}</b> (${esc(hace(p.ultima_inspeccion))})` : "No tiene servicios hechos en los últimos 3 meses."}</p>`;
    verId = p.inspeccion_id;
  } else {
    cuerpoPop = `<div class="pop-estado mal">Por hacer</div>
      <p>${p.ultima_inspeccion ? `Último servicio: <b>${esc(cuandoLargo(p.ultima_inspeccion))}</b> (${esc(hace(p.ultima_inspeccion))})${p.ultimo_tecnico ? `<br>Técnico: ${esc(p.ultimo_tecnico)}` : ""}` : "No tiene servicios hechos en los últimos 3 meses."}</p>`;
    verId = p.ultima_inspeccion_id;
  }
  const pop = document.createElement("div");
  pop.className = "celda-pop";
  pop.innerHTML = `<div class="pop-caja" role="dialog" aria-label="${esc(nombre)}">
      <div class="pop-cab"><b>${esc(nombre)}</b><button type="button" class="pop-x" aria-label="Cerrar">✕</button></div>
      <div class="pop-sub">${esc([p.area_nombre, textoPiso(p.piso)].filter(Boolean).join(" · "))}</div>
      ${cuerpoPop}
      ${verId ? `<button type="button" class="btn principal pop-ver" style="width:100%">Ver el servicio completo</button>` : ""}
    </div>`;
  document.body.appendChild(pop);
  const cerrar = () => pop.remove();
  pop.addEventListener("click", (ev) => { if (ev.target === pop || ev.target.closest(".pop-x")) cerrar(); });
  pop.querySelector(".pop-ver")?.addEventListener("click", () => { cerrar(); abrirServicio(verId); });
}

// ── Imprimir (Por hacer) ─────────────────────────────────────────────────
// Imprime lo que se está viendo, según el filtro de arriba:
//   Todo              — cada habitación: hecha (con su fecha) o por hacer
//   Solo lo que falta — las por hacer, con su último servicio o "nunca"
//   Solo lo hecho     — las hechas con la fecha de su último servicio
// Una hoja con el nombre del hotel y, villa por villa (o bloque, área…), las
// habitaciones en columnas para que quepan muchas. Respeta la villa elegida.
function imprimirPH(e, tipoNombre, ver = "") {
  const esVerde = (p) => p.estado === "hecho_hoy" || p.estado === "al_dia";
  const natural = (a, b) => String(a).localeCompare(String(b), "es", { numeric: true });
  const anioHoy = hoyLocal().slice(0, 4);
  const corta = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    const dia = d.toLocaleDateString("es-DO", { day: "numeric", month: "short", timeZone: "America/Santo_Domingo" }).replace(".", "");
    const anio = d.toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" }).slice(0, 4);
    return anio === anioHoy ? dia : `${dia} ${anio.slice(2)}`;
  };
  const esHab = /habitaci/i.test(tipoNombre || "habitación");
  const nombreTipo = esHab ? "Habitaciones" : String(tipoNombre || "Puntos");
  const a_o = esHab ? "as" : "os";
  const MODO = {
    "": { titulo: `Estado de ${nombreTipo.toLowerCase()}`, entra: () => true, vacio: "No hay nada para imprimir con este filtro." },
    rojo: { titulo: `${nombreTipo} por hacer`, entra: (p) => !esVerde(p), vacio: "No falta nada por hacer: no hay nada para imprimir." },
    verde: { titulo: `${nombreTipo} realizad${a_o}`, entra: esVerde, vacio: "Todavía no hay nada realizado para imprimir con este filtro." },
  }[ver] || null;
  const modo = MODO || { titulo: nombreTipo, entra: () => true, vacio: "" };
  const areas = e.areas.filter((a) => !PH_AREA || String(a.id || "sin_area") === PH_AREA);
  const delArea = (a) => e.puntos.filter((p) => String(p.area_id || "sin_area") === String(a.id || "sin_area"));
  const todos = areas.flatMap(delArea);
  const hechos = todos.filter(esVerde);
  const salen = todos.filter(modo.entra);
  if (!salen.length) return alert(modo.vacio);
  const pct = todos.length ? Math.round((hechos.length / todos.length) * 100) : 0;
  const fechas = hechos.map((p) => p.hora || p.ultima_inspeccion).filter(Boolean).sort();
  const rango = ver !== "rojo" && fechas.length ? `del ${fecha(fechas[0])} al ${fecha(fechas[fechas.length - 1])}` : "";
  const area1 = areas.length === 1 ? areas[0] : null;
  // Qué dice cada casilla
  const celda = (p) => {
    const n = esc(p.numero_habitacion || p.codigo_visible);
    if (esVerde(p)) return `<div class="ok"><b>${n}</b><span>${esc(corta(p.hora || p.ultima_inspeccion))}</span></div>`;
    if (p.estado === "no_realizado") return `<div class="nopudo"><b>${n}</b><span>No se pudo</span></div>`;
    if (ver === "rojo") return `<div class="falta"><b>${n}</b><span>${p.ultima_inspeccion ? `últ. ${esc(corta(p.ultima_inspeccion))}` : "Nunca"}</span></div>`;
    return `<div class="falta"><b>${n}</b><span>Por hacer</span></div>`;
  };
  const bloques = areas.map((a) => {
    const lista = delArea(a);
    const hs = lista.filter(modo.entra).sort((x, y) => natural(x.numero_habitacion || x.codigo_visible, y.numero_habitacion || y.codigo_visible));
    if (!hs.length) return "";
    const nHechos = lista.filter(esVerde).length;
    const faltan = lista.length - nHechos;
    const resumen = ver === "rojo" ? `${faltan} por hacer de ${lista.length}` : `${nHechos} de ${lista.length} realizad${a_o}${faltan ? ` · ${faltan} por hacer` : " · completa ✓"}`;
    return `
      <section class="imp-hab-bloque">
        <div class="imp-hab-cab"><span>${etiquetaArea(a.nombre, a.agrupacion)}</span><span>${resumen}</span></div>
        <div class="imp-hab-grid${ver === "verde" ? "" : " ancha"}">${hs.map(celda).join("")}</div>
      </section>`;
  }).join("");
  const nota = ver === "rojo"
    ? `Cada ${esHab ? "habitación" : "punto"} por hacer con la fecha de su último servicio («Nunca» si no se ha hecho). «No se pudo»: el técnico lo intentó y sigue pendiente.`
    : ver === "verde"
      ? `Cada ${esHab ? "habitación" : "punto"} con la fecha de su último servicio dentro del ciclo de fumigación.`
      : `En verde, realizad${a_o} con su fecha; en rojo, por hacer; en amarillo, se intentó y no se pudo.`;
  const html = `
    <div class="imp-hab">
      <div class="imp-hab-hotel">
        <div><div class="h">${esc(PLANTA.nombre)}</div>
          <div class="s">${esc(modo.titulo)}${area1 ? ` · ${esc(area1.nombre || "")}` : ""}${rango ? ` · ${esc(rango)}` : ""}</div></div>
        <div class="imp-hab-kpis">
          <div><b>${hechos.length}</b><span>realizad${a_o}</span></div>
          <div><b>${todos.length - hechos.length}</b><span>por hacer</span></div>
          <div><b>${pct}%</b><span>avance del ciclo</span></div>
        </div>
      </div>
      <p class="imp-hab-nota">${nota}</p>
      ${bloques}
      <div class="imp-hab-firmas">
        <div>Revisado por (hotel)<span></span><small>Nombre, cargo y firma</small></div>
        <div>Técnico de Ambiente y Salud<span></span><small>Nombre y firma</small></div>
      </div>
    </div>`;
  imprimirEnPaginaP(`${modo.titulo} · ${fecha(hoyLocal())}`, html);
}

async function vistaPendientes(cuerpo) {
  const qs = new URLSearchParams({ sitio_id: PLANTA.id });
  if (PH_TIPO) qs.set("tipo", PH_TIPO);
  let [e, d] = await Promise.all([GET(`/puntos/estado?${qs}`), GET(`/inspecciones/dia?sitio_id=${PLANTA.id}`)]);

  if (!e.tipos.length) {
    cuerpo.innerHTML = `<div class="vacio"><span class="emoji">📍</span>Todavía no hay puntos de control para mostrar en esta planta.</div>`;
    return;
  }
  // El tipo elegido puede no existir en otra planta: se vuelve a elegir.
  if (!PH_TIPO || !e.tipos.some((t) => t.codigo === PH_TIPO)) {
    PH_TIPO = (e.tipos.find((t) => t.codigo === "habitacion") || e.tipos[0]).codigo;
    e = await GET(`/puntos/estado?${new URLSearchParams({ sitio_id: PLANTA.id, tipo: PH_TIPO })}`);
  }

  const esVerde = (p) => p.estado === "hecho_hoy" || p.estado === "al_dia";
  const verdes = e.puntos.filter(esVerde).length;
  const rojos = e.puntos.length - verdes;
  const pct = e.puntos.length ? Math.round((verdes / e.puntos.length) * 100) : 0;
  const tipoNombre = e.tipos.find((t) => t.codigo === PH_TIPO)?.nombre || "Puntos";

  // Villas (o bloques, edificios…) de esta planta para el filtro
  const conGrupo = e.areas.filter((a) => a.agrupacion && a.agrupacion !== "otro");
  const tituloGrupo = conGrupo.length ? (AGRUPACION_INFO[conGrupo[0].agrupacion]?.txt || "Área") : "Área";
  if (PH_AREA && !e.areas.some((a) => String(a.id || "sin_area") === PH_AREA)) PH_AREA = "";
  const visibles = e.puntos.filter((p) => (PH_VER === "rojo" ? !esVerde(p) : PH_VER === "verde" ? esVerde(p) : true))
    .filter((p) => !PH_AREA || String(p.area_id || "sin_area") === PH_AREA);
  const grupos = new Map();
  for (const p of visibles) {
    const k = p.area_id || "sin_area";
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  const areas = e.areas.filter((a) => grupos.has(a.id || "sin_area"));

  const detalle = (p) =>
    [
      p.punto_nombre || p.codigo_visible,
      p.estado === "hecho_hoy" ? `Hecho hoy ${p.hora ? horaCorta(p.hora) : ""}` :
      p.estado === "al_dia" ? `Hecho el ${fecha(p.ultima_inspeccion)} · al día` :
      p.estado === "no_realizado" ? `${textoNoSePudo(p)} · sigue pendiente` :
      p.ultima_inspeccion ? `Por hacer · último servicio ${fecha(p.ultima_inspeccion)}` : "Por hacer · nunca revisado",
    ].join("\n");

  const noRealizados = d.no_realizados;

  cuerpo.innerHTML = `
    <div class="acciones">
      <select class="btn" id="ph-tipo">
        ${e.tipos.map((t) => `<option value="${esc(t.codigo)}"${t.codigo === PH_TIPO ? " selected" : ""}>${esc(t.icono || "")} ${esc(t.nombre)}</option>`).join("")}
      </select>
      <select class="btn" id="ph-ver">
        <option value="">Todo</option>
        <option value="rojo"${PH_VER === "rojo" ? " selected" : ""}>Solo lo que falta</option>
        <option value="verde"${PH_VER === "verde" ? " selected" : ""}>Solo lo hecho</option>
      </select>
      <button class="btn principal" id="ph-imprimir" title="Imprime lo que estás viendo: todo, solo lo que falta o solo lo hecho">🖨 Imprimir</button>
      ${e.areas.length > 1 ? `<select class="btn" id="ph-area">
        <option value="">${conGrupo.length ? `Todas las ${esc(tituloGrupo.toLowerCase())}s` : "Todas las áreas"}</option>
        ${e.areas.map((a) => `<option value="${esc(String(a.id || "sin_area"))}"${String(a.id || "sin_area") === PH_AREA ? " selected" : ""}>${esc((AGRUPACION_INFO[a.agrupacion]?.ic || "") + " " + (a.nombre || "Sin área"))}${a.por_hacer ? ` · ${a.por_hacer} por hacer` : " · completa"}</option>`).join("")}
      </select>` : ""}
    </div>
    ${conGrupo.length > 1 && !PH_AREA ? `
    <div class="resumen-villas">
      ${e.areas.map((a) => `<button type="button" class="chip-villa ${a.por_hacer ? "mal" : "ok"}" data-villa="${esc(String(a.id || "sin_area"))}">
        ${AGRUPACION_INFO[a.agrupacion]?.ic || "📍"} ${esc(a.nombre || "Sin área")} <b>${a.total ? Math.round(((a.total - (a.por_hacer || 0)) / a.total) * 100) : 0}%</b></button>`).join("")}
    </div>` : ""}

    <div class="kpis">
      <div class="kpi ok"><div class="n">${verdes}</div><div class="t">${esc(tipoNombre)} hechos</div></div>
      <div class="kpi ${rojos ? "mal" : "ok"}"><div class="n">${rojos}</div><div class="t">Por hacer</div></div>
      <div class="kpi"><div class="n">${pct}%</div><div class="t">Avance del ciclo</div></div>
    </div>

    <div class="leyenda-semaforo">
      <span><i class="punto-verde"></i> Hecho</span>
      <span><i class="punto-rojo"></i> Por hacer</span>
      <span><i class="punto-amarillo"></i> No se pudo (sigue pendiente)</span>
    </div>

    ${areas.length
      ? areas.map((a) => {
          const ps = grupos.get(a.id || "sin_area");
          return `
        <div class="tarjeta">
          <h2>${etiquetaArea(a.nombre, a.agrupacion)}
            ${a.por_hacer ? `<span class="marca mal">${a.por_hacer} por hacer</span>` : `<span class="marca ok">Completa</span>`}
          </h2>
          ${porPiso(ps).map(([piso, lista]) => `
          ${piso ? `<div class="sub-piso">${esc(textoPiso(piso))}</div>` : ""}
          <div class="semaforo">
            ${lista.map((p) => `
              <div class="celda ${esVerde(p) ? "verde" : p.estado === "no_realizado" ? "amarillo" : "rojo"} clicable"
                   title="${esc(detalle(p))}" data-celda="${esc(p.id)}" role="button" tabindex="0">
                ${esc(p.numero_habitacion || p.codigo_visible)}
              </div>`).join("")}
          </div>`).join("")}
        </div>`;
        }).join("")
      : `<div class="vacio"><span class="emoji">✅</span>${PH_VER === "rojo" ? "No falta nada por hacer." : "No hay puntos con este filtro."}</div>`}

    ${noRealizados.length ? `
      <div class="tarjeta borde-rojo">
        <h2>Hoy se intentó y no se pudo — ${noRealizados.length}</h2>
        <p style="margin:0 0 12px;color:var(--suave);font-size:13px">
          El técnico se presentó y no pudo trabajar el punto. Queda registrado el
          motivo y con quién se habló.
        </p>
        ${noRealizados.map((n) => `
          <div class="registro clicable" data-insp="${esc(n.inspeccion_id)}">
            <div class="cab">
              <div>
                <div class="punto">
                  ${esc(n.numero_habitacion ? `Habitación ${n.numero_habitacion}` : n.codigo_visible)}
                  <span class="marca ${MOTIVOS_DEL_HOTEL.includes(n.motivo_no_realizado) ? "alerta" : "mal"}">
                    ${MOTIVOS_DEL_HOTEL.includes(n.motivo_no_realizado) ? "Depende del hotel" : "Pendiente de ASA"}
                  </span>
                </div>
                <div class="meta">${esc((n.motivo_texto || MOTIVOS_TEXTO[n.motivo_no_realizado]) || n.motivo_no_realizado || "Sin motivo")}</div>
                ${n.impedido_por ? `<div class="meta">Informado por: ${esc(n.impedido_por)}</div>` : ""}
                <div class="meta">${esc([n.area, n.tecnico].filter(Boolean).join(" · "))}</div>
              </div>
              <div class="fecha">${esc(horaCorta(n.fecha))}</div>
            </div>
          </div>`).join("")}
      </div>` : ""}

    <p style="color:var(--suave);font-size:12.5px;text-align:center">
      Verde: hecho dentro de su frecuencia. Rojo: le toca y todavía no se ha hecho.
      Toca un punto hecho hoy para ver el servicio completo.
    </p>`;

  $("#ph-imprimir")?.addEventListener("click", () => imprimirPH(e, tipoNombre, PH_VER));
  $("#ph-tipo").addEventListener("change", (ev) => { PH_TIPO = ev.target.value; vistaPendientes(cuerpo); });
  $("#ph-ver").addEventListener("change", (ev) => { PH_VER = ev.target.value; vistaPendientes(cuerpo); });
  // Tocar una habitación: cuándo se hizo, quién, y el servicio completo
  const porId = new Map(e.puntos.map((p) => [String(p.id), p]));
  cuerpo.querySelectorAll("[data-celda]").forEach((c) => {
    const abrir = () => detalleCelda(porId.get(c.dataset.celda));
    c.addEventListener("click", abrir);
    c.addEventListener("keydown", (ev) => { if (ev.key === "Enter") abrir(); });
  });
  $("#ph-area")?.addEventListener("change", (ev) => { PH_AREA = ev.target.value; vistaPendientes(cuerpo); });
  cuerpo.querySelectorAll("[data-villa]").forEach((b) => b.addEventListener("click", () => { PH_AREA = b.dataset.villa; vistaPendientes(cuerpo); }));
  engancharServicios(cuerpo);
}

// ── Historial ────────────────────────────────────────────────────────────
// El reporte de auditoría en PDF. Se arma en el servidor y no aquí para que sea
// exactamente el mismo documento que saca ASA desde su panel — un PDF del hotel
// que no cuadre con el de ASA es una discusión asegurada. El servidor limita la
// consulta a las plantas de esta cuenta, así que el hotel solo saca el suyo.
async function descargarReportePdf(tipo = "servicios") {
  const pend = tipo === "pendientes";
  const boton = $(pend ? "#btn-pdf-pend" : "#btn-pdf");
  const original = boton.textContent;
  // Las fechas de la barra de filtros de Historial (areas.js)
  const desde = AREA_P.desde || hoyLocal();
  const hasta = AREA_P.hasta || hoyLocal();
  const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000) + 1;

  boton.disabled = true;
  boton.textContent = "Generando… puede tardar";
  try {
    const qs = new URLSearchParams({
      sitio_id: PLANTA.id,
      desde,
      hasta,
      agrupar: dias > 60 ? "semana" : "dia",
    });
    const res = await fetch(`${CONFIG.API_BASE}/reportes/${pend ? "pdf-pendientes" : "pdf"}?${qs}`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    if (!res.ok) {
      let mensaje = `El servidor respondió ${res.status}`;
      try { mensaje = (await res.json()).mensaje || mensaje; } catch {}
      throw new Error(mensaje);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pend ? "no-realizados" : "reporte"}-${PLANTA.nombre.replace(/\s+/g, "-").toLowerCase()}-${desde}-a-${hasta}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    alert(`No se pudo generar el reporte: ${e.message}`);
  } finally {
    boton.disabled = false;
    boton.textContent = original;
  }
}

// ── Ficha completa de un servicio ────────────────────────────────────────
//
// Se abre como una hoja a pantalla completa y no como ventana aparte: esto se
// usa desde el celular o la tableta del encargado de calidad caminando por el
// hotel, y una ventana emergente ahí es una pelea con el navegador.
async function abrirServicio(inspeccionId) {
  const hoja = document.createElement("div");
  hoja.className = "hoja";
  hoja.innerHTML = `
    <div class="hoja-barra">
      <button class="btn" id="hoja-cerrar">← Volver</button>
      <button class="btn principal" id="hoja-imprimir">Imprimir</button>
    </div>
    <div class="hoja-cuerpo" id="hoja-cuerpo"><div class="cargando">Cargando…</div></div>`;
  document.body.appendChild(hoja);
  document.body.style.overflow = "hidden";

  const cerrar = () => {
    hoja.remove();
    document.body.style.overflow = "";
  };
  $("#hoja-cerrar", hoja).addEventListener("click", cerrar);

  let d;
  try {
    [d] = await Promise.all([GET(`/inspecciones/${inspeccionId}/desglose`), fichasProductos()]);
  } catch (e) {
    $("#hoja-cuerpo", hoja).innerHTML = `<div class="error">${esc(e.message)}</div>`;
    return;
  }

  $("#hoja-cuerpo", hoja).innerHTML = fichaServicioHTML(d);
  $("#hoja-imprimir", hoja).addEventListener("click", () => imprimirServicio(d));

  // Ver una foto en grande, igual que en el historial
  $$(".fs-fotos img", hoja).forEach((img) =>
    img.addEventListener("click", () => {
      const visor = document.createElement("div");
      visor.className = "visor";
      visor.innerHTML = `<img src="${img.src}" alt="Evidencia" />`;
      visor.addEventListener("click", () => visor.remove());
      document.body.appendChild(visor);
    })
  );
}

// Cómo llegó el técnico al punto. Antes salía la clave cruda ("busqueda")
// bajo "Registrado por", y se leía como si fuera el nombre de quien lo hizo.
const METODO_ACCESO = { qr: "Escaneo de QR", busqueda: "Búsqueda por nombre", plano: "Desde el mapa", manual: "Desde la lista" };

function fichaServicioHTML(d) {
  const noHecho = !!d.motivo_no_realizado;
  const fotos = [...(d.fotos || []), ...(d.respuestas || []).flatMap((r) => r.fotos || [])];

  const dato = (k, v) => (v ? `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>` : "");

  return `
    <div class="ficha">
      <div class="fs-cabecera ${noHecho ? "no-hecho" : ""}">
        <div>
          <div class="fs-titulo">${esc(d.punto.nombre || d.punto.codigo)}</div>
          <div class="fs-sub">${esc(d.punto.codigo)} · ${esc(d.punto.tipo || "")}</div>
        </div>
        <div class="fs-estado ${noHecho ? "amarillo" : ""}">
          ${esc(noHecho ? "NO REALIZADO" : ESTADO_TEXTO[d.estado_punto] || d.estado_punto)}
          <small>${esc(noHecho ? "" : NIVEL_TEXTO[d.nivel_actividad] || "")}</small>
        </div>
      </div>

      <div class="fs-datos">
        ${dato("Planta", d.planta)}
        ${dato("Área", [d.area, d.nivel ? `Nivel ${d.nivel}` : null].filter(Boolean).join(" · "))}
        ${dato("Ubicación", d.punto.ubicacion)}
        ${dato("Técnico", d.tecnico || "No registrado")}
        ${dato("Fecha y hora", fechaHora(d.fecha))}
        ${dato("Cómo abrió el punto", METODO_ACCESO[d.metodo_acceso] || d.metodo_acceso)}
        ${dato("Frecuencia", d.punto.frecuencia)}
      </div>

      ${noHecho ? `
        <div class="fs-alerta">
          <strong>No se pudo realizar:</strong> ${esc((d.motivo_texto || MOTIVOS_TEXTO[d.motivo_no_realizado]) || d.motivo_no_realizado)}
          ${d.impedido_por ? `<br>Informado por: ${esc(d.impedido_por)}` : ""}
          <br>Responsable del pendiente:
          <strong>${MOTIVOS_DEL_HOTEL.includes(d.motivo_no_realizado) ? "el hotel" : "ASA"}</strong>
        </div>` : ""}

      ${d.respuestas?.length ? `
        <h3>Lo que el técnico verificó</h3>
        <table class="fs-tabla">
          <thead><tr><th style="width:44px">Visto</th><th>Pregunta</th><th>Respuesta</th></tr></thead>
          <tbody>
            ${d.respuestas.map((r) => `
              <tr>
                <td style="text-align:center;color:var(--verde);font-weight:700">✓</td>
                <td>${esc(r.pregunta_texto)}</td>
                <td><strong>${/product/i.test(r.pregunta_texto || "") ? enlazarProductos(valorRespuesta(r)) : esc(valorRespuesta(r))}</strong></td>
              </tr>`).join("")}
          </tbody>
        </table>` : ""}

      ${d.capturas?.length ? `
        <h3>Plagas encontradas</h3>
        <table class="fs-tabla">
          <thead><tr><th>Plaga</th><th>Grupo</th><th style="text-align:right">Cantidad</th><th>Etapa</th></tr></thead>
          <tbody>
            ${d.capturas.map((c) => `
              <tr class="${c.sobre_umbral ? "sobre-umbral" : ""}">
                <td><strong>${esc(c.plaga)}</strong></td>
                <td>${esc(c.grupo || "—")}</td>
                <td style="text-align:right">${c.cantidad}</td>
                <td>${esc(c.etapa || "—")}${c.sobre_umbral ? " · sobre el umbral" : ""}</td>
              </tr>`).join("")}
          </tbody>
        </table>` : ""}

      ${d.hallazgos?.length ? `
        <h3>Condiciones reportadas en esta visita</h3>
        <ul class="fs-hallazgos">
          ${d.hallazgos.map((h) => `
            <li>
              <strong>${esc(h.titulo)}</strong>
              <span class="marca ${h.severidad === "critica" ? "mal" : "alerta"}">${esc(h.severidad)}</span>
              <span class="marca neutra">${h.responsable === "cliente" ? "Hotel" : "ASA"}</span>
              ${h.descripcion ? `<div class="meta">${esc(h.descripcion)}</div>` : ""}
            </li>`).join("")}
        </ul>` : ""}

      ${d.notas ? `<h3>Observaciones del técnico</h3><p>${esc(d.notas)}</p>` : ""}

      ${fotos.length ? `
        <h3>Evidencia fotográfica — ${fotos.length}</h3>
        <div class="fs-fotos">
          ${fotos.map((f, i) => `
            <figure>
              <img src="${esc(f)}" alt="Evidencia ${i + 1}" loading="lazy" />
              <figcaption>${esc(d.punto.codigo)} · ${esc(d.area || "")}</figcaption>
            </figure>`).join("")}
        </div>` : ""}
    </div>`;
}

function valorRespuesta(r) {
  if (r.valor_bool !== null && r.valor_bool !== undefined) return r.valor_bool ? "Sí" : "No";
  if (r.valor_numero !== null && r.valor_numero !== undefined) return String(r.valor_numero);
  if (Array.isArray(r.valor_opciones) && r.valor_opciones.length) return r.valor_opciones.join(", ");
  return r.valor_texto || "—";
}

// Imprime en la MISMA página con una capa temporal. Nada de abrir otra ventana
// y volver a escribirle el HTML: las fotos de las revisiones viejas están
// guardadas en base64 dentro del propio registro, y copiarlas a otra ventana
// son megabytes de texto que traban el navegador del celular.
async function imprimirServicio(d) {
  document.getElementById("area-impresion")?.remove();

  const capa = document.createElement("div");
  capa.id = "area-impresion";
  capa.innerHTML = `
    <div class="imp-encabezado">
      <div>
        <h1>${esc(CONFIG.EMPRESA)}</h1>
        <p>Comprobante de servicio · Manejo integrado de plagas</p>
        <p>${esc(d.planta || "")}${d.cliente ? ` · ${esc(d.cliente)}` : ""}</p>
      </div>
      <p>Impreso el ${esc(new Date().toLocaleString("es-DO"))}</p>
    </div>
    ${fichaServicioHTML(d)}`;
  document.body.appendChild(capa);

  // Sin esto el navegador dispara el diálogo antes de que lleguen las fotos y
  // salen los recuadros vacíos. Con tope: una foto que no carga no puede dejar
  // al encargado sin imprimir el resto.
  const fotos = [...capa.querySelectorAll("img")];
  await Promise.race([
    Promise.all(fotos.map((img) => img.complete
      ? Promise.resolve()
      : new Promise((ok) => { img.onload = ok; img.onerror = ok; }))),
    new Promise((ok) => setTimeout(ok, 8000)),
  ]);

  const limpiar = () => {
    capa.remove();
    window.removeEventListener("afterprint", limpiar);
  };
  window.addEventListener("afterprint", limpiar);
  setTimeout(limpiar, 60000);   // Safari en iOS no dispara afterprint

  window.print();
}

// ── Mapa ─────────────────────────────────────────────────────────────────
//
// Los planos de la planta que ASA subió desde el panel. Si el plano es una
// imagen, encima van los puntos de control en VERDE (hecho) o ROJO (por
// hacer), con el mismo criterio de "Por hacer". Si es un PDF (los que salen
// de QGIS), los puntos ya vienen dibujados dentro del archivo y se muestra tal
// cual, con botón para abrirlo en pantalla completa en el celular.
let MAPA_PLANO = null;

async function vistaMapa(cuerpo) {
  const [planos, estado] = await Promise.all([
    GET(`/sitios/${PLANTA.id}/planos`),
    GET(`/puntos/estado?sitio_id=${PLANTA.id}`).catch(() => null),
  ]);

  if (!planos.length) {
    cuerpo.innerHTML = `<div class="vacio"><span class="emoji">🗺️</span>
      Todavía no hay planos cargados para esta planta.<br>
      Pídeselo a ${esc(CONFIG.EMPRESA)} y aparecerán aquí.</div>`;
    return;
  }
  if (!planos.some((p) => p.id === MAPA_PLANO)) MAPA_PLANO = planos[0].id;
  const plano = planos.find((p) => p.id === MAPA_PLANO);
  const esPdf = plano.tipo_archivo === "pdf" || /\.pdf($|\?)/i.test(plano.imagen_url || "");

  const estadoDe = new Map((estado?.puntos || []).map((p) => [p.id, p]));
  const verde = (e) => e === "hecho_hoy" || e === "al_dia";
  // Solo los puntos de los tipos que ASA deja ver al hotel (vienen en `estado`).
  const pins = plano.puntos.filter((p) => p.plano_x != null && p.plano_y != null && (!estado || estadoDe.has(p.id)));
  const nVerde = pins.filter((p) => verde(estadoDe.get(p.id)?.estado)).length;

  cuerpo.innerHTML = `
    <div class="acciones">
      ${planos.length > 1 ? `
        <select class="btn" id="mapa-plano">
          ${planos.map((p) => `<option value="${esc(p.id)}"${p.id === MAPA_PLANO ? " selected" : ""}>${esc(p.nombre)}</option>`).join("")}
        </select>` : `<strong style="align-self:center">${esc(plano.nombre)}</strong>`}
      <a class="btn" href="${esc(plano.imagen_url)}" target="_blank" rel="noopener">⤢ Pantalla completa</a>
    </div>

    ${esPdf ? `
      <div class="mapa-pdf">
        <iframe src="${esc(plano.imagen_url)}#toolbar=1&view=FitH" title="${esc(plano.nombre)}"></iframe>
      </div>
      <p style="color:var(--suave);font-size:12.5px;text-align:center">
        Los puntos de control vienen marcados dentro del plano. En el celular, si no
        se ve completo, toca <strong>Pantalla completa</strong>.
      </p>` : `
      ${pins.length ? `
        <div class="leyenda-semaforo">
          <span><i class="punto-verde"></i> Hecho (${nVerde})</span>
          <span><i class="punto-rojo"></i> Por hacer (${pins.length - nVerde})</span>
        </div>` : ""}
      <div class="mapa-zoom-barra">
        <span>Con dos dedos agrandas o achicas · con uno mueves · doble toque acerca</span>
        <span>
          <button type="button" class="btn" id="mapa-menos" aria-label="Alejar">−</button>
          <button type="button" class="btn" id="mapa-mas" aria-label="Acercar">+</button>
          <button type="button" class="btn" id="mapa-ajustar" aria-label="Ver completo">⤢</button>
        </span>
      </div>
      <div class="mapa-img" id="mapa-img"><div class="mapa-img-capa" id="mapa-capa">
        <img src="${esc(plano.imagen_url)}" alt="${esc(plano.nombre)}" />
        ${pins.map((p) => {
          const e = estadoDe.get(p.id);
          const ok = verde(e?.estado);
          return `<button class="mapa-pin ${ok ? "verde" : "rojo"}" style="left:${Number(p.plano_x)}%;top:${Number(p.plano_y)}%"
                    data-info="${esc([p.codigo_visible, p.nombre, e ? (ok ? "Hecho" : "Por hacer") : "", e?.ultima_inspeccion ? `Último servicio: ${fecha(e.ultima_inspeccion)}` : ""].filter(Boolean).join(" · "))}"
                    ${e?.inspeccion_id && ok ? `data-insp="${esc(e.inspeccion_id)}"` : ""}
                    aria-label="${esc(p.codigo_visible)}"></button>`;
        }).join("")}
      </div></div>
      <div class="mapa-info" id="mapa-info">${pins.length ? "Toca un punto del plano para ver qué es y cómo está." : ""}</div>`}`;

  $("#mapa-plano")?.addEventListener("change", (ev) => { MAPA_PLANO = ev.target.value; vistaMapa(cuerpo); });
  if ($("#mapa-img")) {
    const z = zoomTactil($("#mapa-img"), $("#mapa-capa"));
    $("#mapa-mas").addEventListener("click", () => z.zoom(1.4));
    $("#mapa-menos").addEventListener("click", () => z.zoom(1 / 1.4));
    $("#mapa-ajustar").addEventListener("click", () => z.ajustar());
  }
  $$(".mapa-pin", cuerpo).forEach((b) =>
    b.addEventListener("click", () => {
      $$(".mapa-pin.activo", cuerpo).forEach((x) => x.classList.remove("activo"));
      b.classList.add("activo");
      $("#mapa-info").innerHTML = `${esc(b.dataset.info)}${b.dataset.insp ? ` · <a href="#" id="mapa-ver">ver el servicio</a>` : ""}`;
      $("#mapa-ver")?.addEventListener("click", (ev) => { ev.preventDefault(); abrirServicio(b.dataset.insp); });
    })
  );
}

// ── Zoom con los dedos sobre el plano ────────────────────────────────────
// Dos dedos agrandan/achican alrededor de los dedos y mueven a la vez; un dedo
// arrastra; doble toque acerca de golpe (o vuelve a la vista completa). En la
// computadora, la rueda del ratón y arrastrar. Los pines van dentro de la capa
// y se achican al revés para que no tapen el plano al acercar.
function zoomTactil(visor, capa) {
  let escala = 1, x = 0, y = 0;
  const MAX = 8;
  const aplicar = () => {
    // Que el plano no se escape de la vista
    const w = visor.clientWidth, h = capa.offsetHeight;
    x = Math.min(0, Math.max(w - w * escala, x));
    y = Math.min(0, Math.max(visor.clientHeight - h * escala, y));
    capa.style.transform = `translate(${x}px, ${y}px) scale(${escala})`;
    capa.style.setProperty("--zoom", escala);
  };
  const zoomEn = (f, cx, cy) => {
    const r = visor.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top;
    const nueva = Math.max(1, Math.min(escala * f, MAX));
    x = px - ((px - x) * nueva) / escala;
    y = py - ((py - y) * nueva) / escala;
    escala = nueva;
    aplicar();
  };
  const ajustar = () => { escala = 1; x = 0; y = 0; aplicar(); };

  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const centro = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  let d0 = 0, e0 = 1, cAnt = null, arr = null, multi = false, ini = null, movido = false, ultimo = null;

  visor.addEventListener("touchstart", (e) => {
    if (e.touches.length >= 2) { multi = true; arr = null; d0 = dist(e.touches); e0 = escala; cAnt = centro(e.touches); }
    else { multi = false; movido = false; ini = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }; arr = { x: ini.x, y: ini.y }; }
  }, { passive: true });
  visor.addEventListener("touchmove", (e) => {
    if (e.touches.length >= 2 && d0) {
      e.preventDefault();
      const c = centro(e.touches);
      zoomEn((e0 * dist(e.touches) / d0) / escala, c.x, c.y);
      if (cAnt) { x += c.x - cAnt.x; y += c.y - cAnt.y; aplicar(); }
      cAnt = c;
    } else if (arr && e.touches.length === 1 && escala > 1) {
      // Con el plano completo, un dedo deja bajar la página como siempre
      e.preventDefault();
      const t = e.touches[0];
      if (Math.hypot(t.clientX - ini.x, t.clientY - ini.y) > 10) movido = true;
      x += t.clientX - arr.x; y += t.clientY - arr.y; arr = { x: t.clientX, y: t.clientY };
      aplicar();
    } else if (ini && e.touches.length === 1 && Math.hypot(e.touches[0].clientX - ini.x, e.touches[0].clientY - ini.y) > 10) {
      movido = true;
    }
  }, { passive: false });
  visor.addEventListener("touchend", (e) => {
    const t = e.changedTouches[0];
    if (!multi && !movido && !e.touches.length && ini && Date.now() - ini.t < 300) {
      if (ultimo && Date.now() - ultimo < 320) {
        e.preventDefault();
        escala > 1.5 ? ajustar() : zoomEn(2.5, t.clientX, t.clientY);
        ultimo = null;
      } else ultimo = Date.now();
    } else if (!e.touches.length) ultimo = null;
    if (e.touches.length === 1) { d0 = 0; cAnt = null; arr = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }
    if (!e.touches.length) { d0 = 0; cAnt = null; arr = null; multi = false; }
  });
  ["gesturestart", "gesturechange"].forEach((n) => visor.addEventListener(n, (e) => e.preventDefault()));
  visor.addEventListener("wheel", (e) => { e.preventDefault(); zoomEn(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
  let raton = null;
  visor.addEventListener("mousedown", (e) => { if (escala > 1) raton = { x: e.clientX, y: e.clientY }; });
  window.addEventListener("mousemove", (e) => { if (!raton) return; x += e.clientX - raton.x; y += e.clientY - raton.y; raton = { x: e.clientX, y: e.clientY }; aplicar(); });
  window.addEventListener("mouseup", () => { raton = null; });
  return { zoom: (f) => zoomEn(f), ajustar };
}

// ── Hallazgos ────────────────────────────────────────────────────────────
async function vistaHallazgos(cuerpo) {
  const r = await GET(`/hallazgos?sitio_id=${PLANTA.id}`);
  const lista = Array.isArray(r) ? r : r.hallazgos || [];
  const abiertos = lista.filter((h) => h.estado !== "corregido");

  cuerpo.innerHTML = `
    <div class="tarjeta">
      <h2>Condiciones reportadas por ASA</h2>
      <p style="margin:0 0 14px;color:var(--suave);font-size:13.5px">
        Son las condiciones que el técnico encontró y que corresponde corregir
        al hotel: puertas sin sellar, drenajes sin rejilla, acumulación de
        residuos. Quedan registradas con fecha para la auditoría.
      </p>
      ${
        abiertos.length
          ? abiertos
              .map(
                (h) => `
        <div class="registro${h.inspeccion_id ? " clicable" : ""}"${h.inspeccion_id ? ` data-insp="${esc(h.inspeccion_id)}"` : ""}>
          <div class="cab">
            <div>
              <div class="punto">
                ${esc(h.titulo || h.descripcion || "Hallazgo")}
                <span class="marca ${h.severidad === "critica" ? "mal" : h.severidad === "alta" ? "alerta" : "neutra"}">
                  ${esc(h.severidad || "media")}
                </span>
              </div>
              <div class="meta">${esc([h.asa_puntos_control?.codigo_visible, h.asa_areas?.nombre, h.estado === "en_proceso" ? "En proceso" : h.estado === "abierto" ? "Por corregir" : h.estado].filter(Boolean).join(" · "))}</div>
              ${h.descripcion && h.titulo ? `<div class="meta">${esc(h.descripcion)}</div>` : ""}
            </div>
            <div class="fecha">${fecha(h.created_at)}
              ${h.inspeccion_id ? `<div class="marca neutra" style="margin-top:4px">ver evidencia</div>` : ""}</div>
          </div>
        </div>`
              )
              .join("")
          : `<div class="vacio"><span class="emoji">✅</span>No hay condiciones pendientes de corregir.</div>`
      }
    </div>`;
  engancharServicios(cuerpo);   // tocar un hallazgo abre el servicio donde se reportó
}

// ── Solicitudes ──────────────────────────────────────────────────────────
//
// Lo que el hotel le pide a ASA: la LISTA DE HABITACIONES que ya liberaron los
// huéspedes (la hoja que antes se le entregaba en papel al técnico) o el
// reporte de una plaga. Cada solicitud muestra sus habitaciones en verde (hecha)
// o en rojo (por hacer) y tiene un hilo de mensajes con ASA y con el técnico.
// Las habitaciones se ponen en verde solas cuando el técnico las inspecciona.
const ESTADO_SOL = {
  solicitada: ["Enviada", "alerta"],
  agendada: ["Recibida por ASA", "neutra"],
  en_ruta: ["Técnico en camino", "neutra"],
  en_sitio: ["En proceso", "neutra"],
  ejecutada: ["Completada", "ok"],
  control_calidad: ["Completada", "ok"],
  facturada: ["Completada", "ok"],
  cerrada: ["Cerrada", "ok"],
  cancelada: ["Cancelada", "mal"],
};
const SOL_ABIERTA = ["solicitada", "agendada", "en_ruta", "en_sitio"];
const TIPO_SOL = { habitaciones: "🛏️ Habitaciones", plaga: "🐜 Reporte de plaga", puntos: "📍 Puntos", otro: "Solicitud" };
let SOL_ABIERTA_ID = null; // detalle abierto (para el refresco automático)

async function vistaOrdenes(cuerpo) {
  SOL_ABIERTA_ID = null;
  cuerpo.innerHTML = `
    ${AVISO_ORDEN ? `<div class="aviso-ok">${AVISO_ORDEN}</div>` : ""}
    <div class="acciones">
      <button class="btn principal" id="btn-habitaciones">🛏️ Enviar habitaciones</button>
      <button class="btn" id="btn-reportar">🐜 Reportar una plaga</button>
    </div>
    <div id="form-zona"></div>
    <div id="lista"><div class="cargando">Cargando…</div></div>`;

  $("#btn-habitaciones").addEventListener("click", () => formularioHabitaciones());
  $("#btn-reportar").addEventListener("click", formularioReporte);
  AVISO_ORDEN = null;   // se muestra una sola vez

  const lista = await GET(`/solicitudes?sitio_id=${PLANTA.id}&dias=30`);
  const abiertas = lista.filter((o) => SOL_ABIERTA.includes(o.estado));
  const cerradas = lista.filter((o) => !SOL_ABIERTA.includes(o.estado));

  $("#lista").innerHTML = lista.length
    ? `${abiertas.length ? `<div class="tarjeta"><h2>Abiertas · ${abiertas.length}</h2>${abiertas.map(filaSolicitud).join("")}</div>` : ""}
       ${cerradas.length ? `<div class="tarjeta"><h2>Últimos 30 días</h2>${cerradas.map(filaSolicitud).join("")}</div>` : ""}`
    : `<div class="vacio"><span class="emoji">🧾</span>
        Todavía no hay solicitudes.<br>
        Cuando salgan huéspedes, envía aquí las habitaciones y el técnico las
        verá al momento en su teléfono.</div>`;

  $$("#lista [data-sol]").forEach((el) => el.addEventListener("click", () => detalleSolicitud(cuerpo, el.dataset.sol)));
}

function filaSolicitud(o) {
  const [txt, clase] = ESTADO_SOL[o.estado] || [o.estado, "neutra"];
  const p = o.puntos;
  const pct = p.total ? Math.round((p.hechos / p.total) * 100) : 0;
  return `
    <div class="registro clicable" data-sol="${esc(o.id)}">
      <div class="cab">
        <div style="flex:1">
          <div class="punto">
            ${esc(TIPO_SOL[o.tipo_solicitud] || "Solicitud")}
            <span class="marca ${clase}">${esc(txt)}</span>
            ${o.prioridad === "urgente" ? `<span class="marca mal">urgente</span>` : o.prioridad === "alta" ? `<span class="marca alerta">alta</span>` : ""}
          </div>
          <div class="meta">
            ${esc(o.numero_orden || "")}
            ${o.creado_por_nombre ? ` · por ${esc(o.creado_por_nombre)}` : ""}
            ${o.fecha_requerida ? ` · para el ${fecha(o.fecha_requerida + "T12:00:00")}` : ""}
          </div>
          ${p.total ? `
            <div class="meta"><strong style="color:var(--verde)">${p.hechos} hechas</strong> ·
              <strong style="color:var(--rojo)">${p.pendientes + p.no_realizados} por hacer</strong> de ${p.total}</div>
            <div class="barra-sol"><span style="width:${pct}%"></span></div>` : ""}
          ${/^Lote \d+ de \d+/.test(o.descripcion_cliente || "") ? `<div class="meta"><strong style="color:var(--azul)">📦 ${esc(o.descripcion_cliente)}</strong></div>`
            : o.tipo_plaga_reportada || o.descripcion_cliente ? `<div class="meta">${esc([o.tipo_plaga_reportada, o.descripcion_cliente].filter(Boolean).join(" · "))}</div>` : ""}
          ${o.recibido_tecnico_nombre ? `<div class="meta">✓ Recibida por ${esc(o.recibido_tecnico_nombre)}</div>` : ""}
          ${o.incidencia?.certificado ? `<div class="meta"><span class="marca ok">📄 Certificado listo — ábrela para descargarlo</span></div>` : ""}
        </div>
        <div class="fecha">
          ${fechaHora(o.created_at)}
          ${o.mensajes_total ? `<div class="marca neutra" style="margin-top:4px">💬 ${o.mensajes_total}</div>` : ""}
        </div>
      </div>
    </div>`;
}

// ── Detalle de una solicitud ─────────────────────────────────────────────
async function detalleSolicitud(cuerpo, id, silencioso = false) {
  SOL_ABIERTA_ID = id;
  if (!silencioso) cuerpo.innerHTML = `<div class="cargando">Cargando…</div>`;
  const o = await GET(`/solicitudes/${id}`);
  if (SOL_ABIERTA_ID !== id || !cuerpo.isConnected) return; // ya navegó a otra cosa

  // No pisar lo que el usuario está escribiendo en el refresco automático
  const borrador = $("#sol-texto")?.value || "";

  const [txt, clase] = ESTADO_SOL[o.estado] || [o.estado, "neutra"];
  const abierta = SOL_ABIERTA.includes(o.estado);
  const hechos = o.puntos.filter((p) => p.estado === "hecho");
  const rojos = o.puntos.filter((p) => p.estado === "pendiente" || p.estado === "no_realizado");
  const pasos = [
    ["Enviada", true],
    ["Recibida por ASA", !!o.recibido_tecnico_at || !["solicitada"].includes(o.estado)],
    ["En proceso", ["en_sitio", "ejecutada", "control_calidad", "facturada", "cerrada"].includes(o.estado) || hechos.length > 0],
    ["Completada", ["ejecutada", "control_calidad", "facturada", "cerrada"].includes(o.estado)],
  ];

  const porArea = new Map();
  for (const p of o.puntos) {
    if (!porArea.has(p.area_nombre)) porArea.set(p.area_nombre, []);
    porArea.get(p.area_nombre).push(p);
  }
  const celda = (p) => {
    const verde = p.estado === "hecho";
    const clase = verde ? "verde" : p.estado === "cancelado" ? "gris" : p.estado === "no_realizado" ? "rojo punteado" : "rojo";
    const ayuda = verde
      ? `Hecha ${p.atendido_at ? fechaHora(p.atendido_at) : ""}`
      : p.estado === "no_realizado"
      ? `No se pudo: ${(p.motivo_texto || MOTIVOS_TEXTO[p.motivo_no_realizado]) || "sin motivo"}`
      : p.estado === "cancelado" ? "Cancelada" : "Por hacer";
    return `<div class="celda ${clase}${p.inspeccion_id && verde ? " clicable" : ""}" title="${esc(ayuda)}"
                 ${p.inspeccion_id && verde ? `data-insp="${esc(p.inspeccion_id)}"` : ""}>
              ${esc(p.numero_habitacion || p.codigo_visible)}
              ${p.estado === "no_realizado" ? `<small>${esc((p.motivo_texto || MOTIVOS_TEXTO[p.motivo_no_realizado]) || "no se pudo")}</small>` : ""}
            </div>`;
  };

  cuerpo.innerHTML = `
    <div class="acciones">
      <button class="btn" id="sol-volver">← Solicitudes</button>
      ${abierta && o.tipo_solicitud !== "plaga" ? `<button class="btn" id="sol-agregar">+ Agregar habitaciones</button>` : ""}
      ${abierta ? `<button class="btn" id="sol-cancelar" style="color:var(--rojo)">Cancelar solicitud</button>` : ""}
    </div>

    <div class="tarjeta">
      <h2>${esc(TIPO_SOL[o.tipo_solicitud] || "Solicitud")} · ${esc(o.numero_orden || "")}
        <span class="marca ${clase}">${esc(txt)}</span></h2>
      <div class="pasos">
        ${pasos.map(([t, ok]) => `<div class="paso ${ok ? "ok" : ""}"><span></span>${esc(t)}</div>`).join("")}
      </div>
      <div class="meta">Creada ${fechaHora(o.created_at)}${o.creado_por_nombre ? ` por ${esc(o.creado_por_nombre)}` : ""}</div>
      ${o.fecha_requerida ? `<div class="meta">Para el ${fecha(o.fecha_requerida + "T12:00:00")}</div>` : ""}
      ${o.recibido_tecnico_nombre ? `<div class="meta">✓ Recibida por ${esc(o.recibido_tecnico_nombre)} · ${fechaHora(o.recibido_tecnico_at)}</div>` : ""}
      ${o.tecnico_nombre ? `<div class="meta">Técnico asignado: <strong>${esc(o.tecnico_nombre)}</strong></div>` : ""}
      ${o.tipo_plaga_reportada ? `<div class="meta">Plaga: <strong>${esc(o.tipo_plaga_reportada)}</strong></div>` : ""}
      ${o.descripcion_cliente ? `<p style="margin:10px 0 0">${esc(o.descripcion_cliente)}</p>` : ""}
    </div>

    ${typeof bloqueCertificadoOrden === "function" ? bloqueCertificadoOrden(o) : ""}

    ${o.puntos.length ? `
      <div class="kpis">
        <div class="kpi ok"><div class="n">${hechos.length}</div><div class="t">Hechas</div></div>
        <div class="kpi ${rojos.length ? "mal" : "ok"}"><div class="n">${rojos.length}</div><div class="t">Por hacer</div></div>
      </div>
      <div class="leyenda-semaforo">
        <span><i class="punto-verde"></i> Hecha</span>
        <span><i class="punto-rojo"></i> Por hacer</span>
      </div>
      ${[...porArea.entries()].sort(([a], [b]) => String(a).localeCompare(String(b), "es", { numeric: true, sensitivity: "base" })).map(([area, ps]) => `
        <div class="tarjeta">
          <h2>${esc(area)}</h2>
          <div class="semaforo">${ps.map(celda).join("")}</div>
        </div>`).join("")}` : ""}

    <div class="tarjeta">
      <h2>Mensajes</h2>
      <div class="hilo" id="sol-hilo">
        ${o.mensajes.length
          ? o.mensajes.map((m) => {
              const mio = m.usuario_id && m.usuario_id === USUARIO?.id;
              const quien = m.autor_rol === "cliente_calidad" ? "Hotel" : m.autor_rol === "tecnico_plagas" ? "Técnico" : "ASA";
              return `<div class="msg ${mio ? "mio" : ""}">
                <div class="autor">${esc(m.autor_nombre || quien)} · ${esc(quien)}</div>
                <div class="txt">${esc(m.texto)}</div>
                <div class="hora">${fechaHora(m.created_at)}</div>
              </div>`;
            }).join("")
          : `<p style="color:var(--suave);font-size:13px;margin:0">Sin mensajes. Escribe aquí cualquier indicación para el técnico o para ASA.</p>`}
      </div>
      <form id="sol-form" class="sol-enviar">
        <textarea id="sol-texto" rows="2" placeholder="Ej.: La 4312 ya está libre. La 4318 sale a las 2:00 p. m."></textarea>
        <button class="btn principal" type="submit">Enviar</button>
      </form>
    </div>`;

  $("#sol-texto").value = borrador;
  $("#sol-volver").addEventListener("click", () => vistaOrdenes(cuerpo));
  if (typeof engancharCertificadoOrden === "function") engancharCertificadoOrden(cuerpo);
  $("#sol-agregar")?.addEventListener("click", () => formularioHabitaciones(o));
  $("#sol-cancelar")?.addEventListener("click", async () => {
    const motivo = prompt("¿Por qué se cancela? (opcional)");
    if (motivo === null) return;
    try {
      await POST(`/solicitudes/${o.id}/cancelar`, { motivo });
      detalleSolicitud(cuerpo, o.id);
    } catch (e) { alert(e.message); }
  });
  $("#sol-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const texto = $("#sol-texto").value.trim();
    if (!texto) return;
    const btn = ev.target.querySelector("button");
    btn.disabled = true;
    try {
      await POST(`/solicitudes/${o.id}/mensajes`, { texto });
      $("#sol-texto").value = "";
      await detalleSolicitud(cuerpo, o.id, true);
    } catch (e) {
      alert(e.message);
      btn.disabled = false;
    }
  });
  engancharServicios(cuerpo);
  const hilo = $("#sol-hilo");
  if (hilo) hilo.scrollTop = hilo.scrollHeight;

  // Refresco automático: el hotel ve cómo se van poniendo en verde sin recargar
  if (abierta) {
    setTimeout(() => {
      if (SOL_ABIERTA_ID === id && cuerpo.isConnected && document.visibilityState === "visible" && !document.activeElement?.closest?.("#sol-form")) {
        detalleSolicitud(cuerpo, id, true).catch(() => {});
      } else if (SOL_ABIERTA_ID === id && cuerpo.isConnected) {
        setTimeout(() => detalleSolicitud(cuerpo, id, true).catch(() => {}), 30000);
      }
    }, 30000);
  }
}

// ── Formulario: lista de habitaciones ────────────────────────────────────
//
// Dos maneras de armar la lista, y se combinan: pegar/escribir los números
// ("4312, 4315, 4320-4325", tal como vienen en la hoja de ama de llaves) o
// tocarlas en la cuadrícula. Si `orden` viene, se agregan a esa solicitud.
function interpretarLista(texto) {
  const numeros = [];
  for (const trozo of String(texto || "").split(/[\s,;\/]+|\by\b/i)) {
    const t = trozo.trim().replace(/^hab\.?/i, "");
    if (!t) continue;
    const rango = t.match(/^(\d+)\s*[-–a]\s*(\d+)$/i);
    if (rango) {
      const a = Number(rango[1]), b = Number(rango[2]);
      if (b >= a && b - a <= 200) for (let n = a; n <= b; n++) numeros.push(String(n));
      else numeros.push(t);
    } else numeros.push(t);
  }
  return [...new Set(numeros)];
}

async function formularioHabitaciones(orden = null) {
  const zona = orden ? null : $("#form-zona");
  if (zona && $("#form-hab")) { zona.innerHTML = ""; return; }

  const e = await GET(`/puntos/estado?sitio_id=${PLANTA.id}&tipo=habitacion`);
  const habs = e.puntos;
  if (!habs.length) {
    alert("Esta planta no tiene habitaciones cargadas como puntos de control. Pídele a ASA que las cargue.");
    return;
  }
  const norm = (s) => String(s || "").trim().toUpperCase().replace(/^0+(?=\d)/, "");
  const porNumero = new Map();
  for (const h of habs) {
    porNumero.set(norm(h.numero_habitacion), h);
    porNumero.set(norm(h.codigo_visible), h);
  }
  const elegidas = new Set();

  const html = `
    <form class="tarjeta" id="form-hab">
      <h2>${orden ? `Agregar habitaciones a ${esc(orden.numero_orden)}` : "Enviar habitaciones al técnico"}</h2>
      <p style="margin:0 0 12px;color:var(--suave);font-size:13px">
        Escribe o pega los números (por ejemplo <strong>4312, 4315, 4320-4325</strong>) o tócalas
        en la lista de abajo. El técnico las recibe al momento y cada una se pone en verde
        cuando la termina.
      </p>
      <label class="campo">Números de habitación
        <textarea id="hab-texto" rows="2" placeholder="4312, 4315, 4320-4325"></textarea>
        <small id="hab-aviso"></small>
      </label>
      ${orden ? "" : `
      <div class="hab-modo">
        <h3>¿Cómo quieres enviarlas?</h3>
        <label class="hab-opc"><input type="radio" name="modo" value="lotes" checked />
          <div><b>Por lotes: un lote por villa</b><span>Las habitaciones marcadas de cada villa (o bloque) van juntas en su propio lote. El técnico recibe cada lote aparte y ves el avance de cada uno.</span></div></label>
        <label class="hab-opc"><input type="radio" name="modo" value="una" />
          <div><b>Todo en una sola solicitud</b><span>Todas las habitaciones juntas, como antes.</span></div></label>
        <label class="campo" id="hab-fechas-lote" style="margin:8px 0 0">Fecha de los lotes
          <select name="fechas_lote">
            <option value="misma">Todos para la misma fecha</option>
            <option value="por_dia">Un lote por día, en orden (desde la fecha de abajo)</option>
            <option value="manual">Elegir la fecha de cada lote</option>
          </select></label>
      </div>
      <div class="fila-campos">
        <label class="campo"><span id="hab-lbl-fecha">¿Para cuándo?</span>
          <input type="date" name="fecha" value="${hoyLocal()}" min="${hoyLocal()}" />
        </label>
        <label class="campo">Urgencia
          <select name="prioridad">
            <option value="normal">Normal</option>
            <option value="alta">Alta</option>
            <option value="urgente">Urgente — hay huésped esperando</option>
          </select>
        </label>
      </div>
      <label class="campo">Nota para el técnico (opcional)
        <textarea name="nota" rows="2" placeholder="Ej.: pedir la llave en ama de llaves, piso 3."></textarea>
      </label>`}
      <div class="acciones" style="margin:4px 0 10px">
        <strong id="hab-contador">0 habitaciones elegidas</strong>
        <button type="button" class="btn" id="hab-limpiar">Limpiar</button>
      </div>
      <div id="hab-grid"></div>
      <div id="hab-lotes"></div>
      <div class="acciones" style="margin:12px 0 0">
        <button type="submit" class="btn principal" id="hab-enviar">${orden ? "Agregar" : "Enviar al técnico"}</button>
        <button type="button" class="btn" id="hab-cancelar">Cancelar</button>
      </div>
    </form>`;

  let raiz;
  if (orden) {
    const capa = document.createElement("div");
    capa.className = "capa-modal";
    capa.innerHTML = `<div class="capa-caja">${html}</div>`;
    document.body.appendChild(capa);
    raiz = capa;
  } else {
    zona.innerHTML = html;
    raiz = zona;
  }
  const cerrar = () => (orden ? raiz.remove() : (raiz.innerHTML = ""));
  const q = (s) => raiz.querySelector(s);

  const porArea = new Map();
  for (const h of habs) {
    if (!porArea.has(h.area_nombre)) porArea.set(h.area_nombre, []);
    porArea.get(h.area_nombre).push(h);
  }
  const agrupDe = new Map(habs.map((h) => [h.area_nombre, h.area_agrupacion]));
  // Semáforo para enviar con control: rojo = por hacer, amarillo = no se pudo
  // (sigue pendiente), verde = ya enviada al técnico o ya hecha.
  function colorHabitacion(h) {
    if (h.en_solicitud) return { clase: "verde", marca: "📨 Enviada", titulo: `Ya enviada al técnico en ${h.en_solicitud}` };
    if (h.estado === "hecho_hoy" || h.estado === "al_dia") return { clase: "verde", marca: "✓ Hecha", titulo: h.ultima_inspeccion ? `Hecha el ${fecha(h.ultima_inspeccion)}` : "Hecha" };
    if (h.estado === "no_realizado") return { clase: "amarillo", marca: "Pendiente", titulo: textoNoSePudo(h) };
    return { clase: "rojo", marca: "", titulo: h.ultima_inspeccion ? `Por hacer · último servicio ${fecha(h.ultima_inspeccion)}` : "Por hacer · nunca revisada" };
  }
  const leyenda = `
    <div class="leyenda-semaforo">
      <span><i class="punto-rojo"></i> Por hacer</span>
      <span><i class="punto-amarillo"></i> No se pudo (pendiente)</span>
      <span><i class="punto-verde"></i> Enviada o hecha</span>
      <span><i style="background:var(--azul)"></i> Elegida para enviar</span>
    </div>`;
  const areasOrden = [...porArea.entries()].sort(([a], [b]) => String(a).localeCompare(String(b), "es", { numeric: true, sensitivity: "base" }));
  q("#hab-grid").innerHTML = leyenda + areasOrden
    .map(([area, lista], ai) => `
      <div class="grupo-hab" data-area="${ai}">
        <div class="villa-cab">
          <div class="grupo-hab-titulo">${etiquetaArea(area, agrupDe.get(area))} <span class="lote-chip" hidden></span></div>
          <div class="villa-atajos">
            <button type="button" class="prim" data-todo="${ai}" title="Todas las habitaciones de esta área que no están hechas ni enviadas">✓ Toda</button>
            <button type="button" data-rojas="${ai}" title="Solo las que están por hacer (rojas)">Solo por hacer</button>
            <button type="button" data-quitar="${ai}">Quitar</button>
          </div>
        </div>
        ${porPiso(lista).map(([piso, delPiso]) => `
        ${piso ? `<div class="sub-piso">${esc(textoPiso(piso))}</div>` : ""}
        <div class="semaforo">
          ${delPiso.map((h) => {
            const c = colorHabitacion(h);
            return `<button type="button" class="celda elegible ${c.clase}" data-id="${esc(h.id)}" title="${esc(c.titulo)}">${esc(h.numero_habitacion || h.codigo_visible)}${c.marca ? `<small>${esc(c.marca)}</small>` : ""}</button>`;
          }).join("")}
        </div>`).join("")}
      </div>`)
    .join("");

  // Lotes: cada área (villa, bloque, edificio) con habitaciones marcadas, en el orden de la lista
  const porLotes = () => !orden && raiz.querySelector('input[name="modo"]:checked')?.value !== "una";
  const lotes = () => areasOrden.map(([area, lista]) => ({ area, etiqueta: etiquetaArea(area, agrupDe.get(area)), habs: lista.filter((h) => elegidas.has(h.id)) }))
    .filter((l) => l.habs.length);
  const natural = (a, b) => String(a).localeCompare(String(b), "es", { numeric: true });
  // "201 a 206, 211, 213 a 216"
  const rangos = (habs) => {
    const ns = habs.map((h) => h.numero_habitacion || h.codigo_visible).sort(natural);
    const out = [];
    for (let i = 0; i < ns.length; i++) {
      let j = i;
      while (j + 1 < ns.length && /^\d+$/.test(ns[j]) && /^\d+$/.test(ns[j + 1]) && Number(ns[j + 1]) === Number(ns[j]) + 1) j++;
      out.push(j - i >= 2 ? `${ns[i]} a ${ns[j]}` : ns.slice(i, j + 1).join(", "));
      i = j;
    }
    return out.join(", ");
  };
  const fechaLote = (i) => {
    const base = raiz.querySelector('input[name="fecha"]')?.value || hoyLocal();
    const modo = raiz.querySelector('select[name="fechas_lote"]')?.value;
    if (modo === "manual") return raiz.querySelector(`[data-fecha-lote="${i}"]`)?.value || base;
    if (modo === "por_dia") { const d = new Date(base + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); }
    return base;
  };
  const diaCorto = (f) => { const t = new Date(f + "T12:00:00").toLocaleDateString("es-DO", { weekday: "short", day: "numeric", month: "short" }); return t.charAt(0).toUpperCase() + t.slice(1); };
  function pintar() {
    raiz.querySelectorAll(".celda.elegible").forEach((b) => b.classList.toggle("elegida", elegidas.has(b.dataset.id)));
    const ls = lotes();
    q("#hab-contador").textContent = `${elegidas.size === 1 ? "1 habitación elegida" : `${elegidas.size} habitaciones elegidas`}${ls.length > 1 ? ` en ${ls.length} áreas` : ""}`;
    const enLotes = porLotes();
    if (!orden) {
      q("#hab-fechas-lote").hidden = !enLotes;
      q("#hab-lbl-fecha").textContent = enLotes ? "Fecha (del primer lote)" : "¿Para cuándo?";
    }
    raiz.querySelectorAll(".grupo-hab[data-area]").forEach((g) => {
      const ai = Number(g.dataset.area);
      const n = areasOrden[ai][1].filter((h) => elegidas.has(h.id)).length;
      const k = ls.findIndex((l) => l.area === areasOrden[ai][0]);
      const chip = g.querySelector(".lote-chip");
      chip.hidden = !n;
      chip.textContent = enLotes ? `Lote ${k + 1} · ${n} hab.` : `${n} elegida${n === 1 ? "" : "s"}`;
      g.classList.toggle("con-lote", !!n);
    });
    const caja = q("#hab-lotes");
    const manual = raiz.querySelector('select[name="fechas_lote"]')?.value === "manual";
    // Las fechas escritas a mano se conservan al repintar
    const previas = {};
    caja.querySelectorAll("[data-fecha-lote]").forEach((x) => { previas[x.dataset.area] = x.value; });
    caja.innerHTML = enLotes && ls.length ? `
      <div class="resumen-lotes">
        <h3>📦 Se ${ls.length === 1 ? "enviará 1 lote" : `enviarán ${ls.length} lotes`}</h3>
        ${ls.map((l, i) => `
          <div class="lote">
            <span class="n">Lote ${i + 1}</span>
            <div class="d"><b>${l.etiqueta}</b><span>${l.habs.length} ${l.habs.length === 1 ? "habitación" : "habitaciones"}: ${esc(rangos(l.habs))}</span></div>
            ${manual ? `<input type="date" class="f-lote" data-fecha-lote="${i}" data-area="${esc(l.area)}" min="${hoyLocal()}" value="${esc(previas[l.area] || raiz.querySelector('input[name="fecha"]').value)}" />`
              : `<span class="f">${esc(diaCorto(fechaLote(i)))}</span>`}
          </div>`).join("")}
      </div>` : "";
    const btn = q("#hab-enviar");
    if (!btn.disabled) btn.textContent = orden ? "Agregar" : enLotes && ls.length > 1 ? `Enviar ${ls.length} lotes al técnico` : "Enviar al técnico";
  }
  raiz.querySelectorAll(".celda.elegible").forEach((b) =>
    b.addEventListener("click", () => {
      elegidas.has(b.dataset.id) ? elegidas.delete(b.dataset.id) : elegidas.add(b.dataset.id);
      pintar();
    })
  );
  q("#hab-texto").addEventListener("input", () => {
    const numeros = interpretarLista(q("#hab-texto").value);
    const noEsta = [];
    for (const n of numeros) {
      const h = porNumero.get(norm(n));
      if (h) elegidas.add(h.id);
      else noEsta.push(n);
    }
    q("#hab-aviso").innerHTML = noEsta.length
      ? `<span style="color:var(--rojo)">No existen en esta planta: ${esc(noEsta.join(", "))}</span>`
      : numeros.length ? `<span style="color:var(--verde)">Todas encontradas ✓</span>` : "";
    pintar();
  });
  const elegibles = (ai, soloRojas) => areasOrden[ai][1].filter((h) => {
    const c = colorHabitacion(h).clase;
    return soloRojas ? c === "rojo" : c !== "verde";
  });
  raiz.querySelectorAll("[data-todo]").forEach((b) => b.addEventListener("click", () => { elegibles(Number(b.dataset.todo), false).forEach((h) => elegidas.add(h.id)); pintar(); }));
  raiz.querySelectorAll("[data-rojas]").forEach((b) => b.addEventListener("click", () => { elegibles(Number(b.dataset.rojas), true).forEach((h) => elegidas.add(h.id)); pintar(); }));
  raiz.querySelectorAll("[data-quitar]").forEach((b) => b.addEventListener("click", () => { areasOrden[Number(b.dataset.quitar)][1].forEach((h) => elegidas.delete(h.id)); pintar(); }));
  raiz.querySelectorAll('input[name="modo"], select[name="fechas_lote"], input[name="fecha"]').forEach((x) => x.addEventListener("change", pintar));
  q("#hab-limpiar").addEventListener("click", () => { elegidas.clear(); q("#hab-texto").value = ""; q("#hab-aviso").innerHTML = ""; pintar(); });
  q("#hab-cancelar").addEventListener("click", cerrar);

  q("#form-hab").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!elegidas.size) { q("#hab-aviso").innerHTML = `<span style="color:var(--rojo)">Elige al menos una habitación.</span>`; return; }
    const btn = q("#hab-enviar");
    btn.disabled = true; btn.textContent = "Enviando…";
    try {
      if (orden) {
        const r = await POST(`/solicitudes/${orden.id}/puntos`, { punto_ids: [...elegidas] });
        cerrar();
        detalleSolicitud($("#cuerpo"), orden.id);
        if (r.repetidos) alert(`${r.agregados} agregadas. ${r.repetidos} ya estaban en la solicitud.`);
      } else if (porLotes() && lotes().length > 1) {
        const fd = new FormData(ev.target);
        const ls = lotes();
        const nota = (fd.get("nota") || "").trim();
        const hechas = [];
        try {
          for (let i = 0; i < ls.length; i++) {
            btn.textContent = `Enviando lote ${i + 1} de ${ls.length}…`;
            const nombre = ls[i].area || "Sin área";
            const o = await POST("/solicitudes", {
              sitio_id: PLANTA.id,
              tipo_solicitud: "habitaciones",
              punto_ids: ls[i].habs.map((h) => h.id),
              fecha_requerida: fechaLote(i),
              prioridad: fd.get("prioridad") || "normal",
              descripcion: `Lote ${i + 1} de ${ls.length} · ${nombre}${nota ? ` · ${nota}` : ""}`,
            });
            hechas.push(`${esc(o.numero_orden || "")} (${esc(nombre)})`);
          }
        } catch (e) {
          if (hechas.length) {
            AVISO_ORDEN = `Se enviaron ${hechas.length} de ${ls.length} lotes: ${hechas.join(", ")}. <strong style="color:var(--rojo)">No se pudo enviar el resto: ${esc(e.message)}</strong>. Vuelve a enviar las habitaciones que faltan.`;
            await pintarPestana();
            return;
          }
          throw e;
        }
        AVISO_ORDEN = `Listo. Enviaste <strong>${ls.length} lotes</strong> (${elegidas.size} habitaciones): ${hechas.join(", ")}. El técnico ya los ve en su teléfono.`;
        await pintarPestana();
      } else {
        const fd = new FormData(ev.target);
        const o = await POST("/solicitudes", {
          sitio_id: PLANTA.id,
          tipo_solicitud: "habitaciones",
          punto_ids: [...elegidas],
          fecha_requerida: fd.get("fecha") || null,
          prioridad: fd.get("prioridad") || "normal",
          descripcion: (fd.get("nota") || "").trim(),
        });
        AVISO_ORDEN = `Listo. Enviaste <strong>${elegidas.size}</strong> habitación(es) en la solicitud <strong>${esc(o.numero_orden || "")}</strong>. El técnico ya la ve en su teléfono.`;
        await pintarPestana();
      }
    } catch (e) {
      q("#hab-aviso").innerHTML = `<span style="color:var(--rojo)">${esc(e.message)}</span>`;
      btn.disabled = false; btn.textContent = orden ? "Agregar" : "Enviar al técnico";
    }
  });
  pintar();
  q("#hab-texto").focus();
}

function formularioReporte() {
  const zona = $("#form-zona");
  if ($("#form-reporte")) { zona.innerHTML = ""; return; }

  zona.innerHTML = `
    <form class="tarjeta" id="form-reporte">
      <h2>Reportar una plaga</h2>
      <p style="margin:0 0 14px;color:var(--suave);font-size:13px">
        Crea una orden de trabajo para ${esc(PLANTA.nombre)}. Operaciones de
        ${esc(CONFIG.EMPRESA)} la recibe y agenda la visita.
      </p>
      <label class="campo">Tipo de plaga
        <select name="tipo" required>
          <option value="">Elige una…</option>
          <option>Cucarachas</option>
          <option>Moscas</option>
          <option>Roedores</option>
          <option>Hormigas</option>
          <option>Chinches</option>
          <option>Código rosa</option>
          <option>Mosquitos</option>
          <option>Termitas</option>
          <option>Otra</option>
        </select>
      </label>
      <label class="campo" id="campo-hab" style="display:none">Número de habitación
        <input name="numero_habitacion" inputmode="numeric" placeholder="2446" />
        <small>Con chinche o código rosa se abre el protocolo de verificación de esa habitación. Si sale negativo, ASA emite el certificado.</small>
      </label>
      <label class="campo">Urgencia
        <select name="prioridad">
          <option value="normal">Normal</option>
          <option value="alta">Alta</option>
          <option value="urgente">Urgente — afecta la operación</option>
        </select>
      </label>
      <label class="campo">¿Dónde y qué se observó?
        <textarea name="descripcion" rows="3" required
          placeholder="Cocina El Faro, detrás de la cámara de refrigeración. Se ven cucarachas en el turno de la noche."></textarea>
        <small>Mientras más preciso el lugar, más rápido lo resuelve el técnico.</small>
      </label>
      <div class="acciones" style="margin:0">
        <button type="submit" class="btn principal" id="btn-enviar">Enviar reporte</button>
        <button type="button" class="btn" id="btn-cancelar">Cancelar</button>
      </div>
    </form>`;

  $("#btn-cancelar").addEventListener("click", () => (zona.innerHTML = ""));

  const tipoSel = $("#form-reporte select[name=tipo]");
  tipoSel.addEventListener("change", () => {
    const conHab = /chinche|rosa/i.test(tipoSel.value);
    $("#campo-hab").style.display = conHab ? "" : "none";
    $("#form-reporte input[name=numero_habitacion]").required = conHab;
  });

  $("#form-reporte").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const btn = $("#btn-enviar");
    btn.disabled = true; btn.textContent = "Enviando…";
    try {
      // Va por /solicitudes para que quede en la misma lista, con su hilo de
      // mensajes, igual que las listas de habitaciones.
      const orden = await POST("/solicitudes", {
        sitio_id: PLANTA.id,
        tipo_solicitud: "plaga",
        tipo_plaga: fd.get("tipo"),
        numero_habitacion: (fd.get("numero_habitacion") || "").trim() || null,
        prioridad: fd.get("prioridad"),
        descripcion: (fd.get("descripcion") || "").trim(),
      });
      AVISO_ORDEN =
        `Reporte enviado. Tu orden es <strong>${esc(orden.numero_orden || "")}</strong>. ` +
        `Puedes seguir su estado en esta misma lista.` +
        (orden.incidencia ? ` Se abrió el caso <strong>${esc(orden.incidencia.numero)}</strong> en la pestaña Chinche.` : "");
      await pintarPestana();
    } catch (e) {
      const err = document.createElement("div");
      err.className = "error";
      err.textContent = e.message;
      ev.target.appendChild(err);
      btn.disabled = false; btn.textContent = "Enviar reporte";
    }
  });
}

// ── Arranque ─────────────────────────────────────────────────────────────
async function arrancar() {
  if (!TOKEN) return pantallaLogin();

  try {
    PLANTAS = await GET("/sitios");
  } catch (e) {
    return salir(e.message);
  }

  if (!PLANTAS.length) {
    app().innerHTML = `<div class="vacio" style="padding-top:80px">
      <span class="emoji">🏨</span>
      Tu cuenta todavía no tiene hoteles asignados.<br />
      Pídele a ${esc(CONFIG.EMPRESA)} que te los asigne.
      <div style="margin-top:18px"><button class="btn" onclick="salir()">Salir</button></div>
    </div>`;
    return;
  }

  PERFIL_PORTAL = await GET("/usuarios/portal/mi-perfil").catch(() => null);

  // Si la planta guardada ya no está asignada, se cae a la primera disponible
  PLANTA = PLANTAS.find((p) => p.id === PLANTA?.id) || PLANTAS[0];
  guardarJSON("asa_portal_planta", PLANTA);

  pintarMarco();
  await pintarPestana();
}

arrancar();


// ── Documentos ───────────────────────────────────────────────────────────
//
// La carpeta que el hotel pide en cada auditoría, siempre a mano: licencias y
// permisos de ASA, manual de operaciones, protocolo de trabajo y el listado de
// productos que se aplican, cada uno con su ficha técnica y hoja de seguridad.
// ASA los sube desde el panel; aquí solo se ven y se descargan. Los enlaces
// de los archivos son temporales (1 hora): se piden al tocar el botón.
const DOC_GRUPOS = [
  ["PERMISOS Y LICENCIAS", ["licencia_ambiental", "licencia_sanitaria", "no_objecion_salud", "registro_agricultura", "regencia"]],
  ["MANUALES Y PROTOCOLOS", ["manual_operaciones", "protocolo_trabajo"]],
  ["OTROS DOCUMENTOS", ["otro"]],
];
// Las fichas técnicas y hojas de seguridad van en "Listado de productos",
// cada una con el nombre de su producto. Si alguna se subió sin producto, el
// nombre sale del archivo ("FICHA_TECNICA_FENDONA.pdf" → Fendona); la misma
// regla usa el servidor (backend/lib/productoDeArchivo.js).
const DOC_DE_PRODUCTO_P = ["ficha_tecnica", "hoja_seguridad"];
function productoDeNombreP(nombre) {
  let t = String(nombre || "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_+/g, " ");
  t = t.replace(/(hoja\s*(de\s*)?(datos\s*(de\s*)?)?seguridad|ficha\s*t[eé]cnica|\bficha\b|\bm?sds\b|\bfds\b|\bhds\b|\btds\b|\bversi[oó]n\b\s*\d*|\brev\.?\s*\d+)/gi, " ")
    .replace(/^[\s\d.\-–:)]+/, "").replace(/[\s\-–:.]+$/, "").replace(/\s{2,}/g, " ").trim();
  if (t && t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return t || "Producto";
}
const claveProductoP = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const DOC_VIG = {
  vigente: ["Vigente", "ok"], por_vencer: ["Por vencer", "aviso"],
  vencido: ["Vencido", "mal"], sin_vencimiento: ["", ""],
};

async function abrirDocumento(id, descargar) {
  // La ventana se abre antes del await para que el navegador no la bloquee.
  const ventana = window.open("", "_blank");
  try {
    const r = await GET(`/documentos/${id}/archivo${descargar ? "?descargar=1" : ""}`);
    if (ventana) ventana.location.href = r.url;
    else location.href = r.url;
  } catch (e) {
    if (ventana) ventana.close();
    alert(e.message);
  }
}

// ── Fichas técnicas: el producto que escribió el técnico abre su ficha ──────
// Se arma con lo mismo que muestra Documentos (catálogo de productos y fichas
// sueltas). Si la cuenta no ve Documentos, simplemente no hay enlaces.
let FICHAS_P = null;
async function fichasProductos() {
  if (FICHAS_P) return FICHAS_P;
  try {
    const [docs, catalogo] = await Promise.all([GET("/documentos"), GET("/documentos/productos").catch(() => [])]);
    const lista = [];
    const agregar = (nombre, d) => { const clave = claveProductoP(nombre); if (clave && d?.id) lista.push({ nombre, clave, id: d.id, primera: claveProductoP(String(nombre).split(/\s+/)[0]) }); };
    for (const p of catalogo || []) {
      const ficha = (p.documentos || []).find((d) => d.categoria === "ficha_tecnica" && d.tiene_archivo);
      if (ficha) agregar(p.nombre_comercial, ficha);
    }
    for (const d of (docs || []).filter((x) => x.categoria === "ficha_tecnica" && x.tiene_archivo && !x.producto_id)) {
      agregar(productoDeNombreP(d.archivo_nombre || d.titulo), d);
    }
    FICHAS_P = lista.sort((a, b) => b.clave.length - a.clave.length);
  } catch { FICHAS_P = []; }
  return FICHAS_P;
}
// "Temprid", "TEMPRID SC", "Temprid 75 SC" → la ficha de Temprid SC
function fichaDe(texto) {
  const c = claveProductoP(texto);
  if (c.length < 3) return null;
  const primera = claveProductoP(String(texto).trim().split(/\s+/)[0]);
  return (FICHAS_P || []).find((f) => f.clave === c)
    || (FICHAS_P || []).find((f) => c.startsWith(f.clave) || (c.length >= 4 && f.clave.startsWith(c)))
    || (primera.length >= 4 ? (FICHAS_P || []).find((f) => f.primera === primera) : null)
    || null;
}
// Texto con productos (separados por coma, "y" o "/") → HTML con enlaces
function enlazarProductos(texto) {
  return String(texto ?? "").split(/(\s*,\s*|\s+y\s+|\s*\/\s*)/).map((parte, i) => {
    if (i % 2) return esc(parte);
    const f = fichaDe(parte);
    return f ? `<a href="#" class="prod-ficha" data-ficha="${esc(f.id)}" title="Ver ficha técnica de ${esc(f.nombre)}">${esc(parte)} 📄</a>` : esc(parte);
  }).join("");
}
// Un solo manejador para todos los enlaces a ficha (servicio, cronograma, programa)
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-ficha]");
  if (!a) return;
  e.preventDefault();
  e.stopPropagation();
  abrirDocumento(a.dataset.ficha);
}, true);

function tarjetaDocumento(d) {
  const [vt, vc] = DOC_VIG[d.vigencia] || ["", ""];
  const detalle = [
    d.numero ? `No. ${esc(d.numero)}` : "",
    d.emitido_por ? esc(d.emitido_por) : "",
    d.fecha_emision ? `Emitido ${fecha(d.fecha_emision + "T12:00:00")}` : "",
    d.fecha_vencimiento ? `Vence ${fecha(d.fecha_vencimiento + "T12:00:00")}` : "",
    d.version ? esc(d.version) : "",
  ].filter(Boolean).join(" · ");
  return `
    <div class="doc-fila">
      <div class="doc-ic">📄</div>
      <div class="doc-info">
        <div class="doc-tit">${esc(d.titulo)} ${vt ? `<span class="doc-vig ${vc}">${vt}</span>` : ""}</div>
        <div class="doc-sub">${esc(d.categoria_texto)}${detalle ? " · " + detalle : ""}</div>
        ${d.descripcion ? `<div class="doc-sub">${esc(d.descripcion)}</div>` : ""}
      </div>
      ${d.tiene_archivo ? `
        <div class="doc-acc">
          <button class="btn principal" data-doc-ver="${d.id}">Ver</button>
          <button class="btn" data-doc-bajar="${d.id}">Descargar</button>
        </div>` : ""}
    </div>`;
}

async function vistaDocumentos(cuerpo) {
  const [docs, catalogo] = await Promise.all([
    GET("/documentos"),
    GET("/documentos/productos").catch(() => []),
  ]);
  const sueltos = docs.filter((d) => !d.producto_id);

  // Productos del catálogo + fichas / hojas sueltas, juntas por nombre
  const productos = new Map();
  for (const p of catalogo) productos.set(claveProductoP(p.nombre_comercial), { ...p, documentos: [...(p.documentos || [])] });
  for (const d of sueltos.filter((x) => DOC_DE_PRODUCTO_P.includes(x.categoria))) {
    const nombre = productoDeNombreP(d.archivo_nombre || d.titulo);
    const k = claveProductoP(nombre);
    if (!productos.has(k)) productos.set(k, { nombre_comercial: nombre, documentos: [] });
    productos.get(k).documentos.push(d);
  }
  const lista = [...productos.values()].sort((a, b) => a.nombre_comercial.localeCompare(b.nombre_comercial, "es"));
  const listados = sueltos.filter((d) => d.categoria === "listado_productos");

  const grupos = DOC_GRUPOS.map(([titulo, cats]) => {
    const deGrupo = sueltos.filter((d) => cats.includes(d.categoria));
    return deGrupo.length ? `
      <div class="tarjeta">
        <h2>${titulo}</h2>
        ${deGrupo.map(tarjetaDocumento).join("")}
      </div>` : "";
  }).join("");

  // Por producto, la ficha técnica y debajo su hoja de seguridad: quien
  // busca "Acugar" encuentra las dos juntas. Lo que todavía no se ha subido
  // no se menciona: aparece solo cuando se suba.
  const GRUPOS_PLAGA_P = [["rastreros", "🪳 INSECTOS RASTREROS"], ["voladores", "🦟 INSECTOS VOLADORES"], ["roedores", "🐀 ROEDORES"], ["otros", "OTROS PRODUCTOS"]];
  const conDocs = lista
    .map((p) => ({
      p,
      ficha: p.documentos.filter((d) => d.categoria === "ficha_tecnica" && d.tiene_archivo),
      hoja: p.documentos.filter((d) => d.categoria === "hoja_seguridad" && d.tiene_archivo),
    }))
    .filter((x) => x.ficha.length || x.hoja.length);
  const filaDoc = (ic, tipo, nombre, d) => `
    <div class="doc-par">
      <div class="doc-info"><div class="doc-tit">${ic} ${tipo} — ${esc(nombre)}</div></div>
      <div class="doc-acc">
        <button class="btn principal" data-doc-ver="${d.id}">Ver</button>
        <button class="btn" data-doc-bajar="${d.id}">Descargar</button>
      </div>
    </div>`;
  const bloqueProducto = ({ p, ficha, hoja }) => `
    <div class="doc-prod doc-prod-bloque" data-buscar="${esc([p.nombre_comercial, p.principio_activo, p.uso].join(" ").toLowerCase())}">
      <div class="doc-prod-nombre">🧪 ${esc(p.nombre_comercial)}${p.principio_activo ? ` <span class="doc-sub">· ${esc(p.principio_activo)}</span>` : ""}</div>
      ${ficha.map((d) => filaDoc("📘", "Ficha técnica", p.nombre_comercial, d)).join("")}
      ${hoja.map((d) => filaDoc("⚠️", "Hoja de seguridad", p.nombre_comercial, d)).join("")}
    </div>`;

  if (!sueltos.length && !lista.length) {
    cuerpo.innerHTML = `
      <div class="vacio"><span class="emoji">📁</span>
        ${esc(CONFIG.EMPRESA)} todavía no ha publicado documentos en el portal.
      </div>`;
    return;
  }

  cuerpo.innerHTML = `
    ${grupos}
    ${listados.length ? `
      <div class="tarjeta">
        <h2>LISTADO DE PRODUCTOS</h2>
        ${listados.map(tarjetaDocumento).join("")}
      </div>` : ""}
    ${conDocs.length ? `
      <div class="tarjeta">
        <h2>FICHAS TÉCNICAS Y HOJAS DE SEGURIDAD · ${conDocs.length} producto${conDocs.length === 1 ? "" : "s"}</h2>
        <p class="doc-sub" style="margin:0 0 6px">De cada producto que utilizamos: la ficha técnica y, debajo, su hoja de seguridad.</p>
        ${conDocs.length > 6 ? `<input type="search" class="doc-buscar" id="doc-buscar" placeholder="Buscar producto o ingrediente activo…" />` : ""}
        ${!conDocs.some((x) => (x.p.grupos_plaga || []).length)
          // Mientras no se haya escogido el grupo de ningún producto: una sola lista
          ? `<div class="doc-productos">${conDocs.map(bloqueProducto).join("")}</div>`
          : GRUPOS_PLAGA_P.map(([g, titulo]) => {
          // Un producto para rastreros y voladores sale en las dos secciones
          const del = conDocs.filter((x) => g === "otros" ? !(x.p.grupos_plaga || []).length : (x.p.grupos_plaga || []).includes(g));
          return del.length ? `
            <h3 class="doc-grupo-plaga">${titulo} · ${del.length}</h3>
            <div class="doc-productos">${del.map(bloqueProducto).join("")}</div>` : "";
        }).join("")}
      </div>` : ""}
    <p style="color:var(--suave);font-size:12.5px;text-align:center">
      Documentos publicados por ${esc(CONFIG.EMPRESA)}. Si necesitas uno que no aparece, pídelo en Solicitudes.
    </p>`;

  $$("[data-doc-ver]", cuerpo).forEach((b) => b.addEventListener("click", () => abrirDocumento(b.dataset.docVer, false)));
  $$("[data-doc-bajar]", cuerpo).forEach((b) => b.addEventListener("click", () => abrirDocumento(b.dataset.docBajar, true)));
  $("#doc-buscar")?.addEventListener("input", (e) => {
    const t = e.target.value.toLowerCase().trim();
    $$(".doc-productos .doc-prod").forEach((f) => { f.style.display = !t || f.dataset.buscar.includes(t) ? "" : "none"; });
  });
}
