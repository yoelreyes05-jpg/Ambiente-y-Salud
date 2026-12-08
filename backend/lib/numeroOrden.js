// lib/numeroOrden.js — Número legible de las órdenes de trabajo (ASA-000123)
//
// Antes el número era "cuántas órdenes hay + 1". Al borrar una orden la cuenta
// bajaba y el siguiente número ya existía: Supabase rechazaba la orden nueva
// con "duplicate key value violates unique constraint
// asa_ordenes_trabajo_numero_orden_key". Ahora se parte del número más alto
// que existe y, si dos órdenes se crean al mismo tiempo y chocan, se prueba
// con el siguiente.
import { supabase } from "./supabaseClient.js";

const formatear = (n) => `ASA-${String(n).padStart(6, "0")}`;

async function siguienteNumero() {
  const { data, error } = await supabase
    .from("asa_ordenes_trabajo")
    .select("numero_orden")
    .like("numero_orden", "ASA-%")
    .order("numero_orden", { ascending: false })
    .limit(1);
  if (error) throw error;
  return (Number(String(data?.[0]?.numero_orden || "").replace(/\D/g, "")) || 0) + 1;
}

// Inserta la orden con el siguiente número libre. Devuelve { data, error }
// como una inserción normal de Supabase.
export async function insertarOrdenConNumero(fila) {
  let n = await siguienteNumero();
  for (let intento = 0; intento < 10; intento++) {
    const r = await supabase
      .from("asa_ordenes_trabajo")
      .insert([{ ...fila, numero_orden: formatear(n) }])
      .select()
      .single();
    const duplicado = r.error && (r.error.code === "23505" || /duplicate key/i.test(r.error.message || "")) && /numero_orden/.test(r.error.message || "");
    if (!duplicado) return r;
    n++;
  }
  return { data: null, error: { message: "No se pudo asignar un número a la orden. Intenta de nuevo en unos segundos." } };
}
