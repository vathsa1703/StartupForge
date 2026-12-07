/** @type {import('next').NextConfig} */
const nextConfig = {
  // When API_PROXY_TARGET is set (production), the browser calls /api on this
  // site and the request is forwarded to the API. The session cookie is then a
  // first-party cookie, so sign-in also works in browsers that block
  // third-party cookies (Safari, Firefox, incognito windows).
  async rewrites() {
    const target = process.env.API_PROXY_TARGET?.replace(/\/+$/, '');
    return target ? [{ source: '/api/:path*', destination: `${target}/api/:path*` }] : [];
  },
};

export default nextConfig;
