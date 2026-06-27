/** @type {import('next').NextConfig} */
const nextConfig = {
  // 長尺音声のアップロードに耐えるようボディ上限を緩める（ローカル実行向け）
  experimental: {
    serverActions: { bodySizeLimit: "512mb" },
  },
};

export default nextConfig;
