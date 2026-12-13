import { IonInput } from '@ionic/react';

type Props = {
  value: string;
  onChange: (raw: string) => void;
  label: string;
  error?: string;
  disabled?: boolean;
  field: string;
};

export function DecimalInput({ value, onChange, label, error, disabled, field }: Props) {
  return (
    <IonInput
      aria-invalid={error ? 'true' : undefined}
      className={error ? 'ion-invalid ion-touched' : undefined}
      data-imw-field={field}
      disabled={disabled}
      errorText={error}
      fill="outline"
      inputmode="decimal"
      label={label}
      labelPlacement="stacked"
      type="text"
      value={value}
      onIonInput={event => onChange(event.detail.value ?? '')}
    />
  );
}
