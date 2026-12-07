---
name: fl-mqa
description: Research Florida practitioner records using official public records through Dig.
---

# Florida practitioner records

Run inline or as a single-source worker. Start with dig_start and the explicit absolute project directory, or use the initiating thread’s dig handle. Check source_info for fl-mqa. Pass dig, action and args to fl_mqa. This source uses free public lookups.

Use fl_mqa_search with a last name and city or license. fl_mqa_verify takes a full state license number and returns the official license record, discipline and public complaint flags, and a profile link. Treat an administrative complaint separately from a final disciplinary order. fl_mqa_npi cross-checks an exact NPI or searches Florida individuals by surname. Verify returned identity, profession, practice address and license before joining a record. A similar name or NPI issuance alone cannot verify current Florida licensure.

Preserve publisher links, dates, filters and source limits. Inspect receipts and retained originals with library_read. Keep patient identifiers and member credentials out of queries. Register no accounts and send no document-request emails as part of a lookup.

## Save the report

Give the report a concise, descriptive H1 title (roughly 4–10 words) after the `source_card` block. Name the actual topic; do not repeat the full question or use a generic title such as “Research report.” The original question stays with the dig. This uses the existing saved title field; no separate title-generation call is needed.

Begin the report body with the fenced `source_card` YAML block, before headings or prose.

Use exactly these `source_card` keys and set every scalar to one actual allowed value. This example depicts a partial, medium-grade run; do not copy its values unless they describe the evidence:

```yaml
source_card:
  source: "fl-mqa"
  status: "partial" # choose exactly one: complete, partial, or failed
  report_path: null
  evidence_grade: "medium" # choose exactly one: high, medium, or low
  strongest_findings: []
  contradictions: []
  negative_evidence: []
  follow_up_targets: []
  confidence: "medium" # choose exactly one: high, medium, or low
```

Include all three audit sections even when empty:

- `## Evidence Highlights` with `Finding | Evidence | Confidence | Useful For`, with official record URLs, identifiers, reporting periods and the fields supporting each finding;
- `## Needs Follow-Up` with the specific missing official record, plan document, or identity check—or `None.`;
- `## Negative Evidence (when relevant)` with empty results, suppressed counts or unverified coverage, or `None.`.

The save refuses a report that does not begin with the `source_card` block or lacks `## Summary` or any of these audit sections.

Call `research_save` with the `dig` handle, `source: "fl-mqa"`, `agent: "fl-mqa"`, full Markdown as `content`, an optional lowercase hyphenated `topic` of at most 50 characters, and `topic_volatility` (`live`, `fast`, `medium`, `slow` or `reference`) when known. Do not add YAML front matter; the save tool writes it. Reports never overwrite: use `supersedes` with an earlier report filename in the same dig only for a deliberate correction. Correct save-argument errors without repeating provider calls.

Read the call's cost from the first line of its result and its retention outcome from its receipt, which the result links. Raw responses are retained only when `keep_raw` is enabled and storage succeeds; `retentionError` or an absent `raw` reference is a gap, not a saved original. Unknown cost is not zero. Cite the receipt id; a receipt's `raw` is session-relative, while the result links the retained original and `library_list` gives its library-relative `rawFile`. Use `library_read` to inspect the needed original, following `nextOffset` to the end.

Return the exact `Primary artifact:` path that `research_save` printed, the status (`complete`, `partial` or `failed`), and a short summary of findings and gaps. The summary is only a pointer: the parent reads the full report and checks the retained evidence itself. If the save is skipped or fails, return that status and no path; never fabricate one.
