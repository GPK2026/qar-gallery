-- Whitelabel Schritt 2a: Datenbank-Funktionen der Lade-Plattform mandantenfähig.
-- Jede Funktion bekommt p_tenant (Standard 'hc'), damit die heute live laufenden
-- Edge Functions unverändert weiterarbeiten, bis sie umgestellt sind.
-- Eindeutigkeit je Mandant zusätzlich zu den bisherigen globalen Regeln
-- (die globalen werden entfernt, sobald alle Funktionen umgestellt sind).

create unique index if not exists charge_customer_cards_tenant_card on public.charge_customer_cards (tenant_id, card_norm);
create unique index if not exists charge_customers_tenant_email on public.charge_customers (tenant_id, lower(email)) where email is not null and email <> '';
create unique index if not exists charge_stations_tenant_project on public.charge_stations (tenant_id, project_id);
create unique index if not exists charge_inv_catalog_tenant_k on public.charge_inv_catalog (tenant_id, k);

drop function if exists public.charge_cust_json(uuid) cascade;
drop function if exists public.charge_admin_customer(uuid);
drop function if exists public.charge_admin_customers(text, integer);
drop function if exists public.charge_admin_daily(timestamptz, timestamptz, text);
drop function if exists public.charge_admin_import_customers(jsonb);
drop function if exists public.charge_admin_save_customer(jsonb);
drop function if exists public.charge_admin_search(text, timestamptz, timestamptz, integer);
drop function if exists public.charge_link_customer(uuid, text, text, text, text, text);

create function public.charge_cust_json(p_id uuid, p_tenant text default 'hc')
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('id', c.id, 'name', c.name, 'company', c.company, 'email', c.email, 'phone', c.phone, 'notes', c.notes,
    'source', c.source, 'created_at', c.created_at, 'updated_at', c.updated_at,
    'kind', c.kind, 'category', c.category, 'categories', c.categories, 'parent_id', c.parent_id,
    'parent_name', (select coalesce(p.company, p.name) from charge_customers p where p.id = c.parent_id and p.tenant_id = c.tenant_id),
    'parent_rates', (select p.rates from charge_customers p where p.id = c.parent_id and p.tenant_id = c.tenant_id),
    'members', (select count(*) from charge_customers m where m.parent_id = c.id and m.tenant_id = c.tenant_id),
    'address', c.address, 'website', c.website, 'tags', c.tags, 'stations', c.stations, 'rates', c.rates, 'terms', c.terms,
    'data_access', c.data_access, 'active', c.active, 'is_sim', c.is_sim,
    'access', (select jsonb_build_object('id', s.id, 'role', s.role, 'pin_hint', s.pin_hint, 'stations', s.stations, 'active', s.active, 'last_login_at', s.last_login_at, 'hourly_rate', s.hourly_rate, 'history_all', s.history_all) from charge_field_staff s where s.contact_id = c.id and s.tenant_id = c.tenant_id limit 1),
    'cards', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'card_no', k.card_no, 'emsp', k.emsp, 'status', k.status) order by k.id) from charge_customer_cards k where k.customer_id = c.id and k.tenant_id = c.tenant_id), '[]'::jsonb))
  from charge_customers c where c.id = p_id and c.tenant_id = p_tenant;
$function$;

create function public.charge_admin_customer(p_id uuid, p_tenant text default 'hc')
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select charge_cust_json(p_id, p_tenant) || jsonb_build_object('visits', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'started_at', s.started_at, 'station_id', s.station_id, 'connector', s.connector, 'outcome', s.outcome,
      'tickets', (select coalesce(jsonb_agg(distinct e.data->>'ticketNo'), '[]'::jsonb) from charge_support_events e where e.session_id = s.id and e.data ? 'ticketNo'),
      'cards', (select coalesce(jsonb_agg(distinct e.data->>'card'), '[]'::jsonb) from charge_support_events e where e.session_id = s.id and e.data ? 'card'))
      order by s.started_at desc)
    from charge_support_sessions s where s.customer_id = p_id and s.tenant_id = p_tenant), '[]'::jsonb))
  where exists (select 1 from charge_customers c where c.id = p_id and c.tenant_id = p_tenant);
$function$;

create function public.charge_admin_customers(q text default null, lim integer default 300, p_tenant text default 'hc')
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with p as (select '%' || replace(replace(replace(coalesce(q,''), '\', '\\'), '%', '\%'), '_', '\_') || '%' pat,
                    upper(regexp_replace(coalesce(q,''), '[^A-Za-z0-9]', '', 'g')) norm)
  select coalesce(jsonb_agg(x order by x->>'last_at' desc nulls last), '[]'::jsonb) from (
    select charge_cust_json(c.id, p_tenant) || jsonb_build_object(
      'visits', (select count(*) from charge_support_sessions s where s.customer_id = c.id and s.tenant_id = p_tenant),
      'tickets', (select count(distinct e.data->>'ticketNo') from charge_support_events e join charge_support_sessions s on s.id = e.session_id where s.customer_id = c.id and s.tenant_id = p_tenant and e.type in ('ticket_submit','incident_plus')),
      'last_at', (select max(s.started_at) from charge_support_sessions s where s.customer_id = c.id and s.tenant_id = p_tenant)) x
    from charge_customers c, p
    where c.tenant_id = p_tenant and (coalesce(q,'') = '' or coalesce(c.name,'') ilike p.pat or coalesce(c.company,'') ilike p.pat or coalesce(c.email,'') ilike p.pat
      or coalesce(c.phone,'') ilike p.pat or coalesce(c.notes,'') ilike p.pat
      or (length(p.norm) >= 3 and exists (select 1 from charge_customer_cards k where k.customer_id = c.id and k.tenant_id = p_tenant and (k.card_norm like '%' || p.norm || '%' or coalesce(k.emsp,'') ilike p.pat))))
    limit lim) t;
$function$;

create function public.charge_admin_daily(d_from timestamptz, d_to timestamptz, station text default null, p_tenant text default 'hc')
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('d', d, 'h', h, 'outcome', outcome, 'n', n) order by d, h), '[]'::jsonb) from (
    select to_char(started_at at time zone 'Europe/Berlin', 'YYYY-MM-DD') d,
           extract(hour from started_at at time zone 'Europe/Berlin')::int h,
           coalesce(outcome,'open') outcome, count(*) n
    from charge_support_sessions
    where tenant_id = p_tenant and started_at between d_from and d_to and (station is null or station_id = station) and event_count > 1 and not is_sim
    group by 1, 2, 3) x;
$function$;

create function public.charge_admin_import_customers(p_rows jsonb, p_tenant text default 'hc')
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare r jsonb; v_id uuid; v_norm text; v_email text; c_new int := 0; c_upd int := 0; c_cards int := 0; c_skip int := 0;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    v_norm := nullif(upper(regexp_replace(coalesce(r->>'card_no',''), '[^A-Za-z0-9]', '', 'g')), '');
    v_email := nullif(lower(trim(coalesce(r->>'email',''))), '');
    if v_norm is null and v_email is null and nullif(trim(coalesce(r->>'name','')),'') is null then c_skip := c_skip + 1; continue; end if;
    v_id := null;
    if v_norm is not null then select customer_id into v_id from charge_customer_cards where card_norm = v_norm and tenant_id = p_tenant; end if;
    if v_id is null and v_email is not null then select id into v_id from charge_customers where lower(email) = v_email and tenant_id = p_tenant limit 1; end if;
    if v_id is null then
      insert into charge_customers (tenant_id, name, company, email, phone, notes, source)
      values (p_tenant, nullif(trim(r->>'name'),''), nullif(trim(r->>'company'),''), v_email, nullif(trim(r->>'phone'),''), nullif(trim(r->>'notes'),''), 'csv') returning id into v_id;
      c_new := c_new + 1;
    else
      update charge_customers set name = coalesce(nullif(trim(r->>'name'),''), name), company = coalesce(nullif(trim(r->>'company'),''), company),
        email = coalesce(v_email, email), phone = coalesce(nullif(trim(r->>'phone'),''), phone), notes = coalesce(nullif(trim(r->>'notes'),''), notes),
        source = case when source = 'auto' then 'csv' else source end, updated_at = now() where id = v_id and tenant_id = p_tenant;
      c_upd := c_upd + 1;
    end if;
    if v_norm is not null then
      insert into charge_customer_cards (tenant_id, customer_id, card_no, card_norm, emsp, status)
      values (p_tenant, v_id, upper(trim(r->>'card_no')), v_norm, nullif(trim(r->>'emsp'),''), coalesce(nullif(lower(trim(r->>'status')),''), 'aktiv'))
      on conflict (tenant_id, card_norm) do update set emsp = coalesce(excluded.emsp, charge_customer_cards.emsp),
        status = case when excluded.status in ('aktiv','gesperrt','unbekannt') then excluded.status else charge_customer_cards.status end;
      c_cards := c_cards + 1;
    end if;
  end loop;
  return jsonb_build_object('created', c_new, 'updated', c_upd, 'cards', c_cards, 'skipped', c_skip);
end $function$;

create function public.charge_admin_save_customer(p jsonb, p_tenant text default 'hc')
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_id uuid := nullif(p->>'id','')::uuid; k jsonb; v_norm text; v_keep bigint[] := '{}'; v_cid bigint;
begin
  if v_id is null then
    insert into charge_customers (tenant_id, name, company, email, phone, notes, source)
    values (p_tenant, nullif(trim(p->>'name'),''), nullif(trim(p->>'company'),''), nullif(lower(trim(p->>'email')),''), nullif(trim(p->>'phone'),''), nullif(p->>'notes',''), 'manual') returning id into v_id;
  else
    if not exists (select 1 from charge_customers where id = v_id and tenant_id = p_tenant) then raise exception 'Kunde nicht gefunden'; end if;
    update charge_customers set name = nullif(trim(p->>'name'),''), company = nullif(trim(p->>'company'),''), email = nullif(lower(trim(p->>'email')),''),
      phone = nullif(trim(p->>'phone'),''), notes = nullif(p->>'notes',''), updated_at = now() where id = v_id and tenant_id = p_tenant;
  end if;
  for k in select * from jsonb_array_elements(coalesce(p->'cards','[]'::jsonb)) loop
    v_norm := nullif(upper(regexp_replace(coalesce(k->>'card_no',''), '[^A-Za-z0-9]', '', 'g')), '');
    continue when v_norm is null;
    if exists (select 1 from charge_customer_cards where card_norm = v_norm and tenant_id = p_tenant and customer_id <> v_id) then
      raise exception 'Karte % gehört bereits zu einem anderen Kunden', k->>'card_no';
    end if;
    insert into charge_customer_cards (tenant_id, customer_id, card_no, card_norm, emsp, status)
    values (p_tenant, v_id, upper(trim(k->>'card_no')), v_norm, nullif(trim(k->>'emsp'),''), coalesce(nullif(k->>'status',''),'aktiv'))
    on conflict (tenant_id, card_norm) do update set card_no = excluded.card_no, emsp = excluded.emsp, status = excluded.status
    returning id into v_cid;
    v_keep := v_keep || v_cid;
  end loop;
  delete from charge_customer_cards where customer_id = v_id and tenant_id = p_tenant and not (id = any(v_keep));
  return charge_cust_json(v_id, p_tenant);
end $function$;

create function public.charge_admin_search(q text, d_from timestamptz default null, d_to timestamptz default null, lim integer default 40, p_tenant text default 'hc')
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with p as (
    select '%' || replace(replace(replace(coalesce(q,''), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat,
           upper(regexp_replace(coalesce(q,''), '[^A-Za-z0-9]', '', 'g')) as norm,
           coalesce(d_from, '-infinity'::timestamptz) f, coalesce(d_to, 'infinity'::timestamptz) t
  ),
  inc as (
    select i.ticket_no, i.station_id, i.connector, i.title, i.status, i.created_at, i.reports,
      case when i.ticket_no ilike p.pat then 'Vorgangsnummer'
           when coalesce(i.title,'') ilike p.pat then 'Problem: ' || i.title
           when i.subscribers::text ilike p.pat then 'Info-Mail: ' || (select string_agg(x->>'email', ', ') from jsonb_array_elements(i.subscribers) x)
           else 'Notiz: ' || left((select string_agg(x->>'text', ' · ') from jsonb_array_elements(i.notes) x), 160) end as hit
    from charge_support_incidents i, p
    where i.tenant_id = p_tenant and i.created_at between p.f and p.t
      and (i.ticket_no ilike p.pat or coalesce(i.title,'') ilike p.pat or i.notes::text ilike p.pat or i.subscribers::text ilike p.pat)
    order by i.created_at desc limit lim
  ),
  evh as (
    select distinct on (e.session_id) e.session_id, e.type, e.at, e.data
    from charge_support_events e, p
    where e.tenant_id = p_tenant and e.at between p.f and p.t and e.data::text ilike p.pat
    order by e.session_id, e.at desc
  ),
  ses as (
    select s.id, s.station_id, s.connector, s.started_at, s.outcome, s.contact,
      case when evh.session_id is not null then evh.type else 'contact' end as hit_type,
      case when evh.session_id is not null then left(coalesce(evh.data->>'text', evh.data->>'desc', evh.data->>'ticketNo', evh.data->>'contact', evh.data->>'card', evh.data::text), 200)
           else s.contact end as hit
    from charge_support_sessions s cross join p
    left join evh on evh.session_id = s.id
    where s.tenant_id = p_tenant and s.started_at between p.f and p.t
      and (evh.session_id is not null or coalesce(s.contact,'') ilike p.pat or s.id::text ilike p.pat)
    order by s.started_at desc limit lim
  ),
  cus as (
    select c.id, c.name, c.company, c.email, c.phone,
      (select string_agg(k.card_no || coalesce(' · ' || k.emsp, ''), ', ') from charge_customer_cards k where k.customer_id = c.id and k.tenant_id = p_tenant) as cards
    from charge_customers c, p
    where c.tenant_id = p_tenant and (coalesce(c.name,'') ilike p.pat or coalesce(c.company,'') ilike p.pat or coalesce(c.email,'') ilike p.pat
       or coalesce(c.phone,'') ilike p.pat or coalesce(c.notes,'') ilike p.pat
       or (length(p.norm) >= 3 and exists (select 1 from charge_customer_cards k where k.customer_id = c.id and k.tenant_id = p_tenant and (k.card_norm like '%' || p.norm || '%' or coalesce(k.emsp,'') ilike p.pat))))
    order by c.updated_at desc limit lim
  ),
  sta as (
    select st.id, st.project_id, st.name, st.address
    from charge_stations st, p
    where st.tenant_id = p_tenant and (st.id ilike p.pat or coalesce(st.project_id,'') ilike p.pat or coalesce(st.name,'') ilike p.pat
       or coalesce(st.address,'') ilike p.pat or st.connectors::text ilike p.pat or st.chargers::text ilike p.pat)
    limit 20
  )
  select case when length(trim(coalesce(q,''))) < 2 then jsonb_build_object('incidents','[]'::jsonb,'sessions','[]'::jsonb,'stations','[]'::jsonb,'customers','[]'::jsonb)
  else jsonb_build_object(
    'incidents', coalesce((select jsonb_agg(to_jsonb(inc)) from inc), '[]'::jsonb),
    'sessions',  coalesce((select jsonb_agg(to_jsonb(ses)) from ses), '[]'::jsonb),
    'customers', coalesce((select jsonb_agg(to_jsonb(cus)) from cus), '[]'::jsonb),
    'stations',  coalesce((select jsonb_agg(to_jsonb(sta)) from sta), '[]'::jsonb)) end;
$function$;

-- Kundenzuordnung aus der Kunden-App (charge-support). Mandant ergibt sich aus der Sitzung.
create function public.charge_link_customer(p_session uuid, p_email text, p_phone text, p_card text, p_emsp text, p_name text, p_tenant text default null)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_tenant text := coalesce(p_tenant, (select tenant_id from charge_support_sessions where id = p_session), 'hc');
  v_norm text := nullif(upper(regexp_replace(coalesce(p_card,''), '[^A-Za-z0-9]', '', 'g')), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), '');
  v_email text := nullif(lower(trim(coalesce(p_email,''))), '');
  v_id uuid; v_by text;
  v_card_id bigint; v_card_no text; v_card_emsp text; v_card_status text;
  v_name text; v_company text; v_source text;
begin
  if v_norm is null and v_email is null and v_phone is null then return null; end if;
  if v_norm is not null then
    select id, customer_id, card_no, emsp, status into v_card_id, v_id, v_card_no, v_card_emsp, v_card_status
      from charge_customer_cards where card_norm = v_norm and tenant_id = v_tenant;
    if v_id is not null then v_by := 'card'; end if;
  end if;
  if v_id is null and v_email is not null then
    select id into v_id from charge_customers where lower(email) = v_email and tenant_id = v_tenant limit 1; if v_id is not null then v_by := 'email'; end if;
  end if;
  if v_id is null and v_phone is not null and length(v_phone) >= 6 then
    select id into v_id from charge_customers where regexp_replace(coalesce(phone,''), '\D', '', 'g') = v_phone and tenant_id = v_tenant limit 1; if v_id is not null then v_by := 'phone'; end if;
  end if;
  if v_id is null then
    insert into charge_customers (tenant_id, name, email, phone, source) values (v_tenant, nullif(trim(p_name),''), v_email, nullif(trim(p_phone),''), 'auto') returning id into v_id;
    v_by := 'new';
  else
    update charge_customers set
      email = coalesce(nullif(email,''), v_email), phone = coalesce(nullif(phone,''), nullif(trim(p_phone),'')),
      name = coalesce(nullif(name,''), nullif(trim(p_name),'')), updated_at = now() where id = v_id;
  end if;
  if v_norm is not null and v_card_id is null then
    insert into charge_customer_cards (tenant_id, customer_id, card_no, card_norm, emsp, status)
      values (v_tenant, v_id, upper(trim(p_card)), v_norm, nullif(trim(p_emsp),''), 'unbekannt') on conflict (tenant_id, card_norm) do nothing;
  end if;
  if p_session is not null then update charge_support_sessions set customer_id = v_id where id = p_session and tenant_id = v_tenant; end if;
  select name, company, source into v_name, v_company, v_source from charge_customers where id = v_id;
  return jsonb_build_object('id', v_id, 'name', v_name, 'company', v_company, 'source', v_source, 'by', v_by,
    'known', v_by <> 'new' and v_source <> 'auto',
    'card', case when v_card_id is not null then jsonb_build_object('no', v_card_no, 'emsp', v_card_emsp, 'status', v_card_status) end);
end $function$;

revoke all on function public.charge_cust_json(uuid, text), public.charge_admin_customer(uuid, text), public.charge_admin_customers(text, integer, text),
  public.charge_admin_daily(timestamptz, timestamptz, text, text), public.charge_admin_import_customers(jsonb, text), public.charge_admin_save_customer(jsonb, text),
  public.charge_admin_search(text, timestamptz, timestamptz, integer, text), public.charge_link_customer(uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.charge_cust_json(uuid, text), public.charge_admin_customer(uuid, text), public.charge_admin_customers(text, integer, text),
  public.charge_admin_daily(timestamptz, timestamptz, text, text), public.charge_admin_import_customers(jsonb, text), public.charge_admin_save_customer(jsonb, text),
  public.charge_admin_search(text, timestamptz, timestamptz, integer, text), public.charge_link_customer(uuid, text, text, text, text, text, text) to service_role;

-- (2c, live 25.12.2026) Einstellungen je Mandant: Primärschlüssel (tenant_id, key) statt (key)
alter table public.charge_support_config drop constraint charge_support_config_pkey;
alter table public.charge_support_config add primary key (tenant_id, key);
