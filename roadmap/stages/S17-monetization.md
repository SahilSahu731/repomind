# S17 · Monetization (gated)

> **Goal:** add paid plans for what costs money and matters to teams (private repos at scale, team workspaces, longer history, org-wide rules) without touching anything that is free and public.
> **Estimate:** 2–3 weeks · **Depends on:** the gate below · **Milestone:** M7 · **Status:** not started

## The gate: do not start this stage until it is met

From ADR-016. Both must be true for 4 weeks in a row:
- ≥ 1,000 weekly active users, **or** ≥ 300 weekly active connected repositories;
- ≥ 30 explicit requests for private or team features (issues, emails, interviews).

If the gate isn't met, work on retention and reach instead. Write the gate check (with numbers) at the bottom of this file each month.

## Exit criteria

- [ ] Pricing decided from research, with a decision entry in 11
- [ ] Checkout, the billing portal, and webhooks work end to end in test and live mode
- [ ] Limits and upgrade prompts appear only at real limits, never on public maps
- [ ] Legal pages (terms, refunds, invoices and tax) are updated; the hosting plans allow commercial use (Vercel Pro)
- [ ] The first paying customer

## Out of scope

- Anything that charges for public repos, local tools, or the open-source engine (01 §12 promise)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-1701 | Gate check and pricing research | spike | M | gate | todo |
| RM-1702 | Payment provider decision | spike | S | RM-1701 | todo |
| RM-1703 | Plans and entitlements | feature | M | RM-1702 | todo |
| RM-1704 | Checkout, billing portal, and payment webhooks | feature | L | RM-1703 | todo |
| RM-1705 | Limits and upgrade prompts | feature | M | RM-1703 | todo |
| RM-1706 | Team workspaces | feature | L | RM-1703 | todo |
| RM-1707 | Pricing page, legal, tax, and hosting plan | chore | M | RM-1704 | todo |

---

### RM-1701 · Gate check and pricing research
**Why:** charge for what people already want, at a price they accept.
**Do:**
- [ ] Confirm the gate numbers. Interview 15 active users (maintainers, teams with private repos).
- [ ] Compare competitor pricing. Draft 2–3 plan options (for example: Free, with public repos everything and 1 private repo; Pro per user per month; Team per seat).
- [ ] Record the decision in 11.
**Done when:**
- [ ] A decision entry with the evidence exists
**Refs:** 09 §10 · ADR-016

### RM-1702 · Payment provider decision
**Why:** selling from India to the world means sales tax and payouts matter.
**Do:**
- [ ] Compare merchant-of-record providers (Paddle, Lemon Squeezy) with Stripe and Razorpay on: global tax handling, payout to India, fees, subscription features, and the developer experience.
- [ ] Record an ADR.
**Done when:**
- [ ] An ADR is accepted and the provider account is approved
**Refs:** 09 §10

### RM-1703 · Plans and entitlements
**Why:** one place that decides "can this account do X?"
**Do:**
- [ ] Tables: `plans`, `subscriptions` (user or installation level), `entitlements` (computed limits). An `entitlements(accountId)` helper used by the API, the worker, and the UI.
- [ ] Default free entitlements match today's limits.
**Done when:**
- [ ] Tests for free, pro, team, expired, and grace-period states
**Refs:** 05 §5 (new tables in this ticket's migration)

### RM-1704 · Checkout, billing portal, and payment webhooks
**Why:** take money safely.
**Do:**
- [ ] Hosted checkout, the customer portal, and webhooks with signature verification and idempotency (the same pattern as GitHub webhooks).
- [ ] Subscription state machine: trialing, active, past due, canceled. Dunning emails come from the provider.
**Done when:**
- [ ] The test-mode flow works end to end; replayed webhooks are safe
**Refs:** 07 T10 (pattern)

### RM-1705 · Limits and upgrade prompts
**Why:** upsell at the moment of need, and never elsewhere.
**Do:**
- [ ] Enforce entitlements: private repo count, history length, team features. Friendly limit messages with an upgrade link in the dashboard, on private map pages, and in the PR comment footer (private repos only, when over the limit).
**Done when:**
- [ ] No prompt ever appears on public maps or public PR comments (tested)
**Refs:** 01 §12

### RM-1706 · Team workspaces
**Why:** teams are who pay for private-repo features.
**Do:**
- [ ] A workspace tied to a GitHub organization installation. Members come from GitHub org membership. Org-wide settings and rules (shared `.repomind.yml` defaults). Billing at workspace level.
**Done when:**
- [ ] A workspace with 3 members works end to end on a sandbox org
**Refs:** 10 §3 (org-wide rules)

### RM-1707 · Pricing page, legal, tax, and hosting plan
**Why:** be clear, be legal, be allowed to sell.
**Do:**
- [ ] A `/pricing` page (public plans, an FAQ, "free forever" promises).
- [ ] Update the terms, refund policy, and privacy policy (the payment processor as a subprocessor).
- [ ] Move Vercel to Pro. Set up the tax and invoice settings in the provider.
**Done when:**
- [ ] The pages are live; the plans and legal text are reviewed; the hosting plan allows commercial use
**Refs:** 08 §10 · 10 §1 R11

---

## Monthly gate checks (fill in)
| Month | Weekly active users | Active connected repos | Private or team requests | Gate met? |
|---|---|---|---|---|

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:
