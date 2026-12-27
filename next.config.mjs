/** @type {import('next').NextConfig} */const nextConfig={
serverExternalPackages:["@resvg/resvg-js"],
poweredByHeader:false,
reactStrictMode:true,
outputFileTracingIncludes:{
  // TikTok conversion invokes a native encoder by path. Explicitly include it
  // in every publishing entrypoint so serverless tracing cannot omit it.
  "/api/publishing/now":["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"],
  "/api/publishing/queue":["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"],
  "/api/cron/publish":["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"],
  "/api/cron/weekly":["./public/weekly-scenes/*.jpg"],
  "/*":[
    "./private/presenters/*.svg",
    "./public/presenters/extra-*.png",
    "./public/fonts/*.ttf",
    "./public/fonts/*.woff",
    "./public/design-formats/*.woff2"
  ],
  "/api/media/[id]/publish":[
    "./public/fonts/noto-sans-latin-400-normal.woff"
  ]
},
experimental:{serverActions:{bodySizeLimit:"2mb"}},headers:async()=>[{source:"/(.*)",headers:[
  {key:"X-Content-Type-Options",value:"nosniff"},
  {key:"Referrer-Policy",value:"strict-origin-when-cross-origin"},
  {key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"},
  {key:"X-Frame-Options",value:"DENY"},
  {key:"Content-Security-Policy",value:"frame-ancestors 'none'"},
]}]};export default nextConfig;
