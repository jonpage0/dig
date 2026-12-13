# X post worked playbooks and operator reference

Read this reference via `method({ name: "x-post", file: "references/playbooks.md" })` when you need exact JSON call shapes, X API search operators, or media and Grok follow-up patterns. Every JSON example below calls the `x` tool.

## Worked post-inspection sequence

1. **Read only what the question needs.** For the post alone, use `x_post` with `posts`. If a thread or reactions matter, include those options on the first read. Request them for a single post at a time when there are many seeds. Count a sharing post, original article and replies as separate pieces of evidence.

```json
{ "dig": "<dig>", "action": "x_post", "args": { "posts": ["https://x.com/author/status/123"], "thread": true, "replies": 10, "quotes": 10 } }
```

The author’s posts in the conversation may include side replies. Follow each returned parent ID rather than inferring the thread from chronology. If `from:maintainer` plus feature terms misses an announcement, try `to:maintainer "feature"`. Use `in_reply_to_tweet_id:<question-id> from:maintainer` without feature or engagement filters. A one-word reply may settle it. Check the reply’s `replied_to` ID, the exact parent wording and both timestamps before attributing the answer.

2. **Check standing where it affects the answer.** Read the author’s included profile before paying for a separate lookup. Use a small account timeline if an earlier statement or correction matters.

```json
{ "dig": "<dig>", "action": "x_users", "args": { "handles": ["author"], "posts": 5 } }
```

3. **Inspect useful media immediately** — free `x_images` (`size: "large"` for screenshots/charts) on returned `Media:` photo URLs, and a targeted `xsearch` (`media: true`, `depth: "quick"`) naming only the 1–5 video post links when the post's substance is in a video:

```json
{ "dig": "<dig>", "action": "x_images", "args": { "images": ["https://pbs.twimg.com/media/EXAMPLE.jpg"], "size": "large" } }
{ "dig": "<dig>", "action": "xsearch", "args": { "query": "Describe what the video in https://x.com/author/status/123 shows, quote on-screen text verbatim, and note anything unclear.", "media": true, "depth": "quick", "passLabel": "pass-1" } }
```

4. **Check the origin when needed.** Replace the sample bounds with ISO UTC timestamps. Use the post time as the end of the earlier search and choose a plausible starting point. Compare complete buckets with identical filters on each side of the event when measuring change.

```json
{ "dig": "<dig>", "action": "x_count_posts", "args": { "query": "\"<distinctive phrase>\"", "archive": true, "start_time": "<start-utc>", "end_time": "<end-utc>", "granularity": "hour" } }
{ "dig": "<dig>", "action": "x_search_posts", "args": { "query": "\"<distinctive phrase>\"", "archive": true, "start_time": "<start-utc>", "end_time": "<post-time>", "sort": "recency", "limit": 10 } }
```

## X API operator & context reference

| Operator / Parameter | Usage |
| --- | --- |
| `conversation_id:<id>`, `in_reply_to_tweet_id:<id>`, `quotes_of_tweet_id:<id>` | Select the whole conversation, direct replies to one post, or posts quoting it, respectively. |
| `from:`, `to:` | Account-scoped search (including an account's reposts via `from:`). |
| `url:`, `has:links`, `has:media` | Find earlier or parallel posts sharing the same link or visual evidence. |
| `is:reply`, `is:quote`, `is:verified`, `lang:xx` | Slice reactions by post type, verification, or language. |
| `min_likes:N`, `min_replies:N`, `min_reposts:N` | Filter high-volume noise (with parentheses `(...)` and `OR`). |
| `archive: true`, `start_time`, `end_time` | Recent search covers 7 days; `archive: true` reaches back to 2006 (`x_count_posts` with `archive: true` requires `start_time`). Omit `end_time` for "through now". |
| `x_news` | `query` with `max_age_hours` and `limit`, or `id` for one X News story clustering the post. |
| `x_community` | Details (X's API, or TikHub without `X_BEARER_TOKEN`) and recent posts (TikHub with `TIKHUB_API_KEY`) when the post sits inside an X Community. |

Group every set of alternatives and multiword conditions. X search and counts apply `OR` before implicit AND as of 2026-12-04. For example, write `apple OR (iphone ipad)` when either condition should suffice. Keep parentheses identical across comparisons, especially when reusing old query text. Prefer targeted `quotes_of_tweet_id:` for commentary, since a quote can omit the original terms. Use `-is:retweet` when excluding reposts matters and `x_post` with `reposters` for amplifiers.

- **Wider Grok conversation (only when asked):** Run `xsearch` with `media` off (`mode: "semantic"` for fast semantic leads, or `depth: "quick"` / user's `[x]` depth for synthesis; completed passes report `Posts fetched` / `Users fetched` when xAI returns them) and label what it returns as Grok's account. Read any post Grok cites with `x_post` before quoting it.
- **Links off X:** Name links in the post without reading them; reading external destinations needs another source chosen by the parent.
