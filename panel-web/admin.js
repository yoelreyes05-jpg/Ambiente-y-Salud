// ═════════════════════════════════════════════════════════════════════════
// admin.js — Módulos de administración del panel ASA
//
// Se carga ANTES que app.js. Define funciones globales y el arreglo
// MODULOS_EXTRA, que app.js concatena a su propia lista de módulos. Se
// separó del app.js para que ese archivo no siga creciendo sin control.
//
// Depende de los ayudantes de app.js ($, get, post, openModal, …), que solo
// se usan dentro de funciones, o sea en tiempo de ejecución, nunca al cargar.
// ═════════════════════════════════════════════════════════════════════════

const FRECUENCIAS = ["diaria", "semanal", "quincenal", "mensual", "trimestral", "por_orden"];

const TIPOS_RESPUESTA = [
  ["si_no", "Sí / No"],
  ["seleccion", "Lista (una opción)"],
  ["multiple", "Lista (varias opciones)"],
  ["numero", "Número"],
  ["texto", "Texto libre"],
  ["foto", "Solo foto"],
  ["escala", "Escala 1–5"],
];

const MODULOS_EXTRA = [
  { key: "estrategias", label: "Estrategias", ic: "📋", seccion: "catalogos",
    roles: ["admin", "operaciones", "comercial"], view: viewEstrategias },
  { key: "tipos_punto", label: "Tipos de punto", ic: "🏷️", seccion: "catalogos",
    roles: ["admin", "operaciones"], view: viewTiposPunto },
  { key: "accesos_hotel", label: "Accesos del hotel", ic: "🏨", seccion: "admin",
    roles: ["admin", "comercial"], view: viewAccesosHotel },
];

// ── Ayudantes ────────────────────────────────────────────────────────────
const del = (path) => api(path, { method: "DELETE" });

function opciones(lista, valorActual, valFn, labelFn) {
  return lista
    .map((x) => {
      const v = valFn(x);
      return `<option value="${esc(v)}"${String(v) === String(valorActual ?? "") ? " selected" : ""}>${esc(labelFn(x))}</option>`;
    })
    .join("");
}

const opcionesFrecuencia = (actual) =>
  opciones(FRECUENCIAS, actual, (f) => f, (f) => f.replace("_", " "));

function campo(label, inputHTML, ayuda) {
  return `<label class="campo">${esc(label)}${inputHTML}${
    ayuda ? `<small class="ayuda">${esc(ayuda)}</small>` : ""
  }</label>`;
}

// Lee un archivo del input y lo devuelve en base64 (sin el prefijo data:)
function leerBase64(file) {
  return new Promise((ok, mal) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(",")[1]);
    fr.onerror = () => mal(new Error("No se pudo leer el archivo"));
    fr.readAsDataURL(file);
  });
}

// ═════════════════════════════════════════════════════════════════════════
// ESTRATEGIAS — el catálogo reutilizable y sus preguntas
//
// La estrategia define QUÉ SE HACE con un punto; el tipo define QUÉ ES. Las
// preguntas se asocian a un tipo de punto: al escanear un cebadero el técnico
// ve las preguntas de cebadero, al escanear una lámpara las de lámpara.
// ═════════════════════════════════════════════════════════════════════════
async function viewEstrategias(content) {
  content.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>Estrategias</h2>
        <div class="actions">
          <button class="btn" id="btn-plantilla">Crear plantilla base de ASA</button>
          <button class="btn btn-primary" id="btn-nueva-estrategia">+ Nueva estrategia</button>
        </div>
      </div>
      <p class="text-muted">
        Una estrategia agrupa las preguntas que el técnico responde en campo.
        Se define una vez y se reutiliza en cualquier complejo hotelero.
        Con <strong>“En el cotejo”</strong> en Sí, sus puntos (offices, carritos, registros…) le salen al
        técnico en una lista para marcarlos con una casilla al hacerlos; las preguntas se contestan solas.
      </p>
      <div id="estrategias-tabla"><div class="center-msg">Cargando…</div></div>
    </div>`;

  async function cargar() {
    const lista = await get("/estrategias");
    $("#estrategias-tabla").innerHTML = tableHTML(
      [
        { key: "nombre", label: "Estrategia" },
        { key: "descripcion", label: "Descripción", fmt: (e) => esc(e.descripcion || "—") },
        { key: "es_plantilla", label: "Reutilizable", fmt: (e) => (e.es_plantilla ? "Sí" : "No") },
        { key: "preguntas_total", label: "Preguntas", fmt: (e) => e.preguntas_total ?? e.preguntas?.length ?? "—" },
        // Sus puntos le salen al técnico en el cotejo de fumigación (casilla)
        { key: "en_cotejo", label: "En el cotejo", fmt: (e) => `
          <label class="cotejo-switch" data-cotejo="${esc(e.id)}" title="Los puntos con esta estrategia salen en el cotejo de la app del técnico">
            <input type="checkbox"${e.en_cotejo ? " checked" : ""} /><span class="cotejo-pista"></span>
            <span class="cotejo-txt">${e.en_cotejo ? "Sí" : "No"}</span>
          </label>` },
      ],
      lista,
      "Todavía no hay estrategias. Empieza por la plantilla base."
    );
    $("#estrategias-tabla").querySelectorAll("tr[data-id]").forEach((tr) =>
      tr.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-cotejo]")) return;   // el interruptor no abre la estrategia
        abrirEstrategia(tr.dataset.id, cargar);
      })
    );
    $("#estrategias-tabla").querySelectorAll("[data-cotejo] input").forEach((chk) =>
      chk.addEventListener("change", async () => {
        const caja = chk.closest("[data-cotejo]");
        chk.disabled = true;
        try {
          const r = await put(`/estrategias/${caja.dataset.cotejo}/cotejo`, { en_cotejo: chk.checked });
          chk.checked = !!r.en_cotejo;
          caja.querySelector(".cotejo-txt").textContent = r.en_cotejo ? "Sí" : "No";
          toast(r.en_cotejo ? "Sus puntos ya salen en el cotejo del técnico ✓" : "Sacada del cotejo");
        } catch (e) {
          chk.checked = !chk.checked;
          toast(e.message, true);
        } finally { chk.disabled = false; }
      })
    );
  }
  await cargar();

  $("#btn-nueva-estrategia").addEventListener("click", () => modalEstrategia(null, cargar));
  $("#btn-plantilla").addEventListener("click", async () => {
    try {
      await post("/estrategias/plantilla-base", {});
      toast("Plantilla base creada");
      cargar();
    } catch (e) {
      toast(e.message, true);
    }
  });
}

function modalEstrategia(estrategia, onSaved) {
  const esNueva = !estrategia;
  openModal({
    title: esNueva ? "Nueva estrategia" : "Editar estrategia",
    bodyHTML:
      campo("Nombre", `<input name="nombre" required value="${esc(estrategia?.nombre || "")}" />`) +
      campo("Descripción", `<textarea name="descripcion" rows="2">${esc(estrategia?.descripcion || "")}</textarea>`) +
      `<label class="campo-check">
         <input type="checkbox" name="es_plantilla" ${estrategia?.es_plantilla !== false ? "checked" : ""} />
         Reutilizable en cualquier cliente
       </label>`,
    async onSubmit(fd) {
      const cuerpo = {
        nombre: (fd.get("nombre") || "").trim(),
        descripcion: (fd.get("descripcion") || "").trim() || null,
        es_plantilla: (fd.get("es_plantilla") === "on"),
      };
      if (esNueva) await post("/estrategias", cuerpo);
      else await put(`/estrategias/${estrategia.id}`, cuerpo);
      closeModal();
      toast("Estrategia guardada");
      onSaved?.();
    },
  });
}

// ── Ficha de estrategia con su editor de preguntas ───────────────────────
async function abrirEstrategia(id, onVolver) {
  const content = $("#content");
  content.innerHTML = `<div class="center-msg">Cargando estrategia…</div>`;

  const [est, tipos] = await Promise.all([get(`/estrategias/${id}`), tiposPunto()]);
  const estrategia = est.estrategia || est;
  const preguntas = est.preguntas || estrategia.preguntas || [];

  const nombreTipo = (tid) => tipos.find((t) => t.id === tid)?.nombre || "Todos los tipos";

  content.innerHTML = `
    <div class="card">
      <div class="card-head">
        <div>
          <button class="btn btn-sm" id="volver">← Estrategias</button>
          <h2 style="display:inline-block;margin-left:10px">${esc(estrategia.nombre)}</h2>
        </div>
        <div class="actions">
          <button class="btn" id="btn-editar-est">Editar datos</button>
          <button class="btn" id="btn-duplicar-est">Duplicar</button>
          <button class="btn btn-danger" id="btn-borrar-est">Eliminar</button>
          <button class="btn btn-primary" id="btn-nueva-pregunta">+ Pregunta</button>
        </div>
      </div>
      <p class="text-muted">${esc(estrategia.descripcion || "")}</p>
      <div id="preguntas-lista"></div>
    </div>`;

  $("#volver").addEventListener("click", () => navigate("estrategias"));
  $("#btn-editar-est").addEventListener("click", () =>
    modalEstrategia(estrategia, () => abrirEstrategia(id, onVolver))
  );
  $("#btn-nueva-pregunta").addEventListener("click", () =>
    modalPregunta(id, null, tipos, () => abrirEstrategia(id, onVolver))
  );

  // Duplicar es la salida limpia cuando la estrategia ya se uso en cientos de
  // inspecciones: se copia con todas sus preguntas, se ajusta la copia y se
  // reasigna a los puntos, sin tocar el historial de lo ya inspeccionado.
  $("#btn-duplicar-est").addEventListener("click", async () => {
    const nombre = prompt("Nombre de la copia:", `${estrategia.nombre} (copia)`);
    if (nombre === null) return;
    try {
      const copia = await post(`/estrategias/${id}/duplicar`, { nombre: nombre.trim() || undefined });
      toast(`Copia creada con ${copia.preguntas_copiadas} preguntas`);
      abrirEstrategia(copia.id, onVolver);
    } catch (e) { toast(e.message, true); }
  });

  $("#btn-borrar-est").addEventListener("click", async () => {
    if (!confirm(
      `Se va a dar de baja la estrategia "${estrategia.nombre}".\n\n` +
      `Los puntos que la tengan asignada quedan sin estrategia (y sin preguntas ` +
      `para el tecnico, hasta que les asignes otra). Las inspecciones ya hechas ` +
      `no se tocan.\n\n¿Continuar?`
    )) return;
    try {
      const r = await del(`/estrategias/${id}`);
      toast(r.puntos_liberados ? `Estrategia dada de baja · ${r.puntos_liberados} puntos quedaron sin estrategia` : "Estrategia dada de baja");
      navigate("estrategias");
    } catch (e) { toast(e.message, true); }
  });

  function pintarPreguntas() {
    const activas = preguntas.filter((p) => p.activa !== false);
    if (!activas.length) {
      $("#preguntas-lista").innerHTML = `
        <div class="center-msg">
          Esta estrategia no tiene preguntas. El técnico no vería nada al escanear.
        </div>`;
      return;
    }
    // Agrupadas por tipo de punto: así se ve de una qué contesta el técnico
    // frente a un cebadero y qué frente a una lámpara.
    const grupos = {};
    for (const p of activas) (grupos[p.tipo_punto_id || ""] = grupos[p.tipo_punto_id || ""] || []).push(p);

    $("#preguntas-lista").innerHTML = Object.entries(grupos)
      .map(
        ([tid, lista]) => `
        <div class="grupo-preguntas">
          <div class="dia-cabecera">${esc(nombreTipo(tid || null))} · ${lista.length}</div>
          ${lista
            .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
            .map(
              (p) => `
            <div class="pregunta" data-id="${p.id}">
              <div class="pregunta-texto">
                ${esc(p.texto)}
                ${p.obligatoria ? `<span class="chip">obligatoria</span>` : ""}
              </div>
              <div class="pregunta-meta">
                ${esc((TIPOS_RESPUESTA.find((t) => t[0] === p.tipo_respuesta) || [])[1] || p.tipo_respuesta)}
                ${p.opciones?.length ? ` · ${esc(p.opciones.join(", "))}` : ""}
              </div>
              <div class="pregunta-acciones">
                <button class="btn btn-sm" data-accion="editar">Editar</button>
                <button class="btn btn-sm btn-danger" data-accion="borrar">Quitar</button>
              </div>
            </div>`
            )
            .join("")}
        </div>`
      )
      .join("");

    $$("#preguntas-lista .pregunta").forEach((el) => {
      const p = activas.find((x) => x.id === el.dataset.id);
      el.querySelector('[data-accion="editar"]').addEventListener("click", () =>
        modalPregunta(id, p, tipos, () => abrirEstrategia(id, onVolver))
      );
      el.querySelector('[data-accion="borrar"]').addEventListener("click", async () => {
        if (!confirm(`¿Quitar la pregunta "${p.texto}"?`)) return;
        await del(`/estrategias/preguntas/${p.id}`);
        toast("Pregunta quitada");
        abrirEstrategia(id, onVolver);
      });
    });
  }
  pintarPreguntas();
}

// Las reglas viven en JSON: { igual: "si" }, { mayor_que: 0, severidad: "alta",
// responsable: "asa" }, { menor_que: 20 }... El panel las respeta en vez de
// reescribirlas, y las muestra en palabras para que se sepa que hay debajo.
function conservarRegla(marcada, reglaActual) {
  if (!marcada) return null;
  if (reglaActual && typeof reglaActual === "object") return reglaActual;
  return { igual: "si" };
}

function reglaLegible(pregunta) {
  const partes = [];
  const describir = (r, que) => {
    if (!r || typeof r !== "object") return;
    const cond =
      r.igual !== undefined ? `la respuesta sea "${r.igual}"`
      : r.mayor_que !== undefined ? `el numero pase de ${r.mayor_que}`
      : r.menor_que !== undefined ? `el numero baje de ${r.menor_que}`
      : "se cumpla la condicion guardada";
    const extra = [r.severidad ? `severidad ${r.severidad}` : null, r.responsable ? `responsable ${r.responsable === "cliente" ? "hotel" : r.responsable}` : null]
      .filter(Boolean).join(", ");
    partes.push(`${que} cuando ${cond}${extra ? ` (${extra})` : ""}`);
  };
  describir(pregunta?.requiere_foto_si, "Pide foto");
  describir(pregunta?.genera_hallazgo_si, "Abre hallazgo");
  if (!partes.length) return "";
  return `<small class="ayuda" style="display:block;margin-top:6px">Regla guardada: ${esc(partes.join(" · "))}</small>`;
}

function modalPregunta(estrategiaId, pregunta, tipos, onSaved) {
  const esNueva = !pregunta;
  openModal({
    title: esNueva ? "Nueva pregunta" : "Editar pregunta",
    large: true,
    bodyHTML:
      campo("Pregunta que ve el técnico",
        `<input name="texto" required value="${esc(pregunta?.texto || "")}" placeholder="¿El cebadero tiene consumo de cebo?" />`) +
      campo("Aplica al tipo de punto",
        `<select name="tipo_punto_id">
           <option value="">Todos los tipos</option>
           ${opciones(tipos, pregunta?.tipo_punto_id, (t) => t.id, (t) => `${t.icono || ""} ${t.nombre}`)}
         </select>`,
        "Si eliges un tipo, la pregunta solo aparece al escanear puntos de ese tipo.") +
      campo("Tipo de respuesta",
        `<select name="tipo_respuesta">
           ${opciones(TIPOS_RESPUESTA, pregunta?.tipo_respuesta || "si_no", (t) => t[0], (t) => t[1])}
         </select>`) +
      campo("Opciones (solo para listas)",
        `<input name="opciones" value="${esc((pregunta?.opciones || []).join(", "))}" placeholder="Sin actividad, Consumo leve, Consumo alto" />`,
        "Sepáralas con comas.") +
      `<label class="campo-check"><input type="checkbox" name="obligatoria" ${pregunta?.obligatoria !== false ? "checked" : ""} /> Obligatoria</label>
       <label class="campo-check"><input type="checkbox" name="foto_si" ${pregunta?.requiere_foto_si ? "checked" : ""} /> Exigir foto cuando la respuesta dispare la regla</label>
       <label class="campo-check"><input type="checkbox" name="hallazgo_si" ${pregunta?.genera_hallazgo_si ? "checked" : ""} /> Abrir un hallazgo cuando la respuesta dispare la regla</label>
       ${reglaLegible(pregunta)}`,
    async onSubmit(fd) {
      const cuerpo = {
        texto: (fd.get("texto") || "").trim(),
        tipo_punto_id: fd.get("tipo_punto_id") || null,
        tipo_respuesta: fd.get("tipo_respuesta"),
        opciones: String(fd.get("opciones") || "").split(",").map((s) => s.trim()).filter(Boolean),
        obligatoria: (fd.get("obligatoria") === "on"),
        // Si la regla ya venia cargada (ej. { mayor_que: 0, severidad: "alta" }),
        // se conserva tal cual. Antes se sobreescribia con { igual: "si" } cada
        // vez que se editaba la pregunta, y una pregunta de conteo sembrada por
        // el sistema anterior dejaba de abrir hallazgos sin que nadie lo notara.
        requiere_foto_si: conservarRegla(fd.get("foto_si") === "on", pregunta?.requiere_foto_si),
        genera_hallazgo_si: conservarRegla(fd.get("hallazgo_si") === "on", pregunta?.genera_hallazgo_si),
      };
      if (esNueva) await post(`/estrategias/${estrategiaId}/preguntas`, cuerpo);
      else await put(`/estrategias/preguntas/${pregunta.id}`, cuerpo);
      closeModal();
      toast("Pregunta guardada");
      onSaved?.();
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════
// TIPOS DE PUNTO — aquí se define la frecuencia por defecto de cada tipo
// ═════════════════════════════════════════════════════════════════════════
async function viewTiposPunto(content) {
  content.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>Tipos de punto de control</h2>
        <div class="actions"><button class="btn btn-primary" id="btn-nuevo-tipo">+ Nuevo tipo</button></div>
      </div>
      <p class="text-muted">
        Cada tipo lleva <strong>lo suyo y nada más</strong>: sus estrategias (las
        preguntas que ve el técnico) y sus plagas (lo que se cuenta en ese punto).
        Un cebadero no tiene por qué mostrar chinches de cama ni el checklist de
        las habitaciones. Toca un tipo para elegirlos.
        La frecuencia es la que se aplica por defecto a los puntos nuevos de ese
        tipo; un punto puede tener la suya propia si hace falta.
      </p>
      <div id="tipos-tabla"><div class="center-msg">Cargando…</div></div>
    </div>`;

  async function cargar() {
    TIPOS_PUNTO_CACHE = null;
    const [lista, resumen] = await Promise.all([
      tiposPunto(),
      get("/puntos/tipos/resumen").catch(() => []),
    ]);
    const cuenta = Object.fromEntries((resumen || []).map((r) => [r.id, r]));

    // Un tipo en cero es un tipo que en la app sale pelado: sin checklist o sin
    // plagas que contar. Se marca en rojo para que se vea sin tener que abrirlo.
    const enCero = (n) => (n ? String(n) : `<span class="estado-chip pendiente">Ninguna</span>`);

    $("#tipos-tabla").innerHTML = tableHTML(
      [
        { key: "icono", label: "", fmt: (t) => t.icono || "" },
        { key: "nombre", label: "Tipo" },
        { key: "codigo", label: "Código" },
        { key: "estrategias", label: "Estrategias", fmt: (t) => enCero(cuenta[t.id]?.estrategias) },
        { key: "plagas", label: "Plagas que cuenta", fmt: (t) => enCero(cuenta[t.id]?.plagas) },
        { key: "frecuencia_default", label: "Frecuencia", fmt: (t) => badge(t.frecuencia_default) },
        { key: "requiere_foto", label: "Exige foto", fmt: (t) => (t.requiere_foto ? "Sí" : "No") },
      ],
      lista,
      "No hay tipos de punto."
    );
    $("#tipos-tabla").querySelectorAll("tr[data-id]").forEach((tr) =>
      tr.addEventListener("click", () => modalTipoPunto(lista.find((t) => t.id === tr.dataset.id), cargar))
    );
  }
  await cargar();
  $("#btn-nuevo-tipo").addEventListener("click", () => modalTipoPunto(null, cargar));
}

// Grupos de plagas, solo para agrupar las casillas. Una lista de once plagas
// sueltas se lee peor que tres bloques de tres.
const GRUPO_PLAGA = { voladora: "Voladoras", rastrera: "Rastreras", roedor: "Roedores", otra: "Otras" };

// Plagas comunes en hoteles y comercios de RD. Al elegirlas de la lista se
// crean en el catálogo (o se reactivan si ya existían dadas de baja).
const PLAGAS_SUGERIDAS = [
  ["Mosca doméstica", "voladora", "🪰"], ["Mosca de la fruta", "voladora", "🪰"], ["Mosquito", "voladora", "🦟"],
  ["Mosca de drenaje", "voladora", "🪰"], ["Mosca verde (moscarda)", "voladora", "🪰"], ["Jején", "voladora", "🦟"],
  ["Polilla", "voladora", "🦋"], ["Avispa", "voladora", "🐝"], ["Abeja", "voladora", "🐝"],
  ["Paloma", "voladora", "🕊️"], ["Murciélago", "voladora", "🦇"], ["Gorrión", "voladora", "🐦"],
  ["Cucaracha alemana", "rastrera", "🪳"], ["Cucaracha americana", "rastrera", "🪳"], ["Cucaracha oriental", "rastrera", "🪳"],
  ["Cucaracha de banda marrón", "rastrera", "🪳"], ["Chinche de cama", "rastrera", "🛏️"], ["Hormiga", "rastrera", "🐜"],
  ["Hormiga faraón", "rastrera", "🐜"], ["Hormiga de fuego", "rastrera", "🐜"], ["Hormiga carpintera", "rastrera", "🐜"],
  ["Pececillo de plata", "rastrera", "🐛"], ["Tijereta", "rastrera", "🐛"], ["Ciempiés", "rastrera", "🐛"],
  ["Milpiés", "rastrera", "🐛"], ["Grillo", "rastrera", "🦗"], ["Araña", "rastrera", "🕷️"], ["Alacrán", "rastrera", "🦂"],
  ["Pulga", "rastrera", "🐜"], ["Garrapata", "rastrera", "🕷️"], ["Gorgojo", "rastrera", "🐞"],
  ["Escarabajo de despensa", "rastrera", "🐞"], ["Babosa / caracol", "rastrera", "🐌"],
  ["Ratón", "roedor", "🐁"], ["Rata", "roedor", "🐀"], ["Rata de techo", "roedor", "🐀"], ["Rata de alcantarilla", "roedor", "🐀"],
  ["Termita (comején)", "otra", "🐜"], ["Lagartija", "otra", "🦎"], ["Sapo / rana", "otra", "🐸"],
  ["Culebra", "otra", "🐍"], ["Gato callejero", "otra", "🐈"], ["Otra plaga", "otra", "❓"],
];

const normalizarPlaga = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const codigoPlaga = (nombre) => normalizarPlaga(nombre).replace(/ /g, "_").slice(0, 40) || `plaga_${Date.now()}`;

// Crea la plaga en el catálogo, o reactiva/reutiliza la que ya tenga ese nombre.
async function asegurarPlaga({ nombre, grupo, icono }, catalogoCompleto) {
  const clave = normalizarPlaga(nombre);
  const existente = catalogoCompleto.find((p) => normalizarPlaga(p.nombre) === clave);
  if (existente) {
    if (existente.activo === false) return patch(`/plagas/catalogo/${existente.id}`, { activo: true });
    return existente;
  }
  let codigo = codigoPlaga(nombre);
  if (catalogoCompleto.some((p) => p.codigo === codigo)) codigo = `${codigo}_${Date.now().toString(36)}`;
  const orden = 10 + Math.max(0, ...catalogoCompleto.map((p) => Number(p.orden) || 0));
  const creada = await post("/plagas/catalogo", { codigo, nombre, grupo, icono: icono || null, orden });
  catalogoCompleto.push(creada);
  return creada;
}

async function modalTipoPunto(tipo, onSaved) {
  const esNuevo = !tipo;

  // La configuración solo existe para un tipo ya creado. El tipo nuevo se crea
  // primero y se configura de una vez después: así nace sin nada amarrado, que
  // es justo lo que se pedía, pero sin quedar olvidado a medio configurar.
  let cfg = null;
  if (!esNuevo) {
    try {
      cfg = await get(`/puntos/tipos/${tipo.id}/config`);
    } catch (e) {
      toast(`No se pudo cargar la configuración: ${e.message}`, true);
    }
  }

  const bloqueEstrategias = () => {
    if (!cfg) return "";
    const filas = cfg.estrategias.map((e) => {
      const propias = e.preguntas_de_este_tipo;
      const nota = propias
        ? `${propias} pregunta${propias === 1 ? "" : "s"} para este tipo`
        : `<span class="text-muted">sin preguntas para este tipo</span>`;
      return `
        <label class="campo-check lista-check">
          <input type="checkbox" data-estrategia="${esc(e.id)}" ${e.ligada ? "checked" : ""} />
          <span><strong>${esc(e.nombre)}</strong><br><small>${nota}</small></span>
        </label>`;
    }).join("");

    return `
      <div class="bloque-config">
        <h4>Estrategias de este tipo</h4>
        <p class="text-muted">
          Es el checklist que ve el técnico cuando el punto <strong>no</strong>
          tiene una estrategia propia asignada. Marca solo las que apliquen: lo
          que marques aquí es lo único que va a salir en la app para este tipo.
        </p>
        ${filas || `<p class="text-muted">Todavía no hay estrategias creadas.</p>`}
      </div>`;
  };

  const gridPlagas = () => {
    const porGrupo = {};
    for (const p of cfg.plagas) (porGrupo[p.grupo] = porGrupo[p.grupo] || []).push(p);
    return Object.keys(GRUPO_PLAGA).filter((g) => porGrupo[g]).map((g) => `
      <div class="grupo-plagas">
        <h5>${esc(GRUPO_PLAGA[g] || g)}</h5>
        ${porGrupo[g].map((p) => `
          <div class="plaga-fila" data-fila-plaga="${esc(p.id)}">
            <label class="campo-check lista-check">
              <input type="checkbox" data-plaga="${esc(p.id)}" ${p.ligada ? "checked" : ""} />
              <span>${esc(p.icono || "")} ${esc(p.nombre)}</span>
            </label>
            <button type="button" class="btn-icono" data-editar-plaga="${esc(p.id)}" title="Editar nombre, grupo o icono">✏️</button>
          </div>`).join("")}
      </div>`).join("");
  };

  const bloquePlagas = () => {
    if (!cfg) return "";
    return `
      <div class="bloque-config">
        <h4>Plagas que se cuentan en este tipo</h4>
        <p class="text-muted">
          Son los contadores de + y − que le salen al técnico. Si no marcas
          ninguna, el bloque no aparece para este tipo de punto. Con ✏️ cambias
          el nombre de una plaga (cambia en todos los tipos de punto).
        </p>
        <div class="plagas-acciones">
          <button type="button" class="btn btn-sm" id="tp-plaga-lista">📋 Elegir de una lista</button>
          <button type="button" class="btn btn-sm" id="tp-plaga-nueva">+ Nueva plaga</button>
        </div>
        <div id="tp-plaga-panel"></div>
        <div class="plagas-grid" id="tp-plagas">${gridPlagas()}</div>
      </div>`;
  };

  // Guarda lo marcado antes de volver a pintar, para no perder la selección.
  const recordarMarcadas = (overlay) => {
    for (const c of overlay.querySelectorAll("[data-plaga]")) {
      const p = cfg.plagas.find((x) => String(x.id) === c.dataset.plaga);
      if (p) p.ligada = c.checked;
    }
  };
  const repintarPlagas = (overlay) => {
    recordarMarcadas(overlay);
    overlay.querySelector("#tp-plagas").innerHTML = gridPlagas();
  };
  const sumarAlTipo = (plaga) => {
    const ya = cfg.plagas.find((x) => x.id === plaga.id);
    if (ya) { Object.assign(ya, plaga); ya.ligada = true; }
    else cfg.plagas.push({ ...plaga, ligada: true });
  };
  let catalogoCompleto = null;
  const traerCatalogo = async () => (catalogoCompleto ||= await get("/plagas/catalogo?todas=true"));

  const montarPlagas = (overlay) => {
    if (!cfg) return;
    const panel = overlay.querySelector("#tp-plaga-panel");
    const opcionesGrupo = (sel) => Object.entries(GRUPO_PLAGA)
      .map(([k, v]) => `<option value="${k}"${k === sel ? " selected" : ""}>${v}</option>`).join("");

    // Nueva plaga a mano
    overlay.querySelector("#tp-plaga-nueva").addEventListener("click", () => {
      panel.innerHTML = `
        <div class="plaga-editor">
          <input id="tp-n-nombre" placeholder="Nombre de la plaga" />
          <select id="tp-n-grupo">${opcionesGrupo("rastrera")}</select>
          <input id="tp-n-icono" placeholder="Icono 🐜" style="max-width:90px" />
          <button type="button" class="btn btn-sm btn-primary" id="tp-n-ok">Agregar</button>
          <button type="button" class="btn btn-sm" id="tp-n-no">Cancelar</button>
        </div>`;
      panel.querySelector("#tp-n-nombre").focus();
      panel.querySelector("#tp-n-no").addEventListener("click", () => { panel.innerHTML = ""; });
      panel.querySelector("#tp-n-ok").addEventListener("click", async (ev) => {
        const nombre = panel.querySelector("#tp-n-nombre").value.trim();
        if (!nombre) return toast("Escribe el nombre de la plaga", true);
        ev.target.disabled = true;
        try {
          const p = await asegurarPlaga({
            nombre,
            grupo: panel.querySelector("#tp-n-grupo").value,
            icono: panel.querySelector("#tp-n-icono").value.trim(),
          }, await traerCatalogo());
          recordarMarcadas(overlay);
          sumarAlTipo(p);
          repintarPlagas(overlay);
          panel.innerHTML = "";
          toast(`${p.nombre} agregada y marcada`);
        } catch (e) { toast(e.message, true); ev.target.disabled = false; }
      });
    });

    // Elegir varias de la lista sugerida
    overlay.querySelector("#tp-plaga-lista").addEventListener("click", async () => {
      const yaEstan = new Set(cfg.plagas.map((p) => normalizarPlaga(p.nombre)));
      const faltan = PLAGAS_SUGERIDAS.filter(([n]) => !yaEstan.has(normalizarPlaga(n)));
      if (!faltan.length) { panel.innerHTML = `<p class="text-muted">Ya tienes todas las plagas de la lista. Usa “+ Nueva plaga” para otra.</p>`; return; }
      panel.innerHTML = `
        <div class="plaga-sugeridas">
          <p class="text-muted" style="margin:0 0 8px">Marca las que quieras agregar al catálogo. Quedan marcadas también en este tipo.</p>
          ${Object.keys(GRUPO_PLAGA).map((g) => {
            const lista = faltan.filter((x) => x[1] === g);
            return lista.length ? `<h5>${GRUPO_PLAGA[g]}</h5><div class="plaga-sug-grid">${lista.map(([n, , ic]) => `
              <label class="campo-check"><input type="checkbox" data-sugerida="${esc(n)}" /> ${esc(ic)} ${esc(n)}</label>`).join("")}</div>` : "";
          }).join("")}
          <div style="display:flex;gap:8px;margin-top:10px">
            <button type="button" class="btn btn-sm btn-primary" id="tp-s-ok">Agregar las marcadas</button>
            <button type="button" class="btn btn-sm" id="tp-s-no">Cerrar</button>
          </div>
        </div>`;
      panel.querySelector("#tp-s-no").addEventListener("click", () => { panel.innerHTML = ""; });
      panel.querySelector("#tp-s-ok").addEventListener("click", async (ev) => {
        const elegidas = [...panel.querySelectorAll("[data-sugerida]")].filter((c) => c.checked).map((c) => c.dataset.sugerida);
        if (!elegidas.length) return toast("Marca al menos una plaga", true);
        ev.target.disabled = true;
        try {
          const catalogo = await traerCatalogo();
          recordarMarcadas(overlay);
          for (const n of elegidas) {
            const [nombre, grupo, icono] = PLAGAS_SUGERIDAS.find((x) => x[0] === n);
            sumarAlTipo(await asegurarPlaga({ nombre, grupo, icono }, catalogo));
          }
          repintarPlagas(overlay);
          panel.innerHTML = "";
          toast(`${elegidas.length} plaga(s) agregada(s). Toca Guardar para dejarlas en este tipo.`);
        } catch (e) { toast(e.message, true); ev.target.disabled = false; }
      });
    });

    // Editar nombre, grupo e icono de una plaga
    overlay.querySelector("#tp-plagas").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-editar-plaga]");
      if (!b) return;
      const p = cfg.plagas.find((x) => String(x.id) === b.dataset.editarPlaga);
      if (!p) return;
      recordarMarcadas(overlay);
      const fila = overlay.querySelector(`[data-fila-plaga="${CSS.escape(String(p.id))}"]`);
      fila.innerHTML = `
        <div class="plaga-editor">
          <input data-e="nombre" value="${esc(p.nombre)}" />
          <select data-e="grupo">${opcionesGrupo(p.grupo)}</select>
          <input data-e="icono" value="${esc(p.icono || "")}" style="max-width:70px" />
          <button type="button" class="btn btn-sm btn-primary" data-e="ok">✓</button>
          <button type="button" class="btn btn-sm" data-e="no">✕</button>
        </div>`;
      fila.querySelector('[data-e="nombre"]').focus();
      fila.querySelector('[data-e="no"]').addEventListener("click", () => repintarPlagas(overlay));
      fila.querySelector('[data-e="ok"]').addEventListener("click", async (e2) => {
        const nombre = fila.querySelector('[data-e="nombre"]').value.trim();
        if (!nombre) return toast("El nombre no puede quedar vacío", true);
        e2.target.disabled = true;
        try {
          const act = await patch(`/plagas/catalogo/${p.id}`, {
            nombre,
            grupo: fila.querySelector('[data-e="grupo"]').value,
            icono: fila.querySelector('[data-e="icono"]').value.trim() || null,
          });
          Object.assign(p, { nombre: act.nombre, grupo: act.grupo, icono: act.icono });
          if (catalogoCompleto) Object.assign(catalogoCompleto.find((x) => x.id === p.id) || {}, act);
          overlay.querySelector("#tp-plagas").innerHTML = gridPlagas();
          toast("Plaga actualizada");
        } catch (e) { toast(e.message, true); e2.target.disabled = false; }
      });
    });
  };

  openModal({
    title: esNuevo ? "Nuevo tipo de punto" : `Editar: ${tipo.nombre}`,
    large: !esNuevo,
    bodyHTML:
      campo("Nombre", `<input name="nombre" required value="${esc(tipo?.nombre || "")}" />`) +
      campo("Código interno", `<input name="codigo" required value="${esc(tipo?.codigo || "")}" ${tipo ? "readonly" : ""} />`,
        tipo ? "El código no se cambia: los puntos existentes lo usan." : "Sin espacios ni tildes: cebadero_roedor") +
      campo("Prefijo para códigos nuevos", `<input name="prefijo_codigo" value="${esc(tipo?.prefijo_codigo || "")}" placeholder="CR" />`) +
      campo("Icono", `<input name="icono" value="${esc(tipo?.icono || "")}" placeholder="🐀" />`) +
      campo("Frecuencia por defecto", `<select name="frecuencia_default">${opcionesFrecuencia(tipo?.frecuencia_default || "mensual")}</select>`) +
      `<label class="campo-check"><input type="checkbox" name="requiere_foto" ${tipo?.requiere_foto ? "checked" : ""} /> Exigir foto en cada inspección</label>` +
      bloqueEstrategias() +
      bloquePlagas() +
      (esNuevo
        ? `<p class="text-muted" style="margin-top:14px">
             Al guardarlo se abre de nuevo para que elijas sus estrategias y sus
             plagas. Un tipo nuevo no hereda las de ningún otro.
           </p>`
        : ""),
    onMount: (overlay) => montarPlagas(overlay),
    async onSubmit(fd, overlay) {
      const cuerpo = {
        nombre: (fd.get("nombre") || "").trim(),
        prefijo_codigo: (fd.get("prefijo_codigo") || "").trim().toUpperCase() || null,
        icono: (fd.get("icono") || "").trim() || null,
        frecuencia_default: fd.get("frecuencia_default"),
        requiere_foto: (fd.get("requiere_foto") === "on"),
      };

      if (esNuevo) {
        const creado = await post("/puntos/tipos", { ...cuerpo, codigo: (fd.get("codigo") || "").trim().toLowerCase() });
        closeModal();
        toast("Tipo creado. Ahora elige qué lleva.");
        onSaved?.();
        // Se vuelve a abrir ya con sus listas: crear un tipo y dejarlo sin
        // estrategias ni plagas es dejarlo mudo en la app del técnico.
        return modalTipoPunto(creado, onSaved);
      }

      await put(`/puntos/tipos/${tipo.id}`, cuerpo);

      if (cfg) {
        const marcados = (attr) =>
          [...overlay.querySelectorAll(`[data-${attr}]`)]
            .filter((c) => c.checked)
            .map((c) => c.dataset[attr]);
        await put(`/puntos/tipos/${tipo.id}/config`, {
          estrategias: marcados("estrategia"),
          plagas: marcados("plaga"),
        });
      }

      closeModal();
      toast("Tipo guardado");
      onSaved?.();
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════
// ÁREAS
// ═════════════════════════════════════════════════════════════════════════
function modalArea(sitioId, area, onSaved) {
  const esNueva = !area;
  openModal({
    title: esNueva ? "Nueva área" : `Editar área`,
    bodyHTML:
      campo("Nombre", `<input name="nombre" required value="${esc(area?.nombre || "")}" />`,
        "Aquí se corrigen los nombres que vinieron mal del sistema anterior.") +
      campo("Código", `<input name="codigo" value="${esc(area?.codigo || "")}" placeholder="COC" />`,
        "Se usa como prefijo al generar códigos de puntos en masa.") +
      campo("Tipo de área",
        `<select name="agrupacion">
           <option value="">Área normal</option>
           ${Object.entries(AGRUPACION_INFO).filter(([k]) => k !== "otro").map(([k, v]) =>
             `<option value="${k}"${area?.agrupacion === k ? " selected" : ""}>${v.ic} ${v.txt}</option>`).join("")}
         </select>`,
        "Para hoteles con habitaciones por bloques o villas (Catalonia Bayahibe, Royal…). Se ve en el panel, en el portal del hotel y en la app del técnico.") +
      campo("Nivel / planta física", `<input name="nivel" value="${esc(area?.nivel || "")}" placeholder="Piso 3" />`) +
      campo("Descripción", `<textarea name="descripcion" rows="2">${esc(area?.descripcion || "")}</textarea>`) +
      (esNueva
        ? ""
        : `<button type="button" class="btn btn-danger" id="area-eliminar" style="margin-top:6px">
             Eliminar esta área
           </button>`),
    onMount() {
      $("#area-eliminar")?.addEventListener("click", () => eliminarArea(area, onSaved));
    },
    async onSubmit(fd) {
      const cuerpo = {
        nombre: (fd.get("nombre") || "").trim(),
        codigo: (fd.get("codigo") || "").trim().toUpperCase() || null,
        nivel: (fd.get("nivel") || "").trim() || null,
        descripcion: (fd.get("descripcion") || "").trim() || null,
        // Solo si se eligió (o había uno): así se puede editar áreas aunque la
        // migración 40 no se haya corrido todavía.
        ...(fd.get("agrupacion") || area?.agrupacion ? { agrupacion: fd.get("agrupacion") || null } : {}),
      };
      try {
        if (esNueva) await post(`/sitios/${sitioId}/areas`, cuerpo);
        else await put(`/sitios/areas/${area.id}`, cuerpo);
      } catch (e) {
        if (/agrupacion/.test(e.message)) throw new Error("Falta correr supabase/40_bloques_villas.sql en Supabase para guardar el tipo de área.");
        throw e;
      }
      closeModal();
      toast("Área guardada");
      onSaved?.();
    },
  });
}

// Baja lógica: el área desaparece de la planta y sus puntos quedan "Sin área"
// (no se borran). Si lo que quieres es pasarlos a otra área, usa "Fusionar".
async function eliminarArea(area, onSaved) {
  const n = area.puntos_total || 0;
  if (!confirm(
    `¿Eliminar el área "${area.nombre}"?\n\n` +
    (n
      ? `Tiene ${n} punto(s) de control. No se borran: quedan "Sin área". ` +
        `Si prefieres pasarlos a otra área, cancela y usa "Fusionar duplicadas" o "Mover puntos".`
      : `No tiene puntos de control.`)
  )) return;

  try {
    const r = await del(`/sitios/areas/${area.id}`);
    closeModal();
    toast(r?.puntos_sin_area ? `Área eliminada · ${r.puntos_sin_area} punto(s) quedaron sin área` : "Área eliminada");
    onSaved?.();
  } catch (e) {
    toast(e.message, true);
  }
}

// ═════════════════════════════════════════════════════════════════════════
// PUNTOS DE CONTROL
// ═════════════════════════════════════════════════════════════════════════
async function modalPunto(sitioId, punto, areas, tipos, onSaved) {
  const esNuevo = !punto;
  // Se cargan antes de pintar: el <select> de estrategia se arma con ellas.
  await estrategiasLista().catch(() => []);
  openModal({
    title: esNuevo ? "Nuevo punto de control" : `Editar ${punto.codigo_visible}`,
    large: true,
    bodyHTML:
      campo("Tipo", `<select name="tipo_punto_id" required>${opciones(tipos, punto?.tipo_punto_id, (t) => t.id, (t) => `${t.icono || ""} ${t.nombre}`)}</select>`) +
      campo("Área", `<select name="area_id"><option value="">Sin área</option>${opciones(areas, punto?.area_id, (a) => a.id, (a) => a.nombre)}</select>`) +
      campo("Código visible", `<input name="codigo_visible" value="${esc(punto?.codigo_visible || "")}" placeholder="Se genera solo si lo dejas vacío" />`,
        "Habitaciones: si lo dejas vacío queda H + número de habitación (H1001).") +
      campo("Nombre / referencia", `<input name="nombre" value="${esc(punto?.nombre || "")}" placeholder="Cebadero pasillo cocina" />`) +
      campo("Ubicación", `<input name="ubicacion_descripcion" value="${esc(punto?.ubicacion_descripcion || "")}" placeholder="Detrás de la nevera industrial" />`) +
      campo("Número de habitación", `<input name="numero_habitacion" value="${esc(punto?.numero_habitacion || "")}" />`,
        "Solo si el tipo es Habitación.") +
      campo("Piso", `<input name="piso" value="${esc(punto?.piso || "")}" placeholder="1, 2, 3…" />`,
        "Para habitaciones en bloques o villas: así se agrupan por piso.") +
      campo("Frecuencia", `<select name="frecuencia">${opcionesFrecuencia(punto?.frecuencia)}</select>`) +
      campo("Estrategia",
        `<select name="estrategia_id">
           <option value="">Sin estrategia</option>
           ${opciones(ESTRATEGIAS_CACHE || [], punto?.estrategia_id, (e) => e.id, (e) => e.nombre)}
         </select>`,
        "Decide qué preguntas ve el técnico al escanear este punto.") +
      (esNuevo
        ? campo("Etiqueta QR ya impresa", `<input name="qr_token" placeholder="C205050474718" />`,
            "Déjalo vacío para que el sistema genere un QR nuevo. Si pegas una etiqueta de las que ya tienes impresas, escribe su código aquí.")
        : `<div class="campo"><span>Etiqueta QR</span><code class="qr-fijo">${esc(punto.qr_token)}</code>
             <small class="ayuda">El QR no se puede cambiar. Si la etiqueta se dañó, desactiva el punto y crea otro.</small></div>
           <div id="punto-etiquetas"></div>
           <button type="button" class="btn btn-danger" id="punto-baja" style="margin-top:6px">
             Dar de baja este punto
           </button>
           ${esAdminPanel()
             ? `<button type="button" class="btn btn-danger" id="punto-eliminar" style="margin-top:6px;margin-left:6px">
                  Eliminar definitivamente
                </button>`
             : ""}`),
    onMount() {
      $("#punto-baja")?.addEventListener("click", () => darDeBajaPunto(punto, onSaved));
      $("#punto-eliminar")?.addEventListener("click", () => eliminarPuntoDefinitivo(punto, onSaved));
      if (!esNuevo && typeof pintarEtiquetasPunto === "function") pintarEtiquetasPunto($("#punto-etiquetas"), punto);
    },
    async onSubmit(fd) {
      const cuerpo = {
        sitio_id: sitioId,
        tipo_punto_id: fd.get("tipo_punto_id"),
        area_id: fd.get("area_id") || null,
        codigo_visible: (fd.get("codigo_visible") || "").trim() || undefined,
        nombre: (fd.get("nombre") || "").trim() || null,
        ubicacion_descripcion: (fd.get("ubicacion_descripcion") || "").trim() || null,
        numero_habitacion: (fd.get("numero_habitacion") || "").trim() || null,
        frecuencia: fd.get("frecuencia"),
        ...((fd.get("piso") || "").trim() || punto?.piso ? { piso: (fd.get("piso") || "").trim() || null } : {}),
        estrategia_id: fd.get("estrategia_id") || null,
      };
      if (esNuevo) {
        const qr = (fd.get("qr_token") || "").trim();
        if (qr) cuerpo.qr_token = qr;
        const r = await post("/puntos", cuerpo);
        if (r?.reactivado) {
          closeModal();
          toast(`${r.codigo_visible} estaba dado de baja: se reactivó con estos datos (conserva su historial y su QR)`);
          onSaved?.();
          return;
        }
      } else {
        delete cuerpo.sitio_id;
        await put(`/puntos/${punto.id}`, cuerpo);
      }
      closeModal();
      toast("Punto guardado");
      onSaved?.();
    },
  });
}

function modalPuntosMasivo(sitioId, areas, tipos, onSaved) {
  openModal({
    title: "Crear puntos en masa",
    bodyHTML:
      `<p class="text-muted">Genera varios puntos numerados de un mismo tipo dentro de un área.
       Cada uno recibe su propio QR nuevo, listo para imprimir.</p>` +
      campo("Tipo", `<select name="tipo_punto_id" required>${opciones(tipos, null, (t) => t.id, (t) => `${t.icono || ""} ${t.nombre}`)}</select>`) +
      campo("Área", `<select name="area_id"><option value="">Sin área</option>${opciones(areas, null, (a) => a.id, (a) => a.nombre)}</select>`) +
      campo("Cantidad", `<input name="cantidad" type="number" min="1" max="1000" value="10" required />`) +
      campo("Numerar desde", `<input name="desde" type="number" min="1" value="1" />`) +
      campo("Prefijo del código", `<input name="prefijo" placeholder="Habitaciones: H · lo demás: el del área o del tipo" />`) +
      campo("Formato del código",
        `<select name="formato">
           <option value="">Automático (habitaciones pegado, lo demás con guion)</option>
           <option value="pegado">Pegado: H1001</option>
           <option value="guion">Con guion: H1-001</option>
         </select>`) +
      campo("Cifras del número", `<input name="digitos" type="number" min="1" max="6" value="3" />`,
        "Con prefijo H1 y 3 cifras: H1001, H1002… · Con prefijo H, desde 1001 y 4 cifras: H1001, H1002…") +
      `<p class="text-muted" id="pm-ejemplo" style="font-weight:600"></p>` +
      campo("Frecuencia", `<select name="frecuencia">${opcionesFrecuencia("mensual")}</select>`),
    submitLabel: "Crear",
    onMount(overlay) {
      // Muestra cómo van a quedar los códigos antes de crearlos
      const ejemplo = () => {
        const f = (n) => overlay.querySelector(`[name="${n}"]`);
        const tipo = tipos.find((t) => t.id === f("tipo_punto_id").value);
        const esHab = tipo?.codigo === "habitacion";
        const area = areas.find((a) => a.id === f("area_id").value);
        const pre = f("prefijo").value.trim() || (esHab ? "H" : area?.codigo || tipo?.prefijo_codigo || "PC");
        const pegado = f("formato").value ? f("formato").value === "pegado" : esHab;
        const cifras = Math.max(1, Math.min(Number(f("digitos").value) || 3, 6));
        const desde = Number(f("desde").value) || 1;
        const cod = (n) => (pegado ? `${pre}${String(n).padStart(cifras, "0")}` : `${pre}-${String(n).padStart(cifras, "0")}`);
        const cant = Number(f("cantidad").value) || 1;
        overlay.querySelector("#pm-ejemplo").textContent =
          `Quedarán así: ${cod(desde)}, ${cod(desde + 1)}${cant > 2 ? ` … ${cod(desde + cant - 1)}` : ""}`;
      };
      overlay.addEventListener("input", ejemplo);
      overlay.addEventListener("change", ejemplo);
      ejemplo();
    },
    async onSubmit(fd) {
      const r = await post("/puntos/masivo", {
        formato: fd.get("formato") || undefined,
        digitos: Number(fd.get("digitos")) || 3,
        sitio_id: sitioId,
        tipo_punto_id: fd.get("tipo_punto_id"),
        area_id: fd.get("area_id") || null,
        cantidad: Number(fd.get("cantidad")),
        desde: Number(fd.get("desde")) || 1,
        prefijo: (fd.get("prefijo") || "").trim() || undefined,
        frecuencia: fd.get("frecuencia"),
      });
      closeModal();
      toast(`${r.creados} puntos creados${r.reactivados ? ` · ${r.reactivados} reactivados (estaban dados de baja)` : ""}${r.ya_existian?.length ? ` · ${r.ya_existian.length} ya existían: ${r.ya_existian.slice(0, 8).join(", ")}${r.ya_existian.length > 8 ? "…" : ""}` : ""}`);
      onSaved?.();
    },
  });
}

// Crear por áreas: marcas uno o varios tipos y una o varias áreas (o todas) y
// se crea un punto SEPARADO por cada combinación área × tipo, cada uno con su QR.
function modalPuntosPorAreas(sitioId, areas, tipos, onSaved) {
  if (!areas.length) return toast("Esta planta todavía no tiene áreas. Créalas primero en la pestaña Áreas.", true);
  const cuenta = (overlay) => {
    const nT = overlay.querySelectorAll("[data-pa-tipo]:checked").length;
    const nA = overlay.querySelectorAll("[data-pa-area]:checked").length;
    const c = Math.max(1, Number(overlay.querySelector('[name="cantidad"]').value) || 1);
    overlay.querySelector("#pa-total").textContent = nT && nA
      ? `Se crearán ${nT * nA * c} punto(s): ${nT} tipo(s) × ${nA} área(s)${c > 1 ? ` × ${c}` : ""}.`
      : "Marca al menos un tipo y un área.";
  };
  openModal({
    title: "Crear puntos por áreas",
    large: true,
    submitLabel: "Crear puntos",
    bodyHTML: `
      <p class="text-muted">Cada combinación de área y tipo se crea como un punto de control aparte, con su propio QR.
        El código toma el código del área y el prefijo del tipo (ej. COC-CR-001) y sigue la numeración que ya exista.</p>
      <div class="form-grid">
        <div class="form-group">
          <label>Tipos de control</label>
          <div class="pa-lista">${tipos.map((t) => `
            <label class="campo-check"><input type="checkbox" data-pa-tipo="${esc(t.id)}" /> ${esc(t.icono || "")} ${esc(t.nombre)}</label>`).join("")}</div>
        </div>
        <div class="form-group">
          <label>Áreas <button type="button" class="btn btn-sm" id="pa-todas" style="margin-left:8px">Todas</button>
            <button type="button" class="btn btn-sm" id="pa-ninguna">Ninguna</button></label>
          <div class="pa-lista">${areas.map((a) => `
            <label class="campo-check"><input type="checkbox" data-pa-area="${esc(a.id)}" /> ${esc(a.nombre)}${a.codigo ? ` <small class="text-muted">(${esc(a.codigo)})</small>` : ""}</label>`).join("")}</div>
        </div>
        <div class="form-group"><label>Puntos por área y tipo</label><input name="cantidad" type="number" min="1" max="200" value="1" /></div>
        <div class="form-group"><label>Frecuencia</label><select name="frecuencia"><option value="">La del tipo</option>${opcionesFrecuencia("")}</select></div>
      </div>
      <p id="pa-total" class="text-muted" style="font-weight:600"></p>`,
    onMount(overlay) {
      overlay.querySelector("#pa-todas").addEventListener("click", () => { overlay.querySelectorAll("[data-pa-area]").forEach((c) => (c.checked = true)); cuenta(overlay); });
      overlay.querySelector("#pa-ninguna").addEventListener("click", () => { overlay.querySelectorAll("[data-pa-area]").forEach((c) => (c.checked = false)); cuenta(overlay); });
      overlay.addEventListener("change", () => cuenta(overlay));
      overlay.addEventListener("input", () => cuenta(overlay));
      cuenta(overlay);
    },
    async onSubmit(fd, overlay) {
      const tiposSel = [...overlay.querySelectorAll("[data-pa-tipo]:checked")].map((c) => c.dataset.paTipo);
      const areasSel = [...overlay.querySelectorAll("[data-pa-area]:checked")].map((c) => c.dataset.paArea);
      if (!tiposSel.length || !areasSel.length) throw new Error("Marca al menos un tipo y un área");
      const total = tiposSel.length * areasSel.length * (Number(fd.get("cantidad")) || 1);
      if (total > 50 && !confirm(`Se van a crear ${total} puntos de control. ¿Seguir?`)) {
        overlay.querySelector("#asa-modal-submit").disabled = false;
        return;
      }
      const r = await post("/puntos/masivo-areas", {
        sitio_id: sitioId,
        tipos: tiposSel,
        areas: areasSel,
        cantidad: Number(fd.get("cantidad")) || 1,
        frecuencia: fd.get("frecuencia") || undefined,
      });
      closeModal();
      toast(`${r.creados} punto(s) creados en ${r.areas} área(s)`);
      onSaved?.();
    },
  });
}

// Importación desde Excel, con pasada en seco antes de escribir nada
function modalImportarPuntos(sitioId, onSaved) {
  openModal({
    title: "Importar puntos desde Excel",
    large: true,
    bodyHTML:
      `<p class="text-muted">
         Reconoce las columnas del export del sistema anterior (CÓDIGO, ESTRATEGIA,
         ÁREA, CONTRATO, CODIGO QR) y también hojas armadas a mano. <strong>Los QR ya
         impresos se conservan tal cual</strong>: la columna CODIGO QR se respeta.
       </p>
       <p class="text-muted">
         <strong>Habitaciones por villas o bloques:</strong> sube la hoja del hotel como
         esté (la sábana con "Villa Azua 1er piso" arriba de cada lista, una pestaña por
         villa, o una columna Villa / Bloque). Se leen todas las pestañas y el piso sale
         del título o del número de la habitación.
       </p>` +
      campo("Archivo (.xlsx o .csv)", `<input name="archivo" type="file" accept=".xlsx,.xls,.csv" required />`) +
      campo("Hoja", `<input name="hoja" placeholder="Todas / la primera, si lo dejas vacío" />`) +
      campo("Prefijo a recortar de las áreas", `<input name="prefijo_area" placeholder="Iberostar Coral Bavaro" />`,
        "El export repite el nombre del hotel en cada área. Si lo pones aquí, se recorta.") +
      `<div id="previsualizacion"></div>`,
    submitLabel: "Revisar",
    async onSubmit(fd) {
      const file = fd.get("archivo");
      if (!file) throw new Error("Elige un archivo");
      const base = await leerBase64(file);
      const cuerpo = {
        sitio_id: sitioId,
        archivo_base64: base,
        hoja: (fd.get("hoja") || "").trim() || undefined,
        prefijo_area: (fd.get("prefijo_area") || "").trim() || undefined,
      };

      const boton = $("#asa-modal-submit");
      const previa = $("#previsualizacion");
      // Lo que se eligió en la vista previa: área del Excel → área de la planta
      const mapaElegido = () => {
        const m = {};
        previa.querySelectorAll("[data-area-excel]").forEach((sel) => { m[sel.dataset.areaExcel] = sel.value; });
        return m;
      };

      // Primera pasada: simular. Segunda: confirmar.
      if (boton.dataset.confirmar !== "si") {
        const r = await post("/puntos/importar", { ...cuerpo, simular: true });
        const avisos = r.advertencias || r.errores || [];
        const mapeo = r.areas_mapeo || [];
        const etiqueta = { igual: "mismo nombre", parecida: "nombre parecido: revísala", elegida: "elegida", nueva: "se creará nueva" };
        previa.innerHTML = `
          <div class="resumen-import">
            ${r.formato === "sabana" ? `<div>📄 Leído como hoja de habitaciones por villa / bloque${r.hojas_leidas?.length ? ` (${r.hojas_leidas.length} pestaña${r.hojas_leidas.length === 1 ? "" : "s"}: ${esc(r.hojas_leidas.join(", "))})` : ""}</div>` : ""}
            <div><strong>${r.puntos_a_crear ?? r.puntos_nuevos ?? 0}</strong> puntos se crearían</div>
            ${r.puntos_a_actualizar ? `<div><strong>${r.puntos_a_actualizar}</strong> ya existen: se les asigna el área (bloque / villa) y el piso, sin duplicarlos</div>` : ""}
            <div><strong>${r.qr_conservados ?? 0}</strong> QR impresos se conservarían</div>
            <div><strong>${mapeo.filter((a) => a.area_id).length}</strong> áreas reconocidas · <strong>${mapeo.filter((a) => !a.area_id).length}</strong> áreas nuevas</div>
            <div><strong>${(r.estrategias_nuevas || []).length}</strong> estrategias nuevas${(r.estrategias_nuevas || []).length ? `: ${esc(r.estrategias_nuevas.join(", "))}` : ""}</div>
            ${
              avisos.length
                ? `<div class="form-error" style="display:block;margin-top:10px">
                     ${avisos.length} aviso(s):<br>
                     ${avisos.slice(0, 12).map((e) => `${e.linea && e.linea !== "-" ? `línea ${e.linea}: ` : "• "}${esc(e.mensaje)}`).join("<br>")}
                     ${avisos.length > 12 ? `<br>… y ${avisos.length - 12} más` : ""}
                   </div>`
                : `<div class="estado-chip hecho" style="margin-top:10px">Sin errores</div>`
            }
          </div>
          ${mapeo.length ? `
            <h4 style="margin:14px 0 6px">Áreas del Excel → áreas de la planta</h4>
            <p class="text-muted" style="margin:0 0 8px">Cámbiala si no es la correcta. "Crear área nueva" la agrega a la planta con el nombre del Excel.</p>
            <div style="max-height:340px;overflow:auto">
              <table class="data"><thead><tr><th>En el Excel</th><th>Puntos</th><th>Irá al área</th></tr></thead><tbody>
                ${mapeo.map((a) => `
                  <tr>
                    <td>${esc(a.excel)}<div class="text-muted" style="font-size:12px">${etiqueta[a.como] || ""}</div></td>
                    <td>${a.puntos}</td>
                    <td><select data-area-excel="${esc(a.excel)}">
                      <option value="nueva"${a.area_id ? "" : " selected"}>➕ Crear área nueva</option>
                      ${(r.areas_existentes || []).map((x) => `<option value="${x.id}"${x.id === a.area_id ? " selected" : ""}>${esc(x.nombre)}</option>`).join("")}
                    </select></td>
                  </tr>`).join("")}
              </tbody></table>
            </div>` : ""}`;
        boton.dataset.confirmar = "si";
        boton.textContent = "Confirmar importación";
        boton.disabled = false;
        return;   // el modal sigue abierto para que revise antes de confirmar
      }

      const r = await post("/puntos/importar", { ...cuerpo, mapa_areas: mapaElegido() });
      closeModal();
      toast(`${r.creados ?? r.puntos_nuevos ?? 0} puntos importados${r.actualizados ? ` · ${r.actualizados} actualizados` : ""}`);
      onSaved?.();
    },
  });
}

function modalFrecuenciaMasiva(sitioId, areas, tipos, onSaved) {
  openModal({
    title: "Cambiar frecuencia en masa",
    bodyHTML:
      `<p class="text-muted">Aplica una frecuencia a todos los puntos que cumplan el filtro.</p>` +
      campo("Área", `<select name="area_id"><option value="">Todas</option>${opciones(areas, null, (a) => a.id, (a) => a.nombre)}</select>`) +
      campo("Tipo", `<select name="tipo_codigo"><option value="">Todos</option>${opciones(tipos, null, (t) => t.codigo, (t) => t.nombre)}</select>`) +
      campo("Nueva frecuencia", `<select name="frecuencia">${opcionesFrecuencia("mensual")}</select>`),
    submitLabel: "Aplicar",
    async onSubmit(fd) {
      const r = await patch("/puntos/frecuencia", {
        sitio_id: sitioId,
        area_id: fd.get("area_id") || undefined,
        tipo_codigo: fd.get("tipo_codigo") || undefined,
        frecuencia: fd.get("frecuencia"),
      });
      closeModal();
      toast(`${r.actualizados} puntos actualizados`);
      onSaved?.();
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════
// ETIQUETAS QR IMPRIMIBLES
//
// Se abre una hoja lista para imprimir y el navegador la guarda como PDF
// ("Destino → Guardar como PDF"). El QR se dibuja en SVG con la librería
// vendorizada en vendor/qrcode.js, así que no depende de internet ni de
// ningún servicio externo.
// ═════════════════════════════════════════════════════════════════════════
// Antes de imprimir se eligen los tipos de punto: imprimir las 600 etiquetas
// de un hotel para reponer solo las de los cebaderos es papel tirado.
function elegirTiposEtiquetas(sitioId, areaId, tipos, tipoPreferido) {
  if (!tipos?.length) return imprimirEtiquetas(sitioId, areaId);
  openModal({
    title: "Imprimir etiquetas QR",
    submitLabel: "Imprimir",
    bodyHTML: `
      <p class="text-muted">Marca los tipos de punto cuyas etiquetas quieres imprimir${areaId ? " (solo del área elegida en el filtro)" : ""}.</p>
      <div style="display:flex;gap:8px;margin-bottom:8px">
        <button type="button" class="btn btn-sm" id="et-todos">Marcar todos</button>
        <button type="button" class="btn btn-sm" id="et-ninguno">Quitar todos</button>
      </div>
      ${tipos.map((t) => `
        <label class="campo-check lista-check">
          <input type="checkbox" data-tipo-et="${esc(t.codigo)}" ${!tipoPreferido || tipoPreferido === t.codigo ? "checked" : ""} />
          <span>${esc(t.icono || "")} <strong>${esc(t.nombre || t.codigo)}</strong>${t.total != null ? ` <small>· ${t.total} punto(s)</small>` : ""}</span>
        </label>`).join("")}`,
    onMount(overlay) {
      const marcar = (v) => overlay.querySelectorAll("[data-tipo-et]").forEach((c) => { c.checked = v; });
      overlay.querySelector("#et-todos").addEventListener("click", () => marcar(true));
      overlay.querySelector("#et-ninguno").addEventListener("click", () => marcar(false));
    },
    async onSubmit(fd, overlay) {
      const todas = [...overlay.querySelectorAll("[data-tipo-et]")];
      const marcados = todas.filter((c) => c.checked).map((c) => c.dataset.tipoEt);
      if (!marcados.length) throw new Error("Marca al menos un tipo de punto");
      closeModal();
      await imprimirEtiquetas(sitioId, areaId, marcados.length === todas.length ? null : marcados);
    },
  });
}

async function imprimirEtiquetas(sitioId, areaId, tipos = null) {
  if (typeof qrcode !== "function") {
    toast("No se cargó el generador de QR (vendor/qrcode.js).", true);
    return;
  }

  const qs = new URLSearchParams({ sitio_id: sitioId });
  if (areaId) qs.set("area_id", areaId);
  if (tipos?.length) qs.set("tipos", tipos.join(","));
  const r = await get(`/puntos/etiquetas/imprimir?${qs}`);

  if (!r.total) {
    toast("No hay puntos para imprimir con ese filtro", true);
    return;
  }

  // El QR se genera AQUÍ, en la página del panel, y se escribe ya dibujado en
  // la ventana de impresión. Se intentó cargar la librería dentro de esa
  // ventana con un <script src>, pero una ventana abierta con about:blank no
  // ejecuta scripts externos de forma confiable.
  const svgDe = (texto) => {
    const q = qrcode(0, "M");
    q.addData(texto);
    q.make();
    return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
  };

  const etiquetas = r.etiquetas
    .map(
      (e) => `
      <div class="etq">
        <div class="qr">${svgDe(e.url_qr)}</div>
        <div class="cod">${esc(e.habitacion || e.codigo)}</div>
      </div>`
    )
    .join("");

  const ventana = window.open("", "_blank");
  if (!ventana) {
    toast("El navegador bloqueó la ventana. Permite las ventanas emergentes de este sitio.", true);
    return;
  }

  ventana.document.write(`<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8" />
<title>Etiquetas QR — ${esc(r.hotel)}</title>
<style>
  @page { size: letter; margin: 10mm; }
  body { font-family: -apple-system, "Segoe UI", Roboto, sans-serif; margin:0; padding:10mm; }
  h1 { font-size:14px; margin:0 0 10px; color:#24407C }
  /* Etiqueta chica y pegada: el QR con su código debajo, sin recuadro. 18 mm
     es lo mínimo que el celular del técnico lee sin acercarse demasiado. */
  .hoja { display:grid; grid-template-columns:repeat(auto-fill, 22mm); gap:2mm 1.5mm; justify-content:start; }
  .etq { display:flex; flex-direction:column; align-items:center; break-inside:avoid; page-break-inside:avoid; }
  .qr svg { width:18mm; height:18mm; display:block }
  .cod { font-weight:700; font-size:7.5pt; color:#000; margin-top:0.8mm; text-align:center;
         max-width:22mm; overflow-wrap:anywhere; line-height:1.1 }
  .aviso { background:#EAF0F8; border:1px solid #BAC9E1; padding:12px 14px;
           border-radius:6px; margin-bottom:14px; font-size:12.5px; color:#24407C;
           display:flex; align-items:center; justify-content:space-between; gap:14px }
  .aviso button { background:#32539C; color:#fff; border:none; border-radius:6px;
                  padding:9px 16px; font-size:13px; font-weight:700; cursor:pointer }
  @media print { .aviso { display:none } body { padding:0 } }
</style></head>
<body>
  <div class="aviso">
    <span><strong>${r.total} etiquetas — ${esc(r.hotel)}.</strong>
      En el diálogo de impresión elige <em>Destino → Guardar como PDF</em>.</span>
    <button onclick="window.print()">Imprimir / Guardar PDF</button>
  </div>
  <h1>${esc(r.hotel)} — etiquetas de puntos de control</h1>
  <div class="hoja">${etiquetas}</div>
</body></html>`);
  ventana.document.close();
}

// ═════════════════════════════════════════════════════════════════════════
// PLANTAS Y CLIENTES
// ═════════════════════════════════════════════════════════════════════════
// Los tipos que acepta la base (check de asa_sitios.tipo_sitio).
const TIPOS_SITIO = {
  hotel: "Hotel", restaurante: "Restaurante", comercial: "Comercial", industrial: "Industrial",
  alimentos: "Alimentos", residencial: "Residencial", apartamento: "Apartamento", casa: "Casa",
  gobierno: "Gobierno", otro: "Otro",
};

function modalPlanta(clientes, planta, onSaved) {
  const esNueva = !planta;
  const tipoActual = planta?.tipo_sitio || "hotel";
  // /clientes trae solo los activos: si el de la planta no está, se agrega para no mostrar otro
  if (planta?.cliente_id && !clientes.some((c) => c.id === planta.cliente_id)) {
    clientes = [{ id: planta.cliente_id, ...(planta.asa_clientes || { razon_social: "(cliente actual)" }) }, ...clientes];
  }
  openModal({
    title: esNueva ? "Nueva planta" : `Editar ${planta.nombre}`,
    large: true,
    bodyHTML:
      campo("Cliente", `<select name="cliente_id" required>
          ${opciones(clientes, planta?.cliente_id, (c) => c.id, (c) => c.razon_social || c.nombre_comercial || c.nombre_contacto)}
        </select>`, esNueva ? "" : "Puedes cambiarlo si la planta quedó con el cliente equivocado o cambió de dueño.") +
      campo("Nombre de la planta", `<input name="nombre" required value="${esc(planta?.nombre || "")}" />`) +
      campo("Dirección", `<input name="direccion" required value="${esc(planta?.direccion || "")}" />`) +
      campo("Tipo de planta", `<select name="tipo_sitio">
          ${Object.entries(TIPOS_SITIO).map(([k, v]) => `<option value="${k}"${k === tipoActual ? " selected" : ""}>${v}</option>`).join("")}
        </select>`) +
      campo("Código interno", `<input name="codigo" value="${esc(planta?.codigo || "")}" />`) +
      campo("Contacto de calidad del hotel", `<input name="contacto_calidad" value="${esc(planta?.contacto_calidad || "")}" />`) +
      campo("Teléfono de calidad", `<input name="telefono_calidad" value="${esc(planta?.telefono_calidad || "")}" />`) +
      campo("Correo de calidad", `<input name="email_calidad" type="email" value="${esc(planta?.email_calidad || "")}" />`,
        "A este correo se le puede dar acceso al portal del hotel."),
    async onSubmit(fd) {
      const cuerpo = {
        nombre: (fd.get("nombre") || "").trim(),
        direccion: (fd.get("direccion") || "").trim(),
        codigo: (fd.get("codigo") || "").trim() || null,
        contacto_calidad: (fd.get("contacto_calidad") || "").trim() || null,
        telefono_calidad: (fd.get("telefono_calidad") || "").trim() || null,
        email_calidad: (fd.get("email_calidad") || "").trim() || null,
        tipo_sitio: fd.get("tipo_sitio") || "hotel",
      };
      const clienteId = fd.get("cliente_id");
      if (esNueva) await post("/sitios", { ...cuerpo, cliente_id: clienteId });
      else {
        if (clienteId && clienteId !== planta.cliente_id) {
          const c = clientes.find((x) => x.id === clienteId);
          const nombre = c?.razon_social || c?.nombre_comercial || c?.nombre_contacto || "el cliente elegido";
          if (!confirm(`¿Pasar ${planta.nombre} a ${nombre}?\n\nSus áreas, puntos, servicios y reportes se quedan con la planta. Los contratos ya vinculados no cambian: revísalos si eran del cliente anterior.`)) return;
          cuerpo.cliente_id = clienteId;
        }
        await put(`/sitios/${planta.id}`, cuerpo);
      }
      closeModal();
      toast("Planta guardada");
      onSaved?.();
    },
  });
}

function modalEditarCliente(cliente, onSaved) {
  openModal({
    title: `Editar ${cliente.razon_social || cliente.nombre_contacto}`,
    large: true,
    bodyHTML:
      campo("Razón social", `<input name="razon_social" value="${esc(cliente.razon_social || "")}" />`) +
      campo("Nombre comercial", `<input name="nombre_comercial" value="${esc(cliente.nombre_comercial || "")}" />`) +
      campo("RNC / Cédula", `<input name="rnc_cedula" value="${esc(cliente.rnc_cedula || "")}" />`) +
      campo("Contacto", `<input name="nombre_contacto" required value="${esc(cliente.nombre_contacto || "")}" />`) +
      campo("Teléfono", `<input name="telefono" value="${esc(cliente.telefono || "")}" />`) +
      campo("Correo", `<input name="email" type="email" value="${esc(cliente.email || "")}" />`) +
      campo("Dirección", `<input name="direccion" value="${esc(cliente.direccion || "")}" />`),
    async onSubmit(fd) {
      await put(`/clientes/${cliente.id}`, {
        razon_social: (fd.get("razon_social") || "").trim() || null,
        nombre_comercial: (fd.get("nombre_comercial") || "").trim() || null,
        rnc_cedula: (fd.get("rnc_cedula") || "").trim() || null,
        nombre_contacto: (fd.get("nombre_contacto") || "").trim(),
        telefono: (fd.get("telefono") || "").trim() || null,
        email: (fd.get("email") || "").trim() || null,
        direccion: (fd.get("direccion") || "").trim() || null,
      });
      closeModal();
      toast("Cliente actualizado");
      onSaved?.();
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════
// HISTOGRAMA DEL DASHBOARD
//
// Barras apiladas en SVG, sin librerías: una barra por día, partida por nivel
// de actividad. Al lado, el avance de hoy (hecho contra pendiente).
// ═════════════════════════════════════════════════════════════════════════
const COLOR_SERIE = {
  ninguna: "#BAC9E1",
  bajo: "#609C63",
  medio: "#d97706",
  alto: "#dc2626",
};

async function pintarHistograma(destino) {
  destino.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>Actividad registrada</h2>
        <div class="actions">
          <select id="hist-por">
            <option value="actividad">Por nivel de actividad</option>
            <option value="tipo">Por tipo de punto</option>
            <option value="area">Por área</option>
          </select>
          <select id="hist-agrupar">
            <option value="dia">Por día</option>
            <option value="semana">Por semana</option>
            <option value="mes">Por mes</option>
          </select>
        </div>
      </div>
      <div id="hist-cuerpo"><div class="center-msg">Cargando…</div></div>
    </div>`;

  async function cargar() {
    const por = $("#hist-por").value;
    const agrupar = $("#hist-agrupar").value;
    const r = await get(`/reportes/histograma?por=${por}&agrupar=${agrupar}`);
    const cuerpo = $("#hist-cuerpo");

    if (!r.datos?.length) {
      cuerpo.innerHTML = `<div class="center-msg">
        Todavía no hay inspecciones registradas. El histograma se llena cuando
        los técnicos empiecen a escanear puntos.</div>`;
      return;
    }

    const maximo = Math.max(...r.datos.map((d) => d.total)) || 1;
    const series = r.series;
    const ancho = 100 / r.datos.length;

    cuerpo.innerHTML = `
      <div class="hist">
        ${r.datos
          .map((d, i) => {
            let acumulado = 0;
            const partes = series
              .map((s) => {
                const v = d[s] || 0;
                if (!v) return "";
                const alto = (v / maximo) * 100;
                const y = 100 - acumulado - alto;
                acumulado += alto;
                return `<rect x="${i * ancho + ancho * 0.15}" y="${y}"
                          width="${ancho * 0.7}" height="${alto}"
                          fill="${COLOR_SERIE[s] || "#4A6FB5"}"><title>${esc(s)}: ${v}</title></rect>`;
              })
              .join("");
            return partes;
          })
          .join("")
          .replace(/^/, `<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="hist-svg">`) + `</svg>`}
        <div class="hist-ejes">
          <span>${esc(r.datos[0].periodo)}</span>
          <span>${esc(r.datos[r.datos.length - 1].periodo)}</span>
        </div>
        <div class="hist-leyenda">
          ${series
            .map(
              (s) =>
                `<span class="serie"><i style="background:${COLOR_SERIE[s] || "#4A6FB5"}"></i>${esc(s)}</span>`
            )
            .join("")}
        </div>
      </div>`;
  }

  $("#hist-por").addEventListener("change", cargar);
  $("#hist-agrupar").addEventListener("change", cargar);
  await cargar();
}

// ═════════════════════════════════════════════════════════════════════════
// DASHBOARD
//
// Reemplaza al tablero genérico anterior. Fuera inventario y facturación
// (módulos congelados); dentro lo que se mira todos los días en control de
// plagas: qué se hizo hoy, qué plaga está subiendo, quién trabaja con menos
// incidencias y qué tan rápido se atiende una orden.
// ═════════════════════════════════════════════════════════════════════════
const ICONO_TENDENCIA = { sube: "▲", baja: "▼", estable: "=", nueva: "•" };
const CLASE_TENDENCIA = { sube: "sube", baja: "baja", estable: "estable", nueva: "nueva" };

async function tableroASA(content) {
  content.innerHTML = `
    <div class="toolbar">
      <select id="tab-dias">
        <option value="7">Últimos 7 días</option>
        <option value="30" selected>Últimos 30 días</option>
        <option value="90">Últimos 90 días</option>
      </select>
      <select id="tab-sitio"><option value="">Todas las plantas</option></select>
      <span class="toolbar-sep"></span>
      <button class="btn btn-primary btn-sm" id="tab-reporte">Generar reporte</button>
    </div>
    <div id="tab-cuerpo"><div class="center-msg">Cargando…</div></div>`;

  // El reporte de evidencia se pide desde aqui con la planta que este elegida
  // arriba: es el documento que se entrega en auditoria.
  $("#tab-reporte").addEventListener("click", () => modalReporte($("#tab-sitio").value || undefined));

  // El selector de planta es opcional: si falla, el tablero igual funciona
  // con todas las plantas juntas.
  get("/sitios")
    .then((ss) => {
      $("#tab-sitio").innerHTML =
        `<option value="">Todas las plantas</option>` +
        ss.map((s) => `<option value="${s.id}">${esc(s.nombre)}</option>`).join("");
    })
    .catch(() => {});

  async function cargar() {
    const dias = $("#tab-dias").value;
    const sitio = $("#tab-sitio").value;
    const cuerpo = $("#tab-cuerpo");
    cuerpo.innerHTML = `<div class="center-msg">Cargando…</div>`;

    const qs = new URLSearchParams({ dias });
    if (sitio) qs.set("sitio_id", sitio);

    const [t, ordenesAbiertas] = await Promise.all([
      get(`/reportes/tablero?${qs}`),
      get("/plagas/ordenes?estado=solicitada").catch(() => []),
    ]);

    const op = t.operacion;
    const ot = t.ordenes;

    cuerpo.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card g clicable" id="kpi-hoy" title="Ver las inspecciones de hoy" style="cursor:pointer">
          <div class="lbl">Inspecciones hoy</div>
          <div class="val">${op.inspecciones_hoy}</div>
          <div class="text-muted" style="font-size:12px;margin-top:2px">Toca para verlas →</div>
        </div>
        <div class="kpi-card ${op.cumplimiento_pct >= 90 ? "g" : op.cumplimiento_pct >= 75 ? "w" : "r"}">
          <div class="lbl">Cumplimiento de frecuencia</div>
          <div class="val">${op.cumplimiento_pct}%</div>
        </div>
        <div class="kpi-card ${op.puntos_vencidos ? "r" : "g"}">
          <div class="lbl">Puntos vencidos</div>
          <div class="val">${op.puntos_vencidos}</div>
        </div>
        <div class="kpi-card w">
          <div class="lbl">Órdenes por atender</div>
          <div class="val">${ordenesAbiertas.length || ot.abiertas}</div>
        </div>
        <div class="kpi-card ${ot.horas_mediana == null ? "" : ot.horas_mediana <= 24 ? "g" : "w"}">
          <div class="lbl">Respuesta a una orden</div>
          <div class="val">${ot.horas_mediana == null ? "—" : horasLegibles(ot.horas_mediana)}</div>
        </div>
      </div>

      <div class="dos-columnas">
        <div class="card">
          <div class="card-head"><h2>Plagas — qué está subiendo</h2></div>
          ${bloquePlagas(t.plagas)}
        </div>

        <div class="card">
          <div class="card-head"><h2>Técnicos — menos incidencias</h2></div>
          <input type="search" id="dash-buscar-tec" placeholder="🔍 Buscar técnico por nombre…" style="width:100%;margin-bottom:10px">
          <div id="dash-tecnicos">${bloqueTecnicos(t.tecnicos)}</div>
        </div>
      </div>

      <div class="dos-columnas">
        <div class="card">
          <div class="card-head"><h2>Frecuencia de operación</h2></div>
          ${bloqueOperacion(op)}
        </div>

        <div class="card">
          <div class="card-head"><h2>Rapidez de atención de órdenes</h2></div>
          ${bloqueOrdenes(ot)}
        </div>
      </div>

      <div id="dash-histograma"></div>`;

    // Inspecciones hoy: al tocar la tarjeta, la lista de lo que se hizo hoy
    $("#kpi-hoy").addEventListener("click", () =>
      modalInspeccionesTecnico({ tecnico_id: "todos", nombre: "todos los técnicos" }, dias, sitio, true));

    // Técnicos: buscar por nombre y, al tocar uno, todas sus inspecciones
    const sinTilde = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const enganchar = () => $$("#dash-tecnicos tr[data-id]").forEach((tr) => tr.addEventListener("click", () => {
      const tec = t.tecnicos.find((x) => (x.tecnico_id || "sin_asignar") === tr.dataset.id);
      if (tec) modalInspeccionesTecnico(tec, dias, sitio);
    }));
    enganchar();
    $("#dash-buscar-tec").addEventListener("input", (e) => {
      const q = sinTilde(e.target.value.trim());
      const lista = q ? t.tecnicos.filter((x) => sinTilde(x.nombre).includes(q)) : t.tecnicos;
      $("#dash-tecnicos").innerHTML = bloqueTecnicos(lista, !!q);
      enganchar();
    });

    if (typeof pintarHistograma === "function") {
      try {
        await pintarHistograma($("#dash-histograma"));
      } catch (e) {
        $("#dash-histograma").innerHTML =
          `<div class="card"><div class="form-error" style="display:block">${esc(e.message)}</div></div>`;
      }
    }
  }

  $("#tab-dias").addEventListener("change", cargar);
  $("#tab-sitio").addEventListener("change", cargar);
  await cargar();
}

function horasLegibles(h) {
  if (h == null) return "—";
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${h} h`;
  return `${(h / 24).toFixed(1)} días`;
}

function bloquePlagas(plagas) {
  if (!plagas.length) {
    return `<div class="center-msg">
      Sin conteos de plagas en el período. Se llena cuando los técnicos
      registren capturas en las inspecciones.</div>`;
  }
  const max = Math.max(...plagas.map((p) => p.total)) || 1;
  return `<div class="lista-barras">
    ${plagas
      .slice(0, 8)
      .map(
        (p) => `
      <div class="fila-barra">
        <div class="fb-nombre">${esc(p.plaga)}</div>
        <div class="fb-pista">
          <span style="width:${(p.total / max) * 100}%;background:${esc(p.color || "#4A6FB5")}"></span>
        </div>
        <div class="fb-valor">${p.total}</div>
        <div class="fb-tend ${CLASE_TENDENCIA[p.tendencia]}">
          ${ICONO_TENDENCIA[p.tendencia]}
          ${p.variacion_pct == null ? (p.tendencia === "nueva" ? "nueva" : "") : `${p.variacion_pct > 0 ? "+" : ""}${p.variacion_pct}%`}
        </div>
      </div>`
      )
      .join("")}
  </div>
  <p class="text-muted" style="margin-top:12px">
    La tendencia compara la mitad reciente del período contra la mitad anterior.
  </p>`;
}

function bloqueTecnicos(tecnicos, buscando = false) {
  // Buscando por nombre salen todos los que coinciden, tengan el volumen que tengan
  const conVolumen = buscando ? [] : tecnicos.filter((t) => t.inspecciones >= 5);
  const lista = (conVolumen.length ? conVolumen : tecnicos).map((t) => ({ ...t, id: t.tecnico_id || "sin_asignar" }));
  if (!lista.length) return `<div class="center-msg">${buscando ? "Ningún técnico con ese nombre en el período." : "Sin inspecciones en el período."}</div>`;

  return (
    tableHTML(
      [
        { key: "nombre", label: "Técnico" },
        { key: "inspecciones", label: "Inspecciones" },
        { key: "incidencias", label: "Con incidencia" },
        {
          key: "tasa_incidencia",
          label: "Tasa",
          fmt: (t) =>
            `<span class="estado-chip ${t.tasa_incidencia <= 10 ? "hecho" : t.tasa_incidencia <= 25 ? "fuera" : "pendiente"}">${t.tasa_incidencia}%</span>`,
        },
      ],
      buscando ? lista : lista.slice(0, 10),
      "Sin inspecciones en el período."
    ) +
    `<p class="text-muted" style="margin-top:6px">Toca un técnico para ver todas sus inspecciones del período.</p>` +
    (conVolumen.length
      ? `<p class="text-muted" style="margin-top:10px">
           Solo se listan técnicos con 5 o más inspecciones: con menos, el
           porcentaje no dice nada.
         </p>`
      : "")
  );
}

// Todas las inspecciones de un técnico en el período del dashboard
// soloHoy: las de hoy (tarjeta "Inspecciones hoy"). Con tecnico_id "todos"
// salen las de todos los técnicos, con una columna para saber quién la hizo.
async function modalInspeccionesTecnico(tec, dias, sitio, soloHoy = false) {
  const todos = tec.tecnico_id === "todos";
  const qs = new URLSearchParams({ tecnico_id: tec.tecnico_id || "sin_asignar", dias });
  if (sitio) qs.set("sitio_id", sitio);
  if (soloHoy) qs.set("hoy", "1");
  let d;
  try { d = await get(`/reportes/tecnico-inspecciones?${qs}`); } catch (e) { return toast(e.message, true); }
  const fila = (i) => `
    <tr class="clickable" data-insp="${esc(i.inspeccion_id)}" data-texto="${esc([i.planta, i.area, i.codigo_visible, i.punto_nombre, i.numero_habitacion, i.tipo_nombre, todos ? i.tecnico : ""].filter(Boolean).join(" ").toLowerCase())}">
      <td>${esc(soloHoy ? fmtTime(i.fecha) : fmtDateTime(i.fecha))}</td>
      ${todos ? `<td>${esc(i.tecnico || "Sin técnico")}</td>` : ""}
      <td>${esc(i.planta || "")}</td>
      <td><strong>${esc(i.numero_habitacion ? `Hab. ${i.numero_habitacion}` : i.codigo_visible || "")}</strong> <span class="tec-sub">${esc(i.area || "")}</span></td>
      <td>${esc(i.tipo_icono || "")} ${esc(i.tipo_nombre || "")}</td>
      <td>${i.no_realizado ? `<span class="estado-chip pendiente">No realizado</span>` : i.nivel_actividad && i.nivel_actividad !== "ninguna" ? `<span class="estado-chip fuera">Actividad ${esc(i.nivel_actividad)}</span>` : `<span class="estado-chip hecho">Realizado</span>`}</td>
      <td>${i.fotos_total ? `📷 ${i.fotos_total}` : ""}</td>
    </tr>`;
  openModal({
    title: soloHoy ? `Inspecciones de hoy${todos ? "" : ` · ${tec.nombre}`}` : `Inspecciones de ${tec.nombre} · últimos ${dias} días`,
    large: true,
    bodyHTML: `
      <div class="mini-kpis">
        <div><span class="mk-val">${d.resumen.total}</span><span class="mk-lbl">registros</span></div>
        <div><span class="mk-val">${d.resumen.realizadas}</span><span class="mk-lbl">realizadas</span></div>
        <div><span class="mk-val">${d.resumen.no_realizadas}</span><span class="mk-lbl">no realizadas</span></div>
        <div><span class="mk-val">${d.resumen.con_actividad}</span><span class="mk-lbl">con actividad</span></div>
      </div>
      ${d.resumen.plantas.length ? `<p class="text-muted">Plantas: ${esc(d.resumen.plantas.join(", "))}</p>` : ""}
      ${todos && d.resumen.tecnicos?.length ? `<p class="text-muted">Técnicos: ${esc(d.resumen.tecnicos.join(", "))}</p>` : ""}
      <input type="search" id="ti-buscar" placeholder="🔍 Filtrar por ${todos ? "técnico, " : ""}planta, área, habitación o código…" style="width:100%;margin:6px 0 10px">
      ${d.inspecciones.length ? `<div class="table-wrap"><table class="data">
        <thead><tr><th>${soloHoy ? "Hora" : "Fecha"}</th>${todos ? "<th>Técnico</th>" : ""}<th>Planta</th><th>Punto</th><th>Tipo</th><th>Resultado</th><th>Fotos</th></tr></thead>
        <tbody id="ti-filas">${d.inspecciones.map(fila).join("")}</tbody></table></div>`
        : `<div class="empty-row">${soloHoy ? "Todavía no hay inspecciones hoy." : "Sin inspecciones en el período."}</div>`}
      <p class="text-muted" style="margin-top:8px">Toca una inspección para ver su desglose.</p>`,
    onMount(o) {
      o.querySelectorAll("[data-insp]").forEach((tr) => tr.addEventListener("click", () => typeof abrirDesglose === "function" && abrirDesglose(tr.dataset.insp)));
      o.querySelector("#ti-buscar")?.addEventListener("input", (e) => {
        const q = e.target.value.trim().toLowerCase();
        o.querySelectorAll("#ti-filas tr").forEach((tr) => { tr.style.display = !q || tr.dataset.texto.includes(q) ? "" : "none"; });
      });
    },
  });
  $(".modal-foot")?.remove();
}

function bloqueOperacion(op) {
  return `
    <div class="mini-kpis">
      <div><span class="mk-val">${op.promedio_diario}</span><span class="mk-lbl">inspecciones por día trabajado</span></div>
      <div><span class="mk-val">${op.dias_trabajados}</span><span class="mk-lbl">de ${op.dias_periodo} días con operación</span></div>
      <div><span class="mk-val">${op.inspecciones_periodo}</span><span class="mk-lbl">inspecciones en el período</span></div>
    </div>
    <div style="margin-top:16px">
      <div class="text-muted">Puntos al día (${op.puntos_programables - op.puntos_vencidos} de ${op.puntos_programables})</div>
      <div class="barra"><span style="width:${op.cumplimiento_pct}%"></span></div>
    </div>
    <p class="text-muted" style="margin-top:12px">
      Los puntos con frecuencia "por orden" no cuentan aquí: no tienen ciclo que vencer.
    </p>`;
}

function bloqueOrdenes(ot) {
  if (!ot.recibidas) {
    return `<div class="center-msg">No entraron órdenes de trabajo en el período.</div>`;
  }
  const pct = ot.atendidas ? Math.round((ot.dentro_24h / ot.atendidas) * 100) : 0;
  return `
    <div class="mini-kpis">
      <div><span class="mk-val">${ot.recibidas}</span><span class="mk-lbl">recibidas</span></div>
      <div><span class="mk-val">${ot.atendidas}</span><span class="mk-lbl">atendidas</span></div>
      <div><span class="mk-val">${horasLegibles(ot.horas_mediana)}</span><span class="mk-lbl">mediana de respuesta</span></div>
    </div>
    <div style="margin-top:16px">
      <div class="text-muted">Atendidas dentro de 24 horas (${ot.dentro_24h} de ${ot.atendidas})</div>
      <div class="barra"><span style="width:${pct}%"></span></div>
    </div>
    <p class="text-muted" style="margin-top:12px">
      Se usa la mediana y no el promedio: una orden que quedó abierta tres
      semanas no debe arruinar el indicador de todo el mes.
    </p>`;
}

// ═════════════════════════════════════════════════════════════════════════
// MAPA / PLANOS
//
// Un plano es la imagen que ASA ya tiene del hotel (PDF exportado a imagen,
// foto del cartel de evacuación, croquis hecho a mano). Encima se colocan los
// puntos como pines.
//
// Las coordenadas se guardan en PORCENTAJE (0–100), no en píxeles: así el
// mismo pin cae en el mismo lugar en el panel de escritorio y en el teléfono
// del técnico, sin importar a qué tamaño se muestre la imagen.
// ═════════════════════════════════════════════════════════════════════════
async function tabMapa(cuerpo, sitioId, areas) {
  cuerpo.innerHTML = `<div class="center-msg">Cargando planos…</div>`;
  const planos = await get(`/sitios/${sitioId}/planos`);

  if (!planos.length) {
    cuerpo.innerHTML = `
      <div class="center-msg" style="padding:30px">
        <p>Esta planta todavía no tiene planos cargados.</p>
        <p class="text-muted">
          Sube la imagen del plano y después coloca encima los puntos de control.
          El técnico la verá en su app cuando no sepa dónde queda un punto.
        </p>
        <button class="btn btn-primary" id="mapa-subir">Subir un plano</button>
      </div>`;
    $("#mapa-subir").addEventListener("click", () =>
      modalSubirPlano(sitioId, areas, () => tabMapa(cuerpo, sitioId, areas))
    );
    return;
  }

  cuerpo.innerHTML = `
    <div class="toolbar">
      <select id="mapa-plano">
        ${planos.map((p) => `<option value="${p.id}">${esc(p.nombre)} · ${p.puntos.length} puntos</option>`).join("")}
      </select>
      <span class="toolbar-sep"></span>
      <button class="btn btn-sm" id="mapa-subir">+ Plano</button>
      <button class="btn btn-sm" id="mapa-geo">Coordenadas</button>
      <button class="btn btn-sm" id="mapa-abrir">Abrir archivo</button>
      <button class="btn btn-sm btn-danger" id="mapa-borrar">Quitar plano</button>
    </div>
    <div id="mapa-aviso"></div>
    <div class="mapa-wrap">
      <div class="mapa-lienzo" id="mapa-lienzo"></div>
      <aside class="mapa-lateral">
        <div class="mapa-ayuda" id="mapa-ayuda">
          Elige un punto de la lista y después toca el plano para colocarlo.
        </div>
        <input type="search" id="mapa-buscar" placeholder="Buscar punto…" />
        <div id="mapa-pendientes"></div>
      </aside>
    </div>`;

  let planoActual = planos[0];
  let puntoArmado = null;
  let sinUbicar = [];

  async function cargarSinUbicar() {
    // En un plano PDF no se colocan pines, así que la lista lateral sobra.
    if (planoActual.tipo_archivo === "pdf") {
      $("#mapa-pendientes").innerHTML = "";
      $("#mapa-ayuda").innerHTML = "Plano en PDF: los puntos vienen dibujados dentro del archivo.";
      return;
    }
    const r = await get(`/puntos?sitio_id=${sitioId}`);
    const todos = [...(r.realizados || []), ...(r.pendientes || [])];
    const colocados = new Set(planoActual.puntos.map((p) => p.id));
    sinUbicar = todos.filter((p) => !colocados.has(p.id) && !p.plano_id);
    pintarLateral();
  }

  function pintarLateral(filtro = "") {
    const f = filtro.toLowerCase();
    const lista = sinUbicar.filter(
      (p) => !f || `${p.codigo_visible} ${p.nombre || ""} ${p.area_nombre || ""}`.toLowerCase().includes(f)
    );
    $("#mapa-pendientes").innerHTML = lista.length
      ? `<div class="text-muted" style="margin:8px 0">${sinUbicar.length} sin colocar</div>` +
        lista
          .slice(0, 80)
          .map(
            (p) => `
          <div class="pto-item${puntoArmado?.id === p.id ? " armado" : ""}" data-id="${p.id}">
            <span>${p.tipo_icono || "📍"}</span>
            <div>
              <div class="pto-cod">${esc(p.numero_habitacion || p.codigo_visible)}</div>
              <div class="pto-area">${esc(p.area_nombre || "")}</div>
            </div>
          </div>`
          )
          .join("")
      : `<div class="center-msg">Todos los puntos están colocados. 🎉</div>`;

    $$("#mapa-pendientes .pto-item").forEach((el) =>
      el.addEventListener("click", () => {
        puntoArmado = sinUbicar.find((p) => p.id === el.dataset.id);
        $("#mapa-ayuda").innerHTML =
          `Ahora toca el plano donde está <strong>${esc(puntoArmado.codigo_visible)}</strong>.`;
        $("#mapa-ayuda").classList.add("activa");
        pintarLateral($("#mapa-buscar").value);
      })
    );
  }

  function pintarPlano() {
    const esPdf = planoActual.tipo_archivo === "pdf" || /\.pdf($|\?)/i.test(planoActual.imagen_url || "");
    const conGeo = planoActual.geo_norte != null;

    $("#mapa-aviso").innerHTML = conGeo
      ? `<p class="text-muted">
           Georreferenciado (${planoActual.geo_fuente === "pdf" ? "leído del PDF" : "cargado a mano"}):
           N ${planoActual.geo_norte} · S ${planoActual.geo_sur} · E ${planoActual.geo_este} · O ${planoActual.geo_oeste}.
           La app del técnico puede ubicarlo con el GPS encima de este plano.
         </p>`
      : `<p class="text-muted" style="color:#b45309">
           Sin coordenadas: el técnico ve el plano y lo puede agrandar, pero el GPS
           no lo ubica encima. Cárgalas con el botón <strong>Coordenadas</strong>.
         </p>`;

    // Un PDF no se puede pinchar con pines desde aquí, y no hace falta: el mapa
    // de QGIS ya trae los puntos dibujados. Se muestra para revisarlo y se deja
    // la colocación de pines para los planos que son imagen.
    if (esPdf) {
      $("#mapa-lienzo").innerHTML = `
        <div class="plano-pdf">
          <iframe src="${esc(planoActual.imagen_url)}#toolbar=1&view=FitH"
                  title="${esc(planoActual.nombre)}"></iframe>
        </div>
        <p class="text-muted" style="margin-top:10px">
          Este plano es un PDF con los puntos ya dibujados, así que no se colocan
          pines encima desde el panel. El técnico lo abre en su app, lo agranda sin
          que se pixele y, con las coordenadas cargadas, se ve ubicado dentro.
        </p>`;
      return;
    }

    $("#mapa-lienzo").innerHTML = `
      <div class="plano" id="plano">
        <img src="${esc(planoActual.imagen_url)}" alt="${esc(planoActual.nombre)}" />
        ${planoActual.puntos
          .map(
            (p) => `
          <button class="pin" data-id="${p.id}"
                  style="left:${p.plano_x}%;top:${p.plano_y}%;background:${esc(p.asa_tipos_punto?.color || "#32539C")}"
                  title="${esc(p.codigo_visible)}">
            ${p.asa_tipos_punto?.icono || "•"}
          </button>`
          )
          .join("")}
      </div>`;

    const plano = $("#plano");

    plano.addEventListener("click", async (ev) => {
      if (!puntoArmado || ev.target.closest(".pin")) return;
      const img = plano.querySelector("img");
      const caja = img.getBoundingClientRect();
      const x = ((ev.clientX - caja.left) / caja.width) * 100;
      const y = ((ev.clientY - caja.top) / caja.height) * 100;
      if (x < 0 || x > 100 || y < 0 || y > 100) return;

      try {
        await patch(`/puntos/${puntoArmado.id}/plano`, {
          plano_id: planoActual.id,
          plano_x: Number(x.toFixed(2)),
          plano_y: Number(y.toFixed(2)),
        });
        toast(`${puntoArmado.codigo_visible} colocado`);
        puntoArmado = null;
        $("#mapa-ayuda").classList.remove("activa");
        $("#mapa-ayuda").textContent = "Elige un punto de la lista y después toca el plano para colocarlo.";
        await tabMapa(cuerpo, sitioId, areas);   // recargar con el pin nuevo
      } catch (e) {
        toast(e.message, true);
      }
    });

    $$("#plano .pin").forEach((pin) =>
      pin.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const p = planoActual.puntos.find((x) => x.id === pin.dataset.id);
        if (!confirm(`¿Quitar ${p.codigo_visible} del plano? El punto no se borra, solo deja de tener posición.`)) return;
        await patch(`/puntos/${p.id}/plano`, { plano_id: null, plano_x: null, plano_y: null });
        toast("Punto quitado del plano");
        await tabMapa(cuerpo, sitioId, areas);
      })
    );
  }

  $("#mapa-plano").addEventListener("change", async (e) => {
    planoActual = planos.find((p) => p.id === e.target.value);
    pintarPlano();
    await cargarSinUbicar();
  });
  $("#mapa-subir").addEventListener("click", () =>
    modalSubirPlano(sitioId, areas, () => tabMapa(cuerpo, sitioId, areas))
  );
  $("#mapa-geo").addEventListener("click", () =>
    modalCoordenadasPlano(planoActual, () => tabMapa(cuerpo, sitioId, areas))
  );
  $("#mapa-abrir").addEventListener("click", () => window.open(planoActual.imagen_url, "_blank"));
  $("#mapa-borrar").addEventListener("click", async () => {
    if (!confirm(`¿Quitar el plano "${planoActual.nombre}"? Los puntos conservan su posición por si lo vuelves a subir.`)) return;
    await del(`/sitios/planos/${planoActual.id}`);
    toast("Plano quitado");
    await tabMapa(cuerpo, sitioId, areas);
  });
  $("#mapa-buscar").addEventListener("input", (e) => pintarLateral(e.target.value.trim()));

  pintarPlano();
  await cargarSinUbicar();
}

function modalSubirPlano(sitioId, areas, onSaved) {
  openModal({
    title: "Subir un plano o mapa",
    large: true,
    bodyHTML:
      `<p class="text-muted">
         Sirve el <strong>PDF que exportas de QGIS</strong> con los puntos ya marcados
         — es el recomendado: el técnico lo agranda en el celular sin que se pixele
         y puede descargarlo. También sirve una imagen (PNG, JPG) para croquis o
         fotos del cartel de evacuación. Hasta 40 MB.
       </p>` +
      campo("Nombre", `<input name="nombre" required placeholder="Planta baja — cocinas" />`) +
      campo("Área (opcional)", `<select name="area_id"><option value="">Toda la planta</option>${opciones(areas, null, (a) => a.id, (a) => a.nombre)}</select>`) +
      campo("Archivo", `<input name="archivo" type="file" accept="application/pdf,image/png,image/jpeg,image/webp,image/svg+xml" required id="plano-archivo" />`) +
      `<div id="plano-aviso-pdf" class="text-muted" style="display:none;margin:-4px 0 12px">
         Si lo exportaste desde QGIS marcando <strong>«Crear GeoPDF»</strong>, el sistema
         lee las coordenadas solo y no hace falta llenar nada más abajo.
       </div>
       <details class="bloque-geo">
         <summary>Coordenadas del mapa (para que el GPS ubique al técnico encima)</summary>
         <p class="text-muted" style="margin-top:8px">
           Son los cuatro bordes del área que abarca el mapa, en grados. QGIS los
           muestra en el diseñador de impresión, en las propiedades del elemento
           mapa. <strong>Déjalos en blanco si el PDF ya los trae.</strong> En República
           Dominicana la latitud es positiva (18.x) y la longitud negativa (−68.x).
         </p>
         <div class="form-grid">
           <div class="form-group"><label>Norte (latitud mayor)</label><input name="geo_norte" type="number" step="any" placeholder="18.7031" /></div>
           <div class="form-group"><label>Sur (latitud menor)</label><input name="geo_sur" type="number" step="any" placeholder="18.6974" /></div>
           <div class="form-group"><label>Este (longitud mayor)</label><input name="geo_este" type="number" step="any" placeholder="-68.4412" /></div>
           <div class="form-group"><label>Oeste (longitud menor)</label><input name="geo_oeste" type="number" step="any" placeholder="-68.4498" /></div>
         </div>
         <p class="text-muted">
           Van los cuatro o ninguno: un recuadro a medias pondría al técnico en el
           lugar equivocado con toda confianza, que es peor que no ubicarlo.
         </p>
       </details>`,
    submitLabel: "Subir",
    onMount() {
      $("#plano-archivo").addEventListener("change", (e) => {
        const f = e.target.files[0];
        $("#plano-aviso-pdf").style.display = f && f.type === "application/pdf" ? "" : "none";
      });
    },
    async onSubmit(fd) {
      const file = fd.get("archivo");
      if (!file || !file.size) throw new Error("Elige un archivo");
      if (file.size > 40 * 1024 * 1024) throw new Error("El archivo pasa de 40 MB");

      const geo = {};
      for (const k of ["geo_norte", "geo_sur", "geo_este", "geo_oeste"]) {
        const v = String(fd.get(k) || "").trim();
        if (v) geo[k] = Number(v);
      }
      const puestos = Object.keys(geo).length;
      if (puestos && puestos < 4) throw new Error("Escribe las cuatro coordenadas, o ninguna");

      const r = await post(`/sitios/${sitioId}/planos/subir`, {
        nombre: (fd.get("nombre") || "").trim(),
        area_id: fd.get("area_id") || null,
        tipo_mime: file.type || "image/png",
        archivo_base64: await leerBase64(file),
        ...geo,
      });
      closeModal();
      toast(r.aviso_georreferencia ? "Plano subido (sin coordenadas)" : "Plano subido");
      if (r.aviso_georreferencia) alert(r.aviso_georreferencia);
      onSaved?.();
    },
  });
}

// Editar el recuadro de coordenadas de un plano ya subido. Es la segunda
// oportunidad: se sube el PDF, se ve que el GPS no ubica, y se le ponen las
// coordenadas sin tener que volver a subir el archivo.
function modalCoordenadasPlano(plano, onSaved) {
  const v = (k) => (plano[k] === null || plano[k] === undefined ? "" : plano[k]);
  openModal({
    title: `Coordenadas de "${plano.nombre}"`,
    bodyHTML: `
      <p class="text-muted">
        Con estos cuatro números la app del técnico convierte su posición del GPS
        en un punto encima del plano. Son los bordes del área que abarca el mapa,
        tal como los muestra QGIS.
        ${plano.geo_fuente === "pdf" ? `<br><strong>Estas las leyó el sistema del propio PDF.</strong>` : ""}
      </p>
      <div class="form-grid">
        <div class="form-group"><label>Norte</label><input name="geo_norte" type="number" step="any" value="${esc(v("geo_norte"))}" placeholder="18.7031" /></div>
        <div class="form-group"><label>Sur</label><input name="geo_sur" type="number" step="any" value="${esc(v("geo_sur"))}" placeholder="18.6974" /></div>
        <div class="form-group"><label>Este</label><input name="geo_este" type="number" step="any" value="${esc(v("geo_este"))}" placeholder="-68.4412" /></div>
        <div class="form-group"><label>Oeste</label><input name="geo_oeste" type="number" step="any" value="${esc(v("geo_oeste"))}" placeholder="-68.4498" /></div>
      </div>
      <p class="text-muted">Bórralos todos para quitar la georreferencia.</p>`,
    async onSubmit(fd) {
      const cuerpo = {};
      for (const k of ["geo_norte", "geo_sur", "geo_este", "geo_oeste"]) {
        const val = String(fd.get(k) || "").trim();
        cuerpo[k] = val === "" ? null : Number(val);
      }
      const llenos = Object.values(cuerpo).filter((x) => x !== null).length;
      if (llenos && llenos < 4) throw new Error("Escribe las cuatro, o bórralas todas");
      await patch(`/sitios/planos/${plano.id}`, cuerpo);
      closeModal();
      toast(llenos ? "Coordenadas guardadas" : "Georreferencia quitada");
      onSaved?.();
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════
// CORRECCIÓN MASIVA DE ÁREAS
//
// Dos cosas distintas que se confunden seguido:
//
//   · RENOMBRAR un área ("Habitación huested" → "Habitación huésped") ya
//     afecta a todos sus puntos de una vez. No hay nada masivo que hacer: los
//     puntos cuelgan del área por id, no guardan el texto. Se edita una vez y
//     los 583 quedan corregidos.
//
//   · Lo que sí hacía falta es arreglar cuando los PUNTOS quedaron en el área
//     equivocada. Para eso están las dos funciones de abajo: fusionar áreas
//     duplicadas y mover puntos de un área a otra.
//
// Las dos muestran primero cuántos puntos se van a tocar y solo escriben al
// confirmar, porque son operaciones que agarran cientos de filas de un golpe.
// ═════════════════════════════════════════════════════════════════════════

function modalFusionarAreas(sitioId, areas, onSaved) {
  if (areas.length < 2) {
    toast("Hacen falta al menos dos áreas para fusionar", true);
    return;
  }
  const etiqueta = (a) => `${a.nombre}${a.puntos_total != null ? ` (${a.puntos_total} puntos)` : ""}`;

  openModal({
    title: "Fusionar dos áreas",
    large: true,
    bodyHTML:
      `<p class="text-muted">
         Para áreas duplicadas del sistema anterior, del tipo "buffet" y
         "Buffet central". Los puntos del área que desaparece se pasan a la que
         se queda.
       </p>` +
      campo("Área que desaparece",
        `<select name="origen" required>${opciones(areas, null, (a) => a.id, etiqueta)}</select>`) +
      campo("Área que se queda",
        `<select name="destino" required>${opciones(areas, null, (a) => a.id, etiqueta)}</select>`) +
      `<div id="fusion-previa"></div>`,
    submitLabel: "Revisar",
    async onSubmit(fd) {
      const origen = fd.get("origen");
      const destino = fd.get("destino");
      if (origen === destino) throw new Error("Elegiste la misma área dos veces");

      const boton = $("#asa-modal-submit");
      if (boton.dataset.confirmar !== "si") {
        const r = await post(`/sitios/areas/${origen}/fusionar`, { destino_id: destino, simular: true });
        $("#fusion-previa").innerHTML = `
          <div class="resumen-import">
            Se moverían <strong>${r.moverian}</strong> punto(s) de
            <strong>${esc(r.origen)}</strong> a <strong>${esc(r.destino)}</strong>,
            y <strong>${esc(r.origen)}</strong> quedaría dada de baja.
          </div>`;
        boton.dataset.confirmar = "si";
        boton.textContent = "Confirmar fusión";
        boton.disabled = false;
        return;
      }

      const r = await post(`/sitios/areas/${origen}/fusionar`, { destino_id: destino });
      closeModal();
      toast(`${r.movidos} puntos movidos a ${r.destino}`);
      onSaved?.();
    },
  });
}

function modalMoverPuntos(sitioId, areas, tipos, onSaved) {
  const etiqueta = (a) => `${a.nombre}${a.puntos_total != null ? ` (${a.puntos_total})` : ""}`;

  openModal({
    title: "Mover puntos de área",
    large: true,
    bodyHTML:
      `<p class="text-muted">
         Mueve de golpe todos los puntos que cumplan el filtro. Útil cuando una
         carga quedó apuntando al área equivocada.
       </p>` +
      campo("Vienen de",
        `<select name="origen">
           <option value="">Cualquier área</option>
           <option value="null">Sin área asignada</option>
           ${opciones(areas, null, (a) => a.id, etiqueta)}
         </select>`) +
      campo("Solo del tipo",
        `<select name="tipo"><option value="">Todos los tipos</option>${opciones(tipos, null, (t) => t.codigo, (t) => t.nombre)}</select>`) +
      campo("Pasan a",
        `<select name="destino" required>${opciones(areas, null, (a) => a.id, etiqueta)}</select>`) +
      `<div id="mover-previa"></div>`,
    submitLabel: "Revisar",
    async onSubmit(fd) {
      const cuerpo = {
        sitio_id: sitioId,
        area_origen_id: fd.get("origen") || undefined,
        tipo_codigo: fd.get("tipo") || undefined,
        area_destino_id: fd.get("destino"),
      };

      const boton = $("#asa-modal-submit");
      if (boton.dataset.confirmar !== "si") {
        const r = await patch("/puntos/area", { ...cuerpo, simular: true });
        if (!r.moverian) {
          $("#mover-previa").innerHTML =
            `<div class="resumen-import">Ningún punto cumple ese filtro. Revisa el origen y el tipo.</div>`;
          boton.disabled = false;
          return;
        }
        $("#mover-previa").innerHTML = `
          <div class="resumen-import">Se moverían <strong>${r.moverian}</strong> punto(s).</div>`;
        boton.dataset.confirmar = "si";
        boton.textContent = "Confirmar";
        boton.disabled = false;
        return;
      }

      const r = await patch("/puntos/area", cuerpo);
      closeModal();
      toast(`${r.movidos} puntos movidos`);
      onSaved?.();
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════
// BAJA DE PUNTOS DE CONTROL
//
// Es baja lógica: el punto queda inactivo, desaparece de la ruta del técnico
// y de los reportes, pero su historial de inspecciones sigue existiendo. Un
// borrado real arrastraría en cascada las inspecciones, que es justo lo que el
// hotel exige conservar en auditoría.
//
// Efecto colateral bueno: el QR sigue reservado, así que una baja por error se
// deshace sin reimprimir la etiqueta.
// ═════════════════════════════════════════════════════════════════════════
async function darDeBajaPunto(punto, onSaved) {
  if (!confirm(
    `¿Dar de baja ${punto.codigo_visible}?\n\n` +
    `Deja de aparecer en la ruta del técnico y en los reportes. Su historial ` +
    `se conserva y la etiqueta QR queda reservada, así que se puede reactivar.`
  )) return;

  try {
    await del(`/puntos/${punto.id}`);
    closeModal();
    toast(`${punto.codigo_visible} dado de baja`);
    onSaved?.();
  } catch (e) {
    toast(e.message, true);
  }
}

function esAdminPanel() {
  return typeof USUARIO !== "undefined" && USUARIO?.rol === "admin";
}

// Borrado real en Supabase (solo admin). Se lleva por delante su historial de
// inspecciones, así que se pide escribir el código del punto para confirmar.
async function eliminarPuntoDefinitivo(punto, onSaved) {
  try {
    const previa = await post("/puntos/eliminar", { punto_ids: [punto.id], definitivo: true, simular: true });
    const escrito = prompt(
      `ELIMINAR DEFINITIVAMENTE ${punto.codigo_visible}\n\n` +
      `Se borra de la base de datos junto con sus ${previa.inspecciones} inspección(es). ` +
      `No se puede deshacer y el hotel pierde ese historial.\n\n` +
      `Para confirmar escribe el código del punto: ${punto.codigo_visible}`
    );
    if (escrito === null) return;
    if (escrito.trim().toUpperCase() !== String(punto.codigo_visible).toUpperCase()) {
      toast("El código no coincide. No se eliminó nada.", true);
      return;
    }
    await post("/puntos/eliminar", { punto_ids: [punto.id], definitivo: true });
    closeModal();
    toast(`${punto.codigo_visible} eliminado definitivamente`);
    onSaved?.();
  } catch (e) {
    toast(e.message, true);
  }
}

function modalEliminarPuntos(sitioId, areas, tipos, onSaved) {
  openModal({
    title: "Dar de baja puntos en masa",
    large: true,
    bodyHTML:
      `<p class="text-muted">
         Da de baja todos los puntos que cumplan el filtro. Hace falta al menos
         un filtro: sin él borrarías la planta completa de un clic.
       </p>` +
      campo("Área", `<select name="area_id"><option value="">Todas</option>${opciones(areas, null, (a) => a.id, (a) => a.nombre)}</select>`) +
      campo("Tipo", `<select name="tipo_codigo"><option value="">Todos</option>${opciones(tipos, null, (t) => t.codigo, (t) => t.nombre)}</select>`) +
      (esAdminPanel()
        ? campo("Qué hacer",
            `<select name="modo">
               <option value="baja">Dar de baja (se pueden reactivar)</option>
               <option value="definitivo">Eliminar definitivamente de la base</option>
               <option value="definitivo_baja">Eliminar definitivamente solo los ya dados de baja</option>
             </select>`,
            "Eliminar definitivamente borra también su historial de inspecciones. No se puede deshacer.")
        : "") +
      `<div id="baja-previa"></div>`,
    submitLabel: "Revisar",
    onMount(overlay) {
      // Si cambian filtro o modo después de revisar, hay que volver a revisar
      overlay.querySelectorAll("select").forEach((sel) =>
        sel.addEventListener("change", () => {
          const b = $("#asa-modal-submit");
          delete b.dataset.confirmar;
          b.textContent = "Revisar";
          b.classList.remove("btn-danger");
          $("#baja-previa").innerHTML = "";
        })
      );
    },
    async onSubmit(fd) {
      const area_id = fd.get("area_id") || undefined;
      const tipo_codigo = fd.get("tipo_codigo") || undefined;
      const modo = fd.get("modo") || "baja";
      const definitivo = modo !== "baja";
      const solo_baja = modo === "definitivo_baja";
      if (!area_id && !tipo_codigo && !solo_baja) throw new Error("Elige al menos un área o un tipo");

      const cuerpo = definitivo
        ? { sitio_id: sitioId, area_id, tipo_codigo, definitivo, solo_baja }
        : { sitio_id: sitioId, area_id, tipo_codigo };
      const boton = $("#asa-modal-submit");

      if (definitivo && boton.dataset.confirmar === "si") {
        const escrito = prompt(`Esto BORRA ${boton.dataset.cuantos} punto(s) y su historial. No se puede deshacer.\n\nEscribe ELIMINAR para confirmar:`);
        if (escrito === null || escrito.trim().toUpperCase() !== "ELIMINAR") {
          toast("No se eliminó nada.", true);
          boton.disabled = false;
          return;
        }
        const r = await post("/puntos/eliminar", cuerpo);
        closeModal();
        toast(`${r.eliminados} punto(s) eliminados definitivamente`);
        onSaved?.();
        return;
      }

      if (definitivo) {
        const r = await post("/puntos/eliminar", { ...cuerpo, simular: true });
        if (!r.eliminarian) {
          $("#baja-previa").innerHTML = `<div class="resumen-import">Ningún punto cumple ese filtro.</div>`;
          boton.disabled = false;
          return;
        }
        $("#baja-previa").innerHTML = `
          <div class="resumen-import" style="background:#fef2f2;color:#b91c1c">
            Se borrarían <strong>${r.eliminarian}</strong> punto(s) y
            <strong>${r.inspecciones}</strong> inspección(es) de la base de datos.
            <strong>No se puede deshacer.</strong>
          </div>`;
        boton.dataset.confirmar = "si";
        boton.dataset.cuantos = r.eliminarian;
        boton.textContent = `Eliminar ${r.eliminarian} definitivamente`;
        boton.classList.add("btn-danger");
        boton.disabled = false;
        return;
      }

      if (boton.dataset.confirmar !== "si") {
        const r = await post("/puntos/eliminar", { ...cuerpo, simular: true });
        if (!r.eliminarian) {
          $("#baja-previa").innerHTML =
            `<div class="resumen-import">Ningún punto cumple ese filtro.</div>`;
          boton.disabled = false;
          return;
        }
        $("#baja-previa").innerHTML = `
          <div class="resumen-import" style="background:#fef2f2;color:#b91c1c">
            Se darían de baja <strong>${r.eliminarian}</strong> punto(s).
            Su historial se conserva y se pueden reactivar.
          </div>`;
        boton.dataset.confirmar = "si";
        boton.textContent = `Dar de baja ${r.eliminarian}`;
        boton.classList.add("btn-danger");
        boton.disabled = false;
        return;
      }

      const r = await post("/puntos/eliminar", cuerpo);
      closeModal();
      toast(`${r.eliminados} puntos dados de baja`);
      onSaved?.();
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════
// ACCESOS DEL HOTEL
//
// Cuentas de solo lectura para el personal de calidad. Cada cuenta ve
// ÚNICAMENTE las plantas que se le asignen: la encargada de calidad de
// Iberostar Comunes no ve nada de Coral Bávaro, porque son dependencias
// distintas con responsables distintos.
//
// El filtro no es cosa de la interfaz: el backend lo aplica en cada consulta
// (middleware cargarAlcance + filtrarPorSitio contra asa_usuario_sitios), así
// que aunque alguien llame la API a mano no puede ver otra planta.
// ═════════════════════════════════════════════════════════════════════════
async function viewAccesosHotel(content) {
  content.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>Accesos del hotel</h2>
        <div class="actions">
          <button class="btn btn-primary" id="btn-nuevo-acceso">+ Nueva cuenta</button>
        </div>
      </div>
      <p class="text-muted">
        Cuentas de solo lectura para el personal de calidad de cada hotel.
        Ven en tiempo real lo que el técnico registra, solo de las plantas
        que les asignes.
      </p>
      <div id="accesos-tabla"><div class="center-msg">Cargando…</div></div>
    </div>`;

  async function cargar() {
    const [cuentas, plantas] = await Promise.all([get("/usuarios/portal"), get("/sitios")]);

    $("#accesos-tabla").innerHTML = tableHTML(
      [
        { key: "nombre_completo", label: "Persona", fmt: (u) => esc(u.nombre_completo || "—") },
        { key: "email", label: "Correo" },
        {
          key: "plantas",
          label: "Plantas que ve",
          fmt: (u) => {
            const ss = (u.asa_usuario_sitios || []).map((s) => s.asa_sitios?.nombre).filter(Boolean);
            return ss.length
              ? ss.map((n) => `<span class="chip">${esc(n)}</span>`).join(" ")
              : `<span class="estado-chip pendiente">Sin plantas</span>`;
          },
        },
        {
          key: "activo",
          label: "Estado",
          fmt: (u) =>
            u.activo
              ? `<span class="estado-chip hecho">Activa</span>`
              : `<span class="estado-chip fuera">Desactivada</span>`,
        },
        { key: "perfil", label: "Tipo", fmt: (u) => (u.perfil?.perfil === "ama_llaves" ? `<span class="estado-chip fuera">🛏 Ama de llaves</span>` : "Calidad") },
        { key: "ultimo_acceso", label: "Último acceso", fmt: (u) => (u.ultimo_acceso ? fmtDateTime(u.ultimo_acceso) : "Nunca entró") },
      ],
      cuentas,
      "Todavía no hay cuentas de hotel. Crea una por cada encargado de calidad."
    );

    $("#accesos-tabla").querySelectorAll("tr[data-id]").forEach((tr) =>
      tr.addEventListener("click", () =>
        modalAcceso(cuentas.find((u) => u.id === tr.dataset.id), plantas, cargar)
      )
    );

    $("#btn-nuevo-acceso").onclick = () => modalAcceso(null, plantas, cargar);
  }
  await cargar();
}

// Personas autorizadas de una cuenta de hotel (dentro de la ventana de la cuenta)
async function montarPersonas(cuenta) {
  const caja = $("#acceso-personas");
  if (!caja) return;
  async function pintar() {
    let lista;
    try {
      lista = await get(`/usuarios/portal/${cuenta.id}/personas`);
    } catch (e) {
      caja.innerHTML = `<div class="form-error" style="display:block">${esc(e.message)}</div>`;
      return;
    }
    caja.innerHTML = lista.length
      ? `<table class="data"><thead><tr><th>Nombre</th><th>Correo</th><th>Último acceso</th><th></th></tr></thead><tbody>
          ${lista.map((p) => `
            <tr style="${p.activo ? "" : "opacity:.55"}">
              <td><strong>${esc(p.nombre)}</strong>${p.activo ? "" : ` <span class="estado-chip fuera">Sin acceso</span>`}</td>
              <td>${esc(p.email)}</td>
              <td>${p.ultimo_acceso ? fmtDateTime(p.ultimo_acceso) : "Nunca"}</td>
              <td style="white-space:nowrap">
                <button type="button" class="btn btn-sm" data-p-activo="${esc(p.id)}" data-v="${p.activo ? "0" : "1"}">${p.activo ? "Quitar acceso" : "Devolver acceso"}</button>
                <button type="button" class="btn btn-sm btn-danger" data-p-borrar="${esc(p.id)}" title="Borrar de la lista">✕</button>
              </td>
            </tr>`).join("")}
        </tbody></table>`
      : `<div class="estado-chip pendiente" style="display:inline-block">Nadie registrado: cualquiera con la clave puede entrar</div>`;
    caja.querySelectorAll("[data-p-activo]").forEach((b) =>
      b.addEventListener("click", async () => {
        try {
          await patch(`/usuarios/portal/personas/${b.dataset.pActivo}`, { activo: b.dataset.v === "1" });
          toast(b.dataset.v === "1" ? "Acceso devuelto" : "Acceso retirado: ya no puede entrar");
          pintar();
        } catch (e) { toast(e.message, true); }
      })
    );
    caja.querySelectorAll("[data-p-borrar]").forEach((b) =>
      b.addEventListener("click", async () => {
        if (!confirm("¿Borrar a esta persona de la lista? Pierde el acceso al momento.")) return;
        try { await del(`/usuarios/portal/personas/${b.dataset.pBorrar}`); toast("Persona borrada"); pintar(); }
        catch (e) { toast(e.message, true); }
      })
    );
  }
  $("#persona-agregar")?.addEventListener("click", async () => {
    const nombre = $("#persona-nombre").value.trim();
    const email = $("#persona-email").value.trim().toLowerCase();
    if (!nombre || !email) return toast("Pon el nombre y el correo de la persona", true);
    try {
      await post(`/usuarios/portal/${cuenta.id}/personas`, { nombre, email });
      $("#persona-nombre").value = "";
      $("#persona-email").value = "";
      toast(`${nombre} autorizada`);
      pintar();
    } catch (e) { toast(e.message, true); }
  });
  await pintar();
}

// Cambio de contrasena reutilizable: lo usan las cuentas de personal interno
// (Usuarios) y las de acceso del hotel, que pegan a rutas distintas.
function modalCambiarClave({ titulo, ruta, onDone }) {
  openModal({
    title: titulo,
    bodyHTML:
      campo("Contrasena nueva", `<input name="password" type="password" required minlength="8" autocomplete="new-password" />`,
        "Minimo 8 caracteres.") +
      campo("Repetir", `<input name="password2" type="password" required minlength="8" autocomplete="new-password" />`) +
      `<p class="text-muted" style="margin:8px 0 0">
         El sistema guarda solo un hash: nadie, ni tu, puede volver a leer esta
         clave despues de guardarla. Entregala por un canal seguro.
       </p>`,
    submitLabel: "Cambiar contrasena",
    async onSubmit(fd) {
      const a = fd.get("password"), b = fd.get("password2");
      if (a !== b) throw new Error("Las dos contrasenas no coinciden");
      await post(ruta, { password: a });
      closeModal();
      toast("Contrasena cambiada");
      onDone?.();
    },
  });
}

// Pestañas del portal que puede ver una cuenta de ama de llaves
const PESTANAS_PORTAL_PANEL = [
  ["hoy", "Hoy"], ["historial", "Historial"], ["pendientes", "Por hacer (habitaciones por villa)"], ["mapa", "Mapa"],
  ["hallazgos", "Hallazgos"], ["ordenes", "Solicitudes"], ["cronograma", "Cronograma"],
  ["incidencias", "Chinche"], ["documentos", "Documentos"], ["firmas", "Firmas (firmar las órdenes del técnico)"],
];

function modalAcceso(cuenta, plantas, onSaved) {
  const esNueva = !cuenta;
  const perfil = cuenta?.perfil?.perfil === "ama_llaves" ? cuenta.perfil : { perfil: "calidad", pestanas: ["hoy", "pendientes", "firmas"] };
  const asignadas = new Set((cuenta?.asa_usuario_sitios || []).map((s) => s.sitio_id));

  const listaPlantas = plantas
    .map(
      (p) => `
      <label class="campo-check">
        <input type="checkbox" name="sitio" value="${p.id}" ${asignadas.has(p.id) ? "checked" : ""} />
        ${esc(p.nombre)}
      </label>`
    )
    .join("");

  openModal({
    title: esNueva ? "Nueva cuenta de hotel" : `Editar acceso de ${cuenta.nombre_completo || cuenta.email}`,
    large: true,
    bodyHTML:
      campo("Nombre de la persona",
        `<input name="nombre_completo" required placeholder="Leticia Alvarez" value="${esc(cuenta?.nombre_completo || "")}" />`) +
      campo("Correo",
        `<input name="email" type="text" inputmode="email" autocapitalize="off" spellcheck="false" required placeholder="calidad.comunes@iberostar.com" value="${esc(cuenta?.email || "")}" />`,
        esNueva ? "Con este correo entra al portal del hotel." : "Si lo cambias, la persona entra con el correo nuevo.") +
      (esNueva
        ? campo("Contrasena", `<input name="password" type="password" required minlength="8" />`,
            "Minimo 8 caracteres. Entregasela por un canal seguro; el sistema guarda solo un hash.")
        : "") +
      `<div class="campo">
         <span>Plantas que puede ver</span>
         <div class="lista-plantas">${listaPlantas}</div>
         <small class="ayuda">
           Solo vera estas. Es el mismo filtro que aplica el servidor en cada
           consulta, no un escondite de la pantalla.
         </small>
       </div>
       <div class="campo">
         <span>Tipo de cuenta</span>
         <select name="perfil" id="acceso-perfil">
           <option value="calidad"${perfil.perfil === "calidad" ? " selected" : ""}>Calidad — ve todo el portal</option>
           <option value="ama_llaves"${perfil.perfil === "ama_llaves" ? " selected" : ""}>Ama de llaves — solo lo que marques abajo</option>
         </select>
         <div id="acceso-pestanas" style="margin-top:8px;${perfil.perfil === "ama_llaves" ? "" : "display:none"}">
           <small class="ayuda" style="display:block;margin-bottom:4px">Lo que verá del hotel:</small>
           ${PESTANAS_PORTAL_PANEL.map(([k, t]) => `<label class="campo-check"><input type="checkbox" name="pestana" value="${k}" ${(perfil.pestanas || []).includes(k) ? "checked" : ""}/> ${esc(t)}</label>`).join("")}
         </div>
       </div>` +
      (esNueva
        ? `<p class="text-muted" style="margin:10px 0 0">Después de crearla, ábrela otra vez para agregar a las <strong>personas</strong> que la van a usar.</p>`
        : `<div class="campo" style="margin-top:14px">
             <span>Personas que usan esta cuenta</span>
             <small class="ayuda" style="display:block;margin-bottom:6px">
               Cada persona entra con el correo y la clave de esta cuenta y <strong>después confirma con su
               propio correo</strong> (Google, Microsoft/Hotmail o un código). Si no está aquí, o está
               desactivada, no entra aunque sepa la clave. Si la lista está vacía, basta con la clave.
             </small>
             <div id="acceso-personas"><div class="text-muted">Cargando…</div></div>
             <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
               <input id="persona-nombre" placeholder="Nombre (ej.: Leticia Álvarez)" style="flex:1;min-width:150px" />
               <input id="persona-email" type="email" placeholder="Su correo personal" style="flex:1;min-width:180px" />
               <button type="button" class="btn btn-primary" id="persona-agregar">+ Agregar</button>
             </div>
           </div>
           <div class="actions" style="margin-top:10px;gap:8px;flex-wrap:wrap">
             <button type="button" class="btn" id="acceso-clave">Cambiar contrasena</button>
             <button type="button" class="btn" id="acceso-estado">
               ${cuenta.activo ? "Desactivar cuenta" : "Reactivar cuenta"}
             </button>
             <button type="button" class="btn btn-danger" id="acceso-borrar">Eliminar cuenta</button>
           </div>
           <p class="text-muted" style="margin:8px 0 0">
             <strong>Desactivar</strong> le quita la entrada pero la cuenta queda y se
             reactiva cuando quieras. <strong>Eliminar</strong> la borra de verdad, junto
             con las plantas que tenia asignadas.
           </p>`),
    onMount() {
      $("#acceso-perfil")?.addEventListener("change", (e) => { $("#acceso-pestanas").style.display = e.target.value === "ama_llaves" ? "" : "none"; });
      if (!esNueva) montarPersonas(cuenta);
      $("#acceso-clave")?.addEventListener("click", () =>
        modalCambiarClave({
          titulo: `Contrasena de ${cuenta.email}`,
          ruta: `/usuarios/portal/${cuenta.id}/password`,
          onDone: onSaved,
        })
      );

      $("#acceso-estado")?.addEventListener("click", async () => {
        try {
          await patch(`/usuarios/${cuenta.id}/activo`, { activo: !cuenta.activo });
          closeModal();
          toast(cuenta.activo ? "Cuenta desactivada" : "Cuenta reactivada");
          onSaved?.();
        } catch (e) {
          toast(e.message, true);
        }
      });

      $("#acceso-borrar")?.addEventListener("click", async () => {
        if (!confirm(
          `Se va a borrar la cuenta de ${cuenta.email}.\n\n` +
          `Pierde el acceso al portal y se quitan las plantas que tenia asignadas. ` +
          `Lo que consulto queda en la bitacora de auditoria.\n\n` +
          `Si solo quieres quitarle la entrada por un tiempo, usa Desactivar.\n\n¿Borrar?`
        )) return;
        try {
          await del(`/usuarios/portal/${cuenta.id}`);
          closeModal();
          toast("Cuenta eliminada");
          onSaved?.();
        } catch (e) {
          toast(e.message, true);
        }
      });
    },
    async onSubmit(fd) {
      const sitios = fd.getAll("sitio");
      if (!sitios.length) throw new Error("Asigna al menos una planta: sin plantas la cuenta no ve nada");

      const tipo = fd.get("perfil") || "calidad";
      const pestanas = fd.getAll("pestana");
      if (tipo === "ama_llaves" && !pestanas.length) throw new Error("Marca al menos una sección que pueda ver el ama de llaves");
      if (esNueva) {
        const creada = await post("/usuarios/portal", {
          nombre_completo: (fd.get("nombre_completo") || "").trim(),
          email: correoSinTildes(fd.get("email")),
          password: fd.get("password"),
          sitios,
        });
        if (tipo === "ama_llaves") await put(`/usuarios/portal/${creada.id}/perfil`, { perfil: tipo, pestanas });
      } else {
        // Dos escrituras distintas: los datos de la cuenta y la lista de
        // plantas viven en tablas separadas (asa_usuarios y asa_usuario_sitios).
        await patch(`/usuarios/portal/${cuenta.id}`, {
          nombre_completo: (fd.get("nombre_completo") || "").trim(),
          email: correoSinTildes(fd.get("email")),
        });
        await put(`/usuarios/portal/${cuenta.id}/sitios`, { sitios });
        await put(`/usuarios/portal/${cuenta.id}/perfil`, { perfil: tipo, pestanas });
      }
      closeModal();
      toast(esNueva ? "Cuenta creada" : "Cuenta actualizada");
      onSaved?.();
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════
// ESTRATEGIA DE LOS PUNTOS
//
// La cadena completa, que es donde se pierde todo el mundo:
//
//   punto → estrategia_id → preguntas de esa estrategia
//                           cuyo tipo_punto_id sea el del punto (o "todos")
//
// Si el técnico no ve preguntas, es uno de estos tres casos:
//   · el punto no tiene estrategia asignada
//   · la estrategia que tiene no es la que estás editando
//   · las preguntas están en esa estrategia pero para OTRO tipo de punto
//
// La columna "Preguntas" del listado de puntos muestra el resultado final de
// esa cadena, así no hay que adivinar.
// ═════════════════════════════════════════════════════════════════════════
let ESTRATEGIAS_CACHE = null;

async function estrategiasLista() {
  if (!ESTRATEGIAS_CACHE) ESTRATEGIAS_CACHE = await get("/estrategias");
  return ESTRATEGIAS_CACHE;
}

function modalEstrategiaMasiva(sitioId, areas, tipos, estrategias, onSaved) {
  openModal({
    title: "Asignar estrategia en masa",
    large: true,
    bodyHTML:
      `<p class="text-muted">
         La estrategia decide qué preguntas ve el técnico al escanear. Filtra
         por tipo para aplicar la estrategia correcta a cada grupo de puntos.
       </p>` +
      campo("Área", `<select name="area_id"><option value="">Todas</option>${opciones(areas, null, (a) => a.id, (a) => a.nombre)}</select>`) +
      campo("Tipo de punto", `<select name="tipo_codigo"><option value="">Todos</option>${opciones(tipos, null, (t) => t.codigo, (t) => t.nombre)}</select>`) +
      campo("Estrategia a aplicar",
        `<select name="estrategia_id" required>${opciones(estrategias, null, (e) => e.id, (e) => e.nombre)}</select>`) +
      `<div id="estr-previa"></div>`,
    submitLabel: "Revisar",
    async onSubmit(fd) {
      const cuerpo = {
        sitio_id: sitioId,
        area_id: fd.get("area_id") || undefined,
        tipo_codigo: fd.get("tipo_codigo") || undefined,
        estrategia_id: fd.get("estrategia_id"),
      };
      const boton = $("#asa-modal-submit");

      if (boton.dataset.confirmar !== "si") {
        const r = await patch("/puntos/estrategia", { ...cuerpo, simular: true });
        const aviso =
          r.preguntas_para_ese_tipo === 0
            ? `<div style="margin-top:8px;color:#b91c1c">
                 Ojo: esa estrategia no tiene ninguna pregunta para ese tipo de punto.
                 El técnico seguiría viendo solo estado y nivel de actividad.
               </div>`
            : r.preguntas_para_ese_tipo != null
            ? `<div style="margin-top:8px">El técnico vería <strong>${r.preguntas_para_ese_tipo}</strong> pregunta(s).</div>`
            : "";
        $("#estr-previa").innerHTML = `
          <div class="resumen-import">
            Se cambiarían <strong>${r.cambiarian}</strong> punto(s).${aviso}
          </div>`;
        boton.dataset.confirmar = "si";
        boton.textContent = "Confirmar";
        boton.disabled = false;
        return;
      }

      const r = await patch("/puntos/estrategia", cuerpo);
      ESTRATEGIAS_CACHE = null;
      closeModal();
      toast(`${r.actualizados} puntos actualizados`);
      onSaved?.();
    },
  });
}

// Igual que en el servidor: "bávaro.x@hotel.com" → "bavaro.x@hotel.com"
function correoSinTildes(e) {
  return String(e || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "").toLowerCase();
}
