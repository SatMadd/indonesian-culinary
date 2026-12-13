-- Phase 1.2: Migrate existing recipes_db.ingredients (jsonb array)
-- into normalized public.ingredients and public.recipe_ingredients.
-- Keeps recipes_db.ingredients untouched until migration is verified.

DO $$
DECLARE
  rec RECORD;
  raw_line text;
  idx integer;
  cleaned text;
  m text[];
  qty_text text;
  qty_num numeric(10,3);
  unit_text text;
  ing_name text;
  note_text text;
  v_ingredient_id bigint;
BEGIN
  FOR rec IN SELECT id, ingredients FROM public.recipes_db WHERE ingredients IS NOT NULL LOOP
    -- Skip recipes that already have normalized recipe_ingredients
    IF EXISTS (SELECT 1 FROM public.recipe_ingredients ri WHERE ri.recipe_id = rec.id) THEN
      CONTINUE;
    END IF;

    -- Real recipes_db.ingredients column is jsonb (JSON array of strings)
    IF jsonb_typeof(rec.ingredients::jsonb) IS DISTINCT FROM 'array' THEN
      CONTINUE;
    END IF;

    idx := 0;
    FOR raw_line IN
      SELECT elem
      FROM jsonb_array_elements_text(rec.ingredients::jsonb) AS elem
    LOOP
      idx := idx + 1;
      cleaned := btrim(raw_line);
      IF cleaned = '' THEN
        CONTINUE;
      END IF;

      qty_num := NULL;
      unit_text := NULL;
      note_text := NULL;
      ing_name := cleaned;

      -- Try parsing leading fraction or decimal + Indonesian culinary unit
      m := regexp_match(
        cleaned,
        '^([0-9]+(?:\.[0-9]+|/[0-9]+)?)\s*(gram|gr|g|kg|ml|liter|l|sdm|sdt|siung|butir|buah|batang|lembar|cm|ekor|potong|ikat|bungkus|sachet|genggam|mangkok|gelas|keping|papan|ruas)\b\.?\s+(.+)$',
        'i'
      );

      IF m IS NOT NULL THEN
        qty_text := m[1];
        unit_text := lower(m[2]);
        ing_name := btrim(m[3]);

        IF qty_text LIKE '%/%' THEN
          qty_num := round(
            (split_part(qty_text, '/', 1)::numeric / NULLIF(split_part(qty_text, '/', 2)::numeric, 0)),
            3
          );
        ELSE
          qty_num := qty_text::numeric(10,3);
        END IF;

        -- Split trailing preparation notes after comma
        IF position(',' IN ing_name) > 0 THEN
          note_text := btrim(substring(ing_name FROM position(',' IN ing_name) + 1));
          ing_name := btrim(substring(ing_name FROM 1 FOR position(',' IN ing_name) - 1));
        END IF;
      ELSE
        -- Could not cleanly parse quantity/unit: store raw text as note & trimmed label as ingredient name
        note_text := cleaned;
        ing_name := left(cleaned, 120);
      END IF;

      IF ing_name = '' THEN
        ing_name := left(cleaned, 120);
      END IF;

      INSERT INTO public.ingredients (name, default_unit)
      VALUES (lower(ing_name), unit_text)
      ON CONFLICT (name) DO UPDATE
        SET default_unit = COALESCE(public.ingredients.default_unit, EXCLUDED.default_unit)
      RETURNING id INTO v_ingredient_id;

      INSERT INTO public.recipe_ingredients (
        recipe_id,
        ingredient_id,
        quantity,
        unit,
        notes,
        is_included_in_kit,
        sort_order
      )
      VALUES (
        rec.id,
        v_ingredient_id,
        qty_num,
        unit_text,
        note_text,
        true,
        idx
      );
    END LOOP;
  END LOOP;
END $$;
