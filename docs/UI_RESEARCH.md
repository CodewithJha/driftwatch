# UI research: sources, licenses and picks

Status: redone 2026-12-15 for the "Fault tape" redesign. Companion to [UI.md](./UI.md) section 2. The first direction ("Drum recorder", paper and seismograph) was rejected, so the earlier research table that ruled out every component library and every WebGL option is withdrawn. Licenses were checked in each package's `package.json` after install, and on the project pages.

Rule: only MIT, Apache-2.0, ISC, OFL, Unlicense or similar permissive code lands in the repo. Anything under Commons Clause (ReactBits) or a "free but not open source" license (GSAP) is not used.

## 1. Component libraries

| Library | Link | License | Picked | Where |
|---|---|---|---|---|
| **Magic UI** | https://magicui.design (`magicuidesign/magicui`) | MIT | Animated Beam, Number Ticker, Marquee, Bento Grid | `src/components/fx/AnimatedBeam.tsx`, `NumberTicker.tsx`, `Marquee.tsx`, `BentoGrid.tsx` |
| **Aceternity UI** | https://ui.aceternity.com | MIT (free components; Pro blocks are paid and not used) | Card Spotlight (cursor-following reveal), Wavy/Text-reveal patterns for step 2 | `SpotlightCard.tsx` |
| **8bitcn** | https://www.8bitcn.com (`TheOrcDev/8bitcn-ui`) | MIT | Pixel borders (stepped corners, hard offset shadow), pixel progress bar | `PixelAccent.tsx` |
| **Cult UI** | https://www.cult-ui.com | MIT | Planned for step 3: expandable card and dynamic island style status chip | not yet used |
| **Spell UI** | https://spell.sh (`xxtomm/spell-ui`) | MIT | Planned for step 3: text-scramble and reveal micro-interactions | not yet used |
| **Smooth UI** | https://smoothui.dev (`educlopez/smoothui`) | MIT | The rule that every animated component has a reduced-motion variant (applied to all primitives) | all `fx/` primitives |

How the code was adapted: these libraries ship as Tailwind and shadcn registry snippets. We do not use Tailwind, so each component was rewritten for plain CSS and `motion`, keeping the public props and the technique of the original (for example the Animated Beam measures two element refs and draws an SVG path between them), then restyled for Fault tape. No file was pasted unchanged. Each adapted file starts with a comment naming its source and license. Where a pick is marked "planned", nothing from that library is in the repo yet, and it will be added to this table when it lands.

## 2. WebGL, 3D and icons

| Package | Link | License | Use |
|---|---|---|---|
| `@paper-design/shaders-react` 0.0.84 | https://github.com/paper-design/shaders | Apache-2.0 | Dithering shader background (`ShaderBackdrop`) |
| `motion` 15 | https://motion.dev | MIT | Springs, in-view triggers, the gauge needle, tickers |
| `lucide-react` 1.92 | https://lucide.dev | ISC | Icon set (re-exported subset in `fx/icons.ts`) |

Considered and not used: **curtains.js** (MIT) and **OGL** (Unlicense), because Paper shaders and three already cover the shader and 3D needs with fewer moving parts; **ReactBits** (MIT with Commons Clause, so excluded); **GSAP** (not OSI open source); **Unicorn Studio** (proprietary third-party embed, banned by SECURITY 9).

## 3. Fonts (self-hosted through Fontsource, all OFL-1.1)

| Family | Package | Role |
|---|---|---|
| Unbounded | `@fontsource-variable/unbounded` | Display: wide, heavy, characterful, still readable in caps and mixed case |
| Instrument Sans | `@fontsource-variable/instrument-sans` | Body and UI |
| Commit Mono | `@fontsource/commit-mono` | Diffs, urls, ids |
| Silkscreen | `@fontsource/silkscreen` | Pixel accents: tags, counters |

Removed: Fraunces and Space Grotesk. Not used by design: Inter, Geist, Poppins, Roboto.

## 4. Copied and adapted code: attribution

| File | Source | License | Notes |
|---|---|---|---|
| `src/components/fx/AnimatedBeam.tsx` | Magic UI, Animated Beam | MIT | Original draws a gradient along a curved path between two refs; ours uses a travelling dash pulse on the same kind of path, plus a reduced-motion static line |
| `src/components/fx/NumberTicker.tsx` | Magic UI, Number Ticker | MIT | Count-up when in view; uses `animate` from motion and writes text through a ref |
| `src/components/fx/Marquee.tsx` | Magic UI, Marquee | MIT | Duplicated CSS track, pause on hover, reverse; stops under reduced motion |
| `src/components/fx/BentoGrid.tsx` | Magic UI, Bento Grid | MIT | Grid with spans; no Tailwind |
| `src/components/fx/SpotlightCard.tsx` | Aceternity UI, Card Spotlight; Magic UI, Magic Card | MIT | Pointer position written to CSS variables; ours reveals an orange border and a dot grid instead of a soft radial glow |
| `src/components/fx/PixelAccent.tsx` | 8bitcn (pixel borders, retro progress) | MIT | Clip-path stepped corners and hard shadow; Silkscreen text |
| `src/components/landing/TornPage.tsx`, `tornPage.glsl.ts`, `drawDocPage.ts`, `StaticTornPage.tsx` | Original. Raw WebGL quad (no library) with a fragment shader; technique ideas only (texture-warp glitch, band slicing) | n/a | Replaces the 3D constellation; `three`, `@react-three/fiber` and `@react-three/drei` were removed from package.json |
| `src/components/landing/logos.tsx` (Convex mark) | simple-icons, https://simpleicons.org | CC0-1.0 | Path data copied; the mark is a Convex, Inc. trademark and only names the service. Firecrawl and Composio are not in simple-icons, so the flame and hexagon are our own neutral stand-ins, not the vendors' logos |
| `src/components/landing/StackStrip.tsx` | Uses Magic UI Animated Beam (see above) | MIT | Firecrawl to Convex to Composio |
| `src/components/landing/PipelineStory.tsx`, `Illustrations.tsx` | Original; scroll-in reveal idea after Aceternity UI "Sticky Scroll Reveal" | MIT | Five SVG illustrations animated with CSS |
| `src/components/fx/SeverityGauge.tsx` | Original | n/a | Listed for completeness |
| `src/components/visual/Charts.tsx` (SeverityRing, Sparkline, ActivityBars, Donut) | Original; the draw-on-view path animation follows Magic UI "Animated Circular Progress Bar" and "Animated Beam" ideas | MIT | SVG and motion only; no code copied |
| `src/components/visual/PageMap.tsx` | Original; radar sweep and node pop idea after Magic UI "Orbiting Circles" | MIT | Pure SVG and CSS keyframes |
| `src/components/visual/BeforeAfter.tsx` | Original; scrub-to-morph idea after Aceternity UI "Compare" | MIT | One range input drives a CSS variable that fades and grows lines |
| `src/components/BudgetMeter.tsx` | Original dial; needle count-up follows Magic UI Number Ticker (above) | MIT | 270 degree SVG dial |
| `src/components/visual/Illustration.tsx`, `SiteMark.tsx` | Original | n/a | Line illustrations and hashed monogram tiles; no favicon requests |
| `src/components/ChannelCard.tsx` (logo tiles) | Original glyphs | n/a | Neutral stand-ins, not vendor marks |
| `src/components/fx/ShaderBackdrop.tsx` | `@paper-design/shaders-react` usage | Apache-2.0 | Library imported, not copied |

Every copied file is also credited in a comment at the top of the file.

## 4. Hero visual research (2026-12-16)

Full write-up: [HERO_VISUAL_OPTIONS.md](./HERO_VISUAL_OPTIONS.md). The 3D box constellation is being replaced because it reads as a generic graph and its chunk is 244 KB gzip.

| Option | Base | License | Note |
|---|---|---|---|
| **A. Torn page** (picked) | Custom fragment shader on `@paper-design/shaders-react` `ShaderMount`, https://github.com/paper-design/shaders | Apache-2.0 | No new dependency. Shader and page drawing are original code. |
| B. Fault terrain | Same base, https://shaders.paper.design | Apache-2.0 | Contour lines and cursor ripples. Not picked: abstract. |
| C. Shatter and re-form | `three` and `@react-three/fiber` (MIT), or OGL https://github.com/oframe/ogl (Unlicense) | MIT or Unlicense | Not picked: costlier and harder to read. |

Also checked: Aceternity UI, Magic UI, Cult UI, Spell UI, Smooth UI, 8bitcn (all MIT, 2D components only, no hero-scale 3D); Codrops demos, MIT unless a demo says otherwise (https://tympanus.net/codrops/licensing/), used as technique reference only; `@react-three/postprocessing` (MIT, depends on `postprocessing`, Zlib), rejected for the extra dependency; free Spline scenes, rejected because they load from a third-party origin (SECURITY 9). No code is copied from any of these. Attribution: none is required for techniques, and npm packages keep their own license files.

Built (2026-12-16): option A shipped as a raw WebGL quad instead of `ShaderMount`, so the page texture, pointer uniforms and the context-loss handling stay in one small file with no library dependency. All shader, page-drawing and fallback code is original. No source was borrowed, so there is no new license to carry. `three`, `@react-three/fiber`, `@react-three/drei` and `@types/three` were removed because nothing else imported them.
