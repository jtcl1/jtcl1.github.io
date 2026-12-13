/* JtcL1 Studio — click-to-edit visual editor for the portfolio.
 *
 * How it works
 *  - The live site is loaded in an iframe with ?jt-edit=1 (same origin, so we can reach into its DOM).
 *  - Every editable element on the site carries a marker (see src/data/cms-attr.js):
 *      data-cms="file|path|enField|arField"   text stored in src/cms/<file>.json
 *      data-i18n / data-i18n-html="key"       text stored in src/cms/texts.json
 *      data-cms-item="file|path.<index>"      an item in a list (move / duplicate / delete)
 *      data-cms-img="file|path|field"         an image path
 *  - Edits change an in-memory copy of src/cms/*.json and update the preview right away.
 *  - Design changes go to src/cms/styles.json (CSS rules per element / per type, for all screens, desktop or mobile).
 *  - "Publish" writes one commit to GitHub (JSON + uploaded images); GitHub Actions rebuilds the site.
 */
(() => {
  "use strict";
  const OWNER = "jtcl1", REPO = "jtcl1.github.io", BRANCH = "main", API = "https://api.github.com";
  const FILES = ["texts", "journey", "social", "brands", "print", "ui", "settings", "links", "styles"];
  const Q = new URLSearchParams(location.search);
  const DRY = Q.has("dry"); // test mode: everything works, but "publish" only shows what would be saved

  /* ---------------- small helpers ---------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "html") el.innerHTML = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k === "value") el.value = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
    return el;
  };
  const ic = (n) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "i"); s.innerHTML = `<use href="#i-${n}"/>`; return s; };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const getAt = (o, p) => (p ? String(p).split(".") : []).reduce((a, k) => (a == null ? a : a[k]), o);
  const esc = (v) => String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const frame = () => $("#frame");
  const doc = () => { try { return frame().contentDocument; } catch { return null; } };
  const win = () => { try { return frame().contentWindow; } catch { return null; } };

  /* ---------------- state ---------------- */
  const S = {
    token: "", files: {}, orig: {}, baseSha: "",
    uploads: new Map(), blobUrls: new Map(),
    undo: [], redo: [], structLog: [],
    sel: null, hover: null, editing: null,
    device: "desktop", lang: "ar", mode: "edit", page: "/",
    tab: "content", panel: null, scope: "self", bucket: "rules",
    deploying: false, frameReady: false,
    rev: 0, savedRev: 0, liveAt: null, liveFail: false, // save / live status
  };

  /* ---------------- drafts (IndexedDB: survives refresh / closing the tab) ---------------- */
  const idb = (() => {
    let dbp;
    const open = () => (dbp ||= new Promise((res, rej) => { const r = indexedDB.open("jt-studio", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction("kv", mode); const out = fn(t.objectStore("kv")); t.oncomplete = () => res(out?.result); t.onerror = () => rej(t.error); }); };
    return { get: (k) => tx("readonly", (s) => s.get(k)), set: (k, v) => tx("readwrite", (s) => s.put(v, k)), del: (k) => tx("readwrite", (s) => s.delete(k)) };
  })();
  function touch() { S.rev++; autosave(); }
  async function saveDraft(loud) {
    const files = changedFiles(), ups = usedUploads();
    const rev = S.rev;
    try {
      if (!files.length && !ups.length && !S.structLog.length) await idb.del("draft");
      else await idb.set("draft", {
        v: 1, base: S.baseSha, at: Date.now(),
        files: Object.fromEntries(files.map((f) => [f, S.files[f]])),
        log: S.structLog.map(({ t, file, arr, i, j, from, blank, item, nodes }) => ({ t, file, arr, i, j, from, blank, item, hadNodes: !!nodes })),
        uploads: ups,
      });
      S.savedRev = rev; updateChanges();
      if (loud) toast(files.length || ups.length ? "اتحفظ ✓ — لسه مش ظاهر للناس، اضغط «نشر» لما تخلص" : "اتحفظ ✓ مفيش تغييرات جديدة", "ok", 3500);
    } catch (e) { console.error(e); if (loud) toast("تعذر الحفظ في المتصفح: " + e.message, "err", 6000); }
  }
  const autosave = debounce(() => saveDraft(false), 1500);
  async function restoreDraft() {
    let d; try { d = await idb.get("draft"); } catch { return; }
    if (!d || (!Object.keys(d.files || {}).length && !(d.uploads || []).length)) return;
    const when = new Date(d.at).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" });
    const ok = await dialog({ title: "عندك تعديلات محفوظة ما اتنشرتش", body: `آخر حفظ: ${when}. تحب تكمل عليها؟`, ok: "كمّل التعديلات", cancel: "ابدأ من جديد" });
    if (!ok) { await idb.del("draft"); return; }
    for (const [f, obj] of Object.entries(d.files || {})) S.files[f] = obj;
    S.structLog = (d.log || []).map((o) => ({ ...o, nodes: o.hadNodes ? [] : undefined }));
    for (const [p, b] of d.uploads || []) addUpload(p, b);
    S.rev = S.savedRev = 1;
    if (d.base !== S.baseSha) toast("تنبيه: الموقع اتعدل من مكان تاني بعد الحفظ ده. راجع المعاينة قبل النشر.", "", 7000);
  }

  /* ---------------- labels ---------------- */
  const KIND = {
    client: "عميل", cat: "قسم أعمال", post: "منشور", story: "ستوري", carousel: "كاروسيل", stop: "محطة في المسيرة",
    brand: "هوية بصرية", note: "ملاحظة على اللوجو", color: "لون", version: "نسخة لوجو", app: "تطبيق للهوية",
    stat: "رقم", photo: "صورة", link: "رابط", book: "مطبوعة", site: "موقع UI",
  };
  const ARR_LABEL = { feed: "المنشورات", stories: "الستوريز", versions: "نسخ اللوجو", apps: "التطبيقات", photos: "الصور", slides: "شرائح الكاروسيل", clients: "العملاء", stops: "المحطات" };
  const IMG_LISTS = new Set(["feed", "stories", "versions", "apps", "photos", "slides"]);
  const TAGS = { SECTION: "قسم من الصفحة", H1: "عنوان", H2: "عنوان", H3: "عنوان", H4: "عنوان", P: "فقرة", IMG: "صورة", A: "رابط / زر", BUTTON: "زر", FIGURE: "إطار", HEADER: "الشريط العلوي", FOOTER: "التذييل", NAV: "القائمة", SPAN: "نص", SMALL: "نص صغير", ARTICLE: "مجموعة", UL: "قائمة", OL: "قائمة", LI: "عنصر قائمة" };
  const FIELD_LABEL = {
    url: "الرابط", href: "الرابط", icon: "الأيقونة", highlight: "زر مميز", enabled: "ظاهر", slug: "المعرّف في الرابط (slug)", hex: "كود اللون",
    n: "الرقم", x: "مكان النقطة X %", y: "مكان النقطة Y %", lx: "مكان الكلام X %", ly: "مكان الكلام Y %", align: "اتجاه الكلام",
    year: "السنة", now: "الوظيفة الحالية", rtl: "كتاب عربي (يُقلب من اليمين)", hero: "لون خلفية الغلاف", ink: "لون النص على الغلاف", uri: "رابط",
  };
  const ICONS = ["globe", "download", "file", "linkedin", "whatsapp", "mail", "behance", "instagram", "x", "tiktok", "youtube", "snapchat", "phone", "link"];

  /* ---------------- toasts & dialogs ---------------- */
  function toast(msg, type = "", ms = 3200, action) {
    const t = h("div", { class: `toast ${type}` }, msg, action ? h("button", { onclick: () => { action.fn(); t.remove(); } }, action.label) : null);
    $("#toasts").append(t); if (ms) setTimeout(() => t.remove(), ms); return t;
  }
  function dialog({ title, body, ok = "تأكيد", cancel = "إلغاء", danger = false }) {
    return new Promise((res) => {
      const close = (v) => { veil.remove(); res(v); };
      const veil = h("div", { class: "veil", onclick: (e) => e.target === veil && close(false) },
        h("div", { class: "dlg" }, h("h3", {}, title), typeof body === "string" ? h("p", {}, body) : body,
          h("div", { class: "acts" },
            cancel ? h("button", { class: "btn", onclick: () => close(false) }, cancel) : null,
            h("button", { class: `btn ${danger ? "danger" : "primary"}`, onclick: () => close(true) }, ok))));
      document.body.append(veil);
    });
  }

  /* ---------------- GitHub ---------------- */
  async function gh(path, opts = {}) {
    const r = await fetch(API + path, {
      ...opts, cache: "no-store",
      headers: { Accept: "application/vnd.github+json", ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}), ...(opts.body ? { "Content-Type": "application/json" } : {}) },
    });
    if (!r.ok) { const t = await r.text().catch(() => ""); const e = new Error(`GitHub ${r.status} ${t.slice(0, 160)}`); e.status = r.status; throw e; }
    return r.status === 204 ? null : r.json();
  }
  async function readFile(f, ref) {
    const url = S.token
      ? `${API}/repos/${OWNER}/${REPO}/contents/src/cms/${f}.json?ref=${ref}`
      : `https://raw.githubusercontent.com/${OWNER}/${REPO}/${ref}/src/cms/${f}.json`;
    const r = await fetch(url, { cache: "no-store", headers: S.token ? { Accept: "application/vnd.github.raw+json", Authorization: `Bearer ${S.token}` } : {} });
    if (r.status === 404) return null;
    if (!r.ok) { const e = new Error(`GitHub ${r.status}`); e.status = r.status; throw e; }
    return r.text();
  }
  const defaultFile = (f) => (f === "styles" ? { theme: {}, rules: {}, desktop: {}, mobile: {} } : {});
  async function headSha() {
    if (S.token) return (await gh(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`)).object.sha;
    const r = await fetch(`${API}/repos/${OWNER}/${REPO}/commits/${BRANCH}`, { cache: "no-store" }); return (await r.json()).sha;
  }
  async function loadAll() {
    S.baseSha = await headSha();
    const texts = await Promise.all(FILES.map((f) => readFile(f, S.baseSha)));
    FILES.forEach((f, i) => {
      const obj = texts[i] ? JSON.parse(texts[i]) : defaultFile(f);
      if (f === "styles") for (const k of ["theme", "rules", "desktop", "mobile"]) obj[k] ||= {};
      S.files[f] = obj; S.orig[f] = JSON.stringify(obj);
    });
  }
  const changedFiles = () => FILES.filter((f) => JSON.stringify(S.files[f]) !== S.orig[f]);
  const usedUploads = () => { const all = FILES.map((f) => JSON.stringify(S.files[f])).join(""); return [...S.uploads].filter(([p]) => all.includes(p)); };

  /* ---------------- history ---------------- */
  function pushHist(e) { S.undo.push(e); S.redo.length = 0; touch(); updateChanges(); }
  function doUndo() { const e = S.undo.pop(); if (!e) return; e.undo(); S.redo.push(e); touch(); afterChange(); toast(`تراجع: ${e.label}`, "", 1400); }
  function doRedo() { const e = S.redo.pop(); if (!e) return; e.redo(); S.undo.push(e); touch(); afterChange(); }
  function afterChange() { if (S.sel && !S.sel.isConnected) S.sel = null; updateChanges(); renderInspector(); }
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? "من لحظات" : s < 3600 ? `من ${Math.round(s / 60)} دقيقة` : s < 86400 ? `من ${Math.round(s / 3600)} ساعة` : new Date(t).toLocaleDateString("ar-EG"); };
  function updateChanges() {
    const dirty = changedFiles().length > 0 || usedUploads().length > 0;
    const unsaved = dirty && S.rev !== S.savedRev;
    const c = $("#changes");
    const [cls, txt, tip] = S.deploying ? ["busy", "جارٍ تحديث الموقع…", "التغييرات اتحفظت على GitHub والموقع بيتبني دلوقتي (حوالي دقيقة)."]
      : unsaved ? ["unsaved", "تغييرات غير محفوظة", "اضغط «حفظ» أو استنى ثانية — بيتحفظ لوحده."]
      : dirty ? ["saved", "محفوظ · لسه مش لايف", "محفوظ في المتصفح ده. اضغط «نشر» علشان يظهر على الموقع للناس."]
      : S.liveFail ? ["fail", "آخر نشر ما اكتملش", "افتح GitHub › Actions لمعرفة السبب."]
      : ["live", S.liveAt ? `لايف ✓ · ${ago(S.liveAt)}` : "لايف ✓", "كل التعديلات ظاهرة على الموقع."];
    c.className = `status ${cls}`; c.lastElementChild.textContent = DRY ? `${txt} (تجربة)` : txt; c.title = tip;
    $("#publish").disabled = !dirty || S.deploying; $("#save").disabled = !unsaved;
    $("#undo").disabled = !S.undo.length; $("#redo").disabled = !S.redo.length;
  }
  setInterval(() => S.liveAt && updateChanges(), 60000);
  async function checkLive() {
    try {
      const r = await (await fetch(`${API}/repos/${OWNER}/${REPO}/actions/runs?branch=${BRANCH}&per_page=1`, { cache: "no-store" })).json();
      const run = r.workflow_runs?.[0]; if (!run) return;
      if (run.status !== "completed") { S.deploying = true; updateChanges(); const ok = await waitDeploy(run.head_sha); S.deploying = false; S.liveFail = !ok; S.liveAt = Date.now(); }
      else { S.liveFail = run.conclusion !== "success"; S.liveAt = new Date(run.updated_at).getTime(); }
      updateChanges();
    } catch {}
  }

  /* ---------------- text bindings ---------------- */
  function textBinding(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.dataset.cms) { const [file, path, en, ar] = el.dataset.cms.split("|"); return { k: "cms", raw: el.dataset.cms, file, path, en, ar }; }
    if (el.dataset.i18n) return { k: "i18n", key: el.dataset.i18n, html: false };
    if (el.dataset.i18nHtml) return { k: "i18n", key: el.dataset.i18nHtml, html: true };
    return null;
  }
  const bKey = (b) => (b.k === "cms" ? "c:" + b.raw : "t:" + b.key);
  const textRow = (key) => (S.files.texts.texts ||= []).find((r) => r.key === key);
  const field = (b, lang) => (lang === "ar" && b.ar ? b.ar : b.en);
  function readText(b, lang) {
    if (b.k === "i18n") { const r = textRow(b.key); return r ? (lang === "ar" ? r.ar ?? "" : r.en ?? "") : ""; }
    const o = getAt(S.files[b.file], b.path); return o ? (o[field(b, lang)] ?? "") : "";
  }
  function writeText(b, lang, v) {
    if (b.k === "i18n") { let r = textRow(b.key); if (!r) S.files.texts.texts.push((r = { key: b.key, en: "", ar: "" })); r[lang] = v; }
    else { const o = getAt(S.files[b.file], b.path); if (!o) return; o[field(b, lang)] = typeof o[field(b, lang)] === "number" && v !== "" && !isNaN(v) ? +v : v; }
    domText(b);
  }
  function sameEls(b) {
    const d = doc(); if (!d) return [];
    if (b.k === "cms") return $$(`[data-cms="${esc(b.raw)}"]`, d);
    return $$(b.html ? `[data-i18n-html="${esc(b.key)}"]` : `[data-i18n="${esc(b.key)}"]`, d);
  }
  function domText(b, skipApply) {
    const w = win();
    if (b.k === "i18n" && w?.__I18N) { const r = textRow(b.key) || {}; w.__I18N.en[b.key] = r.en ?? ""; w.__I18N.ar[b.key] = r.ar || r.en || ""; }
    for (const el of sameEls(b)) {
      let v;
      if (b.k === "cms") {
        const en = String(readText(b, "en")), ar = b.ar ? String(readText(b, "ar")) : en;
        if (el.hasAttribute("data-en")) { el.dataset.en = en; el.dataset.ar = ar || en; }
        v = S.lang === "ar" ? ar || en : en;
      } else { const r = textRow(b.key) || {}; v = S.lang === "ar" ? r.ar || r.en || "" : r.en || ""; }
      if (el === S.editing || skipApply) continue;
      if (b.html) { if (el.innerHTML !== v) el.innerHTML = v; } else if (el.textContent !== v) el.textContent = v;
    }
  }

  /* ---------------- image bindings ---------------- */
  function imgBinding(el) {
    const v = el?.dataset?.cmsImg; if (!v) return null;
    const [file, path, f] = v.split("|"); return { raw: v, file, path, field: f || "src" };
  }
  const readImg = (b) => { const o = getAt(S.files[b.file], b.path); return o ? o[b.field] || "" : ""; };
  const shown = (src) => S.blobUrls.get(src) || src;
  function domImg(b, onlyIfChanged) {
    const d = doc(); if (!d) return; const src = readImg(b);
    for (const el of $$(`[data-cms-img="${esc(b.raw)}"]`, d)) {
      const imgs = el.tagName === "IMG" ? [el] : $$("img", el);
      const cur = el.dataset.src || imgs[0]?.getAttribute("src") || imgs[0]?.dataset.lazy || "";
      if (onlyIfChanged && cur === src && !S.blobUrls.has(src)) continue;
      if (el.dataset.src !== undefined) el.dataset.src = src;
      imgs.slice(0, 1).forEach((im) => { im.removeAttribute("data-lazy"); im.removeAttribute("srcset"); im.style.visibility = ""; if (im.getAttribute("src") !== shown(src)) im.src = shown(src); });
    }
  }
  function applyAllValues() {
    const d = doc(), w = win(); if (!d) return;
    const seen = new Set();
    for (const el of $$("[data-cms]", d)) { const b = textBinding(el); if (seen.has(b.raw)) continue; seen.add(b.raw); domText(b); }
    if (w?.__I18N) for (const r of S.files.texts.texts || []) { w.__I18N.en[r.key] = r.en ?? ""; w.__I18N.ar[r.key] = r.ar || r.en || ""; }
    // single-field texts (no data-en) are not handled by the site's language switch
    for (const el of $$("[data-cms]:not([data-en])", d)) { const b = textBinding(el); const v = String(readText(b, "en")); if (el !== S.editing && el.textContent !== v) el.textContent = v; }
    const seenI = new Set();
    for (const el of $$("[data-cms-img]", d)) { if (seenI.has(el.dataset.cmsImg)) continue; seenI.add(el.dataset.cmsImg); domImg(imgBinding(el), true); }
  }

  /* ---------------- list items ---------------- */
  function itemOf(el) {
    const it = el?.closest?.("[data-cms-item]"); if (!it) return null;
    const [file, path] = it.dataset.cmsItem.split("|"); const parts = path.split("."); const idx = +parts.pop();
    return { el: it, file, path, arr: parts.join("."), idx, kind: it.dataset.kind };
  }
  const arrOf = (file, arr) => getAt(S.files[file], arr);
  const itemTitle = (o, i) => (o && (o.nameAr || o.name_ar || o.label_ar || o.co_ar || o.ar || o.name || o.name_en || o.label_en || o.co_en || o.en || o.hex)) || `#${i + 1}`;
  const itemSel = (file, arr, i) => $$(`[data-cms-item="${esc(`${file}|${arr}.${i}`)}"]`, doc() || document.createElement("div"));

  // renumber marker attributes after a list changes (fn: old index → new index, null = removed)
  function remapDom(file, arr, fn, root) {
    const d = doc(); if (!d) return;
    const pre = `${file}|${arr}.`, re = new RegExp("^" + escRe(pre) + "(\\d+)((?:[.|].*)?)$");
    const els = root ? [root, ...$$("*", root)] : $$("[data-cms],[data-cms-item],[data-cms-img]", d);
    const ch = [];
    for (const el of els) for (const a of ["data-cms", "data-cms-item", "data-cms-img"]) {
      const v = el.getAttribute?.(a); if (!v) continue; const m = v.match(re); if (!m) continue;
      const n = fn(+m[1]); if (n != null && n !== +m[1]) ch.push([el, a, pre + n + m[2]]);
    }
    ch.forEach(([el, a, v]) => el.setAttribute(a, v));
  }
  function remapStyles(file, arr, fn) {
    const pre = `"${file}|${arr}.`, re = new RegExp(escRe(pre) + "(\\d+)(?=[.|\"])", "g");
    for (const bk of ["rules", "desktop", "mobile"]) {
      const src = S.files.styles[bk], out = {};
      for (const [sel, v] of Object.entries(src)) out[sel.replace(re, (m0, d) => { const n = fn(+d); return n == null ? m0 : pre + n; })] = v;
      S.files.styles[bk] = out;
    }
  }
  const mapFor = (op) =>
    op.t === "move" ? (k) => (k === op.i ? op.j : op.i < op.j ? (k > op.i && k <= op.j ? k - 1 : k) : k >= op.j && k < op.i ? k + 1 : k)
    : op.t === "del" ? (k) => (k === op.i ? null : k > op.i ? k - 1 : k)
    : (k) => (k >= op.i ? k + 1 : k);

  function applyModel(op) {
    const a = arrOf(op.file, op.arr);
    if (op.t === "move") { const [x] = a.splice(op.i, 1); a.splice(op.j, 0, x); }
    else if (op.t === "del") { op.item = a[op.i]; a.splice(op.i, 1); }
    else a.splice(op.i, 0, clone(op.item));
  }
  function applyDom(op, replay) {
    const d = doc(); if (!d) return;
    if (op.t === "move") {
      const A = itemSel(op.file, op.arr, op.i), B = itemSel(op.file, op.arr, op.j);
      A.forEach((a, n) => { const b = B[n]; if (!b || b.parentNode !== a.parentNode) return; op.j > op.i ? b.after(a) : b.before(a); });
      remapDom(op.file, op.arr, mapFor(op));
    } else if (op.t === "del") {
      const R = itemSel(op.file, op.arr, op.i).map((el) => ({ el, parent: el.parentNode, next: el.nextSibling }));
      R.forEach((r) => r.el.remove()); if (!replay) op._removed = R;
      remapDom(op.file, op.arr, mapFor(op));
    } else if (op.nodes) {
      remapDom(op.file, op.arr, mapFor(op));
      if (!replay) op.nodes.forEach((r) => (r.next && r.next.parentNode === r.parent ? r.parent.insertBefore(r.el, r.next) : r.parent?.append(r.el)));
    } else {
      const srcs = op.from >= 0 ? itemSel(op.file, op.arr, op.from) : [];
      const clones = srcs.map((s) => s.cloneNode(true));
      remapDom(op.file, op.arr, mapFor(op));
      clones.forEach((c, n) => {
        remapDom(op.file, op.arr, (k) => (k === op.from ? op.i : k), c);
        if (op.blank) $$("[data-cms-item]", c).forEach((x) => x.remove());
        $$("[id]", c).forEach((x) => x.removeAttribute("id")); c.removeAttribute("id");
        op.i > op.from ? srcs[n].after(c) : srcs[n].before(c);
      });
    }
  }
  function runOp(op, hist = true, label = "") {
    applyModel(op); applyDom(op); remapStyles(op.file, op.arr, mapFor(op));
    S.structLog.push(op); refreshCss(); applyAllValues(); relayout(); updateBanner();
    if (hist) {
      const inv = () => (op.t === "move" ? { t: "move", file: op.file, arr: op.arr, i: op.j, j: op.i }
        : op.t === "del" ? { t: "ins", file: op.file, arr: op.arr, i: op.i, item: op.item, nodes: op._removed }
        : { t: "del", file: op.file, arr: op.arr, i: op.i });
      pushHist({ label, undo: () => runOp(inv(), false), redo: () => runOp({ ...op, _removed: undefined }, false) });
    }
  }
  function moveItem(it, dir) {
    const a = arrOf(it.file, it.arr), j = it.idx + dir; if (!a || j < 0 || j >= a.length) return;
    runOp({ t: "move", file: it.file, arr: it.arr, i: it.idx, j }, true, "ترتيب");
    select(itemSel(it.file, it.arr, j)[0] || null);
  }
  function uniqueSlug(base) {
    const all = new Set([...(S.files.social.categories || []).flatMap((c) => (c.clients || []).map((x) => x.slug)), ...(S.files.brands.brands || []).map((b) => b.slug)]);
    let s = base, n = 2; while (all.has(s)) s = `${base}-${n++}`; return s;
  }
  function blankOf(o, depth = 0) {
    if (Array.isArray(o)) return [];
    if (!o || typeof o !== "object") return o;
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "string") {
        if (k === "slug") out[k] = uniqueSlug("new");
        else if (["src", "logo", "heroLogo", "avatar", "desktop", "mobile"].includes(k)) out[k] = v;
        else if (["url", "href"].includes(k)) out[k] = "https://";
        else if (["hex", "icon", "align", "hero", "ink", "key"].includes(k)) out[k] = v;
        else out[k] = /(ar|Ar)$/.test(k) ? "نص جديد" : "New text";
      } else if (typeof v === "object" && v && !Array.isArray(v)) out[k] = depth < 2 ? blankOf(v, depth + 1) : v;
      else out[k] = Array.isArray(v) ? [] : v;
    }
    if ("live" in out && out.live) out.live.enabled = false;
    return out;
  }
  function dupItem(it, blank) {
    const a = arrOf(it.file, it.arr), src = a[it.idx];
    let item = blank ? blankOf(src) : clone(src);
    if (!blank && item && typeof item === "object") {
      if (item.slug) item.slug = uniqueSlug(item.slug);
      for (const k of ["name", "name_en", "label_en", "co_en"]) if (typeof item[k] === "string") item[k] += " (copy)";
      for (const k of ["nameAr", "name_ar", "label_ar", "co_ar"]) if (typeof item[k] === "string") item[k] += " (نسخة)";
    }
    runOp({ t: "ins", file: it.file, arr: it.arr, i: it.idx + 1, from: it.idx, item, blank }, true, blank ? "إضافة جديد" : "نسخ");
    const el = itemSel(it.file, it.arr, it.idx + 1)[0];
    if (el) { select(el); el.scrollIntoView?.({ block: "nearest", inline: "center" }); }
    else toast("اتضاف ✓ — هيظهر في المعاينة بعد النشر", "ok");
  }
  async function delItem(it) {
    const o = arrOf(it.file, it.arr)[it.idx];
    const ok = await dialog({ title: `حذف ${KIND[it.kind] || "العنصر"}؟`, body: `«${itemTitle(o, it.idx)}» هيتشال من الموقع. تقدر ترجعه بزر التراجع قبل النشر.`, ok: "حذف", danger: true });
    if (!ok) return;
    runOp({ t: "del", file: it.file, arr: it.arr, i: it.idx }, true, "حذف"); select(null);
  }

  /* ---------------- uploads ---------------- */
  function pickFiles({ multiple = false, accept = "image/*" } = {}) {
    return new Promise((res) => { const i = h("input", { type: "file", accept, multiple }); i.onchange = () => res([...i.files]); i.click(); });
  }
  async function prepImage(file) {
    if (!/^image\//.test(file.type) || /svg|gif/.test(file.type)) return { blob: file, ext: (file.name.split(".").pop() || "bin").toLowerCase() };
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 1600 / bmp.width, 6000 / bmp.height);
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.86));
    return { blob, ext: "webp" };
  }
  const dirOf = (p) => (typeof p === "string" && p.startsWith("/") && !p.startsWith("/doodles/") ? p.replace(/[^/]*$/, "") : "");
  function newPath(dir, file, ext) {
    const base = (file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "img").slice(0, 28);
    return `${(dir || "/uploads/").replace(/\/?$/, "/")}${base}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.${ext}`;
  }
  function addUpload(path, blob) { S.uploads.set(path, blob); S.blobUrls.set(path, URL.createObjectURL(blob)); }
  function guessDir(file, path, list) {
    const first = Array.isArray(list) && list.find((x) => (typeof x === "string" ? x : x?.src));
    const d = dirOf(typeof first === "string" ? first : first?.src); if (d) return d;
    const parentPath = path.split(".").slice(0, -1).join("."), o = getAt(S.files[file], parentPath) || getAt(S.files[file], path);
    const slug = o?.slug || getAt(S.files[file], path)?.slug;
    if (slug && file === "social") return `/work/social/${slug}/`;
    if (slug && file === "brands") return `/work/branding/${slug}/`;
    return "/uploads/";
  }
  function setImg(b, v) { const o = getAt(S.files[b.file], b.path); if (!o) return; o[b.field] = v; domImg(b); }
  async function replaceImg(b) {
    const [f] = await pickFiles(); if (!f) return;
    const t = toast("جارٍ تجهيز الصورة…", "", 0);
    try {
      const { blob, ext } = await prepImage(f); const old = readImg(b);
      const path = newPath(dirOf(old) || guessDir(b.file, b.path), f, ext); addUpload(path, blob);
      setImg(b, path); pushHist({ label: "استبدال صورة", undo: () => setImg(b, old), redo: () => setImg(b, path) });
      renderInspector();
    } finally { t.remove(); }
  }
  async function addImages(it, key) {
    const files = await pickFiles({ multiple: true }); if (!files.length) return;
    const arrPath = `${it.path}.${key}`; const t = toast(`جارٍ تجهيز ${files.length} صورة…`, "", 0);
    try {
      for (const f of files) {
        const a = getAt(S.files[it.file], arrPath); const { blob, ext } = await prepImage(f);
        const path = newPath(guessDir(it.file, arrPath, a), f, ext); addUpload(path, blob);
        const tpl = a[a.length - 1];
        const item = tpl && typeof tpl === "object" ? Object.fromEntries(Object.keys(tpl).map((k) => [k, k === "src" ? path : typeof tpl[k] === "string" ? "" : tpl[k]])) : { src: path };
        runOp({ t: "ins", file: it.file, arr: arrPath, i: a.length, from: a.length - 1, item }, true, "إضافة صورة");
      }
      toast(`اتضاف ${files.length} ✓`, "ok");
    } finally { t.remove(); renderInspector(); }
  }
  async function uploadFileField(obj, key, { accept = "image/*", dir } = {}) {
    const [f] = await pickFiles({ accept }); if (!f) return;
    const isImg = /^image\//.test(f.type); const { blob, ext } = isImg ? await prepImage(f) : { blob: f, ext: (f.name.split(".").pop() || "pdf").toLowerCase() };
    const path = isImg ? newPath(dir || dirOf(obj[key]) || "/uploads/", f, ext) : `${dir || dirOf(obj[key]) || "/downloads/"}${f.name.replace(/[^\w.-]+/g, "-")}`;
    addUpload(path, blob); setField(obj, key, path); renderInspector();
  }

  /* ---------------- generic field edits ---------------- */
  function setField(obj, key, val, after) {
    const old = obj[key]; if (old === val) return; obj[key] = val; after?.();
    pushHist({ label: "تعديل", undo: () => { obj[key] = old; after?.(); }, redo: () => { obj[key] = val; after?.(); } });
  }
  // live input + one undo step per edit session
  function bindInput(input, get, set, label = "تعديل نص") {
    let old;
    input.value = get() ?? "";
    input.addEventListener("focus", () => { old = get(); });
    input.addEventListener("input", () => { set(input.value); touch(); updateChanges(); });
    input.addEventListener("change", () => {
      const nv = input.value, ov = old; old = nv;
      if (ov !== nv) pushHist({ label, undo: () => set(ov), redo: () => set(nv) });
    });
    return input;
  }

  /* ---------------- styles ---------------- */
  const decl = (props) => Object.entries(props || {}).filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}:${v} !important`).join(";");
  const block = (rules) => Object.entries(rules || {}).map(([s, p]) => (decl(p) ? `${s}{${decl(p)}}` : "")).filter(Boolean).join("\n");
  function buildCss(st) {
    const theme = Object.entries(st.theme || {}).filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}:${v}`).join(";");
    const dsk = block(st.desktop), mob = block(st.mobile);
    return [theme ? `:root:not(#jt){${theme}}` : "", block(st.rules), dsk ? `@media (min-width:761px){${dsk}}` : "", mob ? `@media (max-width:760px){${mob}}` : ""].filter(Boolean).join("\n");
  }
  function refreshCss() {
    const d = doc(); if (!d) return;
    let st = d.getElementById("cms-styles"); if (!st) { st = d.createElement("style"); st.id = "cms-styles"; d.head.append(st); }
    st.textContent = buildCss(S.files.styles); relayout();
  }
  const relayout = debounce(() => { try { win()?.__site?.relayout?.(); } catch {} }, 350);
  const STATE_CLS = new Set(["reveal", "in", "on", "active", "open", "show", "protect", "now", "hi", "is-home", "is-sub", "story", "carousel", "plain", "dirty", "hide-m", "marker", "display"]);
  const ANCH = ["data-cms", "data-cms-img", "data-cms-item", "data-i18n", "data-i18n-html"];
  function anchorSel(el) {
    for (const a of ANCH) if (el.hasAttribute(a)) return `[${a}="${esc(el.getAttribute(a))}"]`;
    if (el.id && !el.id.startsWith("jt-")) return `#${CSS.escape(el.id)}`;
    return null;
  }
  function selfSel(el) {
    const a = anchorSel(el); if (a) return a;
    const parts = []; let cur = el; const body = doc().body;
    while (cur && cur !== body && cur.parentElement) {
      const p = cur.parentElement; parts.unshift(`${cur.tagName.toLowerCase()}:nth-child(${[...p.children].indexOf(cur) + 1})`);
      cur = p; const s = cur === body ? "body" : anchorSel(cur); if (s) return [s, ...parts].join(" > ");
    }
    return parts.length ? "body > " + parts.join(" > ") : "body";
  }
  function similarSel(el) {
    const cls = [...el.classList].filter((c) => !STATE_CLS.has(c) && !/^(lv-\d+|t\d|c\d|jt-.*)$/.test(c));
    const me = el.tagName.toLowerCase() + cls.slice(0, 2).map((c) => "." + CSS.escape(c)).join("");
    let p = el.parentElement, n = 0;
    while (p && n < 5 && p !== doc().body) {
      const pc = [...p.classList].filter((c) => !STATE_CLS.has(c) && !/^jt-/.test(c));
      if (pc.length) return `.${CSS.escape(pc[0])} ${me}`;
      p = p.parentElement; n++;
    }
    return me;
  }
  const curSel = () => (S.scope === "self" ? selfSel(S.sel) : similarSel(S.sel));
  const ruleOf = (bucket, sel) => S.files.styles[bucket][sel] || {};
  function setStyle(bucket, sel, prop, val, hist = true) {
    const st = S.files.styles[bucket]; const old = st[sel]?.[prop] ?? "";
    const write = (v) => {
      const r = (S.files.styles[bucket][sel] ||= {});
      if (v === "" || v == null) delete r[prop]; else r[prop] = v;
      if (!Object.keys(r).length) delete S.files.styles[bucket][sel];
      refreshCss();
    };
    write(val);
    if (hist && old !== (val ?? "")) pushHist({ label: "تنسيق", undo: () => write(old), redo: () => write(val) }); else { touch(); updateChanges(); }
  }
  function setTheme(k, v) {
    const t = S.files.styles.theme, old = t[k] ?? "";
    const write = (x) => { if (x === "" || x == null) delete t[k]; else t[k] = x; refreshCss(); };
    write(v); if (old !== (v ?? "")) pushHist({ label: "ألوان وخطوط", undo: () => write(old), redo: () => write(v) });
  }

  /* ---------------- the preview frame ---------------- */
  const FRAME_CSS = `
  html.jt-on [data-cms], html.jt-on [data-i18n], html.jt-on [data-i18n-html] { cursor: text; }
  html.jt-on [data-cms-img], html.jt-on [data-cms-item] { cursor: pointer; }
  #jt-ov { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; }
  #jt-ov .jt-box { position: fixed; border-radius: 3px; pointer-events: none; display: none; }
  #jt-ov .jt-hov { border: 1.5px dashed #ff2b2b; background: rgba(255,43,43,.04); }
  #jt-ov .jt-sel { border: 2px solid #ff2b2b; }
  #jt-ov .jt-tag { position: absolute; bottom: 100%; inset-inline-start: -2px; background: #ff2b2b; color: #fff; font: 600 11px/1 system-ui, "Segoe UI", Tahoma, sans-serif; padding: 5px 8px; border-radius: 5px 5px 0 0; white-space: nowrap; }
  #jt-ov .jt-bar { position: absolute; inset-inline-start: -2px; display: flex; gap: 2px; background: #1d1d22; border-radius: 9px; padding: 3px; pointer-events: auto; box-shadow: 0 6px 18px rgba(0,0,0,.28); direction: rtl; }
  #jt-ov .jt-bar.below { top: calc(100% + 6px); } #jt-ov .jt-bar.above { bottom: calc(100% + 26px); } #jt-ov .jt-bar.inside { top: 6px; }
  #jt-ov .jt-bar button { all: unset; width: 30px; height: 30px; display: grid; place-items: center; color: #fff; border-radius: 7px; cursor: pointer; }
  #jt-ov .jt-bar button:hover { background: #ff2b2b; }
  #jt-ov .jt-bar svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  [contenteditable] { outline: 2px solid #ff2b2b !important; outline-offset: 3px; cursor: text !important; user-select: text !important; -webkit-user-select: text !important; background: rgba(255,43,43,.05); }
  html.jt-on .protect::after { pointer-events: none; }`;
  const P = { edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4", parent: "M12 19V5M5 12l7-7 7 7", back: "M9 6l6 6-6 6", fwd: "M15 6l-6 6 6 6", copy: "M9 9h11v11H9zM5 15V4h11", trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3", image: "M3 4h18v16H3zM21 16l-5-5-9 9", plus: "M12 5v14M5 12h14" };
  const svgI = (n) => `<svg viewBox="0 0 24 24"><path d="${P[n]}"/></svg>`;

  function loadFrame(keepScroll = true) {
    const w = win(); let y = 0; try { y = keepScroll ? w.scrollY : 0; } catch {}
    S.frameReady = false; $("#loading").hidden = false; S.hover = null;
    const f = frame();
    f.onload = () => setupFrame(y);
    f.src = `${S.page}${S.page.includes("?") ? "&" : "?"}jt-edit=1&v=${Date.now()}`;
  }
  function setupFrame(y) {
    const d = doc(), w = win(); if (!d || !d.body) return;
    // the site may have navigated (browse mode) to a page without the edit flag
    try { const p = w.location.pathname; if (p !== S.page) { S.page = p; syncPageSelect(); } } catch {}
    const st = d.createElement("style"); st.id = "jt-ed-css"; st.textContent = FRAME_CSS; d.head.append(st);
    const ov = d.createElement("div"); ov.id = "jt-ov";
    ov.innerHTML = `<div class="jt-box jt-hov"></div><div class="jt-box jt-sel"><span class="jt-tag"></span><div class="jt-bar"></div></div>`;
    d.body.append(ov);
    d.documentElement.classList.toggle("jt-on", S.mode === "edit");
    refreshCss();
    // replay list changes that are not published yet, then show every pending value
    for (const op of S.structLog) applyDom(op, true);
    applyAllValues();
    try { if (w.__site && w.__site.lang !== S.lang) w.__site.applyLang(S.lang); else w.__site?.applyLang?.(S.lang); } catch {}
    // events (capture phase: the editor sees clicks before the site does)
    w.addEventListener("click", onFrameClick, true);
    w.addEventListener("dblclick", onFrameDbl, true);
    w.addEventListener("mousemove", onFrameMove, true);
    w.addEventListener("keydown", onKey, true);
    d.addEventListener("mouseleave", () => { S.hover = null; });
    w.addEventListener("submit", (e) => S.mode === "edit" && e.preventDefault(), true);
    S.sel = null; S.editing = null; S.frameReady = true;
    $("#loading").hidden = true;
    if (y) setTimeout(() => { try { w.scrollTo(0, y); } catch {} }, 60);
    renderInspector(); updateBanner();
  }
  function pickTarget(t) {
    if (!t || t.nodeType !== 1 || t.closest("#jt-ov")) return null;
    const d = doc(); if (t === d.documentElement || t === d.body) return null;
    const c = [t.closest("[data-cms],[data-i18n],[data-i18n-html]"), t.closest("[data-cms-img]"), t.closest("[data-cms-item]")].filter(Boolean);
    if (!c.length) return t.closest("main > *, header, footer") && t.tagName !== "MAIN" ? t : t;
    return c.reduce((inner, x) => (inner.contains(x) ? x : inner));
  }
  function onFrameMove(e) { if (S.mode !== "edit" || S.editing) { S.hover = null; return; } S.hover = pickTarget(e.target); }
  function onFrameClick(e) {
    if (S.mode !== "edit") return;
    if (e.target.closest?.("#jt-ov")) return;
    if (S.editing && S.editing.contains(e.target)) { if (e.target.closest("a")) e.preventDefault(); e.stopPropagation(); return; }
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    if (S.editing) stopInline(true);
    select(pickTarget(e.target));
  }
  function onFrameDbl(e) {
    if (S.mode !== "edit" || e.target.closest?.("#jt-ov")) return;
    e.preventDefault(); e.stopPropagation();
    const t = e.target.closest?.("[data-cms],[data-i18n],[data-i18n-html]"); if (t) startInline(t);
  }
  // keep the hover / selection boxes glued to the elements (scrolling, animations, walking sections)
  function loop() {
    requestAnimationFrame(loop);
    const d = doc(); if (!d || !S.frameReady) return;
    const hov = d.querySelector("#jt-ov .jt-hov"), sel = d.querySelector("#jt-ov .jt-sel"); if (!hov) return;
    const place = (box, el) => {
      if (!el || !el.isConnected) { box.style.display = "none"; return null; }
      const r = el.getBoundingClientRect(); if (!r.width && !r.height) { box.style.display = "none"; return null; }
      box.style.display = "block"; box.style.left = r.left - 2 + "px"; box.style.top = r.top - 2 + "px"; box.style.width = r.width + 4 + "px"; box.style.height = r.height + 4 + "px"; return r;
    };
    place(hov, S.mode === "edit" && S.hover !== S.sel ? S.hover : null);
    const r = place(sel, S.mode === "edit" ? S.sel : null);
    if (r) { const bar = sel.querySelector(".jt-bar"), vh = win().innerHeight; bar.className = "jt-bar " + (r.bottom + 46 < vh ? "below" : r.top > 70 ? "above" : "inside"); }
  }
  function renderOverlay() {
    const d = doc(); if (!d) return; const sel = d.querySelector("#jt-ov .jt-sel"); if (!sel) return;
    const tag = sel.querySelector(".jt-tag"), bar = sel.querySelector(".jt-bar"); bar.innerHTML = "";
    if (!S.sel) return;
    tag.textContent = describe(S.sel).name;
    const rtl = d.documentElement.dir === "rtl";
    const btn = (icon, title, fn) => { const b = d.createElement("button"); b.title = title; b.innerHTML = svgI(icon); b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); fn(); }); bar.append(b); };
    const tb = textBinding(S.sel), ib = imgBinding(S.sel), it = itemOf(S.sel);
    if (tb) btn("edit", "تعديل النص هنا (أو دبل كليك)", () => startInline(S.sel));
    if (ib) btn("image", "استبدال الصورة", () => replaceImg(ib));
    if (it && it.el === S.sel) {
      btn(rtl ? "back" : "fwd", "تحريك للخلف", () => moveItem(it, -1));
      btn(rtl ? "fwd" : "back", "تحريك للأمام", () => moveItem(it, 1));
      btn("copy", "نسخ", () => dupItem(it, false));
      btn("trash", "حذف", () => delItem(it));
    }
    if (S.sel.parentElement && S.sel.parentElement !== d.body) btn("parent", "تحديد العنصر الأكبر", () => select(S.sel.parentElement.closest("[data-cms-item]") && !it?.el?.contains(S.sel.parentElement) ? S.sel.parentElement.closest("[data-cms-item]") : S.sel.parentElement));
  }
  function describe(el) {
    if (!el) return { icon: "box", name: "" };
    const it = el.matches("[data-cms-item]") ? itemOf(el) : null, ib = imgBinding(el), tb = textBinding(el);
    if (it) return { icon: ib ? "image" : "box", name: KIND[it.kind] || "عنصر" };
    if (ib) return { icon: "image", name: "صورة" };
    if (tb) return { icon: "text", name: "نص" };
    return { icon: "box", name: TAGS[el.tagName] || "صندوق" };
  }
  function select(el) {
    if (S.editing && S.editing !== el) stopInline(true);
    S.sel = el || null; S.panel = null; renderOverlay(); renderInspector();
  }

  /* ---------------- inline text editing ---------------- */
  function startInline(el) {
    const b = textBinding(el); if (!b) return;
    if (S.editing) stopInline(true);
    if (S.sel !== el) { S.sel = el; renderInspector(); }
    S.editing = el; el.dataset.jtOld = b.html ? el.innerHTML : el.textContent;
    try { el.contentEditable = b.html ? "true" : "plaintext-only"; } catch { el.contentEditable = "true"; }
    if (el.contentEditable !== "plaintext-only" && !b.html) el.contentEditable = "true";
    el.spellcheck = false; el.focus();
    const d = doc(), r = d.createRange(); r.selectNodeContents(el); r.collapse(false); const s = win().getSelection(); s.removeAllRanges(); s.addRange(r);
    el.addEventListener("input", onInlineInput); el.addEventListener("keydown", onInlineKey); el.addEventListener("blur", onInlineBlur);
    renderOverlay();
  }
  function onInlineInput() {
    const el = S.editing; if (!el) return; const b = textBinding(el);
    writeText(b, b.k === "cms" && !b.ar ? "en" : S.lang, b.html ? el.innerHTML : el.textContent); touch(); updateChanges();
    const ta = $(`#insp textarea[data-lang="${b.k === "cms" && !b.ar ? "one" : S.lang}"]`); if (ta && document.activeElement !== ta) ta.value = b.html ? el.innerHTML : el.textContent;
  }
  function onInlineKey(e) {
    const b = textBinding(S.editing);
    if (e.key === "Escape") { e.preventDefault(); stopInline(false); }
    else if (e.key === "Enter" && !e.shiftKey && !b?.html) { e.preventDefault(); stopInline(true); }
    e.stopPropagation();
  }
  function onInlineBlur() { setTimeout(() => { if (S.editing && doc().activeElement !== S.editing) stopInline(true); }, 0); }
  function stopInline(commit) {
    const el = S.editing; if (!el) return; S.editing = null;
    el.removeAttribute("contenteditable"); el.removeEventListener("input", onInlineInput); el.removeEventListener("keydown", onInlineKey); el.removeEventListener("blur", onInlineBlur);
    const b = textBinding(el), lang = b.k === "cms" && !b.ar ? "en" : S.lang, old = el.dataset.jtOld; delete el.dataset.jtOld;
    const nv = b.html ? el.innerHTML : el.textContent;
    if (!commit) { writeText(b, lang, old); domText(b); }
    else if (nv !== old) pushHist({ label: "تعديل نص", undo: () => writeText(b, lang, old), redo: () => writeText(b, lang, nv) });
    renderOverlay(); renderInspector(); updateChanges();
  }

  /* ---------------- inspector ---------------- */
  const grp = (title, ...kids) => h("div", { class: "grp" }, h("h4", {}, title), ...kids);
  const fld = (label, input, lang) => h("label", { class: "fld" }, h("span", {}, label, lang ? h("i", { class: "lang" }, lang) : null), input);
  function autoGrow(ta) { const g = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 320) + "px"; }; ta.addEventListener("input", g); setTimeout(g); return ta; }

  function renderInspector() {
    const box = $("#insp"); box.innerHTML = "";
    if (S.panel) return renderPanel(box);
    if (!S.sel || !S.sel.isConnected) { S.sel = null; return renderEmpty(box); }
    const el = S.sel, d = describe(el);
    // header: what is selected + the items it sits in
    const head = h("div", { class: "ih" });
    head.append(h("div", { class: "kind" }, ic(d.icon), d.name, (() => { const it = itemOf(el); if (!it || it.el !== el) return null; const a = arrOf(it.file, it.arr) || []; return h("span", { class: "tag" }, `${it.idx + 1} من ${a.length}`); })()));
    const crumbs = h("div", { class: "crumbs" }); let p = el.parentElement?.closest("[data-cms-item]");
    const chain = []; while (p) { chain.unshift(p); p = p.parentElement?.closest("[data-cms-item]"); }
    chain.forEach((c) => { const it = itemOf(c), o = arrOf(it.file, it.arr)?.[it.idx]; crumbs.append(h("button", { onclick: () => select(c) }, `${KIND[it.kind] || "عنصر"}: ${String(itemTitle(o, it.idx)).slice(0, 22)}`)); });
    if (el.parentElement && el.parentElement !== doc().body) crumbs.append(h("button", { onclick: () => select(el.parentElement) }, "↑ العنصر الأكبر"));
    if (crumbs.children.length) head.append(crumbs);
    const tabs = h("div", { class: "tabs" },
      h("button", { class: S.tab === "content" ? "on" : "", onclick: () => { S.tab = "content"; renderInspector(); } }, "المحتوى"),
      h("button", { class: S.tab === "style" ? "on" : "", onclick: () => { S.tab = "style"; renderInspector(); } }, "التصميم"));
    head.append(tabs); box.append(head);
    const body = h("div", { class: "ib" }); box.append(body);
    if (S.tab === "style") renderStyle(body, el); else renderContent(body, el);
  }

  function textFields(b, wrap) {
    if (b.k === "cms" && !b.ar) {
      const one = b.en.length <= 4 || ["hex", "n", "year", "handle", "name"].includes(b.en);
      const inp = one ? h("input", { class: "in" }) : autoGrow(h("textarea", { "data-lang": "one" }));
      inp.dataset.lang = "one";
      wrap.append(fld(FIELD_LABEL[b.en] || "النص", bindInput(inp, () => String(readText(b, "en")), (v) => writeText(b, "en", v))));
      return;
    }
    for (const lang of ["ar", "en"]) {
      const ta = autoGrow(h("textarea", { dir: lang === "ar" ? "rtl" : "ltr", "data-lang": lang }));
      wrap.append(fld(lang === "ar" ? "بالعربي" : "بالإنجليزي", bindInput(ta, () => String(readText(b, lang)), (v) => writeText(b, lang, v)), lang === "ar" ? "ع" : "EN"));
    }
    if (b.html) wrap.append(h("p", { class: "note" }, "هذه الفقرة تقبل تنسيق HTML بسيط مثل <b>…</b> للخط العريض."));
  }

  function renderContent(body, el) {
    const tb = textBinding(el), ib = imgBinding(el), it = itemOf(el);
    if (tb) {
      const g = grp("النص"); textFields(tb, g);
      const n = sameEls(tb).length; if (n > 1) g.append(h("p", { class: "note" }, `هذا النص يظهر في ${n} أماكن بالصفحة، وكلها هتتغير مع بعض.`));
      g.append(h("button", { class: "btn sm", onclick: () => startInline(el) }, ic("edit"), "اكتب على الصفحة مباشرة"));
      body.append(g);
    }
    if (ib) {
      const src = readImg(ib);
      body.append(grp("الصورة", h("img", { class: "imgprev", src: shown(src), alt: "" }),
        h("div", { class: "acts" }, h("button", { class: "btn sm", onclick: () => replaceImg(ib) }, ic("upload"), "استبدال الصورة")),
        h("p", { class: "note", dir: "ltr", style: { textAlign: "left", wordBreak: "break-all", marginTop: "6px" } }, src)));
    }
    if (it) body.append(itemCard(it, it.el === el));
    if (!tb && !ib && !it) {
      // a plain layout element: offer the texts / items inside it
      const inner = $$("[data-cms],[data-i18n],[data-i18n-html]", el).slice(0, 12);
      if (inner.length) {
        const g = grp("النصوص داخل هذا الجزء"); const seen = new Set();
        inner.forEach((x) => { const b = textBinding(x); if (seen.has(bKey(b))) return; seen.add(bKey(b)); g.append(h("button", { class: "btn sm", style: { margin: "0 0 6px 6px" }, onclick: () => select(x) }, ic("text"), (x.textContent || "").trim().slice(0, 26) || "نص")); });
        body.append(g);
      }
      body.append(h("p", { class: "note", style: { marginTop: "12px" } }, "هذا جزء من تصميم الصفحة. غيّر شكله ومسافاته من تبويب «التصميم»، أو اضغط على نص أو صورة بداخله لتعديله."));
    }
  }

  function itemCard(it, isSelf) {
    const a = arrOf(it.file, it.arr) || [], o = a[it.idx];
    const card = h("div", { class: "itemcard" });
    card.append(h("div", { class: "t" }, ic("box"), `${KIND[it.kind] || "عنصر"}: ${itemTitle(o, it.idx)}`, h("small", {}, `(${it.idx + 1} من ${a.length})`)));
    if (!isSelf) card.append(h("button", { class: "btn sm", style: { marginBottom: "8px" }, onclick: () => select(it.el) }, "تحديد هذا العنصر كله"));
    card.append(h("div", { class: "acts" },
      h("button", { class: "btn sm", disabled: it.idx === 0, onclick: () => moveItem(it, -1) }, "→ قبل"),
      h("button", { class: "btn sm", disabled: it.idx >= a.length - 1, onclick: () => moveItem(it, 1) }, "بعد ←"),
      h("button", { class: "btn sm", onclick: () => dupItem(it, false) }, ic("copy"), "نسخة"),
      ["client", "cat", "stop", "link", "book", "site", "stat", "color", "note", "brand"].includes(it.kind) ? h("button", { class: "btn sm", onclick: () => dupItem(it, true) }, ic("plus"), "جديد فاضي") : null,
      h("button", { class: "btn sm danger", onclick: () => delItem(it) }, ic("trash"), "حذف")));
    const wrap = h("div", {}); card.append(wrap);
    if (isSelf && o && typeof o === "object") {
      // texts inside this item
      const seen = new Set(), tg = h("div", { style: { marginTop: "12px" } });
      for (const x of $$("[data-cms]", it.el)) {
        const b = textBinding(x); if (seen.has(b.raw) || !b.path.startsWith(it.path)) continue; seen.add(b.raw);
        const label = b.path === it.path ? (FIELD_LABEL[b.en] || ({ name: "الاسم", tag: "الوصف المختصر", project_en: "عن المشروع", brand_en: "عن العلامة", co_en: "الشركة", role_en: "المسمى", note_en: "التفاصيل", label_en: "النص", title_en: "العنوان", bio_en: "النبذة", en: "النص", tag_en: "الوصف", idea_en: "الفكرة" }[b.en]) || "نص") : null;
        if (!label) continue;
        const sub = h("div", {}, h("div", { class: "note", style: { fontWeight: 700, color: "var(--text-2)", margin: "4px 0" } }, label)); textFields(b, sub); tg.append(sub);
      }
      if (tg.children.length) wrap.append(tg);
      // image lists inside this item (posts, stories, logo versions …)
      for (const [k, v] of Object.entries(o)) {
        if (!Array.isArray(v) || !(IMG_LISTS.has(k) || (v[0] && typeof v[0] === "object" && "src" in v[0]))) continue;
        wrap.append(h("div", { class: "row", style: { marginTop: "8px" } }, h("span", { class: "note" }, `${ARR_LABEL[k] || k}: ${v.length}`), h("button", { class: "btn sm", onclick: () => addImages(it, k) }, ic("plus"), "إضافة صور")));
      }
      // other simple fields (link URL, icon, slug, colour code …)
      const keys = Object.keys(o).filter((k) => typeof o[k] !== "object" && FIELD_LABEL[k] && !seen.has(`${it.file}|${it.path}|${k}`) && ![...seen].some((s) => s.split("|")[2] === k));
      if (keys.length) { const g = h("div", { style: { marginTop: "12px" } }); form(g, o, keys.map((k) => fieldSpec(k, o[k])), { file: it.file, path: it.path }); wrap.append(g); }
      if (it.file === "social" && it.kind === "client") wrap.append(h("p", { class: "note", style: { marginTop: "8px" } }, "صفحة العميل الخاصة وأي عميل جديد بيظهروا بعد النشر."));
    }
    return grp("العنصر", card);
  }
  function fieldSpec(k, v) {
    if (typeof v === "boolean") return { k, label: FIELD_LABEL[k] || k, type: "toggle" };
    if (typeof v === "number") return { k, label: FIELD_LABEL[k] || k, type: "number" };
    if (k === "icon") return { k, label: FIELD_LABEL[k], type: "select", options: ICONS.map((x) => [x, x]) };
    if (k === "align") return { k, label: FIELD_LABEL[k], type: "select", options: [["left", "يسار"], ["right", "يمين"]] };
    if (["hex", "hero", "ink"].includes(k)) return { k, label: FIELD_LABEL[k], type: "color" };
    return { k, label: FIELD_LABEL[k] || k, type: "text", ltr: ["url", "href", "slug", "uri"].includes(k) };
  }

  /* ---------- design tab ---------- */
  const UNITS = ["px", "%", "em", "vw", "vh", "auto"];
  const FONTS = [["", "— بدون تغيير —"], ['"DG Forsha Scribble","DG Forsha","Marhey",sans-serif', "ماركر (عناوين)"], ['"Segoe Print JtcL1","DG Forsha","Marhey",cursive', "خط اليد"], ['"Segoe Script JtcL1","DG Forsha",cursive', "سكريبت"], ['"Marhey",sans-serif', "مرهي"], ['system-ui,"Segoe UI",Tahoma,sans-serif', "خط بسيط"]];
  const SHADOWS = [["", "— بدون تغيير —"], ["none", "بدون ظل"], ["0 8px 24px rgba(0,0,0,.12)", "ظل ناعم"], ["5px 6px 0 #000", "ظل رسم (أسود)"], ["5px 6px 0 var(--red)", "ظل رسم (أحمر)"], ["0 18px 50px rgba(0,0,0,.22)", "ظل قوي"]];
  function renderStyle(body, el) {
    const simCount = (() => { try { return doc().querySelectorAll(similarSel(el)).length; } catch { return 1; } })();
    const scope = h("div", { class: "scope" },
      h("div", { class: "lbl" }, "طبّق التنسيق على"),
      h("div", { class: "seg" },
        h("button", { class: S.scope === "self" ? "on" : "", onclick: () => { S.scope = "self"; renderInspector(); } }, "هذا العنصر فقط"),
        h("button", { class: S.scope === "similar" ? "on" : "", onclick: () => { S.scope = "similar"; renderInspector(); } }, `كل المشابه (${simCount})`)),
      h("div", { class: "lbl" }, "على أي شاشة"),
      h("div", { class: "seg" }, ...[["rules", "كل الشاشات"], ["desktop", "الكمبيوتر"], ["mobile", "الموبايل"]].map(([k, l]) => h("button", { class: S.bucket === k ? "on" : "", onclick: () => { S.bucket = k; renderInspector(); } }, l))));
    body.append(scope);
    const sel = curSel(), bucket = S.bucket, rule = ruleOf(bucket, sel), cs = win().getComputedStyle(el);
    const set = (prop, v) => { setStyle(bucket, sel, prop, v); };
    const reset = (prop) => () => { setStyle(bucket, sel, prop, ""); renderInspector(); };
    const row = (prop, label, control) => h("div", { class: "sc" + (rule[prop] ? " set" : "") }, h("label", { title: prop }, label), control, h("button", { class: "rs", title: "رجوع للأصل", onclick: reset(prop) }, ic("reset")));
    const len = (prop, label, extraUnits) => {
      const v = rule[prop] || ""; const m = String(v).match(/^(-?[\d.]+)([a-z%]*)$/);
      const num = h("input", { value: m ? m[1] : v === "auto" ? "" : v, placeholder: cs.getPropertyValue(prop) || "" });
      const unit = h("select", {}, ...(extraUnits || UNITS).map((u) => h("option", { value: u, selected: (m ? m[2] || "px" : v === "auto" ? "auto" : "px") === u }, u)));
      const push = () => { const u = unit.value; if (u === "auto") return set(prop, "auto"); const n = num.value.trim(); set(prop, n === "" ? "" : /^-?[\d.]+$/.test(n) ? n + u : n); };
      num.addEventListener("change", push); unit.addEventListener("change", push);
      num.addEventListener("keydown", (e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); const base = parseFloat(num.value || num.placeholder) || 0; num.value = +(base + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)).toFixed(2); push(); } });
      return row(prop, label, h("div", { class: "len" }, num, unit));
    };
    const color = (prop, label) => {
      const v = rule[prop] || ""; const cur = v || rgbHex(cs.getPropertyValue(prop));
      const pick = h("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : "#000000" });
      const txt = h("input", { class: "in", value: v, placeholder: cur });
      pick.addEventListener("input", () => { txt.value = pick.value; setStyle(bucket, sel, prop, pick.value, false); });
      pick.addEventListener("change", () => set(prop, pick.value));
      txt.addEventListener("change", () => set(prop, txt.value.trim()));
      const sw = h("div", { class: "sw" }, ...["var(--ink)", "var(--red)", "var(--paper)", "var(--muted)", "#ffffff", "transparent"].map((c) => h("button", { title: c, style: { background: c.startsWith("var") ? win().getComputedStyle(doc().documentElement).getPropertyValue(c.slice(4, -1)) : c }, onclick: () => { set(prop, c); renderInspector(); } })));
      return row(prop, label, h("div", {}, h("div", { class: "col" }, pick, txt), sw));
    };
    const select_ = (prop, label, opts) => { const s = h("select", { class: "in" }, ...opts.map(([v, l]) => h("option", { value: v, selected: (rule[prop] || "") === v }, l))); s.addEventListener("change", () => set(prop, s.value)); return row(prop, label, s); };
    const segc = (prop, label, opts) => row(prop, label, h("div", { class: "seg" }, ...opts.map(([v, l]) => h("button", { class: rule[prop] === v ? "on" : "", onclick: () => { set(prop, rule[prop] === v ? "" : v); renderInspector(); } }, l))));
    const num = (prop, label, step = 0.1, unitless = true, suffix = "") => { const i = h("input", { class: "in", type: "number", step, value: String(rule[prop] || "").replace(suffix, ""), placeholder: cs.getPropertyValue(prop).replace(suffix, "") }); i.addEventListener("change", () => set(prop, i.value === "" ? "" : i.value + (unitless ? "" : suffix))); return row(prop, label, i); };
    const range = (prop, label) => { const i = h("input", { type: "range", min: 0, max: 1, step: 0.05, value: rule[prop] ?? cs.getPropertyValue(prop) ?? 1 }); i.addEventListener("input", () => setStyle(bucket, sel, prop, i.value, false)); i.addEventListener("change", () => set(prop, i.value)); return row(prop, label, i); };
    const box4 = (pre, label) => {
      const props = [`${pre}-top`, `${pre}-inline-start`, `${pre}-bottom`, `${pre}-inline-end`];
      const ins = props.map((p) => { const i = h("input", { value: (rule[p] || "").replace(/px$/, ""), placeholder: (cs.getPropertyValue(p) || "").replace(/px$/, ""), class: rule[p] ? "set" : "" }); i.addEventListener("change", () => set(p, i.value.trim() === "" ? "" : /^-?[\d.]+$/.test(i.value.trim()) ? i.value.trim() + "px" : i.value.trim())); return i; });
      return h("div", { style: { marginBottom: "10px" } }, h("div", { class: "note", style: { marginBottom: "4px", fontWeight: 600 } }, label), h("div", { class: "box4" }, ...ins), h("div", { class: "box4l" }, h("span", {}, "أعلى"), h("span", {}, "بداية"), h("span", {}, "أسفل"), h("span", {}, "نهاية")));
    };
    const xy = () => {
      const v = (rule.translate || "").match(/^(-?[\d.]+)px\s+(-?[\d.]+)px$/) || [];
      const x = h("input", { class: "in", type: "number", value: v[1] || "", placeholder: "X" }), y = h("input", { class: "in", type: "number", value: v[2] || "", placeholder: "Y" });
      const push = () => set("translate", x.value === "" && y.value === "" ? "" : `${x.value || 0}px ${y.value || 0}px`);
      x.addEventListener("change", push); y.addEventListener("change", push);
      return row("translate", "تحريك X / Y", h("div", { class: "row" }, x, y));
    };
    body.append(grp("النص", len("font-size", "الحجم"), select_("font-weight", "السُمك", [["", "—"], ["400", "عادي"], ["700", "عريض"], ["900", "عريض جداً"]]), color("color", "اللون"),
      segc("text-align", "المحاذاة", [["start", "بداية"], ["center", "وسط"], ["end", "نهاية"]]), num("line-height", "تباعد الأسطر"), len("letter-spacing", "تباعد الحروف", ["px", "em"]), select_("font-family", "الخط", FONTS)));
    body.append(grp("المسافات", box4("margin", "مسافة خارجية (Margin)"), box4("padding", "مسافة داخلية (Padding)"), len("gap", "بين العناصر")));
    body.append(grp("الحجم", len("width", "العرض"), len("max-width", "أقصى عرض"), len("height", "الارتفاع"), len("min-height", "أقل ارتفاع"), el.tagName === "IMG" || $("img", el) ? select_("object-fit", "ملء الصورة", [["", "—"], ["cover", "تغطية (قص)"], ["contain", "احتواء كامل"]]) : null));
    body.append(grp("الشكل", color("background-color", "الخلفية"), len("border-radius", "تدوير الزوايا", ["px", "%", "em"]), len("border-width", "سُمك الإطار", ["px"]),
      select_("border-style", "نوع الإطار", [["", "—"], ["solid", "متصل"], ["dashed", "متقطع"], ["dotted", "نقط"], ["none", "بدون"]]), color("border-color", "لون الإطار"),
      select_("box-shadow", "الظل", SHADOWS), range("opacity", "الشفافية"), num("rotate", "الدوران (درجة)", 0.5, false, "deg"), xy()));
    const hidden = rule.display === "none";
    body.append(grp("الظهور", h("label", { class: "toggle" }, h("span", {}, hidden ? "مخفي على " + { rules: "كل الشاشات", desktop: "الكمبيوتر", mobile: "الموبايل" }[bucket] : "إخفاء هذا العنصر"),
      h("input", { type: "checkbox", checked: hidden, onchange: (e) => { set("display", e.target.checked ? "none" : ""); renderInspector(); } }))));
    body.append(h("p", { class: "note" }, "القيم الرمادية هي القيم الحالية. اكتب رقم واضغط Enter، أو استخدم الأسهم ↑↓ (مع Shift للقفز 10)."));
  }
  function rgbHex(c) { const m = String(c).match(/\d+(\.\d+)?/g); if (!m || m.length < 3) return ""; return "#" + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join(""); }

  /* ---------- empty state + panels ---------- */
  function renderEmpty(box) {
    const hiddenRules = [];
    for (const bk of ["rules", "desktop", "mobile"]) for (const [sel, p] of Object.entries(S.files.styles[bk])) if (p.display === "none") hiddenRules.push([bk, sel]);
    box.append(h("div", { class: "empty" },
      h("div", { class: "big" }, ic("cursor")), h("h3", {}, "اضغط على أي حاجة في الموقع لتعديلها"),
      h("div", { class: "note" }, "نص، صورة، عميل، منشور، أو أي جزء من التصميم."),
      h("ul", { class: "tips" },
        h("li", {}, ic("text"), h("span", {}, "دبل كليك على أي نص علشان تكتب عليه مباشرة.")),
        h("li", {}, ic("image"), h("span", {}, "اضغط على صورة واختار «استبدال الصورة».")),
        h("li", {}, ic("copy"), h("span", {}, "اختار عميل أو منشور: تقدر تحركه أو تنسخه أو تحذفه أو تضيف صور.")),
        h("li", {}, ic("phone"), h("span", {}, "غيّر حجم الشاشة من فوق علشان تعدّل نسخة الموبايل لوحدها.")),
        h("li", {}, ic("check"), h("span", {}, "«حفظ» يحفظ شغلك في المتصفح بس (وبيحفظ لوحده). «نشر» يخليه لايف على الموقع للناس.")),
        h("li", {}, h("kbd", {}, "Ctrl+Z"), h("span", {}, "تراجع · "), h("kbd", {}, "Ctrl+S"), h("span", {}, "حفظ · "), h("kbd", {}, "Esc"), h("span", {}, "إلغاء التحديد"))),
      h("div", { class: "acts", style: { justifyContent: "center", marginTop: "18px" } },
        h("button", { class: "btn sm", onclick: () => openPanel("theme") }, ic("palette"), "ألوان وخطوط"),
        h("button", { class: "btn sm", onclick: () => openPanel("settings") }, ic("gear"), "إعدادات الموقع"),
        h("button", { class: "btn sm", onclick: () => openPanel("linkspage") }, ic("link"), "صفحة اللينكات"))));
    if (hiddenRules.length) {
      const g = grp(`عناصر مخفية (${hiddenRules.length})`);
      hiddenRules.forEach(([bk, sel]) => g.append(h("div", { class: "row", style: { marginBottom: "6px" } }, h("span", { class: "note", dir: "ltr", style: { textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: sel }, `${{ rules: "الكل", desktop: "كمبيوتر", mobile: "موبايل" }[bk]} · ${sel}`), h("button", { class: "btn sm", style: { flex: "none" }, onclick: () => { setStyle(bk, sel, "display", ""); renderInspector(); } }, "إظهار"))));
      box.append(h("div", { class: "ib" }, g));
    }
  }
  function openPanel(p) { S.panel = p; S.sel = null; renderOverlay(); renderInspector(); $("#menu").hidden = true; }
  function panelHead(box, title, sub) { box.append(h("div", { class: "ih" }, h("div", { class: "kind" }, title, h("span", { class: "grow" }), h("button", { class: "btn sm ghost", onclick: () => { S.panel = null; renderInspector(); } }, "إغلاق ✕")), sub ? h("div", { class: "note", style: { marginTop: "4px" } }, sub) : null)); }
  function renderPanel(box) {
    const body = h("div", { class: "ib" });
    if (S.panel === "theme") {
      panelHead(box, "ألوان وخطوط الموقع", "تتغير في كل الصفحات مرة واحدة.");
      const rs = win()?.getComputedStyle(doc().documentElement);
      const g1 = grp("الألوان");
      [["--red", "اللون المميز"], ["--ink", "النص والخطوط"], ["--ink-soft", "نص ثانوي"], ["--muted", "نص باهت"], ["--paper", "الخلفية"], ["--paper-2", "خلفية ثانوية"]].forEach(([k, l]) => {
        const cur = (S.files.styles.theme[k] || rs?.getPropertyValue(k) || "").trim();
        const pick = h("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : "#000000" });
        pick.addEventListener("input", () => { S.files.styles.theme[k] = pick.value; refreshCss(); });
        pick.addEventListener("change", () => { const v = pick.value; delete S.files.styles.theme[k]; setTheme(k, v); renderInspector(); });
        g1.append(h("div", { class: "sc" + (S.files.styles.theme[k] ? " set" : "") }, h("label", {}, l), h("div", { class: "col" }, pick, h("span", { class: "note", dir: "ltr" }, cur)), h("button", { class: "rs", onclick: () => { setTheme(k, ""); renderInspector(); } }, ic("reset"))));
      });
      const g2 = grp("الخطوط");
      [["--f-display", "خط العناوين"], ["--f-hand", "خط النصوص"]].forEach(([k, l]) => {
        const s = h("select", { class: "in" }, ...FONTS.map(([v, t]) => h("option", { value: v, selected: (S.files.styles.theme[k] || "") === v }, t)));
        s.addEventListener("change", () => setTheme(k, s.value)); g2.append(h("div", { class: "sc" + (S.files.styles.theme[k] ? " set" : "") }, h("label", {}, l), s, h("button", { class: "rs", onclick: () => { setTheme(k, ""); renderInspector(); } }, ic("reset"))));
      });
      const g3 = grp("المقاسات");
      const lenTheme = (k, l) => { const i = h("input", { class: "in", dir: "ltr", value: S.files.styles.theme[k] || "", placeholder: (rs?.getPropertyValue(k) || "").trim() }); i.addEventListener("change", () => setTheme(k, /^[\d.]+$/.test(i.value.trim()) ? i.value.trim() + "px" : i.value.trim())); return h("div", { class: "sc" + (S.files.styles.theme[k] ? " set" : "") }, h("label", {}, l), i, h("button", { class: "rs", onclick: () => { setTheme(k, ""); renderInspector(); } }, ic("reset"))); };
      g3.append(lenTheme("--gutter", "هوامش الجوانب"), lenTheme("--topbar", "ارتفاع الشريط العلوي"));
      const bfs = h("input", { class: "in", dir: "ltr", value: S.files.styles.rules.body?.["font-size"] || "", placeholder: win()?.getComputedStyle(doc().body).fontSize });
      bfs.addEventListener("change", () => setStyle("rules", "body", "font-size", /^[\d.]+$/.test(bfs.value.trim()) ? bfs.value.trim() + "px" : bfs.value.trim()));
      g3.append(h("div", { class: "sc" }, h("label", {}, "حجم النص الأساسي"), bfs, h("span")));
      body.append(g1, g2, g3);
    } else if (S.panel === "settings") {
      panelHead(box, "إعدادات الموقع", "روابط التواصل، ملفات التحميل، ونافذة «لنعمل معاً». تظهر بعد النشر.");
      form(body, S.files.settings, SETTINGS_SCHEMA, { file: "settings", path: "" });
    } else if (S.panel === "linkspage") {
      panelHead(box, "صفحة اللينكات", "كل محتوى jtcl1.com/links. النصوص تقدر تعدلها كمان بالضغط عليها في المعاينة.");
      body.append(h("div", { class: "acts", style: { marginBottom: "6px" } }, h("button", { class: "btn sm", onclick: () => goPage("/links/") }, ic("eye"), "افتح صفحة اللينكات في المعاينة")));
      form(body, S.files.links, LINKS_SCHEMA, { file: "links", path: "" });
    }
    box.append(body);
  }

  /* ---------- generic forms (settings / links page) ---------- */
  const SETTINGS_SCHEMA = [
    { k: "contact", type: "group", label: "روابط التواصل", fields: [{ k: "linkedin", label: "لينكدإن", type: "text", ltr: true }, { k: "whatsapp", label: "رابط واتساب", type: "text", ltr: true }, { k: "email", label: "الإيميل", type: "text", ltr: true }, { k: "behance", label: "بيهانس", type: "text", ltr: true }] },
    { k: "downloads", type: "group", label: "ملفات التحميل", fields: [{ k: "cv", label: "السي في (PDF)", type: "file", accept: "application/pdf", dir: "/downloads/" }, { k: "portfolio", label: "البورتفوليو (PDF)", type: "file", accept: "application/pdf", dir: "/downloads/" }] },
    { k: "popup", type: "group", label: "نافذة «لنعمل معاً»", fields: [{ k: "enabled", label: "تشغيل النافذة", type: "toggle" }, { k: "first_seconds", label: "تظهر أول مرة بعد (ثانية)", type: "number" }, { k: "again_minutes", label: "تظهر تاني بعد القفل (دقيقة)", type: "number" }, { k: "later_minutes", label: "زر «لاحقاً» (دقيقة)", type: "number" }, { k: "max_per_visit", label: "أقصى مرات في الزيارة", type: "number" }] },
    { k: "analytics", type: "group", label: "الإحصائيات", fields: [{ k: "cloudflare_token", label: "Cloudflare Web Analytics token", type: "text", ltr: true }] },
  ];
  const LINKS_SCHEMA = [
    { k: "default_lang", label: "لغة الصفحة الافتراضية", type: "select", options: [["ar", "العربية"], ["en", "English"]] },
    { k: "profile", type: "group", label: "البروفايل", fields: [{ k: "avatar", label: "الصورة", type: "file", dir: "/uploads/" }, { k: "name", label: "الاسم", type: "text" }, { k: "handle", label: "اسم المستخدم", type: "text", ltr: true }, { k: "title_ar", label: "المسمى (عربي)", type: "text" }, { k: "title_en", label: "المسمى (إنجليزي)", type: "text", ltr: true }, { k: "bio_ar", label: "النبذة (عربي)", type: "textarea" }, { k: "bio_en", label: "النبذة (إنجليزي)", type: "textarea", ltr: true }] },
    { k: "links", type: "list", label: "الأزرار", title: (o) => o.label_ar || o.label_en, blank: () => ({ enabled: true, highlight: false, icon: "link", label_en: "New link", label_ar: "رابط جديد", url: "https://" }),
      fields: [{ k: "label_ar", label: "النص (عربي)", type: "text" }, { k: "label_en", label: "النص (إنجليزي)", type: "text", ltr: true }, { k: "url", label: "الرابط", type: "text", ltr: true }, { k: "icon", label: "الأيقونة", type: "select", options: ICONS.map((x) => [x, x]) }, { k: "highlight", label: "زر مميز (ملوّن)", type: "toggle" }, { k: "enabled", label: "ظاهر", type: "toggle" }] },
    { k: "socials", type: "list", label: "أيقونات السوشيال", title: (o) => o.icon, blank: () => ({ icon: "instagram", url: "https://" }), fields: [{ k: "icon", label: "الأيقونة", type: "select", options: ICONS.map((x) => [x, x]) }, { k: "url", label: "الرابط", type: "text", ltr: true }] },
    { k: "theme", type: "group", label: "الشكل", fields: [
      { k: "preset", label: "الستايل", type: "select", options: [["sketch", "رسم (أبيض)"], ["dark", "داكن"], ["paper", "ورق"], ["red", "أحمر"]] },
      { k: "button_style", label: "شكل الأزرار", type: "select", options: [["sketch", "رسم"], ["pill", "مستدير"], ["square", "مربع"], ["outline", "إطار فقط"]] },
      { k: "font", label: "الخط", type: "select", options: [["hand", "خط اليد"], ["display", "ماركر"], ["sans", "بسيط"]] },
      { k: "doodles", label: "رسومات السحاب والطيور", type: "toggle" }, { k: "show_qr", label: "أزرار QR", type: "toggle" },
      { k: "background", label: "لون الخلفية", type: "color" }, { k: "text", label: "لون النص", type: "color" }, { k: "accent", label: "اللون المميز", type: "color" }, { k: "button_bg", label: "خلفية الأزرار", type: "color" }, { k: "button_text", label: "نص الأزرار", type: "color" },
      { k: "background_image", label: "صورة خلفية", type: "file", dir: "/uploads/" }] },
    { k: "qr", type: "group", label: "كود QR", fields: [{ k: "foreground", label: "لون الكود", type: "color" }, { k: "background", label: "الخلفية", type: "color" }, { k: "logo", label: "JtcL1 في المنتصف", type: "toggle" }] },
  ];
  function form(box, obj, schema, ctx) {
    for (const f of schema) {
      if (f.type === "group") { const g = grp(f.label); form(g, (obj[f.k] ||= {}), f.fields, { file: ctx.file, path: ctx.path ? `${ctx.path}.${f.k}` : f.k }); box.append(g); continue; }
      if (f.type === "list") { box.append(listField(obj, f, { file: ctx.file, path: ctx.path ? `${ctx.path}.${f.k}` : f.k })); continue; }
      box.append(fieldEl(obj, f));
    }
  }
  function fieldEl(obj, f) {
    const v = obj[f.k];
    if (f.type === "toggle") return h("label", { class: "toggle" }, h("span", {}, f.label), h("input", { type: "checkbox", checked: v !== false && v !== undefined ? !!v : false, onchange: (e) => setField(obj, f.k, e.target.checked, updateChanges) }));
    if (f.type === "select") { const s = h("select", { class: "in" }, ...f.options.map(([x, l]) => h("option", { value: x, selected: v === x }, l))); s.addEventListener("change", () => setField(obj, f.k, s.value, updateChanges)); return fld(f.label, s); }
    if (f.type === "color") {
      const pick = h("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(v || "") ? v : "#000000" }); const txt = h("input", { class: "in", value: v || "", placeholder: "تلقائي" });
      pick.addEventListener("change", () => { txt.value = pick.value; setField(obj, f.k, pick.value, updateChanges); });
      txt.addEventListener("change", () => setField(obj, f.k, txt.value.trim(), updateChanges));
      return fld(f.label, h("div", { class: "col" }, pick, txt));
    }
    if (f.type === "file") {
      const isImg = !f.accept || f.accept.startsWith("image");
      return fld(f.label, h("div", {}, isImg && v ? h("img", { class: "imgprev", src: shown(v), alt: "", style: { maxHeight: "110px" } }) : null,
        h("div", { class: "row" }, h("span", { class: "note", dir: "ltr", style: { textAlign: "left", wordBreak: "break-all" } }, v || "—"), h("button", { class: "btn sm", style: { flex: "none" }, onclick: () => uploadFileField(obj, f.k, { accept: f.accept || "image/*", dir: f.dir }) }, ic("upload"), "رفع"))));
    }
    if (f.type === "number") { const i = h("input", { class: "in", type: "number" }); bindInput(i, () => (v ?? "") + "", (x) => { obj[f.k] = x === "" ? "" : +x; }, "تعديل"); return fld(f.label, i); }
    const i = f.type === "textarea" ? autoGrow(h("textarea", { dir: f.ltr ? "ltr" : "rtl" })) : h("input", { class: "in", dir: f.ltr ? "ltr" : "auto" });
    bindInput(i, () => obj[f.k] ?? "", (x) => { obj[f.k] = x; }, "تعديل");
    return fld(f.label, i);
  }
  function listField(obj, f, ctx) {
    const arr = (obj[f.k] ||= []); const g = grp(`${f.label} (${arr.length})`);
    arr.forEach((o, i) => {
      const det = h("details", { class: "itemcard", style: { marginBottom: "8px" } });
      det.append(h("summary", { style: { cursor: "pointer", fontWeight: 600 } }, `${i + 1}. ${f.title(o) || "—"}`));
      const inner = h("div", { style: { marginTop: "10px" } }); form(inner, o, f.fields, { file: ctx.file, path: `${ctx.path}.${i}` });
      inner.append(h("div", { class: "acts" },
        h("button", { class: "btn sm", disabled: i === 0, onclick: () => { runOp({ t: "move", file: ctx.file, arr: ctx.path, i, j: i - 1 }, true, "ترتيب"); renderInspector(); } }, "↑ لفوق"),
        h("button", { class: "btn sm", disabled: i === arr.length - 1, onclick: () => { runOp({ t: "move", file: ctx.file, arr: ctx.path, i, j: i + 1 }, true, "ترتيب"); renderInspector(); } }, "↓ لتحت"),
        h("button", { class: "btn sm danger", onclick: async () => { if (await dialog({ title: "حذف؟", body: `«${f.title(o) || ""}» هيتشال.`, ok: "حذف", danger: true })) { runOp({ t: "del", file: ctx.file, arr: ctx.path, i }, true, "حذف"); renderInspector(); } } }, ic("trash"), "حذف")));
      det.append(inner); g.append(det);
    });
    g.append(h("button", { class: "btn sm", onclick: () => { runOp({ t: "ins", file: ctx.file, arr: ctx.path, i: arr.length, from: arr.length - 1, item: f.blank() }, true, "إضافة"); renderInspector(); toast("اتضاف ✓ افتحه من القائمة وعدّله", "ok"); } }, ic("plus"), "إضافة"));
    return g;
  }

  /* ---------------- pages, device, language, mode ---------------- */
  function buildPages() {
    const s = $("#page"); s.innerHTML = "";
    s.append(h("option", { value: "/" }, "الصفحة الرئيسية"), h("option", { value: "/links/" }, "صفحة اللينكات"));
    const og = h("optgroup", { label: "صفحات العملاء" });
    for (const c of S.files.social.categories || []) for (const cl of c.clients || []) og.append(h("option", { value: `/work/${cl.slug}/` }, cl.nameAr || cl.name));
    s.append(og); syncPageSelect();
  }
  function syncPageSelect() { const s = $("#page"); if (![...s.options].some((o) => o.value === S.page)) s.append(h("option", { value: S.page }, S.page)); s.value = S.page; }
  function goPage(p) { if (S.editing) stopInline(true); S.page = p; syncPageSelect(); S.sel = null; S.panel = S.panel === "linkspage" ? S.panel : null; loadFrame(false); }
  function setDevice(d) {
    S.device = d; $$("#device button").forEach((b) => b.classList.toggle("on", b.dataset.d === d));
    $("#dev").className = `device ${d}`; S.bucket = d === "mobile" ? "mobile" : "rules";
    setTimeout(relayout, 400); renderInspector();
  }
  function setLang(l) {
    S.lang = l; $$("#lang button").forEach((b) => b.classList.toggle("on", b.dataset.l === l));
    if (S.editing) stopInline(true);
    try { win()?.__site?.applyLang(l); } catch {}
    renderInspector();
  }
  function setMode(m) {
    S.mode = m; $$("#mode button").forEach((b) => b.classList.toggle("on", b.dataset.m === m));
    if (S.editing) stopInline(true);
    doc()?.documentElement.classList.toggle("jt-on", m === "edit"); S.hover = null;
    if (m === "browse") toast("وضع التصفح: الموقع شغال عادي. ارجع لـ «تعديل» علشان تختار حاجة.", "", 2600);
  }
  function updateBanner() {
    const b = $("#banner"); const pending = S.structLog.some((op) => op.t === "ins" && !op.nodes && op.from < 0);
    b.hidden = !pending; if (pending) b.textContent = "بعض الإضافات (صور لقائمة كانت فاضية) هتظهر في المعاينة بعد النشر.";
  }

  /* ---------------- publish ---------------- */
  const toB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(blob); });
  async function publish() {
    if (S.editing) stopInline(true);
    const files = changedFiles(), ups = usedUploads();
    if (!files.length && !ups.length) return;
    const names = { texts: "نصوص الموقع", journey: "المسيرة", social: "السوشيال ميديا", brands: "البراندنج", print: "المطبوعات", ui: "مواقع UI", settings: "الإعدادات", links: "صفحة اللينكات", styles: "التصميم" };
    if (DRY) { await dialog({ title: "وضع التجربة", body: h("div", {}, h("p", {}, "كان هيتحفظ:"), h("ul", {}, ...files.map((f) => h("li", {}, `src/cms/${f}.json`)), ...ups.map(([p, b]) => h("li", {}, `public${p} (${Math.round(b.size / 1024)} KB)`)))), ok: "تمام", cancel: null }); console.log("[dry] files", Object.fromEntries(files.map((f) => [f, S.files[f]])), "uploads", ups); return; }
    const stepsBox = h("div", { class: "steps" });
    const steps = ["تجهيز التغييرات", ups.length ? `رفع ${ups.length} ملف` : null, "حفظ على GitHub", "تحديث الموقع (حوالي دقيقة)"].filter(Boolean).map((t) => h("div", {}, h("i", {}), t));
    stepsBox.append(...steps);
    const veil = h("div", { class: "veil" }, h("div", { class: "dlg" }, h("h3", {}, "جارٍ النشر…"), h("p", {}, `${files.map((f) => names[f]).join("، ")}${ups.length ? ` + ${ups.length} صورة/ملف` : ""}`), stepsBox, h("div", { class: "acts" }, h("button", { class: "btn", id: "pub-close", hidden: true, onclick: () => veil.remove() }, "إغلاق"))));
    document.body.append(veil);
    let si = 0; const step = () => { steps[si - 1]?.classList.replace("on", "done"); steps[si - 1] && (steps[si - 1].firstChild.textContent = "✓"); steps[si]?.classList.add("on"); si++; };
    try {
      step();
      const head = await headSha();
      if (head !== S.baseSha) {
        const conflicts = [];
        for (const f of files) { const t = await readFile(f, head); if (JSON.stringify(t ? JSON.parse(t) : defaultFile(f)) !== S.orig[f]) conflicts.push(names[f]); }
        if (conflicts.length && !(await dialog({ title: "في تعديل أحدث على GitHub", body: `اتعدل من مكان تاني: ${conflicts.join("، ")}. لو كملت، نسختك هي اللي هتتحفظ للأجزاء دي.`, ok: "كمّل ونشر", danger: true }))) throw new Error("cancel");
      }
      const tree = [];
      if (ups.length) { step(); for (const [p, blob] of ups) { const r = await gh(`/repos/${OWNER}/${REPO}/git/blobs`, { method: "POST", body: JSON.stringify({ content: await toB64(blob), encoding: "base64" }) }); tree.push({ path: "public" + p, mode: "100644", type: "blob", sha: r.sha }); } }
      step();
      for (const f of files) tree.push({ path: `src/cms/${f}.json`, mode: "100644", type: "blob", content: JSON.stringify(S.files[f], null, 2) + "\n" });
      const base = await gh(`/repos/${OWNER}/${REPO}/git/commits/${head}`);
      const t = await gh(`/repos/${OWNER}/${REPO}/git/trees`, { method: "POST", body: JSON.stringify({ base_tree: base.tree.sha, tree }) });
      const msg = `Dashboard: ${files.map((f) => f).join(", ")}${ups.length ? ` + ${ups.length} file(s)` : ""}`;
      const c = await gh(`/repos/${OWNER}/${REPO}/git/commits`, { method: "POST", body: JSON.stringify({ message: msg, tree: t.sha, parents: [head] }) });
      await gh(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, { method: "PATCH", body: JSON.stringify({ sha: c.sha }) });
      // saved: this is now the published state
      S.baseSha = c.sha; files.forEach((f) => (S.orig[f] = JSON.stringify(S.files[f]))); ups.forEach(([p]) => S.uploads.delete(p));
      const cut = S.structLog.length, revAt = S.rev; S.deploying = true; updateChanges(); buildPages();
      step();
      const ok = await waitDeploy(c.sha);
      S.deploying = false; S.liveFail = !ok; S.liveAt = Date.now();
      // the draft is no longer needed unless something was edited while publishing
      if (S.rev === revAt) { S.savedRev = S.rev; idb.del("draft").catch(() => {}); } else saveDraft(false);
      steps[si - 1].classList.replace("on", ok ? "done" : ""); steps[si - 1].firstChild.textContent = ok ? "✓" : "!";
      veil.querySelector("h3").textContent = ok ? "تم النشر ✓" : "اتحفظ، بس التحديث لسه ما خلصش";
      $("#pub-close", veil).hidden = false;
      if (ok) { S.structLog.splice(0, cut); setTimeout(() => { veil.remove(); loadFrame(true); }, 900); toast("الموقع اتحدث ✓", "ok", 4000); }
      else toast("التغييرات اتحفظت. لو الموقع ما اتحدثش خلال دقايق، افتح GitHub › Actions.", "err", 8000);
      updateChanges();
    } catch (e) {
      veil.remove(); if (e.message === "cancel") return;
      console.error(e);
      if (e.status === 401 || e.status === 403) toast("التوكن مش مسموح له يحفظ. اعمل توكن جديد بصلاحية Contents: Read and write.", "err", 9000);
      else toast("حصلت مشكلة في النشر: " + e.message, "err", 9000);
    }
  }
  async function waitDeploy(sha) {
    const end = Date.now() + 6 * 60000;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 6000));
      try {
        // public repo: no token needed (a token without the Actions permission would be refused here)
        const r = await (await fetch(`${API}/repos/${OWNER}/${REPO}/actions/runs?head_sha=${sha}&per_page=5`, { cache: "no-store" })).json();
        const run = r.workflow_runs?.[0];
        if (run?.status === "completed") return run.conclusion === "success";
      } catch {}
    }
    return false;
  }

  /* ---------------- keyboard ---------------- */
  function onKey(e) {
    if (S.editing && e.target === S.editing) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.ownerDocument === document;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === "s") { e.preventDefault(); saveDraft(true); return; }
    if (typing) return;
    if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); doUndo(); }
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); doRedo(); }
    else if (k === "escape") { select(null); S.panel = null; renderInspector(); }
    else if ((k === "delete" || k === "backspace") && S.sel) { const it = itemOf(S.sel); if (it && it.el === S.sel) { e.preventDefault(); delItem(it); } }
  }

  /* ---------------- sign in & boot ---------------- */
  function savedToken() {
    try { const t = localStorage.getItem("jt-token"); if (t) return t; } catch {}
    try { return JSON.parse(localStorage.getItem("sveltia-cms.user") || "{}").token || ""; } catch { return ""; }
  }
  function showLogin(err = "") {
    $("#app").hidden = true; $("#login").hidden = false; $("#tok-err").textContent = err; setTimeout(() => $("#tok").focus(), 50);
  }
  async function tryLogin() {
    const t = $("#tok").value.trim(); if (!t) return;
    $("#tok-go").disabled = true; $("#tok-err").textContent = "";
    S.token = t;
    try {
      const r = await gh(`/repos/${OWNER}/${REPO}`);
      if (r.permissions && r.permissions.push === false) throw Object.assign(new Error("no push"), { status: 403 });
      try { localStorage.setItem("jt-token", t); } catch {}
      $("#tok").value = ""; start();
    } catch (e) {
      S.token = ""; $("#tok-err").textContent = e.status === 401 ? "التوكن غير صحيح أو انتهى." : e.status === 403 || e.status === 404 ? "التوكن مش واصل للريبو jtcl1.github.io. تأكد إنك اخترته في Repository access." : "تعذر الاتصال بـ GitHub، جرّب تاني.";
    } finally { $("#tok-go").disabled = false; }
  }
  async function start() {
    $("#login").hidden = true; $("#app").hidden = false;
    try { await loadAll(); }
    catch (e) {
      if (e.status === 401 || e.status === 403) { try { localStorage.removeItem("jt-token"); } catch {} S.token = ""; return showLogin("انتهت صلاحية التوكن، أدخل توكن جديد."); }
      toast("تعذر تحميل بيانات الموقع من GitHub: " + e.message, "err", 0); return;
    }
    try { S.lang = localStorage.getItem("lang") || "ar"; } catch {}
    await restoreDraft();
    buildPages(); setLang(S.lang); updateChanges(); loadFrame(false); renderInspector(); checkLive();
    if (DRY) toast("وضع التجربة: النشر مش هيحفظ حاجة.", "", 4000);
  }
  function wire() {
    $("#tok-go").addEventListener("click", tryLogin);
    $("#tok").addEventListener("keydown", (e) => e.key === "Enter" && tryLogin());
    $("#page").addEventListener("change", (e) => goPage(e.target.value));
    $$("#device button").forEach((b) => b.addEventListener("click", () => setDevice(b.dataset.d)));
    $$("#lang button").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.l)));
    $$("#mode button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.m)));
    $("#undo").addEventListener("click", doUndo); $("#redo").addEventListener("click", doRedo);
    $("#publish").addEventListener("click", publish);
    $("#more").addEventListener("click", (e) => { e.stopPropagation(); $("#menu").hidden = !$("#menu").hidden; });
    document.addEventListener("click", (e) => { if (!e.target.closest("#menu")) $("#menu").hidden = true; });
    $("#menu").addEventListener("click", async (e) => {
      const a = e.target.closest("[data-act]")?.dataset.act; if (!a) return;
      $("#menu").hidden = true;
      if (a === "theme" || a === "settings" || a === "linkspage") openPanel(a);
      if (a === "discard" && (await dialog({ title: "تجاهل كل التغييرات؟", body: "كل اللي ما اتنشرش هيرجع زي ما كان.", ok: "تجاهل", danger: true }))) { S.undo = []; S.redo = []; S.structLog = []; S.uploads.clear(); FILES.forEach((f) => (S.files[f] = JSON.parse(S.orig[f]))); S.sel = null; S.savedRev = S.rev; idb.del("draft").catch(() => {}); updateChanges(); loadFrame(true); }
      if (a === "logout" && (await dialog({ title: "تسجيل الخروج؟", body: "هيتمسح التوكن من المتصفح ده.", ok: "خروج" }))) { try { localStorage.removeItem("jt-token"); } catch {} location.reload(); }
    });
    addEventListener("keydown", onKey);
    $("#save").addEventListener("click", () => saveDraft(true));
    addEventListener("beforeunload", (e) => { if (S.rev !== S.savedRev) { saveDraft(false); e.preventDefault(); e.returnValue = ""; } });
    requestAnimationFrame(loop);
  }

  wire();
  window.__jtStudio = S; // handy for debugging from the console
  S.token = savedToken();
  if (S.token || DRY) start(); else showLogin();
})();
