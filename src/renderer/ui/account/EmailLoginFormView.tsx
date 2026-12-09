import { useEmailLoginState } from './useEmailLoginState';

const EMAIL_INPUT_ID = 'login-email';
const PASSWORD_INPUT_ID = 'login-password';

interface Props {
  /** 로그인(소셜·이메일)이 진행 중인지 — 진행 중에는 입력과 제출을 막는다 */
  isSigningIn: boolean;
}

/** 로그인 창의 이메일·비밀번호 로그인 (운영자가 발급한 계정용). 접혀 있다가 누르면 폼이 펼쳐진다 */
export const EmailLoginFormView = ({ isSigningIn }: Props) => {
  const {
    isExpanded,
    email,
    password,
    canSubmit,
    handleExpand,
    handleEmailChange,
    handlePasswordChange,
    handleSubmit,
  } = useEmailLoginState(isSigningIn);

  if (!isExpanded) {
    return (
      <p className="account-card__note">
        <button type="button" className="account-card__link login-email__toggle" onClick={handleExpand}>
          이메일로 로그인
        </button>
      </p>
    );
  }

  return (
    <form className="login-email" onSubmit={handleSubmit}>
      <label className="login-email__label" htmlFor={EMAIL_INPUT_ID}>
        이메일
      </label>
      <input
        id={EMAIL_INPUT_ID}
        className="input"
        type="email"
        autoComplete="username"
        autoFocus
        value={email}
        disabled={isSigningIn}
        onChange={handleEmailChange}
      />
      <label className="login-email__label" htmlFor={PASSWORD_INPUT_ID}>
        비밀번호
      </label>
      <input
        id={PASSWORD_INPUT_ID}
        className="input"
        type="password"
        autoComplete="current-password"
        value={password}
        disabled={isSigningIn}
        onChange={handlePasswordChange}
      />
      <button type="submit" className="btn btn--primary login-email__submit" disabled={!canSubmit}>
        이메일로 로그인
      </button>
      <p className="account-card__note">이메일 계정은 운영자가 발급한 경우에만 쓸 수 있습니다.</p>
    </form>
  );
};
