# Find listings from a public image

Use this route when a photo, drawing or label may appear under different names in multiple catalogs. Google search by image takes an existing public URL. A text query for images and a reverse search inside one marketplace cover different material.

## Choose the assets

Check saved results and opt-in before spending. Start with the cleanest public photo of the selected configuration. If a second view can distinguish the model, choose a dimension drawing, rear view or parts photo. A lifestyle photo may include separately sold accessories. Never send a private or signed URL, a local file, a screenshot or a converted 1688 reference. Use only the supplier's public catalog URL and avoid referral parameters. Declined requests stay declined.

## Submit once and recover the right task

1. Follow the DataForSEO source method. Use `dataforseo_docs_index` with `search_by_image` and `dataforseo_docs_read` for the [submission](https://docs.dataforseo.com/v3/serp/google/search_by_image/task_post/) and [advanced result](https://docs.dataforseo.com/v3/serp/google/search_by_image/task_get/advanced/) paths in this session. Verify the documented fields and current billing before requesting. Use the same dig handle throughout.
2. Use `dataforseo_request` to POST `serp/google/search_by_image/task_post`. Each approved asset gets a task with its public `image_url`, market and language. Keep a short neutral tag per asset when supported. Preserve each returned task ID and its source image. A batch can contain both accepted and failed tasks.
3. A Dig job ID belongs to `job`. Once the provider accepts a task, use the provider's documented GET `serp/google/search_by_image/task_get/advanced/<id>` with that task ID. An accepted or pending task is not an empty search. Check task status, work on other evidence while waiting and retrieve the existing task when ready. Never resubmit to retrieve results. Report incremental receipt costs and distinguish sandbox responses from evidence.

Only the submission is billed for this route. The GET response repeats the task cost. For example, two image tasks at $0.0012 each produce a $0.0024 submission. Retrieving both tasks still leaves the total at $0.0024. If the task is pending, check the same task ID later without resubmitting. Keep a missing submission price unknown.

## Inspect the destinations

Dig lists visual-match destinations with their original positions before the task preview, grouped by task, result and block. Missing page links leave gaps. A long URL can be abbreviated and a long index can be clipped independently of the JSON preview. Recover exact URLs from the original. Keep provenance with the URL when handing it off. The initiating conversation needs the actual catalog images to verify a visual claim.

Inspect every returned visual-match destination, including those beyond the opening cards. For each result, read the `images` blocks inside `items` and their nested `items`. The inner `url` is the destination page. The inner `image_url` is a preview. Also inspect distinct organic entries. If the tool preview is incomplete, follow the receipt's `rawFile` with `library_read` through the last page, then use `responses[].body.tasks[].result[]`. Report any coverage gap if the original is unavailable.

Retain source image, receipt, task, position within the block, domain and product ID. Group duplicate destinations before page reads while keeping links to the input images. Do not assume a fixed count or a minimum rank. An exact export listing can appear below dozens of retail lookalikes.

Return the relevant destination URLs, mismatches and unresolved questions to the initiating conversation. It can use the Exa method to read the exact offers and compare model, package, finish and parts against the buyer's constraints. The same model can be sold in multiple configurations. Neither an image match nor a search position proves a supplier relationship.
