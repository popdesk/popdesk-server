/** Free fonts from public/fonts, the same as on the website. */
export const FONTS = [
  { name: "Geist", file: "/fonts/geist-6.0.1.woff2" },
  { name: "Inter", file: "/fonts/inter-6.0.1.woff2" },
];

const FACES = FONTS.map(
  ({ name, file }) =>
    `@font-face { font-family: "${name}"; src: url(${file}) format("woff2"); font-weight: 100 900; font-display: swap; }`,
).join("\n");

// The page allows no inline styles, so the chart's bars get their height from a class.
const HEIGHTS = Array.from({ length: 101 }, (_, i) => `.h${i} { height: ${i}%; }`).join("\n");

/** The colors, sizes, buttons and dotted frame of the website, whose styles.ts these follow. */
export const STYLES = `
${FACES}
:root {
  color-scheme: light dark;
  --page: #fff; --ink: #16181d; --soft: #5a6170; --line: #e1e4ea; --dots: #aeb5c1; --edge: #8d94a1;
  --panel: #f6f7f9; --hatch: #e2e5eb; --card: #fff; --press: #f1f3f6;
  --blue: #1f5eff; --blue-deep: #1748cf; --blue-ink: #1a52e0; --green: #1a9b5f; --red: #b42318;
  --shadow: 0 1px 2px #10182814, 0 12px 20px -8px #10182826, 0 32px 48px -24px #1018284d;
  --display: "Geist", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #0d0f12; --ink: #f2f4f8; --soft: #a3abba; --line: #272b33; --dots: #444b58; --edge: #4a5160;
    --panel: #13161a; --hatch: #22262e; --card: #181b21; --press: #22262e;
    --blue-ink: #8fb0ff; --green: #3ecf8e; --red: #ff8f8f;
    --shadow: 0 1px 2px #0006, 0 24px 40px -20px #000c;
  }
}
* { box-sizing: border-box; margin: 0; }
html { -webkit-text-size-adjust: 100%; }
body {
  background: var(--page); color: var(--ink);
  font: 1rem/1.5 "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
}
h1, h2 { font-family: var(--display); font-weight: 600; letter-spacing: -.025em; text-wrap: balance; overflow-wrap: anywhere; }
h1 { font-size: 2.25rem; line-height: 1.375; }
h2 { font-size: 1.5rem; line-height: 2rem; max-width: 36ch; }
h1 span, h2 span { color: var(--soft); }
p { text-wrap: pretty; }
a { color: var(--blue-ink); text-underline-offset: .2em; }
small { display: block; font-size: .875rem; line-height: 1.25rem; color: var(--soft); }
:focus-visible { outline: 3px solid var(--blue-ink); outline-offset: 3px; border-radius: .35rem; }
[hidden] { display: none; }
.hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

/* The dotted frame that holds the whole page */
.frame {
  --gap: 2rem;
  display: flex; flex-direction: column; max-width: 72rem; min-height: 100vh; margin: 0 auto;
  background:
    linear-gradient(var(--dots) 2px, transparent 2px) 0 0 / 2px 8px repeat-y,
    linear-gradient(var(--dots) 2px, transparent 2px) 100% 0 / 2px 8px repeat-y;
}
main { flex: 1; }
section, footer {
  padding: 4rem var(--gap);
  background: linear-gradient(90deg, var(--dots) 2px, transparent 2px) 0 0 / 8px 2px repeat-x;
}
.plate {
  margin: 2.5rem calc(var(--gap) * -1) 0; padding: 2.5rem var(--gap); border-block: 1px solid var(--line);
  background: repeating-linear-gradient(-45deg, var(--hatch) 0 1px, transparent 1px 6px) var(--panel);
}

.top { display: flex; align-items: center; gap: 1.5rem; padding: 1rem var(--gap); min-height: 4.5rem; }
.top nav { display: flex; gap: 1.5rem; margin: 0 auto; }
.top .actions { display: flex; gap: .5rem; }
nav a { color: var(--ink); text-decoration: none; font-size: .875rem; line-height: 1.25rem; font-weight: 500; padding: .35rem 0; }
nav a:hover { color: var(--blue-ink); text-decoration: underline; }
nav a[aria-current] { color: var(--blue-ink); }
.brand {
  display: inline-flex; align-items: center; gap: .55rem; color: var(--ink); text-decoration: none;
  font: 600 1.25rem/1.75rem var(--display); letter-spacing: -.025em;
}
.logo { width: 1.75rem; height: 1.75rem; flex: none; }

.button {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  min-height: 2.5rem; padding: calc(.5rem - 1px) calc(1rem - 1px); border-radius: .75rem; border: 1px solid var(--blue-deep);
  background: linear-gradient(#3570ff, var(--blue)) var(--blue); color: #fff;
  box-shadow: inset 0 1px 0 #ffffff40, 0 1px 2px #10182833;
  font: 400 1rem/1.5rem var(--display); text-decoration: none; white-space: nowrap; cursor: pointer;
}
.button:hover { background: var(--blue-deep); }
.button:active { transform: translateY(1px); }
.button-quiet { background: var(--card); color: var(--ink); border-color: var(--line); box-shadow: 0 1px 2px #1018281a; }
.button-quiet:hover { background: var(--press); }
.button-danger { color: var(--red); }
input {
  width: 100%; min-height: 2.5rem; padding: .45rem .75rem; border: 1px solid var(--edge); border-radius: .65rem;
  background: var(--page); color: var(--ink); font: inherit;
}
input::placeholder { color: var(--soft); }
summary { cursor: pointer; width: max-content; font: 500 .875rem/1.5rem var(--display); color: var(--blue-ink); }

/* Signing in and setting up */
.gate { display: flex; flex-direction: column; }
.gate section { flex: 1; display: grid; place-items: center; padding-block: 3rem; }
.gate section {
  background:
    linear-gradient(90deg, var(--dots) 2px, transparent 2px) 0 0 / 8px 2px repeat-x,
    repeating-linear-gradient(-45deg, var(--hatch) 0 1px, transparent 1px 6px) var(--panel);
}
.card {
  display: grid; gap: 1rem; width: 100%; max-width: 26rem; padding: 1.75rem;
  border: 1px solid var(--line); border-radius: 1rem; background: var(--card); box-shadow: var(--shadow);
}
.card h1 { font-size: 1.5rem; line-height: 2rem; }
.card form, .card label { display: grid; gap: 1rem; }
.card label { gap: .35rem; font-size: .875rem; line-height: 1.25rem; color: var(--soft); }
.card input { font-size: 1rem; }
.tag { justify-self: start; padding: .2rem .7rem; border-radius: .45rem; font-size: .75rem; line-height: 1rem; font-weight: 500; color: #fff; background: var(--blue); }
.wrong { color: var(--red); }
.note { font-size: .875rem; line-height: 1.25rem; color: var(--soft); max-width: 42rem; }
pre, code { font-family: "Cascadia Mono", Consolas, ui-monospace, monospace; font-size: .875rem; }
pre { padding: .75rem 1rem; border: 1px solid var(--line); border-radius: .65rem; background: var(--page); overflow-x: auto; }

/* Numbers */
.tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 2.5rem calc(var(--gap) * -1) 0; border-block: 1px solid var(--line); background: var(--panel); }
.tile { padding: 1.5rem var(--gap); }
.tile + .tile { border-left: 1px solid var(--line); }
.tile h2, .tile p { font: 400 .875rem/1.25rem "Inter", "Segoe UI", system-ui, sans-serif; letter-spacing: 0; color: var(--soft); }
.tile .value { margin: .35rem 0 .15rem; font: 600 1.5rem/2rem var(--display); letter-spacing: -.025em; color: var(--ink); }
.numbers { padding-bottom: 0; }

/* Bars */
.chart {
  list-style: none; display: grid; grid-template-columns: repeat(14, minmax(0, 1fr)); padding: 1.25rem;
  border: 1px solid var(--line); border-radius: 1rem; background: var(--card); box-shadow: var(--shadow);
}
.chart li { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: .5rem; justify-items: center; }
.chart .plot { display: flex; flex-direction: column; justify-content: end; align-items: center; width: 100%; height: 11rem; padding-top: 1.75rem; border-bottom: 1px solid var(--edge); }
.chart i { width: min(1.5rem, 70%); border-radius: 4px 4px 0 0; background: var(--blue); }
.chart i:not(.h0) { min-height: 3px; }
.chart b { font: 500 .8125rem/1.25rem var(--display); white-space: nowrap; }
.chart li:hover i, .chart li:focus-visible i { background: var(--blue-ink); }
.chart .day { font-size: .8125rem; color: var(--soft); }
.chart .tip { position: absolute; bottom: calc(100% - .75rem); z-index: 1; padding: .35rem .65rem; border-radius: .4rem; background: var(--ink); color: var(--page); font-size: .8125rem; white-space: nowrap; visibility: hidden; }
.chart li:hover .tip, .chart li:focus-visible .tip { visibility: visible; }
.chart li:nth-child(-n+4) .tip { left: 0; }
.chart li:nth-child(n+11) .tip { right: 0; }
.as-table { margin-top: 1.25rem; }
.as-table .scroll { margin-top: 1rem; }

/* Rows from edge to edge, like the list of builds on the website */
.scroll { position: relative; overflow-x: auto; margin: 2.5rem calc(var(--gap) * -1) 0; border-block: 1px solid var(--line); }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 1rem; text-align: left; vertical-align: top; white-space: nowrap; }
th { padding-block: .75rem; font-size: .875rem; line-height: 1.25rem; font-weight: 400; color: var(--soft); background: var(--panel); }
th:first-child, td:first-child { padding-left: var(--gap); }
th:last-child, td:last-child { padding-right: var(--gap); }
td strong { font: 500 1.125rem/1.5rem var(--display); }
tbody tr { border-top: 1px solid var(--line); }
.number { text-align: right; font-variant-numeric: tabular-nums; }
.on::before, .off::before { content: ""; display: inline-block; width: .5rem; height: .5rem; margin-right: .5rem; border-radius: 50%; background: var(--green); vertical-align: .1em; }
.off::before { background: none; box-shadow: inset 0 0 0 1.5px var(--soft); }
.inline { display: flex; gap: .5rem; margin-block: .75rem; }
.inline input { min-width: 12rem; }
.empty { margin-top: 2.5rem; padding: 2.5rem; border: 1px dashed var(--dots); border-radius: 1rem; text-align: center; color: var(--soft); }
.empty strong { color: var(--ink); font-weight: 600; }
.pages { margin-top: 1.25rem; }
dl { margin: 2.5rem calc(var(--gap) * -1) 0; border-bottom: 1px solid var(--line); }
dl > div { display: grid; grid-template-columns: 14rem minmax(0, 1fr); gap: .25rem 2rem; align-items: center; min-height: 4.5rem; padding: 1rem var(--gap); border-top: 1px solid var(--line); }
dt { font: 500 1.125rem/1.75rem var(--display); }
dd { margin: 0; overflow-wrap: anywhere; }
dl .inline { margin: 0; max-width: 24rem; }
.choice { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
.choice p { flex: 1 1 16rem; }
.key { font-size: 1.125rem; user-select: all; }
dd .note { margin-top: .75rem; }
.fields { display: grid; gap: 1rem; max-width: 24rem; padding-top: .75rem; }
.fields label { display: grid; gap: .35rem; font-size: .875rem; line-height: 1.25rem; color: var(--soft); }
.fields input { font-size: 1rem; }
.fields .button { justify-self: start; }
.fields .note { margin: 0; }
dl + .note { margin-top: 1.5rem; }

footer { display: grid; grid-template-columns: auto 1fr; gap: 1.25rem 3rem; align-items: center; padding-top: 2.75rem; padding-bottom: 3.5rem; }
footer nav { display: flex; flex-wrap: wrap; gap: .5rem 1.5rem; justify-content: flex-end; }
footer nav a { font-weight: 400; color: var(--soft); }
footer p { grid-column: 1 / -1; font-size: .75rem; line-height: 1rem; color: var(--soft); }

@media (max-width: 60rem) {
  .top nav { display: none; }
  .top { justify-content: space-between; }
  .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tile:nth-child(3) { border-left: 0; }
  .tile:nth-child(n+3) { border-top: 1px solid var(--line); }
}
@media (max-width: 48rem) {
  .frame { --gap: 1.25rem; }
  section { padding-block: 3rem; }
  .numbers { padding-bottom: 0; }
  h1 { font-size: 1.5rem; }
  h2 { font-size: 1.25rem; line-height: 1.75rem; }
  .top { gap: .75rem; }
  .top .button { padding-inline: .75rem; }
  .tile { padding-block: 1.25rem; }
  .tile .value { font-size: 1.25rem; line-height: 1.75rem; }
  .plate { padding-block: 1.5rem; }
  .chart { padding-inline: .5rem; }
  .card { padding: 1.25rem; }
  dl > div { grid-template-columns: minmax(0, 1fr); }
  footer { grid-template-columns: 1fr; }
  footer nav { justify-content: flex-start; }
}
${HEIGHTS}
`;
