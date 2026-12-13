// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  // SITE_URL is set by the GitHub Pages workflow until jtcl1.com is connected
  site: process.env.SITE_URL || 'https://jtcl1.com',
  // let the temporary Cloudflare preview links (*.trycloudflare.com) reach `astro preview`
  server: { allowedHosts: ['.trycloudflare.com'] },
  vite: { preview: { allowedHosts: ['.trycloudflare.com'] } },
});
