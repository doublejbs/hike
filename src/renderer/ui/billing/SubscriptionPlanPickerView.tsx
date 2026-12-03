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
  onSelectInterval: (event: ChangeEvent<HTMLInputElement>) => void;
  onSubscribe: () => void;
}

/** 요금제(월·연) 선택과 구독하기 (웹). 결제를 시작할 수 없으면 버튼 대신 안내 */
export const SubscriptionPlanPickerView = ({
  planOptions,
  selectedInterval,
  isBusy,
  isSubscribing,
  unavailableMessage,
  onSelectInterval,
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
