export const LOGIN_NEXT_COOKIE_NAME = "wepray_login_next_path";
export const LOGIN_NEXT_STORAGE_KEY = "wepray:login-next-path";

export function safeNextPath(value: unknown, fallback = "/") {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  // 브라우저는 역슬래시를 슬래시로 바꾸고 탭·줄바꿈을 지운 뒤 주소를 해석한다. "/\\evil.example" 이나
  // "/\t/evil.example" 이 "//evil.example"(외부 사이트)로 읽히지 않도록 막는다.
  if (/[\\\u0000-\u001f]/.test(value)) return fallback;
  return value;
}

export function isRoomNextPath(path: string) {
  return (
    path.startsWith("/join/pray-room/") ||
    path.startsWith("/join/bible-room/") ||
    path.startsWith("/pray-room/") ||
    path.startsWith("/bible-room/")
  );
}
