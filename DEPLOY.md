# Deploy on Cloudflare Pages

Use the existing GitHub repository and a Cloudflare Workers Free account. The free Pages address is sufficient. Use a unique project name if the first choice is taken. A static upload alone cannot run the search function.

## 1. Build from GitHub

In Workers & Pages, create a **Pages** project and connect GitHub. Grant access only to the StayFinder repository. Select production branch `main` and the repository root. Use the following settings.

| Field | Value |
| --- | --- |
| Framework preset | None |
| Build command | `npm test && npm run build` |
| Build output directory | `dist` |
| Build variable | `NODE_VERSION` set to `24.16.0` |
| Functions compatibility date | `2026-05-01` or a newer tested date |

The build installs dependencies from the lockfile and copies the OCR models. Pages compiles the handler under `functions/api/search.js` separately. Only `/api/*` should invoke Functions. Keep public search disabled for previews and never expose production secrets to pull request builds. Review changes to build scripts and Functions before merging.

## 2. Set up production search

1. In Cloudflare, confirm you are on Workers Free and have a free D1 database slot. Create one dedicated D1 database, for example `stayfinder-limits`. In the Pages project's production settings, bind it as `STAY_LIMITS`. The table initializes on first use.
2. In the Tavily dashboard, check Researcher Free, 1,000 monthly credits, pay-as-you-go off and auto-upgrade off. Use a dedicated limited key. Keep these settings disabled and do not add a payment method for this project.
3. In production variables and secrets, add `STAYFINDER_FREE_KEY` as an encrypted secret. Paste the key directly into Cloudflare. Do not use a VITE_ prefix. Only after checking the billing controls, set `STAYFINDER_PUBLIC_SEARCH` to `free-confirmed`. This is an operator confirmation if the API reports a null pay-as-you-go limit. Explicit paid flags and unknown plans still block search.
4. Redeploy production. Keep the database and secret out of previews. Check the generated project address before sharing it. If you fork the project, update the GitHub links and privacy notice for your deployment.

## 3. Smoke check

- Paste a full Airbnb room URL with a query string. Verify that the result keeps the ID and drops tracking parameters.
- Add two screenshots and edit text. Confirm no OCR or search until the button is clicked. Run a known example, compare the room ID and verify Copy link. Each live test may use two free credits.
- Check the privacy page, the daily limit message, and the absence of keys in browser requests. Run quota failure tests offline with `npm test`.
- Disable online search by removing the production enable flag and redeploying. Revoke the dedicated key immediately if exposed. Remove any obsolete deployments with access to that key.

## Quotas and tradeoffs

Each online submission requires an IP address supplied by Cloudflare and a working D1 binding. D1 keeps daily salted IP hashes and counters and reserves Basic attempts against the higher of reported usage and the monthly counter. Timed-out attempts still count. The counter follows UTC calendar months. The provider's own free plan limit is essential because other clients may use the same account. Missing usage data or unavailable storage stops the search. A daily IP limit reduces abuse but cannot prevent a distributed client from consuming the shared free allowance.

The local CLI uses in-memory counters for a single user. Public deployments use D1. No search terms or image data belong in that table.

## References

- [Cloudflare Pages Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/)
- [Pages Function bindings](https://developers.cloudflare.com/pages/functions/bindings/)
- [D1 pricing and free limits](https://developers.cloudflare.com/d1/platform/pricing/)
- [Tavily usage and credits](https://docs.tavily.com/documentation/api-credits)

## Optional DeepSeek Search on Pages

Only enable after checking the current [pricing](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) and obtaining a dedicated CNY account/key with no automatic recharge. Store DEEPSEEK_API_KEY as a **production encrypted secret** in Pages and redeploy. Do not add it to preview builds. Without this secret the primary text provider still works and photo searches are rejected. Remove the secret and redeploy to disable, or revoke the key to stop all versions.

Text search calls DeepSeek only after an inconclusive Tavily search (not on ties, service errors or quota failures). Opt-in photo searches bypass Tavily. Each distinct photo (up to five) and the optional separate text query consume one reservation each, up to six per submission. Neither path invokes a paid chat model. The server checks the currency and positive balance, then reserves one request in the shared STAY_LIMITS D1 database before dispatching. Tests against production also count. A maximum of 1,800 attempts per Beijing calendar month at CNY 5 per 1,000 successful searches implies at most CNY 9 at the reviewed price. Timeouts consume a reservation. The counter is not a provider billing cap. Changes in price, other uses of a key, or resetting or replacing the database can invalidate the estimate. Never reset the database mid-month. Keep the prepaid balance limited and review pricing before funding again.
