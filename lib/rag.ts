import knowledgeBase from "@/data/knowledge-base.json";

export interface KBArticle {
  id: string;
  title: string;
  category: string;
  keywords: string[];
  content: string;
}

export interface RAGResult {
  articles: KBArticle[];
  contextText: string;
}

/**
 * Simple keyword-based search over the knowledge base.
 * Scores each article by how many of its keywords appear in the query,
 * then returns the top matches with a score above zero.
 */
export function searchKnowledgeBase(query: string, maxResults = 3): RAGResult {
  const words = new Set(query.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const scored = (knowledgeBase.articles as KBArticle[]).map((article) => {
    const title = new Set(article.title.toLowerCase().match(/[a-z0-9]+/g));
    let score = 0;
    for (const keyword of article.keywords) {
      if (keyword.split("-").every(part => words.has(part) || words.has(part + "s"))) {
        score += title.has(keyword) ? 5 : 3;
      }
    }
    for (const word of words) {
      if (word.length > 3 && title.has(word) && !["your", "with", "from"].includes(word)) score++;
    }
    return { article, score };
  });

  const relevant = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults)
    .map((s) => s.article);

  const contextText =
    relevant.length > 0
      ? relevant
          .map(
            (a) =>
              `[${a.id}] ${a.title} (${a.category})\n${a.content}`
          )
          .join("\n\n---\n\n")
      : "";

  return { articles: relevant, contextText };
}
