import { afterEach, expect, it, vi } from "vitest";
import { publisherOf } from "@/lib/news/apis";
import { checkStory, isStoryAddress } from "@/lib/news/linkcheck";

import { namesCompany } from "@/lib/news/text";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const URL_ = "https://www.prnewswire.com/news-releases/acme-robotics-raises-full-year-outlook-302967741.html", TITLE = "Acme Robotics Raises Full-Year Outlook";
const page = (html: string, status = 200) => { vi.stubEnv("MOCK_MODE", "false"); vi.stubGlobal("fetch", async () => new Response(html, { status })); };
it("credits the site a reader lands on", () => {
  expect(publisherOf(URL_, "benzinga")).toBe("prnewswire"); expect(publisherOf("https://www.moomoo.com/news/post/1", "benzinga")).toBe("alpaca:moomoo.com");
});
it("tells one story from a list", () => {
  expect(isStoryAddress(URL_)).toBe(true); expect(isStoryAddress("https://www.benzinga.com/news/26/12/49396312")).toBe(true);
  expect(isStoryAddress("https://www.businesswire.com/newsroom/industry/health/pharmaceutical")).toBe(false); expect(isStoryAddress("https://example.com/news.html?a=12345678")).toBe(false);
});
it("accepts only an English page that carries the headline", async () => {
  page(`<html lang="en"><title>Acme Robotics raises full-year outlook</title><p>Story</p>`); expect((await checkStory(URL_, TITLE)).ok).toBe(true);
  page(`<html lang="de"><title>${TITLE}</title>`); expect((await checkStory(URL_, TITLE)).note).toBe("not in English");
  page(`<html lang="en"><title>News</title><section class="release-body">${"Acme Robotics annuncia che le previsioni per anno sono state alzate outlook raises full year ".repeat(8)}</section>`); expect((await checkStory(URL_, TITLE)).note).toBe("not in English");
  page(`<html lang="en"><title>Ten stocks to watch</title>`); expect((await checkStory(URL_, TITLE)).ok).toBe(false);
  page("blocked", 403); expect((await checkStory(URL_, TITLE)).ok).toBe(null); expect((await checkStory(URL_, "Some Other Company Wins Contract")).ok).toBe(false);
  expect((await checkStory("https://example.com/news/acme-robotics-raises-full-year-outlook", TITLE)).ok).toBe(false);
});
it("knows Tesco is not Tractor Supply", () => {
  expect(namesCompany("Tesco PLC announces share buyback transaction", "Tractor Supply Company Common Stock", "TSCO")).toBe(false);
  expect(namesCompany("Tractor Supply's new stores", "Tractor Supply Company Common Stock", "TSCO")).toBe(true);
  expect(namesCompany("The Estée Lauder Companies elects", "The Estee Lauder Companies Inc", "EL")).toBe(true);
  expect(namesCompany("AT&T raises outlook", "AT&T Inc.", "T")).toBe(true); expect(namesCompany("Dave & Buster's reports", "Dave & Buster's Entertainment, Inc.", "PLAY")).toBe(true);
  expect(namesCompany("American Express gains", "American Airlines Group", "AAL")).toBe(false); expect(namesCompany("Acme (NASDAQ: ACMX) wins", "Other Name", "ACMX")).toBe(true);
});
