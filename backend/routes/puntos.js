// routes/puntos.js — Puntos de control (el corazón del sistema)
//
// Un punto de control es cualquier cosa que el técnico debe revisar: un
// cebadero, una lámpara de moscas, un dispensador de aerosol, una habitación.
// Cada uno lleva un QR cuyo token NUNCA cambia (lo garantiza un trigger en la
// base de datos), así que la calcomanía pegada en la pared sigue sirviendo
// aunque renombres el punto o lo muevas de área.
import express from "express";
import ExcelJS from "exceljs";
import { supabase } from "../lib/supabaseClient.js";
import { logAccion } from "../lib/auditoria.js";
import { requireRol, filtrarPorSitio, exigirSitioPermitido, puedeVerSitio, ROLES_EXTERNOS } from "../middleware/auth.js";
import { traerTodo } from "../lib/paginar.js";
import { infoPregunta, estrategiasCotejo } from "../lib/cotejo.js";
import { unificarPlaga } from "../lib/plagasUnificadas.js";
import { intentosPendientes } from "../lib/pendientesNoRealizados.js";
import { motivosDeInspecciones } from "../lib/motivoEstrategia.js";
import { datosAgrupacion, normalizarAgrupacion, pisoDeNumero } from "../lib/agrupacion.js";
import { leerSabana, cuadriculaDeHoja, cuadriculaDeCSV } from "../lib/leerHabitaciones.js";

const router = express.Router();

// La URL que se codifica en el QR: al escanear con cualquier cámara, el
// teléfono abre la app del técnico directo en ese punto.
const APP_TECNICO_URL = (process.env.APP_TECNICO_URL || "https://asa-tecnico.vercel.app").replace(/\/$/, "");
export const urlQR = (token) => `${APP_TECNICO_URL}/p/${token}`;

// ─────────────────────────────────────────────────────────────────────────────
// Catálogo de tipos de punto
// ─────────────────────────────────────────────────────────────────────────────
const FRECUENCIAS_VALIDAS = ["diaria", "semanal", "quincenal", "mensual", "trimestral", "por_orden"];

router.get("/tipos", async (req, res) => {
  const { data, error } = await supabase
    .from("asa_tipos_punto")
    .select("*")
    .eq("activo", true)
    .order("orden");
  if (error) return res.status(500).json({ error: true, mensaje: error.message });
  res.json(data);
});

router.post("/tipos", requireRol("operaciones"), async (req, res) => {
  const { data, error } = await supabase.from("asa_tipos_punto").insert([req.body]).select().single();
  if (error) return res.status(500).json({ error: true, mensaje: error.message });
  res.status(201).json(data);
});

// PUT /puntos/tipos/:id — editar un tipo (sobre todo su frecuencia por defecto)
//
// El `codigo` no se acepta: los puntos ya creados y el importador lo usan como
// llave, así que cambiarlo rompería referencias silenciosamente. Para renombrar
// se edita `nombre`, que es lo que se muestra.
router.put("/tipos/:id", requireRol("operaciones"), async (req, res) => {
  const { id: _a, codigo: _b, created_at: _c, ...cambios } = req.body;

  if (cambios.frecuencia_default && !FRECUENCIAS_VALIDAS.includes(cambios.frecuencia_default)) {
    return res.status(400).json({
      error: true,
      mensaje: `frecuencia_default debe ser una de: ${FRECUENCIAS_VALIDAS.join(", ")}`,
    });
  }

  const { data, error } = await supabase
    .from("asa_tipos_punto")
    .update(cambios)
    .eq("id", req.params.id)
    .select()
    .single();
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });

  logAccion(req, { accion: "actualizar", modulo: "tipos_punto", registroId: data.id, descripcion: data.nombre });
  res.json(data);
});

// ─────────────────────────────────────────────────────────────────────────────
// Qué lleva cada tipo de punto: sus estrategias y sus plagas
//
// Es la amarra que faltaba. Sin ella, la app no tenía forma de saber que en una
// lámpara no se cuentan chinches y que un aerosol no lleva el checklist de las
// habitaciones, así que lo mostraba todo en todos lados.
//
// Se guarda por reemplazo (borrar y volver a insertar) y no fila por fila: son
// listas de diez elementos y el panel manda la lista completa, así no quedan
// sobras de un guardado a medias.
// ─────────────────────────────────────────────────────────────────────────────

// GET /puntos/tipos/:id/config — lo que tiene el tipo y todo lo que puede tener
router.get("/tipos/:id/config", async (req, res) => {
  const tipoId = req.params.id;

  const [tipo, ligadasE, ligadasP, estrategias, plagas, preguntas] = await Promise.all([
    supabase.from("asa_tipos_punto").select("*").eq("id", tipoId).maybeSingle(),
    supabase.from("asa_tipo_punto_estrategias").select("estrategia_id, orden").eq("tipo_punto_id", tipoId),
    supabase.from("asa_tipo_punto_plagas").select("plaga_id, orden").eq("tipo_punto_id", tipoId),
    supabase.from("asa_estrategias").select("id, nombre, descripcion").eq("activo", true).order("nombre"),
    supabase.from("asa_plagas").select("id, codigo, nombre, grupo, icono, orden").eq("activo", true).order("orden"),
    // Cuántas preguntas tiene cada estrategia PARA ESTE TIPO. Es el dato que
    // hace falta al elegir: marcar una estrategia que no tiene ni una pregunta
    // de este tipo no cambia nada en la app, y sin este número no se nota.
    supabase.from("asa_preguntas").select("estrategia_id, tipo_punto_id").eq("activa", true),
  ]);

  if (!tipo.data) return res.status(404).json({ error: true, mensaje: "Ese tipo de punto no existe" });

  const conteo = {};
  for (const p of preguntas.data || []) {
    if (p.tipo_punto_id !== tipoId && p.tipo_punto_id !== null) continue;
    const c = (conteo[p.estrategia_id] = conteo[p.estrategia_id] || { propias: 0, generales: 0 });
    if (p.tipo_punto_id === tipoId) c.propias++;
    else c.generales++;
  }

  res.json({
    tipo: tipo.data,
    estrategias: (estrategias.data || []).map((e) => ({
      ...e,
      ligada: (ligadasE.data || []).some((x) => x.estrategia_id === e.id),
      preguntas_de_este_tipo: conteo[e.id]?.propias || 0,
      preguntas_generales: conteo[e.id]?.generales || 0,
    })),
    plagas: (plagas.data || []).map((p) => ({
      ...p,
      ligada: (ligadasP.data || []).some((x) => x.plaga_id === p.id),
    })),
  });
});

// PUT /puntos/tipos/:id/config — guardar las dos listas de una vez
// Body: { estrategias: [id, …], plagas: [id, …] }
router.put("/tipos/:id/config", requireRol("operaciones"), async (req, res) => {
  const tipoId = req.params.id;
  const limpiar = (v) => [...new Set((Array.isArray(v) ? v : []).filter(Boolean))];
  const estrategias = limpiar(req.body?.estrategias);
  const plagas = limpiar(req.body?.plagas);

  const { data: tipo } = await supabase.from("asa_tipos_punto").select("id, nombre").eq("id", tipoId).maybeSingle();
  if (!tipo) return res.status(404).json({ error: true, mensaje: "Ese tipo de punto no existe" });

  const borrarE = await supabase.from("asa_tipo_punto_estrategias").delete().eq("tipo_punto_id", tipoId);
  if (borrarE.error) return res.status(500).json({ error: true, mensaje: borrarE.error.message });
  if (estrategias.length) {
    const { error } = await supabase
      .from("asa_tipo_punto_estrategias")
      .insert(estrategias.map((id, i) => ({ tipo_punto_id: tipoId, estrategia_id: id, orden: i * 10 })));
    if (error) return res.status(500).json({ error: true, mensaje: error.message });
  }

  const borrarP = await supabase.from("asa_tipo_punto_plagas").delete().eq("tipo_punto_id", tipoId);
  if (borrarP.error) return res.status(500).json({ error: true, mensaje: borrarP.error.message });
  if (plagas.length) {
    const { error } = await supabase
      .from("asa_tipo_punto_plagas")
      .insert(plagas.map((id, i) => ({ tipo_punto_id: tipoId, plaga_id: id, orden: i * 10 })));
    if (error) return res.status(500).json({ error: true, mensaje: error.message });
  }

  logAccion(req, {
    accion: "actualizar",
    modulo: "tipos_punto",
    registroId: tipoId,
    descripcion: `${tipo.nombre}: ${estrategias.length} estrategias y ${plagas.length} plagas`,
    detalle: { estrategias, plagas },
  });

  res.json({ ok: true, estrategias: estrategias.length, plagas: plagas.length });
});

// GET /puntos/tipos/resumen — cuántas estrategias y plagas lleva cada tipo
// Se usa en el listado del panel para ver de un vistazo cuál quedó sin nada.
router.get("/tipos/resumen", async (req, res) => {
  const [tipos, ligadasE, ligadasP] = await Promise.all([
    supabase.from("asa_tipos_punto").select("id").eq("activo", true),
    supabase.from("asa_tipo_punto_estrategias").select("tipo_punto_id"),
    supabase.from("asa_tipo_punto_plagas").select("tipo_punto_id"),
  ]);

  const contar = (filas, id) => (filas || []).filter((x) => x.tipo_punto_id === id).length;
  res.json(
    (tipos.data || []).map((t) => ({
      id: t.id,
      estrategias: contar(ligadasE.data, t.id),
      plagas: contar(ligadasP.data, t.id),
    }))
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Listado y semáforo
// ─────────────────────────────────────────────────────────────────────────────

// GET /puntos?sitio_id=&area_id=&tipo=&estado=pendientes|realizados
//
// Devuelve los puntos con su última inspección y si están vencidos. El panel
// usa `estado` para armar los dos recuadros: lo hecho y lo que falta.
router.get("/", async (req, res) => {
  const { sitio_id, area_id, tipo, estado } = req.query;
  if (!sitio_id) return res.status(400).json({ error: true, mensaje: "sitio_id es requerido" });
  if (!exigirSitioPermitido(req, res, sitio_id)) return;

  // Paginado: con más de 1000 puntos (Lopesan Caoba) el panel se quedaba en 1000.
  let data;
  try {
    data = await traerTodo(() => {
      let q = supabase.from("asa_v_puntos_estado").select("*").eq("sitio_id", sitio_id);
      if (area_id) q = q.eq("area_id", area_id);
      if (tipo) q = q.eq("tipo_codigo", tipo);
      return q.order("area_nombre").order("codigo_visible").order("id");
    });
  } catch (e) {
    return res.status(500).json({ error: true, mensaje: e.message });
  }

  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
  const conHoy = (data || []).map((p) => ({
    ...p,
    url_qr: urlQR(p.qr_token),
    hecho_hoy: p.ultima_inspeccion
      ? new Date(p.ultima_inspeccion).toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" }) === hoy
      : false,
  }));

  if (estado === "realizados") return res.json(conHoy.filter((p) => p.hecho_hoy));
  if (estado === "pendientes") return res.json(conHoy.filter((p) => !p.hecho_hoy));

  res.json({
    total: conHoy.length,
    realizados: conHoy.filter((p) => p.hecho_hoy),
    pendientes: conHoy.filter((p) => !p.hecho_hoy),
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /puntos/estado?sitio_id=&tipo=&area_id=
//
// El semáforo de la planta: cada punto en verde (hecho) o en rojo (por hacer),
// agrupable por área y filtrable por tipo, para que "habitaciones" muestre solo
// habitaciones y "cebaderos" solo cebaderos. Lo usan el panel (pestaña
// "Pendientes por área") y el portal del hotel ("Por hacer").
//
// Estados:
//   hecho_hoy     — tiene un servicio realizado hoy                    (verde)
//   al_dia        — no se tocó hoy, pero está dentro de su frecuencia  (verde)
//   no_realizado  — hoy se intentó y no se pudo (con motivo)           (rojo)
//   por_hacer     — ya pasó su frecuencia y no tiene servicio          (rojo)
//
// Los tipos y las áreas se cuentan ANTES de filtrar, para que los selectores
// siempre muestren todas las opciones con su total.
// ─────────────────────────────────────────────────────────────────────────────
// traerTodo vive en lib/paginar.js (PostgREST corta en 1000 filas).

// ── Qué tipos de punto ve el hotel en su portal ─────────────────────────────
// asa_config_sistema, clave "portal_tipos_visibles": { "<sitio_id>": ["habitacion", …] }.
// Una planta sin configurar ve solo habitaciones: lo demás (cebaderos,
// recorridos, lámparas) es trabajo interno de ASA y se abre planta por planta.
const TIPOS_PORTAL_DEFECTO = ["habitacion"];
export async function tiposVisiblesPortal(sitioId) {
  const { data } = await supabase.from("asa_config_sistema").select("valor").eq("clave", "portal_tipos_visibles").maybeSingle();
  const lista = data?.valor && typeof data.valor === "object" ? data.valor[sitioId] : undefined;
  return Array.isArray(lista) ? lista : TIPOS_PORTAL_DEFECTO;
}

router.get("/estado", async (req, res) => {
  const { sitio_id, tipo, area_id } = req.query;
  if (!sitio_id) return res.status(400).json({ error: true, mensaje: "sitio_id es requerido" });
  if (!exigirSitioPermitido(req, res, sitio_id)) return;

  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });

  let puntos, servicios;
  try {
    [puntos, servicios] = await Promise.all([
      traerTodo(() =>
        supabase.from("asa_v_puntos_estado")
          .select("id, codigo_visible, punto_nombre, numero_habitacion, area_id, area_nombre, tipo_codigo, tipo_nombre, tipo_icono, tipo_color, frecuencia, ultima_inspeccion, vencido")
          .eq("sitio_id", sitio_id)
          .order("area_nombre").order("codigo_visible")
      ),
      traerTodo(() =>
        supabase.from("asa_v_servicios_dia")
          .select("inspeccion_id, punto_id, fecha, no_realizado, motivo_no_realizado, tecnico, nivel_actividad")
          .eq("sitio_id", sitio_id)
          .eq("fecha_local", hoy)
          .order("fecha", { ascending: true })
      ),
    ]);
  } catch (e) {
    return res.status(500).json({ error: true, mensaje: e.message });
  }

  // Cuentas del hotel: solo los tipos de punto que ASA le dejó ver.
  if (ROLES_EXTERNOS.includes(req.usuario?.rol)) {
    const permitidos = new Set(await tiposVisiblesPortal(sitio_id));
    puntos = puntos.filter((p) => permitidos.has(p.tipo_codigo || "otro"));
  }

  // La última inspección REALIZADA de cada punto, tomada directo de las
  // inspecciones. La vista la trae ya así (29_vista_puntos_sin_no_realizados),
  // pero si esa migración no se corrió, un "no se pudo" (habitación ocupada,
  // sin llave) contaba como hecho y la habitación salía en verde todo el ciclo.
  // Se miran 95 días: el ciclo más largo (trimestral) es de 90.
  const VENTANA = 95 * 86400000;
  const corte = Date.now() - VENTANA;
  const ultimaReal = new Map();
  try {
    const hechas = await traerTodo(() => supabase.from("asa_inspecciones")
      .select("id, punto_id, fecha, asa_empleados(nombre_completo), asa_usuarios(nombre_completo)")
      .eq("sitio_id", sitio_id)
      .is("motivo_no_realizado", null)
      .gte("fecha", new Date(corte).toISOString())
      .order("fecha", { ascending: false })
      .order("id"));
    for (const h of hechas) if (!ultimaReal.has(h.punto_id)) ultimaReal.set(h.punto_id, h);
    const DIAS = { diaria: 1, semanal: 7, quincenal: 15, mensual: 30, trimestral: 90 };
    for (const p of puntos) {
      // Lo de la vista solo vale si es más viejo que la ventana (fuera de ella
      // no se miró); dentro de la ventana manda lo que se encontró aquí.
      const vista = p.ultima_inspeccion && Date.parse(p.ultima_inspeccion) < corte ? p.ultima_inspeccion : null;
      const u = ultimaReal.get(p.id);
      p.ultima_inspeccion = u?.fecha || vista;
      // Para que el hotel, al tocar una habitación hecha, vea cuándo y quién
      p.ultima_inspeccion_id = u?.id || null;
      p.ultimo_tecnico = u ? u.asa_empleados?.nombre_completo || u.asa_usuarios?.nombre_completo || null : null;
      const dias = DIAS[p.frecuencia];
      p.vencido = !p.ultima_inspeccion ? true
        : p.frecuencia === "por_orden" || !dias ? false
        : Date.now() - Date.parse(p.ultima_inspeccion) >= dias * 86400000;
    }
  } catch { /* si falla, queda lo que dijo la vista */ }

  // Por punto: el último realizado de hoy manda sobre un no realizado de hoy
  // (si primero no lo dejaron entrar y después sí, el punto quedó hecho).
  const hechoHoy = new Map();
  const intentoHoy = new Map();
  for (const s of servicios) {
    if (s.no_realizado) intentoHoy.set(s.punto_id, s);
    else hechoHoy.set(s.punto_id, s);
  }

  // "No se pudo" de días anteriores que siguen sin resolverse: el punto sigue
  // en amarillo con su motivo hasta que el técnico lo haga.
  // Y las habitaciones que el hotel ya envió en una solicitud abierta.
  const [intentosViejos, enviadas] = await Promise.all([
    intentosPendientes(sitio_id, new Map(puntos.map((p) => [p.id, p.ultima_inspeccion]))),
    supabase
      .from("asa_orden_puntos")
      .select("punto_id, estado, asa_ordenes_trabajo!inner(numero_orden, estado, sitio_id)")
      .eq("asa_ordenes_trabajo.sitio_id", sitio_id)
      .in("asa_ordenes_trabajo.estado", ["solicitada", "agendada", "en_ruta", "en_sitio"])
      .in("estado", ["pendiente", "no_realizado"])
      .then((r) => r.data || [], () => []),
  ]);
  const [textosHoy, agrup] = await Promise.all([
    motivosDeInspecciones([...intentoHoy.values()].map((x) => x.inspeccion_id)),
    datosAgrupacion(sitio_id), // bloque / villa del área y piso de cada habitación
  ]);
  const enSolicitud = new Map(enviadas.map((x) => [x.punto_id, x.asa_ordenes_trabajo?.numero_orden || "solicitud"]));

  const tipos = new Map();
  for (const p of puntos) {
    const k = p.tipo_codigo || "otro";
    if (!tipos.has(k)) tipos.set(k, { codigo: k, nombre: p.tipo_nombre, icono: p.tipo_icono, total: 0 });
    tipos.get(k).total++;
  }

  const filtrados = puntos.filter((p) => (!tipo || p.tipo_codigo === tipo) && (!area_id || p.area_id === area_id));

  const lista = filtrados.map((p) => {
    const h = hechoHoy.get(p.id);
    const n = intentoHoy.get(p.id) || intentosViejos.get(p.id);
    let estado;
    if (h) estado = "hecho_hoy";
    else if (n) estado = "no_realizado";
    else if (p.frecuencia === "por_orden") estado = "al_dia";
    else estado = p.vencido ? "por_hacer" : "al_dia";
    return {
      id: p.id,
      codigo_visible: p.codigo_visible,
      punto_nombre: p.punto_nombre,
      numero_habitacion: p.numero_habitacion,
      area_id: p.area_id,
      area_nombre: p.area_nombre || "Sin área",
      area_agrupacion: agrup.areas.get(p.area_id) || null,
      piso: agrup.pisos.get(p.id) || null,
      tipo_codigo: p.tipo_codigo,
      tipo_nombre: p.tipo_nombre,
      tipo_icono: p.tipo_icono,
      frecuencia: p.frecuencia,
      ultima_inspeccion: p.ultima_inspeccion,
      ultima_inspeccion_id: p.ultima_inspeccion_id || null,
      ultimo_tecnico: p.ultimo_tecnico || null,
      estado,
      inspeccion_id: (h || n)?.inspeccion_id || null,
      hora: (h || n)?.fecha || null,
      tecnico: (h || n)?.tecnico || null,
      motivo_no_realizado: !h && n ? n.motivo_no_realizado : null,
      fecha_no_realizado: !h && n ? n.fecha : null,
      motivo_texto: !h && n ? n.motivo_texto || textosHoy.get(n.inspeccion_id) || null : null,
      en_solicitud: enSolicitud.get(p.id) || null,
      nivel_actividad: h?.nivel_actividad || null,
    };
  });

  // Áreas del tipo elegido (no de toda la planta), con su conteo verde / rojo.
  const areas = new Map();
  for (const p of lista) {
    const k = p.area_id || "sin_area";
    if (!areas.has(k)) areas.set(k, { id: p.area_id, nombre: p.area_nombre, agrupacion: p.area_agrupacion, total: 0, hechos: 0, por_hacer: 0 });
    const a = areas.get(k);
    a.total++;
    if (p.estado === "hecho_hoy" || p.estado === "al_dia") a.hechos++;
    else a.por_hacer++;
  }

  const cuenta = (e) => lista.filter((p) => p.estado === e).length;
  res.json({
    fecha: hoy,
    tipos: [...tipos.values()].sort((a, b) => b.total - a.total),
    // En orden ascendente (Villa 1, Villa 2… Villa 10), no como texto
    areas: [...areas.values()].sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es", { numeric: true, sensitivity: "base" })),
    resumen: {
      total: lista.length,
      hechos_hoy: cuenta("hecho_hoy"),
      al_dia: cuenta("al_dia"),
      no_realizados: cuenta("no_realizado"),
      por_hacer: cuenta("por_hacer"),
    },
    puntos: lista,
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ETIQUETAS QR ADICIONALES (31_etiquetas_qr.sql)
//
// Hay muchas etiquetas ya impresas y pegadas que no abren ningún punto. El QR
// principal de un punto no se puede cambiar, así que a un punto se le pueden
// colgar etiquetas EXTRA: escanear cualquiera abre el mismo punto.
//
//   asa_qr_impresos       — el grupo de etiquetas que ASA mandó a imprimir
//   asa_qr_etiquetas      — etiqueta extra → punto
//   asa_qr_no_reconocidos — lo que se escaneó y no abrió nada (para asignarlo)
// ─────────────────────────────────────────────────────────────────────────────

// Lo que venga en el QR, tal cual o como URL, reducido al código.
function tokenDesdeTexto(valor) {
  let t = String(valor || "").trim();
  try { t = decodeURIComponent(t); } catch {}
  const conP = t.match(/\/p\/([^/?#\s]+)/i);
  if (conP) t = conP[1];
  else if (/^https?:\/\//i.test(t)) {
    try {
      const u = new URL(t);
      const param = ["qr", "code", "codigo", "id", "token", "c"].map((k) => u.searchParams.get(k)).find(Boolean);
      t = param || u.pathname.split("/").filter(Boolean).pop() || "";
    } catch {}
  }
  return normalizarQR(t);
}

// Devuelve el id del punto que abre ese código, o null. Busca en el QR
// principal (tal cual y en mayúsculas) y en las etiquetas adicionales.
async function puntoPorToken(valor) {
  const crudo = String(valor || "").trim();
  const token = tokenDesdeTexto(crudo);
  const candidatos = [...new Set([crudo, token].filter(Boolean))];
  const { data: principal, error } = await supabase
    .from("asa_puntos_control").select("id").in("qr_token", candidatos).limit(1);
  if (error) throw error;
  if (principal?.length) return { punto_id: principal[0].id, token, via: "principal" };
  const { data: extra, error: e2 } = await supabase
    .from("asa_qr_etiquetas").select("punto_id").eq("token", token).maybeSingle();
  if (e2 && e2.code !== "42P01") throw e2; // 42P01: aún no se corrió el SQL 31
  if (extra) return { punto_id: extra.punto_id, token, via: "etiqueta" };
  return { punto_id: null, token };
}

async function enLoteImpreso(token) {
  const { data, error } = await supabase.from("asa_qr_impresos").select("lote, archivo").eq("token", token).maybeSingle();
  if (error) return null;
  return data;
}

// GET /puntos/etiquetas/estado/:token — qué es este código
router.get("/etiquetas/estado/:token", async (req, res) => {
  try {
    const r = await puntoPorToken(req.params.token);
    const lote = await enLoteImpreso(r.token);
    let punto = null;
    if (r.punto_id) {
      const { data } = await supabase
        .from("asa_puntos_control")
        .select("id, codigo_visible, nombre, numero_habitacion, sitio_id, activo, asa_sitios(nombre), asa_areas(nombre)")
        .eq("id", r.punto_id).maybeSingle();
      if (data && puedeVerSitio(req, data.sitio_id)) punto = data;
    }
    res.json({ token: r.token, asignado: !!r.punto_id, via: r.via || null, punto, en_lote: !!lote, lote: lote?.lote || null, archivo: lote?.archivo || null });
  } catch (e) {
    res.status(500).json({ error: true, mensaje: mensajeAmable(e) });
  }
});

// GET /puntos/etiquetas/no-reconocidas?sitio_id= — escaneadas sin asignar
router.get("/etiquetas/no-reconocidas", async (req, res) => {
  let q = supabase.from("asa_qr_no_reconocidos").select("*, asa_sitios(nombre)").order("ultimo_escaneo", { ascending: false }).limit(500);
  if (req.query.sitio_id) {
    if (!exigirSitioPermitido(req, res, req.query.sitio_id)) return;
    q = q.eq("sitio_id", req.query.sitio_id);
  } else q = filtrarPorSitio(q, req);
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
  const tokens = (data || []).map((x) => x.token);
  const { data: lote } = tokens.length
    ? await supabase.from("asa_qr_impresos").select("token, lote").in("token", tokens)
    : { data: [] };
  const deLote = new Map((lote || []).map((x) => [x.token, x.lote]));
  res.json((data || []).map((x) => ({ ...x, id: x.token, en_lote: deLote.has(x.token), lote: deLote.get(x.token) || null })));
});

// GET /puntos/etiquetas/impresos/resumen — cuántas hay por lote y cuántas libres
router.get("/etiquetas/impresos/resumen", async (req, res) => {
  const todas = [];
  for (let ini = 0; ; ini += 1000) {
    const { data, error } = await supabase.from("asa_qr_impresos").select("token, lote").range(ini, ini + 999);
    if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
    todas.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const lotes = new Map();
  for (const t of todas) {
    const k = t.lote || "Sin lote";
    lotes.set(k, (lotes.get(k) || 0) + 1);
  }
  res.json({ total: todas.length, lotes: [...lotes.entries()].map(([lote, total]) => ({ lote, total })) });
});

// POST /puntos/etiquetas/impresos — { tokens:[...], lote, archivo }
// Carga el grupo de etiquetas impresas. Repetidas se ignoran.
router.post("/etiquetas/impresos", requireRol("operaciones"), async (req, res) => {
  const { lote = null, archivo = null } = req.body || {};
  const tokens = [...new Set((req.body?.tokens || []).map(tokenDesdeTexto).filter((t) => FORMATO_QR.test(t)))];
  if (!tokens.length) return res.status(400).json({ error: true, mensaje: "No se encontró ningún código válido en la lista." });
  let nuevos = 0;
  for (let i = 0; i < tokens.length; i += 500) {
    const trozo = tokens.slice(i, i + 500).map((token) => ({ token, lote, archivo }));
    const { data, error } = await supabase.from("asa_qr_impresos").upsert(trozo, { onConflict: "token", ignoreDuplicates: true }).select("token");
    if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
    nuevos += (data || []).length;
  }
  logAccion(req, { accion: "crear", modulo: "etiquetas_qr", descripcion: `Lote ${lote || ""}: ${tokens.length} códigos (${nuevos} nuevos)` });
  res.json({ recibidos: tokens.length, nuevos, repetidos: tokens.length - nuevos });
});

// GET /puntos/:id/etiquetas — las etiquetas extra de un punto
router.get("/:id/etiquetas", async (req, res) => {
  const { data, error } = await supabase.from("asa_qr_etiquetas").select("*").eq("punto_id", req.params.id).order("created_at");
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
  res.json(data || []);
});

// POST /puntos/:id/etiquetas — { token, origen? } — colgarle una etiqueta al punto
router.post("/:id/etiquetas", requireRol("operaciones"), async (req, res) => {
  const token = tokenDesdeTexto(req.body?.token);
  if (!FORMATO_QR.test(token)) {
    return res.status(400).json({ error: true, mensaje: `"${req.body?.token || ""}" no parece un código de etiqueta válido.` });
  }
  const { data: punto } = await supabase.from("asa_puntos_control").select("id, codigo_visible, sitio_id, activo").eq("id", req.params.id).maybeSingle();
  if (!punto) return res.status(404).json({ error: true, mensaje: "Punto no encontrado" });
  if (!exigirSitioPermitido(req, res, punto.sitio_id)) return;
  if (!punto.activo) return res.status(409).json({ error: true, mensaje: "Ese punto está dado de baja." });

  try {
    const ya = await puntoPorToken(token);
    if (ya.punto_id) {
      const { data: otro } = await supabase.from("asa_puntos_control").select("codigo_visible, asa_sitios(nombre)").eq("id", ya.punto_id).maybeSingle();
      const mismo = ya.punto_id === punto.id;
      return res.status(409).json({
        error: true,
        mensaje: mismo
          ? `Esa etiqueta ya abre este mismo punto (${punto.codigo_visible}).`
          : `Esa etiqueta ya abre el punto ${otro?.codigo_visible || ""}${otro?.asa_sitios?.nombre ? ` en ${otro.asa_sitios.nombre}` : ""}.`,
      });
    }
  } catch (e) {
    return res.status(500).json({ error: true, mensaje: mensajeAmable(e) });
  }

  const origen = ["panel", "foto", "escaneo", "lote"].includes(req.body?.origen) ? req.body.origen : "panel";
  const { data, error } = await supabase
    .from("asa_qr_etiquetas")
    .insert([{ token, punto_id: punto.id, origen, creado_por: req.usuario?.id || null, creado_por_nombre: req.usuario?.nombre || null }])
    .select()
    .single();
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
  const lote = await enLoteImpreso(token);
  logAccion(req, { accion: "crear", modulo: "etiquetas_qr", registroId: punto.id, descripcion: `Etiqueta ${token} → ${punto.codigo_visible}${lote ? "" : " (fuera del lote impreso)"}` });
  res.status(201).json({ ...data, en_lote: !!lote, lote: lote?.lote || null });
});

// DELETE /puntos/etiquetas/:token — soltar una etiqueta extra (asignada por error)
router.delete("/etiquetas/:token", requireRol("operaciones"), async (req, res) => {
  const token = tokenDesdeTexto(req.params.token);
  const { data: et } = await supabase.from("asa_qr_etiquetas").select("id, punto_id, asa_puntos_control(sitio_id, codigo_visible)").eq("token", token).maybeSingle();
  if (!et) return res.status(404).json({ error: true, mensaje: "Esa etiqueta no está asignada como adicional." });
  if (!exigirSitioPermitido(req, res, et.asa_puntos_control?.sitio_id)) return;
  const { error } = await supabase.from("asa_qr_etiquetas").delete().eq("id", et.id);
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
  logAccion(req, { accion: "eliminar", modulo: "etiquetas_qr", registroId: et.punto_id, descripcion: `Etiqueta ${token} soltada de ${et.asa_puntos_control?.codigo_visible || ""}` });
  res.json({ ok: true });
});

// GET /puntos/buscar?q=&sitio_id= — respaldo cuando el QR está dañado o ilegible
// ─────────────────────────────────────────────────────────────────────────────
// GET /puntos/buscar?q=&sitio_id=
//
// El tecnico busca como habla, no como esta guardada la base. Escribe "cocina"
// y espera los puntos DE las cocinas; escribe "aerosol" y espera los
// dispensadores; escribe "4312" y espera esa habitacion. Antes solo se miraba
// el codigo, el nombre y el numero de habitacion, asi que buscar por area o por
// tipo no devolvia nada y parecia que el punto no existia.
//
// Como esta resuelto: area y tipo viven en OTRAS tablas, y PostgREST no filtra
// comodo por columnas de una tabla unida dentro de un `or`. Asi que primero se
// resuelven las areas y los tipos que coinciden con el texto, y despues se
// piden los puntos que sean de esas areas o de esos tipos, o cuyo propio texto
// coincida. Son dos viajes en vez de uno, y a cambio la busqueda encuentra lo
// que el tecnico tiene en la cabeza.
//
// Con UNA letra se buscan los que EMPIEZAN con ella ("c" no puede devolver
// medio hotel); desde dos letras, los que la contienen.
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// GET /puntos/equipos?sitio_id=&desde=&hasta=&tipo_id=
//
// Para el Historial del portal: los tipos de equipo del hotel (lámparas para
// moscas, dispensadores de aerosol, cebaderos…; todo menos habitaciones) y, del
// elegido, cada equipo con todo lo que se le hizo en el período (capturas,
// estado, nivel, técnico, fotos) y CUÁNDO SE LE HIZO EL CAMBIO (recambio de aerosol, cambio de
// lámina/pega, reemplazo…). El cambio sale de las respuestas del técnico
// ("¿Se cambió la lámina?" Sí, "Recambio de aerosol") o del estado
// "reemplazado". Va antes de /:id.
// ─────────────────────────────────────────────────────────────────────────────
const PREGUNTA_CAMBIO = /cambi|recambi|reempla|sustitu|repuest|recarg|reposici|renov|coloc\w* (nuev|otr)/;
const NEGATIVO = /^(no|ninguno|ninguna|n\/a|no aplica|sin cambio|-)\b/;
const normE = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
function cambioDe(insp, respuestas) {
  if (insp.motivo_no_realizado) return null;
  const hechos = [];
  for (const r of respuestas || []) {
    if (!PREGUNTA_CAMBIO.test(normE(r.pregunta_texto))) continue;
    if (r.valor_bool === true) { hechos.push(r.pregunta_texto); continue; }
    if (r.valor_bool === false) continue;
    const ops = Array.isArray(r.valor_opciones) ? r.valor_opciones.filter((o) => !NEGATIVO.test(normE(o))) : [];
    if (ops.length) { hechos.push(`${r.pregunta_texto}: ${ops.join(", ")}`); continue; }
    if (r.valor_numero != null && Number(r.valor_numero) > 0) { hechos.push(`${r.pregunta_texto}: ${r.valor_numero}`); continue; }
    const t = String(r.valor_texto || "").trim();
    if (t && !NEGATIVO.test(normE(t))) hechos.push(/^(si|true)$/.test(normE(t)) ? r.pregunta_texto : `${r.pregunta_texto}: ${t}`);
  }
  if (insp.estado_punto === "reemplazado" && !hechos.length) hechos.push("Equipo reemplazado");
  return hechos.length ? hechos : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /puntos/recuento?sitio_id=&desde=&hasta=&area_id=
//
// El recuento del Historial del portal: por cada tipo de punto (habitaciones,
// registros, aperturas, profundas, cebaderos…) cuántos puntos tiene el hotel,
// cuántos se trabajaron en el período, cuántos servicios se hicieron, cuántos
// no se pudieron y cuántos quedaron sin servicio. Todo paginado, para que los
// números salgan exactos aunque haya miles de inspecciones.
// ─────────────────────────────────────────────────────────────────────────────
const ORDEN_RECUENTO = [/habitaci/, /registro/, /apertura/, /profund/, /cebader|roedor/, /lampara|mosca/, /dispensador|aerosol/, /office|carrito/];
router.get("/recuento", async (req, res) => {
  const { sitio_id, area_id } = req.query;
  if (!sitio_id) return res.status(400).json({ error: true, mensaje: "sitio_id es requerido" });
  if (!exigirSitioPermitido(req, res, sitio_id)) return;
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(req.query.desde || "") ? req.query.desde : hoy;
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(req.query.hasta || "") ? req.query.hasta : hoy;
  try {
    let puntos = await traerTodo(() => {
      let q = supabase.from("asa_puntos_control")
        .select("id, tipo_punto_id, area_id, asa_tipos_punto(id, codigo, nombre, icono)")
        .eq("sitio_id", sitio_id).eq("activo", true);
      if (area_id) q = q.eq("area_id", area_id);
      return q.order("id");
    });
    if (ROLES_EXTERNOS.includes(req.usuario?.rol)) {
      const permitidos = new Set(await tiposVisiblesPortal(sitio_id));
      puntos = puntos.filter((p) => permitidos.has(p.asa_tipos_punto?.codigo || "otro"));
    }
    const tipoDe = new Map(puntos.map((p) => [p.id, String(p.tipo_punto_id || "sin_tipo")]));
    const insp = await traerTodo(() => {
      let q = supabase.from("asa_inspecciones")
        .select("id, punto_id, fecha, motivo_no_realizado")
        .eq("sitio_id", sitio_id).gte("fecha_local", desde).lte("fecha_local", hasta);
      if (area_id) q = q.eq("area_id", area_id);
      return q.order("id");
    });
    const tipos = new Map();
    for (const p of puntos) {
      const k = String(p.tipo_punto_id || "sin_tipo");
      const t = p.asa_tipos_punto || {};
      if (!tipos.has(k)) tipos.set(k, { tipo_id: k, codigo: t.codigo || null, nombre: t.nombre || "Sin tipo", icono: t.icono || null,
        puntos: 0, realizados: new Set(), servicios: 0, no_realizados: 0, ultimo: null });
      tipos.get(k).puntos++;
    }
    for (const x of insp) {
      const k = tipoDe.get(x.punto_id);
      if (!k) continue;                      // punto dado de baja o de un tipo que el hotel no ve
      const t = tipos.get(k);
      if (x.motivo_no_realizado) { t.no_realizados++; continue; }
      t.servicios++;
      t.realizados.add(x.punto_id);
      if (!t.ultimo || x.fecha > t.ultimo) t.ultimo = x.fecha;
    }
    const orden = (t) => { const n = normE(`${t.nombre} ${t.codigo}`); const i = ORDEN_RECUENTO.findIndex((r) => r.test(n)); return i < 0 ? 99 : i; };
    const filas = [...tipos.values()].map((t) => ({ ...t, realizados: t.realizados.size, sin_servicio: t.puntos - t.realizados.size,
      cumplimiento: t.puntos ? Math.round((t.realizados.size / t.puntos) * 100) : 0 }))
      .sort((a, b) => orden(a) - orden(b) || a.nombre.localeCompare(b.nombre, "es"));
    const suma = (k) => filas.reduce((n, f) => n + f[k], 0);
    const total = { puntos: suma("puntos"), realizados: suma("realizados"), servicios: suma("servicios"), no_realizados: suma("no_realizados"), sin_servicio: suma("sin_servicio") };
    total.cumplimiento = total.puntos ? Math.round((total.realizados / total.puntos) * 100) : 0;
    res.json({ desde, hasta, tipos: filas, total });
  } catch (e) {
    res.status(500).json({ error: true, mensaje: mensajeAmable(e) });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /puntos/recuento-plantas?desde=&hasta=
//
// El mismo recuento, de todas las plantas a la vez (panel de la oficina): por
// planta y por tipo de punto, puntos, realizados, servicios, no se pudo y sin
// servicio. Solo oficina; respeta las plantas que el usuario puede ver.
// ─────────────────────────────────────────────────────────────────────────────
router.get("/recuento-plantas", requireRol("operaciones", "comercial"), async (req, res) => {
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(req.query.desde || "") ? req.query.desde : `${hoy.slice(0, 8)}01`;
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(req.query.hasta || "") ? req.query.hasta : hoy;
  try {
    const { data: sitios, error: eS } = await filtrarPorSitio(supabase.from("asa_sitios").select("id, nombre").eq("activo", true), req, "id").order("nombre");
    if (eS) throw eS;
    const ids = (sitios || []).map((x) => x.id);
    if (!ids.length) return res.json({ desde, hasta, plantas: [] });
    const puntos = await traerTodo(() => supabase.from("asa_puntos_control")
      .select("id, sitio_id, tipo_punto_id, asa_tipos_punto(id, codigo, nombre, icono)")
      .eq("activo", true).in("sitio_id", ids).order("id"));
    const insp = await traerTodo(() => supabase.from("asa_inspecciones")
      .select("id, punto_id, fecha, motivo_no_realizado")
      .in("sitio_id", ids).gte("fecha_local", desde).lte("fecha_local", hasta).order("id"));
    const puntoInfo = new Map(puntos.map((p) => [p.id, p]));
    const plantas = new Map((sitios || []).map((x) => [x.id, { sitio_id: x.id, nombre: x.nombre, tipos: new Map() }]));
    const fila = (pl, p) => {
      const k = String(p.tipo_punto_id || "sin_tipo");
      const t = p.asa_tipos_punto || {};
      if (!pl.tipos.has(k)) pl.tipos.set(k, { tipo_id: k, codigo: t.codigo || null, nombre: t.nombre || "Sin tipo", icono: t.icono || null,
        puntos: 0, realizados: new Set(), servicios: 0, no_realizados: 0, ultimo: null });
      return pl.tipos.get(k);
    };
    for (const p of puntos) { const pl = plantas.get(p.sitio_id); if (pl) fila(pl, p).puntos++; }
    for (const x of insp) {
      const p = puntoInfo.get(x.punto_id);
      if (!p) continue;                         // punto dado de baja
      const t = fila(plantas.get(p.sitio_id), p);
      if (x.motivo_no_realizado) { t.no_realizados++; continue; }
      t.servicios++;
      t.realizados.add(x.punto_id);
      if (!t.ultimo || x.fecha > t.ultimo) t.ultimo = x.fecha;
    }
    const salida = [...plantas.values()].map((pl) => {
      const tipos = [...pl.tipos.values()].map((t) => ({ ...t, realizados: t.realizados.size, sin_servicio: t.puntos - t.realizados.size,
        cumplimiento: t.puntos ? Math.round((t.realizados.size / t.puntos) * 100) : 0 }));
      const suma = (k) => tipos.reduce((n, f) => n + f[k], 0);
      const total = { puntos: suma("puntos"), realizados: suma("realizados"), servicios: suma("servicios"), no_realizados: suma("no_realizados"), sin_servicio: suma("sin_servicio"),
        ultimo: tipos.map((t) => t.ultimo).filter(Boolean).sort().pop() || null };
      total.cumplimiento = total.puntos ? Math.round((total.realizados / total.puntos) * 100) : 0;
      return { sitio_id: pl.sitio_id, nombre: pl.nombre, tipos, total };
    });
    res.json({ desde, hasta, plantas: salida });
  } catch (e) {
    res.status(500).json({ error: true, mensaje: mensajeAmable(e) });
  }
});

router.get("/equipos", async (req, res) => {
  const { sitio_id, tipo_id } = req.query;
  if (!sitio_id) return res.status(400).json({ error: true, mensaje: "sitio_id es requerido" });
  if (!exigirSitioPermitido(req, res, sitio_id)) return;
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(req.query.desde || "") ? req.query.desde : hoy;
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(req.query.hasta || "") ? req.query.hasta : hoy;
  try {
    let puntos = await traerTodo(() => supabase.from("asa_puntos_control")
      .select("id, codigo_visible, nombre, numero_habitacion, tipo_punto_id, area_id, asa_areas(nombre), asa_tipos_punto(id, codigo, nombre, icono)")
      .eq("sitio_id", sitio_id).eq("activo", true).order("codigo_visible").order("id"));
    if (ROLES_EXTERNOS.includes(req.usuario?.rol)) {
      const permitidos = new Set(await tiposVisiblesPortal(sitio_id));
      puntos = puntos.filter((p) => permitidos.has(p.asa_tipos_punto?.codigo || "otro"));
    }
    // Equipos = todo tipo de punto menos las habitaciones (esas van por área)
    const esEquipo = (p) => p.tipo_punto_id && !/habitaci/.test(normE(`${p.asa_tipos_punto?.nombre} ${p.asa_tipos_punto?.codigo}`));
    puntos = puntos.filter(esEquipo);
    const tiposM = new Map();
    for (const p of puntos) {
      const t = p.asa_tipos_punto || {};
      if (!tiposM.has(p.tipo_punto_id)) tiposM.set(p.tipo_punto_id, { id: String(p.tipo_punto_id), nombre: t.nombre || "Equipo", icono: t.icono || null, total: 0 });
      tiposM.get(p.tipo_punto_id).total++;
    }
    const tipos = [...tiposM.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    if (!tipo_id) return res.json({ tipos, puntos: [] });

    const sel = puntos.filter((p) => String(p.tipo_punto_id) === String(tipo_id));
    const insp = [];
    for (let i = 0; i < sel.length; i += 200) {
      const lote = sel.slice(i, i + 200).map((p) => p.id);
      insp.push(...await traerTodo(() => supabase.from("asa_inspecciones")
        .select("id, punto_id, fecha, fecha_local, estado_punto, nivel_actividad, motivo_no_realizado, notas, fotos, asa_empleados(nombre_completo)")
        .in("punto_id", lote).gte("fecha_local", desde).lte("fecha_local", hasta)
        .order("fecha", { ascending: false }).order("id")));
    }
    // Respuestas (para saber si hubo cambio) y capturas (moscas en la lámpara…)
    const resp = new Map(), caps = new Map();
    for (let i = 0; i < insp.length; i += 200) {
      const lote = insp.slice(i, i + 200).map((x) => x.id);
      const [r1, r2] = await Promise.all([
        supabase.from("asa_inspeccion_respuestas").select("inspeccion_id, pregunta_texto, valor_bool, valor_texto, valor_numero, valor_opciones").in("inspeccion_id", lote),
        supabase.from("asa_capturas").select("inspeccion_id, cantidad, asa_plagas(codigo, nombre)").in("inspeccion_id", lote),
      ]);
      for (const r of r1.data || []) (resp.get(r.inspeccion_id) || resp.set(r.inspeccion_id, []).get(r.inspeccion_id)).push(r);
      for (const c of r2.data || []) {
        if (!(Number(c.cantidad) > 0)) continue;
        const nombre = unificarPlaga(c.asa_plagas)?.nombre || "Plaga";
        const m = caps.get(c.inspeccion_id) || caps.set(c.inspeccion_id, new Map()).get(c.inspeccion_id);
        m.set(nombre, (m.get(nombre) || 0) + Number(c.cantidad));
      }
    }
    const porPunto = new Map();
    for (const x of insp) (porPunto.get(x.punto_id) || porPunto.set(x.punto_id, []).get(x.punto_id)).push(x);
    const totalCapturas = {};
    const salida = sel.map((p) => {
      const servicios = (porPunto.get(p.id) || []).map((x) => {
        const capturas = [...(caps.get(x.id) || new Map())].map(([plaga, cantidad]) => ({ plaga, cantidad }));
        for (const c of capturas) totalCapturas[c.plaga] = (totalCapturas[c.plaga] || 0) + c.cantidad;
        return {
          id: x.id, fecha: x.fecha, fecha_local: x.fecha_local, estado_punto: x.estado_punto,
          nivel_actividad: x.nivel_actividad, no_realizado: !!x.motivo_no_realizado, notas: x.notas,
          fotos: Array.isArray(x.fotos) ? x.fotos.length : 0,
          tecnico: x.asa_empleados?.nombre_completo || null,
          cambio: cambioDe(x, resp.get(x.id)),
          capturas,
        };
      });
      const cambios = servicios.filter((x) => x.cambio);
      return {
        id: p.id, codigo: p.codigo_visible,
        nombre: p.numero_habitacion ? `Habitación ${p.numero_habitacion}` : p.nombre || p.asa_tipos_punto?.nombre || p.codigo_visible,
        area: p.asa_areas?.nombre || "Sin área", area_id: p.area_id,
        ultimo_servicio: servicios.find((x) => !x.no_realizado)?.fecha || null,
        ultimo_cambio: cambios[0]?.fecha || null,
        total_cambios: cambios.length,
        servicios,
      };
    });
    const todos = salida.flatMap((p) => p.servicios);
    res.json({
      tipos, tipo: tipos.find((t) => t.id === String(tipo_id)) || null, desde, hasta,
      resumen: {
        equipos: salida.length,
        servicios: todos.filter((x) => !x.no_realizado).length,
        no_realizados: todos.filter((x) => x.no_realizado).length,
        cambios: todos.filter((x) => x.cambio).length,
        equipos_sin_servicio: salida.filter((p) => !p.ultimo_servicio).length,
        capturas: Object.entries(totalCapturas).sort((a, b) => b[1] - a[1]).map(([plaga, cantidad]) => ({ plaga, cantidad })),
      },
      puntos: salida,
    });
  } catch (e) {
    res.status(500).json({ error: true, mensaje: mensajeAmable(e) });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /puntos/cotejo?sitio_id=
//
// Los puntos del hotel que van en el cotejo de fumigación de la app: los de
// una estrategia marcada "En el cotejo" en el panel (la del punto, o si no
// tiene, la de su tipo). Con la estrategia, el área y si ya se hizo hoy.
// Va antes de /:id para que "cotejo" no se lea como un id.
// ─────────────────────────────────────────────────────────────────────────────
router.get("/cotejo", async (req, res) => {
  const { sitio_id } = req.query;
  if (!sitio_id) return res.status(400).json({ error: true, mensaje: "sitio_id es requerido" });
  if (!exigirSitioPermitido(req, res, sitio_id)) return;
  try {
    const ids = await estrategiasCotejo();
    if (!ids.length) return res.json({ estrategias: [], puntos: [], plagas: [] });
    const [{ data: estr }, { data: tpe }, { data: plagas }] = await Promise.all([
      supabase.from("asa_estrategias").select("id, nombre").in("id", ids).eq("activo", true),
      supabase.from("asa_tipo_punto_estrategias").select("tipo_punto_id, estrategia_id, orden").in("estrategia_id", ids).order("orden"),
      supabase.from("asa_plagas").select("id, nombre, icono, orden").eq("activo", true).order("orden"),
    ]);
    const nombreEstr = new Map((estr || []).map((e) => [String(e.id), e.nombre]));
    const estrDeTipo = new Map();
    for (const x of tpe || []) if (nombreEstr.has(String(x.estrategia_id)) && !estrDeTipo.has(x.tipo_punto_id)) estrDeTipo.set(x.tipo_punto_id, String(x.estrategia_id));

    const puntos = await traerTodo(() => supabase.from("asa_puntos_control")
      .select("id, codigo_visible, nombre, numero_habitacion, estrategia_id, tipo_punto_id, area_id, asa_areas(nombre, orden), asa_tipos_punto(nombre, icono)")
      .eq("sitio_id", sitio_id).eq("activo", true).order("codigo_visible").order("id"));
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
    const enLista = [];
    for (const p of puntos) {
      const eid = p.estrategia_id ? (nombreEstr.has(String(p.estrategia_id)) ? String(p.estrategia_id) : null) : estrDeTipo.get(p.tipo_punto_id);
      if (!eid) continue;
      enLista.push({
        id: p.id, codigo: p.codigo_visible,
        nombre: p.numero_habitacion ? `Habitación ${p.numero_habitacion}` : p.nombre || p.asa_tipos_punto?.nombre || p.codigo_visible,
        tipo: p.asa_tipos_punto?.nombre || null, icono: p.asa_tipos_punto?.icono || null,
        area: p.asa_areas?.nombre || "Sin área", area_orden: p.asa_areas?.orden ?? 0,
        estrategia_id: eid, estrategia: nombreEstr.get(eid),
      });
    }
    // Lo que ya se hizo hoy, para que no se marque dos veces
    const hechos = new Map();
    for (let i = 0; i < enLista.length; i += 300) {
      const { data } = await supabase.from("asa_inspecciones").select("punto_id, fecha")
        .in("punto_id", enLista.slice(i, i + 300).map((p) => p.id)).eq("fecha_local", hoy).is("motivo_no_realizado", null);
      for (const x of data || []) if (!hechos.has(x.punto_id) || x.fecha > hechos.get(x.punto_id)) hechos.set(x.punto_id, x.fecha);
    }
    for (const p of enLista) p.hecho_hoy = hechos.get(p.id) || null;
    enLista.sort((a, b) => String(a.estrategia).localeCompare(String(b.estrategia), "es") || a.area_orden - b.area_orden
      || a.area.localeCompare(b.area, "es", { numeric: true, sensitivity: "base" }) || String(a.codigo).localeCompare(String(b.codigo), "es", { numeric: true }));
    const usadas = [...new Set(enLista.map((p) => p.estrategia_id))];
    // Las preguntas de cada estrategia (las de sus tipos de punto), para que el
    // técnico llene en "Datos del servicio" lo que no se puede adivinar: tipo
    // de tratamiento, áreas, producto…
    const tiposDe = new Map(usadas.map((id) => [id, new Set(puntos.filter((p) => enLista.some((e) => e.id === p.id && e.estrategia_id === id)).map((p) => p.tipo_punto_id))]));
    const { data: pregs } = usadas.length
      ? await supabase.from("asa_preguntas").select("id, estrategia_id, tipo_punto_id, texto, tipo_respuesta, opciones, unidad, obligatoria, orden")
          .in("estrategia_id", usadas).eq("activa", true).order("orden")
      : { data: [] };
    const preguntasDe = (id) => {
      const vistas = new Set();
      return (pregs || []).filter((q) => String(q.estrategia_id) === id && (!q.tipo_punto_id || tiposDe.get(id).has(q.tipo_punto_id)))
        .filter((q) => { const k = String(q.texto || "").trim().toLowerCase(); if (vistas.has(k)) return false; vistas.add(k); return true; });
    };
    res.json({
      estrategias: usadas.map((id) => ({ id, nombre: nombreEstr.get(id), total: enLista.filter((p) => p.estrategia_id === id).length, preguntas: preguntasDe(id).map((q) => ({ ...q, ...infoPregunta(q) })) })),
      puntos: enLista,
      plagas: plagas || [],
    });
  } catch (e) {
    res.status(500).json({ error: true, mensaje: mensajeAmable(e) });
  }
});

router.get("/buscar", async (req, res) => {
  const termino = (req.query.q || "").trim();
  if (!termino) return res.json([]);

  // Los comodines de ilike y los separadores del `or` de PostgREST rompen la
  // consulta si llegan tal cual desde el buscador.
  const limpio = termino.replace(/[%_,().*]/g, " ").trim();
  if (!limpio) return res.json([]);

  const patron = limpio.length === 1 ? `${limpio}%` : `%${limpio}%`;
  const sitio = req.query.sitio_id || null;

  // 1) Areas y tipos que coinciden con lo escrito
  let qAreas = supabase.from("asa_areas").select("id, nombre").eq("activo", true).ilike("nombre", patron);
  if (sitio) qAreas = qAreas.eq("sitio_id", sitio);

  const [areas, tipos] = await Promise.all([
    qAreas,
    supabase.from("asa_tipos_punto").select("id, nombre, codigo").eq("activo", true)
      .or(`nombre.ilike.${patron},codigo.ilike.${patron}`),
  ]);

  const idsArea = (areas.data || []).map((a) => a.id);
  const idsTipo = (tipos.data || []).map((t) => t.id);

  // 2) Puntos: por su propio texto, o por pertenecer a esas areas o tipos
  const condiciones = [
    `codigo_visible.ilike.${patron}`,
    `nombre.ilike.${patron}`,
    `numero_habitacion.ilike.${patron}`,
    `ubicacion_descripcion.ilike.${patron}`,
  ];
  if (idsArea.length) condiciones.push(`area_id.in.(${idsArea.join(",")})`);
  if (idsTipo.length) condiciones.push(`tipo_punto_id.in.(${idsTipo.join(",")})`);

  let q = supabase
    .from("asa_puntos_control")
    .select("id, qr_token, codigo_visible, nombre, numero_habitacion, ubicacion_descripcion, sitio_id, area_id, tipo_punto_id, asa_areas(nombre, nivel), asa_tipos_punto(nombre, icono, codigo), asa_sitios(nombre)")
    .eq("activo", true)
    .or(condiciones.join(","))
    .limit(120);

  if (sitio) q = q.eq("sitio_id", sitio);
  q = filtrarPorSitio(q, req);

  const { data, error } = await q;
  if (error) return res.status(500).json({ error: true, mensaje: error.message });

  // 3) Orden: primero lo que empieza con lo escrito, despues lo que lo contiene,
  //    y al final lo que coincidio por area o por tipo. Buscar "410" tiene que
  //    poner la habitacion 410 arriba, no la de un area que se llame parecido.
  const t = limpio.toLowerCase();
  const empieza = (v) => String(v || "").toLowerCase().startsWith(t);
  const contiene = (v) => String(v || "").toLowerCase().includes(t);

  const puntuar = (p) => {
    if (empieza(p.codigo_visible) || empieza(p.numero_habitacion)) return 0;
    if (empieza(p.nombre)) return 1;
    if (contiene(p.codigo_visible) || contiene(p.numero_habitacion) || contiene(p.nombre)) return 2;
    if (contiene(p.ubicacion_descripcion)) return 3;
    if (contiene(p.asa_tipos_punto?.nombre)) return 4;
    return 5;   // coincidio por area
  };

  const conMotivo = (data || []).map((p) => ({
    ...p,
    // Por que salio: la app lo muestra para que el tecnico entienda el
    // resultado en vez de dudar de el.
    coincidio_por: puntuar(p) <= 3 ? "punto" : puntuar(p) === 4 ? "tipo" : "area",
    _orden: puntuar(p),
  }));

  conMotivo.sort((a, b) =>
    a._orden - b._orden ||
    String(a.asa_areas?.nombre || "").localeCompare(String(b.asa_areas?.nombre || "")) ||
    String(a.numero_habitacion || a.codigo_visible).localeCompare(String(b.numero_habitacion || b.codigo_visible), "es", { numeric: true })
  );

  res.json(conMotivo.map(({ _orden, ...p }) => p));
});

// GET /puntos/qr/:token — lo que ve el técnico al escanear
//
// Devuelve todo de una vez para que la app no tenga que hacer 4 llamadas en el
// sótano de un hotel sin señal: ficha, checklist que aplica y últimas visitas.
router.get("/qr/:token", async (req, res) => {
  // El código puede ser el QR principal del punto o una etiqueta adicional
  // (asa_qr_etiquetas), y puede venir en minúsculas o dentro de una URL.
  let resuelto;
  try {
    resuelto = await puntoPorToken(req.params.token);
  } catch (e) {
    return res.status(500).json({ error: true, mensaje: mensajeAmable(e) });
  }
  if (!resuelto.punto_id) {
    // Se anota para que la oficina la asigne desde el panel sin ir a buscarla.
    const sitioId = req.query.sitio_id && puedeVerSitio(req, req.query.sitio_id) ? req.query.sitio_id : null;
    const lote = await enLoteImpreso(resuelto.token);
    if (resuelto.token) {
      const { data: previo } = await supabase.from("asa_qr_no_reconocidos").select("veces").eq("token", resuelto.token).maybeSingle();
      await supabase.from("asa_qr_no_reconocidos").upsert([{
        token: resuelto.token,
        sitio_id: sitioId,
        veces: (previo?.veces || 0) + 1,
        ultimo_escaneo: new Date().toISOString(),
        ultimo_usuario_nombre: req.usuario?.nombre || null,
        texto_original: String(req.params.token).slice(0, 300),
      }], { onConflict: "token" }).then(() => {}, () => {});
    }
    return res.status(404).json({
      error: true,
      sin_asignar: true,
      token: resuelto.token,
      en_lote: !!lote,
      lote: lote?.lote || null,
      mensaje: lote
        ? `La etiqueta ${resuelto.token} es de las impresas por ASA, pero todavía no está asignada a ningún punto.`
        : `Ese código QR (${resuelto.token || "vacío"}) no corresponde a ningún punto de control. Búscalo por nombre.`,
    });
  }

  const { data: punto, error } = await supabase
    .from("asa_puntos_control")
    .select(`
      *,
      asa_areas(id, nombre, codigo, nivel),
      asa_tipos_punto(id, codigo, nombre, icono, color, requiere_foto),
      asa_sitios(id, nombre, direccion, cliente_id),
      asa_planos(id, nombre, imagen_url)
    `)
    .eq("id", resuelto.punto_id)
    .maybeSingle();

  if (error) return res.status(500).json({ error: true, mensaje: error.message });
  if (!punto) {
    return res.status(404).json({
      error: true,
      mensaje: "Ese código QR no corresponde a ningún punto de control. Búscalo por nombre.",
    });
  }
  if (!punto.activo) {
    return res.status(410).json({ error: true, mensaje: `El punto ${punto.codigo_visible} está dado de baja.` });
  }
  if (!puedeVerSitio(req, punto.sitio_id)) {
    return res.status(403).json({ error: true, mensaje: "No tienes acceso a este hotel" });
  }

  const [preguntas, plagas, historial] = await Promise.all([
    preguntasDelPunto(punto),
    // Las plagas viajan con la ficha del punto y no en una llamada aparte: la
    // app guarda esta respuesta completa en el telefono, asi que en un sotano
    // sin senal el tecnico sigue teniendo las plagas correctas de ESE punto.
    plagasDelTipo(punto.tipo_punto_id),
    supabase
      .from("asa_inspecciones")
      .select("id, fecha, estado_punto, nivel_actividad, notas, fotos")
      .eq("punto_id", punto.id)
      .order("fecha", { ascending: false })
      .limit(5),
  ]);

  res.json({
    ...punto,
    url_qr: urlQR(punto.qr_token),
    preguntas,
    plagas,
    // Para que la app pueda decir POR QUE no hay checklist en vez de callarse:
    // no es lo mismo "este punto no lleva preguntas" que "falta configurarlo".
    sin_estrategia: !punto.estrategia_id && !preguntas.length,
    historial: historial.data || [],
  });
});

// Checklist que aplica a un punto.
//
// Antes esto tenia una fuga grande: si el punto no traia estrategia asignada
// —y casi ningun punto importado del sistema anterior la traia— se usaban TODAS
// las estrategias del hotel o del cliente. El resultado era un dispensador de
// aerosol mostrando las preguntas generales de las nueve estrategias a la vez,
// incluida nueve veces "Observaciones".
//
// El orden ahora es estrecho y explicito:
//   1. La estrategia del propio punto, si la tiene. Manda siempre.
//   2. Si no, las estrategias de SU TIPO de punto (asa_tipo_punto_estrategias,
//      que se edita en el panel, en Tipos de punto).
//   3. Si su tipo no tiene ninguna, no hay checklist. Ni inventado ni prestado
//      de otro tipo: la app avisa y el punto se arregla desde el panel.
async function preguntasDelPunto(punto) {
  let estrategiaIds = [];

  if (punto.estrategia_id) {
    estrategiaIds = [punto.estrategia_id];
  } else if (punto.tipo_punto_id) {
    const { data } = await supabase
      .from("asa_tipo_punto_estrategias")
      .select("estrategia_id, asa_estrategias!inner(id, activo)")
      .eq("tipo_punto_id", punto.tipo_punto_id)
      .eq("asa_estrategias.activo", true)
      .order("orden");
    estrategiaIds = (data || []).map((x) => x.estrategia_id);
  }
  if (!estrategiaIds.length) return [];

  const { data } = await supabase
    .from("asa_preguntas")
    .select("*")
    .in("estrategia_id", estrategiaIds)
    .eq("activa", true)
    .or(`tipo_punto_id.eq.${punto.tipo_punto_id},tipo_punto_id.is.null`)
    .order("orden");

  // Una pregunta sin tipo ("Observaciones") existe en cada estrategia. Con dos
  // estrategias en el mismo tipo saldria repetida, y al tecnico dos casillas
  // identicas seguidas le parecen un error de la app — con razon.
  const vistas = new Set();
  return (data || []).filter((p) => {
    const clave = `${p.tipo_punto_id || "-"}|${String(p.texto || "").trim().toLowerCase()}`;
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}

// Las plagas que se cuentan en un tipo de punto.
//
// Antes la app pedia el catalogo completo y pintaba las once plagas del sistema
// en cualquier punto: chinches de cama en una lampara de moscas, moscas en un
// cebadero. Ademas de ser ruido, ensucia el dato: una plaga que no se busca en
// ese punto no deberia poder contarse ahi.
//
// Si el tipo no tiene ninguna configurada se devuelve vacio a proposito, y la
// app no pinta el bloque. Un tipo nuevo no hereda la lista de nadie.
async function plagasDelTipo(tipoPuntoId) {
  if (!tipoPuntoId) return [];
  const { data } = await supabase
    .from("asa_tipo_punto_plagas")
    .select("orden, asa_plagas!inner(*)")
    .eq("tipo_punto_id", tipoPuntoId)
    .eq("asa_plagas.activo", true);

  return (data || [])
    .map((x) => ({ ...x.asa_plagas, orden: x.orden ?? x.asa_plagas.orden ?? 0 }))
    .sort((a, b) => (a.orden || 0) - (b.orden || 0) || String(a.nombre).localeCompare(String(b.nombre)));
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /puntos/exportar?sitio_id=&tipo=&area_id=
//
// Descarga en .xlsx TODOS los puntos de control activos: de una planta (con
// sitio_id) o de todas las plantas que el usuario puede ver (sin sitio_id).
// Sirve de respaldo y para trabajar la lista fuera del sistema.
//
// Las columnas llevan los mismos nombres que entiende POST /puntos/importar
// (Área, Código, Nombre, Habitación, Tipo, Estrategia, Frecuencia, Código QR),
// así que el mismo archivo se puede volver a subir sin reimprimir etiquetas:
// el Código QR es el token que ya está pegado en la pared.
// ─────────────────────────────────────────────────────────────────────────────
router.get("/exportar", async (req, res) => {
  const { sitio_id, tipo, area_id } = req.query;
  if (sitio_id && !exigirSitioPermitido(req, res, sitio_id)) return;

  let puntos, sitios;
  try {
    puntos = await traerTodo(() => {
      let q = supabase.from("asa_v_puntos_estado").select("*");
      q = sitio_id ? q.eq("sitio_id", sitio_id) : filtrarPorSitio(q, req);
      if (tipo) q = q.eq("tipo_codigo", tipo);
      if (area_id) q = q.eq("area_id", area_id);
      return q.order("sitio_id").order("area_nombre").order("codigo_visible").order("id");
    });
    let qs = supabase.from("asa_sitios").select("id, nombre");
    qs = sitio_id ? qs.eq("id", sitio_id) : filtrarPorSitio(qs, req, "id");
    const r = await qs;
    if (r.error) throw r.error;
    sitios = r.data || [];
  } catch (e) {
    return res.status(500).json({ error: true, mensaje: e.message });
  }

  const nombreSitio = new Map(sitios.map((s) => [s.id, s.nombre]));
  const fmtFecha = (f) => (f ? new Date(f).toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" }) : "");

  const wb = new ExcelJS.Workbook();
  wb.creator = "Ambiente y Salud RD (ASA SRL)";
  wb.created = new Date();
  const ws = wb.addWorksheet("Puntos de control");
  const columnas = [
    { header: "Planta", key: "planta", width: 28 },
    { header: "Área", key: "area", width: 32 },
    { header: "Código", key: "codigo", width: 14 },
    { header: "Nombre", key: "nombre", width: 28 },
    { header: "Habitación", key: "habitacion", width: 12 },
    { header: "Tipo", key: "tipo", width: 24 },
    { header: "Estrategia", key: "estrategia", width: 26 },
    { header: "Frecuencia", key: "frecuencia", width: 12 },
    { header: "Código QR", key: "qr", width: 22 },
    { header: "Enlace QR", key: "url", width: 44 },
    { header: "Última inspección", key: "ultima", width: 22 },
    { header: "Último resultado", key: "ult_estado", width: 18 },
    { header: "Último nivel", key: "ult_nivel", width: 14 },
    { header: "Al día", key: "al_dia", width: 9 },
  ];
  ws.columns = columnas;
  const VERDE = "FF16A34A";
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE } };
  ws.getRow(1).height = 22;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };

  for (const p of puntos) {
    const fila = ws.addRow({
      planta: nombreSitio.get(p.sitio_id) || "",
      area: p.area_nombre || "",
      codigo: p.codigo_visible || "",
      nombre: p.punto_nombre || "",
      habitacion: p.numero_habitacion || "",
      tipo: p.tipo_nombre || "",
      estrategia: p.estrategia_nombre || "",
      frecuencia: p.frecuencia || "",
      qr: p.qr_token || "",
      url: p.qr_token ? urlQR(p.qr_token) : "",
      ultima: fmtFecha(p.ultima_inspeccion),
      ult_estado: p.ultimo_estado || "",
      ult_nivel: p.ultimo_nivel || "",
      al_dia: p.vencido ? "No" : "Sí",
    });
    if (p.vencido) fila.getCell("al_dia").font = { color: { argb: "FFB91C1C" }, bold: true };
  }

  const base = sitio_id ? (nombreSitio.get(sitio_id) || "planta") : "todas-las-plantas";
  const archivo = `puntos-control-${base}`.normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() + ".xlsx";

  logAccion(req, { accion: "exportar", modulo: "puntos", descripcion: `Excel de ${puntos.length} puntos (${base})` });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${archivo}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  await wb.xlsx.write(res);
  res.end();
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /puntos/exportar-areas
//
// Excel con TODAS las áreas activas de todas las plantas que el usuario puede
// ver: hoja "Áreas" (una fila por área, con sus puntos por tipo) y hoja
// "Resumen por planta". Las plantas dadas de baja no salen.
// ─────────────────────────────────────────────────────────────────────────────
const AGRUPACION_TXT = { bloque: "Bloque", villa: "Villa", edificio: "Edificio", torre: "Torre", otro: "Área" };

router.get("/exportar-areas", requireRol("operaciones", "comercial"), async (req, res) => {
  let sitios, areas, puntos;
  try {
    const r = await filtrarPorSitio(
      supabase.from("asa_sitios").select("id, nombre, asa_clientes(razon_social, nombre_contacto)").eq("activo", true).order("nombre"),
      req, "id");
    if (r.error) throw r.error;
    sitios = r.data || [];
    const ids = sitios.map((s) => s.id);
    areas = ids.length ? await traerTodo(() => supabase.from("asa_areas").select("*")
      .in("sitio_id", ids).eq("activo", true).order("sitio_id").order("orden").order("nombre").order("id")) : [];
    puntos = ids.length ? await traerTodo(() => supabase.from("asa_v_puntos_estado").select("id, sitio_id, area_id, tipo_nombre")
      .in("sitio_id", ids).order("id")) : [];
  } catch (e) {
    return res.status(500).json({ error: true, mensaje: e.message });
  }

  const sitioDe = new Map(sitios.map((s) => [s.id, s]));
  const porArea = new Map();
  const tipos = new Set();
  for (const p of puntos) {
    const t = p.tipo_nombre || "Sin tipo";
    tipos.add(t);
    if (!porArea.has(p.area_id)) porArea.set(p.area_id, {});
    const m = porArea.get(p.area_id);
    m[t] = (m[t] || 0) + 1;
  }
  const listaTipos = [...tipos].sort((a, b) => a.localeCompare(b, "es"));

  // Orden: planta (alfabético) y dentro, el orden del área
  areas.sort((a, b) =>
    String(sitioDe.get(a.sitio_id)?.nombre || "").localeCompare(String(sitioDe.get(b.sitio_id)?.nombre || ""), "es") ||
    (a.orden ?? 0) - (b.orden ?? 0) || String(a.nombre || "").localeCompare(String(b.nombre || ""), "es", { numeric: true }));

  const VERDE = "FF16A34A", AZUL = "FF1E3A8A", GRIS = "FFF1F5F9";
  const cabecera = (ws, n) => {
    const f = ws.getRow(1);
    f.font = { bold: true, color: { argb: "FFFFFFFF" } };
    f.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE } };
    f.alignment = { vertical: "middle", wrapText: true };
    f.height = 30;
    ws.views = [{ state: "frozen", ySplit: 1, xSplit: 2 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: n } };
  };

  const wb = new ExcelJS.Workbook();
  wb.creator = "Ambiente y Salud RD (ASA SRL)";
  wb.created = new Date();

  const ws = wb.addWorksheet("Áreas");
  ws.columns = [
    { header: "Planta / Hotel", key: "planta", width: 30 },
    { header: "Área", key: "area", width: 34 },
    { header: "Agrupación", key: "agrup", width: 12 },
    { header: "Código", key: "codigo", width: 12 },
    { header: "Nivel", key: "nivel", width: 10 },
    { header: "Descripción", key: "desc", width: 30 },
    { header: "Puntos activos", key: "total", width: 10 },
    ...listaTipos.map((t, i) => ({ header: t, key: `t${i}`, width: Math.min(16, Math.max(9, t.length + 2)) })),
  ];
  cabecera(ws, ws.columns.length);

  let anterior = null, alterno = false;
  for (const a of areas) {
    const conteo = porArea.get(a.id) || {};
    const fila = { planta: sitioDe.get(a.sitio_id)?.nombre || "", area: a.nombre || "",
      agrup: AGRUPACION_TXT[a.agrupacion] || "Área", codigo: a.codigo || "", nivel: a.nivel || "",
      desc: a.descripcion || "", total: Object.values(conteo).reduce((s, n) => s + n, 0) };
    listaTipos.forEach((t, i) => { fila[`t${i}`] = conteo[t] || null; });
    if (a.sitio_id !== anterior) { alterno = !alterno; anterior = a.sitio_id; }
    const r = ws.addRow(fila);
    if (alterno) r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GRIS } };
    r.getCell("total").font = { bold: true };
  }

  // Resumen por planta
  const rs = wb.addWorksheet("Resumen por planta");
  rs.columns = [
    { header: "Planta / Hotel", key: "planta", width: 32 },
    { header: "Cliente", key: "cliente", width: 32 },
    { header: "Áreas", key: "areas", width: 9 },
    { header: "Puntos activos", key: "puntos", width: 10 },
    ...listaTipos.map((t, i) => ({ header: t, key: `t${i}`, width: Math.min(16, Math.max(9, t.length + 2)) })),
  ];
  cabecera(rs, rs.columns.length);
  rs.views = [{ state: "frozen", ySplit: 1, xSplit: 1 }];
  const tot = { areas: 0, puntos: 0 };
  for (const s of sitios) {
    const delSitio = areas.filter((a) => a.sitio_id === s.id);
    const ps = puntos.filter((p) => p.sitio_id === s.id);
    const fila = { planta: s.nombre, cliente: s.asa_clientes?.razon_social || s.asa_clientes?.nombre_contacto || "",
      areas: delSitio.length, puntos: ps.length };
    listaTipos.forEach((t, i) => {
      const n = ps.filter((p) => (p.tipo_nombre || "Sin tipo") === t).length;
      fila[`t${i}`] = n || null;
      tot[`t${i}`] = (tot[`t${i}`] || 0) + n;
    });
    tot.areas += fila.areas; tot.puntos += fila.puntos;
    rs.addRow(fila);
  }
  const ft = rs.addRow({ planta: "TOTAL", ...tot });
  ft.font = { bold: true, color: { argb: "FFFFFFFF" } };
  ft.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL } };

  logAccion(req, { accion: "exportar", modulo: "areas", descripcion: `Excel de ${areas.length} áreas de ${sitios.length} plantas` });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="areas-todas-las-plantas.xlsx"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  await wb.xlsx.write(res);
  res.end();
});

// GET /puntos/:id
router.get("/:id", async (req, res) => {
  const { data, error } = await supabase
    .from("asa_puntos_control")
    .select("*, asa_areas(nombre), asa_tipos_punto(*), asa_sitios(id, nombre, cliente_id)")
    .eq("id", req.params.id)
    .maybeSingle();
  if (error) return res.status(500).json({ error: true, mensaje: error.message });
  if (!data) return res.status(404).json({ error: true, mensaje: "Punto no encontrado" });
  if (!puedeVerSitio(req, data.sitio_id)) return res.status(403).json({ error: true, mensaje: "Sin acceso" });

  const { data: historial } = await supabase
    .from("asa_inspecciones")
    .select("*, asa_empleados(nombre_completo)")
    .eq("punto_id", data.id)
    .order("fecha", { ascending: false })
    .limit(50);

  res.json({ ...data, url_qr: urlQR(data.qr_token), historial: historial || [] });
});

// ─────────────────────────────────────────────────────────────────────────────
// QR ya impreso
//
// ASA tiene rollos de etiquetas impresas de antes. El QR de esas etiquetas
// codifica ÚNICAMENTE el código (ej. "C205050474718"), sin URL ni dominio, así
// que no está atado a ningún sistema: se puede reutilizar tal cual.
//
// Estas etiquetas se pegan primero y se asignan después, por eso el alta
// unitaria acepta un qr_token explícito. Una vez asignado no se puede cambiar
// (lo impide un trigger en la base de datos), así que vale la pena validarlo
// bien ANTES de insertar y dar un mensaje claro si ya está en uso.
// ─────────────────────────────────────────────────────────────────────────────
const FORMATO_QR = /^[A-Z0-9][A-Z0-9-]{5,63}$/;

function normalizarQR(valor) {
  return String(valor).trim().toUpperCase().replace(/\s+/g, "");
}

// Devuelve { ok:true, token } o { ok:false, status, mensaje }
async function validarQRImpreso(valor) {
  const token = normalizarQR(valor);

  if (!FORMATO_QR.test(token)) {
    return {
      ok: false,
      status: 400,
      mensaje:
        `"${valor}" no parece un código de etiqueta válido. Se esperan entre 6 y 64 ` +
        "caracteres, solo letras, números y guiones.",
    };
  }

  const { data: enUso, error } = await supabase
    .from("asa_puntos_control")
    .select("id, codigo_visible, activo, asa_sitios(nombre)")
    .eq("qr_token", token)
    .maybeSingle();

  if (error) return { ok: false, status: 500, mensaje: mensajeAmable(error) };

  if (!enUso) {
    const { data: extra } = await supabase
      .from("asa_qr_etiquetas")
      .select("asa_puntos_control(codigo_visible, asa_sitios(nombre))")
      .eq("token", token)
      .maybeSingle();
    if (extra) {
      const p = extra.asa_puntos_control || {};
      return {
        ok: false,
        status: 409,
        mensaje: `Esa etiqueta ya está asignada como etiqueta adicional del punto ${p.codigo_visible || ""}${p.asa_sitios?.nombre ? ` en ${p.asa_sitios.nombre}` : ""}.`,
      };
    }
  }

  if (enUso) {
    const donde = enUso.asa_sitios?.nombre ? ` en ${enUso.asa_sitios.nombre}` : "";
    return {
      ok: false,
      status: 409,
      mensaje:
        `Esa etiqueta ya está asignada al punto ${enUso.codigo_visible}${donde}` +
        (enUso.activo ? "." : " (desactivado). Un QR no se reutiliza aunque el punto se haya dado de baja."),
    };
  }

  return { ok: true, token };
}

// GET /puntos/qr/:token/disponible — la app escanea una etiqueta en blanco y
// pregunta si se puede usar, antes de abrir el formulario de alta.
router.get("/qr/:token/disponible", async (req, res) => {
  const r = await validarQRImpreso(req.params.token);
  if (r.ok) return res.json({ disponible: true, token: r.token });
  if (r.status === 500) return res.status(500).json({ error: true, mensaje: r.mensaje });
  res.json({ disponible: false, motivo: r.mensaje });
});

// ─────────────────────────────────────────────────────────────────────────────
// Alta: unitaria, masiva o desde Excel
// ─────────────────────────────────────────────────────────────────────────────

// POST /puntos — uno solo
router.post("/", requireRol("operaciones", "comercial"), async (req, res) => {
  const { sitio_id, tipo_punto_id, tipo_codigo, codigo_visible } = req.body;
  if (!sitio_id) return res.status(400).json({ error: true, mensaje: "sitio_id es requerido" });
  if (!exigirSitioPermitido(req, res, sitio_id)) return;

  const tipo = await resolverTipo({ tipo_punto_id, tipo_codigo });
  if (!tipo) return res.status(400).json({ error: true, mensaje: "Tipo de punto no válido" });

  const fila = {
    ...req.body,
    tipo_punto_id: tipo.id,
    codigo_visible: codigo_visible || (await siguienteCodigo(sitio_id, tipo, req.body.numero_habitacion)),
    frecuencia: req.body.frecuencia || tipo.frecuencia_default,
  };
  delete fila.tipo_codigo;

  // Si viene qr_token, es una etiqueta YA IMPRESA que se está reutilizando.
  // Se valida contra la base antes de insertar; si no viene, la base genera uno.
  delete fila.qr_token;
  if (req.body.qr_token) {
    const r = await validarQRImpreso(req.body.qr_token);
    if (!r.ok) return res.status(r.status).json({ error: true, mensaje: r.mensaje });
    fila.qr_token = r.token;
  }

  // ¿Ese código es de un punto DADO DE BAJA? Se reactiva con lo que se acaba de
  // escribir (conserva su historial y su QR) en vez de chocar con "ya existe":
  // dar de baja no borra, y el código seguía ocupado aunque no se viera.
  const { data: previo } = await supabase.from("asa_puntos_control")
    .select("id, activo, area_id, asa_areas(nombre, activo), asa_tipos_punto(nombre)").eq("sitio_id", sitio_id).eq("codigo_visible", fila.codigo_visible).maybeSingle();
  // Activo pero escondido: su área fue eliminada (dada de baja). Se trata igual
  // que un punto dado de baja: se pone donde se pidió y vuelve a verse.
  const escondido = previo?.activo && previo.area_id && previo.asa_areas && previo.asa_areas.activo === false;
  if (previo?.activo && !escondido) {
    const donde = [previo.asa_areas?.nombre ? `en el área "${previo.asa_areas.nombre}"` : "sin área asignada", previo.asa_tipos_punto?.nombre ? `como ${previo.asa_tipos_punto.nombre}` : ""].filter(Boolean).join(", ");
    return res.status(409).json({ error: true, existente: previo.id,
      mensaje: `${fila.codigo_visible} ya existe y está activo ${donde}. Búscalo con ese código en la lista de puntos del hotel.` });
  }
  if (previo && (!previo.activo || escondido)) {
    const cambios = { ...fila, activo: true };
    delete cambios.sitio_id;
    if (escondido && !cambios.area_id) cambios.area_id = null;   // su área ya no existe: queda "Sin área" y se ve
    if (!req.body.qr_token) delete cambios.qr_token;   // sin etiqueta nueva, sigue la suya
    const { data: rev, error: eRev } = await supabase.from("asa_puntos_control").update(cambios).eq("id", previo.id).select().single();
    if (eRev) return res.status(500).json({ error: true, mensaje: mensajeAmable(eRev) });
    logAccion(req, { accion: "reactivar", modulo: "puntos", registroId: rev.id, descripcion: `${rev.codigo_visible} (estaba dado de baja)` });
    return res.status(200).json({ ...rev, url_qr: urlQR(rev.qr_token), reactivado: true });
  }

  const { data, error } = await supabase.from("asa_puntos_control").insert([fila]).select().single();
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });

  logAccion(req, { accion: "crear", modulo: "puntos", registroId: data.id, descripcion: data.codigo_visible });
  res.status(201).json({ ...data, url_qr: urlQR(data.qr_token) });
});

// POST /puntos/masivo — genera N puntos numerados de un tipo en un área
// Body: { sitio_id, area_id, tipo_codigo, cantidad, desde?, prefijo?, frecuencia?, nombre_base? }
router.post("/masivo", requireRol("operaciones"), async (req, res) => {
  const { sitio_id, area_id, tipo_punto_id, tipo_codigo, cantidad, desde = 1, prefijo, frecuencia, nombre_base, formato, digitos } = req.body;

  if (!sitio_id || !cantidad) {
    return res.status(400).json({ error: true, mensaje: "sitio_id y cantidad son requeridos" });
  }
  if (!exigirSitioPermitido(req, res, sitio_id)) return;
  if (cantidad > 1000) {
    return res.status(400).json({ error: true, mensaje: "Máximo 1000 puntos por carga. Divídelo en varias." });
  }

  const tipo = await resolverTipo({ tipo_punto_id, tipo_codigo });
  if (!tipo) return res.status(400).json({ error: true, mensaje: "Tipo de punto no válido" });

  const esHab = tipo.codigo === "habitacion";
  // Formato del código. Las habitaciones van PEGADAS por defecto ("H1001"),
  // que es la nomenclatura que ya usa ASA en los hoteles; lo demás con guion
  // ("CR-001"). Se puede elegir en la pantalla.
  const pegado = formato ? formato === "pegado" : esHab;
  const cifras = Math.max(1, Math.min(Number(digitos) || 3, 6));

  // Prefijo: el que mandes, o el del área, o el del tipo ("H" en habitaciones)
  let pre = prefijo;
  if (!pre && esHab) pre = "H";
  if (!pre && area_id) {
    const { data: area } = await supabase.from("asa_areas").select("codigo").eq("id", area_id).maybeSingle();
    pre = area?.codigo || null;
  }
  pre = pre || tipo.prefijo_codigo || "PC";

  const filas = [];
  for (let i = 0; i < Number(cantidad); i++) {
    const n = Number(desde) + i;
    filas.push({
      sitio_id,
      area_id: area_id || null,
      tipo_punto_id: tipo.id,
      codigo_visible: armarCodigo(pre, n, pegado, cifras),
      nombre: nombre_base ? `${nombre_base} ${n}` : null,
      numero_habitacion: esHab ? numeroDeHabitacion(armarCodigo(pre, n, pegado, cifras), n) : null,
      frecuencia: frecuencia || tipo.frecuencia_default,
    });
  }

  // Códigos que ya existen en la planta: los dados de baja (o escondidos en un
  // área eliminada) se reactivan aquí; los que están activos se saltan y se
  // avisan. Antes cualquiera de los dos hacía fallar toda la carga con "ya existe".
  const { data: yaHay, error: eYa } = await supabase.from("asa_puntos_control")
    .select("id, codigo_visible, activo, area_id, asa_areas(activo)")
    .eq("sitio_id", sitio_id).in("codigo_visible", filas.map((f) => f.codigo_visible));
  if (eYa) return res.status(500).json({ error: true, mensaje: eYa.message });
  const porCodigo = new Map((yaHay || []).map((p) => [p.codigo_visible, p]));
  const nuevas = [], reactivados = [], omitidos = [];
  for (const f of filas) {
    const p = porCodigo.get(f.codigo_visible);
    if (!p) { nuevas.push(f); continue; }
    const escondido = p.activo && p.area_id && p.asa_areas?.activo === false;
    if (p.activo && !escondido) { omitidos.push(f.codigo_visible); continue; }
    const cambios = { activo: true, area_id: f.area_id, tipo_punto_id: f.tipo_punto_id, frecuencia: f.frecuencia, ...(f.nombre ? { nombre: f.nombre } : {}), ...(f.numero_habitacion ? { numero_habitacion: f.numero_habitacion } : {}) };
    const { data: rev, error: eRev } = await supabase.from("asa_puntos_control").update(cambios).eq("id", p.id).select().single();
    if (eRev) return res.status(500).json({ error: true, mensaje: mensajeAmable(eRev) });
    reactivados.push(rev);
  }
  let data = [];
  if (nuevas.length) {
    const r = await supabase.from("asa_puntos_control").insert(nuevas).select();
    if (r.error) return res.status(500).json({ error: true, mensaje: mensajeAmable(r.error) });
    data = r.data || [];
  }

  logAccion(req, {
    accion: "crear",
    modulo: "puntos",
    registroId: sitio_id,
    descripcion: `${data.length} puntos de tipo ${tipo.nombre} (${armarCodigo(pre, Number(desde), pegado, cifras)}...)` +
      (reactivados.length ? ` · ${reactivados.length} reactivados` : "") + (omitidos.length ? ` · ${omitidos.length} ya existían` : ""),
  });
  const todos = [...data, ...reactivados];
  res.status(201).json({ creados: data.length, reactivados: reactivados.length, ya_existian: omitidos,
    puntos: todos.map((p) => ({ ...p, url_qr: urlQR(p.qr_token) })) });
});

// POST /puntos/masivo-areas — varios tipos × varias áreas de una vez
// Body: { sitio_id, tipos: [tipo_punto_id], areas: [area_id], cantidad (por área y tipo), frecuencia? }
//
// Crea puntos SEPARADOS: uno (o `cantidad`) por cada combinación área × tipo.
// El código es <código del área>-<prefijo del tipo>-NNN, o <prefijo del tipo>-NNN
// si el área no tiene código, y sigue la numeración que ya exista con ese
// prefijo en la planta, así nunca choca con puntos creados antes.
router.post("/masivo-areas", requireRol("operaciones"), async (req, res) => {
  const { sitio_id, frecuencia } = req.body || {};
  const tiposIds = [...new Set((req.body?.tipos || []).filter(Boolean))];
  const areasIds = [...new Set((req.body?.areas || []).filter(Boolean))];
  const cantidad = Math.max(1, Math.min(Number(req.body?.cantidad) || 1, 200));
  if (!sitio_id) return res.status(400).json({ error: true, mensaje: "sitio_id es requerido" });
  if (!exigirSitioPermitido(req, res, sitio_id)) return;
  if (!tiposIds.length || !areasIds.length) return res.status(400).json({ error: true, mensaje: "Elige al menos un tipo y un área" });
  if (tiposIds.length * areasIds.length * cantidad > 2000) {
    return res.status(400).json({ error: true, mensaje: "Son más de 2000 puntos de una vez. Divídelo en varias cargas." });
  }

  const [{ data: tipos }, { data: areas }, existentes] = await Promise.all([
    supabase.from("asa_tipos_punto").select("id, codigo, nombre, prefijo_codigo, frecuencia_default").in("id", tiposIds),
    supabase.from("asa_areas").select("id, nombre, codigo, sitio_id").in("id", areasIds),
    traerTodo(() => supabase.from("asa_puntos_control").select("codigo_visible").eq("sitio_id", sitio_id).order("id")),
  ]);
  if (!tipos?.length) return res.status(400).json({ error: true, mensaje: "Tipo de punto no válido" });
  const areasDeLaPlanta = (areas || []).filter((a) => a.sitio_id === sitio_id);
  if (!areasDeLaPlanta.length) return res.status(400).json({ error: true, mensaje: "Esas áreas no son de esta planta" });

  // Último número usado por prefijo en la planta
  const ultimo = new Map();
  for (const p of existentes) {
    const m = /^(.*)-(\d+)$/.exec(p.codigo_visible || "") || /^([A-Za-z]+)(\d+)$/.exec(p.codigo_visible || "");
    if (m) ultimo.set(m[1], Math.max(ultimo.get(m[1]) || 0, Number(m[2])));
  }

  const filas = [];
  for (const area of areasDeLaPlanta) {
    for (const tipo of tipos) {
      const esHab = tipo.codigo === "habitacion";
      const preTipo = tipo.prefijo_codigo || "PC";
      // Habitaciones: H1001, H1002… seguidas en toda la planta, como las numera ASA
      const pre = esHab ? "H" : area.codigo ? `${area.codigo}-${preTipo}` : preTipo;
      for (let i = 0; i < cantidad; i++) {
        const n = (ultimo.get(pre) || 0) + 1;
        ultimo.set(pre, n);
        const codigo = armarCodigo(pre, n, esHab, 3);
        filas.push({
          sitio_id,
          area_id: area.id,
          tipo_punto_id: tipo.id,
          codigo_visible: codigo,
          numero_habitacion: esHab ? numeroDeHabitacion(codigo, n) : null,
          frecuencia: frecuencia || tipo.frecuencia_default,
        });
      }
    }
  }

  const creados = [];
  for (let i = 0; i < filas.length; i += 500) {
    const { data, error } = await supabase.from("asa_puntos_control").insert(filas.slice(i, i + 500)).select("id");
    if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error), creados: creados.length });
    creados.push(...(data || []));
  }

  logAccion(req, {
    accion: "crear",
    modulo: "puntos",
    registroId: sitio_id,
    descripcion: `${creados.length} puntos por áreas: ${tipos.map((t) => t.nombre).join(", ")} en ${areasDeLaPlanta.length} área(s)`,
  });
  res.status(201).json({ creados: creados.length, areas: areasDeLaPlanta.length, tipos: tipos.length });
});

// POST /puntos/importar — carga desde el Excel que ya tienes
//
// Body: { sitio_id, archivo_base64, hoja?, simular?, prefijo_area? }
//
// Está hecho para el export de "LISTA DE PUNTOS DE CONTROL" que ya usa ASA
// (columnas CÓDIGO, PERIODICIDAD, ESTRATEGIA, ÁREA, CONTRATO, ESTADO,
// CODIGO QR, INSPECCIONES), y también acepta hojas armadas a mano. El
// encabezado puede estar en cualquier orden y no distingue mayúsculas ni
// tildes. Columnas reconocidas:
//
//   codigo | punto | estacion    → código visible del punto
//   codigoqr | qr                → QR YA IMPRESO: se respeta tal cual
//   estrategia                   → estrategia (crea la que falte) y de ahí
//                                  se deduce el tipo de dispositivo
//   tipo | dispositivo           → tipo explícito, si la hoja lo trae
//   area | zona | ubicacion      → área (se crea sola si no existe)
//   contrato                     → código del contrato de origen
//   estado                       → Activo / Inactivo
//   habitacion | hab             → número de habitación
//   frecuencia | periodicidad    → diaria/semanal/quincenal/mensual/trimestral
//   nota | observacion           → notas
//
// LOS QR YA IMPRESOS SE CONSERVAN. Si la hoja trae la columna CODIGO QR, ese
// valor se usa como token del punto, así que las calcomanías pegadas en el
// hotel siguen funcionando sin reimprimir nada.
//
// Con simular:true no escribe nada: devuelve exactamente lo que haría, para
// revisarlo antes de confirmar.
router.post("/importar", requireRol("operaciones"), async (req, res) => {
  const { sitio_id, archivo_base64, hoja, simular = false, prefijo_area } = req.body;
  if (!sitio_id || !archivo_base64) {
    return res.status(400).json({ error: true, mensaje: "sitio_id y archivo_base64 son requeridos" });
  }
  if (!exigirSitioPermitido(req, res, sitio_id)) return;

  let filas;
  try {
    filas = await leerExcel(archivo_base64, hoja);
  } catch (e) {
    return res.status(400).json({ error: true, mensaje: `No se pudo leer el archivo: ${e.message}` });
  }
  if (!filas.length) {
    return res.status(400).json({ error: true, mensaje: "El archivo no tiene filas con datos." });
  }

  const [{ data: tipos }, { data: areasExistentes }, { data: estrategiasExistentes }, { data: sitio }] =
    await Promise.all([
      supabase.from("asa_tipos_punto").select("*").eq("activo", true),
      supabase.from("asa_areas").select("*").eq("sitio_id", sitio_id),
      supabase.from("asa_estrategias").select("*").eq("activo", true),
      supabase.from("asa_sitios").select("id, nombre, cliente_id").eq("id", sitio_id).maybeSingle(),
    ]);

  // Prefijo a recortar del nombre del área: el export trae el hotel repetido
  // en cada área ("Iberostar Coral Bavaro Cocina El Faro"), y guardarlo así
  // deja una lista ilegible en la app del técnico.
  const prefijos = (prefijo_area ? [prefijo_area] : [sitio?.nombre]).filter(Boolean).map(normalizar);

  const areasPorNombre = new Map((areasExistentes || []).map((a) => [normalizar(a.nombre), a]));
  const estrategiasPorNombre = new Map((estrategiasExistentes || []).map((e) => [normalizar(e.nombre), e]));
  const areasNuevas = [];
  let hayAgrupacion = false, hayPiso = false;
  const agrupacionAreas = new Map(); // área existente → bloque / villa que trae el Excel

  // A qué área de la planta va cada área del Excel. El hotel casi siempre ya
  // tiene sus áreas creadas con otro nombre ("Cocina central en general" en el
  // sistema, "Cocina Central" en el Excel); exigir el nombre idéntico creaba
  // un área duplicada por cada una. Orden de prioridad: lo que el usuario eligió
  // en la vista previa (mapa_areas), el nombre igual, y el nombre parecido.
  const nombresExcel = new Map();
  for (const f of filas) {
    let n = valor(f, ["area", "zona", "ubicacion", "sector", "departamento"]);
    if (!n) continue;
    if (String(n).length > 80) n = String(n).split("(")[0].trim() || "Área múltiple";
    n = recortarPrefijo(n, prefijos);
    if (!nombresExcel.has(normalizar(n))) nombresExcel.set(normalizar(n), String(n).trim());
  }
  const elegidas = new Map(Object.entries(req.body.mapa_areas || {}).map(([k, v]) => [normalizar(k), v]));
  const areasActivas = (areasExistentes || []).filter((a) => a.activo !== false);
  const destinoArea = new Map();   // normalizar(nombre del Excel) → { area, como }
  const pendientes = [];
  for (const [clave, nombre] of nombresExcel) {
    const elegida = elegidas.get(clave);
    const porId = elegida && elegida !== "nueva" ? (areasExistentes || []).find((a) => a.id === elegida) : null;
    if (porId) destinoArea.set(clave, { area: porId, como: "elegida" });
    else if (areasPorNombre.has(clave)) destinoArea.set(clave, { area: areasPorNombre.get(clave), como: "igual" });
    else if (elegida === "nueva") destinoArea.set(clave, { area: null, como: "nueva" });
    else pendientes.push([clave, nombre]);
  }
  // Parecidas: uno a uno, primero las parejas más parecidas, para que "Bar
  // Lobby" no se lleve el área "Lobby" que le corresponde a "Lobby y sus
  // alrededores".
  const ocupadas = new Set([...destinoArea.values()].map((d) => d.area?.id).filter(Boolean));
  const parejas = [];
  for (const [clave, nombre] of pendientes) {
    for (const a of areasActivas) {
      const s = parecidoArea(nombre, a.nombre);
      if (s >= 0.5) parejas.push({ clave, area: a, s });
    }
  }
  parejas.sort((x, y) => y.s - x.s);
  for (const p of parejas) {
    if (destinoArea.has(p.clave) || ocupadas.has(p.area.id)) continue;
    destinoArea.set(p.clave, { area: p.area, como: "parecida" });
    ocupadas.add(p.area.id);
  }
  const estrategiasNuevas = [];
  const puntos = [];
  const errores = [];
  // Lo que se notó al leer una sábana (habitaciones repetidas, nombres de
  // villa escritos de dos formas…): se muestra en la vista previa.
  for (const a of filas.avisos || []) errores.push({ linea: "-", mensaje: a });
  const qrVistos = new Set();

  for (const [i, f] of filas.entries()) {
    const linea = i + 2; // +1 por el encabezado, +1 porque Excel empieza en 1
    const codigo = valor(f, ["codigo", "punto", "estacion", "id", "no", "num"]);
    const qr = valor(f, ["codigoqr", "qr", "codigoqrunico", "token"]);
    const estrategiaTexto = valor(f, ["estrategia", "servicio", "programa"]);
    const tipoTexto = valor(f, ["tipo", "tipopunto", "dispositivo", "equipo"]);
    const nombre = valor(f, ["nombre", "descripcion", "detalle"]);
    const hab = valor(f, ["habitacion", "hab", "cuarto", "room"]);
    const estado = valor(f, ["estado", "activo", "status"]);
    const contrato = valor(f, ["contrato", "codigocontrato"]);
    let nombreArea = valor(f, ["area", "zona", "ubicacion", "sector", "departamento"]);

    if (!codigo && !nombre && !hab && !qr) continue; // fila vacía o separadora

    // "Área Múltiple (A, B, C, ...)" del export viejo: nos quedamos con la
    // etiqueta, no con la lista completa de 30 áreas dentro del paréntesis.
    if (nombreArea && String(nombreArea).length > 80) {
      nombreArea = String(nombreArea).split("(")[0].trim() || "Área múltiple";
    }
    nombreArea = recortarPrefijo(nombreArea, prefijos);

    // El tipo de dispositivo sale del texto explícito, o se deduce de la
    // estrategia y del código ("H145" con estrategia de prevención = habitación).
    const tipo = emparejarTipo(tipoTexto || estrategiaTexto, tipos, hab, codigo, nombreArea);
    if (!tipo) {
      errores.push({ linea, mensaje: `No se pudo determinar el tipo de "${codigo}"` });
      continue;
    }

    // Estrategia: se crea la que no exista, ligada a este cliente
    let estrategia = null;
    if (estrategiaTexto) {
      const clave = normalizar(estrategiaTexto);
      estrategia = estrategiasPorNombre.get(clave);
      if (!estrategia) {
        estrategia = {
          _nueva: true,
          nombre: String(estrategiaTexto).trim(),
          descripcion: "Importada del sistema anterior. Agrégale sus preguntas.",
          cliente_id: sitio?.cliente_id ?? null,
        };
        estrategiasPorNombre.set(clave, estrategia);
        estrategiasNuevas.push(estrategia);
      }
    }

    // Bloque / villa del área y piso de la habitación (40_bloques_villas.sql)
    const agrupTexto = valor(f, ["agrupacion", "bloqueovilla", "bloquevilla", "tipoarea", "tipodearea", "tipodeagrupacion"]);
    // Sin columna de tipo: "Villa Mayor" o "Bloque C" ya lo dicen en el nombre
    const porNombre = normalizarAgrupacion(nombreArea);
    const agrupacion = normalizarAgrupacion(agrupTexto) || (porNombre !== "otro" ? porNombre : null);
    const pisoTexto = valor(f, ["piso"]);
    if (agrupTexto) hayAgrupacion = true;
    if (pisoTexto != null) hayPiso = true;

    const claveExcel = nombreArea ? normalizar(nombreArea) : null;
    const destino = claveExcel ? destinoArea.get(claveExcel) : null;
    if (destino?.area) {
      nombreArea = destino.area.nombre;            // el punto va al área que ya existe
      if (agrupacion && destino.area.agrupacion !== agrupacion) agrupacionAreas.set(destino.area.id, agrupacion);
    } else if (nombreArea) {
      const clave = normalizar(nombreArea);
      if (!destino) destinoArea.set(clave, { area: null, como: "nueva" });
      if (!areasPorNombre.has(clave)) {
        const nueva = {
          _nueva: true,
          sitio_id,
          nombre: String(nombreArea).trim(),
          codigo: siglas(nombreArea),
          nivel: valor(f, ["nivel", "planta"]) || null,
          orden: areasPorNombre.size,
          ...(agrupacion ? { agrupacion } : {}),
        };
        areasPorNombre.set(clave, nueva);
        areasNuevas.push(nueva);
      }
    }

    // El QR impreso manda; si la hoja no lo trae, la base de datos genera uno.
    let token = qr ? String(qr).trim() : null;
    if (token && qrVistos.has(token)) {
      errores.push({ linea, mensaje: `Código QR repetido en el archivo: ${token}` });
      token = null;
    }
    if (token) qrVistos.add(token);

    const esHabitacion = tipo.codigo === "habitacion";
    const numeroHab = hab
      ? String(hab).trim()
      : esHabitacion && codigo
        ? String(codigo).replace(/\D/g, "") || null
        : null;

    puntos.push({
      _area_nombre: nombreArea || null,
      _area_excel: claveExcel,
      _estrategia_nombre: estrategiaTexto ? String(estrategiaTexto).trim() : null,
      _tipo_nombre: tipo.nombre,
      // La fila trae su propio código (PAL-101): si no existe es una
      // habitación NUEVA aunque el número (101) ya esté en otra villa o
      // edificio. Sin esto, se movía la habitación que ya existía.
      _codigo_explicito: !!codigo,
      sitio_id,
      tipo_punto_id: tipo.id,
      ...(token ? { qr_token: token } : {}),
      codigo_visible: String(codigo || hab || token || `${tipo.prefijo_codigo}-${linea}`).trim(),
      nombre: nombre ? String(nombre).trim() : null,
      numero_habitacion: numeroHab,
      ubicacion_descripcion: valor(f, ["ubicacionexacta", "referencia", "lugar"]) || null,
      frecuencia: normalizarFrecuencia(valor(f, ["frecuencia", "periodicidad"])) || tipo.frecuencia_default,
      codigo_contrato_origen: contrato ? String(contrato).trim() : null,
      notas: valor(f, ["nota", "notas", "observacion", "observaciones", "comentario"]) || null,
      activo: estado ? !/inactiv|baja|elimin/i.test(String(estado)) : true,
      ...(pisoTexto != null ? { piso: String(pisoTexto).replace(/\D/g, "") || String(pisoTexto).trim() }
        : esHabitacion && (hayPiso || agrupacion) && pisoDeNumero(numeroHab) ? { piso: pisoDeNumero(numeroHab) } : {}),
    });
  }

  // ── Habitaciones/puntos que YA existen en la planta ──────────────────────
  // Se reconocen por el código ("H1101") o, en habitaciones, por el número.
  // No se duplican: se les asigna el área (bloque / villa), el piso y el número.
  const existentes = await traerTodo(() =>
    supabase.from("asa_puntos_control").select("id, codigo_visible, numero_habitacion, tipo_punto_id").eq("sitio_id", sitio_id).order("id")
  ).catch(() => []);
  const tipoHab = (tipos || []).find((t) => t.codigo === "habitacion")?.id;
  const porCodigo = new Map(existentes.map((e) => [normalizar(e.codigo_visible), e]));
  const porHab = new Map(existentes.filter((e) => e.tipo_punto_id === tipoHab && e.numero_habitacion)
    .map((e) => [String(e.numero_habitacion).replace(/^0+/, ""), e]));
  const aActualizar = [];
  for (let i = puntos.length - 1; i >= 0; i--) {
    const p = puntos[i];
    const ya = porCodigo.get(normalizar(p.codigo_visible)) ||
      (p.tipo_punto_id === tipoHab && p.numero_habitacion && !p._codigo_explicito ? porHab.get(String(p.numero_habitacion).replace(/^0+/, "")) : null);
    if (ya) {
      aActualizar.unshift({ ...p, _id: ya.id, _codigo_actual: ya.codigo_visible });
      puntos.splice(i, 1);
    }
  }

  // Códigos visibles repetidos: se desambiguan en vez de romper la carga,
  // porque el sistema anterior sí permitía repetirlos entre áreas.
  const usados = new Map();
  for (const p of puntos) {
    const base = p.codigo_visible;
    if (!usados.has(base)) {
      usados.set(base, 1);
    } else {
      const n = usados.get(base) + 1;
      usados.set(base, n);
      p.codigo_visible = `${base}-${n}`;
      errores.push({ linea: "-", mensaje: `Código repetido "${base}" → se guardó como "${p.codigo_visible}"` });
    }
  }

  const resumen = {
    filas_leidas: filas.length,
    formato: filas.formato || "tabla",
    hojas_leidas: filas.hojas || null,
    puntos_a_crear: puntos.length,
    puntos_a_actualizar: aActualizar.length,
    qr_conservados: qrVistos.size,
    areas_nuevas: areasNuevas.map((a) => a.nombre),
    // Para la vista previa: cada área del Excel, a qué área irá y por qué
    areas_mapeo: [...nombresExcel].map(([clave, nombre]) => {
      const d = destinoArea.get(clave);
      return {
        excel: nombre,
        area_id: d?.area?.id || null,
        area_nombre: d?.area?.nombre || null,
        como: d?.como || "nueva",
        puntos: [...puntos, ...aActualizar].filter((p) => p._area_excel === clave).length,
      };
    }),
    areas_existentes: areasActivas
      .map((a) => ({ id: a.id, nombre: a.nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    estrategias_nuevas: estrategiasNuevas.map((e) => e.nombre),
    por_tipo: puntos.reduce((acc, p) => ({ ...acc, [p._tipo_nombre]: (acc[p._tipo_nombre] || 0) + 1 }), {}),
    advertencias: errores,
  };

  if (simular) {
    return res.json({
      simulado: true,
      ...resumen,
      muestra: puntos.slice(0, 15).map(({ _area_nombre, _area_excel, _estrategia_nombre, _tipo_nombre, ...p }) => ({
        ...p,
        area: _area_nombre,
        estrategia: _estrategia_nombre,
        tipo: _tipo_nombre,
      })),
    });
  }
  if (!puntos.length && !aActualizar.length) {
    return res.status(400).json({ error: true, mensaje: "No se pudo interpretar ninguna fila", ...resumen });
  }

  // 1) Estrategias nuevas
  if (estrategiasNuevas.length) {
    const { data: creadas, error } = await supabase
      .from("asa_estrategias")
      .insert(estrategiasNuevas.map(({ _nueva, ...e }) => e))
      .select();
    if (error) return res.status(500).json({ error: true, mensaje: error.message });
    for (const e of creadas || []) estrategiasPorNombre.set(normalizar(e.nombre), e);
  }

  // 2) Áreas nuevas
  if (areasNuevas.length) {
    const { data: creadas, error } = await supabase
      .from("asa_areas")
      .upsert(areasNuevas.map(({ _nueva, ...a }) => a), { onConflict: "sitio_id,nombre" })
      .select();
    if (error) return res.status(500).json({ error: true, mensaje: error.message });
    for (const a of creadas || []) areasPorNombre.set(normalizar(a.nombre), a);
  }
  // Áreas que ya existían: se marcan como bloque / villa si el Excel lo dice
  for (const [areaId, agrupacion] of agrupacionAreas) {
    const { error } = await supabase.from("asa_areas").update({ agrupacion }).eq("id", areaId);
    if (error) return res.status(500).json({ error: true, mensaje: /agrupacion/.test(error.message) ? "Falta correr supabase/40_bloques_villas.sql en Supabase." : error.message });
  }

  // 3) Puntos, resolviendo área y estrategia por nombre
  const aInsertar = puntos.map(({ _area_nombre, _area_excel, _estrategia_nombre, _tipo_nombre, _codigo_explicito, ...p }) => ({
    ...p,
    area_id: _area_nombre ? areasPorNombre.get(normalizar(_area_nombre))?.id || null : null,
    estrategia_id: _estrategia_nombre ? estrategiasPorNombre.get(normalizar(_estrategia_nombre))?.id || null : null,
  }));

  // 3b) Los que ya existían: área, piso y número (agrupados para pocas llamadas)
  const grupos = new Map();
  for (const p of aActualizar) {
    const cambios = {
      area_id: p._area_nombre ? areasPorNombre.get(normalizar(p._area_nombre))?.id || null : null,
      ...(p.piso !== undefined ? { piso: p.piso } : {}),
      ...(p.numero_habitacion ? { numero_habitacion: p.numero_habitacion } : {}),
    };
    if (!cambios.area_id) delete cambios.area_id;
    const k = JSON.stringify(cambios);
    if (!grupos.has(k)) grupos.set(k, { cambios, ids: [] });
    grupos.get(k).ids.push(p._id);
  }
  let actualizados = 0;
  for (const { cambios, ids } of grupos.values()) {
    if (!Object.keys(cambios).length) continue;
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await supabase.from("asa_puntos_control").update(cambios).in("id", ids.slice(i, i + 200));
      if (error) return res.status(500).json({ error: true, mensaje: /piso/.test(error.message) ? "Falta correr supabase/40_bloques_villas.sql en Supabase." : mensajeAmable(error), ...resumen });
      actualizados += ids.slice(i, i + 200).length;
    }
  }

  const creados = [];
  for (let i = 0; i < aInsertar.length; i += 200) {
    const lote = aInsertar.slice(i, i + 200);
    const { data, error } = await supabase.from("asa_puntos_control").insert(lote).select();
    if (error) {
      return res.status(500).json({
        error: true,
        mensaje: /piso|agrupacion/.test(error.message) ? "Falta correr supabase/40_bloques_villas.sql en Supabase." : mensajeAmable(error),
        creados_antes_del_error: creados.length,
        ...resumen,
      });
    }
    creados.push(...data);
  }

  logAccion(req, {
    accion: "crear",
    modulo: "puntos",
    registroId: sitio_id,
    descripcion: `Importación de ${creados.length} puntos desde Excel (${qrVistos.size} QR conservados, ${actualizados} actualizados)`,
  });

  res.status(201).json({
    ...resumen,
    creados: creados.length,
    actualizados,
    puntos: creados.slice(0, 50).map((p) => ({ id: p.id, codigo_visible: p.codigo_visible, url_qr: urlQR(p.qr_token) })),
  });
});

// GET /puntos/etiquetas?sitio_id=&area_id= — datos para imprimir las calcomanías
router.get("/etiquetas/imprimir", async (req, res) => {
  const { sitio_id, area_id } = req.query;
  if (!sitio_id) return res.status(400).json({ error: true, mensaje: "sitio_id es requerido" });
  if (!exigirSitioPermitido(req, res, sitio_id)) return;
  // ?tipos=habitacion,cebadero — solo esos tipos de punto (sin el parámetro, todos).
  const tipos = String(req.query.tipos || "").split(",").map((t) => t.trim()).filter(Boolean);

  let q = supabase
    .from("asa_puntos_control")
    .select(`id, qr_token, codigo_visible, nombre, numero_habitacion, asa_areas(nombre), asa_tipos_punto${tipos.length ? "!inner" : ""}(codigo, nombre, icono)`)
    .eq("sitio_id", sitio_id)
    .eq("activo", true)
    .order("codigo_visible");
  if (area_id) q = q.eq("area_id", area_id);
  if (tipos.length) q = q.in("asa_tipos_punto.codigo", tipos);

  const { data, error } = await q;
  if (error) return res.status(500).json({ error: true, mensaje: error.message });

  const { data: sitio } = await supabase.from("asa_sitios").select("nombre").eq("id", sitio_id).maybeSingle();

  res.json({
    hotel: sitio?.nombre || "",
    total: (data || []).length,
    etiquetas: (data || []).map((p) => ({
      codigo: p.codigo_visible,
      nombre: p.nombre || p.asa_tipos_punto?.nombre || "",
      area: p.asa_areas?.nombre || "",
      habitacion: p.numero_habitacion,
      url_qr: urlQR(p.qr_token),
    })),
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Edición y baja
// ─────────────────────────────────────────────────────────────────────────────
router.put("/:id", requireRol("operaciones", "comercial"), async (req, res) => {
  const { id: _a, qr_token: _b, sitio_id: _c, created_at: _d, ...cambios } = req.body;
  const { data, error } = await supabase
    .from("asa_puntos_control")
    .update(cambios)
    .eq("id", req.params.id)
    .select()
    .single();
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
  logAccion(req, { accion: "actualizar", modulo: "puntos", registroId: req.params.id });
  res.json({ ...data, url_qr: urlQR(data.qr_token) });
});

// PATCH /puntos/frecuencia — cambiar la frecuencia de muchos puntos de golpe
//
// La frecuencia la decides tú por hotel: el Excel del sistema anterior trae
// PERIODICIDAD en 0 para todo, así que cada hotel se configura aquí.
//
// Body: { sitio_id, frecuencia, area_id?, tipo_codigo?, punto_ids? }
//   Sin filtros    → todos los puntos del hotel
//   area_id        → solo esa área
//   tipo_codigo    → solo ese tipo (ej. "habitacion")
//   punto_ids      → exactamente esos puntos
router.patch("/frecuencia", requireRol("operaciones", "comercial"), async (req, res) => {
  const { sitio_id, frecuencia, area_id, tipo_codigo, punto_ids } = req.body;

  if (!FRECUENCIAS_VALIDAS.includes(frecuencia)) {
    return res.status(400).json({ error: true, mensaje: `frecuencia debe ser una de: ${FRECUENCIAS_VALIDAS.join(", ")}` });
  }
  if (!sitio_id && !punto_ids?.length) {
    return res.status(400).json({ error: true, mensaje: "Indica sitio_id o una lista de punto_ids" });
  }
  if (sitio_id && !exigirSitioPermitido(req, res, sitio_id)) return;

  let q = supabase.from("asa_puntos_control").update({ frecuencia });
  if (punto_ids?.length) {
    q = q.in("id", punto_ids);
  } else {
    q = q.eq("sitio_id", sitio_id).eq("activo", true);
    if (area_id) q = q.eq("area_id", area_id);
    if (tipo_codigo) {
      const tipo = await resolverTipo({ tipo_codigo });
      if (!tipo) return res.status(400).json({ error: true, mensaje: `Tipo "${tipo_codigo}" no existe` });
      q = q.eq("tipo_punto_id", tipo.id);
    }
  }

  const { data, error } = await q.select("id");
  if (error) return res.status(500).json({ error: true, mensaje: error.message });

  logAccion(req, {
    accion: "actualizar",
    modulo: "puntos",
    registroId: sitio_id ?? null,
    descripcion: `Frecuencia ${frecuencia} aplicada a ${data.length} punto(s)`,
  });
  res.json({ actualizados: data.length, frecuencia });
});


// ─────────────────────────────────────────────────────────────────────────────
// PATCH /puntos/area — mover puntos de un área a otra, en masa
//
// Renombrar un área ya se propaga sola a todos sus puntos (cuelgan de ella por
// id, no por texto). Esto es para el otro caso: cuando los puntos quedaron en
// el área equivocada y hay que moverlos sin tocarlos uno por uno.
//
// Body: { sitio_id, area_destino_id, area_origen_id?, tipo_codigo?, punto_ids? }
//   · con punto_ids  → mueve exactamente esos
//   · sin punto_ids  → mueve todos los del sitio que cumplan los filtros
//   · area_origen_id = "null" (texto) → los que no tienen área asignada
//
// Con simular:true devuelve cuántos movería sin tocar nada.
// ─────────────────────────────────────────────────────────────────────────────
router.patch("/area", requireRol("operaciones", "comercial"), async (req, res) => {
  const { sitio_id, area_destino_id, area_origen_id, tipo_codigo, punto_ids, simular = false } = req.body;

  if (!sitio_id && !punto_ids?.length) {
    return res.status(400).json({ error: true, mensaje: "Indica sitio_id o una lista de punto_ids" });
  }
  if (area_destino_id === undefined) {
    return res.status(400).json({ error: true, mensaje: "area_destino_id es requerido (usa null para dejarlos sin área)" });
  }
  if (sitio_id && !exigirSitioPermitido(req, res, sitio_id)) return;

  // El área destino tiene que ser de la misma planta: un punto del Coral
  // Bávaro no puede quedar apuntando a un área de Comunes.
  if (area_destino_id) {
    const { data: destino } = await supabase
      .from("asa_areas")
      .select("id, sitio_id, nombre")
      .eq("id", area_destino_id)
      .maybeSingle();
    if (!destino) return res.status(400).json({ error: true, mensaje: "El área destino no existe" });
    if (sitio_id && destino.sitio_id !== sitio_id) {
      return res.status(400).json({ error: true, mensaje: "El área destino pertenece a otra planta" });
    }
  }

  let tipoResuelto = null;
  if (tipo_codigo) {
    tipoResuelto = await resolverTipo({ tipo_codigo });
    if (!tipoResuelto) return res.status(400).json({ error: true, mensaje: `Tipo "${tipo_codigo}" no existe` });
  }

  const filtrar = (q) => {
    if (punto_ids?.length) return q.in("id", punto_ids);
    q = q.eq("sitio_id", sitio_id).eq("activo", true);
    if (area_origen_id === "null" || area_origen_id === null) q = q.is("area_id", null);
    else if (area_origen_id) q = q.eq("area_id", area_origen_id);
    if (tipoResuelto) q = q.eq("tipo_punto_id", tipoResuelto.id);
    return q;
  };

  if (simular) {
    const { count, error } = await filtrar(
      supabase.from("asa_puntos_control").select("id", { count: "exact", head: true })
    );
    if (error) return res.status(500).json({ error: true, mensaje: error.message });
    return res.json({ moverian: count || 0, simulado: true });
  }

  const { data, error } = await filtrar(
    supabase.from("asa_puntos_control").update({ area_id: area_destino_id || null })
  ).select("id");
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });

  logAccion(req, {
    accion: "actualizar",
    modulo: "puntos",
    registroId: sitio_id ?? null,
    descripcion: `${data.length} punto(s) movidos de área`,
  });
  res.json({ movidos: data.length });
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /puntos/estrategia — asignar estrategia en masa
//
// Es lo que decide QUÉ PREGUNTAS ve el técnico al escanear. Un punto sin
// estrategia, o con una que no tiene preguntas para su tipo, le muestra al
// técnico solo estado y nivel de actividad.
//
// Body: { sitio_id?, estrategia_id, area_id?, tipo_codigo?, punto_ids?, simular? }
//   estrategia_id = null deja los puntos sin estrategia.
// ─────────────────────────────────────────────────────────────────────────────
router.patch("/estrategia", requireRol("operaciones", "comercial"), async (req, res) => {
  const { sitio_id, estrategia_id, area_id, tipo_codigo, punto_ids, simular = false } = req.body;

  if (!sitio_id && !punto_ids?.length) {
    return res.status(400).json({ error: true, mensaje: "Indica sitio_id o una lista de punto_ids" });
  }
  if (estrategia_id === undefined) {
    return res.status(400).json({ error: true, mensaje: "estrategia_id es requerido (usa null para quitarla)" });
  }
  if (sitio_id && !exigirSitioPermitido(req, res, sitio_id)) return;

  if (estrategia_id) {
    const { data: est } = await supabase
      .from("asa_estrategias")
      .select("id, nombre")
      .eq("id", estrategia_id)
      .maybeSingle();
    if (!est) return res.status(400).json({ error: true, mensaje: "Esa estrategia no existe" });
  }

  let tipoResuelto = null;
  if (tipo_codigo) {
    tipoResuelto = await resolverTipo({ tipo_codigo });
    if (!tipoResuelto) return res.status(400).json({ error: true, mensaje: `Tipo "${tipo_codigo}" no existe` });
  }

  const filtrar = (q) => {
    if (punto_ids?.length) return q.in("id", punto_ids);
    q = q.eq("sitio_id", sitio_id).eq("activo", true);
    if (area_id) q = q.eq("area_id", area_id);
    if (tipoResuelto) q = q.eq("tipo_punto_id", tipoResuelto.id);
    return q;
  };

  if (simular) {
    const { count, error } = await filtrar(
      supabase.from("asa_puntos_control").select("id", { count: "exact", head: true })
    );
    if (error) return res.status(500).json({ error: true, mensaje: error.message });

    // Se informa cuántas preguntas quedarían activas para ese tipo: es el dato
    // que responde "¿esto le va a mostrar algo al técnico?"
    let preguntas = null;
    if (estrategia_id && tipoResuelto) {
      const { count: c } = await supabase
        .from("asa_preguntas")
        .select("id", { count: "exact", head: true })
        .eq("estrategia_id", estrategia_id)
        .eq("activa", true)
        .or(`tipo_punto_id.eq.${tipoResuelto.id},tipo_punto_id.is.null`);
      preguntas = c || 0;
    }
    return res.json({ cambiarian: count || 0, preguntas_para_ese_tipo: preguntas, simulado: true });
  }

  const { data, error } = await filtrar(
    supabase.from("asa_puntos_control").update({ estrategia_id: estrategia_id || null })
  ).select("id");
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });

  logAccion(req, {
    accion: "actualizar",
    modulo: "puntos",
    registroId: sitio_id ?? null,
    descripcion: `Estrategia aplicada a ${data.length} punto(s)`,
  });
  res.json({ actualizados: data.length });
});

// PATCH /puntos/:id/plano — colocar el pin del punto sobre el plano
router.patch("/:id/plano", requireRol("operaciones"), async (req, res) => {
  const { plano_id, plano_x, plano_y } = req.body;
  const { data, error } = await supabase
    .from("asa_puntos_control")
    .update({ plano_id, plano_x, plano_y })
    .eq("id", req.params.id)
    .select()
    .single();
  if (error) return res.status(500).json({ error: true, mensaje: error.message });
  res.json(data);
});

// DELETE /puntos/:id — baja lógica: el historial de inspecciones se conserva
// ─────────────────────────────────────────────────────────────────────────────
// POST /puntos/eliminar — baja masiva
//
// Va como POST y no como DELETE porque necesita cuerpo (filtros), y varios
// intermediarios descartan el cuerpo de un DELETE.
//
// Body: { sitio_id?, area_id?, tipo_codigo?, punto_ids?, simular? }
//
// Es BAJA LÓGICA, igual que la individual: el punto queda con activo=false.
// Borrarlo de verdad arrastraría en cascada sus inspecciones, y con ellas el
// historial que el hotel firma en auditoría. Un punto dado de baja desaparece
// de la ruta del técnico y de los reportes, que es lo que se busca.
// ─────────────────────────────────────────────────────────────────────────────
//
// Con { definitivo: true } el punto se BORRA de la base (solo admin). Eso borra
// en cascada sus inspecciones, solicitudes y etiquetas QR adicionales; las
// órdenes de trabajo y hallazgos quedan sin punto. No se puede deshacer y el
// QR queda libre. En ese modo el filtro abarca también los puntos ya dados de
// baja, y con { solo_baja: true } se limpian solo esos.
// ─────────────────────────────────────────────────────────────────────────────
router.post("/eliminar", requireRol("operaciones"), async (req, res) => {
  const { sitio_id, area_id, tipo_codigo, punto_ids, simular = false, definitivo = false, solo_baja = false } = req.body;

  if (definitivo) return eliminarDefinitivo(req, res);

  if (!punto_ids?.length && !sitio_id) {
    return res.status(400).json({ error: true, mensaje: "Indica punto_ids o sitio_id" });
  }
  // Un sitio_id suelto borraría la planta entera de un clic. Se exige al menos
  // un filtro que acote, o la lista explícita de puntos.
  if (!punto_ids?.length && !area_id && !tipo_codigo) {
    return res.status(400).json({
      error: true,
      mensaje: "Para una baja masiva filtra por área o por tipo. Sin filtro borrarías la planta completa.",
    });
  }
  if (sitio_id && !exigirSitioPermitido(req, res, sitio_id)) return;

  let tipoResuelto = null;
  if (tipo_codigo) {
    tipoResuelto = await resolverTipo({ tipo_codigo });
    if (!tipoResuelto) return res.status(400).json({ error: true, mensaje: `Tipo "${tipo_codigo}" no existe` });
  }

  const filtrar = (q) => {
    if (punto_ids?.length) return q.in("id", punto_ids);
    q = q.eq("sitio_id", sitio_id).eq("activo", true);
    if (area_id) q = q.eq("area_id", area_id);
    if (tipoResuelto) q = q.eq("tipo_punto_id", tipoResuelto.id);
    return q;
  };

  if (simular) {
    const { count, error } = await filtrar(
      supabase.from("asa_puntos_control").select("id", { count: "exact", head: true })
    );
    if (error) return res.status(500).json({ error: true, mensaje: error.message });
    return res.json({ eliminarian: count || 0, simulado: true });
  }

  const { data, error } = await filtrar(
    supabase.from("asa_puntos_control").update({ activo: false })
  ).select("id, codigo_visible");
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });

  logAccion(req, {
    accion: "eliminar",
    modulo: "puntos",
    registroId: sitio_id ?? null,
    descripcion: `Baja de ${data.length} punto(s)`,
  });
  res.json({ eliminados: data.length });
});

// Borrado físico de puntos — ver la nota de POST /puntos/eliminar
async function eliminarDefinitivo(req, res) {
  if (req.usuario?.rol !== "admin") {
    return res.status(403).json({ error: true, mensaje: "Solo un administrador puede eliminar puntos definitivamente." });
  }
  const { sitio_id, area_id, tipo_codigo, punto_ids, simular = false, solo_baja = false } = req.body;

  if (!punto_ids?.length && !sitio_id) {
    return res.status(400).json({ error: true, mensaje: "Indica punto_ids o sitio_id" });
  }
  if (!punto_ids?.length && !area_id && !tipo_codigo && !solo_baja) {
    return res.status(400).json({
      error: true,
      mensaje: "Filtra por área o por tipo (o marca solo los dados de baja). Sin filtro borrarías la planta completa.",
    });
  }
  if (sitio_id && !exigirSitioPermitido(req, res, sitio_id)) return;

  let tipoResuelto = null;
  if (tipo_codigo) {
    tipoResuelto = await resolverTipo({ tipo_codigo });
    if (!tipoResuelto) return res.status(400).json({ error: true, mensaje: `Tipo "${tipo_codigo}" no existe` });
  }

  // Se juntan los ids primero (por páginas: PostgREST corta en 1000)
  const ids = [];
  for (let desde = 0; ; desde += 1000) {
    let q = supabase.from("asa_puntos_control").select("id, sitio_id");
    if (punto_ids?.length) q = q.in("id", punto_ids);
    else {
      q = q.eq("sitio_id", sitio_id);
      if (area_id) q = q.eq("area_id", area_id);
      if (tipoResuelto) q = q.eq("tipo_punto_id", tipoResuelto.id);
      if (solo_baja) q = q.eq("activo", false);
    }
    const { data, error } = await q.order("id").range(desde, desde + 999);
    if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
    for (const p of data || []) {
      if (punto_ids?.length && !exigirSitioPermitido(req, res, p.sitio_id)) return;
      ids.push(p.id);
    }
    if (!data || data.length < 1000) break;
  }

  const trozos = [];
  for (let i = 0; i < ids.length; i += 200) trozos.push(ids.slice(i, i + 200));

  if (simular) {
    let inspecciones = 0;
    for (const t of trozos) {
      const { count } = await supabase
        .from("asa_inspecciones")
        .select("id", { count: "exact", head: true })
        .in("punto_id", t);
      inspecciones += count || 0;
    }
    return res.json({ eliminarian: ids.length, inspecciones, simulado: true, definitivo: true });
  }

  let eliminados = 0;
  for (const t of trozos) {
    const { data, error } = await supabase.from("asa_puntos_control").delete().in("id", t).select("id");
    if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error), eliminados });
    eliminados += data?.length || 0;
  }

  logAccion(req, {
    accion: "eliminar",
    modulo: "puntos",
    registroId: sitio_id ?? ids[0] ?? null,
    descripcion: `Eliminación DEFINITIVA de ${eliminados} punto(s)`,
  });
  res.json({ eliminados, definitivo: true });
}

// POST /puntos/:id/reactivar — deshacer una baja
//
// Existe porque la baja es lógica: si se borró por error, el punto y su QR
// siguen ahí y se pueden recuperar sin reimprimir la etiqueta.
router.post("/:id/reactivar", requireRol("operaciones"), async (req, res) => {
  const { data, error } = await supabase
    .from("asa_puntos_control")
    .update({ activo: true })
    .eq("id", req.params.id)
    .select("id, codigo_visible, qr_token")
    .single();
  if (error) return res.status(500).json({ error: true, mensaje: mensajeAmable(error) });
  logAccion(req, { accion: "actualizar", modulo: "puntos", registroId: data.id, descripcion: "Reactivado" });
  res.json(data);
});

router.delete("/:id", requireRol("operaciones"), async (req, res) => {
  const { error } = await supabase.from("asa_puntos_control").update({ activo: false }).eq("id", req.params.id);
  if (error) return res.status(500).json({ error: true, mensaje: error.message });
  logAccion(req, { accion: "eliminar", modulo: "puntos", registroId: req.params.id });
  res.json({ ok: true });
});

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────
async function resolverTipo({ tipo_punto_id, tipo_codigo }) {
  const q = supabase.from("asa_tipos_punto").select("*");
  const { data } = tipo_punto_id
    ? await q.eq("id", tipo_punto_id).maybeSingle()
    : await q.eq("codigo", tipo_codigo).maybeSingle();
  return data || null;
}

// "H1" + 1 → "H1001" (pegado) o "H1-001" (con guion)
function armarCodigo(pre, n, pegado, cifras = 3) {
  const num = String(n).padStart(cifras, "0");
  return pegado ? `${pre}${num}` : `${pre}-${num}`;
}

// El número de la habitación sale del código: "H1001" → "1001"
function numeroDeHabitacion(codigo, n) {
  const m = /^[A-Za-z]*(\d+)$/.exec(String(codigo));
  return m ? String(Number(m[1])) : String(n);
}

async function siguienteCodigo(sitio_id, tipo, numeroHabitacion) {
  // Habitaciones con la nomenclatura de ASA: H + número ("H1001"). Si viene el
  // número de habitación, ese es el código; si no, el siguiente de la planta.
  if (tipo.codigo === "habitacion") {
    const numero = String(numeroHabitacion || "").trim();
    if (numero) return /^\d+$/.test(numero) ? `H${numero}` : numero;
    const { data } = await supabase.from("asa_puntos_control").select("codigo_visible")
      .eq("sitio_id", sitio_id).like("codigo_visible", "H%");
    const max = Math.max(0, ...(data || []).map((p) => /^H(\d+)$/.exec(p.codigo_visible)?.[1]).filter(Boolean).map(Number));
    return armarCodigo("H", max + 1, true, 3);
  }
  const pre = tipo.prefijo_codigo || "PC";
  const { data } = await supabase
    .from("asa_puntos_control")
    .select("codigo_visible")
    .eq("sitio_id", sitio_id)
    .like("codigo_visible", `${pre}-%`)
    .order("codigo_visible", { ascending: false })
    .limit(1);

  const ultimo = data?.[0]?.codigo_visible;
  const n = ultimo ? Number(String(ultimo).split("-").pop()) + 1 : 1;
  return `${pre}-${String(Number.isFinite(n) ? n : 1).padStart(3, "0")}`;
}

function mensajeAmable(error) {
  if (error.code === "23505" && /codigo_visible/.test(error.message || "")) {
    return "Ya existe un punto con ese código en este hotel. Los códigos no se pueden repetir dentro del mismo hotel.";
  }
  return error.message;
}

const normalizar = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

function valor(fila, claves) {
  for (const k of claves) {
    const encontrado = Object.keys(fila).find((col) => normalizar(col) === k);
    if (encontrado && fila[encontrado] !== null && String(fila[encontrado]).trim() !== "") {
      return fila[encontrado];
    }
  }
  return null;
}

// Qué tan parecidos son dos nombres de área, de 0 a 1. Compara palabras, no
// letras: "Cocina Central" y "Cocina central en general" son la misma área, y
// "Retaurante Thai" (con la errata del reporte) es "Restaurante Thai". Las
// palabras de relleno (de, la, área, general…) no cuentan.
const RELLENO_AREA = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "en", "con", "sus", "su", "al", "a",
  "area", "areas", "general", "alrededores", "zona"]);

function palabrasArea(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w && !RELLENO_AREA.has(w))
    .map((w) => (w.length > 3 ? w.replace(/(es|s)$/, "") : w));
}

function distanciaMax1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, cambios = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++cambios > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return cambios + (a.length - i) + (b.length - j) <= 1;
}

function parecidoArea(a, b) {
  const pa = [...new Set(palabrasArea(a))];
  const pb = [...new Set(palabrasArea(b))];
  if (!pa.length || !pb.length) return 0;
  const igual = (x, y) => x === y || (Math.min(x.length, y.length) >= 5 && distanciaMax1(x, y));
  const comunes = pa.filter((x) => pb.some((y) => igual(x, y))).length;
  return comunes / (pa.length + pb.length - comunes);
}

function siglas(texto) {
  return String(texto)
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .toUpperCase()
    .slice(0, 4);
}

function normalizarFrecuencia(t) {
  const n = normalizar(t);
  if (!n) return null;
  if (n.startsWith("dia")) return "diaria";
  if (n.startsWith("sem")) return "semanal";
  if (n.startsWith("quin")) return "quincenal";
  if (n.startsWith("mens") || n.startsWith("mes")) return "mensual";
  if (n.startsWith("trim")) return "trimestral";
  if (n.includes("orden") || n.includes("demanda")) return "por_orden";
  return null;
}

// Empareja el texto del Excel con un tipo del catálogo, con tolerancia a las
// variantes y erratas del export real: "sebadero", "Matenimiento", "Lámpara
// ultravioletas atrapa moscas", etc.
//
// Cuando la estrategia no identifica un dispositivo (caso de "Prevención y
// Mantenimiento", que en el Excel de ASA cubre tanto habitaciones como
// restaurantes), se mira el código del punto y el nombre del área: un código
// "H145" o un área "Habitación huésped" es una habitación.
function emparejarTipo(texto, tipos, hab, codigo, area) {
  const n = normalizar(texto);
  const nCodigo = normalizar(codigo);
  const nArea = normalizar(area);
  const buscar = (c) => tipos.find((t) => t.codigo === c) || null;

  const exacto = tipos.find((t) => normalizar(t.codigo) === n || normalizar(t.nombre) === n);
  if (exacto) return exacto;

  const alias = [
    [["cebadero", "sebadero", "cebo", "roedor", "raton", "rata", "portacebo"], "cebadero_roedor"],
    [["lampara", "ultravioleta", "insectocutor", "atrapamoscas", "atrapainsectos", "luzuv"], "lampara_moscas"],
    [["aerosol", "dispensador", "difusor", "atomizador"], "dispensador_aerosol"],
    [["laminapegante", "pegajosa", "pegante", "glue", "feromona"], "trampa_pegajosa"],
    [["apertura", "sellado", "hermeticidad"], "apertura"],
    [["habitacion", "cuarto", "room", "hab"], "habitacion"],
    [["perimetral", "areasverdes", "jardin", "exterior"], "estacion_exterior"],
  ];
  for (const [palabras, codigoTipo] of alias) {
    if (palabras.some((p) => n.includes(p))) {
      const t = buscar(codigoTipo);
      if (t) return t;
    }
  }

  // Sin pista en la estrategia: deducir por el código y el área
  if (hab) return buscar("habitacion");
  if (/^h\d+$/.test(nCodigo) || nArea.includes("habitacion")) return buscar("habitacion");
  if (nCodigo.includes("cebadero") || nCodigo.includes("ccbavaro")) return buscar("cebadero_roedor");
  if (nCodigo.includes("lampara")) return buscar("lampara_moscas");
  if (nCodigo.includes("aerosol")) return buscar("dispensador_aerosol");
  if (nArea.includes("areasverdes") || nArea.includes("areaexterior")) return buscar("estacion_exterior");

  return buscar("area_general");
}

// Quita del nombre del área el nombre del hotel, que el export repite en cada
// fila: "Iberostar Coral Bavaro Cocina El Faro" → "Cocina El Faro".
function recortarPrefijo(area, prefijos) {
  if (!area) return area;
  let texto = String(area).trim();
  for (const pre of prefijos) {
    if (!pre) continue;
    const n = normalizar(texto);
    if (n.startsWith(pre) && n.length > pre.length) {
      // Recorta tantas palabras del inicio como tenga el prefijo
      const palabras = texto.split(/\s+/);
      let acumulado = "";
      let corte = 0;
      for (let i = 0; i < palabras.length; i++) {
        acumulado += normalizar(palabras[i]);
        corte = i + 1;
        if (acumulado === pre) break;
        if (!pre.startsWith(acumulado)) {
          corte = 0;
          break;
        }
      }
      if (corte > 0 && corte < palabras.length) {
        texto = palabras.slice(corte).join(" ").trim();
      }
    }
  }
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// Lee un .xlsx (o .csv) en base64 y devuelve [{encabezado: valor}, ...]
async function leerExcel(base64, nombreHoja) {
  const limpio = String(base64).replace(/^data:[^;]+;base64,/, "");
  const buffer = Buffer.from(limpio, "base64");

  // Excel viejo (.xls, formato binario de antes de 2007): no se puede leer
  if (buffer[0] === 0xd0 && buffer[1] === 0xcf) {
    throw new Error("Es un Excel viejo (.xls). Ábrelo en Excel y guárdalo como .xlsx (Guardar como → Libro de Excel)");
  }

  // CSV: cualquier archivo que no sea un .xlsx (un .xlsx es un zip, empieza por "PK")
  if (!(buffer[0] === 0x50 && buffer[1] === 0x4b)) {
    const g = cuadriculaDeCSV(buffer.toString("utf8"));
    const tabla = tablaDeCuadricula(g);
    if (tabla && tablaReconocida(tabla.encabezados)) return columnasDeArea(tabla.filas);
    const s = leerSabana([g]);
    if (s) return conFormato(s);
    if (!tabla) throw new Error("No se encontró una fila de encabezados con al menos dos columnas");
    return tabla.filas;
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const ws = nombreHoja ? wb.getWorksheet(nombreHoja) : wb.worksheets[0];
  if (!ws) throw new Error(`No se encontró la hoja ${nombreHoja || "(la primera)"}`);

  // 1) Tabla normal (una fila por punto). Si trae área, código o QR, es eso.
  const tabla = tablaDeCuadricula(cuadriculaSimple(ws));
  const claves = (tabla?.encabezados || []).map(normalizar);
  const tieneArea = claves.some((k) => CLAVES_AREA.includes(k) || CLAVES_GRUPO.includes(k));
  if (tabla && tablaReconocida(tabla.encabezados) && (tieneArea || nombreHoja || wb.worksheets.length === 1)) {
    return columnasDeArea(tabla.filas);
  }

  // 2) Tabla de habitaciones SIN columna de área, repartida en pestañas (una
  //    por villa o bloque): el nombre de la pestaña es el área.
  if (!nombreHoja && wb.worksheets.length > 1 && claves.some((k) => CLAVES_HAB.includes(k))) {
    const todas = [];
    for (const h of wb.worksheets) {
      const t = tablaDeCuadricula(cuadriculaSimple(h));
      if (!t || !t.encabezados.map(normalizar).some((k) => CLAVES_HAB.includes(k))) continue;
      const area = /^(hoja|sheet|tabla)\s*\d*$/i.test(h.name.trim()) ? null : h.name.trim();
      for (const f of columnasDeArea(t.filas)) todas.push(area && !valor(f, CLAVES_AREA) ? { "Área": area, ...f } : f);
    }
    if (todas.length) return todas;
  }

  // 3) Sábana: bloques de habitaciones bajo un título ("Villa Azua 1er piso"),
  //    en todas las pestañas del archivo (o solo en la elegida).
  const s = leerSabana((nombreHoja ? [ws] : wb.worksheets).map(cuadriculaDeHoja));
  if (s) return conFormato(s);

  if (!tabla) throw new Error("No se encontró una fila de encabezados con al menos dos columnas");
  return tablaReconocida(tabla.encabezados) ? columnasDeArea(tabla.filas) : tabla.filas;
}

// Columna "Villa", "Bloque", "Edificio" o "Torre" en vez de "Área": su valor
// es el área ("A" en la columna Bloque → "Bloque A") y el tipo de área.
const CLAVES_GRUPO = ["villa", "villas", "bloque", "bloques", "edificio", "edificios", "torre", "torres", "villaobloque", "bloqueovilla"];
function columnasDeArea(filas) {
  return filas.map((f) => {
    if (valor(f, CLAVES_AREA)) return f;
    const col = Object.keys(f).find((k) => CLAVES_GRUPO.includes(normalizar(k)));
    if (!col) return f;
    const v = String(f[col]).trim();
    const palabra = normalizar(col).replace(/s$/, "");
    const grupo = ["villa", "bloque", "edificio", "torre"].includes(palabra) ? palabra : null;
    const nombre = grupo && !normalizar(v).startsWith(grupo) ? `${grupo[0].toUpperCase()}${grupo.slice(1)} ${v}` : v;
    const { [col]: _, ...resto } = f;
    return { "Área": nombre, ...(grupo && !valor(f, ["agrupacion", "tipodearea", "tipoarea"]) ? { "Tipo de área": grupo } : {}), ...resto };
  });
}

const CLAVES_AREA = ["area", "zona", "ubicacion", "sector", "departamento"];
const CLAVES_HAB = ["habitacion", "hab", "cuarto", "room"];
const CLAVES_PUNTO = ["codigo", "punto", "estacion", "codigoqr", "qr", "codigoqrunico", "token", "estrategia", "servicio", "programa", "tipo", "tipopunto", "dispositivo", "equipo"];
const CLAVES_EXTRA = ["piso", "agrupacion", "bloqueovilla", "tipodearea", "tipoarea", "frecuencia", "periodicidad", "nombre", "descripcion"];

// ¿La hoja es una tabla de puntos que el importador entiende tal cual?
function tablaReconocida(encabezados) {
  const k = encabezados.map(normalizar);
  if (k.some((x) => CLAVES_AREA.includes(x) || CLAVES_PUNTO.includes(x))) return true;
  if (k.some((x) => CLAVES_GRUPO.includes(x)) && k.some((x) => CLAVES_HAB.includes(x))) return true;
  return k.some((x) => CLAVES_HAB.includes(x)) && k.some((x) => CLAVES_EXTRA.includes(x));
}

function conFormato(s) {
  const filas = s.filas;
  filas.formato = "sabana";
  filas.avisos = s.avisos;
  filas.hojas = s.hojas;
  return filas;
}

// Cuadrícula sin resolver combinaciones (para leer tablas)
function cuadriculaSimple(ws) {
  const celdas = [];
  for (let r = 1; r <= ws.rowCount; r++) {
    const fila = [];
    ws.getRow(r).eachCell({ includeEmpty: false }, (celda, col) => {
      let v = celda.value;
      if (v && typeof v === "object" && !(v instanceof Date)) v = v.text ?? v.result ?? v.hyperlink ?? String(v);
      fila[col] = { v };
    });
    celdas[r] = fila;
  }
  return { nombre: ws.name, filas: ws.rowCount, celdas };
}

// Tabla: encabezado = la fila con MÁS celdas llenas de las primeras 20.
//
// No sirve "la primera fila con 2 o más celdas": los export de ASA empiezan
// con un título ("LISTA DE PUNTOS DE CONTROL"), una fila "DESCARGADO EL |
// fecha" y varias de filtros. Esa segunda fila tiene 2 celdas y se colaría
// como encabezado, dejando columnas llamadas "DESCARGADO EL" y la fecha.
// La fila de encabezados real es la más ancha de todas.
function tablaDeCuadricula(g) {
  const lleno = (x) => x && x.v !== null && x.v !== undefined && String(x.v).trim() !== "";
  let filaEncabezado = 1;
  let mejorAncho = 0;
  for (let r = 1; r <= Math.min(g.filas, 20); r++) {
    const ancho = (g.celdas[r] || []).filter(lleno).length;
    if (ancho > mejorAncho) {
      mejorAncho = ancho;
      filaEncabezado = r;
    }
  }
  if (mejorAncho < 2) return null;

  const encabezados = [];
  (g.celdas[filaEncabezado] || []).forEach((x, col) => {
    if (x) encabezados[col] = String(x.v ?? "").trim();
  });

  const filas = [];
  for (let r = filaEncabezado + 1; r <= g.filas; r++) {
    const fila = {};
    let tieneAlgo = false;
    (g.celdas[r] || []).forEach((x, col) => {
      const clave = encabezados[col];
      if (!clave || !lleno(x)) return;
      tieneAlgo = true;
      fila[clave] = x.v;
    });
    if (tieneAlgo) filas.push(fila);
  }
  return { encabezados: encabezados.filter(Boolean), filas };
}

export default router;

// Exportadas para scripts/probar-importacion.mjs (prueba del parser con los
// Excel reales de ASA, sin tocar la base de datos).
export { preguntasDelPunto, leerExcel, emparejarTipo, recortarPrefijo, normalizar, valor, normalizarFrecuencia, siglas };
