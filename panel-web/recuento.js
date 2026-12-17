// recuento.js — Panel: Recuento de todas las plantas
//
// El mismo recuento del Historial del portal, pero de todos los hoteles a la
// vez: una fila por planta y una columna por tipo de punto (habitaciones,
// registros, aperturas, profundas, cebaderos, lámparas, dispensadores, office
// y carritos), con realizados / puntos y el % de cumplimiento en el período.
// Tocar una planta despliega su detalle por tipo. Se imprime en una hoja
// horizontal.
//
// Se carga antes de app.js y aporta MODULOS_EXTRA_14.

const MODULOS_EXTRA_14 = [
  { key: "recuento", label: "Recuento", ic: "🧮", seccion: "operacion", roles: ["admin", "operaciones", "comercial"], view: viewRecuento },
];

// Columnas: los tipos de punto se agrupan por categoría ("Apertura" y
// "Apertura y Recorrido" son Aperturas). Lo que no cae en ninguna va a "Otros".
const CATS_RC = [
  ["hab", "Habitaciones", "🛏", /habitaci/],
  ["reg", "Registros", "🕳", /registro|carcamo|cancamo/],
  ["ape", "Aperturas", "🚪", /apertura/],
  ["pro", "Profundas", "🌙", /profund/],
  ["ceb", "Cebaderos", "🐀", /cebader|roedor|rata/],
  ["lam", "Lámparas", "💡", /lampara|pega|mosca/],
  ["dis", "Dispensadores", "🧴", /dispens|aerosol/],
  ["off", "Office y carritos", "🛒", /office|carrito/],
  ["otr", "Otros", "📍", /./],
];
const normRC = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const catRC = (t) => (CATS_RC.find(([, , , rx]) => rx.test(normRC(`${t.nombre} ${t.codigo || ""}`))) || CATS_RC[CATS_RC.length - 1])[0];
const claseRC = (p) => (p >= 80 ? "ok" : p >= 50 ? "med" : "mal");
const nRC = (v) => Number(v || 0).toLocaleString("es-DO");
let RC = { desde: null, hasta: null, buscar: "", abiertas: new Set(), orden: "nombre", datos: null };

function sumarRC(lista) {
  const t = { puntos: 0, realizados: 0, servicios: 0, no_realizados: 0, sin_servicio: 0, ultimo: null };
  for (const x of lista) {
    t.puntos += x.puntos; t.realizados += x.realizados; t.servicios += x.servicios;
    t.no_realizados += x.no_realizados; t.sin_servicio += x.sin_servicio;
    if (x.ultimo && (!t.ultimo || x.ultimo > t.ultimo)) t.ultimo = x.ultimo;
  }
  t.cumplimiento = t.puntos ? Math.round((t.realizados / t.puntos) * 100) : 0;
  return t;
}
// Por planta: cada categoría con sus totales
function porCategoriaRC(pl) {
  const m = {};
  for (const [k] of CATS_RC) m[k] = sumarRC(pl.tipos.filter((t) => catRC(t) === k));
  return m;
}

async function viewRecuento(content) {
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
  if (!RC.desde) { RC.desde = `${hoy.slice(0, 8)}01`; RC.hasta = hoy; }
  content.innerHTML = `
    <div class="card">
      <div class="toolbar rc-barra">
        <label class="rc-campo">Desde <input type="date" id="rc-desde" value="${RC.desde}" max="${hoy}"></label>
        <label class="rc-campo">Hasta <input type="date" id="rc-hasta" value="${RC.hasta}" max="${hoy}"></label>
        <select id="rc-rango">
          <option value="">Período…</option>
          <option value="mes">Este mes</option><option value="mes-1">Mes pasado</option>
          <option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option><option value="90">Últimos 90 días</option>
        </select>
        <select id="rc-orden">
          <option value="nombre">Ordenar por nombre</option>
          <option value="menos">Menor cumplimiento primero</option>
          <option value="mas">Mayor cumplimiento primero</option>
        </select>
        <input type="search" id="rc-buscar" placeholder="🔍 Buscar planta…" value="${esc(RC.buscar)}">
        <span class="toolbar-sep"></span>
        <button class="btn btn-primary btn-sm" id="rc-imprimir">🖨 Imprimir</button>
      </div>
      <div id="rc-cuerpo"><div class="center-msg">Cargando el recuento de todas las plantas…</div></div>
    </div>`;
  const cargar = async () => {
    RC.desde = $("#rc-desde").value || RC.desde;
    RC.hasta = $("#rc-hasta").value || RC.hasta;
    if (RC.hasta < RC.desde) [RC.desde, RC.hasta] = [RC.hasta, RC.desde];
    $("#rc-cuerpo").innerHTML = `<div class="center-msg">Cargando el recuento de todas las plantas…</div>`;
    try {
      RC.datos = await get(`/puntos/recuento-plantas?${new URLSearchParams({ desde: RC.desde, hasta: RC.hasta })}`);
    } catch (e) {
      $("#rc-cuerpo").innerHTML = `<div class="form-error" style="display:block">${/404|not found|no encontr/i.test(e.message)
        ? "El servidor todavía no tiene el recuento. Hay que actualizar Railway a la versión 2.8.7 o mayor."
        : esc(e.message)}</div>`;
      return;
    }
    pintarRecuento();
  };
  $("#rc-desde").addEventListener("change", cargar);
  $("#rc-hasta").addEventListener("change", cargar);
  $("#rc-rango").addEventListener("change", (e) => {
    const v = e.target.value; if (!v) return;
    let [y, m] = hoy.split("-").map(Number);
    if (v === "mes" || v === "mes-1") {
      if (v === "mes-1") { m--; if (!m) { m = 12; y--; } }
      const ini = `${y}-${String(m).padStart(2, "0")}-01`;
      const fin = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      $("#rc-desde").value = ini; $("#rc-hasta").value = fin < hoy ? fin : hoy;
    } else {
      const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - (Number(v) - 1));
      $("#rc-desde").value = d.toISOString().slice(0, 10); $("#rc-hasta").value = hoy;
    }
    e.target.value = "";
    cargar();
  });
  $("#rc-orden").value = RC.orden;
  $("#rc-orden").addEventListener("change", (e) => { RC.orden = e.target.value; pintarRecuento(); });
  let t;
  $("#rc-buscar").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { RC.buscar = e.target.value.trim(); pintarRecuento(); }, 200); });
  $("#rc-imprimir").addEventListener("click", imprimirRecuento);
  await cargar();
}

function plantasVisiblesRC() {
  const q = normRC(RC.buscar);
  const lista = (RC.datos?.plantas || []).filter((p) => !q || normRC(p.nombre).includes(q));
  const ord = { nombre: (a, b) => a.nombre.localeCompare(b.nombre, "es"),
    menos: (a, b) => a.total.cumplimiento - b.total.cumplimiento || a.nombre.localeCompare(b.nombre, "es"),
    mas: (a, b) => b.total.cumplimiento - a.total.cumplimiento || a.nombre.localeCompare(b.nombre, "es") }[RC.orden];
  return lista.sort(ord);
}
// Qué columnas salen: solo las categorías que algún hotel tiene
const columnasRC = (plantas) => CATS_RC.filter(([k]) => plantas.some((p) => porCategoriaRC(p)[k].puntos));

function celdaRC(c, impresion) {
  if (!c.puntos) return `<td class="rc-na">—</td>`;
  return `<td class="rc-c ${c.realizados === 0 ? "cero" : ""}"><b>${nRC(c.realizados)}</b><span>/${nRC(c.puntos)}</span>
    <div class="rc-p ${claseRC(c.cumplimiento)}">${c.cumplimiento}%</div>${impresion ? "" : `<div class="rc-bar"><i class="${claseRC(c.cumplimiento)}" style="width:${c.cumplimiento}%"></i></div>`}</td>`;
}

function tablaRecuentoRC(plantas, impresion = false) {
  const cols = columnasRC(plantas);
  const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString("es-DO", { day: "numeric", month: "short", timeZone: "America/Santo_Domingo" }) : "—");
  const tot = Object.fromEntries(cols.map(([k]) => [k, sumarRC(plantas.map((p) => porCategoriaRC(p)[k]))]));
  const general = sumarRC(plantas.map((p) => p.total));
  const filaDetalle = (p) => {
    const tipos = [...p.tipos].sort((a, b) => CATS_RC.findIndex(([k]) => k === catRC(a)) - CATS_RC.findIndex(([k]) => k === catRC(b)) || a.nombre.localeCompare(b.nombre, "es"));
    return `<tr class="rc-det"><td colspan="${cols.length + 4}">
      <table class="rc-det-t"><thead><tr><th>Tipo de punto</th><th>Puntos</th><th>Realizados</th><th>Servicios</th><th>No se pudo</th><th>Sin servicio</th><th>Cumplimiento</th><th>Último</th></tr></thead>
      <tbody>${tipos.map((t) => `<tr><td>${CATS_RC.find(([k]) => k === catRC(t))[2]} ${esc(t.nombre)}</td><td>${nRC(t.puntos)}</td><td>${nRC(t.realizados)}</td><td>${nRC(t.servicios)}</td>
        <td>${t.no_realizados}</td><td class="${t.realizados === 0 && t.puntos ? "cero" : ""}">${nRC(t.sin_servicio)}</td><td><b class="rc-p ${claseRC(t.cumplimiento)}">${t.cumplimiento}%</b></td><td>${fecha(t.ultimo)}</td></tr>`).join("")}</tbody></table>
    </td></tr>`;
  };
  return `
    <div class="table-wrap"><table class="rc-t">
      <thead><tr><th class="rc-pl">Planta</th>${cols.map(([, n, ic]) => `<th>${ic}<br>${n}</th>`).join("")}<th>Total</th><th>Cumplimiento</th><th>Último</th></tr></thead>
      <tbody>
        ${plantas.map((p) => {
          const c = porCategoriaRC(p);
          const abierta = !impresion && RC.abiertas.has(p.sitio_id);
          return `<tr class="${impresion ? "" : "clickable"}${abierta ? " abierta" : ""}" data-rc="${esc(p.sitio_id)}">
            <td class="rc-pl"><b>${impresion ? "" : `<span class="rc-flecha">${abierta ? "▾" : "▸"}</span> `}${esc(p.nombre)}</b></td>
            ${cols.map(([k]) => celdaRC(c[k], impresion)).join("")}
            <td class="rc-c"><b>${nRC(p.total.realizados)}</b><span>/${nRC(p.total.puntos)}</span><div class="rc-s">${nRC(p.total.servicios)} serv.${p.total.no_realizados ? ` · ${p.total.no_realizados} no` : ""}</div></td>
            <td><b class="rc-p grande ${claseRC(p.total.cumplimiento)}">${p.total.cumplimiento}%</b></td>
            <td class="rc-ult">${fecha(p.total.ultimo)}</td>
          </tr>${abierta ? filaDetalle(p) : ""}`;
        }).join("")}
        <tr class="rc-tot"><td class="rc-pl">Total · ${plantas.length} plantas</td>
          ${cols.map(([k]) => celdaRC(tot[k], true)).join("")}
          <td class="rc-c"><b>${nRC(general.realizados)}</b><span>/${nRC(general.puntos)}</span><div class="rc-s">${nRC(general.servicios)} serv.</div></td>
          <td><b class="rc-p grande ${claseRC(general.cumplimiento)}">${general.cumplimiento}%</b></td><td></td></tr>
      </tbody>
    </table></div>`;
}

function pintarRecuento() {
  const caja = $("#rc-cuerpo");
  if (!caja || !RC.datos) return;
  const plantas = plantasVisiblesRC();
  if (!plantas.length) { caja.innerHTML = `<div class="center-msg">Ninguna planta coincide con la búsqueda.</div>`; return; }
  const g = sumarRC(plantas.map((p) => p.total));
  const fechaL = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es-DO", { day: "numeric", month: "long", year: "numeric" });
  caja.innerHTML = `
    <p class="text-muted" style="margin:4px 0 10px">Del ${fechaL(RC.desde)} al ${fechaL(RC.hasta)}. En cada casilla: puntos <b>realizados</b> / puntos que tiene el hotel, y el % de cumplimiento. Toca una planta para ver su detalle por tipo.</p>
    <div class="kpi-grid">
      <div class="kpi-card"><div class="lbl">Plantas</div><div class="val">${plantas.length}</div></div>
      <div class="kpi-card"><div class="lbl">Puntos de control</div><div class="val">${nRC(g.puntos)}</div></div>
      <div class="kpi-card g"><div class="lbl">Realizados</div><div class="val">${nRC(g.realizados)}</div></div>
      <div class="kpi-card"><div class="lbl">Servicios hechos</div><div class="val">${nRC(g.servicios)}</div></div>
      <div class="kpi-card ${g.no_realizados ? "w" : ""}"><div class="lbl">No se pudo</div><div class="val">${nRC(g.no_realizados)}</div></div>
      <div class="kpi-card ${g.cumplimiento >= 80 ? "g" : g.cumplimiento >= 50 ? "w" : "r"}"><div class="lbl">Cumplimiento</div><div class="val">${g.cumplimiento}%</div></div>
    </div>
    ${tablaRecuentoRC(plantas)}`;
  $$("#rc-cuerpo tr[data-rc]").forEach((tr) => tr.addEventListener("click", () => {
    const id = tr.dataset.rc;
    RC.abiertas.has(id) ? RC.abiertas.delete(id) : RC.abiertas.add(id);
    pintarRecuento();
  }));
}

// Hoja horizontal con la tabla de todas las plantas (sin el detalle desplegado)
function imprimirRecuento() {
  if (!RC.datos) return;
  const plantas = plantasVisiblesRC();
  const g = sumarRC(plantas.map((p) => p.total));
  const fechaL = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es-DO", { day: "numeric", month: "long", year: "numeric" });
  const v = window.open("", "_blank");
  if (!v) return toast("El navegador bloqueó la ventana. Permite las ventanas emergentes.", true);
  const logo = new URL("assets/logo-asa.png", location.href).href;
  v.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Recuento de plantas · ${esc(RC.desde)} a ${esc(RC.hasta)}</title>
  <style>
    @page { margin: 8mm; }
    body { font-family: -apple-system, "Segoe UI", Roboto, sans-serif; color:#1c2433; margin:0; padding:9mm; font-size:10.5px }
    .hoja { width:1000px }
    .cab { display:flex; justify-content:space-between; align-items:center; border-bottom:3px solid #4A7D4D; padding-bottom:6px; margin-bottom:8px }
    .cab img { height:38px } .cab h1 { margin:0; font-size:17px; color:#24407C } .cab p { margin:2px 0 0; color:#5b6474 }
    .kpis { display:flex; gap:8px; margin:0 0 8px } .kpis div { border:1px solid #d6dce8; border-radius:7px; padding:4px 10px }
    .kpis b { display:block; font-size:15px; color:#24407C } .kpis span { font-size:9px; color:#5b6474 }
    .rc-t { width:100%; border-collapse:collapse; table-layout:auto }
    .rc-t th { background:#24407C; color:#fff; font-size:9px; padding:4px 3px; text-align:center; line-height:1.15 }
    .rc-t td { border-bottom:1px solid #e3e8ef; padding:3px 3px; text-align:center; vertical-align:middle }
    .rc-pl { text-align:left !important; white-space:nowrap; font-size:10px }
    .rc-c b { font-size:10.5px } .rc-c span { color:#64748b; font-size:9px } .rc-s { font-size:8.5px; color:#64748b }
    .rc-p { font-weight:800; font-size:9.5px } .rc-p.grande { font-size:11px } .ok { color:#2e7d32 } .med { color:#b45309 } .mal { color:#c62828 }
    .rc-na { color:#b6bec9 } .cero { background:#fdecea } .rc-tot td { background:#f5f7fb; font-weight:800 } .rc-ult { white-space:nowrap }
    tr { break-inside:avoid } thead { display:table-header-group } * { -webkit-print-color-adjust:exact; print-color-adjust:exact }
    .aviso { background:#EAF0F8; border:1px solid #BAC9E1; padding:8px 10px; border-radius:6px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center }
    .aviso button { background:#32539C; color:#fff; border:0; border-radius:6px; padding:7px 12px; font-weight:700; cursor:pointer }
    @media print { .aviso { display:none } body { padding:0 } }
  </style></head><body>
    <div class="aviso"><span>Para PDF elige <em>Guardar como PDF</em>.</span><button onclick="window.print()">Imprimir / Guardar PDF</button></div>
    <div class="hoja" id="hoja"><div class="cab"><div><h1>Recuento de inspecciones por planta</h1><p>Del ${esc(fechaL(RC.desde))} al ${esc(fechaL(RC.hasta))} · realizados / puntos del hotel y % de cumplimiento</p></div><img src="${esc(logo)}"></div>
    <div class="kpis">
      <div><b>${plantas.length}</b><span>plantas</span></div><div><b>${nRC(g.puntos)}</b><span>puntos</span></div>
      <div><b>${nRC(g.realizados)}</b><span>realizados</span></div><div><b>${nRC(g.servicios)}</b><span>servicios</span></div>
      <div><b>${nRC(g.no_realizados)}</b><span>no se pudo</span></div><div><b class="${claseRC(g.cumplimiento)}">${g.cumplimiento}%</b><span>cumplimiento</span></div>
    </div>
    ${tablaRecuentoRC(plantas, true)}</div>
    <style id="ajuste"></style>
    <script>
      // Encoge la hoja para que quepa en UNA página, sea horizontal o vertical (el Chrome de Android
      // no respeta "landscape"). Si con letra muy pequeña no cabe, se ajusta solo al ancho y sigue en otra página.
      function ajustar() {
        var h = document.getElementById("hoja"), alto = h.scrollHeight, ancho = h.scrollWidth;
        var mm = 96 / 25.4, corto = 186 * mm, largo = 255 * mm, MIN = 0.5;
        function cabe(w, a) { return Math.min(1, Math.min(w / ancho, a / alto) * 0.97); }
        function z(w, a) { var f = cabe(w, a); return f < MIN ? Math.min(0.75, (w / ancho) * 0.97) : f; }
        // Se elige la orientación en que la hoja sale más grande (en PC el navegador la respeta)
        var hor = cabe(largo, corto), ver = cabe(corto, largo);
        var orient = (hor >= ver || Math.max(hor, ver) < MIN) ? "landscape" : "portrait";
        document.getElementById("ajuste").textContent = "@page { size: " + orient + "; margin: 8mm }" +
          "@media print and (orientation: landscape) { .hoja { zoom:" + z(largo, corto).toFixed(3) + " } }" +
          "@media print and (orientation: portrait) { .hoja { zoom:" + z(corto, largo).toFixed(3) + " } }";
      }
      ajustar(); window.addEventListener("load", ajustar);
    <\/script>
  </body></html>`);
  v.document.close();
}
