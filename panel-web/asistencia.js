// ═════════════════════════════════════════════════════════════════════════
// asistencia.js — Técnicos → 🕒 Asistencia (entrada y salida con el QR del hotel)
//
//   Hoy          → quién está dentro, quién llegó tarde, quién no ha marcado
//   Reporte      → por fechas, con totales por técnico, Excel e impresión
//   Horarios     → horario por técnico, plantillas, excepciones y ajustes
//   Hoteles y QR → cotejo para activar la asistencia hotel por hotel y su QR
//
// Datos: /asistencia/* (backend/routes/asistencia.js). Se carga antes de
// tecnicos.js, que la muestra como pestaña (admin y operaciones).
// ═════════════════════════════════════════════════════════════════════════

const ASIS = { sub: null, hoteles: null, timer: null };
const ASIS_DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const ASIS_ESTADO = {
  dentro: ["Dentro", "badge-green"], salio: ["Salió", "badge-gray"], sin_salida: ["Sin salida", "badge-red"],
  ausente: ["No ha marcado", "badge-red"], por_llegar: ["Por llegar", "badge-gray"], libre: ["Libre hoy", "badge-gray"],
  permiso: ["Permiso", "badge-cyan"], trabajo_en_permiso: ["Trabajó en permiso", "badge-cyan"], sin_horario: ["Sin horario", "badge-gray"],
};
const asisFechaHoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
const asisHora = (iso) => (iso ? new Date(iso).toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit", timeZone: "America/Santo_Domingo" }) : "—");
const asisHM = (min) => (min ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}` : "—");
const asisDist = (m) => (m == null ? "" : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
const asisFechaTxt = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es-DO", { weekday: "short", day: "numeric", month: "short" });

async function cargarHotelesAsis(force = false) {
  if (!ASIS.hoteles || force) ASIS.hoteles = await get("/asistencia/config");
  return ASIS.hoteles;
}

async function viewAsistencia(content) {
  clearInterval(ASIS.timer);
  if (!ASIS.sub) {
    // Si todavía no hay ningún hotel activado, se empieza por el cotejo
    try { const c = await cargarHotelesAsis(true); ASIS.sub = c.hoteles.some((h) => h.activo) ? "hoy" : "hoteles"; }
    catch { ASIS.sub = "hoy"; }
  }
  const tabs = [["hoy", "Hoy"], ["reporte", "Reporte"], ["horarios", "Horarios"], ["hoteles", "🏨 Hoteles y QR"]];
  content.innerHTML = `
    <div class="subtabs asis-sub">${tabs.map(([k, l]) => `<div class="subtab ${ASIS.sub === k ? "active" : ""}" data-a="${k}">${l}</div>`).join("")}</div>
    <div id="asis-zona"></div>`;
  $$(".asis-sub .subtab", content).forEach((t) => t.addEventListener("click", () => { ASIS.sub = t.dataset.a; viewAsistencia(content); }));
  const zona = $("#asis-zona", content);
  if (ASIS.sub === "reporte") return asisReporte(zona);
  if (ASIS.sub === "horarios") return asisHorarios(zona);
  if (ASIS.sub === "hoteles") return asisHoteles(zona);
  return asisHoy(zona);
}

// ─────────────────────────────────────────────────────────────────────────
// HOY
// ─────────────────────────────────────────────────────────────────────────
async function asisHoy(zona) {
  let cfg = { hoteles: [] };
  try { cfg = await cargarHotelesAsis(); } catch {}
  const activos = cfg.hoteles.filter((h) => h.activo);
  zona.innerHTML = `
    <div class="toolbar">
      <select id="asis-hoy-hotel"><option value="">Todos los hoteles activos (${activos.length})</option>
        ${activos.map((h) => `<option value="${esc(h.sitio_id)}">${esc(h.nombre)}</option>`).join("")}</select>
      <span class="toolbar-sep"></span>
      <span class="text-muted" id="asis-hoy-hora"></span>
      <button class="btn btn-sm" id="asis-hoy-act">↻ Actualizar</button>
    </div>
    <div id="asis-hoy-cuerpo"><div class="center-msg">Cargando…</div></div>`;
  const pintar = async () => {
    const caja = $("#asis-hoy-cuerpo");
    if (!caja) return clearInterval(ASIS.timer);
    try {
      const sitio = $("#asis-hoy-hotel").value;
      const r = await get(`/asistencia/hoy${sitio ? `?sitio_id=${encodeURIComponent(sitio)}` : ""}`);
      $("#asis-hoy-hora").textContent = `${asisFechaTxt(r.fecha)} · ${r.hora}`;
      const n = (e) => r.filas.filter((f) => e.includes(f.estado)).length;
      const tarde = r.filas.filter((f) => f.tarde).length;
      const rev = r.filas.reduce((s, f) => s + (f.revision || 0), 0);
      if (!r.hoteles_activos) {
        caja.innerHTML = `<div class="card"><div class="center-msg">Todavía no hay hoteles con asistencia activa.<br><br><button class="btn btn-primary" id="asis-ir-hoteles">🏨 Activar hoteles</button></div></div>`;
        $("#asis-ir-hoteles").addEventListener("click", () => { ASIS.sub = "hoteles"; viewAsistencia(zona.parentElement); });
        return;
      }
      caja.innerHTML = `
        <div class="kpi-grid">
          <div class="kpi-card g"><div class="lbl">Dentro</div><div class="val">${n(["dentro"])}</div></div>
          <div class="kpi-card w"><div class="lbl">Llegaron tarde</div><div class="val">${tarde}</div></div>
          <div class="kpi-card"><div class="lbl" style="color:var(--danger)">No han marcado</div><div class="val" style="color:var(--danger)">${n(["ausente"])}</div></div>
          <div class="kpi-card"><div class="lbl">Salieron</div><div class="val">${n(["salio"])}</div></div>
          <div class="kpi-card"><div class="lbl">Libres / permiso</div><div class="val">${n(["libre", "permiso"])}</div></div>
          <div class="kpi-card ${rev ? "w" : ""}"><div class="lbl">⚠️ Por revisar</div><div class="val">${rev}</div></div>
        </div>
        <div class="card">
          ${r.filas.length ? `<div class="table-wrap"><table class="data tabla-tarjetas"><thead><tr><th>Técnico</th><th>Horario hoy</th><th>Entrada</th><th>Hotel</th><th>Salida</th><th>Horas</th><th>Estado</th></tr></thead><tbody>
            ${r.filas.map((f) => {
              const [txt, cls] = ASIS_ESTADO[f.estado] || [f.estado, "badge-gray"];
              const u = f.ultima;
              const aviso = f.revision ? ` <span class="badge badge-warn" title="Marcó fuera del radio o sin GPS">⚠️ ${u?.fuera_radio && u?.distancia_m != null ? `a ${asisDist(u.distancia_m)}` : "revisar"}</span>` : "";
              return `<tr class="${f.marcas ? "clickable" : ""}" data-u="${esc(f.usuario_id)}" data-f="${esc(f.fecha)}" data-n="${esc(f.nombre)}">
                <td data-label="Técnico"><b>${esc(f.nombre)}</b>${f.nota ? `<div class="text-muted" style="font-size:11px">${esc(f.nota)}</div>` : ""}</td>
                <td data-label="Horario">${esc(f.horario || "—")}</td>
                <td data-label="Entrada">${asisHora(f.entrada)}${f.tarde ? ` <span class="badge badge-warn">+${f.tarde} min</span>` : ""}</td>
                <td data-label="Hotel">${esc((f.hoteles || []).join(", ") || "—")}</td>
                <td data-label="Salida">${asisHora(f.salida)}</td>
                <td data-label="Horas">${asisHM(f.minutos)}</td>
                <td data-label="Estado"><span class="badge ${cls}">${txt}</span>${aviso}${f.enviada_despues ? ` <span class="badge badge-gray" title="Marcó sin señal">📡</span>` : ""}</td></tr>`;
            }).join("")}</tbody></table></div>`
          : `<div class="empty-row">Nadie con horario ni marcas hoy. Asigna horarios en la pestaña <b>Horarios</b>.</div>`}
          <p class="text-muted" style="font-size:12px;margin:10px 0 0">Solo salen los técnicos con horario asignado o que marcaron hoy. Toca una fila para ver sus marcas y corregirlas.</p>
        </div>`;
      $$("#asis-hoy-cuerpo tr.clickable").forEach((tr) => tr.addEventListener("click", () => modalMarcasDia(tr.dataset.u, tr.dataset.n, tr.dataset.f, pintar)));
    } catch (e) {
      caja.innerHTML = `<div class="card"><div class="center-msg">⚠️ ${esc(e.message)}</div></div>`;
    }
  };
  $("#asis-hoy-hotel").addEventListener("change", pintar);
  $("#asis-hoy-act").addEventListener("click", pintar);
  await pintar();
  ASIS.timer = setInterval(() => { if (document.visibilityState === "visible") pintar(); }, 60000);
}

// Marcas de un técnico en un día: aprobar, anular, cambiar hora, agregar
async function modalMarcasDia(usuarioId, nombre, fecha, alCambiar) {
  let marcas = [];
  try { marcas = await get(`/asistencia/marcas?usuario_id=${encodeURIComponent(usuarioId)}&fecha=${fecha}`); }
  catch (e) { return toast(e.message, true); }
  const cfg = await cargarHotelesAsis().catch(() => ({ hoteles: [] }));
  const est = { ok: "", revision: `<span class="badge badge-warn">⚠️ En revisión</span>`, aprobada: `<span class="badge badge-green">Aprobada</span>`, anulada: `<span class="badge badge-gray">Anulada</span>` };
  openModal({
    title: `${nombre} · ${asisFechaTxt(fecha)}`, large: true, submitLabel: "Agregar marca",
    bodyHTML: `
      ${marcas.length ? `<table class="data"><thead><tr><th>Hora</th><th>Tipo</th><th>Hotel</th><th>Ubicación</th><th>Estado</th><th></th></tr></thead><tbody>
        ${marcas.map((m) => `<tr style="${m.estado === "anulada" ? "opacity:.5;text-decoration:line-through" : ""}">
          <td><b>${asisHora(m.hora)}</b>${m.enviada_despues ? `<div class="text-muted" style="font-size:11px">📡 enviada después</div>` : ""}</td>
          <td>${m.tipo === "entrada" ? "Entrada" : "Salida"}${m.origen === "panel" ? `<div class="text-muted" style="font-size:11px">desde la oficina</div>` : ""}</td>
          <td>${esc(m.hotel || "—")}</td>
          <td>${m.lat != null ? `<a href="https://www.google.com/maps?q=${m.lat},${m.lng}" target="_blank" rel="noopener">📍 ${asisDist(m.distancia_m) || "ver"}</a>` : esc(m.nota || "—")}</td>
          <td>${est[m.estado] || ""}${m.motivo ? `<div class="text-muted" style="font-size:11px">${esc(m.motivo)}${m.registrado_por_nombre ? ` · ${esc(m.registrado_por_nombre)}` : ""}</div>` : ""}</td>
          <td style="white-space:nowrap">${m.estado === "anulada" ? "" : `
            ${m.estado === "revision" ? `<button type="button" class="btn btn-sm" data-ac="aprobada" data-id="${esc(m.id)}">✓ Aprobar</button>` : ""}
            <button type="button" class="btn btn-sm" data-ac="hora" data-id="${esc(m.id)}" data-h="${esc(asisHora24(m.hora))}">🕒 Hora</button>
            <button type="button" class="btn btn-sm" data-ac="anulada" data-id="${esc(m.id)}">✕ Anular</button>`}</td></tr>`).join("")}
      </tbody></table>` : `<div class="empty-row">Sin marcas este día.</div>`}
      <h4 style="margin:18px 0 8px">Agregar una marca (olvidó marcar)</h4>
      <div class="form-grid">
        <div class="form-group"><label>Tipo</label><select name="tipo"><option value="entrada">Entrada</option><option value="salida">Salida</option></select></div>
        <div class="form-group"><label>Hora</label><input type="time" name="hora" required></div>
        <div class="form-group"><label>Hotel</label><select name="sitio_id"><option value="">—</option>${cfg.hoteles.filter((h) => h.activo).map((h) => `<option value="${esc(h.sitio_id)}">${esc(h.nombre)}</option>`).join("")}</select></div>
        <div class="form-group"><label>Motivo (obligatorio)</label><input name="motivo" required placeholder="Ej.: olvidó marcar la salida, lo confirmó el supervisor"></div>
      </div>`,
    onMount: (ov) => {
      $$("button[data-ac]", ov).forEach((b) => b.addEventListener("click", async () => {
        const cuerpo = {};
        if (b.dataset.ac === "hora") {
          const h = prompt("Nueva hora (formato 24 h, ej. 07:05):", b.dataset.h);
          if (!h) return;
          if (!/^\d{1,2}:\d{2}$/.test(h.trim())) return toast("Escribe la hora como 07:05", true);
          cuerpo.hora = h.trim().padStart(5, "0");
          cuerpo.fecha = fecha;
        } else cuerpo.estado = b.dataset.ac;
        const motivo = prompt(b.dataset.ac === "aprobada" ? "Motivo de la aprobación (ej. el GPS falló dentro del hotel):" : "Motivo de la corrección:");
        if (!motivo?.trim()) return toast("La corrección necesita un motivo", true);
        cuerpo.motivo = motivo.trim();
        try { await patch(`/asistencia/marcas/${b.dataset.id}`, cuerpo); toast("Marca corregida"); closeModal(); alCambiar?.(); modalMarcasDia(usuarioId, nombre, fecha, alCambiar); }
        catch (e) { toast(e.message, true); }
      }));
    },
    onSubmit: async (fd) => {
      await post("/asistencia/marcas", { usuario_id: usuarioId, fecha, tipo: fd.get("tipo"), hora: fd.get("hora"), sitio_id: fd.get("sitio_id") || null, motivo: fd.get("motivo") });
      toast("Marca agregada");
      closeModal(); alCambiar?.();
    },
  });
}
const asisHora24 = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/Santo_Domingo" });

// ─────────────────────────────────────────────────────────────────────────
// REPORTE
// ─────────────────────────────────────────────────────────────────────────
async function asisReporte(zona) {
  const hoy = asisFechaHoy();
  const inicioMes = `${hoy.slice(0, 8)}01`;
  let cfg = { hoteles: [] }, hs = { tecnicos: [] };
  try { [cfg, hs] = await Promise.all([cargarHotelesAsis(), get("/asistencia/horarios")]); } catch {}
  zona.innerHTML = `
    <div class="toolbar">
      <label class="text-muted">Desde</label><input type="date" id="ar-desde" value="${inicioMes}">
      <label class="text-muted">Hasta</label><input type="date" id="ar-hasta" value="${hoy}">
      <select id="ar-tec"><option value="">Todos los técnicos</option>${hs.tecnicos.map((t) => `<option value="${esc(t.id)}">${esc(t.nombre)}</option>`).join("")}</select>
      <select id="ar-hotel"><option value="">Todos los hoteles</option>${cfg.hoteles.filter((h) => h.activo).map((h) => `<option value="${esc(h.sitio_id)}">${esc(h.nombre)}</option>`).join("")}</select>
      <button class="btn btn-sm btn-primary" id="ar-ver">Ver</button>
      <span class="toolbar-sep"></span>
      <button class="btn btn-sm" id="ar-excel">⬇ Excel</button>
      <button class="btn btn-sm" id="ar-imprimir">🖨 Imprimir</button>
    </div>
    <div id="ar-cuerpo"><div class="center-msg">Cargando…</div></div>`;
  let ultimo = null;
  const filtros = () => ({ desde: $("#ar-desde").value, hasta: $("#ar-hasta").value, usuario_id: $("#ar-tec").value, sitio_id: $("#ar-hotel").value });
  const ver = async () => {
    const caja = $("#ar-cuerpo");
    caja.innerHTML = `<div class="center-msg">Cargando…</div>`;
    try {
      const qs = new URLSearchParams(Object.entries(filtros()).filter(([, v]) => v));
      const r = ultimo = await get(`/asistencia/reporte?${qs}`);
      caja.innerHTML = `
        <div class="card"><div class="card-head"><h2>Resumen por técnico</h2><span class="text-muted">Tolerancia ${r.ajustes.tolerancia} min · extra desde ${r.ajustes.extra_desde} min</span></div>
          ${r.totales.length ? `<div class="table-wrap"><table class="data tabla-tarjetas"><thead><tr><th>Técnico</th><th>Días</th><th>Horas</th><th>Tardanzas</th><th>Min. tarde</th><th>Horas extra</th><th>Ausencias</th><th>Sin salida</th><th>Permisos</th><th>En revisión</th></tr></thead><tbody>
            ${r.totales.map((t) => `<tr><td data-label="Técnico"><b>${esc(t.nombre)}</b></td><td data-label="Días">${t.dias}</td><td data-label="Horas"><b>${asisHM(t.minutos)}</b></td>
              <td data-label="Tardanzas">${t.tardanzas || "—"}</td><td data-label="Min. tarde">${t.min_tarde || "—"}</td><td data-label="Extra">${asisHM(t.extra)}</td>
              <td data-label="Ausencias">${t.ausencias ? `<span class="badge badge-red">${t.ausencias}</span>` : "—"}</td><td data-label="Sin salida">${t.sin_salida ? `<span class="badge badge-red">${t.sin_salida}</span>` : "—"}</td>
              <td data-label="Permisos">${t.permisos || "—"}</td><td data-label="Revisión">${t.revision ? `<span class="badge badge-warn">${t.revision}</span>` : "—"}</td></tr>`).join("")}
          </tbody></table></div>` : `<div class="empty-row">Sin jornadas en estas fechas.</div>`}
        </div>
        <div class="card"><div class="card-head"><h2>Jornadas</h2><span class="text-muted">Toca una para ver o corregir sus marcas</span></div>
          ${r.filas.length ? `<div class="table-wrap"><table class="data tabla-tarjetas"><thead><tr><th>Técnico</th><th>Fecha</th><th>Horario</th><th>Entrada</th><th>Salida</th><th>Horas</th><th>Tarde</th><th>Extra</th><th>Hotel</th><th>Estado</th></tr></thead><tbody>
            ${r.filas.map((f) => { const [txt, cls] = f.estado === "salio" ? ["Completa", "badge-green"] : ASIS_ESTADO[f.estado] || [f.estado, "badge-gray"];
              return `<tr class="clickable" data-u="${esc(f.usuario_id)}" data-f="${esc(f.fecha)}" data-n="${esc(f.nombre)}"><td data-label="Técnico">${esc(f.nombre)}</td><td data-label="Fecha">${asisFechaTxt(f.fecha)}</td>
                <td data-label="Horario">${esc(f.horario || "—")}</td><td data-label="Entrada">${asisHora(f.entrada)}</td><td data-label="Salida">${asisHora(f.salida)}</td><td data-label="Horas"><b>${asisHM(f.minutos)}</b></td>
                <td data-label="Tarde">${f.tarde ? `<span class="badge badge-warn">+${f.tarde} min</span>` : "—"}</td><td data-label="Extra">${asisHM(f.extra)}</td>
                <td data-label="Hotel">${esc((f.hoteles || []).join(", ") || "—")}</td><td data-label="Estado"><span class="badge ${cls}">${txt}</span>${f.revision ? ` <span class="badge badge-warn">⚠️ ${f.revision}</span>` : ""}${f.temprano ? ` <span class="badge badge-warn">salió −${f.temprano} min</span>` : ""}</td></tr>`; }).join("")}
          </tbody></table></div>` : `<div class="empty-row">Sin jornadas en estas fechas.</div>`}
        </div>`;
      $$("#ar-cuerpo tr.clickable").forEach((tr) => tr.addEventListener("click", () => modalMarcasDia(tr.dataset.u, tr.dataset.n, tr.dataset.f, ver)));
    } catch (e) { caja.innerHTML = `<div class="card"><div class="center-msg">⚠️ ${esc(e.message)}</div></div>`; }
  };
  $("#ar-ver").addEventListener("click", ver);
  $("#ar-excel").addEventListener("click", (e) => exportarPuntosExcel(filtros(), e.currentTarget, "/asistencia/reporte.xlsx", "Excel de asistencia descargado"));
  $("#ar-imprimir").addEventListener("click", () => ultimo && imprimirReporteAsis(ultimo));
  await ver();
}

function imprimirReporteAsis(r) {
  const v = window.open("", "_blank");
  if (!v) return toast("El navegador bloqueó la ventana. Permite las ventanas emergentes.", true);
  const logo = new URL("assets/logo-asa.png", location.href).href;
  v.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Asistencia ${esc(r.desde)} a ${esc(r.hasta)}</title><style>
    @page { size: letter landscape; margin: 10mm } body { font-family: -apple-system,"Segoe UI",Roboto,sans-serif; color:#1c2433; font-size:11px; margin:0 }
    .cab { display:flex; justify-content:space-between; align-items:center; border-bottom:3px solid #4A7D4D; padding-bottom:6px; margin-bottom:10px } .cab img { height:36px }
    h1 { margin:0; font-size:17px; color:#24407C } h2 { font-size:13px; color:#24407C; margin:14px 0 6px }
    table { width:100%; border-collapse:collapse } th { background:#24407C; color:#fff; padding:4px; font-size:10px; text-align:left } td { border-bottom:1px solid #e3e8ef; padding:3px 4px }
    tr { break-inside:avoid } thead { display:table-header-group } * { -webkit-print-color-adjust:exact; print-color-adjust:exact }
    .aviso { background:#EAF0F8; padding:8px; margin-bottom:8px } @media print { .aviso { display:none } }</style></head><body>
    <div class="aviso"><button onclick="window.print()">Imprimir / Guardar PDF</button></div>
    <div class="cab"><div><h1>Reporte de asistencia de técnicos</h1><div>Del ${esc(asisFechaTxt(r.desde))} al ${esc(asisFechaTxt(r.hasta))} · tolerancia ${r.ajustes.tolerancia} min</div></div><img src="${esc(logo)}"></div>
    <h2>Resumen</h2><table><thead><tr><th>Técnico</th><th>Días</th><th>Horas</th><th>Tardanzas</th><th>Min. tarde</th><th>Extra</th><th>Ausencias</th><th>Sin salida</th><th>Permisos</th></tr></thead><tbody>
    ${r.totales.map((t) => `<tr><td><b>${esc(t.nombre)}</b></td><td>${t.dias}</td><td>${asisHM(t.minutos)}</td><td>${t.tardanzas || ""}</td><td>${t.min_tarde || ""}</td><td>${asisHM(t.extra).replace("—", "")}</td><td>${t.ausencias || ""}</td><td>${t.sin_salida || ""}</td><td>${t.permisos || ""}</td></tr>`).join("")}</tbody></table>
    <h2>Jornadas</h2><table><thead><tr><th>Técnico</th><th>Fecha</th><th>Horario</th><th>Entrada</th><th>Salida</th><th>Horas</th><th>Tarde</th><th>Extra</th><th>Hotel</th><th>Estado</th></tr></thead><tbody>
    ${r.filas.map((f) => `<tr><td>${esc(f.nombre)}</td><td>${esc(asisFechaTxt(f.fecha))}</td><td>${esc(f.horario || "")}</td><td>${asisHora(f.entrada).replace("—", "")}</td><td>${asisHora(f.salida).replace("—", "")}</td><td>${asisHM(f.minutos).replace("—", "")}</td><td>${f.tarde ? `+${f.tarde}` : ""}</td><td>${asisHM(f.extra).replace("—", "")}</td><td>${esc((f.hoteles || []).join(", "))}</td><td>${esc(f.estado === "salio" ? "Completa" : (ASIS_ESTADO[f.estado] || [f.estado])[0])}</td></tr>`).join("")}</tbody></table>
  </body></html>`);
  v.document.close();
}

// ─────────────────────────────────────────────────────────────────────────
// HORARIOS
// ─────────────────────────────────────────────────────────────────────────
const asisTxtDia = (d) => (d ? `${d.e}–${d.s}` : "Libre");

async function asisHorarios(zona) {
  zona.innerHTML = `<div class="center-msg">Cargando…</div>`;
  let hs, cfg;
  try { [hs, cfg] = await Promise.all([get("/asistencia/horarios"), cargarHotelesAsis(true)]); }
  catch (e) { zona.innerHTML = `<div class="card"><div class="center-msg">⚠️ ${esc(e.message)}</div></div>`; return; }
  const a = cfg.ajustes;
  const nombreDe = new Map(hs.tecnicos.map((t) => [String(t.id), t.nombre]));
  zona.innerHTML = `
    <div class="card"><div class="card-head"><h2>Ajustes</h2><div class="actions"><button class="btn btn-sm btn-primary" id="ah-guardar-aj">Guardar ajustes</button></div></div>
      <div class="toolbar asis-ajustes" style="margin:0">
        <label>Tolerancia de tardanza <input type="number" id="ah-tol" min="0" max="120" value="${a.tolerancia}" style="width:64px"> min</label>
        <label>Horas extra desde <input type="number" id="ah-extra" min="0" max="240" value="${a.extra_desde}" style="width:64px"> min después de la salida</label>
        <label class="campo-check"><input type="checkbox" id="ah-aviso" ${a.aviso ? "checked" : ""}> Avisarme si alguien no ha marcado</label>
        <label><input type="number" id="ah-aviso-min" min="5" max="240" value="${a.aviso_min}" style="width:64px"> min después de su entrada</label>
      </div>
    </div>
    <div class="card"><div class="card-head"><h2>Horario por técnico</h2>
      <div class="actions"><button class="btn btn-sm btn-primary" id="ah-asignar">🕒 Asignar horario a los marcados</button><button class="btn btn-sm" id="ah-quitar">Quitar horario</button></div></div>
      <p class="text-muted" style="margin:0 0 10px;font-size:13px">Asigna horario solo a los técnicos que marcan con QR. Los que no tienen horario no salen como ausentes.</p>
      <div class="table-wrap"><table class="data"><thead><tr><th><input type="checkbox" id="ah-todos"></th><th>Técnico</th>${ASIS_DIAS.map((d) => `<th>${d}</th>`).join("")}</tr></thead><tbody>
        ${hs.tecnicos.map((t) => `<tr style="${t.activo ? "" : "opacity:.5"}"><td><input type="checkbox" class="ah-sel" value="${esc(t.id)}"></td><td><b>${esc(t.nombre)}</b>${t.activo ? "" : ` <span class="badge badge-gray">inactivo</span>`}</td>
          ${ASIS_DIAS.map((_, i) => `<td style="white-space:nowrap">${t.dias ? (t.dias[i] ? esc(asisTxtDia(t.dias[i])) : `<span class="text-muted">Libre</span>`) : `<span class="text-muted">—</span>`}</td>`).join("")}</tr>`).join("")}
      </tbody></table></div>
    </div>
    <div class="card"><div class="card-head"><h2>Vacaciones, permisos y licencias</h2><div class="actions"><button class="btn btn-sm" id="ah-exc">＋ Agregar</button></div></div>
      ${hs.excepciones.length ? `<table class="data"><thead><tr><th>Técnico</th><th>Desde</th><th>Hasta</th><th>Motivo</th><th></th></tr></thead><tbody>
        ${hs.excepciones.map((x) => `<tr><td>${esc(nombreDe.get(String(x.usuario_id)) || "—")}</td><td>${esc(asisFechaTxt(x.desde))}</td><td>${esc(asisFechaTxt(x.hasta))}</td><td>${esc(x.motivo)}</td><td><button class="btn btn-sm" data-borrar-exc="${esc(x.id)}">🗑</button></td></tr>`).join("")}
      </tbody></table>` : `<div class="empty-row">Ninguna. Esos días el técnico no cuenta como ausente.</div>`}
    </div>`;
  const recargar = () => asisHorarios(zona);
  const marcados = () => $$(".ah-sel:checked").map((c) => c.value);
  $("#ah-todos").addEventListener("change", (e) => $$(".ah-sel").forEach((c) => (c.checked = e.target.checked)));
  $("#ah-guardar-aj").addEventListener("click", async () => {
    try {
      await put("/asistencia/ajustes", { tolerancia: +$("#ah-tol").value, extra_desde: +$("#ah-extra").value, aviso: $("#ah-aviso").checked, aviso_min: +$("#ah-aviso-min").value });
      ASIS.hoteles = null; toast("Ajustes guardados");
    } catch (e) { toast(e.message, true); }
  });
  $("#ah-quitar").addEventListener("click", async () => {
    const ids = marcados();
    if (!ids.length) return toast("Marca primero los técnicos", true);
    if (!confirm(`¿Quitar el horario a ${ids.length} técnico(s)? Dejarán de salir en Hoy y en los avisos.`)) return;
    try { await put("/asistencia/horarios", { usuarios: ids, dias: null }); toast("Horario quitado"); recargar(); } catch (e) { toast(e.message, true); }
  });
  $("#ah-asignar").addEventListener("click", () => {
    const ids = marcados();
    if (!ids.length) return toast("Marca primero los técnicos (casilla a la izquierda)", true);
    const base = hs.tecnicos.find((t) => t.id === ids[0])?.dias || { 1: { e: "07:00", s: "16:00" }, 2: { e: "07:00", s: "16:00" }, 3: { e: "07:00", s: "16:00" }, 4: { e: "07:00", s: "16:00" }, 5: { e: "07:00", s: "16:00" }, 6: { e: "07:00", s: "12:00" } };
    openModal({
      title: `Horario de ${ids.length === 1 ? nombreDe.get(String(ids[0])) : `${ids.length} técnicos`}`, submitLabel: "Guardar horario",
      bodyHTML: `
        ${hs.plantillas.length ? `<div class="form-group"><label>Usar una plantilla</label><select id="ah-plant"><option value="">—</option>${hs.plantillas.map((p) => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join("")}</select></div>` : ""}
        <table class="data"><thead><tr><th>Día</th><th>Trabaja</th><th>Entrada</th><th>Salida</th></tr></thead><tbody>
          ${[1, 2, 3, 4, 5, 6, 0].map((i) => `<tr><td><b>${["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][i]}</b></td>
            <td><input type="checkbox" data-dia="${i}" ${base[i] ? "checked" : ""}></td>
            <td><input type="time" data-e="${i}" value="${base[i]?.e || "07:00"}"></td><td><input type="time" data-s="${i}" value="${base[i]?.s || "16:00"}"></td></tr>`).join("")}
        </tbody></table>
        <p class="text-muted" style="font-size:12px">Si la salida es antes que la entrada (ej. 22:00 a 06:00), el turno termina al día siguiente.</p>
        <div class="form-group"><label>Guardar también como plantilla (opcional)</label><input id="ah-nueva-plant" placeholder="Ej.: Turno A"></div>`,
      onMount: (ov) => {
        $("#ah-plant", ov)?.addEventListener("change", (e) => {
          const p = hs.plantillas.find((x) => x.id === e.target.value);
          if (!p) return;
          for (let i = 0; i < 7; i++) {
            $(`[data-dia="${i}"]`, ov).checked = !!p.dias[i];
            if (p.dias[i]) { $(`[data-e="${i}"]`, ov).value = p.dias[i].e; $(`[data-s="${i}"]`, ov).value = p.dias[i].s; }
          }
        });
      },
      onSubmit: async (_, ov) => {
        const dias = {};
        for (let i = 0; i < 7; i++) dias[i] = $(`[data-dia="${i}"]`, ov).checked ? { e: $(`[data-e="${i}"]`, ov).value, s: $(`[data-s="${i}"]`, ov).value } : null;
        await put("/asistencia/horarios", { usuarios: ids, dias });
        const nombre = $("#ah-nueva-plant", ov).value.trim();
        if (nombre) await put("/asistencia/plantillas", { plantillas: [...hs.plantillas.filter((p) => p.nombre !== nombre), { nombre, dias }] });
        toast("Horario guardado"); closeModal(); recargar();
      },
    });
  });
  $("#ah-exc").addEventListener("click", () => openModal({
    title: "Vacaciones, permiso o licencia",
    bodyHTML: `<div class="form-grid">
      <div class="form-group full"><label>Técnico</label><select name="usuario_id" required><option value="">—</option>${hs.tecnicos.filter((t) => t.activo).map((t) => `<option value="${esc(t.id)}">${esc(t.nombre)}</option>`).join("")}</select></div>
      <div class="form-group"><label>Desde</label><input type="date" name="desde" required value="${asisFechaHoy()}"></div>
      <div class="form-group"><label>Hasta</label><input type="date" name="hasta" required value="${asisFechaHoy()}"></div>
      <div class="form-group full"><label>Motivo</label><select name="motivo"><option>Vacaciones</option><option>Permiso</option><option>Licencia médica</option><option>Día libre cambiado</option><option>Otro</option></select></div></div>`,
    onSubmit: async (fd) => { await post("/asistencia/excepciones", Object.fromEntries(fd)); toast("Guardado"); closeModal(); recargar(); },
  }));
  $$("[data-borrar-exc]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("¿Quitar esta excepción?")) return;
    try { await api(`/asistencia/excepciones/${b.dataset.borrarExc}`, { method: "DELETE" }); recargar(); } catch (e) { toast(e.message, true); }
  }));
}

// ─────────────────────────────────────────────────────────────────────────
// HOTELES Y QR (el cotejo)
// ─────────────────────────────────────────────────────────────────────────
async function asisHoteles(zona) {
  zona.innerHTML = `<div class="center-msg">Cargando…</div>`;
  let cfg;
  try { cfg = await cargarHotelesAsis(true); }
  catch (e) { zona.innerHTML = `<div class="card"><div class="center-msg">⚠️ ${esc(e.message)}</div></div>`; return; }
  const activos = cfg.hoteles.filter((h) => h.activo);
  zona.innerHTML = `
    <div class="asis-nota">Activa la asistencia solo en los hoteles donde vas a pegar el QR. En los hoteles <b>desactivados</b> el QR no marca nada y esos hoteles no salen en el reporte. Las marcas viejas no se borran.</div>
    <div class="card"><div class="card-head"><h2>Hoteles con control de entrada y salida · <span style="color:var(--asa-verde-osc)">${activos.length} activo${activos.length === 1 ? "" : "s"}</span> de ${cfg.hoteles.length}</h2>
      <div class="actions"><input type="search" id="ahq-buscar" placeholder="Buscar hotel…" style="padding:6px 10px;border:1px solid var(--border);border-radius:8px">
      <button class="btn btn-sm" id="ahq-imprimir" ${activos.length ? "" : "disabled"}>🖨 Imprimir QR de los activos</button></div></div>
      <div class="table-wrap"><table class="data tabla-tarjetas"><thead><tr><th style="width:80px">Activo</th><th>Hotel</th><th>Radio permitido</th><th>Fuera del radio</th><th>Ubicación del hotel</th><th>Código QR</th><th>Hoy</th></tr></thead><tbody>
        ${cfg.hoteles.map((h) => `<tr class="${h.activo ? "" : "asis-off"}" data-n="${esc(h.nombre.toLowerCase())}">
          <td data-label="Activo"><label class="asis-sw"><input type="checkbox" data-act="${esc(h.sitio_id)}" ${h.activo ? "checked" : ""}><i></i></label></td>
          <td data-label="Hotel" style="min-width:190px"><b>${esc(h.nombre)}</b><div class="text-muted" style="font-size:12px">${h.activo ? `Activo desde ${esc(asisFechaTxt(h.desde || asisFechaHoy()))}` : "Desactivado"}</div></td>
          ${h.activo ? `
            <td data-label="Radio"><input type="number" min="30" max="5000" step="10" value="${h.radio}" data-radio="${esc(h.sitio_id)}" style="width:76px;padding:5px 7px;border:1px solid var(--border);border-radius:6px"> m</td>
            <td data-label="Fuera del radio"><select data-fuera="${esc(h.sitio_id)}"><option value="revision" ${h.fuera === "revision" ? "selected" : ""}>Marca y queda en revisión</option><option value="bloquear" ${h.fuera === "bloquear" ? "selected" : ""}>No deja marcar</option></select></td>
            <td data-label="Ubicación">${h.centro ? `<a href="https://www.google.com/maps?q=${h.centro.lat},${h.centro.lng}" target="_blank" rel="noopener">📍 ${h.ubicacion_manual ? "fijada a mano" : "del plano / planta"}</a>` : `<span class="badge badge-warn">Sin ubicación: no se mide la distancia</span>`}
              <div><button class="btn btn-sm" data-ubic="${esc(h.sitio_id)}" style="margin-top:4px">Fijar ubicación</button></div></td>
            <td data-label="QR" style="white-space:nowrap"><button class="btn btn-sm" data-ver="${esc(h.sitio_id)}">🏷 Ver / imprimir</button> <button class="btn btn-sm" data-regen="${esc(h.sitio_id)}">↻ Regenerar</button></td>
            <td data-label="Hoy">${h.entradas_hoy} entrada${h.entradas_hoy === 1 ? "" : "s"}${h.revision_hoy ? ` · <span class="badge badge-warn">⚠️ ${h.revision_hoy}</span>` : ""}</td>`
          : `<td>—</td><td>—</td><td>—</td><td class="text-muted">Se crea al activarlo</td><td>—</td>`}
        </tr>`).join("")}
      </tbody></table></div></div>`;
  const recargar = () => asisHoteles(zona);
  const guardar = async (id, cuerpo, msg) => {
    try { await patch(`/asistencia/hoteles/${id}`, cuerpo); toast(msg); ASIS.hoteles = null; return true; }
    catch (e) { toast(e.message, true); return false; }
  };
  $("#ahq-buscar").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    $$("tr[data-n]", zona).forEach((tr) => (tr.style.display = !q || tr.dataset.n.includes(q) ? "" : "none"));
  });
  $$("[data-act]", zona).forEach((c) => c.addEventListener("change", async () => {
    const h = cfg.hoteles.find((x) => x.sitio_id === c.dataset.act);
    if (!c.checked && !confirm(`¿Desactivar la asistencia en ${h.nombre}? Su QR dejará de marcar.`)) { c.checked = true; return; }
    if (await guardar(c.dataset.act, { activo: c.checked }, c.checked ? `Asistencia activada en ${h.nombre}. Ya puedes imprimir su QR.` : "Asistencia desactivada")) recargar();
    else c.checked = !c.checked;
  }));
  $$("[data-radio]", zona).forEach((i) => i.addEventListener("change", () => guardar(i.dataset.radio, { radio: +i.value }, "Radio guardado")));
  $$("[data-fuera]", zona).forEach((s) => s.addEventListener("change", () => guardar(s.dataset.fuera, { fuera: s.value }, "Guardado")));
  $$("[data-ubic]", zona).forEach((b) => b.addEventListener("click", async () => {
    const h = cfg.hoteles.find((x) => x.sitio_id === b.dataset.ubic);
    const v = prompt(`Ubicación de ${h.nombre} (latitud, longitud).\nEn Google Maps: mantén presionado sobre el hotel y copia los números.\nDéjalo vacío para usar la del plano.`, h.ubicacion_manual && h.centro ? `${h.centro.lat}, ${h.centro.lng}` : "");
    if (v === null) return;
    const [lat, lng] = v.split(",").map((x) => x.trim());
    if (await guardar(h.sitio_id, v.trim() ? { lat, lng } : { lat: null, lng: null }, "Ubicación guardada")) recargar();
  }));
  $$("[data-ver]", zona).forEach((b) => b.addEventListener("click", () => imprimirQRAsis([cfg.hoteles.find((x) => x.sitio_id === b.dataset.ver)])));
  $$("[data-regen]", zona).forEach((b) => b.addEventListener("click", async () => {
    const h = cfg.hoteles.find((x) => x.sitio_id === b.dataset.regen);
    if (!confirm(`¿Generar un QR nuevo para ${h.nombre}?\nEl QR pegado ahora DEJARÁ DE SERVIR y habrá que pegar el nuevo.`)) return;
    try { await post(`/asistencia/hoteles/${h.sitio_id}/regenerar`, {}); toast("QR nuevo generado. Imprímelo y reemplaza el anterior."); recargar(); }
    catch (e) { toast(e.message, true); }
  }));
  $("#ahq-imprimir").addEventListener("click", () => imprimirQRAsis(activos));
}

// Hoja con el QR grande de cada hotel (una por página)
function imprimirQRAsis(lista) {
  lista = lista.filter((h) => h?.url);
  if (!lista.length) return toast("No hay QR para imprimir", true);
  const v = window.open("", "_blank");
  if (!v) return toast("El navegador bloqueó la ventana. Permite las ventanas emergentes.", true);
  const logo = new URL("assets/logo-asa.png", location.href).href;
  // El QR se dibuja aquí y se escribe ya hecho (la ventana nueva no carga scripts)
  const svg = (t) => { const q = qrcode(0, "M"); q.addData(t); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); };
  v.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QR de asistencia</title><style>
    @page { size: letter portrait; margin: 14mm } body { font-family: -apple-system,"Segoe UI",Roboto,sans-serif; color:#1c2433; margin:0; text-align:center }
    .hoja { page-break-after: always; padding-top: 6mm } .hoja:last-child { page-break-after: auto }
    img.logo { height: 60px } h1 { font-size: 30px; color:#24407C; margin: 14px 0 4px } h2 { font-size: 22px; margin: 0 0 18px; color:#4A7D4D }
    .qr { width: 120mm; height: 120mm; margin: 0 auto; border: 3px solid #24407C; border-radius: 12px; padding: 6mm } .qr svg { width: 100%; height: 100% }
    ol { text-align:left; max-width: 140mm; margin: 18px auto 0; font-size: 16px; line-height: 1.6 } .pie { margin-top: 14px; color:#64748b; font-size: 12px }
    .aviso { background:#EAF0F8; padding:8px; margin-bottom:8px } @media print { .aviso { display:none } }</style></head><body>
    <div class="aviso"><button onclick="window.print()">Imprimir / Guardar PDF</button></div>
    ${lista.map((h) => `<div class="hoja"><img class="logo" src="${esc(logo)}"><h1>Control de entrada y salida</h1><h2>${esc(h.nombre)}</h2>
      <div class="qr">${svg(h.url)}</div>
      <ol><li>Abre la app <b>ASA Técnico</b> y toca <b>📷 Escanear</b>.</li><li>Escanea este código al <b>llegar</b> y al <b>irte</b>.</li><li>Toca <b>Marcar ENTRADA</b> o <b>Marcar SALIDA</b>.</li></ol>
      <div class="pie">Solo para el personal de Ambiente y Salud. Si este código se daña, pide uno nuevo en la oficina.</div></div>`).join("")}
  </body></html>`);
  v.document.close();
}

// ─────────────────────────────────────────────────────────────────────────
// AVISO: técnicos con horario que no han marcado (admin y operaciones)
// ─────────────────────────────────────────────────────────────────────────
let ASIS_AVISO_T = null;
async function revisarAvisoAsistencia() {
  if (!TOKEN || document.visibilityState !== "visible") return;
  if (!["admin", "operaciones"].includes(USUARIO?.rol)) return;
  try {
    const r = await get("/asistencia/alertas");
    const item = document.querySelector('.nav-item[data-key="tecnicos"]');
    let b = item?.querySelector(".asis-nav-n");
    if (!r.alertas?.length) { b?.remove(); return; }
    if (item && !b) { b = document.createElement("span"); b.className = "asis-nav-n"; b.title = "No han marcado entrada"; item.appendChild(b); }
    if (b) b.textContent = r.alertas.length;
    // Un aviso por técnico por día
    const clave = `asa_asis_avisados_${r.fecha}`;
    let ya = [];
    try { ya = JSON.parse(localStorage.getItem(clave) || "[]"); } catch {}
    const nuevos = r.alertas.filter((a) => !ya.includes(String(a.usuario_id)));
    if (nuevos.length) {
      toast(nuevos.length === 1 ? `🕒 ${nuevos[0].nombre} no ha marcado entrada (le tocaba a las ${nuevos[0].entrada})` : `🕒 ${nuevos.length} técnicos no han marcado entrada: ${nuevos.map((a) => a.nombre.split(" ")[0]).join(", ")}`, true);
      try { localStorage.setItem(clave, JSON.stringify([...ya, ...nuevos.map((a) => String(a.usuario_id))])); } catch {}
    }
  } catch {}
}
function iniciarAvisoAsistencia() {
  clearInterval(ASIS_AVISO_T);
  setTimeout(revisarAvisoAsistencia, 4000);
  ASIS_AVISO_T = setInterval(revisarAvisoAsistencia, 5 * 60000);
}
