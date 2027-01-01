/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ["192.168.50.151"],
  async headers() {
    // 증서 글꼴 파일은 이름이 바뀌지 않는 한 내용도 같으므로 오래 캐시한다.
    return [
      {
        source: "/fonts/certificate/:file(.+\\.woff2)",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }]
      }
    ];
  }
};

export default nextConfig;
