-- ============================================================================
-- 45_asistencia.sql — Ambiente y Salud RD (ASA SRL)
--
-- Entrada y salida de los técnicos con el QR del hotel (Técnicos → Asistencia).
-- Una fila por marca. Los hoteles activos, horarios y excepciones van en
-- asa_config_sistema (claves "asistencia" y "asistencia_horarios").
--
--   fecha   → el día de la jornada (una salida pasada la medianoche cuenta en
--             el día en que entró)
--   estado  → ok | revision (fuera del radio o sin GPS) | aprobada | anulada
--   origen  → qr (la app) | panel (agregada por la oficina, con motivo)
--
-- Es idempotente: se puede correr más de una vez.
-- ============================================================================

create table if not exists asa_asistencia (
  id                    uuid primary key default gen_random_uuid(),
  usuario_id            uuid not null references asa_usuarios(id) on delete cascade,
  usuario_nombre        text,
  sitio_id              uuid references asa_sitios(id) on delete set null,
  tipo                  text not null check (tipo in ('entrada', 'salida')),
  hora                  timestamptz not null default now(),
  fecha                 date not null,
  lat                   double precision,
  lng                   double precision,
  precision_m           int,
  distancia_m           int,
  fuera_radio           boolean not null default false,
  estado                text not null default 'ok' check (estado in ('ok', 'revision', 'aprobada', 'anulada')),
  nota                  text,
  motivo                text,
  enviada_despues       boolean not null default false,
  origen                text not null default 'qr' check (origen in ('qr', 'panel')),
  clave_local           text unique,
  registrado_por        uuid,
  registrado_por_nombre text,
  created_at            timestamptz not null default now()
);

create index if not exists asa_asistencia_fecha on asa_asistencia (fecha, usuario_id);
create index if not exists asa_asistencia_usuario_hora on asa_asistencia (usuario_id, hora desc);
create index if not exists asa_asistencia_sitio on asa_asistencia (sitio_id, fecha);

alter table asa_asistencia enable row level security;

notify pgrst, 'reload schema';

select count(*) as marcas from asa_asistencia;
