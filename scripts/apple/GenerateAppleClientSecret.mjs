/* global process, console, Buffer */
// Sign in with Apple 웹 OAuth용 Client Secret(JWT, ES256)을 만들어 클립보드에 복사한다.
// Supabase → Authentication → Apple → Secret Key (for OAuth)에 붙여 넣는다. 6개월마다 다시 만든다.
// 사용: node scripts/apple/GenerateAppleClientSecret.mjs <AuthKey_XXXX.p8 경로>
// 키 파일 내용과 만든 값은 화면에 출력하지 않는다.
import { createPrivateKey, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const TEAM_ID = 'SUZ336H4W3';
const KEY_ID = 'KR992LJC83';
const SERVICES_ID = 'app.trailstudio.signin';
const LIFETIME_SECONDS = 180 * 24 * 60 * 60;

const keyPath = process.argv[2];

if (!keyPath) {
  console.error('사용: node scripts/apple/GenerateAppleClientSecret.mjs <AuthKey_XXXX.p8 경로>');
  process.exit(1);
}

const toBase64Url = (value) => Buffer.from(value).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const header = toBase64Url(JSON.stringify({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' }));
const payload = toBase64Url(
  JSON.stringify({ iss: TEAM_ID, iat: now, exp: now + LIFETIME_SECONDS, aud: 'https://appleid.apple.com', sub: SERVICES_ID }),
);
const signingInput = `${header}.${payload}`;
const key = createPrivateKey(readFileSync(keyPath));
const signature = sign('sha256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');

execFileSync('pbcopy', { input: `${signingInput}.${signature}` });

const expiresAt = new Date((now + LIFETIME_SECONDS) * 1000).toISOString().slice(0, 10);

console.log(`클립보드에 복사했습니다. 만료일: ${expiresAt} (그 전에 다시 만들어 Supabase에 넣으세요)`);
