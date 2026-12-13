// Design changes made in the visual editor (/admin) → one CSS block injected into every page.
//   theme:  CSS variables on :root (colours, fonts, spacing)
//   rules:  selector → { property: value } for all screens
//   desktop: the same, only for screens wider than 760px
//   mobile: the same, only for screens up to 760px wide
import styles from "../cms/styles.json";

const decl = (props) =>
  Object.entries(props || {})
    .filter(([, v]) => v !== "" && v != null)
    .map(([k, v]) => `${k}:${v} !important`)
    .join(";");
const block = (rules) =>
  Object.entries(rules || {})
    .map(([sel, props]) => (decl(props) ? `${sel}{${decl(props)}}` : ""))
    .join("\n");

export function cmsCss(s = styles) {
  const theme = Object.entries(s.theme || {}).filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}:${v}`).join(";");
  const desktop = block(s.desktop), mobile = block(s.mobile);
  // :root:not(#jt) outranks the html[lang="ar"] font overrides in global.css
  return [
    theme ? `:root:not(#jt){${theme}}` : "",
    block(s.rules),
    desktop ? `@media (min-width:761px){${desktop}}` : "",
    mobile ? `@media (max-width:760px){${mobile}}` : "",
  ].filter(Boolean).join("\n");
}
export default cmsCss();
