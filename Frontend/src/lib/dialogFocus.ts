export function trapDialogFocus(event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const dialog = document.querySelector<HTMLDialogElement>('dialog:modal');
  if (!dialog || dialog.querySelector('.swal2-container:not(.swal2-toast-shown)')) return;

  const selector = 'button, input, select, textarea, a[href], [tabindex]';
  const controls = [...dialog.querySelectorAll<HTMLElement>(selector)].filter(control =>
    control.tabIndex >= 0 && !control.matches(':disabled') && !control.closest('[inert], [hidden]') &&
    control.getClientRects().length && getComputedStyle(control).visibility === 'visible');
  const first = controls[0], last = controls.at(-1);
  const current = document.activeElement;
  if (!first || !last) return;
  if (!dialog.contains(current) || (event.shiftKey ? current === first : current === last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
