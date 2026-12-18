'use strict';
function createBrowserButton(root, options) {
  const name = 'now-weapp-button';
  if (!root.customElements || !root.HTMLElement?.prototype.attachInternals || !('form' in (root.ElementInternals?.prototype || {}))) {
    return {nodeName:'button', created(element) { element.type = 'button'; }};
  }
  if (!root.customElements.get(name)) {
    // A normal CSS box gets the same auto width as wx-button. Form association keeps labels and :disabled working.
    root.customElements.define(name, class extends root.HTMLElement {
      static formAssociated = true;
      get disabled() { return this.matches(':disabled'); }
      set disabled(value) { this.toggleAttribute('disabled', Boolean(value)); }
      click() { if (!this.disabled) super.click(); }
    });
  }
  return {
    nodeName:name,
    created(element) {
      let spacePressed = false;
      element.setAttribute('role', 'button');
      element.setAttribute('tabindex', '0');
      element.addEventListener('click', event => {
        if (!element.disabled) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      }, true);
      function interactiveKey(event) {
        return (event.composedPath?.()[0] || event.target) === element && event.isTrusted && !event.defaultPrevented && !event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey && options.interactive(element);
      }
      element.addEventListener('keydown', event => {
        if (!['Enter', ' '].includes(event.key) || !interactiveKey(event)) return;
        event.preventDefault();
        if (event.key === 'Enter') {
          if (!event.repeat) options.activate(element, event);
        } else spacePressed = true;
      });
      element.addEventListener('keyup', event => {
        if (event.key !== ' ') return;
        const pressed = spacePressed;
        spacePressed = false;
        if (!pressed || !interactiveKey(event)) return;
        event.preventDefault();
        options.activate(element, event);
      });
      element.addEventListener('blur', () => { spacePressed = false; });
    },
  };
}
module.exports = createBrowserButton;
