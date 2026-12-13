// Markers for the visual editor (/admin). They tell the editor which JSON field in src/cms/ each element shows.
//   T(file, path, enField, arField?)  → text that lives in <file>.json at <path>.<field>
//   I(file, path, kind)               → a list item (move / duplicate / delete / item fields)
//   IMG(file, path, field = "src")    → an image whose path is stored in <path>.<field>
export const T = (file, path, en, ar) => ({ "data-cms": [file, path, en, ar].filter((x) => x !== undefined).join("|") });
export const I = (file, path, kind) => ({ "data-cms-item": `${file}|${path}`, "data-kind": kind });
export const IMG = (file, path, field = "src") => ({ "data-cms-img": `${file}|${path}|${field}` });
