create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Guest' check (char_length(display_name) between 1 and 40),
  avatar_url text,
  locale text not null default 'ar' check (char_length(locale) between 2 and 12),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  video_url text not null check (video_url ~ '^https?://'),
  poster_url text,
  is_public boolean not null default true,
  pin_hash text,
  playback_state text not null default 'paused' check (playback_state in ('playing','paused')),
  position_seconds double precision not null default 0 check (position_seconds >= 0),
  playback_rate double precision not null default 1 check (playback_rate between 0.25 and 2),
  state_changed_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '3 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rooms_public_idx on public.rooms (is_public, expires_at desc);
create index rooms_owner_idx on public.rooms (owner_id, created_at desc);

create table public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index room_members_user_idx on public.room_members (user_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  source_locale text not null default 'ar',
  reply_to uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index messages_room_idx on public.messages (room_id, created_at);

create table public.message_translations (
  message_id uuid not null references public.messages(id) on delete cascade,
  target_locale text not null,
  body text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, target_locale)
);

create or replace function public.is_room_member(p_room uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.room_members where room_id = p_room and user_id = auth.uid());
$$;
create or replace function public.is_room_admin(p_room uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.room_members where room_id = p_room and user_id = auth.uid() and role in ('owner','admin'));
$$;
create or replace function public.server_now()
returns timestamptz language sql stable as $$ select now(); $$;

create or replace function public.touch_room_playback()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.playback_state is distinct from old.playback_state
     or new.position_seconds is distinct from old.position_seconds
     or new.playback_rate is distinct from old.playback_rate then
    new.state_changed_at := now();
  end if;
  return new;
end $$;
create trigger rooms_touch before update on public.rooms
  for each row execute function public.touch_room_playback();

create or replace function public.add_owner_member()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.room_members (room_id, user_id, role) values (new.id, new.owner_id, 'owner')
  on conflict do nothing;
  return new;
end $$;
create trigger rooms_owner_member after insert on public.rooms
  for each row execute function public.add_owner_member();

create or replace function public.hash_room_pin()
returns trigger language plpgsql as $$
begin
  if new.pin_hash is not null and new.pin_hash !~ '^\$2[aby]\$' then
    new.pin_hash := crypt(new.pin_hash, gen_salt('bf'));
  end if;
  return new;
end $$;
create trigger rooms_hash_pin before insert or update of pin_hash on public.rooms
  for each row execute function public.hash_room_pin();

create or replace function public.join_room(p_code text, p_pin text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_room public.rooms%rowtype;
begin
  if auth.uid() is null then raise exception 'auth required'; end if;
  select * into v_room from public.rooms where code = upper(p_code) and expires_at > now();
  if not found then raise exception 'room not found'; end if;
  if v_room.pin_hash is not null and (p_pin is null or v_room.pin_hash <> crypt(p_pin, v_room.pin_hash)) then
    raise exception 'invalid pin';
  end if;
  insert into public.room_members (room_id, user_id, role)
  values (v_room.id, auth.uid(), case when v_room.owner_id = auth.uid() then 'owner' else 'member' end)
  on conflict (room_id, user_id) do update set last_seen_at = now();
  return v_room.id;
end $$;

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_translations enable row level security;

create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_insert on public.profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy rooms_read on public.rooms for select to authenticated
  using (is_public or owner_id = auth.uid() or public.is_room_member(id));
create policy rooms_insert on public.rooms for insert to authenticated with check (owner_id = auth.uid());
create policy rooms_update on public.rooms for update to authenticated
  using (public.is_room_admin(id)) with check (public.is_room_admin(id));
create policy rooms_delete on public.rooms for delete to authenticated using (owner_id = auth.uid());

create policy members_read on public.room_members for select to authenticated using (public.is_room_member(room_id));
create policy members_update_self on public.room_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy members_delete on public.room_members for delete to authenticated
  using (user_id = auth.uid() or public.is_room_admin(room_id));

create policy messages_read on public.messages for select to authenticated using (public.is_room_member(room_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_room_member(room_id));
create policy messages_update on public.messages for update to authenticated
  using (sender_id = auth.uid() or public.is_room_admin(room_id))
  with check (sender_id = auth.uid() or public.is_room_admin(room_id));
create policy messages_delete on public.messages for delete to authenticated
  using (sender_id = auth.uid() or public.is_room_admin(room_id));

create policy translations_read on public.message_translations for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.is_room_member(m.room_id)));
create policy translations_insert on public.message_translations for insert to authenticated
  with check (exists (select 1 from public.messages m where m.id = message_id and public.is_room_member(m.room_id)));

revoke all on public.rooms from anon, authenticated;
grant select (id, code, owner_id, title, description, video_url, poster_url, is_public,
  playback_state, position_seconds, playback_rate, state_changed_at, expires_at, created_at, updated_at)
  on public.rooms to authenticated;
grant insert (code, owner_id, title, description, video_url, poster_url, is_public, pin_hash, expires_at)
  on public.rooms to authenticated;
grant update (title, description, video_url, poster_url, is_public, pin_hash,
  playback_state, position_seconds, playback_rate, expires_at) on public.rooms to authenticated;
grant delete on public.rooms to authenticated;
grant select, insert, update, delete on public.profiles, public.room_members, public.messages, public.message_translations to authenticated;
grant execute on function public.join_room(text, text), public.server_now() to authenticated;

alter publication supabase_realtime add table public.rooms, public.room_members, public.messages, public.message_translations;
