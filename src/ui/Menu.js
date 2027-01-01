/** A titled panel with a column of buttons. Items are { label, detail, action }. */
export class Menu {
  constructor({ title, text, items = [] }) {
    this.element = document.createElement('section');
    this.element.className = 'screen';

    const heading = document.createElement('h1');
    heading.textContent = title;
    this.element.append(heading);

    if (text) {
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      this.element.append(paragraph);
    }

    for (const { label, detail, action } of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      if (detail) {
        const small = document.createElement('small');
        small.textContent = detail;
        button.append(small);
      }
      button.addEventListener('click', action);
      this.element.append(button);
    }
    this.element.addEventListener('keydown', (event) => this.#onKey(event));
  }

  /** The arrows go from one button to the next, and around. */
  #onKey(event) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    const buttons = [...this.element.querySelectorAll('button:enabled')];
    const index = buttons.indexOf(document.activeElement);
    buttons.at((index + step) % buttons.length)?.focus();
    event.preventDefault();
  }

  /** Focuses the first button, so the menu can be used from the keyboard straight away. */
  focus() {
    this.element.querySelector('button')?.focus();
  }
}
