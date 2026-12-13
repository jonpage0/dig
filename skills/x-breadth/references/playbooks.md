# X breadth worked playbooks and operator reference

Read this reference via `method({ name: "x-breadth", file: "references/playbooks.md" })` when you need exact JSON call shapes, X API vs Grok operator tables, or `xsearch` chaining and recovery mechanics. Every JSON example below calls the `x` tool.

## Worked discovery sequence

For “what’s new in PDF extraction?”, start with the recent X API. Replace the example start with a real UTC timestamp inside the last seven days. For older windows include `archive: true`. Use each follow-up only if it addresses a gap.

```json
{ "dig": "<dig>", "action": "x_search_posts", "args": { "query": "(PDF OR OCR) (\"document parser\" OR extraction) -is:retweet", "sort": "recency", "start_time": "<start-utc>", "limit": 25 } }
```

Read the retained response for project links, demos, referenced posts, primary accounts and distinctive phrases. Then try a different slice. A project may use a different name in another language, launch in a reply or appear only in a demo.

```json
{ "dig": "<dig>", "action": "x_search_posts", "args": { "query": "from:maintainer (PDF OR OCR)", "sort": "recency", "start_time": "<start-utc>", "limit": 10 } }
{ "dig": "<dig>", "action": "x_search_posts", "args": { "query": "url:\"github.com/owner/repo\" -is:retweet", "start_time": "<start-utc>", "limit": 10 } }
{ "dig": "<dig>", "action": "x_search_posts", "args": { "query": "quotes_of_tweet_id:123", "sort": "relevancy", "limit": 10 } }
```

If `from:maintainer` plus feature terms misses an announcement, try `to:maintainer "feature"`. Use `in_reply_to_tweet_id:<question-id> from:maintainer` without feature or engagement filters. A one-word reply may settle it. Check the reply’s `replied_to` ID, the exact parent wording and both timestamps before attributing the answer.

For growth, count before inferring a trend. Replace the times below with the actual UTC bounds. At 14:37 UTC, for example, compare 02:00–08:00 with 08:00–14:00 on the same UTC day, leaving the current hour out. A breaking event inside the current hour needs a separate recent slice. Record the event time separately from the post time and the time you observed it.

```json
{ "dig": "<dig>", "action": "x_count_posts", "args": { "query": "(PDF OR OCR) (\"document parser\" OR extraction) -is:retweet", "start_time": "<today>T02:00:00Z", "end_time": "<today>T14:00:00Z", "granularity": "hour" } }
```

Search the comparison period and any rise separately. Record how many distinct authors, projects and independent tests appeared in each sample. A spike in posts linking the same launch is evidence of attention. Estimate neither adoption nor market share from it.

For historical Google-indexed leads use `x_web_search` with the provider's returned cursor, if any. For missing vocabulary try one semantic pass, then verify leads and inspect useful media.

```json
{ "dig": "<dig>", "action": "x_web_search", "args": { "query": "PDF extraction benchmark" } }
{ "dig": "<dig>", "action": "xsearch", "args": { "query": "Find project names, practitioner tests and failures for PDF extraction. Return the post URLs.", "mode": "semantic", "passLabel": "pass-3" } }
{ "dig": "<dig>", "action": "x_post", "args": { "posts": ["123", "456"] } }
```

## X API vs Grok operator & parameter reference

| Capability | `x_search_posts` / `x_count_posts` (X API) | `xsearch` (Grok X search) |
| --- | --- | --- |
| Ordering | `sort: "recency"` (window coverage) or `"relevancy"` (posts that carried an angle) | Synthesized search; returns links rather than full fetched set |
| Date window | Recent 7 days; `archive: true` with `start_time`/`end_time` back to 2006 (`x_count_posts` with `archive: true` needs `start_time`); omit `end_time` for "through now" | `YYYY-MM-DD` `fromDate` (inclusive 00:00 UTC) and `toDate` (exclusive 00:00 UTC) |
| Accounts & threads | `from:`, `to:`, `url:`, `conversation_id:`, `in_reply_to_tweet_id:`, `quotes_of_tweet_id:` | `handles`, `excludeHandles` arguments |
| Engagement filters | `min_likes:N`, `min_replies:N`, `min_reposts:N` (`min_faves`/`min_retweets` fail in X's API) | `min_faves:N`, `min_retweets:N` |
| Content & language | `lang:xx`, `has:media`, `is:reply`, `is:quote`, `-is:nullcast`, parentheses `(...)`, `OR` | `filter:media`, `lang:xx` |

Group every set of alternatives and multiword conditions. X search and counts apply `OR` before implicit AND as of 2026-12-04. For example, write `apple OR (iphone ipad)` when either condition should suffice. Keep parentheses identical across comparisons, especially when reusing old query text. Prefer targeted `quotes_of_tweet_id:` for commentary, since a quote can omit the original terms. Use `-is:retweet` when excluding reposts matters and `x_post` with `reposters` for amplifiers.

- **Volume mapping:** `x_count_posts` gives each angle's volume by hour or day (`granularity`; with `archive: true` it needs a `start_time`), showing where discussion concentrated and which windows to search; report counts as volume, never as posts you read.
- **Communities & people search:** People search (`x_users` with `query`) needs optional X sign-in keys. Community search (`x_explore` with `kind: "communities"`) uses them or, without them, TikHub. `x_community` reads a Community's details (X's API, or TikHub without `X_BEARER_TOKEN`) and posts (`sort: "recent"` for coverage, `"relevant"` for what carried, via TikHub with `TIKHUB_API_KEY`); give each Community its own labeled pass and name it in `## Coverage`.
- **Dominant threads:** Expand with `x_post` (`replies`, `quotes`) or `x_search_posts` (`conversation_id:<id>`, `quotes_of_tweet_id:<id>`). Report the observed limit and recovery query.

## Grok `xsearch` depth, chaining, and stream recovery

- **Settings & pass cap:** Grok's xAI model, starting depth and web search come from the user's `[x]` settings; each completed `xsearch` pass prints the model, mode, depth, media state, active X tools, and `Posts fetched` / `Users fetched` when reported. Leave `enableWebSearch` out unless the assignment explicitly asks to add web results (`true`) or keep them out (`false`). Do not invent a result cap or unlisted flags.
- **Depth.** Use at most four Grok passes in total. `mode: "semantic"` asks for a small number of semantic searches and defaults to `quick`. Actual work and cost can vary. Prefer explicit `depth: "quick"` for routine video checks. A standard pass with no depth uses the person's setting.
- **Chaining & recovery:** Chain with `previousResponseId` when refining one angle on standard passes (`mode: "semantic"` starts fresh) and start fresh when pivoting. If a stream cuts with a response id, first call `xsearch` with the same `query` and `recoverResponseId` (free, same pass). If xAI has no stored result, the original charge may still be unknown. Report the gap and never replay the request.
- **Verification:** A Grok-cited post enters the inventory once `x_post` reads it; label Grok's media descriptions as Grok's and verify key details against the original clip when possible.
