// Fonction « apercu » : va chercher l'image d'une vidéo ou d'un post à partir de son lien.
// TikTok : service public « oEmbed ». Autres sites : l'image d'aperçu de la page (og:image).
// Réservée aux personnes connectées à la Boîte à idées (vérification du jeton par Supabase).
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UA = "Mozilla/5.0 (compatible; facebookexternalhit/1.1; +http://www.facebook.com/externalhit_uatext.php)";
const MAX = 5 * 1024 * 1024;

function b64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function meta(html: string, prop: string) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  return tag?.match(/content=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, "&") ?? "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { url } = await req.json();
    if (typeof url !== "string" || !/^https:\/\//i.test(url)) return json({ error: "lien invalide" }, 400);
    const host = new URL(url).hostname;
    let imageUrl = "", compte = "", titre = "";

    if (/(^|\.)tiktok\.com$/i.test(host)) {
      const r = await fetch("https://www.tiktok.com/oembed?url=" + encodeURIComponent(url));
      if (r.ok) {
        const o = await r.json();
        imageUrl = o.thumbnail_url ?? "";
        titre = o.title ?? "";
        if (o.author_unique_id) compte = "@" + o.author_unique_id;
      }
    }
    if (!imageUrl) {
      const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "fr-FR,fr;q=0.9" }, redirect: "follow" });
      if (r.ok) {
        const html = (await r.text()).slice(0, 400_000);
        imageUrl = meta(html, "og:image") || meta(html, "twitter:image");
        titre = titre || meta(html, "og:title");
      }
    }
    if (!/^https:\/\//i.test(imageUrl)) return json({ image: null });

    const img = await fetch(imageUrl, { headers: { "User-Agent": UA } });
    const type = (img.headers.get("content-type") ?? "").split(";")[0];
    if (!img.ok || !type.startsWith("image/")) return json({ image: null });
    const buf = new Uint8Array(await img.arrayBuffer());
    if (buf.length > MAX) return json({ image: null });
    return json({ image: b64(buf), type, compte, titre: titre.slice(0, 200) });
  } catch (_e) {
    return json({ image: null });
  }
});
