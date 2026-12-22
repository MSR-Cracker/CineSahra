import { LockKey, MagnifyingGlass, PencilSimple, Play, Plus, Trash, UsersThree } from '@phosphor-icons/react';
import { useCallback, useEffect, useState } from 'react';
import { t, type Locale } from '../lib/i18n';
import { ensureProfile, generateRoomCode, supabase, updateProfile } from '../lib/supabase';
import type { Profile, Room } from '../lib/types';
import { ErrorBox, LanguageSwitcher, Logo, RoomSkeleton } from './ui';

interface Props {
  locale: Locale;
  onLocale: (locale: Locale) => void;
  onHome: () => void;
  onOpenRoom: (code: string) => void;
}

interface RoomForm {
  title: string;
  videoUrl: string;
  posterUrl: string;
  description: string;
  isPublic: boolean;
  pin: string;
}

const EMPTY_FORM: RoomForm = { title: '', videoUrl: '', posterUrl: '', description: '', isPublic: true, pin: '' };

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export default function Lobby({ locale, onLocale, onHome, onOpenRoom }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [memberCounts, setMemberCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'public' | 'mine'>('public');
  const [joinCode, setJoinCode] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Room | null>(null);
  const [form, setForm] = useState<RoomForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await ensureProfile(locale);
      setProfile(me);
      setName(me.display_name);
      const { data, error: roomsError } = await supabase
        .from('rooms')
        .select('*')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(60);
      if (roomsError) throw roomsError;
      const list = (data ?? []) as Room[];
      setRooms(list);
      if (list.length > 0) {
        const { data: members } = await supabase
          .from('room_members')
          .select('room_id')
          .in('room_id', list.map((r) => r.id));
        const counts: Record<string, number> = {};
        for (const m of members ?? []) counts[m.room_id] = (counts[m.room_id] ?? 0) + 1;
        setMemberCounts(counts);
      }
    } catch {
      setError(t(locale, 'errorAuth'));
    } finally {
      setLoading(false);
    }
    // locale only seeds the first profile; reloading on switch is wasteful
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Initial data fetch from Supabase; setState happens after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const visible = rooms.filter((room) => {
    if (tab === 'public' && !room.is_public) return false;
    if (tab === 'mine' && room.owner_id !== profile?.id) return false;
    return room.title.toLowerCase().includes(query.trim().toLowerCase());
  });

  const join = async (code: string, pin?: string) => {
    setJoining(true);
    setJoinError(null);
    try {
      await ensureProfile(locale);
      const { error: rpcError } = await supabase.rpc('join_room', {
        p_code: code.trim().toUpperCase(),
        p_pin: pin?.trim() ? pin.trim() : null,
      });
      if (rpcError) {
        setJoinError(rpcError.message.includes('invalid pin') ? t(locale, 'wrongPin') : t(locale, 'roomNotFound'));
        return;
      }
      onOpenRoom(code.trim().toUpperCase());
    } catch {
      setJoinError(t(locale, 'errorGeneric'));
    } finally {
      setJoining(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (room: Room) => {
    setEditing(room);
    setForm({
      title: room.title,
      videoUrl: room.video_url,
      posterUrl: room.poster_url ?? '',
      description: room.description,
      isPublic: room.is_public,
      pin: '',
    });
    setFormError(null);
    setShowForm(true);
  };

  const saveRoom = async () => {
    if (!form.title.trim()) return setFormError(t(locale, 'invalidTitle'));
    if (!isHttpUrl(form.videoUrl)) return setFormError(t(locale, 'invalidVideo'));
    if (form.pin && !/^\d{4,6}$/.test(form.pin.trim())) return setFormError(t(locale, 'invalidPin'));
    setSaving(true);
    setFormError(null);
    try {
      const me = profile ?? (await ensureProfile(locale));
      if (editing) {
        const patch: Record<string, unknown> = {
          title: form.title.trim(),
          video_url: form.videoUrl.trim(),
          poster_url: form.posterUrl.trim() || null,
          description: form.description.trim(),
          is_public: form.isPublic,
        };
        if (form.pin.trim()) patch.pin_hash = form.pin.trim();
        const { error: updateError } = await supabase.from('rooms').update(patch).eq('id', editing.id);
        if (updateError) throw updateError;
        setShowForm(false);
        await load();
      } else {
        let created: Room | null = null;
        for (let attempt = 0; attempt < 5 && !created; attempt++) {
          const { data, error: insertError } = await supabase
            .from('rooms')
            .insert({
              code: generateRoomCode(),
              owner_id: me.id,
              title: form.title.trim(),
              video_url: form.videoUrl.trim(),
              poster_url: form.posterUrl.trim() || null,
              description: form.description.trim(),
              is_public: form.isPublic,
              pin_hash: form.pin.trim() || null,
            })
            .select('*')
            .single();
          if (!insertError && data) created = data as Room;
          else if (insertError && !insertError.message.toLowerCase().includes('duplicate')) throw insertError;
        }
        if (!created) throw new Error('code collision');
        onOpenRoom(created.code);
      }
    } catch {
      setFormError(t(locale, 'errorGeneric'));
    } finally {
      setSaving(false);
    }
  };

  const deleteRoom = async (room: Room) => {
    if (!window.confirm(t(locale, 'deleteConfirm'))) return;
    await supabase.from('rooms').delete().eq('id', room.id);
    await load();
  };

  const saveName = async () => {
    if (!profile || !name.trim()) return;
    await updateProfile(profile.id, { display_name: name.trim() });
    setProfile({ ...profile, display_name: name.trim() });
  };

  return (
    <div className="min-h-screen bg-base px-4 pb-16">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 py-6">
        <Logo locale={locale} onHome={onHome} />
        <div className="flex items-center gap-3">
          <LanguageSwitcher locale={locale} onChange={onLocale} />
          <button type="button" className="btn-small" onClick={openCreate}>
            <Plus size={16} aria-hidden />
            {t(locale, 'createRoom')}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl">
        <h1 className="heading-3">{t(locale, 'lobbyTitle')}</h1>
        <p className="body-3 mt-2 text-muted">{t(locale, 'lobbySub')}</p>

        <div className="mt-8 grid gap-4 lg:grid-cols-[1fr_360px]">
          <section aria-label={t(locale, 'publicRooms')}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex rounded-full border border-line bg-surface p-1" role="tablist">
                {(['public', 'mine'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    className={`rounded-full px-4 py-2 button-sm transition duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      tab === key ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {t(locale, key === 'public' ? 'publicRooms' : 'myRooms')}
                  </button>
                ))}
              </div>
              <label className="relative flex-1 min-w-48">
                <MagnifyingGlass size={18} className="absolute start-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
                <span className="sr-only">{t(locale, 'searchRooms')}</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t(locale, 'searchRooms')}
                  className="field ps-11"
                />
              </label>
            </div>

            <div className="mt-6">
              {loading ? (
                <RoomSkeleton />
              ) : error ? (
                <ErrorBox message={error} onRetry={() => void load()} locale={locale} />
              ) : visible.length === 0 ? (
                <div className="card p-8 text-center">
                  <p className="body-3 text-muted">{query ? t(locale, 'noResults') : t(locale, 'noRooms')}</p>
                  <button type="button" className="btn-primary mt-6" onClick={openCreate}>
                    <Plus size={18} aria-hidden />
                    {t(locale, 'createRoom')}
                  </button>
                </div>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2">
                  {visible.map((room) => (
                    <li key={room.id} className="card overflow-hidden transition duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1">
                      {room.poster_url ? (
                        <img src={room.poster_url} alt="" className="aspect-video w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex aspect-video w-full items-center justify-center bg-surface-2 text-accent">
                          <Play size={40} weight="fill" aria-hidden />
                        </div>
                      )}
                      <div className="p-6">
                        <div className="flex items-start justify-between gap-3">
                          <h2 className="heading-6">{room.title}</h2>
                          <span className="chip shrink-0">
                            {room.playback_state === 'playing' ? t(locale, 'playing') : t(locale, 'paused')}
                          </span>
                        </div>
                        {room.description && <p className="body-6 mt-2 text-muted">{room.description}</p>}
                        <p className="caption-2 mt-3 inline-flex items-center gap-2 text-muted">
                          <UsersThree size={16} aria-hidden />
                          {memberCounts[room.id] ?? 0} {t(locale, 'membersCount')} · {room.code}
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button type="button" className="btn-small" disabled={joining} onClick={() => void join(room.code)}>
                            {t(locale, 'join')}
                          </button>
                          {room.owner_id === profile?.id && (
                            <>
                              <button type="button" className="icon-btn" aria-label={t(locale, 'editRoom')} onClick={() => openEdit(room)}>
                                <PencilSimple size={18} aria-hidden />
                              </button>
                              <button type="button" className="icon-btn" aria-label={t(locale, 'deleteRoom')} onClick={() => void deleteRoom(room)}>
                                <Trash size={18} aria-hidden />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <aside className="space-y-4">
            <section className="card p-6" aria-label={t(locale, 'joinByCode')}>
              <h2 className="heading-6 inline-flex items-center gap-2">
                <LockKey size={20} className="text-accent" aria-hidden />
                {t(locale, 'joinByCode')}
              </h2>
              <label className="mt-4 block">
                <span className="caption-1 text-muted">{t(locale, 'roomCode')}</span>
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                  placeholder="ABC123"
                  className="field mt-2 text-center tracking-widest"
                  autoComplete="off"
                />
              </label>
              <label className="mt-3 block">
                <span className="caption-1 text-muted">{t(locale, 'fieldPin')}</span>
                <input
                  value={joinPin}
                  onChange={(e) => setJoinPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  className="field mt-2 text-center tracking-widest"
                  autoComplete="off"
                />
              </label>
              {joinError && (
                <p role="alert" className="body-6 mt-3 text-danger">
                  {joinError}
                </p>
              )}
              <button
                type="button"
                className="btn-primary mt-4 w-full"
                disabled={joining || joinCode.length !== 6}
                onClick={() => void join(joinCode, joinPin)}
              >
                {joining ? t(locale, 'loading') : t(locale, 'join')}
              </button>
            </section>

            <section className="card p-6" aria-label={t(locale, 'yourName')}>
              <h2 className="heading-6">{t(locale, 'yourName')}</h2>
              <p className="caption-2 mt-1 text-muted">{t(locale, 'nameHint')}</p>
              <div className="mt-3 flex gap-2">
                <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} className="field" />
                <button type="button" className="btn-ghost shrink-0" onClick={() => void saveName()}>
                  {t(locale, 'save')}
                </button>
              </div>
            </section>
          </aside>
        </div>
      </main>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={t(locale, editing ? 'editRoom' : 'createTitle')}>
          <div className="card max-h-[92vh] w-full max-w-lg overflow-y-auto p-6">
            <h2 className="heading-5">{t(locale, editing ? 'editRoom' : 'createTitle')}</h2>
            <div className="mt-6 space-y-4">
              <label className="block">
                <span className="caption-1 text-muted">{t(locale, 'fieldTitle')}</span>
                <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value.slice(0, 80) })} placeholder={t(locale, 'fieldTitlePh')} className="field mt-2" />
              </label>
              <label className="block">
                <span className="caption-1 text-muted">{t(locale, 'fieldVideo')}</span>
                <input value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} placeholder={t(locale, 'fieldVideoPh')} className="field mt-2" dir="ltr" />
              </label>
              <label className="block">
                <span className="caption-1 text-muted">{t(locale, 'fieldPoster')}</span>
                <input value={form.posterUrl} onChange={(e) => setForm({ ...form, posterUrl: e.target.value })} className="field mt-2" dir="ltr" />
              </label>
              <label className="block">
                <span className="caption-1 text-muted">{t(locale, 'fieldDescription')}</span>
                <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value.slice(0, 300) })} className="field mt-2" rows={2} />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-surface-2 p-4">
                <span>
                  <span className="body-4 block">{t(locale, 'fieldPublic')}</span>
                  <span className="caption-2 text-muted">{t(locale, 'fieldPublicHint')}</span>
                </span>
                <input
                  type="checkbox"
                  checked={form.isPublic}
                  onChange={(e) => setForm({ ...form, isPublic: e.target.checked })}
                  className="h-6 w-6 accent-[#f2a93b]"
                />
              </label>
              <label className="block">
                <span className="caption-1 text-muted">{t(locale, 'fieldPin')}</span>
                <input value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })} inputMode="numeric" className="field mt-2" />
                <span className="caption-2 mt-1 block text-muted">{t(locale, 'fieldPinHint')}</span>
              </label>
              {formError && (
                <p role="alert" className="body-6 text-danger">
                  {formError}
                </p>
              )}
            </div>
            <div className="mt-6 flex gap-3">
              <button type="button" className="btn-primary flex-1" disabled={saving} onClick={() => void saveRoom()}>
                {saving ? t(locale, 'loading') : t(locale, editing ? 'save' : 'create')}
              </button>
              <button type="button" className="btn-ghost" onClick={() => setShowForm(false)}>
                {t(locale, 'cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
