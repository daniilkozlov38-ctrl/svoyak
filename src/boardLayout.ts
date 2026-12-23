// Measure on the board itself. Two boards in one room may have different
// aspect ratios, fonts and usable heights for the same question.
export function fitBoard(box: HTMLElement) {
  const panel = box.parentElement!;
  const prompt = box.querySelector<HTMLElement>(".questionPrompt");
  const body = prompt?.querySelector<HTMLElement>(".rich");
  const image = prompt?.querySelector("img");
  function fit() {
    if (!box.isConnected || box.hidden) return;
    delete panel.dataset.layout;
    box.style.fontSize = "";
    const max = parseFloat(getComputedStyle(box).fontSize);
    if (
      body?.textContent?.trim() &&
      box.clientWidth >= 640 &&
      box.scrollHeight > box.clientHeight + 1
    ) {
      panel.dataset.layout = image ? "illustrated" : "columns";
    }
    const columns = panel.dataset.layout === "columns";
    const math = body?.querySelectorAll<HTMLElement>(".katex-html");
    function fits() {
      if (
        box.scrollHeight > box.clientHeight + 1 ||
        box.scrollWidth > box.clientWidth + 1
      )
        return false;
      if (!body) return true;
      if (
        body.scrollWidth > body.clientWidth + 1 ||
        body.offsetHeight > box.clientHeight + 1
      )
        return false;
      if (columns && math?.length) {
        const bounds = body.getBoundingClientRect();
        const mid = bounds.left + bounds.width / 2;
        // A wide formula in the first column can cross the gutter without
        // changing the outer scroll width. Check its rendered fragments too.
        for (const formula of math)
          for (const rect of Array.from(formula.getClientRects()))
            if (rect.left < mid && rect.right > mid) return false;
      }
      return true;
    }
    // Search for the largest size that fits, after the columns have balanced.
    if (!fits()) {
      let lo = Math.min(12, Math.floor(max)),
        hi = Math.floor(max);
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        box.style.fontSize = mid + "px";
        if (fits()) lo = mid;
        else hi = mid - 1;
      }
      box.style.fontSize = lo + "px";
    }
  }
  let pending = 0;
  function schedule() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(fit);
  }
  const observer = new ResizeObserver(schedule);
  observer.observe(box);
  box.addEventListener("load", schedule, true);
  document.fonts.addEventListener("loadingdone", schedule);
  fit();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(pending);
    box.removeEventListener("load", schedule, true);
    document.fonts.removeEventListener("loadingdone", schedule);
    delete panel.dataset.layout;
  };
}
