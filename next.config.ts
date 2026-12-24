import type { NextConfig } from "next";

/**
 * Robôs que recebem título e descrição já no <head> (sem streaming): a lista padrão do Next
 * (node_modules/next/dist/shared/lib/router/utils/html-bots.js) mais o Google e os buscadores de IA.
 */
const HEAD_BOTS =
  /[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|Googlebot|GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-User|Claude-SearchBot|PerplexityBot|Perplexity-User|meta-externalagent|CCBot|Amazonbot|Bytespider/i;

const nextConfig: NextConfig = {
  htmlLimitedBots: HEAD_BOTS,
  serverExternalPackages: ["pg", "bcryptjs"],
  experimental: {
    serverActions: {
      // comprovantes de repasse (PDF/imagem) são enviados via Server Actions
      bodySizeLimit: "10mb",
    },
  },
};

export default nextConfig;
