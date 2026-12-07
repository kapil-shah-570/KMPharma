# B2B Pharmaceutical Marketplace & Buyer Dashboard

The customer-facing app (`www.yourdomain.com`). It includes:

- **Public marketplace:** homepage, search with facets, product pages, supplier directory, comparison of equivalent products, how-it-works and support pages.
- **Buying flow:** a server-owned multi-supplier cart, and a checkout that reserves stock and creates per-supplier sub-orders.
- **Buyer dashboard (`/account`):** orders and shipments, purchase orders with approvals, GRNs and invoice matching, RFQs and negotiation, inventory, smart reorder, finance and credit, suppliers, reviews, messages, branches, employees, approval workflows and reports.

It contains no backend code. Endpoints are listed in [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Run
```bash
cp .env.example .env.local
npm install
npm run dev        # http://localhost:3000 (use -p 3001 next to the company portal)
npm run build && npm start
```

## Structure
```
src/app/(marketplace)/   public: /, /search, /products/[slug], /compare, /suppliers, /cart, /checkout
src/app/(auth)/          login (+2FA), register (buyer types), verification, pending approval
src/app/(account)/account/  protected buyer dashboard
src/components/marketplace/ header, search bar, product card, price block, add-to-cart guard, cart drawer, compare tray
src/features/<module>/   API hooks + module components
```

## Guarantees in the UI
- Prices render only as the backend allows (`PriceBlock`). Guests and unverified or ineligible buyers never see numbers.
- `usePurchaseGuard` explains why a product can't be bought (sign in, verification, permission, license restriction, stock). The server enforces the same rules.
- Quantity price breakdowns, cart totals, checkout totals and comparisons all come from server quotes. The client sends only IDs and quantities.
- Checkout shows a live stock-reservation countdown and restarts cleanly when the reservation expires.
- Smart reorder never places orders; the buyer chooses lines and adds them to the cart.
