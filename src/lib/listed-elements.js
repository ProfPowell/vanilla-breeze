/**
 * The controls of a form, whatever its fields are named.
 *
 * A control's name becomes a property of its form, in front of the form's
 * own: `<input name="elements">` makes `form.elements` that input. So the
 * collection is read with the getter of the prototype, which no control
 * can stand in for.
 *
 * `src/lib/form-request.js` has the same few lines of its own, because
 * that file imports nothing.
 *
 * @param {HTMLFormElement} form
 * @returns {Element[]} Its listed elements, in tree order
 */
export function listedElements(form) {
  const getter = Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'elements')?.get;
  return Array.from(getter ? getter.call(form) : form.elements);
}
