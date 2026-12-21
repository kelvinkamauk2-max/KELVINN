# IronTeal Revenue Hub — advertiser portal

## Current isolated build

This branch adds the first advertiser self-service slice without changing `main`:

- `advertiser.html` and `advertiser.js` provide a signed-in advertiser booking dashboard.
- `advertise.html` links to the dashboard and attaches the signed-in Supabase user ID to new bookings. Guest bookings remain available.
- `supabase/migration-20-advertiser-portal.sql` adds the nullable owner reference and row-level security policy so an advertiser can read only their own bookings.
- Existing admin order management remains the operational control point. Only the admin marks orders paid or live.\n- `supabase/migration-21-ad-packages.sql` creates the editable public rate card, seeds the three current introductory packages, and restricts package management to admins.\n- `revenue-office.js` adds package creation, editing, price changes, ordering and public visibility controls inside `admin.html` -> Revenue Office.\n- `revenue-public.js` loads active packages into `advertise.html`; public bookings save the selected amount and currency.\n- `supabase/migration-22-order-currency.sql` adds the booking currency field. USD bookings can use the existing PayPal link; KES bookings display the configured M-Pesa payment details.

## Setup on a test Supabase project

1. Apply the existing advertising-order migration (`supabase/migration-15-ad-orders.sql`) if it has not already been applied.
2. Apply `supabase/migration-20-advertiser-portal.sql`.\n3. Apply `supabase/migration-21-ad-packages.sql`.\n4. Apply `supabase/migration-22-order-currency.sql`.
3. Deploy this branch to a preview environment, not the production branch.
4. Create or use a normal IronTeal reader account, sign in, and submit a test advertising booking.
5. Open `advertiser.html` and confirm the signed-in account sees its own booking.
6. Sign in with a second test account and confirm it cannot see the first account's booking.
7. Confirm an administrator can still see and manage all orders in `admin.html`.

## Payment safety

The dashboard is read-only. It does not accept payment callbacks, trust browser claims, or mark bookings paid. Existing PayPal/M-Pesa instructions remain manual. M-Pesa STK Push and automated confirmation require a trusted server-side endpoint with credentials stored as server secrets; never put Daraja consumer secrets or passkeys in browser JavaScript or public repository files.

## Next slices

1. Admin-side advertiser CRM and contact history.
2. Campaign inventory and newsletter sponsorship scheduling.
3. Server-side M-Pesa STK Push with callback signature/transaction validation and idempotency.
4. Jobs and business directory listings.
5. Impression/click reporting with privacy-aware analytics.
