-- Multiplayer state. Only the quiz-game Edge Function reads and writes these tables.

CREATE TABLE public.quiz_rooms (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code           TEXT UNIQUE NOT NULL CHECK (code ~ '^[A-Z2-9]{5}$'),
  host_id        UUID NOT NULL,
  status         TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'playing', 'finished')),
  mode           TEXT NOT NULL DEFAULT 'open' CHECK (mode IN ('open', 'choice')),
  question_index INT NOT NULL DEFAULT 0 CHECK (question_index >= 0),
  phase          TEXT NOT NULL DEFAULT 'question' CHECK (phase IN ('question', 'answer')),
  reveals_at     TIMESTAMPTZ, -- the silhouette becomes the image
  closes_at      TIMESTAMPTZ, -- answers stop and the name is shown
  next_at        TIMESTAMPTZ, -- the next question may start
  version        INT NOT NULL DEFAULT 1,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.quiz_players (
  room_id    UUID NOT NULL REFERENCES public.quiz_rooms ON DELETE CASCADE,
  user_id    UUID NOT NULL,
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 20),
  is_playing BOOLEAN NOT NULL DEFAULT true, -- false for a TV host
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at    TIMESTAMPTZ,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE public.quiz_questions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID NOT NULL REFERENCES public.quiz_rooms ON DELETE CASCADE,
  index      INT NOT NULL CHECK (index >= 0),
  pokemon_id BIGINT NOT NULL REFERENCES public.quiz_pokemons,
  options    JSONB NOT NULL DEFAULT '[]',
  winner_id  UUID,
  UNIQUE (room_id, index)
);

CREATE TABLE public.quiz_answers (
  question_id UUID NOT NULL REFERENCES public.quiz_questions ON DELETE CASCADE,
  user_id     UUID NOT NULL,
  is_correct  BOOLEAN NOT NULL,
  points      INT NOT NULL CHECK (points IN (0, 1, 3, 5)),
  PRIMARY KEY (question_id, user_id)
);

CREATE INDEX quiz_rooms_created_at ON public.quiz_rooms (created_at);

ALTER TABLE public.quiz_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quiz_rooms, public.quiz_players, public.quiz_questions, public.quiz_answers
  FROM anon, authenticated;

-- Players may see only their own memberships. The Realtime policy below depends on this.
GRANT SELECT (room_id, user_id, left_at) ON public.quiz_players TO authenticated;
CREATE POLICY "Quiz: players can read their own memberships" ON public.quiz_players
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Room members may listen to their room. There is no INSERT policy, so clients cannot send.
CREATE POLICY "Quiz: members can listen to their room" ON realtime.messages
  FOR SELECT TO authenticated USING (
    realtime.messages.extension = 'broadcast'
    AND EXISTS (
      SELECT 1 FROM public.quiz_players p
      WHERE p.user_id = (SELECT auth.uid())
        AND p.left_at IS NULL
        AND 'quiz:' || p.room_id = (SELECT realtime.topic())
    )
  );
