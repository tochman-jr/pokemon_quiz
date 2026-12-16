# Pokémon Quiz 🎮

A "Who's That Pokémon?" quiz app — guess Pokémon #1-251 from their silhouette, alone or with friends!

## Tech stack
- **React 18** + Vite
- **Tailwind CSS** with a custom Pokémon color palette
- **Framer Motion** for animations
- **Supabase** for the Pokémon database
- **Jimp** to make image backgrounds transparent
- **Vitest** for tests

## Getting started

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env.local
```
Fill in the project URL, publishable key and secret key (**Settings → API Keys** in Supabase). Git ignores this file.

The publishable key is public. The secret key gives full access to the project: only the import script uses it,
and it must never get a `VITE_` prefix.

### 3. Create the table and image bucket
Run `supabase/migrations/20261216142208_create_quiz_pokemons.sql` in the Supabase SQL editor.

The quiz shares its Supabase project with other games. Do not run `supabase config push` or `supabase db reset`
against it.

### 4. Import the Pokémon
```bash
npm run import-pokemon
```
This reads the list and images from [pokemondb.net](https://pokemondb.net/pokedex/all). Running it again imports only
what is missing; add `-- --force` to redo everything.

### 5. Start the dev server
```bash
npm run dev
```

### 6. Run the tests
```bash
npm test
```

## Color palette
| Color | Hex |
|-------|-----|
| Blue | `#3466AF` |
| Dark Blue | `#21308E` |
| Navy | `#1D2C5E` |
| Yellow | `#FFC805` |
| Gold | `#C7A008` |
