import {
  ArrowsClockwise,
  ArrowUUpLeft,
  Check,
  LinkSimple,
  Pause,
  Play,
  SignOut,
  SpeakerHigh,
  Trash,
  Translate,
  CornersOut,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t, type Locale } from '../lib/i18n';
import { attachMediaEngine, type MediaEngineHandle } from '../lib/player/engine';
import { ensureProfile, ROOM_COLUMNS, supabase } from '../lib/supabase';
import {
  driftAction,
  estimateOffset,
  serverNowMs,
  targetPosition,
  type ClockSample,
  type PlaybackAnchor,
} from '../lib/sync';
import type { Message, Profile, Room as RoomRow, RoomMember } from '../lib/types';
import { ErrorBox, Logo, SettingsMenu } from './ui';

interface Props {
  code: string;
  locale: Locale;
  onLocale: (locale: Locale) => void;
  onHome: () => void;
  onLeave: () => void;
}

function anchorOf(room: RoomRow): PlaybackAnchor {
  return {
    playbackState: room.playback_state,
    positionSeconds: room.position_seconds,
    playbackRate: room.playback_rate,
    stateChangedAtMs: new Date(room.state_changed_at).getTime(),
  };
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export default function Room({ code, locale, onLocale, onHome, onLeave }: Props) {
  const [me, setMe] = useState<Profile | null>(null);
  const [room, setRoom] = useState<RoomRow | null>(null);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});
  const [autoTranslate, setAutoTranslate] = useState(() => localStorage.getItem('cinesahra.autoTranslate') !== '0');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsPin, setNeedsPin] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [syncState, setSyncState] = useState<'ok' | 'fixing'>('ok');
  const [playerError, setPlayerError] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const videoRef = useRef<HTMLVideoElement>(null);
  const engineRef = useRef<MediaEngineHandle | null>(null);
  const roomRef = useRef<RoomRow | null>(null);
  const offsetRef = useRef(0);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const translatingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    roomRef.current = room;
  }, [room]);
  const myRole = members.find((m) => m.user_id === me?.id)?.role;
  const canControl = myRole === 'owner' || myRole === 'admin';

  const calibrateClock = useCallback(async () => {
    const samples: ClockSample[] = [];
    for (let i = 0; i < 5; i++) {
      const sentAtMs = Date.now();
      const { data, error: rpcError } = await supabase.rpc('server_now');
      const receivedAtMs = Date.now();
      if (!rpcError && data) {
        samples.push({ sentAtMs, serverMs: new Date(data as string).getTime(), receivedAtMs });
      }
    }
    if (samples.length > 0) offsetRef.current = estimateOffset(samples);
  }, []);

  const applySync = useCallback((forceSeek = false) => {
    const video = videoRef.current;
    const current = roomRef.current;
    if (!video || !current) return;
    const target = targetPosition(anchorOf(current), serverNowMs(Date.now(), offsetRef.current));
    const isLive = !Number.isFinite(video.duration) || video.duration === 0;
    if (current.playback_state === 'playing') {
      if (video.paused) {
        video.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true));
      }
      if (!isLive && video.readyState >= 2) {
        const action = forceSeek
          ? { kind: 'seek' as const, position: target }
          : driftAction(video.currentTime, target, current.playback_rate);
        if (action.kind === 'seek') {
          video.currentTime = action.position;
          video.playbackRate = current.playback_rate;
          setSyncState('fixing');
        } else if (action.kind === 'rate') {
          video.playbackRate = action.rate;
          setSyncState('fixing');
        } else {
          video.playbackRate = current.playback_rate;
          setSyncState('ok');
        }
      }
    } else {
      if (!video.paused) video.pause();
      if (!isLive && Math.abs(video.currentTime - target) > 1.5 && video.readyState >= 2) {
        video.currentTime = target;
      }
      video.playbackRate = current.playback_rate;
      setSyncState('ok');
    }
  }, []);

  const loadRoom = useCallback(
    async (pinValue?: string) => {
      setLoading(true);
      setError(null);
      try {
        const profile = await ensureProfile(locale);
        setMe(profile);
        const { data: roomId, error: joinError } = await supabase.rpc('join_room', {
          p_code: code.toUpperCase(),
          p_pin: pinValue?.trim() ? pinValue.trim() : null,
        });
        if (joinError) {
          if (joinError.message.includes('invalid pin')) {
            setNeedsPin(true);
            setPinError(pinValue ? t(locale, 'wrongPin') : null);
          } else {
            setError(t(locale, 'roomNotFound'));
          }
          return;
        }
        setNeedsPin(false);
        const { data: roomData, error: roomError } = await supabase
          .from('rooms')
          .select(ROOM_COLUMNS)
          .eq('id', roomId as string)
          .single();
        if (roomError) throw roomError;
        setRoom(roomData as RoomRow);
        await calibrateClock();
      } catch {
        setError(t(locale, 'errorGeneric'));
      } finally {
        setLoading(false);
      }
    },
    [code, locale, calibrateClock],
  );

  useEffect(() => {
    // Initial room join and load; setState happens after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadRoom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Members, messages, realtime subscriptions.
  useEffect(() => {
    if (!room || !me) return;
    let cancelled = false;

    const loadMembers = async () => {
      const { data } = await supabase.from('room_members').select('*').eq('room_id', room.id);
      if (cancelled || !data) return;
      setMembers(data as RoomMember[]);
      const ids = (data as RoomMember[]).map((m) => m.user_id);
      const { data: profs } = await supabase.from('profiles').select('*').in('id', ids);
      if (!cancelled && profs) {
        setProfiles((prev) => {
          const next = { ...prev };
          for (const p of profs as Profile[]) next[p.id] = p;
          return next;
        });
      }
    };
    const loadMessages = async () => {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('room_id', room.id)
        .order('created_at', { ascending: true })
        .limit(200);
      if (!cancelled && data) setMessages(data as Message[]);
    };
    void loadMembers();
    void loadMessages();

    const channel = supabase
      .channel(`room:${room.id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` },
        (payload) => {
          setRoom(payload.new as RoomRow);
          roomRef.current = payload.new as RoomRow;
          applySync();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${room.id}` },
        () => void loadMembers(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `room_id=eq.${room.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setMessages((prev) =>
              prev.some((m) => m.id === (payload.new as Message).id) ? prev : [...prev, payload.new as Message],
            );
          } else if (payload.eventType === 'UPDATE') {
            setMessages((prev) => prev.map((m) => (m.id === (payload.new as Message).id ? (payload.new as Message) : m)));
          } else if (payload.eventType === 'DELETE') {
            setMessages((prev) => prev.filter((m) => m.id !== (payload.old as Message).id));
          }
        },
      )
      .subscribe();

    const clock = window.setInterval(() => setNowMs(Date.now()), 30000);
    const heartbeat = window.setInterval(() => {
      void supabase
        .from('room_members')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('room_id', room.id)
        .eq('user_id', me.id);
    }, 20000);

    return () => {
      cancelled = true;
      window.clearInterval(clock);
      window.clearInterval(heartbeat);
      void supabase.removeChannel(channel);
    };
  }, [room?.id, me?.id, applySync]); // eslint-disable-line react-hooks/exhaustive-deps

  // Player engine lifecycle.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !room) return;
    setPlayerError(false);
    const engine = attachMediaEngine(video, room.video_url, {
      onFatalError: () => setPlayerError(true),
    });
    engineRef.current = engine;
    const onReady = () => applySync(true);
    video.addEventListener('loadedmetadata', onReady);
    video.addEventListener('canplay', onReady);
    return () => {
      video.removeEventListener('loadedmetadata', onReady);
      video.removeEventListener('canplay', onReady);
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.id, room?.video_url]);

  // Periodic drift correction and visibility resync.
  useEffect(() => {
    if (!room) return;
    const timer = window.setInterval(() => applySync(), 1000);
    const onVisible = () => {
      if (!document.hidden) {
        void calibrateClock().then(() => applySync(true));
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [room?.id, applySync, calibrateClock]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  // Automatic translation into the viewer's locale, cached in Supabase.
  useEffect(() => {
    if (!autoTranslate || !room) return;
    const pending = messages.filter(
      (m) =>
        !m.deleted_at &&
        m.source_locale !== locale &&
        translations[m.id] === undefined &&
        !translatingRef.current.has(m.id),
    );
    if (pending.length === 0) return;
    let cancelled = false;
    void (async () => {
      const { data: cached } = await supabase
        .from('message_translations')
        .select('*')
        .eq('target_locale', locale)
        .in('message_id', pending.map((m) => m.id));
      const cachedMap: Record<string, string> = {};
      for (const row of cached ?? []) cachedMap[row.message_id] = row.body;
      if (!cancelled && Object.keys(cachedMap).length > 0) {
        setTranslations((prev) => ({ ...prev, ...cachedMap }));
      }
      for (const message of pending) {
        if (cancelled || cachedMap[message.id]) continue;
        translatingRef.current.add(message.id);
        try {
          const res = await fetch('/api/translate', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text: message.body, source: message.source_locale, target: locale }),
          });
          if (!res.ok) throw new Error('translate failed');
          const data = (await res.json()) as { translated: string };
          if (cancelled) return;
          setTranslations((prev) => ({ ...prev, [message.id]: data.translated }));
          await supabase
            .from('message_translations')
            .insert({ message_id: message.id, target_locale: locale, body: data.translated })
            .then(() => undefined);
        } catch {
          if (!cancelled) setTranslations((prev) => ({ ...prev, [message.id]: message.body }));
        } finally {
          translatingRef.current.delete(message.id);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [messages, locale, autoTranslate, room?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const writePlayback = async (patch: Partial<RoomRow>) => {
    if (!room || !canControl) return;
    // eslint-disable-next-line react-hooks/purity -- event handler, not render
    const optimistic = { ...room, ...patch, state_changed_at: new Date(Date.now() + offsetRef.current).toISOString() };
    setRoom(optimistic);
    roomRef.current = optimistic;
    await supabase.from('rooms').update(patch).eq('id', room.id);
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!room || !video) return;
    if (room.playback_state === 'playing') {
      void writePlayback({ playback_state: 'paused', position_seconds: video.currentTime });
    } else {
      void writePlayback({ playback_state: 'playing', position_seconds: video.currentTime });
    }
  };

  const seekTo = (seconds: number) => {
    const video = videoRef.current;
    if (!room || !video) return;
    video.currentTime = seconds;
    void writePlayback({ position_seconds: seconds });
  };

  const setRate = (rate: number) => {
    const video = videoRef.current;
    if (!room || !video) return;
    void writePlayback({ playback_rate: rate, position_seconds: video.currentTime });
  };

  const sendMessage = async () => {
    const body = draft.trim();
    if (!body || !room || !me) return;
    setDraft('');
    const reply = replyTo;
    setReplyTo(null);
    await supabase.from('messages').insert({
      room_id: room.id,
      sender_id: me.id,
      body: body.slice(0, 1000),
      source_locale: locale,
      reply_to: reply?.id ?? null,
    });
  };

  const deleteMessage = async (message: Message) => {
    await supabase.from('messages').update({ deleted_at: new Date().toISOString(), body: '' }).eq('id', message.id);
  };

  const copyInvite = async () => {
    await navigator.clipboard.writeText(`${window.location.origin}/room/${code.toUpperCase()}`);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const leave = async () => {
    if (room && me && myRole !== 'owner') {
      await supabase.from('room_members').delete().eq('room_id', room.id).eq('user_id', me.id);
    }
    onLeave();
  };

  const onlineCount = useMemo(
    () => members.filter((m) => nowMs - new Date(m.last_seen_at).getTime() < 60000).length,
    [members, nowMs],
  );

  if (needsPin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-base px-4">
        <div className="card w-full max-w-md p-6 text-center">
          <h1 className="heading-5">{t(locale, 'pinPromptTitle')}</h1>
          <p className="body-6 mt-2 text-muted">{t(locale, 'pinPromptBody')}</p>
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            className="field mt-6 text-center tracking-widest"
            aria-label={t(locale, 'fieldPin')}
            onKeyDown={(e) => e.key === 'Enter' && void loadRoom(pin)}
          />
          {pinError && (
            <p role="alert" className="body-6 mt-3 text-danger">
              {pinError}
            </p>
          )}
          <button type="button" className="btn-primary mt-6 w-full" disabled={loading || pin.length < 4} onClick={() => void loadRoom(pin)}>
            {t(locale, 'join')}
          </button>
          <button type="button" className="btn-ghost mt-3 w-full" onClick={onLeave}>
            {t(locale, 'backHome')}
          </button>
        </div>
      </div>
    );
  }

  if (loading && !room) {
    return (
      <div className="min-h-screen bg-base px-4 py-8">
        <div className="mx-auto max-w-6xl">
          <div className="skeleton aspect-video w-full" />
          <p className="caption-1 mt-4 text-center text-muted">{t(locale, 'loading')}</p>
        </div>
      </div>
    );
  }

  if (error || !room) {
    return (
      <div className="mx-auto min-h-screen max-w-3xl bg-base px-4 py-16">
        <ErrorBox message={error ?? t(locale, 'roomNotFound')} onRetry={() => void loadRoom()} locale={locale} />
        <button type="button" className="btn-ghost mt-4" onClick={onLeave}>
          {t(locale, 'backHome')}
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-base px-4 pb-8">
      <header className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 py-4">
        <Logo locale={locale} onHome={onHome} />
        <div className="flex flex-wrap items-center gap-2">
          <span className={`chip ${syncState === 'ok' ? 'text-ok' : 'text-accent'}`}>
            <ArrowsClockwise size={14} aria-hidden />
            {t(locale, syncState === 'ok' ? 'syncOk' : 'syncFixing')}
          </span>
          <span className="chip">
            {onlineCount} {t(locale, 'online')}
          </span>
          <SettingsMenu
            locale={locale}
            onLocale={onLocale}
            autoTranslate={autoTranslate}
            onAutoTranslate={(value) => {
              setAutoTranslate(value);
              localStorage.setItem('cinesahra.autoTranslate', value ? '1' : '0');
            }}
          />
          <button type="button" className="btn-ghost px-4 py-2 button-sm" onClick={() => void copyInvite()}>
            {copied ? <Check size={16} aria-hidden /> : <LinkSimple size={16} aria-hidden />}
            {copied ? t(locale, 'copied') : t(locale, 'copyInvite')}
          </button>
          <button type="button" className="icon-btn" aria-label={t(locale, 'leaveRoom')} onClick={() => void leave()}>
            <SignOut size={18} aria-hidden />
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-4 lg:grid-cols-[1fr_360px]">
        <section aria-label={room.title}>
          <div className="card overflow-hidden">
            <div className="relative aspect-video w-full bg-black">
              <video
                ref={videoRef}
                className="h-full w-full"
                poster={room.poster_url ?? undefined}
                playsInline
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
                onDurationChange={(e) => setDuration(e.currentTarget.duration)}
                onClick={() => canControl && togglePlay()}
              />
              {needsTap && (
                <button
                  type="button"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-ink"
                  onClick={() => {
                    videoRef.current?.play().then(() => setNeedsTap(false)).catch(() => undefined);
                  }}
                >
                  <span className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-ink">
                    <Play size={28} weight="fill" aria-hidden />
                  </span>
                  <span className="body-4">{t(locale, 'tapToPlay')}</span>
                </button>
              )}
              {playerError && (
                <div className="absolute inset-x-4 bottom-4 rounded-2xl border border-line bg-surface p-4" role="alert">
                  <p className="body-6 text-danger">{t(locale, 'playerError')}</p>
                </div>
              )}
            </div>
            <div className="space-y-3 p-4">
              <div className="flex items-center gap-3" dir="ltr">
                <span className="caption-4 w-12 text-muted">{formatTime(currentTime)}</span>
                <input
                  type="range"
                  className="seek flex-1"
                  min={0}
                  max={Number.isFinite(duration) && duration > 0 ? duration : 0}
                  step={0.1}
                  value={Math.min(currentTime, Number.isFinite(duration) ? duration : currentTime)}
                  disabled={!canControl || !Number.isFinite(duration)}
                  aria-label={t(locale, 'speed')}
                  onChange={(e) => seekTo(Number(e.target.value))}
                />
                <span className="caption-4 w-12 text-end text-muted">{formatTime(duration)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn-small"
                  disabled={!canControl}
                  onClick={togglePlay}
                  aria-label={t(locale, room.playback_state === 'playing' ? 'pause' : 'play')}
                >
                  {room.playback_state === 'playing' ? (
                    <Pause size={16} weight="fill" aria-hidden />
                  ) : (
                    <Play size={16} weight="fill" aria-hidden />
                  )}
                  {t(locale, room.playback_state === 'playing' ? 'pause' : 'play')}
                </button>
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    disabled={!canControl}
                    onClick={() => setRate(rate)}
                    className={`rounded-full border px-3 py-1 caption-3 transition duration-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${
                      room.playback_rate === rate ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface text-muted hover:text-ink'
                    }`}
                  >
                    {rate}x
                  </button>
                ))}
                <span className="ms-auto inline-flex items-center gap-2">
                  <SpeakerHigh size={18} className="text-muted" aria-hidden />
                  <input
                    type="range"
                    className="seek w-24"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    aria-label={t(locale, 'volume')}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolume(v);
                      if (videoRef.current) videoRef.current.volume = v;
                    }}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t(locale, 'fullscreen')}
                    onClick={() => void videoRef.current?.requestFullscreen().catch(() => undefined)}
                  >
                    <CornersOut size={18} aria-hidden />
                  </button>
                </span>
              </div>
              {!canControl && <p className="caption-2 text-muted">{t(locale, 'hostControls')}</p>}
            </div>
          </div>

          <div className="mt-4">
            <h1 className="heading-5">{room.title}</h1>
            {room.description && <p className="body-6 mt-1 text-muted">{room.description}</p>}
            <p className="caption-2 mt-2 text-muted">
              {room.code} · {t(locale, room.playback_state === 'playing' ? 'playing' : 'paused')}
            </p>
          </div>

          <section className="card mt-4 p-4" aria-label={t(locale, 'roomMembers')}>
            <h2 className="title-3">{t(locale, 'roomMembers')}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {members.map((member) => {
                const online = nowMs - new Date(member.last_seen_at).getTime() < 60000;
                return (
                  <li key={member.user_id} className="chip">
                    <span className={`h-2 w-2 rounded-full ${online ? 'bg-ok' : 'bg-surface-4'}`} aria-hidden />
                    {profiles[member.user_id]?.display_name ?? '…'}
                    <span className="text-accent">{t(locale, member.role)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </section>

        <aside className="card flex max-h-[calc(100vh-120px)] min-h-[480px] flex-col" aria-label={t(locale, 'chatTitle')}>
          <div className="border-b border-line p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="title-3 inline-flex items-center gap-2">
                <Translate size={20} className="text-accent" aria-hidden />
                {t(locale, 'chatTitle')}
              </h2>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <span className="caption-4 text-muted">{t(locale, 'autoTranslate')}</span>
                <input
                  type="checkbox"
                  checked={autoTranslate}
                  onChange={(e) => {
                    setAutoTranslate(e.target.checked);
                    localStorage.setItem('cinesahra.autoTranslate', e.target.checked ? '1' : '0');
                  }}
                  className="h-5 w-5 accent-[#2296ff]"
                  aria-label={t(locale, 'autoTranslateHint')}
                />
              </label>
            </div>
            <p className="caption-5 mt-1 text-muted">{t(locale, 'autoTranslateHint')}</p>
          </div>

          <div className="chat-scroll flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((message) => {
              const mine = message.sender_id === me?.id;
              const sender = profiles[message.sender_id];
              const translated = translations[message.id];
              const needsTranslation = autoTranslate && message.source_locale !== locale && !message.deleted_at;
              const display = message.deleted_at
                ? t(locale, 'messageDeleted')
                : needsTranslation && translated && !showOriginal[message.id]
                  ? translated
                  : message.body;
              const parent = message.reply_to ? messages.find((m) => m.id === message.reply_to) : null;
              return (
                <article key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-3xl border p-3 ${
                      mine ? 'border-accent bg-surface-3' : 'border-line bg-surface-2'
                    }`}
                  >
                    <p className="caption-3 text-accent">
                      {sender?.display_name ?? '…'} · {message.source_locale.toUpperCase()}
                    </p>
                    {parent && !parent.deleted_at && (
                      <p className="caption-5 mt-1 line-clamp-1 border-s-2 border-accent ps-2 text-muted">{parent.body}</p>
                    )}
                    <p className={`body-6 mt-1 ${message.deleted_at ? 'text-muted' : ''}`}>{display}</p>
                    {needsTranslation && !message.deleted_at && (
                      <p className="caption-5 mt-1 text-muted">
                        {translated ? t(locale, 'translatedFrom') : t(locale, 'translating')} ·{' '}
                        <button
                          type="button"
                          className="underline transition duration-300 hover:text-accent"
                          onClick={() => setShowOriginal((prev) => ({ ...prev, [message.id]: !prev[message.id] }))}
                        >
                          {t(locale, showOriginal[message.id] ? 'showTranslation' : 'showOriginal')}
                        </button>
                      </p>
                    )}
                    {!message.deleted_at && (
                      <div className="mt-2 flex gap-3">
                        <button
                          type="button"
                          className="caption-4 inline-flex items-center gap-1 text-muted transition duration-300 hover:text-accent"
                          onClick={() => setReplyTo(message)}
                        >
                          <ArrowUUpLeft size={14} aria-hidden />
                          {t(locale, 'reply')}
                        </button>
                        {mine && (
                          <button
                            type="button"
                            className="caption-4 inline-flex items-center gap-1 text-muted transition duration-300 hover:text-danger"
                            onClick={() => void deleteMessage(message)}
                          >
                            <Trash size={14} aria-hidden />
                            {t(locale, 'deleteMessage')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          <div className="border-t border-line p-4">
            {replyTo && (
              <p className="caption-4 mb-2 flex items-center justify-between gap-2 text-muted">
                <span className="line-clamp-1">
                  {t(locale, 'replyingTo')}: {replyTo.body}
                </span>
                <button type="button" className="text-accent" onClick={() => setReplyTo(null)} aria-label={t(locale, 'cancel')}>
                  ×
                </button>
              </p>
            )}
            <div className="flex gap-2">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, 1000))}
                placeholder={t(locale, 'chatPlaceholder')}
                className="field"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void sendMessage();
                }}
              />
              <button type="button" className="btn-small shrink-0 px-4" disabled={!draft.trim()} onClick={() => void sendMessage()}>
                {t(locale, 'send')}
              </button>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
