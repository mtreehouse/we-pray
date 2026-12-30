// 통합 테스트 환경 변수. 실수로 운영 DB를 건드리지 않도록 테스트 스택 전용 값만 받는다.
function required(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} 가 없습니다. scripts/test-stack.sh up 을 실행하고 출력된 환경변수를 지정해주세요.`);
  }
  return value;
}

export function integrationEnv() {
  const databaseUrl = required("TEST_DATABASE_URL");
  const baseUrl = required("TEST_BASE_URL").replace(/\/$/, "");
  const secret = required("TEST_NEXTAUTH_SECRET");

  const database = new URL(databaseUrl);
  const databaseName = database.pathname.replace(/^\//, "");
  // 테스트는 데이터를 직접 만들고 지운다. 이름이 _test 로 끝나는 DB 가 아니면 절대 진행하지 않는다.
  if (!databaseName.endsWith("_test") || database.port === "55432") {
    throw new Error(`테스트 전용 DB가 아닙니다: ${database.host}/${databaseName}`);
  }

  return { databaseUrl, baseUrl, secret };
}
