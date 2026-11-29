# Live "Enhance" now works, within your plan

## What was wrong

"Enhance" on a live summary card never worked. Every attempt said credit checks were temporarily
unavailable, even for administrators. It was billed under a category that only accepts a fixed
price, so the credit check refused it every time. It also did not check whether the chosen model
was allowed on the user's plan.

## What changed

Enhance is billed per use, like a chat message, under its own line ("Live card enhance") on the
usage page. A model that is not on the user's plan is refused before anything is charged.

## How it was checked

The failure was reproduced locally first. New tests cover the billing category and the plan
check, and the same request was run again locally afterwards.
