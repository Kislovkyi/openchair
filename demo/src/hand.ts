/** A hand that uses a page like a person: it looks for a thing, moves there and taps it. */
export class Hand {
  private quick = matchMedia("(prefers-reduced-motion: reduce)").matches;

  pause(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, this.quick ? ms / 5 : ms));
  }

  static byText(selector: string, text: string) {
    return [...document.querySelectorAll<HTMLElement>(selector)].find((e) => e.innerText.replace(/\s+/g, " ").includes(text)) ?? null;
  }

  /** React only notices a value that arrives through the original setter. */
  static fill(field: HTMLInputElement, value: string) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }

  async find<T extends Element>(look: () => T | null, patience = 15_000): Promise<T> {
    const until = Date.now() + patience;
    for (;;) {
      const found = look();
      if (found) return found;
      if (Date.now() > until) throw new Error(`Not on the screen: ${look}`);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }

  async tap(look: () => HTMLElement | null, after = 380) {
    const target = await this.find(look);
    this.reveal(target);
    await this.pause(after && 160);
    const box = target.getBoundingClientRect();
    const mark = document.createElement("div");
    mark.className = "tap";
    mark.style.left = `${box.left + Math.min(box.width / 2, 160)}px`;
    mark.style.top = `${box.top + box.height / 2}px`;
    document.body.append(mark);
    mark.addEventListener("animationend", () => mark.remove());
    target.click();
    await this.pause(after);
  }

  async type(look: () => HTMLInputElement | null, text: string) {
    const field = await this.find(look);
    this.reveal(field);
    field.focus();
    const steps = 4;
    for (let i = 1; i <= steps; i++) {
      Hand.fill(field, text.slice(0, Math.ceil((text.length * i) / steps)));
      await this.pause(45);
    }
    field.blur();
  }

  private reveal(target: Element) {
    const box = target.getBoundingClientRect();
    if (box.top < 90 || box.bottom > window.innerHeight - 110) {
      window.scrollBy({ top: box.top - window.innerHeight / 2, behavior: "instant" });
    }
  }
}
