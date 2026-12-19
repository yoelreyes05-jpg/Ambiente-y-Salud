// ═════════════════════════════════════════════════════════════════════════
// routes/asistencia.js — Entrada y salida de los técnicos con el QR del hotel
//
// Cada hotel ACTIVADO en el panel (Técnicos → Asistencia → Hoteles y QR) tiene
// un QR propio. El técnico lo escanea con la app y marca entrada o salida; se
// guarda la hora del servidor, el hotel y su GPS. Si está fuera del radio, la
// marca queda en revisión o no se deja marcar (según el hotel).
//
// Tabla: asa_asistencia (45_asistencia.sql), una fila por marca.
// Configuración en asa_config_sistema:
//   "asistencia"          → hoteles activos (radio, QR…) y ajustes generales
//   "asistencia_horarios" → horario por técnico, plantillas y excepciones
//
// App:   GET  /asistencia/qr/:token · POST /asistencia/marcar · GET /asistencia/mia
// Panel: config, hoteles, ajustes, horarios, excepciones, hoy, reporte(.xlsx),
//        marcas (agregar / corregir) y alertas.
// ═════════════════════════════════════════════════════════════════════════

import express from "express";
import crypto from "crypto";
import ExcelJS from "exceljs";
import { supabase } from "../lib/supabaseClient.js";
import { logAccion } from "../lib/auditoria.js";
import { requireRol, ROLES_EXTERNOS } from "../middleware/auth.js";
import { traerTodo } from "../lib/paginar.js";
import { hoteles as centrosHoteles, metros } from "./rastreo.js";

const router = express.Router();
const OFICINA = requireRol("operaciones"); // admin entra siempre
const URL_APP = (process.env.ASISTENCIA_URL || "https://asa.solidpest.online/tecnico").replace(/\/$/, "");
export const urlAsistencia = (token) => `${URL_APP}/#/asis/${token}`;

// ── Hora de RD (UTC-4 todo el año, sin horario de verano) ────────────────
const TZ = "America/Santo_Domingo";
const fechaRD = (d = new Date()) => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });
const horaRD = (d = new Date()) => new Date(d).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const diaSemana = (fecha) => new Date(`${fecha}T12:00:00Z`).getUTCDay();
const aFecha = (fecha, hhmm) => new Date(`${fecha}T${hhmm}:00-04:00`);
const sumarDias = (fecha, n) => { const d = new Date(`${fecha}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const esHora = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ""));
const minutos = (ms) => Math.round(ms / 60000);
const nuevoToken = () => crypto.randomBytes(12).toString("base64url");

// ── Configuración ────────────────────────────────────────────────────────
const AJUSTES_DEFECTO = { tolerancia: 10, extra_desde: 30, aviso: true, aviso_min: 30 };
const DIAS_TXT = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

async function leer(clave, defecto) {
  const { data, error } = await supabase.from("asa_config_sistema").select("valor").eq("clave", clave).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.valor && typeof data.valor === "object" ? data.valor : defecto;
}
async function escribir(clave, valor) {
  const { error } = await supabase.from("asa_config_sistema")
    .upsert([{ clave, valor, updated_at: new Date().toISOString() }], { onConflict: "clave" });
  if (error) throw new Error(error.message);
  return valor;
}
async function config() {
  const v = await leer("asistencia", {});
  return { hoteles: v.hoteles && typeof v.hoteles === "object" ? v.hoteles : {}, ajustes: { ...AJUSTES_DEFECTO, ...(v.ajustes || {}) } };
}
async function horarios() {
  const v = await leer("asistencia_horarios", {});
  return {
    usuarios: v.usuarios && typeof v.usuarios === "object" ? v.usuarios : {},
    plantillas: Array.isArray(v.plantillas) ? v.plantillas : [],
    excepciones: Array.isArray(v.excepciones) ? v.excepciones : [],
  };
}

// Días de un horario: {"0": null | {e:"07:00", s:"16:00"}, …}. Lo que no es
// válido se descarta; null = libre ese día.
function limpiarDias(dias) {
  const out = {};
  for (let i = 0; i < 7; i++) {
    const d = dias?.[i] ?? dias?.[String(i)];
    out[i] = d && esHora(d.e) && esHora(d.s) && d.e !== d.s ? { e: d.e, s: d.s } : null;
  }
  return out;
}

// Turno de un técnico en una fecha: { e, s, inicio, fin } | { libre } | { permiso } | null (sin horario)
function turnoDe(h, usuarioId, fecha) {
  const exc = h.excepciones.find((x) => String(x.usuario_id) === String(usuarioId) && x.desde <= fecha && fecha <= x.hasta);
  if (exc) return { permiso: exc.motivo || "Permiso" };
  const dias = h.usuarios[usuarioId]?.dias;
  if (!dias) return null;
  const d = dias[diaSemana(fecha)] ?? dias[String(diaSemana(fecha))];
  if (!d) return { libre: true };
  const inicio = aFecha(fecha, d.e);
  const fin = aFecha(d.s < d.e ? sumarDias(fecha, 1) : fecha, d.s); // turno que cruza la medianoche
  return { e: d.e, s: d.s, inicio, fin };
}

// Hoteles: lo guardado + nombre y centro (para el radio)
async function hotelPorToken(token) {
  const cfg = await config();
  const entrada = Object.entries(cfg.hoteles).find(([, h]) => h.token && h.token === token);
  if (!entrada) return { cfg, sitioId: null, h: null };
  return { cfg, sitioId: entrada[0], h: entrada[1] };
}
async function centroDe(sitioId, h) {
  if (h?.lat != null && h?.lng != null && !Number.isNaN(Number(h.lat))) return { lat: Number(h.lat), lng: Number(h.lng) };
  const c = (await centrosHoteles().catch(() => [])).find((x) => String(x.id) === String(sitioId));
  return c ? { lat: c.lat, lng: c.lng } : null;
}
async function nombresSitios(ids) {
  const lista = [...new Set(ids.filter(Boolean).map(String))];
  if (!lista.length) return new Map();
  const { data } = await supabase.from("asa_sitios").select("id, nombre").in("id", lista);
  return new Map((data || []).map((s) => [String(s.id), s.nombre]));
}

// ── Marcas ───────────────────────────────────────────────────────────────
const VIVA = (m) => m.estado !== "anulada";

async function marcasDe({ desde, hasta, usuarioId, sitioId }) {
  return traerTodo(() => {
    let q = supabase.from("asa_asistencia").select("*").gte("fecha", desde).lte("fecha", hasta);
    if (usuarioId) q = q.eq("usuario_id", usuarioId);
    if (sitioId) q = q.eq("sitio_id", sitioId);
    return q.order("hora").order("id");
  });
}

// La última marca del técnico en las últimas 20 horas: si es una entrada, lo
// siguiente es la salida (aunque haya pasado la medianoche).
async function ultimaAbierta(usuarioId) {
  const desde = new Date(Date.now() - 20 * 3600000).toISOString();
  const { data, error } = await supabase.from("asa_asistencia").select("*")
    .eq("usuario_id", usuarioId).gte("hora", desde).neq("estado", "anulada")
    .order("hora", { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  const m = data?.[0];
  return m && m.tipo === "entrada" ? m : null;
}

// Arma las jornadas (una por técnico y día) a partir de las marcas.
function jornadas(marcas, h, ajustes, fechas, usuarios, ahora = new Date()) {
  const porClave = new Map();
  for (const m of marcas.filter(VIVA)) {
    const k = `${m.usuario_id}|${m.fecha}`;
    if (!porClave.has(k)) porClave.set(k, []);
    porClave.get(k).push(m);
  }
  const hoyRD = fechaRD(ahora);
  const filas = [];
  for (const u of usuarios) {
    for (const fecha of fechas) {
      const ms = (porClave.get(`${u.id}|${fecha}`) || []).sort((a, b) => new Date(a.hora) - new Date(b.hora));
      const turno = turnoDe(h, u.id, fecha);
      if (!ms.length && (!turno || turno.libre) && !u.siempre) continue;
      // Emparejar entrada → salida en orden
      let trabajado = 0, abierta = null;
      const tramos = [];
      for (const m of ms) {
        if (m.tipo === "entrada") { if (!abierta) abierta = m; }
        else if (abierta) { trabajado += new Date(m.hora) - new Date(abierta.hora); tramos.push([abierta, m]); abierta = null; }
      }
      const entradas = ms.filter((m) => m.tipo === "entrada");
      const salidas = ms.filter((m) => m.tipo === "salida");
      const primera = entradas[0] || null;
      const ultimaSalida = salidas[salidas.length - 1] || null;
      const dentro = !!abierta && fecha >= sumarDias(hoyRD, -1) && ahora - new Date(abierta.hora) < 20 * 3600000;
      if (dentro) trabajado += ahora - new Date(abierta.hora);
      const sinSalida = !!abierta && !dentro;

      let tarde = 0, extra = 0, temprano = 0;
      if (turno?.inicio && primera) {
        const t = minutos(new Date(primera.hora) - turno.inicio);
        if (t > ajustes.tolerancia) tarde = t;
      }
      if (turno?.fin && ultimaSalida && !abierta) {
        const x = minutos(new Date(ultimaSalida.hora) - turno.fin);
        if (x >= ajustes.extra_desde) extra = x;
        if (-x > ajustes.tolerancia) temprano = -x;
      }
      let estado;
      if (turno?.permiso) estado = ms.length ? "trabajo_en_permiso" : "permiso";
      else if (!ms.length) {
        if (!turno) estado = "sin_horario";
        else if (turno.libre) estado = "libre";
        else if (fecha > hoyRD || (fecha === hoyRD && ahora < turno.inicio)) estado = "por_llegar";
        else estado = "ausente";
      } else if (dentro) estado = "dentro";
      else if (sinSalida) estado = "sin_salida";
      else estado = "salio";

      const hoteles = [...new Set(ms.map((m) => m.sitio_id).filter(Boolean))];
      filas.push({
        usuario_id: u.id, nombre: u.nombre, fecha,
        horario: turno?.e ? `${turno.e} – ${turno.s}` : turno?.libre ? "Libre" : turno?.permiso ? `Permiso: ${turno.permiso}` : "",
        entrada: primera?.hora || null, salida: abierta ? null : ultimaSalida?.hora || null,
        sitios: hoteles, minutos: minutos(trabajado), tarde, extra, temprano, estado,
        revision: ms.filter((m) => m.estado === "revision").length,
        enviada_despues: ms.some((m) => m.enviada_despues),
        marcas: ms.length, tramos: tramos.length,
      });
    }
  }
  return filas;
}

async function tecnicos() {
  const { data, error } = await supabase.from("asa_usuarios").select("id, nombre_completo, activo, rol").eq("rol", "tecnico_plagas");
  if (error) throw new Error(error.message);
  return (data || []).map((u) => ({ id: u.id, nombre: u.nombre_completo || "Técnico", activo: u.activo !== false }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}
// Técnicos + cualquiera que tenga marcas en el período (oficina, supervisores)
async function personas(marcas, soloActivos = true) {
  const lista = (await tecnicos()).filter((u) => !soloActivos || u.activo);
  const ids = new Set(lista.map((u) => String(u.id)));
  const otros = new Map();
  for (const m of marcas) if (!ids.has(String(m.usuario_id))) otros.set(String(m.usuario_id), m.usuario_nombre || "Usuario");
  for (const [id, nombre] of otros) lista.push({ id, nombre });
  return lista;
}

const fechasEntre = (desde, hasta) => {
  const out = [];
  for (let f = desde; f <= hasta && out.length < 400; f = sumarDias(f, 1)) out.push(f);
  return out;
};

// ═════════════════════════════════════════════════════════════════════════
// APP DEL TÉCNICO
// ═════════════════════════════════════════════════════════════════════════
const soloPersonal = (req, res, next) => {
  if (ROLES_EXTERNOS.includes(req.usuario?.rol)) return res.status(403).json({ error: true, mensaje: "Solo el personal de ASA" });
  next();
};

// Lo que la app necesita al escanear el QR del hotel
router.get("/qr/:token", soloPersonal, async (req, res) => {
  try {
    const { cfg, sitioId, h } = await hotelPorToken(String(req.params.token || ""));
    if (!sitioId) return res.status(404).json({ error: true, mensaje: "Este QR de asistencia no es válido o fue reemplazado. Pide el nuevo en la oficina." });
    const nombres = await nombresSitios([sitioId]);
    if (!h.activo) return res.json({ activo: false, sitio_id: sitioId, hotel: nombres.get(String(sitioId)) || "Hotel", mensaje: "La asistencia no está activa en este hotel." });
    const abierta = await ultimaAbierta(req.usuario.id);
    const hs = await horarios();
    const turno = turnoDe(hs, req.usuario.id, fechaRD());
    if (abierta) { const n = await nombresSitios([abierta.sitio_id]); abierta.sitio_nombre = n.get(String(abierta.sitio_id)) || ""; }
    res.json({
      activo: true, sitio_id: sitioId, hotel: nombres.get(String(sitioId)) || "Hotel",
      siguiente: abierta ? "salida" : "entrada", abierta,
      horario_hoy: turno?.e ? `${turno.e} – ${turno.s}` : turno?.libre ? "Libre hoy" : turno?.permiso ? `Permiso: ${turno.permiso}` : null,
      radio: Number(h.radio) || 250, fuera: h.fuera === "bloquear" ? "bloquear" : "revision",
      centro: await centroDe(sitioId, h), ajustes: cfg.ajustes, hora_servidor: new Date().toISOString(),
    });
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Marcar. Body: { token, tipo?, lat, lng, precision, hora? (solo si se guardó sin señal), clave_local }
router.post("/marcar", soloPersonal, async (req, res) => {
  try {
    const b = req.body || {};
    const { sitioId, h } = await hotelPorToken(String(b.token || ""));
    if (!sitioId) return res.status(404).json({ error: true, mensaje: "Este QR de asistencia no es válido o fue reemplazado." });
    if (!h.activo) return res.status(409).json({ error: true, mensaje: "La asistencia no está activa en este hotel." });

    // Repetida (la cola sin señal reintenta): se devuelve la que ya estaba
    if (b.clave_local) {
      const { data: ya } = await supabase.from("asa_asistencia").select("*").eq("clave_local", String(b.clave_local)).maybeSingle();
      if (ya) return res.json({ ok: true, repetida: true, marca: ya });
    }

    // Hora: la del servidor. Si viene de la cola sin señal, la del teléfono
    // (no futura, y de las últimas 48 h).
    let hora = new Date();
    let despues = false;
    if (b.hora) {
      const t = new Date(b.hora);
      if (!Number.isNaN(+t) && t <= new Date(Date.now() + 5 * 60000) && Date.now() - t < 48 * 3600000 && Date.now() - t > 2 * 60000) {
        hora = t; despues = true;
      }
    }

    const abierta = await ultimaAbierta(req.usuario.id);
    let tipo = b.tipo === "salida" || b.tipo === "entrada" ? b.tipo : abierta ? "salida" : "entrada";
    // Doble toque: misma marca hace menos de 2 minutos → se toma una sola
    const { data: previa } = await supabase.from("asa_asistencia").select("*").eq("usuario_id", req.usuario.id).neq("estado", "anulada")
      .gte("hora", new Date(+hora - 2 * 60000).toISOString()).order("hora", { ascending: false }).limit(1);
    if (previa?.[0] && previa[0].tipo === tipo) return res.json({ ok: true, repetida: true, marca: previa[0] });

    // GPS y radio
    const lat = Number(b.lat), lng = Number(b.lng);
    const conGps = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
    const centro = await centroDe(sitioId, h);
    const radio = Number(h.radio) || 250;
    const distancia = conGps && centro ? Math.round(metros(centro, { lat, lng })) : null;
    const fuera = !centro ? false : !conGps || distancia > radio;
    if (fuera && h.fuera === "bloquear") {
      return res.status(403).json({ error: true, fuera: true, distancia,
        mensaje: conGps ? `Estás a ${distancia >= 1000 ? (distancia / 1000).toFixed(1) + " km" : distancia + " m"} del hotel. Debes estar dentro (${radio} m) para marcar.` : "No se pudo saber tu ubicación. Activa el GPS para marcar en este hotel." });
    }
    // La salida pertenece al día en que entró (turnos que cruzan la medianoche)
    const fecha = tipo === "salida" && abierta ? abierta.fecha : fechaRD(hora);
    const fila = {
      usuario_id: req.usuario.id, usuario_nombre: req.usuario.nombre || null, sitio_id: sitioId, tipo,
      hora: hora.toISOString(), fecha, lat: conGps ? lat : null, lng: conGps ? lng : null,
      precision_m: Number.isFinite(Number(b.precision)) ? Math.round(Number(b.precision)) : null,
      distancia_m: distancia, fuera_radio: fuera, estado: fuera ? "revision" : "ok",
      nota: !centro ? "El hotel no tiene ubicación: no se verificó la distancia" : !conGps ? "Sin GPS al marcar" : null,
      enviada_despues: despues, origen: "qr", clave_local: b.clave_local ? String(b.clave_local) : null,
    };
    const { data, error } = await supabase.from("asa_asistencia").insert([fila]).select().single();
    if (error) {
      if (/asa_asistencia/.test(error.message) && /does not exist|schema cache/i.test(error.message)) {
        return res.status(503).json({ error: true, mensaje: "Falta crear la tabla de asistencia en Supabase (45_asistencia.sql)." });
      }
      throw new Error(error.message);
    }
    res.status(201).json({ ok: true, marca: data, distancia, radio, fuera });
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Estado del técnico (inicio de la app)
router.get("/mia", soloPersonal, async (req, res) => {
  try {
    const abierta = await ultimaAbierta(req.usuario.id);
    if (abierta) { const n = await nombresSitios([abierta.sitio_id]); abierta.sitio_nombre = n.get(String(abierta.sitio_id)) || ""; }
    const hs = await horarios();
    const turno = turnoDe(hs, req.usuario.id, fechaRD());
    res.json({ abierta, horario_hoy: turno?.e ? `${turno.e} – ${turno.s}` : turno?.libre ? "Libre hoy" : null, salida_hoy: turno?.s || null });
  } catch (e) {
    // Sin la tabla todavía: la app simplemente no muestra nada
    res.json({ abierta: null, horario_hoy: null, aviso: e.message });
  }
});

// ═════════════════════════════════════════════════════════════════════════
// PANEL
// ═════════════════════════════════════════════════════════════════════════

// Hoteles (todas las plantas activas) con su estado de asistencia
router.get("/config", OFICINA, async (req, res) => {
  try {
    const cfg = await config();
    const { data: sitios, error } = await supabase.from("asa_sitios").select("id, nombre, activo").order("nombre");
    if (error) throw new Error(error.message);
    const centros = await centrosHoteles().catch(() => []);
    const hoy = fechaRD();
    let deHoy = [];
    try { deHoy = (await marcasDe({ desde: hoy, hasta: hoy })).filter(VIVA); } catch {}
    const lista = (sitios || []).filter((s) => s.activo !== false || cfg.hoteles[s.id]?.activo).map((s) => {
      const h = cfg.hoteles[s.id] || {};
      const c = h.lat != null ? { lat: Number(h.lat), lng: Number(h.lng) } : centros.find((x) => String(x.id) === String(s.id));
      const ms = deHoy.filter((m) => String(m.sitio_id) === String(s.id));
      return {
        sitio_id: s.id, nombre: s.nombre, activo: !!h.activo, radio: Number(h.radio) || 250,
        fuera: h.fuera === "bloquear" ? "bloquear" : "revision", token: h.token || null, url: h.token ? urlAsistencia(h.token) : null,
        desde: h.desde || null, centro: c ? { lat: c.lat, lng: c.lng } : null, ubicacion_manual: h.lat != null,
        entradas_hoy: ms.filter((m) => m.tipo === "entrada").length, revision_hoy: ms.filter((m) => m.estado === "revision").length,
      };
    }).sort((a, b) => (b.activo - a.activo) || a.nombre.localeCompare(b.nombre, "es"));
    res.json({ hoteles: lista, ajustes: cfg.ajustes });
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Activar / desactivar un hotel y sus ajustes. Body: { activo?, radio?, fuera?, lat?, lng? }
router.patch("/hoteles/:sitio_id", OFICINA, async (req, res) => {
  try {
    const v = await leer("asistencia", {});
    v.hoteles = v.hoteles && typeof v.hoteles === "object" ? v.hoteles : {};
    const id = String(req.params.sitio_id);
    const h = { ...(v.hoteles[id] || {}) };
    const b = req.body || {};
    if (b.activo !== undefined) {
      h.activo = !!b.activo;
      if (h.activo && !h.token) h.token = nuevoToken();         // el QR se crea al activarlo
      if (h.activo && !h.desde) h.desde = fechaRD();
    }
    if (b.radio !== undefined) h.radio = Math.max(30, Math.min(Number(b.radio) || 250, 5000));
    if (b.fuera !== undefined) h.fuera = b.fuera === "bloquear" ? "bloquear" : "revision";
    if (b.lat !== undefined || b.lng !== undefined) {
      const lat = Number(b.lat), lng = Number(b.lng);
      if (b.lat === null || b.lat === "") { delete h.lat; delete h.lng; }
      else if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) { h.lat = lat; h.lng = lng; }
      else return res.status(400).json({ error: true, mensaje: "Ubicación no válida. Escribe: latitud, longitud (ej. 18.6835, -68.4268)" });
    }
    v.hoteles[id] = h;
    await escribir("asistencia", v);
    logAccion(req, { accion: "actualizar", modulo: "asistencia", registroId: id, descripcion: `Asistencia del hotel: ${h.activo ? "activa" : "desactivada"}`, detalle: { ...h, token: undefined } });
    res.json({ ...h, url: h.token ? urlAsistencia(h.token) : null });
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Nuevo QR: el anterior deja de servir
router.post("/hoteles/:sitio_id/regenerar", OFICINA, async (req, res) => {
  try {
    const v = await leer("asistencia", {});
    v.hoteles = v.hoteles || {};
    const id = String(req.params.sitio_id);
    v.hoteles[id] = { ...(v.hoteles[id] || {}), token: nuevoToken() };
    await escribir("asistencia", v);
    logAccion(req, { accion: "actualizar", modulo: "asistencia", registroId: id, descripcion: "QR de asistencia regenerado (el anterior ya no sirve)" });
    res.json({ token: v.hoteles[id].token, url: urlAsistencia(v.hoteles[id].token) });
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

router.put("/ajustes", OFICINA, async (req, res) => {
  try {
    const v = await leer("asistencia", {});
    const b = req.body || {};
    const n = (x, def, min, max) => Math.max(min, Math.min(Number.isFinite(Number(x)) ? Number(x) : def, max));
    v.ajustes = {
      tolerancia: n(b.tolerancia, AJUSTES_DEFECTO.tolerancia, 0, 120),
      extra_desde: n(b.extra_desde, AJUSTES_DEFECTO.extra_desde, 0, 240),
      aviso: b.aviso !== false,
      aviso_min: n(b.aviso_min, AJUSTES_DEFECTO.aviso_min, 5, 240),
    };
    await escribir("asistencia", v);
    logAccion(req, { accion: "actualizar", modulo: "asistencia", descripcion: "Ajustes de asistencia", detalle: v.ajustes });
    res.json(v.ajustes);
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// ── Horarios ─────────────────────────────────────────────────────────────
router.get("/horarios", OFICINA, async (req, res) => {
  try {
    const [hs, ts] = await Promise.all([horarios(), tecnicos()]);
    res.json({
      tecnicos: ts.map((t) => ({ ...t, dias: hs.usuarios[t.id]?.dias || null })),
      plantillas: hs.plantillas, excepciones: hs.excepciones.sort((a, b) => b.desde.localeCompare(a.desde)),
    });
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Body: { usuarios: [ids], dias: {...} | null }  (null = quitar el horario)
router.put("/horarios", OFICINA, async (req, res) => {
  try {
    const b = req.body || {};
    const ids = (Array.isArray(b.usuarios) ? b.usuarios : []).map(String).filter(Boolean);
    if (!ids.length) return res.status(400).json({ error: true, mensaje: "Elige al menos un técnico" });
    const v = await horarios();
    for (const id of ids) {
      if (b.dias === null) delete v.usuarios[id];
      else v.usuarios[id] = { dias: limpiarDias(b.dias) };
    }
    await escribir("asistencia_horarios", v);
    logAccion(req, { accion: "actualizar", modulo: "asistencia", descripcion: `Horario de ${ids.length} técnico(s)`, detalle: { usuarios: ids, dias: b.dias } });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Plantillas ("Turno A"…). Body: { plantillas: [{ id?, nombre, dias }] }
router.put("/plantillas", OFICINA, async (req, res) => {
  try {
    const v = await horarios();
    v.plantillas = (Array.isArray(req.body?.plantillas) ? req.body.plantillas : []).slice(0, 30)
      .filter((p) => String(p.nombre || "").trim())
      .map((p) => ({ id: p.id || nuevoToken().slice(0, 8), nombre: String(p.nombre).trim().slice(0, 60), dias: limpiarDias(p.dias) }));
    await escribir("asistencia_horarios", v);
    res.json(v.plantillas);
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Vacaciones, permisos, licencias. Body: { usuario_id, desde, hasta, motivo }
router.post("/excepciones", OFICINA, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.usuario_id || !esFecha(b.desde) || !esFecha(b.hasta || b.desde)) return res.status(400).json({ error: true, mensaje: "Técnico y fechas son obligatorios" });
    const hasta = b.hasta || b.desde;
    if (hasta < b.desde) return res.status(400).json({ error: true, mensaje: "La fecha final es antes que la inicial" });
    const v = await horarios();
    const x = { id: nuevoToken().slice(0, 10), usuario_id: String(b.usuario_id), desde: b.desde, hasta, motivo: String(b.motivo || "Permiso").trim().slice(0, 80) };
    v.excepciones.push(x);
    await escribir("asistencia_horarios", v);
    logAccion(req, { accion: "crear", modulo: "asistencia", descripcion: `Excepción de horario: ${x.motivo} (${x.desde} a ${x.hasta})`, detalle: x });
    res.status(201).json(x);
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});
router.delete("/excepciones/:id", OFICINA, async (req, res) => {
  try {
    const v = await horarios();
    v.excepciones = v.excepciones.filter((x) => x.id !== req.params.id);
    await escribir("asistencia_horarios", v);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// ── Hoy ──────────────────────────────────────────────────────────────────
router.get("/hoy", OFICINA, async (req, res) => {
  try {
    const hoy = fechaRD();
    const sitioId = req.query.sitio_id || null;
    const [cfg, hs] = await Promise.all([config(), horarios()]);
    // Las de ayer también: un turno de noche que sigue abierto
    const marcas = await marcasDe({ desde: sumarDias(hoy, -1), hasta: hoy });
    const gente = await personas(marcas);
    // Con horario o con marcas: los técnicos sin horario ni marcas no se listan como ausentes
    const usuarios = gente.map((u) => ({ ...u, siempre: !!hs.usuarios[u.id] }));
    let filas = jornadas(marcas, hs, cfg.ajustes, [hoy], usuarios);
    // Turno de noche de ayer que sigue abierto
    for (const f of jornadas(marcas, hs, cfg.ajustes, [sumarDias(hoy, -1)], usuarios)) {
      if (f.estado === "dentro" && !filas.some((x) => x.usuario_id === f.usuario_id && x.marcas)) {
        filas = filas.filter((x) => x.usuario_id !== f.usuario_id);
        filas.push({ ...f, nota: "Turno empezado ayer" });
      }
    }
    if (sitioId) filas = filas.filter((f) => f.sitios.map(String).includes(String(sitioId)));
    const nombres = await nombresSitios(filas.flatMap((f) => f.sitios));
    for (const f of filas) f.hoteles = f.sitios.map((s) => nombres.get(String(s)) || "").filter(Boolean);
    const ultimas = new Map();
    for (const m of marcas.filter(VIVA)) ultimas.set(String(m.usuario_id), m);
    for (const f of filas) {
      const u = ultimas.get(String(f.usuario_id));
      f.ultima = u ? { tipo: u.tipo, hora: u.hora, lat: u.lat, lng: u.lng, distancia_m: u.distancia_m, fuera_radio: u.fuera_radio, estado: u.estado } : null;
    }
    const orden = { dentro: 0, ausente: 1, sin_salida: 2, salio: 3, por_llegar: 4, trabajo_en_permiso: 5, permiso: 6, libre: 7, sin_horario: 8 };
    filas.sort((a, b) => (orden[a.estado] - orden[b.estado]) || a.nombre.localeCompare(b.nombre, "es"));
    const activos = Object.values(cfg.hoteles).filter((h) => h.activo).length;
    res.json({ fecha: hoy, hora: horaRD(), filas, hoteles_activos: activos, ajustes: cfg.ajustes });
  } catch (e) {
    if (/asa_asistencia/.test(e.message || "")) return res.status(503).json({ error: true, mensaje: "Falta crear la tabla de asistencia en Supabase (45_asistencia.sql)." });
    res.status(500).json({ error: true, mensaje: e.message });
  }
});

// ── Reporte por fechas ───────────────────────────────────────────────────
async function armarReporte(q) {
  const hasta = esFecha(q.hasta) ? q.hasta : fechaRD();
  const desde = esFecha(q.desde) ? q.desde : sumarDias(hasta, -6);
  if (desde > hasta) throw Object.assign(new Error("La fecha inicial es después de la final"), { status: 400 });
  const [cfg, hs] = await Promise.all([config(), horarios()]);
  const marcas = await marcasDe({ desde, hasta, usuarioId: q.usuario_id || null });
  let usuarios = await personas(marcas, false);
  if (q.usuario_id) usuarios = usuarios.filter((u) => String(u.id) === String(q.usuario_id));
  usuarios = usuarios.map((u) => ({ ...u, siempre: false }));
  let filas = jornadas(marcas, hs, cfg.ajustes, fechasEntre(desde, hasta), usuarios)
    .filter((f) => !["libre", "sin_horario", "por_llegar"].includes(f.estado));
  if (q.sitio_id) filas = filas.filter((f) => f.sitios.map(String).includes(String(q.sitio_id)));
  const nombres = await nombresSitios(filas.flatMap((f) => f.sitios));
  for (const f of filas) f.hoteles = f.sitios.map((s) => nombres.get(String(s)) || "").filter(Boolean);
  filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.fecha.localeCompare(b.fecha));
  const totales = new Map();
  for (const f of filas) {
    const t = totales.get(f.usuario_id) || { usuario_id: f.usuario_id, nombre: f.nombre, dias: 0, minutos: 0, tardanzas: 0, min_tarde: 0, extra: 0, ausencias: 0, sin_salida: 0, revision: 0, permisos: 0 };
    if (f.marcas) t.dias++;
    t.minutos += f.minutos; t.extra += f.extra; t.revision += f.revision;
    if (f.tarde) { t.tardanzas++; t.min_tarde += f.tarde; }
    if (f.estado === "ausente") t.ausencias++;
    if (f.estado === "sin_salida") t.sin_salida++;
    if (f.estado === "permiso") t.permisos++;
    totales.set(f.usuario_id, t);
  }
  return { desde, hasta, filas, totales: [...totales.values()], ajustes: cfg.ajustes };
}

router.get("/reporte", OFICINA, async (req, res) => {
  try { res.json(await armarReporte(req.query)); }
  catch (e) { res.status(e.status || 500).json({ error: true, mensaje: e.message }); }
});

const ESTADO_TXT = { dentro: "Dentro", salio: "Completa", sin_salida: "Sin salida", ausente: "Ausente", permiso: "Permiso", trabajo_en_permiso: "Trabajó en permiso", libre: "Libre", sin_horario: "Sin horario", por_llegar: "Por llegar" };
const hm = (min) => (min ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}` : "");

router.get("/reporte.xlsx", OFICINA, async (req, res) => {
  try {
    const r = await armarReporte(req.query);
    const marcas = (await marcasDe({ desde: r.desde, hasta: r.hasta, usuarioId: req.query.usuario_id || null }))
      .filter((m) => !req.query.sitio_id || String(m.sitio_id) === String(req.query.sitio_id));
    const nombres = await nombresSitios(marcas.map((m) => m.sitio_id));
    const nombreDe = new Map([...r.filas.map((f) => [String(f.usuario_id), f.nombre])]);
    const wb = new ExcelJS.Workbook();
    const VERDE = "FF4A7D4D";
    const cab = (ws) => { const f = ws.getRow(1); f.font = { bold: true, color: { argb: "FFFFFFFF" } }; f.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE } }; ws.views = [{ state: "frozen", ySplit: 1 }]; };
    const hr = (iso) => (iso ? horaRD(iso) : "");

    const rs = wb.addWorksheet("Resumen");
    rs.columns = [
      { header: "Técnico", key: "nombre", width: 30 }, { header: "Días trabajados", key: "dias", width: 14 },
      { header: "Horas trabajadas", key: "horas", width: 15 }, { header: "Tardanzas", key: "tardanzas", width: 11 },
      { header: "Minutos tarde", key: "min_tarde", width: 13 }, { header: "Horas extra", key: "extra", width: 12 },
      { header: "Ausencias", key: "ausencias", width: 11 }, { header: "Sin salida", key: "sin_salida", width: 11 },
      { header: "Permisos", key: "permisos", width: 10 }, { header: "Marcas en revisión", key: "revision", width: 17 },
    ];
    cab(rs);
    for (const t of r.totales) rs.addRow({ ...t, horas: hm(t.minutos) || "0:00", extra: hm(t.extra) });

    const js = wb.addWorksheet("Jornadas");
    js.columns = [
      { header: "Técnico", key: "nombre", width: 30 }, { header: "Fecha", key: "fecha", width: 12 }, { header: "Día", key: "dia", width: 11 },
      { header: "Horario", key: "horario", width: 16 }, { header: "Entrada", key: "entrada", width: 9 }, { header: "Salida", key: "salida", width: 9 },
      { header: "Horas", key: "horas", width: 8 }, { header: "Tarde (min)", key: "tarde", width: 11 }, { header: "Extra", key: "extra", width: 8 },
      { header: "Salió antes (min)", key: "temprano", width: 15 }, { header: "Hotel(es)", key: "hoteles", width: 32 }, { header: "Estado", key: "estado", width: 16 },
      { header: "En revisión", key: "revision", width: 11 },
    ];
    cab(js);
    for (const f of r.filas) js.addRow({ ...f, dia: DIAS_TXT[diaSemana(f.fecha)], entrada: hr(f.entrada), salida: hr(f.salida), horas: hm(f.minutos),
      tarde: f.tarde || null, extra: hm(f.extra), temprano: f.temprano || null, hoteles: (f.hoteles || []).join(", "), estado: ESTADO_TXT[f.estado] || f.estado, revision: f.revision || null });

    const ms = wb.addWorksheet("Marcas");
    ms.columns = [
      { header: "Técnico", key: "nombre", width: 30 }, { header: "Fecha", key: "fecha", width: 12 }, { header: "Hora", key: "hora", width: 9 },
      { header: "Tipo", key: "tipo", width: 9 }, { header: "Hotel", key: "hotel", width: 30 }, { header: "Distancia (m)", key: "distancia_m", width: 13 },
      { header: "Estado", key: "estado", width: 11 }, { header: "Enviada después", key: "despues", width: 15 }, { header: "Origen", key: "origen", width: 9 },
      { header: "Motivo / nota", key: "nota", width: 40 },
    ];
    cab(ms);
    for (const m of marcas) ms.addRow({ nombre: nombreDe.get(String(m.usuario_id)) || m.usuario_nombre || "", fecha: m.fecha, hora: hr(m.hora), tipo: m.tipo,
      hotel: nombres.get(String(m.sitio_id)) || "", distancia_m: m.distancia_m, estado: m.estado, despues: m.enviada_despues ? "Sí" : "", origen: m.origen === "panel" ? "Panel" : "QR",
      nota: [m.motivo, m.nota].filter(Boolean).join(" · ") });

    logAccion(req, { accion: "exportar", modulo: "asistencia", descripcion: `Excel de asistencia ${r.desde} a ${r.hasta}` });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="asistencia-${r.desde}-a-${r.hasta}.xlsx"`);
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    await wb.xlsx.write(res);
    res.end();
  } catch (e) { res.status(e.status || 500).json({ error: true, mensaje: e.message }); }
});

// ── Marcas de un técnico en un día (para revisar y corregir) ─────────────
router.get("/marcas", OFICINA, async (req, res) => {
  try {
    if (!req.query.usuario_id || !esFecha(req.query.fecha)) return res.status(400).json({ error: true, mensaje: "Falta técnico o fecha" });
    const marcas = await marcasDe({ desde: req.query.fecha, hasta: req.query.fecha, usuarioId: req.query.usuario_id });
    const nombres = await nombresSitios(marcas.map((m) => m.sitio_id));
    res.json(marcas.map((m) => ({ ...m, hotel: nombres.get(String(m.sitio_id)) || "" })));
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Agregar una marca desde la oficina. Body: { usuario_id, sitio_id?, tipo, fecha, hora: "HH:MM", motivo }
router.post("/marcas", OFICINA, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.usuario_id || !["entrada", "salida"].includes(b.tipo) || !esFecha(b.fecha) || !esHora(b.hora)) return res.status(400).json({ error: true, mensaje: "Técnico, tipo, fecha y hora son obligatorios" });
    if (!String(b.motivo || "").trim()) return res.status(400).json({ error: true, mensaje: "Escribe el motivo de la corrección" });
    if (aFecha(b.fecha, b.hora) > new Date(Date.now() + 5 * 60000)) return res.status(400).json({ error: true, mensaje: "No se puede agregar una marca en el futuro" });
    const { data: u } = await supabase.from("asa_usuarios").select("nombre_completo").eq("id", b.usuario_id).maybeSingle();
    // Una salida pasada la medianoche puede ser del turno del día anterior
    const dia = b.dia_jornada && esFecha(b.dia_jornada) ? b.dia_jornada : b.fecha;
    const fila = {
      usuario_id: b.usuario_id, usuario_nombre: u?.nombre_completo || null, sitio_id: b.sitio_id || null, tipo: b.tipo,
      hora: aFecha(b.fecha, b.hora).toISOString(), fecha: dia, estado: "ok", origen: "panel",
      motivo: String(b.motivo).trim().slice(0, 300), registrado_por: req.usuario.id, registrado_por_nombre: req.usuario.nombre || null,
    };
    const { data, error } = await supabase.from("asa_asistencia").insert([fila]).select().single();
    if (error) throw new Error(error.message);
    logAccion(req, { accion: "crear", modulo: "asistencia", registroId: data.id, descripcion: `Marca de ${b.tipo} agregada a ${fila.usuario_nombre || "técnico"} (${b.fecha} ${b.hora}): ${fila.motivo}` });
    res.status(201).json(data);
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// Corregir: cambiar la hora o el tipo, aprobar una en revisión o anularla. Body: { hora?, tipo?, estado?, motivo }
router.patch("/marcas/:id", OFICINA, async (req, res) => {
  try {
    const b = req.body || {};
    if (!String(b.motivo || "").trim()) return res.status(400).json({ error: true, mensaje: "Escribe el motivo de la corrección" });
    const { data: m, error: e1 } = await supabase.from("asa_asistencia").select("*").eq("id", req.params.id).maybeSingle();
    if (e1) throw new Error(e1.message);
    if (!m) return res.status(404).json({ error: true, mensaje: "La marca no existe" });
    const cambios = { motivo: String(b.motivo).trim().slice(0, 300), registrado_por: req.usuario.id, registrado_por_nombre: req.usuario.nombre || null };
    if (esHora(b.hora)) {
      const f = esFecha(b.fecha) ? b.fecha : fechaRD(m.hora);
      if (aFecha(f, b.hora) > new Date(Date.now() + 5 * 60000)) return res.status(400).json({ error: true, mensaje: "No se puede poner una hora en el futuro" });
      cambios.hora = aFecha(f, b.hora).toISOString();
    }
    if (["entrada", "salida"].includes(b.tipo)) cambios.tipo = b.tipo;
    if (["ok", "aprobada", "anulada"].includes(b.estado)) cambios.estado = b.estado;
    const { data, error } = await supabase.from("asa_asistencia").update(cambios).eq("id", m.id).select().single();
    if (error) throw new Error(error.message);
    logAccion(req, { accion: "actualizar", modulo: "asistencia", registroId: m.id,
      descripcion: `Marca de ${m.usuario_nombre || "técnico"} corregida: ${cambios.motivo}`,
      detalle: { antes: { hora: m.hora, tipo: m.tipo, estado: m.estado }, despues: { hora: data.hora, tipo: data.tipo, estado: data.estado } } });
    res.json(data);
  } catch (e) { res.status(500).json({ error: true, mensaje: e.message }); }
});

// ── Alertas: técnicos con horario que no han marcado ─────────────────────
router.get("/alertas", OFICINA, async (req, res) => {
  try {
    const cfg = await config();
    if (!cfg.ajustes.aviso || !Object.values(cfg.hoteles).some((h) => h.activo)) return res.json({ alertas: [] });
    const hoy = fechaRD();
    const hs = await horarios();
    if (!Object.keys(hs.usuarios).length) return res.json({ alertas: [] });
    const marcas = (await marcasDe({ desde: hoy, hasta: hoy })).filter(VIVA);
    const conMarca = new Set(marcas.map((m) => String(m.usuario_id)));
    const ahora = new Date();
    const alertas = [];
    for (const t of (await tecnicos()).filter((x) => x.activo)) {
      const turno = turnoDe(hs, t.id, hoy);
      if (!turno?.inicio || conMarca.has(String(t.id))) continue;
      if (ahora - turno.inicio >= cfg.ajustes.aviso_min * 60000 && ahora < turno.fin) {
        alertas.push({ usuario_id: t.id, nombre: t.nombre, entrada: turno.e, minutos: minutos(ahora - turno.inicio) });
      }
    }
    res.json({ fecha: hoy, alertas });
  } catch (e) { res.json({ alertas: [], aviso: e.message }); }
});

export default router;
