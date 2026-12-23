import type { NextConfig } from 'next';

// Three 5 MB photos and the form around them. Both limits default to less.
const config: NextConfig = {
  output: 'standalone',
  experimental: {
    inlineCss: true,
    serverActions: { bodySizeLimit: '16mb' },
    proxyClientMaxBodySize: '16mb',
  },
};

export default config;
