// Build step: an icon-only button says what it does without a mouse (whole-app analysis 5, x9-2).
//
// Three quarters of the icon buttons had their name only in `title` — a bubble that never shows on a touch screen
// and that assistive technology treats as a hint, not as a name. Instead of repeating the same text twice at
// every button (and forgetting it at the next one), this plugin gives each <button>, <Button>, <ControlButton> or
// <a> that has a `title`, no `aria-label` and no text of its own an `aria-label` with the very same expression.
// "No text of its own" is read from the source: the children are only elements (icons), symbols (×, +) or
// conditions choosing between them. A button with words or with a value inside ({count}, {label}) is left alone —
// its name is what it shows.
// A button whose words hide on a narrow screen (<span className="hidden sm:inline">Export</span>) is an icon on a
// phone: it gets those very words as its `aria-label` (they are also its visible name on a computer), or its
// `title` when the words are not one plain expression.
const TAGS = new Set(['button', 'Button', 'ControlButton', 'a']);
const WORD = /[\p{L}\p{N}]/u;

export default function iconLabel({ types: t }) {
  // <span className="hidden sm:inline …">words</span> → the words (an expression or a string), else null
  const NARROW = /(^| )hidden( |$)/;
  const WIDE = /(^| )(sm|md|lg|xl|2xl):(inline|block|flex|inline-flex)( |$)/;
  const hiddenWords = (node) => {
    if (!t.isJSXElement(node)) return null;
    const cls = node.openingElement.attributes.find((a) => t.isJSXAttribute(a) && a.name.name === 'className');
    if (!cls || !t.isStringLiteral(cls.value) || !NARROW.test(cls.value.value) || !WIDE.test(cls.value.value)) return null;
    const kids = node.children.filter((k) => !(t.isJSXText(k) && !k.value.trim()));
    if (kids.length !== 1) return false; // hidden on a phone, but not one plain piece of text
    if (t.isJSXText(kids[0])) return t.stringLiteral(kids[0].value.trim());
    return t.isJSXExpressionContainer(kids[0]) && !t.isJSXEmptyExpression(kids[0].expression) ? t.jsxExpressionContainer(t.cloneNode(kids[0].expression, true)) : false;
  };
  const silent = (node) => {
    if (hiddenWords(node) !== null) return true;
    if (t.isJSXText(node)) return !WORD.test(node.value);
    if (t.isJSXElement(node) || t.isJSXFragment(node)) return node.children.every(silent);
    if (t.isJSXExpressionContainer(node)) return quiet(node.expression);
    return false;
  };
  const quiet = (e) => {
    if (t.isJSXEmptyExpression(e) || t.isNullLiteral(e) || t.isBooleanLiteral(e)) return true;
    if (t.isStringLiteral(e)) return !WORD.test(e.value);
    if (t.isJSXElement(e) || t.isJSXFragment(e)) return silent(e);
    // a && <Icon/> shows the icon or nothing; a || <Icon/> may show `a` — words, as far as we can tell
    if (t.isLogicalExpression(e)) return e.operator === '&&' ? quiet(e.right) : quiet(e.left) && quiet(e.right);
    if (t.isConditionalExpression(e)) return quiet(e.consequent) && quiet(e.alternate);
    if (t.isParenthesizedExpression(e)) return quiet(e.expression);
    return false;
  };
  return {
    name: 'kb-icon-label',
    visitor: {
      JSXElement(path) {
        const el = path.node.openingElement;
        if (!t.isJSXIdentifier(el.name) || !TAGS.has(el.name.name)) return;
        let title = null;
        for (const a of el.attributes) {
          if (!t.isJSXAttribute(a)) continue; // a spread may carry anything — the explicit attributes decide
          if (a.name.name === 'aria-label' || a.name.name === 'aria-labelledby') return;
          if (a.name.name === 'title') title = a;
        }
        if (!path.node.children.every(silent)) return;
        const words = path.node.children.map(hiddenWords).find(Boolean);
        const label = words || (title && title.value && t.cloneNode(title.value, true));
        if (!label) return;
        // right after `title` (at the front when there is none): a later spread that carries its own title or
        // aria-label (a denied control says why) wins over both, as it did over `title`
        el.attributes.splice(title ? el.attributes.indexOf(title) + 1 : 0, 0, t.jsxAttribute(t.jsxIdentifier('aria-label'), label));
      },
    },
  };
}
