// areas.js — Portal del hotel: pestaña Historial
//
// Una sola barra de filtros (área, desde, hasta) para todo lo de abajo.
// Lo que pide un auditor: "muéstrame la última fumigación del buffet cocina
// central". Se elige el área y salen, en una sola pantalla:
//   · el último servicio (o la última fumigación) con lo que hizo el técnico y
//     sus fotos, para abrirlo o imprimirlo con las evidencias;
//   · lo próximo programado en el cronograma para esa área;
//   · las plagas encontradas en el rango de fechas (al tocar una, dónde);
//   · todos los servicios del rango, por día.
// Sin área elegida, una tabla con cada área: su último servicio y lo próximo.
//
// Se carga antes de app.js; usa sus utilidades (GET, esc, fecha, PLANTA…) en
// tiempo de ejecución, y fechaRDp / horaRDp / masDiasP de extras.js.

let AREA_P = { area: "", desde: null, hasta: null, equipo: "", tipoRec: "", tipoRecNombre: "" };
let TIPOS_EQ_P = [];   // tipos del filtro "Tratamientos"
// El tipo de punto elegido (por "Tratamientos" o tocando una fila del recuento)
const tipoElegidoP = () => AREA_P.equipo
  ? (TIPOS_EQ_P.find((t) => t.id === AREA_P.equipo)?.nombre || "")
  : AREA_P.tipoRec ? AREA_P.tipoRecNombre : "";

// Tipos de punto o servicios del cronograma que son una fumigación / aplicación
const ES_FUMIGACION = /fumig|aplicaci|asperj|aspers|nebuliz|termonebul|tratamiento|desinsect|roci/;
const normP = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

// ¿Esta fila del cronograma es para esta área? El cronograma no guarda el área:
// se busca su nombre en las notas y el título (coincideArea, en extras.js).
const cronoDelArea = (f, area) => coincideArea(f.notas, area.nombre) || coincideArea(f.titulo, area.nombre);

const esFumigacionInsp = (i) => ES_FUMIGACION.test(normP(i.asa_puntos_control?.asa_tipos_punto?.nombre));
const esFumigacionCrono = (f) => ES_FUMIGACION.test(normP(`${f.tipo} ${f.titulo} ${f.notas || ""}`));
const tituloPunto = (i) => {
  const p = i.asa_puntos_control || {};
  return p.numero_habitacion ? `Habitación ${p.numero_habitacion}` : p.nombre || p.codigo_visible || "Punto";
};
const fechaHoraCrono = (f) =>
  `${fecha(fechaRDp(f.fecha_inicio))} · ${horaRDp(f.fecha_inicio)}${f.fecha_fin ? `–${horaRDp(f.fecha_fin)}` : ""}`;

async function vistaHistorial(cuerpo) {
  const hoy = hoyLocal();
  if (!AREA_P.desde) { AREA_P.desde = masDiasP(hoy, -29); AREA_P.hasta = hoy; }
  const [areas, eq] = await Promise.all([
    GET(`/sitios/${PLANTA.id}/areas`),
    GET(`/puntos/equipos?sitio_id=${PLANTA.id}`).catch(() => null),
  ]);
  const tiposEquipo = ordenarEquipos(eq?.tipos?.length ? eq.tipos : await tiposEquipoRespaldo());
  if (AREA_P.area && !areas.some((a) => a.id === AREA_P.area)) AREA_P.area = "";
  if (AREA_P.equipo && !tiposEquipo.some((e) => e.id === AREA_P.equipo)) AREA_P.equipo = "";
  TIPOS_EQ_P = tiposEquipo;

  cuerpo.innerHTML = `
    <div class="tarjeta">
      <div class="ar-filtros">
        <label>Área
          <select class="btn" id="ar-area">
            <option value="">Todas las áreas</option>
            ${areas.map((a) => `<option value="${esc(a.id)}"${a.id === AREA_P.area ? " selected" : ""}>${esc(a.nombre)}</option>`).join("")}
          </select>
        </label>
        ${tiposEquipo.length ? `<label>Tratamientos
          <select class="btn" id="ar-equipo">
            <option value="">—</option>
            ${tiposEquipo.map((e) => `<option value="${esc(e.id)}"${e.id === AREA_P.equipo ? " selected" : ""}>${esc(`${e.icono ? e.icono + " " : ""}${e.nombre}`)} (${e.total})</option>`).join("")}
          </select>
        </label>` : ""}
        <label>Desde <input type="date" class="btn" id="ar-desde" value="${esc(AREA_P.desde)}" max="${hoy}" /></label>
        <label>Hasta <input type="date" class="btn" id="ar-hasta" value="${esc(AREA_P.hasta)}" max="${hoy}" /></label>
        <label>Período
          <select class="btn" id="ar-rango">
            <option value="">Escoger…</option>
            <option value="7">Últimos 7 días</option>
            <option value="30">Últimos 30 días</option>
            <option value="90">Últimos 90 días</option>
            <option value="365">Último año</option>
            <option value="mes">Este mes</option>
            <option value="mes-1">Mes pasado</option>
          </select>
        </label>
      </div>
      <div class="ar-acciones">
        <button class="btn principal" id="ar-imprimir">🖨 Imprimir</button>
        <button class="btn" id="btn-pdf">Reporte de auditoría (PDF)</button>
        <button class="btn" id="btn-pdf-pend">Reporte de no realizados</button>
      </div>
    </div>
    <div id="ar-cuerpo"><div class="cargando">Cargando…</div></div>`;

  const recargar = () => {
    AREA_P.area = $("#ar-area").value;
    const eq = $("#ar-equipo")?.value || "";
    if (eq !== AREA_P.equipo) { AREA_P.tipoRec = ""; AREA_P.tipoRecNombre = ""; }
    AREA_P.equipo = eq;
    AREA_P.desde = $("#ar-desde").value || AREA_P.desde;
    AREA_P.hasta = $("#ar-hasta").value || AREA_P.hasta;
    if (AREA_P.hasta < AREA_P.desde) [AREA_P.desde, AREA_P.hasta] = [AREA_P.hasta, AREA_P.desde];
    cargarArea(areas);
  };
  ["#ar-area", "#ar-equipo", "#ar-desde", "#ar-hasta"].forEach((s) => $(s)?.addEventListener("change", recargar));
  $("#ar-rango").addEventListener("change", (e) => {
    const v = e.target.value;
    if (!v) return;
    if (v === "mes" || v === "mes-1") {
      let [y, m] = hoy.split("-").map(Number);
      if (v === "mes-1") { m--; if (!m) { m = 12; y--; } }
      const ini = `${y}-${String(m).padStart(2, "0")}-01`;
      const fin = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      $("#ar-desde").value = ini;
      $("#ar-hasta").value = fin < hoy ? fin : hoy;
    } else {
      $("#ar-desde").value = masDiasP(hoy, -(Number(v) - 1));
      $("#ar-hasta").value = hoy;
    }
    recargar();
  });
  $("#ar-imprimir").addEventListener("click", () => imprimirAreaP(areas));
  $("#btn-pdf").addEventListener("click", () => descargarReportePdf());
  $("#btn-pdf-pend").addEventListener("click", () => descargarReportePdf("pendientes"));
  await cargarArea(areas);
}

// Todo lo que muestra la pestaña, también lo usa la impresión.
let DATOS_AREA_P = null;

async function cargarArea(areas) {
  const caja = $("#ar-cuerpo");
  caja.innerHTML = `<div class="cargando">Cargando…</div>`;
  const area = areas.find((a) => a.id === AREA_P.area) || null;
  const hoy = hoyLocal();
  const q = (extra) => new URLSearchParams({ sitio_id: PLANTA.id, ...(area ? { area_id: area.id } : {}), ...extra });

  let recientes, servicios, crono, hallazgos, recuento;
  try {
    [recientes, servicios, crono, hallazgos, recuento] = await Promise.all([
      // Lo último de cada área (o de esta), sin límite de fechas: el auditor pide
      // "la última", aunque haya sido antes del rango elegido.
      GET(`/inspecciones?${q({ limite: area ? 300 : 1000 })}`),
      GET(`/inspecciones?${q({ desde: AREA_P.desde, hasta: AREA_P.hasta, limite: 1000 })}`),
      GET(`/cronograma?sitio_id=${PLANTA.id}&desde=${hoy}&hasta=${masDiasP(hoy, 180)}`).catch(() => ({ filas: [] })),
      GET(`/hallazgos?sitio_id=${PLANTA.id}`).catch(() => []),
      // Recuento por tipo de punto (servidor 2.8.6 o mayor; si no, no se muestra)
      GET(`/puntos/recuento?${q({ desde: AREA_P.desde, hasta: AREA_P.hasta })}`).catch(() => null),
    ]);
  } catch (e) {
    caja.innerHTML = `<div class="error">${esc(e.message)}</div>`;
    return;
  }
  const hechas = (l) => (Array.isArray(l) ? l : l.inspecciones || []).filter((i) => !i.motivo_no_realizado);
  recientes = hechas(recientes);
  servicios = Array.isArray(servicios) ? servicios : servicios.inspecciones || [];
  // Con un tipo elegido (Aperturas, Habitaciones…) todo lo de abajo es solo de ese tipo
  const tipoSel = tipoElegidoP();
  const delTipo = (i) => !tipoSel || (i.asa_puntos_control?.asa_tipos_punto?.nombre || "") === tipoSel;
  servicios = servicios.filter(delTipo);
  recientes = recientes.filter(delTipo);
  const proximos = (crono.filas || []).filter((f) => f.estado === "pendiente" || f.estado === "reprogramado");

  DATOS_AREA_P = { area, servicios, proximos, recientes, areas, recuento, tipoSel, hallazgos: Array.isArray(hallazgos) ? hallazgos : hallazgos?.hallazgos || [] };
  const bImp = $("#ar-imprimir");
  if (bImp) bImp.textContent = tipoSel ? `🖨 Imprimir ${tipoSel}` : "🖨 Imprimir";

  caja.innerHTML = area
    ? await htmlUnaArea(area, recientes, proximos)
    : htmlTodasLasAreas(areas, recientes, proximos);
  caja.insertAdjacentHTML("afterbegin", htmlHallazgosPorCorregir(hallazgos, area));
  // Equipo elegido (lámparas, dispensadores…): todo lo que se les hizo
  if (AREA_P.equipo) {
    caja.insertAdjacentHTML("afterbegin", `<div id="ar-equipos"><div class="tarjeta"><div class="cargando">Cargando tratamientos…</div></div></div>`);
    pintarEquiposEstrategia($("#ar-equipos", caja), area);
  }
  caja.insertAdjacentHTML("afterbegin", htmlRecuentoP(recuento, tipoSel));
  caja.insertAdjacentHTML("beforeend", `<div id="pl-estadisticas"></div>` + htmlServiciosRango(servicios));
  // Tocar un tipo del recuento: todo se filtra a ese tipo
  $$("[data-rec-tipo]", caja).forEach((tr) => tr.addEventListener("click", () => {
    const id = tr.dataset.recTipo, nombre = tr.dataset.recNombre;
    if (TIPOS_EQ_P.some((t) => t.id === id)) { AREA_P.equipo = id; AREA_P.tipoRec = ""; AREA_P.tipoRecNombre = ""; }
    else { AREA_P.equipo = ""; AREA_P.tipoRec = id; AREA_P.tipoRecNombre = nombre; }
    if ($("#ar-equipo")) $("#ar-equipo").value = AREA_P.equipo;
    cargarArea(areas);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }));
  $("#rec-todos", caja)?.addEventListener("click", () => {
    AREA_P.equipo = ""; AREA_P.tipoRec = ""; AREA_P.tipoRecNombre = "";
    if ($("#ar-equipo")) $("#ar-equipo").value = "";
    cargarArea(areas);
  });

  engancharServicios(caja);
  $("#ar-hall-cab", caja)?.addEventListener("click", () => {
    const lista = $("#ar-hall-lista", caja);
    lista.hidden = !lista.hidden;
    $("#ar-hall-cab", caja).classList.toggle("abierto", !lista.hidden);
  });
  $$("[data-ir-area]", caja).forEach((b) => b.addEventListener("click", (ev) => {
    ev.stopPropagation();
    $("#ar-area").value = b.dataset.irArea;
    $("#ar-area").dispatchEvent(new Event("change"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }));
  $("#ar-evidencias", caja)?.addEventListener("click", () => imprimirEvidenciasP(DATOS_AREA_P.ultimoDia || []));
  // Las plagas, con la misma área y fechas (plagas.js). Tocar una plaga
  // despliega dónde se encontró.
  await montarEstadisticasPlagas($("#pl-estadisticas", caja), { desde: AREA_P.desde, hasta: AREA_P.hasta, area_id: area?.id }).catch(() => {});
}

// Los tipos de equipo cuando el servidor todavía no tiene /puntos/equipos
// (versión vieja en Railway): se sacan de /puntos/estado, que siempre estuvo.
async function tiposEquipoRespaldo() {
  try {
    const r = await GET(`/puntos/estado?sitio_id=${PLANTA.id}`);
    return (r.tipos || [])
      .filter((t) => !/habitaci/i.test(`${t.nombre} ${t.codigo}`))
      .map((t) => ({ id: `codigo:${t.codigo}`, nombre: t.nombre || t.codigo, icono: t.icono, total: t.total }));
  } catch { return []; }
}
// Primero lo que más se consulta: lámparas, dispensadores, cebaderos, registros
const ORDEN_EQUIPOS = [/l[aá]mpara|mosca/i, /dispens|aerosol/i, /cebader|roedor|rata/i, /registro|c[aá]rcamo/i];
const ordenarEquipos = (lista) => [...(lista || [])].sort((a, b) => {
  const r = (t) => { const i = ORDEN_EQUIPOS.findIndex((x) => x.test(t.nombre || "")); return i < 0 ? 99 : i; };
  return r(a) - r(b) || String(a.nombre).localeCompare(String(b.nombre), "es");
});

// ── Equipos (lámparas para moscas, dispensadores de aerosol…) ──────────
// Del tipo elegido: resumen del período (servicios, cambios, capturas) y dos
// vistas. "Todos los servicios": todo lo que se hizo, del más nuevo al más
// viejo. "Por equipo": cada equipo con su último cambio y su historial. Cada
// servicio dice si hubo cambio, qué capturó (moscas…), estado, nivel, técnico y
// fotos, y abre su ficha.
let EQ_VISTA = "todos";
let EQ_ABIERTO = null;
async function pintarEquiposEstrategia(caja, area) {
  let d;
  try {
    if (String(AREA_P.equipo).startsWith("codigo:")) throw Object.assign(new Error("viejo"), { status: 404 });
    d = await GET(`/puntos/equipos?${new URLSearchParams({ sitio_id: PLANTA.id, tipo_id: AREA_P.equipo, desde: AREA_P.desde, hasta: AREA_P.hasta })}`);
  } catch (e) {
    caja.innerHTML = `<div class="tarjeta"><div class="error">${/404|viejo|uuid|no encontrad|not found/i.test(`${e.status} ${e.message}`)
      ? "El servidor todavía no tiene esta función. En Railway hay que desplegar la última versión (2.4.5 o mayor) y volver a abrir el Historial."
      : esc(e.message)}</div></div>`;
    return;
  }
  const equipos = (d.puntos || []).filter((p) => !area || p.area_id === area.id);
  if (DATOS_AREA_P) DATOS_AREA_P.equipos = equipos;
  const fCorta = (f) => (f ? fecha(String(f).slice(0, 10)) : "");
  const servicios = equipos.flatMap((p) => p.servicios.map((x) => ({ ...x, equipo: p })))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  const hechos = servicios.filter((x) => !x.no_realizado).length;
  const cambios = servicios.filter((x) => x.cambio).length;
  const capt = {};
  for (const x of servicios) for (const c of x.capturas || []) capt[c.plaga] = (capt[c.plaga] || 0) + c.cantidad;
  const capturasTxt = Object.entries(capt).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p}: ${n}`).join(" · ");
  const sinServicio = equipos.filter((p) => !p.ultimo_servicio).length;

  const filaServ = (x, conEquipo) => `
    <div class="registro clicable" data-insp="${esc(x.id)}">
      <div class="cab">
        <div>
          <div class="punto">${conEquipo ? `${esc(x.equipo.codigo)} <span class="eq-area">· ${esc(x.equipo.area)}</span>` : esc(fCorta(x.fecha_local || x.fecha))}
            ${x.no_realizado ? `<span class="marca nopudo">No realizado</span>` : x.cambio ? `<span class="marca ok">🔄 Cambio</span>` : `<span class="marca neutra">Revisión</span>`}</div>
          ${x.cambio ? `<div class="meta eq-cambio">${esc(x.cambio.join(" · "))}</div>` : ""}
          ${x.capturas?.length ? `<div class="meta eq-capt">🪰 ${esc(x.capturas.map((c) => `${c.plaga}: ${c.cantidad}`).join(" · "))}</div>` : ""}
          <div class="meta">${esc([ESTADO_TEXTO[x.estado_punto] || x.estado_punto, x.nivel_actividad && x.nivel_actividad !== "ninguna" ? NIVEL_TEXTO[x.nivel_actividad] : null, x.tecnico].filter(Boolean).join(" · "))}</div>
          ${x.notas ? `<div class="meta">${esc(x.notas)}</div>` : ""}
        </div>
        <div class="fecha">${conEquipo ? `${esc(fCorta(x.fecha_local || x.fecha))}<br>` : ""}${esc(horaCorta(x.fecha))}${x.fotos ? `<div class="marca neutra" style="margin-top:4px">${x.fotos} fotos</div>` : ""}</div>
      </div>
    </div>`;

  caja.innerHTML = `
    <div class="tarjeta">
      <h2>${esc(`${d.tipo?.icono ? d.tipo.icono + " " : ""}${d.tipo?.nombre || "Tratamientos"}`)}${area ? ` · ${esc(area.nombre)}` : ""}</h2>
      <p class="pl-nota">Del ${esc(fecha(AREA_P.desde))} al ${esc(fecha(AREA_P.hasta))}.</p>
      <div class="kpis eq-kpis">
        <div class="kpi"><div class="n">${equipos.length}</div><div class="t">Puntos</div></div>
        <div class="kpi ok"><div class="n">${hechos}</div><div class="t">Servicios hechos</div></div>
        <div class="kpi"><div class="n">${cambios}</div><div class="t">Cambios</div></div>
        <div class="kpi${sinServicio ? " mal" : ""}"><div class="n">${sinServicio}</div><div class="t">Sin servicio en el período</div></div>
      </div>
      ${capturasTxt ? `<p class="eq-capt-total">Capturado en el período: <strong>${esc(capturasTxt)}</strong></p>` : ""}
      <div class="eq-vistas">
        <button type="button" class="btn${EQ_VISTA === "todos" ? " principal" : ""}" data-eq-vista="todos">Todos los servicios (${servicios.length})</button>
        <button type="button" class="btn${EQ_VISTA === "equipo" ? " principal" : ""}" data-eq-vista="equipo">Por punto (${equipos.length})</button>
      </div>
      <div id="eq-contenido">
        ${EQ_VISTA === "todos"
          ? (servicios.length ? servicios.map((x) => filaServ(x, true)).join("") : `<div class="vacio">No se hicieron servicios de este tratamiento en el período.</div>`)
          : (equipos.length ? equipos.map((p) => `
            <div class="eq-item${EQ_ABIERTO === p.id ? " abierto" : ""}" data-eq="${esc(p.id)}">
              <div class="registro clicable eq-cab">
                <div class="cab">
                  <div>
                    <div class="punto">${esc(p.codigo)}</div>
                    <div class="meta">${esc([p.nombre !== p.codigo ? p.nombre : null, p.area].filter(Boolean).join(" · "))}</div>
                    <div class="meta">${p.ultimo_servicio ? `Último servicio: ${esc(fCorta(p.ultimo_servicio))} · ${p.servicios.length} en el período` : "Sin servicios en el período"}</div>
                  </div>
                  <div class="fecha">${p.ultimo_cambio
                    ? `<div class="marca ok">🔄 Cambio: ${esc(fCorta(p.ultimo_cambio))}</div>${p.total_cambios > 1 ? `<div class="meta" style="margin-top:4px">${p.total_cambios} cambios</div>` : ""}`
                    : `<div class="marca alerta">Sin cambio</div>`}</div>
                </div>
              </div>
              <div class="eq-hist" ${EQ_ABIERTO === p.id ? "" : "hidden"}>
                ${p.servicios.length ? p.servicios.map((x) => filaServ({ ...x, equipo: p }, false)).join("") : `<div class="vacio">Sin servicios en el período.</div>`}
              </div>
            </div>`).join("") : `<div class="vacio">No hay puntos de este tratamiento${area ? " en esta área" : ""}.</div>`)}
      </div>
    </div>`;

  $$("[data-eq-vista]", caja).forEach((b) => b.addEventListener("click", () => { EQ_VISTA = b.dataset.eqVista; pintarEquiposEstrategia(caja, area); }));
  $$(".eq-item", caja).forEach((item) => $(".eq-cab", item).addEventListener("click", () => {
    const h = $(".eq-hist", item);
    const abrir = h.hidden;
    $$(".eq-item", caja).forEach((x) => { x.classList.remove("abierto"); $(".eq-hist", x).hidden = true; });
    h.hidden = !abrir; item.classList.toggle("abierto", abrir);
    EQ_ABIERTO = abrir ? item.dataset.eq : null;
  }));
  engancharServicios(caja);   // solo los servicios tienen data-insp: abren su ficha
}

// ── Recuento del período por tipo de punto ──────────────────────────────
// Como la tabla del recuento de ASA: puntos del hotel, realizados, servicios,
// no se pudo, sin servicio y % de cumplimiento, con el total abajo. Con un
// tipo elegido, solo esa fila.
const iconoTipoP = (n) => {
  const t = String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /habitaci/.test(t) ? "🛏" : /registro/.test(t) ? "🕳" : /apertura/.test(t) ? "🚪" : /profund/.test(t) ? "🌙"
    : /cebader|roedor/.test(t) ? "🐀" : /lampara|mosca/.test(t) ? "💡" : /dispens|aerosol/.test(t) ? "🧴" : /office|carrito/.test(t) ? "🛒" : "📍";
};
const claseCumpP = (p) => (p >= 80 ? "ok" : p >= 50 ? "med" : "mal");
function filasRecuentoP(rec, tipoSel, impresion) {
  const filas = (rec?.tipos || []).filter((t) => !tipoSel || t.nombre === tipoSel);
  const fila = (t, total) => `
    <tr${total ? ' class="tot"' : impresion ? "" : ` class="clicable" data-rec-tipo="${esc(t.tipo_id)}" data-rec-nombre="${esc(t.nombre)}" title="Ver solo ${esc(t.nombre)}"`}>
      <td>${total ? "Total" : `${t.icono || iconoTipoP(t.nombre)} ${esc(t.nombre)}`}</td>
      <td>${t.puntos.toLocaleString("es-DO")}</td><td>${t.realizados.toLocaleString("es-DO")}</td><td>${t.servicios.toLocaleString("es-DO")}</td>
      <td>${t.no_realizados}</td><td class="${t.sin_servicio && t.realizados === 0 ? "cero" : ""}">${t.sin_servicio.toLocaleString("es-DO")}</td>
      <td><span class="rec-pct ${claseCumpP(t.cumplimiento)}">${t.cumplimiento}%</span>${total || impresion ? "" : `<div class="rec-barra"><span style="width:${t.cumplimiento}%"></span></div>`}</td>
      <td>${total ? "" : t.ultimo ? esc(fecha(t.ultimo)) : "—"}</td>
    </tr>`;
  return `<table class="rec-t">
    <thead><tr><th>Tipo de punto</th><th>Puntos</th><th>Realizados</th><th>Servicios</th><th>No se pudo</th><th>Sin servicio</th><th>Cumplimiento</th><th>Último</th></tr></thead>
    <tbody>${filas.map((t) => fila(t)).join("")}${!tipoSel && filas.length > 1 ? fila(rec.total, true) : ""}</tbody></table>`;
}
function htmlRecuentoP(rec, tipoSel) {
  if (!rec?.tipos?.length) return "";
  return `
    <div class="tarjeta">
      <div class="pl-cab"><h2>📊 Recuento del ${esc(fecha(AREA_P.desde))} al ${esc(fecha(AREA_P.hasta))}${DATOS_AREA_P?.area ? ` · ${esc(DATOS_AREA_P.area.nombre)}` : ""}</h2>
        ${tipoSel ? `<button type="button" class="btn" id="rec-todos">Ver todos los tipos</button>` : ""}</div>
      <p class="pl-nota">${tipoSel ? `Mostrando solo <strong>${esc(tipoSel)}</strong>: el recuento, sus puntos y sus servicios.`
        : "Cuántos puntos de cada tipo tiene el hotel, cuántos se trabajaron en el período y cuántos faltan. Toca un tipo para ver solo lo suyo."}</p>
      <div class="pl-tabla-scroll">${filasRecuentoP(rec, tipoSel, false)}</div>
    </div>`;
}

// ── Hallazgos por corregir ───────────────────────────────────────────────
// El mismo número que sale en el reporte PDF ("Hallazgos por corregir"). Al
// tocarlo se despliega cuáles son; cada uno abre el servicio donde se reportó,
// con lo que vio el técnico y sus fotos.
const SEVERIDAD_P = { critica: ["Crítica", "mal"], alta: ["Alta", "alerta"], media: ["Media", "neutra"], baja: ["Baja", "neutra"] };
function htmlHallazgosPorCorregir(lista, area) {
  const todos = (Array.isArray(lista) ? lista : lista?.hallazgos || [])
    .filter((h) => h.estado === "abierto" || h.estado === "en_proceso")
    .filter((h) => !area || h.area_id === area.id);
  if (!todos.length) return "";
  return `
    <div class="tarjeta ar-hall">
      <button type="button" class="ar-hall-cab" id="ar-hall-cab">
        <span>⚠️ <strong>${todos.length}</strong> hallazgo${todos.length === 1 ? "" : "s"} por corregir${area ? ` · ${esc(area.nombre)}` : ""}</span>
        <span class="ar-hall-ver">Ver cuál${todos.length === 1 ? "" : "es"} ▾</span>
      </button>
      <div id="ar-hall-lista" hidden>
        ${todos.map((h) => {
          const [sev, cls] = SEVERIDAD_P[h.severidad] || [h.severidad || "Media", "neutra"];
          return `
          <div class="registro${h.inspeccion_id ? " clicable" : ""}"${h.inspeccion_id ? ` data-insp="${esc(h.inspeccion_id)}"` : ""}>
            <div class="cab">
              <div>
                <div class="punto">${esc(h.titulo || "Hallazgo")} <span class="marca ${cls}">${esc(sev)}</span></div>
                ${h.descripcion && h.descripcion !== h.titulo ? `<div class="meta">${esc(h.descripcion)}</div>` : ""}
                <div class="meta">${esc([h.asa_puntos_control?.codigo_visible, h.asa_areas?.nombre, h.responsable === "asa" ? "Lo corrige ASA" : "Lo corrige el hotel", h.estado === "en_proceso" ? "En proceso" : "Por corregir"].filter(Boolean).join(" · "))}</div>
                ${h.fecha_limite ? `<div class="meta">Fecha límite: ${esc(fecha(h.fecha_limite))}</div>` : ""}
              </div>
              <div class="fecha">${esc(fecha(h.fecha_reporte || h.created_at))}
                ${h.inspeccion_id ? `<div class="marca neutra" style="margin-top:4px">ver evidencia</div>` : ""}</div>
            </div>
          </div>`;
        }).join("")}
      </div>
    </div>`;
}

// ── Un área: último servicio / última fumigación y lo próximo ─────────────
async function htmlUnaArea(area, recientes, proximos) {
  const fumig = recientes.find(esFumigacionInsp);
  const ultima = fumig || recientes[0];
  let delDia = [];
  if (ultima) {
    const dia = String(ultima.fecha_local || ultima.fecha).slice(0, 10);
    const r = await GET(`/inspecciones?sitio_id=${PLANTA.id}&area_id=${area.id}&desde=${dia}&hasta=${dia}&limite=1000`).catch(() => []);
    delDia = (Array.isArray(r) ? r : []).filter((i) => !i.motivo_no_realizado);
    if (fumig) delDia = delDia.filter(esFumigacionInsp);
    if (!delDia.length) delDia = [ultima];
  }
  DATOS_AREA_P.ultimoDia = delDia;
  DATOS_AREA_P.ultimaEsFumigacion = !!fumig;

  const delArea = proximos.filter((f) => cronoDelArea(f, area));
  const lista = delArea.length ? delArea : proximos;
  const fotos = (i) => (Array.isArray(i.fotos) ? i.fotos.length : 0);

  return `
    <div class="tarjeta">
      <div class="pl-cab">
        <h2>${fumig ? "🧪 Última aplicación" : "🕘 Último servicio"} · ${esc(area.nombre)}</h2>
        ${delDia.length ? `<button class="btn principal" id="ar-evidencias">🖨 Imprimir con evidencias</button>` : ""}
      </div>
      ${ultima ? `
        <p class="pl-nota">${esc(fecha(String(ultima.fecha_local || ultima.fecha).slice(0, 10)))} · ${delDia.length} ${delDia.length === 1 ? "registro" : "registros"} del técnico.</p>
        ${delDia.map((i) => `
          <div class="registro clicable" data-insp="${esc(i.id)}">
            <div class="cab">
              <div>
                <div class="punto">${esc(tituloPunto(i))}
                  <span class="marca ${i.nivel_actividad && i.nivel_actividad !== "ninguna" ? "alerta" : "ok"}">${esc(i.nivel_actividad && i.nivel_actividad !== "ninguna" ? NIVEL_TEXTO[i.nivel_actividad] : "Conforme")}</span>
                </div>
                <div class="meta">${esc([i.asa_puntos_control?.asa_tipos_punto?.nombre, i.asa_empleados?.nombre_completo].filter(Boolean).join(" · "))}</div>
                ${i.notas ? `<div class="meta">${esc(i.notas)}</div>` : ""}
              </div>
              <div class="fecha">${esc(horaCorta(i.fecha))}
                ${fotos(i) ? `<div class="marca neutra" style="margin-top:4px">${fotos(i)} fotos</div>` : ""}</div>
            </div>
          </div>`).join("")}`
      : `<div class="vacio">Todavía no hay servicios registrados en esta área.</div>`}
    </div>

    <div class="tarjeta">
      <h2>📅 Próximo programado ${delArea.length ? `· ${esc(area.nombre)}` : "en el hotel"}</h2>
      ${!delArea.length && proximos.length ? `<p class="pl-nota">El cronograma no menciona esta área por su nombre. Estos son los próximos servicios programados del hotel.</p>` : ""}
      ${lista.length ? htmlListaCrono(lista.slice(0, 8)) : `<div class="vacio">No hay servicios programados en los próximos 6 meses.</div>`}
    </div>`;
}

function htmlListaCrono(filas) {
  return filas.map((f, n) => `
    <div class="registro${n === 0 ? " ar-proximo" : ""}">
      <div class="cab">
        <div>
          <div class="punto">${esc(nombreServicioCr(f))}
            ${esFumigacionCrono(f) ? `<span class="marca alerta">aplicación</span>` : ""}
            ${f.estado === "reprogramado" ? `<span class="marca neutra">reprogramado</span>` : ""}</div>
          ${detalleServicioCr(f) ? `<div class="meta">${esc(detalleServicioCr(f))}</div>` : ""}
        </div>
        <div class="fecha">${esc(fechaHoraCrono(f))}</div>
      </div>
    </div>`).join("");
}

// ── Todas las áreas: una fila por área ───────────────────────────────────
function htmlTodasLasAreas(areas, recientes, proximos) {
  const ultimoDe = new Map(), fumigDe = new Map();
  for (const i of recientes) {
    if (!ultimoDe.has(i.area_id)) ultimoDe.set(i.area_id, i);
    if (!fumigDe.has(i.area_id) && esFumigacionInsp(i)) fumigDe.set(i.area_id, i);
  }
  const dia = (i) => (i ? fecha(String(i.fecha_local || i.fecha).slice(0, 10)) : "—");
  return `
    <details class="tarjeta ar-plegable">
      <summary><h2>🗂 Áreas del hotel (${areas.length}) · último servicio y próxima aplicación</h2></summary>
      <p class="pl-nota">Toca un área para ver su última aplicación con evidencias.</p>
      <div class="pl-tabla-scroll">
        <table class="pl-tabla ar-tabla">
          <thead><tr><th>Área</th><th>Último servicio</th><th>Última aplicación</th><th>Próximo programado</th></tr></thead>
          <tbody>
            ${areas.map((a) => {
              const prox = proximos.find((f) => cronoDelArea(f, a));
              return `<tr class="clicable" data-ir-area="${esc(a.id)}">
                <td><strong>${esc(a.nombre)}</strong></td>
                <td>${esc(dia(ultimoDe.get(a.id)))}</td>
                <td>${esc(dia(fumigDe.get(a.id)))}</td>
                <td>${prox ? esc(fechaHoraCrono(prox)) : "—"}</td></tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    </details>`;
}

// Habitación o punto, área y fecha de cada registro de una plaga. También la
// usa Historial (plagas.js).
function tablaDondePlaga(lista, plaga) {
  if (!lista.length) return `<p class="pl-nota">Sin registros de ${esc(plaga)}.</p>`;
  const porArea = {};
  for (const x of lista) porArea[x.area] = (porArea[x.area] || 0) + x.cantidad;
  return `
    <h3 class="pl-sub">Dónde se encontró: ${esc(plaga)}</h3>
    <p class="pl-nota">${Object.entries(porArea).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${esc(a)}: <strong>${n}</strong>`).join(" · ")}</p>
    <div class="pl-tabla-scroll"><table class="pl-tabla">
      <thead><tr><th>Habitación / punto</th><th>Área</th><th>Fecha</th><th>Cant.</th></tr></thead>
      <tbody>${lista.slice(0, 300).map((x) => `
        <tr class="clicable"${x.inspeccion_id ? ` data-insp="${esc(x.inspeccion_id)}"` : ""}>
          <td>${esc(x.punto)}</td><td>${esc(x.area)}</td><td>${esc(x.fecha ? fecha(x.fecha) : "")}</td><td><strong>${x.cantidad}</strong></td>
        </tr>`).join("")}</tbody>
    </table></div>
    ${lista.length > 300 ? `<p class="pl-nota">Se muestran 300 de ${lista.length}.</p>` : `<p class="pl-nota">Toca una fila para ver el servicio con sus fotos.</p>`}`;
}

// ── Servicios del rango, por día ─────────────────────────────────────────
function htmlServiciosRango(lista) {
  const porDia = {};
  for (const i of lista) (porDia[String(i.fecha_local || i.fecha).slice(0, 10)] ||= []).push(i);
  const dias = Object.keys(porDia).sort().reverse();
  return `
    <div class="tarjeta">
      <h2>📋 Servicios del período${DATOS_AREA_P.area ? ` · ${esc(DATOS_AREA_P.area.nombre)}` : ""}</h2>
      ${!lista.length ? `<div class="vacio">No hay servicios registrados en ese período.</div>` : `
        <p class="pl-nota">${lista.length} ${lista.length === 1 ? "registro" : "registros"} en ${dias.length} ${dias.length === 1 ? "día" : "días"}.${lista.length >= 1000 ? " Se muestran los 1000 más recientes: acorta el rango para ver el resto." : ""}</p>
        ${dias.map((d) => `
          <div class="dia-cabecera">${esc(fecha(d))} · ${porDia[d].length}</div>
          ${porDia[d].map((i) => {
            const noHecho = !!i.motivo_no_realizado;
            const nivel = i.nivel_actividad && i.nivel_actividad !== "ninguna";
            const nf = Array.isArray(i.fotos) ? i.fotos.length : 0;
            return `
            <div class="registro clicable" data-insp="${esc(i.id)}">
              <div class="cab">
                <div>
                  <div class="punto">${esc(tituloPunto(i))}
                    <span class="marca ${noHecho ? "nopudo" : nivel ? "alerta" : "ok"}">${esc(noHecho ? "No realizado" : nivel ? NIVEL_TEXTO[i.nivel_actividad] : "Conforme")}</span></div>
                  <div class="meta">${esc([i.asa_puntos_control?.asa_tipos_punto?.nombre, DATOS_AREA_P.area ? null : i.asa_areas?.nombre, i.asa_empleados?.nombre_completo].filter(Boolean).join(" · "))}</div>
                </div>
                <div class="fecha">${esc(horaCorta(i.fecha))}${nf ? `<div class="marca neutra" style="margin-top:4px">${nf} fotos</div>` : ""}</div>
              </div>
            </div>`;
          }).join("")}`).join("")}`}
    </div>`;
}

// ── Imprimir ─────────────────────────────────────────────────────────────
// Se imprime dentro de la página (#area-impresion), con los estilos del portal.
async function imprimirEnPaginaP(titulo, html) {
  document.getElementById("area-impresion")?.remove();
  const capa = document.createElement("div");
  capa.id = "area-impresion";
  capa.innerHTML = `
    <div class="imp-encabezado">
      <div>
        <h1>${esc(CONFIG.EMPRESA)}</h1>
        <p>${esc(titulo)}</p>
        <p>${esc(PLANTA.nombre)}</p>
      </div>
      <p>Impreso el ${esc(new Date().toLocaleString("es-DO"))}</p>
    </div>
    ${html}`;
  document.body.appendChild(capa);
  const fotos = [...capa.querySelectorAll("img")];
  await Promise.race([
    Promise.all(fotos.map((img) => img.complete ? Promise.resolve() : new Promise((ok) => { img.onload = ok; img.onerror = ok; }))),
    new Promise((ok) => setTimeout(ok, 10000)),
  ]);
  const limpiar = () => { capa.remove(); window.removeEventListener("afterprint", limpiar); };
  window.addEventListener("afterprint", limpiar);
  setTimeout(limpiar, 60000);
  window.print();
}

// La hoja del Historial para papel. No es una copia de la pantalla (allí las
// tarjetas, los gráficos y la lista de servicios uno debajo del otro quedaban
// regados en 20+ páginas): se arma aparte, ordenada por ÁREA y por FECHA.
//   1. Resumen del período (cuántos servicios, días, áreas, actividad).
//   2. Hallazgos por corregir, si hay.
//   3. Áreas del hotel: servicios en el período, último servicio, última
//      aplicación y lo próximo programado (en rojo las que no tuvieron servicio).
//   4. Plagas encontradas: cuántas de cada tipo y en qué áreas.
//   5. Servicios del período, área por área; en cada área, por fecha. Las
//      habitaciones de un mismo día van juntas en una sola fila.
function imprimirAreaP() {
  const d = DATOS_AREA_P;
  if (!d) return;
  const areaSel = d.area;
  const titulo = `${d.tipoSel || "Historial"} · ${areaSel ? areaSel.nombre : "Todas las áreas"} · del ${fecha(AREA_P.desde)} al ${fecha(AREA_P.hasta)}`;
  imprimirEnPaginaP(titulo, htmlImpresionHistorial(d));
}

function htmlImpresionHistorial(d) {
  const servicios = d.servicios || [];
  const hechos = servicios.filter((i) => !i.motivo_no_realizado);
  const noHechos = servicios.length - hechos.length;
  const conActividad = hechos.filter((i) => i.nivel_actividad && i.nivel_actividad !== "ninguna").length;
  const diaDe = (i) => String(i.fecha_local || i.fecha).slice(0, 10);
  const dias = new Set(servicios.map(diaDe));
  const areasTodas = d.area ? [d.area] : (d.areas || []);
  const nombreArea = (id, i) => areasTodas.find((a) => a.id === id)?.nombre || i?.asa_areas?.nombre || "Sin área";
  const porArea = new Map();
  for (const i of servicios) {
    const k = i.area_id || "sin";
    if (!porArea.has(k)) porArea.set(k, { nombre: nombreArea(i.area_id, i), lista: [] });
    porArea.get(k).lista.push(i);
  }
  const fechaCorta = (f) => {
    const t = new Date(`${f}T12:00:00`).toLocaleDateString("es-DO", { weekday: "short", day: "numeric", month: "short" });
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const esHab = (i) => !!i.asa_puntos_control?.numero_habitacion || /habitaci/i.test(i.asa_puntos_control?.asa_tipos_punto?.nombre || "");
  const resultado = (i) => i.motivo_no_realizado
    ? `<span class="imp-m nopudo">No realizado</span>`
    : i.nivel_actividad && i.nivel_actividad !== "ninguna"
      ? `<span class="imp-m alerta">${esc(NIVEL_TEXTO[i.nivel_actividad] || i.nivel_actividad)}</span>`
      : `<span class="imp-m ok">Conforme</span>`;
  const nFotos = (i) => (Array.isArray(i.fotos) ? i.fotos.length : 0);
  const natural = (a, b) => String(a).localeCompare(String(b), "es", { numeric: true });

  // 1. Resumen
  const resumen = `
    <div class="imp-kpis">
      <div><b>${hechos.length}</b><span>servicios realizados</span></div>
      <div><b>${dias.size}</b><span>días con servicio</span></div>
      <div><b>${porArea.size}</b><span>áreas atendidas${d.area ? "" : ` de ${areasTodas.length}`}</span></div>
      <div class="${conActividad ? "alerta" : ""}"><b>${conActividad}</b><span>con actividad de plagas</span></div>
      <div class="${noHechos ? "mal" : ""}"><b>${noHechos}</b><span>no realizados</span></div>
    </div>`;

  // 2. Plagas (los hallazgos por corregir y la tabla de áreas no van en papel)
  const pl = PL_DATOS_H;
  let plagasHtml = "";
  if (pl?.plagas?.length) {
    const donde = pl.donde || [];
    const areasPl = [...new Set(donde.map((x) => x.area))];
    const cant = (area, plaga) => donde.filter((x) => x.area === area && x.plaga === plaga).reduce((t, x) => t + x.cantidad, 0);
    const tot = (area) => donde.filter((x) => x.area === area).reduce((t, x) => t + x.cantidad, 0);
    areasPl.sort((a, b) => tot(b) - tot(a));
    plagasHtml = `
      <h2 class="imp-h2">🐜 Plagas encontradas · ${pl.total_individuos} en total</h2>
      <table class="imp-t">
        <thead><tr><th>Área</th>${pl.plagas.map((p) => `<th class="c">${esc(p.plaga)}</th>`).join("")}<th class="c">Total</th></tr></thead>
        <tbody>
          ${areasPl.map((a) => `<tr><td><b>${esc(a)}</b></td>${pl.plagas.map((p) => `<td class="c">${cant(a, p.plaga) || ""}</td>`).join("")}<td class="c"><b>${tot(a)}</b></td></tr>`).join("")}
          <tr class="tot"><td>Total</td>${pl.plagas.map((p) => `<td class="c">${p.total}</td>`).join("")}<td class="c">${pl.total_individuos}</td></tr>
        </tbody>
      </table>`;
  }

  // 5. Servicios por área y fecha
  const bloques = [...porArea.values()].sort((a, b) => natural(a.nombre, b.nombre)).map(({ nombre, lista }) => {
    const ordenada = [...lista].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    const filas = [];
    const porDia = new Map();
    for (const i of ordenada) { const k = diaDe(i); if (!porDia.has(k)) porDia.set(k, []); porDia.get(k).push(i); }
    for (const [dia, items] of porDia) {
      const habs = items.filter((i) => esHab(i) && !i.motivo_no_realizado);
      const otros = items.filter((i) => !habs.includes(i));
      if (habs.length) {
        const nums = habs.map((i) => i.asa_puntos_control?.numero_habitacion || tituloPunto(i)).sort(natural);
        const act = habs.filter((i) => i.nivel_actividad && i.nivel_actividad !== "ninguna").length;
        const tecs = [...new Set(habs.map((i) => i.asa_empleados?.nombre_completo).filter(Boolean))].join(", ");
        filas.push(`<tr><td class="nw">${esc(fechaCorta(dia))}</td><td class="nw">${esc(horaCorta(habs[0].fecha))}${habs.length > 1 ? `<br>a ${esc(horaCorta(habs[habs.length - 1].fecha))}` : ""}</td>
          <td><b>${habs.length} habitación${habs.length === 1 ? "" : "es"}:</b> ${esc(nums.join(", "))}</td>
          <td>Habitación</td><td>${act ? `<span class="imp-m alerta">${act} con actividad</span>` : `<span class="imp-m ok">Conforme</span>`}</td>
          <td>${esc(tecs)}</td><td class="c">${habs.reduce((t, i) => t + nFotos(i), 0) || ""}</td></tr>`);
      }
      for (const i of otros) {
        filas.push(`<tr><td class="nw">${esc(fechaCorta(dia))}</td><td class="nw">${esc(horaCorta(i.fecha))}</td>
          <td><b>${esc(tituloPunto(i))}</b>${i.asa_puntos_control?.codigo_visible && i.asa_puntos_control.codigo_visible !== tituloPunto(i) ? ` <span class="imp-sub">${esc(i.asa_puntos_control.codigo_visible)}</span>` : ""}
            ${i.motivo_no_realizado ? `<div class="imp-sub">Motivo: ${esc(i.motivo_no_realizado)}</div>` : i.notas ? `<div class="imp-sub">${esc(i.notas)}</div>` : ""}</td>
          <td>${esc(i.asa_puntos_control?.asa_tipos_punto?.nombre || "")}</td><td>${resultado(i)}</td>
          <td>${esc(i.asa_empleados?.nombre_completo || "")}</td><td class="c">${nFotos(i) || ""}</td></tr>`);
      }
    }
    const nHechos = lista.filter((i) => !i.motivo_no_realizado).length;
    return `
      <div class="imp-bloque">
        <div class="imp-area-cab"><span>${esc(nombre)}</span><span>${[nHechos ? `${nHechos} servicio${nHechos === 1 ? "" : "s"}` : "", lista.length - nHechos ? `${lista.length - nHechos} no realizado${lista.length - nHechos === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")} · ${porDia.size} día${porDia.size === 1 ? "" : "s"}</span></div>
        <table class="imp-t imp-serv">
          <thead><tr><th>Fecha</th><th>Hora</th><th>Punto / habitación</th><th>Tipo</th><th>Resultado</th><th>Técnico</th><th class="c">Fotos</th></tr></thead>
          <tbody>${filas.join("")}</tbody>
        </table>
      </div>`;
  }).join("");
  const serviciosHtml = `
    <h2 class="imp-h2">📋 Servicios del período, por área y fecha</h2>
    ${servicios.length ? bloques : `<p class="imp-nota">No hay servicios registrados en ese período.</p>`}
    ${servicios.length >= 1000 ? `<p class="imp-nota">Se muestran los 1000 registros más recientes: acorta el rango de fechas para ver el resto.</p>` : ""}`;

  // Recuento por tipo (o solo el tipo elegido)
  const recHtml = d.recuento?.tipos?.length ? `
    <h2 class="imp-h2">📊 Recuento ${d.tipoSel ? `de ${esc(d.tipoSel.toLowerCase())}` : "por tipo de punto"}</h2>
    ${filasRecuentoP(d.recuento, d.tipoSel, true)}` : "";
  // Con un tipo elegido: cada punto de ese tipo, con sus servicios y su último servicio
  let puntosHtml = "";
  if (d.tipoSel) {
    const natural = (a, b) => String(a).localeCompare(String(b), "es", { numeric: true });
    let filas;
    if (AREA_P.equipo && d.equipos) {
      filas = d.equipos.map((p) => {
        const hechos = p.servicios.filter((x) => !x.no_realizado);
        const ult = hechos[0];
        const nivel = ult?.nivel_actividad && ult.nivel_actividad !== "ninguna";
        return { codigo: p.codigo, area: p.area, n: hechos.length, ult: ult?.fecha,
          estado: !ult ? ["Sin servicio", "nopudo"] : nivel ? [NIVEL_TEXTO[ult.nivel_actividad] || "Con actividad", "alerta"] : ["Al día", "ok"] };
      });
    } else {
      const m = new Map();
      for (const i of d.servicios) {
        const p = i.asa_puntos_control || {};
        const k = p.codigo_visible || tituloPunto(i);
        if (!m.has(k)) m.set(k, { codigo: p.numero_habitacion ? `Hab. ${p.numero_habitacion}` : k, area: i.asa_areas?.nombre || "", n: 0, ult: null, estado: ["Al día", "ok"] });
        const f = m.get(k);
        if (!i.motivo_no_realizado) { f.n++; if (!f.ult || i.fecha > f.ult) f.ult = i.fecha; }
      }
      filas = [...m.values()].map((f) => (f.n ? f : { ...f, estado: ["No se pudo", "alerta"] }));
    }
    filas.sort((a, b) => natural(a.area, b.area) || natural(a.codigo, b.codigo));
    puntosHtml = filas.length ? `
      <h2 class="imp-h2">📍 ${esc(d.tipoSel)}: cada punto</h2>
      <table class="imp-t">
        <thead><tr><th>Punto</th><th>Área</th><th class="c">Servicios</th><th>Último servicio</th><th>Estado</th></tr></thead>
        <tbody>${filas.map((f) => `<tr><td><b>${esc(f.codigo)}</b></td><td>${esc(f.area)}</td><td class="c">${f.n}</td>
          <td class="nw">${f.ult ? `${esc(fecha(String(f.ult)))} · ${esc(horaCorta(f.ult))}` : "—"}</td>
          <td><span class="imp-m ${f.estado[1]}">${esc(f.estado[0])}</span></td></tr>`).join("")}</tbody>
      </table>` : "";
  }
  return `<div class="imp-hist">${resumen}${recHtml}${puntosHtml}${plagasHtml}${serviciosHtml}</div>`;
}

// La última fumigación / el último servicio con todo lo que hizo el técnico.
async function imprimirEvidenciasP(lista) {
  if (!lista.length) return;
  const boton = $("#ar-evidencias");
  if (boton) { boton.disabled = true; boton.textContent = "Preparando…"; }
  try {
    const fichas = await Promise.all(lista.map((i) => GET(`/inspecciones/${i.id}/desglose`)));
    const d = DATOS_AREA_P;
    const titulo = `${d.ultimaEsFumigacion ? "Última aplicación" : "Último servicio"} · ${d.area?.nombre || ""} · ${fecha(String(lista[0].fecha_local || lista[0].fecha).slice(0, 10))}`;
    await imprimirEnPaginaP(titulo, fichas.map((f) => `<div class="ar-ficha-imp">${fichaServicioHTML(f)}</div>`).join(""));
  } catch (e) {
    alert(`No se pudo preparar la impresión: ${e.message}`);
  } finally {
    if (boton) { boton.disabled = false; boton.textContent = "🖨 Imprimir con evidencias"; }
  }
}
