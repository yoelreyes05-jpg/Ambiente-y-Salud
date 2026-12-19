// ═════════════════════════════════════════════════════════════════════════
// asistencia.js — Marcar ENTRADA y SALIDA con el QR del hotel
//
// El QR de asistencia lleva ".../#/asis/<código>". Al escanearlo (desde el
// escáner de la app o con la cámara del iPhone) se abre esta pantalla: hotel,
// hora, horario de hoy y si el GPS dice que está dentro del hotel.
//
// Sin señal: la marca se guarda en el teléfono con su hora y se envía sola
// cuando vuelve la conexión (en el panel sale como "enviada después").
// Se carga antes de app.js.
// ═════════════════════════════════════════════════════════════════════════

const CLAVE_COLA_ASIS = "asa_t_asis_cola";
const CLAVE_ULTIMA_ASIS = "asa_t_asis_ultima";

// ¿El texto de un QR es de asistencia? Devuelve el código o null.
function tokenAsistencia(texto) {
  const m = String(texto || "").trim().match(/[#/]asis\/([A-Za-z0-9_-]{8,64})/);
  return m ? m[1] : null;
}

const colaAsis = () => { try { return JSON.parse(localStorage.getItem(CLAVE_COLA_ASIS) || "[]"); } catch { return []; } };
const guardarColaAsis = (c) => { try { localStorage.setItem(CLAVE_COLA_ASIS, JSON.stringify(c)); } catch {} };
const ultimaAsis = () => { try { return JSON.parse(localStorage.getItem(CLAVE_ULTIMA_ASIS) || "null"); } catch { return null; } };
const horaCorta = (d) => new Date(d).toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit", timeZone: "America/Santo_Domingo" });
const duracion = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };
const distTxt = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

// GPS fresco para la marca (hasta 12 s); si no llega, el último del rastreo
function gpsParaMarcar() {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    let listo = false;
    const fin = (v) => { if (!listo) { listo = true; ok(v); } };
    navigator.geolocation.getCurrentPosition(
      (p) => fin({ lat: p.coords.latitude, lng: p.coords.longitude, precision: Math.round(p.coords.accuracy || 0) }),
      () => fin(typeof ubicacionActual === "function" ? ubicacionActual() : null),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );
    setTimeout(() => fin(typeof ubicacionActual === "function" ? ubicacionActual() : null), 13000);
  });
}

function distanciaM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

async function pantallaAsistencia(token) {
  encabezado("🕒 Asistencia", USUARIO?.nombre || "");
  const cuerpo = document.createElement("div");
  cuerpo.className = "contenido";
  cuerpo.innerHTML = `<div class="cargando">Leyendo el código…</div>`;
  app().appendChild(cuerpo);

  // Datos del hotel (con señal) o los guardados la última vez (sin señal)
  let info = null, sinSenal = false;
  try {
    info = await GET(`/asistencia/qr/${encodeURIComponent(token)}`);
    await guardarCache(`asis:${token}`, info);
  } catch (e) {
    if (!esSinSenal(e)) { cuerpo.innerHTML = `<div class="vacio"><span class="emoji">⚠️</span>${esc(e.message)}</div><button class="btn secundario" id="asis-volver">Volver</button>`; $("#asis-volver").onclick = () => (location.hash = "#/ruta"); return; }
    info = await leerCache(`asis:${token}`);
    sinSenal = true;
    if (!info) {
      cuerpo.innerHTML = `<div class="vacio"><span class="emoji">📡</span>Sin señal y es la primera vez que escaneas este código.<br>Muévete a donde haya señal y vuelve a escanear.</div>`;
      return;
    }
    // Lo siguiente según lo último marcado en este teléfono
    const u = ultimaAsis();
    const abierta = u && u.tipo === "entrada" && Date.now() - new Date(u.hora) < 20 * 3600000;
    info = { ...info, siguiente: abierta ? "salida" : "entrada", abierta: abierta ? { hora: u.hora, sitio_nombre: u.hotel } : null };
  }
  if (!info.activo) {
    cuerpo.innerHTML = `<div class="tarjeta"><h2>${esc(info.hotel || "Hotel")}</h2><p>${esc(info.mensaje || "La asistencia no está activa en este hotel.")}</p></div>
      <button class="btn secundario" id="asis-volver">Volver</button>`;
    $("#asis-volver").onclick = () => (location.hash = "#/ruta");
    return;
  }

  const salida = info.siguiente === "salida";
  const pintar = (gps) => {
    let lugar = `<div class="asis-caja gris">📍 Buscando tu ubicación…</div>`;
    if (gps !== undefined) {
      if (!gps) lugar = `<div class="asis-caja ambar">⚠️ No se pudo leer tu ubicación (GPS apagado o sin permiso).${info.fuera === "bloquear" ? " En este hotel hace falta el GPS para marcar." : " La marca quedará en revisión."}</div>`;
      else if (!info.centro) lugar = `<div class="asis-caja gris">📍 Ubicación tomada (±${gps.precision || "?"} m)</div>`;
      else {
        const d = distanciaM(info.centro, gps);
        lugar = d <= info.radio
          ? `<div class="asis-caja verde">📍 Estás dentro del hotel (${distTxt(d)} del centro)</div>`
          : `<div class="asis-caja ambar">⚠️ Estás a ${distTxt(d)} del hotel.${info.fuera === "bloquear" ? " Acércate para poder marcar." : " La marca quedará <b>en revisión</b> para la oficina."}</div>`;
      }
    }
    cuerpo.innerHTML = `
      <div class="tarjeta"><h2>${esc(info.hotel)}</h2>
        <p>${salida && info.abierta ? `Entraste a las ${horaCorta(info.abierta.hora)}${info.abierta.sitio_nombre && info.abierta.sitio_nombre !== info.hotel ? ` en ${esc(info.abierta.sitio_nombre)}` : ""} · llevas ${duracion(Date.now() - new Date(info.abierta.hora))}` : "Código de asistencia"}</p></div>
      <div class="asis-reloj" id="asis-reloj">${horaCorta(new Date())}</div>
      ${info.horario_hoy ? `<p class="asis-horario">${/^(Permiso|Libre)/.test(info.horario_hoy) ? `Hoy: ${esc(info.horario_hoy)}` : `Tu horario hoy: ${esc(info.horario_hoy)}`}</p>` : ""}
      ${sinSenal ? `<div class="asis-caja gris">📡 Sin señal: la marca se guarda en el teléfono con esta hora y se envía sola.</div>` : ""}
      ${lugar}
      <button class="btn grande ${salida ? "peligro" : ""}" id="asis-marcar" ${gps === undefined ? "disabled" : ""}>${salida ? "🚪 Marcar SALIDA" : "✅ Marcar ENTRADA"}</button>
      <button class="btn secundario" id="asis-otro">${salida ? "Marcar ENTRADA en su lugar" : "Marcar SALIDA en su lugar"}</button>
      <button class="btn secundario" id="asis-cancelar">Cancelar</button>`;
    $("#asis-cancelar").onclick = () => (location.hash = "#/ruta");
    $("#asis-otro").onclick = () => { if (confirm(`¿Seguro que quieres marcar ${salida ? "ENTRADA" : "SALIDA"}?`)) marcar(salida ? "entrada" : "salida", gps); };
    $("#asis-marcar").onclick = () => marcar(salida ? "salida" : "entrada", gps);
  };

  const marcar = async (tipo, gps) => {
    const btn = $("#asis-marcar");
    if (btn) { btn.disabled = true; btn.textContent = "Marcando…"; }
    const marca = { token, tipo, lat: gps?.lat ?? null, lng: gps?.lng ?? null, precision: gps?.precision ?? null,
      clave_local: `as-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, hora_local: new Date().toISOString() };
    try {
      const r = await POST("/asistencia/marcar", { ...marca, hora: undefined });
      recordarMarca(tipo, r.marca?.hora || marca.hora_local, info.hotel);
      confirmar(tipo, r.marca?.hora || marca.hora_local, r.fuera, r.repetida);
    } catch (e) {
      if (esSinSenal(e)) {
        guardarColaAsis([...colaAsis(), marca]);
        recordarMarca(tipo, marca.hora_local, info.hotel);
        confirmar(tipo, marca.hora_local, false, false, true);
      } else {
        aviso(e.message, "error");
        if (btn) { btn.disabled = false; btn.textContent = tipo === "salida" ? "🚪 Marcar SALIDA" : "✅ Marcar ENTRADA"; }
      }
    }
  };

  const confirmar = (tipo, hora, fuera, repetida, guardada) => {
    vibrar([60, 40, 60]);
    cuerpo.innerHTML = `
      <div class="asis-ok ${tipo}">
        <div class="asis-icono">${tipo === "entrada" ? "✅" : "🚪"}</div>
        <h2>${tipo === "entrada" ? "Entrada marcada" : "Salida marcada"}</h2>
        <div class="asis-reloj">${horaCorta(hora)}</div>
        <p>${esc(info.hotel)}</p>
        ${repetida ? `<p class="asis-nota">Ya estaba marcada: no se duplicó.</p>` : ""}
        ${fuera ? `<p class="asis-nota">⚠️ Quedó en revisión porque estabas fuera del hotel o sin GPS.</p>` : ""}
        ${guardada ? `<p class="asis-nota">📡 Guardada en el teléfono. Se enviará sola cuando haya señal.</p>` : ""}
      </div>
      <button class="btn" id="asis-listo">Listo</button>`;
    $("#asis-listo").onclick = () => (location.hash = "#/ruta");
  };

  pintar(undefined);
  const reloj = setInterval(() => { const r = $("#asis-reloj"); if (!r) return clearInterval(reloj); if (!r.closest(".asis-ok")) r.textContent = horaCorta(new Date()); }, 15000);
  const gps = await gpsParaMarcar();
  if ($("#asis-marcar")) pintar(gps);
}

function recordarMarca(tipo, hora, hotel) {
  try { localStorage.setItem(CLAVE_ULTIMA_ASIS, JSON.stringify({ tipo, hora, hotel })); } catch {}
}

// Envía las marcas guardadas sin señal (con la hora en que se tocaron)
let ENVIANDO_ASIS = false;
async function enviarColaAsistencia() {
  if (ENVIANDO_ASIS || !navigator.onLine || !TOKEN) return;
  const cola = colaAsis();
  if (!cola.length) return;
  ENVIANDO_ASIS = true;
  const quedan = [];
  for (const m of cola) {
    try { await POST("/asistencia/marcar", { ...m, hora: m.hora_local }); }
    catch (e) {
      // Sin señal: se reintenta luego. Rechazada por el servidor: se descarta con aviso.
      if (esSinSenal(e)) quedan.push(m);
      else aviso(`Una marca de asistencia no se aceptó: ${e.message}`, "error");
    }
  }
  guardarColaAsis(quedan);
  ENVIANDO_ASIS = false;
}

// Línea de estado en el inicio: "Entraste 6:52 en Coral Bávaro · llevas…"
async function pintarEstadoAsistencia(caja) {
  if (!caja) return;
  let r = null;
  try { r = await GET("/asistencia/mia"); await guardarCache("asis:mia", r); }
  catch { r = await leerCache("asis:mia"); }
  const local = ultimaAsis();
  // Lo marcado en este teléfono sin señal manda sobre lo que dijo el servidor
  if (local && colaAsis().length) r = { ...(r || {}), abierta: local.tipo === "entrada" ? { hora: local.hora, sitio_nombre: local.hotel } : null };
  if (!caja.isConnected || !r) return;
  if (r.abierta) {
    caja.innerHTML = `<div class="tarjeta asis-estado"><h2>🟢 Entraste ${horaCorta(r.abierta.hora)}${r.abierta.sitio_nombre ? ` en ${esc(r.abierta.sitio_nombre)}` : ""}</h2>
      <p>Llevas ${duracion(Date.now() - new Date(r.abierta.hora))}${r.salida_hoy ? ` · salida a las ${esc(r.salida_hoy)}` : ""}. Escanea el QR del hotel para marcar la salida.</p></div>`;
  } else if (r.horario_hoy && r.horario_hoy !== "Libre hoy") {
    caja.innerHTML = `<div class="tarjeta asis-estado gris"><h2>🕒 No has marcado entrada</h2><p>Tu horario hoy: ${esc(r.horario_hoy)}. Escanea el QR de asistencia del hotel al llegar.</p></div>`;
  } else caja.innerHTML = "";
}

window.addEventListener("online", () => enviarColaAsistencia());
