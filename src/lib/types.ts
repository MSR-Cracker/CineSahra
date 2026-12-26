export interface Profile {
  id: string;
  display_name: string;
  avatar_url: string | null;
  locale: string;
  created_at: string;
  updated_at: string;
}

export interface Room {
  id: string;
  code: string;
  owner_id: string;
  title: string;
  description: string;
  video_url: string;
  poster_url: string | null;
  is_public: boolean;
  has_pin: boolean;
  playback_state: 'playing' | 'paused';
  position_seconds: number;
  playback_rate: number;
  state_changed_at: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface RoomMember {
  room_id: string;
  user_id: string;
  role: 'owner' | 'admin' | 'member';
  joined_at: string;
  last_seen_at: string;
}

export interface Message {
  id: string;
  room_id: string;
  sender_id: string;
  body: string;
  source_locale: string;
  reply_to: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
}

export interface MessageTranslation {
  message_id: string;
  target_locale: string;
  body: string;
  created_at: string;
}
