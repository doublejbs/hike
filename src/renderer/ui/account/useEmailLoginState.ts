import type { ChangeEvent, FormEvent } from 'react';
import { useState } from 'react';
import { signInWithEmail } from '@renderer/cloud/AccountService';

/**
 * 이메일·비밀번호 로그인 폼: 펼침·입력값·제출.
 * 비밀번호는 이 컴포넌트의 상태에만 두고(스토어·저장소에 넣지 않는다), 로그인 창이 닫히면 함께 사라진다.
 */
export const useEmailLoginState = (isSigningIn: boolean) => {
  const [isExpanded, setExpanded] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const canSubmit = !isSigningIn && email.trim() !== '' && password !== '';

  const handleExpand = () => {
    setExpanded(true);
  };

  const handleEmailChange = (event: ChangeEvent<HTMLInputElement>) => {
    setEmail(event.target.value);
  };

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPassword(event.target.value);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!canSubmit) {
      return;
    }

    void signInWithEmail(email.trim(), password);
  };

  return {
    isExpanded,
    email,
    password,
    canSubmit,
    handleExpand,
    handleEmailChange,
    handlePasswordChange,
    handleSubmit,
  };
};
