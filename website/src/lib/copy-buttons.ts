/** Makes every `data-copy="<id>"` button copy that element's text. The button says so for a moment, and `status` (a live region)
 *  tells it to screen readers, or what to do when the browser does not allow it. */
export function copyButtons(status: HTMLElement) {
  document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach(button => {
    const label = button.textContent;
    let timer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', async () => {
      clearTimeout(timer);
      try {
        await navigator.clipboard.writeText(document.getElementById(button.dataset.copy!)!.textContent ?? '');
        status.textContent = button.textContent = button.dataset.copied!;
        timer = setTimeout(() => { button.textContent = label; status.textContent = ''; }, 1800);
      } catch { status.textContent = button.dataset.error!; }
    });
  });
}
