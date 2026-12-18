## ChopGate architecture

- Keep customer navigation in the shared root Shell and distinct content in TanStack file routes, so every page has a stable URL and its own metadata.
- Read the public catalog through catalog.functions.ts and React Query; restrict customer carts and preview orders with authenticated RLS.
- Store all money as integer pesewas; use shared money.ts helpers and server-priced order RPCs to prevent client price tampering.
- Keep pilot sample orders in preview_orders, separate from live operations; never fake payment confirmation or dispatch.
- Keep generated food asset pointers in src/assets and use their CDN URLs; use semantic colour tokens in styles.css.

- Use @lovable.dev/vite-tanstack-config for Vite configuration; it owns framework plugins and the deployable Worker output, preventing generic Node builds from missing the publishing artifact.
- Send onboarding and operational email through Resend from server-only code, using the verified shopify.shop sender; the founder chose Resend and Vercel, and RESEND_API_KEY must never reach browser bundles.
