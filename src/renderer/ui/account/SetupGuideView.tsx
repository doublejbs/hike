import { CloudConfigIssue } from '@shared/cloud/CloudConfigIssue';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { AccountScreenView } from './AccountScreenView';

interface Props {
  issues: CloudConfigIssue[];
}

interface IssueText {
  variable: string;
  problem: string;
}

const ISSUE_TEXT: Record<CloudConfigIssue, IssueText> = {
  [CloudConfigIssue.MISSING_URL]: { variable: 'VITE_SUPABASE_URL', problem: '값이 없습니다.' },
  [CloudConfigIssue.INVALID_URL]: {
    variable: 'VITE_SUPABASE_URL',
    problem: 'https origin(경로·쿼리·사용자 정보 없음) 형식이 아닙니다.',
  },
  [CloudConfigIssue.MISSING_ANON_KEY]: { variable: 'VITE_SUPABASE_ANON_KEY', problem: '값이 없습니다.' },
  [CloudConfigIssue.INVALID_ANON_KEY]: {
    variable: 'VITE_SUPABASE_ANON_KEY',
    problem: '공백 없는 20–4096자 공개용(anon·publishable) 키가 아닙니다.',
  },
  [CloudConfigIssue.SECRET_KEY]: {
    variable: 'VITE_SUPABASE_ANON_KEY',
    problem: '서버 전용(service_role·secret) 키입니다. 공개용 anon 또는 publishable 키를 넣어 주세요.',
  },
};

const SECRET_KEY_WARNING =
  'service_role/secret 키는 넣을 수 없습니다. 이 키가 노출됐다면 Supabase 에서 즉시 재발급하세요.';

const REQUIRED_VARIABLES: IssueText[] = [
  {
    variable: 'VITE_SUPABASE_URL',
    problem: 'Supabase 프로젝트 URL (예: https://<프로젝트 ref>.supabase.co)',
  },
  {
    variable: 'VITE_SUPABASE_ANON_KEY',
    problem: '공개용 anon 또는 publishable 키 (service_role 키는 넣지 마세요)',
  },
  { variable: 'VITE_AUTH_PROVIDERS', problem: '선택 · 쉼표 구분 google, kakao, github (기본 google,kakao)' },
];

/** 서버 설정이 없거나 잘못됐을 때 앱 대신 보여 주는 안내 (우회 경로 없음) */
export const SetupGuideView = ({ issues }: Props) => (
  <AccountScreenView
    title="서버 설정이 필요합니다"
    subtitle="Trail Studio는 로그인과 계정 저장에 Supabase를 씁니다. 아래 값을 고친 뒤 dev 서버를 다시 띄우거나 다시 빌드해 주세요."
    isWide
  >
    {issues.includes(CloudConfigIssue.SECRET_KEY) ? (
      <CalloutView level={ToastLevel.DANGER} title="비밀 키가 설정되어 있습니다">
        {SECRET_KEY_WARNING}
      </CalloutView>
    ) : null}
    <CalloutView level={ToastLevel.WARNING} title="고쳐야 할 환경 변수">
      <ul className="setup-issues">
        {issues.map((issue) => (
          <li key={issue}>
            <code className="setup-code">{ISSUE_TEXT[issue].variable}</code> {ISSUE_TEXT[issue].problem}
          </li>
        ))}
      </ul>
    </CalloutView>
    <div className="account-card__section">
      <div className="caps">저장소 루트 .env.local</div>
      <dl className="setup-variables">
        {REQUIRED_VARIABLES.map((item) => (
          <div key={item.variable} className="setup-variables__row">
            <dt>
              <code className="setup-code">{item.variable}</code>
            </dt>
            <dd>{item.problem}</dd>
          </div>
        ))}
      </dl>
    </div>
    <p className="account-card__note">
      형식은 <code className="setup-code">.env.example</code>, 프로젝트 생성·OAuth 공급자 등록·마이그레이션
      적용 절차는 <code className="setup-code">docs/ServerSetup.md</code>를 참고해 주세요.
    </p>
  </AccountScreenView>
);
