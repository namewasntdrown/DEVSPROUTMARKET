# Telegram TGS Generation Architecture

## Goal

Build a server-side pipeline that lets a user type a sticker-pack idea, generates high-quality vector art, adds clean reusable animation, and exports Telegram-valid `.tgs` stickers.

The target is not "AI video converted to TGS". The target is editable vector animation that stays inside Telegram's strict Lottie subset.

## Telegram Constraints

- Canvas: `512x512`.
- Duration: up to `3s`.
- Frame rate: `60 FPS` for animated stickers.
- Loop required.
- Final `.tgs` size: `<= 64 KB`.
- TGS is gzipped Bodymovin/Lottie JSON with `tgs: 1`.
- Avoid unsupported features: raster images, text layers, 3D layers, expressions, effects, masks, merge paths, repeaters, time remapping/stretching, and similar AE-only features.

These constraints mean that raster/video motion transfer tools cannot be the production path for TGS. They can produce a preview or motion reference, but not a small valid vector sticker.

## Decision

Use a hybrid pipeline:

1. Recraft V4 Pro Vector creates the beautiful source SVG art.
2. OnMint normalizes the SVG and converts it to static Lottie.
3. OnMint applies safe whole-art motion plus reusable decorative vector effects.
4. OnMint recovers semantic structure from the SVG when stronger character motion is needed.
5. OnMint builds a small rig graph with pivots and role labels.
6. OnMint applies curated motion templates from our sticker-motion library.
7. OnMint validates, renders QA previews, compresses, and exports `.tgs`.

OpenAI/LLM is used for planning, semantic labeling, and motion choice. It should not be trusted to hand-draw final production artwork or raw Lottie paths.

## Why Not Adobe After Effects / Bodymovin-TG

Bodymovin-TG is the official artist export route and remains the compatibility reference, but it is not the product backend:

- It requires Adobe After Effects and GUI/plugin workflow.
- It is hard to run reliably on Ubuntu server infrastructure.
- It assumes a human has already prepared clean shape layers.
- It does not solve automatic rigging from arbitrary AI-generated SVGs.

Use it as a gold-standard validator/reference, not as the scalable generation engine.

## Why Not LivePortrait / AI Video

LivePortrait-style motion transfer is useful for video previews, not TGS:

- Output is raster/video, while TGS must be vector Lottie.
- Video-to-vector animation explodes file size and usually misses the 64 KB limit.
- Frame-by-frame vector tracing creates flicker and ugly geometry.
- Telegram video stickers are WEBM, not TGS, and have different cost/quality constraints.

If we later support WEBM stickers, this can be a separate product mode. It should not drive the TGS pipeline.

## Best Production Pipeline

### 1. Art Generation

Generate at least one final SVG per sticker pose using Recraft V4 Pro Vector.

For character packs, also generate a rig source:

- `final_pose.svg`: best-looking final sticker art.
- `parts_sheet.svg`: isolated parts for rigging.

The parts sheet should be generated in a fixed layout, not by asking Recraft to name layers. Recraft layer/group names are not reliable.

Recommended parts:

- head shell
- eyes
- mouth
- body
- left arm
- right arm
- left leg
- right leg
- tail or prop

### 2. SVG Normalization

Normalize SVG before animation:

- remove backgrounds
- reject raster `<image>` elements
- convert text to paths or reject
- simplify gradients where needed
- fix evenodd/nonzero path direction when possible
- keep shape count under a target budget
- convert into static Lottie with a converter that preserves visual parity

The current custom parser is useful for simple shapes, but the better route for Recraft art is `python-lottie`/LottieFiles-style SVG import plus a pruning step. It preserved the Recraft art much better in our tests.

### 3. Semantic Recovery

The hard problem is not keyframes. The hard problem is knowing what should move together.

We should implement a Vector-Prism-style semantic recovery layer:

- render the SVG to a preview PNG
- collect each SVG/Lottie group bbox, color, path count, visual position
- ask a VLM/LLM to label groups as `head`, `body`, `left_arm`, `right_arm`, `eyes`, `mouth`, `tail`, `prop`, `effect`, `confetti`, etc.
- run several weak predictions and aggregate labels
- fallback to spatial rules when confidence is low
- expose a small user correction UI for pivots and part labels

This is the layer that makes arbitrary SVG animation coherent.

### 4. Rig Graph

Compile semantic groups into a small rig:

```json
{
  "parts": {
    "body": { "pivot": [256, 330], "parent": null },
    "head": { "pivot": [256, 210], "parent": "body" },
    "right_arm": { "pivot": [315, 270], "parent": "body" },
    "left_arm": { "pivot": [197, 270], "parent": "body" },
    "eyes": { "pivot": [256, 195], "parent": "head" },
    "mouth": { "pivot": [256, 230], "parent": "head" }
  }
}
```

Only animate groups and transforms first. Use path morphing only for special cases like tickets, slime, portals, cloth, smoke, or liquid.

### 5. Motion Template Library

Build a curated motion library from ideal stickers:

- parse example `.tgs` files into Lottie JSON
- ignore artwork shapes
- extract transform curves, timings, easing, amplitudes, loop structure
- label them by action: `wave`, `jump`, `hug`, `laugh`, `angry`, `open_chest`, `coin_spin`, `portal`, `ticket_flip`
- map each template to required rig roles

Do not copy sticker art. Reuse motion grammar: timing, pivots, overshoot, squash/stretch, secondary motion, and effects.

### 6. Effects Library

Small decorative animation can be fully reusable:

- hearts
- sparkles
- steam
- tears
- motion lines
- confetti
- zzz
- glow rings
- dust puffs

These should be independent TGS-safe shape groups that can be layered around any character without touching the rig.

This is implemented as the first production-safe motion layer. The current visual compiler can add:

- `sparkles`
- `hearts`
- `steam`
- `tears`
- `motion_lines`
- `zzz` sleep bubbles
- `magic` sparkles

These are real Lottie vector shape layers, not metadata. They are added after SVG import and the converter retries with lower static SVG budgets if the final `.tgs` grows too close to Telegram's 64 KB limit.

### 7. Export And QA

Before returning a ZIP:

- validate Lottie object constraints
- gzip and check `< 64 KB`
- render 8-12 contact-sheet frames
- compare static frame against source SVG preview for visual parity
- check canvas bounds
- check nonblank frames
- check loop closure: frame 0 and final frame visually close
- reject or retry if quality score is low

For production, add `rlottie` rendering in CI/server QA because Telegram clients use the rlottie family to play TGS.

## Product UX

Keep the user flow simple:

1. User writes pack idea.
2. App shows a story/action set: hello, love, angry, win, sleep, custom.
3. App generates art cards.
4. App shows "Rig check" only if confidence is low.
5. App exports Telegram-ready ZIP.

The user should never choose a model. Internally use Recraft V4 Pro Vector.

## Cost Model

With Recraft V4 Pro Vector at `$0.30/image`:

- Cheap MVP pack: 6 final SVGs = `$1.80`.
- Better character pack: 6 final SVGs + 1 parts sheet = `$2.10`.
- Higher reliability: 6 final SVGs + 1 parts sheet + 1 style/repair retry = `$2.40`.

The backend animation cost is CPU time only.

## Implementation Roadmap

### Phase 1: Visual-Parity Export

- Use `python-lottie` SVG import for Recraft SVGs.
- Add pruning/shape-budgeting to keep TGS under 64 KB.
- Add reusable TGS-safe effect layers around any imported SVG.
- Keep our current custom compiler for simple manual/vector templates.
- Render contact sheets automatically for QA.

### Phase 2: Semantic Rig

- Build group analyzer from static Lottie/SVG.
- Add VLM/LLM group labeling.
- Store `rig.json`.
- Apply templates to roles instead of whole artwork.

### Phase 3: Motion Library From Examples

- Import the user's ideal TGS collection.
- Parse transforms/easing.
- Cluster repeated motion motifs.
- Add templates with required roles and tunable intensity.

### Phase 4: Mini Rig Editor

- Let the user fix labels and pivots only when confidence is low.
- Store corrections as reusable prompt/style memory.

### Phase 5: Candidate Scoring

- Generate multiple export candidates.
- Score by source parity, file size, canvas safety, loop smoothness, and visible motion.
- Return the best candidate automatically.

## Immediate Next Engineering Step

Replace the production Recraft SVG export path with:

```text
Recraft SVG
→ SVG normalize
→ python-lottie static import
→ shape pruning by visual importance
→ role grouping / motion template
→ TGS validation
→ rendered contact sheet QA
→ ZIP export
```

This is the best path from today's state to consistently good TGS output.
