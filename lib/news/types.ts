export interface RawItem { source: string; id: string; url: string; title: string; text: string; tickers: string[]; publishedAt: Date; hint?: string }
export interface SourceResult { items: RawItem[]; cursor: Date }
export interface NewsSource {
  /** Registry key. Items may carry a more specific source, such as a publisher name. */
  readonly key: string;
  fetchSince(since: Date, ctx: { watch: string[] }): Promise<SourceResult>;
}
