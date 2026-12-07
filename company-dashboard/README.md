# Pharmaceutical Company Dashboard

The seller portal (`company.yourdomain.com`) of the B2B pharmaceutical marketplace. Licensed manufacturers, pharmaceutical companies and authorized distributors use it to manage their catalog, pricing, batch inventory, orders, RFQs, contracts, finance and team.

It contains **no backend code**. All data comes from the central Express.js API. See [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Stack
Next.js 15 (App Router) · TypeScript · Tailwind CSS v4 · shadcn/ui (Radix) · Lucide · React Hook Form + Zod · TanStack Query · Zustand · Recharts · Axios · Socket.IO client

## Getting started
```bash
cp .env.example .env.local   # point NEXT_PUBLIC_API_URL at the API
npm install
npm run dev                  # http://localhost:3000
npm run build && npm start   # production
npm run lint
```
The default API port is **4000** because macOS AirPlay Receiver occupies port 5000.

## Structure
```
src/
  app/
    (auth)/        login (+2FA), register wizard, forgot/reset password, verify email/phone,
                   accept-invite, pending-approval, suspended
    (dashboard)/   dashboard, products, pricing, promotions, inventory, orders, rfqs, logistics,
                   customers, contracts, messages, finance, reports, employees, support, settings
  components/
    ui/            shadcn primitives
    layout/        app shell, sidebar, topbar, global search (⌘K), notifications, auth guard
    data-table/    server-driven table, toolbar filters, export
    form/          RHF field wrappers, sections
    common/        status badges, states (empty/error/skeleton), confirm dialog, stat card, uploads
    shared/        entity pickers (product/customer/warehouse/batch), address, licenses, timeline
  features/<module>/  API hooks (createResource), Zod schemas, module components
  lib/             api client (token refresh), resource factory, socket, permissions, formatters
  stores/          auth (in-memory token), UI prefs
  types/           API + domain types
  middleware.ts    redirects visitors with no refresh cookie
```

## Key design decisions
- **Security:** the access token is kept in memory only. The refresh token is an httpOnly cookie owned by the API. Concurrent 401s share a single refresh call. The middleware gate is a UX convenience; authorization and tenant isolation are enforced by the backend.
- **Permissions:** the backend returns effective permissions on `/auth/me`. `<Can>` and `useCan()` hide navigation and actions the user can't use.
- **Data:** every table is server-paginated, server-filtered and server-sorted. List state lives in the URL, so views can be bookmarked and shared.
- **Pricing integrity:** changing an active price rule schedules a new version (`/revise`). Orders keep their price snapshot.
- **Inventory:** only sellable batches can be allocated. Batch pickers request `status=available`. The UI shows non-sellable stock as unavailable.
- **Optimistic updates** are used only for chat messages, where the server echo replaces the temporary message. Everything else waits for server confirmation.
