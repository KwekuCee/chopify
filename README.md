# Build It Better

ChopGate connects customers with local kitchens for lunch ordering and courier
handover. The application uses TanStack Start, Supabase, and Vercel.

## Local development

Install Bun and configure the environment:

```sh
bun install
Copy-Item .env.example .env
bun run dev
```

Set the Supabase project URL and publishable key in `.env`. Server-only
operations also require `SUPABASE_SERVICE_ROLE_KEY`; never expose it through a
`VITE_` variable.

## Deployment

Deploy with Vercel and set the variables from `.env.example` in the Vercel
project settings. Use the direct Supabase project URL and keys. Set
`DATABASE_URL` only when running Drizzle migrations.

To prepare Supabase for courier verification and probation, run
`supabase/courier-security-upgrade.sql` in the Supabase SQL Editor after the
base operations schema has been installed.

The courier security upgrade adds Supabase schema and access policies, but the
existing operations registry still writes most courier and dispatch state to
`.data`. That filesystem is not durable across Vercel function instances;
move that state to Supabase before relying on it for live operations.
