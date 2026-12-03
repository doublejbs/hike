import type { ObjectProperty } from '@renderer/service/ObjectModel';

interface Props {
  properties: ObjectProperty[];
}

export const ObjectPropertiesView = ({ properties }: Props) => (
  <dl className="props">
    {properties.map((property) => (
      <div key={property.key} className="props__row">
        <dt className="props__key">{property.key}</dt>
        <dd className={`props__value${property.isMono ? ' num' : ''}`}>{property.value}</dd>
      </div>
    ))}
  </dl>
);
