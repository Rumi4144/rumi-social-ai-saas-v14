# Five-day trial

New verified signups start with zero credits and a pending-card access record. The trial starts only after a completed, owned Stripe Checkout has a confirmed card and passes the durable user, email, card and connected-business checks. Existing trials without this access record retain their previous behavior.

The customer chooses a monthly plan and acknowledges its price before entering Stripe Checkout. Checkout collects a card with no subscription charge during the five-day trial. The selected monthly subscription starts automatically after the trial unless canceled. The trial grants 100 credits once; extending the time from three to five days does not increase that grant.

| Earliest day | Sample | Credits |
| --- | --- | --- |
| 1 | Image post | 3 |
| 2 | Second image post | 3 |
| 3 | Motion reel | 7 |
| 4 | Five-second AI video from a saved owned image | 40 |
| 5 | Standard talking presenter | 30 |

Each day is a 24-hour window measured from Stripe's verified trial start. Only one new creation may be reserved per day across all sample types and businesses. Unused samples unlock cumulatively, subject to the same daily limit. The trial allows scheduling three distinct posts in total. Repeated delivery of the same post to multiple platforms does not use another scheduling slot. Saved creations can be recovered using their original paid request; retrying cannot buy an unconfirmed provider request again.

Repeat-trial checks retain hashed identities after disconnection. These are abuse controls, not a guarantee that every person using different identities or tokenized cards can be detected. Company-owned presenters stay restricted by workspace and subscription rules. Customer-provided presenters require an eligible paid Business or Agency subscription.

## Production configuration

Keep `FIVE_DAY_TRIAL_ENABLED=false` until the deployed code, cancellation permissions and event coverage have been verified. Existing paid Checkout remains available when this flag is off. Set the flag separately for each environment; production must use live Stripe objects and previews must use test objects.

The backend restricted Stripe key needs Customers Write, Checkout Sessions Write, Customer Portal Write, Prices Read, Invoices Read and **Subscriptions Write**. The application uses signed `payment_method.attached` events to confirm card fingerprints; it does not require broad Payment Methods or Setup Intents read access. Store the key and webhook signing secret privately in the deployment environment.

Preserve the existing billing and risk webhook events and also enable:

- `payment_method.attached`
- `payment_method.detached`
- `customer.subscription.trial_will_end`

The protected `/api/cron/trials` job runs every fifteen minutes using `CRON_SECRET`. It retries durable cancellation failures and reconciles pending completed Checkouts. A completed trial that still cannot confirm its card after a one-hour grace is rejected locally and canceled while its matching Stripe subscription is still trialing. Paid, replaced and legacy subscriptions are excluded from cancellation. Internal retry and reminder records are hidden from customer job history.

Trial email delivery uses the existing Resend configuration. An unconfirmed send is retained for review instead of being blindly resent. Paid-invoice conversion requires a qualifying invoice and an explicit conversion record; an initial zero-value trial invoice never grants monthly plan credits. Eligible discounted paid invoices can still grant their normal allowance.

No change here enables automatic tax collection or creates tax registrations. The standard paid-charge policy has no refunds; support can review exceptions internally, and applicable legal rights remain.

## Verification

Run the bounded Node test suite and application typecheck/build. CI also runs the browser trial guide and a disposable PostgreSQL test for competing card claims, once-only activation, daily creation locking and scheduling limits. A return URL or client-supplied billing ID cannot grant access: the owner-only reconciliation endpoint accepts an empty POST body and derives the Checkout attempt from the authenticated workspace.
