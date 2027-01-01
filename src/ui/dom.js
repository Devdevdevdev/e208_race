/** Creates an element: h('p', { className: 'note' }, 'Hello ', h('b', {}, 'you')). */
export function h(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children.filter((child) => child !== null && child !== undefined));
  return element;
}

/** A button, with an optional line of small text. */
export function createButton({ label, detail, action, disabled = false, className = '' }) {
  const button = h('button', { type: 'button', disabled, className }, label);
  if (detail) button.append(h('small', {}, detail));
  button.addEventListener('click', action);
  return button;
}

/**
 * A table. `rows` are { cells, className }; `heads` are the titles of the columns. The first cell
 * that is a text is aligned to the left, the others to the right.
 */
export function createTable({ caption, heads, rows, className = '' }) {
  const table = h('table', { className: `results ${className}` });
  if (caption) table.append(h('caption', {}, caption));
  if (heads) {
    const cells = heads.map((text) => h('th', { scope: 'col' }, text));
    table.append(h('thead', {}, h('tr', {}, ...cells)));
  }
  const body = rows.map((row) =>
    h('tr', { className: row.className ?? '' }, ...row.cells.map((cell) => h('td', {}, cell))),
  );
  table.append(h('tbody', {}, ...body));
  return table;
}

/** Creates an SVG element, with its attributes: svg('circle', { r: 5 }). */
export function svg(tag, attributes = {}, ...children) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

const written = new WeakMap();

/** Sets the text of an element. Changing the page is slow, so only when it is different. */
export function write(element, text) {
  if (written.get(element) === text) return false;
  written.set(element, text);
  element.textContent = text;
  return true;
}
