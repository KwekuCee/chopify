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

## Chopify welcome email

Customer, vendor, and courier accounts send a branded welcome email after the
registration details are first saved successfully. Saving the same account again
does not duplicate the welcome email; changing the registered email sends a new
one. A failed email send never discards the saved account.

Add these variables in the Vercel project settings:

```sh
RESEND_API_KEY=
RESEND_FROM_EMAIL="Chopify <welcome@chopify.shop>"
PUBLIC_APP_URL=https://chopify.shop
```

Verify `chopify.shop` in Resend and add the DNS records Resend displays at the
domain's DNS provider. Hosting the website on Vercel does not by itself authorize
Resend to send from the domain. Keep `RESEND_API_KEY` server-only and never
prefix it with `VITE_`.

## Deployment

Deploy with Vercel and set the variables from `.env.example` in the Vercel
project settings. Use the direct Supabase project URL and keys. Set
`DATABASE_URL` only when running Drizzle migrations.

In the Supabase SQL Editor, apply the database scripts in this order:

1. `supabase_ops_schema.sql`
2. `supabase/courier-security-upgrade.sql`
3. `supabase/operations-reliability-upgrade.sql`
4. `supabase/korapay-payments-upgrade.sql`

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Vercel for server-side
live-order and courier-state persistence. Keep the service-role key server-only;
the browser must use the publishable key. Configure the mNotify variables in
`.env.example` to send SMS. Realtime order events update connected vendor and
courier dashboards promptly, with short polling as a fallback. SMS submission
is initiated at order placement or kitchen-ready transitions, but actual SMS
delivery time depends on mNotify and the mobile network.

For KoraPay checkout, add `KORAPAY_SECRET_KEY` and the production HTTPS site URL
as `PUBLIC_APP_URL` in Vercel. The app posts signed KoraPay events to
`/api/korapay/webhook`; keep all KoraPay and Supabase service-role credentials
server-only.

## Search and AI-answer discovery

Public route metadata uses the fixed `https://chopify.shop` address. Each public
page has a unique title, description, canonical URL and absolute social image.
Private pages and unavailable kitchen pages use `noindex`; robots directives
are crawl guidance, not access control.

The existing static `public/sitemap.xml` lists the five stable public pages. It
does not list demo kitchen IDs or invent content modification dates. Real kitchen
pages remain linked from the homepage. `public/llms.txt` points answer engines to
public information, and visible delivery answers match the existing FAQ schema.
No ranking or AI citation is guaranteed.

After deploying these changes to Vercel:

1. Make the domain redirect and the canonical address agree. The live check on
   January 1, 2027 found `chopify.shop` redirects to `www.chopify.shop`; the app
   intentionally retains the owner's chosen non-www address. Set the non-www
   domain as the destination in Vercel, or explicitly choose www and update the
   fixed SEO address and crawler files together.
2. Verify ownership of the domain in Google Search Console and submit
   `https://chopify.shop/sitemap.xml`. Review indexing and actual search queries;
   metadata alone does not prove indexing. Submit the sitemap in Bing Webmaster
   Tools as well.
3. Keep real menus, delivery coverage, fees and public support information current.
   Do not publish proposed hubs, invented reviews or unverified business addresses.
