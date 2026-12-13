'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { parseIngredientLine, slugify } from '@/lib/format';
import { writeAuditLog } from '@/lib/audit';

const RecipeInputSchema = z.object({
  title: z.string().trim().min(3, 'Judul resep minimal 3 karakter').max(140),
  description: z.string().trim().max(2000).optional().default(''),
  region: z.string().trim().min(2).max(80),
  difficulty: z.enum(['mudah', 'sedang', 'sulit']),
  prepTime: z.number().int().min(1).max(1440),
  cookTime: z.number().int().min(1).max(1440),
  servings: z.number().int().min(1).max(100),
  imageUrl: z.string().trim().url('URL gambar tidak valid'),
  ingredients: z.array(z.string().trim().min(1, 'Bahan tidak boleh kosong')).min(1),
  steps: z.array(z.string().trim().min(1, 'Langkah tidak boleh kosong')).min(1),
  authorName: z.string().trim().max(80).optional().default(''),
});

export async function createRecipeAction(rawInput: z.infer<typeof RecipeInputSchema>) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = RecipeInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data resep tidak valid.' };
    }

    const input = parsed.data;
    const finalSlug = `${slugify(input.title)}-${Math.floor(1000 + Math.random() * 9000)}`;

    const { data: created, error } = await supabase
      .from('recipes_db')
      .insert([
        {
          title: input.title,
          slug: finalSlug,
          description: input.description || `Resep khas ${input.region} yang lezat dan otentik.`,
          image_url: input.imageUrl,
          region: input.region,
          prep_time: input.prepTime,
          cook_time: input.cookTime,
          servings: input.servings,
          ingredients: input.ingredients,
          steps: input.steps,
          is_popular: false,
          difficulty: input.difficulty,
          user_id: user.id,
          author_name: input.authorName || null,
          status: 'pending',
        },
      ])
      .select('id, slug')
      .single();

    if (error || !created) {
      return { error: error?.message || 'Gagal menyimpan resep.' };
    }

    // Populate normalized ingredients and recipe_ingredients
    for (let idx = 0; idx < input.ingredients.length; idx++) {
      const parsedIng = parseIngredientLine(input.ingredients[idx]);
      if (!parsedIng.name) continue;

      const { data: existingIng } = await supabase
        .from('ingredients')
        .select('id')
        .eq('name', parsedIng.name)
        .maybeSingle();

      let ingredientId = existingIng?.id as number | undefined;
      if (!ingredientId) {
        const { data: insertedIng } = await supabase
          .from('ingredients')
          .insert([{ name: parsedIng.name, default_unit: parsedIng.unit }])
          .select('id')
          .single();
        ingredientId = insertedIng?.id;
      }

      if (ingredientId) {
        await supabase.from('recipe_ingredients').insert([
          {
            recipe_id: Number(created.id),
            ingredient_id: ingredientId,
            quantity: parsedIng.quantity,
            unit: parsedIng.unit,
            notes: parsedIng.notes,
            is_included_in_kit: true,
            sort_order: idx + 1,
          },
        ]);
      }
    }

    await supabase.from('favorites').insert([{ user_id: user.id, recipe_id: Number(created.id) }]);

    await writeAuditLog({
      actorId: user.id,
      action: 'recipe.submitted',
      entity: 'recipes_db',
      entityId: created.id,
      afterData: { title: input.title, slug: finalSlug, status: 'pending' },
    });

    revalidatePath('/my-recipes');
    revalidatePath('/admin');
    return { success: true, slug: finalSlug };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengirim resep.' };
  }
}

export async function submitRecipeEditAction(
  recipeId: number,
  originalSlug: string,
  rawInput: z.infer<typeof RecipeInputSchema>,
) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = RecipeInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data perubahan tidak valid.' };
    }

    const { data: owned } = await supabase
      .from('recipes_db')
      .select('id, user_id')
      .eq('id', recipeId)
      .maybeSingle();

    if (!owned || owned.user_id !== user.id) {
      return { error: 'Anda bukan pemilik resep ini.' };
    }

    const input = parsed.data;
    const { error } = await supabase.from('recipe_change_requests').insert([
      {
        recipe_id: recipeId,
        requested_by: user.id,
        type: 'edit',
        proposed_data: {
          title: input.title,
          slug: originalSlug,
          description: input.description || `Resep khas ${input.region} yang lezat dan otentik.`,
          image_url: input.imageUrl,
          region: input.region,
          prep_time: input.prepTime,
          cook_time: input.cookTime,
          servings: input.servings,
          ingredients: input.ingredients,
          steps: input.steps,
          difficulty: input.difficulty,
          author_name: input.authorName || null,
        },
        status: 'pending',
      },
    ]);

    if (error) {
      return { error: error.message };
    }

    await writeAuditLog({
      actorId: user.id,
      action: 'recipe.edit_requested',
      entity: 'recipes_db',
      entityId: recipeId,
      afterData: { title: input.title },
    });

    revalidatePath('/admin');
    revalidatePath('/my-recipes');
    return { success: true, slug: originalSlug };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengirim usulan perubahan.' };
  }
}

export async function submitRecipeDeleteRequestAction(recipeId: number) {
  try {
    const { supabase, user } = await requireUser();
    const id = z.number().int().positive('ID resep tidak valid').parse(recipeId);

    const { data: owned } = await supabase
      .from('recipes_db')
      .select('id, title, user_id')
      .eq('id', id)
      .maybeSingle();

    if (!owned || owned.user_id !== user.id) {
      return { error: 'Anda bukan pemilik resep ini.' };
    }

    const { data: existingPending } = await supabase
      .from('recipe_change_requests')
      .select('id')
      .eq('recipe_id', id)
      .eq('status', 'pending')
      .maybeSingle();

    if (existingPending) {
      return { error: 'Masih ada usulan perubahan/penghapusan yang menunggu peninjauan admin.' };
    }

    const { error } = await supabase.from('recipe_change_requests').insert([
      {
        recipe_id: id,
        requested_by: user.id,
        type: 'delete',
        proposed_data: null,
        status: 'pending',
      },
    ]);

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: 'recipe.delete_requested',
      entity: 'recipes_db',
      entityId: id,
      afterData: { title: owned.title },
    });

    revalidatePath('/admin');
    revalidatePath('/my-recipes');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengirim usulan penghapusan.' };
  }
}
