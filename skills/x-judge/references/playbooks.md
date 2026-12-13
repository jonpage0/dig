# X judge worked playbooks and operator reference

Read this reference via `method({ name: "x-judge", file: "references/playbooks.md" })` when you need exact JSON call shapes, X API vs Grok operator dialect tables, or `xsearch` chaining and recovery mechanics. Every JSON example below calls the `x` tool.

## Worked playbooks

### 1. What's new, and is it taking off?

Replace the times below with the actual UTC bounds. At 14:37 UTC, for example, compare 02:00–08:00 with 08:00–14:00 on the same UTC day, leaving the current hour out. A breaking event inside the current hour needs a separate recent slice. Record the event time separately from the post time and the time you observed it.

```json
{ "dig": "<dig>", "action": "x_search_posts", "args": { "query": "(\"feature name\" OR alias) -is:retweet", "sort": "recency", "start_time": "<today>T08:00:00Z", "limit": 20 } }
{ "dig": "<dig>", "action": "x_count_posts", "args": { "query": "(\"feature name\" OR alias) -is:retweet", "start_time": "<today>T02:00:00Z", "end_time": "<today>T14:00:00Z", "granularity": "hour" } }
```

For a simple update, stop after finding and checking the primary posts. For a growth question, use the count call and compare matching complete buckets only. Then sample the earlier period and any spike with the same query, narrow bounds and `sort: "recency"`. Inspect a few representative results in both. Check independent use, launch promotion and corrections separately. If counts are unavailable, describe the observed sample and leave growth open.

Use `sort: "relevancy"` only for an extra view of prominence. Review the original response before adding paid calls. Use `x_news` for related stories and their post IDs when useful. Treat stories as leads.

### 2. Find a maintainer's short reply

If `from:maintainer` plus feature terms misses an announcement, try `to:maintainer "feature"`. Use `in_reply_to_tweet_id:<question-id> from:maintainer` without feature or engagement filters. A one-word reply may settle it. Check the reply’s `replied_to` ID, the exact parent wording and both timestamps before attributing the answer.

```json
{ "dig": "<dig>", "action": "x_search_posts", "args": { "query": "to:maintainer \"feature name\"", "sort": "recency", "limit": 10 } }
{ "dig": "<dig>", "action": "x_search_posts", "args": { "query": "in_reply_to_tweet_id:123 from:maintainer", "sort": "recency", "limit": 10 } }
{ "dig": "<dig>", "action": "x_post", "args": { "posts": ["123", "456"] } }
```

Replace `123` with the question ID and `456` with the candidate reply. Only make the final call if the retained originals lack the evidence you need. Check announcements before and after the event so later corrections remain visible.

### 3. Video post / demo check

Read the post and quotes with `x_post`, then target **only the 1–5 video links** in `xsearch` (`media: true`, `depth: "quick"`; follow a returned job handle with `job({ id })`):

```json
{ "dig": "<dig>", "action": "x_post", "args": { "posts": ["https://x.com/handle/status/789"], "thread": true, "quotes": 15 } }
{ "dig": "<dig>", "action": "xsearch", "args": { "query": "Inspect the video in https://x.com/handle/status/789. Describe what happens, quote on-screen text verbatim, and note anything unclear.", "media": true, "depth": "quick", "passLabel": "pass-1" } }
```

## X API vs Grok operator & parameter reference

| Capability | `x_search_posts` / `x_count_posts` (X API) | `xsearch` (Grok X search) |
| --- | --- | --- |
| Account filters | `from:`, `to:` | `handles`, `excludeHandles` arguments |
| Date window | ISO timestamps `start_time`, `end_time` (omit `end_time` for "through now"); recent 7 days, or `archive: true` back to 2006 (up to 500/page) | `YYYY-MM-DD` strings `fromDate` (inclusive 00:00 UTC) and `toDate` (exclusive 00:00 UTC — use next day to include a UTC date) |
| Engagement thresholds | `min_likes:N`, `min_replies:N`, `min_reposts:N` (`min_faves`/`min_retweets` fail in X's API) | `min_faves:N`, `min_retweets:N`, `min_replies:N` |
| Media & links | `has:media`, `has:links`, `url:` | `filter:media` (keep `media` argument off on broad passes) |
| Thread & post type | `conversation_id:`, `in_reply_to_tweet_id:`, `quotes_of_tweet_id:`, `is:reply`, `is:quote`, `is:verified`, `-is:nullcast` | Natural-language angle plus URLs/handles |
| Language & grouping | `lang:xx`, parentheses `(...)`, `OR` | `lang:xx` |
| Ordering | `sort: "recency"` for the latest matching posts, `"relevancy"` for a ranked sample | Synthesized leads with selected links |

Group every set of alternatives and multiword conditions. X search and counts apply `OR` before implicit AND as of 2026-12-04. For example, write `apple OR (iphone ipad)` when either condition should suffice. Keep parentheses identical across comparisons, especially when reusing old query text. Prefer targeted `quotes_of_tweet_id:` for commentary, since a quote can omit the original terms. Use `-is:retweet` when excluding reposts matters and `x_post` with `reposters` for amplifiers.

- **Empty thresholds:** Operators constrain candidates but do not prove relevance; record empty threshold results in `## Negative Evidence (when relevant)` instead of silently loosening them. Report ignored Grok operators explicitly.
- **Additional X API discovery actions:**
  - `x_news`: finds an X News story on the topic (`query` with `max_age_hours` and `limit`, or one story by `id`).
  - `x_explore`: reaches trends (by `woeid`), Spaces (by `state`), Communities (`kind: "communities"` — uses X sign-in keys or, without them, TikHub), and Lists (by `list`).
  - `x_community`: reads a Community's details (X's API, or TikHub without `X_BEARER_TOKEN`) and posts (TikHub with `TIKHUB_API_KEY`); quote posts like any other and still verify load-bearing ones with `x_post`.
  - `x_users` & `x_follows`: `x_users` (`mentions` adds recent posts naming it; people search with `query` needs optional X sign-in keys) checks account standing; `x_follows` shows whom it follows and who follows it (every listed account is an account read, so request a small page).

## Grok `xsearch` depth, chaining, and stream recovery

- **Settings & depth.** Leave `enableWebSearch` unset unless explicitly requested. `mode: "semantic"` asks for a small number of semantic searches and defaults to `quick`. Actual work and cost can vary. Use `depth: "quick"` for routine video checks. The user's configured depth applies to standard passes when omitted.
- **Chaining:** Label passes `passLabel: "pass-1"` onward. Chain with `previousResponseId` only while refining one angle on standard passes (`mode: "semantic"` starts fresh); start fresh when pivoting and never chain from `max`/`ultra`.
- **Stream recovery:** If a stream cuts with a response id, first call `xsearch` with the same `query` and `recoverResponseId` (free, same pass). If xAI has no stored result, the original charge may still be unknown. Report the gap and never replay the request.
- **Verification rule:** A Grok-cited post is a lead until `x_post` reads it; label Grok's media descriptions as Grok's and verify key claims against the original clip when possible.

## Avoid

- Opening with broad `xsearch` (`media: true`) or `depth: "max"`.
- Mixing operator dialects (`min_likes:N`/`has:media` for `x_search_posts` vs `min_faves:N`/`filter:media` for `xsearch`).
- Passing ISO timestamps to `fromDate`/`toDate` or future timestamps to `end_time`.
- Spending `xsearch` (`media: true`) on still photos instead of free `x_images`.
