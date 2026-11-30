# Development plan (fork)

This plan tracks the work on this fork after the reliability fixes in
[theloniuser/indesign-uxp-server#9](https://github.com/theloniuser/indesign-uxp-server/pull/9)
and [#10](https://github.com/theloniuser/indesign-uxp-server/pull/10).
It is based on a review of the code and on real use of the tools on long, styled
documents, where many operations were only possible through `execute_indesign_code`.

Status legend: `[ ]` to do, `[~]` in progress, `[x]` done.

## Workflow

- **One point at a time.** Each point is one or more commits, pushed to the fork as soon
  as it is done.
- **One branch and one upstream PR per block** (`feat/block-a-…`, `feat/block-b-…`, …).
  A block branch starts from `upstream/main` with the upstream PR branches it builds on
  merged in (currently #9 and #10). The PR description lists those dependencies; once
  upstream merges them, the PR diff shrinks to the block's own commits.
- **This file lives only on the fork's `main`.** It is not part of the upstream PRs.
- **One release per block.** After the PR is opened, the block branch is merged into
  the fork's `main`, the packages are rebuilt with `npm run build:packages`, and a
  `fork-vX.Y.Z` release is published with the `.ccx` and `.mcpb` attached. The `.mcpb`
  version goes up with every release. The plugin version (`.ccx`) goes up only when
  `plugin/` changes.
- **Checks before every commit:** `npm run test:static`, plus a manual run of the
  changed tools on a disposable test document in InDesign. Tests never run on real work.

## Block A: existing tools that stop at page 1 or ignore their parameters

Released: [`fork-v2.1.0`](https://github.com/giorgiodeleo/indesign-uxp-server/releases/tag/fork-v2.1.0) · Branch: `feat/block-a-tool-fixes` · Upstream PR: [#11](https://github.com/theloniuser/indesign-uxp-server/pull/11)

| # | Status | Problem (verified in the code) | Change |
|---|---|---|---|
| A1 | [x] | `edit_text_frame`, `populate_table`, `apply_paragraph_style`, `apply_character_style`, `apply_color`, `apply_object_style` and `get_image_info` only look at `doc.pages.item(0)`, so they cannot reach items after page 1. | Add `pageIndex` (default 0, so existing calls keep working) and an optional `itemId`. The item ID is stable; the position in a page's item list changes as soon as items move. **Done** (b96e28e): shared helper `src/utils/targetUtils.js`; also fixed `populate_table`, which never wrote a cell (`cells.item(row, col)` does not exist in UXP). |
| A2 | [x] | Styles are looked up with `paragraphStyles.itemByName()` / `characterStyles.itemByName()` / `objectStyles.itemByName()`, which do not find styles inside style groups. Most production templates keep their styles in groups. | One shared lookup over `allParagraphStyles` / `allCharacterStyles` / `allObjectStyles`. Accept a plain name or a `Group/Style` path; report an error when a plain name matches styles in more than one group. Used by the apply tools and by `create_text_frame`. **Done** (f60e0c7): shared lookup `src/utils/styleUtils.js`, also used by `place_image`; the style lists now include grouped styles with their paths. |
| A3 | [x] | Some parameters are declared in the schemas but never read: `place_image` (`linkImage`, `scale`, `fitMode`), `set_document_grid_settings`, and the master-spread tools (`pageColor`, `textColor`, `strokeWidth`, `cornerRadius`, `layerName`). Each one needs checking. | Implement each parameter or remove it from the schema. Extend `test:static` so that it reports schema properties that the handler never reads. **Done** (800f2ce): `test:static` now fails on parameters declared but not read, and read but not declared. It found that `set_document_grid_settings`/`get_document_grid_settings` used non-existent properties (the setter changed nothing and reported success) and that `create_master_guides` spliced the colour into the script as code; both fixed. |
| A4 | [x] | Issue #6: new items inherit the default black stroke; `strokeWeight` rejects unit strings such as `"0.5pt"`; setting a stroke weight on a frame with stroke `[None]` makes a stroke appear. | Create items with no stroke unless a stroke colour is given. Accept numbers and unit strings for weights. Only set the weight when a stroke colour is set. **Done** (428111a): shared helpers in `src/utils/strokeUtils.js`, used by every tool that creates an item and by `set_page_item_properties`. On InDesign 2027 the DOM already accepts unit strings for weights; the schemas now do too. |
| A5 | [x] | Issue #5 lists four UXP incompatibilities. The current code appears to fix all four (`.item()` access, string save path, document-level image export, `pageRange` set before every PDF export). This has not yet been checked in InDesign. | Check each one on InDesign 2026/2027 and report the result on the issue. Issue #8 (`export_images`) is covered by #9. **Done** (813b89f): checked on InDesign 2027. Still broken and fixed: `get_page_content_summary` without `pageIndex`, `save_document` without a path after a first save, `export_pdf` page ranges with sections (now page positions). Also found and fixed: `export_pdf` failed on every non-English InDesign, because preset names are localized. Result posted on #5. |
| A6 | [x] | `apply_paragraph_style` styles only the first paragraph of the frame. | Add a paragraph range (`startParagraph`/`endParagraph`, or all). Keep the first-paragraph default only if changing it would break existing clients. **Done** (d268e6a): all paragraphs by default, with a range. It also cleared local formatting (italic/bold words); `applyParagraphStyle` now keeps it unless `clearOverrides` is true. |
| A7 | [x] | The page-item tools (`get_page_item_info`, `move_page_item`, `resize_page_item`, `set_page_item_properties`, `duplicate_page_item`, `delete_page_item`, `select_page_item`) address items by their index in `page.allPageItems`, which changes as soon as items are added or moved. | Accept `itemId` as well, with the helper from A1. **Done** (d3e1930): also aligned units, which were inconsistent (`move`/`duplicate` in document units, `resize` in points); all three now take mm. |
| A8 | [x] | Found in B4: with the default spread ruler origin, x/y given with `pageIndex` are measured from the spread, so on the right-hand page of a facing spread `create_rectangle`, `create_text_frame`, `place_image`, `create_table` and the other creation tools put the item on the left page. Reported bounds are spread coordinates too. | Measure x/y from the target page in every creation tool (as `update_toc` does), report bounds relative to the item's page, and test on right-hand pages. **Done** (4494179, on the block B branch): also `masterPageIndex` for master tools; `place_file_on_page` never worked (wrong argument order) and `place_xml_on_page` could not find nested elements: both fixed. |

## Block B: missing tools that are needed most often

Released: [`fork-v2.2.0`](https://github.com/giorgiodeleo/indesign-uxp-server/releases/tag/fork-v2.2.0) · Branch: `feat/block-b-tools` (built on block C1/C2, so every new tool gets MCP tests; also carries A8) · Upstream PR: [#12](https://github.com/theloniuser/indesign-uxp-server/pull/12), which includes C1/C2

| # | Status | Tool | Why |
|---|---|---|---|
| B1 | [x] | `list_layers`, `create_layer`, `set_layer_properties` (visible, printable, locked, name, order) | Layers are part of every real template, and printability is often set per layer. **Done** (5140730): `create_layer`, `set_layer_properties`, `layerName` in `set_page_item_properties`; `get_document_layers` reports more. `organize_document_layers` could delete a layer used only by master items, with them: fixed, plus `dryRun`. |
| B2 | [x] | `list_spreads`, `get_spread_info`, `duplicate_spread` | In documents where `allowPageShuffle` is off, duplicating a spread is the only safe way to insert pages while keeping the layout. **Done** (56ec976): threaded frames stay threaded in the copy, with their own story. |
| B3 | [x] | `find_text_in_document` returns the page and frame of every match. Add a GREP find/change that can be limited to one paragraph or character style. | The tool now returns only a count. GREP is needed for typographic clean-up, such as straight quotes in code samples. **Done** (c01a932): shared search for both tools, with locations, GREP, style/page/story filters and style application. `caseSensitive`/`wholeWord` never worked (wrong object) and the tools overwrote the user's Find/Change options: both fixed. |
| B4 | [x] | `update_toc`: regenerate a table of contents from a TOC style. | This is a frequent final step on documents with chapters. **Done** (a5fa784): plus `list_toc_styles`. |
| B5 | [x] | `detach_master_items`, `remove_master_override`, then `export_epub` | These were removed because they were unimplemented. They are useful, but less often. **Masters done** (d0b9a95): `get_page_master_items`, `override_master_items` (with `detach`), `remove_master_overrides`. **EPUB done** (b256924): `export_epub`, reflowable or fixed layout. InDesign 2027 cannot export EPUB in the background; the synchronous export was tested on 22.0 without the crash seen with PDF. |
| B6 | [x] | Parameters declared but unused in 9 tools, found by the stricter `test:static` (86b5ebb) and listed in `KNOWN_IGNORED`: `get_document_stories`, `create_document_hyperlink`, `create_document_section`, `export_document_xml`, `save_document_to_cloud`, `validate_document`, `cleanup_document`, `create_color_swatch`. | Implement or remove each one, and take it off the list. **Done** (a5b770c): `KNOWN_IGNORED` is empty. `cleanup_document` removed nothing and `validate_document` never found anything; `create_document_hyperlink` had no source and `export_document_xml` never worked: all fixed. |

## Block C: reliability and maintenance

Target release: `fork-v2.3.0` · Branch: `feat/block-c-tests` (built on block A)

| # | Status | Change | Why |
|---|---|---|---|
| C1 | [x] | Tests that call the tools through the MCP server on a test document | The current suite runs UXP snippets directly, not the handlers' code, so it did not catch the handler bugs fixed in #9. **Done** (ddc2a0d): `npm run test:mcp`, 111 checks in `tests/mcp` covering block A; about 35 s. |
| C2 | [x] | GitHub Actions on push and PR: syntax check of every file and `npm run test:static` | The repository has no CI. **Done** (14b62aa): `.github/workflows/ci.yml` on Linux (Node 18/20/22) and Windows (Node 22) runs `check:syntax` (new), `test:static` and `test:mcp` (server start-up only without InDesign); about 30–50 s per job. |
| C3 | [ ] | The server checks the version of the bridge it connects to, and replaces an older one | A bridge started by an older server keeps running after an update and serves old code. |
| C4 | [ ] | Security for non-technical users: generate the bridge token automatically, try to limit the plugin's network permission to `127.0.0.1`, and add a setting in the extension to turn off `execute_indesign_code` | Some users only need the typed tools. The network limit must be tested first: if UXP rejects it, the plugin stops connecting. |
| C5 | [ ] | Make the Stop hook in `.claude/hooks/check-tests.sh` run on Windows | It needs `bash`, `jq`, `curl` and `timeout`/`mktemp` with GNU/BSD options. These are not all available on a plain Windows install. |

## Order

A → C1/C2 → B → rest of C.

Block A makes the tools that clients already use reliable. C1 and C2 come next, so that
later blocks cannot bring back the errors fixed in A.

## Out of scope for now

- Rewriting the server structure (handlers, tool definitions).
- New features unrelated to layout work (cloud documents, books), beyond keeping them
  working.
