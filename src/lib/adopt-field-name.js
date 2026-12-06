/**
 * A component that wraps an input takes over its place in the form.
 *
 * The documented markup puts `name` on the inner input, so the form works
 * without script. Once the component is the form control, the name moves
 * to it, and so do the attributes that say how that named field is sent:
 * `data-value-type` (with its message) and `data-header`. Left behind on
 * a control with no name, they would describe a field that sends nothing.
 *
 * An attribute the author wrote on the component itself is kept.
 *
 * @param {HTMLElement} host - The form-associated component
 * @param {Element} input - The input it wraps
 */
export function adoptFieldName(host, input) {
  const name = input.getAttribute('name');
  if (!name) return;
  if (!host.hasAttribute('name')) host.setAttribute('name', name);
  input.removeAttribute('name');
  for (const attribute of ['data-value-type', 'data-message-value-type', 'data-header']) {
    const value = input.getAttribute(attribute);
    if (value === null) continue;
    if (!host.hasAttribute(attribute)) host.setAttribute(attribute, value);
    input.removeAttribute(attribute);
  }
}
