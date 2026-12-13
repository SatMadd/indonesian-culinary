# Enaknyo (`indonesian-culinary`) — Project Summary

**Enaknyo** (*Resep Kuliner Nusantara*) is an Indonesian culinary recipe web application built with Next.js and Supabase. It lets visitors browse, search, and filter traditional Indonesian recipes, save favorites, submit new recipes, and manage submissions through an admin moderation workflow.

---

## 1. Tech Stack

| Layer | Technology | Version / Details |
| :--- | :--- | :--- |
| **Framework** | Next.js (App Router) | `16.2.9` (Server Components, Server Actions, `proxy.ts` request proxy) |
| **UI & Language** | React & TypeScript | React `19.2.4`, TypeScript `^5` |
| **Styling** | Tailwind CSS v4 | `tailwindcss` `^4`, `@tailwindcss/postcss` `^4`, custom CSS tokens in `app/globals.css` |
| **Theming** | `next-themes` | `^0.4.6` (Light / Dark / System theme support) |
| **Icons** | `lucide-react` | `^1.21.0` |
| **Typography** | Google Fonts / `next/font` | `Geist`, `Geist Mono`, `Fraunces` (display), `JetBrains Mono` |
| **Backend & Auth** | Supabase | `@supabase/supabase-js` `^2.110.1`, `@supabase/ssr` `^0.12.0` |
| **Linting** | ESLint | `eslint` `^9`, `eslint-config-next` `16.2.9` |

---

## 2. Project Structure

```text
indonesian-culinary/
├── app/
│   ├── (auth)/
│   │   ├── login/page.tsx            # Email/password login page
│   │   └── register/page.tsx         # User registration page
│   ├── actions/
│   │   └── seed-fallback-recipe.ts   # Server action to seed fallback recipes into DB
│   ├── admin/
│   │   ├── actions.ts                # Server actions for recipe & change-request moderation
│   │   ├── AdminDashboardClient.tsx  # Admin moderation UI
│   │   └── page.tsx                  # Role-protected admin dashboard route
│   ├── my-recipes/page.tsx           # Author's submitted recipes & delete requests
│   ├── recipes/[slug]/page.tsx       # Dynamic recipe detail page + OpenGraph metadata
│   ├── write/page.tsx                # Create new recipe or submit edit request (?edit=slug)
│   ├── globals.css                   # Tailwind v4 theme variables (light/dark palettes)
│   ├── layout.tsx                    # Root layout (lang="id", fonts, ThemeProvider)
│   └── page.tsx                      # Homepage (hero, filters, categories, paginated grid)
├── components/
│   ├── Hero.tsx                      # Homepage banner
│   ├── Navbar.tsx                    # Fixed top bar (logo, search, theme toggle, auth actions)
│   ├── RecipeCard.tsx                # Recipe summary card with favorite toggle
│   ├── RecipeDetailClient.tsx        # Interactive recipe view (checklist, steps, owner actions)
│   ├── SearchFilters.tsx             # Region and difficulty filter controls
│   ├── Sidebar.tsx                   # Fixed left sidebar ("Menu Utama", "Koleksi Saya", links)
│   └── ThemeProvider.tsx             # next-themes wrapper
├── lib/
│   ├── data/recipes.ts               # Built-in static FALLBACK_RECIPES dataset
│   └── recipes/homepage-query.ts     # Paginated & filtered Supabase query builder
├── types/
│   └── index.ts                      # TypeScript interfaces (Recipe, Favorite)
├── utils/supabase/
│   ├── client.ts                     # Browser Supabase client
│   ├── middleware.ts                 # Cookie/session refresh helper
│   └── server.ts                     # Server-side Supabase client
├── next.config.ts                    # Image remotePatterns configuration
├── proxy.ts                          # Next.js request proxy invoking Supabase session middleware
└── package.json                      # Dependencies and npm scripts
```

---

## 3. Database & Data Model (Supabase)

The application interacts with the following Supabase PostgreSQL tables:

- **`recipes_db`**: Stores recipes (`title`, `slug`, `description`, `image_url`, `region`, `prep_time`, `cook_time`, `servings`, `ingredients[]`, `steps[]`, `is_popular`, `difficulty` [`mudah` | `sedang` | `sulit`], `user_id`, `author_name`, `status` [`pending` | `approved` | `rejected`], `reviewed_by`, `reviewed_at`, `rejection_reason`).
- **`favorites`**: Links authenticated users (`user_id`) to recipes (`recipe_id`).
- **`profiles`**: Stores user metadata such as `role` (e.g., `'admin'`) and `display_name`.
- **`recipe_change_requests`**: Tracks owner-submitted `'edit'` (with `proposed_data`) and `'delete'` requests (`status`: `'pending'` | `'approved'` | `'rejected'`, plus review metadata).
- **`recipes_archive`**: Stores snapshots of recipes removed via approved delete requests (`original_id`, `deleted_at`, `deleted_by`).

---

## 4. Core Features

1. **Recipe Discovery, Search & Filtering (`/` & `lib/recipes/homepage-query.ts`)**
   - Displays approved recipes from `recipes_db` paginated at `PAGE_SIZE = 20`.
   - Supports keyword search (`?q=`) across title, description, and region, plus filters for **Region** (`Jawa`, `Padang`, `Sunda`, `Betawi`), **Difficulty** (`mudah`, `sedang`, `sulit`), and **Category** (`Masakan Jawa`, `Masakan Padang`, `Masakan Sunda`, `Masakan Betawi`, `Kue & Jajanan`, `Lauk Pauk`, `Sayuran`, `Seafood`).
   - Prepends `FALLBACK_RECIPES` and browser-saved local recipes on unfiltered page 1 when not already present in the database.

2. **Recipe Detail & Interactive Cooking Experience (`/recipes/[slug]`)**
   - Generates dynamic SEO & OpenGraph metadata via `generateMetadata`.
   - Interactive **ingredient checklist** and **active cooking step tracker**.
   - Displays edit/delete request controls for the recipe owner.

3. **Favorites / "Koleksi Saya" (`Sidebar`, `RecipeCard`, `RecipeDetailClient`)**
   - **Authenticated users**: Favorites are persisted in Supabase `favorites`. Favoriting a static fallback recipe that isn't yet in `recipes_db` automatically seeds it via the `seedFallbackRecipe` server action (using `SUPABASE_SERVICE_ROLE_KEY`).
   - **Guest users**: Favorites are stored in `localStorage` (`enaknyo_favorites`) and synchronized across components via the `favorites-updated` window event.

4. **Recipe Submission & Author Management (`/write`, `/my-recipes`)**
   - **Create (`/write`)**: Authenticated users submit recipes to `recipes_db` with `status: 'pending'` (auto-favorited on creation). Unauthenticated users can save recipes in local demo mode (`localStorage` key `enaknyo_local_recipes`).
   - **Edit (`/write?edit=<slug>`)**: Recipe owners submit proposed edits into `recipe_change_requests` (`type: 'edit'`).
   - **Manage (`/my-recipes`)**: Authors view the approval status of their recipes and can submit deletion requests (`type: 'delete'`).

5. **Admin Moderation Dashboard (`/admin` & `app/admin/actions.ts`)**
   - Protected route verifying both authentication and `profiles.role === 'admin'`.
   - Allows admins to approve or reject (with a required reason) pending new recipes, approve/reject `edit` change requests (applying `proposed_data` to `recipes_db`), and approve/reject `delete` requests (archiving the recipe to `recipes_archive` before deleting from `recipes_db`).

6. **Authentication & Session Management (`/login`, `/register`, `proxy.ts`)**
   - Email/password sign-in and sign-up powered by Supabase Auth, with cookie-based session synchronization handled in `proxy.ts` and `utils/supabase/middleware.ts`.

7. **Theming & Responsive UI**
   - Light, Dark, and System theme cycling in `Navbar` via `next-themes` and CSS custom properties (`app/globals.css`).
   - Remote image optimization configured in `next.config.ts` for Unsplash, Supabase Storage, WordPress (`i0/i1/i2.wp.com`), and `resepkoki.id`.

---

## 5. Configuration & Scripts

### Environment Variables
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (used by `app/actions/seed-fallback-recipe.ts` to seed fallback recipes)

### NPM Scripts
- `npm run dev` — Start development server (`next dev`)
- `npm run build` — Build for production (`next build`)
- `npm run start` — Start production server (`next start`)
- `npm run lint` — Run ESLint (`eslint`)
