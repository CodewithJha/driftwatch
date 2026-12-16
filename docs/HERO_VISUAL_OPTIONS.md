# Hero visual options and chosen direction

Status: research, 2026-12-16. Companion to [UI.md](./UI.md) section 2.6 and [UI_RESEARCH.md](./UI_RESEARCH.md). No code changed by this document.

## 1. Problem

The hero centerpiece (`ConstellationHero.tsx` and `Constellation3D.tsx`, caption "DRAG A NODE. CLICK ANYWHERE.") is a 3D constellation of cream square boxes joined by thin lines. In the 1440 px hero screenshot it reads as a generic network graph: the boxes are flat and look like placeholders, the lines carry no meaning, and nothing in it says "documentation" or "breaking change". It also costs the most of any chunk: `Constellation3D` is about 932 KB raw and **244 KB gzip** (measured on the current `dist/`), against 166 KB gzip for the whole main bundle.

Requirements taken from UI.md 2.1 and 2.6: Fault tape palette (ink `#0B0B0A`, bone `#ECE7D6`, signal `#FF5B1F`, acid `#C6FF3D`, tape `#FFD23F`), self-hosted only (SECURITY 9: no third-party embeds), lazy loaded, DPR capped, pauses offscreen and when the tab is hidden, static frame for reduced motion, Save-Data and no WebGL, usable from 390 to 1440 px. The sample drifts (payments-api, cloud-cli, sms-gateway) must stay reachable as the existing legend chips.

## 2. What was searched

| Source | Finding | License | Verdict |
|---|---|---|---|
| Aceternity UI (https://ui.aceternity.com) | Mostly 2D motion components (spotlight, beams, wavy backgrounds). Nothing 3D that fits. Tailwind based. | MIT for free components | Pattern source only |
| Magic UI (https://magicui.design) | Hyper Text (letter scramble), Particles, Sparkles Text, Animated Beam. Particles are a generic 2D dot field. | MIT | Hyper Text idea reusable for a caption |
| Cult UI, Spell UI, Smooth UI, 8bitcn | UI chrome and micro-interactions, no hero-scale visual. | MIT | Not relevant to the hero visual |
| Paper shaders (https://github.com/paper-design/shaders) | Zero-dependency canvas shaders. `ShaderMount` accepts a custom fragment shader and uniforms. Already installed (0.0.84) and used for the backdrop. | Apache-2.0 | Option A and B base |
| react-three-fiber, drei, three | Already installed. Glitch and distortion tutorials exist (for example the R3F glitch hover write-up on Medium and the Olivier Larose 3D wave tutorial) but those are articles with their own code terms, so only the technique is reused. | MIT | Option C base |
| @react-three/postprocessing `Glitch` (https://docs.pmnd.rs/react-postprocessing/effects/glitch) | Ready glitch pass. Adds the `postprocessing` package. | MIT (wrapper), Zlib (`postprocessing`) | Rejected: extra dependency, full-screen pass, weaker look than a custom shader |
| OGL (https://github.com/oframe/ogl) | Minimal WebGL library, no dependencies. Core is small (the project quotes 8 KB gzip for the math part, about 29 KB for core plus extras before tree shaking). | Unlicense (verified on the npm registry) | Option C alternative |
| Codrops demos and tutorials (https://tympanus.net/codrops/licensing/) | Demo downloads are MIT unless a demo says otherwise. The 2026 WebGPU "Gommage" text-to-dust demo and the "SEO-friendly WebGL text" article show the DOM-text-to-texture approach. | MIT (downloads) | Technique reference, code not copied |
| Free Spline scenes (https://spline.design) | Scenes are served from Spline's CDN and need their runtime. | Per-scene terms | Rejected: third-party origin breaks SECURITY 9, large runtime, no palette control |
| `@react-three/postprocessing`, Spline, ReactBits | See above and UI_RESEARCH.md | n/a | Not used |

Attribution: MIT, Apache-2.0, Zlib and Unlicense all allow use. MIT and Apache-2.0 require the notice to ship with copied code (npm packages already carry it). Apache-2.0 also asks that changes to copied files be noted. No attribution is needed for ideas or techniques, but a source line in the file header is kept as in UI_RESEARCH.md.

## 3. The three options

### Option A: "Torn page" (distorted docs page that tears where a breaking change hits)

- **Description.** A tall panel shows a rendered page of documentation: heading, mono lines, a parameter table. It is drawn once to a 2D canvas at runtime from the same sample data as the legend (no image asset). A fragment shader warps it like a sheet of paper in light wind. One line (`timeout default 30s to 10s`) is the "drift": near it the shader slices the page into horizontal bands, shifts them sideways, splits the colour channels and opens an orange fault crack with a tape-yellow edge. Under the crack the old value (bone, struck through, `--del-fg`) and the new value (acid) show through. The cursor moves a local tear: the further the pointer drags the page, the wider the crack.
- **Source.** Custom fragment shader on Paper's `ShaderMount` (Apache-2.0, https://github.com/paper-design/shaders). Technique references: Codrops text-to-texture and R3F glitch-hover write-ups (ideas only).
- **License.** Apache-2.0 for the mount; the shader is original code in this repo.
- **Cost.** About 0 KB new dependency. The backdrop chunk that already contains `ShaderMount` is 9.4 KB gzip. Expected new code: 3 to 4 KB gzip (shader string, canvas drawing, hook). Removing the old chunk saves about 244 KB gzip.
- **Performance risk.** Low. One full-quad fragment shader, no geometry, no post pass. Cost scales with pixels, so cap DPR at 1.5 and the canvas at about 640 by 720 CSS px. Texture is uploaded once, and again only on resize.
- **Interaction.** Hover or touch-drag moves the tear and the sway. Click or tap fires a "hit": the crack snaps open, the bands jolt, then it settles over 700 ms (`--dur-story`). Hovering the drifting line shows the same label chip the legend uses. Keyboard: the legend chips remain the focusable route into the sites.
- **Reduced motion.** Static frame: the same page texture with the crack frozen open at a fixed offset, rendered as an inline SVG (exact copy of the shader's rest pose, no loops, no pointer response).
- **Fit.** 5 of 5. It shows the product claim directly: a real doc line changes and the page breaks there. Palette matches, and hazard orange is used only on the crack, which is the "orange means drift" rule from UI.md 2.0.

### Option B: "Fault terrain" (shader surface that ripples into red fault lines)

- **Description.** A dark topographic surface drawn as bone contour lines from layered noise, slowly flowing. The pointer is a source of ripples: where wave height crosses a threshold the contour lines break and flip to signal orange "fault lines" that crackle along ridges and then cool back to bone. A small number of fixed markers (the three drifting sites) sit on the surface and pulse. No 3D geometry is needed: contours come from the height function in the fragment shader.
- **Source.** Custom fragment shader on Paper's `ShaderMount` (Apache-2.0). Related prior art: Paper's own `warp`, `waves` and `dot-grid` shaders (https://shaders.paper.design), and the Olivier Larose wave tutorial for the cursor-ripple idea.
- **License.** Apache-2.0 for the mount; original shader.
- **Cost.** 3 to 4 KB gzip new code, no new dependency. Same savings as A.
- **Performance risk.** Low to medium. Two or three noise octaves plus a ripple loop (keep to 4 live ripples) per pixel. Cap DPR at 1.25 on mobile.
- **Interaction.** Hover spawns trailing ripples, click drops a large ring that turns orange as it travels, markers open the site on click.
- **Reduced motion.** Static SVG of contour lines with three orange fault lines and the markers.
- **Fit.** 3 of 5. Very good looking and on palette, but abstract: it does not say "docs". It also sits next to the dithered warp backdrop, which already uses a flowing shader, so the hero would look like more of the same texture.

### Option C: "Shatter and re-form" (particle field of doc text that becomes the diff)

- **Description.** About 8,000 to 12,000 points are sampled from a canvas rendering of doc text and arranged as a block of readable lines. At rest the points shimmer. The cursor scatters points nearby like iron filings. On a click, or on a timer when the hero scrolls into view, the block shatters in a shockwave and re-forms as a two-line diff: removed line in `--del-fg` red-orange, added line in acid, with a signal-orange `@@` hunk marker. It then loops slowly.
- **Source.** `three` Points through the already-installed `@react-three/fiber` (MIT), or OGL (Unlicense, https://github.com/oframe/ogl) for a lighter build. Technique reference: Codrops text-to-particles tutorials (MIT downloads, code not copied).
- **License.** MIT (three, R3F) or Unlicense (OGL).
- **Cost.** With R3F and three the current 244 KB gzip chunk stays (no saving). With OGL: about 15 to 25 KB gzip after tree shaking (estimate, not measured), plus a new dependency.
- **Performance risk.** Medium. Points are cheap on the GPU, but positions for two or three target layouts are computed on the CPU at start, and a GPGPU-free vertex-shader morph is needed to keep 60 fps on phones. Point count must drop to about 3,000 on mobile.
- **Interaction.** Hover repels, click shatters and re-forms, hovering the diff line shows the label.
- **Reduced motion.** Static SVG or canvas of the final diff as plain text lines.
- **Fit.** 4 of 5. Strong story and on palette, but text made of dots is hard to read at hero size, and the loop is long, so a first-time visitor may see only a cloud of dots. Higher engineering cost than A.

## 4. Comparison

| | A: Torn page | B: Fault terrain | C: Shatter and re-form |
|---|---|---|---|
| New dependency | none | none | none (R3F) or OGL |
| New code, gzip (est.) | 3 to 4 KB | 3 to 4 KB | 0 (R3F, keeps 244 KB chunk) or 15 to 25 KB (OGL) |
| Net change vs today | about -240 KB | about -240 KB | 0 or about -220 KB |
| Performance risk | low | low to medium | medium |
| Reads as "docs breaking" | yes, immediately | no, abstract | yes, after the shatter |
| Cursor and click | tear follows pointer, click jolts | ripples, rings | repel, shatter |
| Reduced motion | static SVG frame | static SVG frame | static diff text |
| Fit score | 5 / 5 | 3 / 5 | 4 / 5 |

Bundle numbers for today's build were measured from `dist/assets` with `gzip -9`. Numbers for new code are estimates and must be re-measured when built.

## 5. Pick: Option A, "Torn page"

Reasons:

1. It is the only option that shows the product in one glance: a page of docs, one line changes, the page breaks there.
2. It removes the heaviest chunk instead of keeping it. `three`, R3F and drei stay installed only if another feature needs them; otherwise they can be dropped in a later cleanup.
3. It reuses a technology already in the app (`ShaderMount`, the same lazy pattern and still-mode hook as `ShaderBackdrop`), so the failure modes are known.
4. The static frame is a faithful copy of the live rest pose, so reduced-motion users still see the idea.
5. Orange appears only on the crack, in keeping with UI.md 2.0.

Risk to check first: a `ShaderMount` custom shader needs a pointer uniform and a texture uniform. A first spike should confirm that `uniforms` accepts an `HTMLImageElement` or canvas texture and can be updated each frame without remounting. If not, mount a small raw WebGL quad (about 60 lines, no library).

## 6. Implementation plan

### Files

| Action | File | Notes |
|---|---|---|
| Add | `src/components/landing/TornPage.tsx` | Lazy default export. Owns the canvas, the pointer state, the animation loop, the resize observer. |
| Add | `src/components/landing/tornPage.glsl.ts` | Fragment shader string. Uniforms: `u_page` (texture), `u_pointer` (vec2), `u_hit` (float, 0 to 1 decaying), `u_time`, `u_crackY` (vec2 band for the drift line), `u_res`. |
| Add | `src/components/landing/drawDocPage.ts` | Draws the page to a 2D canvas: heading, mono rows, table, the changed line with old and new value. Fonts: Commit Mono and Silkscreen, awaited with `document.fonts.ready`. Text comes from `constellationData.ts` so labels stay in one place. |
| Add | `src/components/landing/StaticTornPage.tsx` | Inline SVG rest pose. First paint, loading state and fallback. |
| Replace | `src/components/landing/ConstellationHero.tsx` | Becomes `HeroVisual.tsx` (rename). Keeps the legend chips, the `useOnScreen` observer and `useStillMode`; swaps the lazy import. Caption changes to "Move over the page. Click to break it." |
| Remove | `Constellation3D.tsx`, `StaticConstellation.tsx` | After the new visual lands. Keep `constellationData.ts` for the chips. |
| Update | `docs/UI.md` 2.6 and 2.8, `docs/UI_RESEARCH.md`, the landing styles, `fx.test.tsx` | Spec follows the code. |
| Add | `src/components/landing/tornPage.test.tsx` | Still mode renders the SVG and never imports the shader chunk. Legend chips stay links. |

### Lazy loading

- `const TornPage = lazy(() => import("./TornPage"))`, same as the current pattern. The static SVG is always the first paint, so there is no layout shift and a good LCP.
- Mount the live canvas only when `!still`, the box is on screen (`IntersectionObserver`, 0 threshold) and `requestIdleCallback` has fired, so it never competes with the headline and fonts.
- The page texture is drawn after `document.fonts.ready`, so the shader never samples fallback fonts.
- Fade from SVG to canvas over `--dur-enter` once the first frame has rendered.

### Sizing and resize

- Stage keeps the existing `.sky-stage` box: fixed aspect 4:5 on desktop, up to 560 px wide. Canvas size is the box size times DPR, with DPR capped at 1.5 (1.25 on coarse pointers).
- `ResizeObserver` on the box, debounced to one animation frame. On resize: set canvas size, redraw the page texture at the new pixel size (text stays crisp), upload once.
- Pointer coordinates are normalised to the box, not the window, so scroll and layout shifts do not break the tear.

### Render loop and pausing

- Run `requestAnimationFrame` only while `visible && onScreen`. Idle (no pointer for 2 s and `u_hit` at 0): drop to 30 fps for the slow sway, which halves the cost with no visible change.
- Pause on `visibilitychange` through the existing `usePageVisible`. Handle `webglcontextlost` by switching back to the static SVG.

### Mobile

- Below 720 px the stage is full width, aspect 1:1, DPR cap 1.25.
- No hover on touch: pointer follows `touchmove` with `touch-action: pan-y` so page scrolling is never blocked; a tap triggers the hit. A gentle auto-tear (one hit every 6 s while on screen) replaces hover, and stops after 3 loops to save battery.
- Legend chips stack under the stage as today.

### Fallback static frame

- `StaticTornPage` is an inline SVG of the rest pose: page lines, the crack in signal orange, old value struck through and new value in acid, plus the same `aria-label`. It is used for reduced motion, Save-Data, no WebGL, a lost context, and while the chunk loads.
- Accessibility: the stage keeps `role="img"` with a text label; the three drifting sites remain real links in the legend, so nothing depends on the canvas.

### Acceptance checks

1. `npm run verify` passes (typecheck, lint, guards, tests, build).
2. `dist/assets` has no chunk containing `three` loaded by the landing route; hero chunk gzip is under 15 KB (measure with `gzip -9`).
3. Throwing the pointer around the panel at 1440 px holds 60 fps in the browser performance panel; on a 4x CPU throttle it stays above 30 fps.
4. With `prefers-reduced-motion: reduce`, Save-Data and with WebGL disabled the SVG frame shows and no canvas mounts.
5. Screenshots at 1440, 768 and 390 px are retaken with `npm run screenshots` and checked by eye against the palette and contrast rules in UI.md 2.2.

### Order of work

1. Spike the shader on a blank page (pointer, texture, hit) and confirm the `ShaderMount` risk above.
2. Page drawing and static SVG.
3. Hero swap, lazy loading, resize and pausing.
4. Mobile behaviour and reduced motion.
5. Remove the old files, update UI.md and tests, run `npm run verify`, retake screenshots.

If A fails the spike on look, the fallback is C with OGL, reusing `drawDocPage.ts` for point sampling.

