---
name: x-deep-dive
description: Investigate a claim or changing conversation on X in depth. Use for comprehensive X or Twitter research, disputed claims, emerging work, replication, or a deeper search after a weak first pass. For a single post, quick lookup or counts alone, use the appropriate X source method.
---

# X deep dive

Use this in the initiating conversation. Follow `method({name:"deep-research"})` once. **Use parallel research subagents, then a fresh verifier subagent after tracing the claim and its corrections.** Keep the original question, evidence dates, source limits and read budget. Do not repeat the same search across agents.

## Choose the smallest investigation that answers the question

- For a supplied link, use `x-post` first. Read the exact post, longer text or Article, parent, quoted posts, corrections and decisive media. For a reference to someone's position, distinguish their own words from the text they quoted. A repost alone does not establish endorsement.
- For a changing conversation, use `x-breadth` to discover distinct voices, early reports and practitioner vocabulary. Use a dated window and search by recency without a minimum-like threshold. Include low-engagement and dissenting accounts. If the user asks about a trend, use comparable complete windows with `x_count_posts` and report gaps.
- Use `x-trace` to follow people and references to firsthand evidence. Use `x-judge` when an assessment of the wider dispute matters. Give the judge saved post IDs, the remaining question and a budget for gaps. Do not buy a second broad search by default. The independent verifier checks the decisive inference even when a judge weighed the discourse.

Each X worker uses one source method, reads its instructions and stays on X. The initiating conversation follows outside evidence with other source methods when permitted. Keep X-only requests on X and say what cannot be independently tested there.

## Recover the replies that keyword searches miss

Check `library_x_posts` before another paid read. A maintainer might answer “next week” without naming the feature. Search for the feature in questions **to** the maintainer. Follow the actual reply IDs and look for the maintainer's reply without a topic or popularity filter. If that fails, reverse direction. Inspect their outgoing replies and recover the referenced parent to see which question they answered. A shared conversation ID alone is insufficient.

Lead with the X API. Use `x_post` for missing, disputed or incomplete originals and `x_images` for relevant photos. Reserve Grok `xsearch` for semantic discovery or specific video evidence within scope. A transcript establishes words, while a visible demonstration requires inspection of the media. Do not collect bulk media by default.

When a screenshot is decisive, have the parent call `x_images` on the exact public media link from the researcher, or share the worker's returned image directly. Inspect each image block and preserve its position among successfully returned pictures. The receipt contains a URL and retrieval metadata only. Share the image with the verifier through an authorized attachment or accessible local file. Say who saw it and which conclusions rely only on a worker's observation or a model's description of a video.

## Follow the claim beyond the post

Ask what would have to be observable for the claim to be true. Use a concrete handoff. For example, take the repository and release tag from a reply into the GitHub method. Check the tagged implementation and installation route with `github_read`. If it only exists on the development branch, report it as such. A promised date, merged change, published release and working installation are different findings.

For a demo citing research, follow the video ID to the relevant timestamp, the cited paper ID to its experimental conditions and the named implementation to evidence that someone else reproduced the result. A local-language community can reveal failures or a newer version. Follow only the links or missing records that matter. For a technical comparison, read `method({name:"deep-research",file:"references/software.md"})`.

## Check what changed

Build a dated sequence of statements, artifacts, independent observations and corrections. Look for what changed in the underlying evidence when someone's view changed. Check the effects on the actual people, services or products in the user's question. For performance claims, give the baseline and conditions. For prevalence, name the sample and separate independent accounts from retellings, sponsored posts and automated copies.

Give the verifier the precise headline you intend to use and its scope. Ask them to test it against original posts in context, decisive media, linked artifacts, later corrections and competing explanations. A release thread can make an implementation discoverable. It cannot by itself prove that the implementation works. Report what is supported, what remains open and which evidence could change the answer.
