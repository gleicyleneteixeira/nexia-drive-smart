-- Feed social da biblioteca: curtidas e comentários nos itens da galeria.
-- Aplicar uma vez no SQL Editor do Supabase. Sem isto, o feed funciona
-- normalmente — só curtir/comentar não salva.

CREATE TABLE IF NOT EXISTS public.library_likes (
  item_id UUID NOT NULL REFERENCES public.library_items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.library_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.library_items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL DEFAULT 'Aluno(a)',
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS library_comments_item_idx
  ON public.library_comments (item_id, created_at);

GRANT SELECT ON public.library_likes TO anon, authenticated;
GRANT INSERT, DELETE ON public.library_likes TO authenticated;
GRANT ALL ON public.library_likes TO service_role;

GRANT SELECT ON public.library_comments TO anon, authenticated;
GRANT INSERT, DELETE ON public.library_comments TO authenticated;
GRANT ALL ON public.library_comments TO service_role;

ALTER TABLE public.library_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_comments ENABLE ROW LEVEL SECURITY;

-- Leitura: todo mundo vê curtidas e comentários (contagens do feed).
CREATE POLICY "Anyone reads library likes" ON public.library_likes
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Anyone reads library comments" ON public.library_comments
  FOR SELECT TO anon, authenticated USING (true);

-- Curtir/comentar: só como si mesmo.
CREATE POLICY "Users like as themselves" ON public.library_likes
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users unlike their own" ON public.library_likes
  FOR DELETE TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Users comment as themselves" ON public.library_comments
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

-- Apagar comentário: o autor, um admin ou a super admin.
CREATE POLICY "Delete own or admin comments" ON public.library_comments
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'admin')
    OR (auth.jwt() ->> 'email') = 'gleicileneteixeira.gd@gmail.com'
  );

-- Tópico do post (direção defensiva, legislação, mecânica básica, resumão…)
-- para o filtro por assunto no feed.
ALTER TABLE public.library_items ADD COLUMN IF NOT EXISTS topic TEXT;
