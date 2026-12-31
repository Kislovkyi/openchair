/** Everything a frame needs to believe that it is a normal page with a server behind it. */
import type { Demo } from "./main";

declare global {
  interface Window {
    openchair: Demo;
  }
}

if (window.parent === window) window.location.replace("./"); // opened on its own: the server is on the page around it

export const app = window.parent.openchair;

window.fetch = async (input) => {
  const path = String(input);
  if (!path.startsWith("/api/")) throw new Error(`Nothing at ${path}`);
  return app.request(path);
};

// The frames share their history and cookies with the page, so they keep their hands off both.
window.history.replaceState = () => {};
Object.defineProperty(document, "cookie", { get: () => "", set: () => {} });

// Focus and scrolling inside a frame must not move the page around it. The exception is somebody who
// goes through the calendar with the arrow keys and has to see where they are.
const focus = HTMLElement.prototype.focus;
HTMLElement.prototype.focus = function () {
  focus.call(this, { preventScroll: true });
};
const scrollIntoView = Element.prototype.scrollIntoView;
Element.prototype.scrollIntoView = function (options) {
  if (this.matches("[data-key]")) return scrollIntoView.call(this, options);
  let box = this.parentElement;
  while (box && box.scrollWidth <= box.clientWidth) box = box.parentElement;
  if (!box || box === document.documentElement || box === document.body) return;
  const [a, b] = [this.getBoundingClientRect(), box.getBoundingClientRect()];
  box.scrollBy({ left: a.left - b.left - (b.width - a.width) / 2, behavior: "smooth" });
};

/** Links between the pages of the app go to `navigate`, downloads are saved, the rest opens in a new tab. */
export function catchLinks(navigate: (path: string) => void) {
  document.addEventListener("click", async (event) => {
    const link = (event.target as Element).closest("a");
    const href = link?.getAttribute("href");
    if (!link || !href) return;
    event.preventDefault();
    if (href.startsWith("/api/")) {
      const response = await app.request(href);
      const save = document.createElement("a");
      save.href = URL.createObjectURL(await response.blob());
      save.download = /filename="(.+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "appointment.ics";
      save.click();
    } else if (href.startsWith("/")) navigate(href);
    else if (href.startsWith("http")) window.open(href, "_blank", "noopener");
  });
}
