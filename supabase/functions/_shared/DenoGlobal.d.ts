// tsc(tsconfig.functions.json)용 최소 Deno 전역 선언. Deno 런타임은 이 파일을 쓰지 않는다(어디서도 import 하지 않음).
// BillingDenoRuntime.ts가 쓰는 API만 선언한다.
declare namespace Deno {
  interface Env {
    get: (key: string) => string | undefined;
  }

  const env: Env;

  const serve: (handler: (request: Request) => Response | Promise<Response>) => unknown;
}
