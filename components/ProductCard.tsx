import Image from 'next/image';
import Link from 'next/link';
import { formatIDR } from '@/lib/format';
import type { Product } from '@/types';
import { MapPin, Store, Package, Star } from 'lucide-react';

export interface RatingSummary {
  avg_rating: number;
  review_count: number;
}

export default function ProductCard({
  product,
  rating,
}: {
  product: Product;
  rating?: RatingSummary;
}) {
  const thumb =
    product.product_images?.[0]?.image_url ||
    product.recipes_db?.image_url ||
    'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=600&auto=format&fit=crop&q=80';

  const hasReviews = rating && rating.review_count > 0;

  return (
    <Link
      href={`/products/${product.slug}`}
      className="group bg-surface border border-border hover:border-primary rounded-2xl overflow-hidden flex flex-col transition-all"
    >
      <div className="relative h-36 bg-surface-muted overflow-hidden">
        <Image
          src={thumb}
          alt={product.title}
          fill
          sizes="(max-width: 768px) 100vw, 25vw"
          className="object-cover group-hover:scale-105 transition-transform duration-300"
        />
        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-bold">
          {product.kit_type === 'raw' ? 'Bahan Mentah' : 'Setengah Matang'}
        </span>
        <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-primary text-white text-[10px] font-bold">
          {product.serving_size} Porsi
        </span>
      </div>

      <div className="p-3.5 flex flex-col gap-1.5 flex-1">
        <h3 className="text-sm font-bold text-ink line-clamp-1 group-hover:text-primary transition-colors">
          {product.title}
        </h3>

        {product.shops && (
          <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
            <Store className="w-3 h-3 text-secondary flex-shrink-0" />
            <span className="truncate">{product.shops.name}</span>
            <span>•</span>
            <MapPin className="w-3 h-3 flex-shrink-0" />
            <span className="truncate">{product.shops.city}</span>
          </div>
        )}

        <div className="flex items-center gap-1 text-[11px] text-ink-muted">
          <Star className="w-3 h-3 text-secondary fill-secondary" />
          <span className="font-mono font-bold text-ink">
            {hasReviews ? Number(rating.avg_rating).toFixed(1) : 'Baru'}
          </span>
          {hasReviews && <span>({rating.review_count})</span>}
        </div>

        <div className="mt-auto pt-2 flex items-center justify-between border-t border-border">
          <span className="text-sm font-extrabold text-primary font-mono">
            {formatIDR(Number(product.price))}
          </span>
          <span className="text-[10px] text-ink-muted inline-flex items-center gap-1 font-mono">
            <Package className="w-3 h-3" />
            Stok {product.stock}
          </span>
        </div>
      </div>
    </Link>
  );
}
