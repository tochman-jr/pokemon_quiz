-- Quiz content. This Supabase project is shared with other games, so every quiz object is
-- prefixed with "quiz_" and nothing else is touched.

CREATE TABLE public.quiz_pokemons (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  number     INT UNIQUE NOT NULL CHECK (number >= 1),
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  image_url  TEXT NOT NULL CHECK (
    image_url ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/pokemon-images/[0-9a-f-]{36}\.png$'
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Visitors may only read. The import script writes with the secret key.
ALTER TABLE public.quiz_pokemons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quiz_pokemons FROM anon, authenticated;
GRANT SELECT ON public.quiz_pokemons TO anon, authenticated;
GRANT ALL ON public.quiz_pokemons TO service_role;

CREATE POLICY "Quiz: anyone can read pokemons" ON public.quiz_pokemons
  FOR SELECT TO anon, authenticated USING (true);

-- Images in a public bucket are served without a policy on storage.objects. Leaving policies out
-- means visitors can neither upload, overwrite, delete nor list files.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('pokemon-images', 'pokemon-images', true, 5242880, ARRAY['image/png']);
