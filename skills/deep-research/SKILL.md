---
name: deep-research
description: Investigate a question in depth with independent verification. Use for deep, comprehensive or exhaustive research, a challenged shortlist or an unresolved investigation that needs a different approach. Skip quick lookups, summaries, simple retrieval and requests to use only the saved library.
---

# Deep research

Use this in the initiating conversation. For a deep product investigation also read `method({name:"commerce-deep-dive"})`. For an investigation centered on X also read `method({name:"x-deep-dive"})`. Load each relevant method once and run a single investigation. An assigned source worker or verifier stays within its brief.

If the user limits the work to supplied material or a saved archive, verify it in place. Skip new searches, `dig_start`, reports and `dig_finish`. Use the library method for read-only Dig lookups. A plain request to summarize or retrieve something does not need a deep investigation.

## Start with the part that might change the answer

- Recover the original question, later corrections, what the user needs to decide and what counts as a useful answer. Split independent questions. A good answer to one cannot close the others. Keep a working hypothesis open to alternatives, including the user's own.
- Check saved research and originals first. Separate an overlooked result from missing evidence. For a follow-up, preserve the original criteria, previous candidates and why they fell short. Look for genuinely new leads or a change in the relevant facts.
- Follow `method({name:"dig"})` for the research lifecycle. Reuse the active handle or start one dig before the first provider call. For a fresh investigation of completed work use `refreshes` as appropriate. Only actual source methods belong in `planned` and source reports. Reuse must not obscure evidence dates or corrections.
- Stay within the user's source, privacy and spending limits. Check availability and costs with `source_info`. Depth grants no permission to start a paid deep-research job, enable sources, move data to another provider, or raise limits. Respect refusals. Never redo a paid request to escape a limit.

When working inline, take one source assignment at a time and reuse the current handle even if the standalone source instructions describe starting a dig. Finish that source's report and return to the parent investigation. Keep the original limits across assignments.

## Run independent work in parallel

**Use parallel subagents for independent research questions and a separate verifier subagent.** Respect the user's preference for solo work and the host's permissions and capacity. Where delegation is unavailable, do the work inline, revisit the originals in a separate review pass and say which checks lacked an independent reviewer. Queue dependent checks until the first result gives them a concrete lead.

Give each researcher a self-contained assignment as in `dig`. State the question, decision, constraints, date, scope, permitted calls, one source method, shared dig handle and exact material to inspect. Use fresh context when available. Keep your preferred answer out of discovery briefs. When testing a named hypothesis, label it as a candidate and ask for the strongest conflicting evidence. A supplied lead does not count as independent discovery.

Keep one owner for each retrieval. Divide by the evidence needed, avoid duplicate paid searches and pass saved originals to the next researcher. If the same source serves several questions, share the work. Sequence paid calls when a cap requires it. Keep working on other evidence while results arrive. Propagate changes to scope and revisit any affected earlier conclusions.

## When the obvious searches stall

Find the least answered important question. Ask what record, behavior or physical detail ought to exist if the leading explanation is true. Where would the strongest alternative look different? Seek that evidence now, even if no result links to it.

| If you have | Try a different kind of evidence |
|---|---|
| A brand story or copied picture | A parts diagram, export catalog, issuer's listing, older page or independent owner photo |
| A widely repeated claim | The first attributable statement, a low-engagement correction, the cited experiment, or the affected operator's response |
| An announcement or demo | The actual release, supported version, runnable implementation and a failure outside demo conditions |
| A list of familiar tools | The missing capability, local terminology, alternative mechanism or package a practitioner could install instead |

For software, benchmarks, comparisons or build-versus-reuse decisions, read [testing the alternatives](references/software.md). Follow concrete leads across sources under the same handle. Read the source method before using it. Check unfamiliar capabilities in the tool's actions and documentation. A source's usual category can hide the route you need.

Stop a branch when the question is settled, the remaining checks cannot change the decision, or a real limit blocks them. Explain consequential gaps and what would settle them. More results from one underlying feed add no independent support.

## Check the conclusion before answering

Work from evidence already gathered. An unresolved question can justify another retrieval by the assigned researcher within the original scope. The verifier only checks existing material. If the user rules out delegation, run the same checks yourself.

Give the verifier [the verification brief](references/verifier.md) via `method({name:"deep-research",file:"references/verifier.md"})`. Supply the claims, constraints and evidence pointers. When a different model is available and authorized for that material, consider it for a difficult or disputed conclusion. Respect host and user model choices. A fresh same-model check is useful too. Never send material to a new provider solely for diversity.

Wait for delegated work. Resolve substantive objections against originals and recheck every conclusion affected by a correction. If support is missing, narrow or withdraw the claim. The initiating conversation must itself read the full reports and decisive originals, then save the grouped answer through `dig_finish` as the `dig` method requires. Keep findings, dissent and remaining gaps in ordinary report or answer prose. The verifier does not write a source report.

Lead with what the user can rely on and the reason it matters. Identify the strongest competing explanation, meaningful trade-offs and any uncertainty that changes the decision. Link the decisive originals. Keep the answer as short as the task allows, even when the search was extensive.
