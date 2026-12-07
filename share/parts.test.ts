import { describe, expect, it } from "vitest";
import { escape, isReader, linkPage } from "./src/parts";

const site = { site: "https://jumpers.whichlooklike.earth", name: "Jumpers which look like Earth", here: "https://share.whichlooklike.earth" };
const link = {
  design: "raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib/even/Sea%20%26%20sky.b.c.d",
  title: 'The Earth over "Here" & <there>',
  about: "A raglan jumper.",
  card: "https://share.whichlooklike.earth/card/raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib/even.jpg",
};

describe("the link maker's pages", () => {
  it("gives a preview the design's name, its line and its card", () => {
    const html = linkPage(link, site, false);
    expect(html).toContain('<meta property="og:title" content="The Earth over &quot;Here&quot; &amp; &lt;there&gt;">');
    expect(html).toContain(`<meta property="og:image" content="${link.card}">`);
    expect(html).toContain('<meta property="og:image:width" content="1200">');
    expect(html).toContain(`<meta property="og:url" content="https://share.whichlooklike.earth/${link.design}">`);
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).not.toContain("<there>");
    // Nothing that sends it on: a program reading the page for its preview stays on it.
    expect(html).not.toContain("<script");
    expect(html).not.toContain("refresh");
    expect(html).toContain(`<a href="https://jumpers.whichlooklike.earth/#${link.design}">`);
  });

  it("sends a person on to the design, by a script nothing in the design can close", () => {
    const html = linkPage(link, site, true);
    expect(html).toContain(`<script>location.replace("https://jumpers.whichlooklike.earth/#${link.design}");</script>`);
    expect(html).not.toContain("refresh");
    const odd = linkPage({ ...link, design: "raglan/m/</script><script>alert(1)</script>" }, site, true);
    expect(odd).not.toContain("</script><script>alert");
    expect(escape(`<a href='x'>&</a>`)).toBe("&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;");
  });

  it("tells the programs reading a link for its preview from people's browsers", () => {
    for (const reader of [
      "WhatsApp/2.23.20.0 A",
      "WhatsApp/2.2412.54 i",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0",
      "Twitterbot/1.0",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "TelegramBot (like TwitterBot)",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
      "Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)",
      "http.rb/5.1.1 (Mastodon/4.2.0; +https://mastodon.social/)",
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 (compatible; Google-PageRenderer)",
    ])
      expect(isReader(reader), reader).toBe(true);
    for (const person of [
      null,
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
      // Apps' own browsers, opening a link a person tapped.
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0]",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.20.0.44 (like Safari/8618.1.15.10.15, panda)",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.30",
      "Mozilla/5.0 (Linux; Android 13; CUBOT X70) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
    ])
      expect(isReader(person), person ?? "none").toBe(false);
  });
});
