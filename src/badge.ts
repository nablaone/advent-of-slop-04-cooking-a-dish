const site = 'https://advent-of-slop.quesma.com';

const css = `
  nav {
    position: fixed;
    top: 0;
    right: 0;
    z-index: 2147483647;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    max-width: 100vw;
    background: #0f3b2d;
    font: 700 0.8125rem/1.2 system-ui, sans-serif;
  }
  a {
    padding: 0.35rem 0.6rem;
    color: #f6ecd6;
    text-decoration: none;
  }
  a:hover {
    text-decoration: underline;
  }
  .site {
    font-weight: 400;
  }
  .day {
    background: #b8232f;
  }
  .name {
    color: #e2ab2f;
  }
`;

const link = (part: 'site' | 'day' | 'name', href: string, text: string): HTMLAnchorElement => {
  const anchor = document.createElement('a');
  anchor.className = part;
  anchor.href = href;
  anchor.textContent = text;
  return anchor;
};

class AdventBadge extends HTMLElement {
  connectedCallback(): void {
    const day = Number(this.getAttribute('day'));
    if (!Number.isInteger(day) || day < 1 || day > 24) {
      throw new Error(`<advent-badge> needs day="1" to day="24", got ${this.getAttribute('day')}`);
    }
    const name = this.getAttribute('name');
    if (name === null || name.trim() === '') {
      throw new Error('<advent-badge> needs name="...", the title of its day, such as name="Living fishtank"');
    }
    const style = document.createElement('style');
    style.textContent = css;
    const label = document.createElement('nav');
    const door = link('day', `${site}/day/${day}/`, String(day));
    door.setAttribute('aria-label', `Day ${day}`);
    label.append(link('site', `${site}/`, 'Advent of AI Slop'), door, link('name', `${site}/day/${day}/`, name));
    this.attachShadow({ mode: 'open' }).append(style, label);
  }
}

customElements.define('advent-badge', AdventBadge);
