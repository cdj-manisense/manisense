-- ══════════════════════════════════════════════════════════════════
-- EL ONCE INICIAL — Biblioteca de tareas del club
--
-- Hasta ahora cada tarea sólo la veía su propio espacio. Esto permite
-- que lo que prepara un entrenador le sirva a otro: las tareas se
-- comparten con el club salvo que su autor las marque como privadas,
-- y quien quiera una se la copia a su librería.
--
-- LO QUE NO HACE: las SESIONES no se comparten nunca. Llevan asistencia
-- y nombres de jugadores, que son menores. Aquí sólo se tocan tareas.
--
-- "El club" es esta misma base de datos: cada app tiene su propio
-- proyecto de Supabase, así que ser miembro de algún espacio de aquí ya
-- es ser del club. No hace falta inventar una tabla de clubes.
--
-- Aplicar después de 01..08. Idempotente: se puede volver a ejecutar.
-- ══════════════════════════════════════════════════════════════════

-- ─────────────── 1. Visibilidad de cada tarea ───────────────
-- Por defecto 'club': se comparte salvo que lo ocultes, que es como
-- Iván quiere que funcione. Las tareas que ya existían quedan
-- compartidas; el interruptor de la pizarra permite volverlas privadas.
alter table public.tareas
  add column if not exists visibilidad text not null default 'club';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'tareas_visibilidad_valida'
  ) then
    alter table public.tareas
      add constraint tareas_visibilidad_valida
      check (visibilidad in ('club','privada'));
  end if;
end $$;

create index if not exists idx_tareas_biblioteca
  on public.tareas(visibilidad, actualizado_en desc);

-- ─────────────── 2. ¿Soy del club? ───────────────
-- SECURITY DEFINER por lo mismo que los otros ayudantes: si consultara
-- `miembros` con las reglas normales, las reglas se llamarían a sí mismas.
create or replace function public.tengo_espacio()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.miembros where perfil_id = auth.uid()
  );
$$;

-- ─────────────── 3. Permiso de lectura añadido ───────────────
-- Postgres junta las políticas de SELECT con O, así que esta SUMA a la
-- que ya había (`p_tareas_sel`, las de mi espacio) en vez de sustituirla.
-- Escribir sigue estando sólo en el espacio propio: no se tocan las
-- políticas de insert, update ni delete.
drop policy if exists p_tareas_sel_club on public.tareas;
create policy p_tareas_sel_club on public.tareas for select using (
  visibilidad = 'club' and public.tengo_espacio()
);

-- ─────────────── 4. Categoría a partir del nombre del equipo ───────────────
-- Mismo criterio que `ordenaEquipos()` en oi-sesion.js y que
-- `campoDeEquipo()` en pizarra.html: se busca la palabra dentro del
-- nombre, sin tildes y en minúsculas. Una sola regla en toda la app.
create or replace function public.categoria_de(p_nombre text)
returns text language sql immutable as $$
  select case
    when n like '%querubin%'   then 'Querubin'
    when n like '%prebenjamin%' then 'Prebenjamin'
    when n like '%benjamin%'   then 'Benjamin'
    when n like '%alevin%'     then 'Alevin'
    when n like '%infantil%'   then 'Infantil'
    when n like '%cadete%'     then 'Cadete'
    when n like '%juvenil%'    then 'Juvenil'
    when n like '%amateur%'    then 'Amateur'
    when n like '%senior%'     then 'Senior'
    when n like '%veterano%'   then 'Veterano'
    else 'Otros'
  end
  from (select lower(translate(coalesce(p_nombre,''),
        'áàäâéèëêíìïîóòöôúùüûÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛ',
        'aaaaeeeeiiiioooouuuuAAAAEEEEIIIIOOOOUUUU')) as n) x;
$$;

-- ─────────────── 5. El listado de la biblioteca ───────────────
-- Devuelve la ficha de cada tarea compartida SIN el JSON, que es lo
-- pesado: la tarea entera se pide sólo al abrirla o al copiarla.
-- Deja fuera las de mis propios espacios, que ya están en mi librería.
create or replace function public.biblioteca_club()
returns table (
  id uuid,
  espacio_id uuid,
  equipo text,
  categoria text,
  nombre text,
  fase text,
  autor text,
  actualizado_en timestamptz
)
-- SECURITY DEFINER a propósito: tiene que cruzar `espacios` y `perfiles`,
-- y las reglas de esas dos tablas sólo dejan ver las de mis espacios. La
-- puerta la guarda el propio WHERE: sólo tareas compartidas y sólo si
-- quien pregunta es del club.
language sql security definer stable set search_path = public as $$
  select t.id, t.espacio_id, e.nombre,
         public.categoria_de(e.nombre),
         t.nombre, t.fase,
         coalesce(p.nombre, ''),
         t.actualizado_en
  from public.tareas t
  join public.espacios e on e.id = t.espacio_id
  left join public.perfiles p on p.id = t.creado_por
  where t.visibilidad = 'club'
    and public.tengo_espacio()
    and not public.es_miembro(t.espacio_id)
  order by t.actualizado_en desc;
$$;

grant execute on function public.tengo_espacio()   to authenticated;
grant execute on function public.categoria_de(text) to authenticated;
grant execute on function public.biblioteca_club() to authenticated;
