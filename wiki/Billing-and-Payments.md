# Billing and Payments

Billing spans the payment service and the auth service's credit/plan/quota/entitlement ownership.

## Payment service modules

- `admin-user-billing`
- `billing`
- `billing-dashboard`
- `checkout`
- `display-fx`
- `fx`
- `gateway-config`
- `gateways`
- `health`
- `idempotency`
- `internal-payments`
- `invoice-documents`
- `outbox`
- `plan-catalog`
- `reconciliation`
- `refunds`
- `scheduled-jobs`
- `subscriptions`
- `webhooks`

## Auth-service billing ownership

- `credit`
- `plans`
- `quota`
- `entitlements`

## Plan limits and bought credit

A plan has two limits: token windows (day, week, month) and a monthly money limit on what the platform pays model
providers for the user. The money limit is a share of the monthly price where the user's price version carries one, and
otherwise a fixed number on the plan. At the limit, calls the platform would pay for are refused. Where credit charging
applies, credit the user has bought can carry on past it; the plan's monthly credit grant cannot. Administrators, the
platform's own hardware and Threads jobs are not refused at this limit.

Details: [plan allowances](https://github.com/ihabkhaled/ClawAI/blob/main/docs/business/plan-allowances.md).

## The testing phase notice

While prices and limits are being tuned, the public pricing, Deep research, terms and refund pages and the in-app plan
screens say none of them is final and any may rise or fall. It is a stage of the product, not the Free trial. An administrator
hides it everywhere with one setting. Details:
[ADR-342](https://github.com/ihabkhaled/ClawAI/blob/main/docs/13-adr/adr-342-one-admin-switch-shows-the-testing-phase-notice.md).

## Deep research cancel and refund rules

Readable on the terms, refund policy, Deep research pages and the paid start screens. Today: a cancel after searching
started does not undo the charge and is not compensated. After the price switch the pages add the percentages from the
admin settings: success share, good-result share and full-price share. Once more than the full-price share of the job
itself, or of an option, is used, its full price is charged, finished or cancelled; work that failed on our side never counts as used.

## Integrity rules

- [rules/28-billing-integrity-and-api-contracts.md](https://github.com/ihabkhaled/ClawAI/blob/main/rules/28-billing-integrity-and-api-contracts.md)
- [rules/37-payg-credit-integrity.md](https://github.com/ihabkhaled/ClawAI/blob/main/rules/37-payg-credit-integrity.md)
- [rules/45-display-currency-versus-settlement-currency.md](https://github.com/ihabkhaled/ClawAI/blob/main/rules/45-display-currency-versus-settlement-currency.md)
- [rules/46-token-quota-enforcement-and-window-integrity.md](https://github.com/ihabkhaled/ClawAI/blob/main/rules/46-token-quota-enforcement-and-window-integrity.md)
- [.ai/packs/billing-payments.md](https://github.com/ihabkhaled/ClawAI/blob/main/.ai/packs/billing-payments.md)

See [[Payment service|Service-claw-payment-service]] and [[Auth service|Service-claw-auth-service]].
