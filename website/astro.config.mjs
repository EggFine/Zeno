import { defineConfig } from 'astro/config';

// The install commands on the page are made from this address: a site served elsewhere sets SITE_URL.
export default defineConfig({
  site: process.env.SITE_URL || 'https://zeno.eggfine.com',
  base: process.env.BASE_PATH || '/',
  trailingSlash: 'always',
  devToolbar: { enabled: false },
});
