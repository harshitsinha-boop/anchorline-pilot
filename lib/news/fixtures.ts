import { mockStories } from "../mock/world";
import { now } from "../time/clock";
import { excerptOf } from "./text";
import type { NewsSource } from "./types";
/** Fictional stories, released as simulated time passes them. */
export const fixtureSource = (key: string): NewsSource => ({
  key,
  async fetchSince(since) {
    const due = mockStories().filter((s) => s.source === key && s.publishedAt > since && s.publishedAt <= now());
    return { items: due.map((s) => ({ source: s.source, id: s.id, url: s.url, title: s.title, text: excerptOf(s.body), tickers: [s.symbol], publishedAt: s.publishedAt, hint: s.hint })), cursor: due.length ? due[due.length - 1]!.publishedAt : since };
  },
});
