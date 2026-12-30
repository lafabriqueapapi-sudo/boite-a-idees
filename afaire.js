/* Liste « À faire » – table « afaire » dans Supabase. Une ligne cochée garde sa date dans « fait ». */
(function () {
"use strict";
let sb = null, items = [], ouverte = null;
const $ = s => document.querySelector(s);
function el(tag, attrs, ...kids) { const e = document.createElement(tag); for (const k in attrs || {}) { const v = attrs[k]; if (v == null || v === false) continue; if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v) } e.append(...kids.flat().filter(x => x != null && x !== false)); return e }
const reste = () => items.filter(i => !i.fait);
function compteur() { const n = reste().length; $("#af-n").textContent = n ? "(" + n + ")" : "" }
let erreur = "";
async function charger() {
  if (!sb) return;
  const { data, error } = await sb.from("afaire").select("*").order("cree", { ascending: true });
  erreur = error ? "Je n'arrive pas à lire ta liste. Vérifie ta connexion internet." : "";
  if (!error) items = data || [];
  compteur(); if (ouverte) peindre();
}
async function agir(requete) {
  const { error } = await requete;
  await charger();
  if (error) { erreur = "L'enregistrement n'a pas marché. Réessaie."; if (ouverte) peindre() }
  return !error;
}
function ligne(i) {
  return el("div", { class: "af-lg" + (i.fait ? " ok" : "") },
    el("label", {},
      el("input", { type: "checkbox", checked: !!i.fait, onchange: e => agir(sb.from("afaire").update({ fait: e.target.checked ? new Date().toISOString() : null }).eq("id", i.id)) }),
      el("span", {}, i.texte)),
    i.fait ? el("button", { type: "button", "aria-label": "Effacer", onclick: () => agir(sb.from("afaire").delete().eq("id", i.id)) }, "×") : null);
}
function peindre() {
  const faits = items.filter(i => i.fait).sort((a, b) => a.fait < b.fait ? 1 : -1).slice(0, 10);
  ouverte.replaceChildren(
    ...(erreur ? [el("div", { class: "err", role: "alert" }, erreur)] : []),
    ...(reste().length ? reste().map(ligne) : [el("div", { class: "hint" }, "Rien à faire. Tu peux continuer ta boîte à idées.")]),
    ...(faits.length ? [el("h3", {}, "Fait"), ...faits.map(ligne)] : []));
}
function ouvrir() {
  const champ = el("input", { type: "text", maxlength: "500", placeholder: "Ajouter une chose à faire", "aria-label": "Ajouter une chose à faire" });
  const ajouter = async () => { const t = champ.value.trim(); if (!t) return; champ.value = ""; if (!await agir(sb.from("afaire").insert({ texte: t }))) champ.value = t };
  champ.addEventListener("keydown", e => { if (e.key === "Enter") ajouter() });
  ouverte = el("div", { class: "af-liste" });
  const fermer = () => { fond.remove(); ouverte = null; document.removeEventListener("keydown", touche) };
  const touche = e => { if (e.key === "Escape") fermer() };
  const fond = el("div", { class: "sheet-bg", role: "dialog", "aria-modal": "true", "aria-label": "À faire", onclick: e => { if (e.target === fond) fermer() } },
    el("div", { class: "sheet" },
      el("div", { class: "sheet-head" }, el("h2", {}, "À faire"), el("button", { class: "btn btn-soft", type: "button", onclick: fermer }, "Fermer")),
      el("div", { class: "sheet-main" },
        el("div", { class: "af-ajout" }, champ, el("button", { class: "btn btn-main", type: "button", onclick: ajouter }, "Ajouter")),
        ouverte)));
  document.addEventListener("keydown", touche);
  document.body.append(fond); peindre(); charger();
}
$("#btn-afaire").addEventListener("click", ouvrir);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") charger() });
window.afaireDemarre = client => { sb = client; charger() };
})();
