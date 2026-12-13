import type {
  OrderPaymentStatus,
  RecipeStatus,
  ShopOrderStatus,
  ShopStatus,
} from '@/lib/state-machines';

export type UserRole = 'customer' | 'shop_owner' | 'admin';

export interface Profile {
  id: string;
  display_name?: string | null;
  role: UserRole;
  is_suspended?: boolean;
  suspended_reason?: string | null;
  created_at?: string;
}

export interface Ingredient {
  id: number;
  name: string;
  default_unit?: string | null;
  category?: string | null;
  created_at?: string;
}

export interface RecipeIngredient {
  id: number;
  recipe_id: number;
  ingredient_id: number;
  quantity?: number | null;
  unit?: string | null;
  notes?: string | null;
  is_included_in_kit: boolean;
  sort_order: number;
  ingredients?: Ingredient;
}

export interface Recipe {
  id?: string | number;
  created_at?: string;
  title: string;
  slug: string;
  description: string;
  image_url: string;
  region: string;
  prep_time: number;
  cook_time: number;
  servings: number;
  ingredients: string[];
  steps: string[];
  is_popular: boolean;
  difficulty: 'mudah' | 'sedang' | 'sulit';
  user_id?: string | null;
  status?: RecipeStatus;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  author_name?: string | null;
  recipe_ingredients?: RecipeIngredient[];
}

export interface Favorite {
  id?: string;
  created_at?: string;
  user_id: string;
  recipe_id: number;
}

export interface Shop {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  description?: string | null;
  logo_url?: string | null;
  banner_url?: string | null;
  city: string;
  province: string;
  address: string;
  phone: string;
  status: ShopStatus;
  rejection_reason?: string | null;
  suspension_reason?: string | null;
  closed_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  suspended_at?: string | null;
  closed_at?: string | null;
  is_open: boolean;
  holiday_mode: boolean;
  commission_rate: number;
  is_seed: boolean;
  created_at: string;
  updated_at?: string;
  shop_documents?: ShopDocument[];
}

export type ShopDocumentType = 'nib' | 'pirt' | 'halal' | 'other';

export interface ShopDocument {
  id: string;
  shop_id: string;
  type: ShopDocumentType;
  file_url: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface AuditLog {
  id: number;
  actor_id?: string | null;
  action: string;
  entity: string;
  entity_id: string;
  before_data?: Record<string, unknown> | null;
  after_data?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  link?: string | null;
  is_read: boolean;
  created_at: string;
}

// Phase 2 & 3 Types (shared across phases)
export type KitType = 'raw' | 'half_cooked';
export type HalalStatus = 'halal_certified' | 'self_declared' | 'non_halal';
export type ProductStatus = 'active' | 'inactive' | 'draft';

export interface ServingOption {
  serving_size: number;
  price: number;
  weight_gram: number;
}

export interface Product {
  id: string;
  shop_id: string;
  recipe_id: number;
  title: string;
  slug: string;
  description?: string | null;
  price: number;
  stock: number;
  kit_type: KitType;
  serving_size: number;
  serving_options?: ServingOption[] | null;
  weight_gram: number;
  shelf_life_days: number;
  storage_info: string;
  allergens?: string[] | null;
  halal_status: HalalStatus;
  excluded_ingredient_ids?: number[] | null;
  status: ProductStatus;
  created_at: string;
  updated_at?: string;
  shops?: Shop;
  recipes_db?: Recipe;
  product_images?: { id: string; image_url: string; is_primary: boolean; sort_order: number }[];
}

export interface ShopOrder {
  id: string;
  order_id: string;
  shop_id: string;
  status: ShopOrderStatus;
  subtotal: number;
  shipping_cost: number;
  commission_amount: number;
  courier: string;
  tracking_number?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface Order {
  id: string;
  order_number: string;
  user_id: string;
  payment_status: OrderPaymentStatus;
  payment_method: string;
  subtotal: number;
  shipping_total: number;
  grand_total: number;
  expires_at: string;
  created_at: string;
}

export interface PayoutLedgerEntry {
  id: string;
  shop_id: string;
  shop_order_id: string;
  gross_amount: number;
  commission_rate: number;
  commission_amount: number;
  net_amount: number;
  status: 'pending' | 'paid';
  payout_id?: string | null;
  created_at: string;
}

export interface PayoutRequest {
  id: string;
  shop_id: string;
  amount: number;
  bank_name: string;
  account_number: string;
  account_holder: string;
  status: 'requested' | 'approved' | 'paid' | 'rejected';
  notes?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  paid_at?: string | null;
  created_at: string;
  shops?: { name: string; slug: string };
}

export interface ShopReview {
  id: string;
  shop_id: string;
  user_id: string;
  product_id?: string | null;
  shop_order_id?: string | null;
  order_item_id?: string | null;
  rating: number;
  shop_rating?: number | null;
  comment?: string | null;
  created_at: string;
}
