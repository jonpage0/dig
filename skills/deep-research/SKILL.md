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

## 1. Discover evidence in parallel

**Use parallel subagents for independent questions. Launch a separate verifier subagent only after discovery and follow-up, with the claims you intend to make.** Use available slots for discovery first. Respect solo requests and host limits. When delegation is unavailable, do the same work inline, revisit the originals in a separate pass and say which checks lacked an independent reviewer.

Give each researcher a self-contained assignment as in `dig`. State the question, decision, constraints, date, scope, permitted calls, one source method, shared dig handle and exact material to inspect. Use fresh context when available. Keep your preferred answer out of discovery briefs. When testing a named hypothesis, label it as a candidate and ask for the strongest conflicting evidence. A supplied lead does not count as independent discovery.

Keep one owner for each retrieval. Divide by the evidence needed, avoid duplicate paid searches and pass saved originals to the next researcher. If the same source serves several questions, share the work. Sequence paid calls when a cap requires it. Keep working on other evidence while results arrive. Propagate changes to scope and revisit any affected earlier conclusions.

## 2. Follow the leads that could change the answer

Wait for the relevant researchers. Read their full reports and decisive originals yourself. When one result supplies a lead for another check, pass the exact identifier, record and remaining question to the appropriate researcher. Use the same handle and limits. For a supplied packet, follow the references within that packet.

Find the least answered important question. Ask what record, behavior or physical detail ought to exist if the leading explanation is true. Where would the strongest alternative look different? Seek that evidence now, even if no result links to it.

| If you have | Try a different kind of evidence |
|---|---|
| A brand story or copied picture | A parts diagram, export catalog, issuer's listing, older page or independent owner photo |
| A widely repeated claim | The first attributable statement, a low-engagement correction, the cited experiment, or the affected operator's response |
| An announcement or demo | The actual release, supported version, runnable implementation and a failure outside demo conditions |
| A list of familiar tools | The missing capability, local terminology, alternative mechanism or package a practitioner could install instead |

For software, benchmarks, comparisons or build-versus-reuse decisions, read [testing the alternatives](references/software.md). Follow concrete leads across sources under the same handle. Read the source method before using it. Check unfamiliar capabilities in the tool's actions and documentation. A source's usual category can hide the route you need.

Stop a branch when the question is settled, the remaining checks cannot change the decision, or a real limit blocks them. Explain consequential gaps and what would settle them. More results from one underlying feed add no independent support.

## 3. State the proposed conclusions

After the follow-ups, write down the exact claims, recommendation and decisive calculations you expect to give the user. Identify what connects each original to the conclusion and what remains inferred. Include late discoveries, corrections and conflicting records. Keep this in the conversation. A list of research topics gives the verifier no conclusion to test.

## 4. Verify those claims independently

Now start a fresh, read-only verifier with [the verification brief](references/verifier.md) via `method({name:"deep-research",file:"references/verifier.md"})`. Pass the original question and corrections, date, scope, constraints, proposed claims and competing explanations. For Dig evidence include the handle, exact report paths, decisive receipt IDs and original files. For supplied material give exact references. An earlier check of initial evidence cannot cover a later discovery.

For a disputed conclusion prefer another authorized model when available. Respect the user's model choice and privacy limits. A fresh same-model verifier works too. If a verifier lacks Dig, supply the brief and permitted originals directly. Share decisive images as images or accessible files and check that the verifier could see them. A URL, receipt, transcript or another worker's description cannot establish visual inspection.

## 5. Resolve objections before answering

Wait for the verifier. Check objections against originals. Assign any necessary new retrieval to a researcher within the original scope. Send materially changed claims and their new evidence back for verification, including any dependent ranking or recommendation. Narrow or withdraw unsupported claims and identify anything that could not be independently checked. The initiating conversation owns the answer and saves it with `dig_finish` when required. No verifier report or extra dig.

Lead with what the user can rely on and the reason it matters. Identify the strongest competing explanation, meaningful trade-offs and any uncertainty that changes the decision. Link the decisive originals. Keep the answer as short as the task allows, even when the search was extensive.
