-- Trail Studio 계정 삭제 (F35)
--
-- - 앱스토어 심사 지침 5.1.1(v): 앱 안에서 계정 삭제를 시작할 수 있어야 한다.
-- - Edge Function account-delete가 로그인 사용자의 빌링키를 포트원에서 지운 뒤 이 함수로 auth.users 행을 지운다.
--   계정에 딸린 행은 외래 키로 함께 지워진다(on delete cascade): 계획·설정·즐겨찾기·최근 산·공유·공유 편집자·
--   현장 제보·구독·결제 고객 정보. 결제 기록(payments)과 이용 기록(app_events)은 계정 연결만 끊고 남긴다(on delete set null —
--   전자상거래법 결제 기록 보존, 이용 통계).
-- - service_role 전용. 사용자 ID는 함수가 검증한 JWT에서만 온다.
-- - 0001~0006 뒤에 적용한다. 여러 번 실행해도 같은 결과가 되도록 멱등하게 작성했다.

create or replace function public.ridgeline_delete_account(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    raise exception using errcode = '22023', message = 'RIDGELINE_INVALID_USER';
  end if;

  delete from auth.users where id = p_user_id;

  return found;
end;
$$;

revoke all on function public.ridgeline_delete_account(uuid) from public, anon, authenticated;
grant execute on function public.ridgeline_delete_account(uuid) to service_role;
