-- Feed: material de divulgação privado (aba Privados, só admin, p/ live).
-- Um post pode ser os dois ao mesmo tempo, sem postar duas vezes:
--   published=true  + divulgacao=true  -> alunas veem no Feed E entra na aba Privados
--   published=false + divulgacao=true  -> só a admin vê (só divulgação)
--   published=true  + divulgacao=false -> post normal do Feed
-- A leitura pública já é só de published=true (policy existente), então
-- só-divulgação não vaza para aluna nem consultando o banco direto.
-- Colar uma vez no SQL Editor do Supabase. Idempotente.

ALTER TABLE public.library_items
  ADD COLUMN IF NOT EXISTS divulgacao BOOLEAN NOT NULL DEFAULT FALSE;

-- Curtidas/comentários de post só-divulgação também não vazam:
-- leitura só se o post é para todos (published) ou quem lê é admin.
DROP POLICY IF EXISTS "Anyone reads library likes" ON public.library_likes;
CREATE POLICY "Anyone reads library likes" ON public.library_likes
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.library_items i
            WHERE i.id = item_id AND i.published = TRUE)
    OR public.has_role(auth.uid(), 'admin')
  );

DROP POLICY IF EXISTS "Anyone reads library comments" ON public.library_comments;
CREATE POLICY "Anyone reads library comments" ON public.library_comments
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.library_items i
            WHERE i.id = item_id AND i.published = TRUE)
    OR public.has_role(auth.uid(), 'admin')
  );
