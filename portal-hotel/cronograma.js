// cronograma.js — Portal del hotel: Cronograma
//
// Cuatro formas de ver lo programado, para que un auditor pida lo que pida se
// encuentre en dos toques:
//   Año    — cada servicio (fumigación, áreas verdes…) contra los 12 meses:
//            en qué semanas del mes se hace. Tocar un mes abre el mes.
//   Mes    — cada servicio contra la semana 1, 2, 3, 4 y 5 del mes (1-7,
//            8-14, 15-21, 22-28, 29-fin). Tocar una semana abre su calendario.
//   Semana — el calendario de lunes a domingo.
//   Fechas — cualquier día o rango: lo programado y lo que se registró ese día.
//
// "MANEJO INTEGRADO DE PLAGAS" es el nombre del contrato y sale en casi todas
// las filas: no se muestra.
//
// Todas las plantas menos JOIA usan el calendario nuevo (al final del archivo):
//   Año — una tarjeta por servicio con su frecuencia en palabras y los 12 meses.
//   Mes — calendario de lunes a domingo con colores por tipo de servicio, la
//         agenda de la semana elegida y la tabla de servicios con sus días.
//
// Se carga después de extras.js (fechaRDp, horaRDp, masDiasP, lunesP, DIAS_P).

const MESES_CR = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const ESTADO_CR = { pendiente: "Pendiente", realizado: "Realizado", cancelado: "Cancelado", reprogramado: "Reprogramado" };
let CR = { vista: "mes", anio: null, mes: null, semana: null, desde: null, hasta: null, semMes: null, area: "" };

// Áreas de la planta, para el filtro "Área" (una vez por planta)
const AREAS_CR = new Map();
async function areasCr() {
  if (!AREAS_CR.has(PLANTA.id)) AREAS_CR.set(PLANTA.id, await GET(`/sitios/${PLANTA.id}/areas`).catch(() => []));
  return AREAS_CR.get(PLANTA.id);
}
const areaElegidaCr = (areas) => areas.find((a) => a.id === CR.area) || null;
// ¿Esta fila del cronograma toca el área elegida? (coincideArea, en extras.js)
const filaDelAreaCr = (f, area) => !area || coincideArea(f.notas, area.nombre) || coincideArea(f.titulo, area.nombre);

// Quita el nombre del contrato, que no dice nada del servicio.
const sinMIP = (t) => String(t || "").replace(/manejo\s+integrado\s+de\s+plagas/gi, "").replace(/^[\s\-–·:/|]+|[\s\-–·:/|]+$/g, "").trim();
// Qué servicio es: lo que dicen las notas ("Fumigación de cocina") o el título.
// Si las notas son la lista de áreas ("Áreas: Cocina, Sancho…"), el servicio es
// el título ("Tratamiento profundo") y las áreas van debajo como detalle.
const esListaAreas = (t) => /^\s*[áa]reas?\s*:/i.test(String(t || ""));
const nombreServicioCr = (f) => (esListaAreas(f.notas) ? sinMIP(f.titulo) : sinMIP(f.notas) || sinMIP(f.titulo)) || "Servicio sin descripción";
const detalleServicioCr = (f) => {
  if (esListaAreas(f.notas)) return String(f.notas).trim();
  const t = sinMIP(f.titulo);
  return t && t !== nombreServicioCr(f) ? t : "";
};
const semanaDelMes = (d) => Math.min(5, Math.ceil(Number(d.slice(8, 10)) / 7));
const finDeMes = (a, m) => new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
const ddmm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
const diaLargo = (d) => {
  const t = new Date(d + "T12:00:00Z").toLocaleDateString("es-DO", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
// Rango de días de la semana N del mes
const rangoSemanaMes = (a, m, n) => {
  const ini = `${a}-${String(m).padStart(2, "0")}-${String((n - 1) * 7 + 1).padStart(2, "0")}`;
  const fin = n === 5 ? finDeMes(a, m) : masDiasP(ini, 6);
  return [ini, fin];
};

async function vistaCronograma(cuerpo) {
  const hoy = fechaRDp(new Date());
  await fichasProductos();   // para que los productos abran su ficha técnica
  CR.anio ??= Number(hoy.slice(0, 4));
  // La primera vez en una planta con programa anual oficial, se abre en Año
  if (CR.plantaVista !== PLANTA.id) {
    CR.plantaVista = PLANTA.id;
    CR.vista = (await programaOficialCr(CR.anio)) ? "anio" : "mes";
  }
  CR.mes ??= Number(hoy.slice(5, 7));
  CR.semana ??= lunesP(hoy);
  CR.desde ??= hoy;
  CR.hasta ??= hoy;

  const areas = await areasCr();
  if (CR.area && !areas.some((a) => a.id === CR.area)) CR.area = "";
  const areaSel = areaElegidaCr(areas);

  cuerpo.innerHTML = `
    <div class="tarjeta cr-barra">
      <div class="cr-vistas">
        ${[["anio", "Año"], ["mes", "Mes"], ["semana", "Semana"], ["fechas", "Fechas"]].map(([k, t]) =>
          `<button class="btn${CR.vista === k ? " principal" : ""}" data-vista="${k}">${t}</button>`).join("")}
      </div>
      ${areas.length ? `<label class="cr-area">Área
        <select class="btn" id="cr-area">
          <option value="">Todas las áreas</option>
          ${areas.map((a) => `<option value="${esc(a.id)}"${a.id === CR.area ? " selected" : ""}>${esc(a.nombre)}</option>`).join("")}
        </select></label>` : ""}
      <div class="cr-nav" id="cr-nav"></div>
    </div>
    ${areaSel ? `<p class="pl-nota cr-aviso-area">Mostrando solo lo programado para <strong>${esc(areaSel.nombre)}</strong>.</p>` : ""}
    <div id="cr-cuerpo"><div class="cargando">Cargando…</div></div>`;

  $$(".cr-vistas [data-vista]", cuerpo).forEach((b) => b.addEventListener("click", () => {
    CR.vista = b.dataset.vista; CR.semMes = null; vistaCronograma(cuerpo);
  }));
  $("#cr-area")?.addEventListener("change", (e) => { CR.area = e.target.value; vistaCronograma(cuerpo); });
  const nav = $("#cr-nav");
  const caja = $("#cr-cuerpo");
  const ir = () => vistaCronograma(cuerpo);

  if (CR.vista === "anio") {
    nav.innerHTML = `<button class="btn" id="cr-ant">◀</button><strong>${CR.anio}</strong><button class="btn" id="cr-sig">▶</button>
      <button class="btn principal" id="cr-imp">🖨 Imprimir</button>`;
    $("#cr-ant").onclick = () => { CR.anio--; ir(); };
    $("#cr-sig").onclick = () => { CR.anio++; ir(); };
    // Si la planta tiene su programa anual oficial (el documento que ASA le
    // entrega al hotel), se muestra ese, tal cual, en vez del que se arma con
    // el cronograma.
    const prog = await programaOficialCr(CR.anio);
    if (prog) {
      // Con un área elegida, solo sus filas del programa
      const progVer = areaSel
        ? { ...prog, areas: prog.areas.filter((a) => coincideArea(a.area, areaSel.nombre) || coincideArea(areaSel.nombre, a.area)) }
        : prog;
      if (areaSel && !progVer.areas.length) {
        caja.innerHTML = `<div class="vacio">El programa anual no tiene una fila para <strong>${esc(areaSel.nombre)}</strong>. Escoge "Todas las áreas" para verlo completo.</div>`;
        return;
      }
      caja.innerHTML = htmlProgramaOficial(progVer);
      $$("[data-sem-anio]", caja).forEach((el) => el.addEventListener("click", () => {
        CR.vista = "semana"; CR.semana = lunesSemanaAnio(CR.anio, Number(el.dataset.semAnio)); ir();
      }));
      $$("[data-area-prog]", caja).forEach((el) => el.addEventListener("click", () => actividadesAreaCr(el.dataset.areaProg, prog.anio, areas, prog.areas.find((x) => x.area === el.dataset.areaProg)?.incluye)));
      $("#cr-imp").onclick = () => imprimirHtmlCr(`Programa anual ${prog.anio}${areaSel ? ` · ${areaSel.nombre}` : ""}`, htmlProgramaOficial(progVer, true));
      return;
    }
    const filas = await traerCrono(`${CR.anio}-01-01`, `${CR.anio}-12-31`, caja);
    if (!filas) return;
    const nuevo = !esJoiaCr();
    caja.innerHTML = nuevo ? htmlAnioNuevoCr(filas) : htmlAnio(filas);
    $$("[data-mes]", caja).forEach((el) => el.addEventListener("click", () => { CR.vista = "mes"; CR.mes = Number(el.dataset.mes); CR.diaSel = null; ir(); }));
    $("#cr-imp").onclick = () => imprimirHtmlCr(`Cronograma anual ${CR.anio}`, nuevo ? htmlAnioNuevoCr(filas, true) : htmlAnio(filas, true));
  } else if (CR.vista === "mes") {
    nav.innerHTML = `<button class="btn" id="cr-ant">◀</button><strong>${MESES_CR[CR.mes - 1]} ${CR.anio}</strong><button class="btn" id="cr-sig">▶</button>
      <button class="btn principal" id="cr-imp">🖨 Imprimir</button>`;
    const mover = (n) => { CR.mes += n; if (CR.mes < 1) { CR.mes = 12; CR.anio--; } if (CR.mes > 12) { CR.mes = 1; CR.anio++; } CR.semMes = null; CR.diaSel = null; ir(); };
    $("#cr-ant").onclick = () => mover(-1);
    $("#cr-sig").onclick = () => mover(1);
    const ini = `${CR.anio}-${String(CR.mes).padStart(2, "0")}-01`, fin = finDeMes(CR.anio, CR.mes);
    const filas = await traerCrono(ini, fin, caja);
    if (!filas) return;
    if (!esJoiaCr()) {
      if (!CR.diaSel || CR.diaSel < ini || CR.diaSel > fin) CR.diaSel = hoy >= ini && hoy <= fin ? hoy : ini;
      caja.innerHTML = htmlMesNuevoCr(filas);
      const engancharAgenda = () => $("#crc-ver-semana", caja)?.addEventListener("click", () => { CR.vista = "semana"; CR.semana = lunesP(CR.diaSel); ir(); });
      engancharAgenda();
      $$(".crc [data-dia]", caja).forEach((td) => td.addEventListener("click", () => {
        CR.diaSel = td.dataset.dia;
        $$(".crc .sel", caja).forEach((x) => x.classList.remove("sel"));
        td.classList.add("sel");
        $("#crc-agenda", caja).innerHTML = htmlAgendaCr(filas);
        engancharAgenda();
        $("#crc-agenda", caja).scrollIntoView({ behavior: "smooth", block: "start" });
      }));
      $("#cr-imp").onclick = () => imprimirHtmlCr(`Cronograma de ${MESES_CR[CR.mes - 1]} ${CR.anio}`, htmlImpresionMesCr(filas));
      return;
    }
    const pintar = async () => {
      caja.innerHTML = htmlMes(filas) + `<div id="cr-semana-mes"></div>`;
      $$("[data-sem]", caja).forEach((el) => el.addEventListener("click", () => {
        CR.semMes = CR.semMes === Number(el.dataset.sem) ? null : Number(el.dataset.sem);
        pintar();
      }));
      if (CR.semMes) {
        const [d, h] = rangoSemanaMes(CR.anio, CR.mes, CR.semMes);
        const box = $("#cr-semana-mes");
        box.innerHTML = `<h3 class="pl-sub">${MESES_CR[CR.mes - 1]} · semana ${CR.semMes} (${ddmm(d)} al ${ddmm(h)})</h3>`;
        await pintarCalendario(box, filas.filter((f) => fechaRDp(f.fecha_inicio) >= d && fechaRDp(f.fecha_inicio) <= h), d, h);
        box.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    await pintar();
    $("#cr-imp").onclick = () => imprimirHtmlCr(`Cronograma de ${MESES_CR[CR.mes - 1]} ${CR.anio}`,
      htmlMes(filas, true) + htmlListaDiasCr(filas, ini, fin));
  } else if (CR.vista === "semana") {
    const fin = masDiasP(CR.semana, 6);
    nav.innerHTML = `<button class="btn" id="cr-ant">◀</button><strong>${ddmm(CR.semana)} al ${ddmm(fin)}/${fin.slice(0, 4)}</strong><button class="btn" id="cr-sig">▶</button>
      <button class="btn" id="cr-hoy">Hoy</button><button class="btn principal" id="cr-imp">🖨 Imprimir</button>`;
    $("#cr-ant").onclick = () => { CR.semana = masDiasP(CR.semana, -7); ir(); };
    $("#cr-sig").onclick = () => { CR.semana = masDiasP(CR.semana, 7); ir(); };
    $("#cr-hoy").onclick = () => { CR.semana = lunesP(hoy); ir(); };
    const filas = await traerCrono(CR.semana, fin, caja);
    if (!filas) return;
    caja.innerHTML = "";
    await pintarCalendario(caja, filas, CR.semana, fin);
    $("#cr-imp").onclick = () => imprimirHtmlCr(`Cronograma · semana del ${ddmm(CR.semana)} al ${ddmm(fin)}/${fin.slice(0, 4)}`, htmlListaDiasCr(filas, CR.semana, fin));
  } else {
    nav.innerHTML = `
      <label>Desde <input type="date" class="btn" id="cr-desde" value="${CR.desde}" /></label>
      <label>Hasta <input type="date" class="btn" id="cr-hasta" value="${CR.hasta}" /></label>
      <button class="btn principal" id="cr-imp">🖨 Imprimir</button>`;
    const cambiar = () => {
      CR.desde = $("#cr-desde").value || CR.desde;
      CR.hasta = $("#cr-hasta").value || CR.desde;
      if (CR.hasta < CR.desde) [CR.desde, CR.hasta] = [CR.hasta, CR.desde];
      ir();
    };
    $("#cr-desde").onchange = cambiar;
    $("#cr-hasta").onchange = cambiar;
    const dias = Math.round((Date.parse(CR.hasta) - Date.parse(CR.desde)) / 86400000) + 1;
    if (dias > 93) { caja.innerHTML = `<div class="vacio">Elige un rango de hasta 3 meses. Para ver más, usa la vista Mes o Año.</div>`; return; }
    const filas = await traerCrono(CR.desde, CR.hasta, caja);
    if (!filas) return;
    caja.innerHTML = `<p class="pl-nota">Elige un solo día (desde y hasta iguales) o un rango. Se ve lo programado y lo que el técnico registró cada día.</p>`;
    await pintarCalendario(caja, filas, CR.desde, CR.hasta);
    $("#cr-imp").onclick = () => imprimirHtmlCr(`Cronograma del ${ddmm(CR.desde)}/${CR.desde.slice(0, 4)} al ${ddmm(CR.hasta)}/${CR.hasta.slice(0, 4)}`, htmlListaDiasCr(filas, CR.desde, CR.hasta));
  }
}

async function traerCrono(desde, hasta, caja) {
  try {
    const r = await GET(`/cronograma?sitio_id=${PLANTA.id}&desde=${desde}&hasta=${hasta}`);
    const area = areaElegidaCr(await areasCr());
    return (r.filas || []).filter((f) => filaDelAreaCr(f, area));
  } catch (e) {
    caja.innerHTML = `<div class="error">${esc(e.message)}</div>`;
    return null;
  }
}

// Agrupa por servicio: { nombre → filas }
function porServicioCr(filas) {
  const m = new Map();
  const unir = !esJoiaCr();
  for (const f of filas) {
    const n = nombreServicioCr(f);
    const k = unir ? claveServicioCr(n) || n : n;
    if (!m.has(k)) m.set(k, { nombres: {}, filas: [] });
    const g = m.get(k);
    g.nombres[n] = (g.nombres[n] || 0) + 1;
    g.filas.push(f);
  }
  // Se muestra la forma más escrita de cada servicio
  return [...m.values()].map((g) => [Object.entries(g.nombres).sort((a, b) => b[1] - a[1])[0][0], g.filas])
    .sort((a, b) => a[0].localeCompare(b[0], "es"));
}

// ── Año: servicio × mes, con las semanas del mes en que se hace ──────────
// El programa anual oficial de la planta. Primero lo pide al servidor; si el
// servidor no lo tiene (o todavía no se ha actualizado), lo toma de la copia
// que viaja con el portal (programas/indice.json).
const PROGRAMAS_CR = new Map();
async function programaOficialCr(anio) {
  const k = `${PLANTA.id}|${anio}`;
  if (PROGRAMAS_CR.has(k)) return PROGRAMAS_CR.get(k);
  let prog = null;
  try { prog = (await GET(`/cronograma/programa-anual?sitio_id=${PLANTA.id}&anio=${anio}`))?.programa || null; } catch { /* abajo */ }
  if (!prog) {
    try {
      const clave = String(PLANTA.nombre || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-");
      const ind = await (await fetch("programas/indice.json", { cache: "no-cache" })).json();
      const e = (ind.programas || []).find((x) => Number(x.anio) === Number(anio) && [x.clave, ...(x.claves || [])].some((k) => clave.includes(k)));
      if (e) prog = await (await fetch(`programas/${e.archivo}`, { cache: "no-cache" })).json();
    } catch { /* sin programa */ }
  }
  PROGRAMAS_CR.set(k, prog);
  return prog;
}

// Lunes de la semana N del año (semanas ISO: la 1 es la del primer jueves)
function lunesSemanaAnio(anio, n) {
  const ene4 = new Date(Date.UTC(anio, 0, 4));
  const lunes1 = new Date(ene4.getTime() - ((ene4.getUTCDay() + 6) % 7) * 86400000);
  return new Date(lunes1.getTime() + (n - 1) * 7 * 86400000).toISOString().slice(0, 10);
}

// En papel, productos / métodos / plagas lado a lado en una sola tabla corta,
// como el documento original, para que todo quepa en una hoja.
function leyendaImpresa(prog) {
  // En papel, productos / métodos / plagas en pocas líneas (antes era una tabla
  // de 15 filas que muchas veces caía sola en una hoja aparte).
  const linea = (t, l) => l.length ? `<p class="cr-prog-ley-l"><strong>${t}:</strong> ${l.map(([n, x]) => `<span><b>${n}</b> ${esc(x)}</span>`).join(" · ")}</p>` : "";
  return `<div class="cr-prog-ley">${linea("Productos", prog.productos || [])}${linea("Métodos de aplicación", prog.metodos || [])}${linea("Plagas tratadas", prog.plagas || [])}</div>`;
}

// ── Programa anual oficial: áreas × 52 semanas, como el documento ────────
function htmlProgramaOficial(prog, impresion = false) {
  const sem = prog.semanas_por_mes || 4;
  // semanas_mes: cuántas semanas del año caen en cada mes (4 o 5); si no
  // viene, todos los meses llevan semanas_por_mes.
  const porMes = Array.isArray(prog.semanas_mes) && prog.semanas_mes.length === prog.meses.length ? prog.semanas_mes : prog.meses.map(() => sem);
  const total = porMes.reduce((a, b) => a + b, 0);
  const numEnMes = porMes.flatMap((k) => [...Array(k)].map((_, j) => j + 1));
  const tabla = (filas, conFicha = false) => `<table class="cr-prog-tabla">${filas.map(([n, t]) => `<tr><td class="n">${n}</td><td>${conFicha ? enlazarProductos(t) : esc(t)}</td></tr>`).join("")}</table>`;
  return `
    <div class="tarjeta cr-prog">
      <div class="cr-prog-cab">${prog.titulo.map((t, i) => `<div${i === 0 ? ' class="fuerte"' : ""}>${esc(t)}</div>`).join("")}</div>
      ${impresion ? "" : `<p class="pl-nota">Programa anual ${prog.anio}. Toca un área para ver lo realizado, con sus fechas y fotos; toca una semana para abrirla.</p>`}
      <div class="pl-tabla-scroll">
        <table class="cr-prog-matriz">
          <thead>
            <tr><th class="cr-prog-area" rowspan="2">Áreas</th>${prog.meses.map((m, k) => `<th colspan="${porMes[k]}">${esc(m)}</th>`).join("")}</tr>
            <tr>${[...Array(total)].map((_, i) => `<th class="cr-prog-sem${impresion ? "" : " clicable"}" ${impresion ? "" : `data-sem-anio="${i + 1}"`} title="Semana ${i + 1} del año · desde el lunes ${impresion ? "" : lunesSemanaAnio(prog.anio, i + 1)}">${numEnMes[i]}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${prog.areas.map((a, r) => {
              const si = new Set(a.semanas);
              return `<tr class="${r % 2 ? "azul" : "verde"}"><td class="cr-prog-area${impresion ? "" : " clicable"}"${impresion ? "" : ` data-area-prog="${esc(a.area)}" title="Ver lo realizado en esta área, con fechas y fotos"`}>${esc(a.area)}</td>${[...Array(total)].map((_, i) =>
                `<td class="${si.has(i + 1) ? "si" : "no"}"${impresion || !si.has(i + 1) ? "" : ` data-sem-anio="${i + 1}"`}></td>`).join("")}</tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
      ${impresion ? leyendaImpresa(prog) : `<div class="cr-prog-leyendas">
        <div><h3>Nombre del producto</h3>${tabla(prog.productos || [], true)}</div>
        <div><h3>Método de aplicación</h3>${tabla(prog.metodos || [])}</div>
        <div><h3>Plagas tratadas</h3>${tabla(prog.plagas || [])}</div>
      </div>`}
    </div>`;
}

function htmlAnio(filas, impresion = false) {
  if (!filas.length) return `<div class="vacio"><span class="emoji">📅</span>No hay servicios programados en ${CR.anio}.</div>`;
  const grupos = porServicioCr(filas);
  const celda = (lista, m) => {
    const del = lista.filter((f) => Number(fechaRDp(f.fecha_inicio).slice(5, 7)) === m);
    if (!del.length) return `<td class="cr-vacia"></td>`;
    const sems = [...new Set(del.map((f) => semanaDelMes(fechaRDp(f.fecha_inicio))))].sort();
    const hechas = del.filter((f) => f.estado === "realizado").length;
    return `<td class="cr-con${hechas === del.length ? " ok" : ""}" ${impresion ? "" : `data-mes="${m}"`} title="${del.length} servicio(s)">
      ${sems.map((s) => `S${s}`).join(" ")}</td>`;
  };
  return `
    <div class="tarjeta">
      ${impresion ? "" : `<p class="pl-nota">En cada mes, las semanas en que se hace cada servicio (S1 = días 1 al 7, S2 = 8 al 14, S3 = 15 al 21, S4 = 22 al 28, S5 = 29 al fin de mes). Toca un mes para abrirlo.</p>`}
      <div class="pl-tabla-scroll">
        <table class="cr-matriz">
          <thead><tr><th>Servicio</th>${MESES_CR.map((n, i) => `<th ${impresion ? "" : `data-mes="${i + 1}" class="clicable"`}>${n.slice(0, 3)}</th>`).join("")}</tr></thead>
          <tbody>${grupos.map(([n, lista]) => `<tr><td class="cr-serv">${esc(n)}</td>${MESES_CR.map((_, i) => celda(lista, i + 1)).join("")}</tr>`).join("")}</tbody>
        </table>
      </div>
    </div>`;
}

// ── Mes: servicio × semana 1-5 ──────────────────────────────────────────
function htmlMes(filas, impresion = false) {
  if (!filas.length) return `<div class="vacio"><span class="emoji">📅</span>No hay servicios programados en ${MESES_CR[CR.mes - 1]} ${CR.anio}.</div>`;
  const grupos = porServicioCr(filas);
  const nSem = semanaDelMes(finDeMes(CR.anio, CR.mes));
  const sems = [...Array(nSem)].map((_, i) => i + 1);
  const hechos = filas.filter((f) => f.estado === "realizado").length;
  return `
    ${impresion ? "" : `<div class="kpis">
      <div class="kpi"><div class="n">${filas.length}</div><div class="t">Servicios programados</div></div>
      <div class="kpi"><div class="n">${grupos.length}</div><div class="t">Tipos de servicio</div></div>
      <div class="kpi ok"><div class="n">${hechos}</div><div class="t">Marcados realizados</div></div>
    </div>`}
    <div class="tarjeta">
      ${impresion ? "" : `<p class="pl-nota">Veces que se hace cada servicio en cada semana y en qué días. En verde, lo marcado como realizado. Toca una semana para ver su calendario día por día.</p>`}
      <div class="pl-tabla-scroll">
        <table class="cr-matriz">
          <thead><tr><th>Servicio</th>${sems.map((s) => {
            const [d, h] = rangoSemanaMes(CR.anio, CR.mes, s);
            return `<th ${impresion ? "" : `data-sem="${s}"`} class="${impresion ? "" : "clicable"}${CR.semMes === s ? " activa" : ""}">Semana ${s}<div class="cr-rango">${ddmm(d)}–${ddmm(h)}</div></th>`;
          }).join("")}</tr></thead>
          <tbody>${grupos.map(([n, lista]) => `<tr><td class="cr-serv">${esc(n)}</td>${sems.map((s) => {
            const del = lista.filter((f) => semanaDelMes(fechaRDp(f.fecha_inicio)) === s);
            if (!del.length) return `<td class="cr-vacia"></td>`;
            const dias = [...new Set(del.map((f) => fechaRDp(f.fecha_inicio).slice(8)))];
            const ok = del.every((f) => f.estado === "realizado");
            return `<td class="cr-con${ok ? " ok" : ""}" ${impresion ? "" : `data-sem="${s}"`}>${del.length}×<div class="cr-rango">día ${dias.join(", ")}</div></td>`;
          }).join("")}</tr>`).join("")}</tbody>
        </table>
      </div>
    </div>`;
}

// ── Calendario día por día (semana, semana del mes o rango) ──────────────
// Junto a lo programado, cuántos servicios registró el técnico ese día; al
// tocarlo se abre Historial en ese día, con las evidencias.
async function pintarCalendario(caja, filas, desde, hasta) {
  const dias = [];
  for (let d = desde; d <= hasta; d = masDiasP(d, 1)) dias.push(d);
  const hechos = {};
  try {
    // Lo registrado ese día, en el área elegida si hay una
    const r = await GET(`/inspecciones?sitio_id=${PLANTA.id}&desde=${desde}&hasta=${hasta}&limite=1000${CR.area ? `&area_id=${CR.area}` : ""}`);
    for (const i of Array.isArray(r) ? r : []) if (!i.motivo_no_realizado) {
      const d = String(i.fecha_local || i.fecha).slice(0, 10);
      hechos[d] = (hechos[d] || 0) + 1;
    }
  } catch { /* sin lo registrado, igual se ve lo programado */ }
  // Los productos que el técnico registró cada día (cada uno abre su ficha)
  let productos = {};
  try {
    const r = await GET(`/inspecciones/productos-aplicados?sitio_id=${PLANTA.id}&desde=${desde}&hasta=${hasta}${CR.area ? `&area_id=${CR.area}` : ""}`);
    productos = r.dias || {};
  } catch { /* sin productos, igual se ve el día */ }
  const hoy = fechaRDp(new Date());
  caja.insertAdjacentHTML("beforeend", `
    <div class="cr-semana-p">
      ${dias.map((d) => {
        const del = filas.filter((f) => fechaRDp(f.fecha_inicio) === d);
        const dia = DIAS_P[(new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7];
        return `
          <div class="tarjeta cr-dia-p ${d === hoy ? "hoy" : ""}">
            <h2>${dia} <span style="color:var(--suave);font-weight:500">${ddmm(d)}/${d.slice(0, 4)}</span></h2>
            ${hechos[d] ? `<button class="btn cr-hechos" data-dia="${d}">✔ ${hechos[d]} servicio(s) registrados · ver evidencias</button>` : ""}
            ${productos[d]?.length ? `<div class="cr-productos">🧪 Productos aplicados: ${productos[d].map((x) => `<span class="cr-prod">${enlazarProductos(x.producto)}${x.veces > 1 ? ` <small>×${x.veces}</small>` : ""}</span>`).join(" ")}</div>` : ""}
            ${del.length ? del.map((f) => `
              <div class="cr-item-p ${f.estado}">
                <div class="h">${horaRDp(f.fecha_inicio)}${f.fecha_fin ? ` – ${horaRDp(f.fecha_fin)}` : ""}
                  ${f.estado === "realizado" ? ` <span class="marca ok">realizado</span>` : f.estado === "cancelado" ? ` <span class="marca neutra">cancelado</span>` : f.estado === "reprogramado" ? ` <span class="marca neutra">reprogramado</span>` : ""}</div>
                <div>${esc(nombreServicioCr(f))}</div>
                ${detalleServicioCr(f) ? `<div class="s">${esc(detalleServicioCr(f))}</div>` : ""}
              </div>`).join("") : `<div class="s">Sin servicios programados</div>`}
          </div>`;
      }).join("")}
    </div>`);
  $$(".cr-hechos", caja).forEach((b) => b.addEventListener("click", () => {
    // Historial (areas.js) en ese día, con el área elegida aquí (o todas)
    AREA_P.area = CR.area || ""; AREA_P.desde = b.dataset.dia; AREA_P.hasta = b.dataset.dia;
    PESTANA = "historial";
    pintarMarco();
    pintarPestana();
    window.scrollTo({ top: 0 });
  }));
}

// Lista por día para imprimir
function htmlListaDiasCr(filas, desde, hasta) {
  const porDia = new Map();
  for (const f of filas) {
    const d = fechaRDp(f.fecha_inicio);
    if (d < desde || d > hasta) continue;
    if (!porDia.has(d)) porDia.set(d, []);
    porDia.get(d).push(f);
  }
  if (!porDia.size) return `<p>No hay servicios programados en ese período.</p>`;
  return `<table class="cr-lista"><thead><tr><th>Hora</th><th>Servicio</th><th>Estado</th></tr></thead>
    ${[...porDia.keys()].sort().map((d) => `<tbody>
      <tr class="dia"><td colspan="3">${esc(diaLargo(d))}</td></tr>
      ${porDia.get(d).map((f) => `<tr>
        <td class="hora">${horaRDp(f.fecha_inicio)}${f.fecha_fin ? `–${horaRDp(f.fecha_fin)}` : ""}</td>
        <td><strong>${esc(nombreServicioCr(f))}</strong>${detalleServicioCr(f) ? `<div class="sub">${esc(detalleServicioCr(f))}</div>` : ""}</td>
        <td>${esc(ESTADO_CR[f.estado] || f.estado)}</td></tr>`).join("")}
    </tbody>`).join("")}</table>`;
}

// Hoja aparte para imprimir o guardar en PDF.
function imprimirHtmlCr(titulo, html) {
  const v = window.open("", "_blank");
  if (!v) return alert("El navegador bloqueó la ventana. Permite las ventanas emergentes de este sitio.");
  const logo = new URL("assets/logo-asa.png", location.href).href;
  v.document.open();
  v.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(titulo)} — ${esc(PLANTA.nombre)}</title>
<style>
  @page { size: letter landscape; margin: 10mm; }
  body { font-family: -apple-system, "Segoe UI", Roboto, sans-serif; color:#1c2433; margin:0; padding:10mm; font-size:11px }
  .cab { display:flex; justify-content:space-between; align-items:center; border-bottom:3px solid #4A7D4D; padding-bottom:8px; margin-bottom:12px; gap:10px }
  .cab img { height:42px } .cab .t { text-align:right }
  .cab h1 { margin:0; font-size:17px; color:#24407C } .cab p { margin:2px 0 0; color:#555 }
  table { width:100%; border-collapse:collapse; margin-bottom:14px }
  th { text-align:left; font-size:10px; color:#fff; background:#32539C; padding:5px 6px }
  td { padding:4px 6px; border-bottom:1px solid #e3e8ef; vertical-align:top }
  .cr-matriz td, .cr-matriz th { border:1px solid #cfd8e6; text-align:center }
  .cr-matriz td.cr-serv { text-align:left; font-weight:600 }
  .cr-matriz td.cr-con { background:#EAF0F8; font-weight:700; color:#24407C }
  .cr-matriz td.cr-con.ok { background:#e8f5e9; color:#2e6b32 }
  .cr-rango { font-size:9px; font-weight:400; opacity:.85 }
  .cr-prog-cab div { font-size:11px; font-weight:700 } .cr-prog-cab { margin-bottom:8px }
  .cr-prog-matriz { border-collapse:collapse; width:100%; font-size:7.5px; table-layout:fixed }
  .cr-prog-matriz th, .cr-prog-matriz td { border:1px solid #333; padding:1px; text-align:center; color:#000; background:#fff }
  .cr-prog-matriz .cr-prog-area { text-align:left; width:150px; white-space:nowrap; overflow:hidden; font-size:8px }
  .cr-prog-matriz tr.verde td.si { background:#D8E4BC } .cr-prog-matriz tr.azul td.si { background:#DAEEF3 }
  .cr-prog-leyendas { display:flex; gap:24px; margin-top:10px; font-size:9px } .cr-prog-leyendas h3 { font-size:10px; margin:0 0 4px }
  .cr-prog-tabla { width:auto; border-collapse:collapse; margin:0; font-size:8px } .cr-prog-tabla td { border:1px solid #999; padding:0 5px; line-height:1.25 }
  .cr-prog-tabla tbody, .cr-prog-matriz tbody { break-inside:auto }
  .cr-prog-matriz td { height:7px; padding:0; line-height:1 } .cr-prog-matriz th { padding:0; font-size:7px }
  .cr-prog-matriz .cr-prog-area { font-size:7px; padding:0 3px; line-height:1.15 }
  .cr-prog-cab div { font-size:9px } .cr-prog-cab { margin-bottom:4px }
  .cr-prog-ley { margin-top:6px; font-size:8px; line-height:1.35; break-inside:avoid } .cr-prog-ley-l { margin:0 0 2px } .cr-prog-ley-l span { white-space:nowrap }
  @page { size: letter landscape; margin: 8mm; }
  tr.dia td { background:#f5f7fa; font-weight:700; color:#24407C }
  td.hora { white-space:nowrap; width:140px } .sub { color:#777; font-size:10px }
  tbody { break-inside:avoid } .tarjeta { margin:0 } .vacio { padding:20px; text-align:center; color:#777 }
  .aviso { background:#EAF0F8; border:1px solid #BAC9E1; padding:10px 12px; border-radius:6px; margin-bottom:12px;
           display:flex; justify-content:space-between; align-items:center; gap:12px; font-size:12px }
  .aviso button { background:#32539C; color:#fff; border:0; border-radius:6px; padding:8px 14px; font-weight:700; cursor:pointer }
  * { -webkit-print-color-adjust:exact; print-color-adjust:exact }
  ${CSS_IMP_CR}
  #hoja > :last-child, #hoja table:last-child { margin-bottom:0 }
  @media print { .aviso { display:none } body { padding:0; margin:0 } }
</style></head><body>
  <div class="aviso"><span>Para PDF elige <em>Guardar como PDF</em>.</span><button onclick="window.print()">Imprimir / Guardar PDF</button></div>
  <div id="hoja">
  <div class="cab"><img src="${esc(logo)}" alt="Ambiente y Salud" />
    <div class="t"><h1>${esc(titulo)}</h1><p><strong>${esc(PLANTA.nombre)}</strong></p></div></div>
  ${html}
  </div>
</body></html>`);
  v.document.close();
  ajustarHojasCr(v);
}

// Que ninguna hoja salga vacía o casi vacía. Se mide lo que ocupa cada parte
// (la hoja carta horizontal con márgenes de 8 mm: 995 × 755 px) y, si la
// última hoja de una parte quedaría con poco (menos de un 40 %), se achica
// todo lo justo para que quepa en una hoja menos (hasta un 75 %). Las partes
// son lo que va antes y después de cada salto de hoja (.salto).
function ajustarHojasCr(v) {
  const medir = () => {
    const d = v.document, hoja = d.getElementById("hoja");
    if (!hoja) return;
    const ANCHO = 995, ALTO = 755;
    const antes = hoja.style.cssText;
    hoja.style.width = `${ANCHO}px`;
    const top0 = hoja.getBoundingClientRect().top;
    const cortes = [...hoja.querySelectorAll(".salto")].map((x) => x.getBoundingClientRect().top - top0);
    const fin = hoja.getBoundingClientRect().height;
    hoja.style.cssText = antes;
    let zoom = 1;
    const bordes = [0, ...cortes, fin];
    for (let i = 0; i < bordes.length - 1; i++) {
      const alto = bordes[i + 1] - bordes[i];
      const hojas = alto / ALTO;
      const enteras = Math.floor(hojas), resto = hojas - enteras;
      if (enteras >= 1 && resto > 0.001 && resto < 0.4) zoom = Math.min(zoom, (enteras / hojas) * 0.97);
    }
    zoom = Math.max(0.75, zoom);
    let st = d.getElementById("ajuste-hojas");
    if (!st) { st = d.createElement("style"); st.id = "ajuste-hojas"; d.head.appendChild(st); }
    st.textContent = zoom < 1 ? `@media print { #hoja { zoom: ${zoom.toFixed(3)} } }` : "";
  };
  // Al cargar el logo y las fuentes; y otra vez justo antes de imprimir
  v.addEventListener("load", medir);
  v.addEventListener("beforeprint", medir);
  setTimeout(medir, 300);
}

// ── Programa anual: lo realizado en un área ──────────────────────────────
//
// Al tocar un área del programa anual se abre una hoja con todo lo que el
// técnico registró en esa área durante el año: fecha, hora, punto, técnico,
// resultado y fotos. El programa trae el área escrita como en el documento
// ("Cocina La Caña", "Registros y cárcamos"); se busca entre las áreas de la
// planta con coincideArea (extras.js), en los dos sentidos.
// incluye: fila del programa que agrupa varias áreas (la profunda nocturna).
async function actividadesAreaCr(nombre, anio, areas, incluye) {
  const hoja = document.createElement("div");
  hoja.className = "hoja";
  hoja.innerHTML = `
    <div class="hoja-barra">
      <button class="btn" id="hoja-cerrar">← Volver</button>
      <strong class="cr-act-tit">${esc(nombre)} · ${anio}</strong>
    </div>
    <div class="hoja-cuerpo" id="hoja-cuerpo"><div class="cargando">Cargando…</div></div>`;
  document.body.appendChild(hoja);
  document.body.style.overflow = "hidden";
  $("#hoja-cerrar", hoja).addEventListener("click", () => { hoja.remove(); document.body.style.overflow = ""; });
  const cuerpo = $("#hoja-cuerpo", hoja);

  const nombres = Array.isArray(incluye) && incluye.length ? incluye : [nombre];
  const lista = (areas || []).filter((a) => nombres.some((n) => coincideArea(a.nombre, n) || coincideArea(n, a.nombre)));
  if (!lista.length) {
    cuerpo.innerHTML = `<div class="vacio"><span class="emoji">🔎</span>Esta área del programa todavía no tiene puntos de control con ese nombre en la planta, así que no hay registros que mostrar.</div>`;
    return;
  }
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
  const desde = `${anio}-01-01`;
  const hasta = `${anio}-12-31` < hoy ? `${anio}-12-31` : hoy;
  let regs = [];
  if (desde <= hasta) {
    try {
      const partes = await Promise.all(lista.map((a) =>
        GET(`/inspecciones?sitio_id=${PLANTA.id}&area_id=${a.id}&desde=${desde}&hasta=${hasta}&limite=1000`)));
      regs = partes.flat().sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
    } catch (e) {
      cuerpo.innerHTML = `<div class="error">${esc(e.message)}</div>`;
      return;
    }
  }
  const hechos = regs.filter((i) => !i.motivo_no_realizado);
  const nFotos = regs.reduce((t, i) => t + (Array.isArray(i.fotos) ? i.fotos.length : 0), 0);
  const dias = new Set(regs.map((i) => i.fecha_local || fechaRDp(i.fecha)));
  const estado = (i) => i.motivo_no_realizado
    ? `<span class="marca alerta">No realizado</span>`
    : i.nivel_actividad && i.nivel_actividad !== "ninguna" ? `<span class="marca mal">Actividad ${esc(i.nivel_actividad)}</span>` : `<span class="marca ok">Realizado</span>`;
  cuerpo.innerHTML = `
    <p class="pl-nota">Áreas de la planta: ${lista.map((a) => `<strong>${esc(a.nombre)}</strong>`).join(", ")}${desde > hasta ? "" : ` · del ${fecha(desde)} al ${fecha(hasta)}`}</p>
    <div class="kpis">
      <div class="kpi"><div class="n">${hechos.length}</div><div class="t">Realizados</div></div>
      <div class="kpi"><div class="n">${regs.length - hechos.length}</div><div class="t">No realizados</div></div>
      <div class="kpi"><div class="n">${dias.size}</div><div class="t">Días con servicio</div></div>
      <div class="kpi"><div class="n">${nFotos}</div><div class="t">Fotos</div></div>
    </div>
    ${regs.length ? `<div class="tarjeta">${regs.map((i) => {
      const fotos = Array.isArray(i.fotos) ? i.fotos : [];
      const p = i.asa_puntos_control || {};
      return `
        <div class="registro clicable" data-insp="${esc(i.id)}">
          <div class="cab">
            <div style="flex:1">
              <div class="punto">${esc(p.nombre || p.codigo_visible || "Punto")} ${estado(i)}</div>
              <div class="meta">${esc(i.asa_areas?.nombre || "")}${p.codigo_visible ? ` · ${esc(p.codigo_visible)}` : ""} · ${esc(i.asa_empleados?.nombre_completo || "Técnico no registrado")}</div>
              ${i.motivo_no_realizado ? `<div class="meta">Motivo: ${esc(i.motivo_no_realizado)}</div>` : ""}
              ${fotos.length ? `<div class="cr-act-fotos">${fotos.slice(0, 6).map((f) => `<img src="${esc(f)}" alt="Foto" loading="lazy">`).join("")}${fotos.length > 6 ? `<span class="marca neutra">+${fotos.length - 6}</span>` : ""}</div>` : ""}
            </div>
            <div class="fecha">${esc(fechaHora(i.fecha))}</div>
          </div>
        </div>`;
    }).join("")}</div>
    ${regs.length >= 1000 ? `<p class="pl-nota">Se muestran los 1000 registros más recientes.</p>` : `<p class="pl-nota">Toca un registro para ver el servicio completo; toca una foto para verla en grande.</p>`}`
    : `<div class="vacio"><span class="emoji">📭</span>Todavía no hay servicios registrados en esta área en ${anio}.</div>`}`;

  $$(".cr-act-fotos img", cuerpo).forEach((img) => img.addEventListener("click", (e) => {
    e.stopPropagation();
    const visor = document.createElement("div");
    visor.className = "visor";
    visor.innerHTML = `<img src="${img.src}" alt="Evidencia" />`;
    visor.addEventListener("click", () => visor.remove());
    document.body.appendChild(visor);
  }));
  $$("[data-insp]", cuerpo).forEach((el) => el.addEventListener("click", () => abrirServicio(el.dataset.insp)));
}

// ── Calendario nuevo (todas las plantas menos JOIA) ──────────────────────
//
// Mes: un calendario de lunes a domingo con los servicios de cada día (hora y
// nombre, con el color de su tipo), la agenda de la semana elegida y la tabla
// de servicios con su frecuencia en palabras ("Todos los miércoles") y sus
// días. Año: una tarjeta por servicio con su frecuencia y los 12 meses.
// JOIA se queda con su programa anual oficial y las vistas de antes.
const esJoiaCr = () => /joia/i.test(PLANTA?.nombre || "");

// Servicios escritos casi igual ("Tratamiento de habitación", "Tratamientos
// habitación", "Tratamiento de Habitacion") son el mismo: se agrupan por una
// clave sin acentos, signos, palabras vacías ni plurales.
const VACIAS_CR = new Set(["de", "del", "la", "las", "el", "los", "e", "y", "en", "a", "al", "con", "para", "por"]);
const claveServicioCr = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !VACIAS_CR.has(w))
  .map((w) => (w.length > 5 && w.endsWith("es") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w)).join(" ");

// Tipo de servicio → color (el orden importa: lo primero que coincide)
const CATS_CR = [
  ["hab", "Habitaciones", "#2563eb", /habitaci/],
  ["noc", "Tratamiento nocturno", "#6d28d9", /nocturn/],
  ["roe", "Roedores y cebaderos", "#c2410c", /roedor|cebader|rata/],
  ["reg", "Registros", "#0f766e", /registro|c[aá]rcamo|cancamo/],
  ["ofi", "Oficinas, offices y teatro", "#475569", /oficina|office|teatro|carrito/],
  ["pro", "Tratamiento profundo", "#9f1239", /profund/],
  ["rec", "Recorridos e inspección", "#0369a1", /^recorrido/],
  ["lam", "Lámparas y aerosoles", "#be185d", /l[aá]mpara|aerosol|pilas|pega/],
  ["mos", "Control de moscas y aperturas", "#15803d", /apertura|mosca/],
  ["otr", "Otros servicios", "#0369a1", /./],
];
const catCr = (n) => CATS_CR.find(([, , , rx]) => rx.test(String(n || "").toLowerCase())) || CATS_CR[CATS_CR.length - 1];
// Nombre corto para la casilla del calendario (el completo va en la tabla)
const cortoCr = (n) => {
  let t = String(n || "").replace(/\.\s*$/, "");
  t = t.replace(/^Apertura,?\s*(y\s*)?(Inspecci[oó]n de [aá]reas,\s*)?Control de moscas (en )?([aá]reas? de )?/i, "Moscas: ");
  t = t.replace(/^Control de moscas (en )?([aá]reas? (de )?)?/i, "Moscas: ");
  t = t.replace(/^Aplicaci[oó]n de acci[oó]n prolongada (de |a las |a los |en )?/i, "Acción prolongada: ");
  t = t.replace(/^Recorrido,?\s*(e\s*)?inspecci[oó]n,?\s*(de\s*)?/i, "Recorrido: ");
  t = t.replace(/^Tratamiento nocturno,?\s*/i, "Nocturno: ");
  t = t.replace(/^Tratamientos? (de )?habitaci[oó]n(es)?/i, "Habitaciones");
  return t.replace(/[:,\s]+$/, "") || n;
};
const DIAS_PL = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos"];
const diaSemCr = (d) => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
const unirY = (l) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}` : l[0] || "");
// Cada cuánto se hace, en palabras
function frecuenciaCr(lista) {
  const dias = [...new Set(lista.map((f) => fechaRDp(f.fecha_inicio)))].sort();
  if (!dias.length) return "";
  if (dias.length === 1) return `Una vez (${Number(dias[0].slice(8))} de ${MESES_CR[Number(dias[0].slice(5, 7)) - 1].toLowerCase()})`;
  const ws = [...new Set(dias.map(diaSemCr))].sort();
  const semanas = new Set(dias.map((d) => lunesP(d)));
  const span = Math.round((Date.parse(lunesP(dias[dias.length - 1])) - Date.parse(lunesP(dias[0]))) / 604800000) + 1;
  const meses = new Set(dias.map((d) => d.slice(0, 7)));
  if (ws.length === 7 && dias.length >= span * 6) return "Todos los días";
  if (ws.length <= 4 && dias.length >= 3 && semanas.size >= span * 0.75) return `Todos los ${unirY(ws.map((w) => DIAS_PL[w]))}`;
  if (ws.length >= 5 && ws.length < 7 && semanas.size >= span * 0.75) {
    const faltan = [0, 1, 2, 3, 4, 5, 6].filter((w) => !ws.includes(w));
    return faltan.length === 1 ? `Todos los días menos los ${DIAS_PL[faltan[0]]}` : `Todos los días menos ${unirY(faltan.map((w) => DIAS_PL[w]))}`;
  }
  if (meses.size > 1 && dias.length === meses.size) return "Una vez al mes";
  if (meses.size > 1 && dias.length === meses.size * 2) return "Dos veces al mes";
  return `${dias.length} veces`;
}
// El detalle bajo el servicio, sin códigos internos ("ICB001", "IJ-OO1") que al hotel no le dicen nada
const detalleCr = (f) => { const d = detalleServicioCr(f); return /^[A-Za-z]{1,6}[-_ ]?[0-9Oo]{2,5}$/.test(String(d).trim()) ? "" : d; };
const horaCortaCr = (iso) => horaRDp(iso).replace(":00 ", " ").replace(" a. m.", " am").replace(" p. m.", " pm");
// La hora más común del servicio ("10:00 a. m.–1:00 p. m.")
const horarioCr = (lista) => {
  const c = {};
  for (const f of lista) { const h = `${horaRDp(f.fecha_inicio)}${f.fecha_fin ? `–${horaRDp(f.fecha_fin)}` : ""}`; c[h] = (c[h] || 0) + 1; }
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
};
const chipsCatCr = (cats) => `<div class="crc-ley">${CATS_CR.filter(([k]) => cats.has(k)).map(([, n, c]) => `<span style="--c:${c}">${esc(n)}</span>`).join("")}</div>`;

// Tabla de servicios: nombre, cuándo, horario, días y veces
function htmlTablaServiciosCr(filas, conDias = true) {
  const grupos = porServicioCr(filas).sort((a, b) => CATS_CR.indexOf(catCr(a[0])) - CATS_CR.indexOf(catCr(b[0])) || a[0].localeCompare(b[0], "es"));
  return `<div class="pl-tabla-scroll"><table class="crs">
    <thead><tr><th>Servicio</th><th>Cuándo</th><th>Horario</th>${conDias ? "<th>Días</th>" : ""}<th class="c">Veces</th></tr></thead>
    <tbody>${grupos.map(([n, lista]) => {
      const [, , color] = catCr(n);
      const dias = [...new Set(lista.map((f) => Number(fechaRDp(f.fecha_inicio).slice(8))))].sort((a, b) => a - b);
      const det = detalleCr(lista[0]);
      return `<tr><td><span class="crs-pt" style="--c:${color}"></span><strong>${esc(n)}</strong>${det ? `<div class="crs-sub">${esc(det)}</div>` : ""}</td>
        <td>${esc(frecuenciaCr(lista))}</td><td class="nw">${esc(horarioCr(lista))}</td>
        ${conDias ? `<td class="crs-dias">${dias.map((d) => `<span>${d}</span>`).join("")}</td>` : ""}<td class="c">${lista.length}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}

// Calendario del mes (lunes a domingo)
function htmlCalendarioMesCr(filas, impresion = false) {
  const ini = `${CR.anio}-${String(CR.mes).padStart(2, "0")}-01`, fin = finDeMes(CR.anio, CR.mes);
  const hoy = fechaRDp(new Date());
  const porDia = new Map();
  for (const f of [...filas].sort((a, b) => String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)))) {
    const d = fechaRDp(f.fecha_inicio);
    if (!porDia.has(d)) porDia.set(d, []);
    porDia.get(d).push(f);
  }
  const celdas = [...Array(diaSemCr(ini)).fill(null)];
  for (let d = ini; d <= fin; d = masDiasP(d, 1)) celdas.push(d);
  while (celdas.length % 7) celdas.push(null);
  const cats = new Set(filas.map((f) => catCr(nombreServicioCr(f))[0]));
  const semanas = [];
  for (let i = 0; i < celdas.length; i += 7) semanas.push(celdas.slice(i, i + 7));
  return `
    <table class="crc${impresion ? " imp" : ""} s${semanas.length}">
      <thead><tr>${["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"].map((d) => `<th><span class="l">${d}</span><span class="s">${d.slice(0, 2)}</span></th>`).join("")}</tr></thead>
      <tbody>${semanas.map((sem) => `<tr>${sem.map((d) => {
        if (!d) return `<td class="crc-fuera"></td>`;
        const del = porDia.get(d) || [];
        const tipos = [...new Set(del.map((f) => catCr(nombreServicioCr(f))[0]))];
        return `<td class="crc-dia${d === hoy && !impresion ? " hoy" : ""}${!impresion && d === CR.diaSel ? " sel" : ""}"${impresion ? "" : ` data-dia="${d}"`}>
          <div class="crc-num">${Number(d.slice(8))}</div>
          ${del.map((f) => {
            const n = nombreServicioCr(f);
            return `<div class="crc-it${f.estado === "realizado" ? " ok" : ""}" style="--c:${catCr(n)[2]}" title="${esc(n)}"><b>${esc(horaCortaCr(f.fecha_inicio))}</b> ${esc(cortoCr(n))}</div>`;
          }).join("")}
          <div class="crc-pts">${tipos.map((k) => `<i style="--c:${CATS_CR.find((c) => c[0] === k)[2]}"></i>`).join("")}</div>
        </td>`;
      }).join("")}</tr>`).join("")}</tbody>
    </table>
    ${chipsCatCr(cats)}`;
}

// Agenda de la semana del día elegido (en el teléfono es lo que se lee)
function htmlAgendaCr(filas) {
  const ini = `${CR.anio}-${String(CR.mes).padStart(2, "0")}-01`, fin = finDeMes(CR.anio, CR.mes);
  const lunes = lunesP(CR.diaSel);
  const hoy = fechaRDp(new Date());
  const dias = [];
  for (let i = 0; i < 7; i++) { const d = masDiasP(lunes, i); if (d >= ini && d <= fin) dias.push(d); }
  return `
    <div class="tarjeta">
      <div class="pl-cab"><h2>🗓 Semana del ${Number(dias[0].slice(8))} al ${Number(dias[dias.length - 1].slice(8))} de ${MESES_CR[CR.mes - 1].toLowerCase()}</h2>
        <button class="btn" id="crc-ver-semana">Ver lo registrado →</button></div>
      ${dias.map((d) => {
        const del = filas.filter((f) => fechaRDp(f.fecha_inicio) === d).sort((a, b) => String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)));
        return `<div class="crc-ag${d === hoy ? " hoy" : ""}${d === CR.diaSel ? " sel" : ""}">
          <div class="crc-ag-f"><b>${Number(d.slice(8))}</b><span>${DIAS_P[diaSemCr(d)].slice(0, 3)}</span></div>
          <div class="crc-ag-l">${del.length ? del.map((f) => {
            const n = nombreServicioCr(f);
            const det = detalleCr(f);
            return `<div class="crc-ag-it" style="--c:${catCr(n)[2]}"><span class="h">${esc(horaRDp(f.fecha_inicio))}${f.fecha_fin ? `–${esc(horaRDp(f.fecha_fin))}` : ""}</span>
              ${esc(n)}${f.estado === "realizado" ? ` <span class="marca ok">realizado</span>` : ""}${det ? `<div class="s">${esc(det)}</div>` : ""}</div>`;
          }).join("") : `<div class="s">Sin servicios programados</div>`}</div>
        </div>`;
      }).join("")}
    </div>`;
}

function htmlMesNuevoCr(filas) {
  if (!filas.length) return `<div class="vacio"><span class="emoji">📅</span>No hay servicios programados en ${MESES_CR[CR.mes - 1]} ${CR.anio}.</div>`;
  const grupos = porServicioCr(filas);
  const hechos = filas.filter((f) => f.estado === "realizado").length;
  return `
    <div class="kpis">
      <div class="kpi"><div class="n">${filas.length}</div><div class="t">Servicios programados</div></div>
      <div class="kpi"><div class="n">${grupos.length}</div><div class="t">Tipos de servicio</div></div>
      <div class="kpi ok"><div class="n">${hechos}</div><div class="t">Marcados realizados</div></div>
    </div>
    <div class="tarjeta"><p class="pl-nota">Toca un día para ver su semana abajo. Cada color es un tipo de servicio.</p>${htmlCalendarioMesCr(filas)}</div>
    <div id="crc-agenda">${htmlAgendaCr(filas)}</div>
    <div class="tarjeta"><h2>📋 Servicios de ${MESES_CR[CR.mes - 1].toLowerCase()}</h2>${htmlTablaServiciosCr(filas)}</div>`;
}

function htmlImpresionMesCr(filas) {
  if (!filas.length) return `<p>No hay servicios programados en ${MESES_CR[CR.mes - 1]} ${CR.anio}.</p>`;
  return `${htmlCalendarioMesCr(filas, true)}
    <div class="salto"><h2 class="crs-tit">Servicios de ${MESES_CR[CR.mes - 1].toLowerCase()} ${CR.anio}: cuándo, a qué hora y qué días</h2>${htmlTablaServiciosCr(filas)}</div>`;
}

// Año: una tarjeta por servicio con su frecuencia y los 12 meses
function htmlAnioNuevoCr(filas, impresion = false) {
  if (!filas.length) return `<div class="vacio"><span class="emoji">📅</span>No hay servicios programados en ${CR.anio}.</div>`;
  const grupos = porServicioCr(filas).sort((a, b) => CATS_CR.indexOf(catCr(a[0])) - CATS_CR.indexOf(catCr(b[0])) || a[0].localeCompare(b[0], "es"));
  const mesDe = (f) => Number(fechaRDp(f.fecha_inicio).slice(5, 7));
  if (impresion) {
    return `<table class="crs crs-anio"><thead><tr><th>Servicio</th><th>Cuándo</th><th>Horario</th>${MESES_CR.map((m) => `<th class="c">${m.slice(0, 3)}</th>`).join("")}<th class="c">Total</th></tr></thead>
      <tbody>${grupos.map(([n, lista]) => `<tr><td><span class="crs-pt" style="--c:${catCr(n)[2]}"></span><strong>${esc(n)}</strong></td><td>${esc(frecuenciaCr(lista))}</td><td class="nw">${esc(horarioCr(lista))}</td>
        ${MESES_CR.map((_, i) => { const k = lista.filter((f) => mesDe(f) === i + 1).length; return `<td class="c${k ? " si" : ""}">${k || ""}</td>`; }).join("")}<td class="c"><b>${lista.length}</b></td></tr>`).join("")}</tbody></table>
      ${chipsCatCr(new Set(grupos.map(([n]) => catCr(n)[0])))}`;
  }
  return `
    <div class="kpis">
      <div class="kpi"><div class="n">${filas.length}</div><div class="t">Servicios programados en ${CR.anio}</div></div>
      <div class="kpi"><div class="n">${grupos.length}</div><div class="t">Tipos de servicio</div></div>
    </div>
    <p class="pl-nota">Cada servicio con cada cuánto se hace; en color, los meses en que está programado (el número es cuántas veces). Toca un mes para abrirlo.</p>
    <div class="cra-lista">${grupos.map(([n, lista]) => {
      const [, , color] = catCr(n);
      return `<div class="cra" style="--c:${color}">
        <div class="cra-t">${esc(n)}</div>
        <div class="cra-f">${esc(frecuenciaCr(lista))} · ${esc(horarioCr(lista))}</div>
        <div class="cra-m">${MESES_CR.map((m, i) => { const k = lista.filter((f) => mesDe(f) === i + 1).length;
          return `<button type="button" class="${k ? "si" : ""}" data-mes="${i + 1}" title="${m}: ${k} vez/veces">${m.slice(0, 1)}${k ? `<small>${k}</small>` : ""}</button>`; }).join("")}</div>
      </div>`;
    }).join("")}</div>`;
}

// Estilos que necesita la hoja impresa (la ventana aparte no carga estilos.css)
const CSS_IMP_CR = `
  .crc{width:100%;border-collapse:collapse;table-layout:fixed}
  .crc th{background:#24407C;color:#fff;text-align:center;font-size:10px;padding:4px}
  .crc th .s{display:none}
  .crc td{border:1px solid #cfd8e6;vertical-align:top;padding:2px 3px;height:100px}
  .crc.s6 td{height:84px} .crc.s6 .crc-it{font-size:8px;line-height:1.2;margin:1px 0}
  .crc.s4 td{height:120px}
  /* Nunca empujar el calendario entero a otra hoja: si no cabe, se corta por semana */
  .crc tbody{break-inside:auto} .crc tr{break-inside:avoid;page-break-inside:avoid}
  .cab{break-after:avoid;page-break-after:avoid}
  .crc td.crc-fuera{background:#f1f4f9}
  .crc .crc-num{font-weight:800;color:#24407C;font-size:12px}
  .crc .crc-it{font-size:9px;line-height:1.3;border-left:3px solid var(--c);background:#f5f7fb;padding:0 3px;margin:1.5px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .crc .crc-it.ok{background:#e8f5e9}
  .crc .crc-pts{display:none}
  .crc-ley{margin-top:6px;font-size:9.5px;display:flex;flex-wrap:wrap;gap:4px 12px}
  .crc-ley span::before{content:"";display:inline-block;width:9px;height:9px;border-radius:2px;background:var(--c);margin-right:4px;vertical-align:-1px}
  .crs{width:100%;border-collapse:collapse;font-size:10px}
  .crs th{background:#EAF0F8;color:#24407C}
  .crs td{border-bottom:1px solid #e3e8ef;vertical-align:middle}
  .crs .c{text-align:center} .crs .nw{white-space:nowrap} .crs td.si{background:#EAF0F8;font-weight:700;color:#24407C}
  .crs-pt{display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--c);margin-right:5px}
  .crs-sub{color:#777;font-size:9px;margin-left:13px}
  .crs-dias span{display:inline-block;min-width:17px;text-align:center;background:#EAF0F8;color:#24407C;border-radius:3px;margin:1px;font-weight:700;font-size:9px}
  .crs-tit{font-size:14px;color:#24407C;margin:0 0 8px}
  .salto{break-before:page;page-break-before:always}
`;
