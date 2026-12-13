// "About the brand" + "the project" copy per social client, from src/cms/social.json (edited in /admin).
import social from "../cms/social.json";

export const clients = Object.fromEntries(
  social.categories.flatMap((cat) => cat.clients).map((c) => [
    c.slug,
    { brand: { en: c.brand_en || c.tag, ar: c.brand_ar || c.tagAr }, project: { en: c.project_en || "", ar: c.project_ar || "" } },
  ]),
);
