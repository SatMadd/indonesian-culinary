'use client';

import { useState, useEffect, useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { Heart, Clock, BarChart } from 'lucide-react';
import type { Recipe } from '@/types';

interface RecipeCardProps {
  recipe: Recipe;
}

export default function RecipeCard({ recipe }: RecipeCardProps) {
  const router = useRouter();
  const [isFavorited, setIsFavorited] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    const checkFavoriteStatus = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user || !recipe.id) {
        setIsFavorited(false);
        return;
      }

      const { data, error } = await supabase
        .from('favorites')
        .select('id')
        .eq('user_id', user.id)
        .eq('recipe_id', Number(recipe.id))
        .maybeSingle();

      setIsFavorited(!error && !!data);
    };

    checkFavoriteStatus();

    const handleFavUpdate = () => {
      checkFavoriteStatus();
    };
    window.addEventListener('favorites-updated', handleFavUpdate);
    return () => {
      window.removeEventListener('favorites-updated', handleFavUpdate);
    };
  }, [recipe.id, supabase]);

  const toggleFavorite = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setErrorMsg('');

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      router.push(`/login?next=${encodeURIComponent(`/recipes/${recipe.slug}`)}`);
      return;
    }

    if (!recipe.id) {
      setErrorMsg('Resep tidak valid');
      return;
    }

    const recipeId = Number(recipe.id);

    if (isFavorited) {
      const { error } = await supabase
        .from('favorites')
        .delete()
        .eq('user_id', user.id)
        .eq('recipe_id', recipeId);

      if (!error) {
        setIsFavorited(false);
      } else {
        setErrorMsg('Gagal menghapus');
        setTimeout(() => setErrorMsg(''), 3000);
      }
    } else {
      const { error } = await supabase
        .from('favorites')
        .insert([{ user_id: user.id, recipe_id: recipeId }]);

      if (!error) {
        setIsFavorited(true);
      } else {
        setErrorMsg('Gagal menyimpan');
        setTimeout(() => setErrorMsg(''), 3000);
      }
    }

    window.dispatchEvent(new Event('favorites-updated'));
  };

  return (
    <Link
      href={`/recipes/${recipe.slug}`}
      className="group relative block w-full h-[150px] rounded-xl overflow-hidden border border-border hover:border-primary bg-surface transition-all duration-300 cursor-pointer"
    >
      <Image
        src={recipe.image_url}
        alt={recipe.title}
        fill
        sizes="(max-width: 768px) 100vw, 25vw"
        className="object-cover group-hover:scale-105 transition-transform duration-500"
      />

      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent z-10" />

      <span className="absolute top-2.5 left-2.5 z-20 px-2 py-0.5 rounded-md bg-secondary text-white text-[10px] font-semibold">
        {recipe.region}
      </span>

      <button
        onClick={toggleFavorite}
        className="absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-full bg-white/20 hover:bg-white/45 text-white hover:scale-105 active:scale-95 flex items-center justify-center backdrop-blur-sm border border-white/10 transition-all cursor-pointer"
        title="Simpan Resep (Perlu Masuk)"
      >
        <Heart
          className={`w-3.5 h-3.5 transition-colors ${isFavorited ? 'fill-accent text-accent' : 'text-white'}`}
        />
      </button>

      {errorMsg && (
        <span className="absolute top-2.5 right-11 z-30 bg-accent text-white text-[9px] font-bold px-2 py-0.5 rounded shadow-md animate-pulse">
          {errorMsg}
        </span>
      )}

      <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col gap-1">
        <h3 className="text-sm font-extrabold text-white leading-snug tracking-tight truncate drop-shadow-sm group-hover:text-primary transition-colors">
          {recipe.title}
        </h3>

        <div className="flex items-center gap-3 text-[10px] text-zinc-300 font-mono">
          <span className="flex items-center gap-1">
            <Clock className="w-3 h-3 text-secondary" />
            <span>{(recipe.prep_time || 0) + (recipe.cook_time || 0)} mnt</span>
          </span>
          <span className="flex items-center gap-1">
            <BarChart className="w-3 h-3 text-secondary" />
            <span className="capitalize">{recipe.difficulty}</span>
          </span>
        </div>
      </div>
    </Link>
  );
}
