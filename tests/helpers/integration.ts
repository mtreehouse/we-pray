import { PrismaClient, type AuthProvider, type User, type UserRole } from "@prisma/client";
import { encode } from "next-auth/jwt";
import { integrationEnv } from "./integration-env";

const env = integrationEnv();

export const baseUrl = env.baseUrl;
export const prisma = new PrismaClient({ datasources: { db: { url: env.databaseUrl } } });

let sequence = 0;

/** 테스트 실행마다 겹치지 않는 짧은 문자열. 닉네임(최대 16자)·방 제목 검색어로 쓴다. */
export function unique(prefix = "") {
  sequence += 1;
  return prefix + Date.now().toString(36).slice(-6) + sequence.toString(36) + Math.floor(Math.random() * 1296).toString(36);
}

export type ApiResponse<T = Record<string, unknown>> = {
  status: number;
  /** JSON 응답이면 파싱한 값, 아니면 빈 객체. */
  body: T & { error?: string };
  text: string;
  location: string | null;
};

export type ApiClient = {
  get: <T = Record<string, any>>(path: string) => Promise<ApiResponse<T>>;
  post: <T = Record<string, any>>(path: string, body?: unknown) => Promise<ApiResponse<T>>;
  patch: <T = Record<string, any>>(path: string, body?: unknown) => Promise<ApiResponse<T>>;
  put: <T = Record<string, any>>(path: string, body?: unknown) => Promise<ApiResponse<T>>;
  delete: <T = Record<string, any>>(path: string, body?: unknown) => Promise<ApiResponse<T>>;
};

function client(cookie: string | null): ApiClient {
  async function request<T>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";

    const response = await fetch(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      // 리다이렉트를 따라가지 않고 상태 코드와 Location 을 직접 확인한다.
      redirect: "manual"
    });
    const text = await response.text();
    let parsed = {} as T & { error?: string };
    if ((response.headers.get("content-type") ?? "").includes("application/json")) {
      try {
        parsed = JSON.parse(text);
      } catch {
        // JSON 이 아니면 빈 객체로 둔다.
      }
    }

    const rawLocation = response.headers.get("location");
    return {
      status: response.status,
      body: parsed,
      text,
      // 절대 주소로 오든 상대 주소로 오든 경로+쿼리로 맞춘다.
      location: rawLocation === null ? null : rawLocation.startsWith(baseUrl) ? rawLocation.slice(baseUrl.length) || "/" : rawLocation
    };
  }

  return {
    get: (path) => request("GET", path),
    post: (path, body) => request("POST", path, body ?? {}),
    patch: (path, body) => request("PATCH", path, body ?? {}),
    put: (path, body) => request("PUT", path, body ?? {}),
    delete: (path, body) => request("DELETE", path, body)
  };
}

/** 로그인하지 않은 방문자. */
export const anon = client(null);

/** 실제 로그인(OAuth) 없이, 앱과 같은 시크릿으로 서명한 세션 쿠키를 만든다. */
export async function sessionCookie(user: Pick<User, "id" | "provider" | "providerUserId" | "role" | "nickname">, secret = env.secret) {
  const token = await encode({
    secret,
    token: {
      sub: user.id,
      userId: user.id,
      provider: user.provider,
      providerUserId: user.providerUserId,
      role: user.role,
      nickname: user.nickname
    }
  });
  return "next-auth.session-token=" + token;
}

export type TestUser = { user: User; api: ApiClient; nickname: string };

export async function createUser(options: {
  nickname?: string | null;
  role?: UserRole;
  provider?: AuthProvider;
  bibleCopyrightAllowed?: boolean;
} = {}): Promise<TestUser> {
  const nickname = options.nickname === undefined ? unique("u") : options.nickname;
  const user = await prisma.user.create({
    data: {
      provider: options.provider ?? "google",
      providerUserId: unique("oauth-"),
      nickname,
      role: options.role ?? "user",
      bibleCopyrightAllowed: options.bibleCopyrightAllowed ?? false
    }
  });

  return { user, api: client(await sessionCookie(user)), nickname: nickname ?? "" };
}

export function clientWithCookie(cookie: string) {
  return client(cookie);
}

/** 한국 시간 기준 오늘 날짜(YYYY-MM-DD)에서 days 만큼 떨어진 날짜. */
export function kstDateKey(days = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const date = new Date(parts + "T00:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 로그인이 필요한 API 를 비로그인으로 부르면 로그인 페이지로 보낸다. */
export function isRedirectTo(response: ApiResponse<unknown>, path: string) {
  return [302, 303, 307, 308].includes(response.status) && response.location === path;
}
