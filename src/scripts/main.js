import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { PageFlip } from "page-flip";

gsap.registerPlugin(ScrollTrigger);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// opened inside the visual editor (/admin): no popup, no copy protection, no analytics
const EDIT = /[?&]jt-edit=1/.test(location.search);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
if (reduced) document.documentElement.classList.add("reduced");

/* ================= SOUND (synthesized, non-musical sfx) ================= */
const Sfx = (() => {
  let ctx, on = true;
  try { on = localStorage.getItem("sfx") !== "off"; } catch {}
  const ac = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());
  const noise = (dur, { freq = 2000, q = 1, gain = 0.25, type = "bandpass", sweep } = {}) => {
    if (!on) return;
    const c = ac(), len = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, c.currentTime + dur);
    const g = c.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(c.destination); src.start();
  };
  const blip = (from, to, dur = 0.12, gain = 0.18) => {
    if (!on) return;
    const c = ac(), o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(from, c.currentTime); o.frequency.exponentialRampToValueAtTime(to, c.currentTime + dur);
    g.gain.setValueAtTime(gain, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur);
  };
  return {
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem("sfx", on ? "on" : "off"); } catch {} return on; },
    tick: () => noise(0.035, { freq: 3800, q: 2, gain: 0.35 }),          // pencil tap
    pop: () => blip(520, 1250, 0.11),                                      // heart / icon
    scribble: () => { for (let i = 0; i < 5; i++) setTimeout(() => noise(0.06, { freq: 1400 + Math.random() * 900, q: 3, gain: 0.12 }), i * 55); }, // marker
    flip: () => noise(0.28, { freq: 900, q: 0.6, gain: 0.3, sweep: 3200 }), // paper page
    whoosh: () => noise(0.4, { freq: 400, q: 0.5, gain: 0.12, type: "lowpass", sweep: 1600 }),
    step: () => noise(0.03, { freq: 300, q: 1, gain: 0.18, type: "lowpass" }),
  };
})();
const sbtn = $("#sound");
const paintSound = () => { sbtn.textContent = Sfx.on ? "🔊" : "🔇"; sbtn.setAttribute("aria-pressed", Sfx.on); };
paintSound();
sbtn.addEventListener("click", () => { Sfx.toggle(); paintSound(); Sfx.tick(); });
document.addEventListener("click", (e) => { const el = e.target.closest("[data-sfx]"); if (el && Sfx[el.dataset.sfx]) Sfx[el.dataset.sfx](); });
document.addEventListener("mouseover", (e) => { if (e.target.closest(".post, .browser, .tool, .client-btn, .cta")) Sfx.on && !e.target.closest(".post, .browser, .tool, .client-btn, .cta").dataset.h && (Sfx.tick()); }, { passive: true });

/* ================= PROTECTION (deterrents) ================= */
if (!EDIT) document.addEventListener("contextmenu", (e) => { if (e.target.closest("img, .protect, .flipbook, .lb")) e.preventDefault(); });
document.addEventListener("dragstart", (e) => { if (e.target.closest("img, .protect")) e.preventDefault(); });
document.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && ["s", "u", "p"].includes(k)) e.preventDefault();
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c"].includes(k)) e.preventDefault();
  if (k === "f12") e.preventDefault();
});
console.log("%cJtcL1", "font:48px sans-serif;color:#f00", "\nAll work © Yousef Ahmad (JtcL1). Want to work together? linkedin.com/in/jtcl1");

/* ================= I18N ================= */
const I = window.__I18N, J = window.__JOURNEY, B = window.__BRANDS;
let lang = "en";
try { lang = localStorage.getItem("lang") || (navigator.language || "").startsWith("ar") && "ar" || "en"; } catch {}
function applyLang(l) {
  lang = l; const d = I[l];
  document.documentElement.lang = l; document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
  $$("[data-i18n]").forEach((el) => { const v = d[el.dataset.i18n]; if (v != null) el.textContent = v; });
  $$("[data-i18n-html]").forEach((el) => { const v = d[el.dataset.i18nHtml]; if (v != null) el.innerHTML = v; });
  $$("[data-i18n-title]").forEach((el) => { const v = d[el.dataset.i18nTitle]; if (v != null) { el.title = v; el.setAttribute("aria-label", v); } });
  $$("[data-en]").forEach((el) => { el.textContent = el.dataset[l] || el.dataset.en; });
  $$("[data-j]").forEach((el) => { const [i, k] = el.dataset.j.split("."); el.textContent = J[i][l][k]; });
  $$("[data-b]").forEach((el) => { const [s, k] = el.dataset.b.split("."); if (B[s]) el.textContent = B[s][l][k]; });
  document.body.dataset.protect = d.protect;
  try { localStorage.setItem("lang", l); } catch {}
  markInView();
  // the walking sections depend on the reading direction, so rebuild them every time the language changes
  if (walkReady) setupJourney(); else ScrollTrigger.refresh();
}
let walkReady = false;
$("#lang").addEventListener("click", () => { Sfx.flip(); applyLang(lang === "en" ? "ar" : "en"); });
// hooks for the visual editor: switch language and re-measure the walking sections after edits
window.__site = { applyLang: (l) => applyLang(l), get lang() { return lang; }, relayout: () => (walkReady ? setupJourney() : ScrollTrigger.refresh()) };

/* ================= SMOOTH SCROLL + PROGRESS ================= */
let lenis;
if (!reduced) {
  lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
$$('a[href^="#"]').forEach((a) => a.addEventListener("click", (e) => {
  const id = a.getAttribute("href"); if (id.length < 2) return;
  e.preventDefault(); Sfx.whoosh();
  lenis ? lenis.scrollTo(id === "#top" ? 0 : id, { offset: -10 }) : $(id)?.scrollIntoView({ behavior: "smooth" });
}));
gsap.to(".progress", { scaleX: 1, ease: "none", scrollTrigger: { start: 0, end: "max", scrub: true } });

/* ================= CURSOR ================= */
// a stick figure replaces the mouse pointer (mouse/trackpad only, not inside the dashboard editor)
const cur = $(".cursor");
if (cur && !EDIT && matchMedia("(hover: hover) and (pointer: fine)").matches) {
  document.documentElement.classList.add("stick-cursor");
  const xTo = gsap.quickTo(cur, "x", { duration: 0.06 }), yTo = gsap.quickTo(cur, "y", { duration: 0.06 });
  let still;
  addEventListener("mousemove", (e) => {
    xTo(e.clientX); yTo(e.clientY); cur.classList.add("on", "walking");
    clearTimeout(still); still = setTimeout(() => cur.classList.remove("walking"), 140);
  }, { passive: true });
  document.addEventListener("mouseover", (e) => cur.classList.toggle("big", !!e.target.closest("a, button, [data-lb], .book, .browser, .flipbook, .hang, .bx-sw")));
  document.documentElement.addEventListener("mouseleave", () => cur.classList.remove("on"));
} else cur?.remove();

// back-to-top button: after the first screen, but not while a walking section is pinned (its controls sit at the bottom)
const toTop = $(".to-top");
if (toTop) {
  const bar = $(".topbar");
  const upd = () => { toTop.classList.toggle("show", scrollY > innerHeight * 0.9 && !walkPinned()); bar?.classList.toggle("scrolled", scrollY > 30); };
  addEventListener("scroll", upd, { passive: true }); upd();
  toTop.addEventListener("click", () => { toTop.classList.add("fly"); setTimeout(() => toTop.classList.remove("fly"), 700); lenis ? lenis.scrollTo(0, { duration: 1.4 }) : scrollTo({ top: 0, behavior: "smooth" }); });
}

// "Work" dropdown on phones: first tap opens the categories, a tap outside closes them
const navWork = $(".nav-work");
if (navWork && matchMedia("(hover: none)").matches) {
  const link = $("a", navWork);
  link.addEventListener("click", (e) => { if (!navWork.classList.contains("open")) { e.preventDefault(); e.stopImmediatePropagation(); navWork.classList.add("open"); link.setAttribute("aria-expanded", "true"); } }, true);
  document.addEventListener("click", (e) => { if (!e.target.closest(".nav-work") || e.target.closest(".work-menu a")) { navWork.classList.remove("open"); link.setAttribute("aria-expanded", "false"); } });
}

/* ================= MARKER RINGS & UNDERLINES ================= */
function drawRing(path, dur = 0.9) {
  const len = path.getTotalLength?.() || 600;
  gsap.fromTo(path, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: dur, ease: "power2.inOut" });
}
$$(".marker svg.ring path").filter((p) => !p.closest("[data-walk]")).forEach((p) => {
  const len = p.getTotalLength?.() || 600; p.style.strokeDasharray = len; p.style.strokeDashoffset = len;
  ScrollTrigger.create({ trigger: p.closest(".marker"), start: "top 85%", once: true, onEnter: () => { drawRing(p); Sfx.scribble(); } });
});
function markInView() {
  $$("u, o").forEach((el) => {
    if (el.dataset.watch) return; el.dataset.watch = 1;
    ScrollTrigger.create({ trigger: el, start: "top 88%", once: true, onEnter: () => setTimeout(() => el.classList.add("on"), 250) });
  });
}
markInView();

/* ================= LOADER + HERO INTRO ================= */
window.addEventListener("load", () => {
  if (!$(".hero")) return; // the intro only exists on the home page
  const ring = $(".loader .ring");
  const tl = gsap.timeline();
  if (ring && !reduced) {
    const len = ring.getTotalLength(); gsap.set(ring, { strokeDasharray: len, strokeDashoffset: len });
    tl.to(ring, { strokeDashoffset: 0, duration: 0.9, ease: "power2.inOut" });
  }
  const cover = $(".hero-cover");
  const live = () => cover?.classList.add("live");
  tl.to(".loader", { yPercent: -100, duration: 0.8, ease: "power4.inOut", delay: 0.15 });
  if (reduced || !cover) { tl.add(live); }
  else {
    // the cover builds itself piece by piece, then the idle motion (CSS, .live) takes over
    const C = { clearProps: "transform,opacity,clipPath" };
    tl.from(".hp-grass", { scaleY: 0, transformOrigin: "50% 100%", stagger: 0.05, duration: 0.5, ease: "back.out(2)", ...C }, "-=0.35")
      .from(".hp-tree, .hp-flowers", { scaleY: 0, transformOrigin: "50% 100%", stagger: 0.1, duration: 0.8, ease: "back.out(1.8)", ...C }, "-=0.3")
      .from(".hp-sun", { scale: 0, rotate: -90, duration: 0.9, ease: "back.out(1.6)", ...C }, "-=0.6")
      .from(".hp-cloud", { x: (i) => (i % 2 ? 120 : -120), opacity: 0, stagger: 0.08, duration: 0.9, ease: "power3.out", ...C }, "-=0.7")
      .from(".hp-title", { y: -120, rotate: -3, opacity: 0, duration: 1, ease: "bounce.out", ...C }, "-=0.6")
      .from(".hp-bird", { x: -60, y: 30, opacity: 0, stagger: 0.07, duration: 0.6, ease: "power2.out", ...C }, "-=0.6")
      .from(".hp-balloon", { y: 160, opacity: 0, duration: 1.2, ease: "power2.out", ...C }, "-=0.6")
      .from(".hp-name", { x: -80, opacity: 0, duration: 0.6, ease: "power3.out", ...C }, "-=0.9")
      .from(".hp-arrow", { clipPath: "inset(0 0 0 100%)", duration: 0.7, ease: "power2.inOut", ...C }, "-=0.3")
      .from(".hp-pill", { scale: 0, rotate: -8, duration: 0.6, ease: "back.out(2.4)", ...C }, "-=0.3")
      .from(".hp-stick", { x: "-40vw", duration: 1.3, ease: "power2.out", onStart: () => { for (let i = 0; i < 6; i++) setTimeout(Sfx.step, i * 200); }, ...C }, "-=0.5")
      .from(".hp-sword, .hp-tablet", { y: 40, opacity: 0, stagger: 0.12, duration: 0.6, ease: "back.out(2)", ...C }, "-=0.9")
      .add(live);
  }
  tl.add(() => $(".loader")?.remove());
});
// light mouse drift on the whole cover (pieces keep their own idle motion)
const hero = $(".hero");
hero?.addEventListener("mousemove", (e) => {
  const x = e.clientX / innerWidth - 0.5, y = e.clientY / innerHeight - 0.5;
  gsap.to(".hero-cover", { x: x * -10, y: y * -6, duration: 1 });
});
if ($(".hero")) gsap.to(".hero-stage", { yPercent: 18, opacity: 0.2, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });

/* ================= REVEALS ================= */
$$(".reveal").forEach((el) => {
  gsap.to(el, { opacity: 1, y: 0, duration: 0.9, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 88%", once: true } });
});
$$(".divider .display").forEach((el) => {
  gsap.fromTo(el, { scale: 0.7, rotate: -3 }, { scale: 1, rotate: 0, ease: "none", scrollTrigger: { trigger: el.closest(".divider"), start: "top bottom", end: "center center", scrub: true } });
});

/* ================= JOURNEY (stick figure walks through the stops) ================= */
let walkers = [];
function setupJourney() {
  walkers.forEach((w) => { w.scrollTrigger?.kill(); w.kill(); });
  walkers = $$("[data-walk]").map(setupWalk).filter(Boolean);
  ScrollTrigger.sort(); ScrollTrigger.refresh();
}
function setupWalk(sec) {
  const track = $(".track", sec);
  if (!track) return null;
  gsap.set(track, { x: 0 });
  const dist = () => track.scrollWidth - innerWidth;
  const dir = document.documentElement.dir === "rtl" ? 1 : -1;
  const legL = $(".walker .leg-l", sec), legR = $(".walker .leg-r", sec), armL = $(".walker .arm-l", sec), armR = $(".walker .arm-r", sec);
  gsap.set([legL, legR], { svgOrigin: "50 100" }); gsap.set([armL, armR], { svgOrigin: "50 52" });
  const body = $(".walker svg", sec);
  let lastStep = 0;
  const isSocial = sec.classList.contains("social-walk");
  const tween = gsap.to(track, {
    x: () => dir * dist(), ease: "none",
    // runs on every frame of the (smoothed) slide, so names / images keep up after the finger stops
    onUpdate: isSocial ? () => { stickHeads(sec); loadNear(); } : undefined,
    scrollTrigger: {
      trigger: sec, start: "top top", end: () => "+=" + dist(), pin: true, scrub: 0.6, invalidateOnRefresh: true, anticipatePin: 1,
      onUpdate: (st) => {
        loadNear();
        if (jumping) return; // the jump animation owns the figure while it is in the air
        const ph = (st.progress * dist()) / 45; // one stride every ~140px of travel, whatever the section length
        const s = Math.sin(ph);
        gsap.set(legL, { rotate: s * 24 }); gsap.set(legR, { rotate: -s * 24 });
        gsap.set(armL, { rotate: -s * 18 }); gsap.set(armR, { rotate: s * 18 });
        gsap.set(body, { y: Math.abs(Math.cos(ph)) * -5 });
        const step = Math.floor(ph / Math.PI);
        if (step !== lastStep) { lastStep = step; Sfx.step(); }
      },
    },
  });
  const inView = (el, vars, extra = {}) => ({ trigger: el, containerAnimation: tween, start: dir < 0 ? "left 85%" : "right 15%", toggleActions: "play none none reverse", ...extra });
  // signs drop in
  $$(".stop .board, .cat-board", sec).forEach((b) => {
    gsap.from(b, { y: -70, rotate: 10, opacity: 0, ease: "back.out(2)", scrollTrigger: inView(b, {}, { onEnter: () => Sfx.tick() }) });
  });
  // each client: marker ring draws, posts and phones pop up from the ground one by one
  $$(".client-stop", sec).forEach((c) => {
    const ring = $(".marker svg.ring path", c);
    const items = $$(".hang .frame-in", c); // the .hang itself runs the CSS sway, so animate its frame
    const tl = gsap.timeline({ scrollTrigger: inView(c, {}, { onEnter: () => Sfx.scribble() }) });
    if (ring) { const len = ring.getTotalLength(); tl.fromTo(ring, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.7, ease: "power2.inOut" }); }
    // frames drop onto their nails one after another
    if (items.length) tl.from(items, { y: -90, opacity: 0, stagger: 0.05, duration: 0.7, ease: "bounce.out", clearProps: "transform,opacity" }, "<0.1");
  });
  if (sec.classList.contains("social-walk")) socialTween = tween;
  return tween;
}
let jumping = false, socialTween = null;
// true while a walking section fills the screen (its jump / next buttons sit at the bottom)
// keep each client's name + blurb on screen while its wall slides past (they would otherwise leave with the stop's edge)
function stickHeads(sec) {
  const W = innerWidth, m = Math.max(12, W * 0.04), rtl = document.documentElement.dir === "rtl";
  $$(".client-stop", sec).forEach((s) => {
    const r = s.getBoundingClientRect();
    if (r.right < -W || r.left > 2 * W) return;
    const kids = $$(":scope > :not(.wall)", s); if (!kids.length) return;
    const hx = parseFloat(s.style.getPropertyValue("--hx")) || 0;
    let L = Infinity, R = -Infinity;
    kids.forEach((k) => { const b = k.getBoundingClientRect(); if (b.width) { L = Math.min(L, b.left); R = Math.max(R, b.right); } });
    if (L === Infinity) return;
    const nl = L - hx, nr = R - hx; // where the text sits without the shift
    let x = 0;
    if (rtl) { const need = nr - (W - m); if (need > 0) x = Math.min(0, Math.max(-need, r.left + m - nl)); }
    else { const need = m - nl; if (need > 0) x = Math.max(0, Math.min(need, r.right - m - nr)); }
    if (Math.abs(x - hx) > 0.5) s.style.setProperty("--hx", x.toFixed(1) + "px");
  });
}
function walkPinned() { return $$("[data-walk]").some((s) => { const r = s.getBoundingClientRect(); return r.top <= 1 && r.bottom >= innerHeight - 1; }); }

/* ================= wall images: loaded by script, a couple of screens ahead =================
   native loading="lazy" never fires on iPhone Safari inside the sideways-moving track, so the frames stayed empty */
let nearQueued = false;
function loadNear() {
  if (nearQueued) return; nearQueued = true;
  requestAnimationFrame(() => {
    nearQueued = false;
    const W = innerWidth, H = innerHeight;
    $$("[data-walk] .client-stop:not([data-loaded])").forEach((s) => {
      const r = s.getBoundingClientRect();
      // sideways walk: the track runs left in English and right in Arabic, so look a few screens out on both sides
      if (r.right < -4 * W || r.left > 5 * W) return;
      // phones (stacked list): only the clients within a couple of screens above / below
      if (r.top > 3 * H || r.bottom < -2 * H) return;
      s.dataset.loaded = "1";
      $$("img[data-lazy]", s).forEach((img) => { img.src = img.dataset.lazy; img.removeAttribute("data-lazy"); });
    });
  });
}
addEventListener("load", loadNear); addEventListener("resize", loadNear);
// fallback: once the page is idle, quietly fetch the rest so fast jumps never land on empty frames
if (!navigator.connection?.saveData) {
  const mob = innerWidth < 760;
  setTimeout(() => $$("img[data-lazy]").forEach((img, i) => setTimeout(() => { if (img.dataset.lazy) { img.src = img.dataset.lazy; img.removeAttribute("data-lazy"); } }, i * (mob ? 260 : 120))), mob ? 8000 : 12000);
}

/* ================= SOCIAL: jump straight to the next / previous client ================= */
(() => {
  const sec = $(".social-walk"); if (!sec) return;
  const track = $(".track", sec), body = $(".walker svg", sec);
  const legs = $$(".walker .leg-l, .walker .leg-r", sec), arms = $$(".walker .arm-l, .walker .arm-r", sec);
  const btns = $$(".jump", sec);
  // scroll progress (0..1) at which each client's head lands just ahead of the walker
  const targets = () => {
    const st = socialTween?.scrollTrigger; if (!st) return [];
    const W = innerWidth, rtl = document.documentElement.dir === "rtl", sign = rtl ? 1 : -1;
    const dist = st.end - st.start, x = gsap.getProperty(track, "x");
    const want = W < 760 ? 0.05 * W : 0.2 * W;
    return $$(".client-stop", sec).filter((s) => $(".client-head", s)).map((s) => {
      const r = s.getBoundingClientRect();
      const nx = x + (rtl ? (W - want) - r.right : want - r.left);
      return gsap.utils.clamp(0, 1, nx / (sign * dist));
    });
  };
  const now = () => socialTween?.scrollTrigger?.progress ?? 0;
  const pick = (step) => {
    const p = now(), list = targets();
    return step > 0 ? list.find((t) => t > p + 0.0015) : [...list].reverse().find((t) => t < p - 0.0015);
  };
  function hop(dur) {
    jumping = true;
    const up = innerWidth < 760 ? -110 : -160, spin = document.documentElement.dir === "rtl" ? -360 : 360;
    Sfx.whoosh();
    gsap.timeline({ onComplete: () => { gsap.set(body, { rotation: 0 }); jumping = false; } })
      .to(body, { y: 6, scaleY: 0.86, transformOrigin: "50% 100%", duration: 0.14, ease: "power2.out" })           // crouch
      .to(legs, { rotate: (i) => (i ? -38 : 38), duration: 0.14 }, "<")
      .to(arms, { rotate: (i) => (i ? 140 : -140), duration: 0.2 }, "<")                                              // arms up
      .to(body, { y: up, scaleY: 1, rotation: spin, duration: dur / 2, ease: "power2.out" })                          // take off + flip
      .to(legs, { rotate: (i) => (i ? 60 : -60), duration: dur / 2 }, "<")                                           // tuck
      .to(body, { y: 0, duration: dur / 2, ease: "power2.in" })                                                      // fall
      .to(legs, { rotate: 0, duration: dur / 2 }, "<")
      .to(arms, { rotate: 0, duration: dur / 2 }, "<")
      .add(() => Sfx.pop())
      .to(body, { scaleY: 0.82, duration: 0.09, ease: "power2.out" })                                                // land
      .to(body, { scaleY: 1, duration: 0.35, ease: "elastic.out(1.2, 0.4)" });
  }
  function go(step) {
    if (jumping) return;
    const t = pick(step); if (t == null) return;
    const st = socialTween.scrollTrigger, y = st.start + t * (st.end - st.start);
    const dur = 1.3;
    hop(dur + 0.5); // the track trails the scroll a little (scrub), so the figure stays in the air a bit longer
    if (lenis) lenis.scrollTo(y, { duration: dur, easing: (k) => 1 - Math.pow(1 - k, 3), lock: true, force: true });
    else scrollTo({ top: y, behavior: "smooth" });
  }
  btns.forEach((b) => b.addEventListener("click", () => go(+b.dataset.step)));
  // grey out a button when there is no client in that direction
  let raf = 0;
  const refresh = () => { raf = 0; const p = now(), list = targets(); btns.forEach((b) => { b.disabled = +b.dataset.step > 0 ? !list.some((t) => t > p + 0.0015) : !list.some((t) => t < p - 0.0015); }); };
  ScrollTrigger.addEventListener("scrollEnd", refresh);
  ScrollTrigger.addEventListener("refresh", refresh);
  setTimeout(refresh, 800);
})();
/* ================= skip a walking section: jump to whatever comes after it ================= */
$$("[data-walk] .skip").forEach((b) => b.addEventListener("click", () => {
  const sec = b.closest("[data-walk]");
  const wrap = sec.parentElement.classList.contains("pin-spacer") ? sec.parentElement : sec; // GSAP wraps pinned sections
  const next = wrap.nextElementSibling; if (!next) return;
  const y = next.getBoundingClientRect().top + scrollY;
  Sfx.whoosh();
  if (lenis) lenis.scrollTo(y, { duration: 1.6, easing: (k) => 1 - Math.pow(1 - k, 3), force: true });
  else scrollTo({ top: y, behavior: "smooth" });
}));
// set the saved language (and its direction) BEFORE building the walking sections
if (lang !== "en") applyLang(lang);
walkReady = true;
setupJourney();

/* ================= SOCIAL: client tabs, likes ================= */
$$(".client-btn").forEach((btn) => btn.addEventListener("click", () => {
  $$(".client-btn").forEach((b) => b.classList.toggle("active", b === btn));
  $$(".client-panel").forEach((p) => {
    const show = p.dataset.panel === btn.dataset.client; p.hidden = !show;
    if (show) {
      const r = $(".marker svg.ring path", p); r && drawRing(r);
      gsap.fromTo($$(".post", p), { y: 50, opacity: 0, rotate: () => gsap.utils.random(-8, 8) }, { y: 0, opacity: 1, rotate: (i, el) => getComputedStyle(el).getPropertyValue("--r") || 0, stagger: 0.05, duration: 0.6, ease: "back.out(1.4)" });
    }
  });
  ScrollTrigger.refresh();
}));
$$(".post .like").forEach((b) => b.addEventListener("click", (e) => {
  e.stopPropagation();
  b.closest(".post").classList.toggle("liked");
}));
// double-tap/double-click to like, like Instagram
$$(".post").forEach((p) => p.addEventListener("dblclick", (e) => { e.preventDefault(); $(".like", p).click(); }));

/* ================= CAROUSEL VIEWER (project pages) ================= */
$$(".car-phone").forEach((ph) => {
  const track = $(".car-track", ph), dots = $$(".car-ctrl .dots i", ph), N = dots.length;
  // go to an exact slide (quick double taps never get lost mid-animation, in both reading directions)
  let cur = 0, moving = 0;
  const paint = (i) => dots.forEach((d, k) => d.classList.toggle("on", k === i));
  const go = (d) => {
    cur = Math.max(0, Math.min(N - 1, cur + d)); paint(cur);
    const sign = document.documentElement.dir === "rtl" ? -1 : 1;
    clearTimeout(moving); moving = setTimeout(() => (moving = 0), 700);
    track.scrollTo({ left: sign * cur * track.clientWidth, behavior: "smooth" }); Sfx.flip();
  };
  $(".prev", ph).addEventListener("click", () => go(-1));
  $(".next", ph).addEventListener("click", () => go(1));
  track.addEventListener("scroll", () => { if (moving) return; cur = Math.round(Math.abs(track.scrollLeft) / track.clientWidth); paint(cur); }, { passive: true });
});

/* ================= BRAND CASES ================= */
$$(".bx").forEach((bx) => {
  // hero: logo lands, stripes slide in, parallax while leaving
  const hero = $(".bx-hero", bx), logo = $(".bx-logo", bx);
  gsap.from(logo, { scale: 0.6, rotate: -6, opacity: 0, duration: 1.1, ease: "back.out(1.7)", scrollTrigger: { trigger: hero, start: "top 60%", once: true, onEnter: () => Sfx.whoosh() } });
  gsap.to(logo, { yPercent: -18, ease: "none", scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: true } });
  // idea: doodle notes draw themselves
  const an = $(".bx-anatomy", bx);
  if (an) ScrollTrigger.create({ trigger: an, start: "top 70%", once: true, onEnter: () => { an.classList.add("on"); Sfx.scribble(); } });
  // palette: swatches rise, click copies the hex
  gsap.from($$(".bx-sw", bx), { y: 80, opacity: 0, stagger: 0.08, duration: 0.7, ease: "back.out(1.5)", scrollTrigger: { trigger: $(".bx-swatches", bx), start: "top 85%", once: true } });
  $$(".bx-sw", bx).forEach((sw) => sw.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(sw.dataset.hex); } catch {}
    const hx = $(".hx", sw), old = sw.dataset.hex;
    hx.textContent = `${I[lang]["bx.copied"]} ✓`; setTimeout(() => (hx.textContent = old), 1200);
  }));
  // applications: drag to scroll (mouse), wheel scrolls it sideways while hovered
  const strip = $(".bx-strip", bx);
  if (strip) {
    let down = false, sx = 0, sl = 0, moved = false;
    strip.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") return; down = true; moved = false; sx = e.clientX; sl = strip.scrollLeft; strip.classList.add("dragging"); });
    addEventListener("pointermove", (e) => { if (!down) return; const dx = e.clientX - sx; if (Math.abs(dx) > 4) moved = true; strip.scrollLeft = sl - dx; });
    addEventListener("pointerup", () => { if (!down) return; down = false; strip.classList.remove("dragging"); });
    strip.addEventListener("click", (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
    gsap.from($$(".bx-app", strip), { x: 120, opacity: 0, stagger: 0.08, duration: 0.8, ease: "power3.out", scrollTrigger: { trigger: strip, start: "top 85%", once: true } });
  }
});

/* ================= UI: hover scroll speed by page length ================= */
$$(".browser").forEach((b) => {
  const img = $(".screen img", b), screen = $(".screen", b);
  const set = () => { const travel = Math.max(0, img.offsetHeight - screen.offsetHeight); b.style.setProperty("--to", `-${travel}px`); b.style.setProperty("--dur", `${Math.max(3, travel / 260)}s`); };
  img.complete ? set() : img.addEventListener("load", set); addEventListener("resize", set);
  screen.setAttribute("data-lenis-prevent", ""); // touch: the screen scrolls on its own (no hover on phones)
});

/* ================= PRINT + COMPANY PROFILES: shelf + interactive flipbook (one per section) ================= */
$$(".books-data").forEach((dataEl) => {
  const root = dataEl.closest("section"), stage = $(".flip-stage", root);
  if (!stage) return;
  const inLibrary = root.classList.contains("lib-sec"); // the library shows the preview beside the shelves
  const books = JSON.parse(dataEl.textContent);
  const wrap = stage.closest(".flip-wrap"), count = $(".count", wrap), ctrl = $(".flip-ctrl", wrap);
  const [prevBtn, nextBtn] = $$("[data-flip]", wrap);
  let pf = null, cur = null;

  function pageEl(p, rtl, N) {
    const d = document.createElement("div");
    d.className = "page";
    d.innerHTML = `<img src="${p.src}" alt="" draggable="false">`;
    p.links.forEach((l) => {
      const a = document.createElement(l.uri ? "a" : "button");
      a.className = "hot";
      a.style.cssText = `left:${l.box[0]}%;top:${l.box[1]}%;width:${l.box[2]}%;height:${l.box[3]}%`;
      if (l.uri) { a.href = l.uri; a.target = "_blank"; a.rel = "noopener"; a.title = l.uri; }
      else { a.type = "button"; a.dataset.goto = l.page; a.title = `→ ${l.page + 1}`; }
      d.appendChild(a);
    });
    return d;
  }

  function open(slug) {
    const b = books.find((x) => x.slug === slug) || books[0];
    cur = b;
    const N = b.pages.length, rtl = !!b.rtl;
    // page-flip rebuilds its own DOM, so start from a fresh container each time
    if (pf) { try { pf.destroy(); } catch {} }
    stage.innerHTML = "";
    const host = document.createElement("div"); stage.appendChild(host);
    const pages = (rtl ? [...b.pages].reverse() : b.pages).map((p) => pageEl(p, rtl, N));
    pages.forEach((p) => host.appendChild(p));
    const p0 = b.pages[0];
    pf = new PageFlip(host, {
      width: p0.w, height: p0.h, size: "stretch", minWidth: 260, maxWidth: p0.w >= p0.h ? 1000 : 640, minHeight: 200, maxHeight: 1400,
      showCover: true, maxShadowOpacity: 0.4, mobileScrollSupport: false, usePortrait: true, flippingTime: 800, clickEventForward: true,
    });
    pf.loadFromHTML(pages);
    const label = (i) => `${rtl ? N - i : i + 1} / ${N}`;
    if (rtl) pf.turnToPage(N - 1);
    count.textContent = label(rtl ? N - 1 : 0);
    pf.on("flip", (e) => { count.textContent = label(e.data); Sfx.flip(); });
    // arrows: "next" = read forward (leftwards in an Arabic book)
    prevBtn.textContent = rtl ? "→" : "←"; nextBtn.textContent = rtl ? "←" : "→";
    ctrl.style.flexDirection = rtl ? "row-reverse" : "row";
    // internal links (table of contents) flip to their page
    host.addEventListener("click", (e) => {
      const g = e.target.closest("[data-goto]"); if (!g) return;
      e.preventDefault(); e.stopPropagation();
      const t = +g.dataset.goto; pf.flip(rtl ? N - 1 - t : t);
    }, true);
    // show the hotspots briefly so people know the file is clickable
    if (b.interactive) { stage.classList.remove("pulse"); void stage.offsetWidth; stage.classList.add("pulse"); }
    // header
    const nm = $(".bk-name", wrap), tg = $(".bk-tag", wrap);
    nm.dataset.en = b.name; nm.dataset.ar = b.nameAr; nm.textContent = lang === "ar" ? b.nameAr : b.name;
    tg.dataset.en = "· " + b.tag; tg.dataset.ar = "· " + b.tagAr; tg.textContent = lang === "ar" ? tg.dataset.ar : tg.dataset.en;
    $$(".book", root).forEach((x) => x.classList.toggle("active", x.dataset.book === b.slug));
    ScrollTrigger.refresh();
  }
  prevBtn.addEventListener("click", () => { if (!pf) return; cur.rtl ? pf.flipNext() : pf.flipPrev(); });
  nextBtn.addEventListener("click", () => { if (!pf) return; cur.rtl ? pf.flipPrev() : pf.flipNext(); });
  $$(".book", root).forEach((bt) => bt.addEventListener("click", () => {
    open(bt.dataset.book);
    // print: the book opens below the shelf; library: beside it (only phones stack them)
    if (!inLibrary || innerWidth < 900) wrap.scrollIntoView({ behavior: "smooth", block: "center" });
  }));
  open(books[0].slug);
});
/* ================= LIGHTBOX ================= */
const lb = $(".lb"), lbImg = $(".lb img");
let group = [], idx = 0;
function openLB(list, i) { group = list; idx = i; lbImg.src = group[idx]; lb.classList.add("open"); lenis?.stop(); Sfx.whoosh(); gsap.fromTo(".lb .frame", { scale: 0.92, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.4, ease: "back.out(1.6)" }); }
function closeLB() { lb.classList.remove("open"); lenis?.start(); }
function step(n) { idx = (idx + n + group.length) % group.length; lbImg.src = group[idx]; Sfx.flip(); $(".lb .frame").scrollTop = 0; }
document.addEventListener("click", (e) => {
  const it = e.target.closest("[data-lb]"); if (!it || e.target.closest(".like")) return;
  // each design once (carousel slides sit both in the phone viewer and in the strip)
  const list = [...new Set($$(`[data-lb="${it.dataset.lb}"]`).map((x) => x.dataset.src))];
  openLB(list, list.indexOf(it.dataset.src));
});
// phones: swipe sideways for the next / previous design, swipe down to close
(() => {
  let x0 = 0, y0 = 0, t0 = 0;
  lb.addEventListener("touchstart", (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
  lb.addEventListener("touchend", (e) => {
    if (e.touches.length) return; // pinch zoom
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Date.now() - t0 > 800) return;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) step((dx < 0) === (document.documentElement.dir !== "rtl") ? 1 : -1);
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.3 && !$(".lb .frame").scrollTop) closeLB();
  }, { passive: true });
})();
$(".lb .close").addEventListener("click", closeLB);
// arrows follow the reading direction: in Arabic the left arrow goes forward
const rtlNow = () => document.documentElement.dir === "rtl";
$(".lb .prev").addEventListener("click", () => step(rtlNow() ? 1 : -1));
$(".lb .next").addEventListener("click", () => step(rtlNow() ? -1 : 1));
lb.addEventListener("click", (e) => { if (e.target === lb) closeLB(); });
addEventListener("keydown", (e) => { if (!lb.classList.contains("open")) return; if (e.key === "Escape") closeLB(); if (e.key === "ArrowRight") step(rtlNow() ? -1 : 1); if (e.key === "ArrowLeft") step(rtlNow() ? 1 : -1); });

/* ================= EVENT COUNTS for /admin/insights (no cookies, no personal data) ================= */
const track = (e) => { if (EDIT) return; try { navigator.sendBeacon?.("/api/track", e); } catch {} };
document.addEventListener("click", (ev) => {
  const a = ev.target.closest("a[download], .jump.next, .collab-act .cta, .see-all, a[href*='wa.me']");
  if (!a) return;
  if (a.matches("a[href*='wa.me']")) track("whatsapp");
  else if (a.matches("a[download]")) track(/cv/i.test(a.getAttribute("href")) ? "cv_download" : "pdf_download");
  else if (a.matches(".jump.next")) track("next_client");
  else if (a.matches(".collab-act .cta")) track("popup_cta");
  else if (a.matches(".see-all")) track("client_page");
});

/* ================= DOWNLOADS menu (phones) ================= */
(() => {
  const box = $(".dl-m"), btn = $("#dl-btn"); if (!box || !btn) return;
  const set = (on) => { box.classList.toggle("open", on); btn.setAttribute("aria-expanded", on); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); set(!box.classList.contains("open")); Sfx.tick(); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".dl-m")) set(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
})();

/* ================= "Let's work together" pop-up =================
   first after 25s, then again 3 min after each close; max 3 times per visit; never again once they click "let's talk" */
(() => {
  const pop = $(".collab"); if (!pop || EDIT) return;
  const P = window.__POPUP || {}; // timings come from the dashboard (Settings → Popup)
  if (P.enabled === false) return;
  const FIRST = (P.first_seconds ?? 25) * 1000, AGAIN = (P.again_minutes ?? 3) * 60000, LATER = (P.later_minutes ?? 5) * 60000, MAX = P.max_per_visit ?? 3;
  const ss = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} } };
  let shown = +(ss.get("collab-n") || 0), timer;
  const done = () => ss.get("collab-done") === "1" || shown >= MAX;
  const busy = () => $(".lb")?.classList.contains("open") || document.hidden || walkPinned();
  // walking into a pinned section while it is open: step aside and come back a bit later
  addEventListener("scroll", () => { if (pop.classList.contains("show") && walkPinned()) hide(60000); }, { passive: true });
  const schedule = (ms) => { clearTimeout(timer); if (!done()) timer = setTimeout(show, ms); };
  function show() {
    if (done()) return;
    if (busy()) return schedule(10000);
    shown++; ss.set("collab-n", shown);
    pop.classList.add("show"); pop.setAttribute("aria-hidden", "false"); Sfx.pop();
    // phones: the card steps aside on its own after a while (unless they are touching it)
    if (innerWidth < 760) { let touched = false; pop.addEventListener("pointerdown", () => (touched = true), { once: true }); setTimeout(() => { if (!touched && pop.classList.contains("show")) hide(AGAIN); }, 15000); }
  }
  function hide(next) { pop.classList.remove("show"); pop.setAttribute("aria-hidden", "true"); if (next) schedule(next); }
  $(".collab-x", pop).addEventListener("click", () => hide(AGAIN));
  $(".collab-later", pop).addEventListener("click", () => hide(LATER));
  $$(".collab-act a", pop).forEach((a) => a.addEventListener("click", () => { ss.set("collab-done", "1"); hide(); }));
  addEventListener("keydown", (e) => { if (e.key === "Escape" && pop.classList.contains("show")) hide(AGAIN); });
  schedule(FIRST);
  window.__collab = show; // handy for testing from the console
})();

/* ================= NAV active state ================= */
$$("section[id]").forEach((s) => ScrollTrigger.create({ trigger: s, start: "top 50%", end: "bottom 50%", onToggle: (st) => { if (st.isActive) $$(".topbar nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#" + s.id)); } }));
ScrollTrigger.refresh();

/* ================= MENUS SHOWCASE ================= */
(() => {
  const box = $(".menu-show"); if (!box) return;
  const imgs = $$(".ms-book", box), th = $$(".ms-thumbs button", box), cap = $(".ms-cap", box);
  let i = 0, timer;
  const show = (n) => {
    i = (n + imgs.length) % imgs.length;
    imgs.forEach((im, k) => im.classList.toggle("on", k === i));
    th.forEach((b, k) => b.classList.toggle("on", k === i));
    const l = window.__site?.lang || document.documentElement.lang || "en";
    cap.dataset.en = th[i].dataset.cen; cap.dataset.ar = th[i].dataset.car;
    cap.textContent = l === "ar" ? th[i].dataset.car : th[i].dataset.cen;
  };
  const play = () => { clearInterval(timer); if (!reduced) timer = setInterval(() => show(i + 1), 4500); };
  th.forEach((b, k) => b.addEventListener("click", () => { show(k); play(); }));
  box.addEventListener("mouseenter", () => clearInterval(timer));
  box.addEventListener("mouseleave", play);
  ScrollTrigger.create({ trigger: box, start: "top 80%", end: "bottom top", onToggle: (s) => (s.isActive ? play() : clearInterval(timer)) });
  show(0);
})();

/* ================= BRANDING: next client / skip section ================= */
(() => {
  const sec = $("#branding"), nav = $(".bx-nav"); if (!sec || !nav) return;
  const cases = $$("#branding > article"), next = $(".bx-next", nav), skip = $(".bx-skip", nav), who = $(".who", next);
  const after = sec.nextElementSibling; // the Print divider
  // images lazy-load on the way and grow the page, so re-aim when the scroll lands (up to 3 times)
  const go = (el, tries = 0) => {
    const off = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--topbar")) || 60;
    const y = el.getBoundingClientRect().top + scrollY - off;
    const again = () => { if (tries < 3 && Math.abs(el.getBoundingClientRect().top - off) > 24) go(el, tries + 1); };
    if (lenis) lenis.scrollTo(y, { duration: tries ? 0.5 : 1.2, easing: (k) => 1 - Math.pow(1 - k, 3), force: true, onComplete: () => setTimeout(again, 120) });
    else { scrollTo({ top: y, behavior: "smooth" }); setTimeout(again, 900); }
  };
  const current = () => { let i = 0; cases.forEach((c, k) => { if (c.getBoundingClientRect().top <= innerHeight * 0.45) i = k; }); return i; };
  const update = () => {
    const r = sec.getBoundingClientRect();
    const inside = r.top < innerHeight * 0.5 && r.bottom > innerHeight * 0.6;
    nav.classList.toggle("show", inside && !EDIT);
    if (!inside) return;
    const n = cases[current() + 1];
    next.hidden = !n;
    if (n) { const l = window.__site?.lang || "en"; who.textContent = "· " + (l === "ar" ? n.dataset.nar : n.dataset.nen); }
  };
  next.addEventListener("click", () => { const n = cases[current() + 1]; if (n) go(n); });
  skip.addEventListener("click", () => after && go(after));
  addEventListener("scroll", update, { passive: true });
  update();
})();

/* ================= SOCIAL: category chips jump into the walk ================= */
(() => {
  const chips = $$(".cat-chips button"), sec = $(".social-walk"); if (!chips.length || !sec) return;
  chips.forEach((b) => b.addEventListener("click", () => {
    const stop = $$(".cat-stop", sec)[+b.dataset.cat]; if (!stop) return;
    const st = socialTween?.scrollTrigger;
    if (!st) { stop.scrollIntoView({ behavior: "smooth" }); return; }
    // same maths as the client jumps: where the track must be for this board to sit near the walker
    const track = $(".track", sec), W = innerWidth, rtl = document.documentElement.dir === "rtl", sign = rtl ? 1 : -1;
    const dist = st.end - st.start, x = gsap.getProperty(track, "x"), want = W < 760 ? 0.1 * W : 0.3 * W, r = stop.getBoundingClientRect();
    const nx = x + (rtl ? (W - want) - r.right : want - r.left);
    const y = st.start + gsap.utils.clamp(0, 1, nx / (sign * dist)) * dist + 2;
    if (lenis) lenis.scrollTo(y, { duration: 1.4, easing: (k) => 1 - Math.pow(1 - k, 3), force: true });
    else scrollTo({ top: y, behavior: "smooth" });
  }));
})();
