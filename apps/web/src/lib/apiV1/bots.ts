/** Crawlers and link unfurlers read cached pages but never start analyses (05 §9.5). */
const BOT =
  /bot|crawl|spider|slurp|facebookexternalhit|embedly|quora link preview|whatsapp|telegram|discord|slack|preview|headless|lighthouse|curl\/|wget|python-requests|go-http-client|httpclient|axios\/|node-fetch|scrapy/i;

export function isBot(userAgent: string | null | undefined): boolean {
  if (!userAgent || userAgent.trim().length < 8) return true;
  return BOT.test(userAgent);
}
