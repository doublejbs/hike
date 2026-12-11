import type { ChangeEvent } from 'react';
import type { PlanInterval } from '@shared/billing/PlanInterval';
import { AUTO_RENEWAL_NOTICE } from './SubscriptionDisplay';

interface PlanOption {
  interval: PlanInterval;
  label: string;
  price: string;
  unit: string;
}

interface Props {
  planOptions: PlanOption[];
  selectedInterval: PlanInterval;
  isBusy: boolean;
  isSubscribing: boolean;
  unavailableMessage: string | null;
  isPhoneRequired: boolean;
  phoneInput: string;
  phoneErrorMessage: string | null;
  onSelectInterval: (event: ChangeEvent<HTMLInputElement>) => void;
  onChangePhone: (event: ChangeEvent<HTMLInputElement>) => void;
  onBlurPhone: () => void;
  onSubscribe: () => void;
}

const PHONE_INPUT_ID = 'subscription-phone';
const PHONE_ERROR_ID = 'subscription-phone-error';

/** 요금제(월·연) 선택과 구독하기 (웹). 결제를 시작할 수 없으면 버튼 대신 안내 */
export const SubscriptionPlanPickerView = ({
  planOptions,
  selectedInterval,
  isBusy,
  isSubscribing,
  unavailableMessage,
  isPhoneRequired,
  phoneInput,
  phoneErrorMessage,
  onSelectInterval,
  onChangePhone,
  onBlurPhone,
  onSubscribe,
}: Props) => (
  <section className="subscription-plans" aria-label="요금제">
    <fieldset className="subscription-plans__options" disabled={isBusy}>
      <legend className="caps subscription-plans__legend">요금제 (부가세 포함)</legend>
      {planOptions.map((option) => (
        <label
          key={option.interval}
          className={`subscription-plan${option.interval === selectedInterval ? ' subscription-plan--selected' : ''}`}
        >
          <input
            type="radio"
            name="subscription-interval"
            value={option.interval}
            checked={option.interval === selectedInterval}
            onChange={onSelectInterval}
          />
          <span className="subscription-plan__label">{option.label}</span>
          <span className="subscription-plan__price num">
            {option.price}
            <span className="subscription-plan__unit">{option.unit}</span>
          </span>
        </label>
      ))}
    </fieldset>
    {isPhoneRequired && !unavailableMessage ? (
      <div className="subscription-phone">
        <label className="caps subscription-phone__label" htmlFor={PHONE_INPUT_ID}>
          휴대폰 번호 (카드 등록에 필요)
        </label>
        <input
          id={PHONE_INPUT_ID}
          className="input subscription-phone__input"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="010-1234-5678"
          value={phoneInput}
          disabled={isBusy}
          aria-invalid={phoneErrorMessage !== null}
          aria-describedby={phoneErrorMessage ? PHONE_ERROR_ID : undefined}
          onChange={onChangePhone}
          onBlur={onBlurPhone}
        />
        {phoneErrorMessage ? (
          <p id={PHONE_ERROR_ID} className="subscription-phone__error" role="alert">
            {phoneErrorMessage}
          </p>
        ) : null}
      </div>
    ) : null}
    <p className="subscription-plans__notice">{AUTO_RENEWAL_NOTICE}</p>
    {unavailableMessage ? (
      <p className="subscription-plans__unavailable" role="status">
        {unavailableMessage}
      </p>
    ) : (
      <div className="subscription-plans__actions">
        <button type="button" className="btn btn--primary" onClick={onSubscribe} disabled={isBusy}>
          {isSubscribing ? '여는 중…' : '구독하기'}
        </button>
      </div>
    )}
  </section>
);
