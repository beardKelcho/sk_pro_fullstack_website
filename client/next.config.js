const path = require('path');
const packageJson = require('./package.json');
const staging = process.env.VERCEL_GIT_COMMIT_REF === 'develop' || process.env.SKPRO_BUILD === 'staging';
const stagingEnv = staging ? require('./staging.cjs')(require('./staging.json')) : {};
Object.assign(process.env, stagingEnv);

const nextVersion = packageJson.dependencies?.next || '0.0.0';
const nextMajorVersion = Number.parseInt(
  String(nextVersion).replace(/^[^\d]*/, '').split('.')[0] || '0',
  10
);

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    ...stagingEnv,
    NEXT_PUBLIC_APP_VERSION: require("./package.json").version,
  },
  outputFileTracingRoot: path.resolve(__dirname),
  reactStrictMode: true,
  output: "export",
  turbopack: {
    root: path.resolve(__dirname),
  },
  trailingSlash: true,
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" }
    ],
  },
  webpack: (config) => {
    config.ignoreWarnings = config.ignoreWarnings || [];
    config.ignoreWarnings.push({
      module: /@prisma\/instrumentation[\\/]node_modules[\\/]@opentelemetry[\\/]instrumentation/,
      message: /Critical dependency: the request of a dependency is an expression/,
    });

    return config;
  },
};

if (Number.isFinite(nextMajorVersion) && nextMajorVersion < 16) {
  nextConfig.eslint = {
    // Next 15 still reads this flag during build. Next 16 removed the option.
    ignoreDuringBuilds: true,
  };
}

module.exports = nextConfig;
