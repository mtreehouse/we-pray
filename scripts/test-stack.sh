#!/usr/bin/env bash
# 통합 테스트용 격리 스택 (Postgres + 앱 컨테이너)을 올리고 내린다.
# 운영 DB(wp-db)·운영 앱(wepray)과는 컨테이너, 네트워크, 포트, 데이터가 모두 분리되어 있다.
#
#   scripts/test-stack.sh up     # 이미지 빌드 → 테스트 DB 기동 → 마이그레이션 → 성경 seed → 앱 기동
#   scripts/test-stack.sh down   # 테스트 컨테이너·네트워크 삭제 (DB는 tmpfs라 데이터도 함께 사라진다)
#   scripts/test-stack.sh env    # 테스트 실행에 필요한 환경변수 출력
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# 호스트에서 직접 실행하면 127.0.0.1, 컨테이너 안에서 도커 소켓으로 실행하면 브리지 게이트웨이(예: 172.17.0.1)를 쓴다.
TEST_HOST="${TEST_HOST:-127.0.0.1}"
TEST_DB_PORT="${TEST_DB_PORT:-55439}"
TEST_APP_PORT="${TEST_APP_PORT:-57639}"

NETWORK="wepray-test"
DB_CONTAINER="wepray-test-db"
APP_CONTAINER="wepray-test-app"
IMAGE="we-pray-app:test"

DB_USER="wp_test"
DB_PASSWORD="wp_test_password"
DB_NAME="wp_test"
# 테스트 전용 고정 시크릿. 테스트가 세션 쿠키를 직접 서명할 때 같은 값을 쓴다.
TEST_NEXTAUTH_SECRET="wepray-integration-test-secret"

INTERNAL_DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@${DB_CONTAINER}:5432/${DB_NAME}?schema=public"

print_env() {
  echo "TEST_DATABASE_URL=postgresql://${DB_USER}:${DB_PASSWORD}@${TEST_HOST}:${TEST_DB_PORT}/${DB_NAME}?schema=public"
  echo "TEST_BASE_URL=http://${TEST_HOST}:${TEST_APP_PORT}"
  echo "TEST_NEXTAUTH_SECRET=${TEST_NEXTAUTH_SECRET}"
}

down() {
  docker rm -f "$APP_CONTAINER" "$DB_CONTAINER" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
}

up() {
  down
  echo "[test-stack] 이미지 빌드: $IMAGE"
  docker build -q -t "$IMAGE" "$APP_DIR" >/dev/null

  docker network create "$NETWORK" >/dev/null

  echo "[test-stack] 테스트 DB 기동 (${TEST_HOST}:${TEST_DB_PORT})"
  docker run -d --name "$DB_CONTAINER" --network "$NETWORK" \
    --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER="$DB_USER" -e POSTGRES_PASSWORD="$DB_PASSWORD" -e POSTGRES_DB="$DB_NAME" \
    -p "${TEST_HOST}:${TEST_DB_PORT}:5432" \
    postgres:17-alpine >/dev/null

  for _ in $(seq 1 60); do
    # 초기화 중 임시 서버가 아니라 TCP로 접속 가능한 실제 서버가 뜰 때까지 기다린다.
    if docker exec "$DB_CONTAINER" pg_isready -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then break; fi
    sleep 1
  done

  echo "[test-stack] 마이그레이션 + 성경 본문 seed"
  docker run --rm --network "$NETWORK" -e DATABASE_URL="$INTERNAL_DATABASE_URL" "$IMAGE" \
    sh -c "npx prisma migrate deploy >/dev/null && npx prisma db seed" | tail -1

  echo "[test-stack] 테스트 앱 기동 (http://${TEST_HOST}:${TEST_APP_PORT})"
  # 메일(RESEND)·OAuth 키는 일부러 넘기지 않는다: 테스트가 외부 서비스로 요청을 보내지 않게 한다.
  docker run -d --name "$APP_CONTAINER" --network "$NETWORK" \
    -e DATABASE_URL="$INTERNAL_DATABASE_URL" \
    -e NEXTAUTH_URL="http://${TEST_HOST}:${TEST_APP_PORT}" \
    -e NEXTAUTH_SECRET="$TEST_NEXTAUTH_SECRET" \
    -e NODE_ENV=production -e NEXT_TELEMETRY_DISABLED=1 \
    -p "${TEST_HOST}:${TEST_APP_PORT}:3000" \
    "$IMAGE" >/dev/null

  for _ in $(seq 1 60); do
    if curl -s -o /dev/null -m 2 "http://${TEST_HOST}:${TEST_APP_PORT}/login"; then
      echo "[test-stack] 준비 완료"
      print_env
      return 0
    fi
    sleep 1
  done

  echo "[test-stack] 앱이 응답하지 않습니다" >&2
  docker logs --tail 30 "$APP_CONTAINER" >&2 || true
  return 1
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  env) print_env ;;
  *) echo "usage: $0 up|down|env" >&2; exit 2 ;;
esac
