import { describe, expect, it } from 'vitest';
import {
  PLAN_SHARE_HASH_KEY,
  buildPlanShareUrl,
  isPlanShareToken,
  parsePlanShareHash,
  resolvePagePlanShareBase,
  stripPlanShareHash,
} from '@shared/share/PlanShareLink';
import { resolvePublicSiteBase } from '@shared/validation/PublicSiteUrl';

const TOKEN = 'a'.repeat(32) + '0123456789abcdef0123456789abcdef';

describe('PlanShareLink — 공유 주소 만들기·읽기 (F31)', () => {
  it('토큰은 64자 소문자 hex만 받는다', () => {
    expect(TOKEN).toHaveLength(64);
    expect(isPlanShareToken(TOKEN)).toBe(true);
    expect(isPlanShareToken(TOKEN.toUpperCase())).toBe(false);
    expect(isPlanShareToken(TOKEN.slice(1))).toBe(false);
    expect(isPlanShareToken(`${TOKEN}0`)).toBe(false);
    expect(isPlanShareToken(`${TOKEN.slice(1)}g`)).toBe(false);
    expect(isPlanShareToken('')).toBe(false);
    expect(isPlanShareToken(null)).toBe(false);
    expect(isPlanShareToken(42)).toBe(false);
  });

  it('주소는 기준 주소 + #share=<토큰> (토큰은 프래그먼트에만)', () => {
    expect(PLAN_SHARE_HASH_KEY).toBe('share');
    expect(buildPlanShareUrl('https://trail-studio.vercel.app/', TOKEN)).toBe(
      `https://trail-studio.vercel.app/#share=${TOKEN}`,
    );
    expect(buildPlanShareUrl('https://trail-studio.vercel.app', TOKEN)).toBe(
      `https://trail-studio.vercel.app/#share=${TOKEN}`,
    );
    expect(buildPlanShareUrl('https://example.com/app', TOKEN)).toBe(
      `https://example.com/app/#share=${TOKEN}`,
    );
  });

  it('기준 주소·토큰이 잘못되면 주소를 만들지 않는다', () => {
    expect(buildPlanShareUrl(null, TOKEN)).toBeNull();
    expect(buildPlanShareUrl('https://trail-studio.vercel.app/', 'abc')).toBeNull();
    expect(buildPlanShareUrl('https://trail-studio.vercel.app/?x=1', TOKEN)).toBeNull();
    expect(buildPlanShareUrl('https://trail-studio.vercel.app/#a', TOKEN)).toBeNull();
    expect(buildPlanShareUrl('https://user:pw@trail-studio.vercel.app/', TOKEN)).toBeNull();
    expect(buildPlanShareUrl('file:///Users/app/index.html', TOKEN)).toBeNull();
    expect(buildPlanShareUrl('not a url', TOKEN)).toBeNull();
  });

  it('데스크탑 기준 주소는 공개 사이트 주소 검증(resolvePublicSiteBase)을 그대로 쓴다', () => {
    expect(buildPlanShareUrl(resolvePublicSiteBase('https://trail-studio.vercel.app'), TOKEN)).toBe(
      `https://trail-studio.vercel.app/#share=${TOKEN}`,
    );
    expect(buildPlanShareUrl(resolvePublicSiteBase('http://trail-studio.vercel.app'), TOKEN)).toBeNull();
    expect(buildPlanShareUrl(resolvePublicSiteBase(undefined), TOKEN)).toBeNull();
  });

  it('웹 기준 주소는 지금 페이지 기준 ./ (쿼리·프래그먼트 제외)', () => {
    expect(resolvePagePlanShareBase(`https://trail-studio.vercel.app/?x=1#share=${TOKEN}`)).toBe(
      'https://trail-studio.vercel.app/',
    );
    expect(resolvePagePlanShareBase('http://localhost:5173/index.html')).toBe('http://localhost:5173/');
    expect(resolvePagePlanShareBase('file:///app/index.html')).toBeNull();
    expect(resolvePagePlanShareBase('nope')).toBeNull();
  });

  it('프래그먼트에서 토큰을 읽고, 형식이 틀린 토큰은 거부한다', () => {
    expect(parsePlanShareHash(`#share=${TOKEN}`)).toEqual({ hasShare: true, token: TOKEN });
    expect(parsePlanShareHash(`share=${TOKEN}`)).toEqual({ hasShare: true, token: TOKEN });
    expect(parsePlanShareHash(`#foo=1&share=${TOKEN}`)).toEqual({ hasShare: true, token: TOKEN });
    expect(parsePlanShareHash('#share=abc')).toEqual({ hasShare: true, token: null });
    expect(parsePlanShareHash(`#share=${TOKEN.toUpperCase()}`)).toEqual({ hasShare: true, token: null });
    expect(parsePlanShareHash('#share=')).toEqual({ hasShare: true, token: null });
    expect(parsePlanShareHash('')).toEqual({ hasShare: false, token: null });
    expect(parsePlanShareHash('#other=1')).toEqual({ hasShare: false, token: null });
  });

  it('주소에서 공유 토큰만 지운다 (남는 프래그먼트가 없으면 #까지)', () => {
    expect(stripPlanShareHash(`https://trail-studio.vercel.app/#share=${TOKEN}`)).toBe(
      'https://trail-studio.vercel.app/',
    );
    expect(stripPlanShareHash(`https://trail-studio.vercel.app/?a=1#share=${TOKEN}&b=2`)).toBe(
      'https://trail-studio.vercel.app/?a=1#b=2',
    );
    expect(stripPlanShareHash('https://trail-studio.vercel.app/#b=2')).toBe(
      'https://trail-studio.vercel.app/#b=2',
    );
    expect(stripPlanShareHash('nope')).toBe('nope');
  });
});
