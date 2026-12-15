export type SourceKind = "primary" | "wire" | "media" | "aggregator";
export interface SourceDef { key: string; name: string; kind: SourceKind; prior: number; why: string }

/** Starting trust is a prior, worth PRIOR_STRENGTH observations, so real results soon outweigh it. */
export const PRIOR_STRENGTH = 10;
export const SOURCES: SourceDef[] = [
  { key: "sec_8k", name: "SEC EDGAR 8-K filings", kind: "primary", prior: 0.6, why: "Filed by the company under legal liability, timestamped, free to open." },
  { key: "sec_form4", name: "SEC EDGAR Form 4 insider trades", kind: "primary", prior: 0.58, why: "Executives buying with their own money, reported within two business days." },
  { key: "prnewswire", name: "PR Newswire", kind: "wire", prior: 0.55, why: "The company's own words at the moment of release; promotional in tone." },
  { key: "globenewswire", name: "GlobeNewswire", kind: "wire", prior: 0.55, why: "The same as PR Newswire, with a different set of issuers." },
  { key: "businesswire", name: "Business Wire", kind: "wire", prior: 0.55, why: "The same as PR Newswire, with a different set of issuers." },
  { key: "benzinga", name: "Benzinga via Alpaca News", kind: "media", prior: 0.5, why: "Fast and already tagged with tickers; mixes facts with commentary." },
  { key: "finnhub", name: "Finnhub company news", kind: "aggregator", prior: 0.45, why: "Wide coverage from many publishers; quality varies." },
  { key: "fda", name: "FDA press announcements", kind: "primary", prior: 0.6, why: "The regulator's own decision on a drug or device." },
];
export const UNKNOWN_PRIOR = 0.4;

export function sourceDef(key: string): SourceDef {
  return SOURCES.find((s) => s.key === key) ?? { key, name: key.replace(/^(alpaca|finnhub):/, ""), kind: "media", prior: key.startsWith("finnhub:") ? 0.45 : UNKNOWN_PRIOR, why: "Publisher seen through a news feed; starts with low trust." };
}

export const FEEDS = {
  sec8k: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&owner=include&count=100&output=atom",
  secForm4: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=4&owner=only&count=100&output=atom",
  secTickers: "https://www.sec.gov/files/company_tickers.json",
  prnewswire: "https://www.prnewswire.com/rss/news-releases-list.rss",
  globenewswire: "https://www.globenewswire.com/RssFeed/orgclass/1/feedTitle/GlobeNewswire%20-%20News%20about%20Public%20Companies",
  businesswire: "https://feed.businesswire.com/rss/home/?rss=G1QFDERJXkJeEFpRWQ==",
  fda: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml",
} as const;
