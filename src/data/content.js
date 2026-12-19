// Site copy, journey and brand texts. The editable source is src/cms/*.json (the /admin dashboard writes there);
// this file only reshapes it for the pages.
import textsFile from "../cms/texts.json";
import journeyFile from "../cms/journey.json";
import brandsFile from "../cms/brands.json";
import settings from "../cms/settings.json";

export { settings };

export const links = {
  linkedin: settings.contact?.linkedin || "",
  whatsapp: settings.contact?.whatsapp || "",
  email: settings.contact?.email || "",
  behance: settings.contact?.behance || "",
  cv: settings.downloads?.cv || "",
};

export const t = {
  en: Object.fromEntries(textsFile.texts.map((r) => [r.key, r.en ?? ""])),
  ar: Object.fromEntries(textsFile.texts.map((r) => [r.key, r.ar || r.en || ""])),
};

export const journey = journeyFile.stops.map((s) => ({
  year: String(s.year),
  logo: s.logo || "",
  en: { co: s.co_en, role: s.role_en, note: s.note_en, ...(s.now ? { now: true } : {}) },
  ar: { co: s.co_ar, role: s.role_ar, note: s.note_ar, ...(s.now ? { now: true } : {}) },
}));

export const brands = Object.fromEntries(
  brandsFile.brands.map((b) => [b.slug, { en: { about: b.about_en, role: b.role_en }, ar: { about: b.about_ar, role: b.role_ar } }]),
);
