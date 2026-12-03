import { AccountScreenView } from './AccountScreenView';

interface Props {
  message: string;
}

/** 세션 확인·화면 준비 중 */
export const AccountSplashView = ({ message }: Props) => (
  <AccountScreenView title={message}>
    <div className="progress account-card__progress" role="progressbar" aria-label={message} />
  </AccountScreenView>
);
