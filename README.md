# Boîte à idées – La fabrique à papi

Petite appli installable (téléphone et ordinateur) pour ranger les idées de vidéos et de posts
trouvées sur TikTok, Instagram, Pinterest… Elle apparaît dans le menu **Partager** d'Android.

- `index.html`, `styles.css`, `app.js` : l'appli
- `sw.js` + `manifest.webmanifest` : installation et réception des partages
- `config.js` : adresse et clé publique du projet Supabase
- `supabase/installation.sql` : à lancer une fois dans Supabase (table, photos, règles de sécurité)
- `supabase/functions/apercu` : fonction qui récupère l'image d'une vidéo TikTok (ou l'image d'aperçu d'une page)

Hébergée gratuitement avec GitHub Pages. Les idées et les photos sont privées, dans Supabase.
