module.exports = {
  distDir: process.env.TF_DIST || '.next',
  devIndicators: false,
  experimental: { cpus: 2 },
  poweredByHeader: false,
  outputFileTracingRoot: __dirname,
}
