# Super Admin Dashboard

The marketplace control console (`admin.yourdomain.com`). It covers:

- **Participants:** verification and governance of pharmaceutical companies and buyers.
- **Catalogue:** catalogue and master data, plus regulatory compliance.
- **Operations:** orders, disputes, logistics and cold chain, returns and recalls.
- **Money:** commissions, payments, settlements, subscriptions, promotions and financial reports.
- **Administration:** administrators, the audit log and global settings.

It contains no backend code. The endpoints and the security model the backend must enforce are in [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Run
```bash
cp .env.example .env.local
npm install
npm run dev -- -p 3002
npm run build && npm start
```

## Security features in the UI
- **Mandatory 2FA:** login always goes through a second factor, and new admins enrol before first use (`/setup-2fa`).
- **Step-up MFA:** when the API answers `403 STEP_UP_REQUIRED`, `src/lib/api/client.ts` opens the MFA dialog (`StepUpDialog`) and retries the request once with `X-Step-Up-Token`. The server decides which actions are sensitive.
- **Idle sign-out:** after `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES` of inactivity, with a one-minute warning (`IdleGuard`). Expired, suspended and MFA-enrolment states are handled from API error codes.
- **Role-based UI:** navigation and actions are filtered by permission (`useCan`, `<Can>`). The backend enforces the same checks.
- **Documents:** regulatory documents open only through short-lived signed URLs inside a watermarked viewer (`DocumentViewer`).
- **License verification:** requires a method and an evidence reference (`LicenseReviewCard`). Uploads are never treated as proof.
- **Reasoned decisions:** every decision asks for a reason. Dangerous actions use confirmation dialogs. Every entity has a decision history, and the global audit log shows hash-chain integrity.
- **Money integrity:** financial corrections only go through maker-checker adjustments. Commission rules, regulatory rules, plans and templates are versioned, never edited in place.

## Structure
```
src/app/(auth)/      login, setup-2fa, forgot/reset password, accept-invite
src/app/(admin)/     dashboard, companies, buyers, products, catalog, compliance, recalls,
                     orders, disputes, logistics, support, finance, commissions, subscriptions,
                     reports, promotions, communications, admins, audit, settings, account
src/components/admin/   document viewer, license review, org decision bar, audit trail, risk flags,
                        rule editor, commission rule dialog, master data
src/components/security/ step-up dialog, idle guard
src/features/admin/      API modules per domain
```
