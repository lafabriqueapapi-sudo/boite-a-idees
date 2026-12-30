/* Boîte à idées – La fabrique à papi
   Les idées sont rangées dans Supabase (table « idees », photos dans le dossier « photos »).
   Chaque personne connectée ne voit que ses propres idées (règles dans supabase/installation.sql). */
(function () {
"use strict";
const STATUTS = [{ v: "todo", t: "À faire", c: "var(--todo)" }, { v: "doing", t: "En cours", c: "var(--doing)" }, { v: "done", t: "Fait", c: "var(--done)" }];
/* Familles d'une idée (une ou plusieurs). Elles sont gardées dans la colonne « format », séparées par " + ".
   Les anciens formats (Reel, TikTok…) ne sont plus affichés : ces idées sont « À ranger ». */
const FAMILLES = ["Boucles d'oreilles", "Emporte-pièces", "Outils", "Recettes de pâte"];
const A_RANGER = "À ranger", SANS_FAMILLE = "Pas encore décidé";
const famillesOf = i => { const l = String(i.format || "").split(" + "); return FAMILLES.filter(f => l.includes(f)) };
const SOURCES = ["TikTok", "Instagram", "Pinterest", "YouTube", "Facebook", "Etsy", "Site internet", "Mon idée à moi", "Autre"];
const MAX_PHOTOS = 8;
const BUCKET = "photos";

const $ = s => document.querySelector(s);
const cfg = window.BAI_CONFIG || {};
let sb = null, user = null;
let ideas = [], loaded = false;
let filtStatut = "todo", filtFamille = "", query = "", userPickedShelf = false;
let sheetOpen = false;

/* ---------- Petits outils ---------- */
function h(tag, attrs, ...kids) { const e = document.createElement(tag); if (attrs) for (const k in attrs) { const v = attrs[k]; if (v == null || v === false) continue; if (k === "class") e.className = v; else if (k === "style") e.style.cssText = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "text") e.textContent = v; else e.setAttribute(k, v === true ? "" : v) } for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))) } return e }
function svg(path) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "2"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.innerHTML = path; return s }
const ICON_IMG = '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>';
const ICON_PLAY = '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m10 8 6 4-6 4z"/>';
const ICON_LINK = '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>';
const ICON_PEN = '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>';
const safeUrl = u => typeof u === "string" && /^https:\/\//i.test(u.trim()) ? u.trim() : "";
const statutOf = v => STATUTS.find(s => s.v === v) || STATUTS[0];
function guessSource(url) {
  const u = (url || "").toLowerCase();
  if (u.includes("tiktok.")) return "TikTok"; if (u.includes("instagram.") || u.includes("instagr.am")) return "Instagram";
  if (u.includes("pinterest.") || u.includes("pin.it")) return "Pinterest"; if (u.includes("youtube.") || u.includes("youtu.be")) return "YouTube";
  if (u.includes("facebook.") || u.includes("fb.watch")) return "Facebook"; if (u.includes("etsy.")) return "Etsy";
  if (/^https?:\/\//.test(u)) return "Site internet"; return "";
}
/* Lit ce qu'une appli partage : un lien seul, ou un texte avec un lien dedans */
function parseShared(text) {
  text = (text || "").trim();
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  const lien = m ? m[0].replace(/[),.;!?]+$/, "").replace(/^http:/i, "https:") : "";
  const source = guessSource(lien);
  let compte = ""; const at = (lien.match(/\/@([A-Za-z0-9._]{2,30})/) || text.match(/(?:^|\s)@([A-Za-z0-9._]{2,30})/) || [])[1]; if (at) compte = "@" + at;
  let reste = text.replace(m ? m[0] : "", "").replace(/\s+/g, " ").trim(); if (reste.length < 4) reste = "";
  const kind = { TikTok: "Vidéo TikTok", Instagram: "Post Instagram", Pinterest: "Épingle Pinterest", YouTube: "Vidéo YouTube", Facebook: "Post Facebook", Etsy: "Article Etsy" }[source] || "Idée du web";
  return { lien, source, compte, titre: kind + (compte ? " de " + compte : ""), note: reste.slice(0, 500) };
}
function fmtDate(iso) { if (!iso) return ""; const d = new Date(iso + "T12:00:00"); if (isNaN(d)) return ""; return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }) }
let toastT; function toast(msg) { let t = $(".toast"); if (!t) { t = h("div", { class: "toast", role: "status" }); document.body.append(t) } t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2800) }
function notice(msg, err) { const n = $("#notice"); let t = msg || ""; if (t && err) { const d = [err.code, err.message || err.error_description || err.error].filter(Boolean).join(" – "); if (d) t += " (détail pour Claude : " + d + ")" } n.textContent = t; n.hidden = !t }

/* ---------- Données (Supabase) ---------- */
const FIELDS = ["titre", "lien", "source", "compte", "format", "statut", "note", "prevu", "photos", "exemple"];
function clean(data) { const o = {}; for (const k of FIELDS) if (k in data) o[k] = data[k]; if (o.prevu === "") o.prevu = null; return o }
async function loadIdeas() {
  const { data, error } = await sb.from("idees").select("*").order("cree", { ascending: false });
  if (error) { notice("Je n'arrive pas à lire tes idées. Vérifie ta connexion internet, puis touche Actualiser.", error); return }
  ideas = (data || []).map(r => ({ ...r, photos: r.photos || [], prevu: r.prevu || "" }));
  loaded = true; notice("");
  if (!userPickedShelf) filtStatut = ideas.some(i => (i.statut || "todo") === "todo") || !ideas.length ? "todo" : "all";
  render();
}
async function insertIdea(data) {
  const { data: row, error } = await sb.from("idees").insert(clean(data)).select().single();
  if (error) throw error; return { ...row, photos: row.photos || [], prevu: row.prevu || "" };
}
async function updateIdea(id, data) {
  const { error } = await sb.from("idees").update({ ...clean(data), modifie: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}
async function deleteIdea(id) { const { error } = await sb.from("idees").delete().eq("id", id); if (error) throw error }
function removePhotos(paths) { paths = [...paths].filter(Boolean); if (paths.length) sb.storage.from(BUCKET).remove(paths).catch(() => { }) }

/* Adresses temporaires des photos (elles sont privées) */
const urlCache = new Map();
async function urlsFor(paths) {
  const now = Date.now(); const missing = paths.filter(p => { const c = urlCache.get(p); return !c || c.exp < now });
  if (missing.length) {
    const { data } = await sb.storage.from(BUCKET).createSignedUrls(missing, 60 * 60 * 12);
    for (const d of data || []) if (d.signedUrl) urlCache.set(d.path, { url: d.signedUrl, exp: now + 1000 * 60 * 60 * 11 });
  }
  return paths.map(p => (urlCache.get(p) || {}).url);
}
function photoImg(path, attrs) { const img = h("img", { alt: "", ...(attrs || {}), "data-path": path }); return img }
async function hydrate(root) {
  const imgs = [...root.querySelectorAll("img[data-path]")]; if (!imgs.length) return;
  const paths = [...new Set(imgs.map(i => i.dataset.path))];
  try { const urls = await urlsFor(paths); const m = new Map(paths.map((p, k) => [p, urls[k]])); for (const i of imgs) { const u = m.get(i.dataset.path); if (u) i.src = u; else i.replaceWith(h("div", { class: "ph" }, svg(ICON_IMG), "Photo introuvable")) } } catch (e) { }
}

/* ---------- Photos ---------- */
function compress(file) {
  return new Promise(res => {
    if (!file.type || !file.type.startsWith("image/") || file.type === "image/gif" || file.type === "image/svg+xml") { res(file); return }
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      const max = 1600; let w = img.naturalWidth, hh = img.naturalHeight; const r = Math.min(1, max / Math.max(w, hh)); w = Math.round(w * r); hh = Math.round(hh * r);
      const c = document.createElement("canvas"); c.width = w; c.height = hh; c.getContext("2d").drawImage(img, 0, 0, w, hh); URL.revokeObjectURL(url);
      c.toBlob(b => res(b && b.size < file.size ? b : file), "image/jpeg", 0.86);
    };
    img.onerror = () => { URL.revokeObjectURL(url); res(file) }; img.src = url;
  });
}
async function uploadFile(file) {
  const blob = await compress(file);
  const type = ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(blob.type) ? blob.type : "image/jpeg";
  const ext = { "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[type] || "jpg";
  const path = user.id + "/" + crypto.randomUUID() + "." + ext;
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
  if (error) throw error;
  return path;
}
function uploadErr(e) {
  const m = String(e && (e.message || e.error) || "");
  if (/size|large|exceed/i.test(m)) return "Cette photo est trop lourde.";
  if (/mime|type/i.test(m)) return "Ce fichier n'est pas une photo acceptée. Utilise une photo JPG ou PNG.";
  return "La photo n'a pas pu être envoyée. Vérifie ta connexion et réessaie.";
}
function pickImages(cb) { const fi = $("#file"); fi.value = ""; fi.onchange = () => cb([...fi.files]); fi.click() }

/* Image de la vidéo : demandée à la petite fonction « apercu » (si elle est installée) */
async function fetchApercu(idea) {
  if (!idea.lien || idea.photos.length) return;
  try {
    const { data, error } = await sb.functions.invoke("super-handler", { body: { url: idea.lien } });
    if (error) { const st = error.context && error.context.status; notice("L'image automatique n'a pas pu être récupérée. L'idée, elle, est bien rangée. Ajoute une capture d'écran si tu veux l'image.", { code: st ? "erreur " + st : error.name, message: error.message }); return }
    if (!data || !data.image) { toast("Pas d'image trouvée pour ce lien"); return }
    const bin = atob(data.image); const bytes = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    const path = await uploadFile(new Blob([bytes], { type: data.type || "image/jpeg" }));
    const patch = { photos: [path] };
    if (data.compte && !idea.compte) { patch.compte = data.compte; if (/^(Vidéo|Post|Épingle|Idée)/.test(idea.titre)) patch.titre = idea.titre.replace(/ de @.*$/, "") + " de " + data.compte }
    await updateIdea(idea.id, patch);
    const cur = ideas.find(i => i.id === idea.id);
    if (cur && !cur.photos.length) { Object.assign(cur, patch); if (!sheetOpen) render() } else removePhotos([path]);
  } catch (e) { notice("L'image automatique n'a pas pu être récupérée. L'idée, elle, est bien rangée.", e) }
}

/* ---------- Tableau ---------- */
function renderShelves() {
  const box = $("#shelves"); box.replaceChildren();
  for (const s of [...STATUTS, { v: "all", t: "Tout" }]) {
    const n = s.v === "all" ? ideas.length : ideas.filter(i => (i.statut || "todo") === s.v).length;
    box.append(h("button", { class: "shelf", type: "button", "aria-pressed": String(filtStatut === s.v), onclick: () => { filtStatut = s.v; userPickedShelf = true; render() } },
      s.c ? h("span", { class: "dot", style: "background:" + s.c }) : null, s.t, h("span", { class: "n", text: "(" + n + ")" })));
  }
}
function renderFamilleSelect() {
  const sel = $("#f-famille"); if (sel.options.length) return;
  sel.append(h("option", { value: "", text: "Toutes les familles" }));
  for (const f of [...FAMILLES, A_RANGER]) sel.append(h("option", { value: f, text: f }));
  sel.addEventListener("change", () => { filtFamille = sel.value; render() });
}
function matches(i) {
  if (filtStatut !== "all" && (i.statut || "todo") !== filtStatut) return false;
  const fam = famillesOf(i);
  if (filtFamille && !(filtFamille === A_RANGER ? !fam.length : fam.includes(filtFamille))) return false;
  if (query) { const hay = [i.titre, i.note, i.source, i.compte, ...fam, i.lien].join(" ").toLowerCase(); if (!hay.includes(query)) return false }
  return true;
}
function pola(i) {
  const pic = h("div", { class: "pic" });
  if (i.photos.length) { pic.append(photoImg(i.photos[0], { loading: "lazy" })); if (i.photos.length > 1) pic.append(h("span", { class: "count", text: i.photos.length + " photos" })) }
  else if (safeUrl(i.lien)) pic.append(h("div", { class: "ph" }, svg(ICON_PLAY), h("span", { text: i.source || "Lien" }), h("span", { class: "hint", text: "Ajoute une capture pour voir l'image" })));
  else pic.append(h("div", { class: "ph" }, svg(ICON_PEN), "Mon idée"));
  const st = statutOf(i.statut); const from = [i.source, i.compte].filter(Boolean).join(" · ");
  return h("button", { class: "pola", type: "button", onclick: () => openSheet(i) },
    i.exemple ? h("span", { class: "tape ex", text: "exemple" }) : h("span", { class: "tape" }),
    pic, h("h3", { text: i.titre || "Idée sans titre" }),
    h("div", { class: "meta" },
      h("span", { class: "st" }, h("i", { style: "background:" + st.c }), st.t),
      famillesOf(i).map(f => h("span", { class: "label", text: f })),
      from ? h("span", { class: "from", text: from }) : null,
      i.prevu ? h("span", { text: "prévu " + fmtDate(i.prevu) }) : null));
}
function render() {
  renderShelves();
  const list = $("#list"); if (!loaded) return;
  const shown = ideas.filter(matches);
  if (!ideas.length) { list.replaceChildren(h("div", { class: "empty" }, h("h2", { text: "Ta boîte est vide" }), h("div", { text: "Partage une vidéo depuis TikTok ou Instagram, ou colle un lien juste au-dessus." }))); return }
  if (!shown.length) { const st = filtStatut === "all" ? "" : statutOf(filtStatut).t.toLowerCase(); list.replaceChildren(h("div", { class: "empty" }, h("h2", { text: st ? "Rien « " + st + " » pour l'instant" : "Aucune idée trouvée" }), h("div", { text: "Regarde dans les autres rangements, ou change ta recherche." }))); return }
  const board = h("div", { class: "board" }, shown.map(pola)); list.replaceChildren(board); hydrate(board);
}

/* ---------- Rangement rapide ---------- */
async function createIdea(p, files, opts) {
  opts = opts || {};
  if (p.lien) { const dup = ideas.find(i => i.lien && i.lien === p.lien); if (dup && !(files && files.length)) { toast("Cette idée est déjà dans ta boîte"); openSheet(dup); return } }
  const paths = [];
  if (files && files.length) { toast("J'envoie l'image…"); for (const f of files.slice(0, MAX_PHOTOS)) { try { paths.push(await uploadFile(f)) } catch (e) { notice(uploadErr(e), e) } } }
  const data = {
    titre: p.titre || "Capture du " + new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" }), lien: p.lien || "", source: p.source || (p.lien ? "Site internet" : ""),
    compte: p.compte || "", format: SANS_FAMILLE, statut: "todo", note: p.note || "", prevu: "", photos: paths, exemple: false
  };
  try {
    const row = await insertIdea(data); ideas.unshift(row); notice("");
    if (!userPickedShelf || filtStatut !== "all") filtStatut = "todo";
    render(); toast("Rangée dans « À faire »");
    if (!opts.silent) openSheet(row, { justSaved: true });
    if (row.lien && !row.photos.length) fetchApercu(row);
  } catch (e) { removePhotos(paths); notice("L'idée n'a pas pu être rangée. Vérifie ta connexion et réessaie.", e) }
}
function quickFromText(text) {
  const p = parseShared(text);
  if (!p.lien) { notice("Je ne trouve pas de lien dans ce que tu as collé. Dans l'appli, touche Partager puis Copier le lien."); return }
  $("#quick").value = ""; return createIdea(p, []);
}
function quickFromImages(files) { files = files.filter(f => f.type.startsWith("image/")); if (files.length) createIdea({}, files) }

/* Ce qui arrive par le bouton Partager du téléphone */
function readPending() {
  return new Promise(res => {
    let r; try { r = indexedDB.open("bai-partages", 1) } catch (e) { res([]); return }
    r.onupgradeneeded = () => r.result.createObjectStore("attente", { autoIncrement: true });
    r.onerror = () => res([]);
    r.onsuccess = () => {
      const db = r.result; const tx = db.transaction("attente", "readwrite"); const st = tx.objectStore("attente");
      const all = st.getAll(); all.onsuccess = () => { st.clear() };
      tx.oncomplete = () => { db.close(); res(all.result || []) }; tx.onerror = () => { db.close(); res([]) };
    };
  });
}
async function handleShares() {
  const items = await readPending();
  if (new URLSearchParams(location.search).has("partage")) history.replaceState(null, "", location.pathname);
  for (const it of items) {
    const text = [it.title, it.text, it.url].filter(Boolean).join(" ");
    const p = parseShared(text);
    const files = (it.photos || []).map(x => x.blob instanceof Blob ? new File([x.blob], x.name || "partage.jpg", { type: x.type || x.blob.type || "image/jpeg" }) : null).filter(Boolean);
    if (!p.lien && !files.length) { notice("Je n'ai rien trouvé dans ce partage. Essaie « Copier le lien » puis colle-le ici."); continue }
    if (!p.lien) { p.titre = ""; p.note = text.trim().slice(0, 500) }
    await createIdea(p, files, { silent: items.length > 1 });
  }
}

/* ---------- Fiche ---------- */
function openSheet(idea, opts) {
  opts = opts || {};
  const isNew = !idea;
  const d = idea ? { ...idea, photos: [...(idea.photos || [])] } : { titre: "", lien: "", source: "Mon idée à moi", compte: "", format: SANS_FAMILLE, statut: "todo", note: "", prevu: "", photos: [] };
  const originalPhotos = new Set(idea ? idea.photos || [] : []);
  const uploadedNow = [];
  let pending = 0, sourceTouched = !!(idea && idea.source), saving = false, saved = false;
  sheetOpen = true;
  const bg = h("div", { class: "sheet-bg", role: "dialog", "aria-modal": "true", "aria-label": isNew ? "Nouvelle idée" : "Mon idée" });
  const sheet = h("div", { class: "sheet" }); bg.append(sheet);
  bg.addEventListener("click", e => { if (e.target === bg) close() });
  const errBox = h("div", { class: "err", role: "alert" });

  const iTitre = h("input", { id: "in-titre", type: "text", placeholder: "Ex. : Vidéo pas à pas d'un emporte-pièce fleur", value: d.titre || "" });
  const iLien = h("input", { id: "in-lien", type: "url", inputmode: "url", placeholder: "https://…", value: d.lien || "" });
  const iSource = h("select", { id: "in-source" }, h("option", { value: "", text: "Choisis…" }), SOURCES.map(s => h("option", { value: s, text: s }))); iSource.value = d.source || "";
  const iCompte = h("input", { id: "in-compte", type: "text", placeholder: "@nom_du_compte", value: d.compte || "" });
  const iNote = h("textarea", { id: "in-note", placeholder: "Ex. : Refaire la même idée avec mes emporte-pièces poisson, filmé du dessus sur la table en bois." }); iNote.value = d.note || "";
  const iPrevu = h("input", { id: "in-prevu", type: "date", value: d.prevu || "" });
  const linkBox = h("div");
  function refreshLink() { linkBox.replaceChildren(); const u = safeUrl(iLien.value); if (u) linkBox.append(h("a", { class: "openlink", href: u, target: "_blank", rel: "noopener noreferrer" }, svg(ICON_LINK), "Revoir la vidéo ou le post")) }
  iLien.addEventListener("input", () => { const g = guessSource(iLien.value); if (g && !sourceTouched) iSource.value = g; refreshLink() });
  iSource.addEventListener("change", () => { sourceTouched = true });
  refreshLink();

  function seg(list, cur, onPick) {
    const box = h("div", { class: "seg", role: "group" });
    for (const it of list) {
      const v = typeof it === "string" ? it : it.v, t = typeof it === "string" ? it : it.t;
      box.append(h("button", { type: "button", "aria-pressed": String(cur === v), onclick: e => { for (const b of box.children) b.setAttribute("aria-pressed", "false"); e.currentTarget.setAttribute("aria-pressed", "true"); onPick(v) } }, it.c ? h("i", { style: "background:" + it.c }) : null, t));
    }
    return box;
  }
  const segStatut = seg(STATUTS, d.statut || "todo", v => d.statut = v);
  let familles = famillesOf(d);
  const famHint = h("div", { class: "hint", role: "status" });
  const showFam = () => { famHint.textContent = familles.length ? "Rangée dans : " + familles.join(" + ") : "Rien de choisi : elle reste dans « À ranger »." };
  const segFamilles = h("div", { class: "seg", role: "group", "aria-label": "Familles" }, FAMILLES.map(f => h("button", {
    type: "button", "aria-pressed": String(familles.includes(f)), onclick: e => {
      const on = !familles.includes(f); familles = FAMILLES.filter(x => x === f ? on : familles.includes(x));
      e.currentTarget.setAttribute("aria-pressed", String(on)); d.format = familles.join(" + ") || SANS_FAMILLE; showFam();
    }
  }, f)));
  showFam();

  const photosBox = h("div", { class: "photos" });
  function renderPhotos() {
    photosBox.replaceChildren();
    d.photos.forEach((p, idx) => { photosBox.append(h("div", { class: "ph-item" }, photoImg(p, { alt: "Photo " + (idx + 1), onclick: e => lightbox(e.currentTarget.src) }), h("button", { class: "x", type: "button", "aria-label": "Retirer cette photo", onclick: () => { d.photos.splice(idx, 1); renderPhotos() } }, "×"))) });
    for (let k = 0; k < pending; k++) photosBox.append(h("div", { class: "ph-item loading", text: "Envoi…" }));
    if (d.photos.length + pending < MAX_PHOTOS) photosBox.append(h("button", { class: "ph-add", type: "button", onclick: () => pickImages(addFiles) }, svg(ICON_IMG), "Ajouter une capture"));
    hydrate(photosBox); updateSave();
  }
  async function addFiles(files) {
    files = [...files].filter(f => f.type.startsWith("image/")); if (!files.length) return;
    const room = MAX_PHOTOS - d.photos.length - pending; if (files.length > room) { errBox.textContent = "Maximum " + MAX_PHOTOS + " photos par idée."; files = files.slice(0, Math.max(0, room)) } else errBox.textContent = "";
    for (const f of files) {
      pending++; renderPhotos();
      try { const p = await uploadFile(f); uploadedNow.push(p); d.photos.push(p) } catch (e) { errBox.textContent = uploadErr(e) }
      finally { pending--; renderPhotos() }
    }
  }
  function onPaste(e) { const files = [...(e.clipboardData && e.clipboardData.files || [])]; if (files.length) { e.preventDefault(); addFiles(files) } }
  sheet.addEventListener("dragover", e => { e.preventDefault(); sheet.classList.add("drag") });
  sheet.addEventListener("dragleave", e => { if (e.target === sheet) sheet.classList.remove("drag") });
  sheet.addEventListener("drop", e => { e.preventDefault(); sheet.classList.remove("drag"); if (e.dataTransfer) addFiles(e.dataTransfer.files) });
  document.addEventListener("paste", onPaste);

  const btnSave = h("button", { class: "btn btn-main", type: "button", id: "btn-save" });
  function updateSave() { btnSave.disabled = saving || pending > 0; btnSave.textContent = pending > 0 ? "Photo en cours d'envoi…" : saving ? "J'enregistre…" : "Enregistrer" }
  const confirmBox = h("div");
  const btnDel = isNew ? h("span") : h("button", {
    class: "btn btn-danger", type: "button", onclick: () => {
      confirmBox.replaceChildren(h("div", { class: "confirm" }, "Jeter cette idée et ses photos pour de bon ?",
        h("button", { class: "btn btn-danger", type: "button", style: "background:var(--danger);color:var(--paper)", onclick: doDelete }, "Oui, jeter"),
        h("button", { class: "btn btn-soft", type: "button", onclick: () => confirmBox.replaceChildren() }, "Non, garder")));
    }
  }, "Jeter");

  function close() {
    document.removeEventListener("paste", onPaste); document.removeEventListener("keydown", onKey);
    const kept = new Set(saved ? d.photos : []);
    removePhotos(uploadedNow.filter(p => !kept.has(p)));
    bg.remove(); sheetOpen = false; render();
  }
  function onKey(e) { if (e.key === "Escape" && !$(".lightbox")) close() }
  document.addEventListener("keydown", onKey);

  async function doSave() {
    const titre = iTitre.value.trim(), lien = iLien.value.trim();
    if (!titre && !d.photos.length && !lien) { errBox.textContent = "Mets au moins un titre, une photo ou un lien."; iTitre.focus(); return }
    saving = true; updateSave(); errBox.textContent = "";
    let compte = iCompte.value.trim(); if (compte && !compte.startsWith("@")) compte = "@" + compte;
    const data = { titre: titre || "Idée sans titre", lien, source: iSource.value || guessSource(lien) || "", compte, format: d.format || SANS_FAMILLE, statut: d.statut || "todo", note: iNote.value.trim(), prevu: iPrevu.value || "", photos: d.photos.slice() };
    try {
      if (isNew) { const row = await insertIdea(data); ideas.unshift(row) }
      else { await updateIdea(idea.id, data); Object.assign(ideas.find(i => i.id === idea.id) || {}, data); removePhotos([...originalPhotos].filter(p => !data.photos.includes(p))) }
      saved = true; close(); toast(isNew ? "Idée rangée" : "C'est noté");
    } catch (e) { saving = false; updateSave(); errBox.textContent = "L'enregistrement n'a pas marché. Vérifie ta connexion et réessaie." }
  }
  async function doDelete() {
    try { await deleteIdea(idea.id); removePhotos(new Set([...(idea.photos || []), ...uploadedNow])); uploadedNow.length = 0; ideas = ideas.filter(i => i.id !== idea.id); close(); toast("Idée jetée") }
    catch (e) { errBox.textContent = "Ça n'a pas marché. Réessaie." }
  }
  btnSave.addEventListener("click", doSave);

  sheet.append(
    h("div", { class: "sheet-head" }, h("h2", { text: isNew ? "Une idée à moi" : opts.justSaved ? "Rangée ! Tu complètes ?" : "Mon idée" }), h("button", { class: "btn btn-soft", type: "button", onclick: close }, "Fermer")),
    h("div", { class: "sheet-main" },
      idea && idea.exemple ? h("div", { class: "notice", text: "C'est un exemple pour te montrer. Tu peux le changer ou le jeter." }) : null,
      opts.justSaved ? h("div", { class: "hint", text: "Ton idée est déjà enregistrée. Tu peux noter ce que tu veux en faire, ou simplement fermer." }) : null,
      h("div", { class: "field" }, h("div", { class: "lbl" }, "Captures et photos ", h("span", { class: "hint", text: "(sur ordinateur : Ctrl+V pour coller une capture)" })), photosBox),
      h("div", { class: "field" }, h("label", { for: "in-titre" }, "Titre"), iTitre),
      h("div", { class: "field" }, h("label", { for: "in-note" }, "Qu'est-ce que je vais en faire ?"), iNote),
      h("div", { class: "field" }, h("div", { class: "lbl", text: "Où j'en suis" }), segStatut),
      h("div", { class: "field" }, h("div", { class: "lbl" }, "Quelle famille ? ", h("span", { class: "hint", text: "(une ou plusieurs)" })), segFamilles, famHint),
      h("div", { class: "field" }, h("label", { for: "in-lien" }, "Lien"), iLien, linkBox),
      h("div", { class: "row2" },
        h("div", { class: "field" }, h("label", { for: "in-source" }, "D'où ça vient ?"), iSource),
        h("div", { class: "field" }, h("label", { for: "in-compte" }, "Compte ", h("span", { class: "hint", text: "(facultatif)" })), iCompte)),
      h("div", { class: "field" }, h("label", { for: "in-prevu" }, "Prévu pour le ", h("span", { class: "hint", text: "(facultatif)" })), iPrevu),
      confirmBox, errBox),
    h("div", { class: "sheet-foot" }, btnDel, btnSave));
  renderPhotos();
  document.body.append(bg);
  if (isNew) setTimeout(() => iTitre.focus(), 50);
}
function lightbox(src) {
  if (!src) return;
  const lb = h("div", { class: "lightbox", onclick: e => { if (e.target === lb) lb.remove() } }, h("img", { src, alt: "" }), h("button", { class: "btn btn-soft", type: "button", onclick: () => lb.remove() }, "Fermer"));
  const k = e => { if (e.key === "Escape") { lb.remove(); document.removeEventListener("keydown", k) } }; document.addEventListener("keydown", k); document.body.append(lb);
}

/* ---------- Connexion ---------- */
function showLogin() { $("#app").hidden = true; $("#login").hidden = false }
async function showApp() {
  $("#login").hidden = true; $("#app").hidden = false;
  window.afaireDemarre && window.afaireDemarre(sb);
  await loadIdeas(); await handleShares();
}
$("#btn-login").addEventListener("click", async () => {
  const email = $("#email").value.trim(); const msg = $("#login-msg");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = "Cette adresse mail ne semble pas complète."; return }
  $("#btn-login").disabled = true; msg.textContent = "J'envoie le mail…";
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
  $("#btn-login").disabled = false;
  msg.textContent = error ? "Le mail n'a pas pu partir. Attends une minute et réessaie." : "C'est envoyé ! Ouvre ta boîte mail sur cet appareil et touche le lien. Regarde aussi dans les indésirables.";
});

/* ---------- Démarrage ---------- */
const quick = $("#quick");
$("#btn-quick").addEventListener("click", () => quickFromText(quick.value));
quick.addEventListener("keydown", e => { if (e.key === "Enter") quickFromText(quick.value) });
quick.addEventListener("paste", e => {
  const files = [...(e.clipboardData && e.clipboardData.files || [])]; if (files.length) { e.preventDefault(); quickFromImages(files); return }
  const t = e.clipboardData && e.clipboardData.getData("text"); if (t && /https?:\/\//i.test(t)) { e.preventDefault(); quickFromText(t) }
});
document.addEventListener("paste", e => {
  if (sheetOpen || $("#app").hidden || e.target === quick) return; const tag = (e.target.tagName || "").toLowerCase(); if (tag === "input" || tag === "textarea") return;
  const files = [...(e.clipboardData && e.clipboardData.files || [])]; if (files.length) { e.preventDefault(); quickFromImages(files); return }
  const t = e.clipboardData && e.clipboardData.getData("text"); if (t && /https?:\/\//i.test(t)) { e.preventDefault(); quickFromText(t) }
});
$("#btn-capture").addEventListener("click", () => pickImages(quickFromImages));
$("#btn-blank").addEventListener("click", () => openSheet(null));
const drop = $("#drop");
drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("drag") });
drop.addEventListener("dragleave", e => { if (e.target === drop) drop.classList.remove("drag") });
drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("drag"); if (e.dataTransfer) quickFromImages([...e.dataTransfer.files]) });
$("#q").addEventListener("input", e => { query = e.target.value.trim().toLowerCase(); render() });
$("#btn-refresh").addEventListener("click", () => loadIdeas());
$("#btn-logout").addEventListener("click", async () => { await sb.auth.signOut(); ideas = []; loaded = false; showLogin() });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && user && !sheetOpen) { loadIdeas(); handleShares() } });
renderFamilleSelect(); renderShelves();

let installEvt = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; $("#install-box").hidden = false });
$("#btn-install").addEventListener("click", async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => { }); installEvt = null; $("#install-box").hidden = true });
window.addEventListener("appinstalled", () => { $("#install-box").hidden = true; toast("Appli installée !") });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });

if (!window.supabase || !cfg.supabaseUrl || cfg.supabaseUrl === "A_REMPLIR") {
  $("#app").hidden = false; loaded = true; render();
  notice("L'appli n'est pas encore reliée à ta base Supabase. Claude s'en occupe.");
  return;
}
sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
let started = false;
sb.auth.onAuthStateChange((event, session) => {
  const was = user && user.id; user = session ? session.user : null;
  if (user && (!started || was !== user.id)) { started = true; setTimeout(showApp, 0) }
  if (!user) { started = false; showLogin() }
});
})();
