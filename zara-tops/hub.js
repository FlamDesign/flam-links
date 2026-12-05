/*
  The product looks hub, as a script any page can mount (asked 30 Nov: the reels page opens it in a drawer, no iframe):
    Hub.mount(container, { cat: 'dress', inset: true, deep: true, look: 3 }) -> { unmount, state }   (look: start on it)
    Hub.preload() -> Promise: every category's files (its sound, base, manifest and looks' tiles), Tops first (the reels page
      calls it on arrival)
    Hub.unlock(): call it inside the tap that opens the hub, so its sound (on by default) can start at once
  index.html mounts it full screen; reels.html mounts it in its shop drawer and unmounts it on close (every video, the
  sound, the timers and the page-wide listeners stop with it). Only one is mounted at a time.
  Layout (the 30 Nov mockup, "Reel - Shoppable runway"): on top a back arrow, the wordmark and the bag with its count; in
  the middle, only while paused (asked 30 Nov, like Instagram), the sound button and under it the play button; at the
  bottom, on a large pale disc, the
  categories as round buttons (no Pants placeholder: removed 30 Nov) and under them an arc of round thumbnails, one per look: the
  one at the bottom of the arc, larger and ringed, is the look on screen; then its name and price, and ADD TO CART.
  Turn the arc with the mouse wheel or trackpad, drag it along the arc (touch or mouse, with momentum), tap a thumbnail,
  swipe the picture left or right, or use the arrow keys; it always comes to rest on a look. Moving, the picture changes
  once a look has been at the point for 110 ms, at rest at once. Eight or more looks go round; fewer sit on an arc with
  two ends. A tap on the picture pauses or plays it (asked 30 Nov, no Play button on top); Space or K does the same.
  opts.onBack: what the back arrow does (the reels drawer closes itself); without it, the browser's back, or the reels
  feed when the page was opened directly.
  m/cats.json lists the categories in order, each its own folder (m/home/ Tops, m/dress/ Dress): m.json (names, SKUs,
  files, fps, frames), the base (b: the loop without the tiles any look replaces, shared by every look) and its manifest
  (g), one file of tile slices per look (f), a.m4a (its own sound, one loop long), a thumbnail per look and a poster.
  Each look's video is spliced here from the base and its tiles (asked 30 Nov: "i wanted to use tile approch. to demonstrate
  our technic"; see look()) and plays as the ready-made MP4s did before; there is no fallback to those.
  Changing category: the new one's first look loads under the picture on screen and carries on from the same point in
  the walk, its sound crossfading in (see setCat).
  The switching and the sound are tops.html's, tested there: a change seeks the next look in the background and swaps
  it in on the frame, so the picture never stops; videos not on screen stay stacked under the one that is (iOS draws
  nothing for a hidden one). The sound is Web Audio, one buffer exactly one loop long; the video's speed absorbs drift.
  The cart: the look at the point, when it is a product (m.json's "s"; every look is one: the tops' Original is a placeholder product, build_local's TOPS_BASE),
  goes into the shop demo's bag (shop/, this origin: its own localStorage format through its own js/app.js) at its first
  size in stock. No shop, no cart.
*/
(() => {
'use strict';
const CSS = `
.hubroot { position: fixed; inset: 0; overflow: hidden; background: #000; color: #fff; container-type: size; overscroll-behavior: none;
  font: 15px/1.4 Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; -webkit-tap-highlight-color: transparent;
  --glass: rgba(95,95,95,.82); --ink: #0f0f0f; --st: 0px; --sb: 0px }
.hubroot.inset { --st: env(safe-area-inset-top, 0px); --sb: env(safe-area-inset-bottom, 0px) }
.hubroot * { box-sizing: border-box }
.hubroot button { font: inherit }
.hubroot #stage, .hubroot #ui { position: absolute; top: 0; bottom: 0; left: 0; right: 0; margin: 0 auto; width: 100%; width: min(100cqw, 56.25cqh) }
.hubroot #stage { overflow: hidden; background: #000; touch-action: pan-y }
.hubroot #stage img, .hubroot #stage video, .hubroot #stage .cat { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 0 }
.hubroot #stage video.on { z-index: 1 }
.hubroot #ui { overflow: hidden; pointer-events: none }
.hubroot #disc { position: absolute; z-index: 1; border-radius: 50%; pointer-events: none;
  background: linear-gradient(rgba(217,217,217,0) 45%, rgba(217,217,217,.3)) }      /* no top edge to see: only the arc under the looks shows */
.hubroot #shadeB { position: absolute; z-index: 1; left: 0; right: 0; bottom: 0; height: calc(var(--sb) + 112px); pointer-events: none; background: linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.3)) }
.hubroot #top { position: absolute; z-index: 4; left: 0; right: 0; top: 0; height: calc(var(--st) + 55px); padding: var(--st) 10px 0; display: flex; align-items: center; color: var(--ink) }
.hubroot #back, .hubroot #checkout { pointer-events: auto; position: relative; flex: none; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit;
  display: grid; place-items: center; cursor: pointer; text-decoration: none; transition: transform .12s ease, background .2s ease }
.hubroot #back:active, .hubroot #checkout:active { transform: scale(.88); background: rgba(255,255,255,.28) }
.hubroot #top svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round }
.hubroot .brand { display: flex; align-items: center; margin-left: 2px; color: var(--ink) }
.hubroot #top .brand svg { height: 25px; width: auto; display: block; fill: currentColor; stroke: none }
.hubroot #checkout { margin-left: auto }
.hubroot #count { position: absolute; top: 4px; right: 3px; min-width: 15px; height: 15px; padding: 0 3px; border-radius: 8px; background: #fff; color: var(--ink);
  font-size: 10px; font-weight: 600; line-height: 15px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,.3) }
.hubroot #count[hidden] { display: none }
.hubroot #ctr[hidden] { display: flex; opacity: 0; visibility: hidden; transition: opacity .18s ease, visibility 0s .18s }   /* fades out, then cannot be hit */
.hubroot #ctr[hidden] button { transform: scale(.85) }
/* a page loaded without a tap (back from the cart) cannot start its sound until one: say so (30 Nov) */
.hubroot #hold { position: absolute; z-index: 3; left: 50%; top: 34.1%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px;
  padding: 8px 14px 8px 10px; border-radius: 20px; background: var(--glass); color: #fff; font-size: 13px; font-weight: 600; line-height: 1;
  white-space: nowrap; pointer-events: none; opacity: 1; visibility: visible; transition: opacity .2s ease, visibility 0s }
.hubroot #hold[hidden] { display: flex; opacity: 0; visibility: hidden; transition: opacity .2s ease, visibility 0s .2s }
.hubroot #hold svg { width: 18px; height: 18px }
.hubroot #ctr { position: absolute; z-index: 3; left: 0; right: 0; top: 34.1%; display: flex; flex-direction: column; align-items: center; gap: 10px; pointer-events: none;
  opacity: 1; visibility: visible; transition: opacity .18s ease, visibility 0s }
.hubroot #ctr button { pointer-events: auto; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: var(--glass); color: #fff; cursor: pointer;
  transition: transform .18s ease }
.hubroot #ctr button:active { transform: scale(.9) }
.hubroot #top #sound { pointer-events: auto; flex: none; width: 36px; height: 36px; margin-left: auto; padding: 0; border: 0; border-radius: 50%; background: var(--glass); color: #fff;
  display: grid; place-items: center; cursor: pointer; transition: transform .12s ease }
.hubroot #top #sound:active { transform: scale(.88) }
.hubroot #top #sound svg { width: 19px; height: 19px; stroke-width: 0 }
.hubroot #top #sound ~ #checkout { margin-left: 6px }
.hubroot #play { width: 59px; height: 59px }
.hubroot #play svg { width: 22px; height: 22px; margin-left: 3px }
.hubroot #ring { position: absolute; z-index: 2; left: 0; right: 0; touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; outline: none; pointer-events: auto }
.hubroot .lk { position: absolute; left: 0; top: 0; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; overflow: hidden; background: #ddd;
  border: 2px solid rgba(255,255,255,.75); box-shadow: 0 2px 10px rgba(0,0,0,.3); cursor: pointer; will-change: transform }
.hubroot .lk img { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none }
.hubroot .lk[aria-selected="true"] { border-color: #fff }
.hubroot #ring:focus-visible .lk[aria-selected="true"] { border-width: 3px }   /* no outline: an iPhone showed it as a second ring (30 Nov) */
.hubroot #cats { position: absolute; z-index: 3; left: 50%; bottom: calc(var(--sb) + 189px); transform: translate(-50%, 10px); display: flex; align-items: flex-end; gap: 12px; pointer-events: auto }
.hubroot .cb { position: relative; width: 62px; padding: 0; border: 0; background: none; color: #fff; display: grid; justify-items: center; gap: 3px;
  font-size: 12px; font-weight: 500; line-height: 14px; cursor: pointer; text-shadow: 0 1px 4px rgba(0,0,0,.45) }
.hubroot .cb i { width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; background: rgba(217,217,217,.2); box-shadow: 0 1px 6px rgba(0,0,0,.12);
  transition: width .25s ease, height .25s ease, background .25s ease, transform .12s ease }
.hubroot .cb:active i { transform: scale(.9) }
.hubroot .cb svg { width: 32px; height: 32px; fill: #ebebeb; stroke: var(--ink); stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; transition: width .25s ease, height .25s ease }
.hubroot .cb.on { font-weight: 600 }
.hubroot .cb.on i { width: 56px; height: 56px; background: rgba(217,217,217,.26) }
.hubroot .cb.on svg { width: 40px; height: 40px }
.hubroot .cb i img { width: 100%; height: 100%; display: block; border-radius: 50%; pointer-events: none }   /* the user's icons carry their own disc */
.hubroot .cb i.pic, .hubroot .cb.on i.pic { background: none }
.hubroot #info { position: absolute; z-index: 3; left: 16px; right: 16px; bottom: calc(var(--sb) + 60px); display: flex; align-items: flex-end; justify-content: space-between; gap: 12px;
  font-size: 17px; font-weight: 500; line-height: 24px; text-shadow: 0 1px 5px rgba(0,0,0,.45); pointer-events: none }
.hubroot #info p { margin: 0 }
.hubroot #name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.hubroot #price { flex: none; position: relative; white-space: nowrap }
.hubroot #price s { position: absolute; right: 0; bottom: 100%; font-size: 12px; line-height: 16px; font-weight: 400; color: rgba(255,255,255,.78) }
/* ADD TO CART as the user's reference (30 Nov): a full-width bar on the bottom edge (over the home bar's inset too), rounded
   top corners, light grey with a soft inner shade, a bold dark label */
.hubroot #add { position: absolute; z-index: 3; left: 0; right: 0; bottom: 0; height: calc(52px + var(--sb)); padding: 0 0 var(--sb); border: 0; border-radius: 12px 12px 0 0;
  background: linear-gradient(rgba(236,236,240,.96), rgba(214,214,219,.96)); box-shadow: inset 0 1px 0 rgba(255,255,255,.7), inset 0 -8px 14px rgba(0,0,0,.07), 0 -3px 12px rgba(0,0,0,.14);
  color: var(--ink); font-size: 16px; font-weight: 700; line-height: 1; letter-spacing: .3px; display: flex; align-items: center; justify-content: center; gap: 8px;
  cursor: pointer; pointer-events: auto; transition: background .25s ease, transform .12s ease, box-shadow .12s ease }
.hubroot #add:disabled { opacity: .4; cursor: default }
.hubroot #add:active:not(:disabled) { transform: scale(.985); box-shadow: inset 0 1px 0 rgba(255,255,255,.5), inset 0 -4px 10px rgba(0,0,0,.12), 0 -1px 6px rgba(0,0,0,.12) }
.hubroot #add.done { background: linear-gradient(#fff, rgba(236,236,240,.98)) }
.hubroot #add svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round }
.hubroot #back:focus-visible, .hubroot #checkout:focus-visible, .hubroot #ctr button:focus-visible, .hubroot .cb:focus-visible i, .hubroot #add:focus-visible { outline: 2px solid currentColor; outline-offset: -4px }
.hubroot .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap }
.hubroot #deep { margin-left: auto; font-size: 11px; color: inherit; opacity: .7; text-decoration: none; pointer-events: auto }   /* in the top bar: ADD TO CART took its place */
.hubroot #deep ~ #checkout { margin-left: 10px }
.hubroot #err { position: absolute; z-index: 6; left: 16px; right: 16px; top: 42%; margin: 0; padding: 10px 14px; border-radius: 12px; background: rgba(140,24,24,.92); font-size: 14px; text-align: center }
`;
const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l12-7.5z"/></svg>',
  on: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path d="M16 9.5l5 5m0-5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6.5a3 3 0 016 0V8"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};
// The category buttons' drawings, by category name (the mockup's); the last button is a category to come.
// The category buttons' icons: the user's own (30 Nov: "use this assets for the dress and tops", then "update the new svg":
// Group 14.svg, Group 3.svg, 62 px, a translucent disc with the drawing), embedded as they are; the drawn paths for any other
const ART = {
  Tops: { label: 'Tops', img: 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjIiIGhlaWdodD0iNjIiIHZpZXdCb3g9IjAgMCA2MiA2MiIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPGNpcmNsZSBjeD0iMzEiIGN5PSIzMSIgcj0iMzEiIGZpbGw9IiNEOUQ5RDkiIGZpbGwtb3BhY2l0eT0iMC4yIi8+CjxwYXRoIGQ9Ik0yNS42NTMzIDlDMjkuNTM3OCAxMC44MTk3IDMzLjQyMjIgMTAuODE5NyAzNy4zMDY2IDlMNDIuODAwNCAxMi4xMTk2QzQ0Ljc5ODEgMTMuMjg5NCA0Ni4xMjk5IDE1LjMwNDEgNDYuNzk1OCAxOC4xNjM3TDQ4LjYyNyAyNi43NDI0TDQxLjk2OCAzMS4wMzE4VjQ3LjYwNDRDNDEuOTY4IDQ5LjE2NDIgNDEuMjQ2NiA1MC4yMDQxIDM5LjgwMzggNTAuNzI0QzM0LjI1NDYgNTIuNjczNyAyOC41OTQ0IDUyLjY3MzcgMjIuODIzMiA1MC43MjRDMjEuMzgwNCA1MC4yMDQxIDIwLjY1OSA0OS4yMjkyIDIwLjY1OSA0Ny43OTk0VjMxLjAzMThMMTQgMjYuNzQyNEwxNi4xNjQyIDE3Ljk2ODdDMTYuNzE5MSAxNS4zNjkxIDE3Ljk5NTQgMTMuNDE5NCAxOS45OTMxIDEyLjExOTZMMjUuNjUzMyA5Wk0yNS42NTMzIDlDMjkuNTM3OCAxMC44MTk3IDMzLjQyMjIgMTAuODE5NyAzNy4zMDY2IDlDMzUuODA4NCAxOC4zNTg3IDI2LjMxOTIgMTguMzU4NyAyNS42NTMzIDlaTTIwLjY1OSAzMS4wMzE4VjI1LjM3NzZaTTQxLjk2OCAzMS4wMzE4VjI1LjM3NzZaIiBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZmlsbD0iI0VDRUNFQyIvPgo8cGF0aCBkPSJNMjAuNjU5IDMxLjAzMThMMTQgMjYuNzQyNEwxNi4xNjQyIDE3Ljk2ODdDMTYuNzE5MSAxNS4zNjkxIDE3Ljk5NTQgMTMuNDE5NCAxOS45OTMxIDEyLjExOTZMMjUuNjUzMyA5QzI5LjUzNzggMTAuODE5NyAzMy40MjIyIDEwLjgxOTcgMzcuMzA2NiA5TDQyLjgwMDQgMTIuMTE5NkM0NC43OTgxIDEzLjI4OTQgNDYuMTI5OSAxNS4zMDQxIDQ2Ljc5NTggMTguMTYzN0w0OC42MjcgMjYuNzQyNEw0MS45NjggMzEuMDMxOE0yNS42NTMzIDlDMjYuMzE5MiAxOC4zNTg3IDM1LjgwODQgMTguMzU4NyAzNy4zMDY2IDlNNDEuOTY4IDMxLjAzMThWNDcuNjA0NEM0MS45NjggNDkuMTY0MiA0MS4yNDY2IDUwLjIwNDEgMzkuODAzOCA1MC43MjRDMzQuMjU0NiA1Mi42NzM3IDI4LjU5NDQgNTIuNjczNyAyMi44MjMyIDUwLjcyNEMyMS4zODA0IDUwLjIwNDEgMjAuNjU5IDQ5LjIyOTIgMjAuNjU5IDQ3Ljc5OTRWMzEuMDMxOE00MS45NjggMzEuMDMxOFYyNS4zNzc2TTIwLjY1OSAzMS4wMzE4VjI1LjM3NzYiIHN0cm9rZS13aWR0aD0iMS44IiBzdHJva2U9IiMwRjBGMTAiLz4KPC9zdmc+Cg==', d: 'M20.38 3.46L16 2a4 4 0 01-8 0L3.62 3.46a2 2 0 00-1.34 2.23l.58 3.47a1 1 0 00.99.84H6v10a2 2 0 002 2h8a2 2 0 002-2V10h2.15a1 1 0 00.99-.84l.58-3.47a2 2 0 00-1.34-2.23z' },
  Dress: { label: 'Dress', img: 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjIiIGhlaWdodD0iNjIiIHZpZXdCb3g9IjAgMCA2MiA2MiIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPGNpcmNsZSBjeD0iMzEiIGN5PSIzMSIgcj0iMzEiIGZpbGw9IiNEOUQ5RDkiIGZpbGwtb3BhY2l0eT0iMC4yIi8+CjxwYXRoIGQ9Ik0yNC42NDE3IDhDMjQuMjg4MSA4IDI0LjExMTMgOC4zNDUwNiAyNC4xMTEzIDkuMDM1MTdDMjMuOTM0NiAxMy4zODI5IDIzLjQwNDMgMTUuNjYwMiAyMy40MDQzIDE4LjE0NDZDMjMuNDA0MyAyMS40NTcyIDI0LjY0MTcgMjMuMzIwNSAyNS4xNzIgMjUuODA0OUMyNS44NzkxIDI4LjcwMzMgMjMuOTM0NiAzMS42MDE4IDIyLjg3MzkgMzQuNTAwM0MyMS4xMDYyIDM5LjI2MiAxOS41MTUyIDQ1LjY4MDEgMTguMTAxIDUwLjg1NTlDMTcuODY1MyA1MS40MDggMTguMDQyMSA1MS43NTMgMTguNjMxMyA1MS44OTExQzI2LjY0NTEgNTQuNjUxNSAzNC42NTg5IDU0LjY1MTUgNDIuNjcyNyA1MS44OTExQzQzLjM3OTggNTEuNzUzIDQzLjU1NjYgNTEuMzM5IDQzLjIwMyA1MC42NDg5QzQxLjYxMiA0NS4wNTkgNDAuMDIxMSAzOS4yNjIgMzguMjUzMyAzNC41MDAzQzM3LjE5MjcgMzEuMzk0OCAzNS40MjQ5IDI4LjkxMDQgMzYuMTMyIDI1LjgwNDlDMzYuNjYyMyAyMy4xMTM0IDM4LjA3NjUgMjEuMjUwMSAzNy44OTk4IDE3LjkzNzZDMzcuODk5OCAxNS4yNDYyIDM3LjE5MjcgMTIuNTU0NyAzNy4xOTI3IDkuMDM1MTdDMzcuMTkyNyA4LjM0NTA2IDM2Ljk1NyA4IDM2LjQ4NTYgOEgzNS43Nzg1QzM1LjQyNDkgOCAzNS4yNDgxIDguMjc2MDQgMzUuMjQ4MSA4LjgyODEzQzM0Ljg5NDYgMTIuMzQ3NyAzMi45NTAxIDE2LjA3NDMgMzAuNjUyIDE3LjkzNzZDMjguMTc3MiAxNS42NjAyIDI2LjU4NjIgMTIuMzQ3NyAyNi4yMzI2IDguODI4MTNDMjYuMjMyNiA4LjI3NjA0IDI1Ljk5NjkgOCAyNS41MjU1IDhIMjQuNjQxN1oiIGZpbGw9IiNFQ0VDRUMiIHN0cm9rZS13aWR0aD0iMS44IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZT0iIzBGMEYxMCIvPgo8L3N2Zz4K', d: 'M9.2 2.2 8.2 8.8 3.6 21.2h16.8L15.8 8.8l-1-6.6Q12 8.2 9.2 2.2zM7.8 10h8.4' },
};
const GENERIC = 'M6 4.5h12v15H6z';

// Files fetched whole once per page, shared by every mount and by preload(): url -> Promise<Blob>. A failed fetch is
// forgotten, so the next use tries again.
const files = new Map();
function file(url) {
  if (!files.has(url)) files.set(url, fetch(url).then(r => { if (!r.ok) throw Error(r.status); return r.blob(); }).catch(e => { files.delete(url); throw e; }));
  return files.get(url);
}
// A look's video, put together in the page: tilesplice.js splices the category's base (m.b, fetched once) and the look's
// tile slices (f) into the look's HEVC stream, as sku_routes.py does, with a PPS per segment, as s24_hvc1.py does, and
// mp4mux.js wraps it in an hvc1 MP4, the kind Safari and the iPhone play. Once per page and look, from the files file()
// fetched (so the preload's downloads are used): url -> Promise<Blob>; a failure is forgotten, so the next use tries again.
const libs = {}, made = new Map();
function lib(src) {                                   // loaded as the pages load hub.js: never a cached copy
  return libs[src] || (libs[src] = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = src + '?v=' + Date.now();
    s.onload = ok; s.onerror = () => { delete libs[src]; no(Error('E26')); }; document.head.append(s);
  }));
}
function look(dir, m, i) {
  const url = dir + m.looks[i].f;
  if (!made.has(url)) made.set(url, (async () => {
    const [b, g, t] = await Promise.all([m.b, m.g, m.looks[i].f].map(u => file(dir + u).then(x => x.arrayBuffer()))).catch(() => { throw Error('E21'); });
    await Promise.all(['tilesplice.js', 'mp4mux.js'].map(lib));
    try { return new Blob([Mp4Mux.muxHvc1(TileSplice.assembleLook(b, JSON.parse(new TextDecoder().decode(g)), t, m.fps))], { type: 'video/mp4' }); }
    catch (e) { console.error('hub: the splice of ' + url + ' failed:', e); throw Error('E27'); }
  })().catch(e => { made.delete(url); throw e; }));
  return made.get(url);
}
// preload() (asked 30 Nov: "all the needed assets should start loading when users lands on the reels.html. first tshirts,
// then dresses"): each category in the page's order (cats.json: Tops, then Dress), its sound and looks queued in that order
// and fetched three at a time (asked 30 Nov: "Fetching 2-3 at a time would finish sooner"); a mount that needs a file
// sooner fetches it at once and the queue then reuses it. The
// pictures (poster, thumbnails) go through Image objects kept here, so the page's image cache holds them.
const held = [];
async function preload(width = 3) {
  const list = await fetch('m/cats.json', { cache: 'no-cache' }).then(r => r.json()), q = [];
  for (const c of list) {
    const d = `m/${c.dir}/`, m = await fetch(d + 'm.json', { cache: 'no-cache' }).then(r => r.json());
    for (const u of [m.p, ...m.looks.map(l => l.t)].filter(Boolean)) { const im = new Image(); im.src = d + u; held.push(im); }
    q.push(...[m.a, m.g, m.b, ...m.looks.map(l => l.f)].filter(Boolean).map(u => d + u));     // the base before any look: every look needs it
  }
  await Promise.all(Array.from({ length: width }, async () => { while (q.length) await file(q.shift()).catch(() => {}); }));
}
// A tick as the look circle turns, one per look reaching the point (asked 30 Nov: "when moving the variant circle add a
// haptic that work with iphone and android"). Android: navigator.vibrate (Chrome allows it once the page has had a tap).
// iPhone: Safari has no vibrate, but flipping a switch checkbox ticks (iOS 18), so a hidden one is flipped through its
// label; Safari may allow that only during a touch it counts as a gesture. Desktop: nothing to feel.
let quiet = 0;                                       // a tap ticks once: the turn it starts does not tick again for a moment
function haptic(tap) {
  if (tap) quiet = performance.now() + 450; else if (performance.now() < quiet) return;
  try {
    if (navigator.vibrate) { navigator.vibrate(8); return; }
    const l = document.createElement('label'), i = document.createElement('input');
    i.type = 'checkbox'; i.setAttribute('switch', ''); l.setAttribute('aria-hidden', 'true'); l.style.display = 'none';
    l.append(i); document.head.append(l); l.click(); l.remove();
  } catch (e) {}
}
// One AudioContext for the page (asked 30 Nov: "by default keep the audio on when users lands into the switch"): browsers
// start sound only from a tap, so the reels page unlocks it in the ad's tap (Hub.unlock) before the hub opens; opened any
// other way, the hub's sound starts on the first touch.
let ctx = null;
function audio() {
  if (!ctx) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}   // an iPhone plays it with the silent switch on, as it does a video's sound
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  }
  return ctx;
}
function unlock() { try { const a = audio(); if (a.state !== 'running') a.resume().catch(() => {}); } catch (e) {} }
// The bag starts empty when the page is reloaded or freshly opened (asked 30 Nov), not when Back returns from the bag.
try {
  const t = (performance.getEntriesByType('navigation')[0] || {}).type, back = sessionStorage.getItem('hub-back');
  sessionStorage.removeItem('hub-back');               // set by the pages when they reload themselves after a Back
  if (t === 'navigate' || (t === 'reload' && !back)) localStorage.setItem('zc_bag', '[]');   // the shop's key, emptied as its js/app.js Bag.clear() does
} catch (e) {}

function mount(host, opts = {}) {
  if (!document.getElementById('hubcss')) { const s = document.createElement('style'); s.id = 'hubcss'; s.textContent = CSS; document.head.append(s); }
  const root = document.createElement('div');
  root.className = 'hubroot' + (opts.inset ? ' inset' : '');
  root.innerHTML = `<div id="stage" role="img" aria-label="The model walking the runway in the chosen look"><img id="poster" alt=""></div>
<div id="ui"><div id="disc"></div><div id="shadeB"></div>
<div id="top"><button id="back" type="button" aria-label="Back">${ICON.back}</button><span class="brand"><svg class="zlogo" viewBox="0 6.95 24 9.9" role="img" aria-label="ZARA"><path fill="currentColor" d="M8.562 7l.002.006 2.794 7.621v-7.23h-1.15v-.07h3.96c1.903 0 3.231.976 3.231 2.375 0 1.02-.91 1.868-2.263 2.109l-.249.031.25.026c.821.094 1.473.346 1.935.75l.003.003L19.141 7h.07l.002.006 3.556 9.698H24v.07h-3.918v-.07h1.154l-1.17-3.189h-2.373v.002l.013.037c.094.281.142.576.139.873v1.196c0 .615.271 1.238.79 1.238.304 0 .547-.107.837-.372l.041.038c-.314.332-.695.473-1.266.473-.43 0-.8-.104-1.096-.308l-.056-.04c-.39-.296-.644-.778-.753-1.435l-.018-.106-.018-.16-.002-.028-.654 1.78h.928v.07h-1.942v-.07h.938l.718-1.954v-.005a6.35 6.35 0 01-.013-.346v-.854c0-1.049-.78-1.65-2.14-1.65h-1.337v4.81h1.158v.07H9.433v-.07h1.154l-1.17-3.189H6.172l-1.158 3.154.048-.008c1.521-.262 2.22-1.423 2.23-2.645h.07v2.758H0l5.465-9.377H3.268c-1.822 0-2.646 1.407-2.659 2.81H.54v-2.88h6.634l-.04.07-5.425 9.307h2.854c.071 0 .141-.003.212-.009l.072-.006.09-.01L8.491 7h.07zm9.883 2.095l-1.313 3.576.007.007.067.066c.193.197.347.43.452.684l.007.017h2.375l-1.595-4.35zm-10.648 0l-1.599 4.35h3.194l-1.595-4.35zm6.026-1.698h-1.02v4.427h1.336c1.353 0 1.767-.493 1.767-2.107 0-1.517-.72-2.32-2.083-2.32z"/></svg></span>${opts.deep ? '<a id="deep" href="deep/">Deep dive</a>' : ''}<button id="sound" type="button" aria-label="Sound" aria-pressed="true"></button><a id="checkout" href="shop/bag.html" aria-label="Bag">${ICON.bag}<b id="count" hidden>0</b></a></div>
<div id="hold" hidden>${ICON.off}<span>Tap for sound</span></div><div id="ctr" hidden><button id="play" type="button" aria-label="Play">${ICON.play}</button></div>
<div id="ring" role="listbox" tabindex="0" aria-label="Looks" aria-orientation="horizontal"></div>
<div id="cats" role="group" aria-label="Categories"></div>
<div id="info"><p id="name" aria-hidden="true"></p><p id="price"></p></div>
<button id="add" type="button" disabled>ADD TO CART</button>
<p id="note" class="sr" role="status" aria-live="polite"></p><p id="err" role="alert" hidden></p></div>`;
  host.append(root);
  let dead = false;
  const ac = new AbortController(), on = (t, type, fn, o = {}) => t.addEventListener(type, fn, { ...o, signal: ac.signal });
  const $ = id => root.querySelector('#' + id), stage = $('stage'), ui = $('ui'), ring = $('ring'), nameEl = $('name'), catsEl = $('cats');
  const err = code => { const e = $('err'); e.hidden = false; e.textContent = `Something went wrong (${code}). Reload the page, or try recent Chrome, Edge or Safari.`; };
  const paintPlay = paused => { $('ctr').hidden = !paused; };       // paused: sound and play in the middle; playing: neither (like Instagram)
  paintPlay(false); $('sound').innerHTML = ICON.on;   // sound on from the start (asked 30 Nov)
  let cats = [], ci = -1, toCat = 0, catId = 0;      // the categories (m/cats.json, each with its m.json); the one on screen; the one asked for
  let D = '', M = null, box = null, loading = {}, active = null, frame = 0, gen = 0, swapId = 0, ahead = 0.25;   // the one on screen
  let landing = 0;                                  // a category change lining up (its catId): look changes wait

  // One <video> per look, put together whole on first use (look()), so a change never waits on the network once it is
  // loaded. Each category's videos sit in their own box in the stage, the one on screen over the rest.
  function load(dir, m, i, bx) {
    return (async () => {
      const blob = await look(dir, m, i), v = document.createElement('video');
      if (dead) throw Error('E0');
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', ''); v.dataset.i = i;   // under the active one
      bx.append(v);
      v.addEventListener('pause', () => { if (v === active) { sync(false); paintPlay(true); } });
      v.addEventListener('play', () => { if (v === active) { sync(false); paintPlay(false); } });
      // iOS loads nothing until a video plays (preload is ignored) and starts no hidden one: start it muted, stop it once its
      // first frame is there (unless it became the look on screen meanwhile)
      await new Promise((ok, no) => { v.onloadeddata = () => { if (v !== active) v.pause(); ok(); }; v.onerror = () => no(Error('E22')); v.src = URL.createObjectURL(blob); v.play().catch(() => {}); });
      return v;
    })();
  }
  const get = i => loading[i] || (loading[i] = load(D, M, i, box));
  const drop = bx => { for (const x of bx.querySelectorAll('video')) { x.pause(); URL.revokeObjectURL(x.src); x.removeAttribute('src'); x.load(); } bx.remove(); };
  const seek = (v, k) => new Promise(ok => { v.addEventListener('seeked', ok, { once: true }); v.currentTime = k / M.fps; });
  function follow(v) {
    const g = ++gen, tick = (now, md) => { if (g !== gen) return; frame = Math.round(md.mediaTime * M.fps); sync(false); v.requestVideoFrameCallback(tick); };
    v.requestVideoFrameCallback(tick);
  }

  // A change never stops the picture: while this look plays, the next one seeks in the background to a frame a little
  // ahead (ahead: how long that takes here, learned) and is swapped in when this one reaches that frame.
  async function show(i) {
    const my = ++swapId;
    const next = await get(i), cur = active;
    if (my !== swapId || next === cur) return;
    const N = M.frames;
    let k = frame, go = cur ? !cur.paused : true;
    if (cur && go) {
      const t0 = performance.now();
      k = Math.ceil((cur.currentTime + ahead) * M.fps) % N;
      await seek(next, k);
      if (my !== swapId) return;
      ahead = Math.min(1, 0.5 * ahead + 0.5 * ((performance.now() - t0) / 1000 + 0.03));
      await new Promise(ok => {
        const chk = (now, md) => {
          const left = ((k - Math.round(md.mediaTime * M.fps)) % N + N) % N;
          if (my !== swapId || cur.paused || left === 0 || left > N / 2) ok(); else cur.requestVideoFrameCallback(chk);
        };
        cur.requestVideoFrameCallback(chk);
      });
      if (my !== swapId) return;
      go = !cur.paused;
    } else {
      if (cur) cur.pause();
      await seek(next, k);
      if (my !== swapId) return;
    }
    next.playbackRate = 1;
    if (go) next.play().catch(() => {});
    next.classList.add('on');
    active = next;
    if (cur) { cur.classList.remove('on'); cur.pause(); cur.playbackRate = 1; }
    follow(next);
    paintPlay(!go);
  }
  const toggle = () => {                              // a tap on the picture, Space or K
    if (!active) return;
    if (active.paused) active.play().catch(() => {}); else active.pause();
  };
  $('play').onclick = toggle;
  $('back').onclick = () => opts.onBack ? opts.onBack() : history.length > 1 ? history.back() : location.assign('index.html');   // opened directly: the feed

  // A category change carries on from the same point in the walk (asked 30 Nov): the categories' loops are the same walk
  // at their own lengths (Dress, 15 s, is Tops, 14.125 s, re-timed; its sound is the same music stretched), so the same
  // share of the loop is the same step and the same note. The new category's first look loads into a box of its own, UNDER
  // the picture on screen (asked 30 Nov: no pause, no flash), with its sound, if on, decoded and its arc's thumbnails
  // ready, while the old one keeps playing and its arc keeps working; then the new one is seeked
  // to that point a little ahead (ahead, as for a look change), look changes wait, and it is swapped in when the old one
  // reaches it, the two sounds crossfading over 50 ms; the old picture, still playing on top, is cut away once the new one
  // has shown its first moving frame (no fade); paused, it is swapped in at once at the same point and stays paused. Asked again meanwhile, the latest ask wins; asked back to
  // the category on screen, the change is called off.
  const seekAt = (v, t) => new Promise(ok => { v.addEventListener('seeked', ok, { once: true }); v.currentTime = t; });
  async function setCat(k) {
    if (k === ci && active) { ++catId; landing = 0; return; }
    const c = cats[k], my = ++catId, bx = document.createElement('div'), L = {};
    bx.className = 'cat';
    if (box && box.parentNode === stage) box.before(bx); else stage.append(bx);   // UNDER the picture on screen until the swap
    let v0, nb = null;
    const thumbs = Promise.all(c.M.looks.map(l => { const im = new Image(); im.src = c.dir + l.t; return im.decode().catch(() => {}); }));   // the arc, ready before it shows
    try { [v0, nb] = await Promise.all([L[0] = load(c.dir, c.M, 0, bx), soundOn() && actx ? sndFor(c.dir, c.M).catch(() => null) : null, thumbs]); }
    catch (e) { bx.remove(); if (my === catId) { toCat = Math.max(0, ci); paintHub(); err(e.message || 'E29'); } return; }
    if (my !== catId) return drop(bx);
    const cur = active, N1 = c.M.frames, f1 = 1 / c.M.fps, off = () => { if (landing === my) landing = 0; drop(bx); };
    let k1 = 0;
    if (cur && M) {
      const N0 = M.frames, P0 = N0 / M.fps, ph = t => ((t / P0) % 1 + 1) % 1;     // a time on the old loop as a share of it
      landing = my; swapId++;                       // a look change still on its way stops here, and none starts
      if (!cur.paused) {
        const t0 = performance.now();
        k1 = Math.ceil(ph(cur.currentTime + ahead) * N1) % N1;
        await seekAt(v0, k1 * f1);
        if (my !== catId) return off();
        ahead = Math.min(1, 0.5 * ahead + 0.5 * ((performance.now() - t0) / 1000 + 0.03));
        await new Promise(ok => {
          const chk = (now, md) => {
            const left = ((k1 / N1 - md.mediaTime / P0) % 1 + 1) % 1;            // the walk still to go, as a share of the loop
            if (my !== catId || cur.paused || left < 0.5 / N0 || left > 0.5) ok(); else cur.requestVideoFrameCallback(chk);
          };
          cur.requestVideoFrameCallback(chk);
        });
        if (my !== catId) return off();
      }
      if (cur.paused) {
        k1 = Math.round(ph(cur.currentTime) * N1) % N1;
        await seekAt(v0, k1 * f1);
        if (my !== catId) return off();
      }
    } else {
      await seekAt(v0, 0);                          // the first category: from its first frame
      if (my !== catId) return drop(bx);
    }
    const go = cur ? !cur.paused : true, cross = go && soundOn() && actx && nb;
    landing = 0; swapId++;
    if (!cross) stopSnd(0.05);
    ci = k; D = c.dir; M = c.M; loading = L; box = bx; abuf = nb; frame = k1; ahead = 0.25;
    v0.playbackRate = 1;
    if (go) v0.play().catch(() => {});
    v0.classList.add('on'); active = v0; follow(v0);
    if (cross) crossfade(v0.currentTime);
    // A cut, no fade (asked 30 Nov): the old picture stays on top, still playing, until the new one underneath has shown its
    // first moving frame (or 250 ms), then goes; so the picture never stands still and never blends two looks.
    const olds = [...stage.querySelectorAll('.cat')].filter(o => o !== bx);
    if (go) { let done = false; const cut = () => { if (!done) { done = true; olds.forEach(drop); } }; v0.requestVideoFrameCallback(cut); setTimeout(cut, 250); }
    else olds.forEach(drop);
    paintPlay(!go); dial(); paintHub();
    if (soundOn() && actx && !abuf) loadSnd().then(() => my === catId && sync(true)).catch(() => err('E23'));
    (async () => { for (let i = 1; i < M.looks.length && my === catId; i++) await get(i).catch(() => {}); })();   // the rest, one at a time
  }
  // The category buttons: one per category (asked 30 Nov: "remove the pants comming soon"); the one asked for is ringed.
  function buildCats() {
    const list = cats.map((c, k) => ({ ...(ART[c.name] || { label: c.name, d: GENERIC }), k }));
    catsEl.replaceChildren(...list.map(a => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'cb';
      b.innerHTML = `<i${a.img ? ' class="pic"' : ''}>${a.img ? `<img src="${a.img}" alt="">` : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${a.d}"/></svg>`}</i><span></span>`;
      b.querySelector('span').textContent = a.label;
      b.dataset.k = a.k; b.setAttribute('aria-label', a.label); b.onclick = () => { if (a.k === toCat) return; haptic(true); toCat = a.k; paintHub(); setCat(a.k).catch(e => err(e.message || 'E29')); };
      return b;
    }));
  }
  function paintHub() {
    for (const b of catsEl.querySelectorAll('.cb[data-k]')) { const o = +b.dataset.k === toCat; b.classList.toggle('on', o); b.setAttribute('aria-pressed', String(o)); }
  }

  // The sound: one track per category, every look of it plays over it. Decoded once into a buffer exactly one video loop
  // long (the file ends in a little silence and is a few ms short), faded at the seam, looped sample-exactly. It is the
  // clock: the video follows it by speeding up or slowing down slightly; the sound itself moves only when far off (a
  // pause, a stall). Each category's loop is its own length (from its m.json; both 14.125 s since 30 Nov).
  let actx = null, abuf = null, src = null, anchor = null, live = 0;
  const bufs = {}, soundOn = () => $('sound').getAttribute('aria-pressed') === 'true';
  actx = audio();                                     // the page's context: running if the ad's tap unlocked it, else the first touch starts it
  if (actx.state !== 'running') for (const t of ['pointerup', 'touchend', 'click', 'keydown'])
    on(window, t, () => { if (actx.state !== 'running') actx.resume().then(() => sync(true)).catch(() => {}); }, { capture: true });
  const loopS = () => M.frames / M.fps;
  const lat = () => (actx.outputLatency || 0) + (actx.baseLatency || 0);
  const wrapd = (a, b, P) => ((a - b) % P + P * 1.5) % P - P / 2;
  function loopBuffer(dec, P) {
    const sr = dec.sampleRate, n = Math.round(P * sr), C = dec.numberOfChannels, out = actx.createBuffer(C, n, sr);
    const ch = [...Array(C).keys()].map(c => dec.getChannelData(c));
    let end = dec.length;
    while (end > 0 && ch.every(a => Math.abs(a[end - 1]) < 1e-4)) end--;
    end = Math.min(end, n);
    const fo = Math.round(0.020 * sr), fi = Math.round(0.010 * sr);
    ch.forEach((a, c) => {
      const b = out.getChannelData(c); b.set(a.subarray(0, end));
      for (let i = 0; i < fo; i++) b[end - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fo);
      for (let i = 0; i < fi; i++) b[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fi);
    });
    return out;
  }
  function sndFor(d, m) {                           // a category's sound, decoded once
    if (!bufs[d]) bufs[d] = (async () => {
      const b = await file(d + m.a).catch(() => { throw Error('E23'); });
      return loopBuffer(await actx.decodeAudioData(await b.arrayBuffer()), m.frames / m.fps);   // a fresh copy: decoding detaches it
    })().catch(e => { delete bufs[d]; throw e; });
    return bufs[d];
  }
  async function loadSnd() {                          // the category on screen's sound
    const d = D, b = await sndFor(D, M);
    if (d === D) abuf = b;
  }
  function stopSnd(fade) {
    if (!src) return;
    const t = actx.currentTime, g = anchor.g.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + fade);
    src.stop(t + fade + 0.01); src = null; anchor = null;
  }
  function startAt(t) {
    stopSnd(0.03);
    const when = actx.currentTime + 0.03, P = loopS(), off = ((t + 0.03 + lat()) % P + P) % P, g = actx.createGain();
    src = actx.createBufferSource(); src.buffer = abuf; src.loop = true; live++; src.onended = () => live--;
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + 0.03);
    src.connect(g).connect(actx.destination); src.start(when, off);
    anchor = { when, off, g };
  }
  function crossfade(t) {                           // a category change: the new sound in while the old goes out, the same 50 ms,
    const now = actx.currentTime, X = 0.05;          // linear (the same music at the same point), no gap
    if (src) { const g0 = anchor.g.gain; g0.cancelScheduledValues(now); g0.setValueAtTime(g0.value, now); g0.linearRampToValueAtTime(0, now + X); src.stop(now + X + 0.01); }
    const P = loopS(), off = ((t + lat()) % P + P) % P, g = actx.createGain();
    src = actx.createBufferSource(); src.buffer = abuf; src.loop = true; live++; src.onended = () => live--;
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(1, now + X);
    src.connect(g).connect(actx.destination); src.start(now, off);
    anchor = { when: now, off, g };
  }
  function paintHold() {                            // 'Tap for sound' while the sound is on but its context waits for a tap
    const h = !!(soundOn() && actx && actx.state !== 'running' && active && !active.paused), e = $('hold');
    if (e.hidden === h) e.hidden = !h;
  }
  function sync(force) {
    if (!dead) paintHold();
    if (dead || !actx || actx.state !== 'running' || !abuf || !active) return;   // held until a tap: nothing piles up; the next frame starts it
    if (!soundOn() || active.paused) { stopSnd(0.02); active.playbackRate = 1; return; }
    if (!src || force) { startAt(active.currentTime); return; }
    const d = wrapd(anchor.off + actx.currentTime - anchor.when - lat(), active.currentTime, loopS());
    if (Math.abs(d) > 0.5) startAt(active.currentTime);
    else if (Math.abs(d) > 0.04 || (active.playbackRate !== 1 && Math.abs(d) > 0.01)) active.playbackRate = 1 + Math.max(-0.15, Math.min(0.15, 2 * d));
    else active.playbackRate = 1;
  }
  $('sound').onclick = async () => {
    const b = $('sound'), o = !soundOn();
    b.setAttribute('aria-pressed', String(o)); b.innerHTML = o ? ICON.on : ICON.off;
    if (o && !actx) actx = audio();                  // the page's context; the tap lets it start
    if (o && M) { try { await loadSnd(); } catch (e) { err('E23'); return; } }
    if (actx && actx.state === 'suspended') await actx.resume();
    sync(true);
  };

  // The arc: the looks 16.5 degrees apart on the lower half of an ellipse (the mockup's 225 x 150 at 360 px wide) centred
  // above the category buttons, so it hangs under them; the look at its bottom is the one on screen. Eight or more looks go
  // round and round; fewer sit on an arc with two ends. p is the arc's turn in looks (fractional while it moves); the look
  // at the bottom is round(p), the next ones to its right. Wheel and trackpad move the spring's target, so a notch glides;
  // a drag turns it with the finger (by angle round the centre) and carries on with the release speed; a swipe across the
  // picture turns it one look (left: the next); a spring always brings it to rest on a look. Moving, the picture changes
  // once a look has been at the point for 110 ms, at rest at once.
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, items = [], STEP = 16.5 * Math.PI / 180, ry = 150;
  let n = 0, p = 0, v = 0, target = null, raf = 0, last = 0, drag = null, wheelT = 0, swT = 0, sel = -1, rx = 0, cx = 0, cy = 0, top0 = 0;
  const mod = (a, m) => ((a % m) + m) % m, whole = () => n >= 8;      // 8+: the seam of the round (4 looks away) is off screen
  const wrap = d => whole() ? mod(d + n / 2, n) - n / 2 : d;             // the shorter way round, in looks (an arc: as it is)
  const lim = t => whole() ? t : Math.max(0, Math.min(n - 1, t));        // an arc stops at its ends
  const at = q => whole() ? mod(Math.round(q), n) : lim(Math.round(q));
  function dial() {                                   // the category on screen's looks, its first one at the point
    clearTimeout(swT); clearTimeout(wheelT);
    n = M.looks.length; p = 0; v = 0; target = null; drag = null; swT = wheelT = 0; sel = -1; items.length = 0;
    ring.replaceChildren(...M.looks.map((l, i) => {
      const el = document.createElement('div'), img = new Image();
      el.className = 'lk'; el.id = `look${ci}_${i}`; el.dataset.i = i;
      el.setAttribute('role', 'option'); el.setAttribute('aria-label', l.n); el.setAttribute('aria-selected', 'false');
      img.src = D + l.t; img.alt = ''; img.draggable = false; img.decoding = 'async';
      el.append(img); items.push(el);
      return el;
    }));
    ring.setAttribute('aria-label', `${cats[ci].name}: looks`);
    paintSel(0); layout();
  }
  function layout() {                                 // the mockup's geometry, from the category buttons down
    const W = ui.clientWidth, D = Math.round(1.41 * W), disc = $('disc');
    cx = W / 2; cy = catsEl.offsetTop + catsEl.offsetHeight - 93; rx = 0.625 * W; top0 = Math.round(cy + 64);
    Object.assign(ring.style, { top: `${top0}px`, height: '126px' });
    Object.assign(disc.style, { width: `${D}px`, height: `${D}px`, left: `${Math.round(cx - D / 2)}px`, top: `${Math.round(cy + 187 - D)}px` });   // its edge just under the look on screen
    render();
  }
  function render() {
    items.forEach((el, i) => {
      const d = wrap(i - p), a = d * STEP, near = Math.max(0, 1 - Math.abs(d)), seen = Math.max(0, Math.min(1, (3.9 - Math.abs(d)) / 0.6));
      el.style.transform = `translate(${(cx + rx * Math.sin(a)).toFixed(1)}px, ${(cy - top0 + ry * Math.cos(a)).toFixed(1)}px) scale(${(1 + 0.75 * near).toFixed(3)})`;
      el.style.opacity = ((0.8 + 0.2 * near) * seen).toFixed(2);                    // the others at 0.8, as the mockup; none past the edges
      el.style.visibility = seen > 0 ? '' : 'hidden';
      el.style.zIndex = 1 + Math.round(near * 10);
    });
    const i = at(p);
    if (i !== sel) { if (sel >= 0) haptic(); paintSel(i); want(i); }   // Android (and an iPhone where the turn counts as a tap)     // not on a category's first paint
    nameEl.style.opacity = Math.max(0, 1 - 4 * Math.abs(p - Math.round(p))).toFixed(2);
  }
  function paintSel(i) {
    if (i !== sel) said = null;                       // "Added" was about the look before
    sel = i;
    items.forEach((el, j) => el.setAttribute('aria-selected', String(j === i)));
    ring.setAttribute('aria-activedescendant', items[i].id);
    nameEl.textContent = M.looks[i].n;
    paintCart();
  }
  const moving = () => !!drag || target !== null || !!wheelT;
  const now = i => { if (!landing) show(i).catch(e => err(e.message || 'E29')); };
  function want(i) { clearTimeout(swT); swT = setTimeout(() => { swT = 0; now(i); }, moving() ? 110 : 0); }
  function settle() { if (swT) { clearTimeout(swT); swT = 0; now(sel); } }
  function tick(t) {
    raf = 0;
    const dt = last ? Math.min(0.04, (t - last) / 1000) : 1 / 60;
    last = t;
    if (target !== null) {
      if (calm) { p = target; v = 0; }
      else { const k = 160; v += (-k * (p - target) - 2 * Math.sqrt(k) * v) * dt; p += v * dt; }     // critically damped
      if (Math.abs(p - target) < 5e-4 && Math.abs(v) < 5e-3) { p = whole() ? mod(target, n) : target; v = 0; target = null; }
    }
    render();
    if (target !== null) raf = requestAnimationFrame(tick); else { last = 0; settle(); }
  }
  function goTo(t, vel = v) { target = lim(t); v = vel; if (!raf) raf = requestAnimationFrame(tick); }       // keeps its speed unless told
  on(window, 'wheel', e => {
    if (!n) return;
    e.preventDefault();                               // the page itself never scrolls; this also stops a trackpad's back-swipe
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1;
    const d = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * unit;
    goTo((target ?? p) + Math.max(-1, Math.min(1, d / 100)));          // 100 px a look: one notch of most mouse wheels
    clearTimeout(wheelT); wheelT = setTimeout(() => { wheelT = 0; goTo(Math.round(target ?? p)); }, 140);
  }, { passive: false });
  const angle = e => { const r = ui.getBoundingClientRect(); return Math.atan2((e.clientX - r.left - cx) / rx, (e.clientY - r.top - cy) / ry); };   // 0 at the bottom, + to its right
  ring.addEventListener('pointerdown', e => {
    if (!n || e.button > 0) return;
    ring.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, a: angle(e), x: e.clientX, y: e.clientY, moved: false, el: e.target.closest('.lk'), h: [[e.timeStamp, p]] };
    target = null; v = 0; ring.style.cursor = 'grabbing';
  });
  ring.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const a = angle(e), da = mod(a - drag.a + Math.PI, 2 * Math.PI) - Math.PI;
    drag.a = a;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;      // a tap's jitter
    drag.moved = true;
    p -= da / STEP;                                   // the thumbnail under the finger stays under it
    if (!whole()) p = Math.max(-0.35, Math.min(n - 0.65, p));             // an arc gives a little past its ends, then springs back
    drag.h.push([e.timeStamp, p]); if (drag.h.length > 12) drag.h.shift();
    render();
  });
  function release(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { h, el, moved } = drag, t = e.timeStamp, o = h.find(([s]) => t - s <= 100) || h[h.length - 1];
    drag = null; ring.style.cursor = '';
    if (!moved) { const r = Math.round(p); if (el && +el.dataset.i !== sel) haptic(true); return goTo(el ? r + wrap(+el.dataset.i - r) : r); }      // a tap: that look
    const vel = t - o[0] > 8 ? Math.max(-30, Math.min(30, (p - o[1]) / ((t - o[0]) / 1000))) : 0;
    goTo(Math.round(p + vel * 0.22), vel);
  }
  ring.addEventListener('pointerup', release);
  ring.addEventListener('pointercancel', release);
  let sw = null;                                      // a swipe across the picture: one look on, or back
  stage.addEventListener('pointerdown', e => { sw = e.button > 0 ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }; });
  stage.addEventListener('pointerup', e => {
    if (!sw || e.pointerId !== sw.id || !n) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    sw = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) { haptic(true); goTo(Math.round(target ?? p) + (dx < 0 ? 1 : -1)); }
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {              // a tap, not a swipe: pause or play; but while the sound waits
      if (soundOn() && actx && actx.state !== 'running' && active && !active.paused) { actx.resume().then(() => sync(true)).catch(() => {}); return; }   // for a tap, it brings the sound
      toggle();
    }
  });
  stage.addEventListener('pointercancel', () => { sw = null; });
  on(document, 'keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if ((e.key === ' ' || e.key === 'k' || e.key === 'K') && !(e.target.closest && e.target.closest('button, a, input, select, textarea'))) { e.preventDefault(); toggle(); return; }
    if (!n) return;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const base = target ?? Math.round(p), end = e.key === 'Home' ? 0 : n - 1;
    goTo(step ? base + step : whole() ? base + wrap(end - mod(base, n)) : end);
  });
  const ro = new ResizeObserver(() => n && layout());
  ro.observe(ui);

  // The cart: the shop's catalogue and bag code come from shop/ (no shop: no cart).
  let shop = null, noteT = 0, said = null;         // said: what the button says for a moment after a tap
  const addScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(Error(src)); document.head.append(s); });
  const product = () => { const s = shop && M && sel >= 0 && M.looks[sel].s; return (s && shop.byId[s]) || null; };
  const sizeOf = p => Object.keys(p.stock).find(k => p.stock[k] > 0);     // the first size in stock, in the shop's order
  function paintCart() {
    if (dead) return;
    const p = product(), s = p && sizeOf(p), c = shop ? shop.Bag.count() : 0, a = $('add'), nm = M && sel >= 0 ? M.looks[sel].n : '';
    $('price').innerHTML = p ? (p.originalPrice > p.price ? `<s>${shop.fmt(p.originalPrice)}</s>` : '') + shop.fmt(p.price) : '';   // a sale: the old price struck through above
    a.disabled = !s; a.classList.toggle('done', !!(said && said.ok));
    a.innerHTML = said ? (said.ok ? ICON.check + 'ADDED TO CART' : shop.esc(said.msg)) : p && !s ? 'SOLD OUT' : 'ADD TO CART';
    a.setAttribute('aria-label', s ? `Add ${nm} to cart` : p ? `${nm}: sold out` : 'Add to cart');
    $('count').hidden = !c; $('count').textContent = c; $('checkout').setAttribute('aria-label', `Bag, ${c} ${c === 1 ? 'item' : 'items'}`);
  }
  $('add').onclick = () => {
    const p = product(), s = p && sizeOf(p);
    if (!s) return;
    const r = shop.Bag.add(p.id, s);
    if (r.ok) haptic(true);
    said = { ok: r.ok, msg: r.msg || '' }; $('note').textContent = r.ok ? `Added: ${M.looks[sel].n}, size ${s}` : r.msg;
    clearTimeout(noteT); noteT = setTimeout(() => { said = null; paintCart(); }, r.ok ? 1600 : 2200);
    paintCart();
    if (r.ok && $('count').animate) $('count').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.5)' }, { transform: 'scale(1)' }], 450);   // the count bumps
  };
  const need = (have, src) => have ? Promise.resolve() : addScript(src);     // the reels page may have loaded them already
  need(window.ZC_PRODUCTS, 'shop/js/products-data.js').then(() => need(window.ZC, 'shop/js/app.js')).then(() => { shop = window.ZC || null; paintCart(); }).catch(() => {});
  on(window, 'pageshow', paintCart);                 // back from the shop: its bag may have changed
  on(window, 'storage', paintCart);

  (async () => {
    if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return err('E20');
    const r = await fetch('m/cats.json', { cache: 'no-cache' });     // python's server sends no cache headers: a phone kept an old m.json
    if (!r.ok) return err('E24');
    const list = await r.json(), ms = await Promise.all(list.map(c => fetch(`m/${c.dir}/m.json`, { cache: 'no-cache' }).then(x => x.ok ? x.json() : null).catch(() => null)));
    if (dead) return;
    cats = list.map((c, j) => ({ name: c.name, dir: `m/${c.dir}/`, M: ms[j] })).filter(c => c.M);
    if (!cats.length) return err('E24');
    const q = (opts.cat || '').toLowerCase(), k0 = Math.max(0, cats.findIndex(c => c.name.toLowerCase() === q));
    toCat = k0; $('poster').src = cats[k0].dir + cats[k0].M.p;     // the category asked for (the reels page's ad: dress)
    buildCats(); paintHub();
    await setCat(k0);
    if (dead) return;
    if (active) paintPlay(active.paused);             // autoplay refused (an iPhone in Low Power Mode): offer Play
    if (opts.look > 0 && opts.look < n) { sel = -1; p = opts.look; render(); }      // back from the cart: the same look, no tick
    else if (!calm && target === null && !drag && !wheelT && sel === 0) { p = 0.45; goTo(0); }   // a small turn into place: it turns
  })().catch(e => err(e.message || 'E29'));

  function unmount() {                                // everything stops: videos, sound, timers, page-wide listeners
    if (dead) return;
    dead = true; catId++; swapId++; gen++;
    ac.abort(); ro.disconnect(); cancelAnimationFrame(raf); clearTimeout(swT); clearTimeout(wheelT); clearTimeout(noteT);
    try { if (src) src.stop(); } catch (e) {}
    if (actx && actx.state === 'running') actx.suspend().catch(() => {});   // the page's context: kept for the next mount, quiet meanwhile
    for (const o of stage.querySelectorAll('.cat')) drop(o);
    root.remove();
  }
  const state = () => ({ sel, p: +p.toFixed(3), target, moving: moving(), ci, cat: cats[ci] && cats[ci].name, n, look: active ? +active.dataset.i : -1,
    frame, fps: M && M.fps, rx, ry, cx, cy, sound: !!src, live, landing, audio: actx && actx.state,
    av: src && active ? +wrapd(anchor.off + actx.currentTime - anchor.when - lat(), active.currentTime, loopS()).toFixed(3) : null });   // sound minus picture, s
  return { unmount, state };
}
window.Hub = { mount, preload, unlock };
})();
