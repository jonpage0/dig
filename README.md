# Dig

Dig is a research service that runs on your computer. Your assistant (ChatGPT desktop, Codex, Claude Code, Antigravity or another MCP host) connects to it and searches the sources you turn on: the web, code, papers, videos, social platforms, ads and markets. Every call leaves a receipt, and with it the provider's original response, in a library on your disk; reports and answers are saved there too. Dig's methods tell the assistant how to research each source.

<p align="center">
<img src="docs/logos/exa.svg" width="32" height="32" alt="Exa" title="Exa">
<img src="docs/logos/github.svg" width="32" height="32" alt="GitHub" title="GitHub">
<img src="docs/logos/ycombinator.svg" width="32" height="32" alt="Hacker News" title="Hacker News">
<img src="docs/logos/youtube.svg" width="32" height="32" alt="YouTube" title="YouTube">
<img src="docs/logos/x.svg" width="32" height="32" alt="X" title="X">
<img src="docs/logos/reddit.svg" width="32" height="32" alt="Reddit" title="Reddit">
<img src="docs/logos/tiktok.svg" width="32" height="32" alt="TikTok" title="TikTok">
<img src="docs/logos/instagram.svg" width="32" height="32" alt="Instagram" title="Instagram">
<img src="docs/logos/linkedin.svg" width="32" height="32" alt="LinkedIn" title="LinkedIn">
<img src="docs/logos/telegram.svg" width="32" height="32" alt="Telegram" title="Telegram">
<img src="docs/logos/polymarket.svg" width="32" height="32" alt="Polymarket" title="Polymarket">
</p>

**New to Dig?** Read the [getting started guide](docs/getting-started.md).

## Requirements

- **[Node.js](https://nodejs.org) 22.13 or newer** (`node --version` to check; uses built-in `node:sqlite`).
- An MCP host: ChatGPT desktop, Codex, Claude Code, Antigravity or another client.
- Optional local programs for some sources: [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) for YouTube search and transcripts, `ffmpeg` and `ffprobe` for video clips, `git` and `uv` for the Papers bridge.

## Install

Build Dig from a checkout:

```sh
git clone https://github.com/jonpage0/dig.git
cd dig
npm ci
npm run build
```

The build writes the `dig` command to `dist/dig.mjs`, the local search runtime to `runtime/` and the host wrappers to `plugins/`; all three are generated, not tracked. Below, `dig` stands for `node /absolute/path/to/dig/dist/dig.mjs`: nothing installs a `dig` command, and on macOS and Linux that name is the DNS lookup tool, so type the full form in a terminal. In a host's configuration, use the absolute path.

### Connect a host

There are two ways to connect. In the **command form** the host launches `dig mcp`, which starts Dig's service when it is not running and forwards to it; nothing in the host's configuration holds a credential. In the **address form** the host connects to the running service at `http://127.0.0.1:47811/mcp` with a bearer token. The command form is the one to use unless your host can only connect to an address.

**Remove or disable the released Dig plugin first.** If Dig 0.15 or earlier is installed as a plugin in a host, remove or disable it there before you connect this one: both register a server named `dig`.

**Claude Code**, command form:

```sh
claude mcp add dig -- node /absolute/path/to/dig/dist/dig.mjs mcp
```

**Codex and ChatGPT desktop**, command form, in `~/.codex/config.toml`:

```toml
[mcp_servers.dig]
command = "node"
args = ["/absolute/path/to/dig/dist/dig.mjs", "mcp"]
tool_timeout_sec = 600
```

**Antigravity (`agy`)**, command form:

```sh
agy mcp add dig -- node /absolute/path/to/dig/dist/dig.mjs mcp
```

Then set `"timeoutSeconds": 600` on the `dig` entry in `~/.gemini/config/mcp_config.json` so slow provider calls do not time out.

**Address form.** Start the service with `dig serve` (or let a `dig mcp` start it). The token is `token` in `~/.local/share/dig/service.json`, which only you can read.

```sh
claude mcp add --transport http dig http://127.0.0.1:47811/mcp --header "Authorization: Bearer $(jq -r .token ~/.local/share/dig/service.json)"
```

For Codex, set `url = "http://127.0.0.1:47811/mcp"` under `[mcp_servers.dig]` and `bearer_token_env_var` to the name of an environment variable that holds the token. The token stays the same across restarts. The service exits after 30 minutes with nothing to do, and in the address form nothing starts it again: run `dig serve` before you use it.

**Host wrappers.** The build also generates thin wrappers in `plugins/` that launch `dig mcp` from your checkout: a marketplace named `dig-local` with a `dig` entry for Claude Code and one for Codex and ChatGPT (whose copy carries Dig's methods as ChatGPT skills), and a direct plugin directory `plugins/antigravity` for Antigravity (carrying `mcp_config.json` with `timeoutSeconds: 600` and Dig's methods as skills).

```sh
claude plugin marketplace add /absolute/path/to/dig/plugins
claude plugin install dig@dig-local
codex plugin marketplace add /absolute/path/to/dig/plugins
agy plugin install /absolute/path/to/dig/plugins/antigravity
```

then install `dig` from `dig-local` in Codex's plugin browser.

## First run

1. **Turn sources on.** Run `dig setup` in a terminal for the interactive SSH-safe onboarding wizard (or pass `--preset starter|research|social|all`), open the 4-step `/setup` wizard in the localhost web app (`dig open` or ask your assistant to call `open_library({ view: "setup" })`), or simply ask your assistant to set Dig up in chat. Hacker News is on from the start. Hacker News, DeepWiki, Polymarket, the Wayback Machine, SEC EDGAR and Bluesky need no key.
2. **Enter keys.** Enter keys in `dig setup`, in the web `/setup` wizard, or through the `keys` tool (which opens a one-time localhost page writing straight to `keys.env` mode `0600` and never into the chat). Never paste a key into the chat.
3. **Ask a question.** For example: **“Use Dig and Hacker News to research how developers approach local-first software. Show the strongest findings, disagreements and remaining gaps, and save the supporting research.”**

## Sources

**30 sources and 2 shared tools · 46 methods · 111 actions · 47 tools the model sees, with every source on**

Each source and each shared tool is one tool, named after it (`hackernews`, `x`, `papers`, `google_ads`). A call names one of its actions, such as `x_post` or `papers_openalex_search`. With every source on, the model sees those 32 source/tool entries and 15 core Dig tools (including `open_library` and `method`).

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Source | What you get |
| :---: | --- | --- |
| <img src="docs/logos/exa.svg" width="22" height="22" alt=""> | **Exa** | Web search, page text, the pictures on public pages, dynamic highlights and opt-in deep research |
|  | **Firecrawl** | JS-rendered pages, PDF extraction with OCR and page coordinates, and site maps |
|  | **Wayback&nbsp;Machine** | What a web page said on a given date, from the Internet Archive |
| <img src="docs/logos/github.svg" width="22" height="22" alt=""> | **GitHub** | Repositories, their activity and source code |
|  | **DeepWiki** | Questions about a public codebase |
| <img src="docs/logos/ycombinator.svg" width="22" height="22" alt=""> | **Hacker&nbsp;News** | Developer stories and discussion |
|  | **Florida Health Finder** | Facility-level inpatient and outpatient activity and published volumes for five procedures by physician |
|  | **Florida practitioner records** | State licenses, public complaint and disciplinary flags, and NPI cross-checks |
|  | **Florida health insurance** | OIR filings, forms, document indexes and dated Florida Blue individual-market SBCs; optional PDF page text via Poppler |
|  | **Papers** | Semantic Scholar, OpenAlex and 18 more indexes; full text, PDFs and section extraction |
| <img src="docs/logos/youtube.svg" width="22" height="22" alt=""> | **YouTube** | Video discovery, saved transcripts, comments and optional Gemini video understanding |
| <img src="docs/logos/x.svg" width="22" height="22" alt=""> | **X** | Exact posts, threads, accounts, who follows whom, web-indexed search and the pictures in posts; Grok for search by meaning, images and video |
|  | **Bluesky** | Public ATProto post search, threads and profiles |
| <img src="docs/logos/reddit.svg" width="22" height="22" alt=""> | **Reddit** | Threads, comments and collapsed replies |
| <img src="docs/logos/tiktok.svg" width="22" height="22" alt=""> | **TikTok** | Videos, captions and transcripts |
| <img src="docs/logos/instagram.svg" width="22" height="22" alt=""> | **Instagram** | Reels, accounts and transcripts |
|  | **Facebook** | Public pages, posts, groups and events |
| <img src="docs/logos/linkedin.svg" width="22" height="22" alt=""> | **LinkedIn** | Profiles, companies and posts |
| <img src="docs/logos/telegram.svg" width="22" height="22" alt=""> | **Telegram** | Public channels and posts |
|  | **Threads** | Public posts, replies and account posts |
|  | **China&nbsp;social** | Search and read seven platforms, track Douyin and Baidu indices, discover WeChat articles |
|  | **Facebook&nbsp;ads** | Meta Ad Library advertisers and creatives |
|  | **Google&nbsp;ads** | Ads Transparency Center advertisers, their ads and ad details |
| <img src="docs/logos/linkedin.svg" width="22" height="22" alt=""> | **LinkedIn&nbsp;ads** | Ad Library ads with their payer and published targeting |
| <img src="docs/logos/tiktok.svg" width="22" height="22" alt=""> | **TikTok&nbsp;ads** | Creative Center analytics and the Ad Library |
| <img src="docs/logos/polymarket.svg" width="22" height="22" alt=""> | **Polymarket** | Prediction-market odds |
|  | **SEC&nbsp;EDGAR** | SEC filings (10-K, 10-Q, 8-K, S-1, 13F, Form 4) and structured XBRL company financials |
|  | **Commerce** | Amazon, Chinese marketplaces, Shopify variants, supplier photos, buyer reviews, freight and order costs |
|  | **DataForSEO** | Google reverse image search, results, keywords, rankings, backlinks, trends, ads and reviews |
| <img src="docs/logos/reddit.svg" width="22" height="22" alt=""> | **TikHub&nbsp;Reddit** | Advanced Reddit discovery and enrichment |

The two shared tools work alongside any source: **Video analysis** inspects a video or a clip of one with Elorian Glimpse, and **Evidence ranking** suggests a reading order for a shortlist of excerpts with TypeSafe Jev. [Sources and their keys](docs/sources.md) has each source's keys, actions, methods and costs.

## Ask for a deep dive

Ask naturally, for example “Use Dig to do a comprehensive investigation of who makes this product and what my buying options are.” The host can choose the workflow from your request. To select one yourself, use its name in your host's skill or prompt picker.

| When you want to know | Dig workflow | Codex plugin shortcut |
| --- | --- | --- |
| Who makes this exact version, who sells it and what will it cost delivered? | [Commerce deep dive](skills/commerce-deep-dive/SKILL.md) | `$dig:commerce-deep-dive` |
| Did the claim circulating on X hold up, change or reach a real release? | [X deep dive](skills/x-deep-dive/SKILL.md) | `$dig:x-deep-dive` |
| What did the first search miss, and what evidence would change the answer? | [Deep research](skills/deep-research/SKILL.md) | `$dig:deep-research` |

The workflows ask the host to split independent questions across researchers and follow promising leads into other records. After discovery, a fresh verifier checks the proposed conclusions against the originals, including any decisive images it can inspect. Material corrections go back for another check. The original conversation checks the evidence and answers you. Ask for solo work to keep it in one conversation. If the host cannot delegate, the assistant checks the evidence itself and discloses that limit.

A detailed investigation can use more time, tokens and provider calls. Existing source and spending choices still apply. Using a workflow does not enable sources, authorize paid reverse image search or start a provider's deep-research job. Quick lookups, ordinary comparisons and saved-only questions keep their scope.

## How a question runs

1. **A dig.** The assistant starts a dig with `dig_start`, giving your project folder and the question. A dig groups everything one question produces, and its handle goes on every call that follows.
2. **Source calls.** The assistant calls each source's tool with the dig, an action and that action's arguments. Each call's result starts with one line: the source, the action, its status, its receipt and what the call and the dig so far have cost. The action's text follows; when the action also returned data (a structured answer, ids, a cursor), the text ends with a `Details:` block of that data as JSON, cut at 20,000 characters. Links to the receipt and the original response follow.
3. **Reports and follow-up.** For each source it researched, the assistant (or a helper it starts) saves a report with `research_save`: a summary, the evidence, what needs follow-up (including cross-source leads) and what was looked for and not found. When a load-bearing lead points to another enabled source, the assistant can chase it in a second wave under the same dig handle.
4. **An answer.** The assistant reads the reports and the originals its conclusions rest on, answers you, and can save the answer with `dig_finish`.

Ask for a method by name (“use Dig's x-judge method”) or let the assistant choose. Earlier research is reused: ask the assistant to find what you already researched about a topic.

For a new development on X, ask for a recent search including replies and original reports. For a trend, ask for counts over equal, complete time windows. Dig shows which posts it sampled and where the counts have gaps.

For cross-market research, try “Use Dig’s sourcing skill on this listing. Who makes this version? What do Chinese owners say? Compare the cost of one delivered to the US, the easiest purchase and a better alternative.” The [sourcing skill](skills/sourcing/SKILL.md) checks your requirements against specific variants and components before comparing prices. It flags lookalikes, missing evidence and trade-offs. Alibaba.com and eBay page coverage depends on document retrieval. See [marketplace research](docs/sources.md#marketplace-research).

For visual references, try “Use Dig’s inspiration skill to find posters where one shape carries the rhythm, and include a few from outside graphic design.” The [inspiration skill](skills/inspiration/SKILL.md) works for any subject. The assistant looks at every picture before recommending it, credits the maker and says what kind of picture it is. It searches with Exa, and looking at pictures is free.

For questions a developer answered in a few words, ask Dig to find their replies by the wording of the parent post. `library_x_posts` connects posts already collected in a dig, even when a search and a later reply lookup produced separate receipts. It can suggest a focused follow-up query. Running that query is a separate paid action.

To revisit evidence, start with `library_list({ compact: true })`. Use `library_detail` for one question’s reports and follow-ups, `library_receipts` for a page of calls, and `library_read` to read each original. Omitting `compact` keeps the full cards available to existing clients. In hosts that display only summaries, request `asText: true` on library reads or `source_info` to see the same page as text.

## Cost

- **Receipts.** Every call records what the provider reported it cost, in the provider's own units: US dollars, Firecrawl, ScrapeCreators or Scrape.do credits, OpenAlex credits, X post and account reads. Units are never converted or added together. A cost the provider did not report is unknown, never zero.
- **Running cost.** Every result says what the call cost and what its dig has cost so far. For standard DataForSEO tasks, a price repeated on a free result read is counted once at submission. Existing totals are corrected when read. Archived originals, receipt logs and past written reports are unchanged.
- **Spending caps.** `[spend]` supports independent per-dig caps without converting between units: `dig_ceiling_usd` (US dollars), `ask_above_usd` (ask before a paid call at or above its typical cost or unpriced), `max_credits`, `max_x_post_reads`, `max_x_account_reads`, and `max_unknown_calls`. A zero in the settings UI disables that limit or approval threshold. When a cap triggers, Dig asks whether to raise it for that dig or stop.
- **No double charge.** `PaidHttp` never retries failed paid requests, and an atomic SQLite ledger deduplicates concurrent or recent (10-minute) identical calls unless `fresh: true` is explicitly passed.

Price estimates for metered actions use the median of recorded charges in each unit. Free operations still count toward activity. With no priced calls yet, an enabled approval threshold prompts before the first paid request.

When a dig has a spending ceiling, distinct paid calls in that dig wait for the prior charge to settle. Each new call checks recorded totals. An individual call can cross a threshold because the provider may disclose the cost only afterward.

Each provider bills you directly, separately from your ChatGPT or Claude plan. Dig does not count your assistant's own model use.

## Slow calls

A slow action (a Grok search, a video analysis, Exa deep research, Papers bridge calls, DataForSEO) runs as a durable job in Dig's service, not in the connection. A host that supports MCP tasks follows it as a task; in any other host, if it is still running after 40 seconds the result is a job id, and the assistant asks the `job` tool for the result.

## Localhost web app

Dig serves one universal React 19 web application on `127.0.0.1` (`dist/web/`) for every host, with live Server-Sent Events (`/api/events`): the research library, side-by-side Markdown report and raw-evidence reader, live dig trail, sources & 90-day cost history, 4-step `/setup` wizard, and settings. Ask your assistant to open Dig (`open_library`), or run `dig open` in a terminal, to receive a one-time `/open/<code>` address valid for 5 minutes.

## Where things are

Plain-file research reports, answers, receipts, raw originals, `config.toml` and `keys.env` (`0600`) live in `~/.local/share/dig` (`DIG_STATE_DIR` chooses another folder), alongside `dig.sqlite` (operational ledger + rebuildable SQLite FTS5/ONNX search index). `dig status` says whether the service is running and lists running jobs; `dig stop` stops it; `dig setup` runs the interactive terminal wizard. Local library commands inspect saved research without starting the service or calling providers: `dig list`, `dig read`, `dig search` and `dig stats` (`--json` supported). See [getting started](docs/getting-started.md), [permissions](docs/permissions.md) and [the architecture](docs/architecture.md).

## Development

```sh
npm ci
npm run build        # dist/ (the dig command and the views), runtime/ and plugins/
npm run typecheck
npm test             # offline tests
npm run check        # build, type check and tests
npm run smoke        # one keyless Hacker News call through the service, in a throwaway folder
npm run live-check   # one live call per free action, captured under verification/live; --paid with --keys adds paid ones, which cost money
```

See [AGENTS.md](AGENTS.md), the [changelog](CHANGELOG.md) and the [security policy](SECURITY.md).

## Optional: route Dig from another conversation

The [Dig routing companion](optional/dig-routing/README.md) is a separate, instruction-only Codex add-on that uses the current Dig connection or hands the task to an authorized connected computer. It has no server, keys or library of its own; its README says how to install it.

## License

MIT. See [LICENSE](LICENSE); bundled third-party licences are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Service logos are their owners' trademarks, shown to identify each service. Dig is an independent project, not affiliated with OpenAI, Anthropic, X or any provider.
