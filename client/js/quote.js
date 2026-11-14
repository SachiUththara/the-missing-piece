// Fetches and displays a random inspirational quote with its author
// and optional source credit, hiding the quote section if retrieval fails.
import { api } from "./apiClient.js";
import { h } from "./dom.js";

export async function showQuote(figure) {
  if (!figure) return;
  try {
    const { quote } = await api.randomQuote();
    figure.replaceChildren(
      h("blockquote", {}, `“${quote.text}”`),
      h(
        "figcaption",
        {},
        `— ${quote.author}`,
        quote.credit
          ? h("a", { className: "quote-credit", href: quote.credit.url, target: "_blank", rel: "noopener" }, quote.credit.text)
          : null
      )
    );
    figure.hidden = false;
  } catch {
    figure.hidden = true;
  }
}
