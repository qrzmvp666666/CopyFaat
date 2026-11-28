# supastarter for Next.js

supastarter is the ultimate starter kit for production-ready, scalable SaaS applications.

## Helpful links

- [📘 Documentation](https://supastarter.dev/docs/nextjs)
- [🚀 Demo](https://demo.supastarter.dev)

## Marketing analytics

The marketing app loads Talivia once through `@analytics`. It defaults to the CopyFast development website (`acadb881-e75f-4129-9a78-4b930a9e3db4`); override `MARKETING_TALIVIA_WEBSITE_ID` and `MARKETING_TALIVIA_DOMAIN` for another deployment. SaaS continues to use its existing `TALIVIA_*` configuration.

The intended funnel is:

1. Enter marketing: an automatic pageview on `/zh` or `/en`.
2. `View Price`: at least 10% of the pricing block remains visible for 500 ms. Talivia deduplicates this event per page view, including repeated scrolling and billing-period changes.
3. `Enter Paywall`: reuse the existing SaaS paywall-open event.
4. `Start Checkout`: reuse the existing checkout-start event.
5. `Payment Success`: reuse the existing event after the SaaS confirms an active purchase.

The marketing pricing CTA currently opens the contact page. It does not emit paywall, checkout, or payment events. The last three steps require a real journey through SaaS, with the same Talivia website and visitor/session continuity configured across both hosts; this marketing-only change does not enable or change SaaS tracking.
