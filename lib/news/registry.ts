import { isMock } from "../config/env";
import { SOURCES } from "../config/sources";
import { alpacaNews, finnhubNews } from "./apis";
import { sec8k, secForm4 } from "./edgar";
import { fixtureSource } from "./fixtures";
import { businessWire, fda, globeNewswire, prNewswire } from "./rss";
import type { NewsSource } from "./types";
const LIVE: NewsSource[] = [sec8k, secForm4, prNewswire, globeNewswire, businessWire, alpacaNews, finnhubNews, fda];
export const newsSources = (): NewsSource[] => (isMock() ? SOURCES.map((s) => fixtureSource(s.key)) : LIVE);
